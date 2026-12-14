"""Execute transpiled Pine scripts and collect their plotted output.

The engine is the runtime counterpart of :mod:`server.pine.transpiler`.  It

* fetches (or accepts) OHLCV bars for the requested window,
* builds the named source arrays via :func:`runtime.build_sources`,
* assembles the ``__ns`` namespace with every shim the emitted code binds
  (``ta``, ``m``, ``rt``, ``out``, ``inp``, ``cnew``, ``n`` and the source
  arrays), resolving ``input.*`` values against the compiled schema,
* execs the transpiled module in a restricted namespace (no Python
  builtins, no filesystem/network) under a wall-clock timeout, and
* serialises the collected plots/hlines/fills/bgcolors into the wire shape
  described by the design spec (§5)::

      {plots: {id: [{t, v, color?}]}, shapes, fills, bgcolors, errors}

Pine compile/runtime errors are never surfaced as HTTP 500s: they are
returned in ``errors`` as ``{line, col, message}`` records.
"""
from __future__ import annotations

import hashlib
import math
import threading
from collections import OrderedDict
from pathlib import Path

import numpy as np

from . import inputs as _inputs
from . import objects as _objects
from .matrix_ns import MatrixNs as _MatrixNs
from . import pine_math as _pine_math
from . import runtime as _runtime
from . import ta as _ta
from .errors import PineError
from .transpiler import (
    _apply_alpha, _from_gradient, _parse_color, compile_source,
)

# Unbounded candle execution (kept as Optional[int] export for compatibility).
MAX_BARS = None
# Allow large multi-thousand-bar indicator runs to complete cleanly.
TIMEOUT_SECONDS = 120.0

# ---------------------------------------------------------------------------
# Compile / code-object caches.
#
# Every /api/pine/run (and every per-tick run-on-bars) used to re-run the full
# parse → validate → transpile → py_compile pipeline, then `exec` the emitted
# module again on every invocation. Both stages are now memoized:
#
#   * _COMPILE_CACHE: source(+libs) -> compile_source payload
#   * _CODE_CACHE:    sha256(pythonSource) -> exec'd sandbox holding
#                     __pine_main__ and its helper defs
#
# The emitted module keeps ALL run state in the ``ns`` argument (the
# transpiler emits no top-level mutable state), so one exec'd sandbox is
# safely reusable across runs — including concurrent runs of the same script.
# ---------------------------------------------------------------------------
_COMPILE_CACHE: "OrderedDict[tuple, dict]" = OrderedDict()
_COMPILE_CACHE_MAX = 128
_CODE_CACHE: "OrderedDict[str, dict]" = OrderedDict()
_CODE_CACHE_MAX = 64
_CACHE_LOCK = threading.Lock()

# Runaway-script containment: a timed-out daemon thread keeps spinning (the
# GIL cannot preempt pure-Python loops). Bound how many leaked threads may
# accumulate before new runs are refused; threads remove themselves when they
# eventually finish.
_RUNAWAY_LOCK = threading.Lock()
_RUNAWAY_THREADS: set = set()
MAX_RUNAWAY_THREADS = 4


def _sha(text):
    return hashlib.sha256(text.encode("utf-8", "replace")).hexdigest()


def get_compiled(source, libraries=None, store_lookup=None):
    """Memoized :func:`compile_source` keyed by source + library content.

    ``store_lookup`` participates via identity so distinct resolvers never
    share an entry (its results are baked into the emitted code).
    """
    try:
        lib_key = hashlib.sha256(
            repr(libraries).encode("utf-8")).hexdigest()[:16]
    except Exception:
        lib_key = "n/a"
    key = (_sha(source or ""), lib_key, id(store_lookup))
    with _CACHE_LOCK:
        hit = _COMPILE_CACHE.get(key)
        if hit is not None:
            _COMPILE_CACHE.move_to_end(key)
            return hit
    result = compile_source(source or "", libraries=libraries,
                            store_lookup=store_lookup)
    with _CACHE_LOCK:
        _COMPILE_CACHE[key] = result
        while len(_COMPILE_CACHE) > _COMPILE_CACHE_MAX:
            _COMPILE_CACHE.popitem(last=False)
    return result


# ---------------------------------------------------------------------------
# Runtime shims: the namespaces the transpiled code references by short name.
# ---------------------------------------------------------------------------

class _Ns:
    """A tiny attribute bag so ``rt.where`` / ``m.max`` resolve as attrs."""

    def __init__(self, mapping):
        self.__dict__.update(mapping)


