# Pine + backtest-data worker for fxcharts.
#
# Long-running subprocess driven by src/server/pine-worker.ts over newline-
# delimited JSON on stdin/stdout. One line in -> one JSON line out.
#
# Ops:
#   builtins         -> list_builtins() catalogue
#   compile          -> get_compiled(source)
#   run              -> run_on_bars(bars, source|scriptId, inputs, symbol, timeframe)
#   bt-info          -> {tfs, dates} recorded backtest data for a symbol
#   bt-columns       -> column list of one timeframe's .db files
#   bt-query         -> OHLCV + indicator columns over a date range
#   bt-ticks         -> tick rows from the tick parquet store
import json
import os
import re
import sys
from datetime import timezone as _dt_timezone
from pathlib import Path

_UTC = _dt_timezone.utc

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pine import engine  # noqa: E402

try:
    import duckdb  # noqa: E402
except ImportError:
    duckdb = None

BACKTEST_ROOT = Path(os.environ.get("FXCHARTS_BACKTEST_ROOT", "D:/pybot/backtest_data"))
BUILTINS_DIR = Path(__file__).resolve().parent / "builtins"
_FILE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})_")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TICK_RE = _DATE_RE

_MAX_ROWS = 100_000
_MISSING = 999.0  # pybot sentinel for "no value"


def _err(message):
    return {"ok": False, "error": message}


def _builtins(params):
    return {"ok": True, "items": engine.list_builtins()}


def _compile(params):
    source = params.get("source")
    if not isinstance(source, str):
        return _err("source required")
    result = engine.get_compiled(source)
    return {"ok": True, "compiled": result}


def _compile_meta_op(params):
    """compile_meta wrapped for the request/response protocol (ok flag)."""
    return {"ok": True, "compiled": _compile_meta(params)}


def _compile_meta(params):
    """Best-effort compile metadata (plots schema + inputs) for the mapper."""
    try:
        source = params.get("source")
        if params.get("scriptId"):
            path = BUILTINS_DIR / (params["scriptId"] + ".pine")
            if not path.is_file():
                return {}
            source = path.read_text(encoding="utf-8")
        if not source:
            return {}
        compiled = engine.get_compiled(source)
        if not compiled.get("ok"):
            return {"errors": compiled.get("errors", [])}
        return {
            "plots": compiled.get("plots", []),
            "inputsSchema": compiled.get("inputsSchema", []),
            "title": compiled.get("title"),
            "overlay": compiled.get("overlay"),
        }
    except Exception:
        return {}

def _resolve_source(params):
    script_id = params.get("scriptId")
    if isinstance(script_id, str) and script_id:
        for item in engine.list_builtins():
            if item["name"] == script_id:
                return item["source"]
        raise KeyError(script_id)
    source = params.get("source")
    if isinstance(source, str):
        return source
    return _err("scriptId or source required")


def _run(params):
    bars = params.get("bars")
    if not isinstance(bars, list):
        return _err("bars required")
    payload = engine.run_on_bars(
        bars,
        source=_resolve_source(params) if (params.get("source") or params.get("scriptId")) else None,
        inputs=params.get("inputs") if isinstance(params.get("inputs"), dict) else None,
        symbol=params.get("symbol") or "SYMBOL",
        timeframe=params.get("timeframe") or "",
    )
    payload["noMoreData"] = True
    meta = _compile_meta(params)
    payload["plotsMeta"] = meta.get("plots")
    payload["inputsSchema"] = meta.get("inputsSchema", [])
    payload["title"] = meta.get("title")
    payload["overlay"] = meta.get("overlay")
    return {"ok": True, "payload": payload}


def _bt_dir():
    return BACKTEST_ROOT / "indicators"


def _valid_db(path: Path) -> bool:
    try:
        return path.is_file() and path.stat().st_size > 0
    except OSError:
        return False


def _bt_info(params):
    symbol = params.get("symbol", "EUR_USD")
    prefix = symbol.replace("_", "_") + "_"
    tfs = {}
    for path in _bt_dir().glob(f"*_{prefix}*.db"):
        if not _valid_db(path):
            continue
        match = re.match(r"^(\d{4}-\d{2}-\d{2})_(.+)\.db$", path.name)
        if not match or not match.group(2).startswith(prefix):
            continue
        tf = match.group(2)[len(prefix):]
        if not tf:
            continue
        tfs.setdefault(tf, set()).add(match.group(1))
    return {
        "ok": True,
        "root": str(_bt_dir()),
        "tfs": {tf: sorted(days) for tf, days in sorted(tfs.items())},
    }


