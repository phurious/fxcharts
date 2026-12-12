'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChartNoAxesCombined, LogOut, Menu, Search, UserRound, X } from 'lucide-react';
import type { User } from '@/lib/types';

export function NonChartHeader({ user, active = 'scripts', onSignIn, onSignOut }: { user?: User | null; active?: 'scripts' | 'profile' | 'rules' | 'account'; onSignIn?: () => void; onSignOut?: () => Promise<void> }) {
  const search=useRef<HTMLInputElement>(null);
  const [menuOpen,setMenuOpen]=useState(false);
  useEffect(()=>{const shortcut=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setMenuOpen(true);requestAnimationFrame(()=>search.current?.focus());}if(event.key==='Escape')setMenuOpen(false);};window.addEventListener('keydown',shortcut);return()=>window.removeEventListener('keydown',shortcut);},[]);
  return <header className="site-header scripts-header">
    <button className="site-menu-button" aria-label="Page navigation" aria-expanded={menuOpen} aria-controls="non-chart-navigation" onClick={()=>setMenuOpen(v=>!v)}>{menuOpen?<X size={21}/>:<Menu size={21}/>}</button>
    <a href="/" className="site-brand scripts-brand" aria-label="FirstChartView home"><span className="site-brand-mark"><ChartNoAxesCombined size={27} strokeWidth={2.5} /></span><strong>FirstChartView</strong></a>
    <form className={`site-global-search ${menuOpen?'is-open':''}`} action="/scripts" role="search"><Search size={20}/><input ref={search} aria-label="Search all scripts" name="q" placeholder="Search"/><kbd>⌘K</kbd></form>
    <nav id="non-chart-navigation" className={menuOpen?'is-open':''} aria-label="Script navigation"><a href="/">Supercharts</a><a href="/scripts" aria-current={active === 'scripts' ? 'page' : undefined}>Community scripts</a>{user && <a href={`/u/${user.username}/scripts`} aria-current={active === 'profile' ? 'page' : undefined}>My profile</a>}<a href="/scripts/rules" aria-current={active === 'rules' ? 'page' : undefined}>Publishing guide</a></nav>
    <div className="site-header-actions"><button className="site-mobile-search" aria-label="Open script search" onClick={()=>{setMenuOpen(true);requestAnimationFrame(()=>search.current?.focus());}}><Search size={22}/></button>{user ? <><a className="site-account-avatar" href={`/u/${user.username}/scripts`} aria-label={`Profile for @${user.username}`} title={user.displayName}><UserRound size={23}/></a><button className="site-sign-out" aria-label="Sign out" title="Sign out" onClick={() => void onSignOut?.()}><LogOut size={20}/></button></>:onSignIn&&<button className="primary-button" onClick={onSignIn}>Sign in</button>}</div>
  </header>;
}

export function NonChartFooter() {
  return <footer className="site-footer"><div><span className="site-footer-brand">FirstChartView Community</span><p>An independent workspace for charts and research.</p></div><nav aria-label="Footer navigation"><a href="/features">Features</a><a href="/docs">Documentation</a><a href="/">Back to chart<ArrowUpRight size={14} /></a></nav><small>Independent platform · market data is subject to provider terms</small></footer>;
}
