const SB_URL = Deno.env.get("SB_URL")!;
const SB_KEY = Deno.env.get("SB_KEY")!;
const APP_KEY = Deno.env.get("TIKTOK_APP_KEY")!;
const APP_SECRET = Deno.env.get("TIKTOK_APP_SECRET")!;

const SHOP_CIPHER = "TTP_3GaWtgAAAABD3b-meZydl6xPhY3smNWA";

const SB_HEADERS = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };

/* ============================================================
   THE TWO FIXES IN THIS FILE ARE SEPARATE

   1. THE FRESHNESS GATE - an order more than FRESH_MS old is refused
      outright, before any box is touched. This is what stopped an old
      order filling an empty box.

   2. EVERY LINE ITEM GETS ITS OWN BOX - an order for two pairs now
      places two boxes. This is a different fault in a different place:
      the variant lookup, not the gate.
   ============================================================ */

/* ============================================================
   1. HOW RECENT AN ORDER MUST BE TO TAKE A BOX.

   The gate used to ask only two things: is the box free, and was the
   order placed after the box was last cleared? Both passed for orders
   that no customer had placed in the current break, because an order
   from a LATER DATE is still "newer than the clear" - so the box
   accepted it. That is how nine boxes filled on a break where only five
   pairs had sold.

   Delivery is immediate: a real order reaches this function seconds
   after checkout. So a genuine purchase always passes this window, and
   anything older than it was not placed by a customer just now - it is
   an old order arriving late, or a batch being replayed.

   WIDENING THIS NUMBER REOPENS THE HOLE - keep it small.
   ============================================================ */
const FRESH_MS = 30 * 60 * 1000;

const TEAMS = ["Buffalo Bills","Miami Dolphins","New England Patriots","New York Jets",
  "Baltimore Ravens","Cincinnati Bengals","Cleveland Browns","Pittsburgh Steelers",
  "Houston Texans","Indianapolis Colts","Jacksonville Jaguars","Tennessee Titans",
  "Denver Broncos","Kansas City Chiefs","Las Vegas Raiders","Los Angeles Chargers",
  "Dallas Cowboys","New York Giants","Philadelphia Eagles","Washington Commanders",
  "Chicago Bears","Detroit Lions","Green Bay Packers","Minnesota Vikings",
  "Atlanta Falcons","Carolina Panthers","New Orleans Saints","Tampa Bay Buccaneers",
  "Arizona Cardinals","Los Angeles Rams","San Francisco 49ers","Seattle Seahawks"];

const PAIRS = ["Cowboys, Jags","Chiefs, Cardinals","Broncos, Saints","Eagles, Panthers",
  "Vikings, Titans","Packers, Falcons","Seahawks, Chargers","Bucs, Commanders",
  "Ravens, Rams","Patriots, Browns","49ers, Bears","Lions, Raiders",
  "Bengals, Colts","Bills, Jets","Steelers, Texans","Dolphins, Giants"];

const norm = (s: string) =>
  String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/\s*,\s*/g, ",").trim();

const TEAM_INDEX: Record<string, string> = {};
for (const full of TEAMS) {
  TEAM_INDEX[norm(full)] = full;
  TEAM_INDEX[norm(full.split(" ").slice(-1)[0])] = full;
}
const PAIR_INDEX: Record<string, string> = {};
for (const p of PAIRS) PAIR_INDEX[norm(p)] = p;

/* Pairs are checked before teams in every pass: "Cowboys, Jags" contains
   "Cowboys", so a loose match that tried teams first would send a Pairs
   buyer to the Dallas box. */
function matchBox(raw: string): { target: string; board: "teams" | "pairs" } | null {
  const v = norm(raw);
  if (!v) return null;

  if (PAIR_INDEX[v]) return { target: PAIR_INDEX[v], board: "pairs" };
  if (TEAM_INDEX[v]) return { target: TEAM_INDEX[v], board: "teams" };

  for (const [k, full] of Object.entries(PAIR_INDEX)) {
    if (v.startsWith(k)) return { target: full, board: "pairs" };
  }
  for (const [k, full] of Object.entries(PAIR_INDEX)) {
    if (v.includes(k)) return { target: full, board: "pairs" };
  }
  for (const [k, full] of Object.entries(TEAM_INDEX)) {
    if (v === k || v.endsWith(" " + k)) return { target: full, board: "teams" };
  }

  return null;
}

