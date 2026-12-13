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
  if(ref !== TU.ref){ TU.d = null; TU.err = null; TU.seen = {}; TU.match = null; TU.mv = null; TU.ko = null }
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
  if(TU.match){ TU.timer = setTimeout(()=>{ if(curScreen() === 'tour' && !document.hidden && TU.match) tourMatchLoad(); else tourPoll() }, 3000); return }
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
const TOUR_DOW = ['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];
const TOUR_NTH = {1:'1.', 2:'2.', 3:'3.', 4:'4.', '-1':'letzten'};
function tourDate(iso, long){
  const t = new Date(iso);
  return t.toLocaleDateString('de-DE', long ? {weekday:'long', day:'numeric', month:'long'} : {weekday:'short', day:'2-digit', month:'2-digit'}) + ' · ' + t.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'}) + ' Uhr';
}
function tourRhythm(sc){
  sc = sc || {}; const dw = TOUR_DOW[sc.dow] || '';
  if(sc.kind === 'weekly') return 'jeden ' + dw + (sc.time ? ' · ' + sc.time + ' Uhr' : '');
  if(sc.kind === 'biweekly') return 'alle 2 Wochen ' + dw + 's' + (sc.time ? ' · ' + sc.time + ' Uhr' : '');
  if(sc.kind === 'monthly') return 'jeden ' + (TOUR_NTH[sc.nth] || '1.') + ' ' + dw + ' im Monat' + (sc.time ? ' · ' + sc.time + ' Uhr' : '');
  if(sc.kind === 'dates') return 'eigene Termine';
  return '';
}
function tourWhen(d){
  const e = d.edition, r = tourRhythm(d.schedule);
  const pause = d.ended ? 'Serie beendet' : d.paused_until ? (String(d.paused_until).startsWith('infinity') ? 'pausiert' : 'pausiert bis ' + new Date(d.paused_until).toLocaleDateString('de-DE')) : '';
  const s = e && e.starts_at && ['signup','open','prelim','ko'].includes(e.state) ? (r ? 'nächster Termin ' : '') + tourDate(e.starts_at) : '';
  return [r, pause, s].filter(Boolean).join(' · ');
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
// K.-o.: Rundenname von hinten gezählt
function tourKoName(rr, rnd, kind){
  if(kind === 'third') return 'Spiel um Platz 3';
  const left = rr - rnd;
  return ['Finale', 'Halbfinale', 'Viertelfinale', 'Achtelfinale'][left] || 'K.-o. Runde ' + rnd;
}
function tourSlotLabel(d, s){ return s.phase === 'ko' ? tourKoName(d.ko && d.ko.rounds || 0, s.round, s.kokind) : 'Runde ' + s.round }
const tourSetsWon = sets=>[(sets || []).filter(x=>x[2] === 1).length, (sets || []).filter(x=>x[2] === 2).length];
// Stand einer Partie: bei mehreren Gewinnsätzen Sätze + laufender Satz
function tourScore(s){
  if((s.stw || 1) > 1){ const w = tourSetsWon(s.sets); return '<b class="tusc">' + (s.s1 || 0) + ' : ' + (s.s2 || 0) + '<small>Sätze ' + w[0] + ':' + w[1] + '</small></b>' }
  return '<b class="tusc">' + (s.s1 || 0) + ' : ' + (s.s2 || 0) + '</b>';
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
  if(TU.match) return renderTourMatch(el, d);
  if(TU.ko && !['open','prelim'].includes((d.edition || {}).state)) TU.ko = null;
  if(TU.ko) return renderTourKo(el, d);
  const e = d.edition || {}, st = e.state, meId = d.me && d.me.id, my = d.me && d.me.status;
  const playing = (d.slots || []).filter(s=>s.state === 'playing'), queued = (d.slots || []).filter(s=>s.state === 'queued');
  let h = '<button class="link" id="tuBack" style="padding-left:0">‹ Zurück</button>';
  h += '<div class="card tuhead"><h1 class="tuname">' + esc(d.name) + '</h1>'
    + '<p class="lead">' + esc(d.group.name) + (d.group.place ? ' · ' + esc(d.group.place) : '') + (d.group.city ? ', ' + esc(d.group.city) : '') + '</p>'
    + '<p class="tumeta"><span class="tust ' + (st || '') + '">' + (TOUR_ST[st] || '') + '</span> ' + esc(tourWhen(d)) + '</p>'
    + '<p class="hint" style="margin:4px 0 0">Monster-DYP: jede Partie neue Partner · Sieg 2, Unentschieden 1, Niederlage 0, Freilos 1'
    + (e.settings ? ' · bis ' + (e.settings.gps || 7) + ' Tore' + (e.settings.time ? ' · ' + e.settings.time + ' min' : '') : '')
    + (e.settings ? '. Danach K.-o.: bis ' + (e.settings.ko_gps || 7) + ' Tore' + ((e.settings.ko_stw || 1) > 1 ? ', ' + e.settings.ko_stw + ' Gewinnsätze' : '')
      + ', Finale ' + (e.settings.final_stw || 2) + ' Gewinnsätze' + (e.settings.third ? ', Spiel um Platz 3' : '') : '') + '</p>'
    + '<div class="tubtns"><button class="big" id="tuShare">Anmeldelink teilen</button>' + qrBtn(d.code, 'tour') + '</div>'
    + '<button class="link" id="tuTv">Zuschauer-Ansicht (Fernseher)</button>'
    + (d.staff ? '<button class="link" id="tuEdit">Turnier bearbeiten</button>' : '') + '</div>';

  if(d.ko && st === 'finished') h += tourPodium(d);
  if(d.staff) h += tourStaffCard(d);
  h += tourMeCard(d);

  if(['prelim','ko'].includes(st) || playing.length){
    const free = (d.tables || []).filter(t=>t.active && !playing.some(s=>s.table_id === t.id));
    h += '<div class="card"><h2>Läuft</h2>' + (playing.length ? playing.map(s=>'<div class="tuslot' + (s.t1.concat(s.t2).includes(meId) ? ' me' : '') + '" data-tuwatch="' + s.match + '">'
        + '<div class="tutbl"><b>' + esc(s.table || 'Tisch') + '</b><small>' + esc(tourSlotLabel(d, s)) + ' · ' + tourClock(s) + '</small></div>'
        + '<div class="tuteams"><span>' + tourNames(s, 1, meId) + '</span>' + tourScore(s) + '<span>' + tourNames(s, 2, meId) + '</span></div>'
        + (d.staff ? '<div class="tuacts"><button class="link" data-tures="' + s.match + '">Ergebnis</button><button class="link" data-tumove="' + s.id + '">Tisch …</button></div>' : '')
        + '</div>').join('') : '<p class="hint" style="margin:0">Gerade keine Partie.</p>')
      + (free.length ? '<p class="hint" style="margin-bottom:0">Frei: ' + free.map(t=>esc(t.name)).join(', ') + '</p>' : '')
      + (playing.length ? '<p class="hint" style="margin-bottom:0">Tisch antippen: Torverlauf live.</p>' : '') + '</div>';
  }
  if(queued.length || (d.byes || []).length){
    h += '<div class="card"><h2>Als Nächstes</h2>' + queued.map((s, i)=>'<div class="tuq' + (s.t1.concat(s.t2).includes(meId) ? ' me' : '') + '"><b class="tupos">' + (i + 1) + '</b>'
        + '<span>' + tourNames(s, 1, meId) + ' <i>gegen</i> ' + tourNames(s, 2, meId) + '</span><small>' + (s.phase === 'ko' ? esc(tourSlotLabel(d, s)) : 'R' + s.round) + '</small></div>').join('')
      + ((d.byes || []).length ? '<p class="hint" style="margin-bottom:0">Freilos in Runde ' + d.byes[0].round + ': ' + d.byes.map(b=>b.id === meId ? '<b>' + esc(b.nick) + '</b>' : esc(b.nick)).join(', ') + '</p>' : '') + '</div>';
  }
  if(d.ko) h += tourKoCard(d, false);
  if((d.standings || []).length && ['prelim','ko','finished'].includes(st)) h += tourTable(d, false);
  h += tourDoneCard(d);
  h += tourPlayersCard(d);
  h += tourDatesCard(d);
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
  if(st === 'prelim') h += '<button class="big primary" id="tuKo" style="margin-top:8px"' + (act < 4 ? ' disabled' : '') + '>Auf K.-o. umschalten …</button>'
    + '<p class="hint">Du siehst zuerst einen Vorschlag für Teams und Setzliste und kannst ihn ändern.</p>'
    + '<button class="big" id="tuFinish">Turnier ohne K.-o. beenden</button><p class="hint">Dann wird die Vorrunden-Tabelle zur Endplatzierung.</p>';
  if(st === 'ko'){
    const left = d.ko && (d.ko.games || []).some(g=>g.winner == null && g.t1 && g.t2);
    h += '<button class="big' + (left ? '' : ' primary') + '" id="tuFinish">' + (left ? 'Turnier vorzeitig beenden' : 'Siegerehrung: Turnier beenden') + '</button>'
      + '<p class="hint">' + (left ? 'Es sind noch K.-o.-Partien offen.' : 'Alle Partien sind gespielt.') + ' Die Endplatzierung ergibt sich aus dem K.-o., danach aus der Vorrunde.</p>';
  }
  if(st === 'signup') h += '<button class="link" id="tuMoveE" data-e="' + e.id + '">Termin verschieben</button>';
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
  if(my === 'done'){
    const inKo = d.ko && (d.ko.teams || []).some(t=>t.p.includes(meId));
    return h + '<p class="lead">' + (inKo ? 'Für dich ist der K.-o. vorbei. Danke fürs Mitspielen!' : 'Du bist nicht im K.-o. dabei. Schau gern zu.') + '</p><p class="hint">Freie Spiele sind wieder möglich.</p></div>';
  }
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
      + (st === 'ko' ? '<p class="hint">Bleib in der Nähe: Sobald ein Tisch frei ist, geht es los.</p>' : '<button class="big" id="tuAway">Kurz weg</button><p class="hint">Setzt deine Partie ans Ende der Schlange.</p>');
  } else if((d.byes || []).some(b=>b.id === meId)) h += '<p class="lead">Freilos in Runde ' + d.byes[0].round + ' – zählt 1 Punkt. Bleib in der Nähe.</p>';
  else h += '<p class="lead">' + (st === 'open' ? 'Eingecheckt. Gleich geht es los.' : st === 'ko' ? 'Du bist weiter! Warte auf deine nächste K.-o.-Partie.' : 'Warte auf die nächste Runde.') + '</p>';
  const r = (d.standings || []).findIndex(x=>x.id === meId);
  if(r >= 0 && st === 'prelim') h += '<p class="hint">Platz ' + (r + 1) + ' · ' + d.standings[r].pts + ' Punkte</p>';
  return h + (st === 'ko' ? '' : '<button class="link" id="tuGo">Ich gehe</button>') + '</div>';
}

function tourTable(d, tv){
  const meId = d.me && d.me.id, rows = tv ? d.standings.slice(0, 14) : d.standings;
  return '<div class="card tutable"><h2>' + (d.ko ? 'Vorrunde' : 'Tabelle') + '</h2><div class="turow tuhd"><b>#</b><span>Spieler</span><b>Pkt</b><b>Sp</b><b class="tuw">S-U-N</b><b>TD</b></div>'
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
      + '<div class="tuteams"><span>' + tourNames(s, 1) + '</span>' + tourScore(s) + '<span>' + tourNames(s, 2) + '</span></div></div>').join('') || '<p class="hint">–</p>') + '</div>';
  if(d.ko) h += tourKoCard(d, true);
  else h += '<div class="card"><h2>Als Nächstes</h2>' + (queued.slice(0, 10).map((s, i)=>'<div class="tuq"><b class="tupos">' + (i + 1) + '</b><span>' + tourNames(s, 1) + ' <i>gegen</i> ' + tourNames(s, 2) + '</span></div>').join('') || '<p class="hint">–</p>')
    + ((d.byes || []).length ? '<p class="hint">Freilos: ' + d.byes.map(b=>esc(b.nick)).join(', ') + '</p>' : '')
    + (e.checkin && d.staff ? '<div class="tvci" id="tvCi"></div>' : '') + '</div>';
  if(d.ko && e.state === 'finished') h += tourPodium(d);
  else h += (d.standings || []).length ? tourTable(d, true) : '<div class="card"><h2>Tabelle</h2><p class="hint">Noch keine Partie.</p></div>';
  h += '</div>';
  el.innerHTML = h;
  $('#tuTvOff').onclick = ()=>{ TU.tv = false; renderTour() };
  if(e.checkin && d.staff) tourQrSvg(tourUrl(e.checkin, true)).then(svg=>{ const c = $('#tvCi'); if(c && svg) c.innerHTML = svg + '<b>Einchecken: ' + esc(e.checkin) + '</b>' });
}

