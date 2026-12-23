"use strict";
/* Bayazit Mogel-Check – Oberfläche, Speicher und Datenabruf. Die Rechenlogik steht in logik.js */
const OFF = "https://world.openfoodfacts.org";
const PRICES = "https://prices.openfoodfacts.org/api/v1";
const SUCHE = "https://search.openfoodfacts.org/search";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const arr = a => Array.isArray(a) ? a : [];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const kurz = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const zahl = (n, d) => n.toLocaleString("de-DE", {maximumFractionDigits: d});
const fmtDate = t => new Date(t).toLocaleDateString("de-DE", {day:"2-digit", month:"2-digit", year:"numeric"});
const fmtMonat = t => new Date(t).toLocaleDateString("de-DE", {month:"2-digit", year:"numeric"});
const fmtEur = n => n.toLocaleString("de-DE", {style:"currency", currency:"EUR"});
const fmtPct = n => (n > 0 ? "+" : n < 0 ? "−" : "") + zahl(Math.abs(n), 1) + " %";
const heute = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const istCode = c => /^\d{8,14}$/.test(c || "");
const gross = s => s.charAt(0).toUpperCase() + s.slice(1);
const schlaf = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Speicher (nur dieses Gerät) ---------- */
function load(k, def){ try{ return JSON.parse(localStorage.getItem(k)) ?? def; }catch(e){ return def; } }
/* Ist der Speicher voll, werden nur nachladbare Daten gelöscht – nie eigene Einträge */
const NACHLADBAR = /^(rv_|p_)/;
function save(k, v){
  const s = JSON.stringify(v);
  try{ localStorage.setItem(k, s); return true; }catch(e){}
  try{ Object.keys(localStorage).filter(x => NACHLADBAR.test(x) && x !== k).forEach(x => localStorage.removeItem(x)); localStorage.setItem(k, s); return true; }catch(e){ return false; }
}
try{ Object.keys(localStorage).filter(k => /^(rev_|hist_)/.test(k)).forEach(k => localStorage.removeItem(k)); }catch(e){} // Reste der alten Fassung
const eigeneVon = code => arr(load("own_" + code, [])).filter(x => x && isFinite(x.date) && (+x.price > 0 || x.qm));
const merkliste = () => arr(load("merk", [])).filter(x => x && istCode(x.code));
const zuletzt = () => arr(load("recent", [])).filter(x => x && istCode(x.code));

/* ---------- Abfragetempo: Open Food Facts erlaubt 15 Produktabfragen pro Minute ----------
   Vorrat von 9 Abfragen, alle 4,2 Sekunden kommt eine dazu. Zwei bleiben für neue Suchen reserviert. */
const TEMPO = {max: 9, takt: 4200};
let vorrat = load("tempo", null);
if(!vorrat || !(vorrat.t <= Date.now()) || !(vorrat.n >= 0)) vorrat = {n: TEMPO.max, t: Date.now()};
async function platz(eilig, nochGewollt){
  for(;;){
    if(nochGewollt && !nochGewollt()) return false;
    const jetzt = Date.now();
    vorrat.n = Math.min(TEMPO.max, vorrat.n + (jetzt - vorrat.t) / TEMPO.takt); vorrat.t = jetzt;
    if(vorrat.n >= (eilig ? 1 : 3)){ vorrat.n--; save("tempo", vorrat); return true; }
    await schlaf(350);
  }
}
class Fehler extends Error{ constructor(art, text){ super(text); this.art = art; } }
async function hole(url){
  const ab = new AbortController(), t = setTimeout(() => ab.abort(), 15000);
  let r;
  try{ r = await fetch(url, {signal: ab.signal}); }
  catch(e){ throw new Fehler("netz", navigator.onLine === false ? "Kein Internet. Bitte Verbindung prüfen." : "Die Datenbank antwortet gerade nicht. Bitte gleich nochmal versuchen."); }
  finally{ clearTimeout(t); }
  if(r.status === 429) throw new Fehler("voll", "Die Datenbank ist gerade ausgelastet. Bitte in einer Minute nochmal versuchen.");
  if(!r.ok && r.status !== 404) throw new Fehler("server", "Die Datenbank hat gerade eine Störung (" + r.status + "). Bitte später nochmal versuchen.");
  try{ return {url: r.url, status: r.status, j: await r.json()}; }catch(e){ throw new Fehler("server", "Die Datenbank hat eine unlesbare Antwort geschickt. Bitte später nochmal versuchen."); }
}
async function holeProdukt(pfad, eilig, gewollt, basis = OFF){
  for(let v = 1; ; v++){
    if(!await platz(eilig, gewollt)) return null;
    try{ return await hole(basis + pfad); }
    catch(e){
      if(e.art !== "voll" || v >= 4) throw e;
      vorrat = {n: 0, t: Date.now()};
      await schlaf(TEMPO.takt * v);
    }
  }
}

/* ---------- Open Food Facts und Schwester-Datenbanken (Drogerie, Haushalt, Tierfutter) ---------- */
const FELDER = "code,product_name,product_name_de,brands,quantity,image_front_small_url,ingredients_text_de,ingredients_text,lang,nutriments,nutriscore_grade,allergens_tags,additives_tags,rev,created_t,last_modified_t,product_type";
const HOST = /^https:\/\/world\.open(food|beauty|products|petfood)facts\.org$/;
const ART = {beauty: "Drogerie & Kosmetik", product: "Haushalt & Sonstiges", petfood: "Tierfutter"};
async function ladeProdukt(code, eilig = true, gewollt){
  const a = await holeProdukt(`/api/v2/product/${code}?fields=${FELDER}&product_type=all`, eilig, gewollt);
  if(!a || a.j.status !== 1 || !a.j.product) return null;
  const p = a.j.product, h = new URL(a.url).origin;
  p._basis = HOST.test(h) ? h : OFF;
  return p;
}
const nameVon = p => kurz(p.product_name_de || p.product_name, 150) || "Unbekanntes Produkt";
const markeVon = p => kurz(Array.isArray(p.brands) ? p.brands.map(b => String(b).replace(/^\w\w:/, "").replace(/-/g, " ").replace(/(^|\s)\S/g, c => c.toUpperCase())).join(", ") : p.brands, 80);
const safeImg = u => typeof u === "string" && /^https:\/\/(images|static)\.open(food|beauty|products|petfood)facts\.org\//.test(u) ? u : null;
const bild = u => safeImg(u) ? `<img class="bild" src="${esc(u)}" alt="" loading="lazy">` : `<span class="bild" aria-hidden="true">📦</span>`;

/* Alte Versionen: Speicher {r:{Nummer:[Menge, Zeit, Zutaten-Nr]}, z:[Zutatentexte]} */
function versionen(code){
  const c = load("rv_" + code, null) || {}, r = c.r && typeof c.r === "object" ? c.r : {}, z = arr(c.z), out = {};
  for(const n in r) if(Array.isArray(r[n])) out[n] = {n: +n, q: r[n][0], t: r[n][1], z: z[r[n][2]] || null};
  return out;
}
function merkeVersion(code, v){
  const c = load("rv_" + code, null) || {}; c.r = c.r || {}; c.z = arr(c.z);
  let i = null;
  if(v.z){ i = c.z.indexOf(v.z); if(i < 0) i = c.z.push(v.z) - 1; }
  c.r[v.n] = [v.q, v.t, i]; c.u = Date.now();
  save("rv_" + code, c);
}
const alsVersion = (n, p) => ({n, q: kurz(p.quantity, 120) || null, t: +p.last_modified_t || null, z: kurz(p.ingredients_text_de, 3000) || null});

