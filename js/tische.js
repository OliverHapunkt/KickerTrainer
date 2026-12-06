'use strict';
/* ---------- Tische mit QR-Code (v3.50) ----------
   Ein Tisch ist der echte Tisch mit Aufkleber (anders als das Tischmodell aus tisch.js).
   Gruppenmitglieder sehen die Tische ihrer Gruppe mit Status: frei, Lobby offen, Spiel läuft.
   Mitspielen geht nur über den QR-Code am Tisch (pTableEnter in play.js); aus der Liste heraus nur ansehen.
   Verwalten (Name, Modell, sperren, Code erneuern, löschen): Ersteller und Admins der Gruppe. Server prüft alles. */
const TQ = {rows:{}, at:{}, busy:false};
const tqKey = g => g || 'own';

async function tqLoad(gid){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tables_list', {p_group:gid || null});
    if(error) throw error;
    TQ.rows[tqKey(gid)] = data || []; TQ.at[tqKey(gid)] = Date.now();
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
  else h += rows.map(t=>{ const st = tqStatus(t.status);
      return '<button class="pickrow tqrow" data-tq="' + t.id + '"><span class="tqdot ' + st.cls + '"></span><b>' + esc(t.name) + '</b>'
        + '<small>' + (t.locked ? 'gesperrt' : esc(st.t)) + '</small></button>' }).join('');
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
  return '<div class="card"><h2>Hier hast du gespielt</h2>' + rows.map(t=>{ const st = tqStatus(t.status);
      return '<button class="pickrow tqrow" data-tq="' + t.id + '"><span class="tqdot ' + st.cls + '"></span><b>' + esc(t.name) + '</b>'
        + '<small>' + (t.locked ? 'gesperrt' : esc(st.t)) + '</small></button>' }).join('')
    + '<p class="hint" style="margin:6px 0 0">Tischbuch und Zuschauen. Mitspielen nur über den QR-Code am Tisch.</p></div>';
}
function tqWire(gid){
  document.querySelectorAll('[data-tq]').forEach(b=>b.onclick = ()=>{
    const t = (TQ.rows[tqKey(gid)] || []).concat(TQ.rows.own || [], TQ.rows.played || []).find(x=>x.id === b.dataset.tq);
    if(t) tqOpen(t, gid);
  });
  const n = $('#tqNew'); if(n) n.onclick = ()=>tqCreate(gid);
  const n2 = $('#tqNewOwn'); if(n2) n2.onclick = ()=>tqCreate(null);
}

async function tqQr(t){
  try{
    const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
    q.addData(qrJoinUrl(t.code, 'table')); q.make();
    return q.createSvgTag({cellSize:8, margin:4, scalable:true});
  }catch(e){ return '' }
}

