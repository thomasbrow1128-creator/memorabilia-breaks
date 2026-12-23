const env=(k:string)=>Deno.env.get(k)||"";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const enc=new TextEncoder();
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b)).map(v=>v.toString(16).padStart(2,"0")).join("");
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const unb64=(s:string)=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
async function seal(v:unknown){const k=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode("shipping-session-v1:"+env("SUPABASE_SERVICE_ROLE_KEY"))),"AES-GCM",false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));return b64(iv)+"."+b64(new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},k,enc.encode(JSON.stringify(v)))));}
async function unseal(s:string){try{if(typeof s!=="string"||s.length>16000)return null;const [a,b]=s.split(".");const k=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode("shipping-session-v1:"+env("SUPABASE_SERVICE_ROLE_KEY"))),"AES-GCM",false,["decrypt"]);const v=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(a)},k,unb64(b))));return v.exp>Date.now()?v:null}catch{return null}}
async function signed(path:string,q:Record<string,string>,body:string,secret:string){const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(await crypto.subtle.sign("HMAC",key,enc.encode(secret+path+Object.keys(q).sort().map(k=>k+q[k]).join("")+body+secret)))}
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const PIN = Deno.env.get("PAIRS_OPERATOR_PIN") || "";
const SESSION_SECRET = Deno.env.get("PAIRS_SESSION_SECRET") || "";

async function sessionKey() {
  if (!/^\d{4}$/.test(PIN) || SESSION_SECRET.length < 32) throw new Error("PIN authorization not configured");
  return crypto.subtle.importKey("raw", enc.encode("pairs-v1:"+SESSION_SECRET+":"+PIN), {name:"HMAC",hash:"SHA-256"}, false, ["sign","verify"]);
}

async function validPinSession(value: unknown) {
  if (typeof value !== "string" || !/^\d{13}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(value)) return false;
  const [expiry,nonce,signature] = value.split(".");
  if (Number(expiry)<=Date.now() || Number(expiry)>Date.now()+86400000) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, b=>parseInt(b,16));
  return crypto.subtle.verify("HMAC",await sessionKey(),bytes,enc.encode("session:"+expiry+"."+nonce));
}

async function getShopToken(){
 const url=env("SUPABASE_URL"),service=env("SUPABASE_SERVICE_ROLE_KEY");
 const r=await fetch(url+"/rest/v1/tiktok_auth?select=access_token,expires_in,obtained_at&id=eq.1",{headers:{apikey:service,Authorization:"Bearer "+service}});
 if(!r.ok)throw new Error("Shop authorization unavailable");
 const row=(await r.json())[0];
 const expiry=Number(row?.expires_in)>1000000000?Number(row.expires_in)*1000:Date.parse(row?.obtained_at)+Number(row?.expires_in)*1000;
 if(!row?.access_token||!Number.isFinite(expiry)||expiry<=Date.now()+60000)throw new Error("Shop token needs renewal");
 return row.access_token;
}


const money=(v:any)=>v===null||v===undefined||v===""?null:Number.isFinite(Number(v))?Number(v):null;
const types:Record<string,string>={"1732906722534199414":"Pairs","1732629409374703734":"Teams","1732906729764262006":"Divisions","1732952415246258294":"Sweet 16","1732999258891915382":"Sweet 16"};

