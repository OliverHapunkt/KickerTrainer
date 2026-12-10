'use strict';
/* KickerTrainer · Spielen-Hälfte: Bilanz (Gegner-Statistik)
 *
 * Gegen wen habe ich gespielt, wie oft gewonnen, wie entwickelt es sich?
 * Grundlage ist my_match_history() – alle eigenen Spiele mit Ergebnis in einem
 * Aufruf. Gerechnet wird hier im Client, wie beim Training. Elo kommt später
 * und ist davon unabhängig.
 *
 * Welche Spiele zählen: bestätigte und beendete (noch unbestätigte werden
 * mitgezählt, aber ausgewiesen). Strittige zählen nicht – ihr Ergebnis steht
 * in Frage.
 *
 * Gegner = Spieler-ID, nicht Name. Zwei „Frank" bei verschiedenen Hosts sind
 * zwei Personen; bei mir gibt es pro Name ohnehin nur einen.
 */

/* ---------- Rechenlogik (ohne DOM, siehe local-tests/bilanz.test.js) ---------- */

const BZ_MIN_RATE = 5;   // Quote erst ab so vielen Spielen – darunter sagt sie nichts

/* Ein Spiel aus my_match_history() aus meiner Sicht aufbereiten. null = nicht wertbar. */
function bzNorm(m){
  if(!m || !m.team || !Array.isArray(m.sets) || !Array.isArray(m.players)) return null;
  const T = m.team, O = T === 1 ? 2 : 1;
  const sw = m.sets.filter(s=>s[2] === T).length, sl = m.sets.filter(s=>s[2] === O).length;
  const draw = m.sets.some(s=>s[2] === 0);                     // Remis im Entscheidungssatz
  if(sw === sl && !draw) return null;                          // kein Ergebnis: nicht durchgespielt
  const gf = m.sets.reduce((a,s)=>a + (T === 1 ? s[0] : s[1]), 0);
  const ga = m.sets.reduce((a,s)=>a + (T === 1 ? s[1] : s[0]), 0);
  const mine = m.players.filter(p=>p.team === T);
  const opps = m.players.filter(p=>p.team === O);
  const meId = m.me || null;
  return {id:m.id, at:Date.parse(m.at), mode:m.mode, detail:m.detail, cat:m.category || 'ranked', tbl:m.table || null, tn:m.table_name || '',
    state:m.state, host:!!m.host, win:!draw && sw > sl, draw, sw, sl, gf, ga, sets:m.sets, team:T,
    me:meId, partner:mine.find(p=>p.id !== meId) || null, opps, goals:m.goals || [],
    event:m.event || '', resultOnly:!!m.result_only, elo:m.elo == null ? null : m.elo, dur:m.dur > 0 ? m.dur : 0};
}

/* Rohliste → aufbereitete, gefilterte Liste. f = {range, mode, cat}, now = Zeitpunkt. */
function bzPrep(raw, f, now){
  const days = {'30':30, '90':90, '365':365}[f && f.range] || 0;
  const from = days ? now - days * 864e5 : -Infinity;
  return (raw || []).map(bzNorm)
    .filter(m=>m && m.state !== 'disputed' && m.at >= from
      && (!f || f.mode === 'all' || !f.mode || m.mode === f.mode)
      && (!f || f.cat === 'all' || !f.cat || m.cat === f.cat)
      && (!f || !f.event || f.event === 'all' || m.event === f.event))
    .sort((a,b)=>a.at - b.at);                               // älteste zuerst, für Serien
}

/* Serien über eine zeitlich sortierte Liste: aktuelle (+n Siege / −n Niederlagen), beste Siegserie */
function bzStreaks(list){
  let best = 0, run = 0, cur = 0;
  for(const m of list){
    run = m.win ? run + 1 : 0; if(run > best) best = run;
    cur = m.draw ? 0 : m.win ? (cur > 0 ? cur + 1 : 1) : (cur < 0 ? cur - 1 : -1);   // Remis unterbricht
  }
  return {cur, best};
}

function bzSum(list){
  const n = list.length, w = list.filter(m=>m.win).length, d = list.filter(m=>m.draw).length;
  // Quote wie im Elo: Remis zählt halb
  return {n, w, d, l:n - w - d, rate:n ? (w + d / 2) / n : 0,
    sw:list.reduce((a,m)=>a + m.sw, 0), sl:list.reduce((a,m)=>a + m.sl, 0),
    gf:list.reduce((a,m)=>a + m.gf, 0), ga:list.reduce((a,m)=>a + m.ga, 0),
    form:list.slice(-10).map(m=>m.draw ? 'd' : m.win), open:list.filter(m=>m.state === 'finished').length,
    last:n ? list[n-1].at : null, ...bzStreaks(list)};
}

/* Je Person gruppieren. pick(m) liefert die Personen eines Spiels (Gegner oder Partner). */
function bzBy(list, pick){
  const g = new Map();
  for(const m of list) for(const p of pick(m)){
    if(!p) continue;
    if(!g.has(p.id)) g.set(p.id, {id:p.id, nick:p.nick, kind:p.kind, del:!!p.del, ms:[]});
    const e = g.get(p.id); e.nick = p.nick; e.ms.push(m);   // neuester Name gewinnt
  }
  return [...g.values()].map(e=>Object.assign(e, bzSum(e.ms)))
    .sort((a,b)=>b.n - a.n || b.last - a.last);
}
function bzOpponents(list){ return bzBy(list, m=>m.opps) }
function bzPartners(list){ return bzBy(list.filter(m=>m.mode === 'double'), m=>[m.partner]) }

/* Feste gegnerische Paarungen im Doppel */
function bzPairs(list){
  const g = new Map();
  for(const m of list.filter(x=>x.mode === 'double' && x.opps.length === 2)){
    const ps = m.opps.slice().sort((a,b)=>a.id < b.id ? -1 : 1), k = ps.map(p=>p.id).join('+');
    if(!g.has(k)) g.set(k, {id:k, nick:'', ms:[]});
    const e = g.get(k); e.nick = ps.map(p=>p.nick).join(' & '); e.ms.push(m);
  }
  return [...g.values()].map(e=>Object.assign(e, bzSum(e.ms))).sort((a,b)=>b.n - a.n || b.last - a.last);
}

/* Verlauf je Monat: [{key:'2026-11', n, w}] in zeitlicher Reihenfolge */
function bzMonths(list){
  const g = new Map();
  for(const m of list){
    const d = new Date(m.at), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    if(!g.has(k)) g.set(k, {key:k, n:0, w:0});
    const e = g.get(k); e.n++; if(m.win) e.w++;
  }
  return [...g.values()].sort((a,b)=>a.key < b.key ? -1 : 1);
}

