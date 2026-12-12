import { openApi } from '@/lib/ai-catalog';
export function GET(){return Response.json(openApi,{headers:{'Cache-Control':'public, max-age=3600'}});}
