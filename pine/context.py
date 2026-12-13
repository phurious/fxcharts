"""Per-run execution context for the Pine engine.

All mutable state that used to live in module globals — drawing registries,
id sequence counters, GC limits, ta call-site buffers, run metadata — lives
in a :class:`PineContext` so concurrent runs (and timed-out zombie threads)
stay isolated.

Modules keep their historical module-level names, but those are now
:class:`CtxDictProxy` objects that resolve every operation against the
*current* context via a :class:`contextvars.ContextVar`.  Transpiler-emitted
code and existing call sites therefore need no signature changes.  Code that
runs outside any run (imports, direct module use in tests) falls back to a
shared default context, preserving the old module-global behaviour.
"""
from __future__ import annotations

import contextvars
from collections.abc import MutableMapping


class PineContext:
    """Mutable state owned by exactly one script run."""

    __slots__ = (
        "lines", "labels", "polylines", "boxes", "tables", "linefills",
        "seq", "limits", "ta_site_bufs", "run_context", "cancelled",
    )

    def __init__(self):
        self.lines: dict[int, dict] = {}
        self.labels: dict[int, dict] = {}
        self.polylines: dict[int, dict] = {}
        self.boxes: dict[int, dict] = {}
        self.tables: dict[int, dict] = {}
        self.linefills: dict[int, dict] = {}
        self.seq = {"line": 0, "label": 0, "polyline": 0,
                    "box": 0, "table": 0, "linefill": 0}
        self.limits = {"line": 50, "label": 50, "box": 50, "polyline": 100}
        self.ta_site_bufs: dict = {}
        self.run_context = {"n": 0, "mintick": 0.01}
        # Set by the engine when a run times out; the emitted bar loop polls
        # it via rt.check_cancel() so the zombie thread exits promptly.
        self.cancelled = False


_default = PineContext()
_CTX: "contextvars.ContextVar[PineContext | None]" = contextvars.ContextVar(
    "pine_ctx", default=None)


def current() -> PineContext:
    ctx = _CTX.get()
    return ctx if ctx is not None else _default


def set_current(ctx: PineContext):
    return _CTX.set(ctx)


def reset_current(token) -> None:
    _CTX.reset(token)


def next_seq(kind: str) -> int:
    ctx = current()
    ctx.seq[kind] += 1
    return ctx.seq[kind]


class CtxDictProxy(MutableMapping):
    """Dict stand-in forwarding every op to ``attr`` of the current ctx."""

    __slots__ = ("_attr",)

    def __init__(self, attr: str):
        self._attr = attr

    def _d(self) -> dict:
        return getattr(current(), self._attr)

    def __getitem__(self, key):
        return self._d()[key]

    def __setitem__(self, key, value):
        self._d()[key] = value

    def __delitem__(self, key):
        del self._d()[key]

    def __iter__(self):
        return iter(self._d())

    def __len__(self):
        return len(self._d())

    def __repr__(self):  # pragma: no cover - debugging aid
        return f"CtxDictProxy({self._attr}={self._d()!r})"
