"""Transpile the validated Pine AST into executable Python source.

Strategy (v1): vectorized numpy transpilation. Every Pine value becomes a
numpy float64 series (length ``n``) or a Python scalar; every ta.* / math.*
call maps to the corresponding vectorized runtime function. This covers the
whole functional/expression subset used by the ten bundled builtins.

The emitted module defines a single entry point::

    def __pine_main__(__ns):
        <bind sources, inputs, helpers from __ns>
        <user function defs>
        <body statements>

The engine (see ``engine.py``) supplies ``__ns`` with the runtime shims the
emitted code references: ``ta`` (indicators), ``m`` (math namespace), ``rt``
(runtime primitives), ``out`` (output collector), ``inp`` (resolved inputs),
the named source arrays, ``n`` (bar count) and ``cnew`` (colour helper).

``compile_source`` is the public facade producing the ``/api/pine/compile``
payload; it never raises on Pine errors, returning them as structured
``{line, col, message}`` records instead.
"""
from __future__ import annotations

import builtins as _py_builtins
import math

from . import ast_nodes as A
from .analyze import needs_bar_loop
from .errors import PineError, PineSyntaxError, PineUnsupportedError
from .inputs import BUILDERS
from .parser import parse
from .validate import validate

# ---------------------------------------------------------------------------
# Constants: named colours and member-style enums resolved at transpile time.
# ---------------------------------------------------------------------------

# TradingView standard named colours -> #RRGGBB.
COLORS = {
    "aqua": "#00bcd4", "black": "#363a45", "blue": "#2962ff",
    "fuchsia": "#e040fb", "gray": "#787b86", "grey": "#787b86",
    "green": "#4caf50", "lime": "#00e676", "maroon": "#880e4f",
    "navy": "#311b92", "olive": "#808000", "orange": "#ff9800",
    "purple": "#9c27b0", "red": "#f23645", "silver": "#b2b5be",
    "teal": "#008080", "white": "#ffffff", "yellow": "#ffeb3b",
}

# Member enum constants -> the plain string the collector understands.
MEMBER_CONSTANTS = {
    ("plot", "style_line"): "line",
    ("plot", "style_stepline"): "stepline",
    ("plot", "style_histogram"): "histogram",
    ("plot", "style_cross"): "cross",
    ("plot", "style_area"): "area",
    ("plot", "style_columns"): "columns",
    ("plot", "style_circles"): "circles",
    ("plot", "style_linebr"): "linebr",
    ("hline", "style_solid"): "solid",
    ("hline", "style_dotted"): "dotted",
    ("hline", "style_dashed"): "dashed",
    ("location", "abovebar"): "abovebar",
    ("location", "belowbar"): "belowbar",
    ("location", "top"): "top",
    ("location", "bottom"): "bottom",
    ("location", "absolute"): "absolute",
    ("shape", "xcross"): "xcross",
    ("shape", "cross"): "cross",
    ("shape", "circle"): "circle",
    ("shape", "triangleup"): "triangleup",
    ("shape", "triangledown"): "triangledown",
    ("shape", "arrowup"): "arrowup",
    ("shape", "arrowdown"): "arrowdown",
    ("shape", "labelup"): "labelup",
    ("shape", "labeldown"): "labeldown",
    ("shape", "flag"): "flag",
    ("shape", "diamond"): "diamond",
    ("shape", "square"): "square",
    ("size", "tiny"): "tiny", ("size", "small"): "small",
    ("size", "normal"): "normal", ("size", "large"): "large",
    ("size", "huge"): "huge", ("size", "auto"): "auto",
    ("extend", "none"): "none",
    ("extend", "right"): "right",
    ("extend", "left"): "left",
    ("extend", "both"): "both",
    ("xloc", "bar_index"): "bar_index",
    ("xloc", "bar_time"): "bar_time",
    ("line", "style_solid"): "solid",
    ("line", "style_dashed"): "dashed",
    ("line", "style_dotted"): "dotted",
    ("format", "price"): "price",
    ("format", "volume"): "volume",
    ("format", "percent"): "percent",
    ("format", "mintick"): "mintick",
    ("chart", "bg_color"): "#131722",
    ("chart", "fg_color"): "#d1d4dc",
    ("label", "style_label_up"): "label_up",
    ("label", "style_label_down"): "label_down",
    ("label", "style_label_left"): "label_left",
    ("label", "style_label_right"): "label_right",
    ("label", "style_label_center"): "label_center",
    ("label", "style_label_lower_left"): "label_lower_left",
    ("label", "style_label_lower_right"): "label_lower_right",
    ("label", "style_label_upper_left"): "label_upper_left",
    ("label", "style_label_upper_right"): "label_upper_right",
    ("label", "style_text_outline"): "text_outline",
    ("label", "style_none"): "none",
    ("label", "style_xcross"): "xcross",
    ("label", "style_cross"): "cross",
    ("label", "style_triangleup"): "triangleup",
    ("label", "style_triangledown"): "triangledown",
    ("label", "style_flag"): "flag",
    ("label", "style_circle"): "circle",
    ("label", "style_arrowup"): "arrowup",
    ("label", "style_arrowdown"): "arrowdown",
    ("label", "style_diamond"): "diamond",
    ("label", "style_square"): "square",
    ("label", "style_labelup"): "labelup",
    ("label", "style_labeldown"): "labeldown",
    ("yloc", "price"): "price",
    ("yloc", "abovebar"): "abovebar",
    ("yloc", "belowbar"): "belowbar",
    ("display", "none"): "none",
    ("display", "all"): "all",
    ("display", "data_window"): "data_window",
    ("display", "pane"): "pane",
    ("display", "price_scale"): "price_scale",
    ("display", "status_line"): "status_line",
    ("position", "top_left"): "top_left",
    ("position", "top_center"): "top_center",
    ("position", "top_right"): "top_right",
    ("position", "middle_left"): "middle_left",
    ("position", "middle_center"): "middle_center",
    ("position", "middle_right"): "middle_right",
    ("position", "bottom_left"): "bottom_left",
    ("position", "bottom_center"): "bottom_center",
    ("position", "bottom_right"): "bottom_right",
    # barstate.* is per-bar — special-cased in _e_Member, not a constant.
    ("math", "pi"): math.pi,
    ("math", "e"): math.e,
    ("math", "phi"): 1.618033988749895,
    ("math", "rphi"): 0.6180339887498949,
    ("strategy", "long"): 1,
    ("strategy", "short"): -1,
    ("strategy", "flat"): 0,
    ("format", "inherit"): "inherit",
}

# Source names Pine exposes directly (bound as locals from __ns).
SOURCE_NAMES = {
    "open", "high", "low", "close", "volume",
    "hl2", "hlc3", "ohlc4", "hlcc4", "time", "bar_index",
    "time_close", "timenow", "last_bar_index", "last_bar_time",
    "year", "month", "weekofyear", "dayofmonth", "dayofyear",
    "dayofweek", "hour", "minute", "second",
}

# math.* names routed to the pine_math namespace object bound as ``m``.
_MATH_UNARY = {"abs", "ceil", "floor", "sqrt", "exp", "log", "log10",
               "sign", "cos", "sin", "tan", "acos", "asin", "atan",
               "todegrees", "toradians", "log2"}
_MATH_OTHER = {"max", "min", "avg", "pow", "round", "sum"}

# Bare (unqualified) function names Pine allows without a namespace prefix.
_BARE_FUNCS = {
    "nz": "m.nz", "na": "m.na_", "fixnan": "m.fixnan",
    "abs": "m.abs", "max": "m.max", "min": "m.min",
    "round": "m.round", "pow": "m.pow", "sqrt": "m.sqrt",
    "sign": "m.sign", "log": "m.log",
    "int": "int", "float": "float", "bool": "bool", "str": "str",
    "alertcondition": "out.alertcondition",
    "alert": "rt.noop",
}

_ARRAY_METHODS = {
    "new": "new_", "new_float": "new_float", "new_int": "new_int",
    "new_bool": "new_bool", "new_string": "new_string",
    "new_line": "new_line", "new_label": "new_label", "new_box": "new_box",
    "push": "push", "unshift": "unshift", "get": "get", "set": "set",
    "size": "size", "pop": "pop", "shift": "shift", "clear": "clear",
    "remove": "remove", "first": "first", "last": "last",
    "includes": "includes", "indexof": "indexof", "reverse": "reverse",
    "copy": "copy", "join": "join", "from": "from_",
    "max": "max", "min": "min", "sum": "sum", "avg": "avg", "slice": "slice",
    # v6 parity additions
    "insert": "insert", "lastindexof": "lastindexof", "concat": "concat",
    "fill": "fill", "range": "range", "median": "median", "mode": "mode",
    "stdev": "stdev", "variance": "variance", "covariance": "covariance",
    "standardize": "standardize", "sort": "sort",
    "sort_indices": "sort_indices", "binary_search": "binary_search",
    "binary_search_leftmost": "binary_search_leftmost",
    "binary_search_rightmost": "binary_search_rightmost",
    "every": "every", "some": "some", "abs": "abs",
    "new_color": "new_color", "new_table": "new_table",
    "new_linefill": "new_linefill",
}

_MAP_METHODS = {
    "new": "new_", "put": "put", "get": "get", "contains": "contains",
    "remove": "remove", "clear": "clear", "size": "size",
    "keys": "keys", "values": "values",
    "copy": "copy", "put_all": "put_all",
}

_LINE_METHODS = {
    "new", "set_xy1", "set_xy2", "set_x1", "set_y1", "set_x2", "set_y2",
    "set_color", "set_width", "set_style", "set_extend", "delete",
    "get_x1", "get_y1", "get_x2", "get_y2", "get_price",
    "set_xy", "set_xloc", "set_first_point", "set_second_point", "all",
}

_LABEL_METHODS = {
    "new", "set_xy", "set_x", "set_y", "set_text", "set_color",
    "set_textcolor", "set_style", "set_size", "set_tooltip", "delete",
    "get_text", "get_x", "get_y", "set_point", "set_xloc", "set_yloc",
    "set_textalign", "set_text_font_family", "set_text_formatting", "all",
}

_BOX_METHODS = {
    "new", "delete", "set_lefttop", "set_rightbottom", "set_bgcolor",
    "set_border_color", "set_border_width", "set_extend", "set_text",
    "get_bottom", "get_left", "get_right", "get_top",
    "set_bottom", "set_left", "set_right", "set_top",
    "set_top_left_point", "set_bottom_right_point", "set_border_style",
    "set_text_color", "set_text_size", "set_text_halign", "set_text_valign",
    "set_text_wrap", "set_text_font_family", "set_text_formatting",
    "set_xloc", "all",
}

_POLYLINE_METHODS = {
    "new", "delete", "all", "copy", "size",
}

# Namespace roots whose `.all` member yields the live-object registry array.
_ALL_NS = {"label": "_lb", "line": "_ln", "box": "_box",
           "polyline": "_pl", "table": "_tbl"}

# Methods callable in instance form on strings ("…".format(x), s.trim()).
_STR_INSTANCE_METHODS = {
    "format", "length", "contains", "startswith", "endswith", "substring",
    "replace", "replace_all", "lower", "upper", "trim", "match", "pos",
    "repeat", "split", "tonumber", "tostring", "format_time",
}

_LINEFILL_METHODS = {
    "new", "delete", "set_color", "get_line1", "get_line2", "all",
}

# Output collector call names -> collector method.
_OUTPUTS = {
    "plot", "plotshape", "plotchar", "plotcandle", "plotbar", "plotarrow",
    "hline", "fill", "bgcolor", "barcolor",
}

# Roots that are namespaces, not method receivers (``obj.meth`` sugar).
_NS_ROOTS = {
    "ta", "math", "color", "array", "line", "label", "box", "map",
    "matrix", "str", "ticker", "timeframe", "request", "strategy",
    "input", "syminfo", "barstate", "session", "runtime", "chart",
    "table", "polyline", "linefill",
    "m", "rt", "out", "inp", "cnew", "_arr", "_map", "_ln", "_lb", "_udt",
    "_box", "_pl", "_lf", "_str", "_tbl", "_chart",
    "log", "currency", "dayofweek", "order", "scale", "text", "font",
    "adjustment", "barmerge",
    "_mtx", "_log", "_sym", "_tick",
}

_PLOT_STYLE_TO_TYPE = {
    "line": "line", "stepline": "line", "linebr": "line",
    "histogram": "histogram", "columns": "histogram",
    "area": "area", "cross": "cross", "circles": "circles",
}

# ta.* functions Pine calls with OHLCV read implicitly from the chart, but
# whose ta.py signatures require those sources as explicit positional args.
# Value = (source_idents_to_inject, insert_index).  insert_index None means
# prepend before the user's positional args; an int splices at that position.
_TA_IMPLICIT = {
    "tr_":        (("high", "low", "close"), None),
    "atr":        (("high", "low", "close"), None),
    "wpr":        (("high", "low", "close"), None),
    "sar":        (("high", "low", "close"), None),
    "supertrend": (("high", "low", "close"), None),
    "vwap":       (("volume", "time"), 1),      # ta.vwap(src) -> vwap(src, volume, time)
    "mfi":        (("volume",), 1),             # ta.mfi(src, length) -> mfi(src, volume, length)
    "adx":            (("high", "low", "close"), None),
    "smi":            (("high", "low", "close"), None),
    "ci_ss":          (("high", "low", "close"), None),
    "zl_psar":        (("high", "low", "close"), None),
    "zl_smi":         (("high", "low", "close"), None),
    "zl_chop":        (("high", "low", "close"), None),
    "atr_pct_rank":   (("high", "low", "close"), None),
    "zl_vol_ratio":   (("high", "low", "close"), None),
    # ta.pivothigh(left, right) / ta.pivotlow(left, right) default source
    "pivothigh":      (("high",), None),
    "pivotlow":       (("low",), None),
    # v6 parity additions (ta.py signatures carry OHLCV explicitly)
    "accdist":  (("high", "low", "close", "volume"), None),
    "dmi":      (("high", "low", "close"), 2),
    "iii":      (("high", "low", "close", "volume"), 1),
    "kc":       (("high", "low", "close"), 3),
    "kcw":      (("high", "low", "close"), 3),
    "wad":      (("high", "low", "close"), None),
    "wvad":     (("open", "high", "low", "close", "volume"), None),
    "nvi":      (("close", "volume"), None),
    "pvi":      (("close", "volume"), None),
    "pvt":      (("close", "volume"), None),
    "obv":      (("close", "volume"), None),
}

# Pine ta.* names that map to a differently-named ta.py function.
_TA_RENAME = {"tr": "tr_"}


class TranspileResult:
    """The product of :func:`transpile`."""

    def __init__(self, python_source, inputs_schema, plots, overlay=False):
        self.python_source = python_source
        self.inputs_schema = inputs_schema
        self.plots = plots
        self.overlay = overlay


