"use strict";
/* Mogel-Check – Rechenlogik ohne Oberfläche: Mengen lesen, Barcodes prüfen, Verläufe auswerten, Zutaten vergleichen */
const Logik = (() => {
  const TAG = 86400000;

  /* ---------- Füllmenge lesen: "4 x 125 g", "1,5 l", "1.000 g", "125g+25g", "500 Gramm" ---------- */
  const EINHEIT = {
    kg:[1000,"g"], kilo:[1000,"g"], kilogramm:[1000,"g"], g:[1,"g"], gr:[1,"g"], grs:[1,"g"], gramm:[1,"g"], mg:[0.001,"g"],
    l:[1000,"ml"], lt:[1000,"ml"], ltr:[1000,"ml"], liter:[1000,"ml"], litre:[1000,"ml"], litres:[1000,"ml"], dl:[100,"ml"], cl:[10,"ml"], ml:[1,"ml"], milliliter:[1,"ml"]
  };
  const E = "(" + Object.keys(EINHEIT).sort((a, b) => b.length - a.length).join("|") + ")(?![a-zäöüß])";
  const Z = "(\\d+(?:[.,]\\d+)*)";
  const STUECK = /(\d+)\s*(stück|stueck|stk|st|rollen|blatt|tücher|waschladungen|wl|tabs|kapseln|beutel|pads|windeln|eier|teebeutel)(?![a-zäöüß])/;

  function zahl(s, e){
    // "1.000 g" / "1,000 ml" = Tausenderpunkt; "1.000 kg" oder "0,250 l" = Komma
    const klein = e === "g" || e === "gr" || e === "grs" || e === "gramm" || e === "ml" || e === "milliliter";
    if(/^\d{1,3}([.,]\d{3})+$/.test(s) && klein && s[0] !== "0") return +s.replace(/[.,]/g, "");
    if(/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return +s.replace(/\./g, "").replace(",", ".");
    if(/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) return +s.replace(/,/g, "");
    return +s.replace(",", ".");
  }
  const menge = (a, u) => a > 0 && isFinite(a) ? {amount: Math.round(a * 1000) / 1000, unit: u} : null;

  function parseQty(str){
    if(!str) return null;
    const s = String(str).slice(0, 120).toLowerCase().replace(/[℮]/g, " ").replace(/\u00a0/g, " ");
    let m = s.match(new RegExp("((?:\\d+\\s*(?:stück|stk|beutel|er|dosen|flaschen|packungen)?\\s*[x×*]\\s*)+)" + Z + "\\s*" + E));
    if(m){ const f = m[1].match(/\d+/g).reduce((a, b) => a * +b, 1), e = EINHEIT[m[3]]; return menge(f * zahl(m[2], m[3]) * e[0], e[1]); }
    m = s.match(new RegExp(Z + "\\s*" + E + "((?:\\s*\\+\\s*" + Z + "\\s*" + E + ")+)"));
    if(m){
      const alle = [...m[0].matchAll(new RegExp(Z + "\\s*" + E, "g"))].map(x => ({e:EINHEIT[x[2]], z:zahl(x[1], x[2])}));
      if(alle.every(x => x.e[1] === alle[0].e[1])) return menge(alle.reduce((a, x) => a + x.z * x.e[0], 0), alle[0].e[1]);
    }
    m = s.match(new RegExp(Z + "\\s*" + E + "(?:\\s*[x×*]\\s*(\\d+)(?!\\d*[.,]?\\d*\\s*(?:cm|mm)))?"));
    if(m){ const e = EINHEIT[m[2]]; return menge(zahl(m[1], m[2]) * e[0] * (m[3] ? +m[3] : 1), e[1]); }
    m = s.match(STUECK);
    if(m) return menge(+m[1], "Stk");
    return null;
  }
  /* Eigene Eingabe: "165" ohne Einheit bekommt die Einheit des Produkts */
  const parseEingabe = (s, cur) => parseQty(s) || (/^\s*\d+(?:[.,]\d+)?\s*$/.test(s || "") && cur ? menge(zahl(s.trim(), cur.unit === "Stk" ? "" : cur.unit), cur.unit) : null);
  const key = p => p ? Math.round(p.amount * 10) / 10 + p.unit : null;
  const de = (n, d = 3) => n.toLocaleString("de-DE", {maximumFractionDigits: d});
  const qtyText = p => !p ? "?" : p.unit === "Stk" ? de(p.amount) + " Stück" : p.amount >= 1000 ? de(p.amount / 1000) + (p.unit === "g" ? " kg" : " l") : de(p.amount, 1) + " " + p.unit;
  /* Grundpreis pro kg, Liter oder Stück */
  const grundpreis = (preis, p) => p && preis > 0 ? {wert: p.unit === "Stk" ? preis / p.amount : preis / p.amount * 1000, je: p.unit === "g" ? "kg" : p.unit === "ml" ? "l" : "Stück"} : null;
  const gleicheArt = (a, b) => !!(a && b && a.unit === b.unit);

  /* ---------- Barcode: Prüfziffer (EAN-8, UPC-A, EAN-13, GTIN-14) ---------- */
  function barcodeOk(c){
    if(!/^(\d{8}|\d{12,14})$/.test(c)) return false;
    const z = [...c].map(Number), p = z.pop();
    return (10 - z.reverse().reduce((s, d, i) => s + d * (i % 2 ? 1 : 3), 0) % 10) % 10 === p;
  }

  /* ---------- Füllmengen-Verlauf ----------
     versionen: [{n, q, t}] (t in Sekunden) · eigene: [{date, p}] = selbst von der Packung abgelesen */
  function verlauf(versionen, eigene = []){
    let seg = [];
    for(const v of [...versionen].sort((a, b) => a.n - b.n)){
      const p = parseQty(v.q); if(!p) continue;
      if(!seg.length || key(seg[seg.length - 1].p) !== key(p)) seg.push({p, von: v.t ? v.t * 1000 : null});
    }
    // kurzlebige Einträge (nach weniger als 2 Tagen korrigiert) sind Tippfehler
    seg = seg.filter((s, i) => i === seg.length - 1 || !s.von || !seg[i + 1].von || seg[i + 1].von - s.von >= 2 * TAG);
    // Ausreißer: mehr als 2,5-mal größer/kleiner als beide Nachbarn (z. B. "1 kg" statt "100 g")
    const weit = (a, b) => !gleicheArt(a, b) || a.amount / b.amount > 2.5 || b.amount / a.amount > 2.5;
    seg = seg.filter((s, i) => {
      const v = seg[i - 1], n = seg[i + 1];
      if(!v && !n) return true;
      if(!n) return true;                       // aktuelle Angabe immer behalten
      return !((!v || weit(s.p, v.p)) && weit(s.p, n.p));
    });
    const punkte = seg.map(s => ({...s, eigen: false}));
    for(const e of eigene) if(e.p && isFinite(e.date)) punkte.push({p: e.p, von: e.date, eigen: true});
    punkte.sort((a, b) => (a.von || 0) - (b.von || 0));
    const out = [];
    for(const x of punkte){
      const l = out[out.length - 1];
      if(l && key(l.p) === key(x.p)){ if(x.eigen) l.eigen = true; } else out.push({...x});
    }
    return out;
  }
  function urteil(seg){
    if(!seg.length) return {art: "unbekannt"};
    const last = seg[seg.length - 1];
    const frueher = seg.slice(0, -1).filter(s => gleicheArt(s.p, last.p));
    if(!frueher.length) return {art: "gleich", last};
    const prev = frueher[frueher.length - 1], first = frueher[0];
    const ref = last.p.amount < prev.p.amount ? prev : last.p.amount < first.p.amount ? first : null;
    if(ref) return {art: "kleiner", last, ref, proz: (last.p.amount / ref.p.amount - 1) * 100, versteckt: (ref.p.amount / last.p.amount - 1) * 100};
    const tief = frueher.reduce((m, s) => s.p.amount < m.p.amount ? s : m);
    if(tief !== first && tief.p.amount < first.p.amount) return {art: "unklar", last, tief};
    return last.p.amount > first.p.amount ? {art: "groesser", last, ref: first, proz: (last.p.amount / first.p.amount - 1) * 100} : {art: "gleich", last};
  }
  const mengeAm = (seg, t, sonst) => { let q = null; for(const s of seg) if(s.von && s.von <= t) q = s.p; return q || (seg[0] && seg[0].p) || sonst || null; };

  /* Welche alte Version als Nächstes laden? null = genau genug.
     Zuerst dort eingrenzen, wo sich die Menge ändert, danach die größten Lücken füllen. */
  function naechste(maxRev, bekannt){
    const ns = Object.keys(bekannt).map(Number).filter(n => n >= 1 && n <= maxRev).sort((a, b) => a - b);
    if(!ns.includes(1)) return 1;
    let best = null, wert = 0;
    const ziel = Math.max(1, Math.ceil(maxRev / 16));
    let gut = null, luecken = [];
    const nimm = (a, b, w) => { if(b - a > 1 && w > wert){ wert = w; best = Math.floor((a + b) / 2); } };
    ns.forEach((n, i) => {
      if(i){ const a = ns[i - 1]; luecken.push([a, n]); if(n - a > ziel) nimm(a, n, n - a); }
      const k = key(parseQty(bekannt[n].q));
      if(k){ if(gut && gut !== k) luecken.forEach(([a, b]) => nimm(a, b, 1e6 + b - a)); gut = k; luecken = []; }
    });
    return best;
  }

  /* ---------- Zutaten vergleichen ---------- */
  function zutaten(text){
    const s = String(text || "").slice(0, 4000).normalize("NFC").toLowerCase().replace(/_/g, "").split(/kann (?:auch )?(?:spuren|.{0,60}enthalten)|spuren von/)[0]
      .replace(/^\s*zutaten\s*:?/, "").replace(/\d+(?:[.,]\d+)?\s*%/g, "").replace(/[()[\]{}:;*•]/g, ",");
    return [...new Set(s.split(/,|\.\s/).map(x => x.replace(/[^a-zäöüß0-9 \-]/g, " ").replace(/\s+/g, " ").trim()).filter(x => x.length > 2 && x.length < 60 && /[a-zäöü]{2}/.test(x)))];
  }
  /* Ist der Text eine saubere deutsche Zutatenliste? In der Datenbank stehen auch falsch erkannte Fotos und fremde Sprachen.
     Mindestens 70 % der Zutaten müssen ein bekanntes deutsches Wort enthalten. */
  const WORT = /zucker|salz|wasser|mehl|milch|butter|rahm|sahne|molke|käse|joghurt|quark|laktose|öl|fett|ei(?:er|gelb|klar|weiß|pulver)|weizen|roggen|dinkel|hafer|gerste|mais|reis|stärke|kleber|gluten|hefe|sauerteig|backtrieb|natron|soda|kakao|schokolade|vanill|haselnu|mandel|erdnu|nüsse|nuss|kokos|soja|lecithin|emulgator|aroma|säure|säuerung|säureregulator|süßungsmittel|süßstoff|farbstoff|konservier|antioxida|stabilisator|verdickung|geliermittel|pektin|gelatine|feuchthalte|trennmittel|überzug|festigung|geschmacksverstärker|sirup|glukose|glucose|fruktose|fructose|dextrose|dextrin|invertzucker|karamell|honig|malz|kartoffel|tomate|zwiebel|knoblauch|paprika|karotte|möhre|gemüse|spinat|gurke|kräuter|gewürz|pfeffer|senf|essig|petersilie|basilikum|oregano|kurkuma|ingwer|zimt|chili|curry|muskat|fleisch|schwein|rind|hähnchen|geflügel|pute|speck|schinken|wurst|fisch|lachs|thunfisch|apfel|äpfel|birne|orange|zitrone|kirsch|erdbeer|himbeer|heidelbeer|johannisbeer|banane|traube|rosine|ananas|mango|aprikose|pfirsich|frucht|saft|konzentrat|extrakt|pulver|kaffee|tee|koffein|kohlensäure|vitamin|calcium|kalium|natrium|magnesium|eisen|jod|mineral|protein|eiweiß|faser|ballaststoff|cellulose|guarkern|johannisbrot|xanthan|carrageen|sonnenblume|raps|palm|oliven|sesam|leinsamen|samen|kerne|flocken|kleie|grieß|bohne|erbse|linse|kichererbse|\be ?\d{3}/;
  function brauchbar(text){ const z = zutaten(text); return z.length > 0 && z.filter(x => WORT.test(x)).length / z.length >= .7; }
  function abstand(a, b){
    let v = Array.from({length: b.length + 1}, (_, i) => i);
    for(let i = 1; i <= a.length; i++){ const w = [i]; for(let j = 1; j <= b.length; j++) w[j] = Math.min(v[j] + 1, w[j - 1] + 1, v[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); v = w; }
    return v[b.length];
  }
  const aehnlich = (a, b) => { const x = a.replace(/[^a-zäöüß0-9]/g, ""), y = b.replace(/[^a-zäöüß0-9]/g, ""); return x === y || (Math.min(x.length, y.length) > 4 && (x.includes(y) || y.includes(x))) || (Math.max(x.length, y.length) > 4 && 1 - abstand(x, y) / Math.max(x.length, y.length) >= .75); };
  function zutatDiff(alt, neu){
    const A = zutaten(alt), B = zutaten(neu);
    return {neu: B.filter(b => !A.some(a => aehnlich(a, b))), weg: A.filter(a => !B.some(b => aehnlich(a, b))), nA: A.length, nB: B.length};
  }
  function zutatVerlauf(versionen){
    let L = [];
    for(const v of [...versionen].sort((a, b) => a.n - b.n)){
      if(!v.z || !brauchbar(v.z)) continue;
      const l = L[L.length - 1];
      if(l && l.z === v.z) continue;
      L.push({z: v.z, von: v.t ? v.t * 1000 : null});
    }
    L = L.filter((s, i) => i === L.length - 1 || !s.von || !L[i + 1].von || L[i + 1].von - s.von >= 2 * TAG);
    const out = [];
    for(let i = 1, basis = L[0]; i < L.length; i++){
      const d = zutatDiff(basis.z, L[i].z);
      if(d.neu.length || d.weg.length) out.push({von: L[i].von, neu: d.neu, weg: d.weg, unsicher: d.weg.length > d.nA * .5 || d.neu.length > d.nB * .5});
      basis = L[i];
    }
    return {aenderungen: out, fassungen: L.length};
  }

  return {parseQty, parseEingabe, key, qtyText, grundpreis, gleicheArt, barcodeOk, verlauf, urteil, mengeAm, naechste, zutaten, brauchbar, zutatDiff, zutatVerlauf, TAG};
})();
if(typeof module !== "undefined") module.exports = Logik;
