'use strict';
/* ---------- Turnier, Stufe 1 (v3.80) ----------
   Entwurf: Projektdoku claude/turnier-entwurf-2026-12-12.md.
   Turnier (Serie) gehört zu einer Gruppe; jede Ausgabe (Termin) hat Anmeldung, Check-in, Vorrunde (Monster-DYP)
   mit Warteschlange über die Turniertische und eine Tabelle 2/1/0. Gelesen wird alles über tour_view
   (auch ohne Konto: Zuschauen). Turnierspiele sind normale Spiele: jeder zählt seine Tore am eigenen Handy. */
const TU = {ref:null, d:null, err:null, timer:0, tv:false, busy:false, seen:{}, bell:null};
const TE = {f:null, step:1, mode:'steps', id:null, groups:null, tables:{}};
const TOUR_DAY = ['So','Mo','Di','Mi','Do','Fr','Sa'];

/* ---------- Links ---------- */
(function(){
  try{
    const u = new URL(location.href), t = u.searchParams.get('turnier'), c = u.searchParams.get('ci');
    if(t && /^[A-Za-z0-9]{8}$/.test(t)){ localStorage.setItem('kt_tour_ls', JSON.stringify({c:t.toUpperCase(), t:Date.now(), tv:u.searchParams.get('tv') === '1'})); sessionStorage.setItem('kt_vialink', '1') }
    if(c && /^[A-Za-z0-9]{6}$/.test(c)){ localStorage.setItem('kt_ci_ls', JSON.stringify({c:c.toUpperCase(), t:Date.now()})); sessionStorage.setItem('kt_vialink', '1') }
    if(t || c){ ['turnier','ci','tv'].forEach(k=>u.searchParams.delete(k)); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash) }
  }catch(e){}
})();
function tourPending(k){
  try{ const o = JSON.parse(localStorage.getItem(k === 'ci' ? 'kt_ci_ls' : 'kt_tour_ls') || 'null');
    if(o && Date.now() - o.t < 48 * 3600e3) return o; if(o) localStorage.removeItem(k === 'ci' ? 'kt_ci_ls' : 'kt_tour_ls') }catch(e){}
  return null;
}
function tourPendingClear(k){ try{ localStorage.removeItem(k === 'ci' ? 'kt_ci_ls' : 'kt_tour_ls') }catch(e){} }
function tourUrl(code, ci){ return location.origin + location.pathname.replace(/index\.html$/, '') + (ci ? '?ci=' : '?turnier=') + code }

/* Beim Start: offener Turnier- oder Check-in-Link → gleich dorthin */
function tourBoot(){
  const ci = tourPending('ci'), t = tourPending('tour');
  if(!ci && !t) return false;
  if(curMode() !== 'play'){ S.mode = 'play'; saveS(); document.body.classList.add('play'); renderTabbar() }
  if(ci) setTimeout(()=>tourCheckin(ci.c), 300);
  else { TU.tv = !!t.tv; tourOpen(t.c) }
  return true;
}

/* ---------- Laden ---------- */
async function tourOpen(ref, tv){
  if(ref !== TU.ref){ TU.d = null; TU.err = null; TU.seen = {} }
  TU.ref = ref; if(tv !== undefined) TU.tv = !!tv;
  show('tour'); renderTour();
  await tourLoad();
}
async function tourLoad(){
  const ref = TU.ref; if(!ref) return;
  try{
    const sb = await sbInit();
    const {data, error} = await sb.rpc('tour_view', {p_ref:ref});
    if(error) throw error;
    if(TU.ref !== ref) return;
    const prev = TU.d; TU.d = data; TU.err = null;
    if(data && data.code && tourPending('tour') && tourPending('tour').c === data.code && pLoggedIn()) tourPendingClear('tour');
    tourNotice(prev, data);
  }catch(e){ if(TU.ref === ref) TU.err = errText(e, 'Turnier konnte nicht geladen werden') }
  if(curScreen() === 'tour') renderTour();
  tourPoll();
}
function tourPoll(){
  clearTimeout(TU.timer);
  if(curScreen() !== 'tour') return;
  const d = TU.d, live = d && d.edition && ['open','prelim','ko'].includes(d.edition.state);
  const me = d && d.me && d.me.status === 'active';
  TU.timer = setTimeout(()=>{ if(curScreen() === 'tour' && !document.hidden) tourLoad(); else tourPoll() },
    !live ? 30000 : (me || d.staff ? 4000 : 10000));
}
/* Eigene Partie neu am Tisch: Ton und Vibration (ohne installierte App gibt es keine Mitteilungen) */
function tourNotice(prev, d){
  if(!d || !d.me || !d.me.id) return;
  const mine = (d.slots || []).find(s=>s.state === 'playing' && s.t1.concat(s.t2).includes(d.me.id));
  if(mine && !TU.seen[mine.id]){
    TU.seen[mine.id] = 1;
    if(prev){ try{ navigator.vibrate && navigator.vibrate([200, 100, 200]) }catch(e){}
      if(typeof beep === 'function') try{ beep(880, .15, .3); setTimeout(()=>beep(1175, .2, .3), 220) }catch(e){}
      toast('Du bist dran: ' + (mine.table || 'Tisch')) }
  }
}

/* ---------- Hilfen ---------- */
function tourWhen(d){
  const e = d.edition; if(!e || !e.starts_at) return d.weekly ? 'wöchentlich' : '';
  const t = new Date(e.starts_at);
  const s = t.toLocaleDateString('de-DE', {weekday:'short', day:'2-digit', month:'2-digit'}) + ' · ' + t.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'}) + ' Uhr';
  return d.weekly ? 'jeden ' + ['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'][t.getDay()] + ' · nächster Termin ' + s : s;
}
const TOUR_ST = {signup:'Anmeldung offen', open:'Check-in läuft', prelim:'Vorrunde läuft', ko:'K.-o. läuft', finished:'Beendet', cancelled:'Abgesagt'};
function tourNames(s, team, meId){
  const ids = team === 1 ? s.t1 : s.t2, n = team === 1 ? s.n.slice(0, 2) : s.n.slice(2, 4);
  return n.map((x, i)=>ids[i] === meId ? '<b class="tme">' + esc(x) + '</b>' : esc(x)).join(' + ');
}
function tourClock(s){
  if(!s.started) return '';
  const sec = Math.floor((Date.now() - Date.parse(s.started)) / 1000);
  if(s.limit){ const r = s.limit * 60 - sec; return r > 0 ? '⏱ ' + Math.floor(r / 60) + ':' + String(r % 60).padStart(2, '0') : '⏱ Zeit!' }
  return Math.floor(sec / 60) + ' min';
}
async function tourRpc(fn, args, okMsg){
  if(TU.busy) return null; TU.busy = true;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc(fn, args);
    if(error) throw error;
    if(okMsg) toast(okMsg);
    return {data};
  }catch(e){ toast(errText(e, 'Nicht möglich')); return null }
  finally{ TU.busy = false; tourLoad() }
}

