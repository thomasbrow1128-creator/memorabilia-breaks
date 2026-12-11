const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SB_HEADERS = {apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"};
const APP_KEY = Deno.env.get("TIKTOK_APP_KEY")!;
const APP_SECRET = Deno.env.get("TIKTOK_APP_SECRET")!;
const SHOP_CIPHER = Deno.env.get("PAIRS_SHOP_CIPHER")!;

const LIVE = true;

const PRODUCT_ID = "1732952415246258294";
const TEAM_TARGETS = [
  {
    "abbr": "BUF",
    "full": "Buffalo Bills",
    "nick": "Bills"
  },
  {
    "abbr": "MIA",
    "full": "Miami Dolphins",
    "nick": "Dolphins"
  },
  {
    "abbr": "NE",
    "full": "New England Patriots",
    "nick": "Patriots"
  },
  {
    "abbr": "NYJ",
    "full": "New York Jets",
    "nick": "Jets"
  },
  {
    "abbr": "BAL",
    "full": "Baltimore Ravens",
    "nick": "Ravens"
  },
  {
    "abbr": "CIN",
    "full": "Cincinnati Bengals",
    "nick": "Bengals"
  },
  {
    "abbr": "CLE",
    "full": "Cleveland Browns",
    "nick": "Browns"
  },
  {
    "abbr": "PIT",
    "full": "Pittsburgh Steelers",
    "nick": "Steelers"
  },
  {
    "abbr": "HOU",
    "full": "Houston Texans",
    "nick": "Texans"
  },
  {
    "abbr": "IND",
    "full": "Indianapolis Colts",
    "nick": "Colts"
  },
  {
    "abbr": "JAX",
    "full": "Jacksonville Jaguars",
    "nick": "Jaguars"
  },
  {
    "abbr": "TEN",
    "full": "Tennessee Titans",
    "nick": "Titans"
  },
  {
    "abbr": "DEN",
    "full": "Denver Broncos",
    "nick": "Broncos"
  },
  {
    "abbr": "KC",
    "full": "Kansas City Chiefs",
    "nick": "Chiefs"
  },
  {
    "abbr": "LV",
    "full": "Las Vegas Raiders",
    "nick": "Raiders"
  },
  {
    "abbr": "LAC",
    "full": "Los Angeles Chargers",
    "nick": "Chargers"
  },
  {
    "abbr": "DAL",
    "full": "Dallas Cowboys",
    "nick": "Cowboys"
  },
  {
    "abbr": "NYG",
    "full": "New York Giants",
    "nick": "Giants"
  },
  {
    "abbr": "PHI",
    "full": "Philadelphia Eagles",
    "nick": "Eagles"
  },
  {
    "abbr": "WAS",
    "full": "Washington Commanders",
    "nick": "Commanders"
  },
  {
    "abbr": "CHI",
    "full": "Chicago Bears",
    "nick": "Bears"
  },
  {
    "abbr": "DET",
    "full": "Detroit Lions",
    "nick": "Lions"
  },
  {
    "abbr": "GB",
    "full": "Green Bay Packers",
    "nick": "Packers"
  },
  {
    "abbr": "MIN",
    "full": "Minnesota Vikings",
    "nick": "Vikings"
  },
  {
    "abbr": "ATL",
    "full": "Atlanta Falcons",
    "nick": "Falcons"
  },
  {
    "abbr": "CAR",
    "full": "Carolina Panthers",
    "nick": "Panthers"
  },
  {
    "abbr": "NO",
    "full": "New Orleans Saints",
    "nick": "Saints"
  },
  {
    "abbr": "TB",
    "full": "Tampa Bay Buccaneers",
    "nick": "Buccaneers"
  },
  {
    "abbr": "ARI",
    "full": "Arizona Cardinals",
    "nick": "Cardinals"
  },
  {
    "abbr": "LAR",
    "full": "Los Angeles Rams",
    "nick": "Rams"
  },
  {
    "abbr": "SF",
    "full": "San Francisco 49ers",
    "nick": "49ers"
  },
  {
    "abbr": "SEA",
    "full": "Seattle Seahawks",
    "nick": "Seahawks"
  }
];

const API_HOST = "https://open-api.tiktokglobalshop.com";

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function database(
  path: string,
  method = "GET",
  body?: unknown,
  prefer = "return=representation"
) {
  const response = await fetch(
    SB_URL + "/rest/v1/" + path,
    {
      method,
      headers: {
        ...SB_HEADERS,
        Prefer: prefer
      },
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body) })
    }
  );

  if (!response.ok) {
    throw new Error(
      "Database request failed: " + response.status
    );
  }

  const raw = await response.text();
  return raw ? JSON.parse(raw) : [];
}

