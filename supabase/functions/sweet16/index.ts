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

const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 try{
 const b=await req.json();
 if(!["read","claim","rename","remove","draw","reset"].includes(b.action))return reply({error:"Unsupported action"},400);
 if(b.action!=="read"&&!(await validPinSession(b.session)))return reply({error:"Operator PIN required"},401);
 if(b.action!=="read"&&(!Number.isSafeInteger(b.revision)||b.revision<0))return reply({error:"Refresh the board first"},400);
 if(["draw","reset"].includes(b.action)&&b.confirm!==true)return reply({error:"Confirmation required"},400);
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,url=Deno.env.get("SUPABASE_URL")!;
 const r=await fetch(url+"/rest/v1/rpc/sweet16_action",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({p_action:b.action,p_revision:b.revision??null,p_team:typeof b.team==="string"?b.team:null,p_username:typeof b.username==="string"?b.username:null})});
 const d=await r.json();if(!r.ok)return reply({error:d.message||"Board update failed"},409);return reply({ok:true,state:d});
 }catch{return reply({error:"Sweet 16 request failed"},500);}
});