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
let blocked=[];
function setStream(on){
body.classList.toggle("stream-mode",on);toggle.textContent=on?"Exit Stream Mode":"Stream Mode";toggle.setAttribute("aria-pressed",String(on));
if(on){const filter=document.getElementById("filter");if(filter&&filter.value){filter.value="";filter.dispatchEvent(new Event("input",{bubbles:true}));}}
else{for(const node of blocked)node.inert=false;blocked=[];}
schedule();
}
toggle.onclick=()=>setStream(!body.classList.contains("stream-mode"));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&body.classList.contains("stream-mode"))setStream(false);});
controls.append(toggle);
let scheduled=false;const previous=new Map();
function update(){scheduled=false;const active=new Set();
for(const grid of host.querySelectorAll('.board[data-board="teams"],.board[data-board="pairs"],.board[data-board="divisions"]')){
const tiles=Array.from(grid.querySelectorAll(".tile[data-target]"));if(!tiles.length)continue;
let sold=0;
for(const tile of tiles){const taken=tile.classList.contains("taken"),key=tile.dataset.target;active.add(key);if(taken)sold++;
let status=tile.querySelector(".broadcast-status");if(!status){status=document.createElement("div");status.className="broadcast-status";tile.insertBefore(status,tile.querySelector(".addbar")||null);}
const label=taken?"SOLD":"AVAILABLE";if(status.textContent!==label)status.textContent=label;
if(taken&&previous.get(key)===false&&tile.animate&&body.dataset.motion!=="still"&&!matchMedia("(prefers-reduced-motion: reduce)").matches)tile.animate([{outline:"2px solid #6fffd1",outlineOffset:"-2px"},{outline:"2px solid transparent",outlineOffset:"-2px"}],{duration:950});
previous.set(key,taken);
if(body.classList.contains("stream-mode")&&!tile.inert){tile.inert=true;blocked.push(tile);}
}
let summary=grid.previousElementSibling;
if(!summary||!summary.classList.contains("broadcast-meter")){summary=document.createElement("div");summary.className="broadcast-meter";summary.innerHTML='<div class="broadcast-summary"><span class="available"><b></b>Available</span><span><b></b>Sold</span><span><b></b>Total</span></div><div class="broadcast-progress"><i></i></div>';grid.before(summary);}
const values=[tiles.length-sold,sold,tiles.length];summary.querySelectorAll("b").forEach((b,i)=>{if(b.textContent!==String(values[i]))b.textContent=values[i];});summary.querySelector("i").style.width=(100*sold/tiles.length)+"%";
}
for(const k of previous.keys())if(!active.has(k))previous.delete(k);
blocked=blocked.filter(n=>n.isConnected);
}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(update);}}
new MutationObserver(schedule).observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:["class"]});schedule();
}
if(header)header.append(controls);else{const main=document.querySelector("main");if(main)main.prepend(controls);}
})();