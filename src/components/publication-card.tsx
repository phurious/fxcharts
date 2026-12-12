import { Code2, LockKeyhole, MessageSquare, Rocket, Users } from 'lucide-react';
import type { PublicationSummary } from '@/lib/publications';

export function PublicationCard({ publication: p }: { publication: PublicationSummary }) {
  const href = `/scripts/${p.id}`;
  const access = p.access === 'open' ? 'Open-source' : p.access === 'protected' ? 'Protected' : 'Invite-only';
  return <article className="script-card">
    <a href={href} className="script-card-chart"><img src={`/api/publications/${p.id}/image`} alt={`${p.title} chart preview`} loading="lazy"/><span className="script-card-type">INDICATOR</span></a>
    <div className="script-card-content">
      <h2><a href={href}>{p.title}</a></h2>
      <p>{p.description.replace(/[*#~]/g,'').slice(0,200)}</p>
      <footer><div className="script-card-publisher"><span>by <a className="script-author" href={`/u/${p.author.username}/scripts`}>{p.author.username}</a></span><time dateTime={new Date(p.updatedAt).toISOString()}>{new Date(p.updatedAt).toLocaleDateString()}</time></div><div className="script-card-stats"><a href={href} aria-label={`${p.commentCount} comments on ${p.title}`}><MessageSquare size={21}/><span>{p.commentCount || ''}</span></a><a className="script-card-boosts" href={href} aria-label={`${p.boostCount} boosts on ${p.title}`}><Rocket size={21}/><span>{p.boostCount}</span></a></div></footer>
      <div className="script-card-access"><span>{p.access==='open'?<Code2 size={13}/>:p.access==='protected'?<LockKeyhole size={13}/>:<Users size={13}/>} {access}</span>{p.privacy==='private'&&<span><LockKeyhole size={13}/>Private</span>}{p.status==='hidden'&&<span>Hidden</span>}<span>v{p.currentVersion}</span></div>
    </div>
  </article>;
}