let refreshInFlight: Promise<string> | null = null;
async function getToken() {
  const rows = await database("tiktok_auth?select=access_token,refresh_token,expires_in,obtained_at&id=eq.1");
  const row = rows?.[0];
  if (!row?.access_token) throw new Error("TikTok Shop authorization missing");
  const expiry = Number(row.expires_in)>1000000000 ? Number(row.expires_in)*1000 : Date.parse(row.obtained_at)+Number(row.expires_in)*1000;
  if (expiry > Date.now()+300000) return row.access_token;
  if (!row.refresh_token) throw new Error("TikTok Shop must be reauthorized");
  if (!refreshInFlight) refreshInFlight = refreshShopToken(row).finally(()=>{refreshInFlight=null;});
  return await refreshInFlight;
}
async function refreshShopToken(row: any): Promise<string> {
  const q = new URLSearchParams({app_key:APP_KEY,app_secret:APP_SECRET,refresh_token:row.refresh_token,grant_type:"refresh_token"});
  const response = await fetch("https://auth.tiktok-shops.com/api/v2/token/refresh?"+q.toString(),{redirect:"error"});
  const result = await response.json();
  const data = result?.data;
  if (!response.ok || Number(result.code)!==0 || !data?.access_token || !data?.refresh_token || !Number.isFinite(Number(data.access_token_expire_in))) {
    console.error("TikTok token renewal failed",result?.code);
    throw new Error("TikTok Shop authorization renewal failed. Reauthorize the shop if this persists.");
  }
  const saved = await database("tiktok_auth?id=eq.1&obtained_at=eq."+encodeURIComponent(row.obtained_at),"PATCH",{access_token:data.access_token,refresh_token:data.refresh_token,expires_in:Number(data.access_token_expire_in),obtained_at:new Date().toISOString()});
  if (saved?.length) return data.access_token;
  const latest = await database("tiktok_auth?select=access_token&id=eq.1");
  if (!latest?.[0]?.access_token) throw new Error("Shop token renewal could not be saved");
  return latest[0].access_token;
}

async function sign(message: string) {
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(APP_SECRET),
    {
      name: "HMAC",
      hash: "SHA-256"
    },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message)
  );

  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

async function tiktok(
  path: string,
  token: string,
  body?: unknown
) {
  const params = new URLSearchParams({
    app_key: APP_KEY,
    shop_cipher: SHOP_CIPHER,
    timestamp: String(Math.floor(Date.now() / 1000))
  });

  params.sort();

  const joined = Array.from(params.entries())
    .map(([key, value]) => key + value)
    .join("");

  const raw = body === undefined
    ? ""
    : JSON.stringify(body);

  const signature = await sign(
    APP_SECRET + path + joined + raw + APP_SECRET
  );

  const qs = Array.from(params.entries())
    .map(([k, v]) => k + "=" + encodeURIComponent(v))
    .join("&") + "&sign=" + signature;

  const response = await fetch(
    API_HOST + path + "?" + qs,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        "x-tts-access-token": token
      },
      ...(body === undefined ? {} : { body: raw })
    }
  );

  const result = await response.json();

  if (
    !response.ok ||
    result.code !== 0 ||
    result.data?.errors?.length
  ) {
    console.error(
      "TikTok API error",
      result.code,
      result.message,
      result.request_id
    );

    throw new Error(
      "TikTok API error: " +
      result.code + " " +
      (result.message || "")
    );
  }

  return result.data;
}


