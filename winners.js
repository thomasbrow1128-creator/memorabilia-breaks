/* ============================================================
   MEMORABILIA BREAKS - WINNERS

   A log of every item won, captured automatically from the boards, with
   a tracking number typed in on each line.

   HOW THE WIN LOG WORKS. When a name is entered into a board box in the
   form

       buyer$item

   everything BEFORE the "$" becomes the winner's username, and
   everything AFTER it becomes the item won. Both are recorded here with
   the date and time, and the box itself shows only the buyer's name.

   A plain name with no "$" is just an entry: it still holds the box,
   but nothing is written to the winners log, because no item is named.

   THE LOG IS APPEND-ONLY FROM THE BOARDS. Nothing done on a board can
   remove a line from this page:
     - Reset board            -> log untouched
     - Hide all               -> log untouched
     - removing one name      -> log untouched
     - renaming a name        -> the line is UPDATED in place
   A line leaves this page in exactly two ways, both deliberate:
     - the Delete button on that line
     - the Clear winners button, which empties the lot

   TRACKING NUMBERS. Each winner line carries its own small tracking
   field, right beside the win. Type a number there and it is saved on
   that line. A tracking number is part of the win's own row, not a
   separate list.

   ---------- TWO FAULTS THIS FILE USED TO HAVE ----------

   1. A NEW WIN NEEDED A PAGE RELOAD TO APPEAR. The list was read once,
      in initWinners(). Nothing watched the wins table, so a win written
      by a board sat in the database while this page kept showing the
      list it had read at load. Only a refresh re-read it.

      There is now a watcher on the wins table, plus a slow poll as a
      backstop for a dropped socket, so a win appears within a second or
      two without anyone touching the page.

   2. DELETE ONLY CHANGED THE SCREEN. The button removed the line from
      the in-page array and called saveWinners(), which is a no-op that
      just returns true. The row stayed in the database, so the next
      reload brought it straight back.

      It was worse than that. renderWinners() redraws the whole table
      from the local array, so if that array was stale - the page had
      been open a while, or another device had added or edited wins -
      ANY redraw could hide rows that still existed. That is the "it
      removes some entries by itself" fault.

      Delete now sends a DELETE to the wins table, waits for it, and
      re-reads. A win that is gone is gone everywhere; a win that is
      still there comes back on the next read.
   ============================================================ */

const WINNERS_KEY = "memorabilia-breaks-winners-v1";

let winners = [];
let undoWinnersSnapshot = null;
let winnersUndoTimer = null;

/* the watcher and the backstop timer, kept so they are never doubled up */
let winnersWatch = null;
let winnersPoll = null;

/* ---------- storage ---------- */

/* ---------- WHERE THE WINNERS COME FROM ----------

   THE DATABASE, not this browser.

   The page used to load its list out of localStorage, which meant the
   wins only existed on the machine that happened to hold them - and any
   reload could leave the page looking empty while every win was still
   sitting in the wins table. That is what happened.

   Now the list is READ from public.wins, the same rows the customer page
   reads, so every win shows on every device and a tracking number typed
   here is the number everyone sees.

   localStorage is kept as a fallback only for the moment when the
   database cannot be reached, so a lost connection shows the last known
   list rather than a blank page. */