class Transpiler:
    def __init__(self, module: A.Module, bindings=None):
        self.module = module
        # dependency-ordered (alias, path, lib_module) from load_import_graph
        self.bindings = list(bindings or [])
        self.inputs_schema = []      # ordered schema entries with ids
        self.plots = []              # plot metadata for the compile payload
        self._input_counter = 0
        self._plot_counter = 0
        self._lines = []
        self._indent = 0
        self._overlay = self._decl_overlay(module.decl)
        # -- bar-loop (stateful) transpilation state -------------------
        self._loop = False           # True while emitting inside the bar loop
        self._in_func = False        # True while emitting a user/lib function body
        self._series = set()         # names read as arrays -> NAME[__i]
        self._scalar_names = set()   # names read as per-bar scalars
        self._var_names = set()      # var/varip names (inited before loop)
        self._lazy_var_names = set() # var RHS needs bar-loop locals → once-init
        self._preloop_scalar_names = set()  # input/const scalars emitted pre-loop
        self._hist_scalars = set()   # scalar names needing a history buffer
        self._ta_temps = {}          # vectorized ta.* emit-string -> temp name
        self._ta_counter = 0
        self._pre_loop_alloc = []    # output/colour buffer allocations (loop)
        self._deferred_outputs = []  # post-loop collector calls (loop mode)
        self._udt_names = set()      # registered UDT type names
        self._const_env = {}         # top-level const name -> python value
        self._func_names = set()     # user function names
        self._lib_aliases = {a for a, _, _ in self.bindings}
        self._lib_type_map = {}      # "alias.Type" -> mangled udt name
        self._udt_rename = {}        # local type name -> mangled (lib emit)
        self._fn_rename = {}         # local func name -> mangled (lib emit)
        self._lib_seq = 0
        self._methods = {}           # method name -> list[(py_name, nparams)]
        self._input_nodes = {}       # id(Call) -> (input_id, entry)
        self._tmp_counter = 0
        self._sid_counter = 0        # Pine var call-site ids inside functions
        self._fn_var_names = set()   # var names while emitting a func body
        self._fn_var_key = None      # python name of current func (for store)
        self._funcs_with_var = set() # pine func/method names that use var
        self._seed_const_env()
        self._index_funcs_with_var()

    def _fresh(self, prefix="__t"):
        self._tmp_counter += 1
        return f"{prefix}{self._tmp_counter}"

    def _next_sid(self):
        self._sid_counter += 1
        return self._sid_counter

    @staticmethod
    def _collect_var_names(body):
        """Names declared ``var`` / ``varip`` anywhere in a statement list."""
        names = []

        def walk(stmts):
            for s in stmts or []:
                if isinstance(s, A.Assign) and s.mode in ("var", "varip"):
                    names.append(s.name)
                elif isinstance(s, A.StmtList):
                    walk(s.stmts)
                elif isinstance(s, A.If):
                    walk(s.body)
                    walk(s.orelse)
                elif isinstance(s, (A.For, A.ForIn, A.While)):
                    walk(s.body)
                elif isinstance(s, A.Switch):
                    for _pat, b in (s.cases or []):
                        walk(b)

        walk(body)
        return names

    def _index_funcs_with_var(self):
        """Record which function/method names contain ``var`` declarations."""
        found = set()

        def check(mod):
            if mod is None:
                return
            for s in getattr(mod, "body", None) or []:
                if isinstance(s, A.FuncDef) and self._collect_var_names(s.body):
                    found.add(s.name)

        check(self.module)
        for _a, _p, mod in self.bindings:
            check(mod)
        self._funcs_with_var = found

    def _seed_const_env(self):
        """Fold simple top-level assigns so input.* can resolve idents."""
        for s in self.module.body:
            self._seed_const_stmt(s)

    def _seed_const_stmt(self, s):
        if isinstance(s, A.StmtList):
            for x in s.stmts:
                self._seed_const_stmt(x)
            return
        if isinstance(s, A.Assign) and s.mode in ("init", "var", "varip"):
            try:
                self._const_env[s.name] = self._const(s.expr)
            except PineError:
                pass

    # -- helpers ----------------------------------------------------------
    def _decl_overlay(self, decl):
        if decl is None:
            return False
        val = decl.kwargs.get("overlay")
        if isinstance(val, A.Bool):
            return bool(val.value)
        return False

    def _emit(self, line):
        self._lines.append("    " * self._indent + line)

    def _next_input_id(self):
        i = self._input_counter
        self._input_counter += 1
        return f"in_{i}"

    def _next_plot_id(self):
        i = self._plot_counter
        self._plot_counter += 1
        return f"p_{i}"

    # -- static constant folding (for input builders + colours) ----------
    def _const(self, node):
        """Evaluate a node to a Python constant, or raise if it isn't one."""
        if isinstance(node, A.Num):
            v = node.value
            return int(v) if v == int(v) else v
        if isinstance(node, A.Str):
            return node.value
        if isinstance(node, A.Bool):
            return bool(node.value)
        if isinstance(node, A.Color):
            return node.value
        if isinstance(node, A.ArrayLit):
            return [self._const(e) for e in node.elements]
        if isinstance(node, A.Ident):
            if node.name in self._const_env:
                return self._const_env[node.name]
            # e.g. input.source(close, ...) -> the source NAME
            return node.name
        if isinstance(node, A.Member):
            base, attr = self._member_parts(node)
            if base == "color" and attr in COLORS:
                return COLORS[attr]
            key = (base, attr)
            if key in MEMBER_CONSTANTS:
                return MEMBER_CONSTANTS[key]
            # Enum member (Theme.DARK / ut.Theme.DARK) → member name string
            if attr and all(p.isidentifier() for p in attr.split(".")):
                return attr.split(".")[-1]
        if isinstance(node, A.Na):
            return None
        if isinstance(node, A.Unary) and node.op == "-":
            inner = self._const(node.operand)
            if isinstance(inner, (int, float)):
                return -inner
        if isinstance(node, A.Binary) and node.op in ("+", "-", "*", "/"):
            a = self._const(node.left)
            b = self._const(node.right)
            if node.op == "+" and isinstance(a, str) and isinstance(b, str):
                return a + b
            if isinstance(a, (int, float)) and isinstance(b, (int, float)):
                if node.op == "+":
                    return a + b
                if node.op == "-":
                    return a - b
                if node.op == "*":
                    return a * b
                if b == 0:
                    raise PineUnsupportedError(
                        "division by zero in constant", node.line, node.col)
                return a / b
        if isinstance(node, A.Call) and node.name == "color.new":
            if node.args:
                base = self._const(node.args[0])
            elif "color" in node.kwargs:
                base = self._const(node.kwargs["color"])
            else:
                base = "#000000"
            if len(node.args) > 1:
                transp = self._const(node.args[1])
            elif "transp" in node.kwargs:
                transp = self._const(node.kwargs["transp"])
            else:
                transp = 0
            return _apply_alpha(base, transp)
        if isinstance(node, A.Call) and node.name == "color.rgb":
            args = [self._const(a) for a in node.args]
            while len(args) < 3:
                args.append(0)
            r, g, b = (int(args[0]), int(args[1]), int(args[2]))
            t = int(args[3]) if len(args) > 3 else 0
            return _apply_alpha(f"#{r:02x}{g:02x}{b:02x}", t)
        if isinstance(node, A.Call) and node.name == "color.from_gradient":
            if len(node.args) < 5:
                raise PineUnsupportedError(
                    "color.from_gradient expects 5 arguments",
                    node.line, node.col)
            vals = [self._const(a) for a in node.args[:5]]
            return _from_gradient(*vals)
        raise PineUnsupportedError(
            "expected a constant value here", node.line, node.col)

    def _member_parts(self, node):
        parts = []
        n = node
        while isinstance(n, A.Member):
            parts.append(n.attr)
            n = n.base
        base = n.name if isinstance(n, A.Ident) else ""
        # node is base.attr...; base name first, deepest attr last
        parts.reverse()
        return base, ".".join(parts)

    # -- inputs -----------------------------------------------------------
    def _register_input(self, call: A.Call):
        builder = BUILDERS[call.name]
        argvals = [self._const(a) for a in call.args]
        kwvals = {k: self._const(v) for k, v in call.kwargs.items()}
        try:
            entry = builder(*argvals, **kwvals)
        except TypeError as exc:
            raise PineSyntaxError(
                f"{call.name}(): {exc}", call.line, call.col)
        input_id = self._next_input_id()
        entry = dict(entry)
        entry["id"] = input_id
        self.inputs_schema.append(entry)
        return input_id, entry

    def _pre_register_all_inputs(self):
        """Register every input.* call in source walk order (stable ids)."""
        from .validate import _walk
        for node in _walk(self.module):
            if isinstance(node, A.Call) and node.name in BUILDERS:
                if id(node) not in self._input_nodes:
                    self._input_nodes[id(node)] = self._register_input(node)

    # -- public -----------------------------------------------------------
    def run(self):
        lib_mods = [m for _, _, m in self.bindings]
        if needs_bar_loop(self.module, lib_mods):
            return self.run_loop()
        self._pre_register_all_inputs()
        self._emit("def __pine_main__(__ns):")
        self._indent += 1
        for name in ("ta", "m", "rt", "out", "inp", "cnew"):
            self._emit(f"{name} = __ns[{name!r}]")
        # Bar count must not bind as ``n`` — scripts commonly use ``n`` as a var.
        self._emit("__n = __ns['n']")
        self._emit("__i = 0")
        self._emit("__fn_vars = {}")
        self._emit_object_ns()
        for name in SOURCE_NAMES:
            self._emit(f"{name} = __ns[{name!r}]")
        self._emit_library_bindings()
        funcs = [s for s in self.module.body if isinstance(s, A.FuncDef)]
        typedefs = [s for s in self.module.body if isinstance(s, A.TypeDef)]
        enumdefs = [s for s in self.module.body if isinstance(s, A.EnumDef)]
        stmts = [s for s in self.module.body
                 if not isinstance(s, (A.FuncDef, A.TypeDef, A.EnumDef, A.Import))]
        for td in typedefs:
            self._emit_typedef(td)
        for ed in enumdefs:
            self._emit_enumdef(ed)
        for fn in funcs:
            self._emit_funcdef(fn)
            if fn.is_method:
                lo, hi = self._fn_arity(fn)
                self._register_method(
                    fn.name, fn.name, lo, hi, self._recv_type_name(fn))
        self._emit_methods_table()
        for stmt in stmts:
            self._emit_stmt(stmt)
        self._emit("return out")
        self._indent -= 1
        return TranspileResult(
            "\n".join(self._lines) + "\n", self.inputs_schema, self.plots,
            overlay=self._overlay)

    # -- bar-loop (stateful) transpilation --------------------------------
    def run_loop(self):
        """Emit a per-bar scalar loop for scripts using var/varip/if/for.

        Structure of the emitted ``__pine_main__``::

            def __pine_main__(__ns):
                <bind shims + sources>
                <user function defs>            # scalar-mode bodies
                <hoisted series-pure init-assigns>   NAME = <vec expr>
                <hoisted ta.* temps>                 __ta_k = <vec ta call>
                <var/varip inits>                    NAME = <init>
                <history buffers>                    __h_NAME = rt.new_series(n)
                <output buffers>                     __out_pid = rt.new_series(n)
                for __i in range(n):
                    <body: scalar assigns / reassigns / if / for>
                    <__out_pid[__i] = value>          (outputs at textual pos)
                    <__h_NAME[__i] = NAME>            (end-of-bar snapshots)
                <post-loop single collector calls>   out.plot(pid, __out_pid,...)
                return out
        """
        stmts = [s for s in self.module.body
                 if not isinstance(s, (A.FuncDef, A.TypeDef, A.EnumDef, A.Import))]
        funcs = [s for s in self.module.body if isinstance(s, A.FuncDef)]
        typedefs = [s for s in self.module.body if isinstance(s, A.TypeDef)]
        enumdefs = [s for s in self.module.body if isinstance(s, A.EnumDef)]
        self._pre_register_all_inputs()
        self._classify(stmts, funcs)
        self._collect_preloop_scalars(stmts)

        self._loop = True
        lib_lines = self._capture(self._emit_library_bindings)
        typedef_lines = self._capture(lambda: (
            [self._emit_typedef(td) for td in typedefs]
            + [self._emit_enumdef(ed) for ed in enumdefs]
        ))

        def _emit_funcs():
            for fn in funcs:
                self._emit_funcdef(fn)
                if fn.is_method:
                    lo, hi = self._fn_arity(fn)
                    self._register_method(
                        fn.name, fn.name, lo, hi, self._recv_type_name(fn))

        func_lines = self._capture(_emit_funcs)

        self._loop = False
        # Input/const scalars before var/ta so ``var x = f(length)`` resolves.
        preloop_scalar_lines = self._capture(
            lambda: self._emit_preloop_scalars(stmts))
        hoist_lines = self._capture(lambda: self._emit_hoisted(stmts))

        self._loop = True
        varinit_lines = self._capture(lambda: self._emit_var_inits(stmts))

        body_stmts = [s for s in stmts if not self._skip_in_body(s)]

        def _render_body():
            if not body_stmts:
                self._emit("pass")
            for stmt in body_stmts:
                self._emit_stmt(stmt)
            for name in sorted(self._hist_scalars):
                self._emit(f"__h_{name}[__i] = {name}")

        self._loop = True
        loop_body_lines = self._capture(_render_body, indent=1)

        ta_lines = [f"{temp} = {emit_str}"
                    for emit_str, temp in self._ta_temps.items()]

        self._loop = False
        self._emit("def __pine_main__(__ns):")
        self._indent += 1
        for name in ("ta", "m", "rt", "out", "inp", "cnew"):
            self._emit(f"{name} = __ns[{name!r}]")
        self._emit("__n = __ns['n']")
        self._emit("__i = 0")
        self._emit("__fn_vars = {}")
        self._emit_object_ns()
        for name in SOURCE_NAMES:
            self._emit(f"{name} = __ns[{name!r}]")
        for line in lib_lines:
            self._emit_raw(line)
        for line in typedef_lines:
            self._emit_raw(line)
        for line in func_lines:
            self._emit_raw(line)
        self._emit_methods_table()
        # inputs/const → var → ta.* → hoisted series (dependency order)
        for line in preloop_scalar_lines:
            self._emit_raw(line)
        for line in varinit_lines:
            self._emit_raw(line)
        for line in ta_lines:
            self._emit(line)
        for line in hoist_lines:
            self._emit_raw(line)
        for name in sorted(self._hist_scalars):
            self._emit(f"__h_{name} = rt.new_series(__n)")
        for line in self._pre_loop_alloc:
            self._emit(line)
        self._emit("for __i in range(__n):")
        for line in loop_body_lines:
            self._emit_raw(line)
        for line in self._deferred_outputs:
            self._emit(line)
        self._emit("return out")
        self._indent -= 1
        return TranspileResult(
            "\n".join(self._lines) + "\n", self.inputs_schema, self.plots,
            overlay=self._overlay)

    def _emit_object_ns(self):
        """Bind runtime object namespaces used by array/line/label/… calls."""
        for key, local in (
            ("arr", "_arr"), ("map", "_map"), ("ln", "_ln"), ("lb", "_lb"),
            ("udt", "_udt"), ("box", "_box"), ("pl", "_pl"), ("lf", "_lf"),
            ("str", "_str"), ("tbl", "_tbl"), ("chart", "_chart"),
            ("_mtx", "_mtx"), ("_log", "_log"), ("_tick", "_tick"),
            ("_sym", "_sym"),
        ):
            self._emit(f"{local} = __ns[{key!r}]")
        # TradingView drawing garbage-collection limits from indicator().
        decl = getattr(self.module, "decl", None)
        if isinstance(decl, A.ExprStmt):
            decl = decl.expr
        for kw, kind in (("max_lines_count", "line"),
                         ("max_labels_count", "label"),
                         ("max_boxes_count", "box"),
                         ("max_polylines_count", "polyline")):
            call = decl if isinstance(decl, A.Call) else None
            if call is None or kw not in (call.kwargs or {}):
                continue
            try:
                val = self._const(call.kwargs[kw])
            except Exception:
                continue
            if isinstance(val, (int, float)):
                self._emit(f"rt.set_limit({kind!r}, {int(val)})")

    def _capture(self, fn, indent=0):
        """Run ``fn`` (which calls self._emit), returning the lines it produced
        instead of appending them to the main buffer. ``indent`` adds a base
        indent to every captured line (used for loop-body lines)."""
        saved_lines, saved_indent = self._lines, self._indent
        self._lines, self._indent = [], indent
        try:
            fn()
            produced = self._lines
        finally:
            self._lines, self._indent = saved_lines, saved_indent
        return produced

    def _emit_raw(self, line):
        """Emit an already-indented captured line, re-indented to the current
        level (captured lines keep their own relative indentation)."""
        self._lines.append("    " * self._indent + line)

    # -- bar-loop classification ------------------------------------------
    def _classify(self, stmts, funcs):
        """Decide which top-level names are series (arrays) vs per-bar scalars.

        SERIES names are read as ``NAME[__i]`` and their defining init-assign
        is hoisted (computed vectorized before the loop). SCALAR names are
        per-bar: var/varip vars, any reassigned name, for-index vars, and
        init-assigns whose RHS references a scalar.
        """
        # Names that are var/varip, ever reassigned, for-index, or scalar
        # function-local -> definitely scalar.
        reassigned = set()
        var_names = set()
        for_vars = set()

        def scan(body):
            for s in body:
                if isinstance(s, A.Assign) and s.mode in ("var", "varip"):
                    var_names.add(s.name)
                elif isinstance(s, A.Reassign):
                    reassigned.add(s.name)
                elif isinstance(s, A.TupleAssign):
                    for nm in s.names:
                        reassigned.add(nm)
                elif isinstance(s, A.StmtList):
                    scan(s.stmts)
                elif isinstance(s, A.For):
                    for_vars.add(s.name)
                    scan(s.body)
                elif isinstance(s, A.ForIn):
                    for nm in s.targets:
                        for_vars.add(nm)
                    scan(s.body)
                elif isinstance(s, A.While):
                    scan(s.body)
                elif isinstance(s, A.Switch):
                    for _pat, cbody in s.cases:
                        scan(cbody)
                elif isinstance(s, A.If):
                    scan(s.body)
                    scan(s.orelse or [])
        scan(stmts)
        for fn in funcs:
            scan(fn.body)

        self._var_names = set(var_names)
        self._scalar_names = set()
        self._scalar_names |= var_names | reassigned | for_vars
        func_names = {fn.name for fn in funcs}
        self._func_names = set(func_names)
        func_params = set()
        for fn in funcs:
            func_params |= set(fn.params)
        self._scalar_names |= func_params

        # Start with sources as the known-series set, then iterate over
        # top-level init-assigns: an init-assign whose RHS is series-pure and
        # whose name is not otherwise scalar becomes a hoisted series.
        self._series = set(SOURCE_NAMES)
        changed = True
        init_assigns = self._flatten_init_assigns(stmts)
        while changed:
            changed = False
            for s in init_assigns:
                if s.name in self._series or s.name in self._scalar_names:
                    continue
                # Promote to a hoisted series only when the RHS is BOTH
                # series-pure (vectorizable) AND actually references a series.
                # A constant-only RHS (e.g. ``length = 5``) is hoistable but is
                # a plain scalar; it must be read as ``length`` not ``length[__i]``.
                if (self._series_pure(s.expr, func_names)
                        and self._references_series(s.expr, func_names)):
                    self._series.add(s.name)
                    changed = True
        # Any init-assign name not promoted to series is a scalar.
        for s in init_assigns:
            if s.name not in self._series:
                self._scalar_names.add(s.name)

        # Which scalar names need a history buffer (referenced via x[k>=1]).
        self._hist_scalars = set()
        self._collect_scalar_history(stmts, func_names)
        for fn in funcs:
            self._collect_scalar_history(fn.body, func_names)

    def _series_pure(self, node, func_names):
        """True if node evaluates to a series using only series/const inputs."""
        if isinstance(node, (A.Num, A.Str, A.Bool, A.Na, A.Color)):
            return True
        if isinstance(node, A.Ident):
            return node.name in self._series
        if isinstance(node, A.Member):
            return True  # constant enum / colour
        if isinstance(node, A.Unary):
            return self._series_pure(node.operand, func_names)
        if isinstance(node, A.Binary):
            return (self._series_pure(node.left, func_names)
                    and self._series_pure(node.right, func_names))
        if isinstance(node, A.Ternary):
            return (self._series_pure(node.cond, func_names)
                    and self._series_pure(node.then, func_names)
                    and self._series_pure(node.otherwise, func_names))
        if isinstance(node, A.Hist):
            return self._series_pure(node.value, func_names)
        if isinstance(node, A.Call):
            name = node.name
            # user functions are scalar (emitted in loop mode); ta./math./
            # inputs/colour over series-pure args stay vectorizable, but a
            # user-function call taints the expression as scalar.
            if name in func_names:
                return False
            if name in _OUTPUTS:
                return False
            if name in BUILDERS:
                return True  # inputs resolve to a source array or scalar const
            args_ok = all(self._series_pure(a, func_names) for a in node.args)
            kw_ok = all(self._series_pure(v, func_names)
                        for v in node.kwargs.values())
            return args_ok and kw_ok
        return False

    def _references_series(self, node, func_names):
        """True if node actually depends on a series (array) value.

        Distinguishes ``length = 5`` (constant scalar) from ``x = close`` or
        ``x = ta.sma(close, 10)`` (series). Only the latter kind should be
        promoted to a hoisted, ``[__i]``-indexed series name.
        """
        if isinstance(node, (A.Num, A.Str, A.Bool, A.Na, A.Color, A.Member)):
            return False
        if isinstance(node, A.Ident):
            return node.name in self._series
        if isinstance(node, A.Unary):
            return self._references_series(node.operand, func_names)
        if isinstance(node, A.Binary):
            return (self._references_series(node.left, func_names)
                    or self._references_series(node.right, func_names))
        if isinstance(node, A.Ternary):
            return (self._references_series(node.cond, func_names)
                    or self._references_series(node.then, func_names)
                    or self._references_series(node.otherwise, func_names))
        if isinstance(node, A.Hist):
            return self._references_series(node.value, func_names)
        if isinstance(node, A.Call):
            name = node.name
            if name.startswith("ta."):
                return True  # ta.* always yields a series
            if name == "input.source":
                return True  # series binding (close/high/… array)
            if name in BUILDERS:
                return False  # other inputs are bar-constant scalars
            return (any(self._references_series(a, func_names)
                        for a in node.args)
                    or any(self._references_series(v, func_names)
                           for v in node.kwargs.values()))
        return False

    def _collect_scalar_history(self, body, func_names):
        """Find scalar names referenced with a >=1 history index."""
        def walk(node):
            if not isinstance(node, A.Node):
                return
            if isinstance(node, A.Hist):
                base = node.value
                if isinstance(base, A.Ident) and base.name in self._scalar_names:
                    k = self._const_hist_index(node)
                    if k >= 1:
                        self._hist_scalars.add(base.name)
                walk(node.value)
                walk(node.index)
                return
            for attr in ("operand", "left", "right", "cond", "then",
                         "otherwise", "value", "index", "base"):
                walk(getattr(node, attr, None))
            for c in getattr(node, "args", None) or []:
                walk(c)
            for c in (getattr(node, "kwargs", None) or {}).values():
                walk(c)

        for s in body:
            if isinstance(s, A.Assign):
                walk(s.expr)
            elif isinstance(s, A.Reassign):
                walk(s.expr)
            elif isinstance(s, A.TupleAssign):
                walk(s.expr)
            elif isinstance(s, A.ExprStmt):
                walk(s.expr)
            elif isinstance(s, A.If):
                walk(s.cond)
                self._collect_scalar_history(s.body, func_names)
                self._collect_scalar_history(s.orelse or [], func_names)
            elif isinstance(s, A.For):
                self._collect_scalar_history(s.body, func_names)
            elif isinstance(s, A.ForIn):
                walk(s.iterable)
                self._collect_scalar_history(s.body, func_names)

    def _const_hist_index(self, node: A.Hist):
        idx = node.index
        if isinstance(idx, A.Num) and idx.value == int(idx.value):
            return int(idx.value)
        raise PineUnsupportedError(
            "history index must be a constant integer",
            node.line, node.col)

    def _flatten_init_assigns(self, stmts):
        out = []
        for s in stmts:
            if isinstance(s, A.StmtList):
                out.extend(self._flatten_init_assigns(s.stmts))
            elif isinstance(s, A.Assign) and s.mode == "init":
                out.append(s)
        return out

    def _is_var_init(self, stmt):
        return isinstance(stmt, A.Assign) and stmt.mode in ("var", "varip")

    def _is_hoisted_init(self, stmt):
        return (isinstance(stmt, A.Assign) and stmt.mode == "init"
                and stmt.name in self._series)

    def _is_preloop_scalar_init(self, stmt):
        return (isinstance(stmt, A.Assign) and stmt.mode == "init"
                and stmt.name in self._preloop_scalar_names)

    def _is_lazy_var_init(self, stmt):
        return (self._is_var_init(stmt)
                and stmt.name in self._lazy_var_names)

    def _skip_in_body(self, stmt):
        """True when stmt is fully handled by pre-loop hoist/var-init."""
        if isinstance(stmt, A.StmtList):
            return bool(stmt.stmts) and all(
                self._skip_in_body(s) for s in stmt.stmts)
        if self._is_lazy_var_init(stmt):
            return False  # once-init emitted at original body position
        return (self._is_hoisted_init(stmt)
                or self._is_var_init(stmt)
                or self._is_preloop_scalar_init(stmt))

    def _collect_reassigned_names(self, stmts):
        """Names targeted by ``:=`` (must re-init each bar if also ``=``)."""
        names = set()

        def walk(ss):
            for s in ss:
                if isinstance(s, A.StmtList):
                    walk(s.stmts)
                elif isinstance(s, A.Reassign):
                    names.add(s.name)
                elif isinstance(s, A.If):
                    walk(s.body)
                    walk(s.orelse or [])
                elif isinstance(s, (A.For, A.ForIn, A.While)):
                    walk(s.body)
                elif isinstance(s, A.Switch):
                    for _c, body in (s.cases or []):
                        walk(body)

        walk(stmts)
        return names

    def _collect_local_names(self, stmts):
        """Names a function body declares locally: ``=`` assigns, tuple
        targets and loop variables (used to scope ``:=`` nonlocals)."""
        names = set()

        def walk(ss):
            for s in ss:
                if isinstance(s, A.StmtList):
                    walk(s.stmts)
                elif isinstance(s, A.Assign):
                    names.add(s.name)
                elif isinstance(s, A.TupleAssign):
                    names.update(getattr(s, "names", None)
                                 or getattr(s, "targets", []) or [])
                elif isinstance(s, A.For):
                    if getattr(s, "var", None):
                        names.add(s.var)
                    walk(s.body)
                elif isinstance(s, A.ForIn):
                    for t in (getattr(s, "targets", None) or []):
                        if isinstance(t, str):
                            names.add(t)
                    walk(s.body)
                elif isinstance(s, A.While):
                    walk(s.body)
                elif isinstance(s, A.If):
                    walk(s.body)
                    walk(s.orelse or [])
                elif isinstance(s, A.Switch):
                    for _c, body in (s.cases or []):
                        walk(body)

        walk(stmts)
        return names

    def _collect_preloop_scalars(self, stmts):
        """Mark init-assigns whose RHS is bar-independent (inputs/consts).

        Fixed-point over source order so ``errorRatio = thr/100`` follows
        ``thr = input.float(...)``. User functions are allowed when args are
        preloop-ok (e.g. pure direction helpers).

        Names later ``:=``-reassigned are excluded: Pine re-runs their ``=``
        init every bar (e.g. ``total = 0.0`` then ``total := total + …``).
        """
        self._preloop_scalar_names = set()
        reassigned = self._collect_reassigned_names(stmts)
        inits = self._flatten_init_assigns(stmts)
        changed = True
        while changed:
            changed = False
            for s in inits:
                if s.name in self._series or s.name in self._var_names:
                    continue
                if s.name in reassigned:
                    continue
                if s.name in self._preloop_scalar_names:
                    continue
                if self._scalar_preloop_ok(s.expr):
                    self._preloop_scalar_names.add(s.name)
                    changed = True

    def _scalar_preloop_ok(self, node):
        """True if expr can be evaluated once before the bar loop."""
        if isinstance(node, (A.Num, A.Str, A.Bool, A.Na, A.Color)):
            return True
        if isinstance(node, A.Member):
            if isinstance(node.base, A.Ident) and node.base.name in (
                    "color", "plot", "plotshape", "plotchar", "plotcandle",
                    "hline", "barstate", "location", "shape", "size",
                    "position", "xloc", "yloc", "extend", "display",
                    "line", "label", "chart", "order", "format", "scale"):
                return True
            return self._scalar_preloop_ok(node.base)
        if isinstance(node, A.Ident):
            name = node.name
            if name in self._preloop_scalar_names:
                return True
            # ``var`` values change inside the bar loop — reading them is not
            # preloop-safe (would freeze the initial value / unbound order).
            if name in self._var_names:
                return False
            if name in self._const_env:
                return True
            if name in self._lib_aliases or name in self._udt_names:
                return True
            if name in self._func_names:
                return True
            # Series/sources are bar-indexed when read as scalars — not here.
            return False
        if isinstance(node, A.Unary):
            return self._scalar_preloop_ok(node.operand)
        if isinstance(node, A.Binary):
            return (self._scalar_preloop_ok(node.left)
                    and self._scalar_preloop_ok(node.right))
        if isinstance(node, A.Ternary):
            return (self._scalar_preloop_ok(node.cond)
                    and self._scalar_preloop_ok(node.then)
                    and self._scalar_preloop_ok(node.otherwise))
        if isinstance(node, A.Hist):
            return False
        if isinstance(node, A.Call):
            if node.name.startswith("ta."):
                return False
            # Inputs are bar-independent even when kwargs cite other ``var``
            # group/title strings (``var n = input.int(10, group=GROUP)``).
            if node.name.startswith("input."):
                return True
            # array/map/udt builders, user helpers, method calls
            args_ok = all(self._scalar_preloop_ok(a) for a in node.args)
            kw_ok = all(self._scalar_preloop_ok(v)
                        for v in node.kwargs.values())
            if getattr(node, "receiver", None) is not None:
                return (args_ok and kw_ok
                        and self._scalar_preloop_ok(node.receiver))
            # Dotted calls hide their receiver in the name: validate the
            # root (``allPolylines.size()`` reads a per-bar variable).
            if "." in node.name:
                root = node.name.split(".", 1)[0]
                if not (root in _NS_ROOTS or root in self._lib_aliases
                        or root in self._udt_names
                        or root in self._const_env
                        or root in self._preloop_scalar_names
                        or root in self._func_names):
                    return False
            return args_ok and kw_ok
        if isinstance(node, A.ArrayLit):
            return all(self._scalar_preloop_ok(e) for e in node.elements)
        return False

    def _emit_preloop_scalars(self, stmts):
        for s in stmts:
            if isinstance(s, A.StmtList):
                self._emit_preloop_scalars(s.stmts)
            elif self._is_preloop_scalar_init(s):
                self._emit(f"{s.name} = {self._expr(s.expr)}")

    def _emit_hoisted(self, stmts):
        """Emit hoisted series-pure init-assigns (vectorized).

        Rendering each RHS populates ``self._ta_temps`` as a side effect; the
        ta-temp definitions themselves are emitted centrally by ``run_loop``
        (they must precede every consumer, hoisted assigns included).
        """
        for s in stmts:
            if isinstance(s, A.StmtList):
                self._emit_hoisted(s.stmts)
            elif self._is_hoisted_init(s):
                self._emit(f"{s.name} = {self._expr(s.expr)}")

    def _emit_var_inits(self, stmts):
        """Emit ``var``/``varip`` bindings before the bar loop.

        When the RHS only needs pre-loop names, evaluate fully here (Pine
        once-init). When it still closes over loop-body scalars, bind
        ``None`` and perform a once-init at the original body site.
        """
        for s in stmts:
            if isinstance(s, A.StmtList):
                self._emit_var_inits(s.stmts)
            elif self._is_var_init(s):
                if self._scalar_preloop_ok(s.expr):
                    saved = self._loop
                    self._loop = False
                    rhs = self._expr(s.expr)
                    self._loop = saved
                    self._emit(f"{s.name} = {rhs}")
                else:
                    self._lazy_var_names.add(s.name)
                    self._emit(f"{s.name} = None")

    def _is_object_call(self, expr):
        if not isinstance(expr, A.Call):
            return False
        root = expr.name.split(".")[0]
        if root in ("array", "map", "line", "label"):
            return True
        if expr.name.endswith(".new") and root in self._udt_names:
            return True
        return False

    # -- statements -------------------------------------------------------
    def _emit_stmt(self, stmt):
        if isinstance(stmt, A.StmtList):
            for s in stmt.stmts:
                if self._skip_in_body(s):
                    continue
                self._emit_stmt(s)
        elif isinstance(stmt, A.Assign):
            # Function-local Pine ``var``: once-init into call-site store.
            if (stmt.mode in ("var", "varip")
                    and stmt.name in self._fn_var_names):
                key = repr(stmt.name)
                self._emit(f"if {key} not in __vs:")
                self._indent += 1
                if isinstance(stmt.expr, A.Switch):
                    tmp = self._fresh("__vv")
                    self._emit_value_switch(stmt.expr, tmp)
                    self._emit(f"__vs[{key}] = {tmp}")
                else:
                    self._emit(f"__vs[{key}] = {self._expr(stmt.expr)}")
                self._indent -= 1
                self._emit(f"{stmt.name} = __vs[{key}]")
                return
            if stmt.mode in ("var", "varip") and not self._loop:
                raise PineUnsupportedError(
                    f"internal: '{stmt.mode}' reached the vectorized emitter",
                    stmt.line, stmt.col)
            if (stmt.mode in ("var", "varip")
                    and stmt.name in self._lazy_var_names and self._loop):
                # Pine var: evaluate RHS once, at first execution of this site.
                if isinstance(stmt.expr, A.Switch):
                    self._emit(f"if {stmt.name} is None:")
                    self._indent += 1
                    self._emit_value_switch(stmt.expr, stmt.name)
                    self._indent -= 1
                else:
                    self._emit(f"if {stmt.name} is None:")
                    self._indent += 1
                    self._emit(f"{stmt.name} = {self._expr(stmt.expr)}")
                    self._indent -= 1
                return
            if isinstance(stmt.expr, A.Switch):
                self._emit_value_switch(stmt.expr, stmt.name)
            else:
                self._emit(f"{stmt.name} = {self._expr(stmt.expr)}")
            if stmt.name in self._fn_var_names:
                self._emit(f"__vs[{stmt.name!r}] = {stmt.name}")
        elif isinstance(stmt, A.Reassign):
            if isinstance(stmt.expr, A.Switch):
                self._emit_value_switch(stmt.expr, stmt.name)
            else:
                self._emit(f"{stmt.name} = {self._expr(stmt.expr)}")
            if stmt.name in self._fn_var_names:
                self._emit(f"__vs[{stmt.name!r}] = {stmt.name}")
        elif isinstance(stmt, A.MemberAssign):
            target = stmt.target
            if not isinstance(target, A.Member):
                raise PineUnsupportedError(
                    "invalid member assignment", stmt.line, stmt.col)
            base = self._expr(target.base)
            if isinstance(stmt.expr, A.Switch):
                tmp = self._fresh("__sw")
                self._emit_value_switch(stmt.expr, tmp)
                self._emit(f"({base})[{target.attr!r}] = {tmp}")
            else:
                self._emit(
                    f"({base})[{target.attr!r}] = {self._expr(stmt.expr)}")
        elif isinstance(stmt, A.TupleAssign):
            names = ", ".join(stmt.names)
            if isinstance(stmt.expr, A.Switch):
                tmp = self._fresh("__sw")
                self._emit_value_switch(stmt.expr, tmp)
                self._emit(f"{names} = {tmp}")
            else:
                self._emit(f"{names} = {self._expr(stmt.expr)}")
        elif isinstance(stmt, A.ExprStmt):
            expr = stmt.expr
            if (self._loop and isinstance(expr, A.Call)
                    and expr.name in _OUTPUTS):
                self._emit_output_loop(expr)
            else:
                self._emit(self._expr(expr))
        elif isinstance(stmt, A.Break):
            self._emit("break")
        elif isinstance(stmt, A.Continue):
            self._emit("continue")
        elif isinstance(stmt, A.If):
            if not self._loop:
                raise PineUnsupportedError(
                    "internal: 'if' reached the vectorized emitter",
                    stmt.line, stmt.col)
            self._emit_if(stmt)
        elif isinstance(stmt, A.For):
            if not self._loop:
                raise PineUnsupportedError(
                    "internal: 'for' reached the vectorized emitter",
                    stmt.line, stmt.col)
            self._emit_for(stmt)
        elif isinstance(stmt, A.ForIn):
            if not self._loop:
                raise PineUnsupportedError(
                    "internal: 'for' reached the vectorized emitter",
                    stmt.line, stmt.col)
            self._emit_for_in(stmt)
        elif isinstance(stmt, A.While):
            if not self._loop:
                raise PineUnsupportedError(
                    "internal: 'while' reached the vectorized emitter",
                    stmt.line, stmt.col)
            self._emit_while(stmt)
        elif isinstance(stmt, A.Switch):
            if not self._loop:
                raise PineUnsupportedError(
                    "internal: 'switch' reached the vectorized emitter",
                    stmt.line, stmt.col)
            self._emit_switch(stmt)
        elif isinstance(stmt, A.TypeDef):
            self._emit_typedef(stmt)
        elif isinstance(stmt, A.EnumDef):
            self._emit_enumdef(stmt)
        elif isinstance(stmt, A.FuncDef):
            self._emit_funcdef(stmt)
        else:  # pragma: no cover - defensive
            raise PineUnsupportedError(
                f"unsupported statement {type(stmt).__name__}",
                getattr(stmt, "line", 0), getattr(stmt, "col", 0))

    def _emit_if(self, stmt: A.If):
        # Pine `if` condition is a scalar bool (0/1/na float or Python bool).
        # rt.truthy makes na falsy (Python treats NaN as truthy).
        cond = self._expr(stmt.cond)
        self._emit(f"if rt.truthy({cond}):")
        self._indent += 1
        if not stmt.body:
            self._emit("pass")
        for s in stmt.body:
            self._emit_stmt(s)
        self._indent -= 1
        if stmt.orelse:
            self._emit("else:")
            self._indent += 1
            for s in stmt.orelse:
                self._emit_stmt(s)
            self._indent -= 1

    def _emit_for(self, stmt: A.For):
        start = self._expr(stmt.start)
        stop = self._expr(stmt.stop)
        var = stmt.name
        if stmt.step is not None:
            step = self._expr(stmt.step)
            rng = f"rt.irange({start}, {stop}, {step})"
        else:
            rng = f"rt.irange({start}, {stop})"
        self._emit(f"for {var} in {rng}:")
        self._indent += 1
        if not stmt.body:
            self._emit("pass")
        for s in stmt.body:
            self._emit_stmt(s)
        self._indent -= 1

    def _emit_for_in(self, stmt: A.ForIn):
        it = self._expr(stmt.iterable)
        targets = stmt.targets
        if len(targets) == 1:
            self._emit(f"for {targets[0]} in ({it} or []):")
        else:
            # Pine ``for [i, v] in arr`` → enumerate
            lhs = ", ".join(targets)
            self._emit(f"for {lhs} in enumerate({it} or []):")
        self._indent += 1
        if not stmt.body:
            self._emit("pass")
        for s in stmt.body:
            self._emit_stmt(s)
        self._indent -= 1

    def _emit_while(self, stmt: A.While):
        cond = self._expr(stmt.cond)
        self._emit(f"while rt.truthy({cond}):")
        self._indent += 1
        if not stmt.body:
            self._emit("pass")
        for s in stmt.body:
            self._emit_stmt(s)
        self._indent -= 1

    def _emit_switch_case_value(self, body, dest):
        if not body:
            self._emit(f"{dest} = rt.NA")
            return
        for s in body[:-1]:
            self._emit_stmt(s)
        last = body[-1]
        if isinstance(last, A.ExprStmt):
            self._emit(f"{dest} = {self._expr(last.expr)}")
        else:
            self._emit_stmt(last)
            self._emit(f"{dest} = rt.NA")

    def _emit_value_switch(self, sw: A.Switch, dest: str):
        """Emit switch-as-expression, storing the case value in ``dest``."""
        cases = list(sw.cases)
        default_body = None
        if cases and cases[-1][0] is None:
            default_body = cases[-1][1]
            cases = cases[:-1]
        scrut = self._expr(sw.expr) if sw.expr is not None else None
        first = True
        for pat, body in cases:
            if scrut is None:
                cond = f"rt.truthy({self._expr(pat)})"
            else:
                cond = f"({scrut}) == ({self._expr(pat)})"
            kw = "if" if first else "elif"
            first = False
            self._emit(f"{kw} {cond}:")
            self._indent += 1
            self._emit_switch_case_value(body, dest)
            self._indent -= 1
        if default_body is not None:
            if first:
                self._emit_switch_case_value(default_body, dest)
            else:
                self._emit("else:")
                self._indent += 1
                self._emit_switch_case_value(default_body, dest)
                self._indent -= 1
        elif first:
            self._emit(f"{dest} = rt.NA")

    def _emit_switch(self, stmt: A.Switch):
        cases = list(stmt.cases)
        default_body = None
        if cases and cases[-1][0] is None:
            default_body = cases[-1][1]
            cases = cases[:-1]
        if not cases and default_body is not None:
            for s in default_body:
                self._emit_stmt(s)
            return
        first = True
        scrut = self._expr(stmt.expr) if stmt.expr is not None else None
        for pat, body in cases:
            if scrut is None:
                cond = f"rt.truthy({self._expr(pat)})"
            else:
                cond = f"({scrut}) == ({self._expr(pat)})"
            kw = "if" if first else "elif"
            first = False
            self._emit(f"{kw} {cond}:")
            self._indent += 1
            if not body:
                self._emit("pass")
            for s in body:
                self._emit_stmt(s)
            self._indent -= 1
        if default_body is not None:
            self._emit("else:")
            self._indent += 1
            if not default_body:
                self._emit("pass")
            for s in default_body:
                self._emit_stmt(s)
            self._indent -= 1

    def _emit_typedef(self, td: A.TypeDef, name_override=None):
        tname = name_override or td.name
        self._udt_names.add(tname)
        pairs = []
        for fname, default, _typ in td.fields:
            if default is None:
                dval = "rt.NA"
            else:
                # Lazy defaults so series refs (open/high/…) resolve at new()
                # time under the live bar index, not at type-register time.
                dval = f"(lambda: {self._expr(default)})"
            pairs.append(f"({fname!r}, {dval})")
        self._emit(f"_udt.register({tname!r}, [{', '.join(pairs)}])")

    def _emit_enumdef(self, ed: A.EnumDef, name_override=None):
        """Emit enum as ``rt.lib_ns(MEMBER='MEMBER', ...)``."""
        ename = name_override or ed.name
        parts = [f"{m}={m!r}" for m in ed.members]
        self._emit(f"{ename} = rt.lib_ns({', '.join(parts)})")

    def _emit_funcdef(self, fn: A.FuncDef, name_override=None):
        fname = name_override or fn.name
        defaults = list(fn.defaults or [])
        while len(defaults) < len(fn.params):
            defaults.append(None)
        var_names = self._collect_var_names(fn.body)
        param_parts = []
        for p, d in zip(fn.params, defaults):
            if d is not None:
                param_parts.append(f"{p}=rt.MISSING")
            else:
                param_parts.append(p)
        if var_names:
            param_parts.append("__sid=0")
        # Pine ``:=`` inside a function rebinds the OUTER scope's variable.
        # Python would treat it as a fresh local, so declare the intent.
        # All generated functions are nested inside ``__pine_main__`` (the
        # capture buffer resets ``_indent``), so ``nonlocal`` is the scope.
        self._emit(f"def {fname}({', '.join(param_parts)}):")
        self._indent += 1
        reassigned = self._collect_reassigned_names(fn.body)
        if reassigned:
            local_names = self._collect_local_names(fn.body)
            nl = sorted(reassigned - local_names - set(fn.params)
                        - set(var_names))
            if nl:
                self._emit(f"nonlocal {', '.join(nl)}")
        for p, d in zip(fn.params, defaults):
            if d is not None:
                self._emit(f"if {p} is rt.MISSING:")
                self._indent += 1
                self._emit(f"{p} = {self._expr(d)}")
                self._indent -= 1
        saved_vars = self._fn_var_names
        saved_key = self._fn_var_key
        saved_in_func = self._in_func
        self._in_func = True
        if var_names:
            # Pine ``var`` inside functions is per call-site (and per
            # receiver for methods). Persist cells in a dict keyed by
            # (function, __sid[, this]).
            if fn.is_method and fn.params:
                this_p = fn.params[0]
                self._emit(
                    f"__vs = {this_p}.setdefault('__v', {{}})"
                    f".setdefault(({fname!r}, __sid), {{}})")
            else:
                self._emit(
                    f"__vs = __fn_vars.setdefault(({fname!r}, __sid), {{}})")
            self._fn_var_names = set(var_names)
            self._fn_var_key = fname
        else:
            self._fn_var_names = set()
            self._fn_var_key = None
        try:
            if not fn.body:
                self._emit("return rt.NA")
                return
            for s in fn.body[:-1]:
                self._emit_stmt(s)
            self._emit_return_body([fn.body[-1]])
        finally:
            self._fn_var_names = saved_vars
            self._fn_var_key = saved_key
            self._in_func = saved_in_func
            self._indent -= 1

    def _fn_arity(self, fn: A.FuncDef):
        """Return ``(min_args, max_args)`` counting only required formals."""
        params = list(fn.params or [])
        defaults = list(fn.defaults or [])
        while len(defaults) < len(params):
            defaults.append(None)
        max_a = len(params)
        min_a = sum(1 for d in defaults if d is None)
        return min_a, max_a

    @staticmethod
    def _recv_type_name(fn: A.FuncDef):
        """Simple receiver type for method overload matching (or None)."""
        if not fn.is_method:
            return None
        pts = list(fn.param_types or [])
        if not pts or not pts[0]:
            return None
        t = pts[0].split("<", 1)[0].strip()
        if not t:
            return None
        # array / map / chart.point / alias.Type → last segment
        base = t.split(".")[-1]
        if t.startswith("array") or base == "array":
            return "array"
        if t.startswith("map") or base == "map":
            return "map"
        return base

    def _register_method(self, name, py_name, min_a, max_a=None, recv_type=None):
        """Accumulate method overload (may span libraries / types)."""
        if max_a is None:
            max_a = min_a
        self._methods.setdefault(name, []).append(
            (py_name, min_a, max_a, recv_type))

    def _emit_methods_table(self):
        """Map method names → callables for ``obj.meth(args)`` sugar.

        Same-name methods from different types/libs are merged into an arity
        dispatcher so ``push(arr, val)`` and ``push(this, p, max)`` coexist.
        Builtin array/map/line/… methods are injected so plain
        ``arr.push(v)`` still resolves when libraries add capped overloads.
        """
        # Builtin instance arities (recv + args) for ns methods.
        # 4-tuple: (py, min, max, recv_type)
        _builtin_arities = {
            "push": [("_arr.push", 2, 2, "array")],
            "unshift": [("_arr.unshift", 2, 2, "array")],
            "get": [("_arr.get", 2, 2, "array")],
            "set": [("_arr.set", 3, 3, "array")],
            "size": [("_arr.size", 1, 1, "array")],
            "pop": [("_arr.pop", 1, 1, "array")],
            "shift": [("_arr.shift", 1, 1, "array")],
            "clear": [("_arr.clear", 1, 1, "array"), ("_map.clear", 1, 1, "map")],
            "remove": [("_arr.remove", 2, 2, "array"), ("_map.remove", 2, 2, "map")],
            "first": [("_arr.first", 1, 1, "array")],
            "last": [("_arr.last", 1, 1, "array")],
            "includes": [("_arr.includes", 2, 2, "array")],
            "indexof": [("_arr.indexof", 2, 2, "array")],
            "reverse": [("_arr.reverse", 1, 1, "array")],
            "copy": [("_arr.copy", 1, 1, "array")],
            "join": [("_arr.join", 1, 2, "array")],
            "max": [("_arr.max", 1, 1, "array")],
            "min": [("_arr.min", 1, 1, "array")],
            "sum": [("_arr.sum", 1, 1, "array")],
            "avg": [("_arr.avg", 1, 1, "array")],
            "slice": [("_arr.slice", 2, 3, "array")],
            "put": [("_map.put", 3, 3, "map")],
            "contains": [("_map.contains", 2, 2, "map")],
            "keys": [("_map.keys", 1, 1, "map")],
            "values": [("_map.values", 1, 1, "map")],
            "delete": [
                ("_ln.delete", 1, 1, None), ("_lb.delete", 1, 1, None),
                ("_box.delete", 1, 1, None), ("_pl.delete", 1, 1, None),
                ("_lf.delete", 1, 1, None),
            ],
            "get_price": [("_ln.get_price", 2, 2, None)],
        }
        merged = {k: list(v) for k, v in self._methods.items()}
        for name, extras in _builtin_arities.items():
            if name not in merged:
                continue
            for item in extras:
                merged[name].append(item)
        if not merged:
            self._emit("__methods = {}")
            return
        bind = {}
        for name, bodies in sorted(merged.items()):
            seen = set()
            uniq = []
            for item in bodies:
                py, lo, hi, rcv = self._norm_overload_item(item)
                k = (py, lo, hi, rcv)
                if k in seen:
                    continue
                seen.add(k)
                uniq.append((py, lo, hi, rcv))
            if len(uniq) == 1 and uniq[0][3] is None:
                bind[name] = uniq[0][0]
            else:
                disp = f"__meth_{name}"
                self._emit_overload_dispatcher(disp, uniq)
                bind[name] = disp
        parts = [f"{k!r}: {v}" for k, v in sorted(bind.items())]
        self._emit(f"__methods = {{{', '.join(parts)}}}")

    @staticmethod
    def _norm_overload_item(item):
        """Normalize overload tuple to ``(py, lo, hi, recv_type)``."""
        if len(item) == 2:
            py, n = item
            return py, n, n, None
        if len(item) == 3:
            py, lo, hi = item
            return py, lo, hi, None
        py, lo, hi, rcv = item
        return py, lo, hi, rcv

    def _emit_overload_dispatcher(self, disp_name: str, bodies):
        """Emit ``def disp(*a, **k)`` routing by arity and receiver type.

        ``bodies`` items are ``(py_name, min_args, max_args[, recv_type])``.
        Receiver type is matched against UDT ``__type__`` suffix, or
        ``array``/``map`` for list/dict builtins.
        """
        norm = [self._norm_overload_item(item) for item in bodies]
        self._emit(f"def {disp_name}(*__a, **__k):")
        self._indent += 1
        self._emit("__n = len(__a)")
        self._emit("__errs = []")
        self._emit("__recv = __a[0] if __a else None")
        self._emit("if isinstance(__recv, list):")
        self._indent += 1
        self._emit("__rt = 'array'")
        self._indent -= 1
        self._emit("elif isinstance(__recv, dict):")
        self._indent += 1
        self._emit("__rt = __recv.get('__type__')")
        self._indent -= 1
        self._emit("else:")
        self._indent += 1
        self._emit("__rt = None")
        self._indent -= 1
        # Prefer typed matches first, then untyped.
        ordered = sorted(norm, key=lambda t: 0 if t[3] else 1)
        for py_name, lo, hi, rcv in ordered:
            conds = [f"{lo} <= __n <= {hi}"]
            if rcv == "array":
                conds.append("isinstance(__recv, list)")
            elif rcv == "map":
                conds.append(
                    "(isinstance(__recv, dict) and __rt is None)")
            elif rcv:
                conds.append(
                    f"(__rt is not None and (__rt == {rcv!r} or "
                    f"__rt.endswith('_{rcv}') or __rt.endswith({rcv!r})))"
                )
            self._emit(f"if {' and '.join(conds)}:")
            self._indent += 1
            self._emit("try:")
            self._indent += 1
            self._emit(f"return {py_name}(*__a, **__k)")
            self._indent -= 1
            self._emit("except TypeError as __e:")
            self._indent += 1
            self._emit("__msg = str(__e)")
            self._emit(
                "if ('positional argument' in __msg or 'required positional' in __msg "
                "or ('takes ' in __msg and 'argument' in __msg)):"
            )
            self._indent += 1
            self._emit("__errs.append(__e)")
            self._indent -= 1
            self._emit("else:")
            self._indent += 1
            self._emit("raise")
            self._indent -= 1
            self._indent -= 1
            self._indent -= 1
        # Fallback: try remaining untyped / all by arity only
        for py_name, lo, hi, _rcv in ordered:
            self._emit(f"if {lo} <= __n <= {hi}:")
            self._indent += 1
            self._emit("try:")
            self._indent += 1
            self._emit(f"return {py_name}(*__a, **__k)")
            self._indent -= 1
            self._emit("except TypeError as __e:")
            self._indent += 1
            self._emit("__msg = str(__e)")
            self._emit(
                "if ('positional argument' in __msg or 'required positional' in __msg "
                "or ('takes ' in __msg and 'argument' in __msg)):"
            )
            self._indent += 1
            self._emit("__errs.append(__e)")
            self._indent -= 1
            self._emit("else:")
            self._indent += 1
            self._emit("raise")
            self._indent -= 1
            self._indent -= 1
            self._indent -= 1
        self._emit("raise TypeError(__errs[-1] if __errs else 'no overload')")
        self._indent -= 1

    def _emit_library_bindings(self):
        """Emit imported libraries in dependency order and bind aliases."""
        # Deduplicate identical (alias, path) pairs while preserving order.
        seen = set()
        for alias, path, lib_mod in self.bindings:
            key = (alias, path)
            if key in seen:
                continue
            seen.add(key)
            self._emit_one_library(alias, lib_mod)

    def _emit_one_library(self, alias: str, lib_mod: A.Module):
        self._lib_seq += 1
        prefix = f"__L{self._lib_seq}_"
        typedefs = [s for s in lib_mod.body if isinstance(s, A.TypeDef)]
        enumdefs = [s for s in lib_mod.body if isinstance(s, A.EnumDef)]
        funcs = [s for s in lib_mod.body if isinstance(s, A.FuncDef)]
        # Rename UDTs so multiple libs can define the same type name.
        rename = {}
        for td in typedefs:
            mangled = f"{prefix}{td.name}"
            rename[td.name] = mangled
            self._lib_type_map[f"{alias}.{td.name}"] = mangled
        enum_rename = {}
        for ed in enumdefs:
            mangled = f"{prefix}{ed.name}"
            enum_rename[ed.name] = mangled
        saved_rename = dict(self._udt_rename)
        saved_fn_rename = dict(self._fn_rename)
        self._udt_rename = rename
        export_py = {}  # pine name -> python callable name for lib_ns
        try:
            for td in typedefs:
                self._emit_typedef(td, name_override=rename[td.name])
            for ed in enumdefs:
                mangled = enum_rename[ed.name]
                self._emit_enumdef(ed, name_override=mangled)
                # Short name for in-library references (Theme.DARK, etc.)
                if mangled != ed.name:
                    self._emit(f"{ed.name} = {mangled}")
            # Pine allows same-name overloads; mangle bodies and emit
            # arity dispatchers so Python keeps a single binding per name.
            from collections import OrderedDict
            groups = OrderedDict()
            for fn in funcs:
                groups.setdefault(fn.name, []).append(fn)
            # In-library bare calls (helpers, methods → helpers) must hit
            # mangled names / dispatchers, not Python bare idents.
            fn_rename = {fname: f"{prefix}{fname}" for fname in groups}
            self._fn_rename = fn_rename
            for fname, group in groups.items():
                if len(group) == 1:
                    py_name = f"{prefix}{fname}"
                    self._emit_funcdef(group[0], name_override=py_name)
                    export_py[fname] = py_name
                    if group[0].is_method:
                        lo, hi = self._fn_arity(group[0])
                        self._register_method(
                            fname, py_name, lo, hi,
                            self._recv_type_name(group[0]))
                    continue
                bodies = []
                for i, fn in enumerate(group):
                    py_i = f"{prefix}{fname}__{i}"
                    self._emit_funcdef(fn, name_override=py_i)
                    lo, hi = self._fn_arity(fn)
                    rcv = self._recv_type_name(fn)
                    bodies.append((py_i, lo, hi, rcv))
                    if fn.is_method:
                        self._register_method(fname, py_i, lo, hi, rcv)
                disp = f"{prefix}{fname}"
                self._emit_overload_dispatcher(disp, bodies)
                export_py[fname] = disp
        finally:
            self._udt_rename = saved_rename
            self._fn_rename = saved_fn_rename

        exp_funcs = [f for f in funcs if f.exported]
        exp_types = [t for t in typedefs if t.exported]
        exp_enums = [e for e in enumdefs if e.exported]
        # Lenient: if author omitted export, expose all funcs/types/enums.
        if not exp_funcs and not exp_types and not exp_enums:
            exp_funcs = list(funcs)
            exp_types = list(typedefs)
            exp_enums = list(enumdefs)

        ns_parts = []
        seen_fn = set()
        for fn in exp_funcs:
            if fn.name in seen_fn:
                continue
            seen_fn.add(fn.name)
            py = export_py.get(fn.name, f"{prefix}{fn.name}")
            ns_parts.append(f"{fn.name}={py}")
        for td in exp_types:
            mangled = rename[td.name]
            ns_parts.append(
                f"{td.name}=rt.lib_ns(new=_udt.new_{mangled})")
        for ed in exp_enums:
            ns_parts.append(f"{ed.name}={enum_rename[ed.name]}")
        if not ns_parts:
            self._emit(f"{alias} = rt.lib_ns()")
        else:
            self._emit(f"{alias} = rt.lib_ns({', '.join(ns_parts)})")

    def _emit_switch_return(self, stmt: A.Switch):
        """Emit switch as if/elif with return in each branch (func tail)."""
        cases = list(stmt.cases)
        default_body = None
        if cases and cases[-1][0] is None:
            default_body = cases[-1][1]
            cases = cases[:-1]
        scrut = self._expr(stmt.expr) if stmt.expr is not None else None
        first = True
        for pat, body in cases:
            if scrut is None:
                cond = f"rt.truthy({self._expr(pat)})"
            else:
                cond = f"({scrut}) == ({self._expr(pat)})"
            kw = "if" if first else "elif"
            first = False
            self._emit(f"{kw} {cond}:")
            self._indent += 1
            self._emit_return_body(body)
            self._indent -= 1
        if default_body is not None:
            self._emit("else:")
            self._indent += 1
            self._emit_return_body(default_body)
            self._indent -= 1
        elif first:
            self._emit("return rt.NA")

    def _emit_return_body(self, body):
        """Emit a statement list whose last value is the function result.

        Pine returns the last expression. When the tail is ``if``/``switch``,
        each branch must return (e.g. multi-return ``[a, b]`` inside if/else).
        """
        if not body:
            self._emit("return rt.NA")
            return
        for s in body[:-1]:
            self._emit_stmt(s)
        last = body[-1]
        if isinstance(last, A.ExprStmt):
            self._emit(f"return {self._expr(last.expr)}")
        elif isinstance(last, A.If):
            self._emit_if_return(last)
        elif isinstance(last, A.Switch):
            self._emit_switch_return(last)
        else:
            self._emit_stmt(last)
            self._emit("return rt.NA")

    def _emit_if_return(self, stmt: A.If):
        """Emit if/else as tail returns (function result in each branch)."""
        cond = self._expr(stmt.cond)
        self._emit(f"if rt.truthy({cond}):")
        self._indent += 1
        self._emit_return_body(stmt.body)
        self._indent -= 1
        if stmt.orelse:
            self._emit("else:")
            self._indent += 1
            self._emit_return_body(stmt.orelse)
            self._indent -= 1
        else:
            self._emit("return rt.NA")

    # -- expressions ------------------------------------------------------
    def _expr(self, node):
        method = getattr(self, "_e_" + type(node).__name__, None)
        if method is None:  # pragma: no cover - defensive
            raise PineUnsupportedError(
                f"unsupported expression {type(node).__name__}",
                getattr(node, "line", 0), getattr(node, "col", 0))
        return method(node)

    def _e_Num(self, node):
        v = node.value
        return repr(int(v)) if v == int(v) else repr(v)

    def _e_Str(self, node):
        return repr(node.value)

    def _e_Bool(self, node):
        return "True" if node.value else "False"

    def _e_Na(self, node):
        return "rt.NA"

    def _e_ArrayLit(self, node):
        parts = [self._expr(e) for e in node.elements]
        return f"[{', '.join(parts)}]"

    def _e_Color(self, node):
        return repr(node.value)

    def _e_Ident(self, node):
        if self._loop and node.name in self._series:
            return f"{node.name}[__i]"
        if node.name in self._fn_rename:
            return self._fn_rename[node.name]
        return node.name

    def _e_Unary(self, node):
        operand = self._expr(node.operand)
        if node.op == "not":
            return f"rt.logical_not({operand})"
        if node.op == "-":
            return f"(-({operand}))"
        return f"(+({operand}))"

    def _e_Binary(self, node):
        left = self._expr(node.left)
        right = self._expr(node.right)
        op = node.op
        if op == "/":
            return f"rt.safe_div({left}, {right})"
        if op == "%":
            return f"rt.mod({left}, {right})"
        if op == "and":
            # Scalar ctx (bar-loop / func): short-circuit. Vectorized: &.
            if self._loop or self._in_func:
                return f"(rt.truthy({left}) and rt.truthy({right}))"
            return f"(({left}) & ({right}))"
        if op == "or":
            if self._loop or self._in_func:
                return f"(rt.truthy({left}) or rt.truthy({right}))"
            return f"(({left}) | ({right}))"
        py_op = {
            "+": "+", "-": "-", "*": "*",
            "==": "==", "!=": "!=", "<": "<", "<=": "<=",
            ">": ">", ">=": ">=",
        }.get(op)
        if py_op is None:  # pragma: no cover - defensive
            raise PineUnsupportedError(
                f"unsupported operator {op!r}", node.line, node.col)
        return f"({left} {py_op} {right})"

    def _e_Ternary(self, node):
        # Vectorized path: rt.where over series. Scalar ctx (bar-loop / func):
        # lazy Python ternary so arms with get()/field access stay unevaluated.
        cond = self._expr(node.cond)
        a = self._expr(node.then)
        b = self._expr(node.otherwise)
        if self._loop or self._in_func:
            return f"(({a}) if rt.truthy({cond}) else ({b}))"
        return f"rt.where({cond}, {a}, {b})"

    def _e_Hist(self, node):
        if not self._loop:
            base = self._expr(node.value)
            idx = self._expr(node.index)
            return f"rt.shift({base}, {idx})"
        # Bar-loop history: rt.hist(arr, __i, k) reads arr[__i - k] (na if
        # out of range).  The index k may be a runtime expression (e.g. a
        # for-loop counter) for series / ta.* / scalar-history bases.
        idx = self._expr(node.index)
        val = node.value
        if isinstance(val, A.Ident):
            name = val.name
            if name in self._series:
                # source / hoisted series array: look back idx bars
                return f"rt.hist({name}, __i, {idx})"
            if name in self._scalar_names:
                # scalar var: k==0 reads the live value; k>=1 reads the
                # end-of-bar history buffer captured on prior iterations.
                k = self._const_hist_index(node)
                if k == 0:
                    return name
                return f"rt.hist(__h_{name}, __i, {k})"
            # Method/library params (arrays, UDTs, etc.) without a dedicated
            # series buffer: ``x[0]`` is x; deeper history is na.
            return f"rt.hist_value({name}, __i, {idx})"
        if isinstance(val, A.Call) and val.name.startswith("ta."):
            temp = self._ta_temp_for(val)
            return f"rt.hist({temp}, __i, {idx})"
        # Member / other bases: evaluate value, history only at k==0.
        base = self._expr(val)
        return f"rt.hist_value({base}, __i, {idx})"

    def _e_Member(self, node):
        base, attr = self._member_parts(node)
        if base == "color" and attr in COLORS:
            return repr(COLORS[attr])
        key = (base, attr)
        if key in MEMBER_CONSTANTS:
            return repr(MEMBER_CONSTANTS[key])
        # barstate.* is evaluated per-bar (loop) or as a series (vectorized).
        if base == "barstate" and isinstance(node.base, A.Ident):
            return self._barstate_expr(attr, node)
        # syminfo.*/timeframe.* vars come from the engine-bound _sym object.
        if base in ("syminfo", "timeframe") and isinstance(node.base, A.Ident):
            return f"_sym.{base}_{attr}"
        # Namespace `.all` value: the registry array of live objects
        # (label.all, line.all, box.all, polyline.all, table.all).
        if (isinstance(node.base, A.Ident) and attr == "all"
                and node.base.name in _ALL_NS):
            return f"{_ALL_NS[node.base.name]}.all()"
        # Namespace enum fallback: label.style_*, line.style_*, size.*, etc.
        if (
            isinstance(node.base, A.Ident)
            and node.base.name in {
                "label", "line", "box", "table", "plot", "hline",
                "location", "shape", "size", "extend", "xloc", "yloc",
                "display", "position", "format", "chart", "session",
                "currency", "dayofweek", "order", "scale", "text", "font",
                "adjustment", "barmerge", "alert", "strategy",
            }
            and not attr.startswith("_")
        ):
            if attr.startswith("style_"):
                return repr(attr[len("style_"):])
            return repr(attr)
        # Object field access: f.up_or_down → (f)['up_or_down']
        if isinstance(node.base, (A.Ident, A.Member, A.Call, A.Hist)):
            return f"({self._expr(node.base)})[{node.attr!r}]"
        raise PineUnsupportedError(
            f"unknown constant {base}.{attr}", node.line, node.col)

    def _barstate_expr(self, attr, node):
        """Per-bar barstate.* — scalars in the bar loop, series vectorized."""
        consts = {"ishistory": True, "isrealtime": False, "isnew": True,
                  "isconfirmed": True, "issettlement": False,
                  "isintrabar": False}
        if attr in ("islast", "islastconfirmedhistory"):
            if self._loop:
                return "(__i == __n - 1)"
            return "(bar_index == (__n - 1))"
        if attr == "isfirst":
            if self._loop:
                return "(__i == 0)"
            return "(bar_index == 0)"
        if attr in consts:
            return repr(consts[attr])
        raise PineUnsupportedError(
            f"unknown constant barstate.{attr}", node.line, node.col)

    def _e_Call(self, node: A.Call):
        name = node.name
        if getattr(node, "receiver", None) is not None:
            return self._receiver_method_call(node)
        if name in _OUTPUTS:
            return self._emit_output_call(node)
        if name in BUILDERS:
            return self._input_ref(node)
        if name.startswith("ta."):
            return self._ta_call(node)
        if name.startswith("math."):
            return self._math_call(node)
        if name == "color.new":
            return self._color_new(node)
        if name == "color.rgb":
            return f"cnew.rgb({self._call_args(node)})"
        if name == "color.from_gradient":
            return f"cnew.from_gradient({self._call_args(node)})"
        if name in ("color.r", "color.g", "color.b", "color.t"):
            fn = name.split(".", 1)[1]
            return f"cnew.{fn}({self._call_args(node)})"
        if name.startswith("color."):
            attr = name.split(".", 1)[1]
            if attr in COLORS:
                return repr(COLORS[attr])
            raise PineUnsupportedError(
                f"unknown colour {name}", node.line, node.col)
        # Registry arrays: label.all.size(), polyline.all.get(i), … — must
        # run before the generic namespace routing below.
        parts = name.split(".")
        if (len(parts) == 3 and parts[0] in _ALL_NS
                and parts[1] == "all" and parts[2] in _ARRAY_METHODS):
            base = f"{_ALL_NS[parts[0]]}.all()"
            args = self._call_args(node)
            m = _ARRAY_METHODS[parts[2]]
            return f"_arr.{m}({base}{', ' + args if args else ''})"
        if name.startswith("array."):
            meth = name.split(".", 1)[1]
            py = _ARRAY_METHODS.get(meth)
            if py is None:
                raise PineUnsupportedError(
                    f"unknown function {name}()", node.line, node.col)
            return f"_arr.{py}({self._call_args(node)})"
        if name.startswith("map."):
            meth = name.split(".", 1)[1]
            py = _MAP_METHODS.get(meth)
            if py is None:
                raise PineUnsupportedError(
                    f"unknown function {name}()", node.line, node.col)
            return f"_map.{py}({self._call_args(node)})"
        if name.startswith("line."):
            meth = name.split(".", 1)[1]
            if meth not in _LINE_METHODS:
                raise PineUnsupportedError(
                    f"unknown function {name}()", node.line, node.col)
            return f"_ln.{meth}({self._call_args(node)})"
        if name.startswith("label."):
            meth = name.split(".", 1)[1]
            if meth not in _LABEL_METHODS:
                raise PineUnsupportedError(
                    f"unknown function {name}()", node.line, node.col)
            return f"_lb.{meth}({self._call_args(node)})"
        if name.startswith("str."):
            return self._str_call(node)
        if name.startswith("table."):
            return self._table_call(node)
        if name.startswith("box."):
            return self._box_call(node)
        if name.startswith("polyline."):
            return self._polyline_call(node)
        if name.startswith("linefill."):
            return self._linefill_call(node)
        if name.startswith("chart."):
            return self._chart_call(node)
        if name.startswith("runtime."):
            return self._runtime_call(node)
        if name.startswith("matrix."):
            meth = name.split(".", 1)[1]
            return f"_mtx.{meth}({self._call_args(node)})"
        if name.startswith("log."):
            meth = name.split(".", 1)[1]
            if meth not in ("info", "warning", "error"):
                raise PineUnsupportedError(
                    f"unknown function {name}()", node.line, node.col)
            return f"_log.{meth}({self._call_args(node)})"
        if name.startswith("ticker."):
            meth = name.split(".", 1)[1]
            return f"_tick.{meth}({self._call_args(node)})"
        if name == "request.security":
            # Same-dataset identity: the engine has one symbol/timeframe, so
            # evaluate the expression argument in the current context.
            if len(node.args) >= 3:
                return self._expr(node.args[2])
            return "rt.NA"
        if name.startswith("request."):
            raise PineUnsupportedError(
                f"{name}() requires external market data which this engine "
                "does not provide", node.line, node.col)
        if name == "chart.point.new" or name == "chart.point":
            return f"_chart.point({self._call_args(node)})"
        if name.endswith(".new"):
            tname = name[:-4]
            args = self._call_args(node)
            if tname in self._lib_type_map:
                return f"_udt.new_{self._lib_type_map[tname]}({args})"
            if tname in self._udt_rename:
                return f"_udt.new_{self._udt_rename[tname]}({args})"
            if tname.isidentifier():
                return f"_udt.new_{tname}({args})"
        if name in _BARE_FUNCS:
            return f"{_BARE_FUNCS[name]}({self._call_args(node)})"
        if "." not in name:
            py = self._fn_rename.get(name, name)
            args = self._call_args(node)
            sid = self._sid_kw(name)
            if args and sid:
                return f"{py}({args}, {sid})"
            if sid:
                return f"{py}({sid})"
            return f"{py}({args})"
        root = name.split(".", 1)[0]
        if root in self._lib_aliases:
            # alias.fn(...) or alias.nested.fn — LibNS attribute chain
            bare = name.split(".", 1)[-1]
            args = self._call_args(node)
            sid = self._sid_kw(bare)
            if args and sid:
                return f"{name}({args}, {sid})"
            if sid:
                return f"{name}({sid})"
            return f"{name}({args})"
        # Instance method sugar: ``obj.meth(a, b)`` → meth(obj, a, b)
        meth_call = self._instance_method_call(name, node)
        if meth_call is not None:
            return meth_call
        raise PineUnsupportedError(
            f"unknown function {name}()", node.line, node.col)

    def _sid_kw(self, fname: str):
        """Emit ``__sid=N`` kw for callees that declare function-local var."""
        if fname not in self._funcs_with_var:
            return ""
        return f"__sid={self._next_sid()}"

    def _method_dispatch(self, meth: str, recv: str, node: A.Call):
        """Lower ``recv.meth(args)`` for user methods and builtin object ns."""
        args = self._call_args(node)
        tail = f", {args}" if args else ""
        sid = self._sid_kw(meth)
        sid_tail = f", {sid}" if sid else ""
        # Pine built-in shallow copy: chart.point.copy(), Type.copy(id),
        # and array/map instance .copy(). Must not route Type.copy → array.
        if meth == "copy":
            if getattr(node, "receiver", None) is not None:
                # obj.copy(...) — kwargs like force_overlay are accepted and
                # ignored by the runtime copy helpers.
                return f"rt.dyn_copy({recv})"
            if args:
                # TypeName.copy(obj) — single arg is the object (may contain commas)
                return f"rt.dyn_copy({args})"
            return f"rt.dyn_copy({recv})"
        if meth in self._methods:
            return f"__methods[{meth!r}]({recv}{tail}{sid_tail})"
        # Instance .delete() on any drawing object (or array of them).
        # After the user-method check so library ``method delete`` wins.
        if meth == "delete":
            return f"rt.obj_delete({recv})"
        if meth in _ARRAY_METHODS:
            return f"_arr.{_ARRAY_METHODS[meth]}({recv}{tail})"
        if meth in _MAP_METHODS:
            return f"_map.{_MAP_METHODS[meth]}({recv}{tail})"
        # String instance sugar: "…".format(a), s.upper(), …
        if meth in _STR_INSTANCE_METHODS:
            return f"_str.{meth}({recv}{tail})"
        # Drawing-object methods shared by several namespaces (set_xy,
        # set_color, …) are chosen by the receiver's runtime ``_kind``.
        cands = [(kind, ns) for kind, ns, table in (
            ("line", "_ln", _LINE_METHODS), ("label", "_lb", _LABEL_METHODS),
            ("box", "_box", _BOX_METHODS),
            ("polyline", "_pl", _POLYLINE_METHODS),
            ("linefill", "_lf", _LINEFILL_METHODS)) if meth in table]
        if len(cands) > 1:
            sel = f"{cands[-1][1]}.{meth}"
            for kind, ns in reversed(cands[:-1]):
                sel = (f"({ns}.{meth} if __rk == {kind!r} else {sel})")
            # na/None receivers get __rk=None → last candidate, whose
            # namespace method treats unknown ids as no-ops (TV would raise).
            return (f"(lambda __r: (lambda __rk: ({sel})(__r{tail}))"
                    f"(__r.get('_kind') if isinstance(__r, dict) else None))"
                    f"({recv})")
        if len(cands) == 1:
            return f"{cands[0][1]}.{meth}({recv}{tail})"
        # Unknown instance method: still emit user-method table lookup so
        # library overloads registered under the same name can resolve.
        return f"__methods[{meth!r}]({recv}{tail}{sid_tail})"

    def _receiver_method_call(self, node: A.Call):
        recv = self._expr(node.receiver)
        return self._method_dispatch(node.name, recv, node)

    def _instance_method_call(self, name: str, node: A.Call):
        """Lower ``receiver.meth(args)`` for user methods and builtins.

        Supports dotted receivers: ``this.obj.delete()``,
        ``lastObject.zigzagLine.delete()``.
        """
        parts = name.split(".")
        if len(parts) < 2:
            return None
        root = parts[0]
        if root in _NS_ROOTS or root in self._lib_aliases:
            return None
        if not all(p.isidentifier() for p in parts):
            return None
        meth = parts[-1]
        # Match ``_e_Member`` field access: (base)['attr']
        recv = parts[0]
        if self._loop and recv in self._series:
            recv = f"{recv}[__i]"
        for attr in parts[1:-1]:
            recv = f"({recv})[{attr!r}]"
        return self._method_dispatch(meth, recv, node)

    def _str_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        args = self._call_args(node)
        if meth == "tostring":
            return f"_str.tostring({args})"
        if meth == "tonumber":
            return f"_str.tonumber({args})"
        if meth in ("format", "length", "contains", "startswith", "endswith",
                    "substring", "replace", "lower", "upper", "trim",
                    "match", "pos", "repeat", "replace_all", "split",
                    "format_time"):
            return f"_str.{meth}({args})"
        raise PineUnsupportedError(
            f"unknown function {node.name}()", node.line, node.col)

    def _table_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        return f"_tbl.{meth}({self._call_args(node)})"

    def _box_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        if meth not in _BOX_METHODS and meth != "new":
            raise PineUnsupportedError(
                f"unknown function {node.name}()", node.line, node.col)
        return f"_box.{meth}({self._call_args(node)})"

    def _polyline_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        return f"_pl.{meth}({self._call_args(node)})"

    def _linefill_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        return f"_lf.{meth}({self._call_args(node)})"

    def _chart_call(self, node: A.Call):
        # chart.point / chart.point.new / chart.point.from_index / …
        rest = node.name.split(".", 1)[1]
        args = self._call_args(node)
        if rest == "point.copy":
            return f"rt.obj_copy({args})"
        if rest == "point.from_index":
            return f"_chart.from_index({args})"
        if rest == "point.from_time":
            return f"_chart.from_time({args})"
        if rest == "point.now":
            idx = "__i" if self._loop else "(__n - 1)"
            arg = self._expr(node.args[0]) if node.args else "rt.NA"
            return f"_chart.from_index({idx}, {arg})"
        if rest == "point" or rest == "point.new" or rest.startswith("point."):
            return f"_chart.point({args})"
        raise PineUnsupportedError(
            f"unknown function {node.name}()", node.line, node.col)

    def _runtime_call(self, node: A.Call):
        meth = node.name.split(".", 1)[1]
        if meth == "error":
            return f"rt.error({self._call_args(node)})"
        raise PineUnsupportedError(
            f"unknown function {node.name}()", node.line, node.col)

    def _ta_temp_for(self, node: A.Call):
        """Hoist a ta.* call to a pre-loop temp array and return its name.

        The temp is always rendered VECTORIZED (a full-series ta.py call) so
        the bar loop can index it as ``__ta_k[__i]``.  Temps are deduplicated
        by their emitted vectorized string, so identical ta.* calls share one.
        """
        saved = self._loop
        self._loop = False
        try:
            emit_str = self._ta_emit_vectorized(node)
        finally:
            self._loop = saved
        temp = self._ta_temps.get(emit_str)
        if temp is None:
            temp = f"__ta_{self._ta_counter}"
            self._ta_counter += 1
            self._ta_temps[emit_str] = temp
        return temp

    def _ta_preloop_ok(self, node):
        """True if every free name in node is available before the bar loop."""
        if isinstance(node, (A.Num, A.Str, A.Bool, A.Na, A.Color)):
            return True
        if isinstance(node, A.Member):
            # color.red etc. are const; obj.field needs the base available.
            if isinstance(node.base, A.Ident) and node.base.name in (
                    "color", "plot", "plotshape", "plotchar", "plotcandle",
                    "hline", "barstate", "location", "shape", "size",
                    "position", "xloc", "yloc", "extend", "display",
                    "line", "label", "chart", "order", "format", "scale"):
                return True
            return self._ta_preloop_ok(node.base)
        if isinstance(node, A.Ident):
            name = node.name
            if name in self._series or name in SOURCE_NAMES:
                return True
            if name in self._var_names or name in self._const_env:
                return True
            if name in self._preloop_scalar_names:
                return True
            return False
        if isinstance(node, A.Unary):
            return self._ta_preloop_ok(node.operand)
        if isinstance(node, A.Binary):
            return (self._ta_preloop_ok(node.left)
                    and self._ta_preloop_ok(node.right))
        if isinstance(node, A.Ternary):
            return (self._ta_preloop_ok(node.cond)
                    and self._ta_preloop_ok(node.then)
                    and self._ta_preloop_ok(node.otherwise))
        if isinstance(node, A.Hist):
            return (self._ta_preloop_ok(node.value)
                    and self._ta_preloop_ok(node.index))
        if isinstance(node, A.Call):
            if node.name in self._func_names:
                return False
            return (all(self._ta_preloop_ok(a) for a in node.args)
                    and all(self._ta_preloop_ok(v)
                            for v in node.kwargs.values()))
        if isinstance(node, A.ArrayLit):
            return all(self._ta_preloop_ok(e) for e in node.elements)
        return False

    def _prev_bar_expr(self, node):
        """Value of ``node`` one bar ago (bar-loop only)."""
        if isinstance(node, A.Ident):
            name = node.name
            if name in self._series:
                return f"rt.hist({name}, __i, 1)"
            self._hist_scalars.add(name)
            return f"rt.hist(__h_{name}, __i, 1)"
        raise PineUnsupportedError(
            "history of this expression is not supported for ta.cross*",
            getattr(node, "line", 0), getattr(node, "col", 0))

    def _ta_cross_loop(self, node, fn):
        """Per-bar crossover/crossunder/cross when args are loop scalars."""
        if len(node.args) < 2:
            raise PineUnsupportedError(
                f"ta.{fn}() expects two arguments", node.line, node.col)
        a, b = node.args[0], node.args[1]
        ea, eb = self._expr(a), self._expr(b)
        pa, pb = self._prev_bar_expr(a), self._prev_bar_expr(b)
        if fn == "crossover":
            return (f"(1.0 if (({ea}) > ({eb}) and ({pa}) <= ({pb})) "
                    f"else 0.0)")
        if fn == "crossunder":
            return (f"(1.0 if (({ea}) < ({eb}) and ({pa}) >= ({pb})) "
                    f"else 0.0)")
        # cross = crossover or crossunder
        return (
            f"(1.0 if ((({ea}) > ({eb}) and ({pa}) <= ({pb})) or "
            f"(({ea}) < ({eb}) and ({pa}) >= ({pb}))) else 0.0)"
        )

    def _ta_emit_vectorized(self, node):
        fn = node.name[3:]
        fn = _TA_RENAME.get(fn, fn)
        pos = [self._expr(a) for a in node.args]
        prepend, insert_at = _TA_IMPLICIT.get(fn, ((), None))
        if prepend:
            # Only inject default source when user omitted it (2-arg form).
            if fn in ("pivothigh", "pivotlow") and len(node.args) >= 3:
                pass
            elif insert_at is None:
                pos = list(prepend) + pos
            else:
                pos = pos[:insert_at] + list(prepend) + pos[insert_at:]
        parts = list(pos)
        for k, v in node.kwargs.items():
            parts.append(f"{k}={self._expr(v)}")
        return f"ta.{fn}({', '.join(parts)})"

    def _ta_call(self, node):
        """Emit a ta.* call, injecting the OHLCV sources Pine passes implicitly.

        In bar-loop mode, series-pure calls are hoisted to pre-loop temps.
        Calls that reference loop-only scalars (e.g. ``ta.cross(close, y_up)``)
        are lowered per-bar when possible.
        """
        fn = node.name[3:]
        fn = _TA_RENAME.get(fn, fn)
        if self._loop:
            args_ok = all(self._ta_preloop_ok(a) for a in node.args)
            kw_ok = all(self._ta_preloop_ok(v) for v in node.kwargs.values())
            if args_ok and kw_ok:
                return f"{self._ta_temp_for(node)}[__i]"
            if fn in ("cross", "crossover", "crossunder"):
                return self._ta_cross_loop(node, fn)
            # Method-local / UDT-field sources: accumulate a call-site series.
            key_id = self._ta_counter
            self._ta_counter += 1
            parts = [self._expr(a) for a in node.args]
            for k, v in node.kwargs.items():
                parts.append(self._expr(v))
            arglist = ", ".join(parts)
            return f"rt.ta_bar({fn!r}, {key_id}, __i, {arglist})"
        return self._ta_emit_vectorized(node)

    def _call_args(self, node):
        parts = [self._expr(a) for a in node.args]
        for k, v in node.kwargs.items():
            parts.append(f"{k}={self._expr(v)}")
        return ", ".join(parts)

    def _math_call(self, node):
        fn = node.name.split(".", 1)[1]
        if fn in _MATH_UNARY:
            return f"m.{fn}({self._call_args(node)})"
        if fn == "cum":
            return f"ta.cum({self._call_args(node)})"
        if fn == "random":
            return f"rt.mrandom({self._call_args(node)})"
        if fn == "round_to_mintick":
            return f"rt.round_to_mintick({self._call_args(node)})"
        alias = {"max": "max", "min": "min", "avg": "avg",
                 "pow": "pow", "round": "round", "sum": "sum"}
        if fn in alias:
            return f"m.{alias[fn]}({self._call_args(node)})"
        raise PineUnsupportedError(
            f"unsupported math.{fn}()", node.line, node.col)

    def _color_new(self, node):
        if node.args:
            base = self._expr(node.args[0])
        elif "color" in node.kwargs:
            base = self._expr(node.kwargs["color"])
        else:
            base = "'#000000'"
        if len(node.args) > 1:
            transp = self._expr(node.args[1])
        elif "transp" in node.kwargs:
            transp = self._expr(node.kwargs["transp"])
        else:
            transp = "0"
        return f"cnew.new({base}, {transp})"

    def _input_ref(self, node):
        cached = self._input_nodes.get(id(node))
        if cached is None:
            cached = self._register_input(node)
            self._input_nodes[id(node)] = cached
        input_id, entry = cached
        if entry["type"] == "source":
            # resolved source name -> the array bound as a local
            return f"__ns[inp[{input_id!r}]]"
        return f"inp[{input_id!r}]"

    # -- output collectors ------------------------------------------------
    def _emit_output_call(self, node: A.Call):
        name = node.name
        if name == "fill":
            return self._out_fill(node)
        if name == "hline":
            return self._out_hline(node)
        if name in ("bgcolor", "barcolor"):
            return self._out_bgbar(node)
        return self._out_plot(node)

    def _emit_output_loop(self, node: A.Call):
        """Emit an output call in bar-loop mode.

        ``plot``/``plotshape``/``plotchar``/``plotcandle`` and
        ``bgcolor``/``barcolor`` accumulate a per-bar value into a pre-loop
        buffer, then issue ONE collector call after the loop.  ``hline`` and
        ``fill`` take series-pure/constant arguments only, so they render the
        collector call once (deferred to after the loop); a per-bar-dependent
        argument raises ``PineUnsupportedError``.
        """
        name = node.name
        if name in ("hline", "fill"):
            return self._emit_output_loop_static(node)

        plot_id = self._next_plot_id()
        is_bg = name in ("bgcolor", "barcolor")
        out_var = f"__out_{plot_id}"

        # Per-bar value: for bgcolor/barcolor the "value" is the colour itself,
        # so it goes into an object series; plots hold a float series.
        if is_bg:
            value = self._expr(node.args[0]) if node.args else "None"
            self._pre_loop_alloc.append(
                f"{out_var} = rt.new_object_series(__n)")
            self._emit(f"{out_var}[__i] = {value}")
            title = self._positional_or_kw(node, 1, "title")
            self.plots.append({
                "id": plot_id, "kind": name,
                "title": self._static_str(node, 1, "title", plot_id),
                "type": name, "overlay": True, "defaultColor": None,
            })
            self._deferred_outputs.append(
                f"out.{name}({plot_id!r}, {out_var}, title={title})")
            return

        # plot / plotshape / plotchar / plotcandle / plotbar / plotarrow
        series_arg = 2 if name in ("plotbar", "plotcandle") \
            and len(node.args) >= 4 else 0
        series = self._expr(node.args[series_arg]) if node.args else "rt.NA"
        title = self._positional_or_kw(node, 1, "title")
        style = self._kw(node, "style", repr("line"))
        linewidth = self._kw(node, "linewidth", "1")
        is_shape = name in ("plotshape", "plotchar", "plotarrow")
        default_shape = "arrowup" if name == "plotarrow" else "circle"
        collector = "plotshape" if name == "plotarrow" else name
        meta = {
            "id": plot_id, "kind": name,
            "title": self._static_str(node, 1, "title", plot_id),
            "type": "shape" if is_shape else self._static_plot_type(node),
            "overlay": self._overlay,
            "defaultColor": self._static_color(node),
        }
        if is_shape:
            meta["shape"] = self._static_member(node, "style", default_shape)
            meta["location"] = self._static_member(
                node, "location", "abovebar")
            meta["size"] = self._static_member(node, "size", "normal")
            if name == "plotchar":
                meta["char"] = self._static_str(node, None, "char", "•")
            meta["offsetPx"] = 20
            try:
                meta["offsetBars"] = int(self._const(
                    node.kwargs["offset"])) if "offset" in node.kwargs else 0
            except (PineError, KeyError, TypeError, ValueError):
                meta["offsetBars"] = 0
        self.plots.append(meta)
        self._pre_loop_alloc.append(f"{out_var} = rt.new_series(__n)")
        self._emit(f"{out_var}[__i] = {series}")

        # Colour: constant -> pass literal; per-bar expr -> object buffer.
        color_node = node.kwargs.get("color")
        color_arg = "None"
        if color_node is not None:
            try:
                const_color = self._const(color_node)
                color_arg = repr(const_color)
            except PineError:
                col_var = f"__col_{plot_id}"
                self._pre_loop_alloc.append(
                    f"{col_var} = rt.new_object_series(__n)")
                self._emit(f"{col_var}[__i] = {self._expr(color_node)}")
                color_arg = col_var
        if is_shape:
            loc = self._kw(node, "location", repr("abovebar"))
            shp = self._kw(node, "style", repr(default_shape))
            size = self._kw(node, "size", repr("normal"))
            ch = self._kw(node, "char", repr("•")) if name == "plotchar" \
                else "None"
            # text= on plotshape is decorative; prefer char when present.
            text_kw = node.kwargs.get("text")
            if name == "plotshape" and text_kw is not None and ch == "None":
                try:
                    ch = repr(self._const(text_kw))
                except PineError:
                    ch = self._expr(text_kw)
            textcolor = self._kw(node, "textcolor", "None")
            offset_bars = self._kw(node, "offset", "0")
            self._deferred_outputs.append(
                f"out.{collector}({plot_id!r}, {out_var}, title={title}, "
                f"color={color_arg}, style={shp}, location={loc}, "
                f"size={size}, char={ch}, textcolor={textcolor}, "
                f"offset_bars={offset_bars}, offset_px=20)")
        else:
            self._deferred_outputs.append(
                f"out.plot({plot_id!r}, {out_var}, title={title}, "
                f"color={color_arg}, style={style}, linewidth={linewidth})")

    def _emit_output_loop_static(self, node: A.Call):
        """hline/fill in loop mode: arguments must be series-pure / constant."""
        func_names = {s.name for s in self.module.body
                      if isinstance(s, A.FuncDef)}
        for arg in list(node.args) + list(node.kwargs.values()):
            if not self._series_pure(arg, func_names):
                raise PineUnsupportedError(
                    f"'{node.name}' arguments must not depend on per-bar "
                    "state; use a source, ta.* result, or constant",
                    node.line, node.col)
        # Render the collector call vectorized (outside the loop).
        saved = self._loop
        self._loop = False
        try:
            call = self._emit_output_call(node)
        finally:
            self._loop = saved
        self._deferred_outputs.append(call)

    def _kw(self, node, key, default="None"):
        if key in node.kwargs:
            return self._expr(node.kwargs[key])
        return default

    def _positional_or_kw(self, node, index, key, default="None"):
        if len(node.args) > index:
            return self._expr(node.args[index])
        return self._kw(node, key, default)

    def _out_plot(self, node: A.Call):
        name = node.name
        # plotbar/plotcandle carry OHLC; the collector stores the close.
        series_arg = 2 if name in ("plotbar", "plotcandle") \
            and len(node.args) >= 4 else 0
        series = self._expr(node.args[series_arg]) if node.args else "rt.NA"
        title = self._positional_or_kw(node, 1, "title")
        style = self._kw(node, "style", repr("line"))
        linewidth = self._kw(node, "linewidth", "1")
        plot_id = self._next_plot_id()
        # plotarrow renders as a shape (arrow up/down by sign client-side).
        is_shape = name in ("plotshape", "plotchar", "plotarrow")
        default_shape = "arrowup" if name == "plotarrow" else "circle"
        collector = "plotshape" if name == "plotarrow" else name
        # Constant colour → literal; else runtime expr (may be series).
        color_node = node.kwargs.get("color")
        if color_node is not None:
            try:
                c = self._const(color_node)
                # Runtime variable names (plotColor etc.) look like constants
                # to _const() (returns the ident name as a string) but are
                # per-bar values — only accept hex colours and known names.
                if isinstance(c, str) and not c.startswith("#"):
                    raise PineError("runtime color expression", 0, 0)
                color = repr(c)
            except PineError:
                color = self._expr(color_node)
        else:
            color = "None"
        meta = {
            "id": plot_id,
            "kind": name,   # plot / plotshape / plotchar / plotcandle
            "title": self._static_str(node, 1, "title", plot_id),
            "type": "shape" if is_shape else self._static_plot_type(node),
            "overlay": self._overlay,
            "defaultColor": self._static_color(node),
        }
        if is_shape:
            meta["shape"] = self._static_member(node, "style", default_shape)
            meta["location"] = self._static_member(
                node, "location", "abovebar")
            meta["size"] = self._static_member(node, "size", "normal")
            if name == "plotchar":
                meta["char"] = self._static_str(node, None, "char", "•")
            meta["offsetPx"] = 20
            try:
                meta["offsetBars"] = int(self._const(
                    node.kwargs["offset"])) if "offset" in node.kwargs else 0
            except (PineError, KeyError, TypeError, ValueError):
                meta["offsetBars"] = 0
            text_kw = node.kwargs.get("text")
            ch = self._kw(node, "char", repr("•")) if name == "plotchar" \
                else "None"
            if name == "plotshape" and text_kw is not None and ch == "None":
                try:
                    ch = repr(self._const(text_kw))
                    meta["char"] = self._const(text_kw)
                except PineError:
                    ch = self._expr(text_kw)
            self.plots.append(meta)
            loc = self._kw(node, "location", repr("abovebar"))
            shp = self._kw(node, "style", repr(default_shape))
            size = self._kw(node, "size", repr("normal"))
            textcolor = self._kw(node, "textcolor", "None")
            offset_bars = self._kw(node, "offset", "0")
            return (f"out.{collector}({plot_id!r}, {series}, title={title}, "
                    f"color={color}, style={shp}, location={loc}, "
                    f"size={size}, char={ch}, textcolor={textcolor}, "
                    f"offset_bars={offset_bars}, offset_px=20)")
        lw_node = node.args[3] if len(node.args) > 3 else node.kwargs.get("linewidth")
        if lw_node is not None:
            try:
                meta["lineWidth"] = max(1, min(5, int(self._const(lw_node))))
            except (PineError, TypeError, ValueError):
                pass
        if "zorder" in node.kwargs:
            try:
                meta["zOrder"] = int(self._const(node.kwargs["zorder"]))
            except (PineError, TypeError, ValueError):
                pass
        self.plots.append(meta)
        return (f"out.plot({plot_id!r}, {series}, title={title}, "
                f"color={color}, style={style}, linewidth={linewidth})")

    def _out_hline(self, node: A.Call):
        price = self._expr(node.args[0]) if node.args else "0"
        title = self._positional_or_kw(node, 1, "title")
        color = self._kw(node, "color")
        plot_id = self._next_plot_id()
        self.plots.append({
            "id": plot_id, "kind": "hline",
            "title": self._static_str(node, 1, "title", plot_id),
            "type": "hline", "overlay": self._overlay,
            "defaultColor": self._static_color(node),
        })
        return (f"out.hline({plot_id!r}, {price}, title={title}, "
                f"color={color})")

    def _out_fill(self, node: A.Call):
        a = self._expr(node.args[0]) if node.args else "None"
        b = self._expr(node.args[1]) if len(node.args) > 1 else "None"
        color = self._kw(node, "color")
        title = self._kw(node, "title")
        plot_id = self._next_plot_id()
        self.plots.append({
            "id": plot_id, "kind": "fill",
            "title": self._static_str(node, 2, "title", plot_id),
            "type": "fill", "overlay": self._overlay,
            "defaultColor": self._static_color(node),
        })
        return (f"out.fill({plot_id!r}, {a}, {b}, color={color}, "
                f"title={title})")

    def _out_bgbar(self, node: A.Call):
        color = self._expr(node.args[0]) if node.args else "None"
        title = self._positional_or_kw(node, 1, "title")
        plot_id = self._next_plot_id()
        self.plots.append({
            "id": plot_id, "kind": node.name,
            "title": self._static_str(node, 1, "title", plot_id),
            "type": node.name, "overlay": True,
            "defaultColor": None,
        })
        return f"out.{node.name}({plot_id!r}, {color}, title={title})"

    # -- static metadata extraction (best-effort, never raises) ----------
    def _static_str(self, node, index, key, fallback):
        cand = None
        if index is not None and len(node.args) > index and isinstance(
                node.args[index], A.Str):
            cand = node.args[index].value
        elif key in node.kwargs and isinstance(node.kwargs[key], A.Str):
            cand = node.kwargs[key].value
        return cand if cand else fallback

    def _static_color(self, node):
        col = node.kwargs.get("color")
        if col is None:
            return None
        try:
            return self._const(col)
        except PineError:
            return None

    def _static_plot_type(self, node):
        style = node.kwargs.get("style")
        if isinstance(style, A.Member):
            base, attr = self._member_parts(style)
            const = MEMBER_CONSTANTS.get((base, attr))
            if const:
                return _PLOT_STYLE_TO_TYPE.get(const, "line")
        return "line"

    def _static_member(self, node, key, default):
        """Resolve location.*/shape.*/size.* kwargs to a plain string."""
        n = node.kwargs.get(key)
        if n is None:
            return default
        if isinstance(n, A.Member):
            base, attr = self._member_parts(n)
            return MEMBER_CONSTANTS.get((base, attr), default)
        try:
            return self._const(n)
        except PineError:
            return default


