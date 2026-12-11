/* Sweet 16 — independent shared board, authoritative server draw. */
(function(){
"use strict";
let state=null,busy=false,animating=false,loaded=false,serial=0,lastWarning="";
const host=()=>document.getElementById("boards");
const active=()=>typeof currentTab!=="undefined"&&currentTab==="sweet16";
const byCode=c=>TEAMS.find(t=>t.abbr===c);
const user=v=>"@"+String(v||"").replace(/^@+/,"");
const logo=c=>{const t=byCode(c),img=document.createElement("img");img.alt=t?t.city+" "+t.name:c;img.src=c==="TEN"?"https://a.espncdn.com/i/teamlogos/nfl/500/ten.png":t?emblemPath(t.city,t.name):"";return img;};
function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function button(text,fn){const b=node("button","s16-btn",text);b.type="button";b.onclick=fn;return b;}
function note(t){const n=document.getElementById("s16-note");if(n)n.textContent=t;}
async function request(action,extra={}){
 let session=action==="read"?null:pairStoredSession()||await pairUnlock();
 const send=()=>fetch(SB_URL+"/functions/v1/sweet16",{method:"POST",headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"},body:JSON.stringify({action,session,revision:state?.revision,...extra})});
 let r=await send();if(r.status===401&&action!=="read"){localStorage.removeItem(PAIR_SESSION_KEY);session=await pairUnlock();r=await send();}
 const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Sweet 16 request failed");if(d.warning&&action!=="read")lastWarning=d.warning;return d.state;
}
async function read(force=false){if(busy||animating||!active())return;const run=++serial;try{const next=await request("read");if(run!==serial||busy||!active())return;const changed=!state||state.revision!==next.revision;if(changed&&!force&&host().contains(document.activeElement)&&document.activeElement.matches("input"))return;state=next;loaded=true;if(force||changed)render();}catch(e){if(active())note(e.message);}}
async function mutate(action,extra={},reveal=false){
 if(busy||animating||!state)return;busy=true;++serial;lastWarning="";note("Saving…");
 try{state=await request(action,extra);if(active()){render();if(lastWarning){note(lastWarning);alert(lastWarning);}if(reveal)await play();}}
 catch(e){note(e.message);try{state=await request("read");}catch{}if(active()){render();note(e.message);}}
 finally{busy=false;if(active()&&!animating)renderControls();}
}
function renderControls(){const start=document.getElementById("s16-start");if(start)start.disabled=busy||animating||!state||Object.keys(state.claims).length!==16;}
function render(){
 if(!active())return;const root=host();root.replaceChildren();
 const wrap=node("section","s16-wrap");root.append(wrap);
 const count=state?Object.keys(state.claims).length:0,results=state?.results||[],final=results.length===16;
 const bar=node("div","s16-top");bar.append(node("strong","","SWEET 16"),node("span","s16-count",count+" / 16 paid"),node("span","s16-phase",final?"32 / 32 assigned":count===16?"Ready to randomize":(16-count)+" paid spots left"));
 const start=button(final?"Replay reveal":"Start randomization",()=>{if(final){play();return;}if(confirm("Close all Sweet 16 inventory in TikTok Shop and randomly assign all 16 bonus teams? This draw cannot be rerolled."))mutate("draw",{confirm:true},true);});start.id="s16-start";start.disabled=busy||animating||count!==16;bar.append(start);bar.append(button("Reset Sweet 16",()=>{if(!busy&&!animating&&state&&confirm("Archive this Sweet 16 round, clear the board and restore all 32 Sweet 16 variants to 1? Other boards will not change."))mutate("reset",{confirm:true});}));wrap.append(bar);
 const progress=node("div","s16-progress");const fill=node("i");fill.style.width=(count/16*100)+"%";progress.append(fill);wrap.append(progress);
 const grid=node("div","s16-grid");grid.setAttribute("aria-label","32 NFL teams");wrap.append(grid);
 const bonuses=new Map(results.map(r=>[r.bonus,r]));
 for(const t of TEAMS){const c=t.abbr,paid=state?.claims?.[c],bonus=bonuses.get(c),tile=node("div","s16-tile "+(paid?"paid":bonus?"bonus":count===16?"reserved":"open"));tile.dataset.team=c;
 if((paid||bonus)&&String(paid||bonus.username).trim().replace(/^@+/,"").toUpperCase()==="SUPPY")tile.classList.add("s16-suppy");
 const light=node("span","s16-light");tile.append(light);const img=logo(c);tile.append(img);const footer=node("div","s16-footer");tile.append(footer);
 if(paid||bonus){footer.append(node("span","s16-owner",user(paid||bonus.username)));light.title=paid?"Paid team":"Random bonus team";}
 else footer.append(node("span","s16-reserved",!state?"Loading…":count===16?"Bonus pool":"Enter username"));
 const editable=!!state&&!final&&(!!paid||count<16);
 if(editable){
  tile.classList.add("s16-editable");
  const hit=node("button","s16-hit");hit.type="button";hit.setAttribute("aria-label",(paid?"Edit ":"Assign ")+t.city+" "+t.name);tile.append(hit);
  hit.onclick=()=>{
   if(busy||animating)return;
   const dialog=node("dialog","s16-editor");const form=node("form");const title=node("h3","",t.city+" "+t.name);const field=node("input");field.value=paid||"";field.placeholder="Enter username";field.required=true;field.maxLength=100;field.autocomplete="off";field.setAttribute("aria-label","Username");
   const actions=node("div","s16-editor-actions");const save=node("button","s16-btn",paid?"Save":"Assign");save.type="submit";actions.append(save);
   if(paid)actions.append(button("Remove",()=>{if(confirm("Remove this paid spot and restore its TikTok stock to 1? Confirm it is available for resale.")){dialog.close();mutate("remove",{team:c,confirm_restock:true});}}));
   actions.append(button("Cancel",()=>dialog.close()));form.append(title,field,actions);dialog.append(form);document.body.append(dialog);dialog.addEventListener("close",()=>dialog.remove(),{once:true});form.onsubmit=e=>{e.preventDefault();const name=field.value.trim().replace(/^@+/,"");if(!name)return;dialog.close();mutate(paid?"rename":"claim",{team:c,username:name});};dialog.showModal();field.focus();field.select();
  };
 }else if(final){tile.title="Finalized assignment — replay or reset the round";}
 grid.append(tile);}
 const status=node("p","s16-note",final?"Draw saved • Gold = paid • Blue = bonus":count===16?"All paid spots filled. Start the live draw when ready.":"Choose any 16 teams. The remaining 16 become random bonus teams.");status.id="s16-note";status.setAttribute("role","status");wrap.append(status);
 if(final){const pairs=node("div","s16-pairs");for(const r of results){const p=node("div","s16-pair");p.append(logo(r.paid),node("span","","+"),logo(r.bonus),node("strong","",user(r.username)));pairs.append(p);}wrap.append(pairs);}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function play(){
 if(animating||!active()||state?.results?.length!==16)return;
 animating=true;renderControls();
 const results=state.results.slice().sort((a,b)=>TEAMS.findIndex(t=>t.abbr===a.paid)-TEAMS.findIndex(t=>t.abbr===b.paid));
 const overlay=node("div","s16-reveal s16-matrix-reveal");overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","Sweet 16 live randomization");
 const top=node("div","s16-reveal-top");top.append(node("strong","","SWEET 16 • LIVE DRAW"));let skip=false,complete=false;
 const finish=button("Finish reveal",()=>{if(complete)overlay.remove();else skip=true;});top.append(finish);overlay.append(top);
 const meter=node("div","s16-reveal-meter","16 PURCHASED TEAMS • 0 OF 16 REVEALED");meter.setAttribute("aria-live","polite");overlay.append(meter);
 const progress=node("div","s16-matrix-progress"),fill=node("i");progress.append(fill);overlay.append(progress);
 const grid=node("div","s16-matrix");overlay.append(grid);
 const cards=results.map((r,i)=>{
  const card=node("div","s16-reveal-card");const head=node("div","s16-reveal-card-head");head.append(node("span","s16-reveal-index",String(i+1).padStart(2,"0")),node("strong","s16-reveal-user",user(r.username)));card.append(head);
  const pair=node("div","s16-reveal-logos"),paid=node("div","s16-reveal-slot paid"),bonus=node("div","s16-reveal-slot bonus");
  paid.append(logo(r.paid),node("small","","PURCHASED"));
  const slot=node("div","s16-rolling-slot");slot.append(node("span","s16-question","?"));const label=node("small","","AWAITING DRAW");bonus.append(slot,label);
  pair.append(paid,node("span","s16-reveal-plus","+"),bonus);card.append(pair);grid.append(card);return {card,slot,label};
 });
 document.body.append(overlay);const previousFocus=document.activeElement;finish.focus();
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 const showFinal=i=>{const c=cards[i];c.slot.replaceChildren(logo(results[i].bonus));c.label.textContent="BONUS TEAM";c.card.classList.remove("rolling");c.card.classList.add("revealed");};
 try{
  if(!reduced)await sleep(650);
  for(let i=0;i<results.length;i++){
   if(skip||!active())break;
   const c=cards[i],r=results[i];c.card.classList.add("rolling");c.label.textContent="RANDOMIZING…";meter.textContent="REVEAL "+(i+1)+" OF 16 • "+user(r.username);
   const pool=results.slice(i).map(x=>x.bonus);
   if(!reduced){for(let j=0;j<12&&!skip;j++){c.slot.replaceChildren(logo(pool[(j+i)%pool.length]));await sleep(45+j*8);}}
   showFinal(i);if(!reduced)c.slot.classList.add("s16-pop");fill.style.width=((i+1)/16*100)+"%";
   if(!skip)await sleep(reduced?90:500);
  }
  if(active()){cards.forEach((_,i)=>showFinal(i));fill.style.width="100%";meter.textContent="16 OF 16 REVEALED • ALL 32 TEAMS ASSIGNED";complete=true;finish.textContent="Return to board";await new Promise(resolve=>{finish.onclick=resolve;overlay.addEventListener("keydown",e=>{if(e.key==="Escape")resolve();});});}
 }finally{overlay.remove();animating=false;if(active()){render();note("All sixteen pairings saved. Replay does not rerandomize.");document.getElementById("s16-start")?.focus();}else previousFocus?.focus();}
}
window.sweet16Open=function(){if(!active())return;render();read(true);};
window.sweet16Refresh=function(){if(active()&&!host().querySelector(".s16-wrap"))render();if(active())read();};
window.sweet16Reset=function(){if(state&&!busy&&!animating&&confirm("Archive and reset this Sweet 16 round and restore all 32 variants to quantity 1?"))mutate("reset",{confirm:true});};
window.sweet16Csv=function(){if(!state)return;const rows=[["Username","Paid team","Bonus team"],...Object.entries(state.claims).map(([c,n])=>[n,byCode(c)?.name||c,byCode(state.results.find(r=>r.paid===c)?.bonus)?.name||""])];const safe=v=>'"'+String(v).replace(/"/g,'""')+'"';const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(safe).join(",")).join("\n")],{type:"text/csv"}));const a=node("a");a.href=url;a.download="sweet16-"+state.round_id+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
setInterval(()=>{if(active())read();},4000);
})();