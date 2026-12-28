/* Buybacks is a private, independent operator ledger; never broadcast with boards. */
async function buybacksRequest(action, data={}) {
  let session=pairStoredSession() || await pairUnlock();
  const send=async()=> {
    const r=await fetch(SB_URL+"/functions/v1/buybacks", {method:"POST",headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"},body:JSON.stringify({action,...data,session})});
    return {status:r.status,body:await r.json().catch(()=>({}))};
  };
  let r=await send();
  if(r.status===401){localStorage.removeItem(PAIR_SESSION_KEY);session=await pairUnlock();r=await send();}
  if(!r.body.ok)throw new Error(r.body.error || "Buybacks request failed ("+r.status+").");
  return r.body;
}
function buybacksTotals(rows){
  let outstanding=0,returned=0,count=0;
  for(const row of rows){if(row.returned_at)returned+=row.amount_cents;else {outstanding+=row.amount_cents;count++;}}
  return {outstanding,returned,count};
}
function renderBuybacks(options={}){
  const guest=options.guest===true;
  const host=document.getElementById("boards");if(!host||(!guest&&currentTab!=="buybacks"))return;
  const request=async(action,data={})=>{
    if(!guest)return buybacksRequest(action,data);
    if(!/^[a-f0-9]{64}$/.test(options.token||""))throw new Error("Open the private link shared by TKS Breakz.");
    const r=await fetch(SB_URL+"/functions/v1/buybacks",{method:"POST",headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"},body:JSON.stringify({action,...data,share_token:options.token})});
    const body=await r.json().catch(()=>({}));
    if(!body.ok){const error=new Error(body.error||"Buybacks request failed ("+r.status+").");error.status=r.status;throw error;}
    return body;
  };
  host.innerHTML="";
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const root=el("section","buybacks-dashboard");host.append(root);
  const active=()=>root.isConnected&&(guest||currentTab==="buybacks");
  const money=cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
  const date=s=>new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/New_York"}).format(new Date(s));
  const summary=el("div","buybacks-summary");root.append(summary);
  const makeStat=(caption,cls)=>{const card=el("div","buybacks-stat "+cls);const strong=el("strong","","—");card.append(el("span","",caption),strong);summary.append(card);return strong;};
  const outstanding=makeStat("Outstanding buybacks","buybacks-primary"),returned=makeStat("Back with VO Hobby",""),total=makeStat("All buybacks","");
  outstanding.setAttribute("aria-live","polite");
  const form=el("form","creditform buybacks-form");
  form.append(el("h3","creditformtitle","Add a buyback"));
  const fields=el("div","buybacks-fields");form.append(fields);
  const field=(label,input)=>{const wrap=el("label","creditfield");wrap.append(el("span","creditfieldlbl",label),input);fields.append(wrap);};
  const item=el("input","creditinput");item.type="text";item.required=true;item.maxLength=240;item.placeholder="Item name";item.autocomplete="off";field("Item",item);
  const amount=el("input","creditinput");amount.type="number";amount.required=true;amount.step="0.01";amount.min="0.01";amount.max="1000000";amount.placeholder="0.00";amount.inputMode="decimal";field("Buyback amount ($)",amount);
  const add=el("button","buybacks-add","Add buyback");add.type="submit";fields.append(add);
  root.append(form);
  const heading=el("div","buybacks-list-header");heading.append(el("h3","","Buyback history"));
  const refresh=el("button","buybacks-refresh","Refresh");refresh.type="button";heading.append(refresh);root.append(heading);
  const status=el("div","buybacks-status");status.setAttribute("role","status");root.append(status);
  const list=el("div","buybacks-list");root.append(list);
  let rows=[],loaded=false,busy=false,pending=null,editing=false;
  function lock(on){busy=on;add.disabled=on||!loaded;refresh.disabled=on;item.disabled=on;amount.disabled=on;list.querySelectorAll("input,button").forEach(x=>x.disabled=on);}
  function draw(){
    if(!active())return;
    const totals=buybacksTotals(rows);
    outstanding.textContent=money(totals.outstanding);returned.textContent=money(totals.returned);total.textContent=money(totals.outstanding+totals.returned);
    const count=document.getElementById("count");if(count)count.textContent=totals.count+" outstanding · "+(rows.length-totals.count)+" returned";
    list.replaceChildren();
    for(const [title,subset] of [["Outstanding",rows.filter(r=>!r.returned_at)],["Back with VO Hobby",rows.filter(r=>r.returned_at)]]){
      const section=el("section","buybacks-group");const header=el("h4","",title+" ("+subset.length+")");section.append(header);
      if(!subset.length)section.append(el("p","buybacks-empty",title==="Outstanding"?"No outstanding buybacks.":"No returned buybacks yet."));
      for(const row of subset){
        const card=el("div","buybacks-row"+(row.returned_at?" is-returned":""));
        const desc=el("div","buybacks-item");desc.append(el("strong","",row.item),el("span","", "Added "+date(row.created_at)+(row.returned_at?" · Returned "+date(row.returned_at):"")));
        const cost=el("strong","buybacks-amount",money(row.amount_cents));
        const label=el("label","buybacks-check");const check=el("input");check.type="checkbox";check.checked=!!row.returned_at;check.disabled=busy;check.setAttribute("aria-label","Back with VO Hobby: "+row.item);label.append(check,el("span","","Back with VO Hobby"));
        check.onchange=async()=>{if(busy){check.checked=!!row.returned_at;return;}const wanted=check.checked;lock(true);status.textContent="Saving…";try{
          const result=await request("set-returned",{id:row.id,returned:wanted});
          rows=rows.map(r=>r.id===row.id?result.row:r);if(active()){draw();status.textContent=wanted?"Marked back with VO Hobby.":"Moved back to outstanding.";}
        }catch(err){if(active()){check.checked=!!row.returned_at;status.textContent=err.message;}}finally{if(active())lock(false);}};
        const edit=el("button","buybacks-refresh buybacks-edit","Edit");edit.type="button";edit.disabled=busy;edit.setAttribute("aria-label","Edit "+row.item);edit.onclick=()=>editRow(row);
        card.append(desc,cost,label,edit);section.append(card);
      }
      list.append(section);
    }
  }
  function editRow(row){
    if(busy||editing)return;editing=true;
    const d=el("dialog","buybacks-edit-dialog"),f=el("form","buybacks-edit-form");
    f.append(el("h3","","Edit buyback"));
    const input=el("input","creditinput");input.type="text";input.required=true;input.maxLength=240;input.value=row.item;
    const price=el("input","creditinput");price.type="number";price.min="0.01";price.max="1000000";price.step="0.01";price.required=true;price.value=(row.amount_cents/100).toFixed(2);
    for(const [caption,control] of [["Item",input],["Buyback amount ($)",price]]){const label=el("label","creditfield");label.append(el("span","creditfieldlbl",caption),control);f.append(label);}
    const message=el("p","buybacks-status"),buttons=el("div","buybacks-edit-buttons"),save=el("button","buybacks-add","Save changes"),cancel=el("button","buybacks-refresh","Cancel");save.type="submit";cancel.type="button";buttons.append(save,cancel);f.append(message,buttons);d.append(f);document.body.append(d);
    const close=()=>{editing=false;d.close();d.remove();};cancel.onclick=close;d.oncancel=e=>{e.preventDefault();if(!busy)close();};
    f.onsubmit=async e=>{e.preventDefault();if(busy)return;const name=input.value.trim(),cents=Math.round(Number(price.value)*100);if(!name||!Number.isSafeInteger(cents)||cents<1||cents>100000000){message.textContent="Enter a valid item and amount.";return;}lock(true);save.disabled=cancel.disabled=true;try{const result=await request("edit",{id:row.id,item:name,amount_cents:cents});rows=rows.map(r=>r.id===row.id?result.row:r);close();if(active()){draw();status.textContent="Buyback updated.";}}catch(err){message.textContent=err.message;save.disabled=cancel.disabled=false;}finally{if(active())lock(false);}};
    d.showModal();input.focus();
  }
  if(!guest){
    const share=el("div","buybacks-share");
    const copy=el("button","buybacks-refresh","Create new VO Hobby link");copy.type="button";
    const revoke=el("button","buybacks-refresh","Revoke shared link");revoke.type="button";
    const url=el("input","creditinput buybacks-share-url");url.readOnly=true;url.hidden=true;url.setAttribute("aria-label","Private VO Hobby link");
    const copyLink=el("button","buybacks-refresh","Copy link");copyLink.type="button";copyLink.hidden=true;
    const note=el("p","buybacks-status","Create a private edit link for VO Hobby. Creating a new link invalidates the previous one.");
    share.append(copy,revoke,copyLink,url,note);root.insertBefore(share,form);
    copy.onclick=async()=>{if(busy||!confirm("Create a new private Buybacks link? Any previous shared link will stop working."))return;copy.disabled=revoke.disabled=true;try{const result=await request("create-share");const u=new URL("buybacks.html",location.href);u.hash=new URLSearchParams({access:result.token}).toString();url.value=u.href;url.hidden=copyLink.hidden=false;note.textContent="New link created. Anyone with this link can edit only Buybacks.";}catch(e){note.textContent=e.message;}finally{copy.disabled=revoke.disabled=false;}};
    copyLink.onclick=async()=>{try{await navigator.clipboard.writeText(url.value);note.textContent="Copied private Buybacks link.";}catch(e){url.focus();url.select();note.textContent="Select and copy the private link.";}};
    revoke.onclick=async()=>{if(!confirm("Revoke the shared Buybacks link? The VO Hobby owner will lose access until you send a new link."))return;copy.disabled=revoke.disabled=true;try{await request("revoke-share");url.value="";url.hidden=copyLink.hidden=true;note.textContent="Shared link revoked.";}catch(e){note.textContent=e.message;}finally{copy.disabled=revoke.disabled=false;}};
  }
  async function load(){
    if(busy||editing)return;lock(true);status.textContent="Loading buybacks…";try{const result=await request("list");if(!active())return;rows=result.rows;loaded=true;draw();status.textContent="";}catch(err){if(active()){if(guest&&err.status===401){rows=[];loaded=false;list.replaceChildren();outstanding.textContent=returned.textContent=total.textContent="—";}status.textContent=err.message+" Use Refresh to retry.";}}finally{if(active())lock(false);}
  }
  refresh.onclick=load;
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||!loaded)return;
    const name=item.value.trim(),value=Number(amount.value),cents=Math.round(value*100);
    if(!name||!Number.isFinite(value)||!Number.isSafeInteger(cents)||cents<1||cents>100000000){status.textContent="Enter an item and a valid amount.";return;}
    if(!pending||pending.item!==name||pending.amount_cents!==cents)pending={id:crypto.randomUUID(),item:name,amount_cents:cents};
    lock(true);status.textContent="Saving buyback…";
    try{const saved=await request("add",pending);rows=[saved.row,...rows.filter(r=>r.id!==saved.row.id)];pending=null;if(active()){form.reset();draw();status.textContent="Buyback added.";}}
    catch(err){if(active())status.textContent=err.message;}
    finally{if(active()){lock(false);if(!pending)item.focus();}}
  };
  lock(false);load();
  const interval=setInterval(()=>{if(!active()){clearInterval(interval);return;}if(loaded&&!busy&&!editing&&!form.contains(document.activeElement))load();},20000);
}
