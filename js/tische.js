'use strict';
/* ---------- Tische mit QR-Code (v3.50) ----------
   Ein Tisch ist der echte Tisch mit Aufkleber (anders als das Tischmodell aus tisch.js).
   Gruppenmitglieder sehen die Tische ihrer Gruppe mit Status: frei, Lobby offen, Spiel läuft.
   Mitspielen: per QR-Code am Tisch oder (v3.70) über Spielstart › Tischlobby bzw. „Hier spielen“ in der Suche (pTableEnter in play.js).
   Verwalten (Name, Modell, sperren, Code erneuern, löschen): Ersteller und Admins der Gruppe. Server prüft alles. */
const TQ = {rows:{}, at:{}, busy:false};
const tqKey = g => g || 'own';

async function tqLoad(gid){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tables_list', {p_group:gid || null});
    if(error) throw error;
    TQ.rows[tqKey(gid)] = data || []; TQ.at[tqKey(gid)] = Date.now(); TQ.at.mine = 0;   // Tischübersicht beim nächsten Zeichnen neu laden
  }catch(e){ if(!TQ.rows[tqKey(gid)]) TQ.rows[tqKey(gid)] = null }
  if(curScreen() === 'groups' && (gid ? GR.open === gid : !GR.open)) renderGroups();
}
/* Beim Zeichnen aufrufen: lädt nach, wenn nichts da oder älter als 20 s */
function tqWant(gid){
  const k = tqKey(gid);
  if(TQ.rows[k] === undefined || Date.now() - (TQ.at[k] || 0) > 20e3){ TQ.at[k] = Date.now(); tqLoad(gid) }
  return TQ.rows[k];
}

function tqStatus(s){
  if(!s || s.state === 'free') return {cls:'free', t:'frei'};
  if(s.state === 'lobby') return {cls:'lobby', t:'Lobby offen' + (s.players && s.players.length ? ' · ' + s.players.join(', ') : '')};
  const t1 = (s.team1 || []).join(' & '), t2 = (s.team2 || []).join(' & ');
  const sc = (s.stw > 1 ? s.sets1 + ':' + s.sets2 + ' Sätze, ' : '') + s.score1 + ':' + s.score2;
  return {cls:'play', t:'Spiel läuft · ' + t1 + ' gegen ' + t2 + ' · ' + sc};
}

/* Eine Zeile der Tischliste (v3.62): Status, darunter Spiele gesamt und zuletzt gespielt; rechts Spiele je Wochentag als Mini-Balken */
function tqAgo(iso){
  const d = new Date(iso), t = new Date(), day = x=>Math.floor((new Date(x.getFullYear(), x.getMonth(), x.getDate())) / 864e5);
  const n = day(t) - day(d);
  if(n <= 0) return 'heute'; if(n === 1) return 'gestern'; if(n < 7) return 'vor ' + n + ' Tagen';
  return d.toLocaleDateString('de-DE', {day:'2-digit', month:'2-digit'}) + (d.getFullYear() !== t.getFullYear() ? '.' + String(d.getFullYear()).slice(2) : '');
}
function tqRow(t){
  const st = tqStatus(t.status), u = t.use || null;
  let use = '', bars = '';
  if(u && u.games){
    use = '<small class="tquse">' + u.games + (u.games === 1 ? ' Spiel' : ' Spiele') + (u.last ? ' · zuletzt ' + tqAgo(u.last) : '') + '</small>';
    const wd = u.wd || [], mx = Math.max(1, ...wd);
    bars = '<span class="tqbars" aria-label="Spiele je Wochentag">' + wd.map((n,i)=>'<span><i style="height:' + Math.max(8, Math.round(n / mx * 100)) + '%" class="'
      + (!n ? 'z' : n === mx ? 'hi' : '') + '"></i><em>' + 'MDMDFSS'[i] + '</em></span>').join('') + '</span>';
  } else if(u) use = '<small class="tquse">noch kein Spiel</small>';
  return '<button class="pickrow tqrow' + (bars ? ' wbars' : '') + '" data-tq="' + t.id + '"><span class="tqdot ' + st.cls + '"></span><b>' + esc(t.name) + '</b>'
    + '<small>' + (t.locked ? 'gesperrt' : esc(st.t)) + '</small>' + use + bars + '</button>';
}

/* Karte „Tische“ für eine Gruppe (gid) oder die eigenen ohne Gruppe (gid = null) */
function tqCard(gid){
  if(gid === 'played') return tqPlayedCard();
  const rows = tqWant(gid);
  if(!gid && (!rows || !rows.length)) return '';
  let h = '<div class="card"><h2>' + (gid ? 'Tische' : 'Tische ohne Gruppe') + '</h2>';
  if(rows === undefined) h += '<p class="hint" style="margin:0">Wird geladen …</p>';
  else if(rows === null) h += '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>';
  else if(!rows.length) h += '<p class="lead">Noch kein Tisch. Ein Tisch bekommt einen festen QR-Code zum Aufkleben: '
    + 'Wer ihn scannt, landet in der Lobby am Tisch oder eröffnet sie.</p>';
  else h += rows.map(tqRow).join('');
  if(gid) h += '<button class="big" id="tqNew" style="margin-top:8px">Tisch anlegen</button>';
  return h + '</div>';
}
/* Tische, an denen ich gespielt habe, die aber nicht mir oder meinen Gruppen gehören (v3.57): Tischbuch und Zuschauen */
async function tqLoadPlayed(){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tables_played');
    if(error) throw error;
    TQ.rows.played = data || [];
  }catch(e){ if(!TQ.rows.played) TQ.rows.played = null }
  TQ.at.played = Date.now();
  if(curScreen() === 'groups' && !GR.open) renderGroups();
}
function tqPlayedCard(){
  if(TQ.rows.played === undefined || Date.now() - (TQ.at.played || 0) > 20e3){ TQ.at.played = Date.now(); tqLoadPlayed() }
  const rows = TQ.rows.played;
  if(!rows || !rows.length) return '';
  return '<div class="card"><h2>Hier hast du gespielt</h2>' + rows.map(tqRow).join('')
    + '<p class="hint" style="margin:6px 0 0">Tischbuch und Zuschauen. Mitspielen nur über den QR-Code am Tisch.</p></div>';
}
function tqWire(gid){
  document.querySelectorAll('[data-tq]').forEach(b=>b.onclick = ()=>{
    const t = (TQ.rows[tqKey(gid)] || []).concat(TQ.rows.own || [], TQ.rows.played || [], TQ.rows.mine || []).find(x=>x.id === b.dataset.tq);
    if(t) tqOpen(t, gid);
  });
  const n = $('#tqNew'); if(n) n.onclick = ()=>tqCreate(gid);
  const n2 = $('#tqNewOwn'); if(n2) n2.onclick = ()=>tqCreate(null);
}

/* ---------- Entdecken › Tische (v3.65) ----------
   Tischübersicht unabhängig von Gruppen: „Meine Tische“ (angelegt, Gruppentische, gespielt) aus tables_mine, darüber die Suche
   nach öffentlichen Tischen (Schalter „Öffentlich auffindbar“) aus tables_search – nach Text oder „In der Nähe“. Ergebnisse zeigen nie den QR-Code. */