# ---------------------------------------------------------------------------
# Colour helpers used both at transpile time and by the runtime ``cnew``.
# ---------------------------------------------------------------------------

def _apply_alpha(base, transp):
    """color.new: transp is 0..100 (0 opaque). Return #RRGGBBAA."""
    base = base or "#000000"
    if base.startswith("#") and len(base) >= 7:
        rgb = base[1:7]
    else:
        rgb = "000000"
    try:
        t = max(0.0, min(100.0, float(transp)))
    except (TypeError, ValueError):
        t = 0.0
    alpha = int(round((1.0 - t / 100.0) * 255))
    return f"#{rgb}{alpha:02x}"


def _parse_color(c):
    """Return (r, g, b, transp0_100) from #RRGGBB / #RRGGBBAA / named."""
    if c is None:
        return 0, 0, 0, 100.0
    if isinstance(c, (int, float)):
        return 0, 0, 0, 100.0
    s = str(c).strip()
    if s in COLORS:
        s = COLORS[s]
    if not s.startswith("#"):
        s = "#" + s
    h = s[1:]
    if len(h) >= 8:
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        a = int(h[6:8], 16)
        transp = (1.0 - a / 255.0) * 100.0
        return r, g, b, transp
    if len(h) >= 6:
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 0.0
    return 0, 0, 0, 100.0