async function tourQrSvg(url){
  try{ const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({cellSize:8, margin:4, scalable:true}) }
  catch(e){ return null }
}

function tourBack(){ clearTimeout(TU.timer); TU.tv = false; TU.match = null; TU.ko = null; go(TU.from || 'play') }

/* ---------- K.-o.: Turnierbaum, Siegerehrung ---------- */
function tourKoTeam(d, no){ return (d.ko.teams || []).find(t=>t.no === no) }
function tourKoTeamName(d, no, meId){
  const t = tourKoTeam(d, no); if(!t) return '';
  return t.n.map((x, i)=>t.p[i] === meId ? '<b class="tme">' + esc(x) + '</b>' : esc(x)).join(' + ');
}
function tourKoCard(d, tv){
  const ko = d.ko, meId = d.me && d.me.id, rr = ko.rounds || 0, gs = ko.games || [];
  const order = [];
  for(let r = rr; r >= 1; r--){
    order.push(gs.filter(g=>g.kind === 'main' && g.rnd === r).sort((a, b)=>a.pos - b.pos));
    if(r === rr){ const t3 = gs.filter(g=>g.kind === 'third'); if(t3.length) order.push(t3) }
  }
  const side = (g, no, i)=>{
    if(!no) return '<div class="tukot open"><span>' + (g.rnd === 1 && g.kind === 'main' ? 'Freilos' : 'offen') + '</span></div>';
    const won = tourSetsWon(g.sets), multi = (g.stw || 1) > 1;
    const cur = (g.sets || []).find(x=>x[2] == null) || (g.sets || []).slice(-1)[0];
    const sc = !g.sets ? '' : multi ? won[i] : (cur ? cur[i] : '');
    const mine = (tourKoTeam(d, no) || {p:[]}).p.includes(meId);
    return '<div class="tukot' + (g.winner === no ? ' win' : g.winner ? ' lost' : '') + (mine ? ' me' : '') + '"><small>' + no + '</small><span>' + tourKoTeamName(d, no, meId) + '</span><b>' + sc + '</b></div>';
  };
  const st = g=>{
    if(g.winner != null && !(g.t1 && g.t2)) return 'weiter durch Freilos';
    if(g.state === 'playing') return (g.table ? esc(g.table) + ' · ' : '') + 'läuft';
    if(g.state === 'done') return 'beendet' + ((g.stw || 1) > 1 && g.sets ? ' · ' + g.sets.map(x=>x[0] + ':' + x[1]).join(' · ') : '');
    if(g.state === 'queued') return 'wartet auf einen Tisch';
    return '';
  };
  let h = '<div class="card tuko"><h2>K.-o.</h2>';
  for(const grp of order){
    if(!grp.length) continue;
    // In Runde 1 reine Freilos-Paarungen ausblenden – sie stehen schon in Runde 2
    const show = grp.filter(g=>!(g.kind === 'main' && g.rnd === 1 && !(g.t1 && g.t2)));
    if(!show.length) continue;
    h += '<p class="tugrp">' + esc(tourKoName(rr, grp[0].rnd, grp[0].kind)) + '</p>';
    h += show.map(g=>'<div class="tukog' + (g.state === 'playing' ? ' live' : '') + '"' + (g.match && !tv ? ' data-tuwatch="' + g.match + '"' : '') + '>'
      + side(g, g.t1, 0) + side(g, g.t2, 1)
      + '<div class="tukost"><small>' + st(g) + '</small>' + (d.staff && !tv && g.match && ['playing', 'done'].includes(g.state) ? '<button class="link" data-tures="' + g.match + '">' + (g.state === 'done' ? 'Ergebnis ändern' : 'Ergebnis') + '</button>' : '') + '</div></div>').join('');
  }
  const byes = gs.filter(g=>g.kind === 'main' && g.rnd === 1 && !(g.t1 && g.t2) && (g.t1 || g.t2)).map(g=>g.t1 || g.t2);
  if(byes.length && !tv) h += '<p class="hint">Freilos in der ersten Runde: Team ' + byes.join(', ') + '.</p>';
  if(!tv) h += '<p class="hint" style="margin-bottom:0">Zahl = Setzplatz. Antippen: Torverlauf.' + (d.staff ? ' Ein Ergebnis lässt sich ändern, solange die Folgepartie noch nicht begonnen hat.' : '') + '</p>';
  return h + '</div>';
}
function tourPodium(d){
  const ko = d.ko, rr = ko.rounds || 0, gs = ko.games || [], meId = d.me && d.me.id;
  const fin = gs.find(g=>g.kind === 'main' && g.rnd === rr), t3 = gs.find(g=>g.kind === 'third');
  if(!fin || fin.winner == null) return '';
  const second = fin.winner === fin.t1 ? fin.t2 : fin.t1;
  let third = [];
  if(t3 && t3.winner != null) third = [t3.winner];
  else if(!t3) third = gs.filter(g=>g.kind === 'main' && g.rnd === rr - 1 && g.winner != null && g.t1 && g.t2).map(g=>g.winner === g.t1 ? g.t2 : g.t1);
  const step = (cls, place, nos)=>'<div class="tupod ' + cls + '"><b>' + place + '</b>' + nos.map(n=>'<span>' + tourKoTeamName(d, n, meId) + '</span>').join('') + '</div>';
  return '<div class="card tupodium"><h2>Siegerehrung</h2><div class="tupods">' + step('p2', '2', [second]) + step('p1', '1', [fin.winner]) + (third.length ? step('p3', '3', third) : '') + '</div>'
    + (meId && (d.players || []).some(p=>p.id === meId && p.rank) ? '<p class="hint center">Du bist auf Platz ' + d.players.find(p=>p.id === meId).rank + '.</p>' : '') + '</div>';
}

