import {EDITORIAL_RULES} from './news-editorial';
import {investorScope} from './news-impact';
import type {Story} from './catalog';
import {in24h} from './parsers';
import {matchStocks,normalize,type ListedStock} from './stock-news';
export const NEWS_POLICY = {
 version: 4,
 savedOn: '2026-12-04',
 keywordRequired: false,
 unmatchedAction: 'keep-specialist-sources',
 semanticClassification: 'not-connected',
 rules: [
  'Phục vụ nhà đầu tư chứng khoán chuyên nghiệp: chỉ tin thị trường, vĩ mô, tài chính, ngành và doanh nghiệp có thông tin thực chất.',
  'Loại tin giải trí, đời tư, người nổi tiếng, mẹo sống, thể thao, lịch cúp điện và tương tự, trừ khi tiêu đề có thông tin tài chính rõ ràng.',
  ...EDITORIAL_RULES,

  'Thu thập từ nguồn đã chọn trước khi phân loại; chỉ bài có thời gian xuất bản xác minh trong 24 giờ.',
  'Báo chuyên kinh tế – tài chính và chuyên mục kinh doanh của báo tổng hợp: giữ mọi bài, không cần keyword; chỉ loại theo danh sách chủ đề ngoài phạm vi.',
  'Bài lấy từ sitemap toàn trang của báo tổng hợp (Tuổi Trẻ, Thanh Niên, VietNamNet, CafeF): cần tiêu đề có chủ đề kinh tế – tài chính, nêu doanh nghiệp niêm yết, hoặc nội dung khớp từ hai nhóm chủ đề kinh tế.',
  'Bài bị lọc không mất: nằm trong mục Tin bị lọc kèm lý do, có thể đưa lại vào bản tin; lựa chọn được lưu theo URL.',
  'Tin chứng khoán: tiêu đề nêu doanh nghiệp HOSE/HNX (tên, hoặc mã đặt trong ngoặc/kèm chữ cổ phiếu, mã, HOSE, HNX), sự kiện sở hữu vốn, niêm yết, phát hành, cổ tức; hoặc bài không có chủ đề kinh tế mà nội dung chỉ nêu tối đa 3 mã.',
  'Bài nhắc mã trong nội dung nhưng thuộc chủ đề thị trường, vĩ mô, hàng hóa (nhận định thị trường, giá vàng, khối ngoại…) ở dòng Tin kinh tế.',
  'Tin kinh tế gồm vĩ mô, giá hàng hóa, chính trị, chứng khoán thế giới và Việt Nam, chính sách tài chính – kinh tế; bài phù hợp nhưng chưa phân loại chi tiết cũng vào dòng này.',
  'AI phân loại theo ý nghĩa cần dịch vụ được kết nối; hiện chỉ có nhận diện theo quy tắc.',
  'Xóa tin được lưu lâu dài: ẩn bài đã xóa và bài có tiêu đề rất tương tự cùng nhóm, không áp dụng khi số liệu khác hoặc bài tương tự đã được bạn chấm sao. Có thể khôi phục và bỏ mẫu loại.',
  'Lọc trùng giữa nguồn và ưu tiên tiêu đề gốc rõ ràng hơn.',
 ],
} as const;
export function pendingReview(story:Story,now=Date.now()):Story|null {
 if(!investorScope(story)||!in24h(story.published,now)||story.category!=='excluded'&&story.category!=='pending')return null;
 return {...story,category:'pending',reviewReason:story.reviewReason||'Chưa xác định được chủ đề bằng quy tắc hiện tại; chưa có AI phân loại theo ý nghĩa.'};
}