const TX = {q:'', geo:null, res:null, tok:0, timer:null, err:null};
async function tqLoadMine(){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tables_mine');
    if(error) throw error;
    TQ.rows.mine = data || [];
  }catch(e){ if(!TQ.rows.mine) TQ.rows.mine = null }
  TQ.at.mine = Date.now();
  if(curScreen() === 'groups' && !GR.open && GR.sub === 'tische') txDrawRes();
}
function tqMineWant(){
  if(TQ.rows.mine === undefined || Date.now() - (TQ.at.mine || 0) > 20e3){ TQ.at.mine = Date.now(); tqLoadMine() }
  return TQ.rows.mine;
}
function txState(st){ return st === 'playing' ? {cls:'play', t:'Spiel läuft'} : st === 'lobby' ? {cls:'lobby', t:'Lobby offen'} : {cls:'free', t:'frei'} }
function txPlace(r){ const p = r.place || {}; return [p.name, p.city].filter(Boolean).join(', ') }
function txRow(r){
  const st = txState(r.state), sub = [txPlace(r), r.model ? tblLabel(r.model, r.model_name) : '', r.dist_km != null ? String(r.dist_km).replace('.', ',') + ' km' : ''].filter(Boolean).join(' · ');
  return '<button class="pickrow tqrow txrow" data-txp="' + r.id + '"><span class="tqdot ' + st.cls + '"></span><b>' + esc(r.name) + '</b>'
    + '<small>' + (r.locked ? 'gesperrt' : esc(st.t)) + '</small>' + (sub ? '<small class="tquse">' + esc(sub) + '</small>' : '') + '</button>';
}
function txDrawRes(){
  const el = $('#txRes'); if(!el) return;
  const searching = TX.q.trim().length >= 2 || TX.geo;
  let h = '';
  if(searching){
    if(TX.err) h = '<div class="card"><p class="lead">' + esc(TX.err) + '</p></div>';
    else if(TX.res === null) h = '<div class="card"><p class="hint" style="margin:0">Suche …</p></div>';
    else h = '<div class="card"><h2>' + (TX.geo ? 'In der Nähe' : 'Gefunden') + '</h2>'
      + (TX.res.length ? TX.res.map(txRow).join('') : '<p class="lead">Kein Tisch gefunden. Es erscheinen nur Tische, die ihr Verwalter öffentlich auffindbar gemacht hat.</p>') + '</div>';
  } else {
    const rows = tqMineWant();
    h = '<div class="card"><h2>Meine Tische</h2>';
    if(rows === undefined) h += '<p class="hint" style="margin:0">Wird geladen …</p>';
    else if(rows === null) h += '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>';
    else if(!rows.length) h += '<p class="lead">Noch keiner. Scanne den QR-Code an einem Tisch, oder lege einen eigenen an. Ein Tisch bekommt einen festen QR-Code zum Aufkleben.</p>';
    else h += rows.map(tqRow).join('');
    h += '<button class="link plink2" id="tqNewOwn">Tisch ohne Gruppe anlegen ›</button></div>'
      + '<p class="hint txhint">Hier erscheinen Tische, die ihr Verwalter auffindbar gemacht hat. Mitspielen geht über „Hier spielen“, den QR-Code am Tisch oder Spiel starten › Tischlobby.</p>';
  }
  el.innerHTML = h;
  if(typeof tqWire === 'function') tqWire(null);
  el.querySelectorAll('[data-txp]').forEach(b=>b.onclick = ()=>{
    const r = (TX.res || []).find(x=>x.id === b.dataset.txp); if(!r) return;
    const mine = r.seen && (TQ.rows.mine || []).find(x=>x.id === r.id);
    if(mine) tqOpen(mine, null); else tqPublic(r);
  });
}
async function txSearch(){
  const tok = ++TX.tok, q = TX.q.trim();
  if(q.length < 2 && !TX.geo){ TX.res = null; TX.err = null; txDrawRes(); return }
  TX.res = null; TX.err = null; txDrawRes();
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tables_search', {p_q:q.length >= 2 ? q : null, p_lat:TX.geo ? TX.geo.lat : null, p_lon:TX.geo ? TX.geo.lon : null, p_limit:30});
    if(error) throw error;
    if(tok !== TX.tok) return;
    TX.res = data || [];
  }catch(e){ if(tok !== TX.tok) return; TX.err = errText(e, 'Suche nicht möglich') }
  txDrawRes();
}
function renderTische(el, subHead){
  el.innerHTML = subHead + '<div class="card txsearch"><input type="search" id="txQ" class="dinput" placeholder="Tisch, Ort oder Stadt suchen" autocomplete="off" value="' + esc(TX.q) + '">'
    + '<div class="txbtns"><button class="link" id="txNear">' + (TX.geo ? '📍 Nähe aus' : '📍 In der Nähe') + '</button></div></div><div id="txRes"></div>';
  $('#txQ').oninput = e=>{ TX.q = e.target.value; clearTimeout(TX.timer); TX.timer = setTimeout(txSearch, 350) };
  $('#txNear').onclick = ()=>{
    if(TX.geo){ TX.geo = null; $('#txNear').textContent = '📍 In der Nähe'; return txSearch() }
    if(!navigator.geolocation){ toast('Standort wird hier nicht unterstützt'); return }
    $('#txNear').textContent = 'Suche Standort …';
    navigator.geolocation.getCurrentPosition(
      pos=>{ TX.geo = {lat:pos.coords.latitude, lon:pos.coords.longitude}; $('#txNear') && ($('#txNear').textContent = '📍 Nähe aus'); txSearch() },
      err=>{ $('#txNear') && ($('#txNear').textContent = '📍 In der Nähe'); toast(err && err.code === 1 ? 'Standort nicht erlaubt – bitte in den Browser-Einstellungen freigeben' : 'Standort nicht gefunden, bitte noch einmal') },
      {enableHighAccuracy:false, timeout:12000, maximumAge:60000});
  };
  if(TX.q.trim().length >= 2 || TX.geo){ if(TX.res === null && !TX.err) txSearch(); else txDrawRes() } else txDrawRes();
}
/* Öffentliche Karte eines fremden Tisches: nur das, was die Suche liefert. „Hier spielen“ steigt ohne QR-Code ein (table_enter_id). */
function tqPublic(r){
  const p = r.place || {}, st = txState(r.state);
  const link = p.lat != null ? '<p class="tsmap" style="text-align:left"><a class="link" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=' + p.lat + '&amp;mlon=' + p.lon + '#map=18/' + p.lat + '/' + p.lon + '">Auf der Karte ansehen ›</a></p>' : '';
  return dlg('<h3 class="dtitle">' + esc(r.name) + '</h3>'
    + (txPlace(r) ? kv('Ort', esc(txPlace(r))) : '') + (r.model ? kv('Tischmodell', esc(tblLabel(r.model, r.model_name))) : '')
    + kv('Status', '<span class="tqdot ' + st.cls + '"></span> ' + esc(r.locked ? 'gesperrt' : st.t))
    + (r.dist_km != null ? kv('Entfernung', esc(String(r.dist_km).replace('.', ',')) + ' km') : '') + link
    + '<p class="dmsg">Spiele an diesem Tisch zählen für die Tischstatistik: Rangliste, Rekorde und mehr.</p>',
    [{t:'Hier spielen', v:'play', cls:'primary'}, {t:'Schließen', v:null, cancel:true}]).then(v=>{ if(v === 'play' && typeof pTableEnter === 'function'){ go('play'); return pTableEnter(null, r.id) } });
}
/* Gruppenseite: Orte der Gruppe, abgeleitet aus den Orten ihrer Tische */
function tqPlacesCard(gid){
  const rows = TQ.rows[tqKey(gid)];
  if(!rows) return '';
  const seen = new Set(), items = [];
  rows.forEach(t=>{
    const p = t.place; if(!p) return;
    const nm = [p.name, p.city].filter(Boolean).join(', '); if(!nm || seen.has(nm)) return;
    seen.add(nm); items.push({nm, lat:p.lat, lon:p.lon, n:rows.filter(x=>x.place && [x.place.name, x.place.city].filter(Boolean).join(', ') === nm).length});
  });
  if(!items.length) return '';
  return '<div class="card"><h2>Orte</h2>' + items.map(i=>'<div class="kv"><span>📍 ' + esc(i.nm) + '</span><b>' + (i.lat != null ? '<a class="link" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=' + i.lat + '&amp;mlon=' + i.lon + '#map=18/' + i.lat + '/' + i.lon + '">Karte ›</a> ' : '')
    + i.n + (i.n === 1 ? ' Tisch' : ' Tische') + '</b></div>').join('') + '</div>';
}

