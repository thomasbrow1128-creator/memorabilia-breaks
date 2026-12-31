/* TKS HD link: signed, read-only screen state over Realtime; no database writes. */
(function(){
"use strict";
const enc=new TextEncoder(),dec=new TextDecoder();
const HD_REVISION="portrait-claim-focus-v10";
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const un64=str=>Uint8Array.from(atob(str.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-str.length%4)%4)),c=>c.charCodeAt(0));
const safeTopic=t=>/^[a-f0-9-]{36}$/.test(t);
function connect(topic,onMessage,onReady,onStatus){
 let ws,ref=0,join="",hb,retry,closed=false,ready=false;
 const name="realtime:tks-hd-"+topic;
 function send(event,payload,channel=name){
  if(ws?.readyState!==1)return;
  const id=String(++ref);if(event==="phx_join")join=id;
  ws.send(JSON.stringify({topic:channel,event,payload,ref:id,join_ref:channel===name?join:null}));
 }
 function start(){
  if(closed)return;
  onStatus?.("Connecting…");
  ws=new WebSocket(SB_URL.replace("https://","wss://")+"/realtime/v1/websocket?apikey="+encodeURIComponent(SB_KEY)+"&vsn=1.0.0");
  ws.onopen=()=>{
   send("phx_join",{config:{broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[],private:false}});
   hb=setInterval(()=>send("heartbeat",{},"phoenix"),25000);
  };
  ws.onmessage=ev=>{
   let msg;try{msg=JSON.parse(ev.data);}catch{return;}
   if(msg.topic!==name)return;
   if(msg.event==="phx_reply"&&msg.ref===join){
    ready=msg.payload?.status==="ok";onStatus?.(ready?"Connected":"Connection rejected");
    if(ready)onReady?.();else ws.close();
   }
   if(msg.event==="broadcast")onMessage?.(msg.payload?.event,msg.payload?.payload);
   if(msg.event==="phx_close"||msg.event==="phx_error")ws.close();
  };
  ws.onclose=()=>{clearInterval(hb);ready=false;onStatus?.("Reconnecting…");if(!closed)retry=setTimeout(start,2000);};
  ws.onerror=()=>{};
 }
 start();
 return {send:(event,payload)=>{if(ready)send("broadcast",{type:"broadcast",event,payload});},close:()=>{closed=true;clearTimeout(retry);clearInterval(hb);if(ws)ws.close();},ready:()=>ready};
}
const path=location.pathname.replace(/[^/]*$/,"");
const assetBase=new URL(path,location.origin);
const asset=raw=>{
 try{const u=new URL(raw,assetBase);if(u.origin===location.origin&&u.pathname.startsWith(path+"logos/"))return u.href;
 if(u.origin===location.origin&&u.pathname===path+"logo.png")return u.href;
 if(u.protocol==="https:"&&u.hostname==="a.espncdn.com"&&u.pathname.startsWith("/i/teamlogos/nfl/"))return u.href;}catch{}
 return "";
};
const txt=(n,s)=>n?.querySelector(s)?.textContent?.trim().slice(0,200)||"";
const images=n=>[...n.querySelectorAll("img")].map(i=>({src:asset(i.getAttribute("src")),alt:String(i.alt||"").slice(0,100)})).filter(i=>i.src).slice(0,4);
function snapshot(){
 const id=typeof currentTab==="undefined"?"":currentTab;
 const page=document.getElementById("boardsPage"),host=document.getElementById("boards");
 if(!["teams","pairs","divisions","sweet16","giveaway"].includes(id)||!host||!page||getComputedStyle(page).display==="none")return null;
 const titles={teams:"NFL TEAMS",pairs:"PICK YOUR PAIRS",divisions:"NFL DIVISIONS",sweet16:"SWEET 16",giveaway:"GIVEAWAY"};
 const data={board:id,title:titles[id],motion:document.body.dataset.motion||"dynamic",cards:[],ticker:[]};
 if(id==="giveaway"){
  const w=host.querySelector(".wheelwrap");if(!w?.hdState)return null;
  const people=giveawayEntries();data.count=people.reduce((n,p)=>n+p.count,0)+" ENTRIES • "+people.length+" PEOPLE";
  data.wheel=w.hdState();data.people=people.slice(0,8).map(p=>({name:p.name,count:p.count}));
  data.ticker=people.slice(0,40).map(p=>({name:p.name,label:p.count+" entries",images:[]}));
  return data;
 }
 if(id==="sweet16"){
  const reveal=document.querySelector(".s16-matrix-reveal");
  const matches=document.body.classList.contains("stream-matchups-open")?host.querySelector(".s16-pairs"):null;
  data.count=txt(host,".s16-count")+" • "+txt(host,".s16-phase");
  if(reveal){
   data.title="SWEET 16 • LIVE DRAW";data.count=txt(reveal,".s16-reveal-meter");data.layout="matchups";
   data.cards=[...reveal.querySelectorAll(".s16-reveal-card")].map(t=>({name:txt(t,".s16-reveal-user"),label:txt(t,".s16-reveal-slot.bonus small"),images:images(t),state:t.classList.contains("revealed")?"bonus":t.classList.contains("rolling")?"rolling":"reserved"}));
  }else if(matches){
   data.layout="matchups";data.title="SWEET 16 • MATCHUPS";
   data.cards=[...matches.querySelectorAll(".s16-pair")].map(t=>({name:txt(t,"strong"),images:images(t),state:"bonus"}));
  }else {
   const grid=host.querySelector(".s16-grid");if(!grid||[...grid.querySelectorAll(".s16-reserved")].some(n=>n.textContent.trim()==="Loading…"))return null;
   data.cards=[...grid.querySelectorAll(".s16-tile")].map(t=>({name:txt(t,".s16-owner"),label:t.classList.contains("reserved")?"BONUS POOL":"OPEN",images:images(t),state:t.classList.contains("s16-suppy")?"gold":t.classList.contains("paid")?"taken":t.classList.contains("bonus")?"bonus":t.classList.contains("reserved")?"reserved":"open"}));
  }
 }else {
  const grid=host.querySelector('.board[data-board="'+id+'"]');if(!grid)return null;
  data.cards=[...grid.querySelectorAll(".tile[data-target]")].map(t=>({name:t.classList.contains("taken")?txt(t,".buyname"):"",label:"OPEN",target:t.dataset.target,images:images(t.querySelector(".eb")||t),state:t.classList.contains("suppybox")?"gold":t.classList.contains("taken")?"taken":"open"}));
  const taken=data.cards.filter(c=>c.state!=="open").length;data.count=(data.cards.length-taken)+" OPEN • "+taken+" TAKEN";
 }
 data.ticker=data.cards.filter(c=>c.name).map(c=>({name:c.name,label:c.target||c.images[0]?.alt||"",images:c.images.slice(0,1)}));
 return data;
}
async function controller(){
 const controls=document.querySelector(".broadcast-controls");if(!controls)return;
 const button=document.createElement("button");button.type="button";button.textContent="HD Broadcast Link (Full Screen 60)";button.title="Copy the mobile 60 FPS broadcast link";controls.append(button);
 let cfg,signer,connection,timer,sending=false,last="",lastSend=0,latest=null,status="Not connected",viewerInfo=null;
 function showViewerInfo(){const el=document.querySelector(".hd-link-viewer-info");if(!el)return;if(!viewerInfo||Date.now()-viewerInfo.seen>25000){el.textContent="Waiting for the new Link source to report its actual resolution…";return;}const v=viewerInfo,correct=v.width===1080&&v.height===1920;el.textContent="Latest viewer: "+v.width+" × "+v.height+" • "+(v.revision===HD_REVISION?"Premium Glass revision loaded":"Older revision")+" • "+(correct?"Correct native source resolution":"Not 1080 × 1920 (a browser preview reports its own window size).");}
 function acceptViewerInfo(value){if(!value||!Number.isInteger(value.width)||!Number.isInteger(value.height)||value.width<1||value.height<1||value.width>16384||value.height>16384||typeof value.revision!=="string"||value.revision.length>64)return;viewerInfo={width:value.width,height:value.height,revision:value.revision,seen:Date.now()};showViewerInfo();}
 const storage="tks-hd-link-v1",active="tks-hd-active-v1";
 async function getConfig(){
  try{const saved=JSON.parse(localStorage.getItem(storage));if(saved&&safeTopic(saved.topic)&&saved.privateKey&&saved.publicKey){cfg=saved;signer=await crypto.subtle.importKey("jwk",cfg.privateKey,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);return;}}catch{}
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  cfg={topic:crypto.randomUUID(),privateKey:await crypto.subtle.exportKey("jwk",pair.privateKey),publicKey:await crypto.subtle.exportKey("jwk",pair.publicKey)};
  signer=pair.privateKey;localStorage.setItem(storage,JSON.stringify(cfg));
 }
 async function publish(force=false){
  if(sending||!connection?.ready())return;
  const data=snapshot();if(data)latest=data;if(!latest)return;
  const content=JSON.stringify(latest);if(!force&&last===content&&Date.now()-lastSend<3500)return;
  sending=true;try{
   const body=JSON.stringify({time:Date.now(),data:latest});
   if(body.length>100000)return;
   const sig=b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signer,enc.encode(body)));
   connection.send("frame",{body,sig});last=content;lastSend=Date.now();
  }finally{sending=false;}
 }
 async function begin(){
  if(connection)return;
  await getConfig();
  connection=connect(cfg.topic,(event,payload)=>{if(event==="hello"){acceptViewerInfo(payload);publish(true);}else if(event==="viewport")acceptViewerInfo(payload);},()=>publish(true),s=>{status=s;button.dataset.status=s;button.title="HD broadcast: "+s;});
  // Board data is event-like; do not send 60 identical snapshots per second.
  // Sample the fast Sweet 16 reveal more closely without raising idle load.
  let lastPoll=0;
  timer=setInterval(()=>{const now=performance.now();const drawing=!!document.querySelector(".s16-matrix-reveal .rolling");if(drawing||now-lastPoll>=240){lastPoll=now;publish();}},80);sessionStorage.setItem(active,"1");button.classList.add("hd-link-active");
 }
 button.onclick=async()=>{
  button.disabled=true;
  try{
   await begin();
   const url=new URL("broadcast-view.html",assetBase);url.searchParams.set("v",HD_REVISION);url.searchParams.set("layout","portrait");url.hash=new URLSearchParams({channel:cfg.topic,key:b64(enc.encode(JSON.stringify(cfg.publicKey)))}).toString();
   const dialog=document.createElement("dialog");dialog.className="hd-link-dialog";const h=document.createElement("h2");h.textContent="HD Broadcast Link — Premium Glass 60 FPS";
   const p=document.createElement("p");p.textContent="Replace the URL in your existing LIVE Studio Link source with this new Premium Glass link. Keep custom resolution 1080 × 1920 and 60 FPS. Move the Link source downward until its bottom edge meets the scene bottom; keep its scale unchanged. Keep this control window open.";
   const field=document.createElement("input");field.readOnly=true;field.value=url.href;field.setAttribute("aria-label","HD Broadcast Link");
   const tip=document.createElement("p");tip.textContent="The board keeps its 30% height; the chat background now fills the bottom 30% of the Link source. Align the bottom edge with the bottom of your portrait scene. Keep this private link in LIVE Studio only. Connection: "+status;
   const diagnostic=document.createElement("p");diagnostic.className="hd-link-viewer-info";
   const actions=document.createElement("div");actions.className="hd-link-actions";
   const copy=document.createElement("button");copy.textContent="Copy link";copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);copy.textContent="Copied!";}catch{field.focus();field.select();copy.textContent="Press Ctrl+C";}};
   const preview=document.createElement("a");preview.href=url.href;preview.target="_blank";preview.rel="noopener";preview.textContent="Open preview";
   const close=document.createElement("button");close.textContent="Done";close.onclick=()=>dialog.close();
   const stop=document.createElement("button");stop.textContent="Stop sharing";stop.onclick=()=>{clearInterval(timer);connection?.close();connection=null;sessionStorage.removeItem(active);button.classList.remove("hd-link-active");dialog.close();};
   actions.append(copy,preview,close,stop);dialog.append(h,p,field,tip,diagnostic,actions);document.body.append(dialog);showViewerInfo();dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();field.select();
  }catch(e){alert("HD link could not start: "+e.message);}finally{button.disabled=false;}
 };
 if(sessionStorage.getItem(active)==="1")begin().catch(()=>{});
}
async function viewer(){
 const root=document.getElementById("hd-display"),wait=document.getElementById("hd-wait");
 const previewMode=new URLSearchParams(location.search).get("preview");
 if(!location.hash&&["lighting","claim"].includes(previewMode)&&typeof DIVISIONS!=="undefined"){
  // Read-only visual sample, never joins a shop/channel or writes any data.
  const cards=DIVISIONS.flatMap(d=>d.teams).map((t,n)=>{
   const name=t.city+" "+t.name,slug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
   return {state:n===5||n===14?"taken":"open",name:n===5||n===14?"EXAMPLE":"",target:name,images:[{src:t.abbr==="TEN"?"https://a.espncdn.com/i/teamlogos/nfl/500/ten.png":"logos/"+slug+".png",alt:name}]};
  });
  wait.hidden=true;root.hidden=false;
  const frame={board:previewMode==="claim"?"sweet16":"teams",title:previewMode==="claim"?"SWEET 16 · PREVIEW":"NFL TEAMS · PREVIEW",count:previewMode==="claim"?"2 / 16 paid • 14 spots left":"30 OPEN • 2 TAKEN",motion:"dynamic",cards,ticker:[]};
  renderFrame(frame);
  if(previewMode==="claim"){
   const demo=()=>{renderFrame(frame);setTimeout(()=>{
    const next=cards.map((c,n)=>n===0||n===1?{...c,state:"taken",name:"@TKS_FAMILY"}:c);
    renderFrame({...frame,count:"4 / 16 paid • 12 spots left",cards:next});
   },650);};
   setTimeout(demo,500);setInterval(demo,8200);
  }
  return;
 }
 const params=new URLSearchParams(location.hash.slice(1)),topic=params.get("channel"),key=params.get("key");
 if(!topic||!safeTopic(topic)||!key){wait.textContent="Open TKS Breakz and click HD Broadcast Link to create your display link.";return;}
 let verifier;try{verifier=await crypto.subtle.importKey("jwk",JSON.parse(dec.decode(un64(key))),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);}catch{wait.textContent="Invalid broadcast link.";return;}
 let lastTime=0,lastReceived=0,connection,lastPayload="";
 const viewportInfo=()=>({width:Math.round(innerWidth),height:Math.round(innerHeight),revision:HD_REVISION});
 connection=connect(topic,async(event,payload)=>{
  if(event!=="frame"||typeof payload?.body!=="string"||payload.body.length>110000||typeof payload.sig!=="string")return;
  try{
   if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},verifier,un64(payload.sig),enc.encode(payload.body)))return;
   const p=JSON.parse(payload.body);if(!Number.isFinite(p.time)||p.time<lastTime||Math.abs(Date.now()-p.time)>60000)return;
   const quiet=!lastReceived||Date.now()-lastReceived>12000;
   lastTime=p.time;lastReceived=Date.now();if(!wait.hidden)wait.hidden=true;if(root.hidden)root.hidden=false;
   const content=JSON.stringify(p.data);if(content!==lastPayload){lastPayload=content;renderFrame(p.data,quiet);}
  }catch(e){console.warn("HD frame could not render",e);}
 },()=>connection.send("hello",viewportInfo()),s=>{if(!lastReceived)wait.textContent=s==="Connected"?"Waiting for your TKS control window…":s;});
 setInterval(()=>{if(Date.now()-lastReceived>6000)connection.send("hello",viewportInfo());if(lastReceived&&Date.now()-lastReceived>12000){wait.hidden=false;wait.textContent="Reconnecting to TKS Breakz…";} },3000);
 setInterval(()=>connection.send("viewport",viewportInfo()),10000);
 window.addEventListener("resize",()=>connection.send("viewport",viewportInfo()));
}

