/* TKS top overlay, independent read-only signed display. */
(function(){
"use strict";
const enc=new TextEncoder(),dec=new TextDecoder();
const REVISION="top-pulls-slim-v14";
const RECENT_WINS_LIMIT=5;
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const un64=str=>Uint8Array.from(atob(str.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-str.length%4)%4)),c=>c.charCodeAt(0));
const safeTopic=t=>/^[a-f0-9-]{36}$/.test(t);
function connect(topic,onMessage,onReady,onStatus){
 let ws,ref=0,join="",hb,retry,closed=false,ready=false;
 const name="realtime:tks-top-"+topic;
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

const node=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;};
const clean=(s,n)=>String(s??"").trim().replace(/\s+/g," ").slice(0,n);
const storage="tks-top-link-v1",active="tks-top-active-v1";
async function controller(){
 const controls=document.querySelector(".broadcast-controls");if(!controls)return;
 const button=node("button","","Top Overlay Link");button.type="button";button.title="Centered logo and rolling Recent Pulls • portrait 60 FPS";controls.append(button);
 let cfg,signer,connection,watch,poll,heartbeat,latest=null,reading=false,sending=false,last="",lastSend=0,viewer=null,status="Not connected",dataStatus="Loading recent winners",starting=null,generation=0,readQueued=false;
 function info(){
  const d=document.querySelector(".top-overlay-status");if(!d)return;
  const v=viewer&&Date.now()-viewer.seen<25000?viewer:null;
  d.textContent=status+" • "+dataStatus+(v?" • Viewer "+v.width+" × "+v.height+(v.width===1080&&v.height===1920?" (native)":" (preview)"):" • Waiting for viewer");
 }
 async function getConfig(){
  try{const saved=JSON.parse(localStorage.getItem(storage));if(saved&&safeTopic(saved.topic)&&saved.privateKey&&saved.publicKey){signer=await crypto.subtle.importKey("jwk",saved.privateKey,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);cfg=saved;return;}}catch{}
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
  cfg={topic:crypto.randomUUID(),privateKey:await crypto.subtle.exportKey("jwk",pair.privateKey),publicKey:await crypto.subtle.exportKey("jwk",pair.publicKey)};
  signer=pair.privateKey;localStorage.setItem(storage,JSON.stringify(cfg));
 }
 async function publish(force=false){
  if(sending||!connection?.ready()||latest===null)return;
  const content=JSON.stringify(latest);if(!force&&last===content&&Date.now()-lastSend<4500)return;
  const current=connection;sending=true;
  try{const body=JSON.stringify({time:Date.now(),wins:latest}),sig=b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signer,enc.encode(body)));if(connection===current){current.send("wins",{body,sig});last=content;lastSend=Date.now();}}
  catch(e){console.warn("Top overlay publish",e);}finally{sending=false;}
 }
 async function refresh(){
  if(reading){readQueued=true;return;}reading=true;const token=generation;
  try{
   const q=new URL(SB_URL+"/rest/v1/wins");q.searchParams.set("select","username,item,team");q.searchParams.set("order","won_at.desc,id.desc");q.searchParams.set("limit",String(RECENT_WINS_LIMIT));q.searchParams.set("item","not.is.null");q.searchParams.append("item","neq.");
   const res=await fetch(q,{headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY},cache:"no-store"});
   if(!res.ok)throw Error("Winner lookup "+res.status);
   const rows=await res.json();if(!Array.isArray(rows))throw Error("Invalid response");
   if(token!==generation)return;
   latest=rows.slice(0,RECENT_WINS_LIMIT).map(w=>({user:clean(w.username,90).replace(/^@+/,""),item:clean(w.item,240),team:clean(w.team,200)})).filter(w=>w.item);
   dataStatus=latest.length+" recent pulls ready";publish();
  }catch(e){if(token===generation){dataStatus=latest===null?"Waiting for Winners data":"Using last saved wins • retrying";console.warn("Top overlay lookup",e);}}
  finally{reading=false;info();if(readQueued&&token===generation){readQueued=false;refresh();}}
 }
 function acceptViewer(v){if(v&&Number.isInteger(v.width)&&Number.isInteger(v.height)&&v.width>0&&v.height>0&&v.width<=16384&&v.height<=16384){viewer={width:v.width,height:v.height,seen:Date.now()};info();}}
 function begin(){
  if(connection)return Promise.resolve();if(starting)return starting;
  starting=(async()=>{await getConfig();generation++;
   connection=connect(cfg.topic,(event,value)=>{if(event==="hello"){acceptViewer(value);publish(true);}else if(event==="viewport")acceptViewer(value);},()=>publish(true),s=>{status=s;button.title="Top overlay: "+s;info();});
   watch=typeof sbWatchWins==="function"?sbWatchWins(refresh):null;
   poll=setInterval(refresh,12000);heartbeat=setInterval(()=>publish(),4500);
   refresh();sessionStorage.setItem(active,"1");button.classList.add("hd-link-active");
  })().finally(()=>{starting=null;});return starting;
 }
 function stop(){generation++;watch?.close();watch=null;clearInterval(poll);clearInterval(heartbeat);connection?.close();connection=null;latest=null;last="";lastSend=0;readQueued=false;status="Not connected";sessionStorage.removeItem(active);button.classList.remove("hd-link-active");}
 button.onclick=async()=>{
  button.disabled=true;
  try{await begin();const url=new URL("top-overlay.html",location.href);url.searchParams.set("v",REVISION);url.hash=new URLSearchParams({channel:cfg.topic,key:b64(enc.encode(JSON.stringify(cfg.publicKey)))}).toString();
   const dialog=node("dialog","hd-link-dialog");const h=node("h2","","Top Overlay — Logo & Recent Pulls");
   const p=node("p","","Add this as a separate LIVE Studio Link source at 1080 × 1920. Align it with the full portrait scene; only the top 8% is painted (154 pixels at 1080 × 1920). Extend your camera up into the space freed by the shorter banner.");
   const field=node("input");field.readOnly=true;field.value=url.href;field.setAttribute("aria-label","Top Overlay Link");
   const details=node("p","","The centered TKS logo stays visible while a continuous ticker scrolls the 5 newest prizes, showing the winner and saved team artwork. Keep this controller open. The overlay automatically follows the Winners page and omits tracking and shipping details.");
   const diagnostic=node("p","top-overlay-status");const actions=node("div","hd-link-actions");
   const copy=node("button","","Copy link");copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);copy.textContent="Copied!";}catch{field.focus();field.select();copy.textContent="Press Ctrl+C";}};
   const preview=node("a","","Open preview");preview.href=url.href;preview.target="_blank";preview.rel="noopener";
   const done=node("button","","Done");done.onclick=()=>dialog.close();
   const stopBtn=node("button","","Stop overlay");stopBtn.onclick=()=>{stop();dialog.close();};
   actions.append(copy,preview,done,stopBtn);dialog.append(h,p,field,details,diagnostic,actions);document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});dialog.showModal();field.select();info();
  }catch(e){alert("Top overlay could not start: "+e.message);}finally{button.disabled=false;}
 };
 if(sessionStorage.getItem(active)==="1")begin().catch(console.warn);
}
/* Resolve artwork only from the saved winner's team/spot, not from the item or player name. */
function pullTeams(target){
 if(typeof TEAMS==="undefined"||typeof DIVISIONS==="undefined")return [];
 const norm=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const raw=clean(target,200);if(!raw)return [];
 const whole=norm(raw),division=DIVISIONS.find(d=>norm(d.name)===whole);
 if(division)return division.teams.slice(0,4);
 const aliases={jags:"JAX",bucs:"TB",redskins:"WAS","washington redskins":"WAS","washington football team":"WAS"};
 const seen=new Set(),found=[];
 for(const part of raw.split(/\s*(?:[,\/+&|→–—;]|\s+and\s+|\s+vs\.?\s+)\s*/i)){
  const n=norm(part).replace(/^(?:sweet 16|paid team|bonus team|matched team|paid|bonus|team)\s+/,"");
  const t=TEAMS.find(t=>norm(t.city+" "+t.name)===n||norm(t.name)===n||norm(t.abbr)===n||aliases[n]===t.abbr);
  if(t&&!seen.has(t.abbr)){found.push(t);seen.add(t.abbr);}
 }
 return found.slice(0,4);
}
function pullArtwork(target){
 const teams=pullTeams(target),mark=node("div","pull-art"+(teams.length?" pull-art-"+teams.length:" pull-art-brand"));
 if(!teams.length){const img=node("img","pull-mark");img.src="logo.png";img.alt="TKS Breakz";mark.append(img);return mark;}
 for(const t of teams){
  const name=t.city+" "+t.name,slug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
  const img=node("img","pull-team-logo");img.alt=name;img.decoding="async";img.src=t.abbr==="TEN"?"https://a.espncdn.com/i/teamlogos/nfl/500/ten.png":"logos/"+slug+".png";
  img.addEventListener("error",()=>{if(img.dataset.fallback)return;img.dataset.fallback="1";img.src="logo.png";img.alt="TKS Breakz";},{once:true});
  mark.append(img);
 }
 return mark;
}
function tickerRenderer(){
 const track=document.querySelector("#top-ticker-track"),viewport=track.parentElement;
 let group=null,animation=null,duration=0,signature=null,pendingFrame=0,hasWins=false;
 function entry(w){
  const item=node("div","top-ticker-entry"+(w?"":" top-ticker-heading"));item.dataset.original="1";
  item.append(pullArtwork(w?.team||""));
  if(w){
   item.append(node("span","top-ticker-prize",w.item));
   if(w.user)item.append(node("span","top-ticker-user","@"+w.user.replace(/^@+/,"")));
  }else item.append(node("span","top-ticker-label","RECENT PULLS"));
  return item;
 }
 function run(){
  pendingFrame=0;
  if(!hasWins||!group||!viewport.clientWidth)return;
  const oldTime=Number(animation?.currentTime)||0,phase=duration?((oldTime%duration)/duration):0;
  animation?.cancel();animation=null;
  track.querySelector(".top-ticker-copy")?.remove();
  group.querySelectorAll("[data-repeat]").forEach(n=>n.remove());
  const originals=Array.from(group.querySelectorAll("[data-original]"));
  const baseWidth=group.getBoundingClientRect().width;if(!baseWidth||!originals.length)return;
  const repeats=Math.max(1,Math.ceil(viewport.clientWidth/baseWidth));
  for(let k=1;k<repeats;k++)for(const n of originals){const clone=n.cloneNode(true);clone.removeAttribute("data-original");clone.dataset.repeat="1";group.append(clone);}
  const copy=group.cloneNode(true);copy.classList.add("top-ticker-copy");copy.setAttribute("aria-hidden","true");track.append(copy);
  const distance=group.getBoundingClientRect().width;
  duration=distance/Math.max(viewport.clientWidth*.085,1)*1000;
  animation=track.animate([{transform:"translate3d("+(-distance)+"px,0,0)"},{transform:"translate3d(0,0,0)"}],{duration,iterations:Infinity,easing:"linear"});
  animation.currentTime=phase*duration;
 }
 function schedule(){if(!pendingFrame)pendingFrame=requestAnimationFrame(run);}
 function render(wins){
  const s=JSON.stringify(wins);if(s===signature)return;signature=s;
  animation?.cancel();animation=null;duration=0;
  hasWins=wins.length>0;
  group=node("div","top-ticker-group");group.append(entry(null));for(const w of wins)group.append(entry(w));
  track.replaceChildren(group);track.classList.toggle("is-empty",!hasWins);
  if(hasWins)schedule();
 }
 if(typeof ResizeObserver==="function"){const observer=new ResizeObserver(schedule);observer.observe(viewport);}
 if(document.fonts?.ready)document.fonts.ready.then(schedule);
 window.addEventListener("resize",schedule);
 render([]);
 return render;
}
async function viewer(){
 const render=tickerRenderer(),params=new URLSearchParams(location.hash.slice(1)),topic=params.get("channel"),key=params.get("key");
 if(!topic||!safeTopic(topic)||!key)return;
 let verifier;try{verifier=await crypto.subtle.importKey("jwk",JSON.parse(dec.decode(un64(key))),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);}catch{return;}
 let lastTime=0,lastReceived=0,connection;
 const viewport=()=>({width:Math.round(innerWidth),height:Math.round(innerHeight),revision:REVISION});
 connection=connect(topic,async(event,payload)=>{
  if(event!=="wins"||typeof payload?.body!=="string"||payload.body.length>15000||typeof payload.sig!=="string")return;
  try{if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},verifier,un64(payload.sig),enc.encode(payload.body)))return;
   const p=JSON.parse(payload.body);if(!Number.isFinite(p.time)||p.time<lastTime||Math.abs(Date.now()-p.time)>60000||!Array.isArray(p.wins))return;
   lastTime=p.time;lastReceived=Date.now();
   render(p.wins.slice(0,RECENT_WINS_LIMIT).filter(w=>w&&typeof w.item==="string").map(w=>({user:clean(w.user,90),item:clean(w.item,240),team:clean(w.team,200)})).filter(w=>w.item));
  }catch(e){console.warn("Top overlay frame",e);}
 },()=>connection.send("hello",viewport()),()=>{});
 setInterval(()=>{if(Date.now()-lastReceived>6000)connection.send("hello",viewport());else connection.send("viewport",viewport());},5000);
 window.addEventListener("resize",()=>connection.send("viewport",viewport()));
}
if(document.getElementById("tks-wins-overlay"))viewer();else controller();
})();
