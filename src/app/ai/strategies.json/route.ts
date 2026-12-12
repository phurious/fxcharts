import { strategyCatalog } from '@/lib/ai-catalog';
export function GET(){return Response.json(strategyCatalog,{headers:{'Cache-Control':'public, max-age=3600'}});}
