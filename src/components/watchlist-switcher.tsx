'use client';
import {useEffect,useRef,useState} from 'react';
import {Check,ChevronDown,Plus,Pencil,Trash2,List} from 'lucide-react';
import type {NamedWatchlist} from '@/lib/types';
import {MAX_WATCHLISTS} from '@/lib/watchlists';
import {Modal} from './modal';

export function WatchlistSwitcher({lists,activeId,onSelect,onCreate,onRename,onDelete}:{lists:NamedWatchlist[];activeId:string;onSelect:(id:string)=>void;onCreate:(name:string)=>void;onRename:(name:string)=>void;onDelete:()=>void}){
  const active=lists.find(list=>list.id===activeId)!;
  const [open,setOpen]=useState(false),[dialog,setDialog]=useState<'create'|'rename'|'delete'|null>(null),[name,setName]=useState(''),[error,setError]=useState<string|null>(null);
  const container=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  function close(){setOpen(false);trigger.current?.focus();}
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(!container.current?.contains(event.target as Node))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);
  function edit(kind:'create'|'rename'|'delete'){
    trigger.current?.focus();
    setOpen(false);setError(null);setDialog(kind);
    if(kind==='rename')setName(active.name);
    else{let index=lists.length+1;while(lists.some(list=>list.name.toLowerCase()===`watchlist ${index}`))index++;setName(`Watchlist ${index}`);}
  }
  return <div ref={container} className="watchlist-switcher"><button ref={trigger} className="watchlist-title-button" aria-label="Switch watchlist" aria-haspopup="menu" aria-expanded={open} title={active.name} onClick={()=>setOpen(v=>!v)} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setOpen(true);requestAnimationFrame(()=>container.current?.querySelector<HTMLButtonElement>('[role=menuitemradio]')?.focus());}}}><span>{active.name}</span><ChevronDown size={13}/></button>
    {open&&<div className="watchlist-collection-menu" role="menu" aria-label="Watchlists" onKeyDown={event=>{
      if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();
      const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],index=buttons.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();
    }}><div className="watchlist-menu-caption">Your watchlists <span>{lists.length}/{MAX_WATCHLISTS}</span></div><div className="watchlist-menu-lists">{lists.map(list=><button key={list.id} role="menuitemradio" aria-checked={list.id===activeId} aria-label={`Select watchlist ${list.name}`} onClick={()=>{onSelect(list.id);close();}}><List size={16}/><span>{list.name}</span><small>{list.symbols.length}</small>{list.id===activeId&&<Check size={16}/>}</button>)}</div><div className="watchlist-menu-actions"><button role="menuitem" disabled={lists.length>=MAX_WATCHLISTS} onClick={()=>edit('create')}><Plus size={17}/>Create watchlist</button><button role="menuitem" onClick={()=>edit('rename')}><Pencil size={16}/>Rename watchlist</button><button role="menuitem" disabled={lists.length===1} title={lists.length===1?'Keep at least one watchlist.':`Delete ${active.name}`} onClick={()=>edit('delete')}><Trash2 size={16}/>Delete watchlist</button></div></div>}
    {dialog&&<Modal title={dialog==='create'?'Create watchlist':dialog==='rename'?'Rename watchlist':'Delete watchlist'} onClose={()=>setDialog(null)} className="watchlist-name-dialog"><form className="form-body" onSubmit={event=>{
      event.preventDefault();try{if(dialog==='create')onCreate(name);else if(dialog==='rename')onRename(name);else onDelete();setDialog(null);}catch(cause){setError(cause instanceof Error?cause.message:'Could not update watchlist.');}
    }}>{dialog==='delete'?<><p>Delete <strong>{active.name}</strong> and its {active.symbols.length} saved symbols?</p><p className="muted">Other watchlists, charts, drawings and positions are not affected.</p></>:<><label>Watchlist name<input autoFocus autoComplete="off" value={name} maxLength={60} required onFocus={event=>event.target.select()} onChange={event=>setName(event.target.value)}/></label><p className="muted">{dialog==='create'?'The new watchlist starts empty. Add symbols using the + button.':'Symbols and their order stay unchanged.'}</p></>}{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={()=>setDialog(null)}>Cancel</button><button className="primary-button">{dialog==='create'?'Create':dialog==='rename'?'Save name':'Delete watchlist'}</button></div></form></Modal>}
  </div>;
}
