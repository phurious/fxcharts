"""Runtime object model for Pine v2: arrays, lines, labels, UDT factories.

Bound into the exec namespace as ``arr``, ``ln``, ``lb``, ``udt``. Lines/labels
are registered globally so the engine can snapshot them into ``drawings[]``.

Concurrency note: registries are process-global BY DESIGN (the engine
snapshots them post-run). Runs therefore hold :data:`RUN_LOCK` for their
stateful section — pure-Python script interpretation gains nothing from
thread parallelism under the GIL anyway.
"""
from __future__ import annotations

import datetime
import math
import re
import threading
from typing import Any

import numpy as np

NA = float("nan")

_line_seq = 0
_label_seq = 0
_poly_seq = 0
_box_seq = 0
_table_seq = 0
_linefill_seq = 0
_lines: dict[int, dict] = {}
_labels: dict[int, dict] = {}
_polylines: dict[int, dict] = {}
_boxes: dict[int, dict] = {}
_tables: dict[int, dict] = {}
_linefills: dict[int, dict] = {}

# TradingView garbage-collects drawings so at most ``max_*_count`` live
# objects remain (oldest are deleted). These mirror the TV defaults; the
# transpiler overrides them from ``indicator(max_*_count=…)``.
_LIMITS = {"line": 50, "label": 50, "box": 50, "polyline": 100}
_DEFAULT_LIMITS = dict(_LIMITS)

# Serialises one script run's stateful section (registries, ta call-site
# buffers, run context) per process. See module docstring.
RUN_LOCK = threading.RLock()


def set_limit(kind, n):
    try:
        _LIMITS[kind] = max(1, int(n))
    except (TypeError, ValueError):
        pass


def _evict(registry, kind):
    """Delete oldest live objects while the registry exceeds its limit."""
    limit = _LIMITS.get(kind, 50)
    while len(registry) > limit:
        oldest = next(iter(registry))
        registry[oldest]["_deleted"] = True
        del registry[oldest]


_DELETE_REGISTRY = {"line": None, "label": None, "box": None,
                    "polyline": None, "linefill": None}


def obj_delete(o):
    """Instance ``.delete()`` on any drawing object (or list of them)."""
    if isinstance(o, list):
        for item in o:
            obj_delete(item)
        return None
    if isinstance(o, dict):
        o["_deleted"] = True
        reg = _DELETE_REGISTRY.get(o.get("_kind"))
        if reg is not None:
            reg.pop(o.get("id"), None)
    return None


def _init_delete_registries():
    _DELETE_REGISTRY.update({
        "line": _lines, "label": _labels, "box": _boxes,
        "polyline": _polylines, "linefill": _linefills,
    })


def reset():
    global _line_seq, _label_seq, _poly_seq, _box_seq, _table_seq, _linefill_seq
    global _lines, _labels, _polylines, _boxes, _tables, _linefills
    _line_seq = 0
    _label_seq = 0
    _poly_seq = 0
    _box_seq = 0
    _table_seq = 0
    _linefill_seq = 0
    _lines = {}
    _labels = {}
    _polylines = {}
    _boxes = {}
    _tables = {}
    _linefills = {}
    # indicator(max_*_count=…) overrides must not leak into later runs.
    _LIMITS.clear()
    _LIMITS.update(_DEFAULT_LIMITS)
    _init_delete_registries()


_init_delete_registries()


def noop(*_a, **_k):
    return None


# ---------------------------------------------------------------------------
# Arrays — plain Python lists (scalar objects; never series-indexed).
# ---------------------------------------------------------------------------

