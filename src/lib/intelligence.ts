import { z } from 'zod';
import type { Comparable,Product,Search,Scenario,Settings } from './model';
import { marketStats,profit } from './domain';
import { cameraStateReason } from './camera';

export const redFlags=['MODEL_MISMATCH','VARIANT_UNKNOWN','CONDITION_UNKNOWN','ACCESSORY_MISMATCH','SOLD_SAMPLE_TOO_SMALL','LOW_SELL_THROUGH','STALE_SOURCE_DATA','LISTING_ALREADY_SOLD','POSSIBLE_JUNK','NEGATIVE_DOWNSIDE_PROFIT'] as const;
export type RedFlag=typeof redFlags[number];
export type MatchConfidence='High'|'Medium'|'Low';

const norm=(v:string|undefined)=>v?.normalize('NFKC').trim().toUpperCase().replace(/[\s‐‑‒–—−-]/g,'')??'';
export function canonicalProductKey(p:Pick<Product,'brand'|'model'|'variant'|'catalogId'|'cameraState'>){
  const state=p.cameraState;
  return [norm(p.brand),norm(p.model),norm(p.variant),p.catalogId??'',state?.kit??'',state?.accessories?.slice().sort().join('+')??''].join('|');
}

export function productMatchConfidence(p:Product,c?:Comparable){
  let score=p.identity==='確認済み'?55:p.identity==='高確度'?45:p.identity==='推定'?30:15;
  const reasons:string[]=[];
  if(p.brand)score+=10;else reasons.push('メーカー未確認');
  if(p.model)score+=15;else reasons.push('型番未確認');
  if(p.variant)score+=5;else reasons.push('仕様・バリエーション未記録');
  if(p.catalogId)score+=5;
  if(p.condition!=='中古・未確認')score+=5;else reasons.push('状態未確認');
  if(p.cameraState){
    if(p.cameraState.kit!=='未確認'&&p.cameraState.kitBasis!=='未確認')score+=3;else reasons.push('セット内容未確認');
    if(p.cameraState.accessoriesBasis!=='未確認')score+=2;else reasons.push('付属品未確認');
  }
  if(c){
    if(norm(p.brand)!==norm(c.brand)){score-=35;reasons.push('メーカー不一致');}
    if(norm(p.model)!==norm(c.model)){score-=45;reasons.push('型番不一致');}
    if(norm(p.variant)!==norm(c.variant)){score-=15;reasons.push('仕様不一致');}
    if(p.condition!==c.condition){score-=15;reasons.push('状態不一致');}
    const stateReason=cameraStateReason(p.cameraState,c.cameraState);if(stateReason){score-=15;reasons.push(stateReason);}
    if(c.bundle){score-=20;reasons.push('セット商品');}
  }
  score=Math.max(0,Math.min(100,score));
  const confidence:MatchConfidence=score>=80?'High':score>=60?'Medium':'Low';
  return {score,confidence,reasons};
}

export type MarketMetrics={soldCount:number;activeListingCount:number|null;sellThroughRate:number|null;medianSoldPrice:number|null;averageSoldPrice:number|null;p25SoldPrice:number|null;p75SoldPrice:number|null;minSoldPrice:number|null;maxSoldPrice:number|null;averageShipping:number|null;lastSoldDate:string|null;sampleSize:number;dataSource:string;retrievedAt:string;query:string;productIdentity:string};
export interface MarketResearchProvider{kind:'Official'|'Existing'|'Manual Import'|'Fallback';getProductResearch(p:Product,comparables:Comparable[],searches:Search[],now?:Date):MarketMetrics;}

export const existingMarketResearchProvider:MarketResearchProvider={kind:'Existing',getProductResearch(p,comparables,searches,now=new Date()){
  const stats=marketStats(p,comparables,now),latest=searches.filter(x=>x.productId===p.id&&x.complete).sort((a,b)=>b.observedAt.localeCompare(a.observedAt))[0];
  const fresh=latest&&now.getTime()-Date.parse(latest.observedAt)<=7*86400000?latest:null;
  const shipping=stats.rows.filter(x=>!x.reason&&x.item.shipping!==null).map(x=>Number(x.item.shipping));
  return {soldCount:fresh?.soldCount??stats.count,activeListingCount:fresh?.activeCount??null,sellThroughRate:fresh&&fresh.activeCount>0?fresh.soldCount/fresh.days*30/fresh.activeCount:null,medianSoldPrice:stats.median,averageSoldPrice:stats.mean,p25SoldPrice:stats.q1,p75SoldPrice:stats.q3,minSoldPrice:stats.min,maxSoldPrice:stats.max,averageShipping:shipping.length?shipping.reduce((a,b)=>a+b,0)/shipping.length:null,lastSoldDate:stats.latest,sampleSize:stats.count,dataSource:fresh?'既存の確認済みSold事例＋検索件数':'既存の確認済みSold事例',retrievedAt:now.toISOString(),query:fresh?.query??`${p.brand} ${p.model}`.trim(),productIdentity:canonicalProductKey(p)};
}};

