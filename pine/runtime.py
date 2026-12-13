"""Numpy-backed runtime primitives for the Pine engine.

Series are float64 arrays of length n (bar count); warmup/missing = NaN.
Boolean series are 0.0/1.0 float arrays. Python loops are acceptable for
inherently recursive indicators; windowed math is vectorized.
"""
import numpy as np

NA = float("nan")

# Sentinel for optional library-function parameters (defaults eval at call time).
MISSING = object()


class LibNS:
    """Attribute bag for an imported library namespace (``alias.fn()``).

    Also supports ``ns['name']`` because the transpiler emits member access
    as subscript for UDT fields and enum members alike.
    """

    def __init__(self, **kwargs):
        self.__dict__.update(kwargs)

    def __getitem__(self, key):
        try:
            return self.__dict__[key]
        except KeyError as exc:
            raise KeyError(key) from exc

    def __setitem__(self, key, value):
        self.__dict__[key] = value

    def __contains__(self, key):
        return key in self.__dict__


def lib_ns(**kwargs):
    return LibNS(**kwargs)


def error(message=""):
    """Pine ``runtime.error(msg)`` — abort script evaluation."""
    raise RuntimeError(str(message) if message is not None else "")


def obj_copy(x):
    """Shallow copy for array / map / chart.point / UDT (Pine ``.copy()``).

    Pine ``Type.copy(id)`` and ``chart.point.copy()`` are shallow: top-level
    fields are duplicated, nested objects/arrays are shared by reference.
    ``array.copy(id)`` is a new list with the same elements.
    """
    if x is None:
        return None
    if isinstance(x, dict):
        return dict(x)
    if isinstance(x, list):
        return list(x)
    if isinstance(x, tuple):
        return list(x)
    return x


# Call-site series buffers for ta.* inside methods (bar-loop path).
# key -> {"arr": float64 ndarray (capacity >= n), "n": written length}
_ta_site_bufs: dict = {}

# Lazy ta module function table (avoids a getattr per bar and the import
# cycle at module load).
_TA_FN_TABLE = None


def _ta_fn(fname):
    global _TA_FN_TABLE
    if _TA_FN_TABLE is None:
        from . import ta as _ta
        _TA_FN_TABLE = vars(_ta)
    return _TA_FN_TABLE.get(fname)


def clear_ta_site():
    """Reset call-site ta series state between script runs."""
    _ta_site_bufs.clear()


def ta_bar(fname, key, i, src, *params):
    """Evaluate ``ta.fname(src, *params)`` for bar ``i`` with call-site series.

    When ``src`` is already a full series array, vectorize and index at ``i``.
    When ``src`` is a scalar (UDT field / method local), accumulate into a
    per-call-site buffer keyed by ``key`` (overwrite at bar ``i``) so rolling
    windows see prior bars' values — Pine series semantics for method locals.

    The buffer is a preallocated growable float64 array: the legacy
    ``list[:i+1] -> np.asarray`` copy per bar was O(n) Python-object work on
    every bar (O(n²) allocation churn per run). The vectorized callee still
    sees the whole prefix, so results are byte-identical to the legacy path.
    """
    fn = _ta_fn(fname)
    if fn is None:
        raise RuntimeError(f"unknown ta.{fname}")
    ii = int(i) if i is not None else 0
    if isinstance(src, np.ndarray) and src.ndim >= 1 and src.shape[0] > 1:
        series = src if src.dtype == np.float64 else np.asarray(
            src, dtype=np.float64)
        out = fn(series, *params)
        if isinstance(out, tuple):
            return tuple(
                float(x[ii]) if isinstance(x, np.ndarray) else float(x)
                for x in out)
        if isinstance(out, np.ndarray):
            if out.ndim == 0:
                return float(out)
            idx = ii if ii < out.shape[0] else -1
            return float(out[idx])
        return out
    st = _ta_site_bufs.get(key)
    if st is None:
        st = {"arr": np.empty(64, dtype=np.float64), "n": 0}
        _ta_site_bufs[key] = st
    arr = st["arr"]
    if ii >= arr.shape[0]:
        grown = np.empty(max(ii + 1, arr.shape[0] * 2), dtype=np.float64)
        grown[:st["n"]] = arr[:st["n"]]
        st["arr"] = arr = grown
    # Write this bar's value (gap-fill NA when the loop jumps ahead).
    v = NA
    if src is not None:
        try:
            fv = float(src)
            if not np.isnan(fv):
                v = fv
        except (TypeError, ValueError):
            pass
    arr[ii] = v
    if ii >= st["n"]:
        if ii > st["n"]:
            arr[st["n"]:ii] = NA
        st["n"] = ii + 1
    out = fn(arr[:ii + 1], *params)
    if isinstance(out, tuple):
        return tuple(
            float(x[-1]) if isinstance(x, np.ndarray) and x.size else float(x)
            for x in out)
    if isinstance(out, np.ndarray):
        if out.size == 0:
            return NA
        return float(out[-1]) if out.ndim else float(out)
    return out