/* Eigene Tore (nur „Erweitert"): gesamt, Eigentore, je Position */
function bzGoals(list){
  const r = {matches:0, goals:0, own:0, off:0, def:0};
  for(const m of list.filter(x=>x.detail === 'full' && x.me)){
    r.matches++;
    for(const g of m.goals){
      if(g[2] !== m.me) continue;
      if(g[4]){ r.own++; continue }
      r.goals++; if(g[3] === 'off') r.off++; else if(g[3] === 'def') r.def++;
    }
  }
  return r;
}

/* Elo-Verlauf einer Wertung als Punkte für eine Kurve: Start 1000, dann nach jedem Spiel */
const BZ_ELO_PROV = 10;   // so viele Spiele gilt eine Wertung als vorläufig (K = 48)
function bzEloSeries(history, kind){
  const h = (history || []).filter(x=>x.kind === kind);
  if(!h.length) return [];
  return [h[0].after - h[0].delta].concat(h.map(x=>x.after));
}

/* Spielverhalten: was die Daten außer Sieg/Niederlage hergeben.
   Entscheidungssätze, knappe Spiele (≤ 2 Tore im letzten Satz), wer zuerst trifft, Comebacks (Rückstand im letzten Satz gedreht).
   Torfolge gibt es nur bei „Erweitert“; Satzergebnisse bei allen. */
function bzPlay(list){
  const r = {dec:{n:0, w:0}, close:{n:0, w:0}, first:{n:0, w:0}, conc:{n:0, w:0}, comeback:0, blown:0, shut:{w:0, l:0}};
  for(const m of list){
    if(m.draw) continue;
    const last = m.sets[m.sets.length - 1]; if(!last) continue;
    const my = m.team === 1 ? last[0] : last[1], ot = m.team === 1 ? last[1] : last[0];
    if(m.sets.length >= 3 && Math.abs(m.sw - m.sl) === 1){ r.dec.n++; if(m.win) r.dec.w++ }   // bis zum letzten möglichen Satz
    if(Math.abs(my - ot) <= 2){ r.close.n++; if(m.win) r.close.w++ }
    for(const s of m.sets){ const a = m.team === 1 ? s[0] : s[1], b = m.team === 1 ? s[1] : s[0]; if(b === 0 && a > 0) r.shut.w++; if(a === 0 && b > 0) r.shut.l++ }
    const gs = (m.goals || []).filter(g=>g[0] === m.sets.length);
    if(gs.length){
      // wer trifft im Spiel zuerst (erster Satz)
      const g1 = (m.goals || [])[0];
      if(g1){ if(g1[1] === m.team){ r.first.n++; if(m.win) r.first.w++ } else { r.conc.n++; if(m.win) r.conc.w++ } }
      let a = 0, b = 0, worst = 0, best = 0;
      for(const g of gs){ if(g[1] === m.team) a++; else b++; worst = Math.min(worst, a - b); best = Math.max(best, a - b) }
      if(m.win && worst <= -2) r.comeback++;
      if(!m.win && best >= 2) r.blown++;
    }
  }
  return r;
}
/* Lieblings- und Angstgegner: ab 3 Spielen, beste bzw. schlechteste Quote */
function bzRivals(list){
  const o = bzOpponents(list).filter(e=>e.n >= 3);
  if(o.length < 2) return null;   // bei nur einem Gegner sagt „Liebling“ nichts
  const by = o.slice().sort((a,b)=>b.rate - a.rate || b.n - a.n);
  const fav = by[0], bog = by[by.length - 1];
  const ps = bzPartners(list).filter(e=>e.n >= 3).sort((a,b)=>b.rate - a.rate || b.n - a.n);
  return {fav, bog:bog !== fav && bog.rate < fav.rate ? bog : null, partner:ps[0] || null};
}
/* Je Tisch (nur Spiele mit Tisch) */
function bzTables(list){
  const g = new Map();
  for(const m of list.filter(x=>x.tbl)){ const k = m.tbl; if(!g.has(k)) g.set(k, {id:k, nick:tblLabel(m.tbl, m.tn), ms:[]}); g.get(k).ms.push(m) }
  return [...g.values()].map(e=>Object.assign(e, bzSum(e.ms))).sort((a,b)=>b.n - a.n);
}