async function tqQr(t){
  try{
    const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
    q.addData(qrJoinUrl(t.code, 'table')); q.make();
    return q.createSvgTag({cellSize:8, margin:4, scalable:true});
  }catch(e){ return '' }
}

/* Tisch antippen → Tischseite (v3.61). Die Aktionen von früher stehen im Reiter „Tisch“ und laufen über tqAction. */
function tqOpen(t, gid){ return tsOpen(t, gid, 'stats') }
async function tqAction(t, gid, v){
  if(v === 'print'){
    const w = await dlg('<h3 class="dtitle">QR-Code drucken</h3><p class="dmsg"><b>Bierdeckel:</b> 10,7 × 10,7 cm, als PDF – zum Aufkleben auf den Tisch oder auf einen Bierdeckel. '
      + 'Beim Drucken „Tatsächliche Größe“ bzw. 100 % wählen.</p><p class="dmsg"><b>Aushang:</b> A4-Seite mit großem Code und kurzer Anleitung.</p>',
      [{t:'Bierdeckel (PDF)', v:'coaster', cls:'primary'}, {t:'A4-Aushang', v:'a4'}, {t:'Abbrechen', v:null, cancel:true}]);
    if(w === 'coaster') return tqCoaster(t);
    if(w === 'a4') return tqPrint(t);
    return;
  }
  if(v === 'watch') return tqWatch(t);
  if(v === 'edit') return tqEdit(t, gid);
  if(v === 'place') return tqPlace(t, gid);
  if(v === 'house') return tqHouse(t, gid);
  if(v === 'group') return tqGroup(t, gid);
  if(v === 'merge') return tqMerge(t, gid);
  if(v === 'lock') return tqSave(t, gid, {locked:!t.locked}, t.locked ? 'Tisch entsperrt' : 'Tisch gesperrt');
  if(v === 'code'){
    if(await ask('Der alte QR-Code funktioniert danach nicht mehr. Den Aufkleber musst du neu drucken.', {title:'Code erneuern?', ok:'Erneuern'}))
      return tqSave(t, gid, {newCode:true}, 'Neuer Code – bitte neu drucken');
    return;
  }
  if(v === 'del'){
    if(!await ask('„' + t.name + '“ wird gelöscht, der QR-Code funktioniert nicht mehr. Gespielte Spiele bleiben.', {title:'Tisch löschen?', ok:'Löschen', danger:true})) return;
    try{ const {sb} = await pSb(); const {error} = await sb.rpc('table_delete', {p_table:t.id}); if(error) throw error; toast('Tisch gelöscht'); tsClose() }
    catch(e){ toast(errText(e, 'Nicht gelöscht')) }
    return tqLoad(gid);
  }
}

/* ---------- Tischseite (v3.61) ----------
   Eigene Seite über allem (auch über der Lobby, die dahinter offen bleibt). Zwei Reiter:
   „Statistik“ (Standard) aus table_stats in einem Aufruf, „Tisch“ mit QR, Hausregeln, Zuschauen, Drucken, Verwalten.
   Filter Zeitraum (alles / 30 / 7 Tage) und Einzel/Doppel werden gemerkt. */
const TS = {t:null, gid:null, tab:'stats', d:null, el:null, tok:0, err:null, f:{days:null, mode:null}};
try{ Object.assign(TS.f, JSON.parse(localStorage.getItem('kt_ts') || '{}')) }catch(e){}
function tsClose(){ if(TS.el) TS.el.remove(); TS.el = null; TS.d = null }
function tsOpen(t, gid, tab){
  tsClose();
  TS.t = t; TS.gid = gid || null; TS.tab = tab || 'stats'; TS.d = null; TS.err = null;
  const o = document.createElement('div'); o.className = 'tsview'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Tischseite');
  o.innerHTML = '<div class="tsbody"></div>';
  o.addEventListener('click', tsClick);
  document.body.appendChild(o); TS.el = o;
  tsDraw(); tsLoad();
}
async function tsLoad(){
  const tok = ++TS.tok;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('table_stats', {p_table:TS.t.id, p_days:TS.f.days, p_mode:TS.f.mode});
    if(error) throw error;
    if(tok !== TS.tok || !TS.el) return;
    TS.d = data; TS.err = null; if(data && data.table) TS.t = data.table;
  }catch(e){ if(tok !== TS.tok) return; TS.err = errText(e, 'Tischseite konnte nicht geladen werden') }
  tsDraw();
}
function tsNames(a){ return (a || []).map(x=>esc(x.n) + (x.g ? gTag('guest') : '')).join(' &amp; ') || '?' }
/* Ein Satz: der Stand (5:3). Mehrere: Sätze fett, Stände klein darunter */
function tsScore(x){ const ss = x.sets || [];
  if(ss.length === 1) return '<b>' + ss[0][0] + ':' + ss[0][1] + '</b>';
  return '<b>' + x.w1 + ':' + x.w2 + '</b>' + (ss.length ? '<small class="tssets">' + ss.map(q=>q[0] + ':' + q[1]).join(' · ') + '</small>' : '') }
