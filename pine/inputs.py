"""input.* schema builders and user-value resolution.

Builders run at compile time (02b-2 transpiler assigns ids in source
order); resolve() applies a user-provided value with type coercion,
min/max clamping, and options membership — falling back to the default.
"""

# Keywords accepted into the schema entry.
_SCHEMA_KEYS = frozenset({
    "minval", "maxval", "step", "options", "group", "tooltip", "title",
    "display",
})

# Pine allows these but we only need them for parse/compile, not schema.
_IGNORED_KEYS = frozenset({
    "inline", "confirm", "active", "inline_id",
})


def _entry(kind, default, title, kw):
    e = {"type": kind, "default": default}
    if title is not None:
        e["title"] = title
    for k in ("minval", "maxval", "step", "options", "group", "tooltip", "display"):
        if kw.get(k) is not None:
            e[k] = kw[k]
    return e


def _filter_kw(kw):
    out = {}
    for k, v in kw.items():
        if k in _IGNORED_KEYS:
            continue
        if k in _SCHEMA_KEYS:
            out[k] = v
    return out


def _merge_positionals(title, rest, kw):
    """Map Pine positional overloads after ``(defval, title, ...)``.

    Forms:
      * ``(defval, title, options, tooltip?, ...)`` when 3rd is a list
      * ``(defval, title, minval, maxval?, step?, tooltip?, ...)`` otherwise
    """
    kw = _filter_kw(kw)
    if title is not None and "title" not in kw:
        pass  # title handled by caller
    if not rest:
        return title, kw
    first = rest[0]
    if isinstance(first, (list, tuple)):
        kw.setdefault("options", list(first))
        if len(rest) > 1 and rest[1] is not None:
            kw.setdefault("tooltip", rest[1])
        return title, kw
    names = ("minval", "maxval", "step", "tooltip")
    for name, val in zip(names, rest):
        if val is not None:
            kw.setdefault(name, val)
    return title, kw


def _int_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("int", int(round(float(defval))), title, kw)


def _float_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("float", float(defval), title, kw)


def _bool_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("bool", bool(defval), title, kw)


def _string_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("string", str(defval), title, kw)


def _source_builder(defval, title=None, *rest, **kw):
    # defval arrives as the SOURCE NAME string ("close", "hl2", ...);
    # the transpiler resolves names to arrays.
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("source", str(defval), title, kw)


def _timeframe_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("timeframe", str(defval), title, kw)


def _color_builder(defval, title=None, *rest, **kw):
    title, kw = _merge_positionals(title, rest, kw)
    return _entry("color", str(defval), title, kw)


def _enum_builder(defval, title=None, *rest, **kw):
    """``input.enum`` — treat like string with options when provided."""
    title, kw = _merge_positionals(title, rest, kw)
    default = defval if defval is not None else ""
    if not isinstance(default, str):
        default = str(default)
    return _entry("string", default, title, kw)


def _time_builder(defval, title=None, *rest, **kw):
    """``input.time`` — a timestamp (ms) value."""
    title, kw = _merge_positionals(title, rest, kw)
    try:
        default = int(float(defval))
    except (TypeError, ValueError):
        default = 0
    return _entry("int", default, title, kw)


BUILDERS = {
    "input": _float_builder,
    "input.int": _int_builder,
    "input.float": _float_builder,
    "input.bool": _bool_builder,
    "input.string": _string_builder,
    "input.source": _source_builder,
    "input.timeframe": _timeframe_builder,
    "input.color": _color_builder,
    "input.enum": _enum_builder,
    # v6 parity additions (string/number-shaped inputs)
    "input.price": _float_builder,
    "input.resolution": _string_builder,
    "input.session": _string_builder,
    "input.symbol": _string_builder,
    "input.text_area": _string_builder,
    "input.time": _time_builder,
}


def resolve(entry, provided):
    """Apply a user-provided value against a schema entry."""
    if provided is None:
        return entry["default"]
    kind = entry["type"]
    try:
        if kind == "int":
            v = int(round(float(provided)))
        elif kind == "float":
            v = float(provided)
        elif kind == "bool":
            if not isinstance(provided, bool):
                raise ValueError(provided)
            v = provided
        else:
            v = str(provided)
    except (TypeError, ValueError):
        return entry["default"]
    if kind in ("int", "float"):
        if "minval" in entry:
            v = max(entry["minval"], v)
        if "maxval" in entry:
            v = min(entry["maxval"], v)
    if "options" in entry and v not in entry["options"]:
        return entry["default"]
    return v
