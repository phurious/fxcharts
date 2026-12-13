"""Typed AST for the Pine v5 subset. Every node carries 1-based line/col."""
from dataclasses import dataclass, field


@dataclass
class Node:
    line: int = field(default=0, kw_only=True)
    col: int = field(default=0, kw_only=True)


# -- expressions -----------------------------------------------------------

@dataclass
class Num(Node):
    value: float  # ints stored as floats; consumers must int-coerce history indices and loop bounds


@dataclass
class Str(Node):
    value: str


@dataclass
class Bool(Node):
    value: bool


@dataclass
class Na(Node):
    pass


@dataclass
class Color(Node):
    value: str  # "#RRGGBB" or "#RRGGBBAA"


@dataclass
class Ident(Node):
    name: str


@dataclass
class Unary(Node):
    op: str  # - + not
    operand: object


@dataclass
class Binary(Node):
    op: str  # + - * / % == != < <= > >= and or
    left: object
    right: object


@dataclass
class Ternary(Node):
    cond: object
    then: object
    otherwise: object


@dataclass
class Call(Node):
    name: str  # dotted, e.g. "ta.sma", "plot", "myfunc"; bare meth if receiver set
    args: list
    kwargs: dict
    # Non-simple callee base: ``arr.remove(i).delete()`` → receiver=Call(arr.remove)
    receiver: object = None


@dataclass
class Hist(Node):
    value: object
    index: object


@dataclass
class Member(Node):
    base: object  # Ident or Member
    attr: str


@dataclass
class ArrayLit(Node):
    """Pine array/list literal ``[a, b, c]`` (compile-time options, etc.)."""
    elements: list


# -- statements ------------------------------------------------------------

@dataclass
class Assign(Node):
    name: str
    expr: object
    mode: str = "init"  # init | var | varip


@dataclass
class Reassign(Node):
    name: str
    expr: object


@dataclass
class MemberAssign(Node):
    """Assignment to a member expression: ``f.field := expr`` or ``f.field = expr``.

    The RHS target is a :class:`Member` node (``f.field``); ``op`` is ``"="``
    for an init-style decl (rare but accepted) or ``":="`` for reassignment.
    """
    target: object  # Member
    expr: object
    op: str = ":="


@dataclass
class TupleAssign(Node):
    names: list
    expr: object


@dataclass
class If(Node):
    cond: object
    body: list
    orelse: list


@dataclass
class For(Node):
    name: str
    start: object
    stop: object
    step: object  # or None
    body: list


@dataclass
class ForIn(Node):
    """Pine ``for x in arr`` / ``for [i, v] in arr`` iteration."""
    targets: list  # one or more IDENT names
    iterable: object
    body: list


@dataclass
class While(Node):
    cond: object
    body: list


@dataclass
class Switch(Node):
    """Pine ``switch`` statement.

    ``expr`` is the scrutinee (may be ``None`` for a boolean switch). ``cases``
    is a list of ``(pattern, body_list)`` pairs; the default case has
    ``pattern is None`` and is rendered last.
    """
    expr: object  # may be None
    cases: list  # list of (pattern_node_or_None, body_list)


@dataclass
class TypeDef(Node):
    """A Pine ``type`` UDT: ``type Name\\n    field = default``.

    ``fields`` is a list of ``(name, default_expr_or_None, type_str_or_None)``
    triples. The ``.new`` constructor is synthesised by the transpiler.
    """
    name: str
    fields: list
    exported: bool = False


@dataclass
class EnumDef(Node):
    """Pine ``enum Name`` with bare member identifiers."""
    name: str
    members: list  # list of str
    exported: bool = False


@dataclass
class StmtList(Node):
    """A sequence of statements parsed from a single comma-separated decl line.

    Pine allows ``float ph = x, bool up = y`` on one line; the parser lowers
    this to a :class:`StmtList` of :class:`Assign` statements emitted in order.
    """
    stmts: list


@dataclass
class FuncDef(Node):
    name: str
    params: list  # list of param names (types already stripped by the parser)
    body: list  # statements; must end with the returned ExprStmt (enforced by validate)
    defaults: list = field(default_factory=list)  # parallel to params; None or expr
    param_types: list = field(default_factory=list)  # parallel type strings or None
    exported: bool = False
    is_method: bool = False  # ``method`` / ``export method`` (receiver = first param)


@dataclass
class Import(Node):
    """``import user/LibName/1 as alias`` (alias optional)."""
    path: str
    alias: str


@dataclass
class ExprStmt(Node):
    expr: object


@dataclass
class Break(Node):
    """Pine ``break`` inside for/while."""
    pass


@dataclass
class Continue(Node):
    """Pine ``continue`` inside for/while."""
    pass


@dataclass
class Module(Node):
    decl: object  # the indicator(...)/library(...) Call, or None
    body: list
    kind: str = "indicator"  # indicator | library | unknown
