import type { OrderBook, Trade } from "ccxt";
import {
  acquireExchange,
  decodeExchangeQuote,
  resolveExchangeMarket,
} from "./exchange-data";
import { parseMarketKey, providerName, type MarketRef } from "../lib/markets";
import { getOandaQuote, getOandaTicksRange } from "./oanda";
import { backtestCandles, backtestInfo, backtestTicksRange, BACKTEST_SYMBOL } from "./backtest";
import type {
  BookLevel,
  DerivativesMetrics,
  ExchangeComparison,
  Liquidation,
  MarketIntel,
  MarketObservation,
  PublicTrade,
  ScreenerRow,
} from "../lib/types";


const EXCHANGES = [
  "binance",
  "binanceusdm",
  "bybit",
  "okx",
  "kraken",
  "coinbase",
  "delta-india",
];
const BASES = ["BTC", "ETH", "SOL", "XRP", "DOGE"];
const cache = new Map<string, { expires: number; value: unknown }>();
async function cached<T>(
  key: string,
  milliseconds: number,
  load: () => Promise<T>,
): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await load();
  for (const [entry, item] of cache) if (item.expires <= Date.now()) cache.delete(entry);
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(key, { expires: Date.now() + milliseconds, value });
  return value;
}
function levels(
  rows: [number | undefined, number | undefined][] | undefined,
): BookLevel[] {
  let total = 0;
  return (rows ?? [])
    .flatMap(([rawPrice, rawAmount]) => {
      const price = Number(rawPrice),
        amount = Number(rawAmount);
      if (
        !Number.isFinite(price) ||
        !Number.isFinite(amount) ||
        price <= 0 ||
        amount <= 0
      )
        return [];
      return [{ price, amount, total: (total += amount) }];
    })
    .slice(0, 50);
}
function normalizeTrades(rows: Trade[] | undefined, limit = 80): PublicTrade[] {
  return (rows ?? [])
    .flatMap((trade, index) => {
      const price = Number(trade.price),
        amount = Number(trade.amount),
        time = Number(trade.timestamp ?? 0);
      return Number.isFinite(price) &&
        price > 0 &&
        Number.isFinite(amount) &&
        amount > 0 &&
        time > 0
        ? [
            {
              id: String(trade.id ?? `${time}-${price}-${amount}-${index}`),
              time,
              price,
              amount,
              ...(trade.side === "buy" || trade.side === "sell"
                ? { side: trade.side }
                : {}),
            },
          ]
        : [];
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, limit) as PublicTrade[];
}
function normalizeLiquidations(rows: unknown): Liquidation[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .flatMap((entry, index) => {
      const value = entry as {
        id?: unknown;
        timestamp?: unknown;
        price?: unknown;
        amount?: unknown;
        side?: unknown;
      };
      const time = Number(value.timestamp),
        price = Number(value.price),
        amount = Number(value.amount);
      if (!Number.isFinite(time) || time <= 0) return [];
      const side: Liquidation["side"] =
        value.side === "buy" || value.side === "sell" ? value.side : undefined;
      return [
        {
          id: String(value.id ?? `${time}-${index}`),
          time,
          ...(Number.isFinite(price) && price > 0 ? { price } : {}),
          ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
          ...(side ? { side } : {}),
        },
      ];
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, 50);
}
export async function getMarketIntel(key: string): Promise<MarketIntel> {
  const parsedAdapter = parseMarketKey(key);
  if (parsedAdapter?.provider === "oanda") {
    const pair = `${parsedAdapter.base}/${parsedAdapter.quote}`;
    const now = Date.now();
    const [quoteResult, ticksResult] = await Promise.allSettled([
      getOandaQuote(pair),
      getOandaTicksRange(pair, now - 15 * 60_000, now + 1_000),
    ]);
    const quote = quoteResult.status === "fulfilled" ? quoteResult.value : undefined;
    const rawTicks = ticksResult.status === "fulfilled" ? ticksResult.value : [];
    const trades = [...rawTicks].sort((a, b) => b.time - a.time).slice(0, 80);
    const bid = quote?.bid, ask = quote?.ask;
    const book: MarketIntel["book"] = bid && ask ? {
      bids: [{ price: bid, amount: 1, total: 1 }],
      asks: [{ price: ask, amount: 1, total: 1 }],
      spread: ask - bid,
      percentage: ((ask - bid) / ((ask + bid) / 2)) * 100,
      bidDepth: 1,
      askDepth: 1,
      imbalance: 0,
    } : undefined;
    return {
      symbol: key,
      provider: providerName("oanda"),
      updatedAt: now,
      ...(book ? { book } : {}),
      trades,
      liquidations: [],
      unavailable: {
        ...(book ? {} : { book: "Live Oanda quote unavailable." }),
        liquidations: "Spot Forex feeds do not publish public liquidations.",
        derivatives: "Spot Forex feeds do not have perp funding or open interest.",
      },
    };
  }
  if (parsedAdapter?.provider === "backtest") {
    const now = Date.now();
    const info = await backtestInfo();
    const latest = Object.values(info.tfs).flat().sort().at(-1);
    const dayStartMs = latest ? Date.parse(latest + "T00:00:00Z") : now - 86_400_000;
    const ticks = await backtestTicksRange(dayStartMs, dayStartMs + 86_400_000, 1).catch(() => []);
    const trades: PublicTrade[] = ticks.slice(-80).reverse().map((t, idx) => ({
      id: `${t.timeMs}-${idx}`,
      time: t.timeMs,
      price: t.price,
      amount: 1,
    }));
    return {
      symbol: key,
      provider: providerName("backtest"),
      updatedAt: now,
      trades,
      liquidations: [],
      unavailable: {
        book: "Historical backtest archive records mid/bid/ask ticks rather than L2 depth.",
        liquidations: "Historical Forex archive has no liquidations feed.",
        derivatives: "Historical Forex archive has no derivatives metrics.",
      },
    };
  }
  return cached(`intel:${key}`, 2500, async () => {
    const handle = await resolveExchangeMarket(key);
    try {
      const exchange = handle.exchange,
        symbol = handle.reference.exchangeSymbol,
        unavailable: MarketIntel["unavailable"] = {};
      const liquidationApi = exchange as unknown as {
        fetchLiquidations?: (
          symbol: string,
          since?: number,
          limit?: number,
        ) => Promise<unknown>;
        fetchLongShortRatio?: (
          symbol: string,
          timeframe?: string,
          since?: number,
          limit?: number,
        ) => Promise<{ longShortRatio?: number } | unknown>;
      };
      const [
        bookResult,
        tradesResult,
        fundingResult,
        interestResult,
        liquidationResult,
        ratioResult,
      ] = await Promise.allSettled([
        exchange.has.fetchOrderBook
          ? exchange.fetchOrderBook(symbol, 50)
          : Promise.reject(
              new Error(
                "Order-book snapshots are unavailable from this provider.",
              ),
            ),
        exchange.has.fetchTrades
          ? exchange.fetchTrades(symbol, undefined, 80)
          : Promise.reject(
              new Error(
                "Recent public trades are unavailable from this provider.",
              ),
            ),
        handle.reference.type === "spot" || !exchange.has.fetchFundingRate
          ? Promise.resolve(null)
          : exchange.fetchFundingRate(symbol),
        handle.reference.type === "spot" || !exchange.has.fetchOpenInterest
          ? Promise.resolve(null)
          : exchange.fetchOpenInterest(symbol),
        handle.reference.type === "spot" ||
        !exchange.has.fetchLiquidations ||
        !liquidationApi.fetchLiquidations
          ? Promise.reject(
              new Error(
                "This provider does not expose a verified public liquidation feed through CCXT.",
              ),
            )
          : liquidationApi.fetchLiquidations(symbol, undefined, 50),
        handle.reference.type === "spot" ||
        !exchange.has.fetchLongShortRatio ||
        !liquidationApi.fetchLongShortRatio
          ? Promise.resolve(null)
          : liquidationApi.fetchLongShortRatio(symbol, "5m"),
      ]);
      let book: MarketIntel["book"];
      if (bookResult.status === "fulfilled") {
        const value = bookResult.value as OrderBook,
          bids = levels(value.bids),
          asks = levels(value.asks),
          bid = bids[0]?.price,
          ask = asks[0]?.price;
        if (bid && ask) {
          const bidDepth = bids
              .slice(0, 10)
              .reduce((sum, row) => sum + row.amount, 0),
            askDepth = asks
              .slice(0, 10)
              .reduce((sum, row) => sum + row.amount, 0);
          book = {
            bids,
            asks,
            spread: ask - bid,
            percentage: ((ask - bid) / ((ask + bid) / 2)) * 100,
            bidDepth,
            askDepth,
            imbalance:
              bidDepth + askDepth
                ? ((bidDepth - askDepth) / (bidDepth + askDepth)) * 100
                : 0,
          };
        }
      } else
        unavailable.book =
          bookResult.reason instanceof Error
            ? bookResult.reason.message
            : "Order book unavailable.";
      const trades =
        tradesResult.status === "fulfilled"
          ? normalizeTrades(tradesResult.value)
          : [];
      if (tradesResult.status === "rejected")
        unavailable.trades =
          tradesResult.reason instanceof Error
            ? tradesResult.reason.message
            : "Recent trades unavailable.";
      const liquidations =
        liquidationResult.status === "fulfilled"
          ? normalizeLiquidations(liquidationResult.value)
          : [];
      if (liquidationResult.status === "rejected")
        unavailable.liquidations =
          liquidationResult.reason instanceof Error
            ? liquidationResult.reason.message
            : "Liquidations unavailable.";
      let derivatives: DerivativesMetrics | undefined;
      if (handle.reference.type !== "spot") {
        const funding =
            fundingResult.status === "fulfilled" ? fundingResult.value : null,
          interest =
            interestResult.status === "fulfilled" ? interestResult.value : null,
          ratio =
            ratioResult.status === "fulfilled"
              ? (ratioResult.value as { longShortRatio?: number } | null)
              : null;
        derivatives = {
          ...(typeof funding?.fundingRate === "number"
            ? { fundingRate: funding.fundingRate }
            : {}),
          ...(typeof funding?.fundingTimestamp === "number" &&
          typeof funding?.timestamp === "number" &&
          funding.fundingTimestamp > funding.timestamp
            ? {
                fundingIntervalHours:
                  (funding.fundingTimestamp - funding.timestamp) / 3600000,
                nextFundingTime: funding.fundingTimestamp,
              }
            : {}),
          ...(typeof funding?.markPrice === "number"
            ? { markPrice: funding.markPrice }
            : {}),
          ...(typeof funding?.indexPrice === "number"
            ? { indexPrice: funding.indexPrice }
            : {}),
          ...(typeof interest?.openInterestAmount === "number"
            ? { openInterest: interest.openInterestAmount }
            : {}),
          ...(typeof interest?.openInterestValue === "number"
            ? { openInterestValue: interest.openInterestValue }
            : {}),
          ...(typeof ratio?.longShortRatio === "number"
            ? { longShortRatio: ratio.longShortRatio }
            : {}),
          ...(typeof handle.market.contractSize === "number"
            ? { contractSize: handle.market.contractSize }
            : {}),
          ...(handle.reference.settle
            ? { settle: handle.reference.settle }
            : {}),
        };
        if (!Object.keys(derivatives).length)
          unavailable.derivatives =
            "Funding and open interest are unavailable for this contract.";
      }
      const buyAmount = trades
          .filter((trade) => trade.side === "buy")
          .reduce((sum, trade) => sum + trade.amount, 0),
        sellAmount = trades
          .filter((trade) => trade.side === "sell")
          .reduce((sum, trade) => sum + trade.amount, 0),
        amounts = trades.map((trade) => trade.amount).sort((a, b) => a - b),
        largeTradeAmount = amounts.length
          ? amounts[Math.floor(amounts.length * 0.9)]
          : undefined;
      const observedAt = Date.now();
      return {
        symbol: key,
        provider: providerName(handle.reference.provider),
        updatedAt: observedAt,
        ...(book ? { book } : {}),
        trades,
        liquidations,
        ...(trades.length
          ? {
              flow: {
                buyAmount,
                sellAmount,
                imbalance:
                  buyAmount + sellAmount
                    ? ((buyAmount - sellAmount) / (buyAmount + sellAmount)) *
                      100
                    : 0,
                ...(largeTradeAmount
                  ? {
                      largeTradeAmount,
                      largeTrades: trades.filter(
                        (trade) => trade.amount >= largeTradeAmount,
                      ),
                    }
                  : { largeTrades: [] }),
              },
            }
          : {}),
        ...(derivatives ? { derivatives } : {}),
        unavailable,
      };
    } finally {
      handle.release();
    }
  });
}
export async function marketObservationHistory(key: string, before = Date.now(), limit = 500): Promise<MarketObservation[]> {
  const parsed = parseMarketKey(key);
  if (parsed?.provider === 'oanda' || parsed?.provider === 'backtest') return [];
  const end = Math.min(before, Date.now()), size = Math.min(500, Math.max(1, limit));
  return cached('observations:' + key + ':' + end + ':' + size, 5000, async () => {
    const handle = await resolveExchangeMarket(key);
    try {
      if (handle.reference.type === 'spot') return [];
      const exchange = handle.exchange, symbol = handle.reference.exchangeSymbol;
      // Keep the hourly series near the requested end. Starting a full month
      // back with a 500-row cap would return stale observations on Binance.
      const since = Math.max(0, end - Math.min(30 * 86400000, size * 3600000));
      const [funding, interest] = await Promise.allSettled([
        exchange.has.fetchFundingRateHistory ? exchange.fetchFundingRateHistory(symbol, since, size) : Promise.resolve([]),
        exchange.has.fetchOpenInterestHistory ? exchange.fetchOpenInterestHistory(symbol, '1h', since, size) : Promise.resolve([]),
      ]);
      if (funding.status === 'rejected' && interest.status === 'rejected') throw funding.reason;
      const observations = new Map<number, MarketObservation>();
      const update = (time: number | undefined, values: Partial<MarketObservation>) => {
        if (!time || !Number.isFinite(time) || time >= end) return;
        const numeric = Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === 'number' && Number.isFinite(value)));
        if (Object.keys(numeric).length) observations.set(time, { ...observations.get(time), time, ...numeric });
      };
      if (funding.status === 'fulfilled') for (const row of funding.value) update(row.timestamp, { fundingRate: row.fundingRate });
      if (interest.status === 'fulfilled') for (const row of interest.value) update(row.timestamp, { openInterest: row.openInterestAmount, openInterestValue: row.openInterestValue });
      return [...observations.values()].sort((a, b) => a.time - b.time).slice(-size);
    } finally { handle.release(); }
  });
}
export async function marketTradeHistory(key: string, before = Date.now(), limit = 1000, from?: number): Promise<PublicTrade[]> {
  const parsed = parseMarketKey(key);
  const end = Math.min(before, Date.now()), size = Math.min(1000, Math.max(1, limit));
  const since = Math.max(0, from ?? end - 86400000);
  if (parsed?.provider === 'oanda') {
    const rows = await getOandaTicksRange(`${parsed.base}/${parsed.quote}`, since, end);
    return rows.slice(-size);
  }
  if (parsed?.provider === 'backtest') {
    const rows = await backtestTicksRange(since, end);
    return rows.slice(-size).map((t, i) => ({ id: `${t.timeMs}-${i}`, time: t.timeMs, price: t.price, amount: 1 }));
  }
  return cached('trades:' + key + ':' + since + ':' + end + ':' + size, 2000, async () => {
    const handle = await resolveExchangeMarket(key);
    try {
      if (!handle.exchange.has.fetchTrades) throw new Error('This exchange does not expose public trade history.');
      const rows = await handle.exchange.fetchTrades(handle.reference.exchangeSymbol, since, size);
      const trades = normalizeTrades(rows, size).filter(trade => trade.time >= since && trade.time < end);
      return [...new Map(trades.map(trade => [trade.id, trade])).values()].sort((a, b) => a.time - b.time);
    } finally { handle.release(); }
  });
}
function candidateSymbols(market: MarketRef) {
  const swapSuffix = `:${market.settle ?? market.quote}`;
  return EXCHANGES.flatMap((provider) => [
    `${provider}:${market.base}/${market.quote}`,
    `${provider}:${market.base}/${market.quote}${swapSuffix}`,
  ]).filter((key) => key !== market.key);
}
export async function compareExchanges(
  key: string,
): Promise<ExchangeComparison[]> {
  const market = parseMarketKey(key);
  if (!market)
    throw new Error(
      "Select an exchange-qualified market to compare providers.",
    );
  if (market.provider === "oanda" || market.provider === "backtest") {
    const rows: ExchangeComparison[] = [];
    const pair = `${market.base}/${market.quote}`;
    const oandaQuote = await getOandaQuote(pair).catch(() => null);
    if (oandaQuote) {
      rows.push({
        symbol: `oanda:${pair}`,
        provider: providerName("oanda"),
        marketType: "spot",
        price: oandaQuote.price,
        bid: oandaQuote.bid,
        ask: oandaQuote.ask,
        volume: oandaQuote.volume,
        change: oandaQuote.change,
        time: Date.now(),
        difference: 0,
        normalized: 100,
        stale: false,
      });
    }
    if (pair === BACKTEST_SYMBOL) {
      const info = await backtestInfo().catch(() => null);
      const latest = info ? Object.values(info.tfs).flat().sort().at(-1) : undefined;
      if (latest) {
        const dayStart = Math.floor(Date.parse(latest + "T00:00:00Z") / 1000);
        const bars = await backtestCandles("60", dayStart, dayStart + 86399, ["OPEN", "HIGH", "LOW", "CLOSE", "VOLUME"], true).catch(() => []);
        const last = bars.at(-1);
        if (last) {
          const ref = rows[0]?.price ?? last.close;
          rows.push({
            symbol: `backtest:${pair}`,
            provider: providerName("backtest"),
            marketType: "spot",
            price: last.close,
            volume: bars.reduce((s, c) => s + c.volume, 0),
            change: bars[0]?.open ? (last.close / bars[0].open - 1) * 100 : 0,
            time: last.time * 1000,
            difference: ref ? (last.close / ref - 1) * 100 : 0,
            normalized: ref ? (last.close / ref) * 100 : 100,
            stale: true,
          });
        }
      }
    }
    return rows;
  }
  const keys = [key, ...candidateSymbols(market)];
  const quotes = await Promise.allSettled(
    keys.map(async (candidate) => {
      const handle = await resolveExchangeMarket(candidate);
      try {
        const ticker = await handle.exchange.fetchTicker(
            handle.reference.exchangeSymbol,
          ),
          quote = decodeExchangeQuote(candidate, ticker);
        return {
          symbol: candidate,
          provider: providerName(handle.reference.provider),
          marketType: handle.reference.type,
          price: quote.price,
          bid: quote.bid,
          ask: quote.ask,
          volume: quote.volume,
          change: quote.change,
          time: ticker.timestamp ?? Date.now(),
        };
      } finally {
        handle.release();
      }
    }),
  );
  const rows = quotes.flatMap((item) =>
    item.status === "fulfilled" ? [item.value] : [],
  );
  const reference = rows.find((row) => row.symbol === key)?.price;
  return rows.map((row) => ({
    ...row,
    ...(reference
      ? {
          difference: (row.price / reference - 1) * 100,
          normalized: (row.price / reference) * 100,
        }
      : {}),
    stale: Date.now() - row.time > 45000,
  }));
}
export async function getCryptoScreener(): Promise<ScreenerRow[]> {
  return cached("screener:liquid", 12000, async () => {
    const jobs = EXCHANGES.filter((provider) => provider !== "delta-india").map(
      async (provider) => {
        const handle = await acquireExchange(provider);
        try {
          const markets = Object.values(handle.exchange.markets ?? {})
            .filter(
              (market) =>
                !!market.symbol &&
                market.active !== false &&
                BASES.includes(market.base ?? "") &&
                ["USDT", "USD"].includes(market.quote ?? "") &&
                !!(market.spot || market.swap),
            )
            .slice(0, 12);
          const tickers = await Promise.allSettled(
            markets.map(async (market) => ({
              market,
              ticker: await handle.exchange.fetchTicker(market.symbol),
            })),
          );
          return tickers.flatMap((result) => {
            if (result.status !== "fulfilled") return [];
            const { market, ticker } = result.value;
            try {
              const quote = decodeExchangeQuote(
                `${provider}:${market.symbol}`,
                ticker,
              );
              const marketType: ScreenerRow["marketType"] = market.spot
                ? "spot"
                : market.swap
                  ? "swap"
                  : "future";
              return [
                {
                  ...quote,
                  provider: providerName(provider),
                  marketType,
                  base: market.base!,
                  quote: market.quote!,
                  ...(quote.bid && quote.ask
                    ? {
                        spread:
                          ((quote.ask - quote.bid) /
                            ((quote.ask + quote.bid) / 2)) *
                          100,
                      }
                    : {}),
                  updatedAt: ticker.timestamp ?? Date.now(),
                },
              ];
            } catch {
              return [];
            }
          });
        } finally {
          handle.release();
        }
      },
    );
    const rows = (await Promise.allSettled(jobs))
      .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 120) as ScreenerRow[];
    // Funding/OI are capability-dependent and expensive. Enrich only the most-liquid
    // perpetuals per refresh so the screener stays responsive and labels missing data honestly.
    const targets = rows
      .filter((row) => row.marketType === "swap")
      .slice(0, 18);
    await Promise.allSettled(
      targets.map(async (row) => {
        try {
          const handle = await resolveExchangeMarket(row.symbol);
          try {
            const [funding, interest] = await Promise.allSettled([
              handle.exchange.has.fetchFundingRate
                ? handle.exchange.fetchFundingRate(
                    handle.reference.exchangeSymbol,
                  )
                : Promise.resolve(null),
              handle.exchange.has.fetchOpenInterest
                ? handle.exchange.fetchOpenInterest(
                    handle.reference.exchangeSymbol,
                  )
                : Promise.resolve(null),
            ]);
            if (
              funding.status === "fulfilled" &&
              typeof funding.value?.fundingRate === "number"
            )
              row.fundingRate = funding.value.fundingRate * 100;
            if (
              interest.status === "fulfilled" &&
              typeof interest.value?.openInterestAmount === "number"
            )
              row.openInterest = interest.value.openInterestAmount;
          } finally {
            handle.release();
          }
        } catch {
          /* This row remains usable without derivative enrichment. */
        }
      }),
    );
    return rows;
  });
}
