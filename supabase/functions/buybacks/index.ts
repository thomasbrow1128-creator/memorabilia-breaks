const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function json(data: unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json","Cache-Control":"no-store"}});}
const PIN = Deno.env.get("PAIRS_OPERATOR_PIN") || "";
const SESSION_SECRET = Deno.env.get("PAIRS_SESSION_SECRET") || "";
const enc = new TextEncoder();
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

async function tokenHash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value))),b=>b.toString(16).padStart(2,"0")).join("");}
async function shareDb(query:string,method="GET",body?:unknown){
 const r=await fetch(SB_URL+"/rest/v1/buybacks_share_access"+query,{method,headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json",Prefer:"return=representation"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok)throw new Error("Share access request failed");
 return await r.json();
}
async function validShareToken(value:unknown){
 if(typeof value!=="string"||! /^[a-f0-9]{64}$/.test(value))return false;
 const hash=await tokenHash(value);
 const rows=await shareDb("?select=id&id=eq.1&token_hash=eq."+hash);
 return rows.length===1;
}

const columns="id,item,amount_cents,created_at,returned_at";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function db(path:string,method="GET",body?:unknown,prefer="return=representation"){
 const r=await fetch(SB_URL+"/rest/v1/buybacks"+path,{method,headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json",Prefer:prefer},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok){console.error("Buybacks database status",r.status);throw new Error("Could not save or load buybacks. Please retry.");}
 return await r.json();
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:CORS});
 if(req.method!=="POST")return json({error:"POST required"},405);
 try{
  const body=await req.json().catch(()=>null);
  if(!body)return json({error:"Invalid request."},400);
  const owner=await validPinSession(body.session);
  if(body.action==="create-share"||body.action==="revoke-share"){
   if(!owner)return json({error:"Only the TKS operator can manage share access."},403);
   const token=body.action==="create-share"?Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join(""):null;
   const rows=await shareDb("?id=eq.1","PATCH",{token_hash:token?await tokenHash(token):null,updated_at:new Date().toISOString()});
   if(rows.length!==1)throw new Error("Share access record missing");
   return json(token?{ok:true,token}:{ok:true});
  }
  if(!owner&&!(await validShareToken(body.share_token)))return json({error:"This Buybacks link is missing, invalid or revoked. Ask TKS for a new link."},401);
  if(body.action==="list"){
   const all=[];
   for(let offset=0;;offset+=500){const page=await db("?select="+columns+"&order=created_at.desc,id.desc&limit=500&offset="+offset);all.push(...page);if(page.length<500)break;}
   return json({ok:true,rows:all});
  }
  if(body.action==="add"){
   const item=typeof body.item==="string"?body.item.trim():"", cents=body.amount_cents,id=body.id;
   if(!item||item.length>240||!Number.isInteger(cents)||cents<1||cents>100000000||typeof id!=="string"||!uuid.test(id))return json({error:"Enter a valid item and buyback amount."},400);
   const rows=await db("?select="+columns+"&on_conflict=id","POST",{id,item,amount_cents:cents},"resolution=ignore-duplicates,return=representation");
   const row=rows[0]||(await db("?select="+columns+"&id=eq."+id))[0];
   if(!row||row.item!==item||row.amount_cents!==cents)return json({error:"A different record already uses this ID."},409);
   return json({ok:true,row});
  }
  if(body.action==="edit"){
   const item=typeof body.item==="string"?body.item.trim():"",cents=body.amount_cents,id=body.id;
   if(!item||item.length>240||!Number.isInteger(cents)||cents<1||cents>100000000||typeof id!=="string"||!uuid.test(id))return json({error:"Enter a valid item and buyback amount."},400);
   const rows=await db("?select="+columns+"&id=eq."+id,"PATCH",{item,amount_cents:cents});
   if(!rows[0])return json({error:"Buyback not found. Refresh the list."},404);
   return json({ok:true,row:rows[0]});
  }
  if(body.action==="set-returned"){
   if(typeof body.id!=="string"||!uuid.test(body.id)||typeof body.returned!=="boolean")return json({error:"Invalid buyback update."},400);
   const rows=await db("?select="+columns+"&id=eq."+body.id,"PATCH",{returned_at:body.returned?new Date().toISOString():null});
   if(!rows[0])return json({error:"Buyback not found. Refresh the list."},404);
   return json({ok:true,row:rows[0]});
  }
  return json({error:"Unknown action."},400);
 }catch(e){console.error("Buybacks request failed",e instanceof Error?e.message:"unknown");return json({error:"Buybacks request failed. Please retry."},500);}
});