const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
let lastCards="",lastTicker="",lastMode="",wheelView=null,frameHost,scoreTitle,scoreCount,tickerTrack;
let activeGrid=null,cardKeys=[],tickerAnimation=null,tickerGroup=null,tickerResize=null,tickerDistance=0,tickerDuration=0;
const setText=(el,value)=>{if(el.textContent!==value)el.textContent=value;};
function makeImg(i){const img=node("img");img.decoding="async";img.src=asset(i.src)||"logo.png";img.alt=i.alt||"";return img;}
function runTicker(){
 if(!tickerGroup||!tickerTrack.isConnected)return;
 const viewport=tickerTrack.parentElement,display=document.getElementById("hd-display");
 const width=viewport.clientWidth;if(!width)return;
 const original=tickerGroup.querySelectorAll("[data-original]");
 if(!original.length)return;
 // Repeat only when the content is shorter than the visible strip. Keep a single
 // mirrored copy for a seamless compositor transform, not eight full lists.
 tickerTrack.querySelector(".hd-ticker-copy")?.remove();
 tickerGroup.querySelectorAll("[data-repeat]").forEach(n=>n.remove());
 const originalWidth=tickerGroup.getBoundingClientRect().width;
 const repeats=Math.max(1,Math.ceil(width/Math.max(originalWidth,1)));
 for(let r=1;r<repeats;r++)for(const n of original){const clone=n.cloneNode(true);clone.removeAttribute("data-original");clone.dataset.repeat="1";tickerGroup.append(clone);}
 const copy=tickerGroup.cloneNode(true);copy.classList.add("hd-ticker-copy");copy.setAttribute("aria-hidden","true");tickerTrack.append(copy);
 const distance=tickerGroup.getBoundingClientRect().width;
 const duration=distance/Math.max(display.clientWidth*.073,1)*1000;
 // Preserve motion phase on resize or data changes, never animate layout.
 const oldTime=Number(tickerAnimation?.currentTime)||0;
 const oldProgress=tickerDuration?((oldTime%tickerDuration)/tickerDuration):0;
 tickerAnimation?.cancel();tickerDistance=distance;tickerDuration=duration;
 if(matchMedia("(prefers-reduced-motion: reduce)").matches){tickerTrack.style.transform="none";return;}
 tickerTrack.style.transform="";
 tickerAnimation=tickerTrack.animate([{transform:"translate3d("+(-distance)+"px,0,0)"},{transform:"translate3d(0,0,0)"}],{duration,iterations:Infinity,easing:"linear"});
 tickerAnimation.currentTime=oldProgress*duration;
}
function updateTicker(items,board){
 const sig=JSON.stringify([board,items]);if(sig===lastTicker)return;lastTicker=sig;
 const group=node("div","hd-ticker-group");
 for(const i of items){const item=node("span","hd-ticker-item");item.dataset.original="1";if(i.images?.length)item.append(makeImg(i.images[0]));item.append(node("span","",i.label));if(board!=="giveaway")item.append(node("span","hd-claimed-by","CLAIMED BY"));item.append(node("strong","",i.name));group.append(item);}
 if(!items.length){const item=node("span","hd-ticker-item","Awaiting the first claim");item.dataset.original="1";group.append(item);}
 tickerTrack.replaceChildren(group);tickerGroup=group;runTicker();
 if(!tickerResize&&typeof ResizeObserver==="function"){tickerResize=new ResizeObserver(()=>runTicker());tickerResize.observe(tickerTrack.parentElement);}
}
/* Broadcast-only accent colours, drawn from the team uniforms.
   Static CSS lighting leaves the logos' original shapes and colours intact. */
