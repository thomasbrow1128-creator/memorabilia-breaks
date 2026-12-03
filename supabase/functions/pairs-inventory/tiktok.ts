// Server-only TikTok inventory adapter. Call from an authenticated operator workflow.
const PRODUCT = "1732906722534199414";
const SKUS: Record<string,string> = {
  "Cowboys, Jags": "1732906711819063414",
  "Chiefs, Cardinals": "1732906711819128950",
  "Broncos, Saints": "1732906711819194486",
  "Eagles, Panthers": "1732906711819260022",
  "Vikings, Titans": "1732906711819325558",
  "Packers, Falcons": "1732906711819391094",
  "Seahawks, Chargers": "1732906711819456630",
  "Bucs, Commanders": "1732906711819522166",
  "Ravens, Rams": "1732906711819587702",
  "Patriots, Browns": "1732906711819653238",
  "49ers, Bears": "1732906711819718774",
  "Lions, Raiders": "1732906711819784310",
  "Bengals, Colts": "1732906711819849846",
  "Bills, Jets": "1732906711819915382",
  "Steelers, Texans": "1732906711819980918",
  "Dolphins, Giants": "1732906711820046454"
};
const env = (key:string) => { const v=Deno.env.get(key); if(!v) throw new Error("Missing "+key); return v; };
async function request(path:string, token:string, body?:unknown) {
 const secret=env("TIKTOK_APP_SECRET");
 const params=new URLSearchParams({app_key:env("TIKTOK_APP_KEY"),shop_cipher:env("TIKTOK_SHOP_CIPHER"),timestamp:String(Math.floor(Date.now()/1000))});
 params.sort();
 const raw=body===undefined?"":JSON.stringify(body);
 const input=secret+path+Array.from(params).map(([k,v])=>k+v).join("")+raw+secret;
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(input));
 params.set("sign",Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,"0")).join(""));
 const res=await fetch("https://open-api.tiktokglobalshop.com"+path+"?"+params,{method:body===undefined?"GET":"POST",headers:{"content-type":"application/json","x-tts-access-token":token},...(body===undefined?{}:{body:raw})});
 const data=await res.json();
 if(!res.ok || data.code!==0 || data.data?.errors?.length) throw new Error("TikTok inventory request failed: "+String(data.code)+" "+String(data.request_id||""));
 return data.data;
}
export async function syncPair(target:string, action:"assign"|"clear", token:string) {
 if(!Object.hasOwn(SKUS,target)||!["assign","clear"].includes(action)) throw new Error("Invalid pair or action");
 const path="/product/202309/products/"+PRODUCT;
 const read=async()=>{const product=await request(path,token);const sku=product?.skus?.find((s:any)=>s.id===SKUS[target]);if(!sku||!Array.isArray(sku.inventory)||sku.inventory.length!==1)throw new Error("Expected exactly one SKU warehouse");const inv=sku.inventory[0];if(typeof inv.warehouse_id!=="string"||!Number.isSafeInteger(inv.quantity)||inv.quantity<0||inv.quantity>1||Number(inv.backorder_quantity||0)>0)throw new Error("Unexpected warehouse inventory; manual review required");return inv;};
 const before=await read();const quantity=action==="assign"?0:1;
 if(before.quantity===quantity)return {changed:false,quantity};
 await request(path+"/inventory/update",token,{skus:[{id:SKUS[target],inventory:[{warehouse_id:before.warehouse_id,quantity}]}],sku_warehouse_stock_update_mode:"INCREMENTAL"});
 const after=await read();if(after.quantity!==quantity||after.warehouse_id!==before.warehouse_id)throw new Error("Inventory verification failed");
 return {changed:true,quantity};
}