/* Tore eines Schützen aufgeteilt: Sturm und Abwehr im Doppel, Einzel extra – zusammen ergibt es die Zahl rechts */
function tsGoalParts(x){
  const p = [];
  if(x.off) p.push(x.off + ' Sturm');
  if(x.def) p.push(x.def + ' Abwehr');
  if(x.nopos) p.push(x.nopos + ' Doppel o. Position');
  if(x.single) p.push(x.single + ' Einzel');
  return p.join(' · ') || '–';
}
function tsPlay(n){ return n === 1 ? '1 Spiel' : n + ' Spiele' }
function tsDraw(){
  if(!TS.el) return;
  const t = TS.t, st = t.status ? tqStatus(t.status) : null;
  let h = '<div class="tshead"><button class="link" data-ts="back">‹ Zurück</button><div><b>' + esc(t.name) + '</b>'
    + (st ? '<small><span class="tqdot ' + st.cls + '"></span>' + (t.locked ? 'gesperrt' : esc(st.t)) + '</small>' : '<small>Tischseite</small>') + '</div><span></span></div>'
    + '<div class="tstabs" role="tablist">' + [['stats', 'Statistik'], ['table', 'Tisch']].map(([k, l])=>
        '<button role="tab" data-ts="tab" data-v="' + k + '" class="' + (TS.tab === k ? 'on' : '') + '" aria-selected="' + (TS.tab === k) + '">' + l + '</button>').join('') + '</div>';
  h += TS.tab === 'stats' ? tsStatsHtml() : tsTableHtml();
  TS.el.querySelector('.tsbody').innerHTML = h;
  if(TS.tab === 'table') tsQrFill();
}
function tsChips(){
  const c = (k, v, l)=>'<button class="' + (TS.f[k] === v ? 'on' : '') + '" data-ts="f" data-k="' + k + '" data-v="' + (v == null ? '' : v) + '">' + l + '</button>';
  return '<div class="tsfilter"><div class="tsseg" aria-label="Zeitraum">' + c('days', null, 'Alles') + c('days', 30, '30 T.') + c('days', 7, '7 T.') + '</div>'
    + '<div class="tsseg" aria-label="Modus">' + c('mode', null, 'Beide') + c('mode', 'single', 'Einzel') + c('mode', 'double', 'Doppel') + '</div></div>';
}
function tsBars(vals, labels, cls){
  const mx = Math.max(1, ...vals);
  return '<div class="tsbars ' + (cls || '') + '">' + vals.map((v,i)=>'<div><i style="height:' + Math.round(v / mx * 100) + '%"' + (v ? '' : ' class="z"') + '></i>'
    + (labels ? '<small>' + labels[i] + '</small>' : '') + '</div>').join('') + '</div>';
}
function tsStatsHtml(){
  let h = tsChips();
  if(TS.err) return h + '<div class="card"><p class="lead">' + esc(TS.err) + '</p><button class="big" data-ts="reload">Nochmal laden</button></div>';
  const d = TS.d;
  if(!d) return h + '<div class="card"><p class="hint" style="margin:0">Wird geladen …</p></div>';
  if(!d.games) return h + '<div class="card"><p class="lead">' + (TS.f.days || TS.f.mode ? 'In diesem Zeitraum bzw. Modus gab es hier kein Spiel.'
    : 'Hier wurde noch kein Spiel gespielt. Gezählt werden beendete Spiele aus Lobbys an diesem Tisch – also nach einem Scan des QR-Codes.') + '</p></div>';
  // Kopf: Tischkönig und Eckzahlen
  const k = d.king, dw = d.week - d.prev_week;
  h += '<div class="card tsking">' + (k ? '<div class="tscrown" aria-hidden="true">👑</div><div><small>Tischkönig</small><button class="tsname big1" data-ts="prof" data-id="' + k.id + '" data-n="' + esc(k.nick) + '">' + esc(k.nick) + '</button>'
      + '<span>' + k.wins + (k.wins === 1 ? ' Sieg' : ' Siege') + ' aus ' + tsPlay(k.games) + '</span></div>'
      : '<div><small>Tischkönig</small><span>Noch keiner – dafür braucht es mindestens 3 Spiele.</span></div>') + '</div>';
  h += '<div class="tsnums">'
    + '<div><b>' + d.games + '</b><small>Spiele</small></div>'
    + '<div><b>' + d.players + '</b><small>Spieler</small></div>'
    + '<div><b>' + d.week + '</b><small>diese Woche' + (d.week || d.prev_week ? ' · <span class="' + (dw > 0 ? 'up' : dw < 0 ? 'down' : '') + '">' + (dw > 0 ? '+' : dw < 0 ? '−' : '±') + Math.abs(dw) + '</span>' : '') + '</small></div>'
    + '<div><b>' + (d.avg_ms ? pMMSS(d.avg_ms) : '–') + '</b><small>Ø Spielzeit</small></div></div>';
  if(d.first) h += '<p class="hint tsseit">Seit ' + esc(fmtDate(Date.parse(d.first))) + (d.last_at ? ' · zuletzt ' + esc(fmtDate(Date.parse(d.last_at), true)) : '') + '</p>';
  // Rangliste
  h += '<div class="card"><h2>Rangliste am Tisch</h2>' + d.rank.map((r,i)=>'<div class="mrow tsrank"><div><b>' + (i + 1) + '.</b> <button class="tsname" data-ts="prof" data-id="' + r.id + '" data-n="' + esc(r.nick) + '">' + esc(r.nick) + '</button>'
      + '<small>' + r.wins + '–' + r.losses + ' · ' + tsPlay(r.games) + '</small></div><span><b>' + Math.round(r.wins / r.games * 100) + ' %</b></span></div>').join('')
    + '<p class="hint">Nach Siegen, bei Gleichstand nach Quote. Nur Spieler mit Konto.</p></div>';
  // Elo am Tisch
  const eloRow = (x)=>'<div class="mrow"><div><b>' + esc(x.nick) + '</b><small>' + tsPlay(x.n) + ' gewertet</small></div><span class="' + (x.d > 0 ? 'up' : 'down') + '"><b>' + bzSigned(x.d) + '</b></span></div>';
  const avg = d.elo_avg || {};
  if(d.elo_up.length || d.elo_down.length || avg.single || avg.double){
    h += '<div class="card"><h2>Elo am Tisch</h2>';
    if(avg.single || avg.double) h += '<div class="tsnums two">' + (avg.single ? '<div><b>' + avg.single + '</b><small>Ø Elo Einzel</small></div>' : '')
      + (avg.double ? '<div><b>' + avg.double + '</b><small>Ø Elo Doppel</small></div>' : '') + '</div>';
    if(d.elo_up.length) h += '<div class="blockh">Am meisten gewonnen</div>' + d.elo_up.map(eloRow).join('');
    if(d.elo_down.length) h += '<div class="blockh">Am meisten verloren</div>' + d.elo_down.map(eloRow).join('');
    h += '<p class="hint">Summe der Elo-Änderungen aus bestätigten, gewerteten Spielen an diesem Tisch. Namen nur bei Spielern, die der Rangliste zugestimmt haben; Ø ab 3 Spielern.</p></div>';
  }
  // Tore
  const go = d.goals || {};
  if(go.games){
    const tot = go.off + go.def;
    h += '<div class="card"><h2>Tore</h2><div class="tsnums"><div><b>' + go.total + '</b><small>Tore</small></div><div><b>' + (go.total / go.games).toFixed(1).replace('.', ',') + '</b><small>je Spiel</small></div>'
      + '<div><b>' + go.own + '</b><small>Eigentore</small></div></div>';
    if(tot) h += '<div class="tssplit" aria-label="Sturm ' + go.off + ', Abwehr ' + go.def + '"><i style="width:' + Math.round(go.def / tot * 100) + '%"></i></div>'
      + '<div class="tssplitl"><span>Abwehr ' + Math.round(go.def / tot * 100) + ' %</span><small>im Doppel</small><span>Sturm ' + Math.round(go.off / tot * 100) + ' %</span></div>';
    if(d.scorers.length) h += '<div class="blockh">Torschützenkönig</div>' + d.scorers.map((x,i)=>'<div class="mrow"><div><b>' + (i ? (i + 1) + '. ' : '⚽ ') + esc(x.nick) + '</b><small>'
      + tsGoalParts(x) + '</small></div><span><b>' + x.n + '</b></span></div>').join('');
    h += '<p class="hint">Nur aus ' + tsPlay(go.games) + ' mit Torschützen.</p></div>';
  }
  // Rekorde und Duo
  let rec = '';
  if(d.streak) rec += '<div class="mrow"><div><b>Längste Siegesserie</b><small>' + esc(d.streak.nick) + '</small></div><span><b>' + d.streak.n + '</b> in Folge</span></div>';
  if(d.longest) rec += '<div class="mrow"><div><b>Längstes Spiel</b><small>' + tsNames(d.longest.t1) + ' gegen ' + tsNames(d.longest.t2) + '</small></div><span><b>' + pMMSS(d.longest.ms) + '</b> min</span></div>';
  if(d.duo.length) rec += '<div class="blockh">Bestes Duo</div>' + d.duo.map(x=>'<div class="mrow"><div><b>' + esc(x.n1) + ' &amp; ' + esc(x.n2) + '</b><small>' + tsPlay(x.games) + '</small></div><span><b>' + x.wins + '</b> ' + (x.wins === 1 ? 'Sieg' : 'Siege') + '</span></div>').join('');
  if(rec) h += '<div class="card"><h2>Rekorde</h2>' + rec + '</div>';
  // Krabbeln
  h += '<div class="card"><h2>Krabbeln <small class="tssub">Sätze zu null</small></h2>';
  if(!d.zero_count) h += '<p class="lead" style="margin:0">Noch keiner musste krabbeln.</p>';
  else {
    h += '<div class="tsnums two"><div><b>' + d.zero_count + '</b><small>' + (d.zero_count === 1 ? 'Satz' : 'Sätze') + ' zu null</small></div>'
      + (d.zero_most ? '<div><b>' + esc(d.zero_most.nick) + '</b><small>am häufigsten gekrabbelt (' + d.zero_most.n + '×)</small></div>' : '') + '</div>'
      + '<details class="tlgoals"><summary>Alle anzeigen (' + d.zero.length + ')</summary>'
      + d.zero.map(z=>'<div class="mrow"><div><b>' + tsNames(z.loser === 1 ? z.t1 : z.t2) + '</b><small>gegen ' + tsNames(z.loser === 1 ? z.t2 : z.t1) + ' · ' + esc(fmtDate(Date.parse(z.at))) + '</small></div>'
        + '<span><b>' + Math.max(z.s1, z.s2) + ':0</b></span></div>').join('') + '</details>';
  }
  h += '</div>';
  // Wann wird gespielt
  h += '<div class="card"><h2>Wann wird gespielt</h2><div class="blockh">Spiele je Woche <small class="tssub">die letzten 8 Wochen</small></div>'
    + tsBars(d.weeks, d.weeks.map((x,i)=>i === 7 ? 'jetzt' : i === 0 ? '−7' : ''))
    + '<div class="blockh">Wochentag</div>' + tsBars(d.weekday, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'])
    + '<div class="blockh">Uhrzeit</div>' + tsBars(d.hours, d.hours.map((x,i)=>i % 6 === 0 ? String(i) : ''), 'thin') + '</div>';
  // Letzte Spiele
  h += '<div class="card"><h2>Letzte Spiele</h2>' + d.last.map(x=>'<div class="mrow"><div><b>' + tsNames(x.t1) + '</b> gegen <b>' + tsNames(x.t2) + '</b><small>'
      + esc(fmtDate(Date.parse(x.at), true)) + ' · ' + (x.mode === 'single' ? 'Einzel' : 'Doppel') + (x.cat === 'casual' ? ' · locker' : '') + '</small></div><span>' + tsScore(x) + '</span></div>').join('') + '</div>';
  return h + '<p class="hint" style="text-align:center">Sichtbar für alle, die an diesem Tisch gespielt haben, und für die Gruppe des Tisches.</p>';
}
function tsTableHtml(){
  const t = TS.t, busy = t.status && t.status.state !== 'free';
  let h = '<div class="card">';
  if(busy) h += '<button class="big primary" data-ts="act" data-v="watch">Zuschauen</button>';
  if(t.model) h += kv('Tischmodell', esc(tblLabel(t.model, t.model_name)));
  if(t.place){
    const pl = t.place, nm = [pl.name, pl.city].filter(Boolean).join(', ');
    h += kv('Ort', esc(nm || 'Standort gesetzt'));
    if(pl.lat != null) h += '<p class="tsmap"><a class="link" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=' + pl.lat + '&amp;mlon=' + pl.lon + '#map=18/' + pl.lat + '/' + pl.lon + '">Auf der Karte ansehen ›</a></p>';
  }
  if(t.serial) h += kv('Seriennummer', esc(t.serial));
  h += kv('Gruppe', esc(t.group_name || 'ohne Gruppe'));
  if(t.house) h += kv('Hausregeln', esc(tqHouseText(t.house)));
  h += '</div>';
  if(t.code) h += '<div class="card tsqr"><div class="qrbig" id="tsQr"></div><div class="qrcode-num grp">' + esc(t.code) + '</div>'
    + '<p class="dmsg">Scannen öffnet die Lobby an diesem Tisch oder tritt ihr bei. In der App: Spiel › „Spiel beitreten“ › Code scannen, oder mit der Handy-Kamera.</p>'
    + '<button class="big" data-ts="act" data-v="print">QR-Code drucken</button></div>';
  if(t.manage){
    const b = [['house', 'Hausregeln'], ['edit', 'Name und Tischmodell'], ['place', 'Ort und Seriennummer'], ['group', 'Gruppe ändern'], ['merge', 'Doppelt angelegt? Zusammenführen'],
      ['lock', t.locked ? 'Entsperren' : 'Sperren'], ['code', 'Code erneuern'], ['del', 'Tisch löschen']];
    h += '<div class="card"><h2>Verwalten</h2><div class="picklist">' + b.map(([v, l])=>'<button class="pickrow' + (v === 'del' ? ' danger' : '') + '" data-ts="act" data-v="' + v + '">' + l + '<small>›</small></button>').join('') + '</div></div>';
  }
  return h;
}
async function tsQrFill(){ const el = TS.el && TS.el.querySelector('#tsQr'); if(!el) return; const svg = await tqQr(TS.t); if(el.isConnected) el.innerHTML = svg }
async function tsClick(e){
  const b = e.target.closest('[data-ts]'); if(!b) return;
  const k = b.dataset.ts;
  if(k === 'back') return tsClose();
  if(k === 'tab'){ TS.tab = b.dataset.v; return tsDraw() }
  if(k === 'reload'){ TS.err = null; tsDraw(); return tsLoad() }
  if(k === 'f'){
    const key = b.dataset.k, raw = b.dataset.v, v = raw === '' ? null : key === 'days' ? +raw : raw;
    if(TS.f[key] === v) return;
    TS.f[key] = v; try{ localStorage.setItem('kt_ts', JSON.stringify(TS.f)) }catch(err){}
    TS.d = null; tsDraw(); return tsLoad();
  }
  if(k === 'prof'){ if(typeof bzProfile === 'function') bzProfile(b.dataset.id, b.dataset.n); return }
  if(k === 'act'){
    const t = TS.t, v = b.dataset.v;
    await tqAction(t, TS.gid, v);
    if(TS.el && v !== 'watch' && v !== 'print'){ TS.d = null; tsLoad() }   // nach dem Verwalten neu laden (Name, Code, Sperre)
  }
}

/* ---------- Zuschauen (v3.52) ----------
   Nur lesen: das laufende Spiel am Tisch, alle 4 s neu vom Server (table_watch), die Uhr tickt dazwischen lokal.
   Ohne Spiel: freier Tisch bzw. wer in der Lobby wartet. Nach dem Spiel bleibt das Ergebnis stehen, bis das nächste beginnt. */
const TW = {t:null, d:null, timer:null, tick:null, el:null, err:0};
function twMs(d){ return (+d.played_ms || 0) + (d.run_since ? Math.max(0, Date.now() - Date.parse(d.run_since)) : 0) }
function twHtml(d){
  const head = '<div class="twhead"><button class="link" id="twBack">‹ Zurück</button><b>' + esc(TW.t.name) + '</b>'
    + (d && d.state === 'playing' ? '<span class="twlive">live</span>' : '<span></span>') + '</div>';
  if(!d) return head + '<p class="dmsg twmsg">Wird geladen …</p>';
  if(d.state === 'free') return head + '<p class="dmsg twmsg">Am Tisch wird gerade nicht gespielt.</p>';
  if(d.state === 'lobby') return head + '<p class="dmsg twmsg">Die Lobby ist offen, das Spiel hat noch nicht begonnen.'
    + (d.players && d.players.length ? '<br>Dabei: <b>' + d.players.map(esc).join(', ') + '</b>' : '') + '</p>';
  const nm = a => a.map(p=>esc(p.nick)).join('<br>');
  const st = d.st || {}, done = d.state === 'done';
  const won1 = (d.sets || []).filter(x=>x[2] === 1).length, won2 = (d.sets || []).filter(x=>x[2] === 2).length;
  let h = head + '<div class="twboard"><div class="twteam">' + nm(d.team1) + '</div><div class="twscore">'
    + (done ? '<b>' + won1 + ' : ' + won2 + '</b><small>' + (d.stw > 1 ? 'Sätze' : 'Endstand') + '</small>'
            : '<b>' + st.score1 + ' : ' + st.score2 + '</b><small>' + (d.stw > 1 ? 'Satz ' + st.set_no + ' · Sätze ' + st.sets1 + ':' + st.sets2 : 'bis ' + d.gps) + '</small>')
    + '</div><div class="twteam">' + nm(d.team2) + '</div></div>';
  h += done ? '<p class="twstate">Spiel beendet' + (won1 === won2 ? ' · unentschieden' : ' · ' + (won1 > won2 ? d.team1 : d.team2).map(p=>esc(p.nick)).join(' & ') + ' gewinnt') + '</p>'
            : '<p class="twstate"><span data-wclk>' + clkFmt(twMs(d)) + '</span>' + (d.run_since ? '' : ' · Pause') + '</p>';
  const fin = (d.sets || []).filter(x=>x[2] != null);
  if(d.stw > 1 && fin.length) h += '<p class="twsets">' + fin.map((x,i)=>'Satz ' + (i + 1) + ': ' + x[0] + ':' + x[1]).join(' · ') + '</p>';
  const gs = d.goals || [];
  // v3.81: Torverlauf je Satz mit Dominanzlinie (wie in der Spielkarte), live
  if(gs.length && d.detail === 'full' && typeof pGoalsCard === 'function'){
    const ps = (d.team1 || []).map(p=>({player_id:p.id, nickname:p.nick, team:1, position:p.pos, kind:'account'}))
      .concat((d.team2 || []).map(p=>({player_id:p.id, nickname:p.nick, team:2, position:p.pos, kind:'account'})));
    const id = n=>{ const p = ps.find(x=>x.nickname === n); return p ? p.player_id : null };
    const keep = typeof L !== 'undefined' ? L : null; let chart = '';
    try{ L = {id:'tw', state:done ? 'finished' : 'running', detail:'full', mode:ps.length > 2 ? 'double' : 'single', resultOnly:false, players:ps,
              goals:gs.map((g, i)=>({set_no:g.set, seq:i + 1, team:g.team, scorer_id:id(g.nick), scorer_position:g.pos || null, own_goal:!!g.own, t:g.t}))};
         chart = pGoalsCard() }
    catch(e){ chart = '' } finally{ L = keep }
    if(chart) return h + '<div class="twchart">' + chart + '</div>';
  }
  if(gs.length){
    const t0 = d.started_at ? Date.parse(d.started_at) : Date.parse(gs[0].t);
    let a = 0, b = 0, set = 0; const rows = [];
    for(const g of gs){
      if(g.set !== set){ set = g.set; a = 0; b = 0 }
      if(g.team === 1) a++; else b++;
      const who = g.own ? 'Eigentor' + (g.nick ? ' ' + esc(g.nick) : '') : (g.nick ? esc(g.nick) + (g.pos ? ' · ' + (g.pos === 'def' ? 'Abwehr' : 'Sturm') : '') : 'Tor Team ' + g.team);
      rows.push('<div class="mrow"><div><b>' + a + ':' + b + '</b><small>' + who + (d.stw > 1 ? ' · Satz ' + g.set : '') + '</small></div><span>' + clkFmt(Math.max(0, Date.parse(g.t) - t0)) + '</span></div>');
    }
    h += '<div class="twgoals"><p class="dmsg" style="margin:0 0 4px">Torverlauf · neuestes oben</p>' + rows.reverse().join('') + '</div>';
  } else if(d.detail !== 'full' && !done) h += '<p class="dmsg twmsg">Erfasst werden nur Tore je Team, ohne Schützen.</p>';
  return h;
}
function twDraw(){ if(TW.el) { TW.el.querySelector('.twbody').innerHTML = twHtml(TW.d); const b = TW.el.querySelector('#twBack'); if(b) b.onclick = twClose } }
async function twFetch(){
  if(!TW.el || document.visibilityState === 'hidden') return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('table_watch', {p_table:TW.t.id});
    if(error) throw error;
    TW.d = data; TW.err = 0; twDraw();
  }catch(e){ if(++TW.err === 3) toast(errText(e, 'Verbindung zum Tisch unterbrochen')) }
}
function twClose(){
  clearInterval(TW.timer); clearInterval(TW.tick); TW.timer = TW.tick = null;
  if(TW.el) TW.el.remove(); TW.el = null; TW.d = null;
}
function tqWatch(t){
  twClose();
  TW.t = t; TW.d = null; TW.err = 0;
  const o = document.createElement('div'); o.className = 'twview'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Zuschauen');
  o.innerHTML = '<div class="twbody"></div>';
  document.body.appendChild(o); TW.el = o; twDraw();
  twFetch();
  TW.timer = setInterval(twFetch, 4000);
  TW.tick = setInterval(()=>{ const c = TW.el && TW.el.querySelector('[data-wclk]'); if(c && TW.d) c.textContent = clkFmt(twMs(TW.d)) }, 1000);
}

