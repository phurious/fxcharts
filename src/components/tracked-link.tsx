'use client';
import { featureEntryPage, recordFeatureEvent, type FeatureEvent, type FeatureParameters } from '@/lib/feature-analytics';
export function TrackedLink({href,children,className,event,parameters,download}:{href:string;children:React.ReactNode;className?:string;event:FeatureEvent;parameters?:FeatureParameters;download?:string}) { return <a href={href} className={className} download={download} onClick={()=>recordFeatureEvent(event,{entry_page:featureEntryPage(window.location.pathname),...parameters})}>{children}</a>; }
