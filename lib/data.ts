import { initializeClone } from './clone-data';
import {parseTradingViewHrc,HRC_URL} from './tradingview-hrc';
import {removalMatch,validRemoval,type RemovedNews} from './news-removal';
import {parseInvestingQuote,INVESTING_URLS} from './investing-quotes';
import {learnEditorial,type ManualExample} from './editorial-learning';
import {applyEditorial} from './news-editorial';
import {NEWS_POLICY,classifyStory,filterReason} from './news-policy';
import {contentFingerprint,deduplicateNews} from './news-dedup';
import seed from './stock-registry-seed.json';
import {economyTopics} from './economy-news';
import {parseVpsListedStocks,matchStocks,companyStockTopic,articleBody,type ListedStock} from './stock-news';
// A listing that is a few weeks old still identifies almost every ticker; an empty one silently removes all company news.
function storedRegistry(payload:string|undefined):ListedStock[]{try{const list=JSON.parse(payload||'[]');return Array.isArray(list)&&list.length>=100?list:[]}catch{return []}}
import { assets, configuredAssets, groups, defaultSettings, sources as initialSources, type Settings, type Snapshot, type Story, type Quote, type Source, type FilteredStory } from './catalog';
import { parseRss, sitemapLinks, field, parseYahoo, articleLinks, articleDate, articleTitle, in24h, sameDomain, DAY } from './parsers';
type CacheRow={key:string;payload:string;attempted_at:number;succeeded_at:number;error:string|null};
export const domains=initialSources.map(s=>s.domain);
export function db(env:any):D1Database {if(!env.DB)throw new Error('Bộ nhớ dữ liệu chưa sẵn sàng');return env.DB;}
export async function getSettings(env:any):Promise<Settings>{await initializeClone(env);const r=await db(env).prepare('SELECT value FROM site_config WHERE key = ?').bind('settings').first<{value:string}>();const settings:Settings=r?{...defaultSettings,...JSON.parse(r.value)}:structuredClone(defaultSettings);if(!settings.sources.some(s=>s.domain==='vietstock.vn'))settings.sources=[...settings.sources,...initialSources.filter(s=>s.id==='vietstock')];settings.groupOrder=settings.groupOrder.filter(id=>groups.some(g=>g.id===id));settings.hiddenAssets=settings.hiddenAssets.filter(id=>configuredAssets(settings).some(a=>a.id===id));return settings}
export async function readSnapshot(env:any):Promise<Snapshot>{
 const settings=await getSettings(env);const now=Date.now();
 // The stock registry is refreshed by refreshAll only; reads fall back to the last saved list, then to the bundled seed.
 const {results}=await db(env).prepare("SELECT * FROM feed_cache WHERE key LIKE 'news:%' OR key LIKE 'news-audit:%' OR key LIKE 'market:%' OR key='registry:listed'").all<CacheRow>();const rows=results||[];const registry=rows.find(r=>r.key==='registry:listed');const saved=storedRegistry(registry?.payload);const listed:ListedStock[]=saved.length?saved:seed.stocks;const registryAt=saved.length?registry!.succeeded_at:seed.checkedAt;const assets=configuredAssets(settings);const quotes:Quote[]=[],fresh=new Map<string,Story>();
 for(const r of rows){let p;try{p=JSON.parse(r.payload)}catch{continue}if(r.key.startsWith('market:')&&Array.isArray(p))quotes.push(...p.filter(q=>assets.some(a=>a.id===q.id)&&(assets.find(a=>a.id===q.id)?.provider==='investing'?q.source==='Investing.com':assets.find(a=>a.id===q.id)?.provider==='tradingview'?q.source==='TradingView · LME:HC1!':true)));if(r.key.startsWith('news:')&&Array.isArray(p)&&settings.sources.find(s=>s.id===r.key.slice(5))?.enabled)for(const s of p)if(s&&typeof s.url==='string'&&typeof s.title==='string'&&in24h(s.published,now)&&s.stockRuleVersion===4)fresh.set(s.url,s)}
 // Nothing is dropped silently: a story either enters the newsletter or is listed under "Tin bị lọc" with the reason.
 const includeRows=await db(env).prepare("SELECT key FROM site_config WHERE key LIKE 'news-include:%'").all<{key:string}>();const included=new Set((includeRows.results||[]).map(r=>r.key.slice('news-include:'.length)));
 const mainCandidates:Story[]=[],filtered:FilteredStory[]=[];
 for(const raw of fresh.values()){const story=classifyStory(raw,listed);const forced=included.has(story.url),reason=forced?null:filterReason(story);if(reason)filtered.push({url:story.url,title:story.title,sourceId:story.sourceId,source:settings.sources.find(source=>source.id===story.sourceId)?.name||story.source,published:story.published,reason});else mainCandidates.push({...story,category:story.category==='pending'?'economy':story.category,...(forced?{forceIncluded:true}:{})})}
 filtered.sort((a,b)=>b.published-a.published);
 const editorialRow=await db(env).prepare('SELECT value FROM site_config WHERE key = ?').bind('editorial-ratings').first<{value:string}>();let ratings=[];try{ratings=JSON.parse(editorialRow?.value||'[]')}catch{}const exampleRows=await db(env).prepare("SELECT value FROM site_config WHERE key LIKE 'editorial-example:%'").all<{value:string}>();const examples:ManualExample[]=(exampleRows.results||[]).flatMap(r=>{try{return [JSON.parse(r.value)]}catch{return []}});const learned=learnEditorial(mainCandidates,examples);const resetRows=await db(env).prepare("SELECT key FROM site_config WHERE key LIKE 'editorial-reset:%'").all<{key:string}>();const resetUrls=new Set((resetRows.results||[]).map(r=>r.key.slice('editorial-reset:'.length)));const rankedStories=applyEditorial(deduplicateNews(mainCandidates).map(({impact,contentFingerprint,...s})=>s),[...learned.filter(r=>r.method!=='manual'),...ratings,...learned.filter(r=>r.method==='manual')].filter(r=>!resetUrls.has(r.url)));
 const removalRows=await db(env).prepare("SELECT value FROM site_config WHERE key LIKE 'news-removal:%'").all<{value:string}>();const removedNews:RemovedNews[]=(removalRows.results||[]).flatMap(r=>{try{const value=JSON.parse(r.value);return validRemoval(value)?[value]:[]}catch{return []}}).sort((a,b)=>b.removedAt-a.removedAt);const stories=rankedStories.filter(s=>!removalMatch(s,removedNews));const autoHiddenNewsCount=rankedStories.filter(s=>{const rule=removalMatch(s,removedNews);return rule&&rule.url!==s.url}).length;
 for(const story of stories){if(/cổ tức|\bco tuc\b/i.test(story.title)){story.category='stock';story.stockTopic='dividend';}else {const titleMatches=(story.stockMatches||[]).filter(m=>m.basis==='title');const commodityPrices=/giá (?:vàng|xăng|dầu)|vàng miếng|vàng nhẫn/i.test(story.title)&&!/cổ phiếu|cổ tức|lợi nhuận|doanh thu|phát hành|niêm yết/i.test(story.title);if(companyStockTopic(story.title)||titleMatches.length&&!commodityPrices){story.category='stock';story.stockTopic='company';if(titleMatches.length)story.stockMatches=titleMatches;}}}
 const categoryRows=await db(env).prepare("SELECT key,value FROM site_config WHERE key LIKE 'news-category:%'").all<{key:string;value:string}>();const categoryOverrides=new Map((categoryRows.results||[]).filter(r=>['economy','stock'].includes(r.value)).map(r=>[r.key.slice('news-category:'.length),r.value]));for(const story of stories){const category=categoryOverrides.get(story.url);if(category){story.category=category;story.categoryOverride=true;}}
 const hiddenRows=await db(env).prepare("SELECT key FROM site_config WHERE key LIKE 'customer-hidden:%'").all<{key:string}>();const hiddenUrls=new Set((hiddenRows.results||[]).map(r=>r.key.slice('customer-hidden:'.length)));for(const story of stories){story.hiddenFromCustomer=hiddenUrls.has(story.url);story.source=settings.sources.find(source=>source.id===story.sourceId)?.name||story.source;}
 return {quotes,stories,removedNews,autoHiddenNewsCount,pendingStories:[],filteredStories:filtered.slice(0,600),filteredCount:filtered.length,newsPolicy:NEWS_POLICY,settings,stockRegistry:{count:listed.length,checkedAt:registryAt,error:!listed.length?(registry?.error||'Chưa xác minh được danh sách cổ phiếu niêm yết'):null,stale:now-registryAt>=7*DAY},generatedAt:now,checkedAt:Math.max(0,...rows.filter(r=>r.key.startsWith('market:')||r.key.startsWith('news:')).map(r=>r.attempted_at)),sources:settings.sources.map(s=>{const r=rows.find(r=>r.key==='news:'+s.id);return {...s,attemptedAt:r?.attempted_at||0,succeededAt:r?.succeeded_at||0,error:r?.error||null,audit:(()=>{try{return JSON.parse(rows.find(r=>r.key==='news-audit:'+s.id)?.payload||'null')}catch{return null}})(),count:stories.filter(n=>n.sourceId===s.id).length}}),marketErrors:rows.filter(r=>r.key.startsWith('market:')).map(r=>({id:r.key.slice(7),error:r.error,attemptedAt:r.attempted_at,succeededAt:r.succeeded_at}))};
}
export async function safeFetch(url:string,allowed:string[],timeout=12000,identity=false):Promise<Response>{
 let next=url;
 for(let redirects=0;redirects<4;redirects++){const u=new URL(next);if(u.protocol!=='https:'||u.username||u.password||u.port||!allowed.includes(u.hostname))throw new Error('Địa chỉ nguồn chưa được cho phép');
  const r=await fetch(next,{signal:AbortSignal.timeout(timeout),redirect:'manual',headers:{'User-Agent':'MarketNote/1.0 (personal financial news dashboard)','Accept':'application/json,application/xml,text/xml,text/html,*/*',...(identity?{'Accept-Encoding':'identity'}:{})}});
  if([301,302,303,307,308].includes(r.status)){const location=r.headers.get('location');if(!location)throw new Error('Nguồn chuyển hướng không hợp lệ');next=new URL(location,next).toString();continue}
  if(!r.ok)throw new Error(r.status===429?'Nguồn giới hạn lượt truy cập (429)':r.status===401||r.status===403?'Nguồn từ chối truy cập ('+r.status+')':'Nguồn trả lỗi '+r.status);return r;
 }throw new Error('Nguồn chuyển hướng quá nhiều');
}
export async function limitedText(response:Response):Promise<string>{
 const reader=response.body?.getReader();if(!reader)return '';let total=0,out='';const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2400000){await reader.cancel();throw new Error('Nội dung nguồn quá lớn')}out+=decoder.decode(value,{stream:true})}return out+decoder.decode();
}
// Fetch + read body with up to 3 attempts. Some publishers intermittently send broken gzip or time out;
// retries (the later ones without compression) keep a single hiccup from marking the whole source as failed.
export async function fetchText(url:string,allowed:string[],timeout=12000):Promise<string>{
 let last:unknown;
 for(let attempt=0;attempt<3;attempt++){
  try{return await limitedText(await safeFetch(url,allowed,timeout,attempt>0))}
  catch(e){last=e;const m=e instanceof Error?e.message:String(e);if(/403|401|429|404|không được phép|quá lớn/.test(m))throw e}
 }
 throw last;
}
export async function refreshOne(env:any,key:string,ttl:number,job:()=>Promise<any[]>):Promise<{key:string;skipped?:boolean;error?:string;count?:number}>{
 const database=db(env),now=Date.now();const r=await database.prepare('SELECT attempted_at,error,payload FROM feed_cache WHERE key = ?').bind(key).first<{attempted_at:number;error:string|null;payload:string}>();const progress=key.startsWith('news:')?await database.prepare('SELECT payload FROM feed_cache WHERE key=?').bind('news-progress:'+key.slice(5)).first<{payload:string}>():null;const continuing=progress&&JSON.parse(progress.payload).next<JSON.parse(progress.payload).candidates.length;const effectiveTtl=r?.error&&!r.error.includes('429')?Math.min(ttl,120):ttl;if(!continuing&&r&&now-r.attempted_at<effectiveTtl*1000&&(!key.startsWith('news:')||r.payload.includes('\"ingestVersion\":3')))return {key,skipped:true};
 const leaseKey='refresh-v2:'+key,leaseExpiry=now+120000;const lock=await database.prepare('INSERT INTO refresh_leases (key, expires) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET expires = excluded.expires WHERE refresh_leases.expires < ?').bind(leaseKey,leaseExpiry,now).run();if(!lock.meta.changes)return {key,skipped:true};
 try {const payload=await job();const finished=Date.now();await database.prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,attempted_at=excluded.attempted_at,succeeded_at=excluded.succeeded_at,error=NULL').bind(key,JSON.stringify(payload),finished,finished).run();return {key,count:payload.length};}
 catch(e){const error=e instanceof Error?e.message:'Không kết nối được nguồn';await database.prepare("INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,'[]',?,0,?) ON CONFLICT(key) DO UPDATE SET attempted_at=excluded.attempted_at,error=excluded.error").bind(key,Date.now(),error.slice(0,220)).run();return {key,error};}
 finally{await database.prepare('DELETE FROM refresh_leases WHERE key = ? AND expires = ?').bind(leaseKey,leaseExpiry).run()}
}
export async function pool<T>(jobs:(()=>Promise<T>)[],limit=5):Promise<T[]>{let index=0;const result:T[]=[];await Promise.all(Array.from({length:Math.min(limit,jobs.length)},async()=>{while(index<jobs.length){const i=index++;result[i]=await jobs[i]()}}));return result;}
async function allowedByRobots(env:any,source:Source):Promise<void>{
 const key='robots:'+source.domain;let row=await db(env).prepare('SELECT payload,succeeded_at FROM feed_cache WHERE key = ?').bind(key).first<{payload:string;succeeded_at:number}>();let rules='';
 if(row&&Date.now()-row.succeeded_at<DAY)rules=JSON.parse(row.payload).text||'';else{
  try{rules=await fetchText('https://'+source.domain+'/robots.txt',[source.domain,'www.'+source.domain])}catch(e){const msg=e instanceof Error?e.message:String(e);if(!msg.includes('404')){if(row){rules=JSON.parse(row.payload).text||''}else throw new Error('Chưa xác minh được quyền thu thập HTML ('+msg.slice(0,80)+')')}}
  await db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,succeeded_at=excluded.succeeded_at').bind(key,JSON.stringify({text:rules}),Date.now(),Date.now()).run();
 }
 let applies=false;const path=new URL(source.url).pathname;for(const raw of rules.split(/\r?\n/)){const line=raw.split('#')[0].trim();if(/^user-agent:/i.test(line))applies=/^user-agent:\s*(\*|marketnote)/i.test(line);else if(applies&&/^disallow:/i.test(line)){const rule=line.replace(/^disallow:\s*/i,'');if(rule&&path.startsWith(rule.replace(/\*/g,'')))throw new Error('Nguồn không cho phép thu thập đường dẫn này')}}
}
async function loadNews(env:any,source:Source,stocks:ListedStock[]):Promise<Story[]>{
 const allowed=[source.domain,'www.'+source.domain],now=Date.now(),progressKey='news-progress:'+source.id;let candidates:Story[]=[],endpointErrors:string[]=[];
 const progressRow=await db(env).prepare('SELECT payload,succeeded_at FROM feed_cache WHERE key=?').bind(progressKey).first<{payload:string;succeeded_at:number}>();let progress:any=progressRow?JSON.parse(progressRow.payload):null;
 if(progress&&progress.next<progress.candidates.length&&now-progressRow!.succeeded_at<30*60000){candidates=progress.candidates;endpointErrors=progress.endpointErrors||[]}else{
 const allowed=[source.domain,'www.'+source.domain];if(source.mode==='html')await allowedByRobots(env,source);const body=await fetchText(source.url,allowed);

 if(source.mode==='rss')candidates=parseRss(body,source,now).map(s=>({...s,origin:'feed' as const}));else{let links=articleLinks(body,source);if(source.id==='vietstock'&&!links.length){const homepage={...source,url:'https://vietstock.vn/'};await allowedByRobots(env,homepage);links=articleLinks(await fetchText(homepage.url,allowed),source)}candidates=links.map(a=>({id:a.url,...a,sourceId:source.id,source:source.name,published:0,collected:now,category:/chứng khoán|cổ phiếu|cổ tức|ipo|khối ngoại|vn.?index/i.test(a.title)?'stock':'economy',timeBasis:'article',origin:'feed'}));}
 // Supplement publisher feeds with their published sitemap inventory.

 try {
  await allowedByRobots(env,source);
  const robots=await db(env).prepare('SELECT payload FROM feed_cache WHERE key = ?').bind('robots:'+source.domain).first<{payload:string}>();
  const roots=[...String(robots?JSON.parse(robots.payload).text:'').matchAll(/^sitemap:\s*(\S+)/gim)].map(m=>m[1]).filter(u=>sameDomain(u,source.domain)&&!/categor|static|image|video/i.test(u));
  const announced:Record<string,string[]>={vneconomy:['https://vneconomy.vn/sitemap/latest-news.xml','https://vneconomy.vn/sitemap/google-news.xml'],tnck:['https://www.tinnhanhchungkhoan.vn/sitemap.xml'],tbtc:['https://thoibaotaichinhvietnam.vn/sitemap_site_1.xml'],tbn:['https://thoibaonganhang.vn/category_sitemap_site_1.xml'],ncdt:['https://nhipcaudautu.vn/sitemap.xml'],tuoitre:['https://tuoitre.vn/sitemaps/latest-news.rss'],thanhnien:['https://thanhnien.vn/google-news-sitemap.xml'],vietnamnet:['https://vietnamnet.vn/sitemap-news.xml'],cafef:['https://cafef.vn/google-news-sitemap.xml']};
  const inventory=await pool([...new Set([...roots,...announced[source.id]||[]])].map(url=>async()=>{try{
   const xml=await fetchText(url,allowed,8000);
   if(/<rss\b/i.test(xml))return parseRss(xml,source,now);if(!/<sitemapindex/i.test(xml))return sitemapLinks(xml,source,now);
   const children=[...xml.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)].map(m=>({url:field(m[1],'loc'),date:field(m[1],'lastmod')})).filter(x=>sameDomain(x.url,source.domain)&&!/categor|topic|image|video|static/i.test(x.url)&&(!x.date||Date.parse(x.date)>=now-2*DAY)).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8); // Some indexes stamp all 1,000+ archive files with the current time; only the newest few can hold today's articles.
   return (await pool(children.map(x=>async()=>{try{return sitemapLinks(await fetchText(x.url,allowed,8000),source,now)}catch(e){endpointErrors.push(x.url+': '+String(e));return []}}),2)).flat();
  }catch(e){endpointErrors.push(url+': '+String(e));return []}}),2);
  const unique=new Map(candidates.map(s=>[s.url,s]));for(const s of inventory.flat())if(!unique.has(s.url))unique.set(s.url,{...s,origin:'sitemap'});candidates=[...unique.values()];
 }catch(e){endpointErrors.push(String(e))}
 // Keep the work list small (D1 rows are size-limited): the source's own feed before site-wide sitemap extras, newest first,
 // then a bounded slice of items whose date still has to be verified (missing, or in the future because of a feed timezone slip).
 {const feedFirst=(s:Story)=>s.origin==='sitemap'?1:0;const fresh=candidates.filter(s=>s.published&&in24h(s.published,now)).sort((a,b)=>feedFirst(a)-feedFirst(b)||b.published-a.published),unknown=candidates.filter(s=>!s.published||s.published>now).sort((a,b)=>feedFirst(a)-feedFirst(b));candidates=[...fresh.slice(0,400),...unknown.slice(0,Math.max(0,400-Math.min(fresh.length,400)))]}
 if(!candidates.length)throw new Error('Chưa tìm được bài hợp lệ từ trang nguồn hoặc sitemap'+(endpointErrors.length?': '+endpointErrors.join('; '):''));

 progress={candidates,next:0,endpointErrors};
 }
 const allCandidates=candidates;const startIndex=progress.next||0;candidates=allCandidates.slice(startIndex,startIndex+12);
 let dateErrors=0,bodyErrors=0,emptyBodies=0;
 const pages=new Map<string,string>();
 const verify=candidates.filter(s=>source.id==='tbn'||!s.published||s.published>now);const verified=await pool(verify.map(s=>async()=>{try{const saved=await db(env).prepare('SELECT payload,succeeded_at FROM feed_cache WHERE key = ?').bind('article-date:'+s.url).first<{payload:string;succeeded_at:number}>();if(saved&&Date.now()-saved.succeeded_at<DAY)return {...s,...JSON.parse(saved.payload),timeBasis:'article' as const};await allowedByRobots(env,{...source,url:s.url});const page=await fetchText(s.url,allowed,9000);pages.set(s.url,page);const published=articleDate(page),title=articleTitle(page);if(published)await db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,succeeded_at=excluded.succeeded_at').bind('article-date:'+s.url,JSON.stringify({published,title:title||s.title}),Date.now(),Date.now()).run();return {...s,published,title:title||s.title,timeBasis:'article' as const}}catch{dateErrors++;return {...s,published:0}}}),3);
 const verifiedMap=new Map(verified.map(s=>[s.url,s]));const current=await pool(candidates.map(s=>verifiedMap.get(s.url)||s).filter(s=>in24h(s.published,Date.now())).map(s=>async()=>{
 const stockMatches=matchStocks(s.title,'',stocks);
 const key='article-classification:v5-impact2-editorial1:'+s.url;const cached=await db(env).prepare('SELECT payload,succeeded_at FROM feed_cache WHERE key = ?').bind(key).first<{payload:string;succeeded_at:number}>();let matches:typeof stockMatches=stockMatches,topics=economyTopics(s.title),fingerprint:number[]=[],impactBody='';
 if(cached&&Date.now()-cached.succeeded_at<3600000&&JSON.parse(cached.payload).registryCount===stocks.length){const info=JSON.parse(cached.payload);impactBody=info.impactBody||'';fingerprint=info.fingerprint||[];matches=(info.matches||[]).filter((m:any)=>stocks.some(x=>x.symbol===m.symbol));topics=info.topics||topics}
 else try{await allowedByRobots(env,{...source,url:s.url});const page=pages.get(s.url)||await fetchText(s.url,allowed,9000);const body=articleBody(page);impactBody=body.slice(0,1800);if(!body)emptyBodies++;fingerprint=contentFingerprint(body);matches=stockMatches.length?stockMatches:matchStocks(s.title,body,stocks);topics=economyTopics(s.title,body);await db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,succeeded_at=excluded.succeeded_at').bind(key,JSON.stringify({matches,topics,fingerprint,impactBody,registryCount:stocks.length}),Date.now(),Date.now()).run()}catch{bodyErrors++}
 const classified={...s,stockMatches:matches,economyTopics:topics,stockRuleVersion:4,ingestVersion:3,dedupVersion:1,contentFingerprint:fingerprint,category:matches.some(m=>m.basis==='title')?'stock':topics.length?'economy':matches.length&&matches.length<=3?'stock':'excluded'};return classified;
 }),3);
 const audit={processed:startIndex+candidates.length,complete:startIndex+candidates.length>=allCandidates.length,discovered:allCandidates.length,in24h:current.length,unknownDate:candidates.map(s=>verifiedMap.get(s.url)||s).filter(s=>!s.published).length,dateErrors,bodyErrors,emptyBodies,eligible:current.filter(s=>s.category!=='excluded').length,excluded:current.filter(s=>s.category==='excluded').length,endpointErrors,checkedAt:Date.now()};
 for(const key of ['in24h','unknownDate','dateErrors','bodyErrors','emptyBodies','eligible','excluded'] as const)audit[key]+=(progress.audit?.[key]||0);progress.audit=audit;
 await db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,attempted_at=excluded.attempted_at,succeeded_at=excluded.succeeded_at').bind('news-audit:'+source.id,JSON.stringify(audit),Date.now(),Date.now()).run();
 const previous=await db(env).prepare('SELECT payload FROM feed_cache WHERE key = ?').bind('news:'+source.id).first<{payload:string}>();const merged=new Map<string,Story>();if(previous)for(const s of JSON.parse(previous.payload)||[])if(in24h(s.published)&&s.stockRuleVersion===4)merged.set(s.url,s);for(const s of current)merged.set(s.url,s);const payload=[...merged.values()].sort((a,b)=>b.published-a.published);progress.next=startIndex+candidates.length;const finished=Date.now();await db(env).batch([
 db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,attempted_at=excluded.attempted_at,succeeded_at=excluded.succeeded_at,error=NULL').bind('news:'+source.id,JSON.stringify(payload),finished,finished),
 db(env).prepare('INSERT INTO feed_cache (key,payload,attempted_at,succeeded_at,error) VALUES (?,?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,attempted_at=excluded.attempted_at,succeeded_at=excluded.succeeded_at').bind(progressKey,JSON.stringify(progress),finished,finished)
 ]);return payload;
}
export async function refreshAll(env:any,scope:'all'|'market'|'news'='all',sourceId?:string,force=false){
 const settings=await getSettings(env);const assets=configuredAssets(settings);const jobs:(()=>Promise<any>)[]=[];const refresh=(env:any,key:string,ttl:number,job:()=>Promise<any[]>)=>refreshOne(env,key,force?0:ttl,job);
 if(scope!=='news'){
  for(const a of assets.filter(a=>a.provider==='tradingview'&&!settings.hiddenAssets.includes(a.id)))jobs.push(()=>refresh(env,'market:'+a.id,300,async()=>[{...parseTradingViewHrc(await limitedText(await safeFetch(HRC_URL,['vn.tradingview.com'])),Date.now()),id:a.id}]));
  for(const a of assets.filter(a=>a.provider==='yahoo'&&!settings.hiddenAssets.includes(a.id)))jobs.push(()=>refresh(env,'market:'+a.id,120,async()=>{const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(a.symbol)+'?interval=1d&range=1d';const json=await (await safeFetch(url,['query1.finance.yahoo.com'])).json();return [parseYahoo(json,a)]}));
  jobs.push(()=>refresh(env,'market:crypto',300,async()=>{const coins=assets.filter(a=>a.provider==='coingecko'&&!settings.hiddenAssets.includes(a.id));if(!coins.length)return [];try{const url='https://api.coingecko.com/api/v3/simple/price?ids='+coins.map(a=>a.symbol).join(',')+'&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true';const j:any=await (await safeFetch(url,['api.coingecko.com'])).json();const now=Date.now();const quotes:Quote[]=coins.map(a=>{const c=j[a.symbol];if(!c||!Number.isFinite(c.usd)||!c.last_updated_at||c.last_updated_at*1000>now+60000)throw new Error('Thiếu giá/thời điểm tiền điện tử');const percent=Number.isFinite(c.usd_24h_change)?c.usd_24h_change:null;return {id:a.id,price:c.usd,percent,change:percent!==null&&percent>-100?c.usd-c.usd/(1+percent/100):null,time:c.last_updated_at*1000,fetched:now,source:'CoinGecko',url:'https://www.coingecko.com/en/coins/'+a.symbol,label:'Gần thời gian thực',basis:'So 24 giờ trước'}});return quotes;}catch{const ticker:Record<string,string>={btc:'BTC-USD',eth:'ETH-USD',sol:'SOL-USD',bnb:'BNB-USD',link:'LINK-USD'};return await pool(coins.map(a=>async()=>{const symbol=ticker[a.id];if(!symbol||assets.find(x=>x.id===a.id)?.symbol!==initialSourcesCoin(a.id))throw new Error('CoinGecko chưa cung cấp dữ liệu cho '+a.name);const json=await(await safeFetch('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?interval=1d&range=1d',['query1.finance.yahoo.com'])).json();const q=parseYahoo(json,{...a,symbol});return {...q,source:'Yahoo Finance',label:'Gần thời gian thực',basis:'Biến động theo Yahoo',detail:'Nguồn dự phòng khi CoinGecko không khả dụng. Mức biến động và giá đều từ Yahoo Finance, không ghép với nguồn khác.'}}),3)}}));
  for(const a of assets.filter(a=>a.provider==='investing'&&!settings.hiddenAssets.includes(a.id)))jobs.push(()=>refresh(env,'market:'+a.id,60,async()=>[{...parseInvestingQuote(await limitedText(await safeFetch(INVESTING_URLS.gold,['vn.investing.com'])),'gold',Date.now()),id:a.id}]));
 }
 if(scope!=='market'){const stocks=await listedStocks(env);for(const s of settings.sources.filter(s=>s.enabled&&(!sourceId||s.id===sourceId)))jobs.push(()=>refresh(env,'news:'+s.id,s.interval,()=>loadNews(env,s,stocks)));}
 const results=await pool(jobs,5);
 const progress=sourceId?await db(env).prepare('SELECT payload FROM feed_cache WHERE key=?').bind('news-progress:'+sourceId).first<{payload:string}>():null;const state=progress?JSON.parse(progress.payload):null;return {finishedAt:Date.now(),results,more:!!state&&state.next<state.candidates.length,processed:state?.next,total:state?.candidates.length};
}

async function listedStocks(env:any):Promise<ListedStock[]>{
 await refreshOne(env,'registry:listed',3600,async()=>{
 const host='bgapidatafeed.vps.com.vn';const get=async(url:string)=>{try{return await(await safeFetch(url,[host],12000)).json()}catch{return await(await safeFetch(url,[host],12000)).json()}};
 const metadata:any=await get('https://'+host+'/getlistallstock');if(!Array.isArray(metadata))throw new Error('Danh mục nguồn không hợp lệ');
 const symbols=metadata.filter(r=>r.type==='S'&&['HOSE','HNX'].includes(r.post_to)).map(r=>r.stock_code);const jobs=[];for(let i=0;i<symbols.length;i+=80){const batch=symbols.slice(i,i+80);jobs.push(()=>get('https://'+host+'/getliststockdata/'+batch.join(',')))}
 const quotes=(await pool(jobs,4)).flat();return parseVpsListedStocks(metadata,quotes);
 });
 const row=await db(env).prepare('SELECT payload FROM feed_cache WHERE key = ?').bind('registry:listed').first<{payload:string}>();const saved=storedRegistry(row?.payload);return saved.length?saved:seed.stocks;
}

function initialSourcesCoin(id:string){return ({btc:"bitcoin",eth:"ethereum",sol:"solana",bnb:"binancecoin",link:"chainlink"} as Record<string,string>)[id]}