/* Tischbuch (v3.51) – seit v3.61 durch die Tischseite ersetzt; Aufrufe landen dort */
function tqBook(t, gid){ return tsOpen(t, gid, 'stats') }

/* Gruppe des Tisches ändern (v3.57): nötig vor dem Löschen einer Gruppe und zum Zusammenführen über eine gemeinsame Gruppe */
async function tqGroup(t, gid){
  const gs = (typeof GR !== 'undefined' && GR.list) || [];
  let pick;
  const rows = [{id:'', name:'Ohne Gruppe'}].concat(gs).map(g=>'<button class="pickrow" data-g="' + g.id + '">' + esc(g.name)
    + '<small>' + ((t.group || '') === g.id ? '✓' : '') + '</small></button>').join('');
  await dlg('<h3 class="dtitle">Gruppe für „' + esc(t.name) + '“</h3><p class="dmsg">Mitglieder der Gruppe sehen den Tisch mit Status, ihre Admins können ihn verwalten.</p>'
    + '<div class="picklist">' + rows + '</div>', [{t:'Abbrechen', v:null, cancel:true}],
    o=>o.addEventListener('click', e=>{ const b = e.target.closest('[data-g]'); if(!b) return; pick = b.dataset.g; o.querySelector('.dbtns [data-i="0"]').click() }));
  if(pick === undefined || pick === (t.group || '')) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('table_edit', {p_table:t.id, p_name:t.name, p_group:pick || null, p_model:t.model || null,
      p_model_name:t.model_name || null, p_locked:t.locked, p_new_code:false});
    if(error) throw error;
    toast(pick ? 'Tisch ist jetzt in der Gruppe' : 'Tisch ist jetzt ohne Gruppe');
  }catch(e){ toast(errText(e, 'Nicht geändert')) }
  TQ.rows = {}; TQ.at = {};
  return tqLoad(gid);
}