def _from_gradient_scalar(value, bottom_value, top_value,
                          bottom_color, top_color):
    """Scalar TV color.from_gradient — linear RGBA blend, clamped."""
    try:
        v = float(value)
        lo = float(bottom_value)
        hi = float(top_value)
    except (TypeError, ValueError):
        return None
    if v != v:  # NaN
        return None
    br, bg, bb, bt = _parse_color(bottom_color)
    tr, tg, tb, tt = _parse_color(top_color)
    if hi == lo:
        t = 0.5
    else:
        t = (v - lo) / (hi - lo)
        t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
    r = int(round(br + (tr - br) * t))
    g = int(round(bg + (tg - bg) * t))
    b = int(round(bb + (tb - bb) * t))
    transp = bt + (tt - bt) * t
    return _apply_alpha(f"#{r:02x}{g:02x}{b:02x}", transp)


def _from_gradient(value, bottom_value, top_value, bottom_color, top_color):
    """TV color.from_gradient — scalar or per-bar series value."""
    if hasattr(value, "__len__") and not isinstance(value, (str, bytes, dict)):
        try:
            n = len(value)
        except TypeError:
            n = None
        if n is not None and not isinstance(value, (int, float)):
            def _pick(x, i):
                if hasattr(x, "__len__") and not isinstance(
                        x, (str, bytes, dict)):
                    try:
                        return x[i]
                    except Exception:
                        return x
                return x
            return [
                _from_gradient_scalar(
                    value[i],
                    _pick(bottom_value, i),
                    _pick(top_value, i),
                    _pick(bottom_color, i),
                    _pick(top_color, i),
                )
                for i in range(n)
            ]
    return _from_gradient_scalar(
        value, bottom_value, top_value, bottom_color, top_color)