/* ---------- K.-o. starten: Vorschlag, Setzliste, tauschen ---------- */
function tourKoOpen(d){
  const se = d.edition.settings || {};
  TU.ko = {size:0, weight:100, mode:'balance', third:!!se.third, pv:null, teams:null, out:null, sel:null, err:null};
  renderTour(); window.scrollTo(0, 0); tourKoLoad(d);
}
async function tourKoLoad(d){
  const k = TU.ko; if(!k) return; k.pv = null; k.teams = null; k.err = null; renderTour();
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('tour_ko_preview', {p_tour:d.id, p_size:k.size || null, p_weight:k.weight, p_mode:k.mode});
    if(error) throw error;
    if(TU.ko !== k) return;
    k.pv = data; k.teams = data.teams.map(t=>t.slice()); k.out = (data.out || []).slice(); k.sel = null;
  }catch(e){ if(TU.ko === k) k.err = errText(e, 'Vorschlag nicht möglich') }
  if(curScreen() === 'tour' && TU.ko === k) renderTour();
}
function renderTourKo(el, d){
  const k = TU.ko, act = (d.players || []).filter(p=>p.status === 'active').length;
  const nick = id=>{ const p = (k.pv && k.pv.players || []).find(x=>x.id === id) || (d.players || []).find(x=>x.id === id); return p ? p.nick : '?' };
  let h = '<button class="link" id="tkBack" style="padding-left:0">‹ Zurück zum Turnier</button><h1 class="tetitle">K.-o. vorbereiten</h1>';
  h += '<div class="card"><label class="telbl" style="margin-top:0">Wer kommt in den K.-o.?</label><div class="chips sc tewrap" id="tkSize"></div>'
    + '<p class="hint">' + act + ' eingecheckt.' + (act % 2 ? ' Bei ungerader Zahl bleibt der Letzte draußen.' : '') + '</p>'
    + '<label class="telbl">Stärke für die Setzliste</label><div id="tkW"></div>'
    + '<p class="hint">Mischt die Plätze aus Vorrunde und Elo (Doppel). Wer weniger als 5 Doppel gewertet hat, zählt nur mit der Vorrunde.</p>'
    + '<label class="telbl">Teams</label><div class="chips sc" id="tkMode"></div>'
    + '<p class="hint">' + (k.mode === 'strong' ? 'Die Besten spielen zusammen (1+2, 3+4 …). Starke Teams oben, schwache unten.' : 'Ausgeglichene Teams: der Beste mit dem Schwächsten (1+N, 2+N−1 …).') + '</p>'
    + '<label class="telbl">Spiel um Platz 3</label><div class="chips sc" id="tkThird"></div></div>';
  if(k.err) h += '<div class="card"><p class="lead" style="margin:0">' + esc(k.err) + '</p></div>';
  else if(!k.teams) h += '<div class="card"><p class="hint" style="margin:0">Vorschlag wird berechnet …</p></div>';
  else {
    const n = k.teams.length; let p = 1; while(p < n) p *= 2;
    const isSel = (a, b, c)=>k.sel && k.sel[0] === a && k.sel[1] === b && k.sel[2] === c;
    h += '<div class="card"><h2>Setzliste (' + n + ' Teams)</h2>'
      + '<p class="hint" style="margin-top:0">Tippe zwei Spieler an, um sie zu tauschen – auch mit jemandem, der draußen ist. ▲ setzt ein Team einen Platz höher.</p>'
      + k.teams.map((t, i)=>'<div class="tukoseed"><b>' + (i + 1) + '</b>'
        + t.map((id, j)=>'<button class="tuchip' + (isSel('t', i, j) ? ' sel' : '') + '" data-ks="t,' + i + ',' + j + '">' + esc(nick(id)) + '</button>').join('<i>+</i>')
        + (i ? '<button class="link" data-kup="' + i + '" aria-label="Team höher setzen">▲</button>' : '<span></span>') + '</div>').join('')
      + (k.out.length ? '<p class="tugrp">Nicht dabei</p>' + k.out.map((id, j)=>'<button class="tuchip' + (isSel('o', j) ? ' sel' : '') + '" data-ks="o,' + j + '">' + esc(nick(id)) + '</button>').join('') : '')
      + '<p class="hint">' + (p - n ? (p - n) + ' Freilos' + (p - n > 1 ? 'e' : '') + ' für die Bestgesetzten. ' : '') + 'Paarungen nach Setzplatz: 1 gegen ' + p + ', 2 gegen ' + (p - 1) + ' … – die Besten treffen erst spät aufeinander.</p></div>'
      + '<button class="big primary" id="tkStart">K.-o. starten</button>'
      + '<p class="hint center">Wartende Vorrundenpartien fallen weg. Laufende müssen vorher fertig sein (oder noch ohne Tor).</p>';
  }
  el.innerHTML = h;
  $('#tkBack').onclick = ()=>{ TU.ko = null; renderTour() };
  const sizes = [{v:0, t:'Alle'}].concat([8, 16, 32].filter(x=>x < act).map(x=>({v:x, t:'Top ' + x})));
  chips($('#tkSize'), sizes, v=>k.size === v, v=>{ k.size = v }, ()=>tourKoLoad(d));
  slider($('#tkW'), {min:0, max:100, step:25, value:k.weight, fmt:n=>n === 100 ? 'nur Vorrunde' : n === 0 ? 'nur Elo' : n + ' % Vorrunde, ' + (100 - n) + ' % Elo', onInput:v=>{ k.weight = v }, after:()=>tourKoLoad(d)});
  chips($('#tkMode'), [{v:'balance', t:'Ausgleich'}, {v:'strong', t:'Stark mit stark'}], v=>k.mode === v, v=>{ k.mode = v }, ()=>tourKoLoad(d));
  chips($('#tkThird'), [{v:true, t:'Ja'}, {v:false, t:'Nein'}], v=>k.third === v, v=>{ k.third = v }, ()=>renderTour());
  const get = r=>r[0] === 't' ? k.teams[r[1]][r[2]] : k.out[r[1]];
  const put = (r, v)=>{ if(r[0] === 't') k.teams[r[1]][r[2]] = v; else k.out[r[1]] = v };
  el.querySelectorAll('[data-ks]').forEach(b=>b.onclick = ()=>{
    const r = b.dataset.ks.split(',').map((x, i)=>i ? +x : x);
    if(!k.sel){ k.sel = r; return renderTour() }
    const a = k.sel; k.sel = null;
    if(a.join() !== r.join() && !(a[0] === 'o' && r[0] === 'o')){ const x = get(a); put(a, get(r)); put(r, x) }
    renderTour();
  });
  el.querySelectorAll('[data-kup]').forEach(b=>b.onclick = ()=>{ const i = +b.dataset.kup; const t = k.teams[i]; k.teams[i] = k.teams[i - 1]; k.teams[i - 1] = t; k.sel = null; renderTour() });
  const sb = $('#tkStart'); if(sb) sb.onclick = async ()=>{
    if(!await ask(k.teams.length + ' Teams spielen im K.-o. Wer nicht dabei ist, ist frei für andere Spiele.', {title:'K.-o. starten?', ok:'Starten'})) return;
    const r = await tourRpc('tour_ko_start', {p_tour:d.id, p_teams:k.teams, p_third:k.third});
    if(r){ TU.ko = null; toast('K.-o. läuft' + (r.data && r.data.byes ? ' · ' + r.data.byes + ' Freilos' + (r.data.byes > 1 ? 'e' : '') : '')); window.scrollTo(0, 0) }
  };
}