def _build_rt():
    """runtime primitives + the extra vectorized helpers the transpiler emits."""

    def _is_colorish(x):
        # A hex/named colour string, or an object array of them.
        if isinstance(x, str):
            return True
        return isinstance(x, np.ndarray) and x.dtype == object

    def _as_object_series(x, n):
        if isinstance(x, np.ndarray):
            if x.shape and x.shape[0] == n:
                return x.astype(object)
            # scalar-in-array or wrong length: broadcast first element
            fill = x.reshape(-1)[0] if x.size else None
            return np.full(n, fill, dtype=object)
        return np.full(n, x, dtype=object)

    def where(cond, a, b):
        # Bar-loop (scalar) path: cond is scalar; a/b may be object refs (lists).
        if _runtime.is_scalar(cond):
            try:
                c = float(cond)
            except (TypeError, ValueError):
                c = 0.0
            truthy = c != 0.0 and not np.isnan(c)
            # Prefer plain select when arms are not series arrays.
            if _runtime.is_scalar(a) and _runtime.is_scalar(b):
                return a if truthy else b
            if not isinstance(a, np.ndarray) and not isinstance(b, np.ndarray):
                return a if truthy else b
        # Object arms (arrays/UDTs) with non-ndarray cond: scalar-select via truthiness
        if (isinstance(a, (list, dict)) or isinstance(b, (list, dict))) and not (
                isinstance(a, np.ndarray) or isinstance(b, np.ndarray)):
            try:
                c = float(cond) if _runtime.is_scalar(cond) else float(np.asarray(cond).reshape(-1)[0])
            except (TypeError, ValueError, IndexError):
                c = 0.0
            truthy = c != 0.0 and not np.isnan(c)
            return a if truthy else b
        cond = np.asarray(cond, dtype=np.float64)
        n = cond.shape[0] if cond.ndim else 1
        mask = (cond != 0.0) & ~np.isnan(cond)
        # Colour-valued ternaries (e.g. `hist>=0 ? color.green : color.red`)
        # must stay object arrays of hex strings, never float-coerced.
        if _is_colorish(a) or _is_colorish(b):
            oa = _as_object_series(a, n)
            ob = _as_object_series(b, n)
            return np.where(mask, oa, ob)
        a = _runtime.as_series(a, n)
        b = _runtime.as_series(b, n)
        return np.where(mask, a, b)

    def _truthy_scalar(x):
        v = float(x)
        return v != 0.0 and not np.isnan(v)

    def logical_and(a, b):
        if _runtime.is_scalar(a) and _runtime.is_scalar(b):
            return 1.0 if (_truthy_scalar(a) and _truthy_scalar(b)) else 0.0
        a = np.asarray(a, dtype=np.float64)
        b = np.asarray(b, dtype=np.float64)
        ta_ = (a != 0.0) & ~np.isnan(a)
        tb_ = (b != 0.0) & ~np.isnan(b)
        return (ta_ & tb_).astype(np.float64)

    def logical_or(a, b):
        if _runtime.is_scalar(a) and _runtime.is_scalar(b):
            return 1.0 if (_truthy_scalar(a) or _truthy_scalar(b)) else 0.0
        a = np.asarray(a, dtype=np.float64)
        b = np.asarray(b, dtype=np.float64)
        ta_ = (a != 0.0) & ~np.isnan(a)
        tb_ = (b != 0.0) & ~np.isnan(b)
        return (ta_ | tb_).astype(np.float64)

    def logical_not(a):
        if _runtime.is_scalar(a):
            return 0.0 if _truthy_scalar(a) else 1.0
        a = np.asarray(a, dtype=np.float64)
        # bool dtype: the transpiler emits raw `&` for `and`, and
        # bool_array & float_array raises ufunc bitwise_and. Callers only
        # use the result as a condition, so bool is safe everywhere.
        return (a == 0.0) & ~np.isnan(a)

    def mod(a, b):
        if _runtime.is_scalar(a) and _runtime.is_scalar(b):
            av, bv = float(a), float(b)
            if bv == 0.0 or np.isnan(av) or np.isnan(bv):
                return _runtime.NA
            return av % bv
        a = np.asarray(a, dtype=np.float64)
        b = np.asarray(b, dtype=np.float64)
        shape = np.broadcast(a, b).shape
        out = np.full(shape, _runtime.NA)
        ok = (b != 0) & ~np.isnan(b) & ~np.isnan(a)
        np.mod(a, b, out=out, where=ok)
        return out

    return _Ns({
        "NA": _runtime.NA,
        "isna": _runtime.isna,
        "as_series": _runtime.as_series,
        "new_series": _runtime.new_series,
        "new_object_series": _runtime.new_object_series,
        "is_scalar": _runtime.is_scalar,
        "shift": _runtime.shift,
        "hist": _runtime.hist,
        "hist_value": _runtime.hist_value,
        "truthy": _runtime.truthy,
        "irange": _runtime.irange,
        "safe_div": _runtime.safe_div,
        "where": where,
        "logical_and": logical_and,
        "logical_or": logical_or,
        "logical_not": logical_not,
        "mod": mod,
        "noop": _objects.noop,
        "MISSING": _runtime.MISSING,
        "lib_ns": _runtime.lib_ns,
        "error": _runtime.error,
        "obj_copy": _runtime.obj_copy,
        "dyn_copy": _objects.dyn_copy,
        "obj_delete": _objects.obj_delete,
        "set_limit": _objects.set_limit,
        "ta_bar": _runtime.ta_bar,
        "clear_ta_site": _runtime.clear_ta_site,
        "mrandom": _runtime.mrandom,
        "round_to_mintick": _runtime.round_to_mintick,
        "timestamp": _runtime.timestamp,
        "dt_year": _runtime.dt_year,
        "dt_month": _runtime.dt_month,
        "dt_weekofyear": _runtime.dt_weekofyear,
        "dt_dayofmonth": _runtime.dt_dayofmonth,
        "dt_dayofyear": _runtime.dt_dayofyear,
        "dt_dayofweek": _runtime.dt_dayofweek,
        "dt_hour": _runtime.dt_hour,
        "dt_minute": _runtime.dt_minute,
        "dt_second": _runtime.dt_second,
    })


