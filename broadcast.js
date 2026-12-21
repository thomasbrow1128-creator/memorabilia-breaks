/* Broadcast presentation only: no database or inventory writes. */
(function(){
"use strict";
const body=document.body;body.classList.add("broadcast-theme");
const scene=document.createElement("div");scene.className="broadcast-scene";scene.setAttribute("aria-hidden","true");
scene.innerHTML='<div class="broadcast-cloud"></div><div class="broadcast-center"><div class="broadcast-ring"></div><div class="broadcast-ring gold"></div><img class="broadcast-mark" src="logo.png" alt=""></div><div class="broadcast-sweep"></div><div class="broadcast-dust"></div>';body.prepend(scene);
let motion="dynamic";try{const s=localStorage.getItem("tks-broadcast-motion");if(["subtle","dynamic","vivid","still"].includes(s))motion=s;}catch(_){}
body.dataset.motion=motion;
const controls=document.createElement("div");controls.className="broadcast-controls";
const select=document.createElement("select");select.setAttribute("aria-label","Background animation");
for(const m of ["subtle","dynamic","vivid","still"]){const o=document.createElement("option");o.value=m;o.textContent=m[0].toUpperCase()+m.slice(1)+" motion";select.append(o);}
select.value=motion;select.onchange=()=>{body.dataset.motion=select.value;try{localStorage.setItem("tks-broadcast-motion",select.value);}catch(_){}};
controls.append(select);
const host=document.getElementById("boards"),header=document.querySelector("header");
if(host){
const toggle=document.createElement("button");toggle.type="button";toggle.textContent="Stream Mode";toggle.setAttribute("aria-pressed","false");

function setStream(on){
body.classList.toggle("stream-mode",on);streamFrameKey="";if(!on){restoreStreamStyles();closeMatchups();}if(!on){body.classList.remove("stream-entries-open");controls.querySelector("[aria-expanded]")?.setAttribute("aria-expanded","false");}toggle.textContent=on?"Exit Stream Mode":"Stream Mode";toggle.setAttribute("aria-pressed",String(on));
if(on){if(typeof currentTab!=="undefined"&&!["teams","pairs","divisions","giveaway","sweet16"].includes(currentTab)){document.querySelector('#tabs [data-view-btn="teams"]')?.click();}if(typeof showPage==="function")showPage("boards");window.scrollTo(0,0);const filter=document.getElementById("filter");if(filter&&filter.value){filter.value="";filter.dispatchEvent(new Event("input",{bubbles:true}));}}

schedule();
}
toggle.onclick=()=>setStream(!body.classList.contains("stream-mode"));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!e.defaultPrevented&&!e.target.closest("input,textarea,select,.chipeditor")&&body.classList.contains("stream-mode"))setStream(false);});
controls.append(toggle);
const switcher=document.createElement("nav");switcher.className="stream-switcher";switcher.setAttribute("aria-label","Switch stream board");
for(const [id,label] of [["teams","Teams"],["pairs","Pairs"],["divisions","Divisions"],["sweet16","Sweet 16"],["giveaway","Giveaway"]]){
const b=document.createElement("button");b.type="button";b.dataset.streamBoard=id;b.textContent=label;
b.onclick=()=>{const source=document.querySelector('#tabs [data-view-btn="'+id+'"]');if(source){closeMatchups();source.click();window.scrollTo(0,0);schedule();}};switcher.append(b);
}
controls.prepend(switcher);
const entriesPanel=document.getElementById("entries")?.closest(".panel");
const frame=document.createElement("div"); frame.className="stream-capture-frame";frame.setAttribute("aria-hidden","true");body.append(frame);
const score=document.createElement("div");score.className="stream-scorebar";
score.innerHTML='<div class="stream-score-brand"><img src="logo.png" alt="TKS Breakz"><strong></strong></div><div class="stream-score-count"></div>';
body.append(score);
const scoreTitle=score.querySelector("strong"),scoreCount=score.querySelector(".stream-score-count");
const cropSize=document.createElement("span");cropSize.className="stream-crop-size";cropSize.title="The outlined broadcast area is the window capture crop. Dimensions are CSS pixels; capture software may use device pixels.";controls.append(cropSize);
const matchups=document.createElement("button");matchups.type="button";matchups.className="stream-matchups-toggle";matchups.textContent="Matchups";matchups.setAttribute("aria-pressed","false");controls.append(matchups);
matchups.onclick=()=>{const open=body.classList.toggle("stream-matchups-open");matchups.textContent=open?"Show teams":"Matchups";matchups.setAttribute("aria-pressed",String(open));};
function closeMatchups(){body.classList.remove("stream-matchups-open");matchups.textContent="Matchups";matchups.setAttribute("aria-pressed","false");}

