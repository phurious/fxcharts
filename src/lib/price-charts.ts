import type { Candle, ChartStyleSettings, ChartType } from './types';

export const DEFAULT_CHART_STYLE: ChartStyleSettings = { boxMode: 'atr', boxSize: 1, atrPeriod: 14, reversalBoxes: 3, breakLines: 3, rowSize: 0, tpoMinutes: 30, sessionStartMinute: 0, sessionDurationMinutes: 1440, valueArea: 70 };
const bounds = { boxSize: [1e-10, 1e12], atrPeriod: [1, 200], reversalBoxes: [1, 20], breakLines: [1, 20], rowSize: [0, 1e12], tpoMinutes: [1, 1440], sessionStartMinute: [0, 1439], sessionDurationMinutes: [1, 1440], valueArea: [1, 100] } as const;
export function parseChartStyleSettings(input: unknown): ChartStyleSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid chart style settings');
  const value = input as Partial<ChartStyleSettings>, result = { ...DEFAULT_CHART_STYLE };
  if (value.boxMode !== undefined) { if (!['atr','fixed','percent'].includes(value.boxMode)) throw new Error('Invalid box sizing method'); result.boxMode = value.boxMode; }
  for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) {
    const n = value[key]; if (n === undefined) continue; const [min,max] = bounds[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max || !['boxSize','rowSize','valueArea'].includes(key) && !Number.isInteger(n)) throw new Error(`Invalid chart setting: ${key}`);
    result[key] = n;
  }
  return result;
}
export function chartBoxSize(candles: Candle[], settings: ChartStyleSettings): number {
  const first = candles[0]?.close ?? 1;
  if (settings.boxMode === 'fixed') return settings.boxSize;
  if (settings.boxMode === 'percent') return first * settings.boxSize / 100;
  // Seed from the first period in the loaded window, so extending the live tail
  // cannot repaint completed historical bricks by changing their box size.
  const seed = candles.slice(0, settings.atrPeriod);
  const atr = seed.reduce((sum,c,i) => sum + Math.max(c.high-c.low, Math.abs(c.high-(seed[i-1]?.close ?? c.open)), Math.abs(c.low-(seed[i-1]?.close ?? c.open))),0) / Math.max(1,seed.length);
  return Math.max(atr * settings.boxSize, first * .0001, 1e-10);
}
const clean = (price: number) => Number(price.toPrecision(14));
const bar = (source: Candle, open: number, close: number): Candle => ({ time: source.time, sourceTime: source.time, sourceEndTime: source.time, open:clean(open),close:clean(close),high:clean(Math.max(open,close)),low:clean(Math.min(open,close)),volume:0 });
const MAX_BARS = 50000;
function checkBudget(n: number) { if(n > MAX_BARS) throw new Error('Box size creates more than 50,000 price bars. Increase the box size.'); }