def _build_m():
    """pine_math namespace exposed under the names the transpiler emits."""
    mapping = {
        "nz": _pine_math.nz,
        "na_": _pine_math.na_,
        "fixnan": _pine_math.fixnan,
        "round": _pine_math.round_,
        "pow": _pine_math.pow_,
        "max": _pine_math.max_,
        "min": _pine_math.min_,
        "avg": _pine_math.avg,
        "sum": _ta.math_sum,
    }
    for name, fn in _pine_math.MATH_UNARY.items():
        mapping[name] = fn
    return _Ns(mapping)


class _Color:
    """The ``cnew`` shim: full TV ``color.*`` namespace at runtime."""

    @staticmethod
    def new(base, transp=0):
        return _apply_alpha(base, transp)

    @staticmethod
    def rgb(r, g, b, transp=0):
        def _c(x):
            try:
                return max(0, min(255, int(round(float(x)))))
            except (TypeError, ValueError):
                return 0
        hex6 = f"#{_c(r):02x}{_c(g):02x}{_c(b):02x}"
        return _apply_alpha(hex6, transp)

    @staticmethod
    def from_gradient(value, bottom_value, top_value,
                      bottom_color, top_color):
        return _from_gradient(
            value, bottom_value, top_value, bottom_color, top_color)

    @staticmethod
    def r(c):
        return _parse_color(c)[0]

    @staticmethod
    def g(c):
        return _parse_color(c)[1]

    @staticmethod
    def b(c):
        return _parse_color(c)[2]

    @staticmethod
    def t(c):
        return _parse_color(c)[3]


# ---------------------------------------------------------------------------
# Output collector: records everything the script plots.
# ---------------------------------------------------------------------------

