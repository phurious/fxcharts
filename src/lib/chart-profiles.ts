import type { Candle, ChartStyleSettings, PublicTrade } from './types';
export type ProfileCell = { price: number; buy: number; sell: number; unknown: number; letters: string[]; value: number };
export type SessionProfile = { start: number; end: number; cells: ProfileCell[]; poc: number; valueLow: number; valueHigh: number; rowSize: number };
export type ProfileBar = Candle & { footprint?: ProfileCell[]; profile?: SessionProfile; rowSize?: number };
const MAX_ROWS=200;
const cell=(index:number,size:number):ProfileCell=>({price:Number((index*size).toPrecision(14)),buy:0,sell:0,unknown:0,letters:[],value:0});
export function profileRowSize(candles:Candle[],settings:ChartStyleSettings,targetRows=24):number {
  if(settings.rowSize>0)return settings.rowSize;
  if(!candles.length)return 1;const low=candles.reduce((v,c)=>Math.min(v,c.low),Infinity),high=candles.reduce((v,c)=>Math.max(v,c.high),-Infinity);
  const raw=Math.max((high-low)/targetRows,(candles[0]?.close??1)*.00001,1e-10), exponent=10**Math.floor(Math.log10(raw));
  return Math.ceil(raw/exponent)*exponent;
}
export function sessionStart(time:number,settings:ChartStyleSettings,offset=0):number {return Math.floor((time+offset-settings.sessionStartMinute*60)/86400)*86400+settings.sessionStartMinute*60-offset;}
export function valueArea(cells:ProfileCell[],percentage:number):{poc:number;valueLow:number;valueHigh:number}{
  if(!cells.length)return {poc:0,valueLow:0,valueHigh:0};
  let index=0;for(let i=1;i<cells.length;i++)if(cells[i].value>cells[index].value)index=i;
  let low=index,high=index,total=cells[index].value;const target=cells.reduce((s,c)=>s+c.value,0)*percentage/100;
  while(total<target&&(low>0||high<cells.length-1)){
    const below=low>0?cells[low-1].value:-1,above=high<cells.length-1?cells[high+1].value:-1;
    if(above>below){high++;total+=cells[high].value;}else{low--;total+=cells[low].value;}
  }
  return {poc:cells[index].price,valueLow:cells[low].price,valueHigh:cells[high].price};
}
function checkRows(size:number){if(size>MAX_ROWS)throw new Error('More than 200 price rows. Increase the price row size or choose Auto.');}
function sorted(rows:Map<number,ProfileCell>):ProfileCell[]{return [...rows.values()].sort((a,b)=>a.price-b.price);}
export function footprintData(candles:Candle[],trades:PublicTrade[],settings:ChartStyleSettings,stepSeconds:number):ProfileBar[]{
  const result:ProfileBar[]=candles.map(c=>({...c,footprint:[]})),size=profileRowSize(candles.slice(-32),settings),rows=new Map<number,Map<number,ProfileCell>>();
  for(const trade of trades){
    const time=trade.time/1000;let low=0,high=candles.length;while(low<high){const mid=(low+high)>>>1;if(candles[mid].time<=time)low=mid+1;else high=mid;}
    const index=low-1;if(index<0||time>=candles[index].time+stepSeconds)continue;
    const priceIndex=Math.floor(trade.price/size+1e-9);let bucket=rows.get(index);if(!bucket){bucket=new Map();rows.set(index,bucket);}
    const row=bucket.get(priceIndex)??cell(priceIndex,size);
    if(trade.side==='buy')row.buy+=trade.amount;else if(trade.side==='sell')row.sell+=trade.amount;else row.unknown+=trade.amount;
    row.value+=trade.amount;bucket.set(priceIndex,row);checkRows(bucket.size);
  }
  for(const [index,bucket]of rows){result[index].footprint=sorted(bucket);result[index].rowSize=size;}return result;
}
export function sessionProfileData(candles:Candle[],trades:PublicTrade[],settings:ChartStyleSettings,kind:'tpo'|'session-volume-profile',stepSeconds:number,offset=0):ProfileBar[]{
  const duration=settings.sessionDurationMinutes*60,period=Math.max(settings.tpoMinutes*60,stepSeconds),sessions=new Map<number,Map<number,ProfileCell>>();
  let size=profileRowSize(candles.slice(-Math.max(1,Math.ceil(duration/stepSeconds)*2)),settings);
  if(settings.rowSize===0){
    const ranges=new Map<number,{low:number;high:number}>();
    for(const c of candles){const start=sessionStart(c.time,settings,offset);if(c.time>=start+duration)continue;const range=ranges.get(start)??{low:c.low,high:c.high};range.low=Math.min(range.low,c.low);range.high=Math.max(range.high,c.high);ranges.set(start,range);}
    size=Math.max(size,...[...ranges.values()].map(r=>(r.high-r.low)/180));
  }
  const get=(time:number)=>{const start=sessionStart(time,settings,offset);if(time>=start+duration)return null;let rows=sessions.get(start);if(!rows){rows=new Map();sessions.set(start,rows);}return {start,rows};};
  if(kind==='tpo'){
    for(const c of candles){
      const group=get(c.time);if(!group)continue;
      const from=Math.floor(c.low/size+1e-9),to=Math.floor(c.high/size+1e-9);checkRows(to-from+1);
      const slot=Math.floor((c.time-group.start)/period),letter='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[slot%52]+(slot>=52?String(Math.floor(slot/52)):'');
      for(let index=from;index<=to;index++){const row=group.rows.get(index)??cell(index,size);if(!row.letters.includes(letter)){row.letters.push(letter);row.value++;}group.rows.set(index,row);}checkRows(group.rows.size);
    }
  }else{
    const first=candles[0]?.time??Infinity,last=(candles.at(-1)?.time??-Infinity)+stepSeconds;
    for(const trade of trades){const time=trade.time/1000;if(time<first||time>=last)continue;const group=get(time);if(!group)continue;
      const index=Math.floor(trade.price/size+1e-9),row=group.rows.get(index)??cell(index,size);row.value+=trade.amount;
      if(trade.side==='buy')row.buy+=trade.amount;else if(trade.side==='sell')row.sell+=trade.amount;else row.unknown+=trade.amount;group.rows.set(index,row);checkRows(group.rows.size);
    }
  }
  const profiles=new Map<number,SessionProfile>();for(const [start,rows]of sessions){const cells=sorted(rows);profiles.set(start,{start,end:start+duration,cells,rowSize:size,...valueArea(cells,settings.valueArea)});}
  return candles.map(c=>{const start=sessionStart(c.time,settings,offset);return {...c,profile:c.time<start+duration?profiles.get(start):undefined};});
}