class ArrayNs:
    def new_(self, size=0, initial_value=None):
        n = int(size or 0)
        if n <= 0:
            return []
        return [initial_value for _ in range(n)]

    new = new_

    def new_float(self, size=0, initial_value=NA):
        return self.new_(size, initial_value)

    def new_int(self, size=0, initial_value=0):
        return self.new_(size, initial_value)

    def new_bool(self, size=0, initial_value=False):
        return self.new_(size, initial_value)

    def new_string(self, size=0, initial_value=""):
        return self.new_(size, initial_value)

    def new_line(self, size=0, initial_value=None):
        return self.new_(size, initial_value)

    def new_label(self, size=0, initial_value=None):
        return self.new_(size, initial_value)

    def new_box(self, size=0, initial_value=None):
        return self.new_(size, initial_value)

    def push(self, id, value):
        if id is None:
            return
        id.append(value)

    def unshift(self, id, value):
        if id is None:
            return
        id.insert(0, value)

    def get(self, id, index):
        if id is None:
            return NA
        try:
            i = int(index)
            if i < 0 or i >= len(id):
                return NA
            return id[i]
        except (TypeError, ValueError):
            return NA

    def set(self, id, index, value):
        if id is None:
            return
        try:
            i = int(index)
            if 0 <= i < len(id):
                id[i] = value
        except (TypeError, ValueError):
            pass

    def size(self, id):
        if id is None:
            return 0
        return len(id)

    def pop(self, id):
        if id is None or not id:
            return NA
        return id.pop()

    def shift(self, id):
        if id is None or not id:
            return NA
        return id.pop(0)

    def clear(self, id):
        if id is not None:
            id.clear()

    def remove(self, id, index):
        if id is None:
            return NA
        try:
            i = int(index)
            if 0 <= i < len(id):
                return id.pop(i)
        except (TypeError, ValueError):
            pass
        return NA

    def first(self, id):
        if id is None or not id:
            return NA
        return id[0]

    def last(self, id):
        if id is None or not id:
            return NA
        return id[-1]

    def includes(self, id, value):
        if id is None:
            return False
        return value in id

    def indexof(self, id, value):
        if id is None:
            return -1
        try:
            return id.index(value)
        except ValueError:
            return -1

    def reverse(self, id):
        if id is not None:
            id.reverse()

    def copy(self, id):
        if id is None:
            return []
        # Defensive: mis-routed chart.point/UDT .copy() may land here.
        if isinstance(id, dict):
            return dict(id)
        return list(id)

    def join(self, id, separator=""):
        if id is None:
            return ""
        return str(separator).join(str(x) for x in id)

    def from_(self, *values):
        return list(values)

    from_values = from_

    @staticmethod
    def _nums(id):
        if id is None:
            return []
        out = []
        for x in id:
            if x is None:
                continue
            try:
                v = float(x)
            except (TypeError, ValueError):
                continue
            if math.isnan(v):
                continue
            out.append(v)
        return out

    def max(self, id):
        vals = self._nums(id)
        return max(vals) if vals else NA

    def min(self, id):
        vals = self._nums(id)
        return min(vals) if vals else NA

    def sum(self, id):
        vals = self._nums(id)
        return float(sum(vals)) if vals else NA

    def avg(self, id):
        vals = self._nums(id)
        return float(sum(vals) / len(vals)) if vals else NA

    def slice(self, id, index_from, index_to=None):
        if id is None:
            return []
        try:
            a = int(index_from)
        except (TypeError, ValueError):
            return []
        if index_to is None:
            return list(id[a:])
        try:
            b = int(index_to)
        except (TypeError, ValueError):
            return list(id[a:])
        return list(id[a:b])

    def insert(self, id, index, value):
        if id is None:
            return
        try:
            i = int(index)
        except (TypeError, ValueError):
            return
        if i < 0:
            i = 0
        if i > len(id):
            i = len(id)
        id.insert(i, value)

    def lastindexof(self, id, value):
        if id is None:
            return -1
        try:
            return len(id) - 1 - list(reversed(id)).index(value)
        except ValueError:
            return -1

    def concat(self, id1, id2):
        a = list(id1) if id1 else []
        b = list(id2) if id2 else []
        return a + b

    def fill(self, id, value, start=0, end=None):
        if id is None:
            return
        n = len(id)
        try:
            s = int(start)
        except (TypeError, ValueError):
            s = 0
        if s < 0:
            s = 0
        if end is None:
            e = n
        else:
            try:
                e = int(end)
            except (TypeError, ValueError):
                e = n
        if e > n:
            e = n
        for i in range(s, e):
            id[i] = value

    def range(self, id):
        vals = self._nums(id)
        if not vals:
            return NA
        return float(max(vals) - min(vals))

    def median(self, id):
        vals = self._nums(id)
        if not vals:
            return NA
        return float(np.median(vals))

    def mode(self, id):
        vals = self._nums(id)
        if not vals:
            return NA
        # Ties -> smallest value (TV parity).
        counts: dict[float, int] = {}
        for v in vals:
            counts[v] = counts.get(v, 0) + 1
        best = max(counts.values())
        cands = [v for v, c in counts.items() if c == best]
        return float(min(cands))

    def stdev(self, id, biased=True):
        vals = self._nums(id)
        if not vals:
            return NA
        arr = np.asarray(vals, dtype=float)
        if biased:
            return float(np.std(arr))
        return float(np.std(arr, ddof=1)) if len(arr) > 1 else NA

    def variance(self, id, biased=True):
        vals = self._nums(id)
        if not vals:
            return NA
        arr = np.asarray(vals, dtype=float)
        if biased:
            return float(np.var(arr))
        return float(np.var(arr, ddof=1)) if len(arr) > 1 else NA

    def covariance(self, id1, id2, biased=True):
        a = self._nums(id1)
        b = self._nums(id2)
        if not a or not b or len(a) != len(b):
            return NA
        arr_a = np.asarray(a, dtype=float)
        arr_b = np.asarray(b, dtype=float)
        if biased:
            return float(np.cov(arr_a, arr_b, ddof=0)[0, 1])
        return float(np.cov(arr_a, arr_b, ddof=1)[0, 1]) if len(a) > 1 else NA

    def standardize(self, id):
        vals = self._nums(id)
        if not vals:
            return []
        arr = np.asarray(vals, dtype=float)
        sd = float(np.std(arr))  # population stdev
        if sd == 0:
            return [0.0 for _ in vals]
        return [float((v - float(np.mean(arr))) / sd) for v in vals]

    def sort(self, id, order="ascending"):
        if id is None:
            return
        # NA-tolerant: NaN/None sort to the end in either direction.
        def _key(x):
            if x is None:
                return (2, 0.0)
            try:
                v = float(x)
            except (TypeError, ValueError):
                return (3, 0.0)
            if math.isnan(v):
                return (1, 0.0)
            return (0, -v if str(order) == "descending" else v)
        try:
            id.sort(key=_key)
        except TypeError:
            id.sort(reverse=(str(order) == "descending"))

    def sort_indices(self, id, order="ascending"):
        if id is None:
            return []
        n = len(id)

        def _key(i):
            x = id[i]
            if x is None:
                return (1, 0.0)
            try:
                v = float(x)
            except (TypeError, ValueError):
                return (2, 0.0)
            if math.isnan(v):
                return (1, 0.0)
            return (0, v if str(order) != "descending" else -v)
        return sorted(range(n), key=_key)

    def binary_search(self, id, value):
        if id is None:
            return -1
        try:
            target = float(value)
        except (TypeError, ValueError):
            return -1
        lo, hi = 0, len(id) - 1
        while lo <= hi:
            mid = (lo + hi) // 2
            try:
                mv = float(id[mid])
            except (TypeError, ValueError):
                return -1
            if mv == target:
                return mid
            if mv < target:
                lo = mid + 1
            else:
                hi = mid - 1
        return -1

    def binary_search_leftmost(self, id, value):
        if id is None:
            return -1
        try:
            target = float(value)
        except (TypeError, ValueError):
            return -1
        lo, hi, res = 0, len(id) - 1, -1
        while lo <= hi:
            mid = (lo + hi) // 2
            try:
                mv = float(id[mid])
            except (TypeError, ValueError):
                return -1
            if mv == target:
                res = mid
                hi = mid - 1
            elif mv < target:
                lo = mid + 1
            else:
                hi = mid - 1
        return res

    def binary_search_rightmost(self, id, value):
        if id is None:
            return -1
        try:
            target = float(value)
        except (TypeError, ValueError):
            return -1
        lo, hi, res = 0, len(id) - 1, -1
        while lo <= hi:
            mid = (lo + hi) // 2
            try:
                mv = float(id[mid])
            except (TypeError, ValueError):
                return -1
            if mv == target:
                res = mid
                lo = mid + 1
            elif mv < target:
                lo = mid + 1
            else:
                hi = mid - 1
        return res

    def every(self, id):
        if id is None:
            return True
        for x in id:
            if x is None:
                return False
            if isinstance(x, float) and math.isnan(x):
                return False
            if not x:
                return False
        return True

    def some(self, id):
        if id is None:
            return False
        for x in id:
            if x is None:
                continue
            if isinstance(x, float) and math.isnan(x):
                continue
            if x:
                return True
        return False

    def abs(self, id):
        if id is None:
            return []
        out = []
        for x in id:
            if x is None:
                out.append(NA)
                continue
            try:
                v = float(x)
            except (TypeError, ValueError):
                out.append(x)
                continue
            out.append(abs(v) if not math.isnan(v) else NA)
        return list(out)

    def new_color(self, size=0, initial_value=None):
        n = int(size or 0)
        if n <= 0:
            return []
        iv = initial_value if initial_value is not None else NA
        return [iv for _ in range(n)]

    def new_table(self, size=0, initial_value=None):
        n = int(size or 0)
        if n <= 0:
            return []
        iv = initial_value if initial_value is not None else None
        return [iv for _ in range(n)]

    def new_linefill(self, size=0, initial_value=None):
        n = int(size or 0)
        if n <= 0:
            return []
        iv = initial_value if initial_value is not None else None
        return [iv for _ in range(n)]


# ---------------------------------------------------------------------------
# Maps — plain Python dicts (scalar objects; never series-indexed).
# ---------------------------------------------------------------------------

