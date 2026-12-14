"use client";
import {marketExpired} from "@/lib/markets";
import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Search,
  ArrowUpDown,
  Bell,
  Trash2,
  Plus,
  ChevronDown,
  ChevronUp,
  Repeat2,
  Grid2X2,
  SquarePen,
  Ellipsis,
  Maximize,
  BookOpen,
  Activity,
  Scale,
  X,
} from "lucide-react";
import { OANDA_PAIRS } from "@/lib/forex-pairs";
import {
  INSTRUMENTS,
  compact,
  formatCompactVolume,
  formatPrice,
  formatInstrumentPrice,
  formatPipSpread,
  formatSignedInstrumentDelta,
  formatTradingViewPriceParts,
  instrument,
  isForexMarketOpen,
  supportsLiveData,
} from "@/lib/instruments";
import { nextPriceTick } from "@/lib/price-ticks";
import type {
  AlertEvent,
  AlertRule,
  Candle,
  ExchangeComparison,
  FeedMode,
  MarketIntel,
  MarketObservation,
  Quote,
  ScreenerRow,
} from "@/lib/types";
import { RequestError, requestJson } from "@/lib/hooks";
import { IconButton, InstrumentIcon } from "./ui";
import { FullscreenIcon } from "./trading-icons";
import { WatchlistPrice } from "./watchlist-price";

export function Screener({
  quotes,
  selected,
  onSelect,
}: {
  quotes: Quote[];
  selected: string;
  onSelect: (symbol: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<{
    key: "symbol" | "price" | "change" | "volume";
    descending: boolean;
  }>({ key: "change", descending: true });
  const rows = quotes
    .filter(
      (q) =>
        supportsLiveData(q.symbol) &&
        `${q.symbol} ${instrument(q.symbol).name}`
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (filter === "all" ||
          (filter === "gainers" ? q.change > 0 : q.change < 0)),
    )
    .sort((a, b) => {
      const value =
        sort.key === "symbol"
          ? a.symbol.localeCompare(b.symbol)
          : a[sort.key] - b[sort.key];
      return sort.descending ? -value : value;
    });
  function sortBy(key: typeof sort.key) {
    setSort((s) => ({ key, descending: s.key === key ? !s.descending : true }));
  }
  return (
    <div className="screener">
      <div className="panel-toolbar">
        <div className="compact-search">
          <Search size={15} />
          <input
            aria-label="Filter screener"
            placeholder="Search crypto"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="Screener filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All pairs</option>
          <option value="gainers">Gainers</option>
          <option value="losers">Losers</option>
        </select>
        <span className="muted small">
          {rows.length} instruments · Crypto spot and derivatives
        </span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <button onClick={() => sortBy("symbol")}>
                  Symbol <ArrowUpDown size={12} />
                </button>
              </th>
              <th>
                <button onClick={() => sortBy("price")}>
                  Last <ArrowUpDown size={12} />
                </button>
              </th>
              <th>
                <button onClick={() => sortBy("change")}>
                  Change % <ArrowUpDown size={12} />
                </button>
              </th>
              <th>24h high</th>
              <th>24h low</th>
              <th>
                <button onClick={() => sortBy("volume")}>
                  Volume <ArrowUpDown size={12} />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr
                key={q.symbol}
                className={q.symbol === selected ? "selected-row" : ""}
              >
                <td>
                  <button
                    className="table-symbol"
                    onClick={() => onSelect(q.symbol)}
                  >
                    <span
                      className="coin-icon tiny"
                      style={{ background: instrument(q.symbol).color }}
                    >
                      {instrument(q.symbol).short[0]}
                    </span>
                    <strong>{q.symbol}</strong>
                    <small>{instrument(q.symbol).name}</small>
                  </button>
                </td>
                <td>{formatInstrumentPrice(q.symbol, q.price)}</td>
                <td className={q.change >= 0 ? "positive" : "negative"}>
                  {q.changeAvailable === false
                    ? "—"
                    : `${q.change >= 0 ? "+" : ""}${q.change.toFixed(2)}%`}
                </td>
                <td>
                  {q.rangeAvailable === false ? "—" : formatInstrumentPrice(q.symbol, q.high)}
                </td>
                <td>{q.rangeAvailable === false ? "—" : formatInstrumentPrice(q.symbol, q.low)}</td>
                <td>
                  {q.volumeAvailable === false ? "—" : compact(q.volume)}{" "}
                  {instrument(q.symbol).short}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty-state">No pairs match your filter.</div>
        )}
      </div>
    </div>
  );
}

const readable = (value: number | undefined, digits = 2) =>
  value === undefined || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString("en-US", { maximumFractionDigits: digits });
const freshness = (time: number) =>
  Math.max(0, Math.floor((Date.now() - time) / 1000)) + "s";

export function MarketIntelligence({
  symbol,
  onSelect,
}: {
  symbol: string;
  onSelect: (symbol: string) => void;
}) {
  const [tab, setTab] = useState<
    "depth" | "trades" | "derivatives" | "compare"
  >("depth");
  const [intel, setIntel] = useState<MarketIntel | null>(null);
  const [comparison, setComparison] = useState<ExchangeComparison[]>([]);
  const [observations, setObservations] = useState<MarketObservation[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const result = await requestJson<MarketIntel>(
          "/api/market-intel?kind=intel&symbol=" + encodeURIComponent(symbol),
        );
        if (!cancelled) {
          setIntel(result);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled)
          setError(
            cause instanceof Error
              ? cause.message
              : "Market intelligence unavailable.",
          );
      }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [symbol]);
  useEffect(() => {
    if (tab !== "compare") return;
    let cancelled = false;
    void requestJson<{ rows: ExchangeComparison[] }>(
      "/api/market-intel?kind=compare&symbol=" + encodeURIComponent(symbol),
    )
      .then((value) => {
        if (!cancelled) setComparison(value.rows);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, tab]);
  useEffect(() => {
    if (tab !== "derivatives") return;
    let cancelled = false;
    void requestJson<{ observations: MarketObservation[] }>(
      "/api/market-intel?kind=history&symbol=" + encodeURIComponent(symbol),
    )
      .then((value) => {
        if (!cancelled) setObservations(value.observations);
      })
      .catch(() => {
        if (!cancelled) setObservations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, tab, intel?.updatedAt]);
  const best = Math.max(
    ...[...(intel?.book?.bids ?? []), ...(intel?.book?.asks ?? [])].map(
      (row) => row.total,
    ),
    1,
  );
  const tabs = [
    { id: "depth", label: "Order book", icon: BookOpen },
    { id: "trades", label: "Trades", icon: Activity },
    { id: "derivatives", label: "Derivatives", icon: Scale },
    { id: "compare", label: "Compare", icon: ArrowUpDown },
  ] as const;
  return (
    <div className="intel-panel">
      <div className="intel-toolbar">
        <div>
          <strong>Live market data</strong>
          <span>
            {intel
              ? intel.provider +
                " · updated " +
                freshness(intel.updatedAt) +
                " ago"
              : "Connecting to selected exchange"}
          </span>
        </div>
        <div role="tablist" aria-label="Market intelligence">
          {tabs.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={14} />
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <div className="intel-empty" role="alert">
          {error}
        </div>
      )}
      {tab === "depth" && (
        <div className="depth-grid">
          {intel?.book ? (
            <>
              <div className="book-side">
                <div className="book-heading">
                  <strong>Bids</strong>
                  <span>Price</span>
                  <span>Amount</span>
                </div>
                {intel.book.bids.slice(0, 14).map((row) => (
                  <div className="book-row bid" key={row.price}>
                    <i style={{ width: (row.total / best) * 100 + "%" }} />
                    <strong>{formatInstrumentPrice(symbol, row.price)}</strong>
                    <span>{readable(row.amount, 6)}</span>
                  </div>
                ))}
              </div>
              <div className="book-side">
                <div className="book-heading">
                  <strong>Asks</strong>
                  <span>Price</span>
                  <span>Amount</span>
                </div>
                {intel.book.asks.slice(0, 14).map((row) => (
                  <div className="book-row ask" key={row.price}>
                    <i style={{ width: (row.total / best) * 100 + "%" }} />
                    <strong>{formatInstrumentPrice(symbol, row.price)}</strong>
                    <span>{readable(row.amount, 6)}</span>
                  </div>
                ))}
              </div>
              <div className="book-spread">
                Spread {formatInstrumentPrice(symbol, intel.book.spread ?? 0)} ·{" "}
                {readable(intel.book.percentage, 3)}%
              </div>
            </>
          ) : (
            <div className="intel-empty">
              {intel?.unavailable.book ?? "Loading order book…"}
            </div>
          )}
        </div>
      )}
      {tab === "depth" && intel?.book && (
        <div className="microstructure-summary">
          <Metric
            label="Bid depth (10)"
            value={readable(intel.book.bidDepth, 4)}
          />
          <Metric
            label="Ask depth (10)"
            value={readable(intel.book.askDepth, 4)}
          />
          <Metric
            label="Depth imbalance"
            value={(intel.book.imbalance ?? 0).toFixed(1) + "%"}
          />
        </div>
      )}
      {tab === "trades" && (
        <div className="trade-tape">
          {intel?.trades.length ? (
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Price</th>
                  <th>Amount</th>
                  <th>Side</th>
                </tr>
              </thead>
              <tbody>
                {intel.trades.map((trade) => (
                  <tr
                    className={
                      intel.flow?.largeTrades.some(
                        (large) => large.id === trade.id,
                      )
                        ? "large-trade"
                        : ""
                    }
                    key={trade.id}
                  >
                    <td>{new Date(trade.time).toLocaleTimeString()}</td>
                    <td
                      className={
                        trade.side === "buy"
                          ? "positive"
                          : trade.side === "sell"
                            ? "negative"
                            : ""
                      }
                    >
                      {formatInstrumentPrice(symbol, trade.price)}
                    </td>
                    <td>{readable(trade.amount, 6)}</td>
                    <td>
                      {trade.side ?? "reported"}
                      {intel.flow?.largeTrades.some(
                        (large) => large.id === trade.id,
                      )
                        ? " · large"
                        : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="intel-empty">
              {intel?.unavailable.trades ?? "Loading recent trades…"}
            </div>
          )}
        </div>
      )}
      {tab === "trades" && intel?.flow && (
        <div className="microstructure-summary">
          <Metric label="Buy flow" value={readable(intel.flow.buyAmount, 4)} />
          <Metric
            label="Sell flow"
            value={readable(intel.flow.sellAmount, 4)}
          />
          <Metric
            label="Flow imbalance"
            value={intel.flow.imbalance.toFixed(1) + "%"}
          />
        </div>
      )}
      {tab === "trades" && (
        <div className="liquidation-strip">
          <strong>Liquidations</strong>
          {intel?.liquidations.length ? (
            <span>
              {intel.liquidations.length} latest public events ·{" "}
              {intel.liquidations
                .slice(0, 3)
                .map(
                  (row) =>
                    `${row.side ?? "reported"} ${row.amount === undefined ? "" : readable(row.amount, 4)}`,
                )
                .join(" · ")}
            </span>
          ) : (
            <span>
              {intel?.unavailable.liquidations ??
                "No public liquidation events returned."}
            </span>
          )}
        </div>
      )}
      {tab === "derivatives" && (
        <div className="derivatives-grid">
          {intel?.derivatives && Object.keys(intel.derivatives).length ? (
            <>
              <Metric
                label="Funding rate"
                value={
                  intel.derivatives.fundingRate === undefined
                    ? "—"
                    : (intel.derivatives.fundingRate * 100).toFixed(4) + "%"
                }
              />
              <Metric
                label="Next funding"
                value={
                  intel.derivatives.nextFundingTime
                    ? new Date(
                        intel.derivatives.nextFundingTime,
                      ).toLocaleString()
                    : "—"
                }
              />
              <Metric
                label="Mark price"
                value={
                  intel.derivatives.markPrice
                    ? formatInstrumentPrice(symbol, intel.derivatives.markPrice)
                    : "—"
                }
              />
              <Metric
                label="Index price"
                value={
                  intel.derivatives.indexPrice
                    ? formatInstrumentPrice(symbol, intel.derivatives.indexPrice)
                    : "—"
                }
              />
              <Metric
                label="Open interest"
                value={readable(intel.derivatives.openInterest, 4)}
              />
              <Metric
                label="Open interest value"
                value={
                  intel.derivatives.openInterestValue
                    ? formatPrice(intel.derivatives.openInterestValue)
                    : "—"
                }
              />
              <Metric
                label="Long / short ratio"
                value={readable(intel.derivatives.longShortRatio, 4)}
              />
              <Metric
                label="Contract size"
                value={readable(intel.derivatives.contractSize, 6)}
              />
              <Metric
                label="Settlement"
                value={intel.derivatives.settle ?? "—"}
              />
            </>
          ) : (
            <div className="intel-empty">
              {intel?.unavailable.derivatives ??
                "Derivative metrics apply to perpetual and futures markets only."}
            </div>
          )}
        </div>
      )}
      {tab === "derivatives" && intel?.derivatives?.nextFundingTime && (
        <div className="funding-calendar">
          <strong>Funding calendar</strong>
          <span>
            {[0, 1, 2]
              .map((offset) =>
                new Date(
                  intel.derivatives!.nextFundingTime! +
                    offset *
                      (intel.derivatives!.fundingIntervalHours ?? 8) *
                      3_600_000,
                ).toLocaleString(),
              )
              .join(" · ")}
          </span>
        </div>
      )}
      {tab === "derivatives" && observations.length > 1 && (
        <div className="derivative-history">
          <strong>Archived funding and open interest</strong>
          <div className="derivative-sparklines">
            <HistoryLine
              points={observations}
              field="fundingRate"
              label="Funding rate"
              scale={100}
              suffix="%"
            />
            <HistoryLine
              points={observations}
              field="openInterest"
              label="Open interest"
            />
          </div>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Funding</th>
                <th>Open interest</th>
              </tr>
            </thead>
            <tbody>
              {observations
                .slice(-8)
                .reverse()
                .map((point) => (
                  <tr key={point.time}>
                    <td>{new Date(point.time).toLocaleTimeString()}</td>
                    <td
                      className={
                        (point.fundingRate ?? 0) >= 0 ? "positive" : "negative"
                      }
                    >
                      {point.fundingRate === undefined
                        ? "—"
                        : (point.fundingRate * 100).toFixed(4) + "%"}
                    </td>
                    <td>{readable(point.openInterest, 4)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {tab === "compare" && (
        <div className="comparison-table">
          {comparison.length > 1 ? (
            <>
              <div className="routing-summary">
                <Metric
                  label="Best bid"
                  value={
                    comparison
                      .filter((row) => row.bid)
                      .sort((a, b) => (b.bid ?? 0) - (a.bid ?? 0))[0]
                      ? `${comparison.filter((row) => row.bid).sort((a, b) => (b.bid ?? 0) - (a.bid ?? 0))[0].provider} · ${formatInstrumentPrice(symbol, comparison.filter((row) => row.bid).sort((a, b) => (b.bid ?? 0) - (a.bid ?? 0))[0].bid ?? 0)}`
                      : "—"
                  }
                />
                <Metric
                  label="Best ask"
                  value={
                    comparison
                      .filter((row) => row.ask)
                      .sort(
                        (a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity),
                      )[0]
                      ? `${comparison.filter((row) => row.ask).sort((a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity))[0].provider} · ${formatInstrumentPrice(symbol, comparison.filter((row) => row.ask).sort((a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity))[0].ask ?? 0)}`
                      : "—"
                  }
                />
                <Metric
                  label="Price range"
                  value={(() => {
                    const prices = comparison.map((row) => row.price);
                    return `${((Math.max(...prices) / Math.min(...prices) - 1) * 100).toFixed(3)}%`;
                  })()}
                />
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Market</th>
                    <th>Last</th>
                    <th>Spread</th>
                    <th>24h volume</th>
                    <th>Difference</th>
                    <th>Normalized</th>
                    <th>Freshness</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.symbol}>
                      <td>
                        <button
                          className="table-symbol"
                          onClick={() => onSelect(row.symbol)}
                        >
                          <strong>{row.provider}</strong>
                          <small>{row.symbol}</small>
                        </button>
                      </td>
                      <td>
                        {row.marketType === "swap"
                          ? "Perpetual"
                          : row.marketType === "future"
                            ? "Future"
                            : "Spot"}
                      </td>
                      <td>{formatInstrumentPrice(row.symbol, row.price)}</td>
                      <td>
                        {row.bid && row.ask
                          ? readable(
                              ((row.ask - row.bid) /
                                ((row.ask + row.bid) / 2)) *
                                100,
                              3,
                            ) + "%"
                          : "—"}
                      </td>
                      <td>{row.volume ? compact(row.volume) : "—"}</td>
                      <td
                        className={
                          (row.difference ?? 0) > 0
                            ? "positive"
                            : (row.difference ?? 0) < 0
                              ? "negative"
                              : ""
                        }
                      >
                        {row.difference === undefined
                          ? "—"
                          : (row.difference >= 0 ? "+" : "") +
                            row.difference.toFixed(3) +
                            "%"}
                      </td>
                      <td>
                        {row.normalized === undefined
                          ? "—"
                          : row.normalized.toFixed(3) + " idx"}
                      </td>
                      <td>{row.stale ? "Stale" : freshness(row.time)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <div className="intel-empty">
              No exact base, quote, and contract match is available from another
              configured provider.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="derivative-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
function HistoryLine({
  points,
  field,
  label,
  scale = 1,
  suffix = "",
}: {
  points: MarketObservation[];
  field: "fundingRate" | "openInterest";
  label: string;
  scale?: number;
  suffix?: string;
}) {
  const values = points
    .map((point) => point[field])
    .filter((value): value is number => typeof value === "number")
    .slice(-80)
    .map((value) => value * scale);
  if (values.length < 2) return null;
  const min = Math.min(...values),
    max = Math.max(...values),
    range = max - min || 1,
    path = values
      .map(
        (value, index) =>
          `${index ? "L" : "M"}${(index / (values.length - 1)) * 100},${36 - ((value - min) / range) * 32}`,
      )
      .join(" ");
  return (
    <div className="history-line">
      <span>{label}</span>
      <strong>
        {values.at(-1)?.toLocaleString("en-US", { maximumFractionDigits: 4 })}
        {suffix}
      </strong>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        aria-label={`${label} history`}
        role="img"
      >
        <path d={path} />
      </svg>
    </div>
  );
}

export function LiveScreener({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (symbol: string) => void;
}) {
  const [rows, setRows] = useState<ScreenerRow[]>([]),
    [query, setQuery] = useState(""),
    [type, setType] = useState("all"),
    [provider, setProvider] = useState("all"),
    [quote, setQuote] = useState("all"),
    [minVolume, setMinVolume] = useState("0"),
    [maxSpread, setMaxSpread] = useState(""),
    [minVolatility, setMinVolatility] = useState(""),
    [minFunding, setMinFunding] = useState(""),
    [minOpenInterest, setMinOpenInterest] = useState(""),
    [saved, setSaved] = useState<
      {
        name: string;
        type: string;
        provider: string;
        quote: string;
        minVolume: string;
        maxSpread: string;
        minVolatility: string;
        minFunding: string;
        minOpenInterest: string;
      }[]
    >([]),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    try {
      const value = JSON.parse(
        localStorage.getItem("firstchartview-screener-screens-v1") ?? "[]",
      );
      if (Array.isArray(value)) setSaved(value.slice(0, 20));
    } catch {
      /* Storage is optional. */
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      requestJson<{ rows: ScreenerRow[] }>("/api/market-intel?kind=screener")
        .then((value) => {
          if (!cancelled) {
            setRows(value.rows);
            setError(null);
          }
        })
        .catch((cause) => {
          if (!cancelled) setError(cause.message);
        });
    void load();
    const timer = window.setInterval(load, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  const providers = [...new Set(rows.map((row) => row.provider))].sort(),
    quotes = [...new Set(rows.map((row) => row.quote))].sort();
  const filtered = rows.filter((row) => {
    const volatility = row.price ? ((row.high - row.low) / row.price) * 100 : 0;
    return (
      (type === "all" || row.marketType === type) &&
      (provider === "all" || row.provider === provider) &&
      (quote === "all" || row.quote === quote) &&
      row.volume >= Number(minVolume) &&
      (!maxSpread || (row.spread ?? Infinity) <= Number(maxSpread)) &&
      (!minVolatility || volatility >= Number(minVolatility)) &&
      (!minFunding ||
        Math.abs(row.fundingRate ?? -Infinity) >= Number(minFunding)) &&
      (!minOpenInterest ||
        (row.openInterest ?? -Infinity) >= Number(minOpenInterest)) &&
      (row.base + " " + row.quote + " " + row.provider)
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  });
  const save = () => {
    const name = window.prompt("Saved screen name");
    if (!name?.trim()) return;
    const next = [
      {
        name: name.trim().slice(0, 50),
        type,
        provider,
        quote,
        minVolume,
        maxSpread,
        minVolatility,
        minFunding,
        minOpenInterest,
      },
      ...saved.filter((screen) => screen.name !== name.trim()),
    ].slice(0, 20);
    setSaved(next);
    try {
      localStorage.setItem(
        "firstchartview-screener-screens-v1",
        JSON.stringify(next),
      );
    } catch {
      /* Storage is optional. */
    }
  };
  return (
    <div className="screener live-screener">
      <div className="panel-toolbar">
        <div className="compact-search">
          <Search size={15} />
          <input
            aria-label="Filter live screener"
            placeholder="Search liquid crypto"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <select
          aria-label="Live screener exchange"
          value={provider}
          onChange={(event) => setProvider(event.target.value)}
        >
          <option value="all">All exchanges</option>
          {providers.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          aria-label="Live screener market type"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          <option value="all">All markets</option>
          <option value="spot">Spot</option>
          <option value="swap">Perpetuals</option>
        </select>
        <select
          aria-label="Live screener quote currency"
          value={quote}
          onChange={(event) => setQuote(event.target.value)}
        >
          <option value="all">All quotes</option>
          {quotes.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <input
          aria-label="Minimum 24 hour volume"
          type="number"
          min="0"
          placeholder="Min volume"
          value={minVolume}
          onChange={(event) => setMinVolume(event.target.value)}
        />
        <input
          aria-label="Maximum spread percent"
          type="number"
          min="0"
          step="0.001"
          placeholder="Max spread %"
          value={maxSpread}
          onChange={(event) => setMaxSpread(event.target.value)}
        />
        <input
          aria-label="Minimum volatility percent"
          type="number"
          min="0"
          step="0.01"
          placeholder="Min volatility %"
          value={minVolatility}
          onChange={(event) => setMinVolatility(event.target.value)}
        />
        <input
          aria-label="Minimum absolute funding rate percent"
          type="number"
          min="0"
          step="0.0001"
          placeholder="Min funding %"
          value={minFunding}
          onChange={(event) => setMinFunding(event.target.value)}
        />
        <input
          aria-label="Minimum open interest"
          type="number"
          min="0"
          placeholder="Min open interest"
          value={minOpenInterest}
          onChange={(event) => setMinOpenInterest(event.target.value)}
        />
        <button className="text-button" onClick={save}>
          Save screen
        </button>
        <select
          aria-label="Saved screener screens"
          defaultValue=""
          onChange={(event) => {
            const screen = saved.find(
              (value) => value.name === event.target.value,
            );
            if (!screen) return;
            setType(screen.type);
            setProvider(screen.provider);
            setQuote(screen.quote);
            setMinVolume(screen.minVolume);
            setMaxSpread(screen.maxSpread);
            setMinVolatility(screen.minVolatility);
            setMinFunding(screen.minFunding ?? "");
            setMinOpenInterest(screen.minOpenInterest ?? "");
            event.currentTarget.value = "";
          }}
        >
          <option value="">Saved screens</option>
          {saved.map((screen) => (
            <option key={screen.name}>{screen.name}</option>
          ))}
        </select>
        <span className="muted small">
          {filtered.length} live provider markets
        </span>
      </div>
      {error ? (
        <div className="empty-state">{error}</div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Market</th>
                <th>Provider</th>
                <th>Last</th>
                <th>24h %</th>
                <th>Volume</th>
                <th>Volatility</th>
                <th>Spread</th>
                <th>Funding</th>
                <th>Open interest</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr
                  className={row.symbol === selected ? "selected-row" : ""}
                  key={row.symbol}
                >
                  <td>
                    <button
                      className="table-symbol"
                      onClick={() => onSelect(row.symbol)}
                    >
                      <strong>
                        {row.base}/{row.quote}
                      </strong>
                      <small>{row.marketType}</small>
                    </button>
                  </td>
                  <td>{row.provider}</td>
                  <td>{formatInstrumentPrice(row.symbol, row.price)}</td>
                  <td className={row.change >= 0 ? "positive" : "negative"}>
                    {row.change.toFixed(2)}%
                  </td>
                  <td>{compact(row.volume)}</td>
                  <td>
                    {(row.price
                      ? ((row.high - row.low) / row.price) * 100
                      : 0
                    ).toFixed(2)}
                    %
                  </td>
                  <td>
                    {row.spread === undefined
                      ? "—"
                      : readable(row.spread, 3) + "%"}
                  </td>
                  <td>
                    {row.fundingRate === undefined
                      ? "—"
                      : readable(row.fundingRate, 4) + "%"}
                  </td>
                  <td>{readable(row.openInterest, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
type ExchangeConnection = {
  id: string;
  provider: string;
  label: string;
  sandbox: boolean;
};
type OrderPreview = {
  provider: string;
  sandbox: boolean;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop";
  amount: number;
  price?: number;
  estimatedNotional?: number;
  executionEnabled: boolean;
};
export function ExchangeTrading({
  symbol,
  quote,
  notify,
  onClose,
  orderSide = "buy",
  initialOrder,
}: {
  symbol: string;
  quote?: Quote;
  notify: (message: string) => void;
  onClose?: () => void;
  orderSide?: "buy" | "sell";
  initialOrder?: import('@/lib/chart-context').ChartOrderDraft;
}) {
  const [connections, setConnections] = useState<ExchangeConnection[]>([]),
    [credentialId, setCredentialId] = useState("");
  const [account, setAccount] = useState<{
    balance: unknown;
    positions: unknown[];
    openOrders: {
      id?: string;
      symbol?: string;
      side?: string;
      amount?: number;
      price?: number;
      status?: string;
    }[];
    fills: unknown[];
    sandbox: boolean;
    unavailable: string[];
  } | null>(null);
  const [side, setSide] = useState<"buy" | "sell">("buy"),
    [type, setType] = useState<"market" | "limit" | "stop">(initialOrder?.type ?? "market"),
    [amount, setAmount] = useState(initialOrder ? String(initialOrder.amount) : ""),
    [price, setPrice] = useState(initialOrder?.price === undefined ? "" : String(initialOrder.price));
  const [ticketView, setTicketView] = useState<"order" | "dom">("order"),
    [sizePercent, setSizePercent] = useState(0),
    [takeProfit, setTakeProfit] = useState(false),
    [stopLoss, setStopLoss] = useState(false);
  const [exitsOpen, setExitsOpen] = useState(true),
    [ticketMenu, setTicketMenu] = useState(false),
    [showAccount, setShowAccount] = useState(false),
    [quoteAmount, setQuoteAmount] = useState(false),
    [sizeMode, setSizeMode] = useState("balance"),
    [profitUnit, setProfitUnit] = useState<"price" | "percent">("price"),
    [lossUnit, setLossUnit] = useState<"price" | "percent">("price"),
    [takeProfitPrice, setTakeProfitPrice] = useState(""),
    [stopLossPrice, setStopLossPrice] = useState("");
  const [preview, setPreview] = useState<OrderPreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  useEffect(() => { setSide(orderSide); setPreview(null); }, [orderSide]);
  useEffect(() => { if (initialOrder) { setSide(initialOrder.side); setType(initialOrder.type); setAmount(String(initialOrder.amount)); setPrice(initialOrder.price === undefined ? '' : String(initialOrder.price)); setPreview(null); setError(null); } }, [initialOrder?.id]);
  const selectedInstrument = instrument(symbol);
  const exchangeKey =
    selectedInstrument.market?.key ??
    (selectedInstrument.deltaSymbol
      ? `delta-india:${selectedInstrument.short}/USD:USD`
      : null);
  const qualified = !!exchangeKey;
  const quoteCurrency = selectedInstrument.quoteCurrency ?? "USD";
  const entryPrice = type === "market"
    ? (side === "buy" ? quote?.ask : quote?.bid) ?? quote?.price
    : Number(price) || quote?.price;
  const tradeValue = entryPrice && amount ? Number(amount) * entryPrice : undefined;
  const balances = account?.balance as { free?: Record<string, number> } | undefined;
  const availableMargin = balances?.free?.[selectedInstrument.market?.settle ?? quoteCurrency];
  const displayPrice = (value?: number) => value && Number.isFinite(value)
    ? formatInstrumentPrice(symbol, value) : "—";
  const refresh = () =>
    requestJson<{ connections: ExchangeConnection[] }>("/api/exchange-accounts")
      .then((value) => {
        setConnections(value.connections);
        setCredentialId((current) =>
          current &&
          value.connections.some((connection) => connection.id === current)
            ? current
            : (value.connections[0]?.id ?? ""),
        );
      })
      .catch((cause) => {
        // A ticket is useful as a market-order workspace before the visitor
        // connects an exchange. Do not turn that normal guest state into a
        // red API error.
        if (!(cause instanceof RequestError && cause.status === 401))
          setError(cause instanceof Error ? cause.message : "Could not load connections.");
      });
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    if (!credentialId) {
      setAccount(null);
      return;
    }
    void requestJson<{ account: typeof account }>(
      "/api/exchange-accounts?id=" + encodeURIComponent(credentialId),
    )
      .then((value) => {
        setAccount(value.account);
        setError(null);
      })
      .catch((cause) => setError(cause.message));
  }, [credentialId]);
  useEffect(() => {
    if (type === "market" && quote?.price) setPrice(String(quote.price));
  }, [type, quote?.price]);
  async function requestPreview() {
    if (!credentialId || !qualified) {
      setError("Connect an exchange from Your account to preview this order.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const value = await requestJson<{ preview: OrderPreview }>(
        "/api/exchange-accounts",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "preview",
            credentialId,
            symbol: exchangeKey,
            side,
            type,
            amount: Number(amount),
            ...(type === "market" ? {} : { price: Number(price) }),
          }),
        },
      );
      setPreview(value.preview);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not preview order.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (
      !preview ||
      !window.confirm(
        `Submit ${preview.side} ${preview.amount} ${preview.symbol} to ${preview.provider}?`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await requestJson("/api/exchange-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit",
          confirm: true,
          credentialId,
          symbol: exchangeKey,
          side,
          type,
          amount: Number(amount),
          ...(type === "market" ? {} : { price: Number(price) }),
        }),
      });
      notify("Order submitted. Refreshing exchange account…");
      setPreview(null);
      const value = await requestJson<{ account: typeof account }>(
        "/api/exchange-accounts?id=" + encodeURIComponent(credentialId),
      );
      setAccount(value.account);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Order submission failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function cancelOrder(order: { id?: string; symbol?: string }) {
    if (
      !order.id ||
      !credentialId ||
      !window.confirm(`Cancel order ${order.id}?`)
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await requestJson("/api/exchange-accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          credentialId,
          orderId: order.id,
          symbol: order.symbol,
        }),
      });
      notify(`Cancelled ${order.id}. Refreshing exchange account…`);
      const value = await requestJson<{ account: typeof account }>(
        "/api/exchange-accounts?id=" + encodeURIComponent(credentialId),
      );
      setAccount(value.account);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Order cancellation failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`exchange-trading ${showAccount ? "show-account" : ""}`}>
      <div className="paper-summary">
        <span>
          <small>Connected exchange execution</small>
          <strong>
            {connections.find((connection) => connection.id === credentialId)
              ?.label ?? "No connection"}
          </strong>
        </span>
        <span>
          <small>Environment</small>
          <strong>{account?.sandbox ? "Sandbox" : "Production"}</strong>
        </span>
        <button
          className="text-button"
          onClick={() => {
            void refresh();
            if (credentialId)
              void requestJson(
                "/api/exchange-accounts?id=" + encodeURIComponent(credentialId),
              )
                .then((value: { account: typeof account }) =>
                  setAccount(value.account),
                )
                .catch((cause) => setError(cause.message));
          }}
        >
          Refresh
        </button>
      </div>
      {!qualified ? (
        <div className="empty-state">
          <strong>Select an exchange-qualified crypto market</strong>
          <span>
            Live execution uses the provider symbol, such as Binance BTC/USDT,
            selected from the symbol search.
          </span>
        </div>
      ) : (
        <div className="exchange-trading-grid">
          <form
            className="exchange-order-ticket"
            onSubmit={(event) => {
              event.preventDefault();
              void requestPreview();
            }}
          >
            <div className="ticket-title">
              <InstrumentIcon symbol={symbol} tiny />
              <strong title={symbol}>{selectedInstrument.display ?? symbol}</strong>
              <div className="ticket-header-actions">
                <button type="button" aria-label="Show account details" aria-expanded={showAccount}
                  onClick={() => setShowAccount(value => !value)}><Grid2X2 size={19}/><Plus size={9} className="ticket-grid-plus"/></button>
                <button type="button" aria-label="Order ticket options" aria-expanded={ticketMenu}
                  onClick={() => setTicketMenu(value => !value)}><Ellipsis size={23}/></button>
              {onClose && (
                <button
                  className="ticket-close"
                  type="button"
                  aria-label="Close trade ticket"
                  onClick={onClose}
                >
                  <X size={23} strokeWidth={1.75} />
                </button>
              )}
              </div>
              {ticketMenu && <div className="ticket-options">
                <button type="button" onClick={() => { void refresh(); setTicketMenu(false); }}>Refresh connections</button>
                <button type="button" onClick={() => { setShowAccount(value => !value); setTicketMenu(false); }}>Account details</button>
              </div>}
            </div>
            {!connections.length && (
              <p className="ticket-connection-note">
                Preview layout. Add an encrypted exchange connection from Your
                account to validate or submit orders.
              </p>
            )}
            <div
              className="ticket-switch"
              role="tablist"
              aria-label="Trading ticket view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ticketView === "order"}
                onClick={() => setTicketView("order")}
              >
                Order
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ticketView === "dom"}
                onClick={() => setTicketView("dom")}
              >
                DOM
              </button>
            </div>
            {ticketView === "dom" ? (
              <div className="ticket-dom-empty">
                Depth-of-market order entry uses the live order-book panel.
                Select a bid or ask level there to set a limit price.
              </div>
            ) : (
              <>
                <div className="ticket-quote-rail">
                  <button
                    type="button"
                    className={side === "sell" ? "active sell" : "sell"}
                    aria-pressed={side === "sell"}
                    onClick={() => {
                      setSide("sell");
                      setPreview(null);
                    }}
                  >
                    <span>Sell</span>
                    <strong>
                      {displayPrice(quote?.bid ?? quote?.price)}
                    </strong>
                  </button>
                  <span>
                    {quote?.bid && quote?.ask
                      ? readable(quote.ask - quote.bid, 6)
                      : "—"}
                  </span>
                  <button
                    type="button"
                    className={side === "buy" ? "active buy" : "buy"}
                    aria-pressed={side === "buy"}
                    onClick={() => {
                      setSide("buy");
                      setPreview(null);
                    }}
                  >
                    <span>Buy</span>
                    <strong>
                      {displayPrice(quote?.ask ?? quote?.price)}
                    </strong>
                  </button>
                </div>
                <div
                  className="ticket-order-tabs"
                  role="tablist"
                  aria-label="Order type"
                >
                  {(["market", "limit", "stop"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={type === value}
                      onClick={() => {
                        setType(value);
                        setPreview(null);
                      }}
                    >
                      {value[0].toUpperCase() + value.slice(1)}
                    </button>
                  ))}
                </div>
                {connections.length > 0 && (
                  <label className="ticket-connection">
                    Account
                    <select
                      value={credentialId}
                      onChange={(event) => {
                        setCredentialId(event.target.value);
                        setPreview(null);
                      }}
                    >
                      {connections.map((connection) => (
                        <option value={connection.id} key={connection.id}>
                          {connection.label} · {connection.provider}
                          {connection.sandbox ? " (sandbox)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {type !== "market" && (
                  <label className="ticket-price">
                    {type === "stop" ? "Stop price" : "Limit price"}
                    <input
                      required
                      type="number"
                      min="0.00000001"
                      step="any"
                      value={price}
                      onChange={(event) => {
                        setPrice(event.target.value);
                        setPreview(null);
                      }}
                    />
                  </label>
                )}
                <div className="ticket-size">
                  <div className="ticket-size-label">
                    <select aria-label="Order sizing mode" value={sizeMode} onChange={event => { setSizeMode(event.target.value); setQuoteAmount(event.target.value === "quote"); }}>
                      <option value="balance">% balance</option>
                      <option value="amount">Amount ({selectedInstrument.short})</option>
                      <option value="quote">Value ({quoteCurrency})</option>
                    </select><ChevronDown size={15} aria-hidden="true"/>
                  </div>
                  <div className="ticket-input-row">
                  <input
                    id="ticket-amount"
                    aria-label={quoteAmount ? `Order value in ${quoteCurrency}` : "Order amount"}
                    required
                    type="number"
                    min="0.00000001"
                    step="any"
                    placeholder="0"
                    value={quoteAmount ? tradeValue ?? "" : amount}
                    onChange={(event) => {
                      setAmount(quoteAmount && entryPrice ? String(Number(event.target.value) / entryPrice) : event.target.value);
                      setSizePercent(0);
                      setPreview(null);
                    }}
                  />
                  <button className="ticket-unit-swap" type="button" aria-label="Switch amount and quote value"
                    disabled={!entryPrice} onClick={() => { setQuoteAmount(value => !value); setSizeMode(quoteAmount ? "amount" : "quote"); }}><Repeat2 size={19}/></button>
                  <button className="ticket-amount-value" type="button" aria-label="Switch amount unit"
                    disabled={!entryPrice} onClick={() => { setQuoteAmount(value => !value); setSizeMode(quoteAmount ? "amount" : "quote"); }}>
                    {quoteAmount ? `${amount || "0"} ${selectedInstrument.short}` : `${tradeValue === undefined ? "—" : formatPrice(tradeValue)} ${quoteCurrency}`}
                    <ChevronDown size={15} aria-hidden="true"/>
                  </button>
                  </div>
                </div>
                <div className="ticket-size-slider">
                  <div className="ticket-slider-track">
                  <div className="ticket-slider-stops" aria-hidden="true">{[0,25,50,75,100].map(value => <i key={value}/>)}</div>
                  <input
                    aria-label="Order size percentage"
                    title={availableMargin === undefined ? "Connect an account to size by balance" : "Percentage of available balance"}
                    type="range"
                    min="0"
                    max="100"
                    step="25"
                    value={sizePercent}
                    disabled={availableMargin === undefined || !entryPrice}
                    onChange={(event) => {
                      const percentage = Number(event.target.value);
                      setSizePercent(percentage);
                      if (availableMargin !== undefined && entryPrice)
                        setAmount(String(availableMargin * percentage / 100 / entryPrice));
                      setPreview(null);
                    }}
                  />
                  </div>
                  <output>{sizePercent}%</output>
                </div>
                <div className="ticket-margin-summary">
                  <span>
                    Trade value{" "}
                    <strong>
                      {tradeValue === undefined ? "—" : formatPrice(tradeValue)} <small>{quoteCurrency}</small>
                    </strong>
                  </span>
                  <span>
                    Available margin <strong>{availableMargin === undefined ? "—" : formatPrice(availableMargin)} <small>{quoteCurrency}</small></strong>
                  </span>
                  <span>
                    Max position size <strong>—</strong>
                  </span>
                </div>
                <div className="ticket-exits">
                  <button className="ticket-exits-heading" type="button" aria-expanded={exitsOpen} aria-controls="ticket-exit-fields"
                    onClick={() => setExitsOpen(value => !value)}>Exits {exitsOpen ? <ChevronUp size={19}/> : <ChevronDown size={19}/>}</button>
                  {exitsOpen && <div id="ticket-exit-fields" className="ticket-exit-fields">
                    {(["profit", "loss"] as const).map(kind => {
                      const enabled = kind === "profit" ? takeProfit : stopLoss;
                      const label = kind === "profit" ? "Take profit" : "Stop loss";
                      const value = kind === "profit" ? takeProfitPrice : stopLossPrice;
                      const setValue = kind === "profit" ? setTakeProfitPrice : setStopLossPrice;
                      const unit = kind === "profit" ? profitUnit : lossUnit;
                      const setUnit = kind === "profit" ? setProfitUnit : setLossUnit;
                      const distance = value && entryPrice ? (Number(value) / entryPrice - 1) * 100 : undefined;
                      return <div className="ticket-exit" key={kind}>
                        <div className="ticket-exit-label">
                          <label htmlFor={`ticket-${kind}-price`}>{label} price <ChevronDown size={15} aria-hidden="true"/></label>
                          <button type="button" className="ticket-toggle" role="switch" aria-label={`Enable ${label.toLowerCase()}`} aria-checked={enabled}
                            onClick={() => (kind === "profit" ? setTakeProfit : setStopLoss)(!enabled)}><span/></button>
                        </div>
                        <div className={`ticket-input-row ticket-exit-input ${!enabled ? "is-disabled" : ""}`}>
                          <input id={`ticket-${kind}-price`} aria-label={`${label} ${unit === "price" ? "price" : "percentage"}`} type="number" step="any" disabled={!enabled}
                            value={unit === "percent" ? distance === undefined ? "" : Number(distance.toFixed(4)) : value}
                            placeholder={unit === "percent" ? "0" : entryPrice ? String(Number((entryPrice * (1 + (side === "buy" ? 1 : -1) * (kind === "profit" ? .01 : -.005))).toFixed(selectedInstrument.precision ?? 4))) : "—"}
                            onChange={event => setValue(event.target.value && unit === "percent" && entryPrice ? String(entryPrice * (1 + Number(event.target.value) / 100)) : event.target.value)}/>
                          <button type="button" className="ticket-unit-swap" aria-label={`Switch ${label.toLowerCase()} unit`} disabled={!enabled || !entryPrice}
                            onClick={() => setUnit(unit === "price" ? "percent" : "price")}><Repeat2 size={18}/></button>
                          <span className="ticket-exit-distance">{unit === "price" ? distance === undefined ? (side === "buy" ? 1 : -1) * (kind === "profit" ? 1 : -.5) : distance.toFixed(2) : value ? displayPrice(Number(value)) : "—"}
                            <select aria-label={`${label} units`} disabled={!enabled || !entryPrice} value={unit}
                              onChange={event => setUnit(event.target.value as "price" | "percent")}>
                              <option value="price">%</option><option value="percent">Price</option>
                            </select><ChevronDown size={15} aria-hidden="true"/>
                          </span>
                        </div>
                      </div>;
                    })}
                    {(takeProfit || stopLoss) && <small>Exit prices are for planning. Linked exit orders are not submitted with this entry.</small>}
                  </div>}
                </div>
                <div className="ticket-action-footer">
                <button
                  className={
                    side === "buy"
                      ? "buy-button ticket-submit"
                      : "sell-button ticket-submit"
                  }
                  disabled={busy}
                  type="submit"
                >
                  <strong>{busy ? "Checking…" : side === "buy" ? "Buy" : "Sell"}</strong>
                  <span>{amount || "0"} {selectedInstrument.display ?? symbol} {type.toUpperCase()}</span>
                </button>
                </div>
              </>
            )}
            {preview && (
              <div className="order-preview">
                <strong>Validated preview</strong>
                <span>
                  {preview.side.toUpperCase()} {preview.amount} {preview.symbol}
                </span>
                <span>
                  {preview.price
                    ? `${formatInstrumentPrice(symbol, preview.price)} · est. ${formatPrice(preview.estimatedNotional ?? 0)}`
                    : "Market order · quote at execution"}
                </span>
                {preview.executionEnabled ? (
                  <button
                    className={
                      preview.side === "buy" ? "buy-button" : "sell-button"
                    }
                    disabled={busy}
                    type="button"
                    onClick={() => void submit()}
                  >
                    Submit to exchange
                  </button>
                ) : (
                  <small>
                    Order submission is disabled by server policy.
                    Sandbox/read-only account access remains available.
                  </small>
                )}
              </div>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </form>
          <div className="exchange-account-data">
            <h4>Account snapshot</h4>
            {account?.unavailable?.length ? (
              <p className="muted small">{account.unavailable.join(" · ")}</p>
            ) : null}
            <dl>
              <div>
                <dt>Open orders</dt>
                <dd>{account?.openOrders.length ?? "—"}</dd>
              </div>
              <div>
                <dt>Positions</dt>
                <dd>{account?.positions.length ?? "—"}</dd>
              </div>
              <div>
                <dt>Recent fills</dt>
                <dd>{account?.fills.length ?? "—"}</dd>
              </div>
            </dl>
            <h4>Open orders</h4>
            {account?.openOrders.length ? (
              <div className="order-history">
                {account.openOrders.slice(0, 8).map((order) => (
                  <div key={order.id}>
                    <span>{order.side ?? "—"}</span>
                    <strong>{order.symbol ?? "—"}</strong>
                    <span>
                      {order.amount ?? "—"} @ {order.price ?? "market"}
                    </span>
                    <small>{order.status ?? "open"}</small>
                    <button
                      className="text-button"
                      disabled={busy || !order.id}
                      onClick={() => void cancelOrder(order)}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">
                No open orders returned by this connection.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export function AlertList({
  alerts,
  events,
  workerHealthy,
  workerError,
  onDelete,
  onCreate,
  compactView = false,
}: {
  alerts: AlertRule[];
  events: AlertEvent[];
  workerHealthy: boolean;
  workerError: string | null;
  onDelete: (id: string) => void;
  onCreate: () => void;
  compactView?: boolean;
}) {
  return (
    <div className={`alerts-panel ${compactView ? "compact" : ""}`}>
      <div className="alerts-status">
        <span
          className={`status-dot ${workerHealthy && !workerError ? "green" : "orange"}`}
        />
        {workerHealthy
          ? workerError
            ? "Worker feed error"
            : "Alert worker running"
          : "Alert worker offline"}
        <IconButton icon={Plus} label="Create price alert" onClick={onCreate} />
      </div>
      {(!workerHealthy || workerError) && (
        <p className="worker-warning">
          {workerError ??
            "Run npm run worker to evaluate alerts while the browser is closed."}
        </p>
      )}
      {!alerts.length && (
        <div className="empty-state">
          <Bell size={27} />
          <strong>Your market, on watch.</strong>
          <span>
            Create a price alert and let the worker keep an eye on it.
          </span>
          <button className="secondary-button" onClick={onCreate}>
            Create alert
          </button>
        </div>
      )}
      {alerts.map((a) => (
        <div key={a.id} className="alert-row">
          <span
            className={`status-dot ${a.active ? "blue-dot" : "gray-dot"}`}
          />
          <div>
            <strong>{a.symbol}</strong>
            <span>
              {alertMetricLabel(a.metric)} ·{" "}
              {a.metric === "new_high" ||
              a.metric === "new_low" ||
              a.metric === "exchange_outage"
                ? "Watching"
                : `${conditionLabel(a.condition)} ${a.metric === "price" ? formatInstrumentPrice(a.symbol, a.target) : formatPrice(a.target)}`}
            </span>
            <small>
              {a.mode === "demo"
                ? "SAMPLE"
                : (instrument(a.symbol).venueCode ??
                  (instrument(a.symbol).deltaSymbol
                    ? "DELTAIN"
                    : "KRAKEN"))}{" "}
              · {a.active ? "Watching" : "Triggered"}
            </small>
          </div>
          <IconButton
            icon={Trash2}
            label={`Delete alert for ${a.symbol}`}
            onClick={() => onDelete(a.id)}
          />
        </div>
      ))}
      {events.length > 0 && (
        <>
          <h4>Recent notifications</h4>
          {events.slice(0, compactView ? 5 : 30).map((e) => (
            <div className="event-row" key={e.id}>
              <Bell size={14} />
              <span>
                <strong>{e.symbol}</strong> {alertMetricLabel(e.metric)}{" "}
                {conditionLabel(e.condition).toLowerCase()}{" "}
                {e.metric === "price" ? formatInstrumentPrice(e.symbol, e.target) : formatPrice(e.target)}
                <small>
                  Observed {formatInstrumentPrice(e.symbol, e.price)} · {e.mode} ·{" "}
                  {new Date(e.createdAt).toLocaleString()}
                </small>
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function conditionLabel(condition: string) {
  return (
    (
      {
        above: "Greater than",
        below: "Less than",
        cross_up: "Crossing up",
        cross_down: "Crossing down",
      } as Record<string, string>
    )[condition] ?? condition
  );
}
function alertMetricLabel(metric: string) {
  return (
    (
      {
        price: "Price",
        spread: "Spread",
        premium: "Premium",
        volume_spike: "Volume",
        funding_rate: "Funding",
        open_interest_change: "OI",
        new_high: "New high",
        new_low: "New low",
        exchange_outage: "Feed outage",
      } as Record<string, string>
    )[metric] ?? metric
  );
}
export function Watchlist({
  symbols,
  quotes,
  selected,
  onSelect,
  onAdd,
  onRemove,
  onReorder,
  watchlistId,
  watchlistSelector,
  reference = false,
  mode = "demo",
}: {
  symbols: string[];
  quotes: Quote[];
  selected: string;
  onSelect: (symbol: string) => void;
  onAdd: () => void;
  onRemove: (symbol: string) => void;
  onReorder?: (symbols: string[]) => void;
  watchlistId?: string;
  watchlistSelector?: React.ReactNode;
  reference?: boolean;
  mode?: FeedMode;
}) {
  const [sort, setSort] = useState<
    "manual" | "symbol" | "price" | "change" | "absolute"
  >("manual");
  const [descending, setDescending] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  useEffect(()=>{setSort('manual');setDescending(true);setCollapsed([]);setOptionsOpen(false);setDragged(null);},[watchlistId]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape"&&!document.querySelector('.watchlist-collection-menu')) setExpanded(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [expanded]);
  const rows = [...symbols];
  const quoteMap = new Map(quotes.map((quote) => [quote.symbol, quote]));
  function sortBy(next: typeof sort) {
    setDescending(sort === next ? !descending : true);
    setSort(next);
  }
  function reorder(source: string, target: string) {
    if (source === target || !onReorder) return;
    const reordered = symbols.filter((symbol) => symbol !== source);
    reordered.splice(reordered.indexOf(target), 0, source);
    onReorder(reordered);
    setSort("manual");
  }
  if (sort !== "manual")
    rows.sort((a, b) => {
      const first = quoteMap.get(a),
        second = quoteMap.get(b);
      const value =
        sort === "symbol"
          ? a.localeCompare(b)
          : sort === "absolute"
            ? (first ? first.price - first.open : 0) -
              (second ? second.price - second.open : 0)
            : (first?.[sort] ?? 0) - (second?.[sort] ?? 0);
      return descending ? -value : value;
    });
  let section = "";
  return (
    <div className={`watchlist-panel${expanded ? " expanded-watchlist" : ""}`}>
      <div className="watchlist-heading" onClickCapture={event=>{if((event.target as Element).closest('.watchlist-title-button'))setOptionsOpen(false);}}>
        {watchlistSelector ?? <strong>
          {reference ? "Daftar Pantau" : "Watchlist"} <ChevronDown size={12} />
        </strong>}
        <div>
          <IconButton icon={Plus} label="Add symbol" onClick={onAdd} />
          <IconButton
            icon={FullscreenIcon}
            label={expanded ? "Collapse watchlist" : "Expand watchlist"}
            active={expanded}
            onClick={() => setExpanded((value) => !value)}
          />
          <IconButton
            icon={Ellipsis}
            label="Watchlist options"
            active={optionsOpen}
            onClick={() => setOptionsOpen((value) => !value)}
          />
        </div>
      </div>
      {optionsOpen && (
        <div
          className="watchlist-options-menu"
          role="menu"
          aria-label="Watchlist options menu"
        >
          <button
            role="menuitem"
            onClick={() => {
              setSort("manual");
              setOptionsOpen(false);
            }}
          >
            Restore manual order
          </button>
          <button
            role="menuitem"
            onClick={() => {
              sortBy("change");
              setOptionsOpen(false);
            }}
          >
            Sort by change %
          </button>
          <button
            role="menuitem"
            onClick={() => {
              sortBy("symbol");
              setOptionsOpen(false);
            }}
          >
            Sort alphabetically
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setCollapsed([]);
              setOptionsOpen(false);
            }}
          >
            Expand all sections
          </button>
          {onReorder && (
            <small>
              Drag rows to reorder. Alt + ↑ / ↓ moves the focused row.
            </small>
          )}
        </div>
      )}
      <div className="watchlist-columns">
        <button
          aria-label="Sort watchlist by symbol"
          aria-pressed={sort === "symbol"}
          onClick={() => sortBy("symbol")}
        >
          Symbol
        </button>
        <button
          aria-label="Sort watchlist by price"
          aria-pressed={sort === "price"}
          onClick={() => sortBy("price")}
        >
          Last
        </button>
        <button
          aria-label="Sort watchlist by absolute change"
          aria-pressed={sort === "absolute"}
          onClick={() => sortBy("absolute")}
        >
          Chg
        </button>
        <button
          aria-label="Sort watchlist by change"
          aria-pressed={sort === "change"}
          onClick={() =>
            sort === "change" && descending
              ? setSort("manual")
              : sortBy("change")
          }
        >
          Chg%
        </button>
      </div>
      {rows.map((s) => {
        const i = instrument(s),
          q = quotes.find((q) => q.symbol === s);
        const category = i.section ?? (supportsLiveData(s) ? "CRYPTO" : "");
        const heading = category !== section ? category : "";
        section = category;
        return (
          <div key={s}>
            {heading && (
              <button
                className="list-section"
                aria-label={`Toggle ${heading} section`}
                aria-expanded={!collapsed.includes(category)}
                onClick={() =>
                  setCollapsed((values) =>
                    values.includes(category)
                      ? values.filter((value) => value !== category)
                      : [...values, category],
                  )
                }
              >
                <ChevronDown
                  size={12}
                  style={{
                    transform: collapsed.includes(category)
                      ? "rotate(-90deg)"
                      : undefined,
                  }}
                />
                <span>{heading}</span>
              </button>
            )}
            {!collapsed.includes(category) && (
              <div
                className={`watchlist-row ${selected === s ? "selected" : ""}`}
                draggable={!!onReorder}
                onDragStart={(event) => {
                  setDragged(s);
                  event.dataTransfer.setData("text/plain", s);
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(event) => {
                  if (dragged) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragged) reorder(dragged, s);
                  setDragged(null);
                }}
                onDragEnd={() => setDragged(null)}
              >
                <button
                  className="watchlist-select"
                  onKeyDown={(event) => {
                    if (
                      event.altKey &&
                      ["ArrowUp", "ArrowDown"].includes(event.key) &&
                      onReorder
                    ) {
                      event.preventDefault();
                      const index = symbols.indexOf(s),
                        destination =
                          index + (event.key === "ArrowUp" ? -1 : 1);
                      if (destination >= 0 && destination < symbols.length) {
                        const next = [...symbols];
                        [next[index], next[destination]] = [
                          next[destination],
                          next[index],
                        ];
                        onReorder(next);
                        setSort("manual");
                      }
                    }
                  }}
                  onClick={() => onSelect(s)}
                  aria-label={`Select ${s}`}
                  title={
                    supportsLiveData(s)
                      ? i.name + (i.exchange ? " · " + i.exchange : "")
                      : `${i.name} · sample snapshot only`
                  }
                >
                  <span className="watchlist-name">
                    <InstrumentIcon symbol={s} tiny />
                    <strong>{i.display ?? (reference ? i.short : s)}</strong>
                    {!supportsLiveData(s) && <sup>D</sup>}
                    <i className="symbol-status-dot" />
                  </span>
                  <WatchlistPrice symbol={s} price={q?.price} source={`${mode}:${i.precision ?? "default"}`} />
                  <span
                    className={q && q.change >= 0 ? "positive" : "negative"}
                  >
                    {q && q.changeAvailable !== false
                      ? formatSignedInstrumentDelta(s, q.price - q.open)
                      : "—"}
                  </span>
                  <span
                    className={q && q.change >= 0 ? "positive" : "negative"}
                  >
                    {q && q.changeAvailable !== false
                      ? `${q.change.toFixed(2)}%`
                      : "—"}
                  </span>
                </button>
                <button
                  className="remove-symbol"
                  aria-label={`Remove ${s} from watchlist`}
                  onClick={() => onRemove(s)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        );
      })}
      {!rows.length && (
        <div className="empty-state">
          <span>Your watchlist is empty.</span>
          <button className="secondary-button" onClick={onAdd}>
            Add symbols
          </button>
        </div>
      )}
    </div>
  );
}
function TvPipettePrice({ symbol, value, source }: { symbol: string; value: number; source?: string }) {
  const [tick, setTick] = useState(() => (source ? nextPriceTick(null, symbol, value, source) : null));
  const next = source ? nextPriceTick(tick, symbol, value, source) : null;
  if (source && next !== tick) setTick(next);
  const { main, pipette } = formatTradingViewPriceParts(symbol, value);
  const flashClass = next && next.sequence > 0 ? ` tick-${next.direction}` : "";
  return (
    <span
      key={next ? `${source}:${next.sequence}` : undefined}
      className={`tv-pipette-value${flashClass}`}
      data-tick-direction={next?.direction}
      data-tick-sequence={next?.sequence}
    >
      {main}
      {pipette !== null && <sup className="tv-pipette">{pipette}</sup>}
    </span>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, value));
}

export function SymbolDetails({
  symbol,
  quote,
  candles,
  mode,
  onLayouts,
  onNotes,
  onSettings,
}: {
  symbol: string;
  quote?: Quote;
  candles?: Candle[];
  mode: FeedMode;
  onLayouts?: () => void;
  onNotes?: () => void;
  onSettings?: () => void;
}) {
  const i = instrument(symbol);
  const isForexAdapter = i.market?.provider === "oanda" || i.market?.provider === "backtest";
  const pairKey = i.market ? `${i.market.base}/${i.market.quote}` : "";
  const cleanPairTitle = isForexAdapter
    ? (OANDA_PAIRS[pairKey] ?? `${i.market!.base} / ${i.market!.quote}`)
    : `${i.name} / ${i.quoteCurrency ?? "U.S. Dollar"}`;
  const venueLabel = i.venueCode ?? (symbol === "XAUUSD" ? "FX_IDC" : i.pair ? "KRAKEN" : "SAMPLE");
  const kindLabel = isForexAdapter
    ? (i.market?.assetClass === "commodity" ? "Commodity" : "Forex")
    : (i.kind ?? (symbol === "XAUUSD" ? "Commodity · Cfd" : i.pair ? "Crypto · Spot" : `${i.section ?? "Index"} · Sample`));

  const delta = quote ? quote.price - quote.open : 0;
  const isPositive = quote ? (delta > 0 || (delta === 0 && quote.change >= 0)) : true;
  const toneClass = !quote ? "" : isPositive ? "positive" : "negative";

  // Day's range: use quote low/high, expanded with recent session bars if needed.
  const recentBars = candles && candles.length ? candles.slice(-96) : [];
  const fallbackLow = recentBars.length ? Math.min(...recentBars.map(c => c.low)) : undefined;
  const fallbackHigh = recentBars.length ? Math.max(...recentBars.map(c => c.high)) : undefined;
  const dayLow = quote && quote.rangeAvailable !== false
    ? (quote.low < quote.high ? Math.min(quote.low, quote.price) : (fallbackLow !== undefined ? Math.min(fallbackLow, quote.price) : quote.low))
    : undefined;
  const dayHigh = quote && quote.rangeAvailable !== false
    ? (quote.high > quote.low ? Math.max(quote.high, quote.price) : (fallbackHigh !== undefined ? Math.max(fallbackHigh, quote.price) : quote.high))
    : undefined;
  const hasDayRange = dayLow !== undefined && dayHigh !== undefined && Number.isFinite(dayLow) && Number.isFinite(dayHigh) && dayHigh > 0;
  const daySpan = hasDayRange ? Math.max(1e-9, dayHigh! - dayLow!) : 1;
  const dayPricePct = quote && hasDayRange ? clampPct(((quote.price - dayLow!) / daySpan) * 100) : 50;
  const dayOpenPct = quote && hasDayRange ? clampPct(((quote.open - dayLow!) / daySpan) * 100) : dayPricePct;
  const dayBarLeft = Math.min(dayOpenPct, dayPricePct);
  const dayBarWidth = Math.max(2, Math.abs(dayPricePct - dayOpenPct));

  const has52wRange = quote?.low52w !== undefined && quote?.high52w !== undefined && quote.high52w > quote.low52w;
  const span52w = has52wRange ? Math.max(1e-9, quote!.high52w! - quote!.low52w!) : 1;
  const pct52w = quote && has52wRange ? clampPct(((quote.price - quote.low52w!) / span52w) * 100) : 0;

  const avgVol = quote?.avgVolume30d;
  const volRatioPct = quote && avgVol && avgVol > 0
    ? clampPct((quote.volume / Math.max(quote.volume + avgVol, 1)) * 100)
    : null;

  const forexOpen = i.market?.provider === "oanda" ? isForexMarketOpen() : true;
  const statusDotClass = mode === "demo" || i.market?.provider === "backtest" || !forexOpen ? "gray-dot" : "green";
  const statusText = mode === "demo"
    ? "Sample market snapshot"
    : marketExpired(i.market)
      ? "Expired option contract"
      : i.market?.type === "option"
        ? "Delta option contract"
        : i.market?.provider === "oanda"
          ? (forexOpen ? "Market open" : "Market closed")
          : i.market?.provider === "backtest"
            ? "Historical archive"
            : i.market?.assetClass === "rwa"
              ? "Tokenized stock/ETF derivative"
              : i.market?.assetClass === "commodity"
                ? "Tokenized commodity derivative"
                : "Market open";

  return (
    <section className="symbol-details tv-symbol-details" data-testid="symbol-details">
      <div className="details-heading">
        <InstrumentIcon symbol={symbol} />
        <strong>{i.display ?? symbol}</strong>
        <div className="details-actions">
          <IconButton
            icon={Grid2X2}
            label="Symbol chart layouts"
            onClick={onLayouts}
          />
          <IconButton
            icon={SquarePen}
            label="Symbol trading notes"
            onClick={onNotes}
          />
          <IconButton
            icon={Ellipsis}
            label="Symbol settings"
            onClick={onSettings}
          />
        </div>
      </div>

      <h3 className="tv-symbol-subtitle">
        <span>{cleanPairTitle}</span>
        <span className="tv-venue-dot"> · {venueLabel}</span>
      </h3>
      <p className="instrument-kind">{kindLabel}</p>

      <div className="tv-hero-quote-line">
        <div className={`details-price tv-hero-price ${toneClass}`} data-testid="details-price">
          {quote ? <TvPipettePrice symbol={symbol} value={quote.price} source={`${mode}:hero`} /> : <span>—</span>}
          <small>{i.quoteCurrency ?? "USD"}</small>
        </div>

        <div className={`details-change tv-details-change ${toneClass}`} data-testid="details-change">
          {quote && quote.changeAvailable !== false ? (
            <>
              <span>{formatSignedInstrumentDelta(symbol, delta)}</span>
              <span>{quote.change > 0 ? `+${quote.change.toFixed(2)}%` : quote.change < 0 ? `−${Math.abs(quote.change).toFixed(2)}%` : "0.00%"}</span>
            </>
          ) : quote ? (
            "24h change unavailable"
          ) : (
            "Waiting for data"
          )}
        </div>
      </div>

      <p className={`market-open tv-market-open ${statusDotClass === "green" ? "open" : "closed"}`}>
        <span className={`status-dot ${statusDotClass}`} />
        <span>{statusText}</span>
      </p>

      {quote?.bid !== undefined && quote?.ask !== undefined && (
        <div className="tv-bid-ask-row" data-testid="details-bid-ask">
          <span className="tv-quote-pill bid" title={`Bid ${formatInstrumentPrice(symbol, quote.bid)}`}>
            <em className="tv-pill-side">Bid</em>
            <TvPipettePrice symbol={symbol} value={quote.bid} source={`${mode}:bid`} />
          </span>
          <span className="tv-spread-chip" title="Bid / Ask spread">
            {formatPipSpread(symbol, quote.bid, quote.ask)}
          </span>
          <span className="tv-quote-pill ask" title={`Ask ${formatInstrumentPrice(symbol, quote.ask)}`}>
            <em className="tv-pill-side">Ask</em>
            <TvPipettePrice symbol={symbol} value={quote.ask} source={`${mode}:ask`} />
          </span>
        </div>
      )}

      <div className="tv-volume-section">
        <div className="volume-stats tv-volume-stats">
          <span>
            Volume
            <strong>
              {quote && quote.volumeAvailable !== false
                ? formatCompactVolume(quote.volume)
                : "—"}
            </strong>
          </span>
          <span>
            Avg. volume (30D)
            <strong>{avgVol !== undefined ? formatCompactVolume(avgVol) : "—"}</strong>
          </span>
        </div>
        {volRatioPct !== null && (
          <div className="tv-volume-bar" aria-hidden="true">
            <span className="tv-volume-bar-current" style={{ width: `${Math.max(6, volRatioPct)}%` }} />
          </div>
        )}
      </div>

      {quote && hasDayRange && (
        <div className="tv-range-block" data-testid="details-day-range">
          <div className="tv-range-header">
            <strong className="tv-range-bound"><TvPipettePrice symbol={symbol} value={dayLow!} /></strong>
            <span className="tv-range-title">Day&apos;s range</span>
            <strong className="tv-range-bound"><TvPipettePrice symbol={symbol} value={dayHigh!} /></strong>
          </div>
          <div className="tv-range-track">
            <span
              className={`tv-range-fill ${isPositive ? "positive" : "negative"}`}
              style={{ left: `${dayBarLeft}%`, width: `${dayBarWidth}%` }}
            />
            <i className="tv-range-pointer" style={{ left: `${dayPricePct}%` }} />
          </div>
        </div>
      )}

      {quote && has52wRange && (
        <div className="tv-range-block" data-testid="details-52w-range">
          <div className="tv-range-header">
            <strong className="tv-range-bound"><TvPipettePrice symbol={symbol} value={quote.low52w!} /></strong>
            <span className="tv-range-title">52wk range</span>
            <strong className="tv-range-bound"><TvPipettePrice symbol={symbol} value={quote.high52w!} /></strong>
          </div>
          <div className="tv-range-track">
            <span
              className={`tv-range-fill ${isPositive ? "positive" : "negative"}`}
              style={{ left: `${Math.max(0, Math.min(97.5, pct52w - 1.25))}%`, width: "2.5%" }}
            />
            <i className="tv-range-pointer" style={{ left: `${pct52w}%` }} />
          </div>
        </div>
      )}

      <h4>Key stats</h4>
      <dl className="key-stats">
        <div>
          <dt>Day open</dt>
          <dd>
            {quote && quote.changeAvailable !== false
              ? formatInstrumentPrice(symbol, quote.open)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>24h high</dt>
          <dd>
            {dayHigh !== undefined
              ? formatInstrumentPrice(symbol, dayHigh)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>24h low</dt>
          <dd>
            {dayLow !== undefined
              ? formatInstrumentPrice(symbol, dayLow)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>24h volume</dt>
          <dd>
            {quote && quote.volumeAvailable !== false
              ? compact(quote.volume)
              : "—"}{" "}
            {i.deltaSymbol ? "contracts" : i.short}
          </dd>
        </div>
      </dl>
    </section>
  );
}
