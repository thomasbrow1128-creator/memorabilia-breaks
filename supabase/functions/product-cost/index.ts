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
const types:Record<string,string>={"1732906722534199414":"Pairs","1732629409374703734":"Teams","1732906729764262006":"Divisions","1732952415246258294":"Sweet 16"};
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 try{
 const b=await req.json();if(!await validPinSession(b.session))return reply({error:"Operator PIN required"},401);
 const start=Number(b.start),end=Number(b.end);
 if(!Number.isInteger(start)||!Number.isInteger(end)||end<=start||end-start>93*86400)return reply({error:"Select a date range up to 93 days."},400);
 let token;try{token=await getShopToken()}catch{
 const anon=env("SUPABASE_ANON_KEY");const r=await fetch(env("SUPABASE_URL")+"/functions/v1/pairs-inventory",{method:"POST",headers:{apikey:anon,Authorization:"Bearer "+anon,"Content-Type":"application/json"},body:JSON.stringify({action:"shipping_token_refresh",session:b.session})});if(!r.ok)throw Error("Shop authorization needs renewal");token=await getShopToken();
 }
 async function call(path:string,params:Record<string,string>,payload?:unknown){
 const q:Record<string,string>={app_key:env("TIKTOK_APP_KEY"),shop_cipher:env("PAIRS_SHOP_CIPHER"),timestamp:String(Math.floor(Date.now()/1000)),...params};const raw=payload===undefined?"":JSON.stringify(payload);q.sign=await signed(path,q,raw,env("TIKTOK_APP_SECRET"));
 const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method:payload===undefined?"GET":"POST",headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:payload===undefined?undefined:raw});const d=await r.json();if(!r.ok||String(d.code)!=="0")throw Error("TikTok "+path.split("/").slice(-2).join("/")+" rejected: "+String(d.code)+" "+String(d.message||"").slice(0,200));return d.data;
 }
 const q:Record<string,string>={page_size:"50"};if(typeof b.page_token==="string"&&b.page_token.length<4096&&b.page_token)q.page_token=b.page_token;
 const data=await call("/order/202309/orders/search",q,{create_time_ge:start,create_time_lt:end});
 if(!Array.isArray(data?.orders))throw Error("Unexpected order search response");
 const rows=data.orders.filter((o:any)=>!["UNPAID","CANCELLED","ON_HOLD"].includes(o.status)).map((o:any)=>{
 const payment=o.payment||{},items=o.line_items||[];const cats=[...new Set(items.map((i:any)=>i.is_auction===true||i.order_type==="AUCTION"||o.is_auction===true||o.order_type==="AUCTION"?"Auctions":types[String(i.product_id)]||"Other / unclassified"))];
 const category=cats.length===1?cats[0]:cats.length>1?"Mixed":"Other / unclassified";
 return {id:String(o.id),date:o.create_time,status:o.status,category,revenue:money(payment.sub_total),buyer_shipping:money(payment.shipping_fee),currency:payment.currency||null,packages:(o.packages||[]).map((p:any)=>String(p.id||p.package_id||"")).filter(Boolean),shipping_cost:null,settlement:"Unverified"};
 });
 const errors:Record<string,number>={};
 for(let i=0;i<rows.length;i+=5){
 await Promise.all(rows.slice(i,i+5).map(async(row:any)=>{
 if(!/^\d{1,32}$/.test(row.id)||row.currency!=="USD")return;
 try{
 const fin=await call("/finance/202501/orders/"+row.id+"/statement_transactions",{});
 if(String(fin?.order_id)!==row.id||fin.currency!=="USD"||!Array.isArray(fin.sku_transactions)||!fin.sku_transactions.length||!fin.sku_transactions.every((t:any)=>t.statement_id))return;
 const net=money(fin.shipping_cost_amount);
 const actual=fin.sku_transactions.map((t:any)=>money(t.shipping_cost_breakdown?.actual_shipping_fee_amount));
 const buyer=fin.sku_transactions.map((t:any)=>money(t.shipping_cost_breakdown?.customer_paid_shipping_fee_amount));
 row.shipping_cost=actual.every((v:any)=>v!==null)?-actual.reduce((a:number,v:number)=>a+v,0):null;
 row.net_shipping_cost=net===null?null:-net;
 row.settled_buyer_shipping=buyer.every((v:any)=>v!==null)?buyer.reduce((a:number,v:number)=>a+v,0):null;
 row.settled_revenue=money(fin.revenue_amount);
 row.settlement="Settled";
 }catch(e){const msg=e instanceof Error?e.message:"Finance lookup unavailable";errors[msg]=(errors[msg]||0)+1;row.settlement="Finance unavailable / pending";}
 }));
 }
 return reply({ok:true,rows,next_page_token:data.next_page_token||"",finance_errors:errors,warning:"Actual shipping and net settlement charges are separate. Pending orders are excluded from settled totals."});
 }catch(e){return reply({error:e instanceof Error?e.message:"Finance lookup failed"},502)}
});