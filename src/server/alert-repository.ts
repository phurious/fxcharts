import { activeAlerts as localAlerts,heartbeat as localHeartbeat,workerStatus as localStatus } from './database';
import { evaluateAlerts as localEvaluate,type AlertValues } from './alerts';
import { supabaseAdmin,supabaseAuthEnabled,databaseError } from './supabase';
import { alertRow } from './user-repository';
import type { FeedMode,Quote } from '../lib/types';
export async function activeAlerts(){if(!supabaseAuthEnabled())return localAlerts();const {data,error}=await supabaseAdmin().from('alert_rules').select('*').eq('active',true);databaseError(error);return (data??[]).map(r=>({...alertRow(r),userId:String(r.owner_id)}));}
export async function heartbeat(error:string|null){if(!supabaseAuthEnabled())return localHeartbeat(error);const result=await supabaseAdmin().rpc('worker_heartbeat',{p_id:'alerts',p_error:error});databaseError(result.error);}
export async function workerStatus(){if(!supabaseAuthEnabled())return localStatus();const {data,error}=await supabaseAdmin().rpc('worker_status',{p_id:'alerts'});databaseError(error);return data as {heartbeat:number|null;error:string|null};}
export async function evaluateAlerts(mode:FeedMode,quotes:Quote[],values:Map<string,AlertValues>){if(!supabaseAuthEnabled())return localEvaluate(mode,quotes,values);const prices=new Map(quotes.map(q=>[q.symbol,q.price]));let count=0;for(const rule of (await activeAlerts()).filter(r=>r.mode===mode)){const value=rule.metric==='price'?prices.get(rule.symbol):values.get(rule.symbol)?.[rule.metric];if(value===undefined||!Number.isFinite(value)||value<=0)continue;const {data,error}=await supabaseAdmin().rpc('evaluate_alert',{p_owner:rule.userId,p_id:rule.id,p_price:value,p_now:Date.now()});databaseError(error);if(data===true)count++;}return count;}
