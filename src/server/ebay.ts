import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ebaySearchInput,ebayListingSchema,canUseEbayPrice,type EbayListing,type EbayResults } from '../lib/ebay';
import { AppError } from './repository';
import { readCredentials,keychain,credentialsSchema,type Credentials } from './keychain';

const tokenSchema=z.object({access_token:z.string().min(1),expires_in:z.number().positive().max(86400)});
const resultSchema=z.object({itemSummaries:z.array(z.unknown()).max(200).optional()});
const summarySchema=z.object({itemId:z.string(),title:z.string(),itemWebUrl:z.string(),price:z.object({value:z.string(),currency:z.string()}),condition:z.string().optional(),itemLocation:z.object({country:z.string().optional()}).optional(),buyingOptions:z.array(z.string())});

async function safeFetch(fetcher:typeof fetch,url:string,init:RequestInit){
  try{
    const res=await fetcher(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!res.ok){
      await res.body?.cancel();
      if(res.status===401)throw new AppError('eBayの認証に失敗しました。キーを確認してください',401);
      if(res.status===403)throw new AppError('eBay APIの利用権限を確認してください',403);
      if(res.status===429)throw new AppError('eBayの利用上限に達しました。時間を置いて再検索してください',429);
      throw new AppError('eBayから取得できませんでした。キーと接続状況を確認してください',502);
    }
    const reader=res.body?.getReader();if(!reader)throw new Error();
    const chunks:Uint8Array[]=[];let size=0;
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel();throw new Error();}chunks.push(value);}
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  }catch(e){if(e instanceof AppError)throw e;throw new AppError('eBayの通信がタイムアウトしたか、応答を読み取れませんでした。再検索してください',502);}
}

export class EbayClient{
  private token:{value:string;expires:number}|null=null;
  private selections=new Map<string,EbayListing>();
  private running=false;
  private nextRequest=0;
  constructor(private credentials:()=>Promise<Credentials>=readCredentials,private fetcher:typeof fetch=fetch,private clock:()=>number=Date.now){}
  clear(){this.token=null;this.selections.clear();}
  private async accessToken(){
    if(this.token&&this.token.expires>this.clock())return this.token.value;
    const c=await this.credentials();
    const result=tokenSchema.safeParse(await safeFetch(this.fetcher,'https://api.ebay.com/identity/v1/oauth2/token',{
      method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.clientId+':'+c.clientSecret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'client_credentials',scope:'https://api.ebay.com/oauth/api_scope'}).toString(),
    }));
    if(!result.success)throw new AppError('eBayの認証応答を確認できません',502);
    this.token={value:result.data.access_token,expires:this.clock()+(result.data.expires_in-60)*1000};
    return this.token.value;
  }
  private async exclusive<T>(action:()=>Promise<T>){
    if(this.running||this.nextRequest>this.clock())throw new AppError('処理中です。少し待ってから操作してください',429);
    this.running=true;this.nextRequest=this.clock()+2000;
    try{return await action();}finally{this.running=false;}
  }
  async check(){return this.exclusive(async()=>{await this.accessToken();return {connected:true};});}
  async saveCredentials(input:unknown){
    const c=credentialsSchema.parse(input);
    return this.exclusive(async()=>{await keychain('write',c);this.clear();return {configured:true};});
  }
  async search(input:unknown):Promise<EbayResults>{
    const {query}=ebaySearchInput.parse(input);
    return this.exclusive(async()=>{
      const params=new URLSearchParams({q:query,limit:'10',filter:'buyingOptions:{FIXED_PRICE}'});
      const url='https://api.ebay.com/buy/browse/v1/item_summary/search?'+params;
      const get=async()=>safeFetch(this.fetcher,url,{headers:{Authorization:'Bearer '+await this.accessToken(),'X-EBAY-C-MARKETPLACE-ID':'EBAY_US'}});
      let raw:unknown;
      try{raw=await get();}catch(e){if(!(e instanceof AppError)||e.status!==401)throw e;this.token=null;raw=await get();}
      const result=resultSchema.safeParse(raw);
      if(!result.success)throw new AppError('eBayの検索結果の形式が変わっています',502);
      const capturedAt=new Date(this.clock()).toISOString(),items:EbayListing[]=[];
      let skipped=0;
      for(const item of result.data.itemSummaries??[]){
        const parsed=summarySchema.safeParse(item);if(!parsed.success){skipped++;continue;}
        const x=parsed.data;
        // Keep only public, necessary fields. Never use API total as verified competition.
        let cleanUrl='';try{const u=new URL(x.itemWebUrl);u.search='';u.hash='';cleanUrl=u.toString();}catch{}
        const normalized=ebayListingSchema.safeParse({selectionId:randomUUID(),itemId:x.itemId,title:x.title,url:cleanUrl,price:x.price.value,currency:x.price.currency,condition:x.condition??'不明',sellerCountry:x.itemLocation?.country??'不明',buyingOptions:x.buyingOptions,query,capturedAt,marketplace:'EBAY_US',kind:'active'});
        if(!normalized.success){skipped++;continue;}
        if(!items.some(i=>i.itemId===normalized.data.itemId))items.push(normalized.data);
      }
      for(const [id,x] of this.selections)if(this.clock()-Date.parse(x.capturedAt)>15*60000)this.selections.delete(id);
      for(const x of items)this.selections.set(x.selectionId,x);
      while(this.selections.size>100)this.selections.delete(this.selections.keys().next().value!);
      return {items,skipped,capturedAt,query};
    });
  }
  selected(selectionId:string){
    const x=this.selections.get(selectionId);
    if(!x||this.clock()-Date.parse(x.capturedAt)>15*60000)throw new AppError('検索結果の期限が切れました。もう一度検索してください',409);
    if(!canUseEbayPrice(x))throw new AppError('仮試算にはUSDの固定価格だけを利用できます');
    return x;
  }
}
export const ebay=new EbayClient();