/* ---------- Gespielt (Leitung kann korrigieren) ---------- */
function tourDoneCard(d){
  const done = (d.slots || []).filter(s=>s.state === 'done'), meId = d.me && d.me.id;
  if(!done.length) return '';
  return '<details class="card tudone"><summary><h2>Gespielt (' + done.length + ')</h2></summary>'
    + done.map(s=>'<div class="tuslot" data-tuwatch="' + s.match + '"><div class="tutbl"><b>' + esc(s.table || 'Tisch') + '</b><small>' + esc(tourSlotLabel(d, s)) + (s.w === 0 ? ' · unentschieden' : '') + '</small></div>'
      + '<div class="tuteams"><span>' + tourNames(s, 1, meId) + '</span>' + ((s.stw || 1) > 1 ? '<b class="tusc">' + tourSetsWon(s.sets).join(' : ') + '<small>' + (s.sets || []).map(x=>x[0] + ':' + x[1]).join(' · ') + '</small></b>' : '<b class="tusc">' + (s.s1 || 0) + ' : ' + (s.s2 || 0) + '</b>') + '<span>' + tourNames(s, 2, meId) + '</span></div>'
      + (d.staff ? '<div class="tuacts"><button class="link" data-tures="' + s.match + '">Ergebnis ändern</button></div>' : '') + '</div>').join('')
    + '<p class="hint" style="margin-bottom:0">Antippen: Torverlauf.' + (d.staff ? ' Korrekturen rechnen Tabelle und Elo neu.' : '') + '</p></details>';
}

/* ---------- Termine ---------- */
function tourDatesCard(d){
  const up = d.upcoming || [], loggedIn = pLoggedIn() && d.me;
  if(!up.length && !d.staff) return '';
  let h = '<div class="card"><h2>Weitere Termine</h2>';
  h += up.length ? up.map(x=>'<div class="tudate' + (x.state === 'cancelled' ? ' off' : '') + '"><div><b>' + esc(tourDate(x.starts_at)) + '</b><small>'
      + (x.state === 'cancelled' ? 'abgesagt' : (x.count || 0) + ' angemeldet' + (x.mine === 'registered' ? ' · <b>du bist dabei</b>' : x.mine === 'waitlist' ? ' · du stehst auf der Warteliste' : '')) + '</small></div>'
      + (loggedIn && x.state === 'signup' ? (x.mine ? '<button class="link" data-tuunreg="' + x.id + '">Abmelden</button>' : '<button class="link" data-tureg="' + x.id + '">Anmelden</button>') : '')
      + (d.staff ? '<button class="link" data-tueg="' + x.id + '" aria-label="Termin bearbeiten">…</button>' : '') + '</div>').join('')
    : '<p class="hint">' + (d.ended ? 'Die Serie ist beendet.' : d.paused_until ? 'Die Serie ist pausiert.' : 'Keine weiteren Termine geplant.') + '</p>';
  if(d.staff){
    h += '<div class="tubtns"><button class="big" id="tuAddE">＋ Zusatztermin</button></div>';
    if(d.schedule && d.schedule.kind !== 'once' || d.paused_until || d.ended)
      h += (d.paused_until || d.ended ? '<button class="link" id="tuResume">Serie fortsetzen</button>' : '<button class="link" id="tuPause">Serie pausieren</button>')
        + (!d.ended ? '<button class="link" id="tuEndS">Serie beenden</button>' : '');
  }
  return h + '</div>';
}
function tourDtInputs(iso){
  const t = iso ? new Date(iso) : new Date(Date.now() + 7 * 864e5);
  return '<div class="tedt"><label class="telbl">Datum<input type="date" class="dinput" id="tdD" value="' + t.toLocaleDateString('sv-SE') + '"></label>'
    + '<label class="telbl">Uhrzeit<input type="time" class="dinput" id="tdT" value="' + (iso ? t.toTimeString().slice(0, 5) : '20:00') + '"></label></div>';
}
const tourDtRead = o=>{ const d = o.querySelector('#tdD').value, t = o.querySelector('#tdT').value; return d && t ? new Date(d + 'T' + t).toISOString() : null };
async function tourEditionAct(d, eid){
  const x = (d.upcoming || []).find(y=>y.id === eid) || (d.edition && d.edition.id === eid ? d.edition : null); if(!x) return;
  if(x.state === 'cancelled'){
    if(await ask(tourDate(x.starts_at) + ' wieder ansetzen?', {title:'Termin wieder ansetzen', ok:'Wieder ansetzen'})) tourRpc('tour_edition', {p_edition:eid, p_action:'restore'}, 'Termin steht wieder');
    return;
  }
  const v = await dlg('<h3 class="dtitle">' + esc(tourDate(x.starts_at, true)) + '</h3><p class="dmsg">Verschieben:</p>' + tourDtInputs(x.starts_at),
    [{t:'Verschieben', v:o=>({move:tourDtRead(o)}), cls:'primary', primary:true}, {t:'Termin absagen', v:'cancel', cls:'dangerbtn'}, {t:'Abbrechen', v:null, cancel:true}]);
  if(!v) return;
  if(v === 'cancel'){ if(await ask('Wer angemeldet ist, sieht den Termin als abgesagt.', {title:'Termin absagen?', ok:'Absagen', danger:true})) tourRpc('tour_edition', {p_edition:eid, p_action:'cancel'}, 'Termin abgesagt'); return }
  if(!v.move) return toast('Datum und Uhrzeit fehlen');
  tourRpc('tour_edition', {p_edition:eid, p_action:'move', p_starts_at:v.move}, 'Termin verschoben');
}
async function tourEditionAdd(d){
  const v = await dlg('<h3 class="dtitle">Zusatztermin</h3>' + tourDtInputs(null), [{t:'Hinzufügen', v:o=>tourDtRead(o) || '', cls:'primary', primary:true}, {t:'Abbrechen', v:null, cancel:true}]);
  if(v === null) return; if(!v) return toast('Datum und Uhrzeit fehlen');
  tourRpc('tour_edition_add', {p_tour:d.id, p_starts_at:v}, 'Termin hinzugefügt');
}
async function tourSeries(d, act){
  if(act === 'pause'){
    const v = await dlg('<h3 class="dtitle">Serie pausieren</h3><p class="dmsg">Geplante Termine in der Pause fallen weg (mit Anmeldungen: abgesagt).</p>'
      + '<label class="telbl">Bis (leer = bis auf Weiteres)<input type="date" class="dinput" id="tdU"></label>',
      [{t:'Pausieren', v:o=>({u:o.querySelector('#tdU').value}), cls:'primary', primary:true}, {t:'Abbrechen', v:null, cancel:true}]);
    if(!v) return;
    return tourRpc('tour_series', {p_tour:d.id, p_action:'pause', p_until:v.u ? new Date(v.u + 'T00:00').toISOString() : null}, 'Serie pausiert');
  }
  if(act === 'end'){
    if(!await ask('Es werden keine neuen Termine mehr geplant. Geplante Termine werden abgesagt. Fortsetzen geht später wieder.', {title:'Serie beenden?', ok:'Beenden', danger:true})) return;
    return tourRpc('tour_series', {p_tour:d.id, p_action:'end'}, 'Serie beendet');
  }
  tourRpc('tour_series', {p_tour:d.id, p_action:'resume'}, 'Serie läuft wieder');
}

/* ---------- Eine Partie live ansehen: Torverlauf je Satz mit Dominanzlinie ---------- */
async function tourMatchLoad(){
  const id = TU.match; if(!id) return;
  try{
    const sb = await sbInit();
    const {data, error} = await sb.rpc('tour_match_view', {p_match:id, p_code:TU.d && TU.d.code || null});
    if(error) throw error;
    if(TU.match === id){ TU.mv = data; TU.mvErr = null }
  }catch(e){ if(TU.match === id) TU.mvErr = errText(e, 'Partie konnte nicht geladen werden') }
  if(curScreen() === 'tour' && TU.match === id) renderTour();
  tourPoll();
}
function renderTourMatch(el, d){
  const m = TU.mv;
  let h = '<button class="link" id="tuMBack" style="padding-left:0">‹ Zurück zum Turnier</button>';
  if(!m || m.id !== TU.match){ el.innerHTML = h + '<div class="card"><p class="hint" style="margin:0">' + esc(TU.mvErr || 'Wird geladen …') + '</p></div>'; $('#tuMBack').onclick = tourMatchBack; return }
  const set = (m.sets || []).find(x=>x.winner_team == null) || (m.sets || []).slice(-1)[0] || {score1:0, score2:0};
  const nm = t=>(m.players || []).filter(p=>p.team === t).map(p=>esc(p.nickname)).join(' + ');
  const sl = (d.slots || []).find(x=>x.match === m.id);
  h += '<div class="card tumatch"><div class="tutbl"><b>' + esc(m.table || 'Tisch') + '</b><small>' + (m.state === 'running' ? 'läuft' + (sl ? ' · ' + tourClock(sl) : '') : 'beendet') + '</small></div>'
    + '<div class="tuteams big"><span>' + nm(1) + '</span><b class="tusc">' + (set.score1 || 0) + ' : ' + (set.score2 || 0) + '</b><span>' + nm(2) + '</span></div></div>';
  // Spielkarte aus der Spielansicht wiederverwenden (pGoalsCard/pSetChart lesen das globale L)
  let chart = '';
  if(typeof pGoalsCard === 'function'){
    const keep = typeof L !== 'undefined' ? L : null;
    try{ L = {id:m.id, state:m.state, players:m.players || [], goals:m.goals || [], detail:m.detail, mode:m.mode, resultOnly:false}; chart = pGoalsCard() }
    catch(e){ chart = '' } finally{ L = keep }
  }
  h += chart || '<div class="card"><h2>Torverlauf</h2><p class="hint" style="margin:0">Noch keine Tore.</p></div>';
  if(m.state === 'running') h += '<p class="hint center">Aktualisiert sich alle 3 Sekunden.</p>';
  el.innerHTML = h;
  $('#tuMBack').onclick = tourMatchBack;
  el.querySelectorAll('.tlgoals').forEach(x=>{ x.open = true });
}
function tourMatchBack(){ TU.match = null; TU.mv = null; renderTour(); tourLoad() }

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
  on('tuKo', ()=>tourKoOpen(d));
  on('tuFinish', async ()=>{
    const ko = d.edition.state === 'ko';
    if(!await ask(ko ? 'Die Endplatzierung ergibt sich aus dem K.-o., danach aus der Vorrunde. Offene Partien fallen weg.' : 'Die Vorrunden-Tabelle wird zur Endplatzierung. Wartende Partien fallen weg.', {title:'Turnier beenden?', ok:'Beenden'})) return;
    tourRpc('tour_finish', {p_tour:d.id, p_cancel:false}, 'Turnier beendet');
  });
  on('tuCancel', async ()=>{
    if(!await ask('Alle Anmeldungen für diesen Termin verfallen.' + (d.weekly ? ' Die anderen Termine bleiben.' : ''), {title:'Termin absagen?', ok:'Absagen', danger:true})) return;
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
  el.querySelectorAll('[data-tures]').forEach(b=>b.onclick = e=>{ e.stopPropagation(); tourResult(d, b.dataset.tures) });
  el.querySelectorAll('[data-tuwatch]').forEach(b=>b.onclick = e=>{ if(e.target.closest('[data-tures],[data-tumove]')) return; TU.match = b.dataset.tuwatch; TU.mv = null; renderTour(); tourMatchLoad(); window.scrollTo(0, 0) });
  el.querySelectorAll('[data-tueg]').forEach(b=>b.onclick = ()=>tourEditionAct(d, b.dataset.tueg));
  el.querySelectorAll('[data-tureg]').forEach(b=>b.onclick = ()=>tourRpc('tour_register', {p_code:d.code, p_edition:b.dataset.tureg}, 'Angemeldet'));
  el.querySelectorAll('[data-tuunreg]').forEach(b=>b.onclick = ()=>tourRpc('tour_leave', {p_tour:d.id, p_edition:b.dataset.tuunreg}, 'Abgemeldet'));
  on('tuMoveE', e=>tourEditionAct(d, e.currentTarget.dataset.e));
  on('tuAddE', ()=>tourEditionAdd(d));
  on('tuPause', ()=>tourSeries(d, 'pause'));
  on('tuResume', ()=>tourSeries(d, 'resume'));
  on('tuEndS', ()=>tourSeries(d, 'end'));
  el.querySelectorAll('[data-tumove]').forEach(b=>b.onclick = e=>{ e.stopPropagation(); tourMove(d, b.dataset.tumove) });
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
  if((s.stw || 1) > 1) return tourResultSets(d, s);
  const v = await dlg('<h3 class="dtitle">Ergebnis ' + esc(s.table || '') + '</h3>'
    + '<div class="tures"><label>' + esc(s.n[0]) + ' + ' + esc(s.n[1]) + '<input type="number" class="dinput" id="tuS1" min="0" max="50" value="' + (s.s1 || 0) + '"></label>'
    + '<label>' + esc(s.n[2]) + ' + ' + esc(s.n[3]) + '<input type="number" class="dinput" id="tuS2" min="0" max="50" value="' + (s.s2 || 0) + '"></label></div>'
    + '<p class="dmsg">Das Spiel endet mit diesem Stand' + (s.phase === 'ko' ? ' (im K.-o. kein Unentschieden)' : d.edition.settings && d.edition.settings.draw ? ' (Gleichstand = Unentschieden)' : '') + '.</p>',
    [{t:'Eintragen', v:o=>[+o.querySelector('#tuS1').value, +o.querySelector('#tuS2').value], cls:'primary', primary:true}, {t:'Abbrechen', v:null, cancel:true}]);
  if(!v) return;
  tourRpc('tour_result', {p_match:matchId, p_s1:v[0], p_s2:v[1], p_sets:null}, 'Ergebnis eingetragen');
}
// Mehrere Gewinnsätze (K.-o.): Satz für Satz, leere Sätze zählen nicht
async function tourResultSets(d, s){
  const n = s.stw, max = 2 * n - 1, have = s.sets || [];
  const row = i=>'<div class="tures tuset"><b>' + (i + 1) + '.</b><input type="number" class="dinput" data-r1="' + i + '" min="0" max="50" value="' + (have[i] ? have[i][0] : '') + '">'
    + '<span>:</span><input type="number" class="dinput" data-r2="' + i + '" min="0" max="50" value="' + (have[i] ? have[i][1] : '') + '"></div>';
  const v = await dlg('<h3 class="dtitle">Ergebnis ' + esc(s.table || '') + '</h3><p class="dmsg">' + esc(s.n[0]) + ' + ' + esc(s.n[1]) + ' <i>gegen</i> ' + esc(s.n[2]) + ' + ' + esc(s.n[3]) + '</p>'
    + '<p class="dmsg">' + n + ' Gewinnsätze. Leere Sätze werden nicht gespielt.</p>' + Array.from({length:max}, (_, i)=>row(i)).join(''),
    [{t:'Eintragen', v:o=>{ const r = []; for(let i = 0; i < max; i++){ const a = o.querySelector('[data-r1="' + i + '"]').value, b = o.querySelector('[data-r2="' + i + '"]').value; if(a !== '' && b !== '') r.push([+a, +b]) } return r }, cls:'primary', primary:true},
     {t:'Abbrechen', v:null, cancel:true}]);
  if(!v) return; if(!v.length) return toast('Trag mindestens einen Satz ein');
  tourRpc('tour_result', {p_match:s.match, p_s1:null, p_s2:null, p_sets:v}, 'Ergebnis eingetragen');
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
  if(d.edition.state === 'ko') return toast('Im K.-o. stehen die Teams fest');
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
  return '<button class="pickrow" data-tour="' + t.id + '">' + esc(t.name) + '<small>' + [TOUR_ST[t.state] || '', when, t.ended ? 'beendet' : t.paused ? 'pausiert' : '',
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
  return {name:'', kind:'once', nth:0, dates:[], now:false, date:t.toLocaleDateString('sv-SE'), time:'20:00', group:gid || ((PL.groups || [])[0] || {}).id || null,
          tables:null, gps:7, time_min:0, draw:true, pub:false, max:60, ko_gps:7, ko_stw:1, final_stw:2, third:false};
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
  const sc = d.schedule || {kind:'once'};
  TE.f = {name:d.name, kind:sc.kind || 'once', nth:sc.nth || 0, now:false,
          dates:(sc.dates || []).map(x=>({date:String(x).slice(0, 10), time:String(x).slice(11, 16)})),
          date:sc.start && sc.kind !== 'once' ? sc.start : t ? t.toLocaleDateString('sv-SE') : '', time:sc.time || (t ? t.toTimeString().slice(0, 5) : '20:00'), group:d.group.id,
          tables:(d.tables || []).filter(x=>x.active).map(x=>x.id), gps:s.gps || 7, time_min:s.time || 0, draw:s.draw !== false, pub:!!d.public, max:s.max || 60,
          ko_gps:s.ko_gps || 7, ko_stw:s.ko_stw || 1, final_stw:s.final_stw || 2, third:!!s.third};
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
  if(TE.tables[gid] && TE.f && TE.f.group === gid && TE.f.tables === null) TE.f.tables = TE.tables[gid].map(t=>t.id);
  return TE.tables[gid];
}
const TE_STEPS = ['Name und Termin', 'Ort und Tische', 'Vorrunde', 'K.-o.-Runde', 'Sichtbarkeit', 'Übersicht'];
function renderTourEdit(){
  const el = $('#tourEditBody'), f = TE.f; if(!el || !f) return;
  const all = TE.mode === 'all', st = TE.step;
  const sec = n=>all || st === n;
  let h = '<button class="link" id="teBack" style="padding-left:0">‹ ' + (TE.id ? 'Zurück zum Turnier' : 'Abbrechen') + '</button>';
  h += '<h1 class="tetitle">' + (TE.id ? 'Turnier bearbeiten' : 'Turnier anlegen') + '</h1>';
  if(!all) h += '<div class="testeps">' + TE_STEPS.map((t, i)=>'<span class="' + (i + 1 === st ? 'on' : i + 1 < st ? 'done' : '') + '">' + (i + 1) + '</span>').join('') + '</div><p class="hint">' + TE_STEPS[st - 1] + '</p>';
  if(sec(1)){
    const dis = TE.id && TE.state !== 'signup' && f.kind === 'once' ? ' disabled' : '';
    const dw = f.date ? TOUR_DOW[new Date(f.date + 'T12:00').getDay()] : '';
    const nthAuto = f.date ? Math.floor((new Date(f.date + 'T12:00').getDate() - 1) / 7) + 1 : 1;
    h += '<div class="card"><h2>Name und Termin</h2><label class="telbl">Name</label><input class="dinput" id="teName" maxlength="40" placeholder="z. B. Dienstags-DYP" value="' + esc(f.name) + '">'
      + '<label class="telbl">Wie oft?</label><div class="chips sc tewrap" id="teKind"></div>';
    if(f.kind === 'dates'){
      h += '<div id="teDates">' + (f.dates.length ? f.dates.map((x, i)=>'<div class="tedt terow"><input type="date" class="dinput" data-tdd="' + i + '" value="' + esc(x.date) + '"><input type="time" class="dinput" data-tdt="' + i + '" value="' + esc(x.time || '20:00') + '"><button class="link" data-tdx="' + i + '" aria-label="Termin entfernen">✕</button></div>').join('') : '<p class="hint">Noch kein Termin.</p>')
        + '</div><button class="big" id="teDateAdd">＋ Termin</button><p class="hint">Unregelmäßig: jeden Termin einzeln eintragen. Später kannst du weitere hinzufügen.</p>';
    } else {
      h += '<div class="tedt"><label class="telbl">' + (f.kind === 'once' ? 'Datum' : 'Erster Termin') + '<input type="date" class="dinput" id="teDate" value="' + esc(f.date) + '"' + dis + '></label>'
        + '<label class="telbl">Uhrzeit<input type="time" class="dinput" id="teTime" value="' + esc(f.time) + '"' + dis + '></label></div>';
      if(f.kind === 'monthly') h += '<label class="telbl">Welcher ' + esc(dw) + ' im Monat?</label><div class="chips sc" id="teNth"></div>';
      if(f.kind !== 'once') h += '<p class="hint">' + esc(tourRhythm({kind:f.kind, dow:f.date ? new Date(f.date + 'T12:00').getDay() : null, nth:f.nth || nthAuto, time:f.time})) + '. Die App plant die nächsten 4 Termine; einzelne kannst du absagen oder verschieben, die Serie pausieren.</p>';
      else if(!TE.id) h += '<button class="link" id="teNow">Jetzt starten – spontanes Turnier heute</button>';
    }
    h += '</div>';
  }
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
  if(sec(4)) h += '<div class="card"><h2>K.-o.-Runde</h2><p class="hint" style="margin-top:0">Nach der Vorrunde schaltest du auf K.-o. um und wählst dann, wer weiterkommt und wie die Teams gebildet werden. Hier legst du die Spielregeln fest.</p>'
    + '<label class="telbl">Tore je Satz</label><div id="teKoGps"></div>'
    + '<label class="telbl">Gewinnsätze je Partie</label><div class="chips sc" id="teKoStw"></div>'
    + '<label class="telbl">Gewinnsätze im Finale</label><div class="chips sc" id="teFinStw"></div>'
    + '<label class="telbl">Spiel um Platz 3</label><div class="chips sc" id="teThird"></div>'
    + '<p class="hint">Unentschieden gibt es im K.-o. nicht: Bei Gleichstand nach Ablauf der Zeit entscheidet das nächste Tor. Das Zeitlimit gilt nur für Partien mit einem Satz.</p></div>';
  if(sec(5)) h += '<div class="card"><h2>Sichtbarkeit</h2><div class="chips sc" id="tePub"></div><p class="hint">'
    + (f.pub ? 'Erscheint in Entdecken › Turniere. Jeder kann zuschauen und sich anmelden.' : 'Nur über den Anmeldelink und für Mitglieder der Gruppe.') + '</p>'
    + '<label class="telbl">Höchstens Teilnehmer</label><div id="teMax"></div></div>';
  if(!all && st === 6){
    const g = (PL.groups || []).find(x=>x.id === f.group);
    h += '<div class="card"><h2>Übersicht</h2><div class="tesum">'
      + '<p><b>' + esc(f.name || '–') + '</b></p><p>' + (f.kind === 'dates' ? f.dates.length + ' Termine' : (f.kind !== 'once' ? esc(tourRhythm(tourSchedOf(f))) + ' · ab ' : '') + esc(f.date) + ' · ' + esc(f.time) + ' Uhr') + '</p>'
      + '<p>' + esc(g ? g.name : '') + ' · ' + ((f.tables || []).length) + ' Tisch' + ((f.tables || []).length === 1 ? '' : 'e') + '</p>'
      + '<p>Vorrunde: bis ' + f.gps + ' Tore' + (f.time_min ? ' · ' + f.time_min + ' min' : '') + (f.draw ? ' · Unentschieden möglich' : '') + '</p>'
      + '<p>K.-o.: bis ' + f.ko_gps + ' Tore · ' + f.ko_stw + ' Gewinnsatz' + (f.ko_stw > 1 ? 'e' : '') + ' · Finale ' + f.final_stw + (f.third ? ' · Spiel um Platz 3' : '') + '</p>'
      + '<p>' + (f.pub ? 'Öffentlich' : 'Nicht öffentlich') + ' · max. ' + f.max + ' Teilnehmer</p></div></div>';
  }
  if(all) h += '<button class="big primary" id="teSave">' + (TE.id ? 'Speichern' : 'Turnier anlegen') + '</button>' + (TE.id ? '<button class="big dangerbtn" id="teDel" style="margin-top:8px">Turnier löschen</button>' : '');
  else h += '<div class="two"><button class="big" id="tePrev">' + (st === 1 ? 'Abbrechen' : 'Zurück') + '</button><button class="big primary" id="teNext">' + (st === 6 ? 'Turnier anlegen' : 'Weiter') + '</button></div>'
    + (st >= 2 && st < 6 ? '<button class="link" id="teQuick">Mit Standards anlegen</button>' : '');
  el.innerHTML = h;
  const read = ()=>{ const n = $('#teName'); if(n) f.name = n.value; const dd = $('#teDate'); if(dd) f.date = dd.value; const tt = $('#teTime'); if(tt) f.time = tt.value;
    el.querySelectorAll('[data-tdd]').forEach(x=>{ f.dates[+x.dataset.tdd].date = x.value }); el.querySelectorAll('[data-tdt]').forEach(x=>{ f.dates[+x.dataset.tdt].time = x.value }) };
  const re = ()=>{ read(); renderTourEdit() };
  const back = ()=>{ if(TE.id) return tourOpen(TE.id); go(TE.from === 'tour' ? 'play' : (TE.from || 'groups')) };
  $('#teBack').onclick = back;
  if($('#teKind')) chips($('#teKind'), [{v:'once', t:'Einmalig'}, {v:'weekly', t:'Jede Woche'}, {v:'biweekly', t:'Alle 2 Wochen'}, {v:'monthly', t:'Monatlich'}, {v:'dates', t:'Eigene Termine'}],
    v=>f.kind === v, v=>{ read(); f.kind = v; if(v === 'dates' && !f.dates.length) f.dates = [{date:f.date, time:f.time}] }, renderTourEdit);
  if($('#teNth')){ const auto = f.date ? Math.floor((new Date(f.date + 'T12:00').getDate() - 1) / 7) + 1 : 1;
    chips($('#teNth'), [1, 2, 3, 4, -1].map(n=>({v:n, t:TOUR_NTH[n]})), v=>(f.nth || auto) === v, v=>{ read(); f.nth = v }, renderTourEdit) }
  el.querySelectorAll('[data-tdx]').forEach(b=>b.onclick = ()=>{ read(); f.dates.splice(+b.dataset.tdx, 1); renderTourEdit() });
  const da = $('#teDateAdd'); if(da) da.onclick = ()=>{ read(); const last = f.dates[f.dates.length - 1];
    const nd = last && last.date ? new Date(Date.parse(last.date + 'T12:00') + 7 * 864e5).toLocaleDateString('sv-SE') : f.date;
    f.dates.push({date:nd, time:(last && last.time) || f.time}); renderTourEdit() };
  const nw = $('#teNow'); if(nw) nw.onclick = ()=>{ read(); if(btrim(f.name).length < 3) return toast('Gib zuerst einen Namen ein');
    const n = new Date(); f.now = true; f.date = n.toLocaleDateString('sv-SE'); f.time = n.toTimeString().slice(0, 5);
    if(TE.mode === 'all') return save(); TE.step = 2; renderTourEdit(); toast('Termin: jetzt. Wähle noch die Tische.') };
  if($('#teGroup')) chips($('#teGroup'), (PL.groups || []).map(g=>({v:g.id, t:g.name})), v=>f.group === v, v=>{ read(); if(f.group !== v){ f.group = v; f.tables = null } }, renderTourEdit);
  el.querySelectorAll('[data-tet]').forEach(c=>c.onchange = ()=>{ read(); f.tables = [...el.querySelectorAll('[data-tet]:checked')].map(x=>x.dataset.tet) });
  if($('#teGps')) slider($('#teGps'), {min:3, max:15, step:1, value:f.gps, fmt:n=>n + ' Tore', onInput:v=>{ f.gps = v }, after:re});
  if($('#teTimeL')) chips($('#teTimeL'), [0, 4, 5, 6, 8, 10].map(n=>({v:n, t:n ? String(n) : 'Aus'})), v=>f.time_min === v, v=>{ read(); f.time_min = v }, renderTourEdit);
  if($('#teDraw')) chips($('#teDraw'), [{v:true, t:'Erlaubt'}, {v:false, t:'Nächstes Tor'}], v=>f.draw === v, v=>{ read(); f.draw = v }, renderTourEdit);
  if($('#teKoGps')) slider($('#teKoGps'), {min:3, max:15, step:1, value:f.ko_gps, fmt:n=>n + ' Tore', onInput:v=>{ f.ko_gps = v }, after:re});
  if($('#teKoStw')) chips($('#teKoStw'), [1, 2, 3].map(n=>({v:n, t:String(n)})), v=>f.ko_stw === v, v=>{ read(); f.ko_stw = v; if(f.final_stw < v) f.final_stw = v }, renderTourEdit);
  if($('#teFinStw')) chips($('#teFinStw'), [1, 2, 3].map(n=>({v:n, t:String(n)})), v=>f.final_stw === v, v=>{ read(); f.final_stw = v }, renderTourEdit);
  if($('#teThird')) chips($('#teThird'), [{v:false, t:'Nein'}, {v:true, t:'Ja'}], v=>f.third === v, v=>{ read(); f.third = v }, renderTourEdit);
  if($('#tePub')) chips($('#tePub'), [{v:false, t:'Nicht öffentlich'}, {v:true, t:'Öffentlich'}], v=>f.pub === v, v=>{ read(); f.pub = v }, renderTourEdit);
  if($('#teMax')) slider($('#teMax'), {min:8, max:60, step:4, value:f.max, fmt:n=>n + ' Spieler', onInput:v=>{ f.max = v }, after:re});
  const ok1 = ()=>{ read(); if(btrim(f.name).length < 3){ toast('Der Name braucht mindestens 3 Zeichen'); return false }
    if(f.kind === 'dates'){ f.dates = f.dates.filter(x=>x.date); if(!f.dates.length){ toast('Trag mindestens einen Termin ein'); return false } return true }
    if(!f.date || !f.time){ toast('Datum und Uhrzeit fehlen'); return false } return true };
  const ok2 = ()=>{ if(!f.group){ toast('Wähle eine Gruppe'); return false } return true };
  const save = async ()=>{
    read(); if(!ok1() || !ok2()) return;
    if(f.tables === null) f.tables = (TE.tables[f.group] || []).map(t=>t.id);
    const sc = tourSchedOf(f), first = f.kind === 'dates' ? f.dates.map(x=>x.date + 'T' + (x.time || '20:00')).sort()[0] : f.date + 'T' + f.time;
    const starts = f.now ? new Date().toISOString() : new Date(first).toISOString();
    const settings = {gps:f.gps, time:f.time_min || null, draw:f.draw, max:f.max, ko_gps:f.ko_gps, ko_stw:f.ko_stw, final_stw:f.final_stw, third:f.third};
    const args = {p_name:btrim(f.name), p_settings:settings, p_tables:f.tables || [], p_public:f.pub, p_schedule:sc, p_starts_at:starts};
    try{
      const {sb} = await pSb();
      const r = TE.id ? await sb.rpc('tour_update', Object.assign({p_tour:TE.id}, args)) : await sb.rpc('tour_create', Object.assign({p_group:f.group}, args));
      if(r.error) throw r.error;
      let opened = false;
      if(!TE.id && f.now){ const o = await sb.rpc('tour_open', {p_tour:r.data.id}); opened = !o.error; if(o.error) toast(errText(o.error, 'Angelegt, aber noch nicht geöffnet')) }
      if(!f.now || opened) toast(TE.id ? 'Gespeichert' : opened ? 'Turnier ist offen – zeig den Check-in-Code' : 'Turnier angelegt');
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
  const nx = $('#teNext'); if(nx) nx.onclick = ()=>{ if(st === 1 && !ok1()) return; if(st === 2 && !ok2()) return; if(st === 6) return save(); TE.step++; renderTourEdit(); window.scrollTo(0, 0) };
  const qk = $('#teQuick'); if(qk) qk.onclick = ()=>{ if(ok2()) save() };
}
function btrim(s){ return String(s || '').trim() }
function tourSchedOf(f){
  if(f.kind === 'dates') return {kind:'dates', dates:f.dates.filter(x=>x.date).map(x=>x.date + 'T' + (x.time || '20:00')).sort()};
  if(f.kind === 'once' || f.now) return {kind:'once'};
  const dt = new Date(f.date + 'T12:00'), o = {kind:f.kind, dow:dt.getDay(), time:f.time, start:f.date};
  if(f.kind === 'monthly') o.nth = f.nth || Math.floor((dt.getDate() - 1) / 7) + 1;
  return o;
}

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