const status=document.getElementById("saved");
if(status&&entriesPanel){const line=document.createElement("div");line.className="stream-status";line.setAttribute("role","status");host.after(line);const sync=()=>{line.textContent=status.textContent||"";};new MutationObserver(sync).observe(status,{childList:true,subtree:true,characterData:true});sync();
const drawer=document.createElement("button");drawer.type="button";drawer.textContent="Entries";drawer.setAttribute("aria-expanded","false");controls.append(drawer);entriesPanel.classList.add("stream-entries-panel");drawer.onclick=()=>{const open=body.classList.toggle("stream-entries-open");drawer.setAttribute("aria-expanded",String(open));};}

let streamFrameKey="",streamFrameTop=0;
const streamOverrides=new Map();
function forceStreamStyle(el,props){
 if(!el)return;
 let prior=streamOverrides.get(el);if(!prior){prior=new Map();streamOverrides.set(el,prior);}
 for(const [name,value] of Object.entries(props)){
  if(!prior.has(name))prior.set(name,[el.style.getPropertyValue(name),el.style.getPropertyPriority(name)]);
  if(el.style.getPropertyValue(name)!==value||el.style.getPropertyPriority(name)!=="important")el.style.setProperty(name,value,"important");
 }
}
function restoreStreamStyles(){
 for(const [el,prior] of streamOverrides){for(const [name,[value,priority]] of prior){if(value)el.style.setProperty(name,value,priority);else el.style.removeProperty(name);}}
 streamOverrides.clear();
}
function fitStream(){
 const on=body.classList.contains("stream-mode"),id=typeof currentTab!=="undefined"?currentTab:"";
 body.dataset.streamBoard=on?id:"";
 for(const b of switcher.children){const active=b.dataset.streamBoard===id;b.classList.toggle("on",active);b.setAttribute("aria-pressed",String(active));}
 const valid=["teams","pairs","divisions","sweet16","giveaway"].includes(id);
 if(!on||!valid){restoreStreamStyles();closeMatchups();return;}
 for(const el of streamOverrides.keys())if(!el.isConnected)streamOverrides.delete(el);
 const grid=id==="sweet16"?host.querySelector(".s16-grid"):id==="giveaway"?host.querySelector(".giveaway-dashboard"):host.querySelector('.board[data-board="'+id+'"]');
 const hasMatchups=id==="sweet16"&&!!host.querySelector(".s16-pairs");
 matchups.hidden=!hasMatchups;
 if(!hasMatchups)closeMatchups();
 // One responsive 16:9 capture rectangle for every desktop board.
 // On narrow operator screens use a taller layout for readable 4-column tiles.
 const vw=window.innerWidth,vh=window.innerHeight,narrow=vw<=600;
 const captureTop=Math.ceil(header.getBoundingClientRect().bottom+78);
 const aspect=narrow?0.92:16/9;
 const available=Math.max(180,vh-captureTop-24);
 const width=Math.floor(Math.min(vw-20,1440,available*aspect));
 const height=Math.floor(width/aspect);
 const x=Math.round((vw-width)/2),inset=6,head=narrow?34:40,foot=narrow?32:38;
 const gridTop=captureTop+head,gridHeight=Math.max(80,height-head-foot),gridWidth=width-inset*2,left=x+inset;
 const px=n=>n+"px";
 const vars={"--stream-capture-x":px(x),"--stream-capture-y":px(captureTop),"--stream-capture-w":px(width),"--stream-capture-h":px(height),"--stream-fixed-top":px(gridTop),"--stream-grid-height":px(gridHeight),"--stream-fixed-left":px(left),"--stream-fixed-right":px(vw-left-gridWidth),"--stream-card-font":px(Math.max(11,Math.min(22,Math.round(gridWidth/62)))),"--stream-logo-center-y":px(captureTop+height/2)};
 for(const [name,value] of Object.entries(vars)){
  if(body.style.getPropertyValue(name)!==value)body.style.setProperty(name,value);
  if(host.style.getPropertyValue(name)!==value)host.style.setProperty(name,value);
 }
 cropSize.textContent=width+" × "+height;
 const names={teams:"NFL TEAMS",pairs:"PICK YOUR PAIRS",divisions:"NFL DIVISIONS",sweet16:"SWEET 16",giveaway:"GIVEAWAY"};
 scoreTitle.textContent=names[id];
 if(id==="giveaway")scoreCount.textContent=grid?.querySelector(".gw-totals")?.textContent||"Loading entries…";
 else if(id==="sweet16")scoreCount.textContent=(host.querySelector(".s16-count")?.textContent||"Loading…")+" • "+(host.querySelector(".s16-phase")?.textContent||"");
 else {const tiles=Array.from(grid?.querySelectorAll(".tile[data-target]")||[]);const taken=tiles.filter(t=>t.classList.contains("taken")).length;scoreCount.textContent=tiles.length-taken+" OPEN  ·  "+taken+" TAKEN";}
 if(!grid)return;
 const fixed={"position":"fixed","top":px(gridTop),"left":px(left),"right":"auto","bottom":"auto","width":px(gridWidth),"height":px(gridHeight),"min-height":px(gridHeight),"max-height":px(gridHeight),"min-width":"0px","max-width":px(gridWidth),"box-sizing":"border-box","margin":"0px","transform":"none","z-index":"2"};
 if(id==="giveaway"){
  forceStreamStyle(grid,{...fixed,"display":"grid","padding":"0px","overflow":"hidden"});
  return;
 }
 const rows=id==="teams"||id==="sweet16"?(narrow?8:4):id==="pairs"?4:2;
 const cols=id==="teams"||id==="sweet16"?(narrow?4:8):4;
 const gap=narrow?3:6,rowHeight=(gridHeight-(rows-1)*gap)/rows;
 forceStreamStyle(grid,{...fixed,"display":"grid","grid-template-columns":"repeat("+cols+",minmax(0,1fr))","grid-template-rows":"repeat("+rows+",minmax(0,1fr))","grid-auto-rows":"0px","gap":px(gap),"padding":"0px","border":"0px","overflow":"hidden","align-content":"stretch","align-items":"stretch"});
 for(const card of grid.querySelectorAll(id==="sweet16"?".s16-tile":".tile[data-target]")){
  forceStreamStyle(card,{"height":px(rowHeight),"min-height":"0px","max-height":px(rowHeight),"box-sizing":"border-box","min-width":"0px","max-width":"100%","margin":"0px","overflow":"hidden","aspect-ratio":"auto","transform":"none"});
  const emblem=card.querySelector(id==="sweet16"?":scope > img":".eb");
  if(emblem)forceStreamStyle(emblem,{"height":"0px","min-height":"0px","max-height":"none","flex":"1 1 0px","width":"100%","padding":"0px","margin":"0px","box-sizing":"border-box","overflow":"hidden"});
 }
 if(id==="pairs"){for(const extra of host.querySelectorAll('.board[data-board="divisions"],.broadcast-meter:has(+.board[data-board="divisions"])'))forceStreamStyle(extra,{"display":"none"});}
}
function alignTicker(grid){
 if(!grid)return;
 // In regular mode the ticker is a normal-flow sibling directly after the grid.
 // Stream Mode uses the actual measured grid rectangle, not the viewport bottom.
 const parent=grid.parentElement;
 if(ticker.parentElement!==parent||ticker.previousElementSibling!==grid)grid.after(ticker);
 if(body.classList.contains("stream-mode")){
  const rect=grid.getBoundingClientRect();
  ticker.style.position="fixed";ticker.style.top=(rect.bottom+4)+"px";
  ticker.style.left=rect.left+"px";ticker.style.right="auto";ticker.style.width=rect.width+"px";
 }else{
  ticker.style.position="relative";ticker.style.top="auto";ticker.style.left="auto";ticker.style.right="auto";ticker.style.width="100%";
 }
 ticker.style.bottom="auto";
}