/* Spieltag (lokales Datum) als Schlüssel: Elo und Statistik laufen je Spiel, Gruppierung je Abend */
function bzDay(at){ const d = new Date(at); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
/* Spiele nach Tag gruppieren, neueste Tage zuerst, innerhalb des Tages chronologisch (list: älteste zuerst) */
function bzDays(list){
  const g = new Map();
  for(const m of list){ const k = bzDay(m.at); if(!g.has(k)) g.set(k, {key:k, at:m.at, ms:[]}); g.get(k).ms.push(m) }
  return [...g.values()].sort((a,b)=>a.key < b.key ? 1 : -1);
}
/* Spieldauer: Durchschnitt, kürzestes, längstes, Ø je Spieltag (nur Spiele mit Torzeiten) */
function bzDur(list){
  const ds = list.filter(m=>m.dur > 0);
  if(!ds.length) return null;
  const sum = ds.reduce((a,m)=>a + m.dur, 0);
  const days = bzDays(ds).reverse().map(d=>({key:d.key, at:d.at, avg:Math.round(d.ms.reduce((a,m)=>a + m.dur, 0) / d.ms.length), n:d.ms.length}));
  return {n:ds.length, avg:Math.round(sum / ds.length), min:Math.min(...ds.map(m=>m.dur)), max:Math.max(...ds.map(m=>m.dur)), days};
}
/* Elo-Verlauf je Spiel einer Wertung: [{n, after, delta, at, match, day}] in Spielreihenfolge */
function bzEloGames(history, kind){
  return (history || []).filter(x=>x.kind === kind).map((x,i)=>({n:i + 1, after:x.after, delta:x.delta, at:Date.parse(x.at), match:x.match, day:bzDay(Date.parse(x.at))}));
}

/* ---------- Darstellung ---------- */
const LS_BZ = 'kt2_bilanz';
const BZ = {f:{range:'all', mode:'all', cat:'all', event:'all'}, tab:'me', more:40, eloKind:'single', opp:null, view:null, lbKind:'single', lb:null, el:null, raw:null, err:null, loading:false};
(function(){ const x = load(LS_BZ, null); if(x && x.f) BZ.f = Object.assign(BZ.f, x.f) })();
function bzSaveF(){ const x = load(LS_BZ, {}); x.f = BZ.f; save(LS_BZ, x) }

/* Verlauf holen. Zwischengespeichert je Konto, damit die Bilanz auch offline lesbar ist. */
async function bzLoad(){
  const x = load(LS_BZ, {});
  if(CL && CL.user && x.uid === CL.user.id && Array.isArray(x.raw) && !BZ.raw){ BZ.raw = x.raw; BZ.el = x.el || null }
  if(BZ.loading) return;
  BZ.loading = true;
  try{
    const {sb, uid} = await pSb();
    if(!PL.me) await pLoadMe().catch(()=>{});
    const [h, r] = await Promise.all([sb.rpc('my_match_history'), sb.rpc('my_ratings')]);
    if(h.error) throw h.error;
    BZ.raw = h.data || []; BZ.el = (!r.error && r.data) || BZ.el; BZ.err = null;
    const y = load(LS_BZ, {}); y.uid = uid; y.raw = BZ.raw; y.el = BZ.el; y.at = Date.now(); save(LS_BZ, y);
  }catch(e){ BZ.err = e }
  finally{ BZ.loading = false }
}

/* Bilanz plus Quote – die Quote nur, wenn sie etwas aussagt */
function bzSLR(s){ return bzSL(s) + (s.n >= BZ_MIN_RATE ? ' · ' + pct(s.rate) : '') }
function bzRateLine(s){ return s.n >= BZ_MIN_RATE ? 'Quote ' + pct(s.rate) : 'Quote ab ' + BZ_MIN_RATE + ' Spielen' }
function bzSL(s){ return s.d ? s.w + ' – ' + s.d + ' – ' + s.l : s.w + ' – ' + s.l }
function bzForm(form){
  return '<span class="bzform">' + form.map(w=>w === 'd' ? '<i class="d">U</i>'
    : '<i class="' + (w ? 'w' : 'l') + '">' + (w ? 'S' : 'N') + '</i>').join('') + '</span>';
}
function bzStreakText(c){
  return c > 0 ? c + (c === 1 ? ' Sieg' : ' Siege') : c < 0 ? -c + (c === -1 ? ' Niederlage' : ' Niederlagen') : '–';
}
function bzDiff(a, b){ const d = a - b; return a + ':' + b + ' <small>(' + (d > 0 ? '+' : '') + d + ')</small>' }

function bzRows(items, kind){
  return items.map(e=>'<div class="mrow bzrow"' + (kind === 'opp' ? ' data-opp="' + e.id + '"' : '') + '><div>'
    + '<b class="bznick">' + esc(e.nick || '?') + gTag(e.kind) + '</b>'
    + '<small>' + e.n + (e.n === 1 ? ' Spiel' : ' Spiele') + ' · zuletzt ' + fmtDate(e.last) + '</small></div>'
    + '<span class="bzsl"><b>' + bzSL(e) + '</b>' + (e.n >= BZ_MIN_RATE ? '<small>' + pct(e.rate) + '</small>' : '') + '</span></div>').join('');
}

/* Filter: eingeklappt nur eine Zeile mit dem, was gerade gilt. Drei Chip-Reihen nehmen sonst den halben Bildschirm. */
function bzFilterText(){
  const f = BZ.f, t = [];
  t.push({'all':'Gesamte Zeit', '365':'12 Monate', '90':'3 Monate', '30':'30 Tage'}[f.range] || 'Gesamte Zeit');
  if(f.mode !== 'all') t.push(f.mode === 'single' ? 'Einzel' : 'Doppel');
  if(f.cat !== 'all') t.push(f.cat === 'ranked' ? 'Wertung' : 'Locker');
  if(f.event && f.event !== 'all') t.push(f.event);
  return t.join(' · ');
}
function bzFilters(){
  const act = BZ.f.range !== 'all' || BZ.f.mode !== 'all' || BZ.f.cat !== 'all' || (BZ.f.event && BZ.f.event !== 'all');
  return '<button class="bzfbtn' + (act ? ' act' : '') + '" id="bzFBtn" aria-expanded="' + !!BZ.fOpen + '">'
    + '<span>Filter</span><b>' + esc(bzFilterText()) + '</b><i>' + (BZ.fOpen ? '▴' : '▾') + '</i></button>'
    + (BZ.fOpen ? '<div class="filters">'
    + '<div class="chips sc" id="bzRange"></div>'
    + '<div class="chips sc" id="bzMode"></div>'
    + '<div class="chips sc" id="bzCat"></div>'
    + (bzEvents().length ? '<div class="chips scroll" id="bzEvent"></div>' : '') + '</div>' : '');
}
/* Turniere/Anlässe aus den eigenen Spielen (nur wenn es welche gibt) */
function bzEvents(){ return Array.from(new Set((BZ.raw || []).map(m=>m && m.event).filter(Boolean))).sort() }
function bzWireFilters(){
  const fb = $('#bzFBtn'); if(fb) fb.onclick = ()=>{ BZ.fOpen = !BZ.fOpen; renderBilanz() };
  if(!$('#bzRange')) return;
  const re = ()=>{ bzSaveF(); renderBilanz() };
  chips($('#bzRange'), [{v:'all',t:'Alle'},{v:'365',t:'12 M'},{v:'90',t:'3 M'},{v:'30',t:'30 T'}],
    v=>BZ.f.range===v, v=>{ BZ.f.range=v }, re);
  chips($('#bzMode'), [{v:'all',t:'Alle'},{v:'single',t:'Einzel'},{v:'double',t:'Doppel'}],
    v=>BZ.f.mode===v, v=>{ BZ.f.mode=v }, re);
  chips($('#bzCat'), [{v:'all',t:'Alle'},{v:'ranked',t:'Wertung'},{v:'casual',t:'Locker'}],
    v=>BZ.f.cat===v, v=>{ BZ.f.cat=v }, re);
  if($('#bzEvent')) chips($('#bzEvent'), [{v:'all',t:'Alle Anlässe'}].concat(bzEvents().map(e=>({v:e, t:e}))),
    v=>(BZ.f.event || 'all')===v, v=>{ BZ.f.event=v }, re);
}

/* Einstieg aus dem Tab. Zeigt sofort den Zwischenstand, holt dann frisch. */
function renderBilanzTab(){
  BZ.opp = null; BZ.view = null; BZ.more = 40;
  renderBilanz();
  bzLoad().then(()=>{ if(curScreen() === 'rank') renderBilanz() });
}

function renderBilanz(){
  const el = $('#rankBody'); if(!el) return;
  if(!pLoggedIn()){
    el.innerHTML = '<div class="card"><h2>Konto nötig</h2><p class="lead">Die Bilanz rechnet aus deinen gespielten Spielen. '
      + 'Die liegen auf dem Server, dafür brauchst du ein Konto.</p></div>';
    return;
  }
  if(!BZ.raw){
    el.innerHTML = '<div class="card"><p class="hint" style="margin:0">'
      + (BZ.err ? 'Konnte nicht geladen werden. Ohne Netz geht es erst, wenn die Bilanz einmal geladen war.' : 'Wird geladen …')
      + '</p></div>';
    return;
  }
  if(BZ.view === 'elo') return renderEloDetail(el);
  const list = bzPrep(BZ.raw, BZ.f, Date.now());
  const disputed = BZ.raw.filter(m=>m.state === 'disputed').length;
  if(BZ.tab === 'rank') return renderLeaderboard(el);
  if(BZ.tab === 'opp' && BZ.opp) return renderBilanzOpp(el, list);

  let h = '<div class="filters"><div class="chips sc" id="bzTabs"></div></div>';
  const wire = ()=>{
    chips($('#bzTabs'), [{v:'me',t:'Mein Bereich'},{v:'games',t:'Spiele'},{v:'opp',t:'Gegner'},{v:'rank',t:'Rangliste'}],
      v=>BZ.tab===v, v=>{ BZ.tab = v; BZ.opp = null; BZ.more = 40 }, ()=>{ renderBilanz(); window.scrollTo(0,0); if(BZ.tab === 'rank') bzLoadLb() });
    bzWireFilters();
    bzWireElo();
  };
  if(BZ.tab === 'me') h += bzEloCard();
  h += bzFilters();
  if(!list.length){
    h += '<div class="card"><h2>Noch nichts</h2><p class="lead">' + (BZ.raw.length
      ? 'Für diese Auswahl gibt es keine Spiele.'
      : 'Sobald du ein Spiel zu Ende gespielt hast, steht hier, wie du abschneidest.') + '</p></div>';
    el.innerHTML = h; wire(); return;
  }
  if(BZ.tab === 'games') h += bzGamesTab(list);
  else if(BZ.tab === 'opp') h += bzOppTab(list);
  else h += bzMeTab(list, disputed);
  el.innerHTML = h; wire();
  el.querySelectorAll('[data-opp]').forEach(r=>r.onclick = ()=>{ BZ.opp = r.dataset.opp; renderBilanz(); window.scrollTo(0,0) });
  el.querySelectorAll('[data-mid]').forEach(r=>r.onclick = ()=>pOpenMatch(r.dataset.mid));
  const mb = $('#bzMore'); if(mb) mb.onclick = ()=>{ BZ.more += 40; renderBilanz() };
}

function bzMin(sec){ const m = Math.floor(sec / 60), s = sec % 60; return m + ':' + String(s).padStart(2, '0') }

/* Mein Bereich: Übersicht, Form, Tore, Spieldauer */
function bzMeTab(list, disputed){
  const s = bzSum(list);
  let h = '<div class="card"><h2>Übersicht ' + tipBtn('bzSum') + '</h2>'
    + '<div class="bigpct">' + bzSL(s) + '</div>'
    + '<p class="center hint" style="margin-top:4px">' + (s.d ? 'Siege – Remis – Niederlagen' : 'Siege – Niederlagen') + ' · ' + bzRateLine(s) + '</p>'
    + kv('Form', bzForm(s.form))
    + kv('Aktuelle Serie', bzStreakText(s.cur))
    + kv('Längste Siegserie', s.best)
    + kv('Sätze', bzDiff(s.sw, s.sl))
    + kv('Tore', bzDiff(s.gf, s.ga));
  if(BZ.f.mode === 'all'){
    const e = bzSum(list.filter(m=>m.mode === 'single')), d = bzSum(list.filter(m=>m.mode === 'double'));
    if(e.n && d.n) h += kv('Einzel', bzSLR(e)) + kv('Doppel', bzSLR(d));
  }
  if(BZ.f.cat === 'all'){
    const r = bzSum(list.filter(m=>m.cat === 'ranked')), c = bzSum(list.filter(m=>m.cat === 'casual'));
    if(r.n && c.n) h += kv('Wertung', bzSLR(r)) + kv('Locker', bzSLR(c));
  }
  const notes = [];
  if(s.open) notes.push(s.open + (s.open === 1 ? ' Spiel wartet' : ' Spiele warten') + ' noch auf Bestätigung und ' + (s.open === 1 ? 'ist' : 'sind') + ' enthalten.');
  if(disputed) notes.push(disputed + (disputed === 1 ? ' strittiges Spiel zählt' : ' strittige Spiele zählen') + ' nicht.');
  if(notes.length) h += '<p class="hint">' + notes.join(' ') + '</p>';
  h += '</div>';

  const g = bzGoals(list);
  if(g.matches){
    const tot = g.off + g.def, po = tot ? Math.round(g.off * 100 / tot) : 0;
    h += '<div class="card"><h2>Deine Tore ' + tipBtn('bzGoals') + '</h2>'
      + kv('Tore', g.goals + ' in ' + g.matches + (g.matches === 1 ? ' Spiel' : ' Spielen')
           + ' · Ø ' + (g.goals / g.matches).toFixed(1).replace('.', ','));
    if(tot) h += '<div class="blockh">Sturm / Abwehr</div><div class="wrow"><div><b>Sturm</b><small>' + g.off + '</small></div>'
      + '<div class="wbar"><i style="width:' + po + '%"></i></div><b>' + po + '%</b></div>'
      + '<div class="wrow"><div><b>Abwehr</b><small>' + g.def + '</small></div><div class="wbar"><i style="width:' + (100 - po) + '%"></i></div><b>' + (100 - po) + '%</b></div>';
    if(g.own) h += kv('Eigentore', g.own);
    h += '</div>';
  } else if(list.some(m=>m.detail !== 'full')){
    h += '<div class="card"><h2>Deine Tore</h2><p class="lead">Tore, Sturm und Abwehr siehst du nur bei Spielen im Modus „Erweitert“.</p></div>';
  }

  h += bzPlayCard(list);

  const d = bzDur(list);
  if(d){
    h += '<div class="card"><h2>Spieldauer</h2>' + kv('Ø pro Spiel', bzMin(d.avg) + ' min')
      + kv('Kürzestes / längstes', bzMin(d.min) + ' / ' + bzMin(d.max) + ' min');
    if(d.days.length >= 2){
      const mx = Math.max(...d.days.map(x=>x.avg));
      h += '<div class="blockh">Ø je Spieltag</div>' + d.days.slice(-8).map(x=>'<div class="wrow"><div><b>' + fmtDate(x.at) + '</b><small>'
        + x.n + (x.n === 1 ? ' Spiel' : ' Spiele') + '</small></div><div class="wbar"><i style="width:' + Math.round(x.avg * 100 / mx) + '%"></i></div><b>' + bzMin(x.avg) + '</b></div>').join('');
    }
    h += '<p class="hint">Gemessene Spielzeit ohne Pausen. Ältere Spiele ohne Uhr: erstes bis letztes Tor.</p></div>';
  }
  return h;
}

function bzQ(x){ return x.n ? '<span class="nw">' + (x.n >= BZ_MIN_RATE ? pct(x.w / x.n) + ' <small>(' + x.w + '/' + x.n + ')</small>' : x.w + ' von ' + x.n) + '</span>' : '–' }
function bzPlayCard(list){
  const p = bzPlay(list), rv = bzRivals(list), tb = bzTables(list);
  let h = '';
  h += '<p class="hint" style="margin:0 0 4px">Siegquote in diesen Lagen</p>';
  if(p.close.n) h += kv('Knappe Spiele', bzQ(p.close));
  if(p.dec.n) h += kv('Entscheidungssätze', bzQ(p.dec));
  if(p.first.n + p.conc.n){
    h += kv('Du triffst zuerst', bzQ(p.first));
    h += kv('Gegner trifft zuerst', bzQ(p.conc));
  }
  if(p.comeback || p.blown) h += kv('Comebacks', p.comeback + ' gedreht / ' + p.blown + ' verspielt');
  if(p.shut.w || p.shut.l) h += kv('Zu-null-Sätze', p.shut.w + ' gewonnen / ' + p.shut.l + ' verloren');
  if(rv){
    h += '<div class="blockh">Gegner</div>' + kv('Lieblingsgegner', esc(rv.fav.nick) + ' <small>(' + bzSL(rv.fav) + ')</small>');
    if(rv.bog) h += kv('Angstgegner', esc(rv.bog.nick) + ' <small>(' + bzSL(rv.bog) + ')</small>');
    if(rv.partner) h += kv('Bester Partner', esc(rv.partner.nick) + ' <small>(' + bzSL(rv.partner) + ')</small>');
  }
  if(tb.length >= 2) h += '<div class="blockh">Tische</div>' + tb.slice(0, 5).map(t=>kv(esc(t.nick), bzSLR(t))).join('');
  if(!h) return '';
  return '<div class="card"><h2>Spielverhalten ' + tipBtn('bzPlay') + '</h2>' + h + '</div>';
}

/* Spiele: alles, was ich gespielt habe, je Tag */
function bzGamesTab(list){
  const days = bzDays(list), per = [];
  let shown = 0, h = '';
  for(const d of days){
    if(shown >= BZ.more) break;
    const ms = d.ms.slice().reverse(), sm = bzSum(d.ms);
    h += '<div class="card"><h2>' + fmtDate(d.at) + ' <small class="tag">' + sm.n + (sm.n === 1 ? ' Spiel' : ' Spiele') + ' · ' + bzSL(sm) + '</small></h2>';
    for(const m of ms){ h += bzGameRow(m); shown++ }
    h += '</div>';
  }
  if(shown < list.length) h += '<button class="big" id="bzMore">Ältere Spiele (' + (list.length - shown) + ')</button>';
  return h;
}
function bzGameRow(m){
  const sets = m.sets.map(x=>m.team === 1 ? x[0] + ':' + x[1] : x[1] + ':' + x[0]).join('  ');
  const vs = m.opps.map(p=>gName(p.nick, p.kind)).join(' &amp; '), mit = m.partner ? ' mit ' + gName(m.partner.nick, m.partner.kind) : '';
  return '<div class="mrow" data-mid="' + m.id + '"><div><b class="' + (m.draw ? '' : m.win ? 'up' : 'down') + '">'
    + (m.draw ? 'U' : m.win ? 'S' : 'N') + ' ' + (m.sets.length === 1 ? sets : m.sw + ':' + m.sl) + '</b><small>gegen ' + vs + (mit ? ' ·' + mit : '') + (m.sets.length > 1 ? ' · ' + sets : '') + (m.tbl ? ' · ' + esc(tblLabel(m.tbl, m.tn)) : '')
    + (m.cat === 'casual' ? ' · locker' : '') + (m.state === 'finished' ? ' · ⏳ unbestätigt' : '')
    + (m.elo != null && m.state === 'confirmed' ? ' · Elo ' + bzSigned(m.elo) : '') + '</small></div><span>' + new Date(m.at).toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'}) + '</span></div>';
}

/* Gegner, Partner, feste Paarungen */
function bzOppTab(list){
  let h = '<div class="card"><h2>Gegner</h2>' + bzRows(bzOpponents(list), 'opp')
    + '<p class="hint">Quote ab ' + BZ_MIN_RATE + ' Spielen. Antippen für den direkten Vergleich.</p></div>';
  const parts = bzPartners(list);
  if(parts.length) h += '<div class="card"><h2>Partner im Doppel</h2>' + bzRows(parts, 'part') + '</div>';
  const pairs = bzPairs(list).filter(p=>p.n >= 2);
  if(pairs.length) h += '<div class="card"><h2>Gegner-Paare</h2>' + bzRows(pairs, 'pair')
    + '<p class="hint">Feste Paarungen ab 2 Spielen.</p></div>';
  return h;
}

/* Elo-Verlauf je Spiel: nicht nach Zeit, damit zehn Spiele an einem Abend die Kurve nicht verzerren */
function bzBigCurve(gs){
  if(gs.length < 2) return '';
  const W = 320, H = 150, vals = gs.map(x=>x.after), start = gs[0].after - gs[0].delta;
  const all = [start].concat(vals), lo = Math.min(1000, ...all) - 8, hi = Math.max(1000, ...all) + 8;
  const x = i=>Math.round(8 + i * (W - 16) / gs.length), y = v=>Math.round(H - 10 - (v - lo) * (H - 20) / (hi - lo));
  const pts = [start].concat(vals).map((v,i)=>x(i) + ',' + y(v)).join(' ');
  let seps = '';
  for(let i = 1; i < gs.length; i++) if(gs[i].day !== gs[i-1].day) seps += '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="4" y2="' + (H - 4) + '" class="sep"/>';
  return '<svg class="bzbig" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">'
    + '<line x1="0" x2="' + W + '" y1="' + y(1000) + '" y2="' + y(1000) + '" class="ref"/>' + seps
    + '<polyline points="' + pts + '"/></svg>'
    + '<div class="bzax"><span>Start ' + start + '</span><span>' + gs.length + (gs.length === 1 ? ' Spiel' : ' Spiele') + '</span></div>';
}
function renderEloDetail(el){
  const E = BZ.el || {}, kind = BZ.eloKind;
  const gs = bzEloGames(E.history, kind), cur = E[kind];
  let h = '<button class="link" id="bzBack" style="padding-left:0">‹ Mein Bereich</button>'
    + '<div class="filters"><div class="chips sc" id="eloKind"></div></div>'
    + '<div class="card"><h2>Elo-Verlauf ' + (kind === 'single' ? 'Einzel' : 'Doppel') + '</h2>';
  if(!gs.length) h += '<p class="lead">Noch keine gewerteten Spiele in dieser Art.</p></div>';
  else {
    const vals = [gs[0].after - gs[0].delta].concat(gs.map(x=>x.after));
    h += '<div class="bigpct">' + (cur ? cur.rating : vals[vals.length-1]) + '</div>'
      + '<p class="center hint" style="margin-top:4px">' + gs.length + (gs.length === 1 ? ' Spiel' : ' Spiele') + ' · Höchstwert ' + Math.max(...vals) + ' · Tiefstwert ' + Math.min(...vals) + '</p>'
      + bzBigCurve(gs) + '<p class="hint">Jeder Schritt ist ein Spiel, gestrichelte Linien trennen Spieltage.</p></div>';
    h += bzDays(gs.map(x=>Object.assign({}, x, {at:x.at}))).map(d=>{
      const dl = d.ms.reduce((a,x)=>a + x.delta, 0);
      return '<div class="card"><h2>' + fmtDate(d.at) + ' <small class="tag">' + bzSigned(dl) + '</small></h2>'
        + d.ms.slice().reverse().map(x=>'<div class="mrow" data-mid="' + x.match + '"><div><b class="' + (x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : '') + '">' + bzSigned(x.delta)
          + '</b><small>Spiel ' + x.n + '</small></div><span><b>' + x.after + '</b></span></div>').join('') + '</div>';
    }).join('');
  }
  el.innerHTML = h;
  chips($('#eloKind'), [{v:'single',t:'Einzel'},{v:'double',t:'Doppel'}], v=>BZ.eloKind===v, v=>{ BZ.eloKind = v }, ()=>renderBilanz());
  $('#bzBack').onclick = ()=>{ BZ.view = null; renderBilanz(); window.scrollTo(0,0) };
  el.querySelectorAll('[data-mid]').forEach(r=>r.onclick = ()=>pOpenMatch(r.dataset.mid));
}

/* Direkter Vergleich mit einem Gegner */
function renderBilanzOpp(el, list){
  const ms = list.filter(m=>m.opps.some(p=>p.id === BZ.opp));
  const who = (ms.length ? ms[ms.length-1].opps.find(p=>p.id === BZ.opp) : null)
    || (BZ.raw.flatMap(m=>m.players).find(p=>p.id === BZ.opp)) || {nick:'?'};
  let h = '<button class="link" id="bzBack" style="padding-left:0">‹ Alle Gegner</button>' + bzFilters()
    + '<div class="card"><h2>Du gegen ' + gName(who.nick, who.kind) + '</h2>'
    + (who.kind === 'guest' ? '' : '<button class="link plink" data-prof="' + BZ.opp + '" data-nick="' + esc(who.nick) + '" style="padding-left:0">Profil von ' + esc(who.nick) + ' ›</button>');
  if(!ms.length){
    h += '<p class="lead">Für diese Auswahl keine Spiele.</p></div>';
    el.innerHTML = h; bzWireFilters(); $('#bzBack').onclick = ()=>{ BZ.opp = null; renderBilanz() }; return;
  }
  const s = bzSum(ms);
  const oe = k=>{ const x = ms.filter(m=>m.mode === k).pop(); const p = x && x.opps.find(q=>q.id === BZ.opp); return p && p.elo };
  const oel = [['single','Einzel'],['double','Doppel']].filter(([k])=>oe(k) != null).map(([k,t])=>t + ' ' + oe(k));
  if(oel.length) h += '<p class="center hint" style="margin:-4px 0 6px">Elo ' + esc(oel.join(' · ')) + '</p>';
  h += '<div class="bigpct">' + bzSL(s) + '</div>'
    + '<p class="center hint" style="margin-top:4px">' + bzRateLine(s) + '</p>'
    + kv('Form', bzForm(s.form)) + kv('Aktuelle Serie', bzStreakText(s.cur)) + kv('Längste Siegserie', s.best)
    + kv('Sätze', bzDiff(s.sw, s.sl)) + kv('Tore', bzDiff(s.gf, s.ga));
  const e = bzSum(ms.filter(m=>m.mode === 'single')), d = bzSum(ms.filter(m=>m.mode === 'double'));
  if(e.n && d.n) h += kv('Einzel', bzSL(e)) + kv('Doppel', bzSL(d));
  h += '</div>';

  const mon = bzMonths(ms);
  if(mon.length >= 2){
    h += '<div class="card"><h2>Verlauf</h2>' + mon.slice(-12).map(x=>{
      const r = x.w / x.n, faint = x.n < 3;
      const [y, mo] = x.key.split('-');
      return '<div class="wrow' + (faint ? ' faint' : '') + '"><div><b>' + mo + '/' + y.slice(2) + '</b><small>'
        + x.w + ' – ' + (x.n - x.w) + '</small></div><div class="wbar"><i style="width:' + Math.round(r*100) + '%"></i></div>'
        + '<b>' + (faint ? '' : pct(r)) + '</b></div>';
    }).join('') + '<p class="hint">Balken = Siegquote im Monat. Blass = weniger als 3 Spiele.</p></div>';
  }

  h += '<div class="card"><h2>Begegnungen</h2>' + ms.slice().reverse().slice(0, 20).map(m=>{
    const sets = m.sets.map(x=>m.team === 1 ? x[0] + ':' + x[1] : x[1] + ':' + x[0]).join('  ');
    const mit = m.partner ? ' · mit ' + esc(m.partner.nick) : '';
    return '<div class="mrow" data-mid="' + m.id + '"><div><b class="' + (m.draw ? '' : m.win ? 'up' : 'down') + '">'
      + (m.draw ? 'U' : m.win ? 'S' : 'N') + ' ' + m.sw + ':' + m.sl + '</b><small>'
      + (m.mode === 'single' ? 'Einzel' : 'Doppel') + mit + ' · ' + sets
      + (m.tbl ? ' · ' + esc(tblLabel(m.tbl, m.tn)) : '') + (m.cat === 'casual' ? ' · locker' : '') + (m.state === 'finished' ? ' · ⏳ unbestätigt' : ' · ✓')
      + (m.elo != null ? ' · Elo ' + bzSigned(m.elo) : '') + '</small></div>'
      + '<span>' + fmtDate(m.at) + '</span></div>';
  }).join('') + '</div>';
  el.innerHTML = h;
  bzWireFilters();
  $('#bzBack').onclick = ()=>{ BZ.opp = null; renderBilanz(); window.scrollTo(0,0) };
  el.querySelectorAll('[data-mid]').forEach(r=>r.onclick = ()=>pOpenMatch(r.dataset.mid));
}

function bzSigned(n){ return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n) }