async function resolveTeams(token: string, snapshot?:any): Promise<Record<string,string>> {
  const product = snapshot ?? await tiktok("/product/202309/products/" + PRODUCT_ID,token);
  const skus = product?.skus;
  if (!Array.isArray(skus) || skus.length !== 32) throw new Error("Teams product must contain exactly 32 distinct team variants; no stock changed.");
  const map: Record<string,string> = {};
  const ids = new Set<string>();
  for (const sku of skus) {
    const attrs = sku.sales_attributes;
    if (!Array.isArray(attrs)) throw new Error("Teams product variant attributes missing");
    const values = attrs.map((a:any)=>normalize(String(a.value_name||""))).filter(Boolean);
    const matches = TEAM_TARGETS.filter(t=>values.some((v:string)=>[normalize(t.full),normalize(t.nick),normalize(t.abbr),...(t.nick==="Buccaneers"?["bucs"]:[]),...(t.nick==="Jaguars"?["jags"]:[])].includes(v)));
    const id = String(sku.id||"");
    if (matches.length!==1 || !/^\d{15,22}$/.test(id) || ids.has(id) || map[matches[0]?.abbr]) throw new Error("Teams product variant mapping ambiguous; no stock changed.");
    map[matches[0].abbr]=id;
    ids.add(id);
  }
  if (Object.keys(map).length!==32) throw new Error("Teams product does not cover all 32 teams");
  return map;
}

function inventoryFromProduct(product:any,skuId:string) {
  const sku = product.skus?.find(
    (item: any) => String(item.id) === skuId
  );

  if (!sku) {
    throw new Error("TikTok SKU not found: " + skuId);
  }

  if (
    !Array.isArray(sku.inventory) ||
    sku.inventory.length !== 1
  ) {
    throw new Error(
      "Expected exactly one inventory warehouse. " +
      "Run the inspection action first."
    );
  }

  const inventory = sku.inventory[0];

  if (
    !inventory.warehouse_id ||
    !Number.isSafeInteger(inventory.quantity) ||
    inventory.quantity < 0 ||
    inventory.quantity > 1
  ) {
    throw new Error(
      "Unexpected inventory quantity or warehouse"
    );
  }

  return {
    warehouseId: String(inventory.warehouse_id),
    quantity: inventory.quantity
  };
}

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

