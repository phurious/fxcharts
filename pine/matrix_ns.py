"""Pine matrix.* namespace.

Matrices are dicts {"rows": int, "cols": int, "data": list[list[float]]}.
Numeric ops go through numpy; NaN is Pine na. Aggregations skip NaN like
the array namespace does. Linalg failures return na-filled matrices rather
than raising (Pine surfaces an error; we degrade gracefully for backtests).
"""
import numpy as np

NA = float("nan")


def _np(m):
    return np.array(m["data"], dtype=np.float64)


def _from_np(a):
    a = np.atleast_2d(np.asarray(a, dtype=np.float64))
    return {"rows": int(a.shape[0]), "cols": int(a.shape[1]),
            "data": a.tolist()}


def _na_matrix(rows, cols):
    return {"rows": int(rows), "cols": int(cols),
            "data": [[NA] * int(cols) for _ in range(int(rows))]}


def _int(x):
    try:
        return int(round(float(x)))
    except (TypeError, ValueError):
        return 0


def _nums(m):
    a = _np(m).ravel()
    return a[~np.isnan(a)]


class MatrixNs:
    """matrix.* namespace implementation (Pine v6)."""

    # -- constructors ------------------------------------------------------
    def new(self, rows, columns, initial_value=0.0):
        rows, columns = _int(rows), _int(columns)
        if rows <= 0 or columns <= 0:
            return {"rows": 0, "cols": 0, "data": []}
        v = NA if initial_value is None else initial_value
        return {"rows": rows, "cols": columns,
                "data": [[v] * columns for _ in range(rows)]}

    def new_float(self, rows, columns, initial_value=0.0):
        return self.new(rows, columns, initial_value)

    def new_int(self, rows, columns, initial_value=0):
        return self.new(rows, columns, initial_value)

    def new_bool(self, rows, columns, initial_value=False):
        return self.new(rows, columns, initial_value)

    def new_string(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_color(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_line(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_label(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_box(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_table(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_linefill(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_map(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    def new_array(self, rows, columns, initial_value=None):
        return self.new(rows, columns, initial_value)

    # -- element access ------------------------------------------------------
    def get(self, id, row, column):
        row, column = _int(row), _int(column)
        try:
            return id["data"][row][column]
        except (IndexError, KeyError, TypeError):
            return NA

    def set(self, id, row, column, value):
        row, column = _int(row), _int(column)
        try:
            id["data"][row][column] = value
        except (IndexError, KeyError, TypeError):
            pass

    def rows(self, id):
        return id["rows"]

    def columns(self, id):
        return id["cols"]

    def elements_count(self, id):
        return id["rows"] * id["cols"]

    def fill(self, id, value, start_row=0, end_row=None, start_col=0,
             end_col=None):
        r0 = _int(start_row)
        r1 = id["rows"] if end_row is None else _int(end_row)
        c0 = _int(start_col)
        c1 = id["cols"] if end_col is None else _int(end_col)
        for r in range(max(r0, 0), min(r1, id["rows"])):
            for c in range(max(c0, 0), min(c1, id["cols"])):
                id["data"][r][c] = value

    def copy(self, id):
        return {"rows": id["rows"], "cols": id["cols"],
                "data": [list(r) for r in id["data"]]}

    def submatrix(self, id, from_row=0, to_row=None, from_col=0,
                  to_col=None):
        r0 = _int(from_row)
        r1 = id["rows"] if to_row is None else _int(to_row)
        c0 = _int(from_col)
        c1 = id["cols"] if to_col is None else _int(to_col)
        data = [row[c0:c1] for row in id["data"][r0:r1]]
        return {"rows": len(data), "cols": len(data[0]) if data else 0,
                "data": data}

    def row(self, id, row_index):
        r = _int(row_index)
        if 0 <= r < id["rows"]:
            return list(id["data"][r])
        return []

    def col(self, id, column_index):
        c = _int(column_index)
        if 0 <= c < id["cols"]:
            return [row[c] for row in id["data"]]
        return []

    # -- structural -----------------------------------------------------------
    def add_row(self, id, row_index=None, array_id=None):
        row = list(array_id) if array_id is not None else [NA] * id["cols"]
        row = (row + [NA] * id["cols"])[:id["cols"]]
        if row_index is None:
            id["data"].append(row)
        else:
            id["data"].insert(min(_int(row_index), id["rows"]), row)
        id["rows"] += 1

    def add_col(self, id, column_index=None, array_id=None):
        col = list(array_id) if array_id is not None else [NA] * id["rows"]
        col = (col + [NA] * id["rows"])[:id["rows"]]
        ci = id["cols"] if column_index is None else min(_int(column_index),
                                                         id["cols"])
        for i, r in enumerate(id["data"]):
            r.insert(ci, col[i])
        id["cols"] += 1

    def remove_row(self, id, row_index):
        r = _int(row_index)
        if 0 <= r < id["rows"]:
            del id["data"][r]
            id["rows"] -= 1

    def remove_col(self, id, column_index):
        c = _int(column_index)
        if 0 <= c < id["cols"]:
            for r in id["data"]:
                del r[c]
            id["cols"] -= 1

    def swap_rows(self, id, r1, r2):
        r1, r2 = _int(r1), _int(r2)
        if 0 <= r1 < id["rows"] and 0 <= r2 < id["rows"]:
            id["data"][r1], id["data"][r2] = id["data"][r2], id["data"][r1]

    def swap_columns(self, id, c1, c2):
        c1, c2 = _int(c1), _int(c2)
        if 0 <= c1 < id["cols"] and 0 <= c2 < id["cols"]:
            for r in id["data"]:
                r[c1], r[c2] = r[c2], r[c1]

    def reverse(self, id):
        id["data"] = [list(reversed(r)) for r in reversed(id["data"])]

    def reshape(self, id, rows, cols):
        rows, cols = _int(rows), _int(cols)
        flat = [v for r in id["data"] for v in r]
        if rows * cols != len(flat):
            return _na_matrix(max(rows, 0), max(cols, 0))
        return {"rows": rows, "cols": cols,
                "data": [flat[i * cols:(i + 1) * cols] for i in range(rows)]}

    def concat(self, id1, id2):
        if id1["cols"] != id2["cols"]:
            return self.copy(id1)
        return {"rows": id1["rows"] + id2["rows"], "cols": id1["cols"],
                "data": [list(r) for r in id1["data"]]
                + [list(r) for r in id2["data"]]}

    def sort(self, id, column=0, order="ascending"):
        c = _int(column)
        rev = str(order) == "descending"

        def key(row):
            v = row[c] if 0 <= c < len(row) else NA
            return (1, 0.0) if _isna(v) else (0, v)

        id["data"].sort(key=key, reverse=rev)

    # -- scalar aggregations ----------------------------------------------------
    def avg(self, id):
        v = _nums(id)
        return float(v.mean()) if v.size else NA

    def max(self, id):
        v = _nums(id)
        return float(v.max()) if v.size else NA

    def min(self, id):
        v = _nums(id)
        return float(v.min()) if v.size else NA

    def sum(self, id):
        v = _nums(id)
        return float(v.sum()) if v.size else NA

    def median(self, id):
        v = _nums(id)
        return float(np.median(v)) if v.size else NA

    def mode(self, id):
        v = _nums(id)
        if not v.size:
            return NA
        vals, counts = np.unique(v, return_counts=True)
        return float(vals[np.argmax(counts)])

    # -- linear algebra -----------------------------------------------------------
    def trace(self, id):
        try:
            return float(np.trace(_np(id)))
        except Exception:
            return NA

    def det(self, id):
        try:
            return float(np.linalg.det(_np(id)))
        except Exception:
            return NA

    def rank(self, id):
        try:
            return int(np.linalg.matrix_rank(_np(id)))
        except Exception:
            return 0

    def transpose(self, id):
        return _from_np(_np(id).T)

    def inv(self, id):
        try:
            return _from_np(np.linalg.inv(_np(id)))
        except Exception:
            return _na_matrix(id["rows"], id["cols"])

    def pinv(self, id):
        try:
            return _from_np(np.linalg.pinv(_np(id)))
        except Exception:
            return _na_matrix(id["cols"], id["rows"])

    def mult(self, id1, id2):
        if isinstance(id1, dict) and isinstance(id2, dict):
            try:
                return _from_np(_np(id1) @ _np(id2))
            except Exception:
                return _na_matrix(id1["rows"], id2["cols"])
        if isinstance(id1, dict):
            return _from_np(_np(id1) * float(id2))
        return _from_np(_np(id2) * float(id1))

    def pow(self, id, power):
        p = float(power)
        try:
            if p == int(p):
                return _from_np(np.linalg.matrix_power(_np(id), int(p)))
            return _from_np(np.power(_np(id), p))
        except Exception:
            return _na_matrix(id["rows"], id["cols"])

    def kron(self, id1, id2):
        try:
            return _from_np(np.kron(_np(id1), _np(id2)))
        except Exception:
            return _na_matrix(id1["rows"] * id2["rows"],
                              id1["cols"] * id2["cols"])

    def diff(self, id1, id2):
        if id1["rows"] != id2["rows"] or id1["cols"] != id2["cols"]:
            return _na_matrix(id1["rows"], id1["cols"])
        return _from_np(_np(id1) - _np(id2))

    def eigenvalues(self, id):
        try:
            vals = np.linalg.eigvals(_np(id))
            return [float(v.real) for v in vals]
        except Exception:
            return []

    def eigenvectors(self, id):
        try:
            _, vecs = np.linalg.eigh(_np(id))
            return _from_np(vecs)
        except Exception:
            return _na_matrix(id["rows"], id["cols"])

    # -- predicates ------------------------------------------------------------
    def _sq(self, id):
        return id["rows"] == id["cols"]

    def is_square(self, id):
        return self._sq(id)

    def is_zero(self, id):
        v = _nums(id)
        return bool(v.size and (v == 0).all()) or not v.size

    def is_identity(self, id):
        if not self._sq(id):
            return False
        try:
            return bool(np.allclose(_np(id), np.eye(id["rows"]),
                                    equal_nan=False))
        except Exception:
            return False

    def is_diagonal(self, id):
        if not self._sq(id):
            return False
        a = _np(id)
        off = a[~np.eye(id["rows"], dtype=bool)]
        off = off[~np.isnan(off)]
        return bool((off == 0).all())

    def is_antidiagonal(self, id):
        if not self._sq(id):
            return False
        a = _np(id)
        mask = np.fliplr(np.eye(id["rows"], dtype=bool))
        off = a[~mask]
        off = off[~np.isnan(off)]
        return bool((off == 0).all())

    def is_symmetric(self, id):
        if not self._sq(id):
            return False
        try:
            return bool(np.allclose(_np(id), _np(id).T, equal_nan=True))
        except Exception:
            return False

    def is_antisymmetric(self, id):
        if not self._sq(id):
            return False
        try:
            return bool(np.allclose(_np(id), -_np(id).T, equal_nan=True))
        except Exception:
            return False

    def is_triangular(self, id):
        if not self._sq(id):
            return False
        a = _np(id)
        n = id["rows"]
        upper = np.triu(np.ones((n, n)), k=1).astype(bool)
        lower = np.tril(np.ones((n, n)), k=-1).astype(bool)
        up_ok = np.nansum(np.abs(a[lower])) == 0
        lo_ok = np.nansum(np.abs(a[upper])) == 0
        return bool(up_ok or lo_ok)

    def is_stochastic(self, id):
        if not self._sq(id):
            return False
        a = _np(id)
        with np.errstate(invalid="ignore"):
            rows_ok = np.allclose(np.nansum(a, axis=1), 1.0)
            cols_ok = np.allclose(np.nansum(a, axis=0), 1.0)
        nonneg = bool((a[~np.isnan(a)] >= 0).all())
        return bool(nonneg and (rows_ok or cols_ok))

    def is_binary(self, id):
        v = _nums(id)
        return bool(v.size and ((v == 0) | (v == 1)).all())

    # -- formatting ------------------------------------------------------------
    def tostring(self, id):
        def fmt(v):
            if isinstance(v, float) and np.isnan(v):
                return "na"
            if isinstance(v, float) and v == int(v):
                return str(int(v))
            return str(v)

        return "[" + ", ".join(
            "[" + ", ".join(fmt(v) for v in r) + "]" for r in id["data"]
        ) + "]"


def _isna(v):
    return isinstance(v, float) and np.isnan(v)