/* ---------- Seite ---------- */
function renderTour(){
  const el = $('#tourBody'); if(!el) return;
  $('#tour').classList.toggle('tv', !!TU.tv);
  const d = TU.d;
  if(!d){
    el.innerHTML = '<button class="link" id="tuBack" style="padding-left:0">‹ Zurück</button>'
      + '<div class="card"><p class="' + (TU.err ? 'lead' : 'hint') + '" style="margin:0">' + esc(TU.err || 'Wird geladen …') + '</p></div>';
    $('#tuBack').onclick = tourBack; return;
  }
  if(TU.tv) return renderTourTv(el, d);
  const e = d.edition || {}, st = e.state, meId = d.me && d.me.id, my = d.me && d.me.status;
  const playing = (d.slots || []).filter(s=>s.state === 'playing'), queued = (d.slots || []).filter(s=>s.state === 'queued');
  let h = '<button class="link" id="tuBack" style="padding-left:0">‹ Zurück</button>';
  h += '<div class="card tuhead"><h1 class="tuname">' + esc(d.name) + '</h1>'
    + '<p class="lead">' + esc(d.group.name) + (d.group.place ? ' · ' + esc(d.group.place) : '') + (d.group.city ? ', ' + esc(d.group.city) : '') + '</p>'
    + '<p class="tumeta"><span class="tust ' + (st || '') + '">' + (TOUR_ST[st] || '') + '</span> ' + esc(tourWhen(d)) + '</p>'
    + '<p class="hint" style="margin:4px 0 0">Monster-DYP: jede Partie neue Partner · Sieg 2, Unentschieden 1, Niederlage 0, Freilos 1'
    + (e.settings ? ' · bis ' + e.settings.gps + ' Tore' + (e.settings.time ? ' · ' + e.settings.time + ' min' : '') : '') + '</p>'
    + '<div class="tubtns"><button class="big" id="tuShare">Anmeldelink teilen</button>' + qrBtn(d.code, 'tour') + '</div>'
    + '<button class="link" id="tuTv">Zuschauer-Ansicht (Fernseher)</button>'
    + (d.staff ? '<button class="link" id="tuEdit">Turnier bearbeiten</button>' : '') + '</div>';

  if(d.staff) h += tourStaffCard(d);
  h += tourMeCard(d);

  if(['prelim','ko'].includes(st) || playing.length){
    const free = (d.tables || []).filter(t=>t.active && !playing.some(s=>s.table_id === t.id));
    h += '<div class="card"><h2>Läuft</h2>' + (playing.length ? playing.map(s=>'<div class="tuslot' + (s.t1.concat(s.t2).includes(meId) ? ' me' : '') + '">'
        + '<div class="tutbl"><b>' + esc(s.table || 'Tisch') + '</b><small>Runde ' + s.round + ' · ' + tourClock(s) + '</small></div>'
        + '<div class="tuteams"><span>' + tourNames(s, 1, meId) + '</span><b class="tusc">' + (s.s1 || 0) + ' : ' + (s.s2 || 0) + '</b><span>' + tourNames(s, 2, meId) + '</span></div>'
        + (d.staff ? '<div class="tuacts"><button class="link" data-tures="' + s.match + '">Ergebnis</button><button class="link" data-tumove="' + s.id + '">Tisch …</button></div>' : '')
        + '</div>').join('') : '<p class="hint" style="margin:0">Gerade keine Partie.</p>')
      + (free.length ? '<p class="hint" style="margin-bottom:0">Frei: ' + free.map(t=>esc(t.name)).join(', ') + '</p>' : '') + '</div>';
  }
  if(queued.length || (d.byes || []).length){
    h += '<div class="card"><h2>Als Nächstes</h2>' + queued.map((s, i)=>'<div class="tuq' + (s.t1.concat(s.t2).includes(meId) ? ' me' : '') + '"><b class="tupos">' + (i + 1) + '</b>'
        + '<span>' + tourNames(s, 1, meId) + ' <i>gegen</i> ' + tourNames(s, 2, meId) + '</span><small>R' + s.round + '</small></div>').join('')
      + ((d.byes || []).length ? '<p class="hint" style="margin-bottom:0">Freilos in Runde ' + d.byes[0].round + ': ' + d.byes.map(b=>b.id === meId ? '<b>' + esc(b.nick) + '</b>' : esc(b.nick)).join(', ') + '</p>' : '') + '</div>';
  }
  if((d.standings || []).length && ['prelim','ko','finished'].includes(st)) h += tourTable(d, false);
  h += tourPlayersCard(d);
  if(!pLoggedIn() && !['finished','cancelled'].includes(st))
    h += '<div class="card"><p class="lead">Mitspielen? Dafür brauchst du ein Konto (nur ein Nickname, keine E-Mail).</p><button class="big primary" id="tuAcct">Konto anlegen und anmelden</button>'
      + '<button class="link" id="tuHave">Ich habe schon ein Konto</button></div>';
  el.innerHTML = h;
  tourWire(el, d);
}

function tourStaffCard(d){
  const e = d.edition || {}, st = e.state, act = (d.players || []).filter(p=>p.status === 'active').length;
  const reg = (d.players || []).filter(p=>p.status === 'registered').length;
  let h = '<div class="card tustaff"><h2>Leitung</h2>';
  if(!e.id || ['finished','cancelled'].includes(st)){
    return h + '<p class="lead">Kein Termin offen.</p></div>';
  }
  h += '<p class="lead">' + act + ' eingecheckt · ' + reg + ' angemeldet</p>';
  if(st === 'signup') h += '<button class="big primary" id="tuNext">Turnier öffnen</button><p class="hint">Dann erscheint der Check-in-QR-Code. Zeig ihn vor Ort, alle scannen ihn.</p>';
  else if(st === 'open' || st === 'prelim'){
    h += '<button class="big primary" id="tuNext"' + (act < 4 ? ' disabled' : '') + '>Runde ' + ((e.rounds || 0) + 1) + ' starten</button>';
    if(act < 4) h += '<p class="hint">Es braucht mindestens 4 eingecheckte Spieler.</p>';
    else if(st === 'prelim') h += '<p class="hint">Geht auch, wenn die laufende Runde noch nicht fertig ist: Die neuen Partien stellen sich hinten an.</p>';
    if(e.checkin) h += '<div class="tuci"><button class="tuciqr" id="tuCiBig" aria-label="Check-in-Code groß zeigen">' + QR_ICON + '</button><div><small>Check-in-Code</small><b>' + esc(e.checkin) + '</b></div>'
      + '<button class="link" id="tuCiShow">Groß zeigen</button></div>';
  }
  if(st === 'prelim') h += '<button class="big" id="tuFinish" style="margin-top:8px">Turnier beenden</button><p class="hint">Die Vorrunden-Tabelle wird zur Endplatzierung. Der K.-o. kommt mit der nächsten Version.</p>';
  if(st === 'signup' || st === 'open') h += '<button class="link" id="tuCancel">Termin absagen</button>';
  return h + '</div>';
}

