/* Public market data only. No account IDs, API keys, trading methods or private
 * broker credentials are accepted. The pinned CCXT bundle retains its license. */
const originalFetch = self.fetch.bind(self);
self.fetch = (input, options = {}) => originalFetch(input, {...options, credentials:'omit', referrerPolicy:'no-referrer'});
const exchanges = new Map(), streams = new Map(), activeRequests = new Set(), cancelled = new Set();
let allowed = new Set(), initialized = false, jobs = 0;
const queue = [];
function errorText(error) {return String(error?.message ?? 'Exchange unavailable.').slice(0,300);}
function emit(key,event) {self.postMessage({type:'stream',key,event});}
function validate(market) {
  if(!initialized || !market || !allowed.has(market.provider) || ['equity','index'].includes(market.assetClass) || !/^[A-Z0-9_.-]{1,30}\/[A-Z0-9_.-]{1,30}(?::[A-Z0-9_.-]{1,40})?$/.test(market.exchangeSymbol) || market.key!==market.provider+':'+market.exchangeSymbol)throw new Error('Unsupported public exchange selection.');
  if(market.type==='option'){
    const match=/^([A-Z0-9_.-]+)\/([A-Z0-9_.-]+):([A-Z0-9_.]+)-(\d{6})-(\d+(?:\.\d+)?)-(C|P|M)$/.exec(market.exchangeSymbol);
    if(!['delta','delta-india'].includes(market.provider)||!match||!Number.isFinite(market.expiry)||market.expiry<=Date.now()||market.active===false)throw new Error('Option contract is expired or missing live metadata.');
    const [,base,quote,settle,date,strike,kind]=match,expected=(kind==='M'?'MV':kind)+'-'+base+'-'+strike+'-'+date.slice(4,6)+date.slice(2,4)+date.slice(0,2);
    if(market.base!==base||market.quote!==quote||market.settle!==settle||market.nativeId!==expected)throw new Error('Invalid option contract identity.');
  }

}
async function acquire(market) {
  validate(market);let entry=exchanges.get(market.provider);
  if(!entry){
    const id=market.provider==='delta-india'?'delta':market.provider,Class=self.ccxt.pro[id]??self.ccxt[id];
    if(!Class)throw new Error('Browser adapter unavailable for this exchange.');
    const exchange=new Class({enableRateLimit:true,timeout:5000,maxRetriesOnFailure:0,...(market.provider==='delta-india'?{urls:{api:{public:'https://api.india.delta.exchange',private:'https://api.india.delta.exchange'}}}:{})});
    exchange.has.fetchCurrencies=false;
    if(market.provider==='delta-india')exchange.timeframes=Object.fromEntries(Object.entries(exchange.timeframes??{}).filter(([frame])=>['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d','1w'].includes(frame)));
    entry={exchange,refs:0,used:Date.now(),ready:['delta','delta-india'].includes(market.provider)&&market.nativeId?Promise.resolve():exchange.loadMarkets()};exchanges.set(market.provider,entry);
  }
  clearTimeout(entry.idle);entry.refs++;entry.used=Date.now();let released=false;
  const release=()=>{
    if(released)return;released=true;entry.refs--;entry.used=Date.now();
    if(!entry.refs)entry.idle=setTimeout(()=>{if(!entry.refs&&exchanges.get(market.provider)===entry){exchanges.delete(market.provider);void entry.exchange.close().catch(()=>{});}},30000);
    const idle=[...exchanges].filter(([,value])=>!value.refs).sort((a,b)=>a[1].used-b[1].used);
    while(exchanges.size>8&&idle.length){const [id,value]=idle.shift();clearTimeout(value.idle);exchanges.delete(id);void value.exchange.close().catch(()=>{});}
  };
  try{await entry.ready;
    if(['delta','delta-india'].includes(market.provider)&&market.nativeId){
      if(!/^[A-Z0-9_.-]{1,100}$/.test(market.nativeId))throw new Error('Invalid native market identity.');
      const seeded={id:market.nativeId,symbol:market.exchangeSymbol,base:market.base,quote:market.quote,settle:market.settle,baseId:market.base,quoteId:market.quote,settleId:market.settle,type:market.type,spot:market.type==='spot',swap:market.type==='swap',future:market.type==='future',option:market.type==='option',contract:market.type!=='spot',linear:market.settle===market.quote,inverse:false,active:market.active!==false,expiry:market.expiry,strike:market.strike,optionType:market.optionType,contractSize:market.contractSize??1,precision:{price:10**-(market.pricePrecision??2),amount:1},info:{}};
      entry.exchange.setMarkets([...Object.values(entry.exchange.markets??{}).filter(value=>value.symbol!==seeded.symbol),seeded]);
    }
    const resolved=entry.exchange.market(market.exchangeSymbol);if(!resolved||resolved.active===false||resolved.option&&market.type!=='option')throw new Error('Public market is unavailable.');return {exchange:entry.exchange,market:resolved,release};}
  catch(error){if(exchanges.get(market.provider)===entry){exchanges.delete(market.provider);void entry.exchange.close().catch(()=>{});}release();throw error;}
}
function decodeCandles(rows, allowZero=false) {
  if(!Array.isArray(rows))throw new Error('Invalid public candles.');const result=new Map();
  for(const row of rows){if(!Array.isArray(row)||row.length<6)throw new Error('Invalid public candle.');const candle={time:Number(row[0])/1000,open:Number(row[1]),high:Number(row[2]),low:Number(row[3]),close:Number(row[4]),volume:Number(row[5])};
    if(!Object.values(candle).every(Number.isFinite)||candle.time<=0||(allowZero?Math.min(candle.open,candle.close,candle.low)<0:Math.min(candle.open,candle.close,candle.low)<=0)||candle.high<Math.max(candle.open,candle.close)||candle.low>Math.min(candle.open,candle.close)||candle.volume<0)throw new Error('Invalid public candle values.');result.set(candle.time,candle);}
  return [...result.values()].sort((a,b)=>a.time-b.time);
}
function decodeQuote(symbol,ticker,allowZero=false) {
  const price=ticker.last??ticker.close??(ticker.bid>0&&ticker.ask>0?(ticker.bid+ticker.ask)/2:undefined);
  if(!Number.isFinite(price)||(allowZero?price<0:price<=0))throw new Error('Public ticker has no price.');
  const hasOpen=Number.isFinite(ticker.open)&&ticker.open>0,hasChange=Number.isFinite(ticker.percentage)&&ticker.percentage>-100;
  const open=hasOpen?ticker.open:hasChange?price/(1+ticker.percentage/100):price;
  return {symbol,price,open,high:ticker.high??price,low:ticker.low??price,volume:ticker.baseVolume??0,change:open>0?(price/open-1)*100:0,...(ticker.bid>0?{bid:ticker.bid}:{}),...(ticker.ask>0?{ask:ticker.ask}:{}),changeAvailable:open>0&&(hasOpen||hasChange),rangeAvailable:Number.isFinite(ticker.high)&&Number.isFinite(ticker.low),volumeAvailable:Number.isFinite(ticker.baseVolume)};
}
function reference(selection,handle) {
  const market=handle.market,precision=market.precision?.price;
  const decimals=typeof precision==='number'?(handle.exchange.precisionMode===self.ccxt.DECIMAL_PLACES?precision:Math.max(0,Math.ceil(-Math.log10(precision)))):undefined;
  return {...selection,nativeId:market.id,...(Number.isFinite(decimals)?{pricePrecision:Math.min(12,decimals)}:{})};
}
async function request(message) {
  const handle=await acquire(message.market);
  try{
    if(cancelled.has(message.id))return;
    if(message.kind==='resolve')return {market:reference(message.market,handle),timeframes:handle.exchange.timeframes??{}};
    if(message.kind==='ticker')return decodeQuote(message.market.key,await handle.exchange.fetchTicker(message.market.exchangeSymbol),message.market.type==='option');
    if(message.kind==='candles'){
      if(typeof message.timeframe!=='string'||!Object.hasOwn(handle.exchange.timeframes??{},message.timeframe)||!Number.isInteger(message.limit)||message.limit<1||message.limit>2000||message.since!==undefined&&(!Number.isFinite(message.since)||message.since<0))throw new Error('Invalid public candle request.');
      return decodeCandles(await handle.exchange.fetchOHLCV(message.market.exchangeSymbol,message.timeframe,message.since,message.limit),message.market.type==='option').filter(candle=>!message.market.expiry||candle.time*1000<message.market.expiry);
    }
    throw new Error('Unsupported public data operation.');
  }finally{handle.release();}
}
function drain() {
  while(jobs<4&&queue.length){const message=queue.shift();if(cancelled.has(message.id)){cancelled.delete(message.id);activeRequests.delete(message.id);continue;}jobs++;
    void request(message).then(result=>{if(!cancelled.has(message.id))self.postMessage({type:'result',id:message.id,result});}).catch(error=>{if(!cancelled.has(message.id))self.postMessage({type:'error',id:message.id,error:errorText(error)});}).finally(()=>{jobs--;cancelled.delete(message.id);activeRequests.delete(message.id);drain();});}
}
async function watch(message,state) {
  let attempts=0;
  while(!state.stopped){let handle;
    try{
      handle=await acquire(message.market);if(state.stopped)break;
      const method=message.interval===null?'watchTicker':'watchOHLCV';
      if(!handle.exchange.has[method]||typeof handle.exchange[method]!=='function'||message.interval!==null&&!Object.hasOwn(handle.exchange.timeframes??{},message.timeframe)){emit(message.key,{type:'status',status:'polling'});return;}
      const unwatch=message.interval===null?'unWatchTicker':'unWatchOHLCV';state.unwatch=()=>handle.exchange.has[unwatch]?message.interval===null?handle.exchange[unwatch](message.market.exchangeSymbol):handle.exchange[unwatch](message.market.exchangeSymbol,message.timeframe):Promise.resolve();
      while(!state.stopped){
        const started=Date.now();let update;
        if(message.interval===null){const ticker=await handle.exchange.watchTicker(message.market.exchangeSymbol);update={kind:'quote',symbol:message.market.key,quote:decodeQuote(message.market.key,ticker,message.market.type==='option'),eventTime:Date.now(),receivedAt:Date.now()};}
        else{const rows=decodeCandles(await handle.exchange.watchOHLCV(message.market.exchangeSymbol,message.timeframe),message.market.type==='option');const candle=rows.at(-1);if(!candle)throw new Error('No streamed public candle.');update={kind:'candle',symbol:message.market.key,candle,eventTime:Date.now(),receivedAt:Date.now()};}
        if(state.stopped)break;
        const signature=JSON.stringify(update.kind==='quote'?update.quote:update.candle);
        if(signature!==state.signature||Date.now()-state.sentAt>=1000){state.signature=signature;state.sentAt=Date.now();emit(message.key,{type:'update',update});}
        attempts=0;if(Date.now()-started<50)await new Promise(resolve=>setTimeout(resolve,50));
      }
    }catch(error){if(!state.stopped){emit(message.key,{type:'status',status:'reconnecting',error:errorText(error)});await new Promise(resolve=>{state.wake=resolve;state.retry=setTimeout(resolve,Math.min(30000,1000*2**Math.min(attempts++,5)));});}}
    finally{handle?.release();state.unwatch=undefined;clearTimeout(state.retry);state.retry=undefined;state.wake=undefined;}
  }
}
self.onmessage=event=>{
  const message=event.data;if(!message||typeof message!=='object')return;
  if(message.type==='init'){
    try{allowed=new Set((Array.isArray(message.providers)?message.providers:[]).filter(id=>typeof id==='string'&&/^[a-z0-9-]+$/.test(id)&&!['alpaca','alpaca-stocks'].includes(id)));importScripts('/vendor/ccxt-4.5.93.browser.min.js');if(self.ccxt.version!=='4.5.93'||!self.ccxt.pro)throw new Error('Browser CCXT version mismatch.');initialized=true;self.postMessage({type:'ready'});}
    catch(error){self.postMessage({type:'fatal',error:errorText(error)});}return;
  }
  if(message.type==='request'){
    if(!Number.isSafeInteger(message.id)||activeRequests.size>=64){self.postMessage({type:'error',id:message.id,error:'Browser exchange queue is full.'});return;}
    activeRequests.add(message.id);queue.push(message);drain();
  }else if(message.type==='cancel'){if(activeRequests.has(message.id))cancelled.add(message.id);}
  else if(message.type==='subscribe'){
    try{validate(message.market);if(typeof message.key!=='string'||message.key!==message.market.key+'|'+(message.interval??'ticker')||message.interval!==null&&!/^(?:[1-9][0-9]{0,5}|[1-9][0-9]?M)$/.test(message.interval))throw new Error('Invalid public stream topic.');if(streams.has(message.key))return;if(streams.size>=128)throw new Error('Too many public browser subscriptions.');const state={stopped:false,sentAt:0};streams.set(message.key,state);emit(message.key,{type:'status',status:'connecting'});void watch(message,state);}
    catch(error){emit(message.key,{type:'status',status:'reconnecting',error:errorText(error)});}
  }else if(message.type==='unsubscribe'){
    const state=streams.get(message.key);if(!state)return;state.stopped=true;streams.delete(message.key);clearTimeout(state.retry);state.wake?.();void state.unwatch?.().catch(()=>{});
  }
};
