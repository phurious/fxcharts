import { isSupportedSymbol } from './instruments';
import type { NamedWatchlist, Workspace } from './types';
import { randomId } from './uuid';

export const MAX_WATCHLISTS=20, MAX_WATCHLIST_SYMBOLS=32;
export function watchlistName(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||value.trim().length>60||/\p{Cc}/u.test(value))throw new Error('Watchlist name must be 1–60 characters without control characters.');
  return value.trim();
}
export function parseWatchlists(value:unknown):NamedWatchlist[]{
  if(!Array.isArray(value)||!value.length||value.length>MAX_WATCHLISTS)throw new Error('Save 1–20 watchlists.');
  const ids=new Set<string>(),names=new Set<string>();
  return value.map((item:NamedWatchlist)=>{
    if(!item||typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(item.id)||ids.has(item.id))throw new Error('Watchlist IDs must be valid and unique.');
    const name=watchlistName(item.name),normalized=name.toLowerCase();if(names.has(normalized))throw new Error('A watchlist with this name already exists.');
    if(!Array.isArray(item.symbols)||item.symbols.length>MAX_WATCHLIST_SYMBOLS||new Set(item.symbols).size!==item.symbols.length||item.symbols.some(s=>typeof s!=='string'||!isSupportedSymbol(s)))throw new Error('Each watchlist supports up to 32 unique supported symbols.');
    ids.add(item.id);names.add(normalized);return {id:item.id,name,symbols:[...item.symbols]};
  });
}
/** Old workspaces keep their existing list/order; no account data is replaced. */
export function watchlistState(workspace:Workspace){
  const lists=workspace.watchlists??[{id:'watchlist-default',name:'Watchlist',symbols:workspace.watchlist}];
  if(!lists.length)throw new Error('Keep at least one watchlist.');
  const activeId=workspace.activeWatchlistId??lists[0].id;
  const active=lists.find(list=>list.id===activeId);if(!active)throw new Error('The active watchlist must exist.');
  return {lists,active};
}
function changes(lists:NamedWatchlist[],activeId:string):Partial<Workspace>{
  const parsed=parseWatchlists(lists),active=parsed.find(list=>list.id===activeId);if(!active)throw new Error('The active watchlist must exist.');
  return {watchlists:parsed,activeWatchlistId:activeId,watchlist:[...active.symbols]};
}
export function createWatchlist(workspace:Workspace,name:string,id:string=randomId()){
  const {lists}=watchlistState(workspace);if(lists.length>=MAX_WATCHLISTS)throw new Error('Maximum 20 watchlists. Delete an unused list first.');
  return changes([...lists,{id,name:watchlistName(name),symbols:[]}],id);
}
export function selectWatchlist(workspace:Workspace,id:string){const {lists}=watchlistState(workspace);return changes(lists,id);}
export function renameWatchlist(workspace:Workspace,name:string){const {lists,active}=watchlistState(workspace);return changes(lists.map(list=>list.id===active.id?{...list,name:watchlistName(name)}:list),active.id);}
export function deleteWatchlist(workspace:Workspace){
  const {lists,active}=watchlistState(workspace);if(lists.length===1)throw new Error('Keep at least one watchlist. You can remove its symbols instead.');
  const remaining=lists.filter(list=>list.id!==active.id);return changes(remaining,remaining[0].id);
}
/** Maintain the legacy active-list mirror for existing add/remove/reorder code. */
export function updateWatchlistWorkspace(workspace:Workspace,patch:Partial<Workspace>):Workspace{
  const merged={...workspace,...patch};
  if(patch.watchlists!==undefined||patch.activeWatchlistId!==undefined){const state=watchlistState(merged);return {...merged,watchlist:[...state.active.symbols]};}
  if(patch.watchlist!==undefined&&merged.watchlists){const {active}=watchlistState(merged);return {...merged,watchlists:merged.watchlists.map(list=>list.id===active.id?{...list,symbols:[...patch.watchlist!]}:list)};}
  return merged;
}