/* Kleine Kurve (SVG), ohne Achsen. Linie bei 1000 als Bezug. */
function bzSpark(pts){
  if(pts.length < 2) return '';
  const W = 300, H = 56, lo = Math.min(1000, ...pts) - 10, hi = Math.max(1000, ...pts) + 10;
  const x = i=>Math.round(i * (W - 4) / (pts.length - 1)) + 2, y = v=>Math.round(H - 3 - (v - lo) * (H - 6) / (hi - lo));
  return '<svg class="bzspark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">'
    + '<line x1="0" x2="' + W + '" y1="' + y(1000) + '" y2="' + y(1000) + '" class="ref"/>'
    + '<polyline points="' + pts.map((v,i)=>x(i) + ',' + y(v)).join(' ') + '"/></svg>';
}

/* Wertungskarte: Einzel, Doppel, feste Paarungen. Unabhängig von den Filtern. */
function bzEloCard(){
  const E = BZ.el;
  if(!E || (!E.single && !E.double)){
    return '<div class="card"><h2>Wertung ' + tipBtn('bzElo') + '</h2><p class="lead">Noch keine. '
      + 'Gewertet werden bestätigte Spiele mit der Art „Wertung“.</p>'
      + '</div>';
  }
  let h = '<div class="card"><h2>Wertung ' + tipBtn('bzElo') + '</h2><div class="bzelo">';
  for(const [k,t] of [['single','Einzel'],['double','Doppel']]){
    const r = E[k];
    h += '<div><small>' + t + '</small>' + (r
      ? '<b>' + r.rating + '</b><small>' + r.games + (r.games === 1 ? ' Spiel' : ' Spiele')
        + (r.games < BZ_ELO_PROV ? ' · vorläufig' : '') + '</small>' + bzSpark(bzEloSeries(E.history, k))
      : '<b class="mute">–</b><small>noch keine</small>') + '</div>';
  }
  h += '</div>';
  const teams = (E.teams || []).filter(x=>x.games > 0);
  if(teams.length){
    h += '<div class="blockh">Feste Paarungen</div>' + teams.slice(0, 5).map(x=>kv('mit ' + esc(x.nick) + (tmName(PL.me && PL.me.id, x.partner) ? ' <small>' + esc(tmName(PL.me.id, x.partner)) + '</small>' : ''),
      x.rating + ' <small>(' + bzSL({w:x.wins, d:x.draws||0, l:x.games - x.wins - (x.draws||0)}) + ')</small>')).join('');
  }
  return h + (bzEloGames(E.history, 'single').length + bzEloGames(E.history, 'double').length
    ? '<button class="big" id="bzElo" style="margin-top:12px">Elo-Verlauf ansehen ›</button>' : '') + '</div>';
}
function bzWireElo(){
  const b = $('#bzElo'); if(b) b.onclick = ()=>{ BZ.view = 'elo'; renderBilanz(); window.scrollTo(0,0) };
}