export function marketIntelligence(p:Product,comparables:Comparable[],searches:Search[],snapshots:MarketSnapshot[]=[],now=new Date()):MarketMetrics{
  const base=existingMarketResearchProvider.getProductResearch(p,comparables,searches,now),identity=canonicalProductKey(p);
  const latest=snapshots.filter(s=>s.productId===p.id&&s.productIdentity===identity).sort((a,b)=>b.retrievedAt.localeCompare(a.retrievedAt))[0];
  if(!latest||now.getTime()-Date.parse(latest.retrievedAt)>30*86400000)return base;
  const m=latest.metrics;
  return {...base,soldCount:m.soldCount,activeListingCount:m.activeListingCount,sellThroughRate:m.sellThroughRate??base.sellThroughRate,medianSoldPrice:m.medianSoldPrice??base.medianSoldPrice,averageSoldPrice:m.averageSoldPrice??base.averageSoldPrice,p25SoldPrice:m.p25SoldPrice??base.p25SoldPrice,p75SoldPrice:m.p75SoldPrice??base.p75SoldPrice,minSoldPrice:m.minSoldPrice??base.minSoldPrice,maxSoldPrice:m.maxSoldPrice??base.maxSoldPrice,averageShipping:m.averageShipping??base.averageShipping,lastSoldDate:m.lastSoldDate??base.lastSoldDate,dataSource:m.dataSource,retrievedAt:latest.retrievedAt,query:latest.query};
}

export function profitIntelligence(p:Product,settings:Settings,base:Scenario,comparables:Comparable[],now=new Date()){
  const stats=marketStats(p,comparables,now),expectedSale=stats.median,downsideSale=stats.count>=4?stats.q1:stats.count?stats.min:null;
  const run=(sale:number|null)=>sale===null?null:profit(p,settings,{...base,saleUsd:String(sale),priceSourceKind:'sold',priceEvidence:`確認済みSold ${stats.count}件から計算`});
  const expected=run(expectedSale),downside=run(downsideSale);
  return {expectedSale,downsideSale,expectedProfit:expected?.net??null,downsideProfit:downside?.net??null,breakEvenBuyPrice:expected?Math.max(0,Math.floor(Number(p.price)+expected.net)):null,downsideConfidence:(stats.count>=8?'High':stats.count>=4?'Medium':'Low') as MatchConfidence};
}

export function decisionIntelligence(p:Product,comparables:Comparable[],searches:Search[],settings:Settings,scenario:Scenario,now=new Date(),snapshots:MarketSnapshot[]=[]){
  const market=marketIntelligence(p,comparables,searches,snapshots,now),match=productMatchConfidence(p),profits=profitIntelligence(p,settings,scenario,comparables,now),flags:RedFlag[]=[];
  if(match.confidence==='Low'||p.identity==='不明'||!p.model)flags.push('MODEL_MISMATCH');
  if(!p.variant)flags.push('VARIANT_UNKNOWN');
  if(p.condition==='中古・未確認')flags.push('CONDITION_UNKNOWN');
  if(p.cameraState?.accessoriesBasis==='未確認')flags.push('ACCESSORY_MISMATCH');
  if(market.sampleSize<3)flags.push('SOLD_SAMPLE_TOO_SMALL');
  if(market.sellThroughRate!==null&&market.sellThroughRate<0.2)flags.push('LOW_SELL_THROUGH');
  const latestEvidence=[...comparables.filter(c=>c.productId===p.id).map(c=>c.capturedAt),...searches.filter(s=>s.productId===p.id).map(s=>s.observedAt),...snapshots.filter(s=>s.productId===p.id).map(s=>s.retrievedAt)].sort().at(-1);
  if(latestEvidence&&now.getTime()-Date.parse(latestEvidence)>14*86400000)flags.push('STALE_SOURCE_DATA');
  if(/(?:売り切れ|売切れ|販売済み|SOLD\s*OUT|SOLD)/i.test(p.notes))flags.push('LISTING_ALREADY_SOLD');
  if(p.condition==='故障・部品取り'||/ジャンク|故障|部品取り/i.test(p.notes))flags.push('POSSIBLE_JUNK');
  if(profits.downsideProfit!==null&&profits.downsideProfit<0)flags.push('NEGATIVE_DOWNSIDE_PROFIT');
  const fatal=flags.some(f=>['MODEL_MISMATCH','LISTING_ALREADY_SOLD','POSSIBLE_JUNK','NEGATIVE_DOWNSIDE_PROFIT'].includes(f));
  const target=Number(settings.targetProfit),buy=!fatal&&match.confidence==='High'&&p.identity==='確認済み'&&market.sampleSize>=3&&profits.expectedProfit!==null&&profits.expectedProfit>=target&&profits.downsideProfit!==null&&profits.downsideProfit>=target&&flags.length===0;
  let recommendation:'BUY'|'WATCH'|'SKIP'=buy?'BUY':'WATCH';
  if(fatal||(market.soldCount===0&&market.activeListingCount!==null)||(profits.expectedProfit!==null&&profits.expectedProfit<0))recommendation='SKIP';
  return {recommendation,redFlags:[...new Set(flags)],match,market,profits,targetProfit:target};
}

