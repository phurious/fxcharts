'use client';
import { useState } from 'react';
import type { ChartStyleSettings, ChartType } from '@/lib/types';
import { DEFAULT_CHART_STYLE, parseChartStyleSettings } from '@/lib/price-charts';
import { PRICE_CHART_TYPES, PROFILE_CHART_TYPES, CHART_TYPE_CHOICES } from '@/lib/chart-styles';
import { Modal } from './modal';
export function ChartStyleFields({type,value,onChange}:{type:ChartType;value?:ChartStyleSettings;onChange:(value:ChartStyleSettings)=>void}){
  const s={...DEFAULT_CHART_STYLE,...value},update=(patch:Partial<ChartStyleSettings>)=>onChange({...s,...patch});
  const number=(key:keyof Omit<ChartStyleSettings,'boxMode'>,label:string,min:number,max:number,step='1')=><label key={key}>{label}<input aria-label={label} type='number' min={min} max={max} step={step} value={s[key]} onChange={e=>update({[key]:Number(e.target.value)})}/></label>;
  if(!PRICE_CHART_TYPES.includes(type)&&!PROFILE_CHART_TYPES.includes(type))return null;
  return <div className='chart-style-settings'>
    {PRICE_CHART_TYPES.includes(type)&&type!=='line-break'&&<>
      <label>Box sizing<select aria-label='Box sizing' value={s.boxMode} onChange={e=>update({boxMode:e.target.value as ChartStyleSettings['boxMode']})}><option value='atr'>ATR</option><option value='fixed'>Fixed price</option><option value='percent'>Percentage</option></select></label>
      {number('boxSize',s.boxMode==='atr'?'ATR multiplier':s.boxMode==='percent'?'Box size (%)':type==='kagi'?'Reversal size (price)':'Box size (price)',1e-10,1e12,'any')}
      {s.boxMode==='atr'&&number('atrPeriod','ATR length',1,200)}
      {type==='point-figure'&&number('reversalBoxes','Reversal boxes',1,20)}
    </>}
    {type==='line-break'&&number('breakLines','Number of lines',1,20)}
    {PROFILE_CHART_TYPES.includes(type)&&number('rowSize','Price row size (0 = Auto)',0,1e12,'any')}
    {(type==='tpo'||type==='session-volume-profile')&&<>
      <label>Session start<input aria-label='Session start' type='time' value={`${String(Math.floor(s.sessionStartMinute/60)).padStart(2,'0')}:${String(s.sessionStartMinute%60).padStart(2,'0')}`} onChange={e=>{const[h,m]=e.target.value.split(':').map(Number);update({sessionStartMinute:h*60+m});}}/></label>
      {number('sessionDurationMinutes','Session duration (minutes)',1,1440)}
      {type==='tpo'&&number('tpoMinutes','TPO period (minutes)',1,1440)}
      {number('valueArea','Value area (%)',1,100,'any')}
    </>}
    <p className='muted small'>{PRICE_CHART_TYPES.includes(type)?'Price bars are derived from source candle closes. ATR and percentage box sizes are seeded from loaded history. Real order quotes remain exchange prices.':type==='tpo'?'TPO visits use chart candle ranges. The effective period cannot be finer than the chart timeframe. Sessions use the chart timezone.':'Volume uses exchange trades only. Source coverage can be partial; unknown trade sides are not assigned to buyers or sellers.'}</p>
  </div>;
}
export function ChartStyleSettingsDialog({type,value,onSave,onClose}:{type:ChartType;value?:ChartStyleSettings;onSave:(v:ChartStyleSettings)=>void;onClose:()=>void}){
  const[s,setS]=useState({...DEFAULT_CHART_STYLE,...value}),[error,setError]=useState<string|null>(null);
  return <Modal title={`${CHART_TYPE_CHOICES.find(c=>c.value===type)?.label??type} settings`} onClose={onClose}><form className='form-body' onSubmit={e=>{e.preventDefault();try{onSave(parseChartStyleSettings(s));onClose();}catch(e){setError(e instanceof Error?e.message:'Invalid chart settings');}}}>
    <ChartStyleFields type={type} value={s} onChange={setS}/>{error&&<p className='form-error' role='alert'>{error}</p>}
    <div className='modal-actions'><button type='button' className='secondary-button' onClick={onClose}>Cancel</button><button className='primary-button' type='submit'>Apply</button></div>
  </form></Modal>;
}