const ticker=document.createElement("aside");
ticker.className="broadcast-ticker";ticker.hidden=true;ticker.setAttribute("aria-label","The Family — current break claims");
ticker.innerHTML='<div class="ticker-label"><img class="ticker-brand" src="logo.png" alt="TKS"><span class="ticker-family">The Family</span></div><div class="ticker-window"><div class="ticker-track"></div></div><button type="button" class="ticker-pause" aria-label="Pause ticker" aria-pressed="false">Ⅱ</button>';
body.append(ticker);
const viewport=ticker.querySelector(".ticker-window"),track=ticker.querySelector(".ticker-track"),pause=ticker.querySelector(".ticker-pause");
let paused=false,signature="",tickerAnimation=null;
pause.onclick=()=>{paused=!paused;pause.textContent=paused?"▶":"Ⅱ";pause.setAttribute("aria-pressed",String(paused));pause.setAttribute("aria-label",paused?"Resume ticker":"Pause ticker");if(tickerAnimation){if(paused)tickerAnimation.pause();else tickerAnimation.play();}};
function animateTicker(){
 if(tickerAnimation)tickerAnimation.cancel();tickerAnimation=null;
 const group=track.firstElementChild;if(!group||ticker.hidden)return;
 const width=group.getBoundingClientRect().width;
 if(width>0&&track.animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
 tickerAnimation=track.animate([{transform:"translateX(-"+width+"px)"},{transform:"translateX(0)"}],{duration:Math.max(6000,width/65*1000),iterations:Infinity,easing:"linear"});
 if(paused)tickerAnimation.pause();
 }
}
function updateTicker(){
 const boardPage=document.getElementById("boardsPage");
 const id=typeof currentTab!=="undefined"?currentTab:"";
 const grid=id==="sweet16"?host.querySelector(".s16-grid"):id==="giveaway"&&body.classList.contains("stream-mode")?host.querySelector(".giveaway-dashboard"):["teams","pairs","divisions"].includes(id)?host.querySelector('.board[data-board="'+id+'"]'):null;
 const visible=!!grid&&(!boardPage||getComputedStyle(boardPage).display!=="none");
 ticker.hidden=!visible;body.classList.toggle("has-break-ticker",visible);
 if(visible)alignTicker(grid);
 if(!visible){if(ticker.parentElement!==body)body.append(ticker);if(tickerAnimation)tickerAnimation.cancel();tickerAnimation=null;signature="";return;}
 const items=[];
 if(id==="giveaway"){
  if(typeof giveawayEntries==="function")for(const p of giveawayEntries())items.push({target:p.count+(p.count===1?" ENTRY":" ENTRIES"),logo:"",username:p.name,kind:"",time:0});
 }else if(id==="sweet16"){
  for(const tile of grid.querySelectorAll(".s16-tile.paid,.s16-tile.bonus")){
   const logo=tile.querySelector("img"),owner=tile.querySelector(".s16-owner");
   if(!owner)continue;
   items.push({target:logo?.alt||tile.dataset.team,logo:logo?.getAttribute("src")||"",username:owner.textContent,kind:tile.classList.contains("bonus")?"BONUS TEAM":"CLAIMED BY",time:0});
  }
 }else{
  for(const tile of grid.querySelectorAll(".tile.taken[data-target]")){
   const target=tile.dataset.target,logo=tile.querySelector(".teamlogo");
   let rows=[];try{if(typeof usersOn==="function")rows=usersOn(target);}catch(_){}
   if(rows.length){for(const row of rows){items.push({target,logo:logo?logo.getAttribute("src"):"",username:typeof buyerOnly==="function"?buyerOnly(row.username):String(row.username||"").split("$")[0],time:Date.parse(row.created_at||"")||0});}}
   else{for(const node of tile.querySelectorAll(".buynames .buyname:not(.buyopen)"))items.push({target,logo:logo?logo.getAttribute("src"):"",username:node.textContent,time:0});}
  }
 }
 items.sort((a,b)=>b.time-a.time);
 const next=JSON.stringify([id,items]);if(next===signature)return;signature=next;
 const group=document.createElement("div");group.className="ticker-group";
 if(!items.length){const empty=document.createElement("span");empty.className="ticker-item ticker-empty";empty.textContent="Awaiting the first claim • Pick your spot";group.append(empty);}
 else for(const item of items){
 const el=document.createElement("span");el.className="ticker-item";
 if(item.logo){const img=document.createElement("img");img.src=item.logo;img.alt="";img.onerror=()=>img.remove();el.append(img);}
 const name=document.createElement("strong");name.textContent=item.target;
 const word=document.createElement("span");word.className="ticker-claimed";word.textContent=id==="giveaway"?"":item.kind||"CLAIMED BY";
 const user=document.createElement("b");user.className="ticker-user";user.textContent="@"+String(item.username).replace(/^@+/,"");
 el.append(name,word,user);group.append(el);
 }
 track.replaceChildren(group);
 // Repeat enough items to fill the viewport, then duplicate the entire group for a seamless loop.
 const originals=Array.from(group.children);const initial=group.getBoundingClientRect().width;
 const copies=Math.min(32,Math.max(1,Math.ceil(viewport.clientWidth/Math.max(1,initial))+1));
 for(let i=1;i<copies;i++)for(const node of originals){const clone=node.cloneNode(true);clone.setAttribute("aria-hidden","true");group.append(clone);}
 const duplicate=group.cloneNode(true);duplicate.setAttribute("aria-hidden","true");track.append(duplicate);animateTicker();
}
let resizeTimer;window.addEventListener("resize",()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{signature="";schedule();},160);});
const boardPage=document.getElementById("boardsPage");if(boardPage)new MutationObserver(()=>schedule()).observe(boardPage,{attributes:true,attributeFilter:["style","hidden"]});
let scheduled=false;const previous=new Map();
function update(){scheduled=false;const active=new Set();
for(const grid of host.querySelectorAll('.board[data-board="teams"],.board[data-board="pairs"],.board[data-board="divisions"]')){
const tiles=Array.from(grid.querySelectorAll(".tile[data-target]"));if(!tiles.length)continue;
let sold=0;
for(const tile of tiles){const taken=tile.classList.contains("taken"),key=tile.dataset.target;active.add(key);if(taken)sold++;
let status=tile.querySelector(".broadcast-status");if(!status){status=document.createElement("div");status.className="broadcast-status";tile.insertBefore(status,tile.querySelector(".addbar")||null);}
const label=taken?"SOLD":"AVAILABLE";if(status.textContent!==label)status.textContent=label;
 // A missing composite image should never leave a blank pair on the broadcast.
 if(grid.dataset.board==="pairs"){
  const emblem=tile.querySelector(".eb");
  if(emblem&&!emblem.querySelector("img")&&!emblem.dataset.pairFallback&&typeof PAIR_SPECS!=="undefined"&&typeof TEAMS!=="undefined"){
   const spec=PAIR_SPECS.find(s=>s[0]===key);
   if(spec){
    emblem.dataset.pairFallback="1";
    for(const code of spec.slice(1)){
     const team=TEAMS.find(t=>t.abbr===code);
     if(!team)continue;
     const img=document.createElement("img");img.className="teamlogo";img.alt=team.city+" "+team.name;
     img.src=emblemPath(team.city,team.name);
     img.style.setProperty("width","49%","important");img.style.setProperty("max-width","49%","important");img.style.flex="0 0 49%";emblem.append(img);
    }
   }
  }
 }

tile.title=key+" — "+(taken?"claimed; click to edit":"available; enter username and press Enter");
const field=tile.querySelector(".addbar input");if(field&&!taken){field.placeholder="Enter username";field.title="Type username or name$item and press Enter";}
const submit=tile.querySelector(".addbar button");if(submit)submit.setAttribute("aria-label","Assign "+key);
if(key==="Tennessee Titans"){const logo=tile.querySelector(".teamlogo");if(logo&&!logo.dataset.cleanTitans){logo.dataset.cleanTitans="1";logo.src="https://a.espncdn.com/i/teamlogos/nfl/500/ten.png";}}

if(taken&&previous.get(key)===false&&tile.animate&&body.dataset.motion!=="still"&&!matchMedia("(prefers-reduced-motion: reduce)").matches)tile.animate([{outline:"2px solid #6fffd1",outlineOffset:"-2px"},{outline:"2px solid transparent",outlineOffset:"-2px"}],{duration:950});
previous.set(key,taken);

}
let summary=grid.previousElementSibling;
if(!summary||!summary.classList.contains("broadcast-meter")){summary=document.createElement("div");summary.className="broadcast-meter";summary.innerHTML='<div class="broadcast-summary"><span class="available"><b></b>Available</span><span><b></b>Sold</span><span><b></b>Total</span></div><div class="broadcast-progress"><i></i></div>';grid.before(summary);}
const values=[tiles.length-sold,sold,tiles.length];summary.querySelectorAll("b").forEach((b,i)=>{if(b.textContent!==String(values[i]))b.textContent=values[i];});summary.querySelector("i").style.width=(100*sold/tiles.length)+"%";
}
for(const k of previous.keys())if(!active.has(k))previous.delete(k);

fitStream();
updateTicker();
}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(update);}}
new MutationObserver(records=>{if(records.some(r=>!ticker.contains(r.target)))schedule();}).observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:["class"]});schedule();
}
if(header)header.append(controls);else{const main=document.querySelector("main");if(main)main.prepend(controls);}
})();