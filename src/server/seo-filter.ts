import type { PublicFilter } from './public-seo';
export type SearchValues=Record<string,string|string[]|undefined>;
export function seoFilter(params:SearchValues,author?:string):{filter:PublicFilter;index:boolean;scope:string;pathSuffix:string} {
  const value=(key:string)=>typeof params[key]==='string'?params[key] as string:'';
  const page=Number(value('page')||0),scope=value('scope')||'community',query=value('q'),access=value('access'),category=value('category'),sort=value('sort')||(author?'latest':'popular');
  if(!Number.isSafeInteger(page)||page<0||page>1000||query.length>100||category.length>40||!['community','mine','favorites','moderation'].includes(scope)||!['','open','protected','invite-only'].includes(access)||!['latest','popular'].includes(sort))throw Error('Invalid collection parameters');
  return {filter:{page,query,access,category,sort,...(author?{author}:{})},index:scope==='community'&&!query&&!access&&!category&&!value('sort'),scope,pathSuffix:page?'?page='+page:''};
}
