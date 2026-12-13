"""Pine math.* namespace plus nz / na / fixnan (numpy, na-aware)."""
import numpy as np

from .runtime import NA

MATH_UNARY = {
    "abs": np.abs, "ceil": np.ceil, "floor": np.floor, "sqrt": np.sqrt,
    "exp": np.exp, "log": np.log, "log10": np.log10, "sign": np.sign,
    "cos": np.cos, "sin": np.sin, "tan": np.tan,
    "acos": np.arccos, "asin": np.arcsin, "atan": np.arctan,
    "todegrees": np.degrees, "toradians": np.radians, "log2": np.log2,
}


def nz(x, replacement=0.0):
    x = np.asarray(x, dtype=np.float64)
    return np.where(np.isnan(x), np.asarray(replacement, dtype=np.float64), x)


def na_(x):
    """Pine's na(x): boolean series, 1.0 where x is na.

    Object refs (``list`` arrays, ``dict`` UDTs/lines) are never na unless
    ``None``. Scalars and float series use NaN checks.
    """
    if x is None:
        return 1.0
    if isinstance(x, (list, dict, str, bytes)):
        return 0.0
    if isinstance(x, np.ndarray):
        if x.dtype == object:
            out = np.empty(x.shape, dtype=np.float64)
            flat_o = out.reshape(-1)
            for i, v in enumerate(x.reshape(-1)):
                if v is None:
                    flat_o[i] = 1.0
                elif isinstance(v, (float, np.floating)) and np.isnan(v):
                    flat_o[i] = 1.0
                else:
                    flat_o[i] = 0.0
            return out if out.ndim else float(out)
        res = np.isnan(x.astype(np.float64)).astype(np.float64)
        if res.ndim == 0:
            return float(res)
        return res
    try:
        v = float(x)
    except (TypeError, ValueError):
        return 0.0
    return 1.0 if np.isnan(v) else 0.0


def fixnan(x):
    """Carry the last non-na value forward; leading na stays na."""
    x = np.asarray(x, dtype=np.float64)
    out = x.copy()
    last = NA
    for i in range(len(out)):
        if np.isnan(out[i]):
            out[i] = last
        else:
            last = out[i]
    return out


def round_(x, precision=0):
    return np.round(x, int(precision))


def pow_(a, b):
    return np.power(a, b)


def max_(*xs):
    out = np.asarray(xs[0], dtype=np.float64)
    for x in xs[1:]:
        out = np.maximum(out, np.asarray(x, dtype=np.float64))
    return out


def min_(*xs):
    out = np.asarray(xs[0], dtype=np.float64)
    for x in xs[1:]:
        out = np.minimum(out, np.asarray(x, dtype=np.float64))
    return out


def avg(*xs):
    total = np.asarray(xs[0], dtype=np.float64)
    for x in xs[1:]:
        total = total + np.asarray(x, dtype=np.float64)
    return total / float(len(xs))