def isna(x):
    return np.isnan(x)


def first_valid(a):
    idx = np.flatnonzero(~np.isnan(a))
    return int(idx[0]) if len(idx) else None


def as_series(x, n):
    """Broadcast a scalar to a length-n float64 series; arrays pass through."""
    if isinstance(x, np.ndarray):
        return x.astype(np.float64, copy=False)
    a = np.empty(n, dtype=np.float64)
    a.fill(NA if x is None else float(x))
    return a


def new_series(n):
    """A fresh length-n float64 series pre-filled with NA (na).

    Per-bar (bar-loop) transpilation preallocates one of these per plot/output
    and per loop-scoped ``var`` history buffer, then fills ``arr[__i]`` as the
    bar loop advances.
    """
    a = np.empty(int(n), dtype=np.float64)
    a.fill(NA)
    return a


def is_scalar(x):
    """True when x is a Python/NumPy scalar (0-d), not a 1-d+ series.

    The bar-loop code path evaluates expressions to scalars; the shared rt
    helpers below use this to return a plain float instead of a 0-d array so
    ``__out[__i] = value`` stores cleanly.

    Object refs used by Pine v2 (``list`` arrays, ``dict`` UDT/line handles)
    are bar-scalars even though they define ``__len__``.
    """
    if isinstance(x, np.ndarray):
        return x.ndim == 0
    if isinstance(x, (str, bytes)):
        return True
    if isinstance(x, (list, dict)):
        return True
    return not hasattr(x, "__len__")


def shift(a, k=1):
    """Pine history operator: the value k bars back; NaN-filled start."""
    k = int(k)
    if k == 0:
        return a
    out = np.full_like(a, NA)
    if k < len(a):
        out[k:] = a[:-k]
    return out


def hist(arr, i, k):
    """Scalar history lookup for the bar-loop path: ``arr[i-k]`` or na.

    ``arr`` is an indexable series (a source, a hoisted ta.* temp, or a
    per-bar ``var`` history buffer); ``i`` is the current bar index and ``k``
    the (constant) look-back. Returns na when the target bar precedes the
    series start, matching the vectorized :func:`shift`.
    """
    j = int(i) - int(k)
    if j < 0:
        return NA
    v = arr[j]
    return NA if v is None else v


def hist_value(value, i, k):
    """History for a non-buffered value (e.g. method param ``array``).

    Only lookback 0 yields the live value; deeper history is na unless the
    caller maintains an explicit series buffer. Matches Pine when the series
    has no prior bars, and keeps ``x[0]`` equivalent to ``x``.
    """
    try:
        kk = int(k)
    except (TypeError, ValueError):
        return NA
    if kk == 0:
        return value
    return NA


def new_object_series(n):
    """A length-n object array pre-filled with None.

    Used by the bar-loop path to accumulate per-bar colour values (hex
    strings) before a single post-loop collector call.
    """
    a = np.empty(int(n), dtype=object)
    a.fill(None)
    return a