function tourMeCard(d){
  if(!pLoggedIn() || !d.me) return '';
  const e = d.edition || {}, st = e.state, my = d.me.status, meId = d.me.id;
  if(!e.id || ['finished','cancelled'].includes(st)){
    const r = (d.standings || []).findIndex(x=>x.id === meId);
    return r >= 0 ? '<div class="card"><h2>Dein Ergebnis</h2><p class="lead">Platz ' + (r + 1) + ' mit ' + d.standings[r].pts + ' Punkten.</p></div>' : '';
  }
  let h = '<div class="card tume"><h2>Du</h2>';
  if(!my || my === 'out'){
    if(my === 'out') return h + '<p class="lead">Die Turnierleitung hat dich herausgenommen.</p></div>';
    if(st === 'ko') return h + '<p class="lead">Die Anmeldung ist geschlossen.</p></div>';
    h += '<p class="lead">Du bist noch nicht dabei.</p><button class="big primary" id="tuReg">Anmelden</button>';
    if(st === 'open' || st === 'prelim') h += '<button class="big" id="tuCi" style="margin-top:8px">Vor Ort einchecken</button>';
    return h + '<p class="hint">Dein Nickname ist im Turnier für alle sichtbar, auch für Zuschauer.</p></div>';
  }
  if(my === 'registered' || my === 'waitlist'){
    h += '<p class="lead">' + (my === 'waitlist' ? 'Du stehst auf der <b>Warteliste</b>.' : 'Du bist <b>angemeldet</b>.') + '</p>';
    h += (st === 'open' || st === 'prelim') ? '<button class="big primary" id="tuCi">Jetzt einchecken (QR-Code scannen)</button><p class="hint">Den Check-in-Code zeigt die Turnierleitung vor Ort.</p>'
      : '<p class="hint">Vor Ort checkst du ein: Die Leitung zeigt dann einen QR-Code.</p>';
    return h + '<button class="link" id="tuLeave">Abmelden</button></div>';
  }
  if(my === 'left') return h + '<p class="lead">Du hast das Turnier verlassen. Deine Partien bleiben in der Tabelle.</p></div>';
  // aktiv
  const sl = d.slots || [], mine = s=>s.t1.concat(s.t2).includes(meId);
  const play = sl.find(s=>s.state === 'playing' && mine(s));
  const qs = sl.filter(s=>s.state === 'queued'), qi = qs.findIndex(mine);
  const partner = s=>{ const i = s.t1.concat(s.t2).indexOf(meId), mate = i === 0 ? 1 : i === 1 ? 0 : i === 2 ? 3 : 2; return esc(s.n[mate]) };
  const opp = s=>{ const i = s.t1.indexOf(meId) >= 0 ? 2 : 0; return esc(s.n[i]) + ' + ' + esc(s.n[i + 1]) };
  if(play){
    h += '<div class="tunow"><small>Du spielst jetzt</small><b>' + esc(play.table || 'Tisch') + '</b><span>mit ' + partner(play) + ' gegen ' + opp(play) + '</span></div>'
      + '<button class="big primary" id="tuCount" data-m="' + play.match + '">Zum Zählen</button>';
  } else if(qi >= 0){
    const s = qs[qi];
    h += '<div class="tunext"><small>' + (qi === 0 ? 'Du bist als Nächstes dran' : 'Du bist in ' + (qi + 1) + ' Partien dran') + '</small>'
      + '<span>mit ' + partner(s) + ' gegen ' + opp(s) + '</span></div>'
      + '<button class="big" id="tuAway">Kurz weg</button><p class="hint">Setzt deine Partie ans Ende der Schlange.</p>';
  } else if((d.byes || []).some(b=>b.id === meId)) h += '<p class="lead">Freilos in Runde ' + d.byes[0].round + ' – zählt 1 Punkt. Bleib in der Nähe.</p>';
  else h += '<p class="lead">' + (st === 'open' ? 'Eingecheckt. Gleich geht es los.' : 'Warte auf die nächste Runde.') + '</p>';
  const r = (d.standings || []).findIndex(x=>x.id === meId);
  if(r >= 0 && st === 'prelim') h += '<p class="hint">Platz ' + (r + 1) + ' · ' + d.standings[r].pts + ' Punkte</p>';
  return h + '<button class="link" id="tuGo">Ich gehe</button></div>';
}

function tourTable(d, tv){
  const meId = d.me && d.me.id, rows = tv ? d.standings.slice(0, 14) : d.standings;
  return '<div class="card tutable"><h2>Tabelle</h2><div class="turow tuhd"><b>#</b><span>Spieler</span><b>Pkt</b><b>Sp</b><b class="tuw">S-U-N</b><b>TD</b></div>'
    + rows.map((r, i)=>'<div class="turow' + (r.id === meId ? ' me' : '') + (r.status === 'left' ? ' left' : '') + '"><b>' + (i + 1) + '</b><span>' + esc(r.nick) + '</span><b>' + r.pts + '</b><b>' + r.games
      + '</b><b class="tuw">' + r.w + '-' + r.d + '-' + r.l + '</b><b>' + (r.gd > 0 ? '+' : '') + r.gd + '</b></div>').join('')
    + (tv ? '' : '<p class="hint" style="margin-bottom:0">Gleichstand: Tordifferenz, dann Stärke der Gegner, dann Siege. Freilose und verpasste Runden zählen je 1 Punkt.</p>') + '</div>';
}

function tourPlayersCard(d){
  const ps = d.players || [], e = d.edition || {};
  if(!ps.length) return '<div class="card"><h2>Teilnehmer</h2><p class="hint" style="margin:0">Noch niemand angemeldet.</p></div>';
  const grp = [['active','Eingecheckt'],['registered','Angemeldet'],['waitlist','Warteliste'],['left','Gegangen']];
  let h = '<details class="card tuplayers"' + (d.staff && ['signup','open'].includes(e.state) ? ' open' : '') + '><summary><h2>Teilnehmer (' + ps.filter(p=>['active','registered'].includes(p.status)).length + ')</h2></summary>';
  for(const [k, t] of grp){
    const g = ps.filter(p=>p.status === k); if(!g.length) continue;
    h += '<p class="tugrp">' + t + ' (' + g.length + ')</p>' + g.map(p=>d.staff
      ? '<button class="pickrow tup" data-tup="' + p.id + '" data-nick="' + esc(p.nick) + '" data-st="' + p.status + '">' + esc(p.nick) + '<small>' + ((d.lead || []).some(l=>l.id === p.id) ? 'Leitung' : '') + '</small></button>'
      : '<span class="tuchip">' + esc(p.nick) + '</span>').join('');
  }
  if(d.staff) h += '<p class="hint">Antippen: einchecken, auschecken, herausnehmen oder zur Co-Leitung machen.</p>';
  return h + '</details>';
}

function renderTourTv(el, d){
  const e = d.edition || {}, playing = (d.slots || []).filter(s=>s.state === 'playing'), queued = (d.slots || []).filter(s=>s.state === 'queued');
  let h = '<div class="tvhead"><h1>' + esc(d.name) + '</h1><span>' + (TOUR_ST[e.state] || '') + (e.rounds ? ' · Runde ' + e.rounds : '') + '</span><button class="link" id="tuTvOff">Schließen</button></div><div class="tvgrid">';
  h += '<div class="card"><h2>Läuft</h2>' + (playing.map(s=>'<div class="tuslot"><div class="tutbl"><b>' + esc(s.table || 'Tisch') + '</b><small>' + tourClock(s) + '</small></div>'
      + '<div class="tuteams"><span>' + tourNames(s, 1) + '</span><b class="tusc">' + (s.s1 || 0) + ' : ' + (s.s2 || 0) + '</b><span>' + tourNames(s, 2) + '</span></div></div>').join('') || '<p class="hint">–</p>') + '</div>';
  h += '<div class="card"><h2>Als Nächstes</h2>' + (queued.slice(0, 10).map((s, i)=>'<div class="tuq"><b class="tupos">' + (i + 1) + '</b><span>' + tourNames(s, 1) + ' <i>gegen</i> ' + tourNames(s, 2) + '</span></div>').join('') || '<p class="hint">–</p>')
    + ((d.byes || []).length ? '<p class="hint">Freilos: ' + d.byes.map(b=>esc(b.nick)).join(', ') + '</p>' : '')
    + (e.checkin && d.staff ? '<div class="tvci" id="tvCi"></div>' : '') + '</div>';
  h += (d.standings || []).length ? tourTable(d, true) : '<div class="card"><h2>Tabelle</h2><p class="hint">Noch keine Partie.</p></div>';
  h += '</div>';
  el.innerHTML = h;
  $('#tuTvOff').onclick = ()=>{ TU.tv = false; renderTour() };
  if(e.checkin && d.staff) tourQrSvg(tourUrl(e.checkin, true)).then(svg=>{ const c = $('#tvCi'); if(c && svg) c.innerHTML = svg + '<b>Einchecken: ' + esc(e.checkin) + '</b>' });
}

async function tourQrSvg(url){
  try{ const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({cellSize:8, margin:4, scalable:true}) }
  catch(e){ return null }
}

function tourBack(){ clearTimeout(TU.timer); TU.tv = false; go(TU.from || 'play') }

function tourWire(el, d){
  const on = (id, f)=>{ const b = $('#' + id); if(b) b.onclick = f };
  on('tuBack', tourBack);
  on('tuTv', ()=>{ TU.tv = true; renderTour(); window.scrollTo(0, 0) });
  on('tuEdit', ()=>tourEditOpen(d));
  on('tuShare', async ()=>{
    const url = tourUrl(d.code), text = 'Turnier „' + d.name + '“' + (tourWhen(d) ? ' – ' + tourWhen(d) : '') + '. Hier anmelden:';
    try{ if(navigator.share){ await navigator.share({title:d.name, text, url}); return }
      await navigator.clipboard.writeText(text + '\n' + url); toast('Link kopiert') }
    catch(e){ if(e && e.name === 'AbortError') return; toast('Link: ' + url) }
  });
  on('tuNext', ()=>{
    const st = d.edition.state;
    if(st === 'signup') return tourRpc('tour_open', {p_tour:d.id}, 'Check-in ist offen');
    return tourRpc('tour_round', {p_tour:d.id}).then(r=>{ if(r && r.data) toast('Runde ' + r.data.round + ': ' + r.data.games + ' Partien' + (r.data.byes ? ', ' + r.data.byes + ' Freilos' + (r.data.byes > 1 ? 'e' : '') : '')) });
  });
  on('tuFinish', async ()=>{
    if(!await ask('Die Vorrunden-Tabelle wird zur Endplatzierung. Wartende Partien fallen weg.', {title:'Turnier beenden?', ok:'Beenden'})) return;
    tourRpc('tour_finish', {p_tour:d.id, p_cancel:false}, 'Turnier beendet');
  });
  on('tuCancel', async ()=>{
    if(!await ask('Alle Anmeldungen für diesen Termin verfallen.' + (d.weekly ? ' Der nächste Termin wird angelegt.' : ''), {title:'Termin absagen?', ok:'Absagen', danger:true})) return;
    tourRpc('tour_finish', {p_tour:d.id, p_cancel:true}, 'Termin abgesagt');
  });
  const ciShow = ()=>tourShowCheckin(d);
  on('tuCiBig', ciShow); on('tuCiShow', ciShow);
  on('tuReg', ()=>tourRegister(d));
  on('tuCi', ()=>tourCheckinScan());
  on('tuLeave', async ()=>{ if(await ask('Du bist dann nicht mehr angemeldet.', {title:'Abmelden?', ok:'Abmelden'})) tourRpc('tour_leave', {p_tour:d.id}, 'Abgemeldet') });
  on('tuGo', async ()=>{ if(await ask('Du wirst nicht mehr ausgelost. Deine Partien bleiben in der Tabelle.', {title:'Turnier verlassen?', ok:'Ich gehe', danger:true})) tourRpc('tour_leave', {p_tour:d.id}, 'Bis zum nächsten Mal') });
  on('tuAway', ()=>tourRpc('tour_away', {p_tour:d.id}, 'Deine Partie steht jetzt hinten'));
  on('tuCount', e=>{ clearTimeout(TU.timer); pMineOpen(e.currentTarget.dataset.m) });
  on('tuAcct', ()=>tourAccount(true));
  on('tuHave', ()=>tourAccount(false));
  el.querySelectorAll('[data-tures]').forEach(b=>b.onclick = ()=>tourResult(d, b.dataset.tures));
  el.querySelectorAll('[data-tumove]').forEach(b=>b.onclick = ()=>tourMove(d, b.dataset.tumove));
  el.querySelectorAll('[data-tup]').forEach(b=>b.onclick = ()=>tourPlayerAct(d, b.dataset.tup, b.dataset.nick, b.dataset.st));
}

/* ---------- Teilnehmer-Aktionen ---------- */
async function tourAccount(isNew){
  TU.from = TU.from || 'play';
  try{ localStorage.setItem('kt_tour_ls', JSON.stringify({c:TU.d.code, t:Date.now()})) }catch(e){}
  if(isNew){
    if(!await legalGate()) return;
    const nick = await askText('Wie sollen dich die anderen sehen?', {max:20, ok:'Konto anlegen', placeholder:'Dein Nickname',
      hint:'3 bis 20 Zeichen. Gleich bekommst du einen Code, mit dem du dich später wieder anmeldest.'});
    if(nick === null) return;
    if(await acSignupNick(nick)){ await pLoadMe().catch(()=>{}); tourOpen(TU.d.code) }
  } else { if(typeof pAcHave === 'function') pAcHave() }
}
async function tourRegister(d){
  if(!pLoggedIn()) return tourAccount(true);
  const r = await tourRpc('tour_register', {p_code:d.code});
  if(r) toast(r.data === 'waitlist' ? 'Voll – du stehst auf der Warteliste' : 'Angemeldet');
}
async function tourCheckinScan(){
  const c = typeof qrScan === 'function' ? await qrScan('checkin') : null;
  const v = c || await askText('Check-in-Code', {max:8, ok:'Einchecken', placeholder:'6 Zeichen', hint:'Steht unter dem QR-Code der Turnierleitung.'});
  if(v) tourCheckin(v);
}
async function tourCheckin(code){
  code = String(code || '').replace(/[\s-]/g, '').toUpperCase();
  if(!pLoggedIn()){
    try{ localStorage.setItem('kt_ci_ls', JSON.stringify({c:code, t:Date.now()})) }catch(e){}
    show('tour'); $('#tourBody').innerHTML = '<div class="card"><h2>Einchecken</h2><p class="lead">Zum Mitspielen brauchst du ein Konto. Nur ein Nickname, keine E-Mail.</p>'
      + '<button class="big primary" id="ciNew">Konto anlegen</button><button class="link" id="ciHave">Ich habe schon ein Konto</button></div>';
    $('#ciNew').onclick = async ()=>{
      if(!await legalGate()) return;
      const nick = await askText('Wie sollen dich die anderen sehen?', {max:20, ok:'Konto anlegen', placeholder:'Dein Nickname', hint:'3 bis 20 Zeichen.'});
      if(nick !== null && await acSignupNick(nick)){ await pLoadMe().catch(()=>{}); tourCheckin(code) }
    };
    $('#ciHave').onclick = ()=>{ if(typeof pAcHave === 'function') pAcHave() };
    return;
  }
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tour_checkin', {p_code:code});
    if(error) throw error;
    tourPendingClear('ci'); toast('Eingecheckt – viel Erfolg!');
    if(typeof pLobbyStop === 'function') pLobbyStop();
    tourOpen(data.tournament);
  }catch(e){ tourPendingClear('ci'); toast(errText(e, 'Einchecken nicht möglich')) }
}
async function tourShowCheckin(d){
  const c = d.edition.checkin; if(!c) return;
  const svg = await tourQrSvg(tourUrl(c, true));
  info('Einchecken', '<div class="qrbig">' + (svg || '') + '</div><div class="qrcode-num grp">' + esc(c) + '</div>'
    + '<p class="dmsg">Mit der Handy-Kamera oder in der KickerApp scannen (Spiel › „Einem Spiel beitreten“). Wer noch kein Konto hat, legt es dabei an.</p>');
}

/* ---------- Leitung ---------- */
async function tourResult(d, matchId){
  const s = (d.slots || []).find(x=>x.match === matchId); if(!s) return;
  const v = await dlg('<h3 class="dtitle">Ergebnis ' + esc(s.table || '') + '</h3>'
    + '<div class="tures"><label>' + esc(s.n[0]) + ' + ' + esc(s.n[1]) + '<input type="number" class="dinput" id="tuS1" min="0" max="50" value="' + (s.s1 || 0) + '"></label>'
    + '<label>' + esc(s.n[2]) + ' + ' + esc(s.n[3]) + '<input type="number" class="dinput" id="tuS2" min="0" max="50" value="' + (s.s2 || 0) + '"></label></div>'
    + '<p class="dmsg">Das Spiel endet mit diesem Stand' + (d.edition.settings && d.edition.settings.draw ? ' (Gleichstand = Unentschieden)' : '') + '.</p>',
    [{t:'Eintragen', v:o=>[+o.querySelector('#tuS1').value, +o.querySelector('#tuS2').value], cls:'primary', primary:true}, {t:'Abbrechen', v:null, cancel:true}]);
  if(!v) return;
  tourRpc('tour_result', {p_match:matchId, p_s1:v[0], p_s2:v[1]}, 'Ergebnis eingetragen');
}
async function tourMove(d, slotId){
  const playing = (d.slots || []).filter(s=>s.state === 'playing');
  const free = (d.tables || []).filter(t=>t.active && !playing.some(s=>s.table_id === t.id));
  const s = playing.find(x=>x.id === slotId);
  const v = await dlg('<h3 class="dtitle">Tisch ' + esc(s && s.table || '') + '</h3><p class="dmsg">Tisch kaputt oder besetzt?</p>'
    + (free.length ? '<p class="dmsg">Partie verschieben nach:</p>' + free.map(t=>'<button class="pickrow" data-mv="' + t.id + '">' + esc(t.name) + '</button>').join('') : '<p class="dmsg">Kein anderer Tisch frei.</p>'),
    [{t:'Tisch aus dem Turnier nehmen', v:'off', cls:'dangerbtn'}, {t:'Abbrechen', v:null, cancel:true}],
    o=>o.querySelectorAll('[data-mv]').forEach(b=>b.onclick = ()=>{ o.remove(); tourRpc('tour_move', {p_slot:slotId, p_table:b.dataset.mv}, 'Verschoben') }));
  if(v === 'off' && s) tourRpc('tour_table', {p_tour:d.id, p_table:s.table_id, p_active:false}, 'Tisch ist raus' + (s.s1 || s.s2 ? '' : ' – die Partie wartet auf den nächsten freien Tisch'));
}
async function tourPlayerAct(d, pid, nick, st){
  const co = (d.lead || []).some(l=>l.id === pid && l.role === 'co'), lead = (d.lead || []).some(l=>l.id === pid && l.role === 'lead');
  const b = [];
  if(st !== 'active' && ['open','prelim'].includes(d.edition.state)) b.push({t:'Einchecken', v:'checkin', cls:'primary'});
  if(st === 'active') b.push({t:'Auschecken (ist nicht da)', v:'checkout'});
  if(st !== 'out') b.push({t:'Herausnehmen', v:'remove', cls:'dangerbtn'});
  if(!lead) b.push({t:co ? 'Co-Leitung entfernen' : 'Zur Co-Leitung machen', v:co ? 'co-off' : 'co-on'});
  b.push({t:'Abbrechen', v:null, cancel:true});
  const v = await dlg('<h3 class="dtitle">' + esc(nick) + '</h3>', b);
  if(!v) return;
  if(v === 'co-on' || v === 'co-off') return tourRpc('tour_staff', {p_tour:d.id, p_player:pid, p_on:v === 'co-on'}, 'Gespeichert');
  if(v === 'remove' && !await ask(nick + ' wird nicht mehr ausgelost und kann nicht wieder einchecken.', {title:'Herausnehmen?', ok:'Herausnehmen', danger:true})) return;
  tourRpc('tour_player', {p_tour:d.id, p_player:pid, p_action:v}, 'Erledigt');
}

/* ---------- Karten in anderen Bereichen ---------- */
// Spielmenü: meine Turniere (angemeldet, eingecheckt, Leitung)
async function tourPlayCard(el){
  if(!el || !pLoggedIn()) return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tour_mine');
    if(error || !data || !data.length){ el.innerHTML = ''; return }
    el.innerHTML = '<div class="card"><h2>Deine Turniere</h2>' + data.map(t=>'<button class="pickrow" data-tour="' + t.id + '">' + esc(t.name)
      + '<small>' + (TOUR_ST[t.state] || '') + (t.status === 'active' ? ' · eingecheckt' : t.status === 'registered' ? ' · angemeldet' : t.status === 'waitlist' ? ' · Warteliste' : '')
      + (t.staff ? ' · Leitung' : '') + '</small></button>').join('') + '</div>';
    el.querySelectorAll('[data-tour]').forEach(b=>b.onclick = ()=>{ TU.from = 'play'; tourOpen(b.dataset.tour) });
  }catch(e){ el.innerHTML = '' }
}
// Gruppe: Turniere der Gruppe + anlegen
const TG = {gid:null, rows:undefined};
function tourGroupCard(gid){
  if(TG.gid !== gid){ TG.gid = gid; TG.rows = undefined;
    (async()=>{ try{ const {sb} = await pSb(); const {data, error} = await sb.rpc('tour_list', {p_q:null, p_group:gid}); if(error) throw error; TG.rows = data || [] }
      catch(e){ TG.rows = null } if(curScreen() === 'groups' && GR.open === gid) renderGroups() })() }
  const rows = TG.rows;
  return '<div class="card"><h2>Turniere</h2>' + (rows === undefined ? '<p class="hint" style="margin:0">Wird geladen …</p>'
      : rows === null ? '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>'
      : rows.length ? rows.map(tourListRow).join('') : '<p class="lead">Noch keins. Monster-DYP mit Anmeldung, Check-in, Tischzuteilung und Tabelle.</p>')
    + '<button class="big" id="tgNew" style="margin-top:8px">Turnier anlegen</button></div>';
}
function tourGroupWire(gid){
  const b = $('#tgNew'); if(b) b.onclick = ()=>tourNew(gid);
  document.querySelectorAll('#groupsBody [data-tour]').forEach(x=>x.onclick = ()=>{ TU.from = 'groups'; tourOpen(x.dataset.tour) });
}
function tourListRow(t){
  const when = t.starts_at ? new Date(t.starts_at).toLocaleDateString('de-DE', {weekday:'short', day:'2-digit', month:'2-digit'}) + ' ' + new Date(t.starts_at).toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'}) : '';
  return '<button class="pickrow" data-tour="' + t.id + '">' + esc(t.name) + '<small>' + [TOUR_ST[t.state] || '', when, t.weekly ? 'wöchentlich' : '',
    t.group && !TG.gid ? esc(t.group) + (t.city ? ', ' + esc(t.city) : '') : '', t.count ? t.count + ' dabei' : ''].filter(Boolean).join(' · ') + '</small></button>';
}
// Entdecken › Turniere: öffentliche Turniere
const TL = {q:'', rows:undefined, tok:0, timer:0};
function renderTourList(el, subHead){
  el.innerHTML = subHead + '<div class="card"><h2>Turniere</h2><input type="search" id="tlq" class="dinput" placeholder="Name, Gruppe oder Ort" autocomplete="off" value="' + esc(TL.q) + '">'
    + '<div id="tlres"></div></div><div class="card"><p class="lead">Ein eigenes Turnier legst du in deiner Gruppe an (Entdecken › Gruppen).</p>'
    + ((PL.groups || []).length ? '<button class="big" id="tlNew">Turnier anlegen</button>' : '') + '</div>';
  const draw = ()=>{ const r = $('#tlres'); if(!r) return;
    r.innerHTML = TL.rows === undefined ? '<p class="hint">Wird geladen …</p>' : TL.rows === null ? '<p class="hint">Konnte nicht geladen werden.</p>'
      : TL.rows.length ? TL.rows.map(tourListRow).join('') : '<p class="hint">Keine öffentlichen Turniere gefunden.</p>';
    r.querySelectorAll('[data-tour]').forEach(x=>x.onclick = ()=>{ TU.from = 'groups'; tourOpen(x.dataset.tour) }) };
  const load = async ()=>{ const tok = ++TL.tok;
    try{ const sb = await sbInit(); const {data, error} = await sb.rpc('tour_list', {p_q:TL.q || null, p_group:null}); if(error) throw error; if(tok === TL.tok) TL.rows = data || [] }
    catch(e){ if(tok === TL.tok) TL.rows = null } draw() };
  $('#tlq').oninput = e=>{ TL.q = e.target.value; clearTimeout(TL.timer); TL.timer = setTimeout(load, 300) };
  const nb = $('#tlNew'); if(nb) nb.onclick = ()=>tourNew(null);
  draw(); load();
}

/* ---------- Anlegen / Bearbeiten ---------- */
function tourDefaults(gid){
  const t = new Date(Date.now() + 864e5); t.setHours(20, 0, 0, 0);
  return {name:'', weekly:false, date:t.toISOString().slice(0, 10), time:'20:00', group:gid || ((PL.groups || [])[0] || {}).id || null,
          tables:null, gps:7, time_min:0, draw:true, pub:false, max:60};
}
async function tourNew(gid){
  if(!pLoggedIn()) return toast('Dafür brauchst du ein Konto');
  const v = await dlg('<h3 class="dtitle">Turnier anlegen</h3><p class="dmsg">Wie möchtest du vorgehen?</p>',
    [{t:'Schritt für Schritt', v:'steps', cls:'primary', primary:true}, {t:'Alle Einstellungen auf einer Seite', v:'all'}, {t:'Abbrechen', v:null, cancel:true}]);
  if(!v) return;
  TE.f = tourDefaults(gid); TE.mode = v; TE.step = 1; TE.id = null; TE.from = curScreen();
  show('touredit'); renderTourEdit();
}
function tourEditOpen(d){
  const e = d.edition || {}, s = Object.assign({}, d.settings || {}, e.settings || {}), t = e.starts_at ? new Date(e.starts_at) : null;
  TE.f = {name:d.name, weekly:d.weekly, date:t ? t.toLocaleDateString('sv-SE') : '', time:t ? t.toTimeString().slice(0, 5) : '20:00', group:d.group.id,
          tables:(d.tables || []).filter(x=>x.active).map(x=>x.id), gps:s.gps || 7, time_min:s.time || 0, draw:s.draw !== false, pub:!!d.public, max:s.max || 60};
  TE.mode = 'all'; TE.step = 1; TE.id = d.id; TE.from = 'tour'; TE.state = e.state;
  show('touredit'); renderTourEdit();
}
function tourTablesFor(gid){
  if(!gid) return [];
  if(TE.tables[gid] === undefined){ TE.tables[gid] = null;
    (async()=>{ try{ const {sb} = await pSb(); const {data, error} = await sb.rpc('tables_list', {p_group:gid}); if(error) throw error; TE.tables[gid] = data || [] }
      catch(e){ TE.tables[gid] = [] }
      if(TE.f && TE.f.group === gid && TE.f.tables === null) TE.f.tables = TE.tables[gid].map(t=>t.id);
      if(curScreen() === 'touredit') renderTourEdit() })() }
  return TE.tables[gid];
}
const TE_STEPS = ['Name und Termin', 'Ort und Tische', 'Vorrunde', 'Sichtbarkeit', 'Übersicht'];
function renderTourEdit(){
  const el = $('#tourEditBody'), f = TE.f; if(!el || !f) return;
  const all = TE.mode === 'all', st = TE.step;
  const sec = n=>all || st === n;
  let h = '<button class="link" id="teBack" style="padding-left:0">‹ ' + (TE.id ? 'Zurück zum Turnier' : 'Abbrechen') + '</button>';
  h += '<h1 class="tetitle">' + (TE.id ? 'Turnier bearbeiten' : 'Turnier anlegen') + '</h1>';
  if(!all) h += '<div class="testeps">' + TE_STEPS.map((t, i)=>'<span class="' + (i + 1 === st ? 'on' : i + 1 < st ? 'done' : '') + '">' + (i + 1) + '</span>').join('') + '</div><p class="hint">' + TE_STEPS[st - 1] + '</p>';
  if(sec(1)) h += '<div class="card"><h2>Name und Termin</h2><label class="telbl">Name</label><input class="dinput" id="teName" maxlength="40" placeholder="z. B. Dienstags-DYP" value="' + esc(f.name) + '">'
    + '<label class="telbl">Wie oft?</label><div class="chips sc" id="teWeekly"></div>'
    + '<div class="tedt"><label class="telbl">' + (f.weekly ? 'Erster Termin' : 'Datum') + '<input type="date" class="dinput" id="teDate" value="' + esc(f.date) + '"' + (TE.id && TE.state !== 'signup' ? ' disabled' : '') + '></label>'
    + '<label class="telbl">Uhrzeit<input type="time" class="dinput" id="teTime" value="' + esc(f.time) + '"' + (TE.id && TE.state !== 'signup' ? ' disabled' : '') + '></label></div>'
    + (f.weekly ? '<p class="hint">Nach jedem Turnierabend legt die App den nächsten Termin eine Woche später an. Link und Name bleiben gleich.</p>' : '') + '</div>';
  if(sec(2)){
    const gs = PL.groups || [], tb = tourTablesFor(f.group);
    h += '<div class="card"><h2>Ort und Tische</h2>';
    if(!TE.id) h += '<label class="telbl">Gruppe</label>' + (gs.length ? '<div class="chips sc" id="teGroup"></div>' : '<p class="lead">Du bist in keiner Gruppe. Lege zuerst eine Gruppe an (Entdecken › Gruppen).</p>');
    h += '<label class="telbl">Tische</label>' + (tb === null ? '<p class="hint">Wird geladen …</p>' : !tb.length ? '<p class="lead">Die Gruppe hat noch keine Tische. Lege sie in der Gruppe an – du kannst sie auch später auswählen.</p>'
      : tb.map(t=>'<label class="techk"><input type="checkbox" data-tet="' + t.id + '"' + ((f.tables || []).includes(t.id) ? ' checked' : '') + '> ' + esc(t.name) + '</label>').join(''))
      + '<p class="hint">Auf diesen Tischen wird gespielt. Während des Turniers sind sie für freie Spiele gesperrt.</p></div>';
  }
  if(sec(3)) h += '<div class="card"><h2>Vorrunde</h2><p class="hint" style="margin-top:0">Monster-DYP: jede Partie neue Partner und Gegner, ausgelost von der App.</p>'
    + '<label class="telbl">Tore je Partie</label><div id="teGps"></div>'
    + '<label class="telbl">Zeitlimit je Partie (Minuten)</label><div class="chips sc" id="teTimeL"></div>'
    + '<label class="telbl">Unentschieden</label><div class="chips sc" id="teDraw"></div>'
    + '<p class="hint">' + (f.draw ? 'Bei Gleichstand nach Ablauf der Zeit: Unentschieden, je 1 Punkt.' : 'Bei Gleichstand nach Ablauf der Zeit entscheidet das nächste Tor.') + '</p></div>';
  if(sec(4)) h += '<div class="card"><h2>Sichtbarkeit</h2><div class="chips sc" id="tePub"></div><p class="hint">'
    + (f.pub ? 'Erscheint in Entdecken › Turniere. Jeder kann zuschauen und sich anmelden.' : 'Nur über den Anmeldelink und für Mitglieder der Gruppe.') + '</p>'
    + '<label class="telbl">Höchstens Teilnehmer</label><div id="teMax"></div></div>';
  if(!all && st === 5){
    const g = (PL.groups || []).find(x=>x.id === f.group);
    h += '<div class="card"><h2>Übersicht</h2><div class="tesum">'
      + '<p><b>' + esc(f.name || '–') + '</b></p><p>' + (f.weekly ? 'Wöchentlich ab ' : '') + esc(f.date) + ' · ' + esc(f.time) + ' Uhr</p>'
      + '<p>' + esc(g ? g.name : '') + ' · ' + ((f.tables || []).length) + ' Tisch' + ((f.tables || []).length === 1 ? '' : 'e') + '</p>'
      + '<p>Bis ' + f.gps + ' Tore' + (f.time_min ? ' · ' + f.time_min + ' min' : '') + (f.draw ? ' · Unentschieden möglich' : '') + '</p>'
      + '<p>' + (f.pub ? 'Öffentlich' : 'Nicht öffentlich') + ' · max. ' + f.max + ' Teilnehmer</p></div></div>';
  }
  if(all) h += '<button class="big primary" id="teSave">' + (TE.id ? 'Speichern' : 'Turnier anlegen') + '</button>' + (TE.id ? '<button class="big dangerbtn" id="teDel" style="margin-top:8px">Turnier löschen</button>' : '');
  else h += '<div class="two"><button class="big" id="tePrev">' + (st === 1 ? 'Abbrechen' : 'Zurück') + '</button><button class="big primary" id="teNext">' + (st === 5 ? 'Turnier anlegen' : 'Weiter') + '</button></div>'
    + (st >= 2 && st < 5 ? '<button class="link" id="teQuick">Mit Standards anlegen</button>' : '');
  el.innerHTML = h;
  const read = ()=>{ const n = $('#teName'); if(n) f.name = n.value; const dd = $('#teDate'); if(dd) f.date = dd.value; const tt = $('#teTime'); if(tt) f.time = tt.value };
  const re = ()=>{ read(); renderTourEdit() };
  const back = ()=>{ if(TE.id) return tourOpen(TE.id); go(TE.from === 'tour' ? 'play' : (TE.from || 'groups')) };
  $('#teBack').onclick = back;
  if($('#teWeekly')) chips($('#teWeekly'), [{v:false, t:'Einmalig'}, {v:true, t:'Jede Woche'}], v=>f.weekly === v, v=>{ read(); f.weekly = v }, renderTourEdit);
  if($('#teGroup')) chips($('#teGroup'), (PL.groups || []).map(g=>({v:g.id, t:g.name})), v=>f.group === v, v=>{ read(); if(f.group !== v){ f.group = v; f.tables = null } }, renderTourEdit);
  el.querySelectorAll('[data-tet]').forEach(c=>c.onchange = ()=>{ read(); f.tables = [...el.querySelectorAll('[data-tet]:checked')].map(x=>x.dataset.tet) });
  if($('#teGps')) slider($('#teGps'), {min:3, max:15, step:1, value:f.gps, fmt:n=>n + ' Tore', onInput:v=>{ f.gps = v }, after:re});
  if($('#teTimeL')) chips($('#teTimeL'), [0, 4, 5, 6, 8, 10].map(n=>({v:n, t:n ? String(n) : 'Aus'})), v=>f.time_min === v, v=>{ read(); f.time_min = v }, renderTourEdit);
  if($('#teDraw')) chips($('#teDraw'), [{v:true, t:'Erlaubt'}, {v:false, t:'Nächstes Tor'}], v=>f.draw === v, v=>{ read(); f.draw = v }, renderTourEdit);
  if($('#tePub')) chips($('#tePub'), [{v:false, t:'Nicht öffentlich'}, {v:true, t:'Öffentlich'}], v=>f.pub === v, v=>{ read(); f.pub = v }, renderTourEdit);
  if($('#teMax')) slider($('#teMax'), {min:8, max:60, step:4, value:f.max, fmt:n=>n + ' Spieler', onInput:v=>{ f.max = v }, after:re});
  const ok1 = ()=>{ read(); if(btrim(f.name).length < 3){ toast('Der Name braucht mindestens 3 Zeichen'); return false }
    if(!f.date || !f.time){ toast('Datum und Uhrzeit fehlen'); return false } return true };
  const ok2 = ()=>{ if(!f.group){ toast('Wähle eine Gruppe'); return false } return true };
  const save = async ()=>{
    read(); if(!ok1() || !ok2()) return;
    const starts = new Date(f.date + 'T' + f.time).toISOString();
    const settings = {gps:f.gps, time:f.time_min || null, draw:f.draw, max:f.max};
    const args = {p_name:btrim(f.name), p_settings:settings, p_tables:f.tables || [], p_public:f.pub, p_weekly:f.weekly, p_starts_at:starts};
    try{
      const {sb} = await pSb();
      const r = TE.id ? await sb.rpc('tour_update', Object.assign({p_tour:TE.id}, args)) : await sb.rpc('tour_create', Object.assign({p_group:f.group}, args));
      if(r.error) throw r.error;
      toast(TE.id ? 'Gespeichert' : 'Turnier angelegt');
      TG.gid = null; TU.from = TE.from === 'tour' ? (TU.from || 'play') : (TE.from || 'groups');
      tourOpen(TE.id || r.data.id);
    }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
  };
  const sv = $('#teSave'); if(sv) sv.onclick = save;
  const dl = $('#teDel'); if(dl) dl.onclick = async ()=>{
    if(!await ask('Das Turnier und alle künftigen Termine verschwinden. Gespielte Partien bleiben in der Bilanz.', {title:'Turnier löschen?', ok:'Löschen', danger:true})) return;
    try{ const {sb} = await pSb(); const r = await sb.rpc('tour_delete', {p_tour:TE.id}); if(r.error) throw r.error; toast('Gelöscht'); TG.gid = null; go('play') }
    catch(e){ toast(errText(e, 'Nicht möglich')) }
  };
  const pv = $('#tePrev'); if(pv) pv.onclick = ()=>{ read(); if(st === 1) return back(); TE.step--; renderTourEdit(); window.scrollTo(0, 0) };
  const nx = $('#teNext'); if(nx) nx.onclick = ()=>{ if(st === 1 && !ok1()) return; if(st === 2 && !ok2()) return; if(st === 5) return save(); TE.step++; renderTourEdit(); window.scrollTo(0, 0) };
  const qk = $('#teQuick'); if(qk) qk.onclick = ()=>{ if(ok2()) save() };
}
function btrim(s){ return String(s || '').trim() }