/* Zusammenführen (v3.57): t wurde doppelt angelegt und geht in einem anderen Tisch auf, den ich auch verwalte */
async function tqMerge(t, gid){
  let rows;
  try{ const {sb} = await pSb(); const r = await sb.rpc('tables_managed'); if(r.error) throw r.error; rows = (r.data || []).filter(x=>x.id !== t.id) }
  catch(e){ toast(errText(e, 'Tische konnten nicht geladen werden')); return }
  if(!rows.length){
    await dlg('<h3 class="dtitle">Zusammenführen</h3><p class="dmsg">Du verwaltest keinen anderen Tisch.</p>'
      + '<p class="dmsg">Hat jemand anderes denselben Tisch angelegt (z. B. der Wirt): Gebt beide Tische in dieselbe Gruppe („Gruppe ändern“). '
      + 'Dann kann ein Admin der Gruppe sie zusammenführen.</p>', [{t:'OK', v:null, cancel:true, cls:'primary'}]);
    return;
  }
  let into;
  await dlg('<h3 class="dtitle">„' + esc(t.name) + '“ übernehmen in …</h3><p class="dmsg">Welcher Tisch bleibt? Sein Name, seine Gruppe und seine Hausregeln gelten weiter.</p>'
    + '<div class="picklist">' + rows.map(x=>'<button class="pickrow" data-m="' + x.id + '">' + esc(x.name) + '<small>' + esc(x.group_name || 'ohne Gruppe') + '</small></button>').join('') + '</div>',
    [{t:'Abbrechen', v:null, cancel:true}],
    o=>o.addEventListener('click', e=>{ const b = e.target.closest('[data-m]'); if(!b) return; into = rows.find(x=>x.id === b.dataset.m); o.querySelector('.dbtns [data-i="0"]').click() }));
  if(!into) return;
  if(!await ask('„' + t.name + '“ verschwindet. Seine Spiele und sein Tischbuch gehören dann zu „' + into.name + '“, '
    + 'sein QR-Aufkleber führt künftig ebenfalls dorthin. Das lässt sich nicht rückgängig machen.', {title:'Zusammenführen?', ok:'Zusammenführen', danger:true})) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('table_merge', {p_from:t.id, p_into:into.id});
    if(error) throw error;
    toast('Zusammengeführt in „' + into.name + '“');
  }catch(e){ toast(errText(e, 'Nicht zusammengeführt')) }
  TQ.rows = {}; TQ.at = {};
  return tqLoad(gid);
}