def _bt_columns(params):
    tf = params.get("tf")
    if not tf:
        return _err("tf required")
    files = sorted(p for p in _bt_dir().glob(f"*_*_{tf}.db") if _valid_db(p))
    if not files:
        return _err(f"no recorded files for timeframe {tf}")
    if duckdb is None:
        return _err("duckdb not installed")
    con = duckdb.connect()
    try:
        con.execute(f"ATTACH '{files[-1].as_posix()}' AS db (READ_ONLY)")
        cols = [
            row[0]
            for row in con.execute(
                "SELECT column_name FROM duckdb_columns() "
                "WHERE database_name='db' AND schema_name='main' AND table_name='indicators' "
                "ORDER BY column_index"
            ).fetchall()
        ]
    finally:
        con.close()
    return {"ok": True, "columns": cols}


_BT_BUCKET = {
    "S1": "1 second", "S5": "5 seconds", "S15": "15 seconds", "S30": "30 seconds",
    "M1": "1 minute", "M2": "2 minutes", "M3": "3 minutes", "M4": "4 minutes", "M5": "5 minutes",
    "M10": "10 minutes", "M15": "15 minutes", "M30": "30 minutes",
    "H1": "1 hour", "H4": "4 hours", "D1": "1 day",
}


def _bt_query(params):
    tf = params.get("tf")
    columns = params.get("columns")
    start = params.get("start")
    end = params.get("end")
    group = params.get("group") is True
    if not tf:
        return _err("tf required")
    if group and tf not in _BT_BUCKET:
        return _err(f"unknown timeframe {tf}")
    if not isinstance(columns, list) or not columns:
        return _err("columns required")
    if duckdb is None:
        return _err("duckdb not installed")
    days = sorted(
        path for path in _bt_dir().glob(f"*_*_{tf}.db")
        if _valid_db(path) and (match := _FILE_RE.match(path.name)) and (not start or match.group(1) >= start) and (not end or match.group(1) <= end)
    )
    if not days:
        return _err("no recorded data in range")
    wanted = [c for c in columns if re.fullmatch(r"[A-Za-z0-9_]+", c)]
    if not wanted:
        return _err("invalid column names")
    con = duckdb.connect()
    rows = []
    skipped: list[str] = []
    try:
        # Resolve requested columns against the first day's schema; the pybot
        # trees keep the same table shape per timeframe across days.
        con.execute(f"ATTACH '{days[0].as_posix()}' AS db (READ_ONLY)")
        try:
            available = {(row[0] or "").lower(): row[0] for row in con.execute(
                "SELECT column_name FROM duckdb_columns() "
                "WHERE database_name='db' AND schema_name='main' AND table_name='indicators' "
                "ORDER BY column_index"
            ).fetchall()}
        finally:
            con.execute("DETACH db")
        resolved = [available.get(c.lower()) for c in wanted]
        skipped = [c for c, real in zip(wanted, resolved) if real is None]
        wanted = [c for c, real in zip(wanted, resolved) if real is not None]
        if not wanted:
            return {"ok": True, "rows": [], "truncated": False, "columns": [], "skipped": skipped}
        if group:
            bucket = _BT_BUCKET[tf]
            # IndicatorRecorder stores forming-bar snapshots per tick where volume
            # is the running cumulative tick count within the bar, so max(volume)
            # yields the true bar tick volume while arg_min/arg_max order by time.
            def _agg_expr(col: str) -> str:
                low = col.lower()
                if low == "open":
                    return f'arg_min("{col}", time) AS "{col}"'
                if low == "high":
                    return f'max("{col}") AS "{col}"'
                if low == "low":
                    return f'min("{col}") AS "{col}"'
                if low == "close":
                    return f'arg_max("{col}", time) AS "{col}"'
                if low == "volume":
                    return f'max("{col}") AS "{col}"'
                if low in ("spread", "bid", "ask"):
                    return f'avg("{col}") AS "{col}"'
                return f'arg_max("{col}", time) AS "{col}"'
            select = ", ".join(_agg_expr(c) for c in wanted)
        else:
            select = ", ".join(f'"{c}"' for c in wanted)
        for path in days:
            con.execute(f"ATTACH '{path.as_posix()}' AS db (READ_ONLY)")
            try:
                data = con.execute(
                    f'SELECT time_bucket(INTERVAL \'{bucket}\', time) AS tb, {select} FROM db.main.indicators GROUP BY tb ORDER BY tb'
                    if group else
                    f'SELECT time, {select} FROM db.main.indicators ORDER BY time'
                ).fetchall()
            finally:
                con.execute("DETACH db")
            for record in data:
                values = {}
                for name, value in zip(wanted, record[1:]):
                    values[name] = None if value is None else float(value)
                # DuckDB naive TIMESTAMP columns are UTC stamps; datetime.timestamp()
                # would interpret them in the host's local zone.
                rows.append({"t": int(record[0].replace(tzinfo=_UTC).timestamp()), **values})
            if len(rows) >= _MAX_ROWS:
                break
    finally:
        con.close()
    return {"ok": True, "rows": rows[:_MAX_ROWS], "truncated": len(rows) > _MAX_ROWS, "columns": wanted,
            **({"skipped": skipped} if skipped else {})}


