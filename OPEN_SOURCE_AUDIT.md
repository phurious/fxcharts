# Open-source release audit

This repository is a separate working copy of FirstChartView. It must not be published until every item below is resolved. The original application remains outside this repository and is not changed by this work.

## Release blockers

- [x] Remove PineTS from the package, browser workers, server runner, compatibility audit, and publication execution path. The former UI surface is disabled pending an independently designed JavaScript strategy API.
- [x] Remove LuxAlgo/Vela clients, routes, documentation, HAR-derived material, and upstream URLs. No LuxAlgo market data is redistributed by this project.
- [x] Remove hosted broker credentials, broker gateways, account vaults, US-market relays, and production alert workers.
- [x] Remove shared analytics, production domains, deployment artefacts, and private operational documentation.
- [x] Remove the legacy script editor, public source-download route, compatibility executor, and third-party language syntax. Community edition executes only the bundled, dependency-free EMA strategy manifest.
- [x] Review images, icons, screenshots, copy, and UI labels for third-party branding or trade-dress concerns. Lightweight Charts attribution remains where required by its notice.
- [x] Produce dependency and license notices, including CCXT and Lightweight Charts.
- [x] Run secret scanning and a clean-install/typecheck/build with no production environment file.

## Allowed scope

The intended public project is a self-hosted crypto chart workspace. It may include local workspaces, drawings, paper trading, backtesting, independent JavaScript strategies, and adapters to public exchange APIs. Users are responsible for their own exchange credentials, market-data entitlements, and hosting configuration.

## Explicitly out of scope

The repository will not include proprietary market-data proxies, broker account connections, real-money order routing, vendor tokens, private credentials, or a claim of compatibility with TradingView or Pine Script.
