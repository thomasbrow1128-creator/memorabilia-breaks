const env=(k:string)=>Deno.env.get(k)||"";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 try{
 const url=env("SUPABASE_URL"), anon=env("SUPABASE_ANON_KEY"), service=env("SUPABASE_SERVICE_ROLE_KEY");
 const auth=req.headers.get("Authorization")||"";
 if(!auth.startsWith("Bearer "))return reply({error:"Sign in required"},401);
 const userRes=await fetch(url+"/auth/v1/user",{headers:{apikey:anon,Authorization:auth}});
 if(!userRes.ok)return reply({error:"Sign in required"},401);
 const user=await userRes.json();
 if(!env("PAIRS_OPERATOR_ID")||user.id!==env("PAIRS_OPERATOR_ID")||user.is_anonymous)return reply({error:"Operator access required"},403);
 const input=await req.json();
 if(!["orders","rates","label"].includes(input.action))return reply({error:"Unsupported action"},400);
 const app=env("TIKTOK_APP_KEY"),secret=env("TIKTOK_APP_SECRET"),shop=env("PAIRS_SHOP_CIPHER");
 if(!app||!secret||!shop||!service)return reply({error:"Server configuration incomplete"},503);
 const tr=await fetch(url+"/rest/v1/tiktok_auth?select=access_token&id=eq.1",{headers:{apikey:service,Authorization:"Bearer "+service}});
 if(!tr.ok)return reply({error:"Shop authorization unavailable"},502);
 const token=(await tr.json())[0]?.access_token;
 if(!token)return reply({error:"Shop authorization unavailable"},502);
 const validId=(v:unknown)=>typeof v==="string"&&/^\d{1,32}$/.test(v);
 let path="/order/202309/orders/search",method="POST";
 let payload:Record<string,unknown>={order_status:"AWAITING_SHIPMENT"};
 if(input.action==="rates"){
 if(!validId(input.order_id))return reply({error:"Invalid order ID"},400);
 const vals=[input.length,input.width,input.height,input.weight];
 if(vals.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0.01||v>999999))return reply({error:"Enter valid dimensions and weight"},400);
 path="/fulfillment/202309/orders/"+input.order_id+"/shipping_services/query";
 payload={dimension:{length:input.length.toFixed(2),width:input.width.toFixed(2),height:input.height.toFixed(2),unit:"INCH"},weight:{value:input.weight.toFixed(2),unit:"POUND"}};
 }else if(input.action==="label"){
 if(!validId(input.package_id))return reply({error:"Invalid package ID"},400);
 path="/fulfillment/202309/packages/"+input.package_id+"/shipping_documents";method="GET";
 }
 const q:Record<string,string>={app_key:app,shop_cipher:shop,timestamp:String(Math.floor(Date.now()/1000))};
 if(input.action==="orders")q.page_size="50";
 if(input.action==="label"){q.document_type="SHIPPING_LABEL";q.document_size="A6";}
 if(input.action==="orders"&&typeof input.page_token==="string"&&input.page_token.length<4096&&input.page_token)q.page_token=input.page_token;
 const body=method==="POST"?JSON.stringify(payload):"";
 const raw=secret+path+Object.keys(q).sort().map(k=>k+q[k]).join("")+body+secret;
 const enc=new TextEncoder();const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 q.sign=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(raw)))).map(b=>b.toString(16).padStart(2,"0")).join("");
 const r=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+new URLSearchParams(q),{method,headers:{"x-tts-access-token":token,"Content-Type":"application/json"},body:method==="POST"?body:undefined});
 const result=await r.json();
 if(!r.ok||result.code!==0)return reply({error:"TikTok request rejected",code:result.code,request_id:result.request_id},502);
 const data=result.data||{};
 if(input.action==="rates")return reply({ok:true,services:(data.shipping_services||[]).map((v:any)=>({id:v.id,name:v.name,price:v.price,currency:v.currency,earliest_delivery_days:v.earliest_delivery_days,latest_delivery_days:v.latest_delivery_days}))});
 if(input.action==="label")return reply({ok:true,doc_url:data.doc_url,tracking_number:data.tracking_number});
 return reply({ok:true,orders:(data.orders||[]).map((o:any)=>({id:o.id,status:o.status,buyer_user_id:o.buyer_user_id,shipping_type:o.shipping_type,line_items:(o.line_items||[]).map((i:any)=>({product_name:i.product_name,sku_name:i.sku_name,id:i.id})),packages:(o.packages||[]).map((p:any)=>({id:p.id}))})),next_page_token:data.next_page_token||"",total_count:data.total_count});
 }catch{return reply({error:"Shipping request failed"},500);}
});