/* ---------- Hausregeln (v3.53) ----------
   Jede Lobby, die per Scan an diesem Tisch entsteht, startet mit diesen Regeln. In der Lobby kann sie jeder noch ändern. */
function tqHouseText(h){
  return (h.mode === 'double' ? 'Doppel' : 'Einzel') + ' · ' + rlShort(h.gps, h.stw, h.rules || {}) + ' · ' + (h.cat === 'casual' ? 'locker' : 'Wertung');
}
async function tqHouse(t, gid){
  if(t.house){
    const w = await dlg('<h3 class="dtitle">Hausregeln</h3><p class="dmsg">' + esc(tqHouseText(t.house)) + '</p>'
      + '<p class="dmsg">Jede neue Lobby an diesem Tisch startet damit. In der Lobby kann sie jeder noch ändern.</p>',
      [{t:'Ändern', v:'edit', cls:'primary'}, {t:'Entfernen', v:'del'}, {t:'Abbrechen', v:null, cancel:true}]);
    if(w === 'del') return tqHouseSave(t, gid, null, 'Hausregeln entfernt');
    if(w !== 'edit') return;
  }
  const h = t.house || {mode:PL.cfg.mode, detail:'simple', gps:PL.cfg.gps, stw:PL.cfg.stw, cat:PL.cfg.cat, rules:rlFromCfg(PL.cfg)};
  const ch = await rlEditDialog({mode:h.mode, detail:h.detail || 'simple', gps:h.gps, stw:h.stw, cat:h.cat, rules:h.rules || {}, state:'lobby'});
  if(!ch) return;
  return tqHouseSave(t, gid, {mode:ch.p_mode, detail:ch.p_detail, gps:ch.p_gps, stw:ch.p_stw, cat:ch.p_category,
    rules:{win_by:ch.p_win_by, scope:ch.p_scope, cap:ch.p_cap, draw_at:ch.p_draw_at}}, 'Hausregeln gespeichert');
}
async function tqHouseSave(t, gid, house, msg){
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('table_set_house', {p_table:t.id, p_house:house});
    if(error) throw error;
    toast(msg);
  }catch(e){ toast(errText(e, 'Hausregeln nicht gespeichert')) }
  return tqLoad(gid);
}

function tqPrint(t){
  const u = 'tisch.html?c=' + encodeURIComponent(t.code) + '&n=' + encodeURIComponent(t.name)
    + (t.model ? '&m=' + encodeURIComponent(tblLabel(t.model, t.model_name)) : '');
  const w = window.open(u, '_blank');
  if(!w) location.href = u;
}

async function tqSave(t, gid, ch, msg){
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('table_edit', {p_table:t.id, p_name:ch.name != null ? ch.name : t.name, p_group:t.group || null,
      p_model:ch.model !== undefined ? ch.model : (t.model || null), p_model_name:ch.model !== undefined ? ch.modelName : (t.model_name || null),
      p_locked:ch.locked != null ? ch.locked : t.locked, p_new_code:!!ch.newCode});
    if(error) throw error;
    if(msg) toast(msg);
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
  return tqLoad(gid);
}

