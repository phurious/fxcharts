import { customSeriesDefaultOptions, type CustomData, type CustomSeriesWhitespaceData, type ICustomSeriesPaneRenderer, type ICustomSeriesPaneView, type PaneRendererCustomData, type Time } from 'lightweight-charts';
import type { ProfileBar } from '@/lib/chart-profiles';
type Bar=CustomData<Time>&Omit<ProfileBar,'time'>;
export class AdvancedChartSeries implements ICustomSeriesPaneView<Time,Bar>{
  private data:PaneRendererCustomData<Time,Bar>|null=null;
  constructor(private kind:'kagi'|'point-figure'|'volume-footprint'|'tpo'|'session-volume-profile'){}
  update(data:PaneRendererCustomData<Time,Bar>){this.data=data;}
  defaultOptions(){return {...customSeriesDefaultOptions,color:'#2962ff'};}
  isWhitespace(bar:Bar|CustomSeriesWhitespaceData<Time>):bar is CustomSeriesWhitespaceData<Time>{return !('close'in bar);}
  priceValueBuilder(bar:Bar){const cells=bar.footprint??bar.profile?.cells??[];return [...cells.flatMap(c=>[c.price,c.price+(bar.rowSize??bar.profile?.rowSize??0)]),bar.high,bar.low,bar.close];}
  destroy(){this.data=null;}
  renderer():ICustomSeriesPaneRenderer{return {draw:(target,convert)=>{
    const data=this.data;if(!data?.visibleRange)return;
    const first=Math.max(0,data.visibleRange.from-1),last=Math.min(data.bars.length,data.visibleRange.to+1),visible=data.bars.slice(first,last);
    target.useMediaCoordinateSpace(({context:ctx})=>{
      ctx.font='12px -apple-system,system-ui,sans-serif';ctx.textBaseline='middle';
      if(this.kind==='kagi'){
        for(let i=first;i<last;i++){const b=data.bars[i],c=b.originalData,previous=data.bars[i-1];
          if(previous){const y=convert(c.open);if(y!==null){ctx.strokeStyle='#787b86';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(previous.x,y);ctx.lineTo(b.x,y);ctx.stroke();}}
          for(const segment of c.kagiSegments??[]){const from=convert(segment.from),to=convert(segment.to);if(from===null||to===null)continue;ctx.strokeStyle=segment.thick?'#089981':'#f23645';ctx.lineWidth=segment.thick?4:1;ctx.beginPath();ctx.moveTo(b.x,from);ctx.lineTo(b.x,to);ctx.stroke();}
        }return;
      }
      if(this.kind==='point-figure'){
        for(const b of visible){const c=b.originalData,boxes=c.boxes??[],up=c.close>=c.open;ctx.strokeStyle=up?'#089981':'#f23645';ctx.lineWidth=1.4;
          for(const price of boxes){const y=convert(price),neighbor=convert(price+(boxes.length>1?Math.abs(boxes[1]-boxes[0]):Math.abs(c.close-c.open)));if(y===null||neighbor===null)continue;const half=Math.max(1,Math.min(data.barSpacing*.32,Math.abs(y-neighbor)*.38,10));ctx.beginPath();if(up){ctx.moveTo(b.x-half,y-half);ctx.lineTo(b.x+half,y+half);ctx.moveTo(b.x-half,y+half);ctx.lineTo(b.x+half,y-half);}else ctx.ellipse(b.x,y,half,half,0,0,Math.PI*2);ctx.stroke();}
        }return;
      }
      // Keep source candles as subdued context behind actual price ladders.
      for(const b of visible){const c=b.originalData,h=convert(c.high),l=convert(c.low);if(h===null||l===null)continue;ctx.strokeStyle='#b2b5bc70';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(b.x,h);ctx.lineTo(b.x,l);ctx.stroke();}
      if(this.kind==='volume-footprint'){
        for(const b of visible){const c=b.originalData,cells=c.footprint??[],max=Math.max(1,...cells.map(c=>c.value));
          for(const cell of cells){const top=convert(cell.price+(c.rowSize??0)),bottom=convert(cell.price);if(top===null||bottom===null)continue;const y=Math.min(top,bottom),height=Math.max(1,Math.abs(bottom-top)),width=Math.max(2,data.barSpacing*.9),half=width/2;
            ctx.fillStyle=`rgba(242,54,69,${.06+.5*cell.sell/max})`;ctx.fillRect(b.x-half,y,half,height);ctx.fillStyle=`rgba(8,153,129,${.06+.5*cell.buy/max})`;ctx.fillRect(b.x,y,half,height);
            if(cell.unknown>0){ctx.strokeStyle='#787b86';ctx.strokeRect(b.x-half,y,width,height);}
            if(width>=76&&height>=14){
              if(cell.unknown>0&&cell.buy===0&&cell.sell===0){ctx.fillStyle='#787b86';ctx.textAlign='center';ctx.fillText('U: '+compactVolume(cell.unknown),b.x,y+height/2,width-8);}
              else{ctx.fillStyle='#b62634';ctx.textAlign='right';ctx.fillText(compactVolume(cell.sell),b.x-4,y+height/2,half-6);ctx.fillStyle='#087d6b';ctx.textAlign='left';ctx.fillText(compactVolume(cell.buy),b.x+4,y+height/2,half-6);}
            }
          }
        }return;
      }
      const sessions=new Map<number,{profile:NonNullable<Bar['profile']>;start:number;end:number}>(),bounds=new Map<number,{start:number;end:number}>();
      data.bars.forEach((b,index)=>{const p=b.originalData.profile;if(!p)return;const range=bounds.get(p.start)??{start:index,end:index};range.end=index;bounds.set(p.start,range);});
      visible.forEach((b,index)=>{const p=b.originalData.profile;if(!p||sessions.has(p.start))return;const range=bounds.get(p.start)!;
        sessions.set(p.start,{profile:p,start:b.x-(first+index-range.start)*data.barSpacing,end:b.x+(range.end-first-index+1)*data.barSpacing});});
      for(const {profile:p,start,end}of sessions.values()){
        const max=Math.max(1,...p.cells.map(c=>c.value)),available=Math.max(4,end-start-4);
        for(const cell of p.cells){const top=convert(cell.price+p.rowSize),bottom=convert(cell.price);if(top===null||bottom===null)continue;const y=Math.min(top,bottom),height=Math.max(1,Math.abs(top-bottom)),inArea=cell.price>=p.valueLow&&cell.price<=p.valueHigh;
          if(this.kind==='tpo'){
            const width=Math.min(available,cell.letters.length*9);ctx.fillStyle=inArea?'#2962ff20':'#787b8614';ctx.fillRect(start+2,y,width,height);
            if(height>=14&&available>=16){ctx.fillStyle=cell.price===p.poc?'#e43a48':'#2962ff';ctx.textAlign='left';const letters=cell.letters.join('');ctx.fillText(letters.slice(0,Math.floor(available/8)),start+3,y+height/2);}
          }else{const width=available*.65*cell.value/max;ctx.fillStyle=inArea?'#2962ff70':'#2962ff25';ctx.fillRect(start+2,y,width,height);if(height>=14&&width>45){ctx.textAlign='left';ctx.fillStyle='#131722';ctx.fillText(compactVolume(cell.value),start+5,y+height/2);}}
          if(cell.price===p.poc){ctx.strokeStyle='#f23645';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(start,y+height);ctx.lineTo(end,y+height);ctx.stroke();}
        }
      }
    });
  }};}
}
function compactVolume(value:number){return new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(value);}