class Collector:
    """Gathers plot / hline / fill / bgcolor output during execution.

    Each method receives the stable plot id assigned by the transpiler and
    stores the resolved series (broadcast to length n) plus any per-bar or
    constant colour.  :meth:`serialize` turns the raw arrays into the wire
    shape once the bar times are known.
    """

    def __init__(self, n):
        self.n = n
        self._plots = []     # (id, series, color)
        self._hlines = []    # (id, price, color)
        self._fills = []     # (id, a, b, color)
        self._bgcolors = []  # (id, color)
        # (id, series, color, kind, meta)
        self._shapes = []
        self._alerts = []    # alertcondition registrations

    # -- collector API (called by transpiled code) -----------------------
    def plot(self, plot_id, series, title=None, color=None,
             style="line", linewidth=1):
        self._plots.append((plot_id, self._as_series(series), color))
        return plot_id

    def plotshape(self, plot_id, series, title=None, color=None, **kw):
        meta = {
            "style": kw.get("style") or "circle",
            "location": kw.get("location") or "abovebar",
            "size": kw.get("size") or "normal",
            "char": kw.get("char"),
            "offset_px": int(kw.get("offset_px") or 20),
            "offset_bars": kw.get("offset_bars", 0),
            "textcolor": kw.get("textcolor"),
        }
        self._shapes.append(
            (plot_id, self._as_series(series), color, "shape", meta))
        return plot_id

    def plotchar(self, plot_id, series, title=None, color=None, **kw):
        meta = {
            "style": kw.get("style") or "circle",
            "location": kw.get("location") or "abovebar",
            "size": kw.get("size") or "normal",
            "char": kw.get("char") or "•",
            "offset_px": int(kw.get("offset_px") or 20),
            "offset_bars": kw.get("offset_bars", 0),
            "textcolor": kw.get("textcolor"),
        }
        self._shapes.append(
            (plot_id, self._as_series(series), color, "char", meta))
        return plot_id

    def plotcandle(self, plot_id, series, title=None, color=None, **kw):
        self._plots.append((plot_id, self._as_series(series), color))
        return plot_id

    def plotarrow(self, plot_id, series, title=None, color=None, **kw):
        kw.setdefault("style", "arrowup")
        return self.plotshape(plot_id, series, title=title, color=color, **kw)

    def alertcondition(self, condition, title="", message=""):
        """Register an alert condition; serialize the bars where it fired."""
        series = self._as_series(condition)
        times_idx = [i for i, v in enumerate(series)
                     if not (isinstance(v, float) and math.isnan(v))
                     and float(v) != 0.0]
        self._alerts.append({"title": str(title or "alertcondition"),
                             "message": str(message or ""),
                             "bars": times_idx})

    def hline(self, plot_id, price, title=None, color=None):
        try:
            p = float(price)
        except (TypeError, ValueError):
            p = float("nan")
        self._hlines.append((plot_id, p, color))
        return plot_id

    def fill(self, plot_id, a, b, color=None, title=None):
        self._fills.append((plot_id, a, b, color))
        return plot_id

    def bgcolor(self, plot_id, color=None, title=None):
        self._bgcolors.append((plot_id, color))
        return plot_id

    def barcolor(self, plot_id, color=None, title=None):
        self._bgcolors.append((plot_id, color))
        return plot_id

    # -- helpers ----------------------------------------------------------
    def _as_series(self, x):
        return _runtime.as_series(x, self.n)

    @staticmethod
    def _hval(v):
        """A single float, or None when na (JSON-safe)."""
        if v is None:
            return None
        f = float(v)
        return None if math.isnan(f) else f

    def _colors(self, color):
        """Normalise a colour argument to a per-bar list or None."""
        if color is None:
            return None
        if isinstance(color, (float, np.floating)) and math.isnan(float(color)):
            return None
        if isinstance(color, np.ndarray):
            out = []
            for c in color.tolist():
                if c is None:
                    out.append(None)
                elif isinstance(c, (float, int)) and (
                        isinstance(c, float) and math.isnan(c)):
                    out.append(None)
                else:
                    out.append(str(c) if not isinstance(c, str) else c)
            return out
        return color  # constant hex string

    def _series_points(self, times, series, color):
        colors = self._colors(color)
        const_color = colors if isinstance(colors, str) else None
        # Numpy fast path: NaN-mask + fancy-index in C, then one bulk zip,
        # instead of a per-bar Python loop building dicts (payloads reach
        # hundreds of KB per run).
        arr = np.asarray(series, dtype=np.float64)
        idx = np.flatnonzero(~np.isnan(arr))
        ts_arr = np.asarray(times)
        if const_color is not None:
            return [{"t": int(ts_arr[i]), "v": float(arr[i]),
                     "color": const_color} for i in idx]
        if isinstance(colors, list):
            pts = []
            for i in idx:
                c = colors[i] if i < len(colors) else None
                pt = {"t": int(ts_arr[i]), "v": float(arr[i])}
                if c is not None:
                    pt["color"] = c
                pts.append(pt)
            return pts
        return [{"t": int(ts_arr[i]), "v": float(arr[i])} for i in idx]

    def serialize(self, times):
        plots = {}
        for pid, series, color in self._plots:
            plots[pid] = self._series_points(times, series, color)
        shapes = []
        for pid, series, color, kind, meta in self._shapes:
            colors = self._colors(color)
            # color=na → fall back to textcolor (TV plotshape text labels).
            if colors is None or (
                    isinstance(colors, list)
                    and not any(c for c in colors if c is not None)):
                tc = self._colors(meta.get("textcolor"))
                if tc is not None:
                    colors = tc
            const_color = colors if isinstance(colors, str) else None
            ob_raw = meta.get("offset_bars", 0)
            for i, raw in enumerate(series):
                # bool True/False from pine become 1.0/0.0
                try:
                    f = float(raw)
                except (TypeError, ValueError):
                    f = 1.0 if raw else 0.0
                if math.isnan(f) or f == 0.0:
                    continue
                # Pine offset is in bars: shape at series[i] draws at bar i+offset.
                if isinstance(ob_raw, np.ndarray):
                    try:
                        ob = int(ob_raw[i]) if i < len(ob_raw) else 0
                        if math.isnan(float(ob_raw[i])):
                            ob = 0
                    except (TypeError, ValueError):
                        ob = 0
                else:
                    try:
                        ob = int(ob_raw or 0)
                    except (TypeError, ValueError):
                        ob = 0
                j = i + ob
                if j < 0 or j >= len(times):
                    continue
                item = {
                    "id": pid, "t": int(times[j]), "v": f, "kind": kind,
                    "location": meta.get("location") or "abovebar",
                    "style": meta.get("style") or "circle",
                    "size": meta.get("size") or "normal",
                    "offsetPx": int(meta.get("offset_px") or 20),
                    "offsetBars": ob,
                }
                if meta.get("char"):
                    item["char"] = meta["char"]
                if const_color is not None:
                    item["color"] = const_color
                elif isinstance(colors, list) and i < len(colors) and colors[i]:
                    item["color"] = colors[i]
                shapes.append(item)
        fills = []
        for pid, a, b, color in self._fills:
            fills.append({
                "id": pid,
                "refs": [x for x in (a, b) if isinstance(x, str)],
                "color": color if isinstance(color, str) else None,
            })
        hlines = [{"id": pid, "price": self._hval(p),
                   "color": c if isinstance(c, str) else None}
                  for pid, p, c in self._hlines]
        bgcolors = []
        for pid, color in self._bgcolors:
            colors = self._colors(color)
            if isinstance(colors, str):
                bgcolors.append({"id": pid, "color": colors})
            elif isinstance(colors, list):
                spans = [{"t": int(times[i]), "color": colors[i]}
                         for i in range(len(colors))
                         if i < len(times) and colors[i]]
                bgcolors.append({"id": pid, "spans": spans})
        drawings = _objects.serialize_drawings(times)
        alerts = []
        for a in self._alerts:
            alerts.append({
                "title": a["title"], "message": a["message"],
                "times": [int(times[i]) for i in a["bars"] if i < len(times)],
            })
        return {"plots": plots, "shapes": shapes, "fills": fills,
                "hlines": hlines, "bgcolors": bgcolors,
                "drawings": drawings, "alerts": alerts}


