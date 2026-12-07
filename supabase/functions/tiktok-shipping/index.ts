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

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 let stage="request parsing";
 try{
 const url=env("SUPABASE_URL"), anon=env("SUPABASE_ANON_KEY"), service=env("SUPABASE_SERVICE_ROLE_KEY");
 const input=await req.json();
 const app=env("TIKTOK_APP_KEY"),secret=env("TIKTOK_APP_SECRET"),shop=env("PAIRS_SHOP_CIPHER");
 if(!app||!secret||!shop||!service)return reply({error:"Server configuration incomplete"},503);
 if(!(await validPinSession(input.session)))return reply({error:"Operator PIN required"},401);
 if(input.action==="session_check")return reply({ok:true});
 if(!["orders","rates","label","eligible","purchase","history","winner","winner_label","print_queue","auto_tracking","combine_options","combine_confirm"].includes(input.action))return reply({error:"Unsupported action"},400);
 stage="Shipping operation";
 let token="";
 if(!["history","winner"].includes(input.action)){
 try{token=await getShopToken();}catch{
 stage="Shop authorization renewal";
 const renew=await fetch(url+"/functions/v1/pairs-inventory",{method:"POST",headers:{apikey:anon,Authorization:"Bearer "+anon,"Content-Type":"application/json"},body:JSON.stringify({action:"shipping_token_refresh",session:input.session})});
 if(!renew.ok)return reply({error:"TikTok shop authorization needs renewal; reconnect the shop if this persists"},503);
 token=await getShopToken();
 }
 }
 const dbHeaders={apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"};
 if(input.action==="history"){const hr=await fetch(url+"/rest/v1/shipping_purchase_history?select=order_id,service_id,status,package_id,request_id,created_at&order=created_at.desc&limit=100",{headers:dbHeaders});if(!hr.ok)return reply({error:"History unavailable"},502);return reply({ok:true,history:await hr.json()});}
 const validId=(v:unknown)=>typeof v==="string"&&/^\d{1,32}$/.test(v);
 if(input.action==="print_queue"){
 stage="Printable package search";
 const status=input.package_status==="TO_FULFILL"?"TO_FULFILL":"PROCESSING";
 const call=async(path:string,query:Record<string,string>,payload?:unknown)=>{
 const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),...query};
 const raw=payload===undefined?"":JSON.stringify(payload);q.sign=await signed(path,q,raw,secret);
 const response=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method:payload===undefined?"GET":"POST",headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:payload===undefined?undefined:raw});
 const d=await response.json();if(!response.ok||String(d.code)!=="0")throw Error("TikTok package lookup rejected ("+String(d.code)+")");return d.data;
 };
 const query:Record<string,string>={page_size:"20",sort_field:"update_time",sort_order:"DESC"};
 if(typeof input.page_token==="string"&&input.page_token.length<4096&&input.page_token)query.page_token=input.page_token;
 const rows:any[]=[];let failed=0,searchWarning="";
 // Successful local purchases remain discoverable even before TikTok indexes them.
 const hr=await fetch(url+"/rest/v1/shipping_purchase_history?status=eq.created&select=order_id,package_id,created_at&order=created_at.desc&limit=100",{headers:dbHeaders});
 if(!hr.ok)throw Error("Purchase history unavailable");
 for(const h of await hr.json())if(validId(h.package_id))rows.push({id:h.package_id,orders:[h.order_id],tracking_number:"",shipping_provider_name:"",create_time:Date.parse(h.created_at)/1000,print_status:"UNKNOWN",source:"purchase_history"});
 let data:any={packages:[]};
 try{data=await call("/fulfillment/202309/packages/search",query,{package_status:status});if(!Array.isArray(data?.packages))throw Error("Unexpected package search response");}
 catch{searchWarning="TikTok package search unavailable; showing recorded purchases.";data={packages:[]};}
 const candidates=data.packages.filter((v:any)=>validId(v.id));
 for(let i=0;i<candidates.length;i+=4){
 const batch=await Promise.all(candidates.slice(i,i+4).map(async(v:any)=>{
 try{const d=await call("/fulfillment/202309/packages/"+v.id,{});
 if(!["TO_FULFILL","PROCESSING"].includes(d.package_status)||!(d.package_sub_status==="RTS"||d.tracking_number))return null;
 return {id:v.id,orders:(d.orders||v.orders||[]).map((o:any)=>String(o.id)).filter(validId),tracking_number:d.tracking_number||"",shipping_provider_name:d.shipping_provider_name||v.shipping_provider_name||"",create_time:d.create_time||v.create_time||0,print_status:"UNKNOWN"};
 }catch{failed++;return null;}
 }));rows.push(...batch.filter(Boolean));
 }
 return reply({ok:true,packages:[...new Map(rows.map(v=>[v.id,v])).values()],failed,warning:searchWarning,next_page_token:data.next_page_token||"",package_status:status,print_status_source:"not_exposed"});
 }

 const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
 const userKey=(v:unknown)=>typeof v==="string"?v.trim().replace(/^@/,"").split("$")[0].toLowerCase():"";
 async function readWinner(id:unknown){
 if(!uuid(id))return null;
 const r=await fetch(url+"/rest/v1/wins?"+new URLSearchParams({id:"eq."+id,select:"id,username,item,team,tracking,won_at"}),{headers:dbHeaders});
 if(!r.ok)throw Error("Winner lookup unavailable");return (await r.json())[0]||null;
 }
 async function orderDetail(id:string){
 const path="/order/202507/orders",q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),ids:id};q.sign=await signed(path,q,"",secret);
 const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{headers:{"x-tts-access-token":token,"Content-Type":"application/json"}});const d=await r.json();
 if(!r.ok||String(d.code)!=="0")return null;return d.data?.orders?.find((o:any)=>String(o.id)===id)||null;
 }
 async function matchesWinner(w:any,o:any){
 if(!w||!o||!userKey(w.username))return false;
 const wanted=userKey(w.username),handle=userKey(o.buyer_username),nickname=userKey(o.buyer_nickname);
 // The actual TikTok handle or an exact stored order-to-customer association
 // is stronger evidence than a display nickname, which can change.
 if(handle===wanted&&handle)return true;
 const r=await fetch(url+"/rest/v1/entries?"+new URLSearchParams({order_id:"eq."+String(o.id),select:"username"}),{headers:dbHeaders});
 if(r.ok){const names=[...new Set((await r.json()).map((e:any)=>userKey(e.username)).filter(Boolean))];if(names.length===1&&names[0]===wanted)return true;if(names.length)return false;}
 return !handle&&!!nickname&&nickname===wanted;
 }
 function sameWinner(a:any,b:any){return !!a&&!!b&&["id","username","item","team","tracking"].every(k=>a[k]===b[k]);}
 async function latestWinner(o:any,tracking:string){
 if(!o)return null;
 let name=userKey(o.buyer_username||o.buyer_nickname);
 if(!name){
  const er=await fetch(url+"/rest/v1/entries?"+new URLSearchParams({order_id:"eq."+String(o.id),select:"username"}),{headers:dbHeaders});
  if(!er.ok)return null;
  const names=[...new Set((await er.json()).map((e:any)=>userKey(e.username)).filter(Boolean))];
  if(names.length!==1)return null;name=String(names[0]);
 }
 // Escape LIKE metacharacters and verify normalized equality before matching.
 const escaped=name.replace(/[%_\\*]/g,c=>"\\"+c);
 const query=new URLSearchParams({or:"(username.ilike."+escaped+",username.ilike.@"+escaped+")",select:"id,username,item,team,tracking,won_at",order:"won_at.desc,id.desc",limit:"100"});
 // TikTok usernames have only letters, digits, periods and underscores.
 if(!/^[a-z0-9_.]{1,100}$/.test(name))return null;
 const wr=await fetch(url+"/rest/v1/wins?"+query,{headers:dbHeaders});
 if(!wr.ok)throw Error("Winner lookup unavailable");
 const rows=(await wr.json()).filter((w:any)=>userKey(w.username)===name);
 return rows.find((w:any)=>w.tracking===tracking)||rows.find((w:any)=>!w.tracking)||null;
 }
 async function labelForWinner(w:any,orderId:string,pkg:string,auto=false){

 const path="/fulfillment/202309/packages/"+pkg+"/shipping_documents",q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),document_type:"SHIPPING_LABEL",document_size:"A6"};q.sign=await signed(path,q,"",secret);
 const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{headers:{"x-tts-access-token":token,"Content-Type":"application/json"}});const d=await r.json();
 if(!r.ok||String(d.code)!=="0")return {ok:true,package_id:pkg,tracking_saved:false,warning:"Label purchased or located, but document is not available yet. Retrieve it again; do not repurchase."};
 let tracking=typeof d.data?.tracking_number==="string"?d.data.tracking_number.trim():"";
 const doc_url=d.data?.doc_url;
 if(!tracking){
  const detailPath="/fulfillment/202309/packages/"+pkg;
  const dq:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000))};
  dq.sign=await signed(detailPath,dq,"",secret);
  const dr=await fetch("https://open-api.tiktokglobalshop.com"+detailPath+"?"+new URLSearchParams(dq),{headers:{"x-tts-access-token":token,"Content-Type":"application/json"}});
  const detail=await dr.json();
  if(dr.ok&&String(detail.code)==="0"&&typeof detail.data?.tracking_number==="string")tracking=detail.data.tracking_number.trim();
 }
 if(!/^[A-Za-z0-9-]{5,100}$/.test(tracking))return {ok:true,package_id:pkg,doc_url,tracking_saved:false,warning:"TikTok has not returned a valid tracking number yet. Retrieve the label again."};
 if(auto){
  const order=await orderDetail(orderId);
  w=await latestWinner(order,tracking);
  if(!w)return {ok:true,package_id:pkg,order_id:orderId,doc_url,tracking_number:tracking,tracking_saved:false,warning:"No matching open winner record found for this TikTok order."};
  if(w.tracking===tracking)return {ok:true,package_id:pkg,order_id:orderId,doc_url,tracking_number:tracking,tracking_saved:true,winner_username:w.username,winner_id:w.id};
 }
 if(w.tracking&&w.tracking!==tracking)return {ok:true,package_id:pkg,doc_url,tracking_number:tracking,tracking_saved:false,warning:"Winner already has different tracking; nothing was overwritten."};
 const query=new URLSearchParams({id:"eq."+w.id,username:"eq."+w.username,item:"eq."+w.item,team:"eq."+w.team,tracking:"eq."+w.tracking});
 const save=await fetch(url+"/rest/v1/wins?"+query,{method:"PATCH",headers:{...dbHeaders,Prefer:"return=representation"},body:JSON.stringify({tracking})});
 const saved=save.ok?(await save.json()):[];
 return {ok:true,package_id:pkg,order_id:orderId,doc_url,tracking_number:tracking,tracking_saved:saved.length===1,winner_username:w.username,winner_id:w.id,warning:saved.length===1?undefined:"Tracking returned but winner changed or could not be saved. Verify the winner before retrying."};
 }
 if(input.action==="winner"){const w=await readWinner(input.winner_id);return w?reply({ok:true,winner:w}):reply({error:"Winner not found"},404);}
 if(input.action==="auto_tracking"){
 if(!validId(input.order_id)||!validId(input.package_id))return reply({error:"Valid order and package required"},400);
 const order=await orderDetail(input.order_id);
 if(!order)return reply({error:"TikTok order could not be verified"},409);
 const hr=await fetch(url+"/rest/v1/shipping_purchase_history?"+new URLSearchParams({order_id:"eq."+input.order_id,package_id:"eq."+input.package_id,status:"eq.created",select:"package_id"}),{headers:dbHeaders});
 const known=hr.ok&&(await hr.json()).length===1;
 if(!known&&!(Array.isArray(order.packages)&&order.packages.some((p:any)=>String(p.id)===input.package_id)))return reply({error:"Package is not verified for this order"},409);
 return reply(await labelForWinner(null,input.order_id,input.package_id,true));
 }
 if(input.action==="winner_label"){
 if(!validId(input.order_id)||!validId(input.package_id)||input.confirm!==true)return reply({error:"Select and confirm a matching order and package"},400);
 const w=await readWinner(input.winner_id),o=await orderDetail(input.order_id);
 if(!(await matchesWinner(w,o)))return reply({error:"Order customer does not match the selected winner"},409);
 const hr=await fetch(url+"/rest/v1/shipping_purchase_history?"+new URLSearchParams({order_id:"eq."+input.order_id,package_id:"eq."+input.package_id,status:"eq.created",select:"package_id"}),{headers:dbHeaders});
 const known=hr.ok&&(await hr.json()).length===1;
 if(!known&&!(Array.isArray(o.packages)&&o.packages.some((p:any)=>String(p.id)===input.package_id)))return reply({error:"Package is not verified for this order"},409);
 return reply(await labelForWinner(w,input.order_id,input.package_id));
 }
 async function combineCall(path:string,query:Record<string,string>,payload?:unknown){
  const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000)),...query};
  const raw=payload===undefined?"":JSON.stringify(payload);q.sign=await signed(path,q,raw,secret);
  const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method:payload===undefined?"GET":"POST",headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:payload===undefined?undefined:raw});
  const d=await r.json();if(!r.ok||String(d.code)!=="0")throw Error("TikTok combination request rejected ("+String(d.code)+")");
  return d.data;
 }
 // Existing packages are authoritative, even if the combinable search is empty.
 async function existingCombined(order:any){
  const packages=Array.isArray(order?.packages)?order.packages:[];
  for(const pkg of packages){
   if(!validId(pkg.id))continue;
   try{
    const d=await combineCall("/fulfillment/202309/packages/"+pkg.id,{});
    const ids=Array.isArray(d?.orders)?[...new Set<string>(d.orders.map((x:any)=>String(x.id||x.order_id||"")).filter(validId))]:[];
    if(ids.length>1&&ids.includes(String(order.id))&&d.package_sub_status!=="CANCELLED"&&d.package_status!=="CANCELLED")return {id:pkg.id,order_ids:ids,existing:true,tracking_number:typeof d.tracking_number==="string"?d.tracking_number:"",package_sub_status:d.package_sub_status||"",package_status:d.package_status||""};
   }catch(e){console.warn("Package detail lookup unavailable",e instanceof Error?e.message.slice(0,120):"unknown");}
  }
  return null;
 }
 async function findCombineGroup(orderId:string,exactId?:string){
  const order=await orderDetail(orderId);
  const existing=await existingCombined(order);
  if(existing&&(!exactId||existing.id===exactId))return {group:existing,complete:true};
  // Targeted array query first; unfiltered scan as fallback for empty or unusual responses.
  for(const targeted of [true,false]){
   let cursor="",seen=new Set<string>();
   for(let page=0;page<20;page++){
    const q:Record<string,string>={page_size:"50"};if(targeted)q.order_id_list=JSON.stringify([orderId]);if(cursor)q.page_token=cursor;
    let d:any;
    try{d=await combineCall("/fulfillment/202309/combinable_packages/search",q);}
    catch(e){console.warn("Combination search rejected",targeted?"targeted":"all",e instanceof Error?e.message.slice(0,120):"unknown");break;}
    const rows=Array.isArray(d?.combinable_packages)?d.combinable_packages:[];
    if(!Array.isArray(d?.combinable_packages))console.info("Combination response shape",targeted?"targeted":"all",Object.keys(d||{}).join(","));
    const g=rows.find((g:any)=>validId(g.id)&&(!exactId||g.id===exactId)&&Array.isArray(g.order_ids)&&g.order_ids.length>1&&g.order_ids.every(validId)&&g.order_ids.includes(orderId));
    if(g)return {group:g,complete:true};
    cursor=d?.next_page_token||"";if(!cursor){if(!targeted&&Array.isArray(d?.combinable_packages))return {group:null,complete:true};break;}if(seen.has(cursor))break;seen.add(cursor);
   }
  }
  return {group:null,complete:false};
 }
 // Discover same-buyer orders independently of the recommendation API.
 // Only group matching auto-combine IDs; otherwise offer candidates for explicit review.
 const buyerIdentity=(o:any)=>{const v=o?.user_id||o?.buyer_user_id;return typeof v==="string"&&v.trim()&&v.length<=256?v.trim():"";};
 const combinationIdentity=(o:any)=>{const v=String(o?.auto_combine_group_id||o?.auto_combine_order_id||"").trim();return ["","0","N/A","NA","NULL","NONE"].includes(v.toUpperCase())?"":v;};
 async function buyerCombination(orderId:string){
  const base=await orderDetail(orderId);
  const buyer=buyerIdentity(base),groupId=combinationIdentity(base);
  const marked=["COMBINE","COMBINED"].includes(String(base?.split_or_combine_tag||"").toUpperCase());
  console.info("Combined discovery base",JSON.stringify({buyer_present:!!buyer,group_present:!!groupId,marked}));
  if(!base||!buyer||!base.warehouse_id)return null;
  const ids=new Set<string>([orderId]);const listRows=new Map<string,any>();let cursor="",seen=new Set<string>();
  for(let page=0;page<20;page++){
   const q:Record<string,string>={page_size:"50"};if(cursor)q.page_token=cursor;
   const d=await combineCall("/order/202309/orders/search",q,{order_status:"AWAITING_SHIPMENT",buyer_user_id:buyer});
   if(!Array.isArray(d?.orders)&&Number(d?.total_count)!==0)throw Error("Buyer order list missing");
   for(const row of d?.orders||[])if(validId(row.id)){ids.add(row.id);listRows.set(row.id,row);}
   cursor=d?.next_page_token||"";if(!cursor)break;if(seen.has(cursor)||page===19)throw Error("Buyer order search incomplete");seen.add(cursor);
  }
  const all=[...ids];if(all.length>200)throw Error("Too many buyer orders to combine safely");
  const candidates:string[]=[];let missing=0;
  const actualGroup=groupId||combinationIdentity(listRows.get(orderId));
  for(let i=0;i<all.length;i+=10){
   const batch=await Promise.all(all.slice(i,i+10).map(id=>id===orderId?Promise.resolve(base):orderDetail(id)));
   for(const x of batch){
    if(!x){missing++;continue;}
    if(!validId(x.id)||x.status!=="AWAITING_SHIPMENT"||x.shipping_type!=="TIKTOK"||buyerIdentity(x)!==buyer||x.warehouse_id!==base.warehouse_id||x.delivery_option_id!==base.delivery_option_id)continue;
    const candidateGroup=combinationIdentity(x)||combinationIdentity(listRows.get(x.id));
    if(actualGroup&&candidateGroup!==actualGroup)continue;
    if(marked&&!actualGroup){if(!["COMBINE","COMBINED"].includes(String(x.split_or_combine_tag||"").toUpperCase()))continue;}
    candidates.push(x.id);
   }
  }
  console.info("Combined discovery result",JSON.stringify({buyer_orders:all.length,matching_orders:candidates.length,group_present:!!actualGroup,missing_details:missing}));
  if(missing||candidates.length<2||!candidates.includes(orderId))return null;
  if(marked&&!actualGroup)return null;
  return {id:orderId,order_ids:[...new Set<string>(candidates)].sort(),manual:!actualGroup};
 }
 async function resolvedCombination(orderId:string,exactId?:string){
  const result=await findCombineGroup(orderId,exactId);
  if(result.group)return result;
  try{const group=await buyerCombination(orderId);if(group&&(!exactId||group.id===exactId))return {group,complete:true};}
  catch(e){console.warn("Buyer combination lookup failed",e instanceof Error?e.message.slice(0,160):"unknown");}
  return result;
 }
 if(input.action==="combine_options"||input.action==="combine_confirm"){
  stage="Combined shipping eligibility";
  if(!validId(input.order_id))return reply({error:"Invalid order ID"},400);
  const order=await orderDetail(input.order_id);
  if(!order||order.status!=="AWAITING_SHIPMENT"||order.shipping_type!=="TIKTOK")return reply({error:"Order is not awaiting TikTok shipment"},409);
  if(input.winner_id){const w=await readWinner(input.winner_id);if(!w||w.tracking||!(await matchesWinner(w,order)))return reply({error:"Winner and order do not match"},409);}
  if(input.action==="combine_options"){
   try{
    const {group,complete}=await resolvedCombination(input.order_id);
    if(!group)return reply({ok:true,group:null,complete});
    const ids=[...new Set<string>(group.order_ids)];
    return reply({ok:true,group:{id:group.id,order_ids:ids,existing:group.existing===true,manual:group.manual===true,tracking_number:group.tracking_number||"",package_sub_status:group.package_sub_status||"",package_status:group.package_status||""},complete:true,choice:await seal({kind:"combine",shop,order_id:input.order_id,winner_id:input.winner_id||null,id:group.id,order_ids:ids,exp:Date.now()+300000})});
   }catch{return reply({ok:true,group:null,complete:false,warning:"TikTok eligibility lookup unavailable. Check Seller Center before combining."});}
  }
  const choice=await unseal(input.choice);
  if(!choice||choice.kind!=="combine"||choice.shop!==shop||choice.order_id!==input.order_id||choice.winner_id!==(input.winner_id||null)||input.confirm!==true||!validId(choice.id)||!Array.isArray(choice.order_ids)||choice.order_ids.length<2||!choice.order_ids.every(validId))return reply({error:"Refresh the combination choice and confirm again"},400);
  const {group}=await resolvedCombination(input.order_id,choice.id);
  const sameIds=(a:any[],b:any[])=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
  if(!group||!sameIds(group.order_ids,choice.order_ids))return reply({error:"Eligible orders changed. Refresh the combination choice."},409);
  if(group.existing&&group.tracking_number)return reply({...await labelForWinner(input.winner_id?await readWinner(input.winner_id):null,input.order_id,group.id,!input.winner_id),order_ids:group.order_ids});
  const history=await fetch(url+"/rest/v1/shipping_purchase_history?"+new URLSearchParams({order_id:"in.("+choice.order_ids.join(",")+")",select:"order_id,status"}),{headers:dbHeaders});
  if(!history.ok||(await history.json()).length)return reply({error:"One or more orders have a prior label purchase attempt. Reconcile in Seller Center first."},409);
  if(env("SHIPPING_PURCHASE_ENABLED")==="false")return reply({error:"Label purchasing is paused"},503);
  const vals=[input.length,input.width,input.height,input.weight];
  if(vals.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0.01||v>999999))return reply({error:"Enter valid packed dimensions and weight"},400);
  if(input.confirm_purchase!==true)return reply({error:"Confirm purchase at TikTok's default combined shipping rate before continuing"},400);
  const ids=[...new Set<string>(choice.order_ids)];
  if(ids.length<2||ids.length>200)return reply({error:"Invalid combination size"},400);
  const w=input.winner_id?await readWinner(input.winner_id):null;
  const verifiedOrders=await Promise.all(ids.map(id=>orderDetail(id)));
  if(!buyerIdentity(order)||!order.warehouse_id||verifiedOrders.some(o=>!o||buyerIdentity(o)!==buyerIdentity(order)||o.warehouse_id!==order.warehouse_id||o.shipping_type!=="TIKTOK"||o.status!=="AWAITING_SHIPMENT"||o.delivery_option_id!==order.delivery_option_id))return reply({error:"Combined orders must have the same buyer, warehouse and delivery option and await shipment."},409);
  if(input.winner_id&&(!w||w.tracking||!(await matchesWinner(w,order))))return reply({error:"Winner changed; refresh before purchasing"},409);
  // Atomic multi-row insert reserves every order or none; prevents overlapping purchases.
  const lock=await fetch(url+"/rest/v1/shipping_purchase_history",{method:"POST",headers:dbHeaders,body:JSON.stringify(ids.map(order_id=>({order_id,service_id:"default_combined",status:"pending"})))});
  if(!lock.ok)return reply({error:"A purchase is already recorded for one of these orders. Check Seller Center before proceeding."},409);
  stage="Combined label purchase";
  const path="/fulfillment/202512/packages";
  const payload:Record<string,unknown>={ship_type:"3",order_list_ids:ids,dimension:{length:input.length.toFixed(2),width:input.width.toFixed(2),height:input.height.toFixed(2),unit:"INCH"},weight:{value:input.weight.toFixed(2),unit:"POUND"}};
  const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000))};
  const raw=JSON.stringify(payload);q.sign=await signed(path,q,raw,secret);
  const response=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method:"POST",headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:raw});
  const result=await response.json();
  const pkg=result.data?.package_id;
  const success=response.ok&&String(result.code)==="0"&&validId(pkg);
  const save=await fetch(url+"/rest/v1/shipping_purchase_history?"+new URLSearchParams({order_id:"in.("+ids.join(",")+")",status:"eq.pending"}),{method:"PATCH",headers:dbHeaders,body:JSON.stringify({status:success?"created":"review_required",package_id:success?pkg:null,request_id:result.request_id||null})});
  if(!success||!save.ok)return reply({error:"Combined label purchase requires review in Seller Center. Do not retry. "+String(result.message||"Package confirmation unavailable").slice(0,250),code:result.code,request_id:result.request_id},502);
  try{return reply({...await labelForWinner(w,input.order_id,pkg,!w),package_id:pkg,order_ids:ids,shipping_service_info:result.data?.shipping_service_info});}
  catch{return reply({ok:true,package_id:pkg,order_ids:ids,tracking_saved:false,warning:"Combined label created. Retrieve existing label to sync tracking; do not repurchase."});}

 }

 let winner:any=null;

 let path="/order/202309/orders/search",method="POST";
 let payload:Record<string,unknown>={order_status:"AWAITING_SHIPMENT"};
 let purchaseOrder="";
 let rateLegacyIds:any[]=[];
 let rateHasBundle=false;
 if(input.action==="purchase"){
 if(env("SHIPPING_PURCHASE_ENABLED")==="false")return reply({error:"Label purchasing is paused"},503);
 const quote=await unseal(input.quote);
 if(!quote||!Array.isArray(quote.services)||quote.kind!=="quote"||quote.shop!==shop||!validId(quote.order_id)||input.confirm!==true||!quote.services.some((v:any)=>v.id===input.service_id))return reply({error:"Valid quote and purchase confirmation required"},400);
 if(quote.winner){winner=await readWinner(quote.winner.id);if(!sameWinner(winner,quote.winner)||winner.tracking)return reply({error:"Winner has changed or already has tracking; refresh before purchasing"},409);}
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
 if(input.winner_id){
 winner=await readWinner(input.winner_id);
 if(!winner)return reply({error:"Selected winner no longer exists. Reopen Winners."},409);
 if(winner.tracking)return reply({error:"This winner already has tracking. Retrieve the existing label or select another untracked winner.",code:"WINNER_TRACKED"},409);
 if(input.confirm_winner!==true)return reply({error:"Select and confirm the winner's order first."},409);
 if(!(await matchesWinner(winner,order))){
  // Rate estimates do not assign tracking or purchase anything. A mismatched
  // order may still be quoted, but it must not be silently linked to a winner.
  return reply({ok:true,winner_match_required:true,order_id:input.order_id,warning:"TikTok customer could not be verified against the winner. Verify the order in Seller Center or request rates without linking a winner."});
 }
 }
 if(order.status!=="AWAITING_SHIPMENT"||order.shipping_type!=="TIKTOK")return reply({error:"Order is not awaiting TikTok shipment"},409);
 const activeLines=(Array.isArray(order.line_items)?order.line_items:[]).filter((i:any)=>validId(i.id)&&!["CANCELLED","CANCELED","AWAITING_COLLECTION","IN_TRANSIT","DELIVERED","COMPLETED"].includes(i.display_status));
 if(!activeLines.length)return reply({error:"TikTok returned no shippable order lines for this order"},409);
 const lineIds=[...new Set(activeLines.map((i:any)=>i.id))];
 const modernLines=activeLines.flatMap((i:any)=>Array.isArray(i.sub_item_info)&&i.sub_item_info.length?i.sub_item_info.filter((x:any)=>validId(x.id)&&!["CANCELLED","CANCELED","AWAITING_COLLECTION","IN_TRANSIT","DELIVERED","COMPLETED"].includes(x.display_status)).map((x:any)=>({order_line_id:i.id,sub_item_id:x.id})):[{order_line_id:i.id}]);
 if(!modernLines.length)return reply({error:"TikTok returned no shippable bundle items"},409);
 const tag=String(order.split_or_combine_tag||"").toUpperCase();
 console.info("Rate order profile",JSON.stringify({tag,line_count:lineIds.length,sub_item_count:modernLines.filter((x:any)=>x.sub_item_id).length,package_count:Array.isArray(order.packages)?order.packages.length:0,warehouse_present:validId(order.warehouse_id),line_statuses:[...new Set(activeLines.map((i:any)=>i.display_status||"UNKNOWN"))]}));
 if(["COMBINE","COMBINED"].includes(tag)){const {group,complete}=await resolvedCombination(input.order_id);if(!group)return reply({error:"TikTok marks this order combined but its full group could not be verified. No label purchased.",code:"COMBINE_GROUP_UNAVAILABLE"},409);const ids=[...new Set<string>(group.order_ids)];return reply({ok:true,combine_required:true,group,complete,choice:await seal({kind:"combine",shop,order_id:input.order_id,winner_id:input.winner_id||null,id:group.id,order_ids:ids,exp:Date.now()+300000})});}
 if(["SPLIT"].includes(tag)||new Set(activeLines.map((i:any)=>i.package_id).filter(validId)).size>1)return reply({error:"TikTok has split this order into multiple packages. Select the exact package in Seller Center before purchasing a label.",code:"ALREADY_SPLIT"},409);
 if(validId(order.warehouse_id))payload.warehouse_id=order.warehouse_id;
 payload.order_line_list=modernLines;
 rateLegacyIds=lineIds;
 rateHasBundle=modernLines.some((x:any)=>x.sub_item_id);
 }else if(input.action==="label"){
 if(!validId(input.package_id))return reply({error:"Invalid package ID"},400);
 path="/fulfillment/202309/packages/"+input.package_id+"/shipping_documents";method="GET";
 }
 const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000))};
 if(input.action==="orders"||input.action==="eligible")q.page_size="50";
 if(input.action==="label"){q.document_type="SHIPPING_LABEL";q.document_size="A6";}
 if(input.action==="orders"&&typeof input.page_token==="string"&&input.page_token.length<4096&&input.page_token)q.page_token=input.page_token;
 let body=method==="POST"?JSON.stringify(payload):"";
 stage="Shipping request signature";
 q.sign=await signed(path,q,body,secret);
 stage="TikTok shipping API request";
 let r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method,headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:method==="POST"?body:undefined});
 stage="TikTok shipping API response";
 let result=await r.json();
 // Only retry documented read-only quote variants, never a label purchase.
 if(input.action==="rates"&&String(result.code)==="21001001"){
  const modern={...payload};const legacy={...payload};delete legacy.order_line_list;legacy.order_line_item_ids=rateLegacyIds;
  const implicitWarehouse={...modern};delete implicitWarehouse.warehouse_id;
  const variants=rateHasBundle?[implicitWarehouse]:[legacy,{...legacy,warehouse_id:undefined}];
  for(const candidate of variants){
   if(JSON.stringify(candidate)===JSON.stringify(payload))continue;
   console.warn("Rate variant rejected",String(result.code),String(result.request_id||""),JSON.stringify({format:Array.isArray(payload.order_line_list)?"order_line_list":"order_line_item_ids",warehouse:!!payload.warehouse_id}));
   payload=candidate;body=JSON.stringify(payload);delete q.sign;q.timestamp=String(Math.floor(Date.now()/1000));q.sign=await signed(path,q,body,secret);
   r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method,headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body});
   result=await r.json();
   if(String(result.code)!=="21001001")break;
  }
 }
 if(input.action==="purchase"){const success=r.ok&&String(result.code)==="0";const pkg=result.data?.package_id;const updated=await fetch(url+"/rest/v1/shipping_purchase_history?order_id=eq."+purchaseOrder,{method:"PATCH",headers:dbHeaders,body:JSON.stringify({status:success?"created":"review_required",package_id:pkg||null,request_id:result.request_id||null})});if(!updated.ok)return reply({error:"Purchase outcome requires reconciliation in Seller Center; do not retry"},502);if(success){if(validId(pkg)){try{return reply({...await labelForWinner(winner,purchaseOrder,pkg,!winner),order_id:purchaseOrder});}catch{return reply({ok:true,package_id:pkg,tracking_saved:false,warning:"Label created; automatic tracking lookup failed. Retrieve this label again, do not repurchase."});}}return reply({ok:true,package_id:pkg,request_id:result.request_id,warning:winner?"Package ID unavailable; reconcile in Seller Center before retrying.":undefined});}}
 if(!r.ok||String(result.code)!=="0"){
 const detail=typeof result.message==="string"?result.message.slice(0,300):"";
 console.warn("TikTok shipping rejected",input.action,String(result.code),String(result.request_id||""));
 return reply({error:"TikTok "+(input.action==="rates"?"rate lookup":input.action==="purchase"?"label purchase":input.action==="label"?"label retrieval":"shipping request")+" rejected"+(detail?": "+detail:"")+(input.action==="purchase"?". Check Seller Center before retrying.":""),code:result.code,request_id:result.request_id},502);
 }
 const data=result.data||{};
 if(input.action==="eligible")return reply({ok:true,groups:data.combinable_packages||[],next_page_token:data.next_page_token||""});
 if(input.action==="rates"){const services=(data.shipping_services||[]).map((v:any)=>({id:v.id,name:v.name,price:v.price,currency:v.currency,earliest_delivery_days:v.earliest_delivery_days,latest_delivery_days:v.latest_delivery_days,shipping_provider_name:v.shipping_provider_name,is_default:v.is_default===true,shipping_fee:v.shipping_fee}));console.info("Eligible shipping services returned",services.length);return reply({ok:true,services,service_count:services.length,warehouse_used:!!payload.warehouse_id,line_item_count:Array.isArray(payload.order_line_item_ids)?payload.order_line_item_ids.length:0,quote:await seal({kind:"quote",shop,order_id:input.order_id,payload,services,winner,exp:Date.now()+300000}),purchase_enabled:env("SHIPPING_PURCHASE_ENABLED")!=="false"});}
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
 const mapped=rows.map((o:any)=>{const d=detail.get(String(o.id))||{};const username=norm(d.buyer_username||d.buyer_nickname||o.buyer_username||o.buyer_nickname);const boardNames=[...(names.get(String(o.id))||[])];return {id:o.id,status:o.status,buyer_user_id:buyerIdentity(d)||buyerIdentity(o),username,board_names:boardNames,shipping_type:o.shipping_type,line_items:(o.line_items||[]).map((i:any)=>({product_name:i.product_name,sku_name:i.sku_name,id:i.id})),packages:(o.packages||[]).map((p:any)=>({id:p.id})),wins:[] as any[]};});
 let winners:any[]=[];try{const wr=await fetch(url+"/rest/v1/wins?select=id,username,item,team,won_at,tracking&order=won_at.desc&limit=1000",{headers:dbHeaders});if(wr.ok)winners=await wr.json();}catch{console.warn("Shipping winners lookup unavailable");}
 for(const o of mapped){const name=o.username||(o.board_names.length===1?o.board_names[0]:"");o.wins=name?winners.filter(w=>norm(w.username)===name&&!w.tracking).map(w=>({id:w.id,item:w.item,team:w.team,won_at:w.won_at})):[];}
 return reply({ok:true,orders:mapped,next_page_token:data.next_page_token||"",total_count:data.total_count,winners:winners.filter(w=>!w.tracking).map(w=>({id:w.id,username:w.username,item:w.item,team:w.team,won_at:w.won_at}))});
 }catch(e){const kind=e instanceof Error?e.name:"UnknownError";console.error("Shipping failure",stage,kind);return reply({error:"Shipping request failed at "+stage+" ("+kind+")"},500);}
});