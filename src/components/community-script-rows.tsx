'use client';
import { useEffect, useState } from 'react';
import { Code, LockKeyhole, Plus, Users } from 'lucide-react';
import { requestJson } from '@/lib/hooks';
import type { PublicationSummary } from '@/lib/publications';
export function CommunityScriptRows({query,scope='community',access=''}:{query:string;scope?:string;access?:string}){
  const [scripts,setScripts]=useState<PublicationSummary[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[more,setMore]=useState(false);
  useEffect(()=>{const abort=new AbortController();setLoading(true);setScripts([]);setError(null);const timer=setTimeout(()=>requestJson<{scripts:PublicationSummary[];hasMore:boolean}>('/api/publications?'+new URLSearchParams({scope,q:query,access}),{signal:abort.signal}).then(v=>{if(!abort.signal.aborted){setScripts(v.scripts);setMore(v.hasMore);}}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);}),160);return()=>{clearTimeout(timer);abort.abort();};},[query,scope,access]);
  if(loading)return <p className="modal-footnote" role="status">Loading published scripts…</p>;
  if(error)return <p className="modal-footnote form-error" role="alert">{error}</p>;
  if(!scripts.length)return <p className="modal-footnote">No published scripts match this search. <a href="/scripts">Browse Community scripts</a></p>;
  return <>{scripts.map(p=><div className="community-script-row" key={p.id}>{p.access==='open'?<Code size={16}/>:p.access==='protected'?<LockKeyhole size={16}/>:<Users size={16}/>}<a href={'/scripts/'+p.id}><strong>{p.title}</strong><small>@{p.author.username} · {p.access==='open'?'Open-source':p.access==='protected'?'Protected':'Invite-only'} · v{p.currentVersion}</small></a><a className="secondary-button" href={p.canUse?'/?addScript='+p.id+'&version='+p.currentVersion:'/scripts/'+p.id}>{p.canUse?<><Plus size={14}/>Add to chart</>:'View access'}</a></div>)}{more&&<p className="modal-footnote"><a href={'/scripts?q='+encodeURIComponent(query)}>View more scripts</a></p>}</>;
}
