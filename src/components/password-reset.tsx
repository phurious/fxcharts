'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react';
import { requestJson, setClientAuth } from '@/lib/hooks';
import type { User } from '@/lib/types';
import { NonChartFooter, NonChartHeader } from './non-chart-shell';

export function PasswordReset() {
  const [ready,setReady]=useState(false),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    void requestJson<{user:User|null;csrfToken?:string}>('/api/auth/session').then(s=>{
      if(cancelled)return;
      if(!s.user||!s.csrfToken){setError('This reset link expired. Request another link from Sign in.');return;}
      setClientAuth({userId:s.user.id,csrfToken:s.csrfToken});setReady(true);
    }).catch(()=>{if(!cancelled)setError('Could not verify the reset link.');});
    return()=>{cancelled=true;setClientAuth(null);};
  },[]);
  return <div className="scripts-page account-reset-page"><NonChartHeader active="account"/><main className="password-reset-main"><a className="script-back" href="/"><ArrowLeft size={16}/>Back to chart</a><section className="password-reset-card"><span className="reset-key-icon" aria-hidden="true"><KeyRound size={28}/></span><span className="page-eyebrow">ACCOUNT SECURITY</span><h1>Set a new password</h1><p>A fresh password. The same workspace.<br/>Choose at least 12 characters to keep your account secure.</p><form onSubmit={async e=>{
      e.preventDefault();if(password!==confirm){setError('Passwords do not match.');return;}
      setBusy(true);setError(null);
      try{await requestJson('/api/auth/password',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});window.location.assign('/');}
      catch(cause){setError(cause instanceof Error?cause.message:'Password update failed');}finally{setBusy(false);}
    }}>
      <label>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} disabled={!ready||busy}/></label>
      <label>Confirm password<input type="password" autoComplete="new-password" required maxLength={128} value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={!ready||busy}/></label>
      {error&&<p role="alert" className="form-error">{error}</p>}{!ready&&!error&&<p role="status" className="reset-verifying"><LoaderCircle size={16} className="spin"/>Verifying your reset link…</p>}
      <button className="primary-button account-submit" disabled={!ready||busy}>{busy?<LoaderCircle size={16} className="spin"/>:null}{busy?'Saving…':'Save password'}{!busy&&<ArrowRight size={16}/>}</button>
      <a href="/" className="reset-cancel">Return to your workspace</a>
    </form><div className="reset-security-note"><ShieldCheck size={18}/><span>This change applies only to your account. Keep your new password in a password manager.</span></div></section></main><NonChartFooter/></div>;
}