class LogNs:
    """log.* — collects log entries into the run payload."""

    def __init__(self):
        self.entries = []

    def _fmt(self, fmt, args):
        text = str(fmt)
        for i, a in enumerate(args):
            text = text.replace("{" + str(i) + "}", str(a))
        return text

    def info(self, fmt="", *args):
        self.entries.append({"level": "info", "text": self._fmt(fmt, args)})

    def warning(self, fmt="", *args):
        self.entries.append({"level": "warning",
                             "text": self._fmt(fmt, args)})

    def error(self, fmt="", *args):
        self.entries.append({"level": "error", "text": self._fmt(fmt, args)})


class _SymInfo:
    """syminfo.*/timeframe.* vars + timeframe.* functions.

    The engine runs one symbol/timeframe per invocation; values come from
    the run request (or safe defaults).
    """

    def __init__(self, symbol="SYMBOL", timeframe="", mintick=0.01):
        self.syminfo_ticker = symbol.split(":")[-1] if symbol else "SYMBOL"
        self.syminfo_tickerid = symbol or "SYMBOL"
        self.syminfo_prefix = symbol.split(":")[0] if ":" in symbol else ""
        self.syminfo_description = symbol or "SYMBOL"
        self.syminfo_mintick = float(mintick)
        self.syminfo_pointvalue = 1.0
        self.syminfo_basecurrency = ""
        self.syminfo_currency = ""
        self.syminfo_type = ""
        self.syminfo_root = ""
        self.syminfo_timezone = "UTC"
        self.syminfo_session = "24x7"
        self.syminfo_current_contract = 1
        self.syminfo_volumetype = "base"
        self.syminfo_recommendations_buy = 0
        self.syminfo_recommendations_sell = 0
        self.syminfo_recommendations_neutral = 0
        self.syminfo_employees = 0
        self.syminfo_shareholders = 0
        self.syminfo_shares_outstanding = 0.0
        self.syminfo_target_price = 0.0
        mult, unit = _parse_timeframe(timeframe)
        self.timeframe_period = timeframe or "D"
        self.timeframe_multiplier = mult
        self.timeframe_isseconds = unit == "S"
        self.timeframe_isticks = False
        self.timeframe_isminutes = unit == "m"
        self.timeframe_isintraday = unit in ("S", "m", "H")
        self.timeframe_isdaily = unit == "D"
        self.timeframe_isweekly = unit == "W"
        self.timeframe_ismonthly = unit == "M"
        self.timeframe_isdwm = unit in ("D", "W", "M")
        self.timeframe_seconds = mult * _UNIT_SECONDS.get(unit, 86400)
        self.timeframe_main_session = "regular"

    # -- timeframe.* function forms (transpiler emits _sym.tf_<name>(...)) --
    def tf_change(self, tf=None):
        return 0.0

    def tf_from_seconds(self, seconds=0):
        return str(int(float(seconds)))

    def tf_seconds(self, tf=None):
        if not tf:
            return float(self.timeframe_seconds)
        mult, unit = _parse_timeframe(str(tf))
        return float(mult * _UNIT_SECONDS.get(unit, 86400))