const hdTeamAccent={
 "Buffalo Bills":"66,133,214","Miami Dolphins":"32,196,191","New England Patriots":"116,165,220","New York Jets":"55,173,128",
 "Baltimore Ravens":"139,112,218","Cincinnati Bengals":"245,121,56","Cleveland Browns":"240,118,44","Pittsburgh Steelers":"244,194,79",
 "Houston Texans":"95,139,195","Indianapolis Colts":"66,141,229","Jacksonville Jaguars":"51,184,186","Tennessee Titans":"85,174,232",
 "Denver Broncos":"245,133,62","Kansas City Chiefs":"232,78,83","Las Vegas Raiders":"168,184,205","Los Angeles Chargers":"67,185,244",
 "Dallas Cowboys":"115,170,231","New York Giants":"76,132,222","Philadelphia Eagles":"52,173,166","Washington Commanders":"205,151,72",
 "Chicago Bears":"236,121,65","Detroit Lions":"65,165,235","Green Bay Packers":"217,183,74","Minnesota Vikings":"168,124,231",
 "Atlanta Falcons":"212,79,92","Carolina Panthers":"62,179,229","New Orleans Saints":"209,181,119","Tampa Bay Buccaneers":"226,86,72",
 "Arizona Cardinals":"207,72,99","Los Angeles Rams":"68,144,237","San Francisco 49ers":"223,167,92","Seattle Seahawks":"127,193,86"
};
function broadcastAccent(image){const name=String(image?.alt||"").trim().toLowerCase();const match=Object.entries(hdTeamAccent).find(([team])=>name===team.toLowerCase()||name===team.split(" ").slice(-1)[0].toLowerCase());return match?.[1]||"91,160,225";}
/* Stream division cards use the same team artwork as the NFL teams board.
   Keep the division badge in the controller and ticker; display all four
   teams separately in the mobile broadcast so they remain recognizable. */