// General-interest publishers: their site-wide sitemaps carry sport, lifestyle, crime… next to business news.
export const GENERAL_SOURCES=new Set(['tuoitre','thanhnien','vietnamnet','cafef']);
/** Specialist business papers, and the business section feed of a general paper, are kept without keyword evidence. */
export const trustedSource=(story:Story)=>!GENERAL_SOURCES.has(story.sourceId)||story.origin==='feed'&&story.sourceId!=='cafef';
const offTopic=/\b(le giang|son tung|doi tu|showbiz|nguoi dep|hoa hau|a hau|ca si|dien vien|mv|am nhac|phim anh|hon nhan|hen ho|thoi trang|meo|bi quyet|suc khoe(?! tai chinh| doanh nghiep| ngan hang| nen kinh te)|bong da|bong chuyen|hlv|vi dang|mon ngon|lich (?:cup|cat) dien|tu vi|cung hoang dao|du bao thoi tiet|ket qua xo so|tin moi y te)\b/;
const finance=/\b(loi nhuan|doanh thu|co tuc|bao cao tai chinh|ket qua kinh doanh|co phieu|trai phieu|phat hanh von|m a|don hang|cong suat|gia co phieu|chung khoan|vn index|lai suat|ty gia)\b/;
const businessTitle=/\b(kinh te|kinh doanh|doanh nghiep|tang truong|lam phat|gdp|cpi|pmi|fdi|ngan sach|dau tu|lai suat|chi phi vay|ty gia|tin dung|tien te|tai khoa|tai chinh|thue|hai quan|chung khoan|ttck|vn index|vnindex|co phieu|co tuc|trai phieu|loi nhuan|doanh thu|von|nha dau tu|thi truong|khoi ngoai|niem yet|ipo|xuat khau|nhap khau|xuat sieu|nhap sieu|kim ngach|thuong mai|ban le|cung cau|logistics|cuoc|van tai|san xuat|tieu dung|trung phat|fed|ecb|boj|quy hoach|ngan hang|nang hang|bao hiem|bat dong san|nha dat|nha o xa hoi|chung cu|can ho|khu cong nghiep|nha may|du an|cao toc|san bay|duong sat|metro|cang bien|bitcoin|tien so|tien ma hoa|gia vang|vang (?:mieng|nhan|sjc|the gioi|trong nuoc)|usd|ngoai te|dau tho|xang|gia (?:dau|bac|thep|dien|gas|ca phe|gao|lua|cao su|heo|nha|dat|thue|ban|tri)|tang gia|giam gia|dien gio|dien mat troi|nang luong|nong san|ty dong|ty usd|trieu usd|nghin ty|tang luong|luong toi thieu|luong co so|thuong tet)\b/;
const commodityPrices=(title:string)=>/giá (?:vàng|xăng|dầu)|vàng miếng|vàng nhẫn/i.test(title)&&!/cổ phiếu|cổ tức|lợi nhuận|doanh thu|phát hành|niêm yết/i.test(title);
const symbolSets=new WeakMap<ListedStock[],Set<string>>();
/**
 * Category from what the article is about, recomputed on every read so rule changes also apply to stored stories.
 * A ticker that only appears in the body does not make a market, macro or commodity story a company story.
 */
export function classifyStory(story:Story,listed:ListedStock[]):Story {
 let symbols=symbolSets.get(listed);if(!symbols){symbols=new Set(listed.map(s=>s.symbol));symbolSets.set(listed,symbols)}
 const title=matchStocks(story.title,'',listed);
 const body=(story.stockMatches||[]).filter(m=>m.basis==='body'&&symbols!.has(m.symbol)&&!title.some(t=>t.symbol===m.symbol));
 const topics=story.economyTopics||[],prices=commodityPrices(story.title);
 const category=title.length&&!prices?'stock':topics.length||prices?'economy':body.length&&body.length<=3?'stock':'pending';
 return {...story,stockMatches:[...title,...body],category};
}
/** Why a classified story is left out of the newsletter; null when it stays. */
export function filterReason(story:Story):string|null {
 const h=normalize(story.title);
 if(h.length<8)return 'Không đọc được tiêu đề bài.';
 if(offTopic.test(h)&&!finance.test(h))return 'Ngoài phạm vi: giải trí, đời sống, thể thao hoặc thông báo dịch vụ.';
 if(trustedSource(story))return null;
 if(businessTitle.test(h)||story.stockMatches?.some(m=>m.basis==='title')||(story.economyTopics?.length||0)>=2)return null;
 return 'Bài từ sitemap toàn trang của báo tổng hợp; tiêu đề và nội dung chưa cho thấy chủ đề kinh tế – tài chính.';
}