_UNIT_SECONDS = {"S": 1, "m": 60, "H": 3600, "D": 86400, "W": 604800,
                 "M": 2592000}


def _parse_timeframe(tf):
    """Pine ('15', '30S', '1D', 'W') or app-style ('M5', 'H1', 'S30')
    timeframe -> (multiplier:int, unit:str) with unit in S/m/H/D/W/M."""
    tf = (tf or "D").strip()
    if not tf:
        return 1, "D"
    # App-style: leading unit letter (S/M/H/D/W) + number, e.g. M5 = 5 minutes.
    if tf[0].isalpha() and len(tf) > 1 and tf[1:].isdigit():
        app_unit = {"S": "S", "M": "m", "H": "H", "D": "D", "W": "W"}
        unit = app_unit.get(tf[0].upper())
        if unit:
            return int(tf[1:]), unit
    # Pine-style: trailing unit letter or bare minutes.
    unit = tf[-1]
    if unit.isdigit():
        return int(tf), "m"
    num = tf[:-1]
    return (int(num) if num else 1), unit


# ---------------------------------------------------------------------------
# Execution.
# ---------------------------------------------------------------------------

def _resolve_inputs(inputs_schema, provided):
    """Map each schema id to a resolved value (source ids -> source name)."""
    provided = provided or {}
    resolved = {}
    for entry in inputs_schema:
        iid = entry["id"]
        val = _inputs.resolve(entry, provided.get(iid))
        resolved[iid] = val
    return resolved


_SANDBOX_BUILTINS = {
    "range": range, "len": len, "min": min, "max": max, "abs": abs,
    "float": float, "int": int, "bool": bool, "str": str,
    "list": list, "dict": dict, "tuple": tuple, "enumerate": enumerate,
    "isinstance": isinstance, "hasattr": hasattr, "callable": callable,
    "True": True, "False": False, "None": None,
    "Exception": Exception, "TypeError": TypeError, "ValueError": ValueError,
    "RuntimeError": RuntimeError, "StopIteration": StopIteration,
    "object": object,
}


def _exec_module(python_source):
    """Compile + exec once per unique emitted module; returns the sandbox.

    The sandbox holds only function definitions (no run state), so it is
    reusable across runs — see the cache notes at the top of this file.
    """
    key = _sha(python_source)
    with _CACHE_LOCK:
        sandbox = _CODE_CACHE.get(key)
        if sandbox is not None:
            _CODE_CACHE.move_to_end(key)
            return sandbox
    sandbox = {"__builtins__": _SANDBOX_BUILTINS}
    exec(compile(python_source, "<pine>", "exec"), sandbox)  # noqa: S102
    with _CACHE_LOCK:
        _CODE_CACHE[key] = sandbox
        while len(_CODE_CACHE) > _CODE_CACHE_MAX:
            _CODE_CACHE.popitem(last=False)
    return sandbox