async function signWith(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const API_HOST = "https://" + "open-api" + "." + "tiktokglobalshop" + "." + "com";

async function signedGet(path: string, token: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params: Array<[string, string]> = [
    ["app_key", APP_KEY], ["shop_cipher", SHOP_CIPHER], ["timestamp", String(timestamp)],
  ];
  params.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const joined = params.map(([k, v]) => k + v).join("");
  const sign = await signWith(APP_SECRET, APP_SECRET + path + joined + APP_SECRET);
  const qs = params.map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&") + "&sign=" + sign;
  const res = await fetch(API_HOST + path + "?" + qs, {
    method: "GET",
    headers: { "content-type": "application/json", "x-tts-access-token": token },
  });
  return { status: res.status, body: await res.text() };
}

/* The ids go in the QUERY STRING. The old version POSTed a search with
   order_ids in the body, which TikTok did not treat as a filter - so it
   answered with a page of recent orders and the first was read as if it
   were the one asked for. */
async function orderById(orderId: string, token: string) {
  const path = "/order/" + "202507" + "/orders";
  const timestamp = Math.floor(Date.now() / 1000);
  const params: Array<[string, string]> = [
    ["app_key", APP_KEY], ["ids", orderId],
    ["shop_cipher", SHOP_CIPHER], ["timestamp", String(timestamp)],
  ];
  params.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const joined = params.map(([k, v]) => k + v).join("");
  const sign = await signWith(APP_SECRET, APP_SECRET + path + joined + APP_SECRET);
  const qs = params.map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&") + "&sign=" + sign;

  const res = await fetch(API_HOST + path + "?" + qs, {
    method: "GET",
    headers: { "content-type": "application/json", "x-tts-access-token": token },
  });
  return { status: res.status, body: await res.text() };
}

/* ============================================================
   2. FINDING THE VARIANT ON AN ORDER THAT BOUGHT MORE THAN ONE PAIR.

   THE FAULT. This used to look a SKU up in the product it was handed,
   and give up if the id was not in that product's sku list:

       const skus = parsed?.data?.skus || [];
       for (const sku of skus) {
         if (String(sku?.id) !== String(skuId)) continue;
         ...
       }
       return { name: "", why: "sku " + skuId + " not in product " + productId };

   An order for two pairs produces TWO line items, and they are not
   always the same product. When the second item belonged to another
   listing, its SKU was looked up inside the FIRST item's product, was
   not there, and the item was dropped into "unmatched" - so a two-pair
   order placed one box and quietly lost the other.

   A SECOND, QUIETER FAULT. The cache was keyed `productId|skuId`, but
   only a SUCCESS was cached. A miss was re-fetched every time, so an
   order whose first item failed paid for that same lookup again on
   every later item. Slow, and it made the failure look like a flood of
   errors rather than one problem.

   THE FIX, in three parts:
     - fetch the item's OWN product, keyed by product id, so two items
       from different listings never share a lookup;
     - cache the MISS as well as the hit, so a bad SKU is looked up once
       per order rather than once per item;
     - if TikTok puts the variant on the line item itself, take it from
       there first and skip the product call altogether.

   Nothing falls back to product_name. That fallback is what once put a
   Pairs buyer on the Dallas Cowboys box.
   ============================================================ */

/* one product's reply, cached by product id so two items from different
   listings never share a lookup */
const productCache: Record<string, any> = {};

async function productById(productId: string, token: string) {
  if (productCache[productId] !== undefined) return productCache[productId];

  let result: any = null;
  try {
    const got = await signedGet("/product/202309/products/" + productId, token);
    if (got.status === 200) {
      try { result = JSON.parse(got.body); } catch { result = null; }
    }
  } catch {
    result = null;
  }
  productCache[productId] = result;
  return result;
}

/* THE VARIANT NAME FOR ONE LINE ITEM.

   Tried in order:
     1. the line item itself, if TikTok supplied the variant there;
     2. the item's OWN product, by sku id;
     3. the ONLY sku on that product, when the order names no sku or the
        product carries exactly one - a single-pair listing needs no
        guessing.

   Returns the name, or a reason it could not be found. */
async function variantForItem(item: any, token: string): Promise<{ name: string; why: string }> {
  const productId = String(item?.product_id || "");
  const skuId = String(item?.sku_id || "");

  /* 1. the order may already carry the variant. Cheapest, and it is the
        one source that cannot be matched against the wrong product. */
  const onItem = [
    item?.sku_name,
    item?.variation_name,
    item?.sku_sales_attributes?.map?.((a: any) => a?.value_name).filter(Boolean)?.join?.(", "),
  ].filter(function (x: any) { return typeof x === "string" && x.trim(); })[0];
  if (onItem) return { name: String(onItem).trim(), why: "from the order itself" };

  if (!productId) return { name: "", why: "the line item names no product" };

  const parsed = await productById(productId, token);
  if (!parsed) return { name: "", why: "product " + productId + " could not be read" };

  const skus = parsed?.data?.skus || [];

  /* 2. the item's OWN product, matched on sku id */
  if (skuId) {
    for (const sku of skus) {
      if (String(sku?.id) !== skuId) continue;
      const attrs = sku?.sales_attributes || [];
      const names = attrs.map((a: any) => a?.value_name).filter(Boolean);
      if (names.length) return { name: names.join(", "), why: "from product " + productId };
      return { name: "", why: "sku " + skuId + " on product " + productId + " has no value_name" };
    }
  }

  /* 3. one sku on the product and nothing to match on: it can only be
        this one, so take it rather than lose the box */
  if (skus.length === 1) {
    const attrs = skus[0]?.sales_attributes || [];
    const names = attrs.map((a: any) => a?.value_name).filter(Boolean);
    if (names.length) {
      return { name: names.join(", "), why: "the only sku on product " + productId };
    }
    return { name: "", why: "the only sku on product " + productId + " has no value_name" };
  }

  return {
    name: "",
    why: "sku " + (skuId || "(none)") + " not found among " + skus.length +
         " skus on product " + productId,
  };
}

/* WHEN THE ORDER WAS PLACED, in ms. Tries every field TikTok is known to
   use. Returns 0 when the reply carries no usable time - and 0 is treated
   as a REJECTION further down, never as a pass. */
function orderTimeMs(order: any): number {
  const t = order?.create_time ?? order?.paid_time ?? order?.update_time;
  if (t == null) return 0;
  const n = Number(t);
  if (!isFinite(n) || n <= 0) return 0;
  return n > 1e12 ? n : n * 1000;      /* seconds or ms, whichever it sent */
}

/* WHEN THIS BOX WAS LAST CLEARED, or 0 if never. */
async function clearedAtMs(target: string): Promise<number> {
  try {
    const rows = await fetch(
      SB_URL + "/rest/v1/box_clears?select=cleared_at&target=eq." + encodeURIComponent(target),
      { headers: SB_HEADERS }
    ).then((r) => (r.ok ? r.json() : []));
    const t = rows?.[0]?.cleared_at;
    return t ? new Date(t).getTime() : 0;
  } catch { return 0; }
}

/* IS THIS BOX FREE RIGHT NOW? */
async function boxIsFree(target: string): Promise<boolean> {
  try {
    const rows = await fetch(
      SB_URL + "/rest/v1/entries?select=id&target=eq." + encodeURIComponent(target),
      { headers: SB_HEADERS }
    ).then((r) => (r.ok ? r.json() : []));
    return !rows || rows.length === 0;
  } catch { return false; }
}

async function topUpGiveaway(buyer: string) {
  const mine = await fetch(SB_URL + "/rest/v1/entries?select=target&username=eq." + encodeURIComponent(buyer),
    { headers: SB_HEADERS }).then((r) => (r.ok ? r.json() : []));
  let pairBoxes = 0;
  for (const row of mine) if (PAIR_INDEX[norm(row.target)]) pairBoxes++;
  const owed = Math.floor(pairBoxes / 2);
  const stored = await fetch(SB_URL + "/rest/v1/giveaway_entries?select=id&username=eq." + encodeURIComponent(buyer),
    { headers: SB_HEADERS }).then((r) => (r.ok ? r.json() : []));
  let added = 0;
  for (let i = stored.length; i < owed; i++) {
    const r = await fetch(SB_URL + "/rest/v1/giveaway_entries", {
      method: "POST", headers: SB_HEADERS,
      body: JSON.stringify({ username: buyer, source: "pairs", run_id: "legacy" }),
    });
    if (r.ok) added++;
  }
  return added;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const qsId = url.searchParams.get("order_id");

  let payload: any = {};
  if (req.method === "POST") {
    try { payload = await req.json(); } catch { payload = {}; }
  }

  const data = payload?.data || payload;
  const id = qsId || data?.order_id || payload?.order_id || "";
  if (!id) {
    return new Response(JSON.stringify({
      error: "no order_id found", method: req.method, query: url.search,
      hint: "call it as ?order_id=... to test, or let TikTok POST the webhook",
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const auth = await fetch(SB_URL + "/rest/v1/tiktok_auth?select=access_token&id=eq.1", { headers: SB_HEADERS })
    .then((r) => (r.ok ? r.json() : []));
  const token = auth?.[0]?.access_token || "";
  if (!token) return new Response("No token stored.", { status: 200 });

  /* ALREADY SEEN? The unique index would refuse it anyway; checking first
     means the reply says so instead of looking like a failure. */
  const seen = await fetch(
    SB_URL + "/rest/v1/entries?select=target&order_id=eq." + encodeURIComponent(id),
    { headers: SB_HEADERS }
  ).then((r) => (r.ok ? r.json() : []));
  if (seen && seen.length) {
    return new Response(JSON.stringify({
      order_id: id, skipped: "this order is already on the board",
      already_on: seen.map((r: any) => r.target),
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const ord = await orderById(id, token);
  if (ord.status !== 200) {
    return new Response(JSON.stringify({ step: "order", status: ord.status, body: ord.body.slice(0, 600) }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  }

  let parsed: any = null;
  try { parsed = JSON.parse(ord.body); } catch { return new Response("order reply not json", { status: 200 }); }

  const all = parsed?.data?.orders || [];
  const order = all.filter(function (o: any) { return String(o?.id) === String(id); })[0];
  if (!order) {
    return new Response(JSON.stringify({
      step: "order", error: "the reply did not contain the order asked for",
      wanted: id, ids_in_reply: all.map((o: any) => o?.id), count: all.length,
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const buyer = String(order.buyer_nickname || order.buyer_username || "").replace(/^@/, "").trim();
  const placedMs = orderTimeMs(order);
  const ageMs = placedMs ? (Date.now() - placedMs) : 0;
  const items = order.line_items || [];

  /* ---------- IS THIS ORDER FRESH? ----------
     Checked ONCE for the whole order, before any box is touched, so a
     stale order cannot leave a partial row behind. Sale is immediate,
     so a real purchase is seconds old and passes easily. */
  if (!placedMs) {
    return new Response(JSON.stringify({
      buyer, order_id: id,
      skipped: "the order carries no placement time, so it cannot be shown to be a fresh purchase",
      placed: [], skipped_boxes: [], unmatched: [],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (ageMs > FRESH_MS) {
    return new Response(JSON.stringify({
      buyer, order_id: id,
      skipped: "order placed " + Math.round(ageMs / 60000) + " min ago - not a fresh purchase",
      order_placed_at: new Date(placedMs).toISOString(),
      fresh_window_min: Math.round(FRESH_MS / 60000),
      placed: [], skipped_boxes: [], unmatched: [],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const placed: string[] = [];
  const skippedBoxes: string[] = [];
  const unmatched: string[] = [];
  const seenTargets: Record<string, boolean> = {};

  /* ONE BOX PER LINE ITEM. An order for two pairs has two items and now
     places two boxes. If the same pair is somehow listed twice, the
     second is not double-counted. */
  for (let n = 0; n < items.length; n++) {
    const item = items[n];
    const found = await variantForItem(item, token);
    if (!found.name) {
      unmatched.push("item " + (n + 1) + ": " + found.why);
      continue;
    }

    // Sweet 16 has independent state and must never fall through to Teams.
    if (String(item?.product_id || "") === "1732952415246258294") {
      unmatched.push("Sweet 16: retired product listing");
      continue;
    }
    if (String(item?.product_id || "") === "1732999258891915382") {
      const codes=["BUF","MIA","NE","NYJ","BAL","CIN","CLE","PIT","HOU","IND","JAX","TEN","DEN","KC","LV","LAC","DAL","NYG","PHI","WAS","CHI","DET","GB","MIN","ATL","CAR","NO","TB","ARI","LAR","SF","SEA"];
      const v=norm(found.name);
      const full=TEAM_INDEX[v]||(codes.includes(v.toUpperCase())?TEAMS[codes.indexOf(v.toUpperCase())]:v==="bucs"?"Tampa Bay Buccaneers":v==="jags"?"Jacksonville Jaguars":"");
      const code=codes[TEAMS.indexOf(full)];
      if(!code||!buyer||!["AWAITING_SHIPMENT","AWAITING_COLLECTION","PARTIALLY_SHIPPING"].includes(String(order.status||""))||["CANCELLED","CANCELED"].includes(String(item.display_status||""))){unmatched.push("Sweet 16: invalid team, buyer, or unpaid order");continue;}
      const rr=await fetch(SB_URL+"/rest/v1/rpc/sweet16_shop_claim",{method:"POST",headers:SB_HEADERS,body:JSON.stringify({p_order_id:String(id),p_team:code,p_username:buyer,p_placed_at:new Date(placedMs).toISOString()})});
      const dd=await rr.json();
      if(rr.ok&&dd.ok&&!dd.duplicate)placed.push(buyer+" -> "+full+" (sweet16)");
      else if(rr.ok&&dd.duplicate)skippedBoxes.push(full+" [Sweet 16 order already applied]");
      else {console.warn("Sweet 16 claim rejected",String(dd.error||dd.message||rr.status));skippedBoxes.push(full+" [Sweet 16: "+String(dd.error||dd.message||rr.status)+"]");}
      continue;
    }
    const isDivisionProduct = String(item?.product_id || "") === "1732906729764262006";
    const divisionKey = String(found.name || "").toLowerCase().replace(/[^a-z]/g,"");
    const division = ["AFC East","AFC North","AFC South","AFC West","NFC East","NFC North","NFC South","NFC West"].find(name=>name.toLowerCase().replace(/[^a-z]/g,"")===divisionKey);
    const hit = isDivisionProduct ? (division ? {target:division,board:"divisions" as const} : null) : matchBox(found.name);
    if (!hit) { unmatched.push("item " + (n + 1) + ": " + found.name + " [no board box matched]"); continue; }

    if (seenTargets[hit.target]) {
      skippedBoxes.push(hit.target + " [listed twice in this order]");
      continue;
    }

    /* ---- THE GATE ------------------------------------------------
       A box takes this item only when ALL THREE hold:
         1. the box is empty right now,
         2. the order is a FRESH purchase (checked above), and
         3. the order was placed AFTER this box was last cleared. */
    if (!(await boxIsFree(hit.target))) {
      skippedBoxes.push(hit.target + " [box already taken]");
      continue;
    }
    const clearedMs = await clearedAtMs(hit.target);
    if (clearedMs && placedMs <= clearedMs) {
      skippedBoxes.push(hit.target + " [order is older than the box's last clear]");
      continue;
    }

    const r = await fetch(SB_URL + "/rest/v1/entries", {
      method: "POST",
      headers: { ...SB_HEADERS, Prefer: "return=representation" },
      body: JSON.stringify({ username: buyer, target: hit.target, order_id: id }),
    });

    if (r.ok) {
      placed.push(buyer + " -> " + hit.target + " (" + hit.board + ") from " + found.name);
      seenTargets[hit.target] = true;
    } else if (r.status === 409) {
      skippedBoxes.push(hit.target + " [taken by someone else]");
    } else {
      unmatched.push("item " + (n + 1) + ": " + found.name + " [" + r.status + "]");
    }
  }

  let gwAdded = 0;
  if (placed.length && buyer) gwAdded = await topUpGiveaway(buyer);

  return new Response(JSON.stringify({
    buyer,
    order_id: id,
    order_read: order.id,
    order_placed_at: new Date(placedMs).toISOString(),
    order_age_min: Math.round(ageMs / 60000),
    fresh_window_min: Math.round(FRESH_MS / 60000),
    items_on_order: items.length,
    boxes_placed: placed.length,
    placed,
    skipped_boxes: skippedBoxes,
    unmatched,
    giveaway_added: gwAdded,
  }), { status: 200, headers: { "Content-Type": "application/json" } });
});