def truthy(x):
    """Pine scalar-condition test for `if`: na and 0 are false.

    Python treats NaN as truthy, so a bare ``if close - close:`` would be
    wrong. Pine booleans are 0.0/1.0 floats; na is false.
    """
    if x is None or x is False:
        return False
    if x is True:
        return True
    try:
        v = float(x)
    except (TypeError, ValueError):
        return bool(x)
    return v != 0.0 and not np.isnan(v)


def irange(start, stop, step=None):
    """Pine `for i = start to stop [by step]` — inclusive, auto-direction.

    ``for i = 1 to 5`` yields 1..5; ``for i = 5 to 1`` counts down 5..1.
    ``step`` is treated as a magnitude; direction follows start vs stop.
    """
    a = int(start)
    b = int(stop)
    if step is None:
        s = 1
    else:
        s = abs(int(step)) or 1
    if a <= b:
        return range(a, b + 1, s)
    return range(a, b - 1, -s)


def safe_div(num, den):
    """Division with Pine semantics: x/0 and x/na yield na, never inf/warn."""
    # Bar-loop (scalar) path: both operands 0-d -> return a plain float.
    if is_scalar(num) and is_scalar(den):
        nv, dv = float(num), float(den)
        if dv == 0.0 or np.isnan(dv) or np.isnan(nv):
            return NA
        return nv / dv
    num = np.asarray(num, dtype=np.float64)
    den = np.asarray(den, dtype=np.float64)
    shape = np.broadcast(num, den).shape
    out = np.full(shape, NA)
    ok = (den != 0) & ~np.isnan(den)
    np.divide(num, den, out=out, where=ok)
    return out


def build_sources(bars):
    """bars: ascending list of {t,o,h,l,c,v} dicts -> named source arrays."""
    n = len(bars)
    o = np.array([b["o"] for b in bars], dtype=np.float64)
    h = np.array([b["h"] for b in bars], dtype=np.float64)
    l = np.array([b["l"] for b in bars], dtype=np.float64)
    c = np.array([b["c"] for b in bars], dtype=np.float64)
    t = np.array([b["t"] for b in bars], dtype=np.float64)
    srcs = {
        "time": t,
        "open": o, "high": h, "low": l, "close": c,
        "volume": np.array([b["v"] for b in bars], dtype=np.float64),
        "hl2": (h + l) / 2.0,
        "hlc3": (h + l + c) / 3.0,
        "ohlc4": (o + h + l + c) / 4.0,
        "hlcc4": (h + l + c + c) / 4.0,
        "bar_index": np.arange(n, dtype=np.float64),
    }
    srcs.update(_calendar_sources(t))
    return srcs


_DOW_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday",
              "friday", "saturday"]


def _calendar_sources(t):
    """Calendar arrays derived from the bar timestamps (UTC, ms)."""
    import datetime as _dt
    n = len(t)
    if n == 0:
        empty = np.zeros(0)
        return {k: empty for k in (
            "time_close", "timenow", "last_bar_index", "last_bar_time",
            "year", "month", "weekofyear", "dayofmonth", "dayofyear",
            "dayofweek", "hour", "minute", "second")}
    dts = [_dt.datetime.fromtimestamp(float(x) / 1000.0, _dt.timezone.utc)
           for x in t]
    if n > 1:
        delta = float(t[-1] - t[-2])
    else:
        delta = 0.0
    now_ms = _dt.datetime.now(_dt.timezone.utc).timestamp() * 1000.0
    return {
        # Approximate bar close time: open + one bar interval.
        "time_close": t + delta,
        "timenow": np.full(n, now_ms),
        "last_bar_index": np.full(n, float(n - 1)),
        "last_bar_time": np.full(n, float(t[-1])),
        "year": np.array([d.year for d in dts], dtype=np.float64),
        "month": np.array([d.month for d in dts], dtype=np.float64),
        "weekofyear": np.array([d.isocalendar()[1] for d in dts],
                               dtype=np.float64),
        "dayofmonth": np.array([d.day for d in dts], dtype=np.float64),
        "dayofyear": np.array([d.timetuple().tm_yday for d in dts],
                              dtype=np.float64),
        # Pine dayofweek var compares against dayofweek.* string consts.
        "dayofweek": np.array([_DOW_NAMES[(d.weekday() + 1) % 7]
                               for d in dts], dtype=object),
        "hour": np.array([d.hour for d in dts], dtype=np.float64),
        "minute": np.array([d.minute for d in dts], dtype=np.float64),
        "second": np.array([d.second for d in dts], dtype=np.float64),
    }