class MapNs:
    def new_(self, * _a, **_k):
        return {}

    new = new_

    def put(self, id, key, value):
        if id is None:
            return
        id[key] = value

    def get(self, id, key):
        if id is None:
            return NA
        return id.get(key, NA)

    def contains(self, id, key):
        if id is None:
            return False
        return key in id

    def remove(self, id, key):
        if id is None:
            return NA
        return id.pop(key, NA)

    def clear(self, id):
        if id is not None:
            id.clear()

    def size(self, id):
        if id is None:
            return 0
        return len(id)

    def keys(self, id):
        if id is None:
            return []
        return list(id.keys())

    def values(self, id):
        if id is None:
            return []
        return list(id.values())

    def copy(self, id):
        if id is None:
            return {}
        return dict(id)

    def put_all(self, id, keys, values):
        if id is None:
            return
        ks = list(keys) if keys else []
        vs = list(values) if values else []
        for i, k in enumerate(ks):
            id[k] = vs[i] if i < len(vs) else None


# ---------------------------------------------------------------------------
# Lines
# ---------------------------------------------------------------------------

def _as_num(x, default=0.0):
    if x is None:
        return default
    try:
        f = float(x)
        if math.isnan(f):
            return default
        return f
    except (TypeError, ValueError):
        return default


def _color_str(c, default="#2962ff"):
    if c is None:
        return default
    if isinstance(c, str):
        return c
    return default


class LineNs:
    def new(self, *args, **kwargs):
        """TV overloads:
        line.new(x1, y1, x2, y2, xloc, extend, color, style, width, ...)
        line.new(point1, point2, xloc, extend, color, style, width, ...)
        """
        kw = dict(kwargs)
        a = list(args)
        if a and isinstance(a[0], dict) and a[0].get("_kind") == "chart.point":
            p1 = a[0]
            p2 = a[1] if len(a) > 1 and isinstance(a[1], dict) else {}
            rest = a[2:]
            xloc = kw.pop("xloc", rest[0] if len(rest) > 0 else "bar_index")
            extend = kw.pop("extend", rest[1] if len(rest) > 1 else "none")
            color = kw.pop("color", rest[2] if len(rest) > 2 else None)
            style = kw.pop("style", rest[3] if len(rest) > 3 else "solid")
            width = kw.pop("width", rest[4] if len(rest) > 4 else 1)
            xloc = xloc or "bar_index"
            if str(xloc) == "bar_time":
                x1 = p1.get("time", p1.get("index", 0))
                x2 = p2.get("time", p2.get("index", 0))
            else:
                x1 = p1.get("index", p1.get("time", 0))
                x2 = p2.get("index", p2.get("time", 0))
            y1 = p1.get("price", NA)
            y2 = p2.get("price", NA)
        else:
            x1 = a[0] if len(a) > 0 else kw.pop("x1", 0)
            y1 = a[1] if len(a) > 1 else kw.pop("y1", NA)
            x2 = a[2] if len(a) > 2 else kw.pop("x2", 0)
            y2 = a[3] if len(a) > 3 else kw.pop("y2", NA)
            xloc = kw.pop("xloc", a[4] if len(a) > 4 else "bar_index")
            extend = kw.pop("extend", a[5] if len(a) > 5 else "none")
            color = kw.pop("color", a[6] if len(a) > 6 else None)
            style = kw.pop("style", a[7] if len(a) > 7 else "solid")
            width = kw.pop("width", a[8] if len(a) > 8 else 1)
        global _line_seq
        _line_seq += 1
        lid = _line_seq
        obj = {
            "_kind": "line",
            "id": lid,
            "x1": _as_num(x1),
            "y1": _as_num(y1),
            "x2": _as_num(x2),
            "y2": _as_num(y2),
            "xloc": str(xloc or "bar_index"),
            "extend": str(extend or "none"),
            "color": _color_str(color),
            "width": int(width or 1),
            "style": str(style or "solid"),
            "_deleted": False,
        }
        _lines[lid] = obj
        _evict(_lines, 'line')
        return obj

    def set_xy1(self, id, x, y):
        o = self._obj(id)
        if o:
            o["x1"] = _as_num(x)
            o["y1"] = _as_num(y)

    def set_xy2(self, id, x, y):
        o = self._obj(id)
        if o:
            o["x2"] = _as_num(x)
            o["y2"] = _as_num(y)

    def set_x1(self, id, x):
        o = self._obj(id)
        if o:
            o["x1"] = _as_num(x)

    def set_y1(self, id, y):
        o = self._obj(id)
        if o:
            o["y1"] = _as_num(y)

    def set_x2(self, id, x):
        o = self._obj(id)
        if o:
            o["x2"] = _as_num(x)

    def set_y2(self, id, y):
        o = self._obj(id)
        if o:
            o["y2"] = _as_num(y)

    def set_color(self, id, color):
        o = self._obj(id)
        if o:
            o["color"] = _color_str(color)

    def set_width(self, id, width):
        o = self._obj(id)
        if o:
            o["width"] = int(width or 1)

    def set_style(self, id, style):
        o = self._obj(id)
        if o:
            o["style"] = str(style or "solid")

    def set_extend(self, id, extend):
        o = self._obj(id)
        if o:
            o["extend"] = str(extend or "none")

    def delete(self, id, **_k):
        if isinstance(id, list):  # TV: line.delete(array) deletes each
            for o in id:
                self.delete(o)
            return None
        o = self._obj(id)
        if o:
            o["_deleted"] = True
            _lines.pop(o["id"], None)

    def get_x1(self, id):
        o = self._obj(id)
        return o["x1"] if o else NA

    def get_y1(self, id):
        o = self._obj(id)
        return o["y1"] if o else NA

    def get_x2(self, id):
        o = self._obj(id)
        return o["x2"] if o else NA

    def get_y2(self, id):
        o = self._obj(id)
        return o["y2"] if o else NA

    def get_price(self, id, x=None, **_k):
        """Linear interpolate price at bar x between endpoints."""
        o = self._obj(id)
        if not o:
            return NA
        x1, y1, x2, y2 = o["x1"], o["y1"], o["x2"], o["y2"]
        if x is None:
            return y2
        try:
            xf = float(x)
            if x2 == x1:
                return y1
            t = (xf - float(x1)) / (float(x2) - float(x1))
            return float(y1) + t * (float(y2) - float(y1))
        except (TypeError, ValueError):
            return NA

    def set_xy(self, id, x1, y1, x2, y2):
        o = self._obj(id)
        if o:
            o["x1"] = _as_num(x1)
            o["y1"] = _as_num(y1)
            o["x2"] = _as_num(x2)
            o["y2"] = _as_num(y2)

    def set_xloc(self, id, xloc):
        o = self._obj(id)
        if o:
            o["xloc"] = str(xloc or "bar_index")

    def _apply_point(self, o, point, which):
        """Map a chart.point dict onto the relevant x/y for one endpoint."""
        if not isinstance(point, dict):
            return
        xloc = o.get("xloc") or "bar_index"
        if str(xloc) == "bar_time":
            x = point.get("time", point.get("index", 0))
        else:
            x = point.get("index", point.get("time", 0))
        y = point.get("price", NA)
        if which == 1:
            o["x1"] = _as_num(x)
            o["y1"] = _as_num(y)
        else:
            o["x2"] = _as_num(x)
            o["y2"] = _as_num(y)

    def set_first_point(self, id, point):
        o = self._obj(id)
        if o:
            self._apply_point(o, point, 1)

    def set_second_point(self, id, point):
        o = self._obj(id)
        if o:
            self._apply_point(o, point, 2)

    def copy(self, id, **_k):  # force_overlay accepted, no-op in backtest
        o = self._obj(id)
        if not o:
            return None
        global _line_seq
        _line_seq += 1
        lid = _line_seq
        obj = dict(o)
        obj["id"] = lid
        obj["_deleted"] = False
        _lines[lid] = obj
        _evict(_lines, 'line')
        return obj

    def all(self, **_k):
        return [o for o in list(_lines.values()) if not o.get("_deleted")]

    def _obj(self, id):
        if id is None:
            return None
        if isinstance(id, dict) and id.get("_kind") == "line":
            return None if id.get("_deleted") else id
        try:
            return _lines.get(int(id))
        except (TypeError, ValueError):
            return None


