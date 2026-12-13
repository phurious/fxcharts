"""Pine Script v5 lexer: tokens with 1-based line/col positions.

Indentation-sensitive like Python (INDENT/DEDENT tokens, tab = 4 spaces).
Newlines inside parentheses/brackets are line continuations.
"""
from dataclasses import dataclass

from .errors import PineSyntaxError

KEYWORDS = {
    "if", "else", "for", "to", "by", "in", "var", "varip",
    "and", "or", "not", "true", "false", "na",
    "switch", "while", "type", "enum",
    "import", "export", "as", "method",
    "break", "continue",
}
# Lexed as IDENT; the parser rejects them with a clear message.
UNSUPPORTED_KEYWORDS = set()
_OPS = [
    "==", "!=", "<=", ">=", "=>", ":=",
    "+=", "-=", "*=", "/=", "%=",
    "+", "-", "*", "/", "%", "<", ">", "=", "?", ":",
    "(", ")", "[", "]", ",", ".",
]
_HEX = set("0123456789abcdefABCDEF")
_ESCAPES = {"n": "\n", "t": "\t", "\\": "\\", "'": "'", '"': '"'}


@dataclass
class Token:
    kind: str  # NUMBER STRING HEXCOLOR IDENT KEYWORD OP NEWLINE INDENT DEDENT EOF
    value: str
    line: int
    col: int


def tokenize(source):
    tokens = []
    indents = [0]
    depth = 0  # open ( and [
    lines = source.split("\n")

    def _next_code_line(lineno):
        """First non-blank/comment content strictly after ``lineno``."""
        for j in range(lineno, len(lines)):
            t = lines[j].rstrip()
            k = 0
            while k < len(t) and t[k] in " \t":
                k += 1
            r = t[k:]
            if not r or r.startswith("//"):
                continue
            return r
        return ""

    for lineno, raw in enumerate(lines, start=1):
        text = raw.rstrip()
        i = 0
        width = 0
        while i < len(text) and text[i] in " \t":
            width += 4 if text[i] == "\t" else 1
            i += 1
        rest = text[i:]
        if not rest or rest.startswith("//"):
            continue  # blank or comment-only line (includes //@version=N)
        # A line starting with '.' continues the previous statement
        # (e.g. "str" \n .format(...)) — no indent bookkeeping.
        continuation = rest.startswith(".")
        if depth == 0 and not continuation:
            if width > indents[-1]:
                indents.append(width)
                tokens.append(Token("INDENT", "", lineno, 1))
            while width < indents[-1]:
                indents.pop()
                tokens.append(Token("DEDENT", "", lineno, 1))
            if width != indents[-1]:
                raise PineSyntaxError("inconsistent indentation", lineno, 1)
        pos = i
        emitted = False
        while pos < len(text):
            ch = text[pos]
            col = pos + 1
            if ch in " \t":
                pos += 1
                continue
            if text.startswith("//", pos):
                break
            if ch.isdigit() or (ch == "." and pos + 1 < len(text)
                                and text[pos + 1].isdigit()):
                start = pos
                while pos < len(text) and (text[pos].isdigit() or text[pos] == "."):
                    pos += 1
                if pos < len(text) and text[pos] in "eE":
                    pos += 1
                    if pos < len(text) and text[pos] in "+-":
                        pos += 1
                    while pos < len(text) and text[pos].isdigit():
                        pos += 1
                tokens.append(Token("NUMBER", text[start:pos], lineno, col))
                emitted = True
                continue
            if ch in "'\"":
                quote = ch
                pos += 1
                buf = []
                while pos < len(text) and text[pos] != quote:
                    if text[pos] == "\\" and pos + 1 < len(text):
                        nxt = text[pos + 1]
                        buf.append(_ESCAPES.get(nxt, nxt))
                        pos += 2
                    else:
                        buf.append(text[pos])
                        pos += 1
                if pos >= len(text):
                    raise PineSyntaxError("unterminated string", lineno, col)
                pos += 1
                tokens.append(Token("STRING", "".join(buf), lineno, col))
                emitted = True
                continue
            if ch == "#":
                start = pos
                pos += 1
                while pos < len(text) and text[pos] in _HEX:
                    pos += 1
                lit = text[start:pos]
                if len(lit) not in (7, 9):
                    raise PineSyntaxError(
                        f"invalid color literal {lit!r}", lineno, col)
                tokens.append(Token("HEXCOLOR", lit, lineno, col))
                emitted = True
                continue
            if ch.isalpha() or ch == "_":
                start = pos
                while pos < len(text) and (text[pos].isalnum() or text[pos] == "_"):
                    pos += 1
                word = text[start:pos]
                kind = "KEYWORD" if word in KEYWORDS else "IDENT"
                tokens.append(Token(kind, word, lineno, col))
                emitted = True
                continue
            for op in _OPS:
                if text.startswith(op, pos):
                    if op in ("(", "["):
                        depth += 1
                    elif op in (")", "]"):
                        depth = max(0, depth - 1)
                    tokens.append(Token("OP", op, lineno, col))
                    pos += len(op)
                    emitted = True
                    break
            else:
                raise PineSyntaxError(
                    f"unexpected character {ch!r}", lineno, col)
        if emitted and depth == 0 \
                and not _next_code_line(lineno).startswith("."):
            tokens.append(Token("NEWLINE", "", lineno, len(text) + 1))
    while len(indents) > 1:
        indents.pop()
        tokens.append(Token("DEDENT", "", len(lines), 1))
    tokens.append(Token("EOF", "", len(lines), 1))
    return tokens