# -- calendar / misc function forms (year(t), timestamp(...), math.random) ---

_CAL_PARTS = {
    "year": lambda d: d.year,
    "month": lambda d: d.month,
    "weekofyear": lambda d: d.isocalendar()[1],
    "dayofmonth": lambda d: d.day,
    "dayofyear": lambda d: d.timetuple().tm_yday,
    "dayofweek": lambda d: (d.weekday() + 1) % 7 + 1,  # 1=Sunday .. 7=Saturday
    "hour": lambda d: d.hour,
    "minute": lambda d: d.minute,
    "second": lambda d: d.second,
}


def _dt_part(t, part):
    """Calendar field of a millisecond timestamp (scalar or series, UTC)."""
    import datetime as _dt
    fn = _CAL_PARTS[part]
    if is_scalar(t):
        if isna(t):
            return NA
        return float(fn(_dt.datetime.fromtimestamp(float(t) / 1000.0,
                                                   _dt.timezone.utc)))
    arr = np.asarray(t, dtype=np.float64)
    out = np.full(arr.shape, NA)
    for idx in np.ndindex(arr.shape):
        v = arr[idx]
        if not np.isnan(v):
            out[idx] = float(fn(_dt.datetime.fromtimestamp(
                v / 1000.0, _dt.timezone.utc)))
    return out


def dt_year(t):
    return _dt_part(t, "year")


def dt_month(t):
    return _dt_part(t, "month")


def dt_weekofyear(t):
    return _dt_part(t, "weekofyear")


def dt_dayofmonth(t):
    return _dt_part(t, "dayofmonth")


def dt_dayofyear(t):
    return _dt_part(t, "dayofyear")


def dt_dayofweek(t):
    return _dt_part(t, "dayofweek")


def dt_hour(t):
    return _dt_part(t, "hour")


def dt_minute(t):
    return _dt_part(t, "minute")


def dt_second(t):
    return _dt_part(t, "second")


def timestamp(year, month=1, day=1, hour=0, minute=0, second=0):
    """Pine timestamp(): UTC milliseconds for a calendar date."""
    import datetime as _dt
    d = _dt.datetime(int(year), int(month), int(day),
                     int(hour), int(minute), int(second),
                     tzinfo=_dt.timezone.utc)
    return d.timestamp() * 1000.0


_run_context = {"n": 0, "mintick": 0.01}


def set_run_context(n=None, mintick=None):
    """Engine binds per-run context used by math.random / mintick helpers."""
    if n is not None:
        _run_context["n"] = int(n)
    if mintick is not None:
        _run_context["mintick"] = float(mintick)


def mrandom(lo=0.0, hi=1.0, seed=None):
    """math.random(): uniform series (vectorized) or scalar (bar-loop)."""
    if seed is not None and not (isinstance(seed, float) and np.isnan(seed)):
        np.random.seed(int(seed))
    try:
        lo = 0.0 if isna(lo) else float(lo)
        hi = 1.0 if isna(hi) else float(hi)
    except (TypeError, ValueError):
        lo, hi = 0.0, 1.0
    n = _run_context["n"]
    if n > 0:
        return np.random.uniform(lo, hi, n)
    return float(np.random.uniform(lo, hi))


def round_to_mintick(x):
    """math.round_to_mintick(): round to the symbol's minimum tick."""
    tick = _run_context["mintick"] or 0.01
    if is_scalar(x):
        if isna(x):
            return NA
        return round(float(x) / tick) * tick
    arr = np.asarray(x, dtype=np.float64)
    out = np.round(arr / tick) * tick
    out[np.isnan(arr)] = NA
    return out