def _run_transpiled(python_source, ns_globals):
    """Exec (cached) and invoke ``__pine_main__`` under a wall-clock timeout."""
    sandbox = _exec_module(python_source)
    main = sandbox["__pine_main__"]

    box = {}
    thread_ref = {}

    def _target():
        try:
            box["out"] = main(ns_globals)
        except BaseException as exc:  # noqa: BLE001 - reported to caller
            box["error"] = exc
        finally:
            with _RUNAWAY_LOCK:
                _RUNAWAY_THREADS.discard(thread_ref["t"])

    t = threading.Thread(target=_target, daemon=True)
    thread_ref["t"] = t
    with _RUNAWAY_LOCK:
        if len(_RUNAWAY_THREADS) >= MAX_RUNAWAY_THREADS:
            raise TimeoutError(
                f"{len(_RUNAWAY_THREADS)} runaway Pine execution(s) still "
                "active; refusing new run until they finish")
        _RUNAWAY_THREADS.add(t)
        t.start()
    t.join(TIMEOUT_SECONDS)
    if t.is_alive():
        # The leaked thread stays in _RUNAWAY_THREADS until it finishes.
        raise TimeoutError(
            f"Pine execution exceeded {TIMEOUT_SECONDS:g}s")
    if "error" in box:
        raise box["error"]
    return box["out"]


def run_on_bars(bars, *, source=None, inputs=None, compiled=None,
                libraries=None, store_lookup=None, symbol="SYMBOL",
                timeframe="", mintick=0.01):
    """Core entry point: execute a script against an explicit list of bars.

    ``bars`` is an ascending list of ``{t,o,h,l,c,v}`` dicts.  Either
    ``source`` (Pine text) or ``compiled`` (a prior :func:`compile_source`
    payload) must be supplied.  Returns the wire payload dict; Pine errors
    become ``errors`` records rather than exceptions.
    """
    if MAX_BARS is not None and len(bars) > MAX_BARS:
        bars = bars[-MAX_BARS:]
    n = len(bars)

    try:
        if compiled is None:
            compiled = get_compiled(
                source or "", libraries=libraries,
                store_lookup=store_lookup)
            if not compiled.get("ok"):
                return _empty(errors=compiled.get("errors", []))
        if not compiled.get("ok"):
            return _empty(errors=compiled.get("errors", []))
        python_source = compiled["pythonSource"]
        inputs_schema = compiled.get("inputsSchema", [])
    except PineError as exc:
        return _empty(errors=[{"line": exc.line, "col": exc.col,
                               "message": exc.message}])

    sources = _runtime.build_sources(bars) if n else _empty_sources()
    resolved = _resolve_inputs(inputs_schema, inputs)

    # One stateful section per process: registries, ta call-site buffers and
    # the run context are globals (see objects.RUN_LOCK). Pure-Python
    # interpretation gains nothing from thread parallelism under the GIL,
    # so serialising runs costs no real throughput and eliminates
    # cross-run corruption (drawings vanishing, limits leaking).
    with _objects.RUN_LOCK:
        collector = Collector(n)
        _runtime.clear_ta_site()
        _runtime.set_run_context(n=n, mintick=mintick)
        arr, mp, ln, lb, udt, box, pl, lf, st, tbl, chart = \
            _objects.build_namespaces()
        log_ns = LogNs()

        ns = {
            "ta": _ta,
            "m": _build_m(),
            "rt": _build_rt(),
            "out": collector,
            "inp": resolved,
            "cnew": _Color,
            "n": n,
            "arr": arr,
            "map": mp,
            "ln": ln,
            "lb": lb,
            "udt": udt,
            "box": box,
            "pl": pl,
            "lf": lf,
            "str": st,
            "tbl": tbl,
            "chart": chart,
            "_mtx": _MatrixNs(),
            "_log": log_ns,
            "_tick": _objects.TickerNs(),
            "_sym": _SymInfo(symbol=symbol, timeframe=timeframe,
                             mintick=mintick),
        }
        ns.update(sources)

        try:
            out = _run_transpiled(python_source, ns)
        except PineError as exc:
            return _empty(errors=[{"line": exc.line, "col": exc.col,
                                   "message": exc.message}])
        except TimeoutError as exc:
            return _empty(errors=[{"line": 0, "col": 0, "message": str(exc)}])
        except Exception as exc:  # noqa: BLE001 - runtime error, never a 500
            return _empty(errors=[{"line": 0, "col": 0,
                                   "message": f"runtime error: {exc}"}])

        times = sources["time"] if n else np.empty(0)
        payload = out.serialize(times)
    payload["logs"] = log_ns.entries
    payload["errors"] = []
    return payload


