/* TKS top overlay, independent read-only signed display. */
(function(){
"use strict";
const enc=new TextEncoder(),dec=new TextDecoder();
const REVISION="top-pulls-v6";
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
 const button=node("button","","Top Overlay Link");button.type="button";button.title="Logo and 5 latest winners • portrait 60 FPS";controls.append(button);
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
   const q=new URL(SB_URL+"/rest/v1/wins");q.searchParams.set("select","username,item");q.searchParams.set("order","won_at.desc,id.desc");q.searchParams.set("limit",String(RECENT_WINS_LIMIT));q.searchParams.set("item","not.is.null");q.searchParams.append("item","neq.");
   const res=await fetch(q,{headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY},cache:"no-store"});
   if(!res.ok)throw Error("Winner lookup "+res.status);
   const rows=await res.json();if(!Array.isArray(rows))throw Error("Invalid response");
   if(token!==generation)return;
   latest=rows.slice(0,RECENT_WINS_LIMIT).map(w=>({user:clean(w.username,90).replace(/^@+/,""),item:clean(w.item,240)})).filter(w=>w.item);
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
   const p=node("p","","Add this as a separate LIVE Studio Link source at 1080 × 1920. Align it with the full portrait scene; only the top 12% is painted. Leave your board and camera sources unchanged.");
   const field=node("input");field.readOnly=true;field.value=url.href;field.setAttribute("aria-label","Top Overlay Link");
   const details=node("p","","The real TKS logo rotates with the 5 newest prizes. Keep this controller open. The overlay automatically follows the Winners page and omits tracking and shipping details.");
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
function rotator(){
 const stage=document.querySelector("#top-stage"),progress=document.querySelector("#top-progress");
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 let rows=[],signature="",nextRows=null,nextSignature="",index=-1,timer,animation,first=true;
 function slide(){
  if(nextRows!==null){rows=nextRows;signature=nextSignature;nextRows=null;index=first?-1:0;first=false;}
  else index=index<rows.length-1?index+1:-1;
  if(index>=rows.length)index=-1;
  const w=index<0?null:rows[index],slideEl=node("div","top-slide "+(w?"winner-slide":"brand-slide"));
  const img=node("img","top-logo");img.src="logo.png";img.alt="TKS Breakz";img.decoding="async";
  const content=node("div","top-content");
  if(w){
   const kicker=node("div","top-kicker","RECENT PULLS");const count=node("span","top-counter",String(index+1).padStart(2,"0")+" / "+String(rows.length).padStart(2,"0"));kicker.prepend(img);kicker.append(count);
   const item=node("div","top-item",w.item);item.style.fontSize=(w.item.length>125?2.65:w.item.length>80?3.15:w.item.length>48?3.95:w.item.length>24?4.85:5.7)+"cqw";
   const user=node("div","top-user",w.user?"@"+w.user:"");content.append(kicker,item,user);
  }else{
   const title=node("div","top-brand-title");title.append(node("span","tks-title-word","TKS"),node("span","breakz-title-word","BREAKZ"));content.append(title,node("div","top-brand-subtitle","THE FAMILY"));
  }
  if(w)slideEl.append(content);else slideEl.append(img,content);stage.replaceChildren(slideEl);
  if(!reduced)slideEl.animate([{opacity:0,transform:"translateX(14px)"},{opacity:1,transform:"translateX(0)"}],{duration:380,easing:"cubic-bezier(.22,.61,.36,1)"});
  const duration=w?5500:4200;animation?.cancel();if(!reduced){animation=progress.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration,fill:"forwards"});}clearTimeout(timer);timer=setTimeout(slide,duration);
 }
 stage.querySelector("img")?.decode().catch(()=>{});slide();
 return wins=>{const s=JSON.stringify(wins);if(s===signature){nextRows=null;nextSignature="";return;}if(s===nextSignature)return;nextRows=wins;nextSignature=s;if(rows.length===0&&wins.length&&first){clearTimeout(timer);slide();}};
}
async function viewer(){
 const render=rotator(),params=new URLSearchParams(location.hash.slice(1)),topic=params.get("channel"),key=params.get("key");
 if(!topic||!safeTopic(topic)||!key)return;
 let verifier;try{verifier=await crypto.subtle.importKey("jwk",JSON.parse(dec.decode(un64(key))),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);}catch{return;}
 let lastTime=0,lastReceived=0,connection;
 const viewport=()=>({width:Math.round(innerWidth),height:Math.round(innerHeight),revision:REVISION});
 connection=connect(topic,async(event,payload)=>{
  if(event!=="wins"||typeof payload?.body!=="string"||payload.body.length>15000||typeof payload.sig!=="string")return;
  try{if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},verifier,un64(payload.sig),enc.encode(payload.body)))return;
   const p=JSON.parse(payload.body);if(!Number.isFinite(p.time)||p.time<lastTime||Math.abs(Date.now()-p.time)>60000||!Array.isArray(p.wins))return;
   lastTime=p.time;lastReceived=Date.now();
   render(p.wins.slice(0,RECENT_WINS_LIMIT).filter(w=>w&&typeof w.item==="string").map(w=>({user:clean(w.user,90),item:clean(w.item,240)})).filter(w=>w.item));
  }catch(e){console.warn("Top overlay frame",e);}
 },()=>connection.send("hello",viewport()),()=>{});
 setInterval(()=>{if(Date.now()-lastReceived>6000)connection.send("hello",viewport());else connection.send("viewport",viewport());},5000);
 window.addEventListener("resize",()=>connection.send("viewport",viewport()));
}
if(document.getElementById("tks-wins-overlay"))viewer();else controller();
})();
