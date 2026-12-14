'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Search, Settings, ShieldCheck, SlidersHorizontal, Bell, ExternalLink, CandlestickChart, Paintbrush, Pencil, ShoppingCart, Code, Star, Users } from 'lucide-react';
import { INSTRUMENTS, INDICATOR_INFO, formatInstrumentPrice, instrument, instrumentPrecision, registerMarket } from '@/lib/instruments';
import { ENABLED_PROVIDERS, marketDisplay, marketExpired, type MarketRef } from '@/lib/markets';
import { useDeltaCatalogRefresh } from '@/lib/delta-catalog-client';
import { requestJson } from '@/lib/hooks';
import type { AlertCondition, AlertMetric, FeedMode, Indicator, IndicatorInputs, TechnicalIndicator, Workspace, User, CustomScriptDocument } from '@/lib/types';
import { Modal } from './modal';
import type { IndicatorStyleMap } from '@/lib/indicator-style';
import { TechnicalIndicatorStyleDialog } from './indicator-style-dialog';
import { ToolbarChoice } from './chart-controls';
import { ChartStyleFields } from './chart-style-settings';
import { DEFAULT_CHART_STYLE, parseChartStyleSettings } from '@/lib/price-charts';
import { InstrumentIcon } from './ui';
import { CHART_TYPE_CHOICES } from '@/lib/chart-styles';
import { cacheProvider, decodeCatalog, groupMarketResults, loadLocalCatalog, packCatalog, searchLocalCatalog, type SymbolCatalog } from '@/lib/symbol-catalog';
import { CommunityScriptRows } from './community-script-rows';
import { StrategyExampleRows } from './strategy-example-rows';
import { customScriptScriptKind } from '@/lib/customScript';