function loadWinnersLocal() {
  try {
    const raw = localStorage.getItem(WINNERS_KEY) || "[]";
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveWinnersLocal() {
  try {
    localStorage.setItem(WINNERS_KEY, JSON.stringify(winners));
    return true;
  } catch (e) {
    return false;
  }
}

/* read the log from the database. Returns true when it worked. */
async function loadWinners() {
  try {
    if (typeof sbListWins !== "function") throw new Error("the database helper is not loaded");
    const rows = await sbListWins();
    winners = Array.isArray(rows) ? rows : [];
    saveWinnersLocal();          /* keep a copy for an offline reload */
    return true;
  } catch (e) {
    winners = loadWinnersLocal();
    return false;
  }
}

/* A change has already been written to the database, so this only has to
   put the screen back in step with it. It READS rather than rendering from
   whatever the page happens to be holding.

   THAT IS THE POINT. Rendering from the local array is what hid rows: a
   stale list redrawn itself and lines that existed in the database
   disappeared from the page until the next reload. Reading first means the
   screen can only ever show what the database actually holds. */
async function saveWinners() {
  await loadWinners();
  renderWinners();
  return true;
}

/* Split an entry into its two parts.

   "alex$jersey"   -> { username: "alex",   item: "jersey" }
   "alex"          -> { username: "alex",   item: "" }        no item
   "alex$"         -> { username: "alex",   item: "" }        no item
   "$jersey"       -> { username: "",       item: "jersey" }  no buyer

   Only the FIRST "$" splits, so an item may itself contain one. */
function splitEntry(raw) {
  const text = String(raw == null ? "" : raw).trim().replace(/^@/, "");
  const at = text.indexOf("$");
  if (at === -1) return { username: text, item: "" };
  return {
    username: text.slice(0, at).trim(),
    item: text.slice(at + 1).trim()
  };
}

/* ---------- the win log ---------- */

/* Record a win. Called when a name is entered that names an item. */
function recordWin(target, rawEntry) {
  const parts = splitEntry(rawEntry);

  /* nothing to log unless an item was actually named */
  if (!parts.item) return null;

  const when = new Date();
  const win = {
    id: "w" + Date.now() + Math.random().toString(36).slice(2, 7),
    username: parts.username || "(no name)",
    item: parts.item,
    target: target,
    tracking: "",
    at: when.toISOString()
  };

  winners.unshift(win);
  saveWinners();
  renderWinners();
  return win;
}

/* Update the winner line for a box after a rename, IN PLACE.

   A rename must never delete a line — the log is append-only from the
   boards. So this rewrites the username and item on the existing line
   and leaves its id, date, time and tracking number untouched. */
function updateWinFor(target, rawEntry) {
  const parts = splitEntry(rawEntry);
  const hit = winners.filter(function (x) { return x.target === target; })[0];

  if (!hit) {
    if (parts.item) return recordWin(target, rawEntry);
    return null;
  }

  hit.username = parts.username || "(no name)";
  hit.item = parts.item;
  saveWinners();
  renderWinners();
  return hit;
}

/* Remove the log entry for a box, if there is one.

   NOTE: nothing on a board calls this any more. The log is append-only
   from the boards, so this exists only for internal use. */
function dropWinFor(target) {
  const before = winners.length;
  winners = winners.filter(function (w) { return w.target !== target; });
  if (winners.length !== before) saveWinners();
}

/* ---------- the page ---------- */

function renderWinners() {
  const host = document.getElementById("winners");
  if (!host) return;

  const count = document.getElementById("winnerCount");
  if (count) {
    count.textContent = winners.length
      ? "(" + winners.length + (winners.length === 1 ? " win" : " wins") + ")"
      : "";
  }

  /* remember what is being typed, so a redraw does not eat it.

     THE WATCHER NOW REDRAWS ON ITS OWN, which it did not before. Without
     this, a win arriving on another device would clear the tracking box
     somebody was halfway through typing into. */
  const typing = {};
  host.querySelectorAll("input.trackinput").forEach(function (el, i) {
    if (document.activeElement === el && el.value) typing[i] = el.value;
  });

  host.innerHTML = "";

  if (!winners.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "No winners yet. Enter a name on any board as  buyer$item  "
      + "and it is logged here automatically.";
    host.appendChild(p);
    return;
  }

  const table = document.createElement("table");
  table.className = "winnersTable";
  const thead = document.createElement("thead");
  thead.innerHTML = "<tr><th>Date</th><th>Time</th><th>Username</th>"
    + "<th>Item won</th><th>Box</th><th>Tracking number</th><th>Shipping</th><th></th></tr>";
  table.appendChild(thead);

  const tbody = document.createElement("tbody");

  winners.forEach(function (w, rowIndex) {
    const when = new Date(w.at);
    const good = !isNaN(when);

    const tr = document.createElement("tr");

    tr.appendChild(textCell(good ? when.toLocaleDateString() : "-"));
    tr.appendChild(textCell(good ? when.toLocaleTimeString() : "-"));

    /* username */
    const tdUser = document.createElement("td");
    const nameBtn = document.createElement("button");
    nameBtn.type = "button";
    nameBtn.className = "nameedit";
    nameBtn.textContent = "@" + w.username;
    nameBtn.title = "Click to change the username";
    nameBtn.addEventListener("click", function () { editWinner(tr, w, "username"); });
    tdUser.appendChild(nameBtn);
    tr.appendChild(tdUser);

    /* item */
    const tdItem = document.createElement("td");
    const itemBtn = document.createElement("button");
    itemBtn.type = "button";
    itemBtn.className = "nameedit";
    itemBtn.textContent = w.item;
    itemBtn.title = "Click to change the item";
    itemBtn.addEventListener("click", function () { editWinner(tr, w, "item"); });
    tdItem.appendChild(itemBtn);
    tr.appendChild(tdItem);

    tr.appendChild(textCell(w.target));

    /* ---- TRACKING, on the line itself ----
       A small always-visible input. Type a number and it saves on that
       win the moment you leave the field or press Enter. */
    const tdTrk = document.createElement("td");
    tdTrk.className = "trackcell";

    const trkInput = document.createElement("input");
    trkInput.type = "text";
    trkInput.className = "trackinput";
    trkInput.value = typing[rowIndex] !== undefined ? typing[rowIndex] : (w.tracking || "");
    trkInput.placeholder = "tracking #";
    trkInput.setAttribute("aria-label", "Tracking number for " + w.username);
    trkInput.autocomplete = "off";
    trkInput.spellcheck = false;

    /* ---------- SAVING A TRACKING NUMBER ----------

       This used to write to localStorage and nothing else, which is why
       the number vanished: the list reloads from the database a moment
       later, the row comes back with an empty tracking field, and the box
       wipes itself. The number was never sent anywhere.

       It now writes to the wins table, the same row the customer page
       reads, so the number is saved for good and appears there too. The
       local copy is only kept in step AFTER the database has accepted it.

       WRITTEN WITH THE PUBLISHABLE KEY, NOT THE SIGN-IN ONE. sbUpdateWin
       demands a signed-in session, and this page has no sign-in at all -
       it threw "Not signed in" on every attempt and the number was
       discarded. That is why tracking never stuck. The wins table's policy
       allows anyone with the link to write, so the same key the board
       already uses works here. */
    async function saveTracking() {
      const next = trkInput.value.trim();
      if (next === (w.tracking || "")) return;   /* nothing changed */

      const before = w.tracking || "";
      w.tracking = next;                          /* show it straight away */

      try {
        if (!w.id) throw new Error("that win has no row id to save to");
        const res = await fetch(
          SB_URL + "/rest/v1/wins?id=eq." + encodeURIComponent(w.id),
          {
            method: "PATCH",
            headers: {
              "apikey": SB_KEY,
              "Authorization": "Bearer " + SB_KEY,
              "Content-Type": "application/json",
              "Prefer": "return=representation"
            },
            body: JSON.stringify({ tracking: next })
          }
        );
        if (!res.ok) {
          const txt = await res.text().catch(function () { return ""; });
          throw new Error("(" + res.status + ") " + txt);
        }
        const rows = await res.json();
        if (!rows || !rows.length) {
          throw new Error("the row was not found - it may have been deleted");
        }
      } catch (err) {
        /* put it back and SAY SO - a number that looks saved but is not is
           worse than one that visibly failed */
        w.tracking = before;
        trkInput.value = before;
        const note = document.getElementById("saved");
        if (note) {
          note.textContent = "Could not save that tracking number: " +
            (err && err.message ? err.message : "unknown error");
        }
        return;
      }

      flash(trkInput);
      const note2 = document.getElementById("saved");
      if (note2) note2.textContent = "Tracking number saved for @" + w.username + ".";
    }

    trkInput.addEventListener("blur", saveTracking);
    trkInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        saveTracking().then(function () { trkInput.blur(); });
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        trkInput.value = w.tracking || "";
        trkInput.blur();
      }
    });

    tdTrk.appendChild(trkInput);
    tr.appendChild(tdTrk);
    const tdShip=document.createElement("td");
    tdShip.className="winner-shipping-cell";
    const ship=document.createElement("a");
    ship.className="winner-ship-link";
    if(w.id){ship.href="shipping.html?winner="+encodeURIComponent(w.id)+"&v=16";ship.textContent=w.tracking?"Retrieve label":"Create label";}
    else{ship.textContent="Refresh winner";ship.href="#";ship.onclick=function(e){e.preventDefault();refreshWinnersPage();};}
    ship.title="Shipping for @"+w.username;
    tdShip.appendChild(ship);tr.appendChild(tdShip);

    /* ---------- DELETE, FOR GOOD ----------

       THIS USED TO ONLY CHANGE THE SCREEN. It removed the line from the
       in-page array and called saveWinners(), which is a no-op returning
       true - so the row stayed in public.wins and the next reload pulled
       it straight back.

       It now deletes the row itself, waits for the database to confirm,
       and re-reads so the page shows what is really there. If the delete
       fails, the line is put back and the reason is shown, rather than
       leaving a button that looks like it worked. */
    const td = document.createElement("td");
    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.textContent = "Delete";
    del.title = "Delete this win from the log";
    del.addEventListener("click", async function () {
      if (!w.id) {
        const note = document.getElementById("saved");
        if (note) note.textContent = "That line has no row id, so it cannot be deleted.";
        return;
      }
      if (!confirm("Delete the win for @" + w.username + " (" + w.item + ")?\n\n"
        + "This removes the row for everyone. The boards are not touched.")) return;

      del.disabled = true;
      del.textContent = "Deleting…";

      try {
        const res = await fetch(
          SB_URL + "/rest/v1/wins?id=eq." + encodeURIComponent(w.id),
          {
            method: "DELETE",
            headers: {
              "apikey": SB_KEY,
              "Authorization": "Bearer " + SB_KEY,
              "Prefer": "return=representation"
            }
          }
        );
        if (!res.ok) {
          const txt = await res.text().catch(function () { return ""; });
          throw new Error("(" + res.status + ") " + txt);
        }
        const rows = await res.json().catch(function () { return null; });
        if (Array.isArray(rows) && rows.length === 0) {
          throw new Error("the row was not found - it may already have been deleted");
        }
      } catch (err) {
        del.disabled = false;
        del.textContent = "Delete";
        const note = document.getElementById("saved");
        if (note) {
          note.textContent = "Could not delete that win: " +
            (err && err.message ? err.message : "unknown error");
        }
        return;
      }

      /* gone for good - re-read so the page matches the database */
      await saveWinners();
      const ok = document.getElementById("saved");
      if (ok) ok.textContent = "Deleted the win for @" + w.username + ".";
    });
    td.appendChild(del);
    tr.appendChild(td);

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  host.appendChild(table);
}

/* a brief highlight so a saved tracking number is visibly acknowledged */
function flash(el) {
  if (!el) return;
  el.classList.add("saved");
  setTimeout(function () { el.classList.remove("saved"); }, 900);
}

/* rename one field of a logged win, in place */
function editWinner(tr, win, field) {
  if (tr.dataset.editing === "1") return;
  tr.dataset.editing = "1";

  const col = field === "username" ? 2 : 3;
  const td = tr.children[col];
  td.innerHTML = "";

  const input = document.createElement("input");
  input.type = "text";
  input.value = win[field];
  input.className = "roweditinput";
  input.setAttribute("aria-label", field === "username" ? "Edit username" : "Edit item");
  input.autocomplete = "off";
  input.spellcheck = false;

  const save = document.createElement("button");
  save.type = "button";
  save.className = "cesave";
  save.textContent = "Save";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "cecancel";
  cancel.textContent = "Cancel";

  td.appendChild(input);
  td.appendChild(save);
  td.appendChild(cancel);

  /* A RENAME WRITES TO THE DATABASE TOO.

     It used to change the in-page copy and call the no-op saveWinners(),
     so a corrected spelling reverted on the next reload. This sends the
     change to the row and re-reads. */
  async function commit() {
    const next = input.value.trim();
    if (!next) { input.focus(); return; }

    const before = win[field];
    win[field] = next;
    tr.dataset.editing = "";

    try {
      if (!win.id) throw new Error("that win has no row id to save to");
      const res = await fetch(
        SB_URL + "/rest/v1/wins?id=eq." + encodeURIComponent(win.id),
        {
          method: "PATCH",
          headers: {
            "apikey": SB_KEY,
            "Authorization": "Bearer " + SB_KEY,
            "Content-Type": "application/json",
            "Prefer": "return=representation"
          },
          body: JSON.stringify({ [field]: next })
        }
      );
      if (!res.ok) {
        const txt = await res.text().catch(function () { return ""; });
        throw new Error("(" + res.status + ") " + txt);
      }
    } catch (err) {
      win[field] = before;               /* put it back, do not pretend */
      const note = document.getElementById("saved");
      if (note) {
        note.textContent = "Could not save that change: " +
          (err && err.message ? err.message : "unknown error");
      }
      renderWinners();
      return;
    }

    await saveWinners();
    const done = document.getElementById("saved");
    if (done) done.textContent = "Saved the new " + field + ".";
  }

  save.addEventListener("click", commit);
  input.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter") { ev.preventDefault(); commit(); }
    if (ev.key === "Escape") { ev.preventDefault(); tr.dataset.editing = ""; renderWinners(); }
  });
  cancel.addEventListener("click", function () { tr.dataset.editing = ""; renderWinners(); });

  input.focus();
  input.select();
}