/* ---------- Rangliste ---------- */
async function bzLoadLb(){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('leaderboard', {p_kind:BZ.lbKind});
    if(error) throw error;
    BZ.lb = {kind:BZ.lbKind, rows:data || []};
  }catch(e){ BZ.lb = {kind:BZ.lbKind, rows:null} }
  if(curScreen() === 'rank' && BZ.tab === 'rank' && !BZ.view) renderBilanz();
}

function renderLeaderboard(el){
  const me = PL.me, opt = !!(me && me.ranking_opt_in);
  let h = '<div class="filters"><div class="chips sc" id="bzTabs"></div><div class="chips sc" id="lbKind"></div></div>';
  const lb = BZ.lb && BZ.lb.kind === BZ.lbKind ? BZ.lb : null;
  h += '<div class="card"><h2>Rangliste ' + tipBtn('bzRanking') + '</h2>';
  if(!lb) h += '<p class="hint" style="margin:0">Wird geladen …</p>';
  else if(!lb.rows) h += '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>';
  else if(!lb.rows.length) h += '<p class="lead">Noch niemand. In der Rangliste steht, wer zugestimmt und mindestens 10 gewertete Spiele hat.</p>';
  else h += lb.rows.map((r,i)=>'<div class="mrow lbrow' + (r.me ? ' me' : '') + '"' + (String(r.id).includes('+') ? '' : ' data-prof="' + r.id + '" data-nick="' + esc(r.nick) + '"') + '><b class="lbpos">' + (i + 1) + '</b><div><b>'
      + esc(r.tname || r.nick) + '</b><small>' + (r.tname ? esc(r.nick) + ' · ' : '') + r.games + ' Spiele · ' + bzSL({w:r.wins, d:r.draws||0, l:r.games - r.wins - (r.draws||0)}) + '</small></div>'
      + '<span><b>' + r.rating + '</b></span></div>').join('');
  h += '</div>';
  h += '<div class="card"><h2>Deine Teilnahme</h2><p class="lead">' + (opt
      ? 'Du stehst in der Rangliste, sobald du 10 gewertete Spiele hast. Alle Nutzer sehen dann deinen Nickname und deine Wertung.'
      : 'Du stehst nicht in der Rangliste. Deine Wertung sehen nur Leute, mit denen du gespielt hast.') + '</p>'
    + '<button class="big' + (opt ? '' : ' primary') + '" id="lbOpt">' + (opt ? 'Aus der Rangliste nehmen' : 'In der Rangliste erscheinen') + '</button>'
    + '<p class="hint">Gäste stehen nie in der Rangliste. Feste Paarungen nur, wenn beide zugestimmt haben.</p></div>';
  el.innerHTML = h;
  chips($('#lbKind'), [{v:'single',t:'Einzel'},{v:'double',t:'Doppel'},{v:'team',t:'Paarungen'}], v=>BZ.lbKind===v,
    v=>{ BZ.lbKind = v }, ()=>{ renderBilanz(); bzLoadLb() });
  chips($('#bzTabs'), [{v:'me',t:'Mein Bereich'},{v:'games',t:'Spiele'},{v:'opp',t:'Gegner'},{v:'rank',t:'Rangliste'}],
    v=>BZ.tab===v, v=>{ BZ.tab = v; BZ.opp = null; BZ.more = 40 }, ()=>{ renderBilanz(); window.scrollTo(0,0) });
  $('#lbOpt').onclick = bzToggleOptIn;
}