async function tqForm(title, t){
  const name = await askText(title, {value:t ? t.name : '', max:40, placeholder:'z. B. Keller, Kantine', ok:'Weiter',
    hint:t ? 'So erscheint der Tisch in der Gruppe und auf dem Aufkleber.'
      : 'Klebt am Tisch schon ein QR-Code der KickerApp? Dann den scannen statt neu anlegen – sonst gibt es den Tisch doppelt. Der Name steht in der Gruppe und auf dem Aufkleber.'});
  if(name === null) return null;
  if(name.trim().length < 2){ toast('Der Name braucht mindestens 2 Zeichen'); return null }
  const m = await tblPick(t && t.model ? {t:t.model, n:t.model_name || ''} : tblCur());
  return {name:name.trim(), model:m ? m.t : (t ? t.model : null), modelName:m ? m.n : (t ? t.model_name : null)};
}
async function tqEdit(t, gid){
  const f = await tqForm('Tisch bearbeiten', t); if(!f) return;
  return tqSave(t, gid, f, 'Gespeichert');
}
/* Ort und Seriennummer (v3.64): Standort nur per Knopf, einmalig vom Gerät geholt. Tische mit Standort sind später auf der Karte öffentlich. */
async function tqPlace(t, gid){
  const p = t.place || {};
  let geo = p.lat != null ? {lat:+p.lat, lon:+p.lon} : null;
  const gl = t.group_loc || null;   // Ort der Gruppe (nur für Mitglieder)
  const lab = (id, txt) => '<label class="hint tplab" for="' + id + '">' + txt + '</label>';
  const v = await dlg('<h3 class="dtitle">Ort und Seriennummer</h3>'
    + '<p class="dmsg">Wo steht der Tisch? Der Standort wird auf ca. 100 m gerundet gespeichert.</p>'
    + lab('tpName', 'Ortsname') + '<input type="text" class="dinput" id="tpName" maxlength="60" placeholder="z. B. Kneipe Rössle" value="' + esc(p.name || '') + '">'
    + lab('tpCity', 'Stadt') + '<input type="text" class="dinput" id="tpCity" maxlength="60" placeholder="z. B. Ulm" value="' + esc(p.city || '') + '">'
    + lab('tpSerial', 'Seriennummer des Tisches (optional)') + '<input type="text" class="dinput" id="tpSerial" maxlength="40" autocapitalize="characters" placeholder="steht meist am Rahmen" value="' + esc(t.serial || '') + '">'
    + (t.group ? (gl
        ? '<label class="tplist"><input type="checkbox" id="tpFG"' + (t.place_from_group ? ' checked' : '') + '><span><b>Ort der Gruppe übernehmen</b><small>Name, Stadt und Standort kommen von „' + esc(t.group_name || 'der Gruppe') + '“ (' + esc([gl.name, gl.city].filter(Boolean).join(', ') || 'nur Standort') + ') und folgen ihr, wenn sie sich ändern.</small></span></label>'
        : '<p class="hint tphint">Tipp: Tragen Admins in der Gruppe einen Ort ein, können alle Tische der Gruppe ihn übernehmen.</p>') : '')
    + '<label class="tplist"><input type="checkbox" id="tpList"' + (t.listed ? ' checked' : '') + '><span><b>Öffentlich auffindbar</b><small>Nötig, damit andere den Tisch per Suche, „In der Nähe“ und später auf der Karte finden. Steht der Tisch bei dir zu Hause, lass das aus.</small></span></label>'
    + '<div class="tpgeo"><span class="tpgeot"></span><div class="tpgeob"><button type="button" class="link" id="tpGeo">Standort hier setzen</button><button type="button" class="link" id="tpGeoX">Entfernen</button></div></div>',
    [{t:'Speichern', cls:'primary', v:x => ({name:x.querySelector('#tpName').value, city:x.querySelector('#tpCity').value, serial:x.querySelector('#tpSerial').value, listed:x.querySelector('#tpList').checked, fromGroup:x.querySelector('#tpFG') ? x.querySelector('#tpFG').checked : null, geo})},
     {t:'Abbrechen', v:null, cancel:true}],
    x => {
      const out = x.querySelector('.tpgeot'), setB = x.querySelector('#tpGeo'), delB = x.querySelector('#tpGeoX');
      const draw = () => { out.textContent = geo ? '📍 Standort gesetzt (' + geo.lat.toFixed(3) + ', ' + geo.lon.toFixed(3) + ')' : 'Kein Standort'; delB.classList.toggle('hidden', !geo); setB.textContent = geo ? 'Neu setzen' : 'Standort hier setzen' };
      draw();
      const fg = x.querySelector('#tpFG'), nameI = x.querySelector('#tpName'), cityI = x.querySelector('#tpCity');
      if(fg){
        const own = {name:nameI.value, city:cityI.value, geo};   // eigene Werte merken, falls der Haken wieder wegkommt
        const sync = () => {
          const on = fg.checked;
          [nameI, cityI, setB, delB].forEach(e => e.disabled = on);
          if(on){ nameI.value = gl.name || ''; cityI.value = gl.city || ''; geo = gl.lat != null ? {lat:+gl.lat, lon:+gl.lon} : null }
          else if(!t.place_from_group){ nameI.value = own.name; cityI.value = own.city; geo = own.geo }
          draw(); delB.disabled = on;
        };
        fg.onchange = sync; sync();
      }
      delB.onclick = () => { geo = null; draw() };
      setB.onclick = () => {
        if(!navigator.geolocation){ toast('Standort wird hier nicht unterstützt'); return }
        out.textContent = 'Suche Standort …';
        navigator.geolocation.getCurrentPosition(
          pos => { geo = {lat:pos.coords.latitude, lon:pos.coords.longitude}; draw() },
          err => { draw(); toast(err && err.code === 1 ? 'Standort nicht erlaubt – bitte in den Browser-Einstellungen freigeben' : 'Standort nicht gefunden, bitte noch einmal'); },
          {enableHighAccuracy:true, timeout:12000, maximumAge:0});
      };
    });
  if(!v) return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('table_set_place', {p_table:t.id, p_place_name:v.name, p_place_city:v.city,
      p_lat:v.geo ? v.geo.lat : null, p_lon:v.geo ? v.geo.lon : null, p_serial:v.serial, p_listed:v.listed, p_from_group:v.fromGroup});
    if(error) throw error;
    if(data && data.serial_dup) await dlg('<h3 class="dtitle">Gespeichert</h3><p class="dmsg">Diese Seriennummer gibt es schon bei einem anderen Tisch gleichen Modells. Vielleicht ist der Tisch doppelt angelegt? Dann kannst du die Tische zusammenführen.</p>', [{t:'OK', v:null, cancel:true, cls:'primary'}]);
    else toast('Gespeichert');
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
  return tqLoad(gid);
}
async function tqCreate(gid){
  if(TQ.busy) return;
  const f = await tqForm('Tisch anlegen', null); if(!f) return;
  TQ.busy = true;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('table_create', {p_name:f.name, p_group:gid || null, p_model:f.model || null, p_model_name:f.modelName || null});
    if(error) throw error;
    await tqLoad(gid);
    toast('Tisch angelegt');
    tsOpen(data, gid, 'table');   // gleich QR und Drucken
  }catch(e){ toast(errText(e, 'Tisch nicht angelegt')) }
  finally{ TQ.busy = false }
}