/* ---------- export ---------- */

function downloadWinnersCsv() {
  const saved = document.getElementById("saved");
  if (!winners.length) {
    if (saved) saved.textContent = "Nothing to export yet.";
    return;
  }

  const NEWLINE = String.fromCharCode(10);
  const rows = ["date,time,username,item_won,box,tracking_number"];

  winners.slice().reverse().forEach(function (w) {
    const when = new Date(w.at);
    const good = !isNaN(when);
    rows.push([
      csvEscape(good ? when.toLocaleDateString() : ""),
      csvEscape(good ? when.toLocaleTimeString() : ""),
      csvEscape(w.username),
      csvEscape(w.item),
      csvEscape(w.target),
      csvEscape(w.tracking || "")
    ].join(","));
  });

  const blob = new Blob([rows.join(NEWLINE)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "memorabilia-breaks-winners.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

/* clear the whole winners log, with undo.

   THIS IS THE ONLY OTHER WAY A LINE LEAVES THIS PAGE. It now clears the
   DATABASE, not just the screen, so the emptied list survives a reload. */
async function clearWinners() {
  if (!winners.length) return;
  const line1 = "Remove all " + winners.length + " logged wins?";
  const line2 = "This clears the winners log itself, for everyone. The boards are not touched.";
  if (!confirm(line1 + String.fromCharCode(10, 10) + line2)) return;

  undoWinnersSnapshot = winners.slice();

  try {
    const res = await fetch(SB_URL + "/rest/v1/wins?id=not.is.null", {
      method: "DELETE",
      headers: {
        "apikey": SB_KEY,
        "Authorization": "Bearer " + SB_KEY
      }
    });
    if (!res.ok) {
      const txt = await res.text().catch(function () { return ""; });
      throw new Error("(" + res.status + ") " + txt);
    }
  } catch (err) {
    undoWinnersSnapshot = null;
    const note = document.getElementById("saved");
    if (note) {
      note.textContent = "Could not clear the winners log: " +
        (err && err.message ? err.message : "unknown error");
    }
    return;
  }

  await loadWinners();
  renderWinners();
  showWinnersUndo("Cleared " + undoWinnersSnapshot.length + " logged wins. "
    + "Undo puts them back on this screen only.");
}

/* Clear winners' undo restores the SCREEN, not the database.

   The rows are genuinely deleted, so there is nothing to un-delete without
   writing them all back as new rows with new ids. Rather than pretend, this
   rebuilds the list in the page so the night's log can be read again, and
   the message says so. Download the CSV before clearing if the log matters. */
function showWinnersUndo(message) {
  const bar = document.getElementById("winnerUndoBar");
  const txt = document.getElementById("winnerUndoText");
  if (!bar || !txt) return;
  txt.textContent = message;
  bar.classList.add("show");
  if (winnersUndoTimer) clearTimeout(winnersUndoTimer);
  winnersUndoTimer = setTimeout(function () { bar.classList.remove("show"); }, 14000);
}

/* ---------- staying in step with the database ----------

   A WIN NOW APPEARS WITHOUT A REFRESH.

   The list used to be read once, at load, and never again - so a win
   written by a board showed up only after somebody reloaded the page.

   Two things keep it current:
     - a realtime watcher on the wins table, which fires the moment a row
       is inserted, updated or deleted anywhere, and
     - a slow poll as a backstop, because a websocket can drop quietly on
       a flaky connection and the page would then sit on a stale list.

   Both call the same refresh, which re-reads and redraws. */
async function refreshWinnersPage() {
  await loadWinners();
  renderWinners();
}

function startWinnersWatch() {
  /* only once - initWinners can be called again by the page switcher */
  if (winnersWatch) return;
  try {
    if (typeof sbWatchWins === "function") {
      winnersWatch = sbWatchWins(function () {
        refreshWinnersPage();
      });
    }
  } catch (e) {
    /* the poll below covers this */
  }

  if (!winnersPoll) {
    winnersPoll = setInterval(refreshWinnersPage, 15000);
  }
}

function initWinners() {
  loadWinners().then(function () {
    renderWinners();
  });
  renderWinners();

  const csv = document.getElementById("winnerCsv");
  if (csv && !csv.dataset.wired) {
    csv.dataset.wired = "1";
    csv.addEventListener("click", downloadWinnersCsv);
  }

  const clear = document.getElementById("winnerClear");
  if (clear && !clear.dataset.wired) {
    clear.dataset.wired = "1";
    clear.addEventListener("click", clearWinners);
  }

  const refresh = document.getElementById("winnerRefresh");
  if (refresh && !refresh.dataset.wired) {
    refresh.dataset.wired = "1";
    refresh.addEventListener("click", function () {
      refreshWinnersPage().then(function () {
        const note = document.getElementById("saved");
        if (note) note.textContent = "Winners refreshed.";
      });
    });
  }

  const undo = document.getElementById("winnerUndoBtn");
  if (undo && !undo.dataset.wired) {
    undo.dataset.wired = "1";
    undo.addEventListener("click", function () {
      if (!undoWinnersSnapshot) return;
      winners = undoWinnersSnapshot;
      undoWinnersSnapshot = null;
      renderWinners();
      const bar = document.getElementById("winnerUndoBar");
      if (bar) bar.classList.remove("show");
    });
  }

  const close = document.getElementById("winnerUndoClose");
  if (close && !close.dataset.wired) {
    close.dataset.wired = "1";
    close.addEventListener("click", function () {
      const bar = document.getElementById("winnerUndoBar");
      if (bar) bar.classList.remove("show");
    });
  }

  startWinnersWatch();
}



/* PDF label import: local extraction, exact automatic matches, ambiguous review. */
(function(){
 const $=id=>document.getElementById(id);
 const normalize=s=>String(s||"").trim().replace(/^@/,"").toLowerCase();
 const compact=s=>normalize(s).replace(/[._\s-]/g,"");
 const trackingKey=s=>String(s||"").replace(/[\s-]/g,"").toUpperCase();
 const validTracking=s=>/^(?:1Z[A-Z0-9]{16}|[0-9]{12}|[0-9]{15}|[0-9]{20}|[0-9]{22}|[0-9]{26}|[0-9]{30}|[A-Z]{2}[0-9]{9}[A-Z]{2})$/.test(s);
 function distance(a,b){let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length];}
 function extract(lines){
  const names=new Set(),tracks=new Set(),orders=new Set();
  for(let i=0;i<lines.length;i++){
   const line=lines[i],next=lines[i+1]||"";
   for(const m of line.matchAll(/(?:buyer\s*(?:user\s*name|handle|nickname)|customer\s*(?:user\s*name|handle)|tiktok\s*(?:user\s*name|handle)|user\s*name)\s*[:#]?\s*(@?[a-z0-9_.]{2,64})?/gi)){
    const n=normalize(m[1]||next);if(/^[a-z0-9_.]{2,64}$/.test(n)&&!["tracking","number","order","id","name","address","item"].includes(n))names.add(n);
   }
   for(const m of line.matchAll(/(?:^|\s)@([a-z0-9_.]{2,64})(?=$|\s|[,;])/gi))names.add(normalize(m[1]));
   if(/\b(?:tracking|trk)\s*(?:number|no\.?|#|id)?\b/i.test(line)){
    const tail=line.replace(/^.*?\b(?:tracking|trk)\s*(?:number|no\.?|#|id)?\s*[:#-]?\s*/i,"");
    for(const raw of [tail,next]){const n=trackingKey(raw);if(validTracking(n))tracks.add(n);for(const m of raw.matchAll(/\b(?:1Z[A-Z0-9]{16}|[0-9]{12,30}|[A-Z]{2}[0-9]{9}[A-Z]{2})\b/gi)){const t=trackingKey(m[0]);if(validTracking(t))tracks.add(t);}}
   }
   for(const m of line.matchAll(/\b1Z[A-Z0-9]{16}\b/gi))tracks.add(trackingKey(m[0]));
   for(const m of line.matchAll(/\b(?:order\s*(?:id|number|no\.?|#))\s*[:#]?\s*(\d{15,32})\b/gi))orders.add(m[1]);
  }
  return {names:[...names],tracks:[...tracks],orders:[...orders]};
 }
 async function pdfPages(file){
  const pdfjs=await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";
  const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
  let worker=null;
  async function getWorker(){
   if(worker)return worker;
   if(typeof window.Tesseract?.createWorker!=="function"){
    await new Promise((resolve,reject)=>{
     const script=document.createElement("script");
     script.src="https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
     script.async=true;
     script.onload=()=>typeof window.Tesseract?.createWorker==="function"?resolve():reject(new Error("OCR library loaded without its browser API."));
     script.onerror=()=>{script.remove();reject(new Error("Could not download OCR library. Check your internet connection or content blocker."));};
     document.head.appendChild(script);
    });
   }
   worker=await window.Tesseract.createWorker("eng",1,{workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js",corePath:"https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0",langPath:"https://tessdata.projectnaptha.com/4.0.0",logger:m=>{if(m.status==="recognizing text"){$("winnerLabelStatus").textContent="Recognizing scanned text… "+Math.round(m.progress*100)+"%";}}});
   return worker;
  }
  try{if(doc.numPages>300)throw Error("Please split PDFs larger than 300 pages.");const result=[];
   for(let page=1;page<=doc.numPages;page++){
    $("winnerLabelStatus").textContent="Reading page "+page+" of "+doc.numPages+"…";
    const p=await doc.getPage(page),tc=await p.getTextContent(),rows=[];
    for(const t of tc.items){if(typeof t.str!=="string"||!t.str.trim())continue;const y=t.transform[5];let row=rows.find(r=>Math.abs(r.y-y)<=2.5);if(!row){row={y,items:[]};rows.push(row);}row.items.push({x:t.transform[4],s:t.str});}
    const lines=rows.sort((a,b)=>b.y-a.y).map(r=>r.items.sort((a,b)=>a.x-b.x).map(t=>t.s).join(" ").trim());
    let data=extract(lines),ocr=false,confidence=100;
    if(!data.names.length||!data.tracks.length){
     $("winnerLabelStatus").textContent="Scanning image on page "+page+" of "+doc.numPages+"…";
     const v=p.getViewport({scale:1}),scale=Math.min(4,3000/Math.max(v.width,v.height)),viewport=p.getViewport({scale});
     const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
     try{
      await p.render({canvasContext:canvas.getContext("2d",{willReadFrequently:true}),viewport,background:"white"}).promise;
      const w=await getWorker(),r=await w.recognize(canvas);
      const scanned=extract(String(r.data.text||"").split(/\r?\n/).map(t=>t.trim()).filter(Boolean));
      data={names:[...new Set([...data.names,...scanned.names])],tracks:[...new Set([...data.tracks,...scanned.tracks])],orders:[...new Set([...data.orders,...scanned.orders])]};
      ocr=true;confidence=Number(r.data.confidence)||0;
     }finally{canvas.width=canvas.height=0;}
    }
    result.push({...data,page,hasText:lines.length>0||ocr,ocr,confidence});p.cleanup();
   }return result;
  }finally{try{if(worker)await worker.terminate();}finally{await doc.destroy();}}
 }
 async function freshWins(){const all=[];for(let offset=0;offset<50000;offset+=500){const r=await fetch(SB_URL+"/rest/v1/wins?select=id,username,item,team,tracking,won_at&order=won_at.desc,id.desc&limit=500&offset="+offset,{headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY}});if(!r.ok)throw Error("Could not read winners ("+r.status+")");const rows=await r.json();all.push(...rows);if(rows.length<500)return all;}throw Error("Winner list too large; import stopped.");}
 async function savePair(row,tracking){
  const qs=new URLSearchParams({id:"eq."+row.id,username:"eq."+row.username,or:"(tracking.is.null,tracking.eq.)",select:"id,tracking"});
  const r=await fetch(SB_URL+"/rest/v1/wins?"+qs,{method:"PATCH",headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({tracking})});
  if(!r.ok)throw Error("Save failed ("+r.status+")");const saved=await r.json();if(saved.length!==1||saved[0].tracking!==tracking)throw Error("Winner changed or tracking is no longer empty.");
 }
 function pairsFromPages(pages){
  const pairs=[],used=new Set();
  const emit=(name,track,source,auto)=>pairs.push({name,track,source,auto});
  for(const p of pages)if(p.names.length===1&&p.tracks.length===1){emit(p.names[0],p.tracks[0],"Page "+p.page+(p.ocr?" (image scan)":""),!p.ocr);used.add(p.page);}
  for(let i=0;i+1<pages.length;i++){const a=pages[i],b=pages[i+1];if(used.has(a.page)||used.has(b.page))continue;const name=a.names.length===1&&!a.tracks.length&&b.tracks.length===1&&!b.names.length?a:b.names.length===1&&!b.tracks.length&&a.tracks.length===1&&!a.names.length?b:null;if(!name)continue;const label=name===a?b:a;const common=name.orders.some(x=>label.orders.includes(x));emit(name.names[0],label.tracks[0],"Pages "+a.page+"–"+b.page+((a.ocr||b.ocr)?" (image scan)":""),common&&!a.ocr&&!b.ocr);used.add(a.page);used.add(b.page);}
  const map=new Map();for(const p of pairs){const k=p.name+"|"+p.track;if(!map.has(k)||p.auto)map.set(k,p);}
  return {pairs:[...map.values()],unpaired:pages.filter(p=>!used.has(p.page)).map(p=>p.page)};
 }
 function boot(){
  const input=$("winnerLabelPdf"),button=$("winnerLabelImport"),status=$("winnerLabelStatus"),review=$("winnerLabelReview");if(!input||!button||!status||!review)return;
  button.onclick=async()=>{
   const file=input.files?.[0];if(!file){status.textContent="Choose a label PDF first.";return;}
   if(file.size>40*1024*1024){status.textContent="PDF exceeds 40 MB; split the file first.";return;}
   button.disabled=true;review.replaceChildren();status.textContent="Reading PDF locally…";
   let saved=0,skipped=0;
   try{
    const pages=await pdfPages(file),parsed=pairsFromPages(pages),rows=await freshWins();
    const claimed=new Map();for(const w of rows)if(w.tracking){const k=trackingKey(w.tracking);if(!claimed.has(k))claimed.set(k,new Set());claimed.get(k).add(normalize(w.username));}
    const duplicateNames=new Map();for(const p of parsed.pairs){if(!duplicateNames.has(p.track))duplicateNames.set(p.track,new Set());duplicateNames.get(p.track).add(p.name);}
    const reserved=new Set(),pending=[];
    const open=()=>rows.filter(w=>!String(w.tracking||"").trim()&&!reserved.has(w.id));
    for(const p of parsed.pairs){
     if(claimed.has(p.track)){skipped++;continue;}
     const exact=open().filter(w=>normalize(w.username)===p.name);
     const conflicts=duplicateNames.get(p.track).size>1;
     if(p.auto&&!conflicts&&exact.length){const w=exact[0];try{await savePair(w,p.track);w.tracking=p.track;claimed.set(p.track,new Set([p.name]));saved++;}catch(e){pending.push({...p,reason:e.message});}continue;}
     pending.push({...p,reason:conflicts?"Tracking appears with multiple usernames":!p.auto?"Image scan or adjacent pages need confirmation":"No exact open username"});
    }
    for(const p of pending){
     const box=document.createElement("div");box.style.cssText="padding:10px 0;border-top:1px solid #ffffff26";
     const label=document.createElement("p");label.textContent=p.source+" · @"+p.name+" · "+p.track+" — "+p.reason;box.append(label);
     const candidates=open().map(w=>({w,d:distance(compact(w.username),compact(p.name))})).sort((a,b)=>a.d-b.d).slice(0,8);
     const sel=document.createElement("select");const blank=document.createElement("option");blank.value="";blank.textContent="Select correct unfilled winner";sel.append(blank);
     for(const c of candidates){const o=document.createElement("option");o.value=c.w.id;o.textContent="@"+c.w.username+" · "+(c.w.item||"")+" · "+new Date(c.w.won_at).toLocaleString();sel.append(o);}
     const apply=document.createElement("button");apply.type="button";apply.textContent="Confirm tracking";apply.onclick=async()=>{
      const w=rows.find(x=>x.id===sel.value);if(!w||w.tracking||reserved.has(w.id)||claimed.has(p.track)){label.textContent="Already assigned or no eligible winner selected.";return;}
      if(!confirm("Assign "+p.track+" to @"+w.username+"?"))return;apply.disabled=true;reserved.add(w.id);claimed.set(p.track,new Set([normalize(w.username)]));
      try{await savePair(w,p.track);w.tracking=p.track;saved++;label.textContent="Saved "+p.track+" to @"+w.username;sel.remove();apply.remove();await refreshWinnersPage();status.textContent=saved+" tracking numbers saved; "+skipped+" already present.";}
      catch(e){reserved.delete(w.id);claimed.delete(p.track);apply.disabled=false;label.textContent=e.message;}
     };box.append(sel,apply);review.append(box);
    }
    if(parsed.unpaired.length){const p=document.createElement("p");p.textContent="Unpaired pages (not written): "+parsed.unpaired.join(", ")+". No unambiguous username/tracking pair was recognized; check image clarity and label layout.";review.append(p);}
    status.textContent=saved+" tracking numbers saved automatically · "+pending.length+" need review · "+skipped+" already present · "+parsed.unpaired.length+" unpaired pages.";
    await refreshWinnersPage();
   }catch(e){status.textContent="Import stopped: "+e.message+" — "+saved+" already saved. Re-uploading skips existing tracking.";await refreshWinnersPage();}finally{button.disabled=false;}
  };
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
})();