/* Zustimmung ist ausdrücklich und widerrufbar – darum mit eigenem Dialog. */
async function bzToggleOptIn(){
  if(!PL.me) return;
  const on = !PL.me.ranking_opt_in;
  if(on && !await ask('Alle Nutzer der App sehen dann deinen Nickname, deine Wertung und deine Bilanz in der Rangliste. Auf der Tischseite eines Tisches, an dem du gespielt hast, steht außerdem, wie viel Elo du dort gewonnen oder verloren hast. '
      + 'Du kannst das jederzeit zurücknehmen; dein Eintrag verschwindet dann sofort.', {title:'In der Rangliste erscheinen?', ok:'Zustimmen'})) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.from('players').update({ranking_opt_in:on}).eq('id', PL.me.id);
    if(error) throw error;
    PL.me.ranking_opt_in = on; savePL();
    toast(on ? 'Zugestimmt' : 'Aus der Rangliste genommen');
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
  BZ.lb = null; renderBilanz(); bzLoadLb();
}

/* ---------- Spielerprofil (Mitspieler, Gruppen, Lobby) ----------
   Zahlen kommen fertig vom Server (player_profile). Wer es sehen darf, bestimmt die Person selbst
   (Mehr › Spieler-Profil). Keine einzelnen Spiele, keine E-Mail, keine Trainingsdaten. */