# ---------------------------------------------------------------------------
# Public facades.
# ---------------------------------------------------------------------------

def transpile(module: A.Module, bindings=None) -> TranspileResult:
    """Lower a validated module to Python source + metadata."""
    return Transpiler(module, bindings=bindings).run()


def compile_source(source: str, *, libraries=None, store_lookup=None) -> dict:
    """Parse, validate and transpile Pine source for /api/pine/compile.

    ``libraries`` is an optional ``{name_or_path: pine_source}`` map used to
    resolve ``import`` statements. Never raises on Pine errors: they are
    returned as ``errors`` records.
    """
    from .libraries import load_import_graph

    # TradingView's editor may save scripts with a UTF-8 BOM — strip it.
    source = source.lstrip("﻿")
    try:
        module, bindings = load_import_graph(
            source, libraries=libraries, store_lookup=store_lookup)
        validate(module)
        for _, _, lib_mod in bindings:
            validate(lib_mod)
        result = transpile(module, bindings=bindings)
        # Round-trip guard: the emitted source must be valid Python.
        _py_builtins.compile(result.python_source, "<pine>", "exec")
    except PineError as exc:
        return {
            "ok": False,
            "inputsSchema": [],
            "plots": [],
            "errors": [{"line": exc.line, "col": exc.col,
                        "message": exc.message}],
        }
    title = None
    if module.decl is not None and module.decl.args:
        first = module.decl.args[0]
        if isinstance(first, A.Str):
            title = first.value
    kind = getattr(module, "kind", "indicator") or "indicator"
    return {
        "ok": True,
        "title": title,
        "kind": kind,
        "overlay": bool(result.overlay),
        "inputsSchema": result.inputs_schema,
        "plots": result.plots,
        "pythonSource": result.python_source,
        "errors": [],
    }