function divisionTeamImages(target){
 if(typeof DIVISIONS==="undefined")return [];
 const d=DIVISIONS.find(d=>d.name.toLowerCase()===String(target||"").trim().toLowerCase());
 if(!d)return [];
 return d.teams.map(t=>{
  const name=t.city+" "+t.name,slug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
  return {src:t.abbr==="TEN"?"https://a.espncdn.com/i/teamlogos/nfl/500/ten.png":"logos/"+slug+".png",alt:name,abbr:t.abbr};
 });
}
function divisionCardView(c){
 const state=["open","taken","gold","bonus","reserved","rolling"].includes(c.state)?c.state:"open";
 const item=node("div","hd-card hd-division-card "+state),head=node("div","hd-division-head");
 const label=node("strong","hd-division-name",c.target||c.images?.[0]?.alt||"Division");
 head.append(label);
 if(state!=="open"){
  const owner=node("span","hd-division-owner",c.name||"Filled");
  if((c.name||"").length>18)owner.classList.add("long-name");
  head.append(owner);
 }
 const pics=node("div","hd-logos hd-division-logos");
 const teamImages=divisionTeamImages(c.target);
 for(const im of teamImages.length?teamImages:c.images||[]){
  const cell=node("div","hd-division-logo-cell"),img=makeImg(im);
  if(im.abbr)img.addEventListener("error",()=>{img.remove();cell.append(node("strong","hd-division-fallback",im.abbr));},{once:true});
  cell.append(img);pics.append(cell);
 }
 if(!pics.children.length)pics.append(node("strong","hd-fallback",c.target||"?"));
 item.append(head,pics);
 item.setAttribute("aria-label",(c.target||"Division")+(state==="open"?" — available":" — "+(c.name||"filled")));
 if(state==="open"){
  const a=teamImages.length?teamImages:c.images||[];
  item.style.setProperty("--hd-team-accent",broadcastAccent(a[0]));
  item.style.setProperty("--hd-team-accent2",broadcastAccent(a[1]||a[0]));
 }
 return item;
}
function cardView(c,division=false){
 if(division)return divisionCardView(c);
 const state=["open","taken","gold","bonus","reserved","rolling"].includes(c.state)?c.state:"open";
 const item=node("div","hd-card "+state),pics=node("div","hd-logos");for(const i of c.images||[])pics.append(makeImg(i));
 if(state==="open"){item.style.setProperty("--hd-team-accent",broadcastAccent(c.images?.[0]));item.style.setProperty("--hd-team-accent2",broadcastAccent(c.images?.[1]||c.images?.[0]));}
 if(!pics.children.length)pics.append(node("strong","hd-fallback",c.target||"?"));
 if(state==="rolling"&&pics.children.length===1)pics.append(node("strong","hd-fallback","?"));
 if(state==="open"){const light=node("span","hd-open-light");light.setAttribute("aria-hidden","true");item.append(light);}
 item.append(pics);
 if(state==="open"){
  item.setAttribute("aria-label",([...(c.images||[]).map(i=>i.alt).filter(Boolean)].join(" / ")||c.target||"Team")+" — available");
 }else{
  const name=c.name||({taken:"TAKEN",gold:"TAKEN",bonus:"BONUS",reserved:"BONUS POOL",rolling:"DRAWING…"}[state]||"");
  const footer=node("div","hd-user",name);
  if(name.length>12)footer.classList.add("long-name");
  if(name.length>22)footer.classList.add("very-long-name");
  item.append(footer);
  if(c.name&&c.label&&c.label!=="OPEN"&&["rolling","bonus","reserved"].includes(state))item.append(node("span","hd-tag",c.label));
 }
 return item;
}
function makeWheel(){
 const region=node("div","hd-giveaway"),left=node("div","hd-wheel-left"),holder=node("div","hd-wheel-holder"),canvas=node("canvas","hd-wheel-canvas");
 canvas.width=canvas.height=1120;const TAU=Math.PI*2,SIZE=560,R=SIZE/2,scale=canvas.width/SIZE,ctx=canvas.getContext("2d");
 const pointer=node("div","hd-pointer"),hub=node("div","hd-wheel-hub"),logo=node("img");logo.src="logo.png";logo.alt="TKS Breakz";const word=node("strong","","SPIN");hub.append(logo,word);holder.append(canvas,pointer,hub);
 const result=node("div","hd-wheel-result");left.append(holder,result);const people=node("div","hd-people");region.append(left,people);
   function ring(radius, width, colour){
    ctx.beginPath();ctx.arc(R,R,radius,0,TAU);ctx.lineWidth=width;ctx.strokeStyle=colour;ctx.stroke();
  }
  function drawArtwork(list, winner) {
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.clearRect(0,0,SIZE,SIZE);
    ctx.beginPath();ctx.arc(R,R,R-3,0,TAU);ctx.fillStyle="#081527";ctx.fill();
    if (list.length) {
      for(const seg of list) {
        ctx.beginPath();ctx.moveTo(R,R);ctx.arc(R,R,R-17,seg.start,seg.end);ctx.closePath();
        ctx.fillStyle=seg.colour;ctx.fill();
      }
      /* Depth and contrast, composed once inside the face. */
      const shade=ctx.createRadialGradient(R,R,55,R,R,R-17);
      shade.addColorStop(0,"rgba(1,8,20,.76)");shade.addColorStop(.38,"rgba(3,14,35,.26)");
      shade.addColorStop(.70,"rgba(0,5,20,.04)");shade.addColorStop(1,"rgba(1,9,24,.23)");
      ctx.beginPath();ctx.arc(R,R,R-17,0,TAU);ctx.fillStyle=shade;ctx.fill();

      for(const seg of list) {
        ctx.beginPath();
        ctx.moveTo(R+Math.cos(seg.start)*86,R+Math.sin(seg.start)*86);
        ctx.lineTo(R+Math.cos(seg.start)*(R-17),R+Math.sin(seg.start)*(R-17));
        ctx.lineWidth=.85;ctx.strokeStyle="rgba(3,12,28,.68)";ctx.stroke();
      }
      /* Tiny sectors remain visible, but do not get unreadable overlapping text.
         Wider sectors carry a radial username; the result card always names the winner. */
      for(const seg of list) {
        const share=seg.end-seg.start, mid=(seg.start+seg.end)/2;
        const outer=R-31;
        const size=Math.min(16,Math.floor(share*outer*.76));
        if(size<8) continue;
        const inner=Math.max(111, Math.min(outer-22, size/(share*.80)));
        const room=outer-inner;
        ctx.save();ctx.translate(R,R);ctx.rotate(mid);
        const left=Math.cos(mid)<0;
        ctx.font="700 "+size+"px system-ui,sans-serif";
        ctx.textAlign=left?"left":"right";ctx.textBaseline="middle";
        let label=seg.name;
        if(ctx.measureText(label).width>room){
          while(label.length>1&&ctx.measureText(label+"…").width>room)label=label.slice(0,-1);
          label+="…";
        }
        if(left)ctx.rotate(Math.PI);
        const x=left?-outer:outer;
        ctx.fillStyle="#010811cc";ctx.fillText(label,x+1,1);
        ctx.fillStyle="#f2f7ff";ctx.fillText(label,x,0);
        ctx.restore();
      }
      if(winner) {
        ctx.beginPath();ctx.arc(R,R,R-19,winner.start,winner.end);
        ctx.strokeStyle="#ffe2a1";ctx.lineWidth=6;ctx.stroke();
      }
    } else {
      ctx.font="700 15px system-ui,sans-serif";ctx.fillStyle="#a9bddc";
      ctx.textAlign="center";ctx.fillText("NO ENTRIES YET",R,R+125);
    }
    ring(R-17,2,"#a1d8ffad");
    ring(R-25,1,"#d4e8ff32");
    ring(105,1,"#a8d8ff40");
    ring(97,2,"#d6b568aa");
    /* Fine indexes on the outer edge preserve the crisp broadcast style. */
    for(let i=0;i<72;i++){
      const a=i*TAU/72, inner=R-(i%6===0?13:10), outer=R-6;
      ctx.beginPath();ctx.moveTo(R+Math.cos(a)*inner,R+Math.sin(a)*inner);
      ctx.lineTo(R+Math.cos(a)*outer,R+Math.sin(a)*outer);
      ctx.lineWidth=i%6===0?2:1;ctx.strokeStyle=i%6===0?"#f5d899":"#7bafd483";ctx.stroke();
    }
  }

 let art="",spinKey="",animation=null,peopleKey="",lastAngle=null;
 function update(w,list){
  if(!w)return;
  const s=JSON.stringify([w.artwork,w.winner]);if(s!==art){art=s;drawArtwork(w.artwork||[],w.winner||null);}
  const spin=w.spin,key=spin?String(spin.started):"";
  if(spin&&key!==spinKey){
   if(animation){animation.cancel();animation=null;}
   const elapsed=Math.max(0,Date.now()-spin.started);
   if(elapsed<spin.duration){
    animation=canvas.animate([{transform:"translate3d(0,0,0) rotate("+spin.from+"rad)"},{transform:"translate3d(0,0,0) rotate("+spin.to+"rad)"}],{duration:spin.duration,easing:"cubic-bezier(.18,.03,.17,1)",fill:"forwards"});
    animation.currentTime=elapsed;
   }else canvas.style.transform="translate3d(0,0,0) rotate("+spin.to+"rad)";
  }else if(!spin&&(lastAngle!==w.angle||spinKey)){
   canvas.style.transform="translate3d(0,0,0) rotate("+w.angle+"rad)";if(animation){animation.cancel();animation=null;}lastAngle=w.angle;
  }
  spinKey=key;setText(word,spin?"SPINNING":"SPIN");setText(result,w.result||"Ready to draw");if(result.classList.contains("won")!==!!w.won)result.classList.toggle("won",!!w.won);
  const k=JSON.stringify(list);if(k!==peopleKey){peopleKey=k;people.replaceChildren(node("h2","","GIVEAWAY ENTRIES"));for(const p of list||[]){const line=node("div","hd-person");line.append(node("strong","",p.name),node("b","",String(p.count)));people.append(line);}}
 }
 return {region,update,dispose:()=>{animation?.cancel();}};
}
/* Celebrate only a genuine open-to-claimed Sweet 16 transition.
   Initial snapshots, renames, redraws, and bonus/randomization frames stay quiet. */