class LabelNs:
    def new(self, *args, **kwargs):
        """TV overloads:
        label.new(x, y, text, xloc, yloc, color, style, textcolor, size, ...)
        label.new(point, text, xloc, yloc, color, style, textcolor, size, ...)
        """
        global _label_seq
        # Fast path: positional x, y — the hot loop in drawing-heavy scripts.
        if args and not (isinstance(args[0], dict)
                         and args[0].get("_kind") == "chart.point"):
            a = args
            kw = kwargs
            x = a[0]
            y = a[1] if len(a) > 1 else kw.get("y", NA)
            text = a[2] if len(a) > 2 else kw.get("text", "")
            _label_seq += 1
            lid = _label_seq
            if type(x) is not float:
                x = _as_num(x)
            if type(y) is not float:
                y = _as_num(y)
            color = kw.get("color", a[5] if len(a) > 5 else None)
            textcolor = kw.get("textcolor", a[7] if len(a) > 7 else None)
            obj = {
                "_kind": "label",
                "id": lid,
                "x": x,
                "y": y,
                "text": text if type(text) is str else (
                    "" if text is None else str(text)),
                "xloc": str(kw.get("xloc", a[3] if len(a) > 3 else None)
                            or "bar_index"),
                "yloc": str(kw.get("yloc", a[4] if len(a) > 4 else None)
                            or "price"),
                "color": color if isinstance(color, str) else "#2962ff",
                "textcolor": (textcolor if isinstance(textcolor, str)
                              else "#ffffff"),
                "style": str(kw.get("style", a[6] if len(a) > 6 else None)
                             or "label_left"),
                "size": str(kw.get("size", a[8] if len(a) > 8 else None)
                            or "normal"),
                "tooltip": str(kw.get("tooltip", a[10] if len(a) > 10
                                      else "") or ""),
                "_deleted": False,
            }
            _labels[lid] = obj
            _evict(_labels, 'label')
            return obj
        kw = dict(kwargs)
        a = list(args)
        yloc = kw.pop("yloc", "price")
        tooltip = kw.pop("tooltip", None)
        if a and isinstance(a[0], dict) and a[0].get("_kind") == "chart.point":
            pt = a[0]
            rest = a[1:]
            # text may be positional rest[0] or kw; skip if next is xloc-like
            text = kw.pop("text", None)
            if text is None and rest and isinstance(rest[0], str) and rest[0] not in (
                    "bar_index", "bar_time", "price", "abovebar", "belowbar"):
                text = rest.pop(0)
            elif text is None and rest and not isinstance(rest[0], str):
                # numeric second arg is not text
                pass
            text = "" if text is None else text
            xloc = kw.pop("xloc", rest[0] if len(rest) > 0 else "bar_index")
            if len(rest) > 1 and "yloc" not in kwargs:
                yloc = rest[1]
            color = kw.pop("color", rest[2] if len(rest) > 2 else None)
            style = kw.pop("style", rest[3] if len(rest) > 3 else "label_left")
            textcolor = kw.pop("textcolor", rest[4] if len(rest) > 4 else None)
            size = kw.pop("size", rest[5] if len(rest) > 5 else "normal")
            xloc = xloc or "bar_index"
            if str(xloc) == "bar_time":
                x = pt.get("time", pt.get("index", 0))
            else:
                x = pt.get("index", pt.get("time", 0))
            y = pt.get("price", NA)
        else:
            x = a[0] if len(a) > 0 else kw.pop("x", 0)
            y = a[1] if len(a) > 1 else kw.pop("y", NA)
            text = kw.pop("text", a[2] if len(a) > 2 else "")
            xloc = kw.pop("xloc", a[3] if len(a) > 3 else "bar_index")
            if len(a) > 4 and "yloc" not in kwargs:
                yloc = a[4]
            color = kw.pop("color", a[5] if len(a) > 5 else None)
            style = kw.pop("style", a[6] if len(a) > 6 else "label_left")
            textcolor = kw.pop("textcolor", a[7] if len(a) > 7 else None)
            size = kw.pop("size", a[8] if len(a) > 8 else "normal")
            if len(a) > 10:
                tooltip = a[10]
        _label_seq += 1
        lid = _label_seq
        obj = {
            "_kind": "label",
            "id": lid,
            "x": _as_num(x),
            "y": _as_num(y),
            "text": "" if text is None else str(text),
            "xloc": str(xloc or "bar_index"),
            "yloc": str(yloc or "price"),
            "color": _color_str(color, "#2962ff"),
            "textcolor": _color_str(textcolor, "#ffffff"),
            "style": str(style or "label_left"),
            "size": str(size or "normal"),
            "tooltip": "" if tooltip is None else str(tooltip),
            "_deleted": False,
        }
        _labels[lid] = obj
        _evict(_labels, 'label')
        return obj

    def set_style(self, id, style):
        o = self._obj(id)
        if o:
            o["style"] = str(style or "label_left")

    def set_size(self, id, size):
        o = self._obj(id)
        if o:
            o["size"] = str(size or "normal")

    def set_tooltip(self, id, tooltip):
        o = self._obj(id)
        if o:
            o["tooltip"] = "" if tooltip is None else str(tooltip)

    def set_xy(self, id, x, y):
        o = self._obj(id)
        if o:
            o["x"] = _as_num(x)
            o["y"] = _as_num(y)

    def set_x(self, id, x):
        o = self._obj(id)
        if o:
            o["x"] = _as_num(x)

    def set_y(self, id, y):
        o = self._obj(id)
        if o:
            o["y"] = _as_num(y)

    def set_text(self, id, text):
        o = self._obj(id)
        if o:
            o["text"] = "" if text is None else str(text)

    def set_color(self, id, color):
        o = self._obj(id)
        if o:
            o["color"] = _color_str(color)

    def set_textcolor(self, id, color):
        o = self._obj(id)
        if o:
            o["textcolor"] = _color_str(color)

    def get_text(self, id):
        o = self._obj(id)
        return o.get("text", "") if o else ""

    def get_x(self, id):
        o = self._obj(id)
        return o["x"] if o else NA

    def get_y(self, id):
        o = self._obj(id)
        return o["y"] if o else NA

    def set_point(self, id, point):
        o = self._obj(id)
        if not o or not isinstance(point, dict):
            return
        xloc = o.get("xloc") or "bar_index"
        if str(xloc) == "bar_time":
            o["x"] = _as_num(point.get("time", point.get("index", 0)))
        else:
            o["x"] = _as_num(point.get("index", point.get("time", 0)))
        o["y"] = _as_num(point.get("price", NA))

    def set_xloc(self, id, xloc):
        o = self._obj(id)
        if o:
            o["xloc"] = str(xloc or "bar_index")

    def set_yloc(self, id, yloc):
        o = self._obj(id)
        if o:
            o["yloc"] = str(yloc or "price")

    def set_textalign(self, id, align):
        o = self._obj(id)
        if o:
            o["text_align"] = align

    def set_text_font_family(self, id, family):
        o = self._obj(id)
        if o:
            o["text_font_family"] = family

    def set_text_formatting(self, id, fmt):
        o = self._obj(id)
        if o:
            o["text_formatting"] = fmt

    def copy(self, id, **_k):  # force_overlay accepted, no-op in backtest
        o = self._obj(id)
        if not o:
            return None
        global _label_seq
        _label_seq += 1
        lid = _label_seq
        obj = dict(o)
        obj["id"] = lid
        obj["_deleted"] = False
        _labels[lid] = obj
        _evict(_labels, 'label')
        return obj

    def all(self, **_k):
        return [o for o in list(_labels.values()) if not o.get("_deleted")]

    def delete(self, id, **_k):
        if isinstance(id, list):  # TV: label.delete(array) deletes each
            for o in id:
                self.delete(o)
            return None
        o = self._obj(id)
        if o:
            o["_deleted"] = True
            _labels.pop(o["id"], None)

    def _obj(self, id):
        if id is None:
            return None
        if isinstance(id, dict) and id.get("_kind") == "label":
            return None if id.get("_deleted") else id
        try:
            return _labels.get(int(id))
        except (TypeError, ValueError):
            return None


