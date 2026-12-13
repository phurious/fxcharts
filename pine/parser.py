"""Recursive-descent parser for the Pine v5 subset (v2 drawing-capable).
Note: 'not' binds between 'and' and comparisons here, looser than real
Pine (which ranks 'not' with unary +/- above comparisons). The divergence
only accepts code TradingView would reject as a type error (e.g.
'not a > b'); it never re-shapes a TV-valid script's tree.
"""
from . import ast_nodes as A
from .errors import PineSyntaxError, PineUnsupportedError
from .lexer import UNSUPPORTED_KEYWORDS, tokenize

_TYPE_NAMES = {
    "float", "int", "bool", "string", "color", "line", "label", "box",
    "array", "matrix", "map", "table",
}
_COMPOUND_ASSIGN = {
    "+=": "+", "-=": "-", "*=": "*", "/=": "/", "%=": "%",
}


def parse(source):
    return Parser(tokenize(source)).parse_module()


class Parser:
    def __init__(self, tokens):
        self.toks = tokens
        self.pos = 0
        # INDENTs absorbed while continuing multi-line expressions (ternary).
        self._expr_extra_indents = 0
        # True when last expression was block-shaped (e.g. switch expr) and
        # already consumed its trailing newline/dedent structure.
        self._block_expr_ended = False

    def peek(self, offset=0):
        return self.toks[min(self.pos + offset, len(self.toks) - 1)]

    def next(self):
        t = self.toks[self.pos]
        if t.kind != "EOF":
            self.pos += 1
        return t

    def at(self, kind, value=None):
        t = self.peek()
        return t.kind == kind and (value is None or t.value == value)

    def expect(self, kind, value=None):
        t = self.peek()
        if t.kind != kind or (value is not None and t.value != value):
            want = value if value is not None else kind
            got = t.value if t.value else t.kind
            raise PineSyntaxError(f"expected {want!r}, got {got!r}", t.line, t.col)
        return self.next()

    def end_stmt(self):
        if self._block_expr_ended:
            self._block_expr_ended = False
        elif self.at("NEWLINE"):
            self.next()
        elif not (self.at("EOF") or self.at("DEDENT") or self.at("OP", ",")):
            t = self.peek()
            got = t.value if t.value else t.kind
            raise PineSyntaxError(f"unexpected {got!r}", t.line, t.col)
        # Close indents opened only for multi-line expression layout.
        while self._expr_extra_indents > 0 and self.at("DEDENT"):
            self.next()
            self._expr_extra_indents -= 1

    def parse_module(self):
        decl = None
        kind = "unknown"
        body = []
        while not self.at("EOF"):
            if self.at("NEWLINE"):
                self.next()
                continue
            stmt = self.statement()
            if (decl is None and isinstance(stmt, A.ExprStmt)
                    and isinstance(stmt.expr, A.Call)
                    and stmt.expr.name in ("indicator", "library")):
                decl = stmt.expr
                kind = stmt.expr.name
            else:
                body.append(stmt)
        return A.Module(decl=decl, body=body, kind=kind)

    # -- type annotations (ignored) ---------------------------------------
    def _type_name_end(self):
        """Index of last token in a type name starting at ``self.pos``.

        Accepts bare names (``float``, ``fractal``), qualified names
        (``p.ScanProperties``, ``chart.point``), trailing ``[]``, and
        generic args (``array<p.Pattern>``). Returns -1 if tokens do not
        form a type name.
        """
        t = self.peek()
        if t.kind == "KEYWORD" and t.value in _TYPE_NAMES:
            i = self.pos
        elif t.kind == "IDENT":
            i = self.pos
            # Qualified: foo.bar.baz
            while True:
                nxt = self.toks[i + 1] if i + 1 < len(self.toks) else None
                if not (nxt and nxt.kind == "OP" and nxt.value == "."):
                    break
                n2 = self.toks[i + 2] if i + 2 < len(self.toks) else None
                if not (n2 and n2.kind == "IDENT"):
                    return -1
                i += 2
        else:
            return -1

        # Optional generic args: Type<...>
        nxt = self.toks[i + 1] if i + 1 < len(self.toks) else None
        if nxt and nxt.kind == "OP" and nxt.value == "<":
            depth = 0
            j = i + 1
            while j < len(self.toks):
                tk = self.toks[j]
                if tk.kind == "OP" and tk.value == "<":
                    depth += 1
                elif tk.kind == "OP" and tk.value == ">":
                    depth -= 1
                    if depth == 0:
                        i = j
                        break
                elif tk.kind in ("NEWLINE", "EOF"):
                    return -1
                j += 1
            else:
                return -1
            nxt = self.toks[i + 1] if i + 1 < len(self.toks) else None

        # Optional [] suffix: Type[] / Type<T>[]
        if nxt and nxt.kind == "OP" and nxt.value == "[":
            n2 = self.toks[i + 2] if i + 2 < len(self.toks) else None
            if not (n2 and n2.kind == "OP" and n2.value == "]"):
                return -1
            i += 2
        return i

    def _looks_like_type_ann(self):
        """True if current token starts a type annotation before a name."""
        end = self._type_name_end()
        if end < 0:
            return False
        after = self.toks[end + 1] if end + 1 < len(self.toks) else None
        # Type must be followed by the bound name (field / param / var)
        return after is not None and after.kind == "IDENT"

    def _generic_followed_by_ident(self):
        """True when tokens look like ``Type<...> name`` from current position."""
        i = self.pos + 1
        if i >= len(self.toks):
            return False
        if not (self.toks[i].kind == "OP" and self.toks[i].value == "<"):
            return False
        depth = 0
        while i < len(self.toks):
            tk = self.toks[i]
            if tk.kind == "OP" and tk.value == "<":
                depth += 1
            elif tk.kind == "OP" and tk.value == ">":
                depth -= 1
                if depth == 0:
                    nxt = self.toks[i + 1] if i + 1 < len(self.toks) else None
                    return nxt is not None and nxt.kind == "IDENT"
            elif tk.kind in ("NEWLINE", "EOF"):
                return False
            i += 1
        return False

    def _skip_qualifier(self):
        """Skip optional ``simple`` / ``series`` param qualifier (library exports)."""
        t = self.peek()
        if t.kind == "IDENT" and t.value in ("simple", "series"):
            nxt = self.peek(1)
            if nxt.kind in ("IDENT", "KEYWORD") or (
                    nxt.kind == "OP" and nxt.value == "."):
                # series p.Pattern / simple chart.point
                self.next()
                return True
        return False

    def _skip_type_annotation(self):
        """Consume optional type: bare, qualified, generic, optional []."""
        return self._read_type_annotation() is not None

    def _read_type_annotation(self):
        """Consume optional type annotation; return its source text or None."""
        start = self.pos
        self._skip_qualifier()
        end = self._type_name_end()
        if end < 0:
            self.pos = start
            return None
        after = self.toks[end + 1] if end + 1 < len(self.toks) else None
        # Require a following IDENT (the bound name); avoids eating
        # ``p.foo =`` / ``p.bar(`` / ``name :=`` as type annotations.
        if after is None or after.kind != "IDENT":
            # soft-keyword param names (type=...) also bind
            if after is None or not (
                    after.kind == "KEYWORD" and after.value in self._SOFT_IDENTS):
                self.pos = start
                return None
        text = "".join(self.toks[i].value for i in range(self.pos, end + 1))
        while self.pos <= end:
            self.next()
        return text

    def _skip_generic_args(self):
        """Skip `<T, U>` type args after a callable name."""
        if not self.at("OP", "<"):
            return
        self.next()
        depth = 1
        while depth > 0 and not self.at("EOF"):
            if self.at("OP", "<"):
                depth += 1
                self.next()
            elif self.at("OP", ">"):
                depth -= 1
                self.next()
            else:
                self.next()

    # -- statements -------------------------------------------------------
    def statement(self):
        # Prior switch/block-expr must not suppress postfix on this statement
        # (e.g. ``this.field`` after a function whose body was a switch).
        self._block_expr_ended = False
        t = self.peek()
        if t.kind == "IDENT" and t.value in UNSUPPORTED_KEYWORDS:
            raise PineUnsupportedError(
                f"'{t.value}' is not supported", t.line, t.col)
        if t.kind == "KEYWORD" and t.value == "import":
            return self.import_stmt()
        if t.kind == "KEYWORD" and t.value == "export":
            return self.export_stmt()
        if t.kind == "KEYWORD" and t.value == "method":
            return self.method_def()
        if t.kind == "KEYWORD" and t.value in ("var", "varip"):
            return self._var_assign(t)
        if t.kind == "KEYWORD" and t.value == "if":
            return self.if_stmt()
        if t.kind == "KEYWORD" and t.value == "for":
            return self.for_stmt()
        if t.kind == "KEYWORD" and t.value == "while":
            return self.while_stmt()
        if t.kind == "KEYWORD" and t.value == "switch":
            return self.switch_stmt()
        if t.kind == "KEYWORD" and t.value == "type":
            return self.type_def()
        if t.kind == "KEYWORD" and t.value == "enum":
            return self.enum_def()
        if t.kind == "KEYWORD" and t.value == "break":
            self.next()
            self.end_stmt()
            return A.Break(line=t.line, col=t.col)
        if t.kind == "KEYWORD" and t.value == "continue":
            self.next()
            self.end_stmt()
            return A.Continue(line=t.line, col=t.col)
        if t.kind == "OP" and t.value == "[":
            return self.tuple_assign()

        # Optional leading type annotation for bare decl
        saved = self.pos
        typed = self._skip_type_annotation()
        if typed and self.at("IDENT"):
            name_t = self.peek()
            nxt = self.peek(1)
            if nxt.kind == "OP" and nxt.value == "=":
                return self._assign_chain(name_t, "init")
            if nxt.kind == "OP" and nxt.value == ":=":
                return self._reassign_chain(name_t)
            if nxt.kind == "OP" and nxt.value in _COMPOUND_ASSIGN:
                return self._compound_assign(name_t)
            # typed but not assign — rewind
            self.pos = saved
        else:
            self.pos = saved

        if t.kind == "IDENT":
            nxt = self.peek(1)
            if nxt.kind == "OP" and nxt.value == "=":
                return self._assign_chain(t, "init")
            if nxt.kind == "OP" and nxt.value == ":=":
                return self._reassign_chain(t)
            if nxt.kind == "OP" and nxt.value in _COMPOUND_ASSIGN:
                return self._compound_assign(t)
            if nxt.kind == "OP" and nxt.value == "(" and self._is_func_def():
                return self.func_def()
            # member assign: f.field := / f.field = / f.field +=
            if nxt.kind == "OP" and nxt.value == ".":
                return self._maybe_member_assign(t)

        e = self.expression()
        self.end_stmt()
        return A.ExprStmt(e, line=t.line, col=t.col)

    def _var_assign(self, t):
        mode = self.next().value
        self._skip_type_annotation()
        name = self.expect("IDENT")
        self.expect("OP", "=")
        e = self.expression()
        first = A.Assign(name.value, e, mode, line=t.line, col=t.col)
        return self._maybe_comma_chain(first)

    def _assign_chain(self, name_t, mode):
        name = self.next()
        self.expect("OP", "=")
        e = self.expression()
        first = A.Assign(name.value, e, mode, line=name_t.line, col=name_t.col)
        return self._maybe_comma_chain(first)

    def _reassign_chain(self, name_t):
        name = self.next()
        self.expect("OP", ":=")
        e = self.expression()
        first = A.Reassign(name.value, e, line=name_t.line, col=name_t.col)
        return self._maybe_comma_chain(first)

    def _compound_assign(self, name_t):
        """Desugar ``x += 1`` to ``x := x + 1`` (same for -= *= /= %=)."""
        name = self.next()
        op_tok = self.next()
        bin_op = _COMPOUND_ASSIGN[op_tok.value]
        rhs = self.expression()
        left = A.Ident(name.value, line=name_t.line, col=name_t.col)
        e = A.Binary(bin_op, left, rhs, line=name_t.line, col=name_t.col)
        first = A.Reassign(name.value, e, line=name_t.line, col=name_t.col)
        return self._maybe_comma_chain(first)

    def _maybe_comma_chain(self, first):
        """Allow ``a = 1, float b = 2`` / ``var a = 1, var int b = 2``."""
        if not self.at("OP", ","):
            self.end_stmt()
            return first
        # Inherit var/varip from the first assign when later items omit it.
        default_mode = "init"
        if isinstance(first, A.Assign) and first.mode in ("var", "varip"):
            default_mode = first.mode
        stmts = [first]
        while self.at("OP", ","):
            self.next()
            mode = default_mode
            if self.at("KEYWORD", "var") or self.at("KEYWORD", "varip"):
                mode = self.next().value
            self._skip_type_annotation()
            if not self.at("IDENT"):
                break
            name_t = self.peek()
            nxt = self.peek(1)
            if nxt.kind == "OP" and nxt.value == "=":
                name = self.next()
                self.next()
                e = self.expression()
                stmts.append(A.Assign(
                    name.value, e, mode, line=name_t.line, col=name_t.col))
            elif nxt.kind == "OP" and nxt.value == ":=":
                name = self.next()
                self.next()
                e = self.expression()
                stmts.append(A.Reassign(
                    name.value, e, line=name_t.line, col=name_t.col))
            else:
                break
        self.end_stmt()
        if len(stmts) == 1:
            return stmts[0]
        return A.StmtList(stmts, line=first.line, col=first.col)

    def _maybe_member_assign(self, t):
        """Parse ``f.field := expr`` or fall through to expression stmt."""
        saved = self.pos
        try:
            node = self.primary()
            while self.at("OP", "."):
                self.next()
                attr = self.expect("IDENT").value
                node = A.Member(node, attr, line=node.line, col=node.col)
            if self.at("OP", ":=") or self.at("OP", "="):
                if not isinstance(node, A.Member):
                    raise PineSyntaxError(
                        "invalid assignment target", t.line, t.col)
                op = self.next().value
                e = self.expression()
                first = A.MemberAssign(
                    node, e, op, line=t.line, col=t.col)
                return self._maybe_comma_chain_member(first)
            if self.peek().kind == "OP" and self.peek().value in _COMPOUND_ASSIGN:
                if not isinstance(node, A.Member):
                    raise PineSyntaxError(
                        "invalid assignment target", t.line, t.col)
                op_tok = self.next()
                bin_op = _COMPOUND_ASSIGN[op_tok.value]
                rhs = self.expression()
                e = A.Binary(bin_op, node, rhs, line=t.line, col=t.col)
                first = A.MemberAssign(
                    node, e, ":=", line=t.line, col=t.col)
                return self._maybe_comma_chain_member(first)
            # Not an assign — rewind and parse full expression
            self.pos = saved
        except PineSyntaxError:
            self.pos = saved
        e = self.expression()
        self.end_stmt()
        return A.ExprStmt(e, line=t.line, col=t.col)

    def _maybe_comma_chain_member(self, first):
        if not self.at("OP", ","):
            self.end_stmt()
            return first
        # Comma after member assign is rare; treat rest as separate stmts
        stmts = [first]
        while self.at("OP", ","):
            self.next()
            stmts.append(self.statement())
            break
        if len(stmts) == 1:
            return stmts[0]
        return A.StmtList(stmts, line=first.line, col=first.col)

    def _is_func_def(self):
        i = self.pos + 1
        depth = 0
        while i < len(self.toks):
            tk = self.toks[i]
            if tk.kind == "OP" and tk.value == "(":
                depth += 1
            elif tk.kind == "OP" and tk.value == ")":
                depth -= 1
                if depth == 0:
                    nxt = self.toks[i + 1] if i + 1 < len(self.toks) else None
                    return (nxt is not None and nxt.kind == "OP"
                            and nxt.value == "=>")
            elif tk.kind in ("NEWLINE", "EOF"):
                return False
            i += 1
        return False

    def import_stmt(self):
        t = self.next()
        parts = []
        if self.at("IDENT"):
            parts.append(self.next().value)
        else:
            raise PineSyntaxError("expected library path after import", t.line, t.col)
        while self.at("OP", "/"):
            self.next()
            if self.at("NUMBER"):
                parts.append(self.next().value)
            else:
                parts.append(self.expect("IDENT").value)
        path = "/".join(parts)
        alias = self._default_import_alias(parts)
        if self.at("KEYWORD", "as") or (self.at("IDENT") and self.peek().value == "as"):
            self.next()
            alias = self.expect("IDENT").value
        self.end_stmt()
        return A.Import(path, alias, line=t.line, col=t.col)

    @staticmethod
    def _default_import_alias(parts):
        if not parts:
            return "lib"
        if len(parts) >= 2 and parts[-1].replace(".", "", 1).isdigit():
            return parts[-2]
        return parts[-1]

    def export_stmt(self):
        t = self.next()
        if self.at("KEYWORD", "type"):
            td = self.type_def()
            td.exported = True
            return td
        if self.at("KEYWORD", "enum"):
            ed = self.enum_def()
            ed.exported = True
            return ed
        if self.at("KEYWORD", "method"):
            fn = self.method_def()
            fn.exported = True
            return fn
        if self.at("IDENT") and self.peek(1).kind == "OP" and self.peek(1).value == "(":
            if self._is_func_def():
                fn = self.func_def()
                fn.exported = True
                return fn
        raise PineSyntaxError(
            "export requires a function, method, type, or enum definition",
            t.line, t.col)

    def method_def(self):
        """``method name(Type this, ...) => body`` (optional leading ``export``)."""
        if self.at("KEYWORD", "method"):
            self.next()
        fn = self.func_def()
        fn.is_method = True
        return fn

    # Keywords usable as identifiers outside their statement forms.
    _SOFT_IDENTS = frozenset({
        "type", "method", "export", "import", "as", "to", "by", "in",
        "enum", "var", "varip", "for", "while", "switch", "else",
        "break", "continue",
    })

    def _read_name(self):
        """IDENT or soft-keyword used as a binding/name."""
        t = self.peek()
        if t.kind == "IDENT":
            return self.next()
        if t.kind == "KEYWORD" and t.value in self._SOFT_IDENTS:
            return self.next()
        return self.expect("IDENT")

    def func_def(self):
        name = self.next()
        self.expect("OP", "(")
        params = []
        defaults = []
        param_types = []
        while not self.at("OP", ")"):
            param_types.append(self._read_type_annotation())
            params.append(self._read_name().value)
            if self.at("OP", "="):
                self.next()
                defaults.append(self.expression())
            else:
                defaults.append(None)
            if self.at("OP", ","):
                self.next()
        self.next()
        self.expect("OP", "=>")
        if self.at("NEWLINE"):
            body = self.block()
        else:
            e = self.expression()
            self.end_stmt()
            body = [A.ExprStmt(e, line=name.line, col=name.col)]
        return A.FuncDef(
            name.value, params, body, defaults=defaults,
            param_types=param_types,
            line=name.line, col=name.col)

    def block(self):
        self.expect("NEWLINE")
        self.expect("INDENT")
        body = []
        while not (self.at("DEDENT") or self.at("EOF")):
            if self.at("NEWLINE"):
                self.next()
                continue
            body.append(self.statement())
        if self.at("DEDENT"):
            self.next()
        return body

    def if_stmt(self):
        t = self.next()
        cond = self.expression()
        body = self.block()
        orelse = []
        if self.at("KEYWORD", "else"):
            self.next()
            if self.at("KEYWORD", "if"):
                orelse = [self.if_stmt()]
            else:
                orelse = self.block()
        return A.If(cond, body, orelse, line=t.line, col=t.col)

    def for_stmt(self):
        t = self.next()
        # for [i, v] in iterable
        if self.at("OP", "["):
            self.next()
            targets = [self.expect("IDENT").value]
            while self.at("OP", ","):
                self.next()
                targets.append(self.expect("IDENT").value)
            self.expect("OP", "]")
            self.expect("KEYWORD", "in")
            iterable = self.expression()
            body = self.block()
            return A.ForIn(targets, iterable, body, line=t.line, col=t.col)
        name = self.expect("IDENT").value
        # for x in iterable
        if self.at("KEYWORD", "in"):
            self.next()
            iterable = self.expression()
            body = self.block()
            return A.ForIn([name], iterable, body, line=t.line, col=t.col)
        # for i = start to stop [by step]
        self.expect("OP", "=")
        start = self.expression()
        self.expect("KEYWORD", "to")
        stop = self.expression()
        step = None
        if self.at("KEYWORD", "by"):
            self.next()
            step = self.expression()
        body = self.block()
        return A.For(name, start, stop, step, body, line=t.line, col=t.col)

    def while_stmt(self):
        t = self.next()
        cond = self.expression()
        body = self.block()
        return A.While(cond, body, line=t.line, col=t.col)

    def switch_stmt(self):
        t = self.next()
        expr = None
        if not self.at("NEWLINE"):
            expr = self.expression()
        self.expect("NEWLINE")
        self.expect("INDENT")
        cases = []
        while not (self.at("DEDENT") or self.at("EOF")):
            if self.at("NEWLINE"):
                self.next()
                continue
            if self.at("OP", "=>"):
                self.next()
                body = self._switch_case_body()
                cases.append((None, body))
            else:
                pat = self.expression()
                self.expect("OP", "=>")
                body = self._switch_case_body()
                cases.append((pat, body))
        if self.at("DEDENT"):
            self.next()
        self._block_expr_ended = True
        return A.Switch(expr, cases, line=t.line, col=t.col)

    def _switch_case_body(self):
        if self.at("NEWLINE"):
            return self.block()
        e = self.expression()
        self.end_stmt()
        return [A.ExprStmt(e, line=e.line, col=e.col)]

    def type_def(self):
        t = self.next()
        name = self.expect("IDENT").value
        self.expect("NEWLINE")
        self.expect("INDENT")
        fields = []
        while not (self.at("DEDENT") or self.at("EOF")):
            if self.at("NEWLINE"):
                self.next()
                continue
            self._skip_type_annotation()
            fname = self.expect("IDENT").value
            default = None
            if self.at("OP", "="):
                self.next()
                default = self.expression()
            self.end_stmt()
            fields.append((fname, default, None))
        if self.at("DEDENT"):
            self.next()
        return A.TypeDef(name, fields, line=t.line, col=t.col)

    def enum_def(self):
        t = self.next()
        name = self.expect("IDENT").value
        self.expect("NEWLINE")
        self.expect("INDENT")
        members = []
        while not (self.at("DEDENT") or self.at("EOF")):
            if self.at("NEWLINE"):
                self.next()
                continue
            members.append(self.expect("IDENT").value)
            self.end_stmt()
        if self.at("DEDENT"):
            self.next()
        return A.EnumDef(name, members, line=t.line, col=t.col)

    def tuple_assign(self):
        """``[a, b] = expr`` unpack, or bare ``[a, b, c]`` multi-value / array lit."""
        t = self.expect("OP", "[")
        # Reuse array_lit element parsing after consuming '['
        elements = []
        while not self.at("OP", "]"):
            elements.append(self.expression())
            if self.at("OP", ","):
                self.next()
            elif not self.at("OP", "]"):
                got = self.peek()
                raise PineSyntaxError(
                    f"expected ',' or ']', got "
                    f"{(got.value or got.kind)!r}", got.line, got.col)
        self.expect("OP", "]")
        if self.at("OP", "="):
            # Tuple unpack only when every element is a bare IDENT
            names = []
            for el in elements:
                if not isinstance(el, A.Ident):
                    raise PineSyntaxError(
                        "tuple assignment target must be an identifier",
                        t.line, t.col)
                names.append(el.name)
            if not names:
                raise PineSyntaxError(
                    "empty tuple assignment", t.line, t.col)
            self.next()
            e = self.expression()
            self.end_stmt()
            return A.TupleAssign(names, e, line=t.line, col=t.col)
        # Multi-return / array literal expression statement
        lit = A.ArrayLit(elements, line=t.line, col=t.col)
        self.end_stmt()
        return A.ExprStmt(lit, line=t.line, col=t.col)

    # -- expressions --------------------------------------------------------
    def expression(self):
        return self.ternary()

    def _skip_expr_gap(self):
        """Skip NEWLINE/INDENT used to continue a multi-line expression."""
        while True:
            if self.at("NEWLINE"):
                self.next()
            elif self.at("INDENT"):
                self.next()
                self._expr_extra_indents += 1
            else:
                break

    def ternary(self):
        cond = self.or_expr()
        if self.at("OP", "?"):
            self.next()
            self._skip_expr_gap()
            a = self.ternary()
            self._skip_expr_gap()
            self.expect("OP", ":")
            self._skip_expr_gap()
            b = self.ternary()
            return A.Ternary(cond, a, b, line=cond.line, col=cond.col)
        return cond

    def or_expr(self):
        left = self.and_expr()
        while self.at("KEYWORD", "or"):
            self.next()
            left = A.Binary("or", left, self.and_expr(),
                            line=left.line, col=left.col)
        return left

    def and_expr(self):
        left = self.not_expr()
        while self.at("KEYWORD", "and"):
            self.next()
            left = A.Binary("and", left, self.not_expr(),
                            line=left.line, col=left.col)
        return left

    def not_expr(self):
        if self.at("KEYWORD", "not"):
            t = self.next()
            return A.Unary("not", self.not_expr(), line=t.line, col=t.col)
        return self.comparison()

    def comparison(self):
        left = self.relational()
        while self.peek().kind == "OP" and self.peek().value in ("==", "!="):
            op = self.next().value
            left = A.Binary(op, left, self.relational(),
                            line=left.line, col=left.col)
        return left

    def relational(self):
        left = self.additive()
        while (self.peek().kind == "OP"
               and self.peek().value in ("<", "<=", ">", ">=")):
            op = self.next().value
            left = A.Binary(op, left, self.additive(),
                            line=left.line, col=left.col)
        return left

    def additive(self):
        left = self.multiplicative()
        while self.peek().kind == "OP" and self.peek().value in ("+", "-"):
            op = self.next().value
            left = A.Binary(op, left, self.multiplicative(),
                            line=left.line, col=left.col)
        return left

    def multiplicative(self):
        left = self.unary()
        while self.peek().kind == "OP" and self.peek().value in ("*", "/", "%"):
            op = self.next().value
            left = A.Binary(op, left, self.unary(),
                            line=left.line, col=left.col)
        return left

    def unary(self):
        if self.at("OP", "-") or self.at("OP", "+"):
            t = self.next()
            return A.Unary(t.value, self.unary(), line=t.line, col=t.col)
        return self.postfix()

    def postfix(self):
        node = self.primary()
        # Block-shaped primaries (switch expr) already consumed their layout;
        # do not treat the next statement's `[` / `.` as history/member.
        if self._block_expr_ended:
            return node
        while True:
            if self.at("OP", "."):
                # Member access is allowed on any expression base — e.g.
                # string literals ("…".format(x)) and parenthesized exprs.
                self.next()
                # Allow keyword attrs used as namespace members (input.enum, etc.)
                at = self.peek()
                if at.kind == "IDENT":
                    attr = self.next().value
                elif at.kind == "KEYWORD":
                    attr = self.next().value
                else:
                    self.expect("IDENT")
                    attr = ""  # unreachable
                node = A.Member(node, attr, line=node.line, col=node.col)
            elif self.at("OP", "<"):
                # generic type args before call: array.new<fractal>()
                saved = self.pos
                try:
                    self._skip_generic_args()
                    if self.at("OP", "("):
                        node = self._make_call(node)
                        continue
                except Exception:
                    pass
                self.pos = saved
                return node
            elif self.at("OP", "("):
                node = self._make_call(node)
            elif self.at("OP", "["):
                self.next()
                idx = self.expression()
                self.expect("OP", "]")
                node = A.Hist(node, idx, line=node.line, col=node.col)
            else:
                return node

    def _simple_name_chain(self, node):
        """True if node is Ident or Member…Ident (callable as dotted name)."""
        n = node
        while isinstance(n, A.Member):
            n = n.base
        return isinstance(n, A.Ident)

    def _make_call(self, node):
        """Parse ``(args)`` after *node*; support ``expr.meth()`` chains."""
        self.next()  # (
        args, kwargs = self.call_args()
        if isinstance(node, A.Member) and not self._simple_name_chain(node.base):
            return A.Call(
                node.attr, args, kwargs, receiver=node.base,
                line=node.line, col=node.col)
        name = self._callable_name(node)
        return A.Call(name, args, kwargs, line=node.line, col=node.col)

    def _callable_name(self, node):
        parts = []
        n = node
        while isinstance(n, A.Member):
            parts.append(n.attr)
            n = n.base
        if not isinstance(n, A.Ident):
            raise PineSyntaxError(
                "this expression is not callable", node.line, node.col)
        parts.append(n.name)
        return ".".join(reversed(parts))

    def call_args(self):
        args, kwargs = [], {}
        while not self.at("OP", ")"):
            t = self.peek()
            if (t.kind == "IDENT" and self.peek(1).kind == "OP"
                    and self.peek(1).value == "="):
                key = self.next().value
                if key in kwargs:
                    raise PineSyntaxError(
                        f"duplicate keyword argument {key!r}", t.line, t.col)
                self.next()
                kwargs[key] = self.expression()
            else:
                if kwargs:
                    raise PineSyntaxError(
                        "positional argument after keyword argument",
                        t.line, t.col)
                args.append(self.expression())
            if self.at("OP", ","):
                self.next()
        self.expect("OP", ")")
        return args, kwargs

    def primary(self):
        t = self.peek()
        if t.kind == "NUMBER":
            self.next()
            try:
                val = float(t.value)
            except ValueError:
                raise PineSyntaxError(
                    f"invalid number {t.value!r}", t.line, t.col)
            return A.Num(val, line=t.line, col=t.col)
        if t.kind == "STRING":
            self.next()
            return A.Str(t.value, line=t.line, col=t.col)
        if t.kind == "HEXCOLOR":
            self.next()
            return A.Color(t.value, line=t.line, col=t.col)
        if t.kind == "KEYWORD" and t.value in ("true", "false"):
            self.next()
            return A.Bool(t.value == "true", line=t.line, col=t.col)
        if t.kind == "KEYWORD" and t.value == "na":
            self.next()
            # ``na`` value vs ``na(x)`` is-na test
            if self.at("OP", "("):
                self.next()
                args, kwargs = self.call_args()
                return A.Call("na", args, kwargs, line=t.line, col=t.col)
            return A.Na(line=t.line, col=t.col)
        if t.kind == "KEYWORD" and t.value == "if":
            raise PineUnsupportedError(
                "'if' expressions are not supported; use a ternary "
                "(cond ? a : b)", t.line, t.col)
        if t.kind == "KEYWORD" and t.value == "switch":
            return self.switch_stmt()
        if t.kind == "IDENT":
            if t.value in UNSUPPORTED_KEYWORDS:
                raise PineUnsupportedError(
                    f"'{t.value}' is not supported", t.line, t.col)
            self.next()
            return A.Ident(t.value, line=t.line, col=t.col)
        if t.kind == "KEYWORD" and t.value in self._SOFT_IDENTS:
            self.next()
            return A.Ident(t.value, line=t.line, col=t.col)
        if t.kind == "OP" and t.value == "(":
            self.next()
            e = self.expression()
            self.expect("OP", ")")
            return e
        if t.kind == "OP" and t.value == "[":
            return self.array_lit()
        got = t.value if t.value else t.kind
        raise PineSyntaxError(f"unexpected {got!r}", t.line, t.col)

    def array_lit(self):
        t = self.expect("OP", "[")
        elements = []
        while not self.at("OP", "]"):
            elements.append(self.expression())
            if self.at("OP", ","):
                self.next()
            elif not self.at("OP", "]"):
                got = self.peek()
                raise PineSyntaxError(
                    f"expected ',' or ']', got "
                    f"{(got.value or got.kind)!r}", got.line, got.col)
        self.expect("OP", "]")
        return A.ArrayLit(elements, line=t.line, col=t.col)
