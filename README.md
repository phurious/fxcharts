# FirstChartView Community

An open, self-hosted crypto chart workspace built for personal research, paper trading, chart replay, and technical analysis.

> **Release status: preparation.** This repository is being separated from a private hosted product. It must not be published until the release blockers in [OPEN_SOURCE_AUDIT.md](OPEN_SOURCE_AUDIT.md) are resolved and the clean-install checks pass.

## Community-edition principles

- Your local workspace is yours: browser storage is the default.
- Cloud sync is optional and uses **your** Supabase project.
- Market-data adapters are explicit. This project does not bundle private data relays or redistribute vendor feeds.
- No real-money order routing or broker credential vault is part of the public edition.
- Custom analysis will use an independently designed JavaScript indicator and strategy API. It does not claim Pine Script compatibility.

## Planned capabilities

- Live and historical crypto charts through public exchange adapters
- Local drawing tools, layouts, watchlists, chart replay, backtesting, and paper trading
- Optional cloud sync with documented row-level security policies
- An extensible JavaScript strategy API and public examples

## Local development

Use Node.js 24 or 26. Copy the example environment file only if you choose to configure optional cloud sync.

    npm install
    npm run dev:web

The final public setup guide will be added after the clean-room removal work is complete.

## Legal and data-source notes

FirstChartView Community is independent software and is not affiliated with TradingView, LuxAlgo, any exchange, or any broker. Third-party data and API terms apply; see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). The project is intended for research and simulation, not investment advice.

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [TRADEMARKS.md](TRADEMARKS.md), and the release audit before opening a pull request.
# FirstChartView.com