class UdtNs:
    """Holds synthesised UDT constructors: udt.new_fractal() etc."""

    def __init__(self):
        self._ctors: dict[str, Any] = {}

    def register(self, name, fields):
        """fields: list of (field_name, default_value_or_callable).

        Callables are evaluated at construction time so series defaults like
        ``float o = open`` read the current bar after ``__i`` is live.

        ``Type.new(a, b)`` / ``Type.new(field=a)`` apply positional args in
        field order, then kwargs by field name.
        """
        field_names = tuple(k for k, _v in fields)

        def factory(*args, __defaults=tuple(fields), __names=field_names,
                    __type=name, **kwargs):
            out = {"__type__": __type}
            for k, v in __defaults:
                out[k] = v() if callable(v) else v
            for i, val in enumerate(args):
                if i < len(__names):
                    out[__names[i]] = val
            for k, val in kwargs.items():
                if k in out or k in __names:
                    out[k] = val
            return out
        self._ctors[name] = factory
        setattr(self, f"new_{name}", factory)

    def new(self, name, *args, **kwargs):
        fn = self._ctors.get(name)
        if fn is None:
            return {}
        return fn(*args, **kwargs)


def _x_to_time(x, xloc, times):
    """Convert line/label x to unix ms/seconds matching ``times`` units."""
    if times is None or len(times) == 0:
        return int(_as_num(x))
    if str(xloc) == "bar_time":
        try:
            xv = float(x)
        except (TypeError, ValueError):
            xv = float("nan")
        # Real bar timestamps are large; tiny/zero values are missing times
        # from chart.point.from_index — fall back to index lookup.
        if xv == xv and abs(xv) >= len(times):
            return int(xv)
        x = xv if xv == xv else 0
        xloc = "bar_index"
    try:
        i = int(round(float(x)))
    except (TypeError, ValueError):
        return int(times[0])
    n = len(times)
    if i < 0:
        i = 0
    if i >= n:
        i = n - 1
    return int(times[i])


def serialize_drawings(times):
    out = []
    for o in list(_lines.values()):
        if o.get("_deleted"):
            continue
        xloc = o.get("xloc") or "bar_index"
        ext = o.get("extend") or "none"
        kind = "trendline"
        if ext in ("right", "left", "both"):
            kind = "extended" if ext == "both" else "ray"
        out.append({
            "id": f"ln_{o['id']}",
            "kind": kind,
            "t1": _x_to_time(o["x1"], xloc, times),
            "price1": float(o["y1"]),
            "t2": _x_to_time(o["x2"], xloc, times),
            "price2": float(o["y2"]),
            "color": o.get("color") or "#2962ff",
            "width": int(o.get("width") or 1),
            "style": o.get("style") or "solid",
            "extend": ext,
        })
    for o in list(_labels.values()):
        if o.get("_deleted"):
            continue
        xloc = o.get("xloc") or "bar_index"
        out.append({
            "id": f"lb_{o['id']}",
            "kind": "label",
            "t": _x_to_time(o["x"], xloc, times),
            "price": float(o["y"]),
            "text": o.get("text") or "",
            "color": o.get("color") or "#2962ff",
            "textcolor": o.get("textcolor") or "#ffffff",
            "style": o.get("style") or "label_left",
            "size": o.get("size") or "normal",
        })
    for o in list(_polylines.values()):
        if o.get("_deleted"):
            continue
        xloc = o.get("xloc") or "bar_index"
        pts = []
        for p in o.get("points") or []:
            if not isinstance(p, dict):
                continue
            if str(xloc) == "bar_time":
                tx = p.get("time", p.get("index", 0))
                pts.append({
                    "t": _x_to_time(tx, "bar_time", times),
                    "price": float(p.get("price", NA) or 0),
                })
            else:
                pts.append({
                    "t": _x_to_time(p.get("index", p.get("time", 0)), xloc, times),
                    "price": float(p.get("price", NA) or 0),
                })
        if len(pts) >= 2:
            out.append({
                "id": f"pl_{o['id']}",
                "kind": "polyline",
                "points": pts,
                "color": o.get("color") or "#2962ff",
                "width": int(o.get("width") or 1),
                "style": o.get("style") or "solid",
                "curved": bool(o.get("curved")),
                "closed": bool(o.get("closed")),
            })
    for o in list(_boxes.values()):
        if o.get("_deleted"):
            continue
        xloc = o.get("xloc") or "bar_index"
        out.append({
            "id": f"bx_{o['id']}",
            "kind": "box",
            "t1": _x_to_time(o["left"], xloc, times),
            "price1": float(o["top"]),
            "t2": _x_to_time(o["right"], xloc, times),
            "price2": float(o["bottom"]),
            "color": o.get("border_color") or "#2962ff",
            "bgcolor": o.get("bgcolor"),
            "width": int(o.get("border_width") or 1),
            "style": o.get("border_style") or "solid",
            "extend": o.get("extend") or "none",
            "text": o.get("text") or "",
        })
    for o in list(_linefills.values()):
        if o.get("_deleted"):
            continue
        l1 = o.get("line1")
        l2 = o.get("line2")
        if not isinstance(l1, dict) or not isinstance(l2, dict):
            continue
        if l1.get("_deleted") or l2.get("_deleted"):
            continue
        xloc1 = l1.get("xloc") or "bar_index"
        xloc2 = l2.get("xloc") or "bar_index"
        out.append({
            "id": f"lf_{o['id']}",
            "kind": "linefill",
            "t1": _x_to_time(l1["x1"], xloc1, times),
            "price1": float(l1["y1"]),
            "t2": _x_to_time(l1["x2"], xloc1, times),
            "price2": float(l1["y2"]),
            "t3": _x_to_time(l2["x1"], xloc2, times),
            "price3": float(l2["y1"]),
            "t4": _x_to_time(l2["x2"], xloc2, times),
            "price4": float(l2["y2"]),
            "color": o.get("color") or "#2962ff",
        })
    for o in list(_tables.values()):
        if o.get("_deleted"):
            continue
        cells = {}
        for (col, row), cell in (o.get("cells") or {}).items():
            if not isinstance(cell, dict):
                cells[f"{col},{row}"] = {"text": str(cell)}
                continue
            cells[f"{col},{row}"] = {
                "text": cell.get("text", ""),
                "text_color": cell.get("text_color"),
                "bgcolor": cell.get("bgcolor"),
                "width": cell.get("width"),
                "height": cell.get("height"),
                "text_size": cell.get("text_size"),
                "text_halign": cell.get("text_halign"),
                "text_valign": cell.get("text_valign"),
                "tooltip": cell.get("tooltip"),
            }
        out.append({
            "id": f"tbl_{o['id']}",
            "kind": "table",
            "position": o.get("position") or "top_right",
            "columns": int(o.get("columns") or 1),
            "rows": int(o.get("rows") or 1),
            "cells": cells,
            "bgcolor": o.get("bgcolor"),
            "border_color": o.get("border_color"),
            "border_width": o.get("border_width"),
            "frame_color": o.get("frame_color"),
            "frame_width": o.get("frame_width"),
            "merges": list(o.get("merges") or []),
        })
    return out


