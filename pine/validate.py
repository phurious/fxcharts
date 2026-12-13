"""Subset-boundary validation: reject constructs outside the supported subset
with positioned, actionable errors."""
from dataclasses import fields, is_dataclass

from . import ast_nodes as A
from .errors import PineUnsupportedError

UNSUPPORTED_NAMESPACES = {
    # strategy.* calls need a broker emulator (T3 stub: clear error here).
    # matrix.* is implemented (matrix_ns); request.security is a same-dataset
    # identity, other request.* calls fail at transpile with a clear message.
    "strategy",
}


def _walk(node):
    yield node
    if is_dataclass(node):
        for f in fields(node):
            v = getattr(node, f.name)
            yield from _walk_value(v)


def _walk_value(v):
    if isinstance(v, list):
        for item in v:
            yield from _walk_value(item)
    elif isinstance(v, tuple):
        for item in v:
            yield from _walk_value(item)
    elif isinstance(v, dict):
        for item in v.values():
            yield from _walk_value(item)
    elif is_dataclass(v):
        yield from _walk(v)


def validate(module):
    for node in _walk(module):
        if isinstance(node, A.Call):
            root = node.name.split(".")[0]
            if root in UNSUPPORTED_NAMESPACES:
                raise PineUnsupportedError(
                    f"{node.name}() is not supported",
                    node.line, node.col)
        if isinstance(node, A.FuncDef):
            if not node.body:
                raise PineUnsupportedError(
                    "function body is empty",
                    node.line, node.col)
            # Void functions may end with if/while/for/assign; value-returning
            # functions typically end with ExprStmt or Switch (return value).
            last = node.body[-1]
            _ok_tail = (
                A.ExprStmt, A.Switch, A.If, A.While, A.For, A.ForIn,
                A.Assign, A.Reassign, A.MemberAssign, A.StmtList,
                A.TupleAssign, A.Break, A.Continue,
            )
            if not isinstance(last, _ok_tail):
                raise PineUnsupportedError(
                    "unsupported statement at end of function body",
                    node.line, node.col)