async function tqOpen(t, gid){
  const st = tqStatus(t.status), svg = await tqQr(t);
  const busy = t.status && t.status.state !== 'free';
  const btns = (busy ? [{t:'Zuschauen', v:'watch', cls:'primary'}, {t:'Tischbuch', v:'book'}] : [{t:'Tischbuch', v:'book', cls:'primary'}])
    .concat([{t:'QR-Code drucken', v:'print'}]);
  if(t.manage) btns.push({t:'Hausregeln', v:'house'}, {t:'Bearbeiten', v:'edit'}, {t:'Gruppe ändern', v:'group'}, {t:'Doppelt angelegt? Zusammenführen', v:'merge'}, {t:t.locked ? 'Entsperren' : 'Sperren', v:'lock'}, {t:'Code erneuern', v:'code'}, {t:'Löschen', v:'del', cls:'dangerbtn'});
  btns.push({t:'Schließen', v:null, cancel:true});
  const v = await dlg('<h3 class="dtitle">' + esc(t.name) + '</h3>'
    + '<p class="dmsg"><span class="tqdot ' + st.cls + '"></span>' + (t.locked ? 'gesperrt – Scannen öffnet keine Lobby' : esc(st.t)) + '</p>'
    + (t.model ? '<p class="dmsg">Tischmodell: ' + esc(tblLabel(t.model, t.model_name)) + '</p>' : '')
    + (t.house ? '<p class="dmsg"><b>Hausregeln:</b> ' + esc(tqHouseText(t.house)) + '</p>' : '')
    + (svg ? '<div class="qrbig">' + svg + '</div>' : '') + '<div class="qrcode-num grp">' + esc(t.code) + '</div>'
    + '<p class="dmsg">Scannen öffnet die Lobby an diesem Tisch oder tritt ihr bei. In der App: Spiel › „Spiel beitreten“ › Code scannen, oder mit der Handy-Kamera.</p>', btns);
  if(v === 'print'){
    const w = await dlg('<h3 class="dtitle">QR-Code drucken</h3><p class="dmsg"><b>Bierdeckel:</b> 10,7 × 10,7 cm, als PDF – zum Aufkleben auf den Tisch oder auf einen Bierdeckel. '
      + 'Beim Drucken „Tatsächliche Größe“ bzw. 100 % wählen.</p><p class="dmsg"><b>Aushang:</b> A4-Seite mit großem Code und kurzer Anleitung.</p>',
      [{t:'Bierdeckel (PDF)', v:'coaster', cls:'primary'}, {t:'A4-Aushang', v:'a4'}, {t:'Abbrechen', v:null, cancel:true}]);
    if(w === 'coaster') return tqCoaster(t);
    if(w === 'a4') return tqPrint(t);
    return;
  }
  if(v === 'book') return tqBook(t, gid);
  if(v === 'watch') return tqWatch(t);
  if(v === 'edit') return tqEdit(t, gid);
  if(v === 'house') return tqHouse(t, gid);
  if(v === 'group') return tqGroup(t, gid);
  if(v === 'merge') return tqMerge(t, gid);
  if(v === 'lock') return tqSave(t, gid, {locked:!t.locked}, t.locked ? 'Tisch entsperrt' : 'Tisch gesperrt');
  if(v === 'code'){
    if(await ask('Der alte QR-Code funktioniert danach nicht mehr. Den Aufkleber musst du neu drucken.', {title:'Code erneuern?', ok:'Erneuern'}))
      return tqSave(t, gid, {newCode:true}, 'Neuer Code – bitte neu drucken');
  }
  if(v === 'del'){
    if(!await ask('„' + t.name + '“ wird gelöscht, der QR-Code funktioniert nicht mehr. Gespielte Spiele bleiben.', {title:'Tisch löschen?', ok:'Löschen', danger:true})) return;
    try{ const {sb} = await pSb(); const {error} = await sb.rpc('table_delete', {p_table:t.id}); if(error) throw error; toast('Tisch gelöscht') }
    catch(e){ toast(errText(e, 'Nicht gelöscht')) }
    return tqLoad(gid);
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

/* Tischbuch (v3.51): was an diesem Tisch gespielt wurde */
async function tqBook(t, gid){
  let b = null;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('table_book', {p_table:t.id});
    if(r.error) throw r.error; b = r.data;
  }catch(e){ toast(errText(e, 'Tischbuch konnte nicht geladen werden')); return }
  const team = a => (a || []).map(esc).join(' &amp; ');
  let h = '<h3 class="dtitle">Tischbuch · ' + esc(t.name) + '</h3>';
  if(!b.games) h += '<p class="dmsg">Hier wurde noch kein Spiel gespielt. Gezählt werden beendete Spiele, die in einer Lobby an diesem Tisch gespielt wurden.</p>';
  else {
    h += '<p class="dmsg"><b>' + b.games + (b.games === 1 ? ' Spiel' : ' Spiele') + '</b> · ' + b.players + (b.players === 1 ? ' Spieler' : ' Spieler')
      + (b.first ? ' · seit ' + esc(fmtDate(Date.parse(b.first))) : '') + '</p>';
    h += '<p class="dmsg" style="margin:10px 0 2px">Meiste Siege am Tisch</p>'
      + b.top.map((x,i)=>'<div class="mrow"><div><b>' + (i + 1) + '. ' + esc(x.nick) + '</b><small>' + x.games + (x.games === 1 ? ' Spiel' : ' Spiele') + '</small></div><span><b>' + x.wins + '</b> ' + (x.wins === 1 ? 'Sieg' : 'Siege') + '</span></div>').join('');
    h += '<p class="dmsg" style="margin:10px 0 2px">Letzte Spiele</p>'
      + b.last.map(x=>'<div class="mrow"><div><b>' + team(x.team1) + '</b> gegen <b>' + team(x.team2) + '</b><small>' + esc(fmtDate(Date.parse(x.at))) + '</small></div><span><b>' + x.w1 + ':' + x.w2 + '</b></span></div>').join('');
  }
  h += '<p class="dmsg" style="margin-top:10px">Sichtbar für alle, die an diesem Tisch gespielt haben.</p>';
  await dlg(h, [{t:'Schließen', v:null, cancel:true, cls:'primary'}]);
}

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
   Jede Lobby, die per Scan an diesem Tisch entsteht, startet mit diesen Regeln. Der Host kann sie in der Lobby noch ändern. */
function tqHouseText(h){
  return (h.mode === 'double' ? 'Doppel' : 'Einzel') + ' · ' + rlShort(h.gps, h.stw, h.rules || {}) + ' · ' + (h.cat === 'casual' ? 'locker' : 'Wertung');
}
async function tqHouse(t, gid){
  if(t.house){
    const w = await dlg('<h3 class="dtitle">Hausregeln</h3><p class="dmsg">' + esc(tqHouseText(t.house)) + '</p>'
      + '<p class="dmsg">Jede neue Lobby an diesem Tisch startet damit. Der Host kann sie in der Lobby noch ändern.</p>',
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
    tqOpen(data, gid);
  }catch(e){ toast(errText(e, 'Tisch nicht angelegt')) }
  finally{ TQ.busy = false }
}