class StrNs:
    def tostring(self, value, format_string=None, **_k):
        if value is None:
            return "NaN"
        if isinstance(value, float) and math.isnan(value):
            return "NaN"
        if format_string is None:
            return str(value)
        fmt = str(format_string)
        try:
            if set(fmt) <= set("0.#"):
                # Pine-style numeric mask e.g. '00' / '0.00'
                width = fmt.count("0") + fmt.count("#")
                if "." in fmt:
                    dec = len(fmt.split(".", 1)[1])
                    return f"{float(value):0{width}.{dec}f}"
                return f"{int(float(value)):0{width}d}"
            return fmt.format(value)
        except Exception:
            return str(value)

    def tonumber(self, value, **_k):
        try:
            return float(value)
        except (TypeError, ValueError):
            return NA

    def format(self, fmt, *args, **_k):
        try:
            return str(fmt).format(*args)
        except Exception:
            return str(fmt)

    def length(self, value):
        return len(str(value or ""))

    def contains(self, source, str_to_find):
        return str(str_to_find) in str(source or "")

    def startswith(self, source, str_to_find):
        return str(source or "").startswith(str(str_to_find))

    def endswith(self, source, str_to_find):
        return str(source or "").endswith(str(str_to_find))

    def substring(self, source, begin_pos, end_pos=None):
        s = str(source or "")
        if end_pos is None:
            return s[int(begin_pos):]
        return s[int(begin_pos):int(end_pos)]

    def replace(self, source, target, replacement, occurrence=0):
        s = str(source or "")
        t, r = str(target), str(replacement)
        if int(occurrence or 0) == 0:
            return s.replace(t, r)
        return s.replace(t, r, int(occurrence))

    def lower(self, source):
        return str(source or "").lower()

    def upper(self, source):
        return str(source or "").upper()

    def trim(self, source):
        return str(source or "").strip()

    def match(self, source, regex):
        s = str(source or "")
        try:
            m = re.search(str(regex), s)
        except re.error:
            return None
        return m.group(0) if m else None

    def pos(self, source, substring):
        try:
            return str(source or "").index(str(substring))
        except ValueError:
            return -1

    def repeat(self, source, repeat, separator=""):
        s = str(source or "")
        rep = int(repeat or 0)
        if rep <= 0:
            return ""
        sep = str(separator or "")
        return sep.join([s] * rep)

    def replace_all(self, source, target, replacement):
        return self.replace(source, target, replacement)

    def split(self, source, separator):
        return str(source or "").split(str(separator))

    def format_time(self, time_ms, format="yyyy-MM-dd HH:mm:ss", timezone="UTC"):
        try:
            ms = float(time_ms)
        except (TypeError, ValueError):
            return ""
        dt = datetime.datetime.utcfromtimestamp(ms / 1000.0)
        fmt = str(format or "yyyy-MM-dd HH:mm:ss")
        # Pine token -> strftime token mapping (longest first to avoid
        # prefix collisions e.g. MM vs M).
        mapping = [
            ("yyyy", "%Y"),
            ("yy", "%y"),
            ("MM", "%m"),
            ("dd", "%d"),
            ("HH", "%H"),
            ("mm", "%M"),
            ("ss", "%S"),
        ]
        out = fmt
        for pine_tok, strftime_tok in mapping:
            out = out.replace(pine_tok, strftime_tok)
        try:
            return dt.strftime(out)
        except Exception:
            return str(dt)