def _bt_ticks(params):
    day = params.get("date")
    if not isinstance(day, str) or not _TICK_RE.fullmatch(day):
        return _err("date (YYYY-MM-DD) required")
    candidates = [
        BACKTEST_ROOT / "ticks" / f"EUR_USD_{day}.parquet",
        BACKTEST_ROOT / "indicators" / "ticks" / f"EUR_USD_{day}.parquet",
        BACKTEST_ROOT / "indicators" / "marketdata" / "ticks" / f"EUR_USD_{day}.parquet",
        BACKTEST_ROOT / "indicators" / f"EUR_USD_{day}.parquet",
    ]
    path = next((candidate for candidate in candidates if candidate.exists()), None)
    if path is None:
        for directory in (BACKTEST_ROOT / "ticks", BACKTEST_ROOT / "indicators" / "ticks", BACKTEST_ROOT / "indicators" / "marketdata" / "ticks", BACKTEST_ROOT / "indicators"):
            matches = sorted(directory.glob(f"*_{day}.parquet"))
            if matches:
                path = matches[0]
                break
    if path is None:
        return _err("no tick file for this date")
    if duckdb is None:
        return _err("duckdb not installed")
    con = duckdb.connect()
    try:
        columns = [row[0] for row in con.execute(
            f"DESCRIBE SELECT * FROM read_parquet('{path.as_posix()}')"
        ).fetchall()]
        low = [c.lower() for c in columns]
        ts_col = next((c for c in columns if c.lower() in ("timestamp", "time")), columns[0])
        bid_col = next((c for c in columns if c.lower() == "bid"), None)
        ask_col = next((c for c in columns if c.lower() == "ask"), None)
        if bid_col and ask_col:
            price_expr = f'ROUND(("{bid_col}" + "{ask_col}") / 2.0, 5)'
        else:
            price_col = bid_col or ask_col or ts_col
            price_expr = f'"{price_col}"'
        data = con.execute(
            f"SELECT \"{ts_col}\", {price_expr} FROM '{path.as_posix()}' ORDER BY 1 LIMIT {_MAX_ROWS}"
        ).fetchall()
    finally:
        con.close()
    start_ms = int(params["startMs"]) if params.get("startMs") is not None else (int(params["start"]) * 1000 if params.get("start") is not None else None)
    end_ms = int(params["endMs"]) if params.get("endMs") is not None else (int(params["end"]) * 1000 if params.get("end") is not None else None)
    rows = []
    last_ms = -1
    for ts, price in data:
        if hasattr(ts, "timestamp"):
            raw_ms = int(round(ts.replace(tzinfo=_UTC).timestamp() * 1000))
        else:
            val = float(ts)
            raw_ms = int(round(val * 1000)) if val < 1e11 else int(round(val))
        if start_ms is not None and raw_ms < start_ms:
            continue
        if end_ms is not None and raw_ms >= end_ms:
            continue
        t_ms = last_ms + 1 if raw_ms <= last_ms else raw_ms
        last_ms = t_ms
        rows.append({"t": t_ms / 1000.0, "tMs": t_ms, "p": None if price is None else float(price)})
    return {"ok": True, "rows": rows[:_MAX_ROWS], "file": path.name}


def _bt_tick_dates(params):
    dates = []
    for directory in (BACKTEST_ROOT / "ticks", BACKTEST_ROOT / "indicators" / "ticks", BACKTEST_ROOT / "indicators" / "marketdata" / "ticks", BACKTEST_ROOT / "indicators"):
        for path in sorted(directory.glob("EUR_USD_*.parquet")):
            match = _TICK_RE.fullmatch(path.name[len("EUR_USD_"):-len(".parquet")])
            if match and match.group(0) not in dates:
                dates.append(match.group(0))
    return {"ok": True, "dates": sorted(dates)}


OPS = {
    "builtins": _builtins,
    "compile": _compile,
    "compile_meta": _compile_meta_op,
    "run": _run,
    "bt-info": _bt_info,
    "bt-columns": _bt_columns,
    "bt-query": _bt_query,
    "bt-ticks": _bt_ticks,
    "bt-tick-dates": _bt_tick_dates,
}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
            op = request.get("op")
            handler = OPS.get(op)
            if handler is None:
                response = _err(f"unknown op {op}")
            else:
                response = handler(request.get("params") or {})
        except Exception as exc:  # worker must never die on a bad request
            response = _err(f"{type(exc).__name__}: {exc}")
        response["id"] = request.get("id")
        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
