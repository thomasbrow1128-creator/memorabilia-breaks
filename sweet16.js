/* Sweet 16 — independent shared board, authoritative server draw. */
(function(){
"use strict";
let state=null,busy=false,animating=false,loaded=false,serial=0;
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
 const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Sweet 16 request failed");return d.state;
}
async function read(force=false){if(busy||animating||!active())return;const run=++serial;try{const next=await request("read");if(run!==serial||busy||!active())return;const changed=!state||state.revision!==next.revision;state=next;loaded=true;if(force||changed){if(!force&&host().contains(document.activeElement)&&document.activeElement.matches("input"))return;render();}}catch(e){if(active())note(e.message);}}
async function mutate(action,extra={},reveal=false){
 if(busy||animating||!state)return;busy=true;++serial;note("Saving…");
 try{state=await request(action,extra);if(active()){render();if(reveal)await play();}}
 catch(e){note(e.message);try{state=await request("read");}catch{}if(active()){render();note(e.message);}}
 finally{busy=false;if(active()&&!animating)renderControls();}
}
function renderControls(){const start=document.getElementById("s16-start");if(start)start.disabled=busy||animating||!state||Object.keys(state.claims).length!==16;}
function render(){
 if(!active())return;const root=host();root.replaceChildren();
 const wrap=node("section","s16-wrap");root.append(wrap);
 const count=state?Object.keys(state.claims).length:0,results=state?.results||[],final=results.length===16;
 const bar=node("div","s16-top");bar.append(node("strong","","SWEET 16"),node("span","s16-count",count+" / 16 paid"),node("span","s16-phase",final?"32 / 32 assigned":count===16?"Ready to randomize":(16-count)+" paid spots left"));
 const start=button(final?"Replay reveal":"Start randomization",()=>{if(final){play();return;}if(confirm("Lock these 16 paid teams and randomly assign all 16 bonus teams? This draw cannot be rerolled."))mutate("draw",{confirm:true},true);});start.id="s16-start";start.disabled=busy||animating||count!==16;bar.append(start);bar.append(button("Reset Sweet 16",()=>{if(!busy&&!animating&&state&&confirm("Archive this Sweet 16 round and clear its board? Other boards will not change."))mutate("reset",{confirm:true});}));wrap.append(bar);
 const progress=node("div","s16-progress");const fill=node("i");fill.style.width=(count/16*100)+"%";progress.append(fill);wrap.append(progress);
 const grid=node("div","s16-grid");grid.setAttribute("aria-label","32 NFL teams");wrap.append(grid);
 const bonuses=new Map(results.map(r=>[r.bonus,r]));
 for(const t of TEAMS){const c=t.abbr,paid=state?.claims?.[c],bonus=bonuses.get(c),tile=node("div","s16-tile "+(paid?"paid":bonus?"bonus":count===16?"reserved":"open"));tile.dataset.team=c;
 const light=node("span","s16-light");tile.append(light);const img=logo(c);tile.append(img);const footer=node("div","s16-footer");tile.append(footer);
 if(paid||bonus){footer.append(node("span","s16-owner",user(paid||bonus.username)));light.title=paid?"Paid team":"Random bonus team";if(!final&&paid){tile.tabIndex=0;tile.title="Click to edit or remove paid claim";const edit=()=>{if(busy||animating)return;const val=prompt("Edit username for "+t.city+" "+t.name+" (leave blank to remove)",paid);if(val===null)return;if(!val.trim()){if(confirm("Remove this paid spot?"))mutate("remove",{team:c});}else mutate("rename",{team:c,username:val.trim().replace(/^@+/,"")});};tile.onclick=edit;tile.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();edit();}};}}
 else if(state&&count<16){const form=node("form");const field=node("input");field.placeholder="Enter username";field.required=true;field.maxLength=100;field.autocomplete="off";field.setAttribute("aria-label","Username for "+t.city+" "+t.name);form.append(field);form.onsubmit=e=>{e.preventDefault();const name=field.value.trim().replace(/^@+/,"");if(name)mutate("claim",{team:c,username:name});};footer.append(form);light.title="Available";}
 else footer.append(node("span","s16-reserved",loaded?"Bonus pool":"Loading…"));
 grid.append(tile);}
 const status=node("p","s16-note",final?"Draw saved • Gold = paid • Blue = bonus":count===16?"All paid spots filled. Start the live draw when ready.":"Choose any 16 teams. The remaining 16 become random bonus teams.");status.id="s16-note";status.setAttribute("role","status");wrap.append(status);
 if(final){const pairs=node("div","s16-pairs");for(const r of results){const p=node("div","s16-pair");p.append(logo(r.paid),node("span","","+"),logo(r.bonus),node("strong","",user(r.username)));pairs.append(p);}wrap.append(pairs);}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function play(){
 if(animating||!active()||state?.results?.length!==16)return;animating=true;renderControls();const results=state.results.slice();const overlay=node("div","s16-reveal");overlay.setAttribute("role","dialog");overlay.setAttribute("aria-label","Sweet 16 randomization");const top=node("div","s16-reveal-top");top.append(node("strong","","SWEET 16 • LIVE DRAW"));let skip=false;top.append(button("Finish reveal",()=>{skip=true;}));overlay.append(top);const meter=node("div","s16-reveal-meter");overlay.append(meter);const person=node("h2");overlay.append(person);const stage=node("div","s16-stage");overlay.append(stage);const list=node("div","s16-revealed");overlay.append(list);document.body.append(overlay);
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 try{for(let i=0;i<results.length;i++){if(skip||!active())break;const r=results[i];meter.textContent="PAIR "+(i+1)+" OF 16";person.textContent=user(r.username);stage.replaceChildren();const a=node("div","s16-stage-team"),b=node("div","s16-stage-team");a.append(logo(r.paid),node("small","","PURCHASED TEAM"));let rolling=logo(r.bonus);b.append(rolling,node("small","","RANDOMIZING…"));stage.append(a,node("strong","s16-plus","+"),b);
 const pool=results.slice(i).map(x=>x.bonus);
 if(!reduced){for(let j=0;j<12&&!skip;j++){const next=logo(pool[(j+i)%pool.length]);rolling.replaceWith(next);rolling=next;await sleep(50+j*9);}}
 rolling.replaceWith(logo(r.bonus));b.lastChild.textContent="BONUS TEAM ASSIGNED";b.classList.add("s16-pop");const row=node("div","s16-pair");row.append(logo(r.paid),node("span","","+"),logo(r.bonus),node("strong","",user(r.username)));list.append(row);await sleep(reduced?100:650);}
 }finally{overlay.remove();animating=false;if(active()){render();note("All sixteen pairings saved. Replay does not rerandomize.");}}
}
window.sweet16Open=function(){if(!active())return;render();read(true);};
window.sweet16Refresh=function(){if(active()&&!host().querySelector(".s16-wrap"))render();if(active())read();};
window.sweet16Reset=function(){if(state&&!busy&&!animating&&confirm("Archive and reset this Sweet 16 round?"))mutate("reset",{confirm:true});};
window.sweet16Csv=function(){if(!state)return;const rows=[["Username","Paid team","Bonus team"],...Object.entries(state.claims).map(([c,n])=>[n,byCode(c)?.name||c,byCode(state.results.find(r=>r.paid===c)?.bonus)?.name||""])];const safe=v=>'"'+String(v).replace(/"/g,'""')+'"';const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(safe).join(",")).join("\n")],{type:"text/csv"}));const a=node("a");a.href=url;a.download="sweet16-"+state.round_id+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
setInterval(()=>{if(active())read();},4000);
})();