function SymbolMatch({ text, query }: { text: string; query: string }) {
  const term = query.trim().replace(/\//g, '');
  const index = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  return index < 0 ? <>{text}</> : <>{text.slice(0, index)}<span className="symbol-match">{text.slice(index, index + term.length)}</span>{text.slice(index + term.length)}</>;
}
function ExchangeAvatar({ name, provider }: { name: string; provider: string }) {
  const colors: Record<string, string> = { oanda: '#00a86b', backtest: '#7c3aed', binance: '#242424', binanceusdm: '#242424', bybit: '#242424', okx: '#161616', coinbase: '#1652f0', kraken: '#5841d8', 'delta-india': '#143865' };
  return <span className="exchange-avatar" title={name} aria-hidden="true" style={{ background: colors[provider] ?? '#44546a' }}>{name.replace(/[^a-z0-9]/gi, '').slice(0, 1).toUpperCase()}</span>;
}

export function SymbolDialog({ onClose, onSelect, watchlist, adding = false, onAddAll, initialQuery = '', initialCategory = 'All' }: { onClose: () => void; onSelect: (symbol: string, market?: MarketRef) => void; watchlist: string[]; adding?: boolean; onAddAll?: () => void; initialQuery?: string; initialCategory?: 'All' | 'Forex' | 'Options' }) {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<string>(initialCategory);
  const [provider, setProvider] = useState('all'), [marketType, setMarketType] = useState('all');
  const [underlying,setUnderlying]=useState('all'),[expiry,setExpiry]=useState('all'),[optionKind,setOptionKind]=useState('all'),[expiryRevision,setExpiryRevision]=useState(0);
  const [catalog, setCatalog] = useState<SymbolCatalog>({});
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<{ provider: string; error: string }[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [limit, setLimit] = useState(100);
  const [expanded, setExpanded] = useState<string[]>([]);
  const refreshAbort = useRef<AbortController | null>(null);
  const cryptoCategory = ['All', 'Forex', 'Crypto', 'Futures', 'Options', 'RWA'].includes(category);
  const updateDelta=useCallback((id:string,data:SymbolCatalog[string])=>{setCatalog(current=>({...current,[id]:data}));setErrors(current=>current.filter(error=>error.provider!==id));},[]);
  const deltaError=useCallback((id:string,error:string)=>setErrors(current=>[...current.filter(item=>item.provider!==id),{provider:id,error}]),[]);
  const deltaRefreshing=useDeltaCatalogRefresh(cryptoCategory,provider,updateDelta,deltaError);
  useEffect(()=>{const next=Math.min(...Object.values(catalog).flatMap(source=>source.markets.filter(m=>m.type==='option'&&m.expiry&&m.expiry>Date.now()).map(m=>m.expiry!)));if(!Number.isFinite(next))return;const timer=setTimeout(()=>{setExpiryRevision(v=>v+1);window.dispatchEvent(new Event('firstchartview-delta-expiry'));},Math.min(2147483647,Math.max(1,next-Date.now()+10)));return()=>clearTimeout(timer);},[catalog,expiryRevision]);
  useEffect(() => {
    let active = true;
    loadLocalCatalog().then(result => { if (active) setCatalog(current=>({ ...result,...current })); }).catch(error => { if (active) setErrors([{ provider: 'local', error: error.message }]); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; refreshAbort.current?.abort(); };
  }, []);
  useEffect(() => { setLimit(100); setExpanded([]); }, [query, provider, marketType, category]);
  async function refresh() {
    if (refreshing) return;
    const abort = new AbortController(); refreshAbort.current = abort;
    const targets = ENABLED_PROVIDERS.filter(item => provider === 'all' || item.id === provider);
    setRefreshing(true); setErrors([]); setProgress({ done: 0, total: targets.length });
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, targets.length) }, async () => {
      while (next < targets.length && !abort.signal.aborted) {
        const target = targets[next++];
        try {
          for (let attempt = 0; attempt < 30; attempt++) {
            const params = new URLSearchParams({ provider: target.id, catalog: '1', ...(attempt === 0 ? { retry: '1' } : {}) });
            const result = await requestJson<{ markets: MarketRef[]; loading: boolean; updatedAt?: number; errors: { error: string }[] }>('/api/symbols?' + params, { signal: abort.signal });
            if (abort.signal.aborted) return;
            if (result.errors.length) throw new Error(result.errors[0].error);
            if (!result.loading) {
              const valid = result.markets.filter(market => market.provider === target.id && market.key === target.id + ':' + market.exchangeSymbol && Array.isArray(market.intervals));
              const updated = decodeCatalog(target.id, packCatalog({ updated: result.updatedAt ?? Date.now(), markets: valid }));
              await cacheProvider(target.id, updated);
              if (!abort.signal.aborted) setCatalog(current => ({ ...current, [target.id]: updated }));
              break;
            }
            if (attempt === 29) throw new Error('Exchange catalogue refresh timed out.');
            await new Promise<void>(resolve => { const done = () => { clearTimeout(timer); abort.signal.removeEventListener('abort', done); resolve(); }; const timer = setTimeout(done, 1000); abort.signal.addEventListener('abort', done, { once: true }); });
          }
        } catch (error) { if (!abort.signal.aborted) setErrors(current => [...current, { provider: target.id, error: error instanceof Error ? error.message : 'Refresh failed.' }]); }
        finally { if (!abort.signal.aborted) setProgress(current => ({ ...current, done: current.done + 1 })); }
      }
    }));
    if (!abort.signal.aborted) setRefreshing(false);
  }
  const categories = ['All', 'Forex', 'Futures', 'Crypto', 'Options', 'RWA'];
  const effectiveType = category==='Forex'?'all':category==='Options'?'option':category==='RWA'?'rwa':category === 'Futures' && marketType === 'all' ? 'derivatives' : category==='Crypto'&&marketType==='all'?'crypto':marketType;
  const availableOptions=useMemo(()=>Object.entries(catalog).filter(([id])=>provider==='all'||id===provider).flatMap(([,source])=>source.markets).filter(m=>m.type==='option'&&!marketExpired(m)&&m.active!==false),[catalog,provider,expiryRevision]);
  const underlyings=[...new Set(availableOptions.map(m=>m.base))].sort();
  const expiries=[...new Set(availableOptions.filter(m=>underlying==='all'||m.base===underlying).map(m=>m.expiry).filter((value):value is number=>typeof value==='number'))].sort((a,b)=>a-b);
  useEffect(()=>{if(expiry!=='all'&&Number(expiry)<=Date.now())setExpiry('all');},[expiry,expiryRevision]);
  const results = useMemo(() => cryptoCategory ? searchLocalCatalog(catalog, query, provider, effectiveType).filter(m=>category==='Forex'?(m.provider==='oanda'||m.provider==='backtest'):category!=='Options'||(underlying==='all'||m.base===underlying)&&(expiry==='all'||m.expiry===Number(expiry))&&(optionKind==='all'||m.optionType===optionKind)) : [], [catalog, query, provider, effectiveType, cryptoCategory,category,underlying,expiry,optionKind,expiryRevision]);
  const groups = useMemo(() => groupMarketResults(results), [results]);
  const shownGroups = groups.slice(0, limit);
  const filtered = ['All','Crypto','Futures'].includes(category) && provider === 'all' && marketType === 'all' ? INSTRUMENTS.filter(i => (i.pair || i.deltaSymbol) && (category !== 'Futures' || i.deltaSymbol) && (i.symbol + ' ' + i.name).toLowerCase().includes(query.toLowerCase())) : [];
  const sources = Object.entries(catalog).filter(([id]) => provider === 'all' || provider === id);
  const listingCount = sources.reduce((count, [, source]) => count + source.markets.length, 0);
  const oldest = sources.length ? Math.min(...sources.map(([, source]) => source.updated)) : null;
  function marketRow(market: MarketRef, groupId?: string, extra = 0) {
    const display = marketDisplay(market), venue = ENABLED_PROVIDERS.find(provider => provider.id === market.provider)!;
    const name = market.name??instrument(market.key).name, selected = watchlist.includes(market.key);
    const kind=market.type==='option'?'OPTION':market.assetClass==='rwa'?'RWA '+(market.type==='swap'?'PERPETUAL':'SPOT'):market.assetClass==='commodity'?'COMMODITY '+(market.type==='swap'?'PERPETUAL':'SPOT'):market.provider==='backtest'?'BACKTEST':market.provider==='oanda'?'FOREX':market.type==='spot'?'SPOT CRYPTO':market.type==='swap'?'PERPETUAL':'FUTURES';
    const description = market.provider === 'oanda' || market.provider === 'backtest' ? name : name + ' / ' + market.quote;
    return <div className="symbol-list-row" key={market.key}>
      <button className="symbol-result exchange-symbol-result" data-market-key={market.key} aria-label={display + ' · ' + venue.name + ' · ' + market.type} disabled={adding && (selected || watchlist.length >= 32)} onClick={() => { registerMarket(market); onSelect(market.key, market); onClose(); }}>
        <InstrumentIcon symbol={market.key} /><span className="symbol-summary"><strong><SymbolMatch text={display} query={query} /></strong><span className="symbol-description"><span><SymbolMatch text={description} query={query} /></span><em className="symbol-kind-tag">{kind}</em>{adding && selected && <Check size={14} />}</span>{market.type==='option'&&market.expiry&&<span className="option-expiry-detail">Expires {new Date(market.expiry).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZoneName:'short'})}</span>}</span><span className="symbol-exchange-name">{venue.name}</span>
      </button>
      {groupId && extra > 0 ? <button className="symbol-variants-toggle" aria-label={'Show ' + extra + ' more ' + market.base + ' ' + market.type + ' listings on ' + venue.name} aria-expanded={expanded.includes(groupId)} onClick={() => setExpanded(current => current.includes(groupId) ? current.filter(id => id !== groupId) : [...current, groupId])}>+{extra}<ChevronDown size={13} style={{ transform: expanded.includes(groupId) ? 'rotate(180deg)' : undefined }} /></button> : <span className="symbol-variants-placeholder" />}
      <ExchangeAvatar name={venue.name} provider={market.provider} />
    </div>;
  }
  return <Modal title={adding ? 'Add symbol to watchlist' : 'Symbol Search'} onClose={onClose} wide className="symbol-dialog symbol-search-reference">
    <div className="search-field"><Search size={23} /><input autoFocus aria-label="Search symbols" placeholder="Search symbols" value={query} onFocus={event => event.currentTarget.select()} onChange={e => setQuery(e.target.value)} /><button className="symbol-clear" aria-label="Clear search" disabled={!query} onClick={() => setQuery('')}>Clear</button></div>
    <div className="search-categories" aria-label="Symbol categories">{categories.map(item => <button key={item} className={'pill ' + (item === category ? 'selected' : '')} aria-pressed={item === category} onClick={() => { setCategory(item); if (item === 'Futures' && marketType === 'spot') setMarketType('all'); if (item === 'Forex') { if (provider !== 'all' && provider !== 'oanda' && provider !== 'backtest') setProvider('all'); setMarketType('all'); if (query === initialQuery) setQuery(''); } }}>{item}</button>)}</div>
    {cryptoCategory && <div className={'exchange-search-filters'+(category==='Options'?' option-search-filters':'')}>
      <ToolbarChoice label="Exchange" className="field-choice provider-filter" value={provider} choices={category === 'Forex' ? [{value:'all',label:'All forex'}, ...ENABLED_PROVIDERS.filter(item => item.id === 'oanda' || item.id === 'backtest').sort((a,b) => (a.id === 'oanda' ? -1 : 1) - (b.id === 'oanda' ? -1 : 1)).map(item => ({value:item.id,label:item.name}))] : [{value:'all',label:'All exchanges'}, ...[...ENABLED_PROVIDERS].sort((a,b)=>{ const rank = (id: string) => id === 'oanda' ? 0 : id === 'backtest' ? 1 : 2; return rank(a.id) - rank(b.id) || a.name.localeCompare(b.name); }).map(item=>({value:item.id,label:item.name}))]} onChange={value=>{setProvider(value);setUnderlying('all');setExpiry('all'); if (value === 'oanda' || value === 'backtest') { if (category !== 'All' && category !== 'Forex') setCategory('Forex'); setMarketType('all'); if (query === initialQuery) setQuery(''); }}}/>
      {category!=='Options'&&category!=='Forex'&&<ToolbarChoice label="Market type" className="field-choice" value={marketType} choices={[{value:'all',label:category==='Futures'?'All derivatives':'All types'},...(category==='Futures'?[]:[{value:'spot',label:'Spot'}]),{value:'swap',label:'Perpetual'},{value:'future',label:'Futures'},{value:'option',label:'Options'}]} onChange={setMarketType}/>}
      {category==='Options'&&<>
        <ToolbarChoice label="Underlying" className="field-choice" value={underlying} choices={[{value:'all',label:'All underlyings'},...underlyings.map(value=>({value,label:value}))]} onChange={value=>{setUnderlying(value);setExpiry('all');}}/>
        <ToolbarChoice label="Expiry" className="field-choice" value={expiry} choices={[{value:'all',label:'All expiries'},...expiries.map(value=>({value:String(value),label:new Date(value).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}))]} onChange={setExpiry}/>
        <ToolbarChoice label="Option type" className="field-choice" value={optionKind} choices={[{value:'all',label:'Calls, puts & MOVE'},{value:'call',label:'Calls'},{value:'put',label:'Puts'},{value:'move',label:'MOVE'}]} onChange={setOptionKind}/>
      </>}
    </div>}
    {adding && onAddAll && !query && <div className="all-symbols-action"><button className="secondary-button" disabled={watchlist.length >= 32} onClick={() => { onAddAll(); onClose(); }}>Add saved symbols ({INSTRUMENTS.filter(item => item.pair || item.deltaSymbol).length})</button><small>Live crypto listings only. Maximum 32 watchlist rows.</small></div>}
    <div className="symbol-results">

      {shownGroups.map(group => <div className="symbol-result-group" key={group.id} data-market-group={group.id}>{marketRow(group.markets[0], group.id, group.markets.length - 1)}{expanded.includes(group.id) && <div className="symbol-variants" role="group" aria-label={'Related ' + group.markets[0].base + ' listings on ' + ENABLED_PROVIDERS.find(item => item.id === group.markets[0].provider)!.name}>{group.markets.slice(1).map(market => marketRow(market))}</div>}</div>)}
      {groups.length > limit && <div className="catalog-more"><span>Showing {shownGroups.length.toLocaleString()} of {groups.length.toLocaleString()} results · {results.length.toLocaleString()} listings</span><button className="secondary-button" onClick={() => setLimit(value => value + 100)}>Show more listings</button></div>}
      {filtered.length > 0 && shownGroups.length > 0 && <div className="symbol-list-subheading">Saved crypto symbols</div>}
      {filtered.map(i => <div className="symbol-list-row saved-symbol-list-row" key={i.symbol}><button className="symbol-result" aria-label={i.symbol + ' ' + i.name + ' / U.S. Dollar'} disabled={adding && (watchlist.includes(i.symbol) || watchlist.length >= 32)} onClick={() => { onSelect(i.symbol); onClose(); }}><InstrumentIcon symbol={i.symbol} /><span className="symbol-summary"><strong><SymbolMatch text={i.symbol} query={query} /></strong><span className="symbol-description"><span><SymbolMatch text={i.name} query={query} /></span><em className="symbol-kind-tag">{i.deltaSymbol ? 'PERPETUAL' : i.pair ? 'SPOT CRYPTO' : 'SAMPLE'}</em></span></span><span className="symbol-exchange-name">{i.deltaSymbol ? 'Delta India' : i.pair ? 'Kraken' : 'Sample'}</span>{adding && watchlist.includes(i.symbol) && <Check size={16} />}</button><span className="symbol-variants-placeholder" /><ExchangeAvatar name={i.deltaSymbol ? 'Delta India' : i.pair ? 'Kraken' : 'Sample'} provider={i.deltaSymbol ? 'delta-india' : i.pair ? 'kraken' : 'sample'} /></div>)}
      {!filtered.length && !shownGroups.length && cryptoCategory && <div className="empty-state">{loading||deltaRefreshing ? category==='Options'?'Loading active Delta contracts…':'Loading saved listings…' : category==='Options'?'No active option contracts match. Listings refresh automatically.':'No cached listings match. Try another symbol or refresh this exchange.'}</div>}
    </div>
    {!!errors.length && <div className="modal-footnote form-error" role="alert"><details><summary>{errors.length} catalogue updates failed; saved listings remain available</summary>{errors.map(error => <p key={error.provider}>{ENABLED_PROVIDERS.find(item => item.id === error.provider)?.name ?? error.provider}: {error.error}</p>)}</details></div>}
    {cryptoCategory&&<div className="modal-footnote exchange-search-status" role="status"><span>{loading ? 'Loading saved catalogue…' : listingCount.toLocaleString() + ' listings · ' + sources.length + '/' + (provider === 'all' ? ENABLED_PROVIDERS.length : 1) + ' exchanges cached'}{category==='Options'?' · Active contracts update every minute':oldest&&!loading ? ' · Updated ' + new Date(oldest).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : ''}{deltaRefreshing?' · Updating Delta listings…':''}{refreshing ? ' · Refreshing ' + progress.done + '/' + progress.total : ''}</span><button className="text-button" disabled={loading || refreshing} onClick={() => void refresh()}>{refreshing ? 'Refreshing…' : 'Refresh listings'}</button></div>}
  </Modal>;
}
export function IndicatorDialog({ selected, onToggle, onClose, locked = false, settings, onSettings, indicatorStyles, onIndicatorStyles, customScripts = [], selectedCustomScript = [], onToggleCustomScript, initialCategory = 'all', onAddStrategy, onViewStrategy, onNewScript, selectedStrategySources = [], showVolume, onToggleVolume }: { selected: Indicator[]; onToggle: (id: Indicator) => void; onClose: () => void; locked?: boolean; settings?: IndicatorInputs; onSettings?: (settings: IndicatorInputs) => void; indicatorStyles?: IndicatorStyleMap; onIndicatorStyles?: (styles: IndicatorStyleMap) => void; customScripts?: CustomScriptDocument[]; selectedCustomScript?: string[]; onToggleCustomScript?: (script: CustomScriptDocument) => Promise<void>; initialCategory?: 'all' | 'strategies'; onAddStrategy?: (script: CustomScriptDocument) => void; onViewStrategy?: (script: CustomScriptDocument) => void; onNewScript?: () => void; selectedStrategySources?: string[]; showVolume?: boolean; onToggleVolume?: () => void }) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<TechnicalIndicator | null>(null);
  const [category, setCategory] = useState<'all' | 'technicals' | 'scripts' | 'strategies' | 'community' | 'favorites' | 'invite-only'>(initialCategory);
  const [pendingCustomScript, setPendingCustomScript] = useState<string | null>(null);
  const [customScriptError, setCustomScriptError] = useState<string | null>(null);
  if (editing && onSettings) return <TechnicalIndicatorStyleDialog indicator={editing} value={settings} style={indicatorStyles} locked={locked} onSave={({ inputs, style }) => { if (inputs) onSettings(inputs); if (style && onIndicatorStyles) onIndicatorStyles(style); }} onClose={() => setEditing(null)} />;
  return <Modal title="Indicators, metrics & strategies" heading="Indicators, metrics, and strategies" onClose={onClose} wide className="indicator-dialog">
    <div className="search-field"><Search size={20} /><input autoFocus aria-label={category === 'strategies' ? 'Search strategies' : 'Search indicators'} placeholder={category === 'strategies' ? 'Search strategies' : 'Search indicators'} value={query} onChange={e => setQuery(e.target.value)} /></div>
    <div className="indicator-body"><aside><small>PERSONAL</small><button className={category === 'favorites' ? 'selected' : ''} aria-pressed={category === 'favorites'} onClick={() => setCategory('favorites')}><Star size={18}/>Favorites</button><button className={category === 'scripts' ? 'selected' : ''} aria-pressed={category === 'scripts'} onClick={() => setCategory('scripts')}><Code size={18} />My scripts</button><small>BUILT-IN</small><button className={category === 'technicals' ? 'selected' : ''} aria-pressed={category === 'technicals'} onClick={() => setCategory('technicals')}><SlidersHorizontal size={18} />Technicals</button><button className={category === 'strategies' ? 'selected' : ''} aria-pressed={category === 'strategies'} onClick={() => setCategory('strategies')}><CandlestickChart size={18} />Strategies</button><button className={category === 'all' ? 'selected' : ''} aria-pressed={category === 'all'} onClick={() => setCategory('all')}><Search size={18} />All indicators</button><small>COMMUNITY</small><button className={category === 'community' ? 'selected' : ''} aria-pressed={category === 'community'} onClick={() => setCategory('community')}><Users size={18}/>Community scripts</button><button className={category === 'invite-only' ? 'selected' : ''} aria-pressed={category === 'invite-only'} onClick={() => setCategory('invite-only')}><Code size={18}/>Invite-only scripts</button></aside><div className="indicator-results">
      <div className="indicator-list-tabs"><span className="pill selected">{category === 'strategies' ? 'Strategies' : 'Indicators'}</span></div><div className="indicator-list-heading">SCRIPT NAME</div>
      {category === 'strategies' && <StrategyExampleRows query={query} onAdd={onAddStrategy} onView={onViewStrategy} selectedSources={selectedStrategySources} locked={locked} />}
      {['scripts','strategies'].includes(category) && onAddStrategy && customScripts.filter(script => customScriptScriptKind(script.source) === 'strategy' && script.name.toLowerCase().includes(query.toLowerCase())).map(script => <div className="indicator-result-row" key={script.id}><button className="indicator-result" disabled={locked} onClick={() => onAddStrategy(script)} aria-pressed={selectedStrategySources.includes(script.source)}><span><strong>{script.name}</strong><small>Saved strategy</small></span></button>{onViewStrategy && <button className="indicator-result-settings" aria-label={'View source for ' + script.name} onClick={() => onViewStrategy(script)}><Code size={16} /></button>}</div>)}
      {['community','favorites','invite-only'].includes(category)&&<CommunityScriptRows query={query} scope={category==='favorites'?'favorites':'community'} access={category==='invite-only'?'invite-only':''}/>}
      {['all','scripts'].includes(category) && onNewScript && <div className="indicator-result-row"><button className="indicator-result" onClick={onNewScript}><span><strong>New Pine script</strong><small>Open the editor</small></span></button></div>}
      {['all','scripts'].includes(category) && onToggleCustomScript && customScripts.filter(script => customScriptScriptKind(script.source) !== 'strategy' && script.name.toLowerCase().includes(query.toLowerCase())).map(script => <div className="indicator-result-row" key={script.id}><button className="indicator-result" disabled={locked || !!pendingCustomScript} aria-pressed={selectedCustomScript.includes(script.id)} onClick={async () => { setPendingCustomScript(script.id); setCustomScriptError(null); try { await onToggleCustomScript(script); } catch (cause) { setCustomScriptError(cause instanceof Error ? cause.message : 'Could not load script.'); } finally { setPendingCustomScript(null); } }}><span><strong>{script.name}</strong></span>{pendingCustomScript === script.id ? <span>Compiling…</span> : selectedCustomScript.includes(script.id) && <Check size={16} />}</button></div>)}
      {onToggleVolume && ['all', 'technicals'].includes(category) && query.trim().toLowerCase().split(/\s+/).every(token => 'volume vol bar tick histogram'.includes(token)) && (
        <div className="indicator-result-row" key="VOLUME">
          <button className="indicator-result" title="Bar and tick volume histogram" disabled={locked} onClick={onToggleVolume} aria-pressed={!!showVolume}>
            <span><strong>Volume</strong></span>{showVolume && <Check size={16} />}
          </button>
        </div>
      )}
      {(Object.entries(INDICATOR_INFO) as [Indicator, typeof INDICATOR_INFO[Indicator]][]).filter(([id, info]) => ['all','scripts','technicals'].includes(category) && (category === 'all' || (category === 'scripts' ? id === 'VHATKAR' : id !== 'VHATKAR')) && `${id} ${info.name} ${info.detail}`.toLowerCase().includes(query.toLowerCase())).map(([id, info]) => <div key={id} className="indicator-result-row"><button className="indicator-result" title={info.detail} disabled={locked} onClick={() => onToggle(id)} aria-pressed={selected.includes(id)}>
        <span><strong>{info.name}</strong></span>{selected.includes(id) && <Check size={16} />}
      </button>{id !== 'VHATKAR' && selected.includes(id) && onSettings && <button className="indicator-result-settings" aria-label={`Configure ${id} inputs`} title="Indicator inputs" disabled={locked} onClick={() => setEditing(id)}><Settings size={17} /></button>}</div>)}
    </div></div>
    {customScriptError && <p className="modal-footnote form-error" role="alert">{customScriptError}</p>}
    <p className="modal-footnote">{category === 'strategies' ? 'View the source or add a strategy to this chart. Open Strategy Tester to change inputs and run a backtest.' : 'Calculated from chart history. Edit indicator inputs using the settings button beside an active indicator or its chart legend.'}</p>
  </Modal>;
}
export function AlertDialog({ symbol, price, mode, onClose, onCreated }: { symbol: string; price: number; mode: FeedMode; onClose: () => void; onCreated: () => void }) {
  const [metric, setMetric] = useState<AlertMetric>('price');
  const [condition, setCondition] = useState<AlertCondition>('cross_up');
  const [target, setTarget] = useState(String(Number(price.toFixed(instrumentPrecision(symbol, price)))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <Modal title={`Create alert on ${symbol}`} onClose={onClose}>
    <form className="form-body" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError(null);
      try {
        await requestJson('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, metric, condition, target: Number(target), mode }) });
        onCreated(); onClose();
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create alert'); }
      finally { setBusy(false); }
    }}>
      <div className="alert-symbol"><Bell size={22} /><div><strong>{symbol} · {alertMetricLabel(metric)} alert</strong><small>{metric === 'price' ? <>Current price: {formatInstrumentPrice(symbol, price)} {instrument(symbol).quoteCurrency ?? 'USD'}</> : 'Evaluated from the selected live exchange feed.'}</small></div><span className={`mode-badge ${mode}`}>{mode === 'demo' ? 'SAMPLE' : instrument(symbol).venueCode ?? (instrument(symbol).deltaSymbol ? 'DELTAIN' : 'KRAKEN')}</span></div>
      <label>Metric<select value={metric} onChange={e => { const next = e.target.value as AlertMetric; setMetric(next); setCondition(next === 'new_high' || next === 'new_low' || next === 'exchange_outage' ? 'above' : 'cross_up'); setTarget(next === 'new_high' || next === 'new_low' || next === 'exchange_outage' ? '1' : next === 'volume_spike' ? '2' : next === 'spread' || next === 'premium' || next === 'funding_rate' || next === 'open_interest_change' ? '0.1' : String(Number(price.toFixed(instrumentPrecision(symbol, price))))); }}><option value="price">Price</option><option value="spread">Order-book spread (%)</option><option value="premium">Cross-exchange premium (%)</option><option value="volume_spike">Five-minute volume multiple</option><option value="funding_rate">Funding rate (%)</option><option value="open_interest_change">Open-interest change (%)</option><option value="new_high">New 24h high</option><option value="new_low">New 24h low</option><option value="exchange_outage">Exchange feed outage</option></select></label>
      {!['new_high', 'new_low', 'exchange_outage'].includes(metric) && <label>Condition<select value={condition} onChange={e => setCondition(e.target.value as AlertCondition)}><option value="cross_up">Crossing up</option><option value="cross_down">Crossing down</option><option value="above">Greater than</option><option value="below">Less than</option></select></label>}
      {!['new_high', 'new_low', 'exchange_outage'].includes(metric) && <label>{alertThresholdLabel(metric, symbol)}<input autoFocus type="number" step="any" min="0.00000001" required value={target} onChange={e => setTarget(e.target.value)} /></label>}
      <div className="info-box">One-shot, server-side alert. It runs while the browser is closed when the alert worker is online. Exchange-only metrics require a live crypto symbol; unavailable feeds remain active until their next successful observation.</div>
      {mode === 'demo' && <p className="muted small">This alert watches synthetic hourly sample prices, not the real market.</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>{busy ? 'Creating…' : 'Create alert'}</button></div>
    </form>
  </Modal>;
}
function alertMetricLabel(metric: AlertMetric) { return ({ price: 'Price', spread: 'Spread', premium: 'Premium', volume_spike: 'Volume spike', funding_rate: 'Funding', open_interest_change: 'Open-interest change', new_high: 'New high', new_low: 'New low', exchange_outage: 'Feed outage' } as Record<AlertMetric, string>)[metric]; }
function alertThresholdLabel(metric: AlertMetric, symbol: string) { return metric === 'price' ? `Price (${instrument(symbol).quoteCurrency ?? 'USD'})` : metric === 'volume_spike' ? 'Minimum multiple (×)' : `${alertMetricLabel(metric)} threshold (%)`; }
export function SettingsDialog({ workspace, patch, onClose, tickCharts = false }: { workspace: Workspace; patch: (value: Partial<Workspace>) => void; onClose: () => void; tickCharts?: boolean }) {
  const [tab, setTab] = useState('Symbol');
  const [styleError, setStyleError] = useState<string|null>(null);
  const [changes, setChanges] = useState<Partial<Workspace>>({});
  const draft = { ...workspace, ...changes };
  const update = (value: Partial<Workspace>) => setChanges(previous => ({ ...previous, ...value }));
  const tabs = [{ name: 'Symbol', icon: CandlestickChart }, { name: 'Canvas', icon: Paintbrush }, { name: 'Drawings', icon: Pencil }, { name: 'Trading', icon: ShoppingCart }];
  return <Modal title="Chart settings" heading="Settings" onClose={onClose} className="settings-dialog">
    <div className="settings-body">
      <aside className="settings-sidebar" role="tablist" aria-label="Settings sections">{tabs.map(({ name, icon: Icon }) => <button key={name} id={'settings-tab-' + name} role="tab" aria-selected={tab === name} aria-controls="settings-content" onClick={() => setTab(name)} onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const next = tabs[(tabs.findIndex(item => item.name === tab) + (event.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length].name; setTab(next); document.getElementById('settings-tab-' + next)?.focus(); }
      }}><Icon size={20} strokeWidth={1.4} />{name}</button>)}</aside>
      <div className="settings-content form-body" role="tabpanel" id="settings-content" aria-labelledby={'settings-tab-' + tab}>
        {tab === 'Symbol' && <>
          <h3>CHART TYPE</h3>
          <div className="settings-field"><span>Chart style</span><ToolbarChoice label="Chart style" className="field-choice" value={draft.chartType} choices={CHART_TYPE_CHOICES} tickCharts={tickCharts} onChange={value => update({ chartType: value as Workspace['chartType'] })} /></div>
          <ChartStyleFields type={draft.chartType} value={draft.chartStyleSettings??DEFAULT_CHART_STYLE} onChange={chartStyleSettings=>update({chartStyleSettings})}/>
          <h3>VOLUME AND INDICATORS</h3>
          <label className="checkbox-row"><span>Show volume pane</span><input type="checkbox" disabled={!!workspace.indicatorsLocked} checked={draft.showVolume} onChange={event => update({ showVolume: event.target.checked })} /></label>
          <label className="checkbox-row"><span>Overlay volume on price chart</span><input type="checkbox" disabled={!!workspace.indicatorsLocked} checked={draft.volumeOverlay !== false} onChange={event => update({ volumeOverlay: event.target.checked })} /></label>
          <label className="checkbox-row"><span>Show indicators</span><input aria-label="Show chart indicators" type="checkbox" checked={!draft.indicatorsHidden} onChange={event => update({ indicatorsHidden: !event.target.checked })} /></label>
          <h3>TIMEZONE</h3>
          <div className="settings-field"><span>Chart timezone</span><ToolbarChoice label="Chart timezone" className="field-choice" value={draft.timezone ?? 'UTC'} choices={[{ value: 'UTC', label: 'UTC' }, { value: 'Asia/Kolkata', label: 'UTC+5:30' }]} onChange={value => update({ timezone: value as Workspace['timezone'] })} /></div>
        </>}
        {tab === 'Canvas' && <>
          <h3>GRID LINES</h3><label className="checkbox-row"><span>Show chart grid</span><input type="checkbox" checked={draft.showGrid} onChange={event => update({ showGrid: event.target.checked })} /></label>
          <h3>CURSOR</h3><div className="settings-field"><span>Cursor</span><ToolbarChoice label="Chart cursor" className="field-choice" value={draft.cursorMode ?? 'cross'} choices={[{ value: 'cross', label: 'Crosshair' }, { value: 'dot', label: 'Dot' }, { value: 'arrow', label: 'Arrow' }, { value: 'demonstration', label: 'Demonstration' }, { value: 'magic', label: 'Magic' }, { value: 'eraser', label: 'Eraser' }]} onChange={value => update({ cursorMode: value as Workspace['cursorMode'] })} /></div>
        </>}
        {tab === 'Drawings' && <>
          <h3>VISIBILITY</h3><label className="checkbox-row"><span>Show drawings</span><input aria-label="Show chart drawings" type="checkbox" checked={!draft.drawingsHidden} onChange={event => update({ drawingsHidden: !event.target.checked })} /></label>
          <h3>SNAPPING</h3><div className="settings-field"><span>Magnet</span><ToolbarChoice label="Chart magnet" className="field-choice" value={draft.drawingMagnetMode ?? (draft.drawingMagnet ? 'strong' : 'off')} choices={[{ value: 'off', label: 'Off' }, { value: 'weak', label: 'Weak' }, { value: 'strong', label: 'Strong' }]} onChange={value => update({ drawingMagnetMode: value as Workspace['drawingMagnetMode'], drawingMagnet: value !== 'off' })} /></div>
        </>}
        {tab === 'Trading' && <>
          <h3>PAPER TRADING</h3><label className="checkbox-row"><span>Show paper positions and orders</span><input aria-label="Show paper positions" type="checkbox" checked={!draft.positionsHidden} onChange={event => update({ positionsHidden: !event.target.checked })} /></label>
        </>}
      </div>
    </div>
    {styleError&&<p className="form-error modal-footnote" role="alert">{styleError}</p>}
    <footer className="settings-footer"><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" onClick={() => { try { patch({...changes,...(changes.chartStyleSettings?{chartStyleSettings:parseChartStyleSettings(changes.chartStyleSettings)}:{})}); onClose(); } catch(e) {setStyleError(e instanceof Error?e.message:'Invalid chart settings');} }}>Ok</button></footer>
  </Modal>;
}
export function AccountDialog({ user, onClose, onLogout }: { user: User; onClose: () => void; onLogout: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <Modal title="Your account" onClose={onClose} className="account-profile-dialog"><div className="form-body">
    <div className="profile-heading"><span className="profile-avatar" aria-hidden="true">{user.displayName.trim().slice(0,1).toUpperCase()||user.username.slice(0,1).toUpperCase()}</span><div><span className="page-eyebrow">YOUR WORKSPACE</span><h3>{user.displayName}</h3><span className="muted">@{user.username}</span></div></div>
    <a className="profile-public-link" href="/docs"><Code size={19}/><span><strong>Community documentation</strong><small>Learn about local-first workspaces and public data sources</small></span><ArrowRight size={17}/></a>
    <div className="profile-privacy-note"><ShieldCheck size={22}/><div><strong>Private by default</strong><p>Your workspace, watchlists, drawings, notes, paper positions and price alerts are private to this account.</p></div></div>
    <p className="muted small profile-security-note">Community edition does not collect exchange API credentials or provide real-money trading.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Close</button><button className="primary-button" disabled={busy} onClick={async () => {
      setBusy(true); setError(null);
      try { await onLogout(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign-out failed'); setBusy(false); }
    }}>{busy ? 'Signing out…' : 'Sign out'}</button></div>
  </div></Modal>;
}
export function HelpDialog({ onClose }: { onClose: () => void }) {
  return <Modal title="Welcome to FirstChartView" onClose={onClose}><div className="form-body">
    <p>An independent, open-source crypto chart workspace.</p>
    <h3>Keyboard shortcuts</h3><dl className="shortcut-list"><div><dt>Search symbols</dt><dd><kbd>⌘ / Ctrl K</kbd></dd></div><div><dt>Indicators</dt><dd><kbd>/</kbd></dd></div><div><dt>Undo / redo drawings</dt><dd><kbd>⌘ / Ctrl Z</kbd><kbd>Shift Z</kbd></dd></div><div><dt>Delete selected drawing</dt><dd><kbd>Delete</kbd></dd></div><div><dt>Cancel drawing</dt><dd><kbd>Esc</kbd></dd></div></dl>
    <p className="muted small">Trendlines, rectangles and Fibonacci drawings need two chart clicks. Select a drawing and drag its circular handles to edit it.</p>
    <h3>Market data</h3><p className="muted small">Live crypto uses Kraken spot and Delta India perpetual WebSocket updates. REST history is refreshed for reconnect backfill. Only live crypto exchange data is shown. Replay freezes history and calculates indicators from its visible bars.</p>
    <div className="attribution">TradingView Lightweight Charts™<br />Copyright (с) 2025 TradingView, Inc.<br /><a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">tradingview.com <ExternalLink size={12} /></a></div>
  </div></Modal>;
}