function sweet16ClaimTransition(mode,previous,current,motion){
 if(mode!=="sweet16:"||motion==="still"||!previous||!current||previous.state!=="open"||!["taken","gold"].includes(current.state)||!current.name)return false;
 const identity=c=>c.images?.[0]?.alt||c.images?.[0]?.src||"";
 return !!identity(previous)&&identity(previous)===identity(current);
}
function celebrateSweet16Claim(card){
 if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 card.classList.add("hd-claiming");
 const flare=node("span","hd-claim-flare");flare.setAttribute("aria-hidden","true");card.append(flare);
 const finish=()=>{card.classList.remove("hd-claiming");flare.remove();};
 setTimeout(finish,1300);
}
/* Board-space claim celebration. Genuine claims only; group rapid claims
   from the same customer and queue different customers without blocking data. */
const CLAIM_POP_MS=2600,CLAIM_BATCH_MS=350,CLAIM_TILE_MS=1350;
let claimCollectTimer=0,claimPlayTimer=0,claimPending=new Map(),claimQueue=[],claimStage=null;
const claimDeferred=new Map();
function revealClaimTile(reveal,animate=false){
 if(claimDeferred.get(reveal.index)!==reveal)return false;
 claimDeferred.delete(reveal.index);
 if(activeGrid!==reveal.grid||cardKeys[reveal.index]!==reveal.key||!activeGrid.children[reveal.index])return false;
 activeGrid.children[reveal.index].replaceWith(reveal.tile);
 if(animate&&reveal.local)celebrateSweet16Claim(reveal.tile);
 return animate&&reveal.local;
}
function claimIdentity(c){
 return String(c?.target||c?.images?.map(i=>i.alt||i.src||"").join("|")||"").trim().toLowerCase();
}
function boardClaimTransition(mode,previous,current){
 if(!["teams:","sweet16:","pairs:","divisions:"].includes(mode)||previous?.state!=="open"||!["taken","gold"].includes(current?.state)||!String(current?.name||"").trim())return false;
 const id=claimIdentity(previous);return !!id&&id===claimIdentity(current);
}
function clearClaimPops(){
 clearTimeout(claimCollectTimer);clearTimeout(claimPlayTimer);claimCollectTimer=claimPlayTimer=0;
 claimPending.clear();claimQueue.length=0;claimStage?.remove();claimStage=null;
 frameHost?.classList.remove("hd-claim-focus");
 for(const reveal of claimDeferred.values())revealClaimTile(reveal);
}
function mergeClaimGroup(target,source){
 target.spots+=source.spots;target.reveals.push(...source.reveals);
 for(const [key,logo] of source.logos)if(!target.logos.has(key))target.logos.set(key,logo);
}
function captureClaim(mode,card,reveal){
 const name=String(card.name||"").trim(),key=name.replace(/^@/,"").toLowerCase();
 if(!key)return false;
 const found=mode==="divisions:"?divisionTeamImages(card.target):[];
 const images=found.length?found:(card.images||[]);
 const group={key,name,spots:1,logos:new Map(),reveals:[reveal]};
 for(const image of images){
  const ident=String(image.alt||image.src||"").trim().toLowerCase();
  if(ident&&!group.logos.has(ident))group.logos.set(ident,image);
 }
 if(!group.logos.size)group.logos.set(claimIdentity(card),{alt:card.target||"Team",src:""});
 const pending=claimPending.get(key);
 if(pending)mergeClaimGroup(pending,group);else claimPending.set(key,group);
 if(!claimCollectTimer)claimCollectTimer=setTimeout(flushClaimPops,CLAIM_BATCH_MS);
 return true;
}
function flushClaimPops(){
 claimCollectTimer=0;
 for(const group of claimPending.values()){
  const queued=claimQueue.find(c=>c.key===group.key);
  if(queued)mergeClaimGroup(queued,group);else claimQueue.push(group);
 }
 claimPending.clear();showNextClaimPop();
}
function showNextClaimPop(){
 if(claimStage||claimPlayTimer||!claimQueue.length||!frameHost?.isConnected)return;
 const group=claimQueue.shift(),logos=[...group.logos.values()];
 // If all of this group's cards were reset or edited while queued, discard it.
 if(!group.reveals.some(r=>claimDeferred.get(r.index)===r)){showNextClaimPop();return;}
 const stage=node("div","hd-claim-pop-stage"),panel=node("div","hd-claim-pop-panel");
 stage.setAttribute("role","status");stage.setAttribute("aria-label",group.name+" claimed "+(logos.length===1?"a team":logos.length+" teams"));
 const top=node("div","hd-claim-pop-label",logos.length===1?"TEAM CLAIMED":"TEAMS CLAIMED");
 const art=node("div","hd-claim-pop-art");const cols=Math.min(logos.length,8);
 art.style.setProperty("--claim-cols",String(cols));art.style.setProperty("--claim-rows",String(Math.max(1,Math.ceil(logos.length/cols))));
 if(logos.length>8)art.classList.add("many-logos");
 for(const image of logos){
  const item=node("div","hd-claim-pop-logo");
  if(image.src){const pic=makeImg(image);pic.addEventListener("error",()=>{pic.remove();item.append(node("span","hd-claim-pop-fallback",image.alt||"Team"));},{once:true});item.append(pic);}
  else item.append(node("span","hd-claim-pop-fallback",image.alt||"Team"));
  art.append(item);
 }
 const owner=node("strong","hd-claim-pop-user",group.name);
 if(group.name.length>22)owner.classList.add("long-name");if(group.name.length>36)owner.classList.add("very-long-name");
 panel.append(top,art,owner);stage.append(panel);frameHost.append(stage);claimStage=stage;
 frameHost.classList.add("hd-claim-focus");
 claimPlayTimer=setTimeout(()=>{
  stage.remove();if(claimStage===stage)claimStage=null;
  frameHost.classList.remove("hd-claim-focus");
  let local=false;
  for(const reveal of group.reveals)if(revealClaimTile(reveal,true))local=true;
  // Give the team square its own full reveal before dimming the board again.
  claimPlayTimer=setTimeout(()=>{claimPlayTimer=0;showNextClaimPop();},local?CLAIM_TILE_MS:150);
 },CLAIM_POP_MS);
}
function renderFrame(data,quiet=false){
 if(!data||!["teams","pairs","divisions","sweet16","giveaway"].includes(data.board))return;
 if(!frameHost){frameHost=document.getElementById("hd-main");scoreTitle=document.getElementById("hd-title");scoreCount=document.getElementById("hd-count");tickerTrack=document.getElementById("hd-track");}
 const display=document.getElementById("hd-display");
 if(display.dataset.board!==data.board)display.dataset.board=data.board;
 if(display.dataset.layout!==(data.layout||""))display.dataset.layout=data.layout||"";
 setText(scoreTitle,data.title||"");
 const count=data.count||"",scoreKey=data.board+":"+(data.layout||"")+":"+count;
 if(scoreCount.dataset.rendered!==scoreKey){
  scoreCount.dataset.rendered=scoreKey;
  const countParts=/^(\d+)\s+OPEN\s*•\s*(\d+)\s+TAKEN$/i.exec(count);
  const paidParts=data.board==="sweet16"&&/^(\d+)\s*\/\s*16\s+paid\s*•\s*(.*)$/i.exec(count);
  scoreCount.classList.remove("hd-summary","hd-s16-summary");
  if(paidParts&&document.body.classList.contains("portrait-mode")){
   const paid=Number(paidParts[1]);
   scoreCount.classList.add("hd-s16-summary");
   scoreCount.replaceChildren(node("span","hd-s16-paid",paid+" / 16 filled"),node("span","hd-s16-phase",paidParts[2].replace(/\bpaid\s+spots?\b/gi,m=>m.replace(/^paid\s+/i,"")).replace(/\bpaid\b/gi,"filled")));
   scoreCount.parentElement.style.setProperty("--hd-progress",Math.min(100,Math.max(0,paid/16*100))+"%");
  }else if(countParts&&document.body.classList.contains("portrait-mode")){
   const available=Number(countParts[1]),sold=Number(countParts[2]),total=available+sold;
   scoreCount.classList.add("hd-summary");
   scoreCount.replaceChildren(...[["available",available,"Available"],["sold",sold,"Filled"],["total",total,"Total"]].map(([cls,n,label])=>{const span=node("span",cls);span.append(node("b","",String(n)),document.createTextNode(label));return span;}));
   scoreCount.parentElement.style.setProperty("--hd-progress",(total?sold/total*100:0)+"%");
  }else{
   scoreCount.classList.remove("hd-summary");setText(scoreCount,count.replace(/\bOPEN\b/gi,"LEFT").replace(/\bpaid\s+spots?\b/gi,m=>m.replace(/^paid\s+/i,"")).replace(/\bpaid\b/gi,"filled"));scoreCount.parentElement.style.setProperty("--hd-progress","0%");
  }
 }
 const mode=data.board+":"+(data.layout||"");
 if(mode!==lastMode||quiet)clearClaimPops();
 if(data.board==="giveaway"){
  if(!wheelView||lastMode!==mode){wheelView?.dispose();wheelView=makeWheel();activeGrid=null;cardKeys=[];frameHost.replaceChildren(wheelView.region);}
  wheelView.update(data.wheel,data.people);
 }else{
  const signature=JSON.stringify([mode,data.cards]);
  if(signature!==lastCards||mode!==lastMode){
   const isTeam=data.board==="teams"||(data.board==="sweet16"&&data.layout!=="matchups");
   const columns=isTeam&&document.body.classList.contains("portrait-mode")?8:data.board==="divisions"?2:4;
   const cards=data.cards.slice(0,32);
   if(!activeGrid||mode!==lastMode||activeGrid.children.length!==cards.length){
    clearClaimPops();wheelView?.dispose();wheelView=null;
    activeGrid=node("div","hd-grid "+(isTeam?"team-grid":data.board==="divisions"?"division-grid":"pair-grid"));
    activeGrid.style.gridTemplateColumns="repeat("+columns+",minmax(0,1fr))";activeGrid.style.gridTemplateRows="repeat("+Math.max(1,Math.ceil(cards.length/columns))+",minmax(0,1fr))";
    cardKeys=cards.map(c=>JSON.stringify(c));for(const c of cards)activeGrid.append(cardView(c,data.board==="divisions"));
    frameHost.replaceChildren(activeGrid);
   }else{
    if(cards.every(c=>c.state==="open"))clearClaimPops();
    for(let n=0;n<cards.length;n++){
     const key=JSON.stringify(cards[n]);if(key===cardKeys[n])continue;
     const previous=cardKeys[n]?JSON.parse(cardKeys[n]):null;
     const next=cardView(cards[n],data.board==="divisions");
     const claimed=sweet16ClaimTransition(mode,previous,cards[n],data.motion);
     // Keep the old square visible during collection and the main reveal.
     // The authoritative card key still updates immediately.
     claimDeferred.delete(n);cardKeys[n]=key;
     if(!quiet&&boardClaimTransition(mode,previous,cards[n])){
      const reveal={index:n,key,tile:next,grid:activeGrid,local:claimed};
      claimDeferred.set(n,reveal);
      if(captureClaim(mode,cards[n],reveal))continue;
      claimDeferred.delete(n);
     }
     activeGrid.children[n].replaceWith(next);
    }
   }
   lastCards=signature;
  }
 }
 lastMode=mode;
 // Sync only the chat background motion; the board stays still and readable.
 const motion=["subtle","dynamic","vivid","still"].includes(data.motion)?data.motion:"subtle";
 if(document.body.dataset.motion!==motion)document.body.dataset.motion=motion;
 updateTicker(data.ticker||[],data.board);
}
if(document.getElementById("hd-display"))viewer();else controller();
})();