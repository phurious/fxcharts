"""Static analysis over the Pine AST that steers transpilation strategy.

The engine has two execution models (spec 5):

* **Vectorized** - the default. A script that is a pure composition of
  built-ins (no per-bar control flow, no persistent state) compiles to
  whole-series numpy and runs ``__pine_main__`` once. This is the fast path
  and must stay byte-for-byte unchanged for existing scripts.
* **Bar loop** - required when the script carries per-bar state or native
  control flow: ``var`` / ``varip`` declarations, ``if`` / ``else``,
  ``for``, ``while``, ``switch``, or object/drawing constructs.
"""
from . import ast_nodes as A


_STATEFUL_MODES = ("var", "varip")


def _stmt_needs_loop(stmt):
    if isinstance(stmt, A.Assign):
        return stmt.mode in _STATEFUL_MODES
    if isinstance(stmt, (A.If, A.For, A.ForIn, A.While, A.Switch)):
        return True
    if isinstance(stmt, A.StmtList):
        return any(_stmt_needs_loop(s) for s in stmt.stmts)
    if isinstance(stmt, A.MemberAssign):
        return True
    if isinstance(stmt, (A.TypeDef, A.EnumDef)):
        return False
    if isinstance(stmt, A.Import):
        return False
    if isinstance(stmt, A.FuncDef):
        return _body_needs_loop(stmt.body)
    if isinstance(stmt, A.ExprStmt) and isinstance(stmt.expr, A.Call):
        root = stmt.expr.name.split(".")[0]
        if root in ("array", "map", "line", "label"):
            return True
        if stmt.expr.name.endswith(".new"):
            return True
    return False


def _body_needs_loop(body):
    return any(_stmt_needs_loop(s) for s in body)


def needs_bar_loop(module, lib_modules=None):
    if _body_needs_loop(module.body):
        return True
    if lib_modules:
        for lib_mod in lib_modules:
            if _body_needs_loop(lib_mod.body):
                return True
    return False
