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
function tqWire(gid){
  document.querySelectorAll('[data-tq]').forEach(b=>b.onclick = ()=>{
    const t = (TQ.rows[tqKey(gid)] || []).concat(TQ.rows.own || []).find(x=>x.id === b.dataset.tq);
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
  const btns = [{t:'Tischbuch', v:'book', cls:'primary'}, {t:'QR zum Drucken öffnen', v:'print'}];
  if(t.manage) btns.push({t:'Bearbeiten', v:'edit'}, {t:t.locked ? 'Entsperren' : 'Sperren', v:'lock'}, {t:'Code erneuern', v:'code'}, {t:'Löschen', v:'del', cls:'dangerbtn'});
  btns.push({t:'Schließen', v:null, cancel:true});
  const v = await dlg('<h3 class="dtitle">' + esc(t.name) + '</h3>'
    + '<p class="dmsg"><span class="tqdot ' + st.cls + '"></span>' + (t.locked ? 'gesperrt – Scannen öffnet keine Lobby' : esc(st.t)) + '</p>'
    + (t.model ? '<p class="dmsg">' + esc(tblLabel(t.model, t.model_name)) + '</p>' : '')
    + (svg ? '<div class="qrbig">' + svg + '</div>' : '') + '<div class="qrcode-num grp">' + esc(t.code) + '</div>'
    + '<p class="dmsg">Scannen öffnet die Lobby an diesem Tisch oder tritt ihr bei. In der App: Spiel › „Spiel beitreten“ › Code scannen, oder mit der Handy-Kamera.</p>', btns);
  if(v === 'print') return tqPrint(t);
  if(v === 'book') return tqBook(t, gid);
  if(v === 'edit') return tqEdit(t, gid);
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
  await dlg(h, [{t:'Schließen', v:null, cancel:true, cls:'primary'}]);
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
    hint:'So erscheint der Tisch in der Gruppe und auf dem Aufkleber.'});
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