async function boardAction(b:any){
 return await database("rpc/sweet16_action","POST",{p_action:b.action,p_revision:b.revision??null,p_team:typeof b.team==="string"?b.team:null,p_username:typeof b.username==="string"?b.username:null});
}
async function usWarehouse(token:string){
 const data=await tiktok("/logistics/202309/warehouses",token);
 const list=data?.warehouses??data?.warehouse_list;
 if(!Array.isArray(list))throw Error("TikTok warehouse list unavailable; no stock changed");
 const matches=list.filter((w:any)=>["us","uswarehouse","unitedstateswarehouse","unitedstates"].includes(normalize(String(w.name??w.warehouse_name??"")))&&!normalize(String(w.name??w.warehouse_name??"")).includes("wadegreen")&&!["DISABLED","INACTIVE"].includes(String(w.status??"").toUpperCase()));
 if(matches.length!==1)throw Error("Expected one U.S. warehouse; found "+matches.length+". No inventory changed. Available names: "+list.map((w:any)=>String(w.name??w.warehouse_name??"Unnamed")).join(", "));
 const id=String(matches[0].id??matches[0].warehouse_id??"");
 if(!/^\d{15,22}$/.test(id))throw Error("Invalid U.S. warehouse ID");
 return id;
}
async function stockSnapshot(token:string){return targetInventory(token,TEAM_TARGETS.map(t=>t.abbr));}
async function targetInventory(token:string,teams:string[],warehouseId?:string){
 const us=warehouseId??await usWarehouse(token);
 const product=await tiktok("/product/202309/products/"+PRODUCT_ID,token);
 if(!Array.isArray(product?.skus))throw Error("Sweet 16 product variants missing");
 const result:Record<string,{id:string,warehouseId:string,quantity:number,inventory:{warehouse_id:string,quantity:number}[]}>={};
 const ids=new Set<string>();
 for(const team of teams){
 const target=TEAM_TARGETS.find(t=>t.abbr===team);
 if(!target)throw Error("Invalid Sweet 16 team: "+team);
 const aliases=[target.full,target.nick,target.abbr,...(target.nick==="Buccaneers"?["bucs"]:[]),...(target.nick==="Jaguars"?["jags"]:[])].map(normalize);
 const matches=product.skus.filter((sku:any)=>Array.isArray(sku.sales_attributes)&&sku.sales_attributes.some((attr:any)=>aliases.includes(normalize(String(attr.value_name||"")))));
 if(matches.length!==1)throw Error("Sweet 16 SKU mapping for "+team+" matched "+matches.length+" variants");
 const sku=matches[0],id=String(sku.id||"");
 if(!/^\d{15,22}$/.test(id)||ids.has(id))throw Error("Invalid or duplicate Sweet 16 SKU for "+team);
 ids.add(id);
 if(!Array.isArray(sku.inventory))throw Error("Missing inventory for "+team);
 const inventory=sku.inventory.map((w:any)=>({warehouse_id:String(w.warehouse_id??""),quantity:Number(w.quantity)}));
 if(inventory.some((w:any)=>!/^\d{15,22}$/.test(w.warehouse_id)||!Number.isSafeInteger(w.quantity)||w.quantity<0)||new Set(inventory.map((w:any)=>w.warehouse_id)).size!==inventory.length)throw Error("Invalid warehouse inventory for "+team);
 const selected=inventory.filter((w:any)=>w.warehouse_id===us);
 if(selected.length!==1)throw Error("U.S. warehouse not linked to "+team+"; no stock changed");
 result[team]={id,warehouseId:us,quantity:selected[0].quantity,inventory};
 }
 return result;
}
async function applyStock(token:string,desired:Record<string,number>){
 const teams=Object.keys(desired);if(!teams.length)return;
 const us=await usWarehouse(token),inv=await targetInventory(token,teams,us);
 const changes=teams.filter(team=>inv[team].quantity!==desired[team]).map(team=>({id:inv[team].id,inventory:inv[team].inventory.map(w=>({warehouse_id:w.warehouse_id,quantity:w.warehouse_id===us?desired[team]:w.quantity}))}));
 if(changes.length)await tiktok("/product/202309/products/"+PRODUCT_ID+"/inventory/update",token,{skus:changes});
 for(let attempt=0;attempt<3;attempt++){
 const verified=await targetInventory(token,teams,us);
 if(teams.every(team=>verified[team].quantity===desired[team]))return;
 if(attempt<2)await new Promise(r=>setTimeout(r,350*(attempt+1)));
 }
 throw Error("Sweet 16 U.S. warehouse stock verification failed for "+teams.join(", "));
}
const allStock=(q:number)=>Object.fromEntries(TEAM_TARGETS.map(t=>[t.abbr,q]));
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 try{
 const b=await req.json();
 if(!["read","claim","rename","remove","draw","reset","inspect"].includes(b.action))return reply({error:"Unsupported action"},400);
 if(b.action!=="read"&&!(await validPinSession(b.session)))return reply({error:"Operator PIN required"},401);
 if(b.action==="read")return reply({ok:true,state:await boardAction(b)});
 if(b.action==="inspect"){const inv=await stockSnapshot(await getToken());return reply({ok:true,productId:PRODUCT_ID,inventory:inv});}
 if(!Number.isSafeInteger(b.revision)||b.revision<0)return reply({error:"Refresh the board first"},400);
 if(["draw","reset"].includes(b.action)&&b.confirm!==true)return reply({error:"Confirmation required"},400);
 const state=await boardAction({action:"read"});
 if(state.revision!==b.revision)return reply({error:"Board changed; refresh and retry"},409);
 const count=Object.keys(state.claims).length;
 if(b.action==="rename")return reply({ok:true,state:await boardAction(b)});
 if(b.action==="remove"){
 if(!TEAM_TARGETS.some(t=>t.abbr===b.team))return reply({error:"Invalid team"},400);
 if(state.results.length)return reply({error:"Draw finalized; reset to start a new round"},409);
 if(!Object.hasOwn(state.claims,b.team))return reply({error:"Team not claimed"},409);
 if(b.confirm_restock!==true)return reply({error:"Confirm this team is available for resale before restocking."},409);
 const next=await boardAction(b);
 try{
 const token=await getToken();
 const latest=await boardAction({action:"read"});
 if(latest.round_id!==next.round_id||Object.hasOwn(latest.claims,b.team)||latest.results.length)return reply({ok:true,state:latest,warning:"Placement removed; board changed before restock. Check Seller Center."});
 await applyStock(token,{[b.team]:1});
 const verified=await boardAction({action:"read"});
 if(Object.hasOwn(verified.claims,b.team)||verified.results.length)await applyStock(token,{[b.team]:0});
 return reply({ok:true,state:verified});
 }catch(err){console.error("Sweet 16 removal restock failed",String(err));return reply({ok:true,state:await boardAction({action:"read"}).catch(()=>next),warning:"Placement removed, but TikTok stock could not be restored. Check Seller Center: "+(err instanceof Error?err.message:String(err))});}
 }
 const token=await getToken();
 if(b.action==="draw"){
 if(state.results.length)return reply({ok:true,state});
 if(count!==16)return reply({error:"Exactly sixteen paid spots required"},409);
 await applyStock(token,allStock(0));
 const next=await boardAction(b);
 return reply({ok:true,state:next});
 }
 if(b.action==="reset"){
 await stockSnapshot(token);
 const next=await boardAction(b);
 try{await applyStock(token,allStock(1));const latest=await boardAction({action:"read"});const sold=Object.keys(latest.claims);if(sold.length)await applyStock(token,Object.fromEntries(sold.map(t=>[t,0])));return reply({ok:true,state:latest});}
 catch(err){console.error("Sweet 16 reset stock reconciliation",String(err));return reply({error:"Board reset saved but TikTok stock update failed: "+String(err)},502);}
 }
 if(!TEAM_TARGETS.some(t=>t.abbr===b.team))return reply({error:"Invalid team"},400);
 if(state.results.length)return reply({error:"Draw finalized; reset to start a new round"},409);
 if(b.action==="claim"){
 if(count>=16||Object.hasOwn(state.claims,b.team)||typeof b.username!=="string"||!b.username.trim()||b.username.trim().length>100)return reply({error:"Team unavailable or invalid username"},409);
 const inv=await targetInventory(token,[b.team]);
 if(inv[b.team].quantity!==1)return reply({error:"TikTok stock already zero; check paid orders before manual assignment."},409);
 await applyStock(token,{[b.team]:0});
 try{return reply({ok:true,state:await boardAction(b)});}catch(err){console.error("Sweet 16 claim reconciliation",String(err));return reply({error:"Stock reserved but board changed; check Seller Center before retrying."},409);}
 }
 return reply({error:"Unsupported action"},400);
 }catch(err){console.error("Sweet 16 inventory",String(err));return reply({error:err instanceof Error?err.message:"Sweet 16 request failed"},500);}
});