async function db(path:string,method="GET",body?:unknown){const key=env("SUPABASE_SERVICE_ROLE_KEY");const r=await fetch(env("SUPABASE_URL")+"/rest/v1/"+path,{method,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=representation"},body:body===undefined?undefined:JSON.stringify(body)});if(!r.ok)throw Error("Cache database error "+r.status);return await r.json()}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 let worker=false,leased=false;
 try{
 const b=await req.json();
 if(!await validPinSession(b.session))return reply({error:"Operator PIN required"},401);
 worker=b.action==="sync";
 if(!worker){
 const start=Number(b.start),end=Number(b.end),offset=Number(b.page_token||0);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>31*86400||!Number.isSafeInteger(offset)||offset<0)return reply({error:"Invalid date range"},400);
 const list=await db("product_cost_cache?select=payload&order_date=gte."+start+"&order_date=lt."+end+"&payload->>status=not.in.(UNPAID,CANCELLED,ON_HOLD)&order=order_date.desc,id.asc&limit=500&offset="+offset);
 const state=(await db("product_cost_sync_state?id=eq.1&select=last_success,last_error,last_finance,range_start,range_end,cursor"))[0];
 return reply({ok:true,rows:list.map((r:any)=>r.payload),next_page_token:list.length===500?String(offset+500):"",sync:state});
 }
 const now=new Date(),stamp=now.toISOString();
 const lock=await db("product_cost_sync_state?id=eq.1&or=(lease_until.is.null,lease_until.lt."+encodeURIComponent(stamp)+")","PATCH",{lease_until:new Date(now.getTime()+100000).toISOString()});
 if(!lock.length)return reply({ok:true,busy:true});leased=true;
 const state=lock[0];if(!state.cursor&&!state.last_error&&state.last_success&&now.getTime()-Date.parse(state.last_success)<120000){await db("product_cost_sync_state?id=eq.1","PATCH",{lease_until:null});leased=false;return reply({ok:true,throttled:true});}const ts=Math.floor(now.getTime()/1000);
 let token;try{token=await getShopToken()}catch{const anon=env("SUPABASE_ANON_KEY");const r=await fetch(env("SUPABASE_URL")+"/functions/v1/pairs-inventory",{method:"POST",headers:{apikey:anon,Authorization:"Bearer "+anon,"Content-Type":"application/json"},body:JSON.stringify({action:"shipping_token_refresh",session:b.session})});if(!r.ok)throw Error("Shop authorization needs renewal");token=await getShopToken();}
 async function call(path:string,params:Record<string,string>,payload?:unknown){
 const q:Record<string,string>={app_key:env("TIKTOK_APP_KEY"),shop_cipher:env("PAIRS_SHOP_CIPHER"),timestamp:String(Math.floor(Date.now()/1000)),...params};const raw=payload===undefined?"":JSON.stringify(payload);q.sign=await signed(path,q,raw,env("TIKTOK_APP_SECRET"));const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method:payload===undefined?"GET":"POST",headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:payload===undefined?undefined:raw,signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok||String(d.code)!=="0")throw Error("TikTok "+path.split("/").slice(-2).join("/")+" "+String(d.code)+" "+String(d.message||"").slice(0,150));return d.data;
 }
 const floor=ts-30*86400;
 const legacy=Number(state.range_end)-Number(state.range_start)>31*86400;
 const resume=!!state.cursor&&!legacy;
 const start=resume?Number(state.range_start):legacy||!state.last_success?floor:Math.max(floor,Math.min(ts-3*86400,Math.floor(Date.parse(state.last_success)/1000)-86400));
 const end=resume?Number(state.range_end):ts+1;
 const q:Record<string,string>={page_size:"50"};if(resume)q.page_token=state.cursor;
 let data:any;
 for(let attempt=0;attempt<3;attempt++){
   data=await call("/order/202309/orders/search",q,{create_time_ge:start,create_time_lt:end});
   if(Array.isArray(data?.orders))break;
   if(data&&data.orders==null&&!data.next_page_token&&Number.isSafeInteger(data.total_count)&&data.total_count>=0){
     if(data.total_count===0){data={...data,orders:[]};break;}
     if(resume){
       const cached=await db("product_cost_cache?select=id&order_date=gte."+start+"&order_date=lt."+end+"&limit="+Math.min(data.total_count,1000));
       if(data.total_count<=1000&&Array.isArray(cached)&&cached.length===data.total_count){
         console.info("Product Cost terminal empty page reconciled",JSON.stringify({total:data.total_count,cached:cached.length,start,end}));
         data={...data,orders:[]};break;
       }
     }
   }
   console.warn("Product Cost unexpected order page",JSON.stringify({keys:data&&typeof data==="object"?Object.keys(data):[],ordersType:typeof data?.orders,totalCount:typeof data?.total_count==="number"?data.total_count:null,hasCursor:!!data?.next_page_token,resuming:resume,attempt}));
   if(attempt<2)await new Promise(r=>setTimeout(r,400*(attempt+1)));
 }
 if(!Array.isArray(data?.orders))throw Error("TikTok returned an incomplete order page; saved orders retained. Retry import.");
 if(data.next_page_token&&typeof data.next_page_token!=="string")throw Error("TikTok returned an invalid next page token");
 if(resume&&data.next_page_token===state.cursor)throw Error("TikTok repeated the same order page; retry import.");
 const orders=data.orders.filter((o:any)=>/^\d{1,32}$/.test(String(o.id))&&Number.isSafeInteger(Number(o.create_time)));
 const old=orders.length?await db("product_cost_cache?select=id,payload&id=in.("+orders.map((o:any)=>o.id).join(",")+")"):[];
 const previous=new Map(old.map((r:any)=>[r.id,r.payload]));
 const records=orders.map((o:any)=>{const payment=o.payment||{},items=o.line_items||[];const cats=[...new Set(items.map((i:any)=>i.is_auction===true||i.order_type==="AUCTION"||o.is_auction===true||o.order_type==="AUCTION"?"Auctions":types[String(i.product_id)]||"Other / unclassified"))];return {id:String(o.id),order_date:Number(o.create_time),order_synced_at:stamp,payload:{shipping_cost:null,settlement:"Unverified",...(previous.get(String(o.id)) as any||{}),id:String(o.id),date:o.create_time,status:o.status,category:cats.length===1?cats[0]:cats.length>1?"Mixed":"Other / unclassified",revenue:money(payment.sub_total),buyer_shipping:money(payment.shipping_fee),currency:payment.currency||null,packages:(o.packages||[]).map((p:any)=>String(p.id||p.package_id||"")).filter(Boolean)}}});
 if(records.length)await db("product_cost_cache","POST",records);
 const cursor=data.next_page_token||"";
 await db("product_cost_sync_state?id=eq.1","PATCH",{cursor,range_start:start,range_end:end,last_success:cursor?(legacy?null:state.last_success):stamp,last_error:null});
 const pending=await db("product_cost_cache?select=id,payload&order_date=gte."+floor+"&order=finance_checked_at.asc.nullsfirst&limit=10&payload->>currency=eq.USD&payload->>status=not.in.(UNPAID,CANCELLED,ON_HOLD)");
 let financeError=null;
 for(let i=0;i<pending.length;i+=5)await Promise.all(pending.slice(i,i+5).map(async(r:any)=>{
 const row=r.payload;try{const fin=await call("/finance/202501/orders/"+row.id+"/statement_transactions",{});if(String(fin?.order_id)===row.id&&fin.currency==="USD"&&Array.isArray(fin.sku_transactions)&&fin.sku_transactions.length&&fin.sku_transactions.every((t:any)=>t.statement_id)){const net=money(fin.shipping_cost_amount),actual=fin.sku_transactions.map((t:any)=>money(t.shipping_cost_breakdown?.actual_shipping_fee_amount)),buyer=fin.sku_transactions.map((t:any)=>money(t.shipping_cost_breakdown?.customer_paid_shipping_fee_amount));row.shipping_cost=actual.every((v:any)=>v!==null)?-actual.reduce((a:number,v:number)=>a+v,0):null;row.net_shipping_cost=net===null?null:-net;row.settled_buyer_shipping=buyer.every((v:any)=>v!==null)?buyer.reduce((a:number,v:number)=>a+v,0):null;row.settled_revenue=money(fin.revenue_amount);row.settlement="Settled";}}catch(e){financeError=e instanceof Error?e.message:"Finance lookup failed";if(row.settlement!=="Settled")row.settlement="Finance unavailable / pending";}await db("product_cost_cache?id=eq."+r.id,"PATCH",{payload:row,finance_checked_at:stamp});
 }));
 await db("product_cost_sync_state?id=eq.1","PATCH",{last_finance:stamp,last_error:financeError,lease_until:null});leased=false;
 return reply({ok:true,orders:records.length,finance_checked:pending.length,backfill_complete:!cursor});
 }catch(e){const error=e instanceof Error?e.message:"Sync failed";if(worker&&leased)try{await db("product_cost_sync_state?id=eq.1","PATCH",{last_error:error,lease_until:null})}catch{}return reply({error},502)}
});