"""Resolve and load Pine Script libraries for ``import`` statements.

Resolution order for a path like ``user/LibName/1`` or ``LibName``:

1. Explicit map from the API body (``libraries``): full path, bare name,
   or ``name/version`` keys.
2. On-disk files under ``PINE_LIBRARIES_DIR`` (env) and the bundled
   ``server/pine/libraries/`` folder — match by filename stem or by the
   ``library("Title")`` declaration title.
3. Optional script-store callback (name match).

Version segments are accepted for TV-compat paths but ignored for local
lookup (always the single available source for that name).
"""
from __future__ import annotations

import os
import re
from pathlib import Path

from .errors import PineError, PineUnsupportedError
from .parser import parse

_BUILTINS_LIBS = Path(__file__).resolve().parent / "libraries"
_TITLE_RE = re.compile(
    r"""library\s*\(\s*["']([^"']+)["']""",
    re.MULTILINE,
)


def library_dirs():
    """Ordered search roots for ``.pine`` library files."""
    dirs = []
    env = os.environ.get("PINE_LIBRARIES_DIR", "").strip()
    if env:
        dirs.append(Path(env))
    dirs.append(_BUILTINS_LIBS)
    return dirs


def path_keys(path: str) -> list[str]:
    """Candidate lookup keys derived from an import path."""
    path = (path or "").strip().strip("/")
    if not path:
        return []
    parts = [p for p in path.split("/") if p]
    keys = [path]
    if parts:
        keys.append(parts[-1])
        if len(parts) >= 2 and _is_version(parts[-1]):
            keys.append(parts[-2])
            keys.append("/".join(parts[:-1]))
        if len(parts) >= 3 and _is_version(parts[-1]):
            keys.append(parts[-2])
    seen = set()
    out = []
    for k in keys:
        if k and k not in seen:
            seen.add(k)
            out.append(k)
    return out


def _is_version(s: str) -> bool:
    return bool(re.fullmatch(r"\d+", s))


def library_title(source: str) -> str | None:
    m = _TITLE_RE.search(source or "")
    return m.group(1) if m else None


def _scan_disk() -> dict[str, str]:
    """Map stem/title → source for all discoverable library files.

    Memoized on the newest source mtime across library dirs: this runs once
    per import resolution inside every compile of a script that imports.
    """
    stamp = _disk_stamp()
    if stamp is not None:
        cached = _DISK_CACHE.get("stamp")
        if cached == stamp:
            return _DISK_CACHE["data"]
    found: dict[str, str] = {}
    for root in library_dirs():
        if not root.is_dir():
            continue
        for path in sorted(root.glob("*.pine")):
            try:
                text = path.read_text(encoding="utf-8")
            except OSError:
                continue
            found.setdefault(path.stem, text)
            title = library_title(text)
            if title:
                found.setdefault(title, text)
    if stamp is not None:
        _DISK_CACHE["stamp"] = stamp
        _DISK_CACHE["data"] = found
    return found


_DISK_CACHE: dict = {"stamp": None, "data": None}


def _disk_stamp() -> float | None:
    """Newest mtime_ns over all library .pine files; None when unstatable."""
    try:
        stamps = [p.stat().st_mtime_ns
                  for root in library_dirs()
                  if root.is_dir()
                  for p in root.glob("*.pine")]
    except OSError:
        return None
    return max(stamps) if stamps else 0.0


def resolve_library_source(
    path: str,
    *,
    libraries: dict | None = None,
    store_lookup=None,
    line: int = 0,
    col: int = 0,
) -> str:
    """Return Pine source for ``path`` or raise :class:`PineError`."""
    keys = path_keys(path)
    libraries = libraries or {}
    for key in keys:
        if key in libraries and libraries[key]:
            return libraries[key]
    lower_map = {str(k).lower(): v for k, v in libraries.items()}
    for key in keys:
        hit = lower_map.get(key.lower())
        if hit:
            return hit

    disk = _scan_disk()
    for key in keys:
        if key in disk:
            return disk[key]
    lower_disk = {k.lower(): v for k, v in disk.items()}
    for key in keys:
        hit = lower_disk.get(key.lower())
        if hit:
            return hit

    if store_lookup is not None:
        for key in keys:
            src = store_lookup(key)
            if src:
                return src

    hint = keys[0] if keys else path
    raise PineError(
        f"library not found: {path!r} "
        f"(provide libraries[{hint!r}] in the request or place "
        f"{hint}.pine under PINE_LIBRARIES_DIR)",
        line, col,
    )


def collect_imports(module) -> list:
    from . import ast_nodes as A
    return [s for s in module.body if isinstance(s, A.Import)]


def load_import_graph(
    source: str,
    *,
    libraries: dict | None = None,
    store_lookup=None,
) -> tuple:
    """Parse ``source`` and recursively load imported libraries.

    Returns ``(module, bindings)`` where ``bindings`` is a dependency-ordered
    list of ``(alias, path, lib_module)`` (imports stripped from each module).
    """
    from . import ast_nodes as A

    bindings: list[tuple[str, str, object]] = []
    path_stack: list[str] = []
    # path -> module (parsed, imports stripped)
    cache: dict[str, object] = {}

    def load_path(path: str, line: int = 0, col: int = 0):
        if path in cache:
            return cache[path]
        if path in path_stack:
            cycle = " -> ".join(path_stack + [path])
            raise PineUnsupportedError(
                f"circular library import: {cycle}", line, col)
        lib_src = resolve_library_source(
            path, libraries=libraries, store_lookup=store_lookup,
            line=line, col=col)
        path_stack.append(path)
        try:
            mod = parse(lib_src)
            imps = collect_imports(mod)
            for imp in imps:
                load_path(imp.path, imp.line, imp.col)
                bindings.append((imp.alias, imp.path, cache[imp.path]))
            mod.body = [s for s in mod.body if not isinstance(s, A.Import)]
            cache[path] = mod
            return mod
        finally:
            path_stack.pop()

    module = parse(source)
    imps = collect_imports(module)
    for imp in imps:
        load_path(imp.path, imp.line, imp.col)
        bindings.append((imp.alias, imp.path, cache[imp.path]))
    module.body = [s for s in module.body if not isinstance(s, A.Import)]
    return module, bindings


__all__ = [
    "collect_imports",
    "library_dirs",
    "library_title",
    "load_import_graph",
    "path_keys",
    "resolve_library_source",
]