async function ladePreise(code){
  const {j} = await hole(`${PRICES}/prices?product_code=${code}&order_by=-date&size=100`);
  return arr(j.items).filter(x => x && x.currency === "EUR" && +x.price > 0 && +x.price < 10000 && !isNaN(new Date(x.date))).map(x => ({
    date: new Date(x.date).getTime(), price: +x.price, angebot: !!x.price_is_discounted, land: String(x.location?.osm_address_country_code || "").toUpperCase(),
    shop: kurz([x.location?.osm_name, x.location?.osm_address_city].filter(Boolean).join(", "), 80) || "Laden unbekannt"
  }));
}

/* ---------- Seitenwechsel: #Barcode = Produkt, sonst Startseite ---------- */
let akt = null, lauf = 0;
function oeffne(code){ if(location.hash === "#" + code) zeige(code); else location.hash = code; }
function route(){
  const m = location.hash.match(/^#(\d{8,14})$/);
  stoppScan();
  if(m) zeige(m[1]);
  else{ lauf++; akt = null; $("#result").innerHTML = ""; $("#start").hidden = false; startseite(); }
}
function heim(){ $("#code").value = ""; $("#treffer").innerHTML = ""; history.pushState(null, "", location.pathname); route(); window.scrollTo(0, 0); }

const kasten = (titel, inhalt, acc = "blau", id = "") => `<section class="karte" style="--acc:var(--${acc})"${id ? ` id="${id}"` : ""}><h2>${titel}</h2>${inhalt}</section>`;
const zurueck = `<button class="knopf klein" type="button" data-tu="heim" style="margin-bottom:12px">‹ Übersicht</button>`;

async function zeige(code){
  const my = ++lauf, da = () => my === lauf;
  akt = null;
  $("#start").hidden = true; $("#treffer").innerHTML = ""; $("#code").value = code;
  $("#result").innerHTML = zurueck + `<section class="karte"><p style="margin:0" role="status">Suche Produkt …</p></section>`;
  let p = null, alt = null, fehler = null;
  try{ p = await ladeProdukt(code, true, da); }catch(e){ fehler = e; }
  if(!da()) return;
  if(fehler){
    const g = load("p_" + code, null);
    if(g && g.p){ p = g.p; alt = g.t; }
    else{ $("#result").innerHTML = zurueck + kasten("Nicht geladen", `<p>${esc(fehler.message || "Unbekannter Fehler")}</p><button class="knopf gold" type="button" data-tu="nochmal">Nochmal versuchen</button>`, "rot"); akt = {code}; return; }
  }
  const eigen = load("eigen_" + code, null);
  if(!p && eigen && eigen.name) p = {product_name: kurz(eigen.name, 150), brands: "", _eigen: true};
  if(!p){
    akt = {code};
    $("#result").innerHTML = zurueck + kasten("Nicht gefunden", `<p>Der Barcode <b class="zahl">${esc(code)}</b> ist noch in keiner der Datenbanken.</p>
      <form id="neuForm"><label class="kicker" for="neuName">Selbst anlegen</label><div class="zeile"><input id="neuName" maxlength="100" placeholder="Name des Produkts" required><button class="knopf gold">Anlegen</button></div></form>
      <p class="leise">Danach kannst du Preis und Füllmenge eintragen. Der Eintrag bleibt auf diesem Gerät. Für alle sichtbar wird das Produkt, wenn du es mit der Open-Food-Facts-App fotografierst.</p>`, "orange");
    return;
  }
  if(!alt && !p._eigen) merkeProdukt(code, p);
  const maxRev = p._eigen ? 0 : Math.min(Math.max(parseInt(p.rev, 10) || 0, 0), 5000);
  akt = {code, p, name: nameVon(p), cur: Logik.parseQty(p.quantity), op: null, opFehler: false, maxRev, laedt: false, stopp: false};
  const m = merkliste().find(x => x.code === code);
  const neues = m ? vergleiche(m, p).concat(arr(m.chg)) : [];
  merkeZuletzt(code, p);
  if(m && !alt) aktualisiereMerk(code, p, []);
  baueProdukt(alt, [...new Set(neues)]);
  if(alt) akt.stopp = true;
  if(p._eigen){ akt.op = []; zeichne(); return; }
  if(maxRev && !alt) merkeVersion(code, alsVersion(maxRev, p));
  zeichne();
  ladePreise(code).then(x => { if(da()){ akt.op = x; zeichne(); } }, () => { if(da()){ akt.op = []; akt.opFehler = true; zeichne(); } });
  if(!alt) ladeVerlauf(my);
}

function merkeProdukt(code, p){
  // nur die letzten 20 Produkte für offline behalten
  const alle = Object.keys(localStorage).filter(k => k.startsWith("p_")).map(k => [k, (load(k, {}) || {}).t || 0]).sort((a, b) => b[1] - a[1]);
  alle.slice(19).forEach(([k]) => { if(k !== "p_" + code){ localStorage.removeItem(k); localStorage.removeItem("rv_" + k.slice(2)); } });
  save("p_" + code, {t: Date.now(), p});
}

async function ladeVerlauf(my){
  const a = akt, da = () => my === lauf && akt === a;
  if(!a.maxRev || a.laedt) return;
  a.laedt = true; a.stopp = false;
  const nr = a.maxRev; let geladen = Object.keys(versionen(a.code)).length, pech = 0;
  try{
    for(;;){
      const bekannt = versionen(a.code), n = Logik.naechste(nr, bekannt);
      if(n === null || geladen > 90) break;
      a.anteil = Math.min(.95, geladen / Math.min(nr, 34)); zeichneVerlauf();
      try{
        const r = await holeProdukt(`/api/v2/product/${a.code}?rev=${n}&fields=quantity,last_modified_t,ingredients_text_de`, false, da, a.p._basis || OFF);
        if(!da() || !r) return;
        merkeVersion(a.code, alsVersion(n, r.j.product || {})); geladen++; pech = 0;
        zeichneAusVerlauf();
      }catch(e){ if(!da()) return; if(++pech >= 3){ a.stopp = true; break; } await schlaf(3000); }
    }
  }finally{ a.laedt = false; }
  if(da()) zeichne();
}

/* ---------- Produktseite ---------- */
const ALLERGENE = {"milk":"Milch","gluten":"Gluten","nuts":"Schalenfrüchte","peanuts":"Erdnüsse","soybeans":"Soja","eggs":"Eier","fish":"Fisch","crustaceans":"Krebstiere","celery":"Sellerie","mustard":"Senf","sesame-seeds":"Sesam","sulphur-dioxide-and-sulphites":"Sulfite","lupin":"Lupinen","molluscs":"Weichtiere"};
const NS = {a:["#038141","#fff"], b:["#85bb2f","#10240a"], c:["#fecb02","#2b2200"], d:["#ee8100","#241300"], e:["#d6330c","#fff"]};
const tagName = t => String(t || "").split(":").pop();
const eNummer = t => tagName(t).toUpperCase().replace(/^E(\d+)([A-H])?([IVX]+)?$/, (x, n, b, r) => "E" + n + (b ? b.toLowerCase() : "") + (r ? " (" + r.toLowerCase() + ")" : ""));
const zutatHtml = s => esc(kurz(s, 4000)).replace(/_([^_]{1,60})_/g, "<b>$1</b>").replace(/_/g, "");

function baueProdukt(alt, neues){
  const {p, name, code} = akt, ns0 = String(p.nutriscore_grade || "").toLowerCase(), ns = has(NS, ns0) ? NS[ns0] : null;
  const zus = arr(p.additives_tags).filter(x => typeof x === "string").slice(0, 40), zusE = zus.filter(a => !zus.some(b => b !== a && b.startsWith(a) && /[ivx]+$/.test(b.slice(a.length)))).map(eNummer);
  const all = arr(p.allergens_tags).filter(x => typeof x === "string").slice(0, 20).map(tagName);
  const text = p.ingredients_text_de || p.ingredients_text, art = has(ART, p.product_type || "") ? ART[p.product_type] : "";
  const essen = !art || p.product_type === "petfood";
  $("#result").innerHTML = zurueck + (alt ? `<div class="urteil" style="--acc:var(--orange);margin-bottom:14px"><strong>GESPEICHERTER STAND VOM ${fmtDate(alt)}</strong>Die Datenbank ist gerade nicht erreichbar. <button class="knopf klein" type="button" data-tu="nochmal">Nochmal versuchen</button></div>` : "") +
    (neues.length ? `<div class="urteil" style="--acc:var(--rot);margin-bottom:14px"><strong>SEIT DEM LETZTEN MAL GEÄNDERT</strong>${neues.map(esc).join("<br>")}</div>` : "") + `
  <section class="karte" style="--acc:var(--gold)">
      <div class="kopf">${bild(p.image_front_small_url)}<div class="text">
        <h1>${esc(name)}</h1><div class="leise" style="margin:0">${esc([markeVon(p), art, p._eigen ? "selbst angelegt" : ""].filter(Boolean).join(" · "))}</div>
        <div class="werte"><span>Füllmenge: <b id="fmJetzt"></b></span>${ns ? `<span>Nutri-Score <span class="ns" style="background:${ns[0]};color:${ns[1]}">${ns0.toUpperCase()}</span></span>` : ""}</div>
      </div></div>
      <div class="zeile um" style="margin-top:14px"><button class="knopf" id="btnMerk" type="button" data-tu="merken"></button><button class="knopf" type="button" data-tu="teilen">📤 Teilen</button></div>
      <div id="urteil" style="margin-top:14px"></div>
    </section>
  <div class="spalten"><div class="spalte">
    <section class="karte" style="--acc:var(--blau);order:1"><h2>Füllmenge</h2><div id="hist"></div></section>
    ${p._eigen ? "" : `<section class="karte" style="--acc:var(--orange);order:3"><h2>Zutaten</h2>
      ${text ? `<p style="margin-top:0">${zutatHtml(text)}</p>${!p.ingredients_text_de && p.lang !== "de" ? `<p class="leise">Diese Liste gibt es nur in einer anderen Sprache.</p>` : ""}` : `<p class="leise" style="margin-top:0">Keine Zutatenliste vorhanden.</p>`}
      ${all.length ? `<div class="leise">Allergene</div>${all.map(a => `<span class="tag">${esc(has(ALLERGENE, a) ? ALLERGENE[a] : a)}</span>`).join("")}` : ""}
      ${zusE.length ? `<div class="leise">Zusatzstoffe</div>${zusE.map(a => `<span class="tag">${esc(a)}</span>`).join("")}` : ""}
      <div id="zutHist"></div></section>`}
    </div><div class="spalte">
    <section class="karte" style="--acc:var(--lila);order:2"><h2>Preise</h2><div id="prices"></div>
      <form class="eingabe" id="preisForm">
        <h3>Aus dem Laden eintragen</h3>
        <label>Preis in €<input id="pPrice" inputmode="decimal" placeholder="2,49" maxlength="9"></label>
        <label>Füllmenge laut Packung<input id="pQty" placeholder="${esc(akt.cur ? Logik.qtyText(akt.cur) : "z. B. 500 g")}" maxlength="30"></label>
        <label>Laden<input id="pShop" placeholder="z. B. Rewe" maxlength="60" list="laeden"></label>
        <label>Datum<input id="pDate" type="date" value="${heute()}" max="${heute()}"></label>
        <datalist id="laeden">${[...new Set(arr(load("laeden", [])).concat(["ALDI","Lidl","Netto","Penny","Kaufland","REWE","EDEKA","Norma","dm","Rossmann"]))].slice(0, 25).map(x => `<option value="${esc(x)}">`).join("")}</datalist>
        <button class="knopf gold">Speichern</button><p class="leise" id="pMsg" role="status">Preis oder Füllmenge reicht auch allein.</p>
      </form>
    </section>
    ${essen && !p._eigen ? `<section class="karte" style="--acc:var(--gruen);order:4"><h2>Nährwerte</h2>${naehrwerte(p.nutriments || {})}</section>` : ""}
    <section class="karte" style="order:5"><p style="margin:0">Mogelpackung entdeckt? <a href="https://www.vzhh.de/mogelpackungsliste" target="_blank" rel="noopener">Bei der Verbraucherzentrale Hamburg melden</a></p>
      <p class="leise">Barcode ${esc(code)}${p.created_t ? " · in der Datenbank seit " + fmtDate(p.created_t * 1000) : ""}${p._basis ? ` · <a href="${esc(p._basis)}/product/${esc(code)}" target="_blank" rel="noopener">Eintrag ansehen</a>` : ""}</p></section>
  </div></div>`;
  merkKnopf();
}
function naehrwerte(n){
  const z = [["Energie","energy-kcal_100g","kcal"],["Fett","fat_100g","g"],["davon gesättigt","saturated-fat_100g","g"],["Kohlenhydrate","carbohydrates_100g","g"],["davon Zucker","sugars_100g","g"],["Ballaststoffe","fiber_100g","g"],["Eiweiß","proteins_100g","g"],["Salz","salt_100g","g"]]
    .filter(r => n[r[1]] !== undefined && n[r[1]] !== null && n[r[1]] !== "" && isFinite(+n[r[1]]))
    .map(([l, k, e]) => { const v = +n[k]; return `<tr><td>${l}</td><td>${v > 0 && v < .01 ? "< 0,01" : zahl(v, e === "kcal" ? 0 : v < 1 ? 2 : 1)} ${e}</td></tr>`; }).join("");
  return z ? `<div class="leise" style="margin:0 0 4px">je 100 g oder 100 ml</div><table>${z}</table>` : `<p class="leise" style="margin-top:0">Keine Nährwerte vorhanden.</p>`;
}

function rechne(){
  const v = Object.values(versionen(akt.code)).filter(x => x.n <= akt.maxRev);
  if(akt.p.quantity && !v.length) v.push(alsVersion(1, akt.p));
  const own = arr(load("own_" + akt.code, [])).map((x, idx) => ({...x, idx})).filter(x => x && isFinite(x.date) && (+x.price > 0 || x.qm));
  const eig = own.filter(x => x.qm).map(x => ({date: x.date, p: Logik.parseQty(x.qm)})).filter(x => x.p);
  akt.seg = Logik.verlauf(v, eig); akt.urteil = Logik.urteil(akt.seg); akt.zut = Logik.zutatVerlauf(v);
  const mit = (x, q, sicher) => { const g = Logik.grundpreis(+x.price, q); return {...x, price: +x.price, gp: g && g.wert, je: g && g.je, sicher}; };
  const E = own.filter(x => +x.price > 0).map(x => { const q = Logik.parseQty(x.qm); return mit({...x, eigen: true, land: "DE"}, q || Logik.parseQty(x.qty) || Logik.mengeAm(akt.seg, x.date, akt.cur), !!q); });
  const A = arr(akt.op).map(x => mit(x, Logik.mengeAm(akt.seg, x.date, akt.cur), false));
  const sort = L => L.sort((a, b) => b.date - a.date);
  akt.preise = sort(E.concat(A.filter(x => x.land === "DE"))); akt.ausland = sort(A.filter(x => x.land !== "DE")); akt.eigen = own;
}
function zeichne(){ if(!akt || !akt.p) return; rechne(); zeichneUrteil(); zeichneVerlauf(); zeichnePreise(); zeichneZutaten(); }
function zeichneAusVerlauf(){ const k = JSON.stringify([akt.seg, akt.zut]); rechne(); if(JSON.stringify([akt.seg, akt.zut]) !== k) { zeichneUrteil(); zeichnePreise(); zeichneZutaten(); } zeichneVerlauf(); }

function zeichneUrteil(){
  const u = akt.urteil, Q = Logik.qtyText, offen = akt.laedt || akt.stopp;
  const letzte = akt.seg[akt.seg.length - 1];
  $("#fmJetzt").textContent = letzte ? Q(letzte.p) : kurz(akt.p.quantity, 40) || "unbekannt";
  const T = {
    kleiner: () => ["rot", "WENIGER INHALT " + fmtPct(u.proz), `Von ${Q(u.ref.p)} auf ${Q(u.last.p)}${u.last.von ? ", erfasst ab " + fmtDate(u.last.von) : ""}. Bei gleichem Preis ist das eine versteckte Preiserhöhung von <b>${fmtPct(u.versteckt)}</b>.`],
    unklar: () => ["orange", "UNKLAR", `Zwischendurch waren ${Q(u.tief.p)} eingetragen, zuletzt wieder ${Q(u.last.p)}. Das kann eine Aktionsgröße oder ein Eingabefehler sein. Schau auf die Packung und trag die Menge unten ein.`],
    groesser: () => ["gruen", "MEHR INHALT " + fmtPct(u.proz), `Von ${Q(u.ref.p)} auf ${Q(u.last.p)}.`],
    gleich: () => ["gruen", offen ? "BISHER KEINE VERKLEINERUNG" : "KEINE VERKLEINERUNG GEFUNDEN", akt.seg.length && akt.seg[0].von ? `Seit ${fmtDate(akt.seg[0].von)} sind ${Q(u.last.p)} erfasst.` : `Erfasst sind ${Q(u.last.p)}.`],
    unbekannt: () => ["blau", "FÜLLMENGE UNBEKANNT", "Trag unten ein, was auf der Packung steht. So startet dein eigener Verlauf."]
  }[u.art]();
  $("#urteil").innerHTML = `<div class="urteil" style="--acc:var(--${T[0]})"><strong>${T[1]}</strong>${T[2]}</div>`;
  const s = Q(letzte && letzte.p);
  akt.teilen = u.art === "kleiner" ? `Füllmenge von ${Q(u.ref.p)} auf ${s} geschrumpft (${fmtPct(u.proz)}). Bei gleichem Preis = ${fmtPct(u.versteckt)} teurer!` : letzte ? `Füllmenge: ${s}` + (u.art === "gleich" && !offen ? ", keine Verkleinerung gefunden." : ".") : "";
}
function zeichneVerlauf(){
  const el = $("#hist"); if(!el || !akt.seg) return;
  const S = akt.seg, st = akt.laedt ? `<div class="leise" role="status">Ältere Einträge werden geladen, das dauert bei beliebten Produkten 2–3 Minuten. Du kannst alles schon benutzen.</div><div class="balken"><i style="width:${Math.round((akt.anteil || 0) * 100)}%"></i></div>`
    : akt.stopp && akt.maxRev > 1 ? `<p class="leise">Der Verlauf ist noch nicht vollständig.</p><button class="knopf klein" type="button" data-tu="weiter">Weiter laden</button>` : "";
  const z = S.map((s, i) => {
    const v = S[i - 1]; let m = "";
    if(v && Logik.gleicheArt(v.p, s.p)){ const d = (s.p.amount / v.p.amount - 1) * 100; m = `<span class="marker ${d < 0 ? "rot" : "gruen"}">${d < 0 ? "▼" : "▲"} ${fmtPct(d)}</span>`; }
    return `<div class="reihe"><span>${s.von ? fmtDate(s.von) : "Datum unbekannt"}${s.eigen ? ` <span class="marker">du</span>` : ""}</span><span>${m} <b>${esc(Logik.qtyText(s.p))}</b></span></div>`;
  }).reverse().join("");
  const einh = S.length && S.every(s => Logik.gleicheArt(s.p, S[0].p)) ? S[0].p.unit : null;
  el.innerHTML = (S.length > 1 && einh && S.every(s => s.von) ? diagramm({titel: "Füllmenge in " + (einh === "Stk" ? "Stück" : einh), punkte: S.map(s => ({t: s.von, v: s.p.amount, txt: Logik.qtyText(s.p)})), stufen: true, farbe: "blau", bisHeute: true}) : "") +
    (z || `<p class="leise" style="margin-top:0">Noch keine Mengenangabe vorhanden.</p>`) + st +
    (S.length ? `<p class="leise">Datum = Tag des Eintrags, nicht der Umstellung im Laden. Angaben ohne Einheit zählen nicht.</p>` : "");
  // eigene Mengen ohne Preis löschbar machen
  const nurMenge = akt.eigen.filter(x => x.qm && !(+x.price > 0));
  if(nurMenge.length) el.innerHTML += `<details><summary>Meine Füllmengen (${nurMenge.length})</summary>${nurMenge.map(x => `<div class="reihe"><span>${fmtDate(x.date)} · ${esc(x.qm)}</span><button class="knopf x" type="button" data-tu="weg" data-i="${x.idx}" aria-label="Eintrag löschen">✕</button></div>`).join("")}</details>`;
}
const preisZeile = x => `<div class="preis"><div>${fmtDate(x.date)}${x.eigen ? ` <span class="marker">du</span>` : ""}${x.angebot ? ` <span class="marker gruen">Angebot</span>` : ""}<small>${esc(kurz(x.shop, 80))}</small></div>
  <div class="r"><b class="zahl">${fmtEur(x.price)}</b><small>${x.gp ? (x.sicher ? "" : "≈ ") + fmtEur(x.gp) + " / " + x.je : ""}</small></div>${x.eigen ? `<button class="knopf x" type="button" data-tu="weg" data-i="${x.idx}" aria-label="Preis löschen">✕</button>` : ""}</div>`;
function zeichnePreise(){
  const el = $("#prices"); if(!el) return;
  const L = akt.preise, offen = akt.op === null; let k = "";
  // Vergleich nur aus Deutschland, gleiche Einheit, ohne Angebote
  const g = L.filter(x => x.gp && !x.angebot && x.je === (L.find(y => y.gp && !y.angebot) || {}).je);
  if(g.length > 1 && g[0].date - g[g.length - 1].date > 7 * Logik.TAG){
    const n = g[0], a = g[g.length - 1], d = (n.gp / a.gp - 1) * 100;
    k = `<div class="urteil" style="--acc:var(--${d > .5 ? "rot" : "gruen"});margin-bottom:12px"><strong>GRUNDPREIS ${fmtPct(d)}</strong>${fmtEur(a.gp)} → ${fmtEur(n.gp)} pro ${n.je}, ${fmtDate(a.date)} bis ${fmtDate(n.date)}${a.shop !== n.shop ? ". Achtung: verschiedene Läden." : "."}</div>` +
      diagramm({titel: "Grundpreis in € pro " + n.je, punkte: g.slice().reverse().map(x => ({t: x.date, v: x.gp, txt: fmtEur(x.gp) + " · " + kurz(x.shop, 26)})), farbe: "lila", eur: true});
  }
  el.innerHTML = k + L.slice(0, 6).map(preisZeile).join("") + (L.length > 6 ? `<details><summary>${L.length - 6} ältere Preise</summary>${L.slice(6).map(preisZeile).join("")}</details>` : "") +
    (offen ? `<p class="leise" role="status">Lade Preise …</p>` : akt.opFehler ? `<p class="leise">Die Preis-Datenbank ist gerade nicht erreichbar. Deine eigenen Preise siehst du trotzdem.</p>` : !L.length ? `<p class="leise" style="margin-top:0">Noch keine Preise aus Deutschland bekannt. Trag deinen ein, dann entsteht dein eigener Verlauf.</p>` : "") +
    (akt.ausland.length ? `<details><summary>Preise aus dem Ausland (${akt.ausland.length})</summary>${akt.ausland.slice(0, 30).map(preisZeile).join("")}</details>` : "") +
    (L.some(x => x.gp && !x.sicher) ? `<p class="leise">≈ mit der Füllmenge berechnet, die damals in der Datenbank stand.</p>` : "");
}
function zeichneZutaten(){
  const el = $("#zutHist"); if(!el) return;
  const z = akt.zut, W = z.aenderungen.slice().reverse();
  const eins = x => `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><b class="zahl">${x.von ? fmtDate(x.von) : "Datum unbekannt"}</b>${x.unsicher ? ` <span class="marker">unsicher</span>` : ""}<div>${x.neu.slice(0, 12).map(n => `<span class="tag neu">+ ${esc(gross(n))}</span>`).join("")}${x.weg.slice(0, 12).map(n => `<span class="tag weg">− ${esc(gross(n))}</span>`).join("")}</div></div>`;
  el.innerHTML = `<h2 style="margin:20px 0 4px">Zutaten-Verlauf</h2>` + (W.length ? W.slice(0, 3).map(eins).join("") + (W.length > 3 ? `<details><summary>${W.length - 3} ältere Änderungen</summary>${W.slice(3).map(eins).join("")}</details>` : "") +
    `<p class="leise">Verglichen werden die eingetragenen Zutatenlisten. Manchmal wurde nur anders abgetippt.</p>` : `<p class="leise" style="margin-top:0">${akt.laedt ? "Wird geladen …" : z.fassungen > 1 ? "Keine echte Änderung gefunden." : "Es gibt noch keine zweite saubere deutsche Zutatenliste zum Vergleichen."}</p>`);
}

/* ---------- Diagramm: eine Reihe, eine Achse, Antippen zeigt den Wert ---------- */
function diagramm({titel, punkte, stufen, farbe, eur, bisHeute}){
  const B = 340, H = 150, l = 44, r = 14, o = 20, u = 24, P = punkte, t0 = P[0].t, t1 = Math.max(bisHeute ? Date.now() : P[P.length - 1].t, t0 + Logik.TAG);
  let lo = Math.min(...P.map(p => p.v)), hi = Math.max(...P.map(p => p.v)); const d = (hi - lo) || hi * .1; lo = Math.max(0, lo - d * .35); hi += d * .35;
  const roh = (hi - lo) / 4, zehn = 10 ** Math.floor(Math.log10(roh)), schritt = [1, 2, 2.5, 5, 10].map(x => x * zehn).find(x => x >= roh);
  const X = t => l + (t - t0) / (t1 - t0) * (B - l - r), Y = v => o + (hi - v) / (hi - lo) * (H - o - u);
  let g = ""; for(let v = Math.ceil(lo / schritt) * schritt; v <= hi; v += schritt) g += `<line class="gitter" x1="${l}" x2="${B - r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toLocaleString("de-DE", eur && schritt < 1 ? {minimumFractionDigits: 2, maximumFractionDigits: 2} : {maximumFractionDigits: 2})}</text>`;
  let w = "M" + X(P[0].t) + " " + Y(P[0].v); P.slice(1).forEach(p => { w += stufen ? `H${X(p.t)}V${Y(p.v)}` : `L${X(p.t)} ${Y(p.v)}`; }); if(bisHeute) w += "H" + X(t1);
  const c = `var(--${farbe})`, n = P[P.length - 1], xs = P.map(p => X(p.t).toFixed(1));
  return `<figure class="dia" data-p="${esc(JSON.stringify(P.map((p, i) => [+xs[i], +Y(p.v).toFixed(1), fmtDate(p.t) + ": " + p.txt])))}"><figcaption>${esc(titel)}</figcaption>
    <svg viewBox="0 0 ${B} ${H}" role="img" aria-label="${esc(titel + ": " + P.map(p => fmtDate(p.t) + " " + p.txt).join(", "))}">${g}<path d="${w}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>
    ${P.map((p, i) => `<circle cx="${xs[i]}" cy="${Y(p.v)}" r="4.5" fill="${c}" stroke="var(--card)" stroke-width="2"/>`).join("")}
    <text x="${l}" y="${H - 5}">${fmtMonat(t0)}</text><text x="${B - r}" y="${H - 5}" text-anchor="end">${bisHeute ? "heute" : fmtMonat(t1)}</text></svg><div class="tip" hidden></div></figure>`;
}
function zeigeTip(e){
  const f = e.target.closest && e.target.closest(".dia");
  document.querySelectorAll(".dia .tip").forEach(t => { if(!f || !f.contains(t)) t.hidden = true; });
  if(!f) return;
  const s = f.querySelector("svg").getBoundingClientRect(), k = s.width / 340, x = (e.clientX - s.left) / k, P = JSON.parse(f.dataset.p);
  const p = P.reduce((a, b) => Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a), t = f.querySelector(".tip");
  t.textContent = p[2]; t.hidden = false;
  const fr = f.getBoundingClientRect();
  t.style.left = Math.max(0, Math.min(fr.width - t.offsetWidth, p[0] * k - t.offsetWidth / 2)) + "px"; t.style.top = Math.max(0, s.top - fr.top + p[1] * k - t.offsetHeight - 10) + "px";
}
document.addEventListener("pointermove", zeigeTip); document.addEventListener("pointerdown", zeigeTip);

/* ---------- Eigene Einträge ---------- */
let toastUhr;
function toast(text, knopf, tu){
  const t = $("#toast"); clearTimeout(toastUhr);
  t.innerHTML = `<span>${esc(text)}</span>`;
  if(knopf){ const b = document.createElement("button"); b.type = "button"; b.textContent = knopf; b.onclick = () => { t.hidden = true; tu(); }; t.append(b); }
  t.hidden = false; toastUhr = setTimeout(() => { t.hidden = true; }, knopf ? 7000 : 3500);
}
function speicherePreis(){
  const m = s => { $("#pMsg").textContent = s; }, roh = $("#pPrice").value.replace(/[€\s]/g, ""), preis = /^\d+([.,]\d{1,2})?$/.test(roh) ? +roh.replace(",", ".") : NaN;
  const qr = $("#pQty").value.trim(), q = qr ? Logik.parseEingabe(qr, akt.cur || (akt.seg.length ? akt.seg[akt.seg.length - 1].p : null)) : null;
  if(!roh && !qr){ m("Bitte Preis oder Füllmenge eintragen."); $("#pPrice").focus(); return; }
  if(roh && !(preis > 0 && preis < 10000)){ m("Diesen Preis verstehe ich nicht. Beispiel: 2,49"); $("#pPrice").focus(); return; }
  if(qr && !q){ m("Diese Menge verstehe ich nicht. Beispiel: 185 g oder 1,5 l"); $("#pQty").focus(); return; }
  const tag = $("#pDate").value || heute();
  if(tag > heute() || tag < "1950-01-01"){ m("Bitte ein Datum bis heute wählen."); $("#pDate").focus(); return; }
  const shop = kurz($("#pShop").value, 60), own = arr(load("own_" + akt.code, []));
  own.push({date: new Date(tag).getTime(), price: preis || null, shop: shop || "Eigener Eintrag", qty: akt.p.quantity ? kurz(akt.p.quantity, 60) : null, qm: q ? Logik.qtyText(q) : null});
  if(!save("own_" + akt.code, own)){ m("Speichern fehlgeschlagen. Der Speicher des Browsers ist voll oder gesperrt."); return; }
  if(shop) save("laeden", [shop, ...arr(load("laeden", [])).filter(x => x !== shop)].slice(0, 15));
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  $("#pPrice").value = ""; $("#pQty").value = ""; m("Gespeichert ✓"); zeichne();
}
function loesche(i){
  const code = akt.code, own = arr(load("own_" + code, [])), [weg] = own.splice(i, 1);
  if(!weg) return;
  save("own_" + code, own); zeichne();
  toast("Eintrag gelöscht", "Rückgängig", () => { const o = arr(load("own_" + code, [])); o.splice(i, 0, weg); save("own_" + code, o); if(akt && akt.code === code) zeichne(); });
}

/* ---------- Merkliste ---------- */
const stand = p => ({q: kurz(p.quantity, 60) || null, z: kurz(p.ingredients_text_de, 3000) || null});
function vergleiche(m, p){
  const out = [], a = Logik.parseQty(m.q), b = Logik.parseQty(p.quantity);
  if(a && b && Logik.key(a) !== Logik.key(b)) out.push(`Füllmenge: ${Logik.qtyText(a)} → ${Logik.qtyText(b)}`);
  if(Logik.brauchbar(m.z) && Logik.brauchbar(p.ingredients_text_de)){ const d = Logik.zutatDiff(m.z, p.ingredients_text_de); if(d.neu.length || d.weg.length) out.push("Zutatenliste geändert"); }
  return out;
}
function aktualisiereMerk(code, p, chg){
  save("merk", merkliste().map(x => x.code === code ? {...x, name: nameVon(p), img: safeImg(p.image_front_small_url), ...stand(p), t: Date.now(), chg} : x));
}
function merkKnopf(){
  const b = $("#btnMerk"); if(!b) return; const an = merkliste().some(x => x.code === akt.code);
  b.textContent = an ? "★ Gemerkt" : "☆ Merken"; b.setAttribute("aria-pressed", an); b.classList.toggle("gold", an);
}
function merken(){
  const L = merkliste(), an = L.some(x => x.code === akt.code), p = akt.p;
  const ok = save("merk", an ? L.filter(x => x.code !== akt.code) : [{code: akt.code, name: akt.name, img: safeImg(p.image_front_small_url), ...stand(p), t: Date.now(), chg: []}, ...L].slice(0, 200));
  merkKnopf(); toast(!ok ? "Speichern fehlgeschlagen" : an ? "Von der Merkliste entfernt" : "Gemerkt. Änderungen siehst du auf der Übersicht.");
}
let prueft = false;
async function pruefeMerk(alle){
  if(prueft || navigator.onLine === false) return;
  const L = merkliste().filter(x => !load("eigen_" + x.code, null) && (alle || !(x.t > Date.now() - 7 * Logik.TAG))).slice(0, alle ? 200 : 5);
  if(!L.length) return;
  prueft = true; let n = 0, neu = 0, fehl = 0;
  for(const m of L){
    prueft = `${++n} von ${L.length}`; if(!akt) zeigeMerk();
    try{ const p = await ladeProdukt(m.code, false); const j = merkliste().find(x => x.code === m.code); if(p && j){ const c = vergleiche(j, p); if(c.length) neu++; aktualisiereMerk(m.code, p, [...new Set(arr(j.chg).concat(c))].slice(-4)); } }
    catch(e){ if(++fehl > 2) break; }
  }
  prueft = false; if(!akt) zeigeMerk();
  if(alle) toast(fehl > 2 ? "Prüfung abgebrochen, die Datenbank antwortet nicht." : neu ? neu + (neu === 1 ? " Produkt hat" : " Produkte haben") + " sich geändert" : "Geprüft: keine Änderungen");
}

/* ---------- Übersicht ---------- */
const prodZeile = (x, unter, extra = "") => `<li><button class="prodzeile" type="button" data-code="${esc(x.code)}">${bild(x.img)}<span class="text"><b>${esc(kurz(x.name, 90))}</b><small>${unter}</small></span></button>${extra}</li>`;
function zeigeMerk(){
  const L = merkliste().sort((a, b) => arr(b.chg).length - arr(a.chg).length);
  $("#merk").innerHTML = L.length ? `<ul class="liste">${L.map(x => prodZeile(x, arr(x.chg).length ? `<span class="neu">⚠ ${arr(x.chg).map(c => esc(kurz(c, 80))).join(" · ")}</span>` : esc(x.q || "Füllmenge unbekannt"))).join("")}</ul>
    <button class="knopf klein" type="button" data-tu="pruefen" style="margin-top:12px"${prueft ? " disabled" : ""}>${prueft ? "Prüfe " + (prueft === true ? "…" : prueft) : "↻ Jetzt prüfen"}</button><p class="leise">Beim Öffnen der App wird automatisch einmal pro Woche geprüft.</p>`
    : `<p class="leise" style="margin:0">Tippe bei einem Produkt auf „☆ Merken“. Dann siehst du hier, wenn sich Füllmenge oder Zutaten ändern.</p>`;
}
function zeigeZuletzt(){
  const L = zuletzt();
  $("#recent").innerHTML = L.length ? `<ul class="liste">${L.slice(0, 5).map(x => prodZeile(x, esc(x.q || x.code))).join("")}</ul>${L.length > 5 ? `<details><summary>${L.length - 5} weitere</summary><ul class="liste">${L.slice(5).map(x => prodZeile(x, esc(x.q || x.code))).join("")}</ul></details>` : ""}<button class="knopf klein" type="button" data-tu="leeren" style="margin-top:12px">Liste leeren</button>` : `<p class="leise" style="margin:0">Noch nichts angesehen.</p>`;
}
function startseite(){
  zeigeMerk(); zeigeZuletzt();
  let n = 0; try{ Object.keys(localStorage).filter(k => k.startsWith("own_")).forEach(k => n += eigeneVon(k.slice(4)).length); }catch(e){}
  const s = load("gesichert", 0);
  $("#sichInfo").textContent = (n ? `${n} eigene ${n === 1 ? "Eintrag" : "Einträge"} auf diesem Gerät. ` : "Noch keine eigenen Einträge. ") + (s ? "Zuletzt gesichert am " + fmtDate(s) + "." : "Mit einer Sicherung gehen sie nicht verloren, wenn du das Handy wechselst oder Browserdaten löschst.");
}
function merkeZuletzt(code, p){ save("recent", [{code, name: nameVon(p), q: kurz(p.quantity, 40) || null, img: safeImg(p.image_front_small_url)}, ...zuletzt().filter(x => x.code !== code)].slice(0, 20)); }

/* ---------- Suche ---------- */
let suchNr = 0;
async function suche(text){
  const t = kurz(text, 80), z = t.replace(/[\s-]/g, "");
  $("#treffer").innerHTML = "";
  if(/^\d+$/.test(z)){
    if(Logik.barcodeOk(z)) return oeffne(z);
    $("#treffer").innerHTML = `<div class="urteil" style="--acc:var(--orange);margin-bottom:14px"><strong>BARCODE PRÜFEN</strong>${istCode(z) ? `Die Prüfziffer passt nicht, wahrscheinlich ist eine Zahl vertippt. <button class="knopf klein" type="button" data-code="${esc(z)}">Trotzdem suchen</button>` : "Ein Barcode hat 8, 12, 13 oder 14 Ziffern."}</div>`;
    return;
  }
  if(t.length < 2){ $("#code").focus(); return; }
  const nr = ++suchNr; $("#code").blur();
  $("#treffer").innerHTML = `<section class="karte"><p style="margin:0" role="status">Suche „${esc(t)}“ …</p></section>`;
  const q = t.replace(/[^\p{L}\p{N}\s.,'-]/gu, " ").trim();
  const [a, b] = await Promise.allSettled([
    hole(`${SUCHE}?q=${encodeURIComponent(q)}&langs=de&page_size=24&fields=code,product_name,product_name_de,brands,quantity,image_front_small_url,lang`),
    hole(`${PRICES}/products?source=obf&product_name__like=${encodeURIComponent(q)}&order_by=-price_count&size=5`)
  ]);
  if(nr !== suchNr) return;
  const L = [], gesehen = new Set(), dazu = (x, art) => { const c = String(x.code || ""); if(istCode(c) && !gesehen.has(c) && (x.product_name || x.product_name_de)){ gesehen.add(c); L.push({code: c, name: nameVon(x), marke: markeVon(x), q: kurz(x.quantity, 40), img: x.image_front_small_url || x.image_url, de: x.lang === "de", art}); } };
  if(a.status === "fulfilled") arr(a.value.j.hits).forEach(x => dazu(x, ""));
  L.sort((x, y) => y.de - x.de); // deutsche Einträge zuerst
  L.splice(15);
  if(b.status === "fulfilled") arr(b.value.j.items).forEach(x => dazu(x, "Drogerie"));
  $("#treffer").innerHTML = L.length ? kasten("Treffer", `<ul class="liste">${L.map(x => prodZeile(x, esc([x.marke, Logik.parseQty(x.q) ? Logik.qtyText(Logik.parseQty(x.q)) : x.q, x.art].filter(Boolean).join(" · ") || x.code))).join("")}</ul><p class="leise">Dein Produkt ist nicht dabei? Mit dem Barcode findest du es am sichersten.</p>`, "gold")
    : kasten(a.status === "rejected" ? "Suche gestört" : "Keine Treffer", `<p style="margin:0">${a.status === "rejected" ? esc(a.reason.message) : `Zu „${esc(t)}“ wurde nichts gefunden. Versuch es kürzer oder scanne den Barcode.`}</p>`, "orange");
}

/* ---------- Teilen ---------- */
async function teilen(){
  const url = location.origin + location.pathname + "#" + akt.code, m = markeVon(akt.p), pr = akt.preise[0];
  const text = [`🔍 ${akt.name}${m && !akt.name.toLowerCase().includes(m.toLowerCase()) ? " (" + m + ")" : ""}`, akt.teilen, pr ? `Letzter Preis: ${fmtEur(pr.price)}${pr.gp ? ` (${fmtEur(pr.gp)}/${pr.je})` : ""}` : ""].filter(Boolean).join("\n");
  if(navigator.share){ try{ await navigator.share({title: "Mogel-Check: " + akt.name, text, url}); return; }catch(e){ if(e && e.name === "AbortError") return; } }
  try{ await navigator.clipboard.writeText(text + "\n" + url); toast("Text und Link kopiert"); }
  catch(e){ toast("Teilen klappt in diesem Browser nicht. Kopiere die Adresse aus der Adresszeile."); }
}

/* ---------- Sichern und Wiederherstellen ---------- */
function sichern(){
  const d = {app: "mogel-check", v: 1, datum: new Date().toISOString(), own: {}, eigen: {}, merk: merkliste(), recent: zuletzt()};
  Object.keys(localStorage).forEach(k => { const c = k.replace(/^(own_|eigen_)/, ""); if(!istCode(c)) return; if(k.startsWith("own_")) d.own[c] = arr(load(k, [])); if(k.startsWith("eigen_")) d.eigen[c] = load(k, null); });
  const u = URL.createObjectURL(new Blob([JSON.stringify(d)], {type: "application/json"})), a = document.createElement("a");
  a.href = u; a.download = "mogel-check-sicherung-" + heute() + ".json"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
  save("gesichert", Date.now()); startseite(); toast("Sicherung liegt in deinen Downloads");
}
async function wiederherstellen(f){
  let d; try{ if(f.size > 2e7) throw 0; d = JSON.parse(await f.text()); if(d.app !== "mogel-check") throw 0; }catch(e){ toast("Das ist keine Mogel-Check-Sicherung."); return; }
  let n = 0, ok = true; const obj = x => x && typeof x === "object" && !Array.isArray(x) ? Object.entries(x) : [];
  const sig = x => [x.date, +x.price || 0, x.shop, x.qm || ""].join("|");
  for(const [c, L] of obj(d.own)){
    if(!istCode(c)) continue;
    const da = arr(load("own_" + c, [])), s = new Set(da.map(sig));
    for(const x of arr(L)){
      if(!x || !Number.isFinite(x.date)) continue;
      const y = {date: x.date, price: +x.price > 0 && +x.price < 10000 ? +x.price : null, shop: kurz(x.shop, 60) || "Eigener Eintrag", qty: x.qty ? kurz(x.qty, 60) : null, qm: x.qm && Logik.parseQty(x.qm) ? kurz(x.qm, 30) : null};
      if((y.price || y.qm) && !s.has(sig(y))){ s.add(sig(y)); da.push(y); n++; }
    }
    if(da.length) ok = save("own_" + c, da) && ok;
  }
  for(const [c, e] of obj(d.eigen)) if(istCode(c) && e && e.name && !load("eigen_" + c, null)) save("eigen_" + c, {name: kurz(e.name, 100)});
  const rein = x => ({code: x.code, name: kurz(x.name, 150) || x.code, img: safeImg(x.img), q: x.q ? kurz(x.q, 60) : null});
  const M = merkliste(), mc = new Set(M.map(x => x.code)); arr(d.merk).filter(x => x && istCode(x.code) && !mc.has(x.code)).forEach(x => M.push({...rein(x), z: x.z ? kurz(x.z, 3000) : null, t: +x.t || 0, chg: arr(x.chg).map(c => kurz(c, 80)).slice(0, 4)}));
  ok = save("merk", M.slice(0, 200)) && ok;
  const R = zuletzt(), rc = new Set(R.map(x => x.code)); arr(d.recent).filter(x => x && istCode(x.code) && !rc.has(x.code)).forEach(x => R.push(rein(x))); save("recent", R.slice(0, 20));
  startseite(); toast(ok ? `Wiederhergestellt: ${n} neue ${n === 1 ? "Eintrag" : "Einträge"}` : "Nicht alles passte in den Speicher.");
}

/* ---------- Scanner: wird erst beim Antippen geladen ---------- */
let scanner = null, scanZustand = "aus", scanNr = 0;
const ladeScanner = () => new Promise((ok, nein) => { if(window.Html5Qrcode) return ok(); const s = document.createElement("script"); s.src = "vendor/html5-qrcode.min.js"; s.onload = ok; s.onerror = () => { s.remove(); nein(new Error("laden")); }; document.head.append(s); });
function scanAnzeige(z, text = ""){ scanZustand = z; $("#btnScan").textContent = z === "aus" ? "📷 Barcode scannen" : "✕ Scannen beenden"; $("#scanBox").hidden = z === "aus"; $("#scanMsg").textContent = text; if(z === "aus"){ $("#btnLicht").hidden = true; $("#btnLicht").setAttribute("aria-pressed", "false"); $("#btnLicht").textContent = "🔦 Licht an"; } }
async function startScan(){
  if(scanZustand !== "aus") return stoppScan();
  const nr = ++scanNr; scanAnzeige("startet", "Kamera startet …");
  try{ await ladeScanner(); }catch(e){ if(nr === scanNr) scanAnzeige("aus", "Der Scanner konnte nicht geladen werden. Bitte Barcode eintippen."); return; }
  if(nr !== scanNr) return;
  try{
    const F = Html5QrcodeSupportedFormats, s = new Html5Qrcode("reader", {formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A], verbose: false, experimentalFeatures: {useBarCodeDetectorIfSupported: true}});
    let fertig = false;
    await s.start({facingMode: "environment"}, {fps: 10, qrbox: (b, h) => ({width: Math.floor(Math.max(60, b * .86)), height: Math.floor(Math.max(60, Math.min(h * .5, 180)))})}, text => {
      const c = String(text).replace(/\D/g, ""); if(fertig || !Logik.barcodeOk(c)) return;
      fertig = true; try{ navigator.vibrate && navigator.vibrate(60); }catch(e){}
      stoppScan().then(() => oeffne(c));
    }, () => {});
    if(nr !== scanNr){ try{ await s.stop(); s.clear(); }catch(e){} return; }
    scanner = s; scanAnzeige("laeuft", "Halte den Barcode in den Rahmen.");
    try{ if(s.getRunningTrackCapabilities().torch) $("#btnLicht").hidden = false; }catch(e){}
  }catch(e){
    if(nr !== scanNr) return;
    const x = String(e && (e.name || "") + e);
    scanAnzeige("aus", /NotAllowed|Permission/i.test(x) ? "Die Kamera ist gesperrt. Erlaube sie über das Symbol links neben der Adresse oder tippe den Barcode ein." : /NotFound|no camera/i.test(x) ? "Keine Kamera gefunden. Bitte Barcode eintippen." : "Die Kamera startet nicht. Vielleicht nutzt sie gerade eine andere App. Du kannst den Barcode auch eintippen.");
  }
}
async function stoppScan(){
  scanNr++; const s = scanner; scanner = null; if(scanZustand !== "aus") scanAnzeige("aus");
  if(s) try{ await s.stop(); s.clear(); }catch(e){}
}
async function licht(){
  const b = $("#btnLicht"), an = b.getAttribute("aria-pressed") !== "true";
  try{ await scanner.applyVideoConstraints({advanced: [{torch: an}]}); b.setAttribute("aria-pressed", an); b.textContent = an ? "🔦 Licht aus" : "🔦 Licht an"; }catch(e){ b.hidden = true; }
}

/* ---------- Bedienung ---------- */
const TU = {heim, merken, teilen, nochmal: () => zeige(akt.code), weiter: () => { if(!akt.laedt){ if(!akt.p.rev) return; ladeVerlauf(lauf); } }, weg: b => loesche(+b.dataset.i), pruefen: () => pruefeMerk(true),
  leeren: () => { const alt = zuletzt(); save("recent", []); zeigeZuletzt(); toast("Liste geleert", "Rückgängig", () => { save("recent", alt); zeigeZuletzt(); }); }};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-tu],[data-code]"); if(!b) return;
  if(b.dataset.code){ oeffne(b.dataset.code); window.scrollTo(0, 0); } else if(has(TU, b.dataset.tu)) TU[b.dataset.tu](b);
});
document.addEventListener("submit", e => {
  e.preventDefault(); const id = e.target.id;
  if(id === "suchForm"){ stoppScan(); suche($("#code").value); }
  if(id === "preisForm") speicherePreis();
  if(id === "neuForm"){ const n = kurz($("#neuName").value, 100); if(n){ save("eigen_" + akt.code, {name: n}); zeige(akt.code); } }
});
$("#btnScan").onclick = startScan; $("#btnLicht").onclick = licht;
$("#btnSichern").onclick = sichern; $("#btnLaden").onclick = () => $("#datei").click();
$("#datei").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if(f) wiederherstellen(f); };
document.addEventListener("visibilitychange", () => { if(document.hidden) stoppScan(); });
window.addEventListener("pagehide", stoppScan);
window.addEventListener("hashchange", route); window.addEventListener("popstate", () => { if(!location.hash) route(); });
route();
setTimeout(() => pruefeMerk(false), 4000);
if("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1")) navigator.serviceWorker.register("sw.js").catch(() => {});