const nullableNumber=z.number().finite().nullable();
export const marketSnapshotSchema=z.object({id:z.uuid(),productId:z.uuid(),provider:z.enum(['Official','Existing','Manual Import','Fallback']),retrievedAt:z.iso.datetime(),query:z.string(),productIdentity:z.string(),sourceUrl:z.string().default(''),evidence:z.string().default(''),metrics:z.object({soldCount:z.number().int().min(0),activeListingCount:z.number().int().min(0).nullable(),sellThroughRate:nullableNumber,medianSoldPrice:nullableNumber,averageSoldPrice:nullableNumber,p25SoldPrice:nullableNumber,p75SoldPrice:nullableNumber,minSoldPrice:nullableNumber,maxSoldPrice:nullableNumber,averageShipping:nullableNumber,lastSoldDate:z.string().nullable(),sampleSize:z.number().int().min(0),dataSource:z.string()})});
export type MarketSnapshot=z.infer<typeof marketSnapshotSchema>;
const optionalMetric=z.number().finite().nonnegative().nullable();
export const manualMarketSnapshotInput=z.object({query:z.string().trim().min(2).max(300),sourceUrl:z.url().refine(v=>{try{return new URL(v).hostname.endsWith('ebay.com');}catch{return false;}},'eBayのProduct Research URLを入力してください'),soldCount:z.number().int().min(0).max(10000000),activeListingCount:z.number().int().min(0).max(10000000).nullable(),sellThroughPercent:z.number().finite().min(0).max(10000).nullable(),medianSoldPrice:optionalMetric,averageSoldPrice:optionalMetric,p25SoldPrice:optionalMetric,p75SoldPrice:optionalMetric,minSoldPrice:optionalMetric,maxSoldPrice:optionalMetric,averageShipping:optionalMetric,lastSoldDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),evidence:z.string().trim().min(1).max(10000)}).strict().superRefine((v,c)=>{if(v.soldCount===0&&[v.medianSoldPrice,v.averageSoldPrice,v.p25SoldPrice,v.p75SoldPrice,v.minSoldPrice,v.maxSoldPrice].some(x=>x!==null))c.addIssue({code:'custom',path:['soldCount'],message:'Sold 0件のとき価格統計は保存できません'});if(v.minSoldPrice!==null&&v.maxSoldPrice!==null&&v.minSoldPrice>v.maxSoldPrice)c.addIssue({code:'custom',path:['maxSoldPrice'],message:'最高価格は最低価格以上にしてください'});});
export type ManualMarketSnapshotInput=z.infer<typeof manualMarketSnapshotInput>;
export const treasureSchema=z.object({id:z.uuid(),productId:z.uuid(),canonicalKey:z.string(),name:z.string(),brand:z.string(),model:z.string(),variant:z.string(),historicalEbayMedian:nullableNumber,historicalDomesticPrice:z.number().finite(),maxBuyPrice:nullableNumber,expectedProfit:nullableNumber,soldCount:z.number().int().min(0),lastCheckedAt:z.iso.datetime(),createdAt:z.iso.datetime()});
export type Treasure=z.infer<typeof treasureSchema>;
export const procurementSourceSchema=z.object({id:z.uuid(),marketplace:z.string(),sellerOrShopName:z.string(),sellerOrShopUrl:z.string(),firstSeenAt:z.iso.datetime(),lastSeenAt:z.iso.datetime(),productIds:z.array(z.uuid()),successfulPurchaseCount:z.number().int().min(0),successfulSaleCount:z.number().int().min(0),actualProfitTotal:z.number().finite(),problemCount:z.number().int().min(0),notes:z.string(),sourceScore:z.number().int().min(0).max(100),sourceConfidence:z.enum(['High','Medium','Low'])});
export type ProcurementSource=z.infer<typeof procurementSourceSchema>;
export const saleOutcomeSchema=z.object({id:z.uuid(),productId:z.uuid(),actualSalePrice:z.number().finite().nonnegative().nullable(),actualProfit:z.number().finite().nullable(),soldAt:z.iso.datetime().nullable(),createdAt:z.iso.datetime(),updatedAt:z.iso.datetime()});
export type SaleOutcome=z.infer<typeof saleOutcomeSchema>;

export function scoreProcurementSource(source:Pick<ProcurementSource,'productIds'|'successfulPurchaseCount'|'successfulSaleCount'|'problemCount'>,products:Product[]){
  const linked=products.filter(p=>source.productIds.includes(p.id));let score=50;
  score+=Math.min(15,linked.filter(p=>p.identity==='確認済み').length*3);
  score+=Math.min(15,source.successfulPurchaseCount*4);
  score+=Math.min(15,source.successfulSaleCount*5);
  score-=Math.min(40,source.problemCount*10);
  score=Math.max(0,Math.min(100,score));
  const evidence=linked.length+source.successfulPurchaseCount+source.successfulSaleCount;
  return {score,confidence:(evidence>=8?'High':evidence>=3?'Medium':'Low') as MatchConfidence};
}
