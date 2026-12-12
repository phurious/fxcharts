import { revalidateTag } from 'next/cache';
import { after } from 'next/server';
import { absoluteUrl } from '../lib/site';
export function notifyPublicContentChanged(publication:{id:string;privacy:string}) {
  if(process.env.NODE_ENV==='test')return;
  revalidateTag('fcv-public-publications',{expire:0});
  if(publication.privacy!=='public'||!process.env.INDEXNOW_KEY)return;
  after(async()=>{
    try { const key=process.env.INDEXNOW_KEY!;if(!/^[a-zA-Z0-9-]{8,128}$/.test(key))throw Error('Invalid IndexNow key');
      const response=await fetch('https://api.indexnow.org/indexnow',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({host:'www.firstchartview.com',key,keyLocation:absoluteUrl('/indexnow-key.txt'),urlList:[absoluteUrl('/scripts/'+publication.id),absoluteUrl('/scripts')]}),signal:AbortSignal.timeout(5000)});
      if(!response.ok)throw Error('IndexNow request failed');
    }catch{console.warn('IndexNow public URL notification was not delivered.');}
  });
}
