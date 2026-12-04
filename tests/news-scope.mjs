// Scope, classification, ticker matching, entity decoding, body extraction and dedup rules added on 2026-12-04.
import ts from 'typescript';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'news-scope-'));
try{
 for(const name of ['parsers','stock-news','news-impact','news-editorial','news-policy','news-dedup'])fs.writeFileSync(path.join(dir,name+'.mjs'),ts.transpileModule(fs.readFileSync(new URL('../lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/from '(.\/[^']+)'/g,"from '$1.mjs'"));
 const load=name=>import(pathToFileURL(path.join(dir,name+'.mjs')));
 const {clean}=await load('parsers');const {matchStocks,articleBody}=await load('stock-news');const {classifyStory,filterReason,trustedSource}=await load('news-policy');const {deduplicateNews,sameNews}=await load('news-dedup');
 const now=Date.now();
 const listed=[{symbol:'LHG',name:'Công ty cổ phần Long Hậu',shortName:'Long Hậu',exchange:'HOSE'},{symbol:'HPG',name:'Công ty cổ phần Tập đoàn Hòa Phát',shortName:'Tập đoàn Hòa Phát',exchange:'HOSE'},{symbol:'VCB',name:'Ngân hàng TMCP Ngoại thương Việt Nam',shortName:'Vietcombank',exchange:'HOSE'},{symbol:'VND',name:'Công ty cổ phần Chứng khoán VNDIRECT',shortName:'VNDIRECT',exchange:'HOSE'},{symbol:'EVG',name:'Công ty cổ phần Tập đoàn Everland',shortName:'Everland',exchange:'HOSE'},{symbol:'BID',name:'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam',shortName:'BIDV',exchange:'HOSE'},{symbol:'TCB',name:'Ngân hàng TMCP Kỹ thương Việt Nam',shortName:'Techcombank',exchange:'HOSE'},{symbol:'CTG',name:'Ngân hàng TMCP Công thương Việt Nam',shortName:'VietinBank',exchange:'HOSE'}];
 const story=(title,extra={})=>({id:title,url:'https://example.com/'+encodeURIComponent(title),title,sourceId:'tnck',source:'ĐTCK',published:now-60000,collected:now,category:'excluded',timeBasis:'article',stockRuleVersion:4,stockMatches:[],economyTopics:[],...extra});
 const body=symbols=>symbols.map(symbol=>({symbol,exchange:'HOSE',basis:'body'}));

 // Named entities left in publisher titles
 assert.equal(clean("Hai '&ocirc;ng lớn' ng&acirc;n h&agrave;ng gỡ &aacute;p lực t&agrave;i ch&iacute;nh"),"Hai 'ông lớn' ngân hàng gỡ áp lực tài chính");
 assert.equal(clean('&Ocirc; t&ocirc; &ndash; R&amp;D &unknown;'),'Ô tô – R&D &unknown;');

 // Ticker labelled by the publisher in the title
 assert.deepEqual(matchStocks('Everland (EVG) muốn thoái toàn bộ vốn tại Everland An Giang','',listed).map(m=>m.symbol+':'+m.basis),['EVG:title']);
 assert.deepEqual(matchStocks('Doanh nghiệp khu công nghiệp (HOSE: LHG) họp cổ đông','',listed).map(m=>m.symbol),['LHG']);
 assert.equal(matchStocks('Tỷ giá 26.000 đồng (VND) đổi 1 USD','',listed).length,0,'currency code is not VNDIRECT');
 assert.equal(matchStocks('LHG và những câu chuyện bên lề','',listed).length,0,'bare ticker without context stays unmatched');

 // Body extraction: JSON-LD without articleBody must not hide the article container; new containers
 const paragraphs='<p>'+'Giá vàng thế giới tăng mạnh trong phiên giao dịch. '.repeat(12)+'</p>';
 assert.ok(articleBody('<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Organization"}]}</script><article class="fck_detail ">'+paragraphs+'</article>').length>200);
 assert.ok(articleBody('<div id="content_detail_news">'+paragraphs+'</div>').length>200);
 assert.ok(articleBody('<div class="b-maincontent"><div class="entry">'+paragraphs+'</div></div>').length>200);

 // Classification: a ticker in the body does not turn a market story into a company story
 assert.equal(classifyStory(story('VN-Index tiếp tục suy yếu và thiếu động lực hồi phục',{category:'stock',stockMatches:body(['VCB','HPG','BID','TCB']),economyTopics:['Thị trường chứng khoán']}),listed).category,'economy');
 assert.equal(classifyStory(story('Long Hậu (LHG) sắp đầu tư dự án 473,8 tỷ đồng tại Đà Nẵng',{stockMatches:body(['LHG'])}),listed).category,'stock');
 assert.equal(classifyStory(story('Doanh nghiệp bất động sản hợp tác đầu tư bệnh viện quốc tế',{stockMatches:body(['LHG'])}),listed).category,'stock','company story without topic, up to 3 tickers');
 assert.equal(classifyStory(story('Sự kiện doanh nghiệp đáng chú ý trong ngày',{stockMatches:body(['LHG','HPG','VCB','BID'])}),listed).category,'pending','round-up of many tickers is not one company');
 assert.equal(classifyStory(story('Giá vàng miếng tại Vietcombank tăng 600.000 đồng',{economyTopics:['Hàng hóa']}),listed).category,'economy','price tables stay in economy news');
 assert.equal(classifyStory(story('Tin tổng hợp',{stockMatches:body(['ZZZ'])}),listed).stockMatches.length,0,'unlisted ticker dropped');

 // Scope: specialist sources keep everything except the off-topic list
 const scoped=(title,extra)=>filterReason(classifyStory(story(title,extra),listed));
 assert.equal(scoped('Ba tháng liên tiếp xuất siêu đã kéo nhập siêu xuống còn 7,81 tỷ USD'),null);
 assert.equal(scoped('Tiếp tục hoán đổi kỳ hạn 6 tháng thêm 2 tỷ'),null,'no keyword needed on a specialist source');
 assert.match(scoped('Lịch cúp điện Cần Thơ ngày mai 5/12',{sourceId:'vietnambiz'}),/Ngoài phạm vi/);
 assert.match(scoped('Hoa hậu chia sẻ bí quyết giữ dáng'),/Ngoài phạm vi/);
 assert.equal(scoped('Sức khỏe tài chính của doanh nghiệp bất động sản cải thiện'),null);
 assert.equal(scoped('Hoa hậu doanh nhân mua 5 triệu cổ phiếu'),null,'financial headline overrides the off-topic list');
 // General papers: section feed is trusted, site-wide sitemap needs evidence
 assert.equal(trustedSource(story('x',{sourceId:'tuoitre',origin:'feed'})),true);
 assert.equal(trustedSource(story('x',{sourceId:'tuoitre',origin:'sitemap'})),false);
 assert.equal(trustedSource(story('x',{sourceId:'cafef',origin:'feed'})),false);
 assert.equal(scoped('Chuyện nhỏ ở một con phố',{sourceId:'tuoitre',origin:'feed'}),null);
 assert.match(scoped('Xác định 8 đội đi tiếp ở giải cấp CLB hạng 2 châu Á',{sourceId:'tuoitre',origin:'sitemap'}),/báo tổng hợp/);
 assert.equal(scoped('NHNN bơm hơn 152.000 tỷ đồng qua kênh thị trường mở',{sourceId:'cafef'}),null);
 assert.equal(scoped('Vinh danh thương hiệu Hòa Phát',{sourceId:'thanhnien',origin:'sitemap'}),null,'listed company in the title');
 assert.equal(scoped('Câu chuyện cuối tuần',{sourceId:'thanhnien',origin:'sitemap',economyTopics:['Vĩ mô','Hàng hóa']}),null,'two body topics');
 assert.match(scoped('Câu chuyện cuối tuần',{sourceId:'thanhnien',origin:'sitemap',economyTopics:['Chính trị']}),/báo tổng hợp/);

 // Dedup behaves as before with the cached features
 const fp=Array.from({length:200},(_,i)=>i*7+1);
 const a=story('Ngân hàng Nhà nước giảm lãi suất điều hành thêm 0,5 điểm phần trăm',{category:'economy',contentFingerprint:fp}),b=story('NHNN hạ lãi suất: tác động thế nào tới thị trường?',{category:'economy',sourceId:'cafef',contentFingerprint:fp.slice(0,180)}),c=story('Giá dầu Brent tăng 3% sau quyết định của OPEC',{category:'economy',contentFingerprint:fp.map(n=>n+100000)});
 assert.equal(sameNews(a,b),true,'reposted body');assert.equal(sameNews(a,c),false);
 const unique=deduplicateNews([a,b,c]);assert.equal(unique.length,2);assert.ok(unique.some(s=>s.url===a.url),'clearer headline represents the group');
 console.log('PASS: entity decoding; labelled tickers; body containers; body-only tickers keep market stories in economy; specialist sources kept without keywords; off-topic list; general-paper sitemap needs evidence; dedup unchanged.');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