class TableNs:
    def new(self, position="top_right", columns=1, rows=1, **_k):
        global _table_seq
        _table_seq += 1
        tid = _table_seq
        obj = {
            "_kind": "table", "id": tid,
            "position": str(position or "top_right"),
            "columns": int(columns or 1), "rows": int(rows or 1),
            "cells": {},
            "bgcolor": None,
            "border_color": None,
            "border_width": None,
            "frame_color": None,
            "frame_width": None,
            "merges": [],
            "_deleted": False,
        }
        # Optional styling kwargs from Pine's table.new().
        for k in ("bgcolor", "border_color", "border_width",
                  "frame_color", "frame_width"):
            if k in _k and _k[k] is not None:
                obj[k] = _color_str(_k[k]) if "color" in k else _k[k]
        _tables[tid] = obj
        return obj

    def cell(self, table_id=None, column=0, row=0, text="", **_k):
        if isinstance(table_id, dict):
            cells = table_id.setdefault("cells", {})
            key = (int(column), int(row))
            cell = cells.get(key)
            if cell is None or not isinstance(cell, dict):
                cell = {}
                cells[key] = cell
            cell["text"] = "" if text is None else str(text)
            for k in ("width", "height", "text_size", "text_color",
                      "text_halign", "text_valign", "tooltip",
                      "text_font_family", "text_formatting"):
                if k in _k and _k[k] is not None:
                    cell[k] = _color_str(_k[k]) if k == "text_color" else _k[k]
        return table_id

    def _cell(self, table, column, row):
        if not isinstance(table, dict):
            return None
        cells = table.setdefault("cells", {})
        key = (int(column), int(row))
        if key not in cells or not isinstance(cells[key], dict):
            cells[key] = {}
        return cells[key]

    def _cell_set(self, table, column, row, key, value, color=False):
        cell = self._cell(table, column, row)
        if cell is not None:
            cell[key] = _color_str(value) if color and value is not None else value

    def cell_set_bgcolor(self, table, column, row, color):
        self._cell_set(table, column, row, "bgcolor", color, color=True)

    def cell_set_height(self, table, column, row, height):
        self._cell_set(table, column, row, "height", height)

    def cell_set_text(self, table, column, row, text):
        self._cell_set(table, column, row, "text",
                       "" if text is None else str(text))

    def cell_set_text_color(self, table, column, row, color):
        self._cell_set(table, column, row, "text_color", color, color=True)

    def cell_set_text_font_family(self, table, column, row, family):
        self._cell_set(table, column, row, "text_font_family", family)

    def cell_set_text_formatting(self, table, column, row, fmt):
        self._cell_set(table, column, row, "text_formatting", fmt)

    def cell_set_text_halign(self, table, column, row, align):
        self._cell_set(table, column, row, "text_halign", align)

    def cell_set_text_size(self, table, column, row, size):
        self._cell_set(table, column, row, "text_size", size)

    def cell_set_text_valign(self, table, column, row, align):
        self._cell_set(table, column, row, "text_valign", align)

    def cell_set_tooltip(self, table, column, row, tooltip):
        self._cell_set(table, column, row, "tooltip",
                       "" if tooltip is None else str(tooltip))

    def cell_set_width(self, table, column, row, width):
        self._cell_set(table, column, row, "width", width)

    def merge_cells(self, table, start_col, start_row, end_col, end_row):
        if not isinstance(table, dict):
            return
        table.setdefault("merges", []).append({
            "start_col": int(start_col), "start_row": int(start_row),
            "end_col": int(end_col), "end_row": int(end_row),
        })

    def set_bgcolor(self, table, color):
        if isinstance(table, dict):
            table["bgcolor"] = _color_str(color) if color is not None else None

    def set_border_color(self, table, color):
        if isinstance(table, dict):
            table["border_color"] = _color_str(color) if color is not None else None

    def set_border_width(self, table, width):
        if isinstance(table, dict):
            table["border_width"] = width

    def set_frame_color(self, table, color):
        if isinstance(table, dict):
            table["frame_color"] = _color_str(color) if color is not None else None

    def set_frame_width(self, table, width):
        if isinstance(table, dict):
            table["frame_width"] = width

    def set_position(self, table, position):
        if isinstance(table, dict):
            table["position"] = str(position or "top_right")

    def all(self, **_k):
        return [o for o in list(_tables.values()) if not o.get("_deleted")]

    def clear(self, table_id=None, **_k):
        if isinstance(table_id, dict):
            table_id["cells"] = {}
        return table_id

    def delete(self, table_id=None, **_k):
        if isinstance(table_id, dict):
            table_id["_deleted"] = True
            _tables.pop(table_id.get("id"), None)
        return None


class BoxNs:
    def new(self, left=0, top=0, right=0, bottom=0, border_color=None,
            border_width=1, border_style="solid", extend="none",
            xloc="bar_index", bgcolor=None, text="", **_k):
        global _box_seq
        _box_seq += 1
        bid = _box_seq
        obj = {
            "_kind": "box", "id": bid,
            "left": _as_num(left), "top": _as_num(top),
            "right": _as_num(right), "bottom": _as_num(bottom),
            "border_color": _color_str(border_color, "#2962ff"),
            "border_width": int(border_width or 1),
            "border_style": str(border_style or "solid"),
            "extend": str(extend or "none"),
            "xloc": str(xloc or "bar_index"),
            "bgcolor": _color_str(bgcolor, "#2962ff") if bgcolor is not None else None,
            "text": "" if text is None else str(text),
            "_deleted": False,
        }
        for k, v in _k.items():
            if k not in obj and not str(k).startswith("force"):
                obj[k] = v
        _boxes[bid] = obj
        _evict(_boxes, 'box')
        return obj

    def delete(self, id, **_k):
        if isinstance(id, dict):
            id["_deleted"] = True
            _boxes.pop(id.get("id"), None)
        return None

    def copy(self, id, **_k):
        if not isinstance(id, dict) or id.get("_deleted"):
            return None
        global _box_seq
        _box_seq += 1
        bid = _box_seq
        obj = dict(id)
        obj["id"] = bid
        obj["_deleted"] = False
        _boxes[bid] = obj
        _evict(_boxes, 'box')
        return obj

    def get_bottom(self, id):
        return id["bottom"] if isinstance(id, dict) else NA

    def get_left(self, id):
        return id["left"] if isinstance(id, dict) else NA

    def get_right(self, id):
        return id["right"] if isinstance(id, dict) else NA

    def get_top(self, id):
        return id["top"] if isinstance(id, dict) else NA

    def set_bottom(self, id, v):
        if isinstance(id, dict):
            id["bottom"] = _as_num(v)

    def set_left(self, id, v):
        if isinstance(id, dict):
            id["left"] = _as_num(v)

    def set_right(self, id, v):
        if isinstance(id, dict):
            id["right"] = _as_num(v)

    def set_top(self, id, v):
        if isinstance(id, dict):
            id["top"] = _as_num(v)

    def set_top_left_point(self, id, point):
        if isinstance(id, dict) and isinstance(point, dict):
            xloc = id.get("xloc") or "bar_index"
            if str(xloc) == "bar_time":
                id["left"] = _as_num(point.get("time", point.get("index", 0)))
            else:
                id["left"] = _as_num(point.get("index", point.get("time", 0)))
            id["top"] = _as_num(point.get("price", NA))

    def set_bottom_right_point(self, id, point):
        if isinstance(id, dict) and isinstance(point, dict):
            xloc = id.get("xloc") or "bar_index"
            if str(xloc) == "bar_time":
                id["right"] = _as_num(point.get("time", point.get("index", 0)))
            else:
                id["right"] = _as_num(point.get("index", point.get("time", 0)))
            id["bottom"] = _as_num(point.get("price", NA))

    def set_border_style(self, id, style):
        if isinstance(id, dict):
            id["border_style"] = str(style or "solid")

    def set_text_color(self, id, color):
        if isinstance(id, dict):
            id["text_color"] = _color_str(color)

    def set_text_size(self, id, size):
        if isinstance(id, dict):
            id["text_size"] = size

    def set_text_halign(self, id, align):
        if isinstance(id, dict):
            id["text_halign"] = align

    def set_text_valign(self, id, align):
        if isinstance(id, dict):
            id["text_valign"] = align

    def set_text_wrap(self, id, wrap):
        if isinstance(id, dict):
            id["text_wrap"] = wrap

    def set_text_font_family(self, id, family):
        if isinstance(id, dict):
            id["text_font_family"] = family

    def set_text_formatting(self, id, fmt):
        if isinstance(id, dict):
            id["text_formatting"] = fmt

    def set_xloc(self, id, xloc):
        if isinstance(id, dict):
            id["xloc"] = str(xloc or "bar_index")

    def all(self, **_k):
        return [o for o in list(_boxes.values()) if not o.get("_deleted")]

    def set_lefttop(self, id, left, top):
        if isinstance(id, dict):
            id["left"], id["top"] = _as_num(left), _as_num(top)

    def set_rightbottom(self, id, right, bottom):
        if isinstance(id, dict):
            id["right"], id["bottom"] = _as_num(right), _as_num(bottom)

    def set_bgcolor(self, id, color):
        if isinstance(id, dict):
            id["bgcolor"] = _color_str(color)

    def set_border_color(self, id, color):
        if isinstance(id, dict):
            id["border_color"] = _color_str(color)

    def set_border_width(self, id, width):
        if isinstance(id, dict):
            id["border_width"] = int(width or 1)

    def set_extend(self, id, extend):
        if isinstance(id, dict):
            id["extend"] = str(extend or "none")

    def set_text(self, id, text):
        if isinstance(id, dict):
            id["text"] = "" if text is None else str(text)