function bricks(candles: Candle[], size: number, reversal: number): Candle[] {
  const result: Candle[] = []; if(!candles.length) return result;
  let last = candles[0].close, direction = 0, pendingVolume = candles[0].volume;
  for(let i=1;i<candles.length;i++){
    const c=candles[i]; pendingVolume += c.volume; const delta=c.close-last, sign=Math.sign(delta);
    if(!sign || Math.abs(delta)+size*1e-9 < size*(direction && sign !== direction ? reversal : 1)) continue;
    const count = Math.floor((Math.abs(delta)+size*1e-9)/size) - (direction && sign !== direction ? reversal-1 : 0);
    checkBudget(result.length+count);
    const firstOpen = last + (direction && sign !== direction ? sign*size*(reversal-1) : 0);
    // Multiple bricks share one real source timestamp. Give them stable,
    // unique chart times inside its first second, independent of the number
    // of live bricks and of whether the next source candle has arrived.
    for(let j=0;j<count;j++){ const next=bar(c,firstOpen+sign*size*j,firstOpen+sign*size*(j+1)); next.time=c.time+j/MAX_BARS; next.volume=pendingVolume/count; result.push(next); }
    last=result.at(-1)!.close; direction=sign; pendingVolume=0;
  }
  return result;
}
function lineBreak(candles: Candle[], lines: number): Candle[] {
  const result:Candle[]=[]; if(!candles.length) return result; let last=candles[0].close, direction=0, volume=candles[0].volume;
  for(const c of candles.slice(1)){
    volume+=c.volume; const recent=result.slice(-lines);
    const low=recent.length?Math.min(...recent.map(c=>c.low)):last, high=recent.length?Math.max(...recent.map(c=>c.high)):last;
    const sign=c.close>high?1:c.close<low?-1:0;
    if(!sign) continue; const open=direction && sign!==direction ? result.at(-1)!.open:last;
    result.push({...bar(c,open,c.close),volume}); last=c.close; direction=sign; volume=0; checkBudget(result.length);
  }
  return result;
}
function pointFigure(candles:Candle[],size:number,reversal:number):Candle[]{
  const result:Candle[]=[]; if(!candles.length) return result; const origin=candles[0].close;
  let level=0, direction=0, pending=candles[0].volume;
  for(const c of candles.slice(1)){
    pending+=c.volume; const target=c.close>=origin?Math.floor((c.close-origin)/size+1e-9):Math.ceil((c.close-origin)/size-1e-9), delta=target-level, sign=Math.sign(delta);
    if(!sign || Math.abs(delta)<(direction && sign!==direction?reversal:1)) continue;
    const continuing=direction===sign, column=continuing?result.at(-1)!:bar(c,origin+level*size,origin+target*size);
    if(!continuing){column.boxes=[]; result.push(column);}
    const from=level+sign; for(let box=from;sign>0?box<=target:box>=target;box+=sign){checkBudget((column.boxes?.length ?? 0)+1);column.boxes!.push(clean(origin+box*size));}
    column.close=clean(origin+target*size);column.high=Math.max(column.open,column.close);column.low=Math.min(column.open,column.close);column.volume+=pending;column.sourceEndTime=c.time;
    level=target;direction=sign;pending=0;checkBudget(result.length);
  }
  return result;
}
function kagi(candles:Candle[],reversal:number):Candle[]{
  const result:Candle[]=[]; if(!candles.length) return result; let last=candles[0].close, direction=0, thick=false, shoulder=Infinity, waist=-Infinity, volume=candles[0].volume;
  for(const c of candles.slice(1)){
    volume+=c.volume;const sign=Math.sign(c.close-last);if(!sign)continue;
    const reversing=direction!==0&&sign!==direction;
    if(reversing&&Math.abs(c.close-last)<reversal)continue;
    if(direction&&sign!==direction){if(direction>0)shoulder=last;else waist=last;}
    if(!direction||reversing){result.push({...bar(c,last,c.close),kagiSegments:[]});direction=sign;}
    const leg=result.at(-1)!;if(!leg)continue;
    // A shoulder/waist break changes yang/yin width at that exact price.
    const threshold=direction>0&&!thick?shoulder:direction<0&&thick?waist:NaN;
    if(Number.isFinite(threshold)&&(direction>0?c.close>threshold&&last<=threshold:c.close<threshold&&last>=threshold)){
      leg.kagiSegments!.push({from:last,to:threshold,thick});thick=!thick;leg.kagiSegments!.push({from:threshold,to:c.close,thick});
    }else leg.kagiSegments!.push({from:last,to:c.close,thick});
    leg.close=c.close;leg.high=Math.max(leg.open,c.close);leg.low=Math.min(leg.open,c.close);leg.volume+=volume;leg.sourceEndTime=c.time;volume=0;last=c.close;checkBudget(result.length);
  }
  return result;
}
export function priceChartData(candles:Candle[],type:ChartType,settings:ChartStyleSettings=DEFAULT_CHART_STYLE,_stepSeconds=60):Candle[]{
  if(!candles.length)return [];const size=chartBoxSize(candles,settings);
  switch(type){case 'renko':return bricks(candles,size,2);case 'range':return bricks(candles,size,1);case 'line-break':return lineBreak(candles,settings.breakLines);case 'point-figure':return pointFigure(candles,size,settings.reversalBoxes);case 'kagi':return kagi(candles,size);default:return candles;}
}