function bzProfileHtml(p){
  const R = p.ratings || {}, kinds = [['single','Einzel'],['double','Doppel']].filter(([k])=>R[k] && R[k].games > 0);
  const n = kinds.reduce((a,[k])=>a + R[k].games, 0), w = kinds.reduce((a,[k])=>a + R[k].wins, 0), d = kinds.reduce((a,[k])=>a + (R[k].draws || 0), 0);
  let h = '<h3 class="dtitle">' + esc(p.nick) + (p.me ? ' <small class="tag">du</small>' : '') + '</h3>';
  if(!n) return h + '<p class="dmsg">Noch keine gewerteten Spiele.</p>';
  h += '<div class="bigpct" style="font-size:32px">' + bzSL({w, d, l:n - w - d}) + '</div>'
    + '<p class="center hint" style="margin-top:2px">' + n + (n === 1 ? ' gewertetes Spiel' : ' gewertete Spiele')
    + (p.since ? ' · seit ' + fmtDate(Date.parse(p.since)) : '') + (n >= BZ_MIN_RATE ? ' · ' + pct(w / n) + ' Siege' : '') + '</p>';
  const F = p.form || [];
  if(F.length) h += '<div class="pform" aria-label="Letzte Spiele">' + F.map(r=>'<span class="pf ' + r + '">' + r + '</span>').join('') + '<small>letzte Spiele, neuestes links</small></div>';
  for(const [k,t] of kinds) if(p.rank && p.rank[k]) h += kv('Rangliste ' + t, '<b>' + p.rank[k].pos + '.</b> <small>von ' + p.rank[k].of + '</small>');
  for(const [k,t] of kinds){
    h += kv('Elo ' + t, '<b>' + R[k].rating + '</b> <small>' + R[k].games + (R[k].games === 1 ? ' Spiel' : ' Spiele')
      + (R[k].games < 10 ? ' · vorläufig' : '') + '</small>');
  }
  for(const [k,t] of kinds){
    const hs = (p.history || []).filter(x=>x[0] === k);
    if(hs.length < 2) continue;
    const gs = hs.map((x,i)=>({after:x[1], delta:x[1] - (i ? hs[i-1][1] : 1000), day:bzDay(x[2])}));
    h += '<div class="blockh">Elo-Verlauf ' + t + '</div>' + bzBigCurve(gs);
  }
  const g = p.goals || {}, gt = (g.off || 0) + (g.def || 0);
  if(g.games > 0 && gt > 0){
    h += '<div class="blockh">Tore</div>' + kv('Aus dem Sturm', g.off + ' <small>' + pct(g.off / gt) + '</small>')
      + kv('Aus der Abwehr', g.def + ' <small>' + pct(g.def / gt) + '</small>')
      + (g.own ? kv('Eigentore', g.own) : '')
      + '<p class="hint">Aus ' + g.games + (g.games === 1 ? ' Spiel' : ' Spielen') + ' mit Torerfassung.</p>';
  }
  return h;
}
async function bzProfile(id, nick){
  let p;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('player_profile', {p_player:id});
    if(r.error) throw r.error;
    p = r.data;
  }catch(e){
    const c = String((e && e.code) || ''), m = String((e && e.message) || e);
    toast(c === '42501' || /nicht sichtbar/i.test(m) ? (nick ? nick + ' hat das Profil nicht freigegeben' : 'Profil nicht freigegeben')
      : c === 'P0002' || /Kein Profil/i.test(m) ? 'Gäste und gelöschte Konten haben kein Profil' : errText(e, 'Profil nicht geladen'));
    return;
  }
  const vs = !p.me && typeof BZ !== 'undefined' && BZ.raw && BZ.raw.some(m=>m.players.some(x=>x.id === id));
  const btns = (vs ? [{t:'Du gegen ' + p.nick + ' ›', v:'vs'}] : []).concat([{t:'Schließen', v:true, cls:'primary', cancel:true}]);
  const v = await dlg(bzProfileHtml(p), btns);
  if(v === 'vs'){ BZ.tab = 'opp'; BZ.opp = id; BZ.view = null; show('rank'); renderBilanz(); window.scrollTo(0,0) }
}
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-prof]');
  if(b){ e.preventDefault(); e.stopPropagation(); bzProfile(b.dataset.prof, b.dataset.nick) }
}, true);
