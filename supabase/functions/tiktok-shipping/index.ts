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
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 let stage="request parsing";
 try{
 const url=env("SUPABASE_URL"), anon=env("SUPABASE_ANON_KEY"), service=env("SUPABASE_SERVICE_ROLE_KEY");
 const input=await req.json();
 const app=env("TIKTOK_APP_KEY"),secret=env("TIKTOK_APP_SECRET"),shop=env("PAIRS_SHOP_CIPHER");
 if(!app||!secret||!shop||!service)return reply({error:"Server configuration incomplete"},503);
 if(input.action==="login_start"){
 const serviceId="7703960614863128333";
 if(!serviceId)return reply({error:"TikTok sign-in is not configured: service ID required"},503);
 if(typeof input.challenge!=="string"||! /^[a-f0-9]{64}$/.test(input.challenge))return reply({error:"Invalid login challenge"},400);
 const state="shipping."+await seal({kind:"state",challenge:input.challenge,exp:Date.now()+600000});
 return reply({ok:true,url:"https://services.tiktokshops.us/open/authorize?"+new URLSearchParams({service_id:serviceId,state})});
 }
 if(input.action==="login_finish"){
 stage="OAuth state verification";
 const state=typeof input.state==="string"&&input.state.startsWith("shipping.")?await unseal(input.state.slice(9)):null;
 if(!state||state.kind!=="state"||typeof input.verifier!=="string"||input.verifier.length!==64||state.challenge!==hex(await crypto.subtle.digest("SHA-256",enc.encode(input.verifier)))||typeof input.code!=="string"||input.code.length>2048)return reply({error:"Invalid or expired sign-in attempt"},401);
 stage="TikTok token exchange";
 const tr=await fetch("https://auth.tiktok-shops.com/api/v2/token/get?"+new URLSearchParams({app_key:app,app_secret:secret,auth_code:input.code,grant_type:"authorized_code"}),{method:"GET",redirect:"manual"});
 if(tr.status>=300&&tr.status<400)return reply({error:"TikTok token endpoint redirected; authorization cannot safely continue",upstream_status:tr.status},502);
 stage="TikTok token response";
 const t=await tr.json();const access=t.data?.access_token;
 if(!tr.ok||String(t.code)!=="0"||typeof access!=="string"||!access){
 const code=typeof t.code==="number"||typeof t.code==="string"&&/^\d{1,12}$/.test(t.code)?String(t.code):"unknown";
 const msg=typeof t.message==="string"?t.message.toLowerCase():"";
 const reason=/app.?secret|secret.*invalid/.test(msg)?"App secret rejected":/app.?key|app.*not found/.test(msg)?"App key rejected":/auth.?code|authorization code/.test(msg)?"Authorization code rejected":/grant.?type/.test(msg)?"Grant type rejected":/inactive|disabled/.test(msg)?"App or authorization inactive":/permission|denied/.test(msg)?"Permission denied":/region/.test(msg)?"Region mismatch":"TikTok did not provide a recognized reason";
 const requestId=typeof t.request_id==="string"&&/^[A-Za-z0-9_-]{8,80}$/.test(t.request_id)?t.request_id:"unavailable";
 console.warn("TikTok token exchange rejected",tr.status,code,reason,requestId);
 return reply({error:reason+" (TikTok code "+code+", request ID "+requestId+")",code},401);
 }
 if(t.data.user_type===undefined||t.data.user_type===null||String(t.data.user_type)!=="0"){
 const type=typeof t.data.user_type==="number"||typeof t.data.user_type==="string"&&/^\d{1,2}$/.test(t.data.user_type)?String(t.data.user_type):"missing";
 console.warn("TikTok seller identity check failed",type);
 return reply({error:"TikTok returned an unexpected seller identity type ("+type+")"},403);
 }
 const path="/authorization/202309/shops",q:Record<string,string>={app_key:app,timestamp:String(Math.floor(Date.now()/1000))};
 stage="Shop verification signature";
 q.sign=await signed(path,q,"",secret);
 stage="TikTok authorized shop lookup";
 const sr=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{headers:{"x-tts-access-token":access,"Content-Type":"application/json"}});
 stage="TikTok shop response";
 const sd=await sr.json();
 if(!sr.ok||String(sd.code)!=="0")return reply({error:"TikTok authorized shop lookup failed",code:sd.code},502);
 if(!Array.isArray(sd.data?.shops)||!sd.data.shops.some((v:any)=>v.cipher===shop))return reply({error:"This TikTok account is not authorized for the configured shop"},403);
 stage="Shipping session creation";
 return reply({ok:true,session:await seal({kind:"seller",access,shop,exp:Math.min(Date.now()+3600000,Number(t.data.access_token_expire_in)*1000||Date.now()+3600000)})});
 }
 if(!["orders","rates","label","eligible","purchase","history"].includes(input.action))return reply({error:"Unsupported action"},400);
 const session=await unseal(input.session);
 if(!session||session.kind!=="seller"||session.shop!==shop||typeof session.access!=="string")return reply({error:"Sign in with TikTok required"},401);
 stage="Shipping operation";
 const token=session.access;
 const dbHeaders={apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"};
 if(input.action==="history"){const hr=await fetch(url+"/rest/v1/shipping_purchase_history?select=order_id,service_id,status,package_id,request_id,created_at&order=created_at.desc&limit=100",{headers:dbHeaders});if(!hr.ok)return reply({error:"History unavailable"},502);return reply({ok:true,history:await hr.json()});}
 const validId=(v:unknown)=>typeof v==="string"&&/^\d{1,32}$/.test(v);
 let path="/order/202309/orders/search",method="POST";
 let payload:Record<string,unknown>={order_status:"AWAITING_SHIPMENT"};
 let purchaseOrder="";
 if(input.action==="purchase"){
 if(env("SHIPPING_PURCHASE_ENABLED")==="false")return reply({error:"Label purchasing is paused"},503);
 const quote=await unseal(input.quote);
 if(!quote||!Array.isArray(quote.services)||quote.kind!=="quote"||quote.shop!==shop||!validId(quote.order_id)||input.confirm!==true||!quote.services.some((v:any)=>v.id===input.service_id))return reply({error:"Valid quote and purchase confirmation required"},400);
 purchaseOrder=quote.order_id;path="/fulfillment/202309/packages";payload={...quote.payload,order_id:purchaseOrder,shipping_service_id:input.service_id};
 const lock=await fetch(url+"/rest/v1/shipping_purchase_history",{method:"POST",headers:dbHeaders,body:JSON.stringify({order_id:purchaseOrder,service_id:input.service_id,status:"pending"})});if(!lock.ok)return reply({error:"Purchase already attempted or history unavailable; reconcile in Seller Center before retrying"},409);
 }else if(input.action==="eligible"){path="/fulfillment/202309/combinable_packages/search";method="GET";
 }else if(input.action==="rates"){
 if(!validId(input.order_id))return reply({error:"Invalid order ID"},400);
 const vals=[input.length,input.width,input.height,input.weight];
 if(vals.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0.01||v>999999))return reply({error:"Enter valid dimensions and weight"},400);
 path="/fulfillment/202309/orders/"+input.order_id+"/shipping_services/query";
 payload={dimension:{length:input.length.toFixed(2),width:input.width.toFixed(2),height:input.height.toFixed(2),unit:"INCH"},weight:{value:input.weight.toFixed(2),unit:"POUND"}};
 stage="Rate order detail lookup";
 const detailPath="/order/202507/orders",detailQuery:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),ids:input.order_id};
 detailQuery.sign=await signed(detailPath,detailQuery,"",secret);
 const dr=await fetch("https://open-api.tiktokglobalshop.com"+detailPath+"?"+new URLSearchParams(detailQuery),{headers:{"x-tts-access-token":token,"Content-Type":"application/json"}});
 const dd=await dr.json();const order=Array.isArray(dd.data?.orders)?dd.data.orders.find((o:any)=>String(o.id)===input.order_id):null;
 if(!dr.ok||String(dd.code)!=="0"||!order)return reply({error:"Unable to verify order details for shipping rates",code:dd.code},502);
 if(order.status!=="AWAITING_SHIPMENT"||order.shipping_type!=="TIKTOK")return reply({error:"Order is not awaiting TikTok shipment"},409);
 const lineIds=Array.isArray(order.line_items)?[...new Set(order.line_items.map((i:any)=>i.id).filter(validId))]:[];
 if(lineIds.length)payload.order_line_item_ids=lineIds;
 
 }else if(input.action==="label"){
 if(!validId(input.package_id))return reply({error:"Invalid package ID"},400);
 path="/fulfillment/202309/packages/"+input.package_id+"/shipping_documents";method="GET";
 }
 const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000))};
 if(input.action==="orders"||input.action==="eligible")q.page_size="50";
 if(input.action==="label"){q.document_type="SHIPPING_LABEL";q.document_size="A6";}
 if(input.action==="orders"&&typeof input.page_token==="string"&&input.page_token.length<4096&&input.page_token)q.page_token=input.page_token;
 const body=method==="POST"?JSON.stringify(payload):"";
 stage="Shipping request signature";
 q.sign=await signed(path,q,body,secret);
 stage="TikTok shipping API request";
 const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method,headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:method==="POST"?body:undefined});
 stage="TikTok shipping API response";
 const result=await r.json();
 if(input.action==="purchase"){const success=r.ok&&String(result.code)==="0";const pkg=result.data?.package_id;const updated=await fetch(url+"/rest/v1/shipping_purchase_history?order_id=eq."+purchaseOrder,{method:"PATCH",headers:dbHeaders,body:JSON.stringify({status:success?"created":"review_required",package_id:pkg||null,request_id:result.request_id||null})});if(!updated.ok)return reply({error:"Purchase outcome requires reconciliation in Seller Center; do not retry"},502);if(success)return reply({ok:true,package_id:pkg,request_id:result.request_id});}
 if(!r.ok||String(result.code)!=="0")return reply({error:"TikTok request rejected",code:result.code,request_id:result.request_id},502);
 const data=result.data||{};
 if(input.action==="eligible")return reply({ok:true,groups:data.combinable_packages||[],next_page_token:data.next_page_token||""});
 if(input.action==="rates"){const services=(data.shipping_services||[]).map((v:any)=>({id:v.id,name:v.name,price:v.price,currency:v.currency,earliest_delivery_days:v.earliest_delivery_days,latest_delivery_days:v.latest_delivery_days,shipping_provider_name:v.shipping_provider_name,is_default:v.is_default===true,shipping_fee:v.shipping_fee}));console.info("Eligible shipping services returned",services.length);return reply({ok:true,services,service_count:services.length,warehouse_used:!!payload.warehouse_id,line_item_count:Array.isArray(payload.order_line_item_ids)?payload.order_line_item_ids.length:0,quote:await seal({kind:"quote",shop,order_id:input.order_id,payload,services,exp:Date.now()+300000}),purchase_enabled:env("SHIPPING_PURCHASE_ENABLED")!=="false"});}
 if(input.action==="label")return reply({ok:true,doc_url:data.doc_url,tracking_number:data.tracking_number});
 const rows=Array.isArray(data.orders)?data.orders:[];
 const ids=rows.map((o:any)=>String(o.id)).filter(validId);
 const detail=new Map<string,any>();
 if(ids.length){
 try{const path="/order/202507/orders",q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),ids:ids.join(",")};q.sign=await signed(path,q,"",secret);
 const dr=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{headers:{"x-tts-access-token":token,"Content-Type":"application/json"}});const dd=await dr.json();if(dr.ok&&String(dd.code)==="0"&&Array.isArray(dd.data?.orders))for(const o of dd.data.orders)if(ids.includes(String(o.id)))detail.set(String(o.id),o);
 }catch{console.warn("Shipping order detail unavailable");}
 }
 const norm=(v:unknown)=>typeof v==="string"?v.trim().replace(/^@/,"").toLowerCase():"";
 const names=new Map<string,Set<string>>();
 if(ids.length){try{const er=await fetch(url+"/rest/v1/entries?"+new URLSearchParams({select:"order_id,username",order_id:"in.("+ids.join(",")+")"}),{headers:dbHeaders});if(er.ok)for(const e of await er.json()){if(!names.has(e.order_id))names.set(e.order_id,new Set());if(norm(e.username))names.get(e.order_id)!.add(norm(e.username));}}catch{console.warn("Shipping board lookup unavailable");}}
 const mapped=rows.map((o:any)=>{const d=detail.get(String(o.id))||{};const username=norm(d.buyer_username||d.buyer_nickname||o.buyer_username||o.buyer_nickname);const boardNames=[...(names.get(String(o.id))||[])];return {id:o.id,status:o.status,buyer_user_id:d.buyer_user_id||o.buyer_user_id,username,board_names:boardNames,shipping_type:o.shipping_type,line_items:(o.line_items||[]).map((i:any)=>({product_name:i.product_name,sku_name:i.sku_name,id:i.id})),packages:(o.packages||[]).map((p:any)=>({id:p.id})),wins:[] as any[]};});
 let winners:any[]=[];try{const wr=await fetch(url+"/rest/v1/wins?select=id,username,item,team,won_at,tracking&order=won_at.desc&limit=1000",{headers:dbHeaders});if(wr.ok)winners=await wr.json();}catch{console.warn("Shipping winners lookup unavailable");}
 for(const o of mapped){const name=o.username||(o.board_names.length===1?o.board_names[0]:"");o.wins=name?winners.filter(w=>norm(w.username)===name&&!w.tracking).map(w=>({id:w.id,item:w.item,team:w.team,won_at:w.won_at})):[];}
 return reply({ok:true,orders:mapped,next_page_token:data.next_page_token||"",total_count:data.total_count,winners:winners.filter(w=>!w.tracking).map(w=>({username:w.username,item:w.item,team:w.team,won_at:w.won_at}))});
 }catch(e){const kind=e instanceof Error?e.name:"UnknownError";console.error("Shipping failure",stage,kind);return reply({error:"Shipping request failed at "+stage+" ("+kind+")"},500);}
});