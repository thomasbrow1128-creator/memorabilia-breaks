const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_KEY = Deno.env.get("TIKTOK_APP_KEY")!;
const APP_SECRET = Deno.env.get("TIKTOK_APP_SECRET")!;
const SHOP_CIPHER = Deno.env.get("PAIRS_SHOP_CIPHER")!;
const OPERATOR_ID = Deno.env.get("PAIRS_OPERATOR_ID")!;

const LIVE = true;

const PRODUCT_ID = "1732906722534199414";
const TEAMS_PRODUCT_ID = "1732629409374703734";
const DIVISIONS_PRODUCT_ID = "1732906729764262006";
const DIVISION_TARGETS = ["AFC East","AFC North","AFC South","AFC West","NFC East","NFC North","NFC South","NFC West"];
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

const SKUS: Record<string, string> = {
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

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SB_HEADERS = {
  apikey: SB_KEY,
  Authorization: "Bearer " + SB_KEY,
  "Content-Type": "application/json"
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json"
    }
  });
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findSku(target: string) {
  const pair = Object.keys(SKUS).find(
    key => normalize(key) === normalize(target)
  );

  if (!pair) throw new Error("Unknown pair: " + target);

  return { pair, skuId: SKUS[pair] };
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

async function authorize(req: Request) {
  const authorization = req.headers.get("Authorization");

  if (!authorization || !OPERATOR_ID) return false;

  const response = await fetch(
    SB_URL + "/auth/v1/user",
    {
      headers: {
        apikey: SB_KEY,
        Authorization: authorization
      }
    }
  );

  if (!response.ok) return false;

  const user = await response.json();

  return user.id === OPERATOR_ID &&
    user.is_anonymous !== true;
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


async function resolveTeams(token: string): Promise<Record<string,string>> {
  const product = await tiktok("/product/202309/products/" + TEAMS_PRODUCT_ID,token);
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
    if (matches.length!==1 || !/^\d{15,22}$/.test(id) || ids.has(id) || map[matches[0]?.full]) throw new Error("Teams product variant mapping ambiguous; no stock changed.");
    map[matches[0].full]=id;
    ids.add(id);
  }
  if (Object.keys(map).length!==32) throw new Error("Teams product does not cover all 32 teams");
  return map;
}

async function resolveDivisions(token: string): Promise<Record<string,string>> {
  const product = await tiktok("/product/202309/products/" + DIVISIONS_PRODUCT_ID,token);
  const skus = product?.skus;
  if (!Array.isArray(skus) || skus.length !== 8) throw new Error("Divisions product must contain exactly eight distinct division variants; no stock changed.");
  const mapping: Record<string,string> = {};
  const ids = new Set<string>();
  for (const sku of skus) {
    if (!Array.isArray(sku.sales_attributes)) throw new Error("Division variant attributes missing");
    const values = sku.sales_attributes.map((a:any)=>normalize(String(a.value_name||""))).filter(Boolean);
    const combined = values.join("");
    const matches = DIVISION_TARGETS.filter(name=>values.includes(normalize(name)) || combined===normalize(name));
    const id = String(sku.id||"");
    if (matches.length!==1 || !/^\d{15,22}$/.test(id) || ids.has(id) || mapping[matches[0]]) throw new Error("Divisions product variant mapping ambiguous; no stock changed.");
    mapping[matches[0]]=id;
    ids.add(id);
  }
  if (Object.keys(mapping).length!==8) throw new Error("Divisions product does not cover all eight divisions");
  return mapping;
}

async function getInventory(
  token: string,
  skuId: string,
  productId = PRODUCT_ID
) {
  const product = await tiktok(
    "/product/202309/products/" + productId,
    token
  );

  return inventoryFromProduct(product,skuId);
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

async function updateInventory(
  token: string,
  skuId: string,
  quantity: number,
  productId = PRODUCT_ID
) {
  const current = await getInventory(token, skuId, productId);

  if (current.quantity === quantity) {
    return {
      changed: false,
      quantity
    };
  }

  if (!LIVE) {
    throw new Error(
      "Live synchronization is disabled"
    );
  }

  await tiktok(
    "/product/202309/products/" +
      productId + "/inventory/update",
    token,
    {
      skus: [
        {
          id: skuId,
          inventory: [
            {
              warehouse_id: current.warehouseId,
              quantity
            }
          ]
        }
      ]
    }
  );

  const verified = await getInventory(token, skuId, productId);

  if (verified.quantity !== quantity) {
    throw new Error(
      "TikTok inventory verification failed"
    );
  }

  return {
    changed: true,
    quantity: verified.quantity
  };
}

async function getEntries(target: string) {
  return database(
    "entries?select=*&target=eq." +
    encodeURIComponent(target)
  );
}


// Daily operator sessions. PIN and signing key are server secrets only.
const PIN = Deno.env.get("PAIRS_OPERATOR_PIN") || "";
const SESSION_SECRET = Deno.env.get("PAIRS_SESSION_SECRET") || "";
const enc = new TextEncoder();
async function sessionKey() {
  if (!/^\d{4}$/.test(PIN) || SESSION_SECRET.length < 32) throw new Error("PIN authorization not configured");
  return crypto.subtle.importKey("raw", enc.encode("pairs-v1:"+SESSION_SECRET+":"+PIN), {name:"HMAC",hash:"SHA-256"}, false, ["sign","verify"]);
}
function hex(bytes: ArrayBuffer) { return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join(""); }
async function unlock(pin: unknown) {
  const key = await sessionKey();
  const allowed = await database("rpc/pairs_pin_attempt", "POST", {});
  if (allowed !== true) return json({error:"Too many PIN attempts. Contact the operator."},429);
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) return json({error:"Incorrect PIN"},401);
  const expected = await crypto.subtle.sign("HMAC",key,enc.encode("pin:"+PIN));
  if (!(await crypto.subtle.verify("HMAC",key,expected,enc.encode("pin:"+pin)))) return json({error:"Incorrect PIN"},401);
  const expires = Date.now()+86400000;
  const payload = String(expires)+"."+crypto.randomUUID();
  const signature = hex(await crypto.subtle.sign("HMAC",key,enc.encode("session:"+payload)));
  return json({ok:true,session:payload+"."+signature,expires});
}
async function validPinSession(value: unknown) {
  if (typeof value !== "string" || !/^\d{13}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(value)) return false;
  const [expiry,nonce,signature] = value.split(".");
  if (Number(expiry)<=Date.now() || Number(expiry)>Date.now()+86400000) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, b=>parseInt(b,16));
  return crypto.subtle.verify("HMAC",await sessionKey(),bytes,enc.encode("session:"+expiry+"."+nonce));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  if (req.method !== "POST") {
    return json({ error: "POST required" }, 405);
  }

  try {
    const body = await req.json();
    if (body.action === "unlock") return await unlock(body.pin);
    if (!(await validPinSession(body.session)) && !(await authorize(req))) {
      return json({ error: "Unauthorized" }, 401);
    }

    if (!APP_KEY || !APP_SECRET || !SHOP_CIPHER) {
      throw new Error("TikTok credentials missing");
    }

    const action = body.action;
    if(action==="shipping_token_refresh"){await getToken();return json({ok:true});}
    const rawTarget = String(body.target || "");
    const team = TEAM_TARGETS.find(t=>t.full===rawTarget);
    const division = DIVISION_TARGETS.find(name=>name===rawTarget);
    const board = action==="reset" || action==="inspect_teams" || action==="inspect_divisions" ? (body.board || (action==="inspect_teams"?"teams":action==="inspect_divisions"?"divisions":"pairs")) : (team?"teams":division?"divisions":"pairs");
    if (!["pairs","teams","divisions"].includes(board)) return json({error:"Unknown inventory board"},400);
    const productId = board==="teams" ? TEAMS_PRODUCT_ID : board==="divisions" ? DIVISIONS_PRODUCT_ID : PRODUCT_ID;
    const token = await getToken();
    const mapping = board==="teams" ? await resolveTeams(token) : board==="divisions" ? await resolveDivisions(token) : SKUS;
    if (action==="inspect_divisions") {
      if (board!=="divisions") return json({error:"Invalid board"},400);
      return json({ok:true,productId,variants:Object.keys(mapping).length,mapping});
    }
    if (action==="inspect_teams") {
      if (board!=="teams") return json({error:"Invalid board"},400);
      return json({ok:true,productId,variants:Object.keys(mapping).length,mapping});
    }
    if (action === "reset") {
      if (!LIVE || body.confirm !== true || !Array.isArray(body.expected_ids) || body.expected_ids.length > Object.keys(mapping).length || !body.expected_ids.every((id: unknown) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))) return json({error:"Invalid reset confirmation"},400);
      const targets = Object.keys(mapping);
      // Check every SKU from one product snapshot before clearing.
      const snapshot = await tiktok("/product/202309/products/"+productId,token);
      for(const name of targets) inventoryFromProduct(snapshot,mapping[name]);
      const result = await database(board==="teams"?"rpc/reset_teams_board":board==="divisions"?"rpc/reset_divisions_board":"rpc/reset_pairs_board","POST",{expected_ids:body.expected_ids});
      if (!result?.ok) return json({error:result?.error || "Reset rejected"},409);
      const failed: string[] = [];
      let restocked = 0;
      for (const pair of targets) {
        try {
          if ((await getEntries(pair)).length) { failed.push(pair+" (new assignment)"); continue; }
          await updateInventory(token,mapping[pair],1,productId);
          if ((await getEntries(pair)).length) {
            await updateInventory(token,mapping[pair],0,productId);
            failed.push(pair+" (new assignment)");
            continue;
          }
          restocked++;
        } catch (error) {
          console.error("Board reset restock failed",board,pair,error);
          failed.push(pair);
        }
      }
      return json({ok:failed.length===0,cleared:result.cleared,restocked,failed,error:failed.length ? "Board reset; check these shop variants: "+failed.join("; ") : undefined},failed.length ? 502 : 200);
    }
    const pair = board==="teams" ? team!.full : board==="divisions" ? division! : findSku(rawTarget).pair;
    const skuId = mapping[pair];
    const target = pair;

    // Read-only inspection. No inventory changes.
    if (action === "inspect") {
      const product = await tiktok(
        "/product/202309/products/" + productId,
        token
      );

      const sku = product.skus?.find(
        (item: any) => String(item.id) === skuId
      );

      return json({
        ok: true,
        live: LIVE,
        pair,
        skuId,
        inventory: sku?.inventory || null,
        skuFields: Object.keys(sku || {})
      });
    }

    if (!LIVE) {
      return json({
        error: "Live synchronization is disabled"
      }, 409);
    }

    // MANUAL ASSIGNMENT
    if (action === "assign") {
      const username = String(
        body.username || ""
      ).trim();

      if (!username || username.length > 300) {
        return json({ error: "Invalid username" }, 400);
      }

      const existing = await getEntries(target);

      if (existing.length) {
        return json({
          error: pair + " is already occupied; refresh the board."
        }, 409);
      }

      const stock = await getInventory(token, skuId, productId);

      if (stock.quantity === 0) {
        // An empty board spot may already have zero stock, including a
        // prior reservation that failed to save. Never assume it is unsold.
        if (body.confirm_existing_zero !== true) {
          console.info("Pair assignment requires zero-stock review",pair);
          return json({code:"ZERO_STOCK_REVIEW",error:pair+" is empty on the board but has zero TikTok stock. Check current TikTok orders before assigning it manually."},409);
        }
        if ((await getEntries(target)).length) return json({error:"This pair is already occupied"},409);
        // Explicit operator reconciliation: leave stock at zero.
      } else {
        const reservation = await updateInventory(token, skuId, 0, productId);
        if (!reservation.changed) {
          console.info("Pair stock changed during reservation",pair);
          return json({error:pair+" stock changed during assignment. Check TikTok orders and try again."},409);
        }
      }
      if ((await getEntries(target)).length) return json({error:"This pair is no longer available; TikTok purchase takes priority"},409);

      try {
        const rows = await database(
          "entries",
          "POST",
          { username, target }
        );

        if (!rows[0]) {
          throw new Error("Board entry not returned");
        }

        return json({
          ok: true,
          entry: rows[0],
          pair,
          quantity: 0
        });

      } catch (error) {
        console.error(
          "RECONCILIATION REQUIRED",
          pair,
          "Inventory updated but board save failed"
        );

        throw new Error(
          "Inventory changed but board save failed. " +
          "Check Seller Center before retrying."
        );
      }
    }

    // INDIVIDUAL REMOVAL
    if (action === "clear") {
      if (!body.id) {
        return json({ error: "Entry ID required" }, 400);
      }

      const entries = await getEntries(target);

      const entry = entries.find(
        (row: any) => String(row.id) === String(body.id)
      );

      if (!entry) {
        return json({
          error: "Board entry not found"
        }, 404);
      }

      // Purchased spots require explicit confirmation of resale; never cancel the order.
      if (entry.order_id && (body.confirm_paid_restock !== true || body.expected_order_id !== String(entry.order_id))) {
        return json({code:"PAID_RESTOCK_REVIEW",order_id:String(entry.order_id),error:"TikTok-purchased spot. Confirm it is available for resale before removing and restocking."},409);
      }
      // Verify the exact product/SKU before clearing the board.
      await getInventory(token,skuId,productId);

      await database(
        "box_clears?on_conflict=target",
        "POST",
        { target, cleared_at: new Date().toISOString() },
        "resolution=merge-duplicates,return=representation"
      );

      const deleted = await database(
        "entries?id=eq." + encodeURIComponent(String(body.id)) +
        "&target=eq." + encodeURIComponent(target) +
        (entry.order_id ? "&order_id=eq."+encodeURIComponent(String(entry.order_id)) : "&order_id=is.null"),
        "DELETE"
      );
      if (!Array.isArray(deleted) || deleted.length!==1) return json({error:"Entry changed; refresh before retrying."},409);

      const empty = (await getEntries(target)).length === 0;
      if (empty) {
        try {
          await updateInventory(token, skuId, 1, productId);
          if ((await getEntries(target)).length) {
            await updateInventory(token,skuId,0,productId);
            return json({error:"A new assignment arrived; stock remains reserved. Refresh the board."},409);
          }
        } catch (error) {
          console.error(
            "RECONCILIATION REQUIRED",
            pair,
            "Board cleared but restock failed"
          );

          throw new Error(
            "Board cleared but TikTok restock failed. " +
            "Check Seller Center."
          );
        }
      }

      return json({
        ok: true,
        pair,
        restocked: empty,
        productId,
        skuId
      });
    }

    return json({ error: "Invalid action" }, 400);

  } catch (error) {
    console.error(error);

    return json({
      ok: false,
      error: error instanceof Error
        ? error.message
        : "Inventory synchronization failed"
    }, 500);
  }
});