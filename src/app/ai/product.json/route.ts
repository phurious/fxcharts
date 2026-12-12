import { productCatalog } from '@/lib/ai-catalog';
export function GET(){return Response.json(productCatalog,{headers:{'Cache-Control':'public, max-age=3600'}});}
