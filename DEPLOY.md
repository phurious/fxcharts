# Docker deployment

Standalone Next.js image with the bundled Pine engine (Python + duckdb) and the
backtest data mount.

## Build and run

```sh
docker compose up -d --build
```

`compose.yaml` publishes port 8086 and mounts the backtest data read-only.

## Environment

| Variable | Purpose |
| --- | --- |
| `FXCHARTS_PINE_PYTHON` | Python interpreter with `duckdb` (bundled at `/usr/local/python-engine/bin/python3`). |
| `FXCHARTS_BACKTEST_ROOT` | Directory holding `YYYY-MM-DD_EUR_USD_TF.db` DuckDB files plus tick parquets. |
| `FXCHARTS_OANDA_TOKEN` / `FXCHARTS_OANDA_ACCOUNT_ID` | Oanda REST credentials (practice or live per `FXCHARTS_OANDA_ENV`). |
| `FXCHARTS_OANDA_ENV` | `practice` (default) or `live`. |

## fxskynet layout

- Source: `/opt/fxcharts/src` (rsync of this repo, image built there).
- Backtest data: CIFS mount `//192.168.2.70/backtest_data` at
  `/home/gwong/pybot/backtest_data` (fstab), mounted read-only into the
  container at `/data/backtest_data`.
- Run: `cd /opt/fxcharts/src && sudo docker compose up -d` → http://<host>:8086.

The Pine worker reads `FXCHARTS_BACKTEST_ROOT` from the environment; day files
are queried with server-side `time_bucket` aggregation (one call per range,
~2.5 s for 30 days of H1 bars over CIFS).