def run(*, candles_service, symbol, interval, to, count, basis="mid",
        source=None, inputs=None, compiled=None, libraries=None,
        store_lookup=None):
    """Fetch bars via the candle service, then execute the script.

    Mirrors the ``POST /api/pine/run`` contract.  ``to`` is a UTC unix
    timestamp in seconds; ``count`` bars ending at/just before ``to`` are
    loaded.  Any bar-fetch failure degrades to an empty payload rather than
    raising, keeping the endpoint 200-only for script issues.
    """
    count = max(1, int(count) if MAX_BARS is None else min(int(count), MAX_BARS))
    data = candles_service.get_candles(symbol, interval, int(to), count, basis)
    bars = data.get("bars", []) if isinstance(data, dict) else []
    payload = run_on_bars(bars, source=source, inputs=inputs,
                          compiled=compiled, libraries=libraries,
                          store_lookup=store_lookup, symbol=symbol,
                          timeframe=str(interval or ""))
    payload["noMoreData"] = (
        data.get("noMoreData", False) if isinstance(data, dict) else True)
    return payload


# ---------------------------------------------------------------------------
# Small helpers.
# ---------------------------------------------------------------------------

def _empty(errors=None):
    return {"plots": {}, "shapes": [], "fills": [], "hlines": [],
            "bgcolors": [], "drawings": [], "alerts": [], "logs": [],
            "errors": errors or []}


def _empty_sources():
    z = np.empty(0, dtype=np.float64)
    return {k: z for k in (
        "time", "open", "high", "low", "close", "volume",
        "hl2", "hlc3", "ohlc4", "hlcc4", "bar_index",
        "time_close", "timenow", "last_bar_index", "last_bar_time",
        "year", "month", "weekofyear", "dayofmonth", "dayofyear",
        "dayofweek", "hour", "minute", "second")}


# ---------------------------------------------------------------------------
# Bundled built-in catalogue (drives the Indicators dialog "Built-ins" tab).
# ---------------------------------------------------------------------------

_BUILTINS_DIR = Path(__file__).resolve().parent / "builtins"

# list_builtins() recompiles every bundled .pine file per HTTP GET; memoize
# on the newest source mtime so the catalogue is rebuilt only when a file
# actually changes.
_LIBRARIES_DIR = Path(__file__).resolve().parent / "libraries"
_BUILTIN_LIST_CACHE = {"key": None, "data": None}
_BUILTIN_LIST_LOCK = threading.Lock()


def _builtins_stamp():
    try:
        stamps = [p.stat().st_mtime_ns for p in _BUILTINS_DIR.glob("*.pine")]
        # Library files resolve imports (e.g. acp.pine needs utils.pine);
        # their arrival/changes must invalidate the cached catalogue too.
        stamps.extend(p.stat().st_mtime_ns for p in _LIBRARIES_DIR.glob("*.pine"))
        return max(stamps)
    except ValueError:
        return 0  # no files
    except OSError:
        return -1  # unreadable dir: skip caching


def list_builtins():
    """Return metadata for every bundled ``.pine`` indicator.

    Each entry is ``{name, title, overlay, source, plots, inputsSchema}``.
    ``name`` is the filename stem (stable id); ``title`` and ``overlay`` are
    read from the compiled ``indicator()`` declaration.  Files that fail to
    compile are skipped rather than breaking the whole catalogue.
    """
    stamp = _builtins_stamp()
    with _BUILTIN_LIST_LOCK:
        if stamp >= 0 and _BUILTIN_LIST_CACHE["key"] == stamp:
            return _BUILTIN_LIST_CACHE["data"]
    out = []
    if not _BUILTINS_DIR.is_dir():
        return out
    for path in sorted(_BUILTINS_DIR.glob("*.pine")):
        try:
            source = path.read_text(encoding="utf-8")
        except OSError:
            continue
        result = get_compiled(source)
        if not result.get("ok"):
            continue
        plots = result.get("plots", [])
        # Declaration-level overlay (indicator(overlay=true)) is authoritative;
        # drawing-only scripts have no plots to infer it from.
        overlay = bool(result.get("overlay")) or any(
            p.get("overlay") for p in plots)
        out.append({
            "name": path.stem,
            "title": result.get("title") or path.stem,
            "overlay": overlay,
            "source": source,
            "plots": plots,
            "inputsSchema": result.get("inputsSchema", []),
        })
    with _BUILTIN_LIST_LOCK:
        if stamp >= 0:
            _BUILTIN_LIST_CACHE["key"] = stamp
            _BUILTIN_LIST_CACHE["data"] = out
    return out


__all__ = ["run", "run_on_bars", "compile_source", "list_builtins",
           "Collector", "MAX_BARS", "TIMEOUT_SECONDS"]