class PolylineNs:
    def new(self, points=None, curved=False, closed=False, xloc="bar_index",
            line_color=None, fill_color=None, line_style="solid",
            line_width=1, **_k):
        global _poly_seq
        _poly_seq += 1
        pid = _poly_seq
        # Accept TV aliases color/style/width
        if line_color is None:
            line_color = _k.get("color")
        if line_style in (None, "solid") and _k.get("line_style") is not None:
            line_style = _k.get("line_style")
        if line_width == 1 and _k.get("line_width") is not None:
            line_width = _k.get("line_width")
        obj = {
            "_kind": "polyline",
            "id": pid,
            "points": list(points or []),
            "curved": bool(curved),
            "closed": bool(closed),
            "xloc": str(xloc or "bar_index"),
            "color": _color_str(line_color),
            "fill": _color_str(fill_color) if fill_color is not None else None,
            "style": str(line_style or "solid"),
            "width": int(line_width or 1),
            "_deleted": False,
        }
        _polylines[pid] = obj
        _evict(_polylines, 'polyline')
        return obj

    def delete(self, id, **_k):
        if isinstance(id, list):  # TV: polyline.delete(array) deletes each
            for o in id:
                self.delete(o)
            return None
        if isinstance(id, dict):
            id["_deleted"] = True
            _polylines.pop(id.get("id"), None)
        return None

    def copy(self, id, **_k):
        if not isinstance(id, dict):
            return None
        return self.new(
            points=[dict(p) if isinstance(p, dict) else p
                    for p in id.get("points") or []],
            curved=id.get("curved", False), closed=id.get("closed", False),
            xloc=id.get("xloc", "bar_index"), line_color=id.get("color"),
            fill_color=id.get("fill"), line_style=id.get("style", "solid"),
            line_width=id.get("width", 1))

    def size(self, id=None, **_k):
        if isinstance(id, list):
            return len(id)
        return len(self.all())

    def all(self, **_k):
        return [o for o in list(_polylines.values()) if not o.get("_deleted")]


class LinefillNs:
    def new(self, line1=None, line2=None, color=None, **_k):
        global _linefill_seq
        _linefill_seq += 1
        lfid = _linefill_seq
        obj = {
            "_kind": "linefill", "id": lfid,
            "line1": line1, "line2": line2,
            "color": _color_str(color), "_deleted": False,
        }
        _linefills[lfid] = obj
        return obj

    def delete(self, id, **_k):
        if isinstance(id, dict):
            id["_deleted"] = True
            _linefills.pop(id.get("id"), None)
        return None

    def set_color(self, id, color):
        if isinstance(id, dict):
            id["color"] = _color_str(color)

    def get_line1(self, id):
        if isinstance(id, dict):
            return id.get("line1")
        return None

    def get_line2(self, id):
        if isinstance(id, dict):
            return id.get("line2")
        return None

    def all(self, **_k):
        return [o for o in list(_linefills.values()) if not o.get("_deleted")]


class ChartNs:
    def point(self, *args, **kwargs):
        """chart.point / chart.point.new(time, index, price) or from fields.

        Also accepts 2-arg ``from_index(index, price)`` form used heavily by
        zigzag libraries (``chart.point.from_index(bar, value)``).
        """
        if len(args) >= 3:
            t, idx, price = args[0], args[1], args[2]
        elif len(args) == 2:
            # from_index(index, price) — time left 0/na until resolve
            t, idx, price = kwargs.get("time", 0), args[0], args[1]
        elif len(args) == 1 and isinstance(args[0], dict):
            return dict(args[0])
        else:
            t = kwargs.get("time", kwargs.get("t", 0))
            idx = kwargs.get("index", kwargs.get("bar_index", 0))
            price = kwargs.get("price", kwargs.get("y", NA))
        return {
            "_kind": "chart.point",
            "time": _as_num(t),
            "index": _as_num(idx),
            "price": _as_num(price),
        }

    def from_index(self, index, price):
        return self.point(index, price)

    def from_time(self, time, price):
        return {
            "_kind": "chart.point",
            "time": _as_num(time),
            "index": _as_num(0),
            "price": _as_num(price),
        }

    def copy(self, p):
        if p is None:
            return None
        if isinstance(p, dict):
            return dict(p)
        return p

    new = point  # chart.point.new alias via ChartNs if bound oddly


def build_namespaces():
    """Fresh object bags for one script run (registries cleared)."""
    reset()
    return (
        ArrayNs(), MapNs(), LineNs(), LabelNs(), UdtNs(),
        BoxNs(), PolylineNs(), LinefillNs(), StrNs(), TableNs(), ChartNs(),
    )


class TickerNs:
    """ticker.* — ticker-id string builders.

    The engine runs a single symbol per invocation, so these are identity
    builders: they compose/normalize the ticker string but cannot fetch a
    different dataset.
    """

    def new(self, prefix="", exchange="", *_, **__):
        return f"{exchange}:{prefix}" if exchange else str(prefix)

    def standard(self, symbol="", *_, **__):
        return symbol

    def heikinashi(self, symbol="", *_, **__):
        return symbol

    def renko(self, symbol="", *_, **__):
        return symbol

    def linebreak(self, symbol="", *_, **__):
        return symbol

    def kagi(self, symbol="", *_, **__):
        return symbol

    def pointfigure(self, symbol="", *_, **__):
        return symbol

    def range(self, symbol="", *_, **__):  # noqa: A003 - Pine name
        return symbol

    def modify(self, symbol="", *_, **__):
        return symbol

    def inherit(self, symbol="", *_, **__):
        return symbol

    def from_tv_symbol(self, symbol="", *_, **__):
        return symbol

    def from_pine_id(self, symbol="", *_, **__):
        return symbol


def dyn_copy(obj):
    """Pine ``.copy()`` — receiver-type dispatch for drawings vs containers.

    Arrays/maps/UDTs/chart.points get a plain shallow copy; line/label/box
    drawing dicts get a *registered* copy so the duplicate renders.
    """
    if isinstance(obj, list):
        return list(obj)
    if isinstance(obj, dict):
        kind = obj.get("_kind")
        if kind == "line":
            return _SHARED_LINE_NS.copy(obj)
        if kind == "label":
            return _SHARED_LABEL_NS.copy(obj)
        if kind == "box":
            return _SHARED_BOX_NS.copy(obj)
        if kind == "polyline":
            return _SHARED_POLY_NS.copy(obj)
        return dict(obj)
    return obj


_SHARED_LINE_NS = LineNs()
_SHARED_LABEL_NS = LabelNs()
_SHARED_BOX_NS = BoxNs()
_SHARED_POLY_NS = PolylineNs()