/* ---------- Zählansicht: Zeitlimit ---------- */
function tourMineClock(){
  if(!L || !L.edition || !L.timeLimit || !L.started_at || L.state !== 'running') return '';
  const r = Math.round(L.timeLimit * 60 - (Date.now() - Date.parse(L.started_at)) / 1000);
  if(r > 0) return '<div class="tuclock">⏱ ' + Math.floor(r / 60) + ':' + String(r % 60).padStart(2, '0') + '</div>';
  if(!TU.bell || TU.bell.m !== L.id){ TU.bell = {m:L.id, at:Date.now()};
    try{ navigator.vibrate && navigator.vibrate([300, 100, 300]) }catch(e){} if(typeof beep === 'function') try{ beep(660, .4, .4) }catch(e){} }
  if(Date.now() - TU.bell.at > 30000 && !TU.bell.sent){ TU.bell.sent = true; tourTimeUp(L.id) }
  return '<div class="tuclock over">Zeit! Laufenden Ball ausspielen <button class="big" id="tuEnd">Ende</button></div>';
}
async function tourTimeUp(mid){
  try{ const {sb} = await pSb(); const r = await sb.rpc('tour_time_up', {p_match:mid}); if(r.error) throw r.error;
    if(r.data === 'next_goal') toast('Gleichstand – das nächste Tor entscheidet') }
  catch(e){ toast(errText(e, 'Nicht möglich')) }
}
document.addEventListener('click', e=>{ if(e.target.closest('#tuEnd') && L){ TU.bell && (TU.bell.sent = true); tourTimeUp(L.id) } });
