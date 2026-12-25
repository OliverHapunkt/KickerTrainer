'use strict';
/* KickerTrainer · Spielen-Hälfte: Spiele gegen andere
 *
 * Warum diese Hälfte anders funktioniert als das Üben:
 * Trainingsdaten gehören dir allein und liegen zuerst lokal. Spieldaten gehören
 * mehreren Personen gemeinsam – sie brauchen ein Konto, einen Server und andere
 * Regeln für Sichtbarkeit und Löschen. Deshalb ist hier der Server maßgeblich,
 * nicht der Browser.
 *
 * Stand (Schritt 3a): Spiele mit eigenen Gästen erfassen. Mitspieler mit eigenem
 * Konto (Beitritt per Code) und die Bestätigung kommen in den nächsten Schritten.
 *
 * Zählen und Netz: Jeder Tipp wirkt sofort auf dem Bildschirm und wird parallel
 * zum Server geschickt. Antwortet der Server, gilt SEIN Stand. Ist kein Netz da,
 * wandert der Tipp in eine Warteschlange und die Kopfzeile sagt das offen.
 */

const LS_PLAY = 'kt2_play';
const PL0 = () => ({uid:null, me:null, guests:[], cfg:window.__ktClassic ? {mode:'double',detail:'full',gps:5,stw:2,invite:false,cat:'ranked',winBy:1,scope:'decider',cap:null,draw:false}   // alte Tests
                            : {mode:'single',detail:'full',gps:5,stw:1,invite:false,cat:'casual',winBy:2,scope:'decider',cap:8,draw:false},   // v3.47: Standard für neue Nutzer
                    presets:[],
                    lineup:[null,null,null,null], queue:[]});
let PL = Object.assign(PL0(), load(LS_PLAY, {}));
if(!Array.isArray(PL.lineup) || PL.lineup.length !== 4) PL.lineup=[null,null,null,null];
if(!Array.isArray(PL.queue)) PL.queue=[];
if(!Array.isArray(PL.guests)) PL.guests=[];
if(PL.cfg.cat !== 'casual') PL.cfg.cat = 'ranked';
PL.cfg = Object.assign({winBy:1, scope:'decider', cap:null, draw:false}, PL.cfg);
if(!Array.isArray(PL.presets)) PL.presets = [];
let pRulesOpen = false;   // Regel-Bereich beim Anlegen aufgeklappt?
function savePL(){ save(LS_PLAY, PL) }

let P = null;        // laufendes Spiel: {id,mode,detail,gps,stw,players,st}
let pBusy = false;
let pMeLoaded = false;   // wurde schon einmal nachgefragt, ob es ein Profil gibt?
let L = null;            // offene Lobby bzw. Spiel, in dem ich nicht der Host bin
let PDET = {id:null, back:'play'};   // Spieldetail (nur lesen) aus Liste/Bilanz: welches Spiel, wohin zurück
let lobTimer = 0;

/* ---------- Zugang zum Konto ---------- */
// Die Spielen-Hälfte braucht ein Konto. Ohne Anmeldung gibt es hier nichts zu tun.
async function pSb(){
  const sb = await sbInit();
  const {data, error} = await sb.auth.getSession();
  if(error) throw error;
  if(!data.session) throw new Error('Nicht angemeldet');
  return {sb, uid:data.session.user.id};
}
function pLoggedIn(){ return !!(CL && CL.user) }

/* Mein Spielerprofil laden; legt nichts an. */
async function pLoadMe(){
  const {sb, uid} = await pSb();
  // Konto gewechselt? Dann gehört der gemerkte Stand nicht mehr hierher.
  if(PL.uid && PL.uid !== uid){ PL = Object.assign(PL0(), {uid}); savePL() }
  const {data, error} = await sb.from('players').select('id,nickname,ranking_opt_in,profile_vis')
    .eq('user_id', uid).maybeSingle();
  if(error) throw error;
  PL.uid = uid; PL.me = data || null;
  if(PL.me){ PL.lineup[0] = PL.me.id; tmLoadNames() }
  savePL();
  return PL.me;
}
async function pLoadGuests(){
  if(!PL.me) return PL.guests;
  const {sb} = await pSb();
  // Nur eigene Gäste: Sichtbar sind auch die Gäste anderer Hosts aus gemeinsamen
  // Spielen – die gehören nicht in meine Auswahl (und create_match würde sie ablehnen).
  const {data, error} = await sb.from('players').select('id,nickname')
    .eq('kind','guest').eq('owner_id', PL.me.id).is('deleted_at', null).order('nickname');
  if(error) throw error;
  PL.guests = data || []; savePL();
  return PL.guests;
}

const NICK_HINT = 'Dein Nickname ist für Mitspieler sichtbar – nimm nicht deinen vollen Namen. '
  + '3 bis 20 Zeichen, und er muss noch frei sein.';

/* Mehr › Profil: Nickname und Rangliste, wenn angemeldet */
var PROF = {busy:false, loaded:false, err:''};
function renderProf(){
  const el = $('#prof'); if(!el) return;
  if(!pLoggedIn()){ PROF.loaded = false; el.classList.add('hidden'); return }
  el.classList.remove('hidden');
  const me = PL.me;
  if(!me && !PROF.loaded){
    el.innerHTML = '<h2>Spieler-Profil</h2><p class="hint" style="margin:0">' + esc(PROF.err || 'Lade …') + '</p>';
    if(!PROF.busy){
      PROF.busy = true;
      pLoadMe().then(()=>{ PROF.err = '' }).catch(e=>{ PROF.err = errText(e) })
        .finally(()=>{ PROF.busy = false; PROF.loaded = true; renderProf(); applySetView() });
    }
    return;
  }
  el.innerHTML = '<h2>Spieler-Profil</h2>'
    + '<div class="kv"><span>Nickname</span><b>' + (me ? esc(me.nickname) : '–') + '</b></div>'
    + '<button class="big" id="profNick">' + (me ? 'Nickname ändern' : 'Nickname wählen') + '</button>'
    + (me ? '<div class="kv"><span>In der Rangliste</span><b>' + (me.ranking_opt_in ? 'ja' : 'nein') + '</b></div>'
      + '<button class="big" id="profRank">' + (me.ranking_opt_in ? 'Aus der Rangliste nehmen' : 'In der Rangliste erscheinen') + '</button>'
      + '<p class="hint">Mitspieler sehen deinen Nickname. In der Rangliste sieht jeder Nutzer Nickname, Wertung und Bilanz – nur mit deiner Zustimmung, jederzeit widerrufbar.</p>'
      + '<div class="kv"><span>Dein Profil sehen</span><b>' + (me.profile_vis === 'private' ? 'nur du' : 'Mitspieler &amp; Gruppen') + '</b></div>'
      + '<button class="big" id="profVis">' + (me.profile_vis === 'private' ? 'Profil für Mitspieler freigeben' : 'Profil verbergen') + '</button>'
      + '<p class="hint">Wer mit dir gespielt hat oder in deiner Gruppe oder Lobby ist, kann dein Profil öffnen: Wertung, Elo-Verlauf und Torverteilung Sturm/Abwehr. Keine einzelnen Spiele, keine E-Mail, keine Trainingsdaten.</p>' : '');
  $('#profNick').onclick = async ()=>{ if(await pSetNickname()){ renderProf(); applySetView() } };
  if(me) $('#profRank').onclick = async ()=>{ await bzToggleOptIn(); renderProf() };
  if(me) $('#profVis').onclick = async ()=>{
    const next = me.profile_vis === 'private' ? 'mates' : 'private';
    try{
      const {sb} = await pSb();
      const {error} = await sb.from('players').update({profile_vis:next}).eq('id', me.id);
      if(error) throw error;
      PL.me.profile_vis = next; savePL(); renderProf();
    }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
  };
}

async function pSetNickname(){
  const cur = PL.me ? PL.me.nickname : '';
  const v = await askText(PL.me ? 'Nickname ändern' : 'Nickname wählen',
    {value:cur, placeholder:'z. B. Olli', hint:NICK_HINT, max:20, ok:'Speichern'});
  if(v === null) return false;
  const nick = v.trim();
  if(nick.length < 3){ toast('Mindestens 3 Zeichen'); return false }
  try{
    const {sb, uid} = await pSb();
    let r;
    if(PL.me) r = await sb.from('players').update({nickname:nick}).eq('id', PL.me.id).select().single();
    else r = await sb.from('players').insert({user_id:uid, nickname:nick, kind:'account'}).select().single();
    if(r.error) throw r.error;
    PL.me = {id:r.data.id, nickname:r.data.nickname, ranking_opt_in:r.data.ranking_opt_in, profile_vis:r.data.profile_vis};
    PL.lineup[0] = PL.me.id; savePL();
    toast('Nickname gespeichert');
    return true;
  }catch(e){
    toast(/duplicate|unique/i.test(String(e.message||e)) ? 'Der Nickname ist schon vergeben' : errText(e,'Nicht gespeichert'));
    return false;
  }
}

async function pAddGuest(){
  const v = await askText('Neuer Gast', {placeholder:'Vorname oder Kürzel', max:20, ok:'Anlegen',
    hint:'Gäste spielen ohne eigenes Konto mit. Nimm Vorname oder Kürzel – der Name ist für deine Mitspieler sichtbar. '
      + 'Er muss nur unter deinen eigenen Gästen eindeutig sein.'});
  if(v === null) return null;
  const nick = v.trim();
  if(nick.length < 2){ toast('Mindestens 2 Zeichen'); return null }
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.from('players')
      .insert({owner_id:PL.me.id, nickname:nick, kind:'guest'}).select('id,nickname').single();
    if(error) throw error;
    PL.guests.push(data); PL.guests.sort((a,b)=>a.nickname.localeCompare(b.nickname,'de')); savePL();
    return data;
  }catch(e){
    toast(/duplicate|unique/i.test(String(e.message||e))
      ? 'Du hast schon einen Gast „' + nick + '“ – unterscheide ihn, z. B. „' + nick + ' M.“' : errText(e,'Nicht angelegt'));
    return null;
  }
}

/* ---------- Aufstellung ---------- */
function pAll(){
  const gg = PL.cfg.group && PL.groupGuests ? PL.groupGuests : [];
  return (PL.me ? [PL.me] : []).concat(PL.guests, gg);
}
function pGroupId(){ return PL.cfg.group && (PL.groups||[]).some(g=>g.id===PL.cfg.group) ? PL.cfg.group : null }
function pName(id){ const p = pAll().find(x=>x.id===id); return p ? p.nickname : '–' }
function pSlots(){ return PL.cfg.mode === 'single' ? [0,2] : [0,1,2,3] }
function pSlotLabel(i){
  const team = i < 2 ? 1 : 2;
  if(PL.cfg.mode === 'single') return 'Team ' + team;
  return 'Team ' + team + ' · ' + (i % 2 === 0 ? 'Sturm' : 'Abwehr');
}
function pLineupReady(){
  const ids = pSlots().map(i=>PL.lineup[i]);
  return ids.every(Boolean) && new Set(ids).size === ids.length && ids.includes(PL.me && PL.me.id);
}

async function pPick(slot){
  const taken = pSlots().filter(i=>i!==slot).map(i=>PL.lineup[i]);
  const list = pAll().filter(p=>!taken.includes(p.id));
  const rows = list.length
    ? list.map(p=>'<button class="pickrow" data-pid="'+p.id+'">'+esc(p.nickname)
        + (p.id === (PL.me&&PL.me.id) ? '<small>du</small>' : '<small>Gast</small>') + '</button>').join('')
    : '<p class="dmsg">Noch niemand frei. Leg einen Gast an.</p>';
  let chosen = null;
  const v = await dlg('<h3 class="dtitle">' + pSlotLabel(slot) + '</h3><div class="picklist">' + rows + '</div>',
    [{t:'Neuer Gast', v:'new', cls:'primary'}, {t:'Abbrechen', v:null, cancel:true}],
    o => o.addEventListener('click', e=>{
      const b = e.target.closest('[data-pid]'); if(!b) return;
      chosen = b.dataset.pid; o.querySelector('.dbtns [data-i="1"]').click();
    }));
  if(chosen){ PL.lineup[slot] = chosen; savePL(); renderPlayHome(); return }
  if(v === 'new'){ const g = await pAddGuest(); if(g){ PL.lineup[slot] = g.id; savePL() } renderPlayHome() }
}

/* ---------- Spiel-Bildschirm ---------- */
function renderPlay(id){
  if(id === 'play') return renderPlayHome();
  if(id === 'groups') return renderGroups();
}

function pStepHint(){
  return '<p class="hint">Spiele mit Gästen erfassen, Mitspieler per Code einladen, Ergebnisse anfechten lassen. '
    + 'Mit Gruppen teilst du Gäste und eine eigene Rangliste.</p>';
}

/* „Tisch Keller“, aber nicht „Tisch Tisch 1“ */
function pTableLabel(n){ return /^tisch\b/i.test(n) ? n : 'Tisch ' + n }

/* Kopfzeile der Lobby (v3.57): zählt es, für welche Gruppe, an welchem Tisch. Tisch antippen → Tischbuch. */
function pCtxBar(lob){
  if(!L) return '';
  const g = lob ? lob.group_name : L.group_name;
  return '<div class="ctxbar">'
    + '<span class="cx ' + (L.cat === 'casual' ? 'ca">Locker' : 'rk">Gewertet') + '</span>'
    + (g ? '<span class="cx">👥 ' + esc(g) + '</span>' : '')
    + (lob && lob.table_name ? '<button type="button" class="cx tb" id="lobBook">📍 ' + esc(pTableLabel(lob.table_name)) + ' ›</button>' : '')
    + tipBtn('ctx') + '</div>';
}

/* Konto anlegen auf der Spiel-Seite: Zustimmung, Nickname, Code sichern – dann geht es dort weiter, wo man war (z. B. Tisch-Scan) */
async function pAcNew(){
  if(!await legalGate()) return;
  const nick = await askText('Wie sollen dich die anderen sehen?', {max:20, ok:'Konto anlegen', placeholder:'Dein Nickname',
    hint:'3 bis 20 Zeichen. Nimm nicht deinen vollen echten Namen. Gleich bekommst du einen Code, mit dem du dich später wieder anmeldest.'});
  if(nick === null) return;
  if(await acSignupNick(nick)) go('play');
}
async function pAcHave(){
  if(!await legalGate()) return;
  let n = null, c = null;
  const v = await dlg('<h3 class="dtitle">Anmelden</h3>'
    + (typeof isStandalone === 'function' && !isStandalone()
      ? '<div class="codewarn"><b>Du hast die KickerApp schon auf dem Handy?</b> Dann öffne sie und scanne den QR-Code dort: Spiel › „Spiel beitreten“ › Code scannen. In der App bist du schon angemeldet.</div>'
        + '<p class="dmsg">Oder hier im Browser anmelden:</p>' : '')
    + '<input class="dinput" id="pAcN" placeholder="Nickname" autocomplete="username" autocapitalize="off" maxlength="20">'
    + '<input class="dinput" id="pAcC" placeholder="Code (12 Zeichen)" autocomplete="current-password" autocapitalize="characters" maxlength="16" style="margin-top:8px">',
    [{t:'Anmelden', v:'go', cls:'primary'}, {t:'Abbrechen', v:null, cancel:true}],
    o=>{ n = o.querySelector('#pAcN'); c = o.querySelector('#pAcC') });
  if(v !== 'go') return;
  if(await acLoginNick(n.value, c.value)) go('play');
}

/* ---------- Spiel-Startseite ruhig aufbauen (v3.60.2) ----------
   Vorher: Jeder Aufbau leerte die Karten „Warten auf dich“, „Lobby“, „Letzte Spiele“ und füllte sie nacheinander wieder –
   dazu verschwanden Knöpfe erst nach dem Laden. Das wackelte wie ein Grafikfehler. Jetzt: Die Karten laden gemeinsam in einen
   unsichtbaren Zwischenspeicher und werden in einem Zug eingesetzt; beim ersten Aufbau bleibt die Seite bis dahin (höchstens
   ~1,2 s) durchsichtig; bei jedem weiteren Aufbau stehen die zuletzt gezeigten Karten sofort wieder da. */
const PSL = {ids:['pTodo','pRunning','pRecent'], cache:{}, stage:null, uid:null, shown:false, inLobby:false, next:null, tok:0};
function pSlot(id){ return (PSL.stage && PSL.stage.querySelector('#' + id)) || $('#' + id) }
function pSlotsHideLobbyBtns(){ ['#pLobby', '#pJoinBtn', '#pQuick', '#pHow', '#pOr'].forEach(q=>{ const b = $(q); if(b) b.classList.toggle('hidden', !!PSL.inLobby) }) }
function pSlotsRestore(){
  for(const id of PSL.ids){ const live = $('#' + id), nodes = PSL.cache[id]; if(live && nodes && nodes.length) live.replaceChildren(...nodes) }
  pSlotsHideLobbyBtns();
  const body = $('#playBody'); if(body) body.classList.toggle('pload', !PSL.shown);
}
function pLoadAll(){
  const tok = ++PSL.tok, stage = document.createElement('div');
  stage.innerHTML = PSL.ids.map(i=>'<div id="' + i + '"></div>').join('');
  PSL.stage = stage; PSL.next = null;
  const commit = ()=>{
    if(PSL.stage !== stage) return;            // ein neuerer Aufbau ist schon unterwegs
    PSL.stage = null; PSL.shown = true;
    const body = $('#playBody'); if(body) body.classList.remove('pload');
    if(tok !== PSL.tok || !$('#pLobby') && !$('#pJoinBtn')) return;
    for(const id of PSL.ids){
      const live = $('#' + id), st = stage.querySelector('#' + id); if(!live || !st) continue;
      if(live.innerHTML !== st.innerHTML) live.replaceChildren(...st.childNodes);   // gleiche Karte: nichts anfassen
      PSL.cache[id] = [...live.childNodes];
    }
    if(PSL.next !== null) PSL.inLobby = PSL.next;
    pSlotsHideLobbyBtns();
  };
  const wait = Promise.race([Promise.allSettled([pLoadTodo(), pLoadRunning(), pLoadRecent()]), new Promise(r=>setTimeout(r, 1200))]);
  wait.then(commit);
}
/* Per QR gescannten Beitritts-/Tischcode einlösen, sobald das Profil geladen ist */
function pRedeemPending(){
  if(typeof qrPending !== 'function') return;
  if(qrPending()){ const jc = qrPending(); qrPendingClear(); setTimeout(()=>pJoin(jc), 50) }
  if(qrPending('table')){ const tc = qrPending('table'); qrPendingClear('table'); setTimeout(()=>pTableEnter(tc), 50) }
}

function renderPlayHome(){
  const el = $('#playBody');
  if(!el) return;
  if(!pLoggedIn()){
    // Konto direkt hier anlegen bzw. anmelden – ohne Umweg über Mehr › Profil (v3.53)
    const scanned = typeof qrPending === 'function' && (qrPending('table') || qrPending());
    // v3.87: Wer nicht per QR kommt, kann sofort zählen. Das Konto ist ein Angebot, keine Hürde.
    el.innerHTML = (scanned ? '' : '<div class="card qcard">' + qkButton() + '</div><div id="pOff"></div>')
      + '<div class="card"><h2>Mitspielen</h2>'
      + '<p class="lead">' + (scanned ? 'Fast geschafft: Zum Mitspielen brauchst du ein Konto. ' : 'Mit Konto bekommst du eine Bilanz und spielst mit mehreren Handys zusammen. ')
      + 'Du brauchst nur einen Nickname, keine E-Mail.</p>'
      + '<button class="big' + (scanned ? ' primary' : '') + '" id="pAcNew">Ich bin neu</button>'
      + '<button class="big" id="pAcHave" style="margin-top:8px">Ich habe schon ein Konto</button>'
      + '<button class="link plink2" id="pToAcct">Mit E-Mail anmelden ›</button>'
      + '</div>';
    if($('#pQuick')) $('#pQuick').onclick = qkOpen;
    offRenderCard();
    $('#pToAcct').onclick = ()=>{ AC_BACK = 'play'; go('settings'); setView('profil') };
    $('#pAcNew').onclick = ()=>pAcNew();
    $('#pAcHave').onclick = ()=>pAcHave();
    return;
  }
  // Konto gewechselt? Dann gehört der gemerkte Stand nicht hierher – sonst stünde
  // kurz der Nickname der vorherigen Person auf dem Bildschirm.
  const uid = CL.user && CL.user.id;
  if(uid && PL.uid && PL.uid !== uid){ PL = Object.assign(PL0(), {uid}); savePL(); pMeLoaded = false }
  if(uid && PSL.uid !== uid){ PSL.uid = uid; PSL.cache = {}; PSL.shown = false; PSL.inLobby = false }

  // Erst klären, ob schon ein Profil existiert – sonst blitzt die Nickname-Frage
  // auch bei Leuten auf, die längst einen Nickname haben.
  if(!PL.me && !pMeLoaded){
    el.innerHTML = '<div class="card"><p class="hint" style="margin:0">Wird geladen …</p></div>';
    pLoadMe().catch(()=>{}).then(()=>{ pMeLoaded = true;
      return PL.me ? pLoadGuests().catch(()=>{}) : null; }).then(()=>renderPlayHome());
    return;
  }
  if(!PL.me){
    el.innerHTML = '<div class="card"><h2>Nickname wählen</h2>'
      + '<p class="lead">Unter diesem Namen tauchst du bei deinen Mitspielern auf.</p>'
      + '<p class="hint" style="margin-bottom:12px">' + NICK_HINT + '</p>'
      + '<button class="big primary" id="pNick">Nickname festlegen</button></div>' + pStepHint();
    $('#pNick').onclick = async ()=>{ if(await pSetNickname()) renderPlayHome() };
    return;
  }

  // v3.47: Mit Netz nur „Spiel starten“ (= Lobby) und „Spiel beitreten“. Einstellungen macht der Host in der Lobby,
  // die App merkt sich die zuletzt benutzten. Ohne Netz bleibt das direkte Spiel nur mit Gästen (unten).
  // window.__ktClassic: nur die Browsertests (fake-supabase.js) – sie prüfen das direkte Spiel über das alte Formular
  const offline = navigator.onLine === false;
  if(!offline && !window.__ktClassic){
    // v3.77: zwei gleichwertige Kacheln, keine Erklärtexte, kein „Ergebnis nachtragen“
    el.innerHTML = '<div class="card qcard"><div class="qhead"><h2>Spielen</h2>'
      + '<button class="link" id="pNick2">' + esc(PL.me.nickname) + '</button></div>'
      + qkButton()
      + '<p class="qkor" id="pOr">oder jeder mit eigenem Handy</p>'
      + '<div class="pgo">'
      + '<button class="pgobtn" id="pLobby"><span class="pgoic" aria-hidden="true">＋</span><b>Lobby öffnen</b><small>' + esc(pStartSub()) + '</small></button>'
      + '<button class="pgobtn" id="pJoinBtn"><span class="pgoic" aria-hidden="true">' + QR_ICON + '</span><b>Einem Spiel beitreten</b><small>QR-Code scannen</small></button>'
      + '</div><button type="button" class="link plink2" id="pHow">' + (S.lastTable ? 'Ohne Tisch spielen ›' : 'An einem Tisch spielen ›') + '</button></div><div id="pOff"></div><div id="pTodo"></div><div id="pTour"></div><div id="pRunning"></div><div id="pRecent"></div>';
    $('#pNick2').onclick = async ()=>{ if(await pSetNickname()) renderPlayHome() };
    $('#pLobby').onclick = pStartLobby;
    $('#pQuick').onclick = qkOpen;
    $('#pHow').onclick = ()=>S.lastTable ? pOpenLobbyNew() : pStartTable();
    $('#pJoinBtn').onclick = ()=>pJoin();
    pSlotsRestore();
    if(typeof tourPlayCard === 'function') tourPlayCard($('#pTour'));
    // v3.80: Turnier- oder Check-in-Link von vor der Anmeldung
    if(typeof tourPending === 'function'){ const ci = tourPending('ci'), tp = tourPending('tour');
      if(ci){ setTimeout(()=>tourCheckin(ci.c), 50); return } if(tp){ tourPendingClear('tour'); setTimeout(()=>tourOpen(tp.c), 50); return } }
    // Gescannten Code erst nach dem Laden des Profils einlösen – sonst überschreibt das Nachladen die frisch geöffnete Lobby (v3.53)
    if(pMeLoaded) pRedeemPending();
    offRenderCard(); offUpload();
    if(GR.list === null && !GR.loading && !GR.tried){ GR.loading = true; GR.tried = true; grLoadList().then(()=>{ GR.loading = false }) }
    pLoadAll();
    if(!pMeLoaded){ pMeLoaded = true; const me0 = PL.me.id + '|' + PL.me.nickname;
      pLoadMe().then(()=>pLoadGuests()).then(()=>{
        if(!PL.me || PL.me.id + '|' + PL.me.nickname !== me0) return renderPlayHome();   // nur bei echter Änderung neu aufbauen
        pRedeemPending() }).catch(()=>{}) }
    return;
  }

  const c = PL.cfg; if(offline) c.invite = false;   // ohne Netz: nur Gäste
  const ready = pLineupReady();
  let h = (offline ? '<div class="card"><p class="lead" style="margin:0">📴 <b>Ohne Netz</b> – Spiel nur mit Gästen. Es wird hochgeladen, sobald wieder Verbindung besteht.</p></div>' : '')
    + '<div class="card qcard"><div class="qhead"><h2>Neues Spiel</h2>'
    + '<button class="link" id="pNick2">' + esc(PL.me.nickname) + '</button></div>';
  h += rlPresetBar();
  h += '<div class="sub"><label>Modus ' + tipBtn('pMode') + '</label><div class="chips sc" id="pcMode"></div></div>';
  h += '<div class="sub"><label>Erfassung ' + tipBtn('pDetail') + '</label><div class="chips sc" id="pcDetail"></div>'
     + '<p class="hint" id="pcDetailHint"></p></div>';
  h += '<div class="sub"><label>Satz bis … Tore</label><div id="pcGps"></div></div>';
  h += '<div class="sub"><label>Spiel bis … Gewinnsätze</label><div class="chips sc" id="pcStw"></div>'
     + '<p class="hint" id="pcStwHint"></p></div>';
  const rr = rlFromCfg(c);
  h += '<div class="sub"><label>Regeln ' + tipBtn('rlRules') + '</label>'
     + '<button class="rltog" id="pRulesTog"><span>' + esc(rlText(rr, c.gps, c.stw)) + '</span><i>' + (pRulesOpen ? '▴' : '▾') + '</i></button>'
     + (pRulesOpen ? '<div id="pRules" class="rlbox"></div>' : '') + '</div>';
  h += '<div class="sub"><label>Art ' + tipBtn('pCat') + '</label><div class="chips sc" id="pcCat"></div>'
     + '<p class="hint" id="pcCatHint"></p></div>';
  if((PL.groups||[]).length)
    h += '<div class="sub"><label>Gruppe</label><div class="chips sc" id="pcGroup"></div>'
       + '<p class="hint" id="pcGroupHint"></p></div>';
  h += '<div class="sub"><label>Tischmodell</label><button type="button" class="tblline" id="pTbl">Tischmodell: <b>'
     + esc(tblLabel(tblCur().t, tblCur().n)) + '</b> <span aria-hidden="true">›</span></button></div>';
  if(!offline)
    h += '<div class="sub"><label>Mitspieler ' + tipBtn('pJoin') + '</label><div class="chips sc" id="pcInvite"></div>'
       + '<p class="hint" id="pcInviteHint"></p></div>';
  if(!c.invite)
    h += '<div class="sub"><label>Aufstellung ' + tipBtn('pLineup') + '</label><div class="lineup" id="pLineup"></div></div>';
  if(c.invite) h += '<button class="big primary" id="pLobby">Lobby öffnen</button>';
  else {
    h += '<button class="big primary" id="pStart"' + (ready ? '' : ' disabled') + '>Spiel starten</button>';
    if(!ready) h += '<p class="hint" style="margin-bottom:0">Alle Plätze besetzen – du musst selbst dabei sein.</p>';
  }
  h += '</div><div id="pOff"></div><div id="pTodo"></div><div id="pRunning"></div>'
     + '<div class="card"><h2>Mitspielen</h2><p class="lead">Jemand anderes hostet? Dann brauchst du nur seinen sechsstelligen Code.</p>'
     + '<button class="big" id="pJoinBtn">Einem Spiel beitreten</button></div>'
     + '<div id="pRecent"></div>';
  el.innerHTML = h + pStepHint();

  $('#pNick2').onclick = async ()=>{ if(await pSetNickname()) renderPlayHome() };
  offRenderCard(); offUpload();
  rlWirePresets();
  $('#pRulesTog').onclick = ()=>{ pRulesOpen = !pRulesOpen; renderPlayHome() };
  if($('#pRules')) rlFields($('#pRules'), c, ()=>{ savePL(); renderPlayHome() });
  chips($('#pcMode'), [{v:'single',t:'Einzel 1:1'},{v:'double',t:'Doppel 2:2'}], v=>c.mode===v,
    v=>{ c.mode=v; if(v==='single'){PL.lineup[1]=null;PL.lineup[3]=null} savePL() }, renderPlayHome);
  chips($('#pcDetail'), [{v:'simple',t:'Einfach'},{v:'full',t:'Erweitert'}], v=>c.detail===v,
    v=>{ c.detail=v; savePL() }, renderPlayHome);
  slider($('#pcGps'), {min:3, max:15, step:1, value:c.gps, fmt:n=>n+' Tore',
    onInput:v=>{ c.gps=v; if(c.cap && c.cap <= v) c.cap = null; savePL() }, after:renderPlayHome});
  chips($('#pcStw'), [1,2,3].map(n=>({v:n,t:n===1?'Nur ein Satz':n+' Gewinnsätze'})), v=>c.stw===v,
    v=>{ c.stw=v; savePL() }, renderPlayHome);
  $('#pcDetailHint').textContent = c.detail === 'full'
    ? 'Jedes Tor einzeln mit Torschütze' + (c.mode==='double' ? ' und Position' : '') + '. Ein Tipp pro Tor.'
    : 'Nur der Spielstand. Weniger tippen, dafür keine Torschützen-Statistik.';
  $('#pcStwHint').textContent = c.stw === 1 ? 'Ein Satz bis ' + c.gps + ' Tore, dann ist Schluss.'
    : 'Wer zuerst ' + c.stw + ' Sätze hat, gewinnt – also höchstens ' + (c.stw*2-1) + ' Sätze.';

  chips($('#pcCat'), [{v:'ranked',t:'Wertung'},{v:'casual',t:'Locker'}], v=>c.cat===v,
    v=>{ c.cat=v; savePL() }, renderPlayHome);
  $('#pcCatHint').textContent = c.cat === 'casual'
    ? 'Zählt nur für deine Bilanz, nicht für Wertungen.' : 'Zählt für die Wertung und für deine Bilanz.';
  if($('#pcInvite')){
    chips($('#pcInvite'), [{v:false,t:'Nur Gäste'},{v:true,t:'Per Code einladen'}], v=>!!c.invite===v,
      v=>{ c.invite=v; savePL() }, renderPlayHome);
    $('#pcInviteHint').textContent = c.invite
      ? 'Die App zeigt einen Code. Wer ihn eingibt, spielt mit eigenem Konto mit. Freie Plätze kannst du mit Gästen auffüllen.'
      : 'Du trägst alle Mitspieler selbst ein, das Spiel beginnt sofort.';
  }
  if($('#pcGroup')){
    chips($('#pcGroup'), [{v:null,t:'Keine'}].concat(PL.groups.map(g=>({v:g.id,t:g.name}))), v=>pGroupId()===v,
      v=>{ c.group = v; PL.groupGuests = []; savePL(); grLoadGuestsFor(v).then(()=>{ if(curScreen()==='play') renderPlayHome() }) },
      renderPlayHome);
    $('#pcGroupHint').textContent = pGroupId() ? 'Das Spiel erscheint in der Gruppe, ihre Gäste stehen zur Auswahl.' : 'Ohne Gruppe sehen nur die Mitspieler das Spiel.';
  }
  if(GR.list === null && !GR.loading && !GR.tried){ GR.loading = true; GR.tried = true; grLoadList().then(()=>{ GR.loading = false; if(curScreen()==='play') renderPlayHome() }) }
  if(pGroupId() && !PL.groupGuests){ PL.groupGuests = []; grLoadGuestsFor(pGroupId()).then(()=>{ if(curScreen()==='play') renderPlayHome() }) }
  $('#pTbl').onclick = tblChange;
  $('#pJoinBtn').onclick = ()=>pJoin();
  if(typeof qrPending === 'function' && qrPending()){ const jc = qrPending(); qrPendingClear(); setTimeout(()=>pJoin(jc), 50) }
    if(typeof qrPending === 'function' && qrPending('table')){ const tc = qrPending('table'); qrPendingClear('table'); setTimeout(()=>pTableEnter(tc), 50) }
  if(c.invite){ $('#pLobby').onclick = pOpenLobbyNew; pLoadTodo(); pLoadRunning(); pLoadRecent();
    if(!pMeLoaded){ pMeLoaded = true; pLoadMe().then(()=>pLoadGuests()).then(()=>renderPlayHome()).catch(()=>{}) }
    return; }
  $('#pLineup').innerHTML = pSlots().map(i=>{
    const id = PL.lineup[i];
    return '<button class="slot' + (id?' set':'') + '" data-slot="' + i + '">'
      + '<small>' + pSlotLabel(i) + '</small><b>' + (id ? esc(pName(id)) : 'Wählen …') + '</b></button>';
  }).join('');
  $('#pLineup').onclick = e=>{ const b = e.target.closest('[data-slot]'); if(b) pPick(+b.dataset.slot) };
  $('#pStart').onclick = pStart;

  pLoadTodo();
  pLoadRunning();
  pLoadRecent();
  if(!pMeLoaded){ pMeLoaded = true; pLoadMe().then(()=>pLoadGuests()).then(()=>renderPlayHome()).catch(()=>{}) }
}

/* Meine Spiel-IDs – ich kann Host sein oder Mitspieler. */
async function pMyMatchIds(sb){
  const {data} = await sb.from('match_players').select('match_id').eq('player_id', PL.me.id);
  return (data||[]).map(x=>x.match_id);
}

/* Offene Lobby oder laufendes Spiel? Dann zuerst dorthin anbieten. */
async function pLoadRunning(){
  try{
    const {sb} = await pSb();
    // Offene Lobby (auch wenn ich gerade auf der Bank sitze) geht vor
    const ml = await sb.rpc('my_lobby');
    if(!ml.error && ml.data && ml.data.match){
      const mine = ml.data.host === PL.me.id;
      ACT_LOB = {match:ml.data.match}; lobBarShow();
      // Eine Lobby pro Person: solange ich in einer bin, keine zweite öffnen und keiner anderen beitreten (die Knöpfe blendet pLoadAll mit ein)
      PSL.next = true; if(!PSL.stage){ PSL.inLobby = true; pSlotsHideLobbyBtns() }   // ohne Zwischenspeicher (z. B. Klassik-Formular) gleich
      const el = pSlot('pRunning'); if(!el) return;
      el.innerHTML = '<div class="card"><h2>' + (mine ? 'Deine Lobby ist offen' : 'Du bist in einer Lobby') + '</h2>'
        + '<p class="lead">Die Lobby läuft den Abend über. Spieler kommen und gehen.</p>'
        + '<button class="big primary" id="pResume">Zur Lobby</button></div>';
      el.querySelector('#pResume').onclick = ()=>pOpenLobby(ml.data.match);
      return;
    }
    if(!ml.error){ ACT_LOB = null; lobBarShow(); PSL.next = false; if(!PSL.stage){ PSL.inLobby = false; pSlotsHideLobbyBtns() } }
    const ids = await pMyMatchIds(sb);
    const el = pSlot('pRunning'); if(!el) return;
    if(!ids.length){ el.innerHTML=''; return }
    const {data} = await sb.from('matches')
      .select('id,host_id,mode,detail,state,started_at,created_at')
      .in('id', ids).in('state',['running','lobby'])
      .order('created_at',{ascending:false}).limit(1);
    if(!data || !data.length){ el.innerHTML=''; return }
    const m = data[0], lob = m.state === 'lobby', mine = m.host_id === PL.me.id;
    el.innerHTML = '<div class="card"><h2>'
      + (lob ? (mine ? 'Deine Lobby ist offen' : 'Du bist in einer Lobby')
             : (mine ? 'Läuft noch' : 'Ein Spiel mit dir läuft')) + '</h2><p class="lead">'
      + (m.mode==='single'?'Einzel':'Doppel') + ' vom '
      + fmtDate(Date.parse(m.started_at || m.created_at), true)
      + '</p><div class="' + (mine ? 'two' : '') + '"><button class="big primary" id="pResume">'
      + (lob ? 'Zur Lobby' : mine ? 'Fortsetzen' : 'Ansehen') + '</button>'
      + (mine ? '<button class="big" id="pDrop">Verwerfen</button>' : '') + '</div></div>';
    el.querySelector('#pResume').onclick = ()=>pOpenLobby(m.id);
    const d = el.querySelector('#pDrop');
    if(d) d.onclick = async ()=>{
      if(lob){
        if(!await ask('Die Lobby wird geschlossen, der Code gilt nicht mehr.', {title:'Lobby schließen?', ok:'Schließen', danger:true})) return;
        try{ const {sb} = await pSb(); const r = await sb.rpc('request_end', {p_match:m.id, p_kind:'cancel'}); if(r.error) throw r.error }
        catch(e){ toast(errText(e, 'Nicht möglich')) }
        return renderPlayHome();
      }
      // Aufstellung laden, damit pEndRequest sagen kann, wer zustimmen muss
      const ctx = await pLobbyLoad(m.id).catch(()=>null); L = null;
      await pEndRequest(m.id, 'cancel', ctx);
      renderPlayHome();
    };
  }catch(e){ /* offline: dann eben nicht */ }
}

/* Letzte Spiele (v3.83): alle beendeten Spiele der App oder nur meine, seitenweise.
   Namen nur, wenn ich die Person ohnehin sehen darf (sonst „Spieler“/„Gast“); Details nur, wo ich darf (can_open). */
const PRC = {view:null, rows:[], done:true, busy:false};
const PRC_N = 20;
function prcView(){ if(!PRC.view){ try{ PRC.view = localStorage.getItem('kt_recent_v') || 'all' }catch(e){ PRC.view = 'all' } } return PRC.view }
async function pLoadRecent(more){
  if(PRC.busy) return; PRC.busy = true;
  if(typeof bbCheck === 'function') bbCheck().catch(()=>{});   // Admin? (für „Als Admin löschen“)
  try{
    const {sb} = await pSb();
    const el = pSlot('pRecent'); if(!el) return;
    const before = more && PRC.rows.length ? PRC.rows[PRC.rows.length - 1].finished_at : null;
    const {data, error} = await sb.rpc('games_feed', {p_before:before, p_limit:PRC_N, p_mine:prcView() === 'mine'});
    if(error) throw error;
    PRC.rows = more ? PRC.rows.concat(data || []) : (data || []); PRC.done = (data || []).length < PRC_N;
    pRecentRender(el);
  }catch(e){ if(more) toast(errText(e, 'Nicht geladen')) /* sonst offline: Karte bleibt */ }
  finally{ PRC.busy = false }
}
function pRecentRender(el){
  const v = prcView(), rows = PRC.rows;
  let h = '<div class="card prc"><h2>Letzte Spiele</h2><div class="chips sc" id="prcV"></div>';
  if(!rows.length) h += '<p class="hint">' + (v === 'mine' ? 'Du hast noch kein Spiel beendet.' : 'Noch keine beendeten Spiele.') + '</p>';
  h += rows.map(m=>{
    const s = m.sets || [], w1 = s.filter(x=>x[2] === 1).length, w2 = s.filter(x=>x[2] === 2).length;
    const t1 = (m.t1 || []).map(esc).join(' + '), t2 = (m.t2 || []).map(esc).join(' + ');
    return '<div class="mrow' + (m.mine ? ' mine' : '') + (m.can_open ? '' : ' noopen') + '"' + (m.can_open ? ' data-mid="' + m.id + '"' : '') + '><div>'
      + '<b>' + w1 + ' : ' + w2 + '</b><small class="prcteams">' + t1 + ' <i>gegen</i> ' + t2 + '</small>'
      + '<small>' + (m.mode === 'single' ? 'Einzel' : 'Doppel') + ' · ' + s.map(x=>x[0] + ':' + x[1]).join('  ')
      + (m.tbl ? ' · ' + esc(tblLabel(m.tbl, m.tbl_name)) : '') + (m.tour ? ' · Turnier' : m.category === 'casual' ? ' · locker' : '') + '</small>'
      + (m.mine ? pStateBadge(m.state) : '') + '</div>'
      + '<span>' + (m.finished_at ? fmtDate(Date.parse(m.finished_at), true) : '') + '</span></div>';
  }).join('');
  if(!PRC.done) h += '<button class="big" id="prcMore">Ältere Spiele</button>';
  if(v === 'all' && rows.some(m=>!m.can_open)) h += '<p class="hint">Details sehen nur Mitspieler, Gruppe und Lobby. Wer nicht in der Rangliste sichtbar ist, erscheint als „Spieler“.</p>';
  el.innerHTML = h + '</div>';
  chips(el.querySelector('#prcV'), [{v:'all', t:'Alle'}, {v:'mine', t:'Meine'}], x=>v === x, x=>{ PRC.view = x; try{ localStorage.setItem('kt_recent_v', x) }catch(e){} }, ()=>pLoadRecent());
  el.querySelectorAll('[data-mid]').forEach(r=>r.onclick = ()=>pOpenMatch(r.dataset.mid));
  const mb = el.querySelector('#prcMore'); if(mb) mb.onclick = ()=>{ mb.disabled = true; pLoadRecent(true) };
}

/* Tisch am neuen Spiel festhalten. Nicht kritisch: scheitert es, läuft das Spiel trotzdem. */
async function pSetTable(id){
  try{ const {sb} = await pSb(); const t = tblCur();
    await sb.rpc('set_match_table', {p_match:id, p_table:t.t, p_name:t.t === 'other' ? t.n : null});
  }catch(e){}
}
async function pStart(){
  if(pBusy) return; pBusy = true;
  ensureAudio();   // im Tap: entsperrt den Ton auf iOS
  const b = $('#pStart'); if(b) b.disabled = true;
  // Die Nummer entsteht auf dem Gerät. So kann ein Spiel auch ohne Netz beginnen
  // und später unter derselben Nummer hochgeladen werden.
  const id = offNewId();
  const players = pSlots().map(i=>({player_id:PL.lineup[i], team:i<2?1:2,
    position:PL.cfg.mode==='double' ? (i%2===0?'off':'def') : null}));
  try{
    if(!navigator.onLine) throw new Error('offline');
    const {sb} = await pSb();
    const {data, error} = await offTimeout(sb.rpc('create_match', {
      p_mode:PL.cfg.mode, p_detail:PL.cfg.detail,
      p_goals_per_set:PL.cfg.gps, p_sets_to_win:PL.cfg.stw,
      p_group_id:pGroupId(), p_players:players, p_category:PL.cfg.cat, p_rules:rlFromCfg(PL.cfg), p_id:id}), 8000);
    if(error) throw error;
    await pSetTable(data.id);
    await pOpen(data.id);
  }catch(e){
    if(offIsNet(e)) offStart(id, players);
    else toast(errText(e, 'Spiel konnte nicht angelegt werden'));
  }finally{ pBusy = false; if(b) b.disabled = false }
}

/* ---------- Zählen ---------- */
async function pOpen(id){
  ensureAudio();
  try{
    const {sb} = await pSb();
    const [m, mp, st] = await Promise.all([
      sb.from('matches').select('*').eq('id', id).single(),
      sb.from('match_players').select('player_id,team,position,is_host,device').eq('match_id', id),
      sb.rpc('match_state', {p_match:id})]);
    if(m.error) throw m.error; if(mp.error) throw mp.error; if(st.error) throw st.error;
    // Namen der Mitspieler: Gäste stehen evtl. noch nicht im lokalen Puffer
    const ids = mp.data.map(x=>x.player_id);
    // kind wird gebraucht, um zu wissen, wer überhaupt bestätigen kann.
    // user_id wird bewusst NICHT geladen – die geht Mitspieler nichts an.
    const {data:names} = await sb.from('players').select('id,nickname,kind,deleted_at').in('id', ids);
    const nm = {}; (names||[]).forEach(p=>nm[p.id]=p);
    P = {id, mode:m.data.mode, detail:m.data.detail, gps:m.data.goals_per_set, stw:m.data.sets_to_win,
         host:m.data.host_id, countAll:!!m.data.count_all, rev:m.data.rev, finished_at:m.data.finished_at, cat:m.data.category || 'ranked', tbl:m.data.tbl || null, tn:m.data.tbl_name || '',
         rules:rlFromMatch(m.data), flip:!!(P && P.id === id && P.flip), state:m.data.state, lobby:m.data.lobby_id || null,
         req:{kind:m.data.end_req, by:m.data.end_req_by, at:m.data.end_req_at},
         players:mp.data.map(x=>Object.assign({}, x, {
           nickname:(nm[x.player_id]||{}).nickname||'?',
           kind:(nm[x.player_id]||{}).kind, deleted_at:(nm[x.player_id]||{}).deleted_at})),
         st:st.data, own:false};
    clkFrom(id, m.data);
    // Tipps anderer Spiele bleiben stehen: pFlush schickt sie mit (früher gingen sie hier verloren)
    wake(true); renderMatch(); show('match');
    pFlush(); pHostPoll(); pLoadLast();
  }catch(e){ toast(errText(e, 'Spiel konnte nicht geöffnet werden')) }
}

// Sturm immer oben, damit die Kacheln nicht je nach Datenbank-Reihenfolge springen
function pTeam(t){ return P.players.filter(p=>p.team===t)
  .slice().sort((a,b)=>(a.position==='off'?0:1)-(b.position==='off'?0:1)) }
function pSlotOf(p){ return p.position === 'off' ? 'Sturm' : p.position === 'def' ? 'Abwehr' : '' }

function renderMatch(){
  if(!P) return;
  const s = P.st, done = s.match_done;
  const L1 = P.flip ? 2 : 1, R1 = P.flip ? 1 : 2;       // welches Team links/rechts steht
  const sc = t => t === 1 ? s.score1 : s.score2, st = t => t === 1 ? s.sets1 : s.sets2;
  const decider = s.sets1 === P.stw - 1 && s.sets2 === P.stw - 1, rn = rlNow(P.rules, P.gps, P.stw, s);
  $('#mHead').innerHTML = '<button class="mhbtn" id="mFlip" aria-label="Seiten tauschen">⇆ <small>Seiten</small></button>'
    + '<div class="msets">' + (done ? (s.draw || (s.sets||[]).some(x=>x.winner_team===0) ? 'Unentschieden' : 'Spiel beendet')
        : (P.stw > 1 ? '<span>Sätze</span><b>' + st(L1) + ' : ' + st(R1) + '</b><span>Satz ' + s.set_no + (decider ? ' · Entscheidung' : '') + '</span>'
                     : '<span>Satz bis ' + P.gps + '</span>'))
    + (!done && rn.over ? '<span class="mover">' + esc(rn.over) + '</span>' : '')
    + (done || P.off ? '' : clkHtml(P.id, true))
    + '</div><button class="mhbtn" id="mRules" aria-label="Regeln">⚙ <small>' + esc('bis ' + P.gps) + '</small>'
    + (rn.tag && !done ? '<small class="mrtag">' + esc(rn.tag) + '</small>' : '') + '</button>';
  { const ms = $('#mScore'), hs = '<b>' + sc(L1) + '</b><i>:</i><b>' + sc(R1) + '</b>';
    if(ms.dataset.h !== hs){ ms.innerHTML = hs; ms.dataset.h = hs } }   // gleich bleibend nicht neu zeichnen: sonst bricht der Tor-Effekt ab
  goalFx('match', P.id, s.score1, s.score2, s.set_no, t=>t === L1 ? 0 : 1, $('#mScore'));
  { const mm = $('#mMode'), multi = !P.off && !done && P.players.filter(p=>p.kind === 'account').length >= 2;
    mm.classList.toggle('hidden', !multi); mm.innerHTML = multi ? pModeBar(true) : '' }
  $('#mFlip').onclick = ()=>{ P.flip = !P.flip; renderMatch() };
  $('#mRules').onclick = pEditRulesMatch;
  const q = pQueued();
  const rq = pReq(P);
  $('#mSync').textContent = P.quick ? '' : P.off ? 'Offline-Spiel · wird hochgeladen, sobald Netz da ist'
    : rq ? (rq.mine ? 'Abbruch beantragt – wartet auf Zustimmung der Gegenseite' : rq.who + ' möchte das Spiel abbrechen')
    : q === 0 ? ''
    : q === 1 ? '1 Tor noch nicht gespeichert – wird nachgeholt'
    : q + ' Tore noch nicht gespeichert – werden nachgeholt';
  // Normales Speichern dauert Bruchteile einer Sekunde. Der Hinweis kommt erst, wenn es länger hängt (kein Netz).
  if(q && !P.qSince) P.qSince = Date.now(); if(!q) P.qSince = 0;
  const qLong = q && Date.now() - P.qSince >= 2000;
  if(q && !qLong){ clearTimeout(P.qT); P.qT = setTimeout(()=>{ if(P && pQueued() && !$('#match').classList.contains('hidden')) renderMatch() }, 2100) }
  $('#mSync').classList.toggle('hidden', (!qLong && !P.off && !rq) || !!P.quick);

  const lg = pLastGoal();
  const tile = p => '<button class="ptile' + (lg && lg.scorer && lg.scorer === p.player_id ? ' lastg' : '') + '" data-pid="' + p.player_id + '" data-team="' + p.team + '">'
    + '<b>' + gName(p.nickname, p.kind) + '</b>' + (pSlotOf(p) ? '<small>' + pSlotOf(p) + '</small>' : '')
    + (p.device && p.player_id !== P.host ? '<small class="pdev">📱 ' + pDevText(p.device) + '</small>' : '') + '</button>';
  const teamCol = t => {
    if(P.detail === 'simple')
      return '<div class="tcol"><button class="ptile big2' + (lg && lg.team === t ? ' lastg' : '') + '" data-team="' + t + '"><b>' + (pTeam(t).length === 2 && tmName(pTeam(t)[0].player_id, pTeam(t)[1].player_id) ? esc(tmName(pTeam(t)[0].player_id, pTeam(t)[1].player_id)) : 'Team ' + t) + '</b>'
        + '<small>' + pTeam(t).map(p=>esc(p.nickname)).join(' · ') + '</small>'
        + (pTeam(t).some(p=>p.device && p.player_id !== P.host) ? '<small class="pdev">📱 zählt selbst</small>' : '')
        + '</button></div>';
    return '<div class="tcol">' + pTeam(t).map(tile).join('')
      + (P.mode==='double' ? '<button class="swapbtn" data-swap="' + t + '">' + icon('swap') + ' tauschen</button>' : '')
      + '</div>';
  };
  $('#mArea').innerHTML = teamCol(L1) + '<div class="tsep"></div>' + teamCol(R1);
  $('#mArea').classList.toggle('off', done);
  $('#mOwn').classList.toggle('on', !!P.own);
  $('#mOwn').classList.toggle('hidden', P.detail !== 'full' || done);
  $('#mEnd').textContent = done ? 'Auswertung' : 'Ende';
  // Noch nichts gezählt? Dann kann der Host stattdessen das Endergebnis eintragen (v3.49)
  const emp = !done && !P.off && PL.me && P.host === PL.me.id && navigator.onLine !== false && !s.score1 && !s.score2 && !s.sets1 && !s.sets2 && !pQueued();
  const rb = $('#mResult'); if(rb) rb.classList.toggle('hidden', !emp);
}

/* Lokale Vorhersage – dieselben Regeln wie record_goal auf dem Server.
   Sobald der Server antwortet, gilt seine Antwort. */
/* Wer hat zuletzt getroffen? Leicht grün abgesetzt. Offline aus dem lokalen Spiel, sonst vom Server
   (pLoadLast) und sofort aus dem eigenen Tipp. */
function pLastGoal(){
  if(!P) return null;
  if(P.off){ const m = offGet(P.id), g = m && m.goals[m.goals.length-1];
    return g ? {scorer:g.scorer||null, team:g.team} : null }
  return P.lg || null;
}
async function pLoadLast(){
  if(!P || P.off || pQueued()) return;
  const id = P.id;
  try{
    const {sb} = await pSb();
    const {data} = await sb.from('goals').select('team,scorer_id').eq('match_id', id)
      .order('set_no', {ascending:false}).order('seq', {ascending:false}).limit(1);
    if(P && P.id === id && !pQueued()){ P.lg = data && data[0] ? {scorer:data[0].scorer_id, team:data[0].team} : null; renderMatch() }
  }catch(e){}
}
function pPredict(team){ P.st = rlPredict(P.st, P.rules, P.gps, P.stw, team) }

function pGoal(team, scorer, position){
  if(!P || P.st.match_done) return;
  const own = !!P.own; P.own = false;
  const credit = own ? (team===1?2:1) : team;
  beep(own?520:880, .07, .25);
  if(!P.off && CLK.id === P.id && !CLK.since) clkSet(P.id, true);
  if(P.off) return offGoal({team:credit, scorer:scorer||null, position:position||null, own, t:Date.now()});
  const prev = P.st;   // für „Rückgängig“ ohne Netz: Stand vor diesem Tipp
  pPredict(credit); P.lg = {scorer:scorer||null, team:credit};
  PL.queue.push({match:P.id, kind:'goal', team:credit, scorer:scorer||null,
                 position:position||null, own, t:Date.now(), prev});
  savePL(); renderMatch(); pFlush();
}
function pUndo(){
  if(!P) return;
  if(P.off) return offUndo();
  // Noch nicht gesendet: einfach wegnehmen – aber nur einen Tipp DIESES Spiels
  const qi = PL.queue.map(q=>q.match).lastIndexOf(P.id);
  if(qi >= 0){
    const q = PL.queue.splice(qi, 1)[0]; savePL();
    if(q.kind === 'goal' && q.prev) P.st = q.prev;   // sofort richtig, auch ohne Netz
    P.lg = null; pRefresh(); pLoadLast(); return }
  P.lg = null; PL.queue.push({match:P.id, kind:'undo', t:Date.now()}); savePL(); renderMatch(); pFlush();
}

/* ---------- Spielzeit ----------
   Die Uhr liegt am Spiel auf dem Server: played_ms (bisher) + seit run_since (läuft) bzw. run_since = null (Pause).
   Jedes Gerät rechnet daraus dieselbe Zeit. Antippen der Zeit hält an bzw. lässt weiterlaufen. */
const CLK = {id:null, ms:0, since:null, busy:false};
function clkFrom(id, row){
  if(!row || row.played_ms == null) return;
  if(CLK.busy && CLK.id === id) return;   // eigene Änderung unterwegs: nicht vom alten Stand überschreiben
  CLK.id = id; CLK.ms = +row.played_ms || 0; CLK.since = row.run_since ? Date.parse(row.run_since) : null;
}
function clkNow(){ return CLK.ms + (CLK.since ? Math.max(0, Date.now() - CLK.since) : 0) }
function clkFmt(ms){ const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0') }
/* Knopf mit Zeit. Läuft: ❚❚-Symbol. Pause: ▶ und „Pause“, pulsiert – damit klar ist, dass man draufdrückt. */
function clkHtml(id, can){
  if(CLK.id !== id) return '';
  const run = !!CLK.since;
  const inner = '<i class="clki" aria-hidden="true">' + (run ? '❚❚' : '▶') + '</i><b data-clkt>' + clkFmt(clkNow()) + '</b>'
    + (run ? '' : '<small>Pause</small>');
  return can ? '<button type="button" class="mclock' + (run ? '' : ' paused') + '" data-clk="' + id + '" aria-label="' + (run ? 'Uhr anhalten' : 'Uhr weiterlaufen lassen') + '">' + inner + '</button>'
             : '<span class="mclock ro' + (run ? '' : ' paused') + '">' + inner + '</span>';
}
async function clkSet(id, run){
  if(CLK.id !== id || !!CLK.since === run) return;
  const keep = {ms:CLK.ms, since:CLK.since};
  // sofort anzeigen, der Server bestätigt
  if(run) CLK.since = Date.now(); else { CLK.ms = clkNow(); CLK.since = null }
  clkRedraw(); CLK.busy = true;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('match_clock', {p_match:id, p_run:run});
    if(error) throw error;
    CLK.busy = false; clkFrom(id, data);
  }catch(e){ CLK.busy = false; if(CLK.id === id){ CLK.ms = keep.ms; CLK.since = keep.since } if(!(e && e.code === 'P0001')) toast(errText(e, 'Uhr nicht umgestellt')) }
  clkRedraw();
}
function clkRedraw(){
  if(P && !$('#match').classList.contains('hidden')) renderMatch();
  else if(L && !$('#mine').classList.contains('hidden')) renderMine();
  else if(L && !$('#lobby').classList.contains('hidden')) renderLobby();
}
document.addEventListener('click', e=>{ const b = e.target.closest('[data-clk]'); if(b) clkSet(b.dataset.clk, !CLK.since) });
setInterval(()=>{ if(!CLK.since) return; const t = clkFmt(clkNow()); document.querySelectorAll('[data-clkt]').forEach(x=>{ if(x.textContent !== t) x.textContent = t }) }, 1000);

/* ---------- Tor-Effekt ----------
   Dezent: Die Zahl der Torseite springt kurz, die Seite leuchtet einmal in der Teamfarbe auf, das Handy vibriert kurz.
   Nur wenn ein Stand steigt (nicht bei Rückgängig, nicht beim ersten Anzeigen, nicht beim Satzwechsel). */
const GFX = {};
function goalFx(where, id, s1, s2, set, side, box, sel){
  const k = where + ':' + id, prev = GFX[k];
  GFX[k] = {s1, s2, set};
  if(!prev || prev.set !== set || !box) return;
  const t = s1 > prev.s1 ? 1 : s2 > prev.s2 ? 2 : 0;
  if(!t) return;
  const i = side(t), nums = box.querySelectorAll(sel || ':scope > b');
  const n = nums[i]; if(n){ n.classList.remove('gpop'); void n.offsetWidth; n.classList.add('gpop') }
  const scr = box.closest('section'); if(scr){
    scr.classList.remove('gfl0', 'gfl1', 'gft1', 'gft2'); void scr.offsetWidth;
    scr.classList.add('gfl' + i, 'gft' + t);
    clearTimeout(scr._gfx); scr._gfx = setTimeout(()=>scr.classList.remove('gfl0', 'gfl1', 'gft1', 'gft2'), 900);
  }
  try{ if(navigator.vibrate) navigator.vibrate(35) }catch(e){}
}

/* Wie viele Tipps des offenen Spiels warten noch? */
function pQueued(){ return P ? PL.queue.filter(q=>q.match === P.id).length : 0 }
/* Warteschlange abarbeiten. Streng der Reihe nach, damit die Reihenfolge stimmt. */
let pFlushing = false;
async function pFlush(){
  if(pFlushing) return;
  if(!PL.queue.length) return;
  pFlushing = true;
  let last = null;
  try{
    const {sb} = await pSb();
    // Alle Spiele der Reihe nach, auch ältere. Den Stand übernimmt nur das offene.
    while(PL.queue.length){
      const a = PL.queue[0];
      const r = a.kind === 'undo'
        ? await sb.rpc('undo_goal', {p_match:a.match})
        : await sb.rpc('record_goal', {p_match:a.match, p_team:a.team, p_scorer:a.scorer,
                                       p_position:a.position, p_own:a.own});
      if(r.error){
        // Fachlicher Fehler (z. B. kein Tor zum Zurücknehmen): Tipp verwerfen, sonst blockiert er alles
        if(r.error.code === 'P0001' || r.error.code === '42501'){
          PL.queue.shift(); savePL(); toast(errText(r.error, 'Nicht übernommen')); continue;
        }
        throw r.error;   // Netzfehler: drin lassen und später erneut
      }
      PL.queue.shift(); savePL();
      if(P && a.match === P.id) last = r.data;
    }
    // Erst ganz am Ende übernehmen, und nur wenn nichts mehr aussteht. Sonst würde
    // eine ältere Serverantwort einen neueren lokalen Stand überschreiben.
    if(P && last && !pQueued()) P.st = last;
    renderMatch();
    if(P && !P.lg) pLoadLast();
    if(P && last && P.st.match_done) pSummary();
  }catch(e){
    renderMatch();            // Warteschlange bleibt, Kopfzeile zeigt sie an
  }finally{ pFlushing = false }
}
async function pRefresh(){
  try{ const {sb} = await pSb();
    const {data, error} = await sb.rpc('match_state', {p_match:P.id});
    if(!error && P && !pQueued()) P.st = data;   // ausstehende Tipps nicht überschreiben
  }catch(e){}
  renderMatch();
}

/* ---------- Auswertung ---------- */
async function pSummary(){
  if(!P) return;
  // Zustand und Spielende frisch holen: Beides entsteht erst mit dem letzten Tor,
  // und davon hängt ab, ob noch korrigiert werden darf.
  if(P.off) P.state = 'offline';
  else try{ const {sb} = await pSb();
    const {data} = await sb.from('matches').select('state,finished_at,rev').eq('id', P.id).single();
    if(data){ P.state = data.state; P.finished_at = data.finished_at; P.rev = data.rev }
  }catch(e){}
  let goals = [];
  if(P.detail === 'full' && P.off){
    const om = offGet(P.id);
    goals = (om ? om.goals : []).map(g=>({scorer_id:g.scorer, scorer_position:g.position, own_goal:!!g.own}));
  } else if(P.detail === 'full'){
    try{ const {sb} = await pSb();
      const {data} = await sb.from('goals').select('set_no,seq,team,scorer_id,scorer_position,own_goal')
        .eq('match_id', P.id).order('set_no').order('seq');
      goals = data || [];
    }catch(e){}
  }
  const s = P.st, sets = s.sets || [];
  const w1 = s.sets1, w2 = s.sets2;
  let h = '<div class="sumhead"><div><div class="blockh">Ergebnis</div>'
    + '<div class="bigpct">' + (P.quick && sets[0] ? sets[0].score1 + ' : ' + sets[0].score2 : w1 + ' : ' + w2) + '</div>'
    + (sets.some(x=>x.winner_team===0) ? '<p class="center"><b>Unentschieden</b></p>' : '')
    + (P.quick ? '' : '<p class="center">' + sets.map(x=>x.score1+':'+x.score2).join(' · ') + '</p>') + '</div></div>';
  h += kv('Teams', pTeam(1).map(p=>esc(p.nickname)).join(' & ') + '  gegen  ' + pTeam(2).map(p=>esc(p.nickname)).join(' & '));
  if(!P.quick){
    h += kv('Art', P.cat === 'casual' ? 'locker' : 'Wertung');
    if(P.tbl) h += kv('Tischmodell', esc(tblLabel(P.tbl, P.tn)));
    h += kv('Regeln', esc(rlText(P.rules, P.gps, P.stw)));
  }
  if(goals.length){
    h += '<div class="blockh">Torschützen</div>';
    for(const p of P.players){
      const g = goals.filter(x=>x.scorer_id===p.player_id && !x.own_goal).length;
      const og = goals.filter(x=>x.scorer_id===p.player_id && x.own_goal).length;
      if(g || og) h += kv(p.nickname, g + (og ? ' (+' + og + ' Eigentor' + (og>1?'e':'') + ')' : ''));
    }
    if(P.mode === 'double'){
      const off = goals.filter(x=>x.scorer_position==='off' && !x.own_goal).length;
      const def = goals.filter(x=>x.scorer_position==='def' && !x.own_goal).length;
      if(off || def){ h += '<div class="blockh">Tore je Position</div>'; h += kv('Sturm / Abwehr', off + ' / ' + def) }
    }
    const unk = goals.filter(x=>!x.scorer_id).length;
    if(unk) h += kv('Ohne Torschütze', unk);
  }
  // Bestätigungslage: Ein Spiel aus Host und Gästen steht sofort auf 'confirmed'.
  // Sonst fehlt noch das Wort der Gegenseite.
  if(P.state === 'confirmed'){
    h += '<div class="blockh">Ergebnis</div>' + kv('Stand', P.cat === 'casual' ? 'gewertet · locker, zählt nicht für Wertungen' : 'gewertet · zählt für die Wertung');
    // Elo entsteht auf dem Server in derselben Bewegung wie die Bestätigung
    if(P.cat !== 'casual' && PL.me){
      try{ const {sb} = await pSb();
        const {data} = await sb.from('rating_history').select('before,after')
          .eq('match_id', P.id).eq('player_id', PL.me.id).maybeSingle();
        if(data){ const d = Math.round(data.after - data.before);
          h += kv('Deine Wertung', (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d) + ' → ' + Math.round(data.after)) }
        else if([1,2].some(t=>!P.players.some(p=>p.team===t && p.kind==='account')))
          h += '<p class="hint">Zählt nicht für die Wertung: Auf einer Seite spielen nur Gäste, niemand hat gegengeprüft. In deiner Bilanz steht das Spiel trotzdem.</p>';
      }catch(e){}
    }
  } else if(P.state === 'finished'){
    h += '<div class="blockh">Ergebnis</div>' + kv('Stand', 'gewertet');
  } else if(P.state === 'offline' && P.quick && !qkMe()){
    // Der richtige Moment fürs Konto: nach dem Spiel, nicht davor (v3.87)
    h += '<div class="card qkkeep"><h2>Willst du deine Bilanz behalten?</h2><p class="lead">Mit Konto geht kein Spiel verloren: Siege, Tore und Gegner im Überblick. Nur ein Nickname, keine E-Mail.</p>'
      + '<button class="big" id="qkAcc">Konto anlegen</button></div>';
  } else if(P.state === 'offline'){
    h += '<div class="blockh">Wertung</div>' + kv('Stand', 'noch auf diesem Gerät')
      + '<p class="hint">Wird hochgeladen, sobald Netz da ist. Danach zählt es sofort.</p>';
  } else if(P.state === 'disputed'){
    h += '<div class="blockh">Wertung</div>' + kv('Stand', 'strittig')
      + '<p class="hint">Jemand hat das Ergebnis angefochten. Korrigiere das Ergebnis, damit es gewertet werden kann.</p>';
  }

  const left = pFixLeft();
  let foot = '<button class="big primary" id="msumDone">Fertig</button>';
  if(P.off) foot = '<button class="big" id="msumFix">Letztes Tor zurücknehmen</button>' + foot;
  else if(left > 0) foot = '<button class="big" id="msumFix">Ergebnis korrigieren</button>' + foot;
  const canNext = !P.off && P.host === (PL.me && PL.me.id) && ['finished','confirmed','disputed'].includes(P.state);
  // Lobby-Abend: nach dem Spiel geht es immer zurück in die Lobby. Schließen gibt es dort, nicht hier.
  if(canNext && P.lobby) foot = (left > 0 ? '<button class="big" id="msumFix">Ergebnis korrigieren</button>' : '')
    + '<button class="big primary" id="msumNext">Zurück zur Lobby</button>';
  else if(canNext) foot = '<button class="big primary" id="msumNext">Nächstes Spiel</button>'
    + foot.replace('class="big primary" id="msumDone"','class="big" id="msumDone"');
  if(P.quick) foot = '<button class="big primary" id="qkAgain">Nochmal, gleiche Spieler</button>'
    + '<div class="two eq"><button class="big" id="msumFix">' + (P.off ? 'Tor zurück' : 'Korrigieren') + '</button><button class="big" id="msumDone">Fertig</button></div>';
  $('#msumBody').innerHTML = '<div class="sumscroll">' + h + '</div>'
    + '<div class="sumfoot">' + foot + '</div>';
  $('#msummary').classList.remove('hidden');
  const dn = $('#msumDone');
  if(dn) dn.onclick = ()=>{ $('#msummary').classList.add('hidden'); pClose(); pwaAfterGame() };
  { const a = $('#qkAgain'), k = $('#qkAcc'); if(k) k.onclick = qkAccount;
    if(a) a.onclick = ()=>{ $('#msummary').classList.add('hidden'); qkStart() } }
  if(canNext && $('#msumNext')) $('#msumNext').onclick = ()=>{ pNext(P.id); pwaAfterGame() };
  const fx = $('#msumFix');
  if(fx) fx.onclick = P.off ? ()=>{ $('#msummary').classList.add('hidden'); offUndo() } : pReopen;
}

/* Nächstes Spiel in derselben Lobby: gleiche Aufstellung, Regeln und Tisch */
async function pNext(id){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('next_match', {p_prev:id});
    if(error) throw error;
    $('#msummary').classList.add('hidden');
    if(P) pClose();
    L = null; pLobbyStop();
    await pOpenLobby(data.id);
  }catch(e){ toast(errText(e, 'Nächstes Spiel nicht angelegt')) }
}

/* Nach Abbruch/Löschen eines Lobby-Spiels (v3.75): Die Lobby bleibt, der Server legt ein neues Spiel bereit.
   Dorthin zurück statt ins Spielmenü; ohne Lobby wie bisher ins Menü. */
async function pBackToLobby(){
  try{
    const {sb} = await pSb();
    const ml = await sb.rpc('my_lobby');
    if(!ml.error && ml.data && ml.data.match) return pOpenLobby(ml.data.match);
  }catch(e){}
  go('play');
}
function pClose(back){
  if(back){ $('#msummary').classList.add('hidden'); wake(false); P = null; clearTimeout(hostTimer); return pBackToLobby() }
  $('#msummary').classList.add('hidden');   // sonst bleibt das Ergebnis ohne Spiel dahinter stehen
  wake(false); P = null; clearTimeout(hostTimer);
  go('play');
}

/* ---------- Bedienung Zählbildschirm ---------- */
$('#mArea').addEventListener('pointerdown', e=>{
  e.preventDefault();
  const sw = e.target.closest('[data-swap]');
  if(sw){ pSwap(+sw.dataset.swap); return }
  const t = e.target.closest('[data-team]'); if(!t || !P || P.st.match_done) return;
  const pid = t.dataset.pid || null;
  const p = pid ? P.players.find(x=>x.player_id===pid) : null;
  pGoal(+t.dataset.team, pid, p ? p.position : null);
});
function pSwap(team){
  if(!P) return;
  const ps = pTeam(team);
  if(ps.length !== 2) return;
  ps.forEach(p=>{ p.position = p.position === 'off' ? 'def' : 'off' });
  renderMatch();
  if(P.off){ saveOFF(); return }   // P.players ist die Aufstellung des Offline-Spiels
  pSb().then(({sb})=>sb.rpc('swap_positions', {p_match:P.id, p_team:team}))
    .then(r=>{ if(r.error) throw r.error }).catch(()=>toast('Tausch noch nicht gespeichert'));
}
$('#mUndo').onclick = ()=>pUndo();
$('#mResult').onclick = ()=>ergLive();
async function pEditRulesMatch(){
  if(!P || P.st.match_done) return;
  if(P.off){ info('Offline-Spiel', '<p class="dmsg">Die Regeln eines Offline-Spiels lassen sich nicht ändern. '
    + 'Beim Hochladen rechnet der Server jedes Tor mit genau diesen Regeln nach.</p>'); return }
  if(pQueued()){ toast('Erst müssen alle Tipps gespeichert sein'); return }
  const ch = await rlEditDialog({mode:P.mode, detail:P.detail, gps:P.gps, stw:P.stw, cat:P.cat, rules:P.rules, state:'running'});
  if(!ch) return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('update_match_rules', Object.assign({p_match:P.id}, ch));
    if(error) throw error;
    P.detail = data.detail; P.gps = data.goals_per_set; P.stw = data.sets_to_win; P.rules = rlFromMatch(data);
    const mp = await sb.from('match_players').select('player_id,position').eq('match_id', P.id);
    (mp.data||[]).forEach(x=>{ const p = P.players.find(y=>y.player_id===x.player_id); if(p) p.position = x.position });
    toast('Regeln geändert'); renderMatch();
  }catch(e){ toast(errText(e, 'Nicht geändert')) }
}
$('#mOwn').onclick = ()=>{ if(!P) return; P.own = !P.own; renderMatch();
  if(P.own) toast('Nächster Tipp zählt als Eigentor') };
$('#mEnd').onclick = async ()=>{
  if(!P) return;
  if(P.st.match_done) return pSummary();
  if(P.off){
    if(!await ask('Das Spiel wird vorzeitig beendet und nicht gewertet.', {title:'Spiel beenden?', ok:'Beenden', danger:true})) return;
    offDrop(P.id); pClose(); return }
  const rq = pReq(P);
  if(rq && rq.mine){
    if(await ask('Die Gegenseite hat noch nicht zugestimmt.', {title:'Anfrage zurückziehen?', ok:'Zurückziehen'}))
      await pEndAnswer(P.id, false);
    return;
  }
  if(rq && rq.can) return pReqPrompt(P, true);
  await pEndRequest(P.id, 'cancel', P);
};
$('#mInfo').onclick = ()=>info('Zählen',
  '<p class="dmsg">Jeder Tipp auf eine Kachel zählt ein Tor für dieses Team. Bei <b>Erweitert</b> ist die angetippte Person der Torschütze.</p>'
  + '<p class="dmsg"><b>Eigentor</b>: erst antippen, dann die Person, der es passiert ist. Der Punkt geht ans andere Team.</p>'
  + '<p class="dmsg"><b>Tauschen</b> dreht Sturm und Abwehr eines Teams. Ab dann zählen Tore auf die neue Position.</p>'
  + '<p class="dmsg">Satz- und Spielende erkennt die App selbst. <b>Rückgängig</b> nimmt auch über ein Satzende hinweg zurück.</p>'
  + '<p class="dmsg">Ohne Netz zählt die App weiter und holt das Speichern später nach. Die Kopfzeile sagt, wenn etwas aussteht.</p>'
  + '<p class="dmsg"><b>Offline-Spiel</b>: Ohne Netz kannst du auch neue Spiele mit Gästen anlegen, beliebig viele. Sie liegen auf dem Gerät und werden hochgeladen, sobald wieder Netz da ist. Regeln ändern und Mitspieler per Code einladen gehen erst online.</p>');

window.addEventListener('online', ()=>{ pFlush(); offUpload(); if(curScreen() === 'play' && !L) renderPlayHome() });
window.addEventListener('offline', ()=>{ if(curScreen() === 'play' && !L) renderPlayHome() });

/* ---------- Lobby: Mitspieler per Code ----------
   Ein Bildschirm für beide Seiten. Der Host ordnet zu und startet, die anderen
   sehen die Aufstellung und können wieder aussteigen. Solange die Lobby offen
   ist, wird alle 3 s nachgesehen, wer dazugekommen ist; läuft das Spiel, reicht
   alle 15 s – sonst würde eine halbe Stunde Spiel hunderte Abfragen kosten. */

/* ---------- Spielstart (v3.87: ohne Frage) ----------
   „Lobby öffnen“ startet sofort, so wie zuletzt: ohne Tisch oder am zuletzt gewählten Tisch (steht auf der Kachel).
   Der kleine Link darunter wechselt die Art. S.lastTable = {id,name} | null. */
function pStartSub(){ return S.lastTable ? pTableLabel(S.lastTable.name) : 'andere kommen per QR-Code dazu' }
/* Tisch wählen: QR-Code scannen oder aus der Liste (Meine Tische, Suche, „In der Nähe“). Ergebnis {id} | {code} | 'new' | null */
function pPickTable(){
  const S = {q:'', geo:null, mine:undefined, res:null, err:null, tok:0, timer:null};
  const done = v => { if(typeof dlgOpen === 'function' && dlgOpen) dlgOpen(v) };
  return dlg('<h3 class="dtitle">An welchem Tisch?</h3>'
    + '<button type="button" class="big" id="ptScan">' + (typeof QR_ICON !== 'undefined' ? QR_ICON : '') + ' QR-Code am Tisch scannen</button>'
    + '<p class="hint ptor">oder einen Tisch aus der Liste wählen</p>'
    + '<input type="search" class="dinput" id="ptQ" placeholder="Tisch, Ort oder Stadt suchen" autocomplete="off">'
    + '<div class="txbtns"><button type="button" class="link" id="ptNear">📍 In der Nähe</button></div>'
    + '<div id="ptList" class="ptlist"></div>'
    + '<button type="button" class="link plink2" id="ptNew">+ Neuen Tisch anlegen</button>',
    [{t:'Abbrechen', v:null, cancel:true}],
    x => {
      const list = x.querySelector('#ptList'), near = x.querySelector('#ptNear');
      const draw = () => {
        const searching = S.q.trim().length >= 2 || S.geo;
        let h = '';
        if(searching){
          if(S.err) h = '<p class="hint">' + esc(S.err) + '</p>';
          else if(S.res === null) h = '<p class="hint">Suche …</p>';
          else h = '<h4 class="ptt">' + (S.geo ? 'In der Nähe' : 'Gefunden') + '</h4>'
            + (S.res.length ? S.res.map(txRow).join('') : '<p class="hint">Kein öffentlicher Tisch gefunden. Tische erscheinen hier nur, wenn ihr Verwalter sie auffindbar gemacht hat.</p>');
        } else {
          h = '<h4 class="ptt">Meine Tische</h4>';
          if(S.mine === undefined) h += '<p class="hint">Wird geladen …</p>';
          else if(S.mine === null) h += '<p class="hint">Konnte nicht geladen werden.</p>';
          else if(!S.mine.length) h += '<p class="hint">Noch keiner. Such oben einen Tisch in deiner Nähe oder lege einen neuen an.</p>';
          else h += S.mine.map(txRow).join('');
        }
        list.innerHTML = h;
        list.querySelectorAll('[data-txp]').forEach(b => b.onclick = () => done({id:b.dataset.txp}));
      };
      const search = async () => {
        const tok = ++S.tok, q = S.q.trim();
        if(q.length < 2 && !S.geo){ S.res = null; S.err = null; return draw() }
        S.res = null; S.err = null; draw();
        try{
          const {sb} = await pSb();
          const {data, error} = await sb.rpc('tables_search', {p_q:q.length >= 2 ? q : null, p_lat:S.geo ? S.geo.lat : null, p_lon:S.geo ? S.geo.lon : null, p_limit:30});
          if(error) throw error;
          if(tok !== S.tok) return; S.res = data || [];
        }catch(e){ if(tok !== S.tok) return; S.err = errText(e, 'Suche nicht möglich') }
        draw();
      };
      x.querySelector('#ptQ').oninput = e => { S.q = e.target.value; clearTimeout(S.timer); S.timer = setTimeout(search, 350) };
      near.onclick = () => {
        if(S.geo){ S.geo = null; near.textContent = '📍 In der Nähe'; return search() }
        if(!navigator.geolocation){ toast('Standort wird hier nicht unterstützt'); return }
        near.textContent = 'Suche Standort …';
        navigator.geolocation.getCurrentPosition(
          pos => { S.geo = {lat:pos.coords.latitude, lon:pos.coords.longitude}; near.textContent = '📍 Nähe aus'; search() },
          err => { near.textContent = '📍 In der Nähe'; toast(err && err.code === 1 ? 'Standort nicht erlaubt – bitte in den Browser-Einstellungen freigeben' : 'Standort nicht gefunden, bitte noch einmal') },
          {enableHighAccuracy:false, timeout:12000, maximumAge:60000});
      };
      x.querySelector('#ptNew').onclick = () => done('new');
      x.querySelector('#ptScan').onclick = async () => {
        if(typeof qrScan !== 'function') return;
        const c = await qrScan('lobby');
        if(!c) return;
        if(/^T:/.test(c)) done({code:c.slice(2)});
        else toast('Das ist kein Tisch-QR-Code.');
      };
      draw();
      (async () => {
        try{
          const {sb} = await pSb();
          const {data, error} = await sb.rpc('tables_mine');
          if(error) throw error;
          S.mine = (data || []).map(t => ({id:t.id, name:t.name, place:t.place, model:t.model, model_name:t.model_name,
            state:(t.status && t.status.state) || 'free', locked:!!t.locked}));
        }catch(e){ S.mine = null }
        if(x.isConnected) draw();
      })();
    });
}
async function pStartLobby(){
  if(pBusy) return;
  if(S.lastTable) return pTableEnter(null, S.lastTable.id, true);
  return pOpenLobbyNew();
}
async function pStartTable(){
  if(pBusy) return;
  const t = await pPickTable();
  if(!t) return;
  if(t === 'new'){
    const f = await tqForm('Tisch anlegen', null); if(!f) return;
    try{
      const {sb} = await pSb();
      const {data, error} = await sb.rpc('table_create', {p_name:f.name, p_group:null, p_model:f.model || null, p_model_name:f.modelName || null});
      if(error) throw error;
      return pTableEnter(data.code, null, true);
    }catch(e){ toast(errText(e, 'Tisch nicht angelegt')); return }
  }
  if(t.code) return pTableEnter(t.code, null, true);
  return pTableEnter(null, t.id, true);
}

async function pOpenLobbyNew(){
  if(pBusy) return; pBusy = true;
  const b = $('#pLobby'); if(b) b.disabled = true;
  try{
    ensureAudio();
    const {sb} = await pSb();
    // Lobby-Abende immer „Erweitert“: Torschützen und Zeiten füttern Statistik und Spieldetails. Der Host kann in der Lobby umstellen.
    const {data, error} = await sb.rpc('create_lobby', {
      p_mode:PL.cfg.mode, p_detail:'full',
      p_goals_per_set:PL.cfg.gps, p_sets_to_win:PL.cfg.stw, p_group_id:pGroupId(), p_category:PL.cfg.cat,
      p_rules:rlFromCfg(PL.cfg)});
    if(error) throw error;
    S.lastTable = null; saveS();
    await pSetTable(data.id);
    await pOpenLobby(data.id);
  }catch(e){ toast(errText(e, 'Lobby konnte nicht geöffnet werden')) }
  finally{ pBusy = false; if(b) b.disabled = false }
}

async function pJoin(pre){
  let tc = null;   // gescannter Tisch-QR (v3.50): Dialog schließen, dann am Tisch einsteigen
  const scan = typeof qrScan === 'function' ? async ()=>{
    const c = await qrScan('lobby');
    if(c && /^T:/.test(c)){ tc = c.slice(2); const x = document.querySelector('.dlg .dbtns [data-i="1"]'); if(x) x.click(); return null }
    if(c && /^C:/.test(c)){ tc = c; const x = document.querySelector('.dlg .dbtns [data-i="1"]'); if(x) x.click(); return null }
    return c;
  } : null;
  // Standard (v3.75): erst die Kamera. Abbrechen oder keine Kamera → Code eintippen.
  let first = null;
  if(typeof pre !== 'string' && scan){
    first = await qrScan('lobby');
    if(first && /^T:/.test(first)) return pTableEnter(first.slice(2));
    if(first && /^C:/.test(first)) return tourCheckin(first.slice(2));
  }
  const v = typeof pre === 'string' ? pre : first ? first : await askCode('Einem Spiel beitreten',
    {len:6, ok:'Beitreten', scan,
     hint:'Der Code steht auf jedem Handy in der Lobby. Er gilt nur, solange die Lobby offen ist.'});
  if(tc && /^C:/.test(tc)) return tourCheckin(tc.slice(2));
  if(tc) return pTableEnter(tc);
  if(v === null) return;
  const code = v.replace(/\D/g, '');
  if(code.length !== 6){ toast('Der Code besteht aus 6 Ziffern'); return }
  if(!PL.me){ toast('Lege zuerst einen Nickname fest'); return }
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('join_lobby', {p_code:code, p_bank:true});
    if(error) throw error;
    if(data && data.lobby && data.seated === false) toast('Du sitzt auf der Bank – setz dich auf einen freien Platz oder fordere heraus');
    await pOpenLobby(data.match);
  }catch(e){
    if(e && e.code === 'P0001' && /Kein offenes Spiel/i.test(e.message||''))
      info('Keine Lobby gefunden', '<p class="dmsg">Zum Code <b>' + esc(code) + '</b> gibt es keine offene Lobby.</p>'
        + '<p class="dmsg">Prüfe die Ziffern. Der Code gilt nur, solange die Lobby offen ist – sobald das Spiel startet, ist er ungültig.</p>');
    else toast(errText(e, 'Beitritt nicht möglich'));
  }
}

/* Tisch-QR (v3.50): offene Lobby am Tisch → dabei, sonst neue Lobby mit mir als Host. Der Server entscheidet atomar. */
async function pTableEnter(code, tableId, keep){
  if(!PL.me){ toast('Lege zuerst einen Nickname fest'); return }
  if(pBusy) return; pBusy = true;
  try{
    ensureAudio();
    const {sb} = await pSb();
    // v3.70: ohne QR-Code über die Tisch-ID (Auswahl beim Spielstart oder aus der Suche); der Server prüft, ob der Tisch offen ist
    const base = {p_mode:PL.cfg.mode, p_detail:'full', p_goals_per_set:PL.cfg.gps, p_sets_to_win:PL.cfg.stw, p_category:PL.cfg.cat, p_rules:rlFromCfg(PL.cfg)};
    const {data, error} = tableId ? await sb.rpc('table_enter_id', Object.assign({p_table:tableId}, base))
                                  : await sb.rpc('table_enter', Object.assign({p_code:code}, base));
    if(error) throw error;
    // Nur bewusst gewählte Tische merken, nicht jeden gescannten (sonst startet man zu Hause am Tisch der Kneipe)
    if(keep && data.table && data.table.id){ S.lastTable = {id:data.table.id, name:data.table.name}; saveS() }
    const tn = data.table && data.table.name ? '„' + data.table.name + '“' : 'diesem Tisch';
    toast(data.created ? 'Lobby an ' + tn + ' eröffnet'
      : data.seated === false ? 'An ' + tn + ' dabei – du sitzt auf der Bank' : 'An ' + tn + ' dabei');
    await pOpenLobby(data.match);
  }catch(e){
    toast(errText(e, 'Am Tisch einsteigen nicht möglich'));
    // Gemerkter Tisch gelöscht oder gesperrt: vergessen, sonst ginge der Start nie wieder
    if(keep && tableId && S.lastTable && S.lastTable.id === tableId && !offIsNet(e)){ S.lastTable = null; saveS(); renderPlayHome() } }
  finally{ pBusy = false }
}

async function pLobbyLoad(id){
  const {sb} = await pSb();
  const [m, mp] = await Promise.all([
    sb.from('matches').select('id,host_id,count_all,mode,detail,goals_per_set,sets_to_win,state,join_code,rev,finished_at,started_at,category,tbl,tbl_name,played_ms,run_since,win_by,win_by_scope,goal_cap,draw_at,end_req,end_req_by,end_req_at,lobby_id,result_only,event,edition_id,time_limit').eq('id', id).single(),
    sb.from('match_players').select('player_id,team,position,is_host,device').eq('match_id', id)]);
  if(m.error) throw pGone(m.error); if(mp.error) throw mp.error;
  const ids = mp.data.map(x=>x.player_id);
  const nm = {};
  if(ids.length){
    const {data:names} = await sb.from('players').select('id,nickname,kind,deleted_at').in('id', ids);
    (names||[]).forEach(p=>nm[p.id]=p);
  }
  L = {id, host:m.data.host_id, countAll:!!m.data.count_all, edition:m.data.edition_id || null, timeLimit:m.data.time_limit || null, mode:m.data.mode, detail:m.data.detail,
       gps:m.data.goals_per_set, stw:m.data.sets_to_win, state:m.data.state,
       code:m.data.join_code, rev:m.data.rev, finished_at:m.data.finished_at, started_at:m.data.started_at, played_ms:+m.data.played_ms || 0, det:PDET.id === id, cat:m.data.category || 'ranked', tbl:m.data.tbl || null, tn:m.data.tbl_name || '',
       resultOnly:!!m.data.result_only, event:m.data.event || '', rules:rlFromMatch(m.data), req:{kind:m.data.end_req, by:m.data.end_req_by, at:m.data.end_req_at},
       players:mp.data.map(x=>Object.assign({}, x, {
         nickname:(nm[x.player_id]||{}).nickname||'?',
         kind:(nm[x.player_id]||{}).kind, deleted_at:(nm[x.player_id]||{}).deleted_at}))};
  // Lobby-Abend: Code, Mitglieder (Bank), aktuelles Spiel, gespielte Spiele des Abends
  L.lobby = null;
  if(m.data.lobby_id){
    const lv = await sb.rpc('lobby_view', {p_lobby:m.data.lobby_id});
    if(!lv.error && lv.data){ L.lobby = lv.data; qAnnounce(lv.data, L.state === 'running') }
  }
  // Läuft das Spiel und ich zähle nicht: Spielstand live mitlesen
  if(L.state === 'running'){
    clkFrom(id, m.data);
    const st = await sb.rpc('match_state', {p_match:id});
    L.live = st.error ? null : st.data;
    // v3.81: Zuschauer sehen den Torverlauf je Satz mit Dominanzlinie live
    if(m.data.detail === 'full'){
      const gg = await sb.from('goals').select('set_no,seq,team,scorer_id,scorer_position,own_goal,t').eq('match_id', id).order('set_no').order('seq');
      L.goals = gg.error ? [] : (gg.data || []);
    }
  }
  // Für ein durchgespieltes Spiel zusätzlich Ergebnis und Bestätigungen
  if(['finished','confirmed','disputed'].includes(L.state)){
    const [ss, cc] = await Promise.all([
      sb.from('match_sets').select('set_no,score1,score2,winner_team').eq('match_id', id).order('set_no'),
      sb.from('match_confirmations').select('player_id,rev,decision,comment,at').eq('match_id', id)]);
    L.sets = ss.data || [];
    L.goals = [];
    if(m.data.detail === 'full'){
      const gg = await sb.from('goals').select('set_no,seq,team,scorer_id,scorer_position,own_goal,t').eq('match_id', id).order('set_no').order('seq');
      L.goals = gg.data || [];
    }
    L.confs = (cc.data || []).filter(c=>c.rev === L.rev);
    // Gibt es schon ein nächstes Spiel in dieser Lobby?
    if(L.lobby) L.next = L.lobby.current && L.lobby.current !== id ? L.lobby.current : null;
    else { const nx = await sb.rpc('successor_of', {p_match:id}); L.next = nx.error ? null : (nx.data || null) }
  }
  return L;
}
function pIsHost(){ return !!(L && PL.me && L.host === PL.me.id) }

/* Wann gilt ein Team als bestätigt – dieselbe Regel wie team_confirmed() auf dem
   Server. Hier nur zur Anzeige; maßgeblich bleibt der Server. */
function pTeamDone(t){
  if(!L) return false;
  const ps = L.players.filter(p=>p.team===t);
  if(ps.some(p=>p.player_id === L.host)) return true;           // Team des Hosts
  const able = ps.filter(p=>p.kind === 'account' && !p.deleted_at);
  if(!able.length) return true;                                  // nur Gäste
  return (L.confs||[]).some(c=>c.decision==='ok' && able.some(a=>a.player_id===c.player_id));
}
function pMyConf(){ return (L.confs||[]).find(c=>PL.me && c.player_id === PL.me.id && (c.rev == null || L.rev == null || c.rev === L.rev)) }
function pMyTeam(){ const p = L.players.find(x=>PL.me && x.player_id === PL.me.id); return p ? p.team : null }
/* v3.84: Kein Bestätigen mehr. Ein beendetes Spiel zählt sofort; Mitspieler können
   es bis 2 Stunden nach Spielende anfechten (nicht im Turnier). */
function pCanDispute(){
  if(!L || !PL.me || L.edition) return false;
  if(!['finished','confirmed','disputed'].includes(L.state)) return false;
  if(!pMyTeam() || pFixLeft() <= 0) return false;
  const c = pMyConf();
  return !(c && c.decision === 'reject');
}
function pHasDisputed(){ const c = pMyConf(); return !!(c && c.decision === 'reject' && L.state === 'disputed') }
/* Noch wie lange darf der Host korrigieren? Minuten, oder 0. */
function pFixLeft(){
  const src = (L && L.finished_at) || (P && P.finished_at);
  if(!src) return 0;
  return Math.max(0, Math.ceil((Date.parse(src) + 7200000 - Date.now()) / 60000));
}
function pStateBadge(st){
  const t = st === 'confirmed' ? ['ok','✓ gewertet'] : st === 'disputed' ? ['bad','⚠ angefochten']
    : st === 'finished' ? ['ok','✓ gewertet'] : ['', pStateText(st)];
  return '<span class="stbadge ' + t[0] + '">' + t[1] + '</span>';
}
function pStateText(st){
  return st === 'confirmed' ? 'gewertet'
    : st === 'disputed' ? 'angefochten'
    : st === 'finished' ? 'beendet'
    : st === 'cancelled' ? 'abgebrochen' : st;
}

/* Beendetes Spiel aus Liste oder Bilanz: nur ansehen (Ergebnis, Torverlauf), ohne Lobby-Knöpfe. */
async function pOpenMatch(id){
  PDET = {id, back:curScreen() || 'play'};
  return pOpenLobby(id);
}
async function pOpenLobby(id){
  if(PDET.id && PDET.id !== id) PDET = {id:null, back:'play'};
  try{
    await pLobbyLoad(id);
    if(L.det && !['finished','confirmed','disputed','cancelled'].includes(L.state)){ PDET = {id:null, back:'play'}; L.det = false }
    // v3.80: Turnierspiel vorbei → zurück zur Turnierseite
    if(L.edition && L.state !== 'running' && L.state !== 'lobby' && typeof tourOpen === 'function'){ const ed = L.edition; L = null; return tourOpen(ed) }
    if(L.state === 'running' && !pMyDevice() && pAutoDevice(true)) return;     // Standard: eigenes Handy (setzt und öffnet die Zählansicht)
    if(L.state === 'running' && pMyDevice()) return pMineOpen(id);              // jeder mit eigenem Handy: eigene Zählansicht (v3.79: auch der, der angelegt hat)
    if(L.state === 'running' && pIsHost()){ L = null; return pOpen(id) }   // Zähler für alle: direkt ins Spiel
    if(L.lobby && L.lobby.open && !L.det) ACT_LOB = {match:L.id};
    renderLobby(); show('lobby'); pLobbyPoll();
  }catch(e){ toast(e && e.gone ? 'Das Spiel wurde gelöscht' : errText(e, 'Lobby konnte nicht geöffnet werden')) }
}

/* ---------- Realtime als Türklingel ----------
   Die Datenbank schickt bei jeder Änderung an Spiel oder Lobby ein leeres „chg“ an den privaten Kanal
   match:<id> bzw. lobby:<id>. Dann wird sofort nachgeladen. Steht die Verbindung, fragt die App nur noch
   alle 20 s nach (Sicherheitsnetz); fällt sie aus, wieder im alten Takt. */
const RT = {ch:{}, ok:{}, key:'', live:false};
async function rtWatch(topics){
  topics = topics.filter(Boolean);
  const key = topics.join(',');
  if(RT.key === key) return;
  RT.key = key; RT.live = false;
  let sb; try{ ({sb} = await pSb()) }catch(e){ return }
  if(!sb || !sb.channel || RT.key !== key) return;
  for(const t of Object.keys(RT.ch)) if(!topics.includes(t)){ try{ sb.removeChannel(RT.ch[t]) }catch(e){} delete RT.ch[t]; delete RT.ok[t] }
  try{ if(sb.realtime && sb.realtime.setAuth) await sb.realtime.setAuth() }catch(e){}
  const upd = ()=>{ RT.live = RT.key === key && topics.every(t=>RT.ok[t]) };
  for(const t of topics) if(!RT.ch[t]){
    try{
      const c = sb.channel(t, {config:{private:true}});
      c.on('broadcast', {event:'chg'}, ()=>rtNudge());
      c.subscribe(st=>{ RT.ok[t] = st === 'SUBSCRIBED'; upd(); if(st === 'SUBSCRIBED') rtNudge() });
      RT.ch[t] = c;
    }catch(e){}
  }
  upd();
}
let rtT = 0;
function rtNudge(){
  clearTimeout(rtT);
  rtT = setTimeout(()=>{
    if(L && !$('#lobby').classList.contains('hidden')) pLobbyPoll(0);
    else if(L && !$('#mine').classList.contains('hidden')) miPoll(0);
    else if(P && !$('#match').classList.contains('hidden')) pHostPoll(0);
  }, 150);
}
function rtSlow(ms){ return RT.live ? 20000 : ms }
// iPad aus dem Standby: sofort nachsehen, die Verbindung baut sich im Hintergrund neu auf
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') rtNudge() });

function pLobbyStop(){ clearTimeout(lobTimer); lobTimer = 0 }
function pLobbyPoll(d){
  pLobbyStop();
  if(!L || $('#lobby').classList.contains('hidden')) return;
  rtWatch(['match:' + L.id, L.lobby && 'lobby:' + L.lobby.id]);
  lobTimer = setTimeout(async ()=>{
    if(!L || $('#lobby').classList.contains('hidden')) return;
    try{
      const before = L.state, hostBefore = L.lobby && L.lobby.host;
      await pLobbyLoad(L.id);
      if(hostBefore && L.lobby && L.lobby.host !== hostBefore) pHostChanged(L.lobby);
      // Host: sobald es läuft, direkt ins Zählen
      if(pCountsAll() && L.state === 'running'){ const id = L.id; L = null; pLobbyStop(); return pOpen(id) }
      // Mitspieler, der selbst zählt: beim Start direkt in die eigene Zählansicht
      if(L.state === 'running' && before === 'lobby' && pMyDevice()){ pLobbyStop(); return pMineOpen(L.id) }
      // Die Lobby bleibt bestehen: Hat der Host das nächste Spiel angelegt, geht es für alle dorthin.
      if(!L.det && !pIsHost() && L.next){ const n = L.next; pLobbyStop(); L = null; toast('Nächstes Spiel'); return pOpenLobby(n) }
      // Lobby: neues Spiel angelegt (auch wenn ich nicht im alten war, z. B. von der Bank aus)
      if(!L.det && L.lobby && L.lobby.current && L.lobby.current !== L.id && !(pIsHost() && L.state === 'running')){
        const n = L.lobby.current; pLobbyStop(); L = null; return pOpenLobby(n) }
      if(L.state !== before || true) renderLobby();
    }catch(e){ if(e && e.gone) return pGoneExit() /* sonst offline: beim nächsten Durchgang erneut */ }
    pLobbyPoll();
  }, d != null ? d : rtSlow(L.state === 'lobby' ? 3000 : L.state === 'running' && !pIsHost() ? 4000 : !pIsHost() && !L.next ? 5000 : 15000));
}

/* Ergebnis und Bestätigungslage (Karte) plus „Stimmt das Ergebnis?“, wenn ich dran bin */
function pResultHtml(){
  let h = '';
  const ss = L.sets || [];
  const w1 = ss.filter(x=>x.winner_team===1).length, w2 = ss.filter(x=>x.winner_team===2).length;
  h += '<div class="card"><h2>Ergebnis</h2>'
    + '<div class="bigpct">' + w1 + ' : ' + w2 + '</div>'
    + '<p class="center">' + (ss.length ? ss.map(x=>x.score1+':'+x.score2).join(' · ') : '') + '</p>'
    ;
  const rej = (L.confs||[]).filter(c=>c.decision==='reject');
  if(rej.length){
    const who = rej.map(c=>{const p=L.players.find(x=>x.player_id===c.player_id);return p?p.nickname:'Jemand'});
    h += '<p class="hint">Angefochten von ' + esc(who.join(', ')) + '. Das Spiel wird nicht gewertet, '
      + 'bis es korrigiert oder die Anfechtung zurückgezogen ist.</p>';
    const cm = rej.find(c=>c.comment);
    if(cm) h += '<p class="hint">„' + esc(cm.comment) + '“</p>';
  }
  h += '</div>';

  if(pCanDispute()){
    h += '<div class="card"><h2>Stimmt das Ergebnis nicht?</h2>'
      + '<p class="lead">Das Ergebnis zählt schon. Stimmt etwas nicht, fechte es an – bis 2 Stunden nach Spielende.</p>'
      + '<button class="big danger" id="lobDispute">Ergebnis anfechten</button></div>';
  } else if(pHasDisputed()){
    h += '<div class="card"><p class="hint">Du hast das Ergebnis angefochten.</p>'
      + '<button class="big" id="lobUndispute">Anfechtung zurückziehen</button></div>';
  }
  return h;
}

function pMMSS(ms){ const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
/* Dauer des Spiels: erstes bis letztes Tor (falls erfasst), sonst Start bis Ende */
function pDuration(){
  if(L.played_ms > 0) return L.played_ms;
  const g = L.goals || [];
  if(g.length >= 2){ const t = g.map(x=>Date.parse(x.t)); return Math.max(...t) - Math.min(...t) }
  if(L.started_at && L.finished_at){ const d = Date.parse(L.finished_at) - Date.parse(L.started_at); return d > 0 ? d : 0 }
  return 0;
}
/* Namen eines Teams („Anna & Ben“), Rückfall „Team 1“ */
function pTeamLbl(t){
  const pl = ((L && L.players) || []).filter(p=>p.team === t && p.nickname);
  const tn = pl.length === 2 ? tmName(pl[0].player_id, pl[1].player_id) : null;
  return tn ? esc(tn) : pl.length ? pl.map(p=>gName(p.nickname, p.kind)).join(' &amp; ') : 'Team ' + t;
}
/* Positionstausch im Spiel, abgeleitet aus den Torschützen: Trifft A aus „Sturm“, steht der Mitspieler hinten (und umgekehrt).
   Ändert sich diese Aufstellung von einem Tor des Teams zum nächsten, wurde dazwischen getauscht. Ohne Tor kein Hinweis. */
function pSwaps(gs){
  const out = [];
  for(const t of [1, 2]){
    const ps = L.players.filter(p=>p.team === t);
    if(ps.length !== 2) continue;
    let prev = null, prevI = -1;
    gs.forEach((g,i)=>{
      if(g.team !== t || g.own_goal || !g.scorer_position || !ps.some(p=>p.player_id === g.scorer_id)) return;
      const mate = ps.find(p=>p.player_id !== g.scorer_id), opp = g.scorer_position === 'off' ? 'def' : 'off';
      const cur = {off: g.scorer_position === 'off' ? g.scorer_id : mate.player_id, def: g.scorer_position === 'def' ? g.scorer_id : mate.player_id};
      if(prev && prev.off !== cur.off) out.push({team:t, from:prevI, to:i, off:cur.off, def:cur.def});
      prev = cur; prevI = i;
    });
  }
  return out;
}
/* Spielkarte (v3.60.4): je Satz eine Zeitleiste mit Dominanzlinie. Oben Team 1, unten Team 2, ein Ball je Tor an seiner Zeit.
   Die Linie ist der Vorsprung im Satz: abwechselnde Tore halten sie flach in der Mitte, eine Serie zieht sie zur Seite des Teams. */
function pSetChart(gs, set, swaps){
  const idx = []; gs.forEach((g,i)=>{ if(g.set_no === set) idx.push(i) });
  if(idx.length < 2) return '';
  const W = 320, H = 112, x0 = 14, x1 = W - 14, pad = 12, MID = 56;
  const T = idx.map(i=>Date.parse(gs[i].t)), lo = Math.min(...T), hi = Math.max(...T);
  const xs = idx.map((i,k)=> hi > lo ? Math.round(x0 + pad + (T[k] - lo) * (x1 - x0 - 2 * pad) / (hi - lo)) : Math.round(x0 + pad + k * (x1 - x0 - 2 * pad) / Math.max(1, idx.length - 1)));
  const y = tm=> tm === 1 ? 28 : 84;
  const init = id=>{ const p = L.players.find(q=>q.player_id === id); return p ? p.nickname.slice(0, 1).toUpperCase() : '' };
  let d = 0, maxd = 1; const diffs = idx.map(i=>{ d += gs[i].team === 1 ? 1 : -1; maxd = Math.max(maxd, Math.abs(d)); return d });
  const k = 22 / maxd, dy = v=> MID - v * k;
  const pts = [[x0, MID]].concat(diffs.map((v,j)=>[xs[j], dy(v)]), [[x1, dy(diffs[diffs.length - 1])]]);
  let o = '<div class="tlteam t1">' + pTeamLbl(1) + '</div><svg class="tline" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Zeitleiste und Dominanz in Satz ' + set + '">'
    + '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + MID + '" y2="' + MID + '" class="ax"/>'
    + '<polygon class="dom" points="' + pts.map(q=>q.join(',')).join(' ') + ' ' + x1 + ',' + MID + ' ' + x0 + ',' + MID + '"/>'
    + '<polyline class="domln" points="' + pts.map(q=>q.join(',')).join(' ') + '"/>';
  idx.forEach((i,j)=>{
    const g = gs[i], cy = y(g.team), cx = xs[j];   // Tor steht bei dem Team, dem es gutgeschrieben wird (auch Eigentore)
    o += '<line x1="' + cx + '" x2="' + cx + '" y1="' + dy(diffs[j]) + '" y2="' + cy + '" class="st"/>'
      + '<circle cx="' + cx + '" cy="' + cy + '" r="9" class="ball t' + g.team + (g.own_goal ? ' own' : '') + '"/>'
      + '<text x="' + cx + '" y="' + (cy + 3.5) + '" class="ini">' + esc(g.own_goal ? 'E' : init(g.scorer_id)) + '</text>';
  });
  swaps.filter(w=>idx.includes(w.from) && idx.includes(w.to)).forEach(w=>{
    o += '<text x="' + Math.round((xs[idx.indexOf(w.from)] + xs[idx.indexOf(w.to)]) / 2) + '" y="' + (w.team === 1 ? 50 : 68) + '" class="swp">⇄</text>' });
  o += '</svg><div class="tlteam t2">' + pTeamLbl(2) + '</div>';
  // Kennzahlen: längste Serie und Führungswechsel
  let run = 0, best = {t:0, n:0}, last = 0, lead = 0, chg = 0;
  idx.forEach(i=>{ const t = gs[i].team; run = t === last ? run + 1 : 1; last = t; if(run > best.n) best = {t, n:run}; });
  diffs.forEach(v=>{ const l = Math.sign(v); if(l && lead && l !== lead) chg++; if(l) lead = l });
  o += '<p class="tlfacts">' + (best.n >= 2 ? 'Längste Serie: <b>' + best.n + ' Tore in Folge</b> für ' + pTeamLbl(best.t) : 'Tore im Wechsel, keine Serie')
    + (chg ? ' · ' + chg + ' Führungswechsel' : '') + '</p>';
  return o;
}
/* Torverlauf je Satz: eine Zeile je Satz mit Zeitleiste; die einzelnen Tore (Wer, Position, Zwischenstand, Zeit) klappen auf */
function pGoalsCard(){
  const gs = L.goals || [];
  if(L.detail !== 'full') return '<div class="card"><h2>Torverlauf</h2><p class="lead">' + (L.resultOnly ? 'Das Ergebnis wurde direkt eingetragen, ohne Torverlauf und ohne Zeiten.' : 'Nur das Ergebnis wurde erfasst, ohne Torschützen.') + '</p></div>';
  if(!gs.length) return '';
  const nm = id=>{ const p = L.players.find(x=>x.player_id === id); return p ? p.nickname : null };
  let h = '<div class="card"><h2>Torverlauf</h2>';
  const swaps = pSwaps(gs);
  for(const set of [...new Set(gs.map(x=>x.set_no))]){
    const sg = gs.filter(x=>x.set_no === set), t0 = Math.min(...sg.map(x=>Date.parse(x.t))), t1 = Math.max(...sg.map(x=>Date.parse(x.t)));
    const s1 = sg.filter(x=>x.team === 1).length, s2 = sg.length - s1; let a = 0, b = 0;
    h += '<div class="tlset"><div class="blockh">Satz ' + set + ' <small>' + s1 + ':' + s2 + (sg.length > 1 && t1 > t0 ? ' · ' + pMMSS(t1 - t0) + ' min' : '') + '</small></div>'
      + pSetChart(gs, set, swaps)
      + '<details class="tlgoals"' + (L.state === 'running' ? ' open' : '') + '><summary>Tore anzeigen (' + sg.length + ')</summary>';
    for(const g of sg){
      const w = swaps.find(z=>gs[z.to] === g);
      if(w) h += '<div class="swrow">⇄ Positionstausch · ' + (nm(w.off) ? esc(nm(w.off)) : '?') + ' vorne, ' + (nm(w.def) ? esc(nm(w.def)) : '?') + ' hinten</div>';
      if(g.team === 1) a++; else b++;
      const who = g.own_goal ? 'Eigentor' + (nm(g.scorer_id) ? ' ' + esc(nm(g.scorer_id)) : '') : (nm(g.scorer_id) ? esc(nm(g.scorer_id)) : 'Tor Team ' + g.team);
      h += '<div class="mrow"><div><b>' + a + ':' + b + '</b><small>' + who
        + (g.scorer_position && !g.own_goal ? ' · ' + (g.scorer_position === 'def' ? 'Abwehr' : 'Sturm') : '') + '</small></div>'
        + '<span>' + pMMSS(Date.parse(g.t) - t0) + '</span></div>';
    }
    h += '</details></div>';
  }
  return h + '<p class="hint">Die Linie zeigt den Vorsprung im Satz: Sie geht zu dem Team, das gerade vorne liegt. Zeit je Satz ab dem ersten Tor.' + (swaps.length ? ' ⇄ = Positionstausch, erkannt an den Torschützen (zwischen zwei Toren des Teams).' : '') + '</p></div>';
}
/* Kennzahlen des Spiels: Dauer, Datum, Elo (aus der Bilanz-Zwischenablage, wenn da) */
function pFactsCard(){
  let h = '';
  const d = pDuration();
  if(L.finished_at) h += kv('Gespielt', fmtDate(Date.parse(L.finished_at), !L.resultOnly));
  if(L.event) h += kv('Turnier / Anlass', esc(L.event));
  if(d) h += kv(L.played_ms > 0 ? 'Spielzeit' : 'Dauer', pMMSS(d) + ' min' + (L.played_ms > 0 ? ' <small>(ohne Pausen)</small>' : ' <small>(erstes bis letztes Tor)</small>'));
  const bz = typeof BZ !== 'undefined' && BZ.raw ? BZ.raw.find(x=>x.id === L.id) : null;
  if(bz && bz.elo != null && bz.state === 'confirmed') h += kv('Dein Elo', bzSigned(bz.elo));
  return h ? '<div class="card"><h2>Eckdaten</h2>' + h + '</div>' : '';
}

function renderLobby(){
  if(!L) return;
  let topGo = '';
  const host = pIsHost(), ed = pLobCan(), need = L.mode === 'single' ? 1 : 2;
  const det = !!L.det && ['finished','confirmed','disputed','cancelled'].includes(L.state);
  const pos = L.detail === 'full' && L.mode === 'double';
  $('#lobby').classList.toggle('det', det);
  $('#lobTitle').textContent = L.state === 'lobby' ? (L.lobby && L.lobby.table_name ? 'Tischlobby' : 'Spiellobby') : L.state === 'running' ? 'Spiel läuft' : 'Spiel';
  let h = '';
  const rq = pReq(L);
  if(rq) h += '<div class="card todo"><h2>' + (REQ_T[rq.kind] || REQ_T.cancel).h + ' beantragt</h2>'
    + '<p class="lead">' + (rq.mine ? 'Du möchtest' : esc(rq.who) + ' möchte') + ' das Spiel ' + rq.text + '. '
    + (REQ_T[rq.kind] || REQ_T.cancel).i + '</p>'
    + (rq.can ? '<div class="two"><button class="big primary" id="lobReqOk">Zustimmen</button><button class="big" id="lobReqNo">Ablehnen</button></div>'
      : rq.mine ? '<p class="hint">Wartet auf die Zustimmung der Gegenseite.</p><button class="big" id="lobReqBack">Anfrage zurückziehen</button>'
      : '<p class="hint">Darüber entscheidet die Gegenseite.</p>') + '</div>';

  const lob = L.lobby, lhost = pLobHost();
  h = (lob ? lpHead(lob) + pNoteHtml(lob) : pCtxBar(lob)) + h;
  const duel = !!(L.state === 'lobby' && lob && lob.open && lob.q_entry && !det);
  if(duel) h += pDuelCard();
  if(L.state === 'lobby' && lob){
    // Code und QR stehen oben in der Pille (v3.60.2). Allein in der Lobby: groß in der Mitte, danach ein kleiner Hinweis (v3.74)
    h += lpInviteHtml(lob, duel);
  } else if(L.state === 'lobby'){
    if(host && L.code)
      h += '<div class="card codecard"><h2>Code zum Beitreten' + qrBtn(L.code) + '</h2><div class="code">' + esc(L.code) + '</div>'
        + '<p class="hint">Die anderen öffnen die App, tippen auf „Einem Spiel beitreten“ und geben diesen Code ein. '
        + 'Mit dem Start wird er ungültig.</p></div>';
    else if(!host)
      h += '<div class="card"><h2>Du bist dabei</h2><p class="lead">Wer das Spiel angelegt hat, stellt die Teams zusammen und startet.</p></div>';
  } else if(L.state === 'running'){
    const lv = L.live, mt = pMyTeam() || 1, ot = mt === 1 ? 2 : 1;
    const sc = t => t === 1 ? lv.score1 : lv.score2, se = t => t === 1 ? lv.sets1 : lv.sets2;
    h += '<div class="card"><h2>Das Spiel läuft · live</h2>'
      + (lv ? '<div class="miscore">' + miTeamHtml(mt, sc(mt), pMyTeam() ? 'Ihr' : 'Team 1', true)
              + '<i>:</i>' + miTeamHtml(ot, sc(ot), pMyTeam() ? 'Gegner' : 'Team 2', false) + '</div>'
            + '<p class="center hint">' + (L.stw > 1 ? 'Sätze ' + se(mt) + ' : ' + se(ot) + ' · ' : '') + 'Satz ' + (lv.set_no || '') + '</p>'
            + (lv.sets||[]).filter(x=>x.winner_team!=null).map(x=>'<p class="center hint" style="margin:2px 0">Satz ' + x.set_no + ': ' + x.score1 + ':' + x.score2 + '</p>').join('')
          : '<p class="lead">' + esc(pCounterName()) + ' zählt die Tore.</p>')
      + (CLK.id === L.id ? '<p class="center" style="margin:6px 0">' + clkHtml(L.id, !!pMyTeam()) + '</p>' : '')
      + '<p class="hint">Aktualisiert sich alle paar Sekunden.' + (pMyTeam() ? ' Dein Team links.' : '') + '</p></div>';
  } else if(L.state === 'cancelled'){
    h += '<div class="card"><h2>Abgebrochen</h2>'
      + '<p class="lead">Das Spiel wurde abgebrochen, es wird nicht gewertet.</p></div>';
  } else {
    h += pResultHtml();
  }

  if(L.state !== 'lobby' && lob && !det) h += pQueueCard();

  // Mitspieler mit Konto: Wie zähle ich mit? (wer zählt, zählt immer beide Teams)
  if(['lobby','running'].includes(L.state) && pMyTeam()){ pAutoDevice(); h += pDevCard() }

  if(det) h += pGoalsCard() + pFactsCard();
  else if(L.state === 'running' && L.detail === 'full' && (L.goals || []).length) h += pGoalsCard();

  // Lobby-Abend (v3.60): Tisch-Grafik statt Liste; Start, Bank und Mehr gehören dazu
  if(lob) h += lpPitch(duel);
  else {
  // Aufstellung, je Team. Die Art steht dabei, damit jeder vor dem Start weiß, ob es zählt.
  h += '<div class="card"><h2>Aufstellung</h2>';
  if(lob && L.state === 'lobby'){
    const sum = (L.mode === 'single' ? 'Einzel' : 'Doppel') + ' · ' + pRuleShort(L.gps, L.stw, L.rules) + ' · ' + (L.cat === 'casual' ? 'locker' : 'Wertung');
    h += ed
      ? '<button type="button" class="lsum" id="lobSet"><span>⚙</span><b>' + esc(sum) + '</b><small>' + esc(pRotText(lob)) + (L.tbl ? ' · ' + esc(tblLabel(L.tbl, L.tn)) : '') + '</small><i>›</i></button>'
      : '<p class="lsum ro"><b>' + esc(sum) + '</b><small>' + (L.cat === 'casual' ? 'zählt nicht für Wertungen' : 'zählt für die Wertung') + ' · ' + esc(pRotText(lob)) + '</small></p>';
  } else h += ''
    + (L.tbl ? kv('Tisch', esc(tblLabel(L.tbl, L.tn))) : '')
    + kv('Art', L.cat === 'casual' ? 'locker – zählt nicht für Wertungen' : 'Wertung – zählt')
    + kv(L.mode === 'single' ? 'Einzel' : 'Doppel', esc(rlShort(L.gps, L.stw, L.rules)))
    + (lob ? kv('Nächstes Spiel', esc(pRotText(lob)))  : '')
    + (host && L.state === 'lobby' && !lob ? '<button class="big" id="lobRules">Einstellungen ändern</button>' : '');
  for(const t of [1,2]){
    const ps = L.players.filter(p=>p.team===t);
    const tn = ps.length === 2 ? tmName(ps[0].player_id, ps[1].player_id) : null;
    h += '<div class="blockh">Team ' + t + (tn ? ' · ' + esc(tn) : '') + '</div>';
    for(const p of ps){
      h += '<div class="lrow"><b' + (p.kind === 'account' && !p.deleted_at ? ' class="plink" data-prof="' + p.player_id + '" data-nick="' + esc(p.nickname) + '"' : '') + '>' + esc(p.nickname) + (p.is_host ? ' <small>zählt</small>' : '')
        + (p.device && !p.is_host ? '<span class="ldev">📱 ' + pDevText(p.device) + '</span>' : '') + '</b>';
      if(host && L.state === 'lobby'){
        if(pos) h += '<button class="lbtn" data-pos="' + p.player_id + '">'
          + (p.position === 'def' ? 'Abwehr' : 'Sturm') + '</button>';
        h += '<button class="lbtn" data-team="' + p.player_id + '" aria-label="In Team ' + (t === 1 ? 2 : 1) + ' wechseln">→ Team ' + (t === 1 ? 2 : 1) + '</button>';
        if(!p.is_host || lob) h += '<button class="lbtn del" data-rm="' + p.player_id + '" aria-label="' + (p.is_host ? 'Ich setze aus' : 'Entfernen') + '">✕</button>';
      } else if(pos){
        h += '<span class="lpos">' + (p.position === 'def' ? 'Abwehr' : 'Sturm') + '</span>';
      }
      h += '</div>';
    }
    for(let i = ps.length; i < need; i++){
      h += '<div class="lrow empty"><b>Noch frei</b>'
        + (host && L.state === 'lobby' ? '<button class="lbtn" data-guest="' + t + '">Gast einsetzen</button>'
                                       : '<span class="lpos">wartet</span>') + '</div>';
    }
  }
  const benched = lob ? lob.members.filter(m=>m.present && !L.players.some(p=>p.player_id === m.player_id)).length : 0;
  if(lob && ed && L.state === 'lobby' && (benched || lob.games.length))
    h += '<button class="big" id="lobSuggest">↻ Aufstellung vorschlagen</button>';
  h += '</div>';
  }

  if(L.state === 'lobby' && lob){
    if(lob && !det) h += pQueueCard() + pEveningCard();
  } else if(L.state === 'lobby'){
    const full = [1,2].every(t=>L.players.filter(p=>p.team===t).length === need);
    const posOk = !pos || [1,2].every(t=>{
      const ps = L.players.filter(p=>p.team===t);
      return ps.filter(p=>p.position==='off').length === 1 && ps.filter(p=>p.position==='def').length === 1;
    });
    if(duel){ /* „Los!“ steht oben in der Herausforderung */ }
    else if(ed){
      h += '<button class="big primary" id="lobStart"' + (full && posOk ? '' : ' disabled') + '>Spiel starten</button>';
      if(!full) h += '<p class="hint">Es fehlen noch Mitspieler. Du kannst freie Plätze auch mit Gästen auffüllen.</p>';
      else if(!posOk) h += '<p class="hint">Je Team werden einmal Sturm und einmal Abwehr gebraucht.</p>';
      h += lob ? '' : '<button class="big danger" id="lobCancel">Lobby abbrechen</button>';
    } else if(pMyTeam() && !duel){
      h += '<button class="big" id="lobLeave">' + (lob ? 'Auf die Bank' : 'Spiel verlassen') + '</button>';
    }
    if(lob && !det) h += pQueueCard() + pBenchCard() + pEveningCard();
  } else {
    if(lob && !det) h += pEveningCard();
    if(!det && ['finished','confirmed','disputed'].includes(L.state) && (pMyTeam() || L.lobby) && !(L.lobby && !L.lobby.open)){
      // v3.85: Der Weg weiter steht ganz oben, nicht erst nach dem Scrollen
      if(L.next) topGo = '<button class="big primary" id="lobGoNext">Zum nächsten Spiel</button>';
      else if(pLobHost()) topGo = '<button class="big primary" id="lobNext">Zurück zur Lobby</button>';
    }
    if((pIsHost() || pMyTeam()) && ['finished','confirmed','disputed'].includes(L.state)){
      const left = pFixLeft();
      if(left > 0){
        h += '<button class="big" id="lobFix">Ergebnis korrigieren</button>'
          + '<p class="hint">Noch ' + left + ' Minute' + (left===1?'':'n') + ' lang möglich. '
          + 'Danach ist das Ergebnis endgültig.</p>';
      } else {
        h += '<p class="hint">Die Korrekturzeit von 2 Stunden ist abgelaufen – das Ergebnis ist endgültig.</p>';
      }
    }
    if(pMyTeam() && !rq){
      if(L.state === 'running') h += '<button class="big" id="lobAbort">Abbruch beantragen</button>';
      // Löschen: jeder Mitspieler beantragt, die Gegenseite stimmt zu (v3.66)
      if(['finished','confirmed','disputed'].includes(L.state)) h += '<button class="big danger" id="lobDel">Spiel löschen</button>';
    }
    // Admin (v3.83): jedes beendete Spiel löschen, ohne Zeitlimit und Zustimmung
    if(typeof BB !== 'undefined' && BB.admin && ['finished','confirmed','disputed'].includes(L.state))
      h += '<button class="big danger" id="lobAdmDel">Als Admin löschen</button><p class="hint">Ohne Zeitlimit und ohne Zustimmung der Mitspieler. Bilanz und Elo rechnen neu.</p>';
    h += !det && !lob && pIsHost() && ['finished','confirmed','disputed'].includes(L.state) && !L.next
      ? '<button class="big danger" id="lobBack">Lobby schließen</button>'
      : '<button class="big" id="lobBack">Zurück</button>';
  }
  if(lob && lob.open && !det){
    const meAcc = PL.me && lob.members.some(m=>m.player_id === PL.me.id && m.present && m.kind === 'account');
    let mh = '';
    if(ed && L.state === 'lobby'){
      if(lpHere(lob) > need * 2 || lob.games.length) mh += '<button class="big" id="lobSuggest">↻ Aufstellung vorschlagen</button>';
    }
    if(meAcc && lob.host !== PL.me.id) mh += '<button class="big lpset" id="lobClaim">📱 Ich zähle<small>Jetzt zählt ' + esc(pLobCounter(lob)) + '. Danach zählt dieses Handy beide Teams.</small></button>';
    else if(meAcc) mh += '<p class="hint">📱 Dieses Handy zählt beide Teams. Jeder kann mit „Ich zähle“ übernehmen.</p>';
    const others = lob.members.some(m=>m.present && PL.me && m.player_id !== PL.me.id);
    // Leitplanke 10.12.: niemand beendet den Abend für alle – Schließen nur, wer als Letzter da ist
    // Am Tisch (v3.67) gibt es kein Schließen: die Lobby läuft bis 6:00 und beginnt dann frisch
    if(meAcc && !others && !lob.table) mh += '<button class="big danger" id="lobClose">Lobby schließen</button>';
    if(mh) h += '<details class="lpmore"><summary>Mehr</summary>' + mh + '</details>';
    // Verlassen steht offen da, nicht unter „Mehr“. Am Tisch kann auch der Einzige gehen: die Lobby läuft bis 6:00 weiter (v3.72)
    if(!(L.state === 'running' && pMyTeam()) && (!lhost || others || lob.table))
      h += '<button class="big" id="lobGone">' + 'Verlassen</button>';
  } else if(lob && !det) h += '<p class="hint center">Diese Lobby ist geschlossen.</p>';
  if(topGo) h = '<div class="topgo">' + topGo + '</div>' + h;
  $('#lobBody').innerHTML = h;

  const on = (id, fn)=>{ const e = $('#'+id); if(e) e.onclick = fn };
  on('lobStart', pStartMatch);
  on('lobFill', lpFill);
  on('lobCancel', pCancelLobby);
  on('lobLeave', pLeaveMatch);
  on('lobNewCode', pLobNewCode);
  on('lobClose', ()=>pLobClose(L.lobby.id));
  on('lobGone', pLobGone);
  on('lobClaim', pLobClaim);
  on('lobBack', async ()=>{
    if(L.det){ const b = PDET.back || 'play'; L = null; pLobbyStop(); PDET = {id:null, back:'play'}; if(b === 'rank'){ show('rank'); renderBilanz(); return } return go(b) }
    if(!L.lobby && pIsHost() && ['finished','confirmed','disputed'].includes(L.state) && !L.next && !await pAskCloseLobby()) return;
    L = null; pLobbyStop(); go('play') });
  on('lobUndispute', ()=>pConfirm('ok'));
  on('lobDispute', ()=>pConfirm('reject'));
  on('lobFix', pReopen);
  on('lobFixReq', ()=>pEndRequest(L.id, 'reopen', L));
  on('lobNext', ()=>pNext(L.id));
  on('lobGoNext', ()=>{ const n = L.next; pLobbyStop(); L = null; pOpenLobby(n) });
  on('lobRules', pEditRulesLobby);
  on('lobRot', pLobRot);
  on('lobSet', pLobSettings);
  on('lobBook', ()=>{ const lb = L && L.lobby; if(lb && lb.table && typeof tsOpen === 'function') tsOpen({id:lb.table, name:lb.table_name}, null, 'stats') });
  on('lobGroup', pLobGroup);
  on('lobSuggest', ()=>pLobSuggest());
  on('lobCount', ()=>pMineOpen(L.id));
  on('lobAbort', ()=>pEndRequest(L.id, 'cancel', L));
  on('lobDel', ()=>pEndRequest(L.id, 'delete', L));
  on('lobAdmDel', async ()=>{
    if(!await ask('Das Spiel ist danach für alle weg, auch aus Bilanz und Elo. Das lässt sich nicht rückgängig machen.', {title:'Spiel endgültig löschen?', ok:'Löschen', danger:true})) return;
    try{ const {sb} = await pSb(); const {error} = await sb.rpc('admin_delete_match', {p_match:L.id}); if(error) throw error;
      toast('Spiel gelöscht'); const back = PDET.back || 'play'; PDET = {id:null, back:'play'}; L = null; go(back); if(back === 'play') renderPlayHome() }
    catch(e){ toast(errText(e, 'Löschen nicht möglich')) }
  });
  on('lobReqOk', ()=>pEndAnswer(L.id, true));
  on('lobReqNo', ()=>pEndAnswer(L.id, false));
  on('lobReqBack', ()=>pEndAnswer(L.id, false));
  document.querySelectorAll('#lobDev [data-dev]').forEach(b=>b.onclick = ()=>pSetDevice(b.dataset.dev || null));
  on('lobCode', ()=>lpCodeDlg());
  on('lpInvQr', ()=>lpCodeDlg());
  on('lpHintOff', ()=>{ S.lobQrHint = true; saveS(); renderLobby() });
  lpInviteQr();
  on('lobNoteOk', e=>{ try{ localStorage.setItem('kt_note_' + L.lobby.id, e.currentTarget.dataset.at) }catch(x){} renderLobby() });
  qWire();
}
async function pEditRulesLobby(){
  if(!L) return;
  const ch = await rlEditDialog({mode:L.mode, detail:L.detail, gps:L.gps, stw:L.stw, cat:L.cat, rules:L.rules, state:'lobby', tbl:L.tbl, tn:L.tn});
  if(!ch) return;
  const tb = ch._tbl; delete ch._tbl;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('update_match_rules', Object.assign({p_match:L.id}, ch));
    if(error) throw error;
    if(tb){
      const r = await sb.rpc('set_match_table', {p_match:L.id, p_table:tb.t, p_name:tb.t === 'other' ? (tb.n || null) : null});
      if(r.error) throw r.error;
      if(tb.t){ S.tbl = {t:tb.t, n:tb.n || ''}; saveS(); if(typeof tblRefresh === 'function') tblRefresh() }   // nächstes Spiel/Training: derselbe Tisch
    }
    // Zuletzt benutzt: das nächste „Spiel starten“ beginnt mit diesen Einstellungen
    const c = PL.cfg;
    if(ch.p_mode) c.mode = ch.p_mode; if(ch.p_category) c.cat = ch.p_category;
    c.detail = ch.p_detail; c.gps = ch.p_gps; c.stw = ch.p_stw;
    c.winBy = ch.p_win_by; c.scope = ch.p_scope; c.cap = ch.p_cap; c.draw = ch.p_draw_at != null;
    savePL();
    await pLobbyLoad(L.id); renderLobby(); toast('Geändert');
  }catch(e){ toast(errText(e, 'Nicht geändert')) }
}

/* Gruppe der Lobby (v3.47): früher beim Anlegen gewählt, jetzt in der Lobby */
async function pLobGroup(){
  const lob = L && L.lobby; if(!lob) return;
  const list = [{id:null, name:'Keine Gruppe'}].concat(PL.groups || []);
  let sel = lob.group || null;
  const v = await dlg('<h3 class="dtitle">Gruppe</h3><p class="dmsg">Mit Gruppe erscheinen die Spiele dort, und ihre Gäste stehen zur Auswahl.</p>'
    + '<div class="rotopts">' + list.map(g=>'<button type="button" class="rotopt' + ((g.id || null) === sel ? ' on' : '') + '" data-g="' + (g.id || '') + '"><b>' + esc(g.name) + '</b></button>').join('') + '</div>',
    [{t:'Übernehmen', v:true, cls:'primary'}, {t:'Abbrechen', v:null, cancel:true}],
    o=>o.querySelectorAll('[data-g]').forEach(b=>b.onclick = ()=>{ sel = b.dataset.g || null; o.querySelectorAll('[data-g]').forEach(x=>x.classList.toggle('on', x === b)) }));
  if(!v) return;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('lobby_set_group', {p_lobby:lob.id, p_group:sel});
    if(r.error) throw r.error;
    PL.cfg.group = sel; PL.groupGuests = null; savePL();
    if(sel) grLoadGuestsFor(sel).catch(()=>{});
    await pLobbyLoad(L.id); renderLobby(); toast('Gespeichert');
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
}

$('#lobBody').addEventListener('click', async e=>{
  const bb = e.target.closest('[data-seat],[data-out],[data-ban]');
  if(bb && L && L.lobby && pLobHost()){
    try{
      const {sb} = await pSb();
      let r;
      if(bb.dataset.seat){
        r = await sb.rpc('lobby_seat', {p_match:L.id, p_player:bb.dataset.seat, p_team:+bb.dataset.st});
      }
      else {
        const pid = bb.dataset.out || bb.dataset.ban, ban = !!bb.dataset.ban;
        const nm = (L.lobby.members.find(m=>m.player_id === pid) || {}).nickname || '';
        if(!await ask(ban ? nm + ' fliegt raus und kommt mit diesem Code nicht wieder rein. Erzeuge danach am besten einen neuen Code.'
                          : nm + ' ist dann nicht mehr in der Lobby. Mit dem Code kann er jederzeit wiederkommen.',
          {title: ban ? 'Sperren?' : 'Aus der Lobby nehmen?', ok: ban ? 'Sperren' : 'Rausnehmen', danger:ban})) return;
        r = await sb.rpc('lobby_remove', {p_lobby:L.lobby.id, p_player:pid, p_ban:ban});
      }
      if(r.error) throw r.error;
      await pLobbyLoad(L.id); renderLobby();
    }catch(err){ toast(errText(err, 'Nicht möglich')) }
    return;
  }
  const b = e.target.closest('[data-team],[data-pos],[data-rm],[data-guest]');
  if(!b || !L || !pIsHost() || L.state !== 'lobby') return;
  try{
    const {sb} = await pSb();
    if(b.dataset.team){
      const p = L.players.find(x=>x.player_id===b.dataset.team);
      const r = await sb.from('match_players').update({team: p.team === 1 ? 2 : 1})
        .eq('match_id', L.id).eq('player_id', p.player_id);
      if(r.error) throw r.error;
    } else if(b.dataset.pos){
      const p = L.players.find(x=>x.player_id===b.dataset.pos);
      const r = await sb.from('match_players').update({position: p.position === 'off' ? 'def' : 'off'})
        .eq('match_id', L.id).eq('player_id', p.player_id);
      if(r.error) throw r.error;
    } else if(b.dataset.rm){
      if(L.lobby && PL.me && b.dataset.rm === PL.me.id){
        const r = await sb.rpc('leave_match', {p_match:L.id});
        if(r.error) throw r.error;
        toast('Du sitzt auf der Bank');
      } else {
        const r = await sb.from('match_players').delete()
          .eq('match_id', L.id).eq('player_id', b.dataset.rm);
        if(r.error) throw r.error;
      }
    } else if(b.dataset.guest){
      const g = await pLobbyPickGuest();
      if(!g) return;
      const t = +b.dataset.guest;
      const taken = L.players.filter(p=>p.team===t).map(p=>p.position);
      const r = await sb.from('match_players').insert({match_id:L.id, player_id:g.id, team:t,
        position: (L.detail==='full'&&L.mode==='double') ? (taken.includes('off') ? 'def' : 'off') : null});
      if(r.error) throw r.error;
    }
    await pLobbyLoad(L.id); renderLobby();
  }catch(err){ toast(errText(err, 'Änderung nicht möglich')) }
});

/* Gast für einen freien Platz wählen – wie beim direkten Spiel, aber ohne feste Plätze */
async function pLobbyPickGuest(){
  const drin = L.players.map(p=>p.player_id).concat(qOf(L.lobby).flatMap(e=>e.players.map(p=>p.id)));
  const list = PL.guests.filter(g=>!drin.includes(g.id));
  if(!list.length) return await pAddGuest();   // noch keine Gäste: gleich anlegen, ohne Zwischenschritt
  const rows = list.length
    ? list.map(p=>'<button class="pickrow" data-pid="'+p.id+'">'+esc(p.nickname)+'<small>Gast</small></button>').join('')
    : '<p class="dmsg">Kein freier Gast. Leg einen neuen an.</p>';
  let chosen = null;
  const v = await dlg('<h3 class="dtitle">Gast einsetzen</h3><div class="picklist">' + rows + '</div>',
    [{t:'Neuer Gast', v:'new', cls:'primary'}, {t:'Abbrechen', v:null, cancel:true}],
    o => o.addEventListener('click', ev=>{
      const b = ev.target.closest('[data-pid]'); if(!b) return;
      chosen = b.dataset.pid; o.querySelector('.dbtns [data-i="1"]').click();
    }));
  if(chosen) return PL.guests.find(g=>g.id===chosen);
  if(v === 'new') return await pAddGuest();
  return null;
}

async function pStartMatch(){
  if(!L || pBusy) return; pBusy = true;
  const b = $('#lobStart'); if(b) b.disabled = true;
  try{
    ensureAudio();
    const {sb} = await pSb();
    const {error} = await sb.rpc('start_match', {p_match:L.id});
    if(error) throw error;
    const id = L.id, host = pCountsAll(); L = null; pLobbyStop();
    await (host ? pOpen(id) : pOpenLobby(id));
  }catch(e){ toast(errText(e, 'Start nicht möglich')); if(b) b.disabled = false }
  finally{ pBusy = false }
}

/* Warnung vor dem Schließen */
function pAskCloseLobby(){
  return ask('Die Lobby ist dann für alle zu, der Code gilt nicht mehr. Für den nächsten Abend legst du eine neue an. Gespielte Spiele und die Abend-Statistik bleiben erhalten.',
    {title:'Lobby schließen?', ok:'Lobby schließen', cancel:'Zurück', danger:true});
}

/* ---------- Lobby-Abend ---------- */
/* v3.66: kein Host mehr. In der Lobby darf jeder mit Konto alles. „host“ heißt nur noch: dieses Handy zählt beide Teams. */
function pLobCan(){ return !!(L && PL.me && (L.lobby ? L.lobby.open !== false && L.lobby.members.some(m=>m.player_id === PL.me.id && m.present && m.kind === 'account') : L.host === PL.me.id)) }
function pLobHost(){ return pLobCan() }
function pCounterName(){
  const id = L && L.host, m = L && (L.players.find(x=>x.player_id === id) || (L.lobby && L.lobby.members.find(x=>x.player_id === id)));
  return m ? m.nickname : 'Jemand';
}
function pLobCounter(lob){ const m = lob.members.find(x=>x.player_id === lob.host); return m ? m.nickname : 'niemand' }
/* Hinweis „Basti hat geändert: …“ – für alle außer dem, der geändert hat, bis „OK“ */
function pNoteHtml(lob){
  const n = lob && lob.note; if(!n || !PL.me || n.by === PL.me.id) return '';
  let seen = ''; try{ seen = localStorage.getItem('kt_note_' + lob.id) || '' }catch(e){}
  if(seen === n.at) return '';
  return '<div class="lpnote" role="status"><span>✎ <b>' + esc(n.nickname || 'Jemand') + '</b> hat geändert: ' + esc(n.text) + '</span>'
    + '<button type="button" class="link" id="lobNoteOk" data-at="' + esc(n.at) + '">OK</button></div>';
}
function pBenchCard(){
  const lob = L.lobby, lhost = pLobHost(), need = L.mode === 'single' ? 1 : 2;
  const inGame = id => L.players.some(p=>p.player_id === id);
  const bench = lob.members.filter(m=>m.present && !inGame(m.player_id));
  const free = t => L.players.filter(p=>p.team === t).length < need;
  const here = lob.members.filter(m=>m.present).length;
  if(!bench.length && L.state === 'lobby') return '';   // niemand wartet: keine leere Bank-Karte
  let h = '<div class="card"><h2>Lobby · ' + here + ' da</h2>';
  if(lob.code && L.state !== 'lobby') h += kv('Code', esc(lob.code));
  h += '<div class="blockh">Bank</div>';
  if(!bench.length) h += '<p class="hint">Niemand auf der Bank.</p>';
  for(const m of bench){
    h += '<div class="lrow"><b>' + esc(m.nickname) + (m.player_id === lob.host ? ' <small>zählt</small>' : '')
      + (m.kind === 'guest' ? ' <small>Gast</small>' : '') + '</b>';
    if(lhost){
      if(L.state === 'lobby') for(const t of [1,2]) if(free(t))
        h += '<button class="lbtn" data-seat="' + m.player_id + '" data-st="' + t + '">→ Team ' + t + '</button>';
      if(!PL.me || m.player_id !== PL.me.id){
        h += '<button class="lbtn del" data-out="' + m.player_id + '" aria-label="Aus der Lobby nehmen">✕</button>';
      }
    }
    h += '</div>';
  }
  if(lhost && L.state === 'lobby') h += '<p class="hint">✕ im Spiel setzt jemanden auf die Bank. ✕ auf der Bank nimmt ihn aus der Lobby.</p>';
  return h + '</div>';
}
/* Abend-Tabelle: aus den gespielten Spielen der Lobby gerechnet */
function pEveningStats(lob){
  const st = {}, name = id => ((lob.members.find(m=>m.player_id === id) || {}).nickname) || '?';
  for(const g of lob.games){
    const w1 = g.sets.filter(s=>s.w === 1).length, w2 = g.sets.filter(s=>s.w === 2).length;
    const g1 = g.sets.reduce((a,s)=>a + s.s1, 0), g2 = g.sets.reduce((a,s)=>a + s.s2, 0);
    for(const p of g.players){
      const r = st[p.id] || (st[p.id] = {id:p.id, n:name(p.id), k:((lob.members.find(m=>m.player_id === p.id) || {}).kind), g:0, w:0, d:0, l:0, f:0, a:0, run:0, best:0});
      const mine = p.team === 1 ? w1 : w2, oth = p.team === 1 ? w2 : w1;
      r.g++; r.f += p.team === 1 ? g1 : g2; r.a += p.team === 1 ? g2 : g1;
      if(mine > oth){ r.w++; r.run++; r.best = Math.max(r.best, r.run) } else { mine === oth ? r.d++ : r.l++; r.run = 0 }
    }
  }
  return Object.values(st).sort((a,b)=>b.w - a.w || (b.f - b.a) - (a.f - a.a) || a.l - b.l || a.n.localeCompare(b.n));
}
function pEveningCard(){
  const lob = L.lobby; if(!lob.games.length) return '';
  const rows = pEveningStats(lob), top = rows[0];
  const streak = rows.slice().sort((a,b)=>b.best - a.best)[0];
  let h = '<div class="card"><h2>' + (lob.table ? 'Heute' : 'Abend') + ' · ' + lob.games.length + ' Spiel' + (lob.games.length === 1 ? '' : 'e') + '</h2>';
  if(top && top.w) h += '<p class="lead">👑 ' + esc(top.n) + ' führt mit ' + top.w + ' Sieg' + (top.w === 1 ? '' : 'en') + '</p>';
  h += '<div class="evtab"><div class="evh"><span>Spieler</span><span>S-U-N</span><span>Tore</span></div>';
  for(const r of rows) h += '<div class="evr"><span>' + gName(r.n, r.k) + '</span><span>' + r.w + '-' + r.d + '-' + r.l + '</span><span>'
    + r.f + ':' + r.a + '</span></div>';
  h += '</div>';
  if(streak && streak.best >= 2) h += '<p class="hint">Längste Siegesserie: ' + esc(streak.n) + ' (' + streak.best + ' in Folge)</p>';
  return h + '</div>';
}
async function pLobNewCode(){
  if(!await ask('Der alte Code gilt sofort nicht mehr. Wer schon drin ist, bleibt drin.', {title:'Neuen Code erzeugen?', ok:'Neuer Code'})) return;
  try{ const {sb} = await pSb(); const r = await sb.rpc('lobby_new_code', {p_lobby:L.lobby.id}); if(r.error) throw r.error;
    await pLobbyLoad(L.id); renderLobby(); toast('Neuer Code: ' + r.data) }
  catch(e){ toast(errText(e, 'Nicht möglich')) }
}
async function pLobClose(lobbyId){
  if(!await pAskCloseLobby()) return false;
  try{ const {sb} = await pSb(); const r = await sb.rpc('lobby_close', {p_lobby:lobbyId}); if(r.error) throw r.error }
  catch(e){ toast(errText(e, 'Nicht möglich')); return false }
  ACT_LOB = null; toast('Lobby geschlossen'); $('#msummary').classList.add('hidden');
  if(P) pClose(); L = null; pLobbyStop(); go('play'); return true;
}
function pHostChanged(lob){
  const m = lob.members.find(x=>x.player_id === lob.host);
  toast(PL.me && lob.host === PL.me.id ? 'Du zählst jetzt für beide Teams' : (m ? m.nickname : 'Jemand') + ' zählt jetzt');
}
/* „Ich zähle“ (v3.66): sofort, ohne Antrag. Läuft gerade ein Spiel, geht es direkt ins Zählen. */
async function pLobClaim(){
  if(!L || !L.lobby) return;
  const playing = L.players.some(p=>PL.me && p.player_id === PL.me.id);
  if(playing && L.state === 'running'){   // Mitspielerin: „Alle zählen“ (count_mode)
    if(!pOtherCounter() && !await ask(pLobCounter(L.lobby) + ' zählt dann nicht mehr, dein Handy zählt alle.', {title:'Zählen übernehmen?', ok:'Ich zähle'})) return;
    return pCountMode(true);
  }
  try{ const {sb} = await pSb(); const r = await sb.rpc('lobby_claim', {p_lobby:L.lobby.id}); if(r.error) throw r.error;
    toast('Du zählst jetzt für beide Teams') }
  catch(e){ return toast(errText(e, 'Nicht möglich')) }
  if(!L) return;
  await pLobbyLoad(L.id).catch(()=>{});
  if(L.state === 'running' && pCountsAll()){ const n = L.id; wake(false); miStop(); pLobbyStop(); L = null; return pOpen(n) }
  renderLobby();
}
/* Wer zählt und es nicht mehr tut (jemand hat übernommen): zurück in die Lobby */
async function pHostLobbyCheck(lob){
  if(!P || !lob || !PL.me) return;
  if(lob.host !== PL.me.id){ pHostChanged(lob); const n = lob.current || P.id; pClose(); return pOpenLobby(n) }
}

async function pLobGone(){
  const lh = L.lobby && PL.me && L.lobby.host === PL.me.id;
  const tbl = !!(L.lobby && L.lobby.table);
  if(!await ask((lh ? 'Das Zählen geht an den, der am längsten in der Lobby ist. ' + (tbl ? '' : 'Ist niemand mehr da, schließt die Lobby. ') : '')
      + (tbl ? 'Du bist dann nicht mehr in der Lobby am Tisch und wirst nicht mehr eingesetzt. Über „An einem Tisch spielen“ kommst du jederzeit wieder rein.'
             : 'Du bist dann nicht mehr in der Lobby und wirst nicht mehr eingesetzt. Mit dem Code kommst du jederzeit wieder rein.'),
    {title:'Lobby verlassen?', ok:'Verlassen'})) return;
  try{ const {sb} = await pSb(); const r = await sb.rpc('lobby_remove', {p_lobby:L.lobby.id}); if(r.error) throw r.error }
  catch(e){ return toast(errText(e, 'Nicht möglich')) }
  ACT_LOB = null; toast('Bis zum nächsten Mal'); L = null; pLobbyStop(); go('play');
}
async function pCancelLobby(){
  if(!L) return;
  if(L.lobby) return pLobClose(L.lobby.id);
  if(!await ask('Die Lobby wird geschlossen, der Code gilt nicht mehr. Beigetretene Mitspieler sind wieder raus.',
    {title:'Lobby schließen?', ok:'Lobby schließen', cancel:'Zurück', danger:true})) return;
  try{ const {sb} = await pSb(); const r = await sb.rpc('request_end', {p_match:L.id, p_kind:'cancel'}); if(r.error) throw r.error }
  catch(e){ toast(errText(e, 'Nicht möglich')); return }
  L = null; pLobbyStop(); go('play');
}

async function pLeaveMatch(){
  if(!L) return;
  const lob = !!L.lobby;
  if(!await ask(lob ? 'Du setzt dieses Spiel aus und bleibst in der Lobby.' : 'Du bist dann nicht mehr Teil dieses Spiels.',
    {title: lob ? 'Pause machen?' : 'Spiel verlassen?', ok: lob ? 'Pause machen' : 'Verlassen'})) return;
  try{ const {sb} = await pSb(); const {error} = await sb.rpc('leave_match', {p_match:L.id}); if(error) throw error }
  catch(e){ toast(errText(e, 'Nicht möglich')); return }
  if(lob){ await pLobbyLoad(L.id).catch(()=>{}); renderLobby(); toast('Du sitzt auf der Bank'); return }
  L = null; pLobbyStop(); go('play');
}

/* ---------- Anfechten und korrigieren ---------- */

async function pConfirm(decision){
  if(!L || pBusy) return;
  let comment = null;
  if(decision === 'reject'){
    const v = await askText('Was stimmt nicht?',
      {placeholder:'z. B. „war 5:4“', max:200, ok:'Anfechten',
       hint:'Die anderen sehen deinen Hinweis. Das Spiel zählt nicht, bis es korrigiert ist. Korrigieren kann jeder Mitspieler bis 2 Stunden nach Spielende. Das Feld darf leer bleiben.'});
    if(v === null) return;
    comment = v.trim() || null;
  } else {
    if(!await ask('Das Spiel zählt dann wieder für die Wertung.',
      {title:'Anfechtung zurückziehen?', ok:'Zurückziehen'})) return;
  }
  pBusy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('confirm_match',
      {p_match:L.id, p_decision:decision, p_comment:comment});
    if(error) throw error;
    await pLobbyLoad(L.id); renderLobby();
    toast(decision === 'ok' ? 'Anfechtung zurückgezogen' : 'Angefochten'); TODO.at = 0;
  }catch(e){ toast(errText(e, 'Nicht übernommen')) }
  finally{ pBusy = false }
}

/* Korrigieren heißt: Spiel wieder aufnehmen und mit den normalen Mitteln ändern.
   rev zählt dabei hoch, alle Bestätigungen der alten Fassung verfallen. */
async function pReopen(){
  const id = L ? L.id : (P ? P.id : null);
  if(!id || pBusy) return;
  if(!await ask('Das Spiel läuft dann wieder und du kannst Tore zählen oder zurücknehmen. '
    + 'Eine Anfechtung der alten Fassung verfällt.',
    {title:'Ergebnis korrigieren?', ok:'Korrigieren'})) return;
  pBusy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('reopen_match', {p_match:id});
    if(error) throw error;
    L = null; pLobbyStop();
    $('#msummary').classList.add('hidden');
    await pOpen(id);
  }catch(e){ toast(errText(e, 'Korrektur nicht möglich')) }
  finally{ pBusy = false }
}

/* Karte auf dem Spiel-Bildschirm: Spiele, die auf mein Wort warten.
   Bedingung bewusst einfach gehalten: beendet oder strittig, ich bin nicht der
   Host, und ich habe mich zu dieser Fassung noch nicht geäußert. Ob es meine
   Bestätigung wirklich noch braucht, entscheidet der Server. */
/* Was wartet auf mich? {offen: Ergebnisse zu bestätigen, anf: Abbruch-/Löschanfragen} */
async function pTodoFetch(){
  const {sb} = await pSb();
  const ids = await pMyMatchIds(sb);
  if(!ids.length) return {offen:[], anf:[]};
  const offen = [];   // v3.84: nichts mehr zu bestätigen
  // Anfragen der Gegenseite (Abbrechen/Löschen). Ob ich wirklich zustimmen darf, sagt der Lobby-Bildschirm.
  const rq = await sb.from('matches').select('id,mode,state,end_req,end_req_by,end_req_at')
    .in('id', ids).not('end_req', 'is', null).limit(10);
  const anf = (rq.data||[]).filter(m=>m.end_req_by !== PL.me.id && !offen.some(o=>o.id === m.id));
  return {offen, anf};
}

/* Lobby kurz verlassen: Auf allen anderen Reitern steht oben „Zurück zur Lobby“. */
let ACT_LOB = null;   // {match} der Lobby, in der ich gerade bin
function lobBarShow(){
  const b = $('#lobBar'); if(!b) return;
  const scr = curScreen();
  const on = !!ACT_LOB && pLoggedIn() && !['lobby','match','mine','train'].includes(scr);
  b.classList.toggle('hidden', !on);
}
document.addEventListener('click', e=>{ if(e.target.closest('#lobBar') && ACT_LOB) pOpenLobby(ACT_LOB.match) });

/* Dauerhafter Hinweis ganz oben, auf jedem Reiter: hier wartet etwas auf dich. */
const TODO = {n:0, ids:[], at:0, busy:false};
async function todoBarUpdate(force){
  const bar = $('#todoBar'); if(!bar) return;
  const scr = curScreen();
  if(!pLoggedIn()){ bar.classList.add('hidden'); return }
  if(!PL.me && !TODO.busy){ TODO.busy = true; try{ await pLoadMe() }catch(e){} TODO.busy = false }
  if(!PL.me || ['match','mine','train','lobby','summary'].includes(scr)){ bar.classList.add('hidden'); return }
  if(!force && Date.now() - TODO.at < 20000){ todoBarShow(); return }
  if(TODO.busy) return;
  TODO.busy = true;
  try{
    const {offen, anf} = await pTodoFetch();
    TODO.ids = offen.map(m=>m.id).concat(anf.map(m=>m.id)); TODO.n = TODO.ids.length;
    TODO.kinds = {offen:offen.length, anf:anf.length}; TODO.at = Date.now();
  }catch(e){ /* offline: letzten Stand stehen lassen */ }
  finally{ TODO.busy = false }
  todoBarShow();
}
function todoBarShow(){
  const bar = $('#todoBar'); if(!bar) return;
  const scr = curScreen();
  if(!TODO.n || ['match','mine','train','lobby','summary'].includes(scr)){ bar.classList.add('hidden'); return }
  const k = TODO.kinds || {offen:TODO.n, anf:0};
  bar.innerHTML = '<b>' + (k.anf ? k.anf + (k.anf === 1 ? ' Anfrage' : ' Anfragen') + ' offen' : '') + '</b><span>Jetzt ansehen ›</span>';
  bar.classList.remove('hidden');
}
document.addEventListener('click', e=>{
  const bar = e.target.closest('#todoBar'); if(!bar) return;
  if(TODO.ids.length === 1) pOpenMatch(TODO.ids[0]);
  else { go('play'); setTimeout(()=>{ const t = $('#pTodo'); if(t) t.scrollIntoView({behavior:'smooth', block:'start'}) }, 60) }
});
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') todoBarUpdate(true) });
setInterval(()=>{ if(document.visibilityState === 'visible') todoBarUpdate() }, 60000);

async function pLoadTodo(){
  try{
    const {offen, anf} = await pTodoFetch();
    const el = pSlot('pTodo'); if(!el) return;
    TODO.ids = offen.map(m=>m.id).concat(anf.map(m=>m.id)); TODO.n = TODO.ids.length; TODO.kinds = {offen:offen.length, anf:anf.length}; TODO.at = Date.now(); todoBarShow();
    if(!offen.length && !anf.length){ el.innerHTML=''; return }
    el.innerHTML = '<div class="card todo"><h2>Warten auf dich</h2>'
      + anf.map(m=>'<div class="mrow" data-conf="' + m.id + '"><div><b>' + (m.mode==='single'?'Einzel':'Doppel') + '</b><small>'
          + (REQ_T[m.end_req] || REQ_T.cancel).h + ' beantragt – zustimmen oder ablehnen</small></div>'
          + '<span>' + fmtDate(Date.parse(m.end_req_at), true) + '</span></div>').join('')
      + offen.map(m=>'<div class="mrow" data-conf="' + m.id + '"><div><b>'
          + (m.mode==='single'?'Einzel':'Doppel') + '</b><small>' + pStateText(m.state) + '</small></div>'
          + '<span>' + (m.finished_at ? fmtDate(Date.parse(m.finished_at), true) : '') + '</span></div>').join('')
      + '</div>';
    el.querySelectorAll('[data-conf]').forEach(r=>r.onclick = ()=>pOpenMatch(r.dataset.conf));
  }catch(e){ /* offline */ }
}

/* ---------- Offline-Spiele ----------
   Ohne Netz entsteht das Spiel auf dem Gerät: Nummer, Aufstellung, Tore. Der
   Stand wird aus den Toren mit denselben Regeln berechnet wie auf dem Server
   (rlPredict). Sobald Netz da ist, lädt import_match das ganze Spiel in einem
   Stück hoch und rechnet jedes Tor nach. Erst danach ist es aus dem Gerät weg.
   Eigener Speicher je Konto, damit ein Kontowechsel nichts verliert. */
const LS_OFF = 'kt2_offm';
var OFF = load(LS_OFF, []); if(!Array.isArray(OFF)) OFF = [];
function saveOFF(){ save(LS_OFF, OFF) }
function offUid(){ return CL && CL.user ? CL.user.id : null }
function offMine(){ const u = offUid(); return u ? OFF.filter(m=>m.uid === u) : [] }
// Schnell gezählte Spiele erst nach dem letzten Tor hochladen
function offReady(){ return offMine().filter(m=>!m.quick || offState(m).match_done) }
function offGet(id){ return OFF.find(m=>m.id === id) || null }
function offNewId(){
  if(window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
// Kein Netz oder keine Antwort: dann lohnt das Offline-Spiel
function offIsNet(e){ return errText(e) === 'Offline – keine Verbindung' }
function offTimeout(pr, ms){
  return Promise.race([pr, new Promise((_, no)=>setTimeout(()=>no(new Error('offline: keine Antwort')), ms))]);
}
function offState(m){
  let st = {state:'running', set_no:1, score1:0, score2:0, sets1:0, sets2:0, match_done:false, sets:[]};
  for(const g of m.goals) if(!st.match_done) st = rlPredict(st, m.rules, m.gps, m.stw, g.team);
  return st;
}

function offStart(id, players){
  if(!PL.me || !offUid()){ toast('Offline geht erst, wenn dein Profil einmal online geladen wurde'); return }
  const c = PL.cfg, two = c.detail === 'full' && c.mode === 'double';
  const m = {id, uid:offUid(), mode:c.mode, detail:c.detail, gps:c.gps, stw:c.stw, cat:c.cat,
    rules:rlFromCfg(c), group:pGroupId(), tbl:tblCur().t, tn:tblCur().t === 'other' ? tblCur().n : '', started:Date.now(), goals:[], err:'',
    players:players.map(p=>({player_id:p.player_id, team:p.team, position:two ? p.position : null,
      is_host:p.player_id === PL.me.id, nickname:pName(p.player_id),
      kind:p.player_id === PL.me.id ? 'account' : 'guest'}))};
  OFF.push(m); saveOFF();
  offOpen(m);
  toast('Kein Netz: Das Spiel wird auf dem Gerät gezählt und später hochgeladen');
}
function offOpen(m){
  ensureAudio();
  P = {id:m.id, off:true, quick:!!m.quick, mode:m.mode, detail:m.detail, gps:m.gps, stw:m.stw, host:PL.me ? PL.me.id : null,
       cat:m.cat, tbl:m.tbl || null, tn:m.tn || '', rules:m.rules, flip:false, players:m.players, st:offState(m), own:false};
  wake(true); renderMatch(); show('match');
  if(P.st.match_done) pSummary();
}
function offGoal(g){
  const m = offGet(P.id); if(!m) return;
  m.goals.push(g); P.st = offState(m); saveOFF(); renderMatch();
  if(P.st.match_done){ pSummary(); offUpload() }
}
function offUndo(){
  const m = offGet(P.id); if(!m) return;
  if(!m.goals.length){ toast('Es gibt kein Tor zum Zurücknehmen'); return }
  m.goals.pop(); P.st = offState(m); saveOFF(); renderMatch();
}
function offDrop(id){ OFF = OFF.filter(m=>m.id !== id); saveOFF() }

/* Hochladen: der Reihe nach, jedes Spiel für sich. Ein abgelehntes Spiel bleibt
   mit Begründung auf dem Gerät und hält die anderen nicht auf. */
let offBusy = false;
async function offUpload(){
  if(offBusy || !navigator.onLine || !offUid() || !PL.me || !offReady().length) return;
  offBusy = true; let n = 0;
  try{
    const {sb} = await pSb();
    for(const m of offReady()){
      if(m.quick) await qkResolve(m);
      const snap = m.goals.slice();
      const {data, error} = await sb.rpc('import_match', {p_id:m.id, p_mode:m.mode, p_detail:m.detail,
        p_goals_per_set:m.gps, p_sets_to_win:m.stw, p_category:m.cat, p_rules:m.rules,
        p_players:m.players.map(p=>({player_id:p.player_id, team:p.team, position:p.position})),
        p_goals:snap.map(g=>({team:g.team, scorer:g.scorer, position:g.position, own:!!g.own, t:g.t})),
        p_started_at:new Date(m.started).toISOString(), p_group_id:m.group || null, p_table:m.tbl || null, p_table_name:m.tn || null});
      if(error){
        if(error.code === 'P0001' || error.code === '42501'){ m.err = errText(error); saveOFF(); continue }
        throw error;   // Netz: später erneut
      }
      // Was während des Hochladens getippt wurde, geht als normaler Tipp hinterher
      let k = 0;
      while(k < snap.length && k < m.goals.length && snap[k] === m.goals[k]) k++;
      for(let i = k; i < snap.length; i++) PL.queue.push({match:m.id, kind:'undo', t:Date.now()});
      m.goals.slice(k).forEach(g=>PL.queue.push({match:m.id, kind:'goal', team:g.team, scorer:g.scorer,
        position:g.position, own:!!g.own, t:g.t}));
      savePL(); offDrop(m.id); n++;
      if(P && P.id === m.id){
        P.off = false;
        if(data.match_done && k === snap.length && k === m.goals.length){
          P.st = data;
          if(!$('#msummary').classList.contains('hidden')) pSummary();
        } else await pOpen(m.id);
      }
    }
  }catch(e){ /* kein Netz oder abgemeldet: beim nächsten Mal */ }
  finally{ offBusy = false }
  if(n){
    toast(n === 1 ? 'Spiel gespeichert' : n + ' Spiele gespeichert');
    if(!P) renderPlayHome();
  } else offRenderCard();
}

function offRenderCard(){
  const el = $('#pOff'); if(!el) return;
  const list = offMine();
  if(!list.length){ el.innerHTML = qkCard(); offWire(el); return }
  el.innerHTML = qkCard() + '<div class="card"><h2>Auf diesem Gerät</h2><p class="lead">'
    + (list.length === 1 ? 'Ein Offline-Spiel wartet' : list.length + ' Offline-Spiele warten')
    + ' aufs Hochladen. Das passiert von selbst, sobald Netz da ist.</p>'
    + list.map(offRow).join('')
    + (navigator.onLine ? '<button class="big" id="pOffUp">Jetzt hochladen</button>' : '') + '</div>';
  offWire(el);
}
function offRow(m){
  const st = offState(m), name = t => m.players.filter(p=>p.team===t).map(p=>esc(p.nickname)).join(' & ');
  return '<div class="mrow" data-oid="' + m.id + '"><div><b>' + (m.stw > 1 ? st.sets1 + ' : ' + st.sets2 : (st.sets[0] || st).score1 + ' : ' + (st.sets[0] || st).score2) + '</b>'
    + '<small>' + name(1) + ' gegen ' + name(2) + ' · ' + (st.match_done ? 'fertig' : 'läuft') + '</small>'
    + (m.err ? '<small class="bad">Abgelehnt: ' + esc(m.err) + '</small>' : '') + '</div>'
    + '<span>' + fmtDate(m.started, true) + '</span></div>'
    + (m.err ? '<button class="big" data-odrop="' + m.id + '">Verwerfen</button>' : '');
}
function offWire(el){
  qkWire(el);
  el.querySelectorAll('[data-oid]').forEach(r=>r.onclick = ()=>{ const m = offGet(r.dataset.oid); if(m) offOpen(m) });
  el.querySelectorAll('[data-odrop]').forEach(b=>b.onclick = async ()=>{
    if(!await ask('Das Spiel wird vom Gerät gelöscht und nicht gewertet.', {title:'Offline-Spiel verwerfen?', ok:'Verwerfen', danger:true})) return;
    offDrop(b.dataset.odrop); offRenderCard() });
  const up = $('#pOffUp'); if(up) up.onclick = ()=>{ OFF.forEach(m=>{ m.err = '' }); offUpload() };
}
setTimeout(()=>{ if(offMine().length) offUpload() }, 4000);

/* ---------- Jeder zählt am eigenen Handy (v3.26) ----------
   Regeln (Oliver, 28.11.2026), durchgesetzt auf dem Server:
   - „Eigenes Handy“: nur eigene Tore. „Team-Handy“: Tore des eigenen Teams, Schütze wählbar.
     Je Team entweder ein Team-Handy oder eigene Handys.
   - Nie Tore für den Gegner; ein Eigentor des Gegners trägt das begünstigte Team ein.
   - Zurücknehmen: nur das letzte Tor, nur wer es eingetragen hat, der Schütze, das Team-Handy, der Host.
   - Ohne Netz ist der Tor-Knopf gesperrt. Der Host zählt immer und ist damit der Rückfall.
   - Die Bestätigung am Ende bleibt; gegen schnelles Mehrfachtippen sperrt der Knopf kurz. */
function pDevText(d){ return d === 'team' ? 'Team-Handy' : d === 'own' ? 'zählt selbst' : '' }
function pMyDevice(){ const p = L && PL.me && L.players.find(x=>x.player_id === PL.me.id); return p ? p.device || null : null }
function pDevCard(){
  // v3.79: Keine Auswahl vor dem Spiel. Jeder zählt seine eigenen Tore; „Alle zählen“ steht beim Zählen oben.
  return pMyDevice() && L.state === 'running' ? '<div class="card"><button class="big primary" id="lobCount">Zum Zählen</button></div>' : '';
}
/* Zählen pro Person (v3.79): „Nur ich“ (eigenes Handy) oder „Alle zählen“ (Zähler für alle; die Einzelknöpfe der anderen sind gesperrt) */
function pCountsAll(){ return pIsHost() && !pMyDevice() }
function pOtherCounter(){
  if(!L || !L.countAll || !PL.me) return null;
  const h = L.players.find(p=>p.player_id === L.host);
  return h && !h.device && h.player_id !== PL.me.id ? h : null;
}
function pModeBar(all){
  return '<div class="cseg" role="group" aria-label="Wer zählt"><button data-cm="me" class="' + (all ? '' : 'on') + '">Nur ich</button>'
    + '<button data-cm="all" class="' + (all ? 'on' : '') + '">Alle zählen</button></div>';
}
let cmBusy = false;
async function pCountMode(all){
  const onMatch = !$('#match').classList.contains('hidden'), onMine = !$('#mine').classList.contains('hidden'), cur = onMatch ? P : L;
  if(!cur || cmBusy || cur.state === 'finished') return;
  const id = cur.id;
  if(onMatch && all) return;                                   // wer schon für alle zählt
  const other = onMatch ? null : pOtherCounter();
  if(!onMatch && !all && !other) return;                       // schon „Nur ich“
  if(other){
    const ok = all
      ? await ask(other.nickname + ' zählt gerade für alle. Wenn du übernimmst, zählt ' + other.nickname + ' wieder nur die eigenen Tore.', {title:'Zählen übernehmen?', ok:'Ich zähle für alle'})
      : await ask(other.nickname + ' zählt gerade für alle. Mit „Nur ich“ beendest du das: Dann zählt wieder jeder nur seine eigenen Tore.', {title:'Wieder jeder für sich?', ok:'Nur ich'});
    if(!ok) return;
  }
  cmBusy = true;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('count_mode', {p_match:id, p_all:!!all}); if(r.error) throw r.error;
    try{ localStorage.setItem('__ktDev_' + id, 'user') }catch(e){}
    if(all){ miStop(); wake(false); pLobbyStop(); L = null; await pOpen(id); toast('Du zählst jetzt für alle') }
    else if(onMatch){ wake(false); clearTimeout(hostTimer); P = null; await pMineOpen(id) }
    else { await pLobbyLoad(id); if(onMine) renderMine(); else renderLobby() }
  }catch(e){ toast(errText(e, 'Nicht möglich')) }
  finally{ cmBusy = false }
}
$('#miMode').addEventListener('click', e=>{ const b = e.target.closest('[data-cm]'); if(b && !b.classList.contains('on')) pCountMode(b.dataset.cm === 'all') });
$('#mMode').addEventListener('click', e=>{ const b = e.target.closest('[data-cm]'); if(b && !b.classList.contains('on')) pCountMode(b.dataset.cm === 'all') });
/* Standard (v3.75): Wer mit Konto mitspielt und nicht der Zähler ist, zählt am eigenen Handy.
   Einmal pro Spiel und Gerät; wer selbst etwas anderes wählt, wird nicht wieder umgestellt. */
function pAutoDevice(now){
  if(!L || !PL.me || pMyDevice() || !['lobby','running'].includes(L.state)) return false;
  // Allein mit Gästen (kein zweites Handy): der Zähler zählt alles, wie bisher
  if(pIsHost() && L.players.filter(p=>p.kind === 'account').length < 2) return false;
  if(!L.players.some(p=>PL.me && p.player_id === PL.me.id)) return false;
  const k = '__ktDev_' + L.id;
  try{ if(localStorage.getItem(k) || localStorage.getItem('__ktNoAutoDev')) return false; localStorage.setItem(k, 'auto') }catch(e){ return false }
  if(now){ pSetDevice('own', true); return true }
  setTimeout(()=>pSetDevice('own', true), 0);
  return true;
}
async function pSetDevice(d, auto){
  if(!L) return;
  try{ if(!auto) localStorage.setItem('__ktDev_' + L.id, 'user') }catch(e){}
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('set_device', {p_match:L.id, p_device:d});
    if(error){ if(auto) return; throw error }
    await pLobbyLoad(L.id);
    if(L.state === 'running' && d) return pMineOpen(L.id);
    renderLobby();
  }catch(e){ toast(errText(e, 'Nicht geändert')) }
}
function miTeamHtml(t, n, label, me){
  const names = L ? L.players.filter(p=>p.team === t).map(p=>gName(p.nickname, p.kind)).join(' · ') : '';
  return '<div class="miteam' + (me ? ' me' : '') + '"><span>' + label + '</span><b>' + n + '</b><small>' + names + '</small></div>';
}

/* Host: Andere zählen mit → regelmäßig den Stand vom Server holen. Nur wenn nichts
   aussteht, sonst überschriebe die Antwort die eigene Vorhersage. */
let hostTimer = 0;
function pHostPoll(d){
  clearTimeout(hostTimer);
  if(!P || P.off || (!P.lobby && !P.players.some(p=>p.kind === 'account' && p.player_id !== P.host))) return;
  rtWatch(['match:' + P.id, P.lobby && 'lobby:' + P.lobby]);
  hostTimer = setTimeout(async ()=>{
    if(!P || $('#match').classList.contains('hidden')) return;
    if(!pFlushing && !pQueued()) try{
      const {sb} = await pSb(); const id = P.id;
      const [st, mp, mm, lv] = await Promise.all([sb.rpc('match_state', {p_match:id}),
        sb.from('match_players').select('player_id,position,device').eq('match_id', id),
        sb.from('matches').select('state,end_req,end_req_by,end_req_at,played_ms,run_since').eq('id', id).maybeSingle(),
        P.lobby ? sb.rpc('lobby_view', {p_lobby:P.lobby}) : Promise.resolve({data:null})]);
      if(P && P.id === id && lv.data && lv.data.host && PL.me && lv.data.host !== PL.me.id){ pHostLobbyCheck(lv.data); return }
      if(P && P.id === id && lv.data) qAnnounce(lv.data, true);
      if(P && P.id === id && !mm.error && (!mm.data || mm.data.state === 'cancelled')){
        toast(mm.data ? 'Das Spiel wurde abgebrochen' : 'Das Spiel wurde gelöscht'); return pClose(!!P.lobby);
      }
      if(P && P.id === id && mm.data){ clkFrom(id, mm.data); P.state = mm.data.state; P.req = {kind:mm.data.end_req, by:mm.data.end_req_by, at:mm.data.end_req_at} }
      if(P && P.id === id && !pFlushing && !pQueued() && !st.error){
        const was = P.st.match_done;
        P.st = st.data;
        (mp.data||[]).forEach(x=>{ const p = P.players.find(y=>y.player_id === x.player_id); if(p){ p.position = x.position; p.device = x.device } });
        { const meP = PL.me && P.players.find(y=>y.player_id === PL.me.id);
          if(meP && meP.device && P.lobby && P.state === 'running'){ const n = P.id; wake(false); clearTimeout(hostTimer); P = null; return pMineOpen(n) } }
        renderMatch(); pLoadLast();
        if(!was && P.st.match_done) pSummary();
        else if(lv.data && lv.data.claim) pHostLobbyCheck(lv.data);
        else pReqPrompt(P);
      }
    }catch(e){ /* kein Netz: nächster Versuch */ }
    pHostPoll();
  }, d != null ? d : rtSlow(3000));
}

/* ---------- Zählansicht „eigenes Handy“ ---------- */
let miTimer = 0, miBusy = false, miNet = true, miLast = '';
async function pMineOpen(id){
  try{
    pLobbyStop();
    await pLobbyLoad(id);
    if(L.state !== 'running' || !pMyDevice()){ renderLobby(); show('lobby'); pLobbyPoll(); return }
    ensureAudio(); miNet = true; miLast = '';
    wake(true); renderMine(); show('mine'); miPoll();
  }catch(e){ toast(errText(e, 'Spiel konnte nicht geöffnet werden')) }
}
function miStop(){ clearTimeout(miTimer); miTimer = 0 }
function miPoll(d){
  miStop();
  if(L) rtWatch(['match:' + L.id, L.lobby && 'lobby:' + L.lobby.id]);
  miTimer = setTimeout(async ()=>{
    if(!L || $('#mine').classList.contains('hidden')) return;
    try{
      await pLobbyLoad(L.id); miNet = true;
      if(L.state === 'running' && pCountsAll()){ wake(false); miStop(); const n = L.id; L = null; return pOpen(n) }
      if(L.state !== 'running' || !pMyDevice()){ wake(false); miStop(); return pOpenLobby(L.id) }
    }catch(e){ if(e && e.gone){ wake(false); return pGoneExit() } miNet = false }
    renderMine(); pReqPrompt(L); miPoll();
  }, d != null ? d : rtSlow(2500));
}
function miOnline(){ return miNet && navigator.onLine }
function renderMine(){
  if(!L || !PL.me) return;
  const me = L.players.find(p=>p.player_id === PL.me.id); if(!me) return;
  const t = me.team, o = t === 1 ? 2 : 1, dev = me.device;
  const s = L.live || {score1:0, score2:0, sets1:0, sets2:0, set_no:1};
  const sc = x => x === 1 ? s.score1 : s.score2, se = x => x === 1 ? s.sets1 : s.sets2;
  const full = L.detail === 'full', dbl = L.mode === 'double', pos = full && dbl;
  const decider = s.sets1 === L.stw - 1 && s.sets2 === L.stw - 1;
  $('#miSets').innerHTML = L.stw > 1
    ? '<span>Sätze</span><b>' + se(t) + ' : ' + se(o) + '</b><span>Satz ' + s.set_no + (decider ? ' · Entscheidung' : '') + '</span>'
    : '<span>Satz bis ' + L.gps + '</span>';
  { const rn = rlNow(L.rules, L.gps, L.stw, Object.assign({match_done:false}, s));
    const rl = [L.stw > 1 ? 'bis ' + L.gps : '', rn.tag].filter(Boolean).join(' · ');
    $('#miSets').insertAdjacentHTML('beforeend', (rl ? '<span class="mrline">' + esc(rl) + '</span>' : '')
      + (rn.over ? '<span class="mover">' + esc(rn.over) + '</span>' : '')) }
  $('#miSets').insertAdjacentHTML('beforeend', clkHtml(L.id, true) + (typeof tourMineClock === 'function' ? tourMineClock() : ''));
  const key = sc(t) + ':' + sc(o) + ':' + s.set_no;
  { const ms = $('#miScore'), hs = miTeamHtml(t, sc(t), dbl ? 'Ihr' : 'Du', true) + '<i>:</i>' + miTeamHtml(o, sc(o), 'Gegner', false);
    if(ms.dataset.h !== hs){ ms.innerHTML = hs; ms.dataset.h = hs } }
  goalFx('mine', L.id, s.score1, s.score2, s.set_no, x=>x === t ? 0 : 1, $('#miScore'), '.miteam b');
  miLast = key;
  const on = miOnline(), other = pOtherCounter(), lock = !!other;
  $('#miMode').innerHTML = pModeBar(false) + (lock
    ? '<div class="cbanner"><span><b>' + esc(other.nickname) + ' zählt für alle.</b> Dein Knopf ist aus.</span><button type="button" data-cm="me">Wieder ich ›</button></div>' : '');
  $('#miSync').textContent = !on ? 'Verbindung weg – Tippen gesperrt, tippe „Alle zählen“ auf einem anderen Handy'
    : lock ? 'Du siehst den Stand live'
    : miBusy ? 'Wird gezählt …' : 'Live · ' + (dev === 'team' ? 'Team-Handy' : 'eigenes Handy');
  $('#miSync').classList.toggle('bad', !on);
  const dis = !on || miBusy || lock ? ' disabled' : '';
  const sub = p => esc(p.nickname) + (pos && p.position ? ' · ' + pSlotOf(p) : '');
  let b;
  if(!full) b = '<button class="migoal" data-sc=""' + dis + '><b>TOR</b><small>' + esc(me.nickname) + '</small></button>';
  else if(dev === 'team' && dbl && miTeamOnly())
    b = '<button class="migoal" data-sc=""' + dis + '><b>TOR</b><small>Team</small></button>';
  else if(dev === 'team' && dbl)
    b = L.players.filter(p=>p.team === t).sort((x,y)=>(x.position==='off'?0:1)-(y.position==='off'?0:1))
      .map(p=>'<button class="migoal" data-sc="' + p.player_id + '"' + dis + '><b>TOR</b><small>' + sub(p) + '</small></button>').join('');
  else b = '<button class="migoal" data-sc="' + me.player_id + '"' + dis + '><b>TOR</b><small>' + esc(me.nickname) + (pos && me.position ? ' · ' + pSlotOf(me) : '') + '</small></button>';
  if(dev === 'team' && dbl) b += '<button type="button" class="link" id="miTeamOnly">' + (miTeamOnly() ? 'Tore einzelnen Spielern zuordnen' : 'Nur Team zählen, ohne Schützen') + '</button>';
  // Gäste des eigenen Teams (haben kein Handy): klein und unaufdringlich
  if(full && dev === 'own'){
    const gs = L.players.filter(p=>p.team === t && p.kind === 'guest');
    if(gs.length) b += '<div class="migst"><span>Gast</span>' + gs.map(g=>'<button class="migoal migstb" data-sc="' + g.player_id + '"' + dis + '>' + esc(g.nickname) + ' +</button>').join('') + '</div>';
  }
  // v3.84: Hat die Gegenseite kein Handy (nur Gäste), zählt genau einer von uns deren Tore mit (wie guest_counter auf dem Server)
  if(full && dev === 'own'){
    const ot = t === 1 ? 2 : 1, opp = L.players.filter(p=>p.team === ot);
    const hostP = L.players.find(p=>p.player_id === L.host);
    const og = opp.filter(p=>p.kind === 'guest');
    if(og.length && !opp.some(p=>p.device) && hostP && hostP.device){
      const cand = L.players.filter(p=>p.team === t && p.device === 'own')
        .sort((x,y)=>(x.position==='off'?0:1)-(y.position==='off'?0:1) || (x.player_id < y.player_id ? -1 : 1));
      if(cand[0] && cand[0].player_id === me.player_id)
        b += '<div class="migst"><span>Gast der Gegner</span>' + og.map(g=>'<button class="migoal migstb" data-sc="' + g.player_id + '" data-team="' + ot + '"' + dis + '>' + esc(g.nickname) + ' +</button>').join('') + '</div>';
    }
  }
  $('#miBtns').innerHTML = b;
  const swapT = dev === 'team' ? 'Sturm ⇆ Abwehr' : me.position === 'off' ? 'Ich gehe hinten' : 'Ich gehe vorne';
  $('#miFoot').innerHTML = '<button id="miUndo"' + dis + '>' + icon('undo') + '<small>Rückgängig</small></button>'
    + (pos ? '<button id="miSwap"' + dis + '>' + icon('swap') + '<small>' + swapT + '</small></button>' : '')
    + (full ? '<button id="miOwn"' + dis + '>Eigentor<small>vom Gegner</small></button>' : '')
    + (L.edition ? '' : '<button id="miEnd"' + (on ? '' : ' disabled') + '>' + icon('stop') + '<small>Abbruch</small></button>');
  const rq = pReq(L);
  if(rq && on && !miBusy) $('#miSync').textContent = rq.mine ? 'Abbruch beantragt – wartet auf die Gegenseite' : rq.who + ' möchte abbrechen';
}
async function miSend(fn, okBeep){
  if(miBusy || !miOnline()) return;
  miBusy = true; renderMine();
  const t0 = Date.now();
  try{
    const {sb} = await pSb();
    const r = await offTimeout(fn(sb), 8000);
    if(r.error) throw r.error;
    if(okBeep) beep(880, .07, .25);
    if(r.data && typeof r.data === 'object' && 'score1' in r.data) L.live = r.data;
    await pLobbyLoad(L.id).catch(()=>{});
  }catch(e){
    if(offIsNet(e)) miNet = false;
    beep(220, .15, .3);
    // Fachliche Ablehnung (Rechte, Regeln) im Wortlaut des Servers, ohne Vorsatz
    toast(offIsNet(e) ? 'Nicht gezählt – keine Verbindung' : (e && /^(P0001|42501)$/.test(e.code) ? errText(e) : errText(e, 'Nicht möglich')));
  }
  // Kurze Sperre: ein versehentlicher Doppeltipp zählt nicht doppelt
  setTimeout(()=>{ miBusy = false;
    if(L && L.state !== 'running'){ miStop(); wake(false); return pOpenLobby(L.id) }
    renderMine() }, Math.max(0, 900 - (Date.now() - t0)));
}
function miTeamOnly(){ try{ return localStorage.getItem('kt_teamonly') === '1' }catch(e){ return false } }
$('#miBtns').addEventListener('click', e=>{
  if(!e.target.closest('#miTeamOnly')) return;
  try{ localStorage.setItem('kt_teamonly', miTeamOnly() ? '0' : '1') }catch(x){}
  renderMine();
});
function miTeam(){ const me = L.players.find(p=>p.player_id === PL.me.id); return me ? me.team : null }
$('#miBtns').addEventListener('pointerdown', e=>{
  const b = e.target.closest('.migoal'); if(!b || b.disabled || !L) return;
  e.preventDefault();
  const sc = b.dataset.sc || null;
  miSend(sb=>sb.rpc('record_goal', {p_match:L.id, p_team:b.dataset.team ? +b.dataset.team : miTeam(), p_scorer:sc, p_position:null, p_own:false}), true);
});
$('#miFoot').addEventListener('click', async e=>{
  const b = e.target.closest('button'); if(!b || b.disabled || !L) return;
  if(b.id === 'miEnd'){
    const rq = pReq(L);
    if(rq && rq.can) return pReqPrompt(L, true);
    if(rq && rq.mine){ if(await ask('Die Gegenseite hat noch nicht zugestimmt.', {title:'Anfrage zurückziehen?', ok:'Zurückziehen'})) await pEndAnswer(L.id, false); return }
    return pEndRequest(L.id, 'cancel', L);
  }
  if(b.id === 'miUndo') miSend(sb=>sb.rpc('undo_goal', {p_match:L.id}));
  if(b.id === 'miSwap') miSend(sb=>sb.rpc('swap_positions', {p_match:L.id, p_team:miTeam()}));
  else if(b.id === 'miOwn'){
    const opp = L.players.filter(p=>p.team !== miTeam());
    let chosen = null;
    await dlg('<h3 class="dtitle">Eigentor – wem ist es passiert?</h3><p class="dmsg">Der Punkt geht an euch.</p><div class="picklist">'
      + opp.map(p=>'<button class="pickrow" data-pid="' + p.player_id + '">' + esc(p.nickname) + '</button>').join('') + '</div>',
      [{t:'Abbrechen', v:null, cancel:true}],
      o => o.addEventListener('click', ev=>{ const x = ev.target.closest('[data-pid]'); if(!x) return;
        chosen = x.dataset.pid; o.querySelector('.dbtns [data-i="0"]').click() }));
    if(chosen) miSend(sb=>sb.rpc('record_goal', {p_match:L.id, p_team:miTeam(), p_scorer:chosen, p_position:null, p_own:true}), true);
  }
});
$('#miBack').onclick = ()=>{ miStop(); wake(false); L = null; go('play') };
$('#miInfo').onclick = ()=>info('Selbst zählen',
  '<p class="dmsg">Oben steht der Stand, <b>dein Team links</b>. Tippe <b>TOR</b>, wenn ' + (pMyDevice() === 'team' ? 'jemand aus deinem Team' : 'du') + ' getroffen hast.</p>'
  + '<p class="dmsg">Du trägst nur Tore für dein Team ein, nie für den Gegner. Ein <b>Eigentor</b> des Gegners trägst du ein, weil der Punkt an euch geht.</p>'
  + '<p class="dmsg"><b>Rückgängig</b> nimmt das letzte Tor des Spiels zurück, wenn du es eingetragen hast oder Schütze warst. Sonst kann es, wer für alle zählt.</p>'
  + '<p class="dmsg">Ohne Netz ist der Knopf gesperrt, damit nichts doppelt zählt. Wer für alle zählt, kann immer zählen.</p>'
  + '<p class="dmsg">Das Ergebnis zählt sofort. Stimmt es nicht, kann die Gegenseite es bis 2 Stunden danach anfechten.</p>');
window.addEventListener('online', ()=>{ if(L && !$('#mine').classList.contains('hidden')){ miNet = true; renderMine() } });
window.addEventListener('offline', ()=>{ if(L && !$('#mine').classList.contains('hidden')) renderMine() });

/* ---------- Abbrechen und Löschen mit Zustimmung (v3.27) ----------
   Abbrechen (laufend, ohne Wertung) und Löschen (beendet, endgültig) beantragt
   jeder Mitspieler; zustimmen muss jemand mit Konto aus dem anderen Team. Gegen
   reine Gäste entscheidet, wer zählt. Maßgeblich ist request_end/answer_end. */
function pGone(err){
  // Kein Spiel mehr unter dieser Nummer: gelöscht (oder nie sichtbar)
  if(err && (err.code === 'PGRST116' || /no rows|0 rows/i.test(err.message || ''))) return Object.assign(new Error('gelöscht'), {gone:true});
  return err;
}
function pGoneExit(){
  const inLob = !!(L && L.lobby); miStop(); pLobbyStop(); L = null; toast('Das Spiel wurde gelöscht'); inLob ? pBackToLobby() : go('play');
}
/* Anträge an die Gegenseite (v3.66): Abbruch, Löschen, Korrektur eines bestätigten Spiels */
const REQ_T = {cancel:{h:'Abbruch', v:'abbrechen', i:'Abgebrochen wird es nicht gewertet.'},
  delete:{h:'Löschen', v:'löschen', i:'Gelöscht ist es für alle weg, auch aus Bilanz und Wertung.'},
  reopen:{h:'Korrektur', v:'korrigieren', i:'Es läuft dann wieder, wer beantragt hat, korrigiert, danach bestätigt ihr neu. Geht nur bis 2 Stunden nach Spielende.'}};
function pReq(o){
  if(!o || !o.req || !o.req.kind || !o.players) return null;
  const fits = o.req.kind === 'cancel' ? ['lobby','running'].includes(o.state) : o.req.kind === 'reopen' ? o.state === 'confirmed' : ['finished','confirmed','disputed'].includes(o.state);
  if(!fits) return null;
  const me = PL.me && PL.me.id, by = o.players.find(p=>p.player_id === o.req.by);
  const byT = by ? by.team : null;
  const other = o.players.filter(p=>p.team !== byT && p.kind === 'account' && !p.deleted_at);
  const can = !!me && me !== o.req.by && (other.length ? other.some(p=>p.player_id === me) : o.host === me);
  return {kind:o.req.kind, mine:me === o.req.by, can, who:by ? by.nickname : 'Jemand',
          text:(REQ_T[o.req.kind] || REQ_T.cancel).v};
}
// Wer müsste zustimmen, wenn ich beantrage? (nur für den Text; entscheidet der Server)
function pApprovers(o){
  if(!o || !o.players || !PL.me) return [];
  const mine = o.players.find(p=>p.player_id === PL.me.id); if(!mine) return [];
  const other = o.players.filter(p=>p.team !== mine.team && p.kind === 'account' && !p.deleted_at);
  if(other.length) return other.map(p=>p.nickname);
  const h = o.players.find(p=>p.player_id === o.host);
  return h && o.host !== PL.me.id ? [h.nickname] : [];
}
async function pEndRequest(id, kind, ctx){
  const who = pApprovers(ctx), del = kind === 'delete', fix = kind === 'reopen';
  const body = (fix ? 'Das Spiel ist bestätigt. Damit du es korrigieren kannst, muss die Gegenseite zustimmen. Danach läuft es wieder, und ihr bestätigt neu.'
      : del ? 'Das Spiel ist danach für alle endgültig weg, auch aus Bilanz und Wertung.' : 'Das Spiel wird nicht gewertet.')
    + (who.length ? ' ' + who.join(' oder ') + ' muss zustimmen.' : '');
  if(!await ask(body, {title:(fix ? 'Korrektur' : del ? 'Spiel löschen' : 'Spiel abbrechen') + (who.length ? ' beantragen?' : '?'),
    ok:who.length ? 'Beantragen' : (fix ? 'Korrigieren' : del ? 'Löschen' : 'Spiel abbrechen'), danger:!fix})) return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('request_end', {p_match:id, p_kind:kind});
    if(error) throw error;
    pEndAfter(id, data, kind);
  }catch(e){ toast(errText(e)) }
}
async function pEndAnswer(id, ok){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('answer_end', {p_match:id, p_ok:ok});
    if(error) throw error;
    const kind = (L && L.id === id && L.req.kind) || (P && P.id === id && P.req && P.req.kind) || '';
    pEndAfter(id, data, kind);
  }catch(e){ toast(errText(e)) }
}
async function pEndAfter(id, res, kind){
  if(res === 'done' && kind === 'reopen'){
    // Korrektur freigegeben: Wer beantragt hat, zählt jetzt – pOpenLobby schickt ihn direkt ins Zählen
    toast('Korrektur freigegeben – das Spiel läuft wieder');
    miStop(); pLobbyStop(); L = null; if(P && P.id === id) pClose();
    return pOpenLobby(id);
  }
  if(res === 'done'){
    toast(kind === 'delete' ? 'Spiel gelöscht' : kind === 'cancel' ? 'Spiel abgebrochen' : 'Erledigt');
    const inLob = !!((L && L.id === id && L.lobby) || (P && P.id === id && P.lobby));
    miStop(); pLobbyStop(); L = null;
    if(P && P.id === id) return pClose(inLob);
    return inLob ? pBackToLobby() : go('play');
  }
  toast(res === 'requested' ? 'Beantragt – die Gegenseite muss zustimmen'
    : res === 'rejected' ? 'Abgelehnt – das Spiel bleibt'
    : res === 'withdrawn' ? 'Anfrage zurückgezogen' : 'Die Anfrage war schon überholt');
  if(P && P.id === id && $('#mine').classList.contains('hidden')){
    try{ const {sb} = await pSb(); const {data} = await sb.from('matches').select('end_req,end_req_by,end_req_at').eq('id', id).maybeSingle();
      if(data) P.req = {kind:data.end_req, by:data.end_req_by, at:data.end_req_at} }catch(e){}
    return renderMatch();
  }
  if(L && L.id === id){
    await pLobbyLoad(id).catch(()=>{});
    if(!$('#mine').classList.contains('hidden')) renderMine(); else renderLobby();
  }
}
/* Anfrage der Gegenseite einmal als Dialog zeigen (oder sofort, wenn force) */
let pReqSeen = '';
async function pReqPrompt(o, force){
  const r = pReq(o); if(!r || !r.can) return;
  const key = o.id + '|' + o.req.at;
  if(!force && pReqSeen === key) return;
  pReqSeen = key;
  const v = await dlg('<h3 class="dtitle">' + esc(r.who) + ' möchte das Spiel ' + r.text + '</h3>'
    + '<p class="dmsg">' + (REQ_T[r.kind] || REQ_T.cancel).i + '</p>',
    [{t:'Zustimmen', v:'ok', cls:'primary'}, {t:'Ablehnen', v:'no'}, {t:'Später', v:null, cancel:true}]);
  if(v === 'ok') await pEndAnswer(o.id, true);
  else if(v === 'no') await pEndAnswer(o.id, false);
}

/* ---------- Ablauf im Lobby-Abend (v3.46): Rotation, Elo-Ausgleich ---------- */
const ROT = {
  bank:{t:'Bank zuerst', d:'Wer wartet, spielt. Dann, wer heute am wenigsten gespielt hat.'},
  king:{t:'Gewinner bleibt', d:'Sieger bleiben, Herausforderer kommen von der Bank. Nach 3 Siegen in Folge auf die Bank.'},
  same:{t:'Gleiche Aufstellung', d:'Alle bleiben auf ihren Plätzen.'}
};
function pRotText(lob){
  const r = ROT[lob.rot] || ROT.bank;
  return r.t + (lob.rot !== 'same' && lob.balance !== false && L && L.mode === 'double' ? ' · Teams nach Elo' : '');
}
async function pLobRot(){
  const lob = L && L.lobby; if(!lob) return;
  let rot = lob.rot || 'bank';
  const dbl = L.mode === 'double';
  const html = '<h3 class="dtitle">Nächstes Spiel</h3><p class="dmsg">Nur ein Vorschlag – vor dem Start änderbar.</p>'
    + '<div class="rotopts">' + Object.entries(ROT).map(([k,o])=>'<button type="button" class="rotopt' + (k === rot ? ' on' : '') + '" data-rot="' + k + '"><b>' + o.t + '</b><small>' + o.d + '</small></button>').join('') + '</div>'
    + (dbl ? '<label class="row"><span>Teams nach Elo ausgleichen<small>Elo-Summen möglichst gleich</small></span><input type="checkbox" id="rotBal"' + (lob.balance !== false ? ' checked' : '') + '></label>' : '');
  let bal = lob.balance !== false;
  const v = await dlg(html, [{t:'Speichern & neu aufstellen', v:'re', cls:'primary'}, {t:'Nur speichern', v:'save'}, {t:'Abbrechen', v:null, cancel:true}], o=>{
    o.querySelectorAll('[data-rot]').forEach(b=>b.onclick = ()=>{ rot = b.dataset.rot; o.querySelectorAll('[data-rot]').forEach(x=>x.classList.toggle('on', x === b)) });
    const cb = o.querySelector('#rotBal'); if(cb) cb.onchange = ()=>{ bal = cb.checked };
  });
  if(!v) return;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('lobby_set_mode', {p_lobby:lob.id, p_rot:rot, p_balance:bal, p_host_plays:null});
    if(r.error) throw r.error;
    if(v === 're') return pLobSuggest(true);
    await pLobbyLoad(L.id); renderLobby(); toast('Gespeichert');
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
}
async function pLobSuggest(quiet){
  if(!L || L.state !== 'lobby') return;
  try{
    const {sb} = await pSb();
    const r = await sb.rpc('lobby_suggest', {p_match:L.id});
    if(r.error) throw r.error;
    await pLobbyLoad(L.id); renderLobby(); toast(quiet ? 'Gespeichert · neu aufgestellt' : 'Neu aufgestellt');
  }catch(e){ toast(errText(e, 'Kein Vorschlag möglich')) }
}
/* Kurzform der zuletzt benutzten Einstellungen („Einzel · bis 5 · +2 · locker“) */
function pCfgShort(){
  const c = PL.cfg;
  return (c.mode === 'double' ? 'Doppel' : 'Einzel') + ' · ' + pRuleShort(c.gps, c.stw, rlFromCfg(c)) + ' · ' + (c.cat === 'casual' ? 'locker' : 'Wertung');
}
/* Regeln kurz und ohne Fachsprache: „bis 5 · 1 Satz · 2 Tore Vorsprung (max 8)“ */
function pRuleShort(gps, stw, r){
  const decider = stw === 1 || r.scope === 'all';
  return 'bis ' + gps + ' · ' + (stw === 1 ? '1 Satz' : stw + ' Gewinnsätze')
    + (r.win_by === 2 ? ' · 2 Tore Vorsprung' + (decider ? '' : ' im letzten Satz') + (r.cap ? ' (max ' + r.cap + ')' : '') : '')
    + (r.draw_at != null ? ' · Remis bei ' + r.draw_at + ':' + r.draw_at : '');
}
/* Lobby-Einstellungen: ein Einstieg statt vieler Zeilen (v3.47) */
async function pLobSettings(){
  const lob = L && L.lobby; if(!lob) return;
  const grp = (PL.groups || []).length || lob.group;
  const v = await dlg('<h3 class="dtitle">Einstellungen</h3><div class="rotopts">'
    + '<button type="button" class="rotopt" data-s="rules"><b>Modus, Regeln, Tischmodell</b><small>' + esc((L.mode === 'single' ? 'Einzel' : 'Doppel') + ' · ' + pRuleShort(L.gps, L.stw, L.rules) + ' · ' + (L.cat === 'casual' ? 'Locker' : 'Wertung') + (L.tbl ? ' · ' + tblLabel(L.tbl, L.tn) : '')) + '</small></button>'
    + '<button type="button" class="rotopt" data-s="rot"><b>Nächstes Spiel</b><small>' + esc(pRotText(lob)) + '</small></button>'
    + (grp ? '<button type="button" class="rotopt" data-s="grp"><b>Gruppe</b><small>' + esc(lob.group_name || 'keine') + '</small></button>' : '')
    + '</div>', [{t:'Schließen', v:null, cancel:true}],
    o=>o.querySelectorAll('[data-s]').forEach(b=>b.onclick = ()=>{ dlgOpen && dlgOpen(b.dataset.s) }));
  if(v === 'rules') return pEditRulesLobby();
  if(v === 'rot') return pLobRot();
  if(v === 'grp') return pLobGroup();
}

/* ---------- Lobby neu (v3.60): Kopfzeile, Tisch-Grafik, Plätze selbst belegen ----------
   Sturm immer rechts, Abwehr links. Antippen: freier Platz = hinsetzen, man selbst = Sturm/Abwehr tauschen,
   jemand anderes = Auswahl (jeder in der Lobby, v3.66). */
function lpHere(lob){ return lob.members.filter(m=>m.present).length }
function lpIni(n){ n = String(n || '?').trim(); const w = n.split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : n.slice(0, 2)).toUpperCase() }
function lpHead(lob){
  const kind = lob.table_name
    ? '<button type="button" class="lpkind tb" id="lobBook">📍 ' + esc(pTableLabel(lob.table_name)) + ' <small>Tischlobby ›</small></button>'
    : '<span class="lpkind">Freies Spiel <small>an keinen Tisch gebunden</small></span>';
  const g = lob.group_name;
  return '<div class="lphead"><div class="lprow">' + kind
    + (lob.code ? '<button type="button" class="lpcode" id="lobCode" aria-label="Code und QR-Code zeigen">' + QR_ICON + '<b>' + esc(lob.code) + '</b></button>' : '') + '</div>'
    + '<div class="ctxbar">' + lpPills(lob, g) + tipBtn('ctx') + '</div></div>';
}
// Eine Zeile für alle Einstellungen, für jeden in der Lobby (v3.87). Vorher: zwei Pillen plus Knopf unter „Mehr“.
function lpPills(lob, g){
  const can = pLobHost() && L.state === 'lobby' && lob.open;
  const t = (L.mode === 'single' ? 'Einzel' : 'Doppel') + ' · bis ' + L.gps + (L.stw > 1 ? ' · ' + L.stw + ' Gewinnsätze' : '') + ' · ' + (L.cat === 'casual' ? 'Locker' : 'Wertung');
  return (can ? '<button type="button" class="cx tp" id="lobSet" aria-label="Spiel-Einstellungen ändern">' + esc(t) + '<i>›</i></button>' : '<span class="cx">' + esc(t) + '</span>')
    + (g ? '<span class="cx">👥 ' + esc(g) + '</span>' : '');
}
/* Einladen (v3.74): Allein in der Lobby steht der Code groß in der Mitte, damit klar ist, wie andere dazukommen.
   Sobald jemand da ist, verschwindet er; dann zeigt ein kleiner Hinweis auf die Code-Pille oben rechts (abschaltbar). */
let lpQrSvg = {code:null, svg:''};
function lpInviteHtml(lob, duel){
  if(!lob.open || !lob.code || duel) return '';
  if(lpHere(lob) <= 1){
    const svg = lpQrSvg.code === lob.code ? lpQrSvg.svg : '';
    // v3.87: flache Karte (QR links, Code rechts), damit beide Teams und der Hauptknopf ohne Scrollen zu sehen sind
    return '<div class="card lpinv"><button type="button" class="qrbig lpinvqr" id="lpInvQr" aria-label="QR-Code groß zeigen" data-code="' + esc(lob.code) + '">' + svg + '</button>'
      + '<div><h2>Zeig das deinen Mitspielern</h2><div class="qrcode-num">' + esc(lob.code) + '</div>'
      + '<p class="hint">Scannen oder Code eintippen. QR antippen macht ihn groß.</p></div></div>';
  }
  if(S.lobQrHint) return '';
  return '<p class="lpqrhint"><span>Der Code zum Dazuholen steht jetzt oben rechts ↗</span>'
    + '<button type="button" id="lpHintOff">Nicht mehr zeigen</button></p>';
}
async function lpInviteQr(){
  const b = $('#lpInvQr.lpinvqr'); if(!b || b.firstChild) return;
  const code = b.dataset.code;
  try{
    if(lpQrSvg.code !== code){
      const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
      q.addData(qrJoinUrl(code, 'lobby')); q.make();
      lpQrSvg = {code, svg:q.createSvgTag({cellSize:8, margin:4, scalable:true})};
    }
    const b2 = $('#lpInvQr.lpinvqr'); if(b2 && b2.dataset.code === code) b2.innerHTML = lpQrSvg.svg;
  }catch(e){ /* ohne QR bleibt der Code */ }
}
/* Code-Pille / „Mitspieler dazuholen“: gleich der QR-Code zum Scannen, darunter der Code zum Eintippen und die Erklärung (v3.60.2) */
async function lpCodeDlg(){
  const lob = L && L.lobby; if(!lob || !lob.code) return;
  let svg = '';
  try{
    const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
    q.addData(qrJoinUrl(lob.code, 'lobby')); q.make();
    svg = q.createSvgTag({cellSize:8, margin:4, scalable:true});
  }catch(e){ /* ohne QR: Code zum Eintippen bleibt */ }
  const v = await dlg('<h3 class="dtitle">Mitspieler dazuholen</h3>'
    + (svg ? '<div class="qrbig">' + svg + '</div>' : '')
    + '<div class="qrcode-num">' + esc(lob.code) + '</div>'
    + '<p class="dmsg">Die anderen scannen den QR-Code (App oder Handy-Kamera) oder tippen unter „Spiel beitreten“ den Code ein. Gilt den ganzen Abend.'
    + '</p>',
    (pLobHost() ? [{t:'Neuen Code erzeugen', v:'new'}] : []).concat([{t:'Schließen', v:null, cancel:true, cls:'primary'}]));
  if(v === 'new') pLobNewCode();
}
function lpSeat(p, t, sp, edit){
  const me = PL.me && p && p.player_id === PL.me.id;
  const lbl = sp === 'off' ? 'Sturm' : sp === 'def' ? 'Abwehr' : '';
  if(!p){
    const lock = false;
    return '<button type="button" class="lpseat free' + (lock ? ' lock' : '') + '" data-st="' + t + '"' + (sp ? ' data-sp="' + sp + '"' : '') + (edit ? '' : ' disabled')
      + '><span class="lpav">' + (lock ? '🔒' : '＋') + '</span><span class="lpnm">' + (edit && !lock ? 'Hier spielen' : 'frei') + '</span><span class="lppos">' + lbl + '</span></button>';
  }
  return '<button type="button" class="lpseat t' + t + (me ? ' me' : '') + (p.kind === 'guest' ? ' guest' : '') + '" data-st="' + t + '"' + (sp ? ' data-sp="' + sp + '"' : '') + ' data-pid="' + p.player_id + '">'
    + '<span class="lpav">' + esc(lpIni(p.nickname)) + (p.device && !p.is_host ? '<i class="lpdev">📱</i>' : '') + '</span>'
    + '<span class="lpnm">' + esc(p.nickname) + (p.is_host ? ' <small>zählt</small>' : '') + '</span>' + (p.kind === 'guest' ? '<span class="gtag">Gast</span>' : '') + '<span class="lppos">' + lbl + '</span>'
    + (p.device && !p.is_host ? '<span class="lpdevt">📱 ' + pDevText(p.device) + '</span>' : '') + '</button>';
}
function lpTeam(t, edit){
  const need = L.mode === 'single' ? 1 : 2, pos = L.detail === 'full' && L.mode === 'double';
  const ps = L.players.filter(p=>p.team === t);
  const tn = ps.length === 2 ? tmName(ps[0].player_id, ps[1].player_id) : null;
  let seats = '';
  if(pos){
    const off = ps.find(p=>p.position === 'off'), def = ps.find(p=>p.position === 'def');
    const rest = ps.filter(p=>p !== off && p !== def);
    seats = lpSeat(def || rest.shift(), t, 'def', edit) + lpSeat(off || rest.shift(), t, 'off', edit);
  } else for(let i = 0; i < need; i++) seats += lpSeat(ps[i], t, null, edit);
  return '<div class="lpteam lpt' + t + '"><div class="lpth"><b>Team ' + t + '</b>' + (tn ? '<small>' + esc(tn) + '</small>' : '') + '</div>'
    + '<div class="lpseats' + (need === 1 ? ' one' : '') + '">' + seats + '</div></div>';
}
function lpPitch(duel){
  const lob = L.lobby, edit = L.state === 'lobby' && !duel, host = pLobCan(), need = L.mode === 'single' ? 1 : 2;
  const pos = L.detail === 'full' && L.mode === 'double';
  let h = '<div class="card lppitch">' + lpTeam(1, edit) + '<div class="lpvs">gegen</div>' + lpTeam(2, edit);
  const mine = pMyTeam();
  if(L.state === 'lobby' && !duel){
    if(!mine || pos) h += '<p class="hint center lptip">' + (mine && pos ? 'Tippe auf dich, um Sturm und Abwehr zu tauschen.'
      : mine ? ''
      : 'Tippe auf einen freien Platz, um mitzuspielen.') + '</p>';
  }
  const bench = lob.members.filter(m=>m.present && !L.players.some(p=>p.player_id === m.player_id));
  if(bench.length){
    const qd = new Set(qOf(lob).flatMap(e=>e.players.map(p=>p.id)));
    h += '<div class="lpbench"><div class="lpbl">Bank · ' + bench.length + '<small>Nächstes Spiel: ' + esc(pRotText(lob)) + '</small></div><div class="lpchips">'
      + bench.map(m=>'<button type="button" class="lpchip' + (PL.me && m.player_id === PL.me.id ? ' me' : '') + (m.kind === 'guest' ? ' guest' : '') + '" data-pid="' + m.player_id + '">'
        + '<span class="lpav">' + esc(lpIni(m.nickname)) + (qd.has(m.player_id) ? '<i class="lpdev">⚔</i>' : '') + '</span><span>' + esc(m.nickname) + '</span>' + (m.kind === 'guest' ? '<span class="gtag">Gast</span>' : '') + '</button>').join('')
      + '</div></div>';
  }
  if(L.state === 'lobby' && !duel){
    const full = [1,2].every(t=>L.players.filter(p=>p.team === t).length === need);
    const posOk = !pos || [1,2].every(t=>{ const ps = L.players.filter(p=>p.team === t);
      return ps.filter(p=>p.position === 'off').length === 1 && ps.filter(p=>p.position === 'def').length === 1 });
    const n = L.players.length, stat = n + ' von ' + need * 2 + ' Plätzen besetzt';
    if(host && full) h += posOk ? '<button class="big primary lpgo" id="lobStart">Los!</button>'
      : '<button class="big lpgo" id="lobStart" disabled>Sturm und Abwehr klären</button>';
    // Plätze frei: der Hauptknopf besetzt den nächsten freien Platz, ohne dass der andere ein Handy braucht (v3.87)
    else if(host) h += '<p class="center lpstat">' + stat + '</p><button class="big primary lpgo" id="lobFill">Mitspieler ohne Handy eintragen</button>';
    else h += '<p class="hint center">' + (full && posOk ? 'Alle da – gleich geht es los.' : stat) + '</p>';
    // Selbst aussetzen: für alle sichtbar, nicht im Menü versteckt (Oliver 10.12.)
    if(mine) h += '<button class="link lpbenchbtn" id="lobLeave">Pause machen</button>';
  }
  return h + '</div>';
}
async function lpCall(fn, args, err, ok){
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc(fn, args);
    if(error) throw error;
    if(ok) toast(ok);
    await pLobbyLoad(L.id); renderLobby();
  }catch(e){ toast(errText(e, err || 'Nicht möglich')) }
}
function lpProfile(pid){
  const m = (L.lobby.members.find(x=>x.player_id === pid) || L.players.find(x=>x.player_id === pid) || {});
  if(m.kind === 'guest') return toast((m.nickname || 'Gast') + ' ist Gast – Gäste haben kein Profil');
  if(typeof bzProfile === 'function') bzProfile(pid, m.nickname);
}
async function lpPersonSheet(pid){
  const lob = L.lobby, me = PL.me && PL.me.id, need = L.mode === 'single' ? 1 : 2;
  const pos = L.detail === 'full' && L.mode === 'double', edit = L.state === 'lobby';
  const m = lob.members.find(x=>x.player_id === pid) || {}, p = L.players.find(x=>x.player_id === pid);
  const nick = m.nickname || (p && p.nickname) || '?', free = t => L.players.filter(x=>x.team === t).length < need;
  const b = [];
  if(m.kind !== 'guest') b.push({t:'Profil ansehen', v:'prof'});
  if(edit && p){
    if(pos) b.push({t:'Sturm ↔ Abwehr tauschen', v:'swap'});
    if(free(p.team === 1 ? 2 : 1)) b.push({t:'Ins Team ' + (p.team === 1 ? 2 : 1), v:'move'});
    b.push({t: pid === me ? 'Pause machen' : 'Auf die Bank', v:'bench'});
  }
  if(edit && !p) for(const t of [1,2]) if(free(t)) b.push({t:'In Team ' + t + ' setzen', v:'t' + t});
  if(pid !== me && pLobCan()) b.push({t:'Aus der Lobby nehmen', v:'out'});
  b.push({t:'Abbrechen', v:null, cancel:true});
  const v = await dlg('<h3 class="dtitle">' + esc(nick) + gTag(m.kind) + '</h3>', b);
  if(!v) return;
  if(v === 'prof') return lpProfile(pid);
  try{
    const {sb} = await pSb();
    let r;
    if(v === 'swap') r = await sb.rpc('lobby_swap_pos', {p_match:L.id, p_player:pid});
    else if(v === 'move') r = await sb.from('match_players').update({team: p.team === 1 ? 2 : 1, position: pos ? (L.players.some(x=>x.team !== p.team && x.position === 'off') ? 'def' : 'off') : null}).eq('match_id', L.id).eq('player_id', pid);
    else if(v === 'bench'){
      if(pid === me){ r = await sb.rpc('leave_match', {p_match:L.id}); if(!r.error) toast('Du sitzt auf der Bank') }
      else r = await sb.from('match_players').delete().eq('match_id', L.id).eq('player_id', pid);
    }
    else if(v === 't1' || v === 't2'){
      r = await sb.rpc('lobby_seat', {p_match:L.id, p_player:pid, p_team:+v[1]});
    }
    else if(v === 'out' || v === 'ban'){
      const ban = v === 'ban';
      if(!await ask(ban ? nick + ' fliegt raus und kommt mit diesem Code nicht wieder rein. Erzeuge danach am besten einen neuen Code.'
                        : nick + ' ist dann nicht mehr in der Lobby. Mit dem Code kann er jederzeit wiederkommen.',
        {title: ban ? 'Sperren?' : 'Aus der Lobby nehmen?', ok: ban ? 'Sperren' : 'Rausnehmen', danger:ban})) return;
      r = await sb.rpc('lobby_remove', {p_lobby:lob.id, p_player:pid, p_ban:ban});
    }
    if(r && r.error) throw r.error;
    await pLobbyLoad(L.id); renderLobby();
  }catch(e){ toast(errText(e, 'Nicht möglich')) }
}
/* Nächster freier Platz: Gegenseite zuerst, im Doppel mit der Position, die noch fehlt */
async function lpFill(){
  const need = L.mode === 'single' ? 1 : 2, pos = L.detail === 'full' && L.mode === 'double', mt = pMyTeam() || 2;
  const t = [mt === 1 ? 2 : 1, mt].find(x=>L.players.filter(p=>p.team === x).length < need); if(!t) return;
  const g = await pLobbyPickGuest(); if(!g) return;
  try{
    const {sb} = await pSb();
    const r = await sb.from('match_players').insert({match_id:L.id, player_id:g.id, team:t,
      position:pos ? (L.players.some(p=>p.team === t && p.position === 'off') ? 'def' : 'off') : null});
    if(r.error) throw r.error;
    await pLobbyLoad(L.id); renderLobby();
  }catch(e){ toast(errText(e, 'Nicht möglich')) }
}
async function lpFreeSheet(t, sp){
  const lob = L.lobby, me = PL.me && PL.me.id;
  const bench = lob.members.filter(m=>m.present && !L.players.some(p=>p.player_id === m.player_id) && m.player_id !== me);
  const meIn = L.players.some(p=>p.player_id === me);
  const lbl = sp === 'off' ? ' · Sturm' : sp === 'def' ? ' · Abwehr' : '';
  let pick = null;
  const v = await dlg('<h3 class="dtitle">Team ' + t + lbl + '</h3>'
    + (bench.length ? '<div class="picklist">' + bench.map(m=>'<button class="pickrow" data-pid="' + m.player_id + '">' + esc(m.nickname)
        + gTag(m.kind) + '</button>').join('') + '</div>' : '<p class="dmsg">Niemand auf der Bank.</p>'),
    [{t: meIn ? 'Ich wechsle hierher' : 'Ich spiele hier', v:'me', cls:'primary'}, {t:'Gast einsetzen', v:'guest'}, {t:'Abbrechen', v:null, cancel:true}],
    o=>o.addEventListener('click', ev=>{ const b = ev.target.closest('[data-pid]'); if(!b) return; pick = b.dataset.pid; o.querySelector('.dbtns [data-i="2"]').click() }));
  try{
    const {sb} = await pSb();
    let r;
    if(pick) r = await sb.rpc('lobby_seat', {p_match:L.id, p_player:pick, p_team:t});
    else if(v === 'me') r = await sb.rpc('lobby_take_seat', {p_match:L.id, p_team:t, p_pos:sp || null});
    else if(v === 'guest'){
      const g = await pLobbyPickGuest(); if(!g) return;
      r = await sb.from('match_players').insert({match_id:L.id, player_id:g.id, team:t, position: sp || null});
    } else return;
    if(r.error) throw r.error;
    if(pick && sp && L.detail === 'full'){   // gewünschte Position setzen
      await pLobbyLoad(L.id);
      const p = L.players.find(x=>x.player_id === pick);
      if(p && p.position !== sp) await sb.rpc('lobby_swap_pos', {p_match:L.id, p_player:pick});
    }
    await pLobbyLoad(L.id); renderLobby();
  }catch(e){ toast(errText(e, 'Nicht möglich')) }
}
$('#lobBody').addEventListener('click', e=>{
  const b = e.target.closest('.lpseat,.lpchip');
  if(!b || !L || !L.lobby || b.disabled) return;
  e.stopPropagation();
  const pid = b.dataset.pid || '', me = PL.me && PL.me.id, host = pLobCan(), edit = L.state === 'lobby' && !L.lobby.q_entry;
  const pos = L.detail === 'full' && L.mode === 'double';
  if(pid){
    if(pid === me && edit && pos && b.classList.contains('lpseat')) return lpCall('lobby_swap_pos', {p_match:L.id}, 'Tauschen ging nicht');
    if(host && L.state === 'lobby') return lpPersonSheet(pid);
    return lpProfile(pid);
  }
  if(!edit) return;
  // Wer noch nicht sitzt, setzt sich mit einem Tipp. Wer schon sitzt, bekommt die Auswahl (andere, Gast, selbst wechseln).
  if(host && pMyTeam()) return lpFreeSheet(+b.dataset.st, b.dataset.sp || null);
  lpCall('lobby_take_seat', {p_match:L.id, p_team:+b.dataset.st, p_pos:b.dataset.sp || null}, 'Platz ging nicht');
});

/* ---------- Herausfordern: Schlange in der Lobby (v3.59) ----------
   Wer auf der Bank sitzt, fordert heraus und spielt gegen den Sieger. Die Datenbank setzt das nächste
   Spiel selbst (lobby_lineup), jeder im Spiel darf „Los!“ drücken, nach 3 Minuten darf jeder überspringen. */
function qOf(lob){ return lob && lob.open ? (lob.queue || []) : [] }
function qNames(e){ return e.players.map(p=>p.nickname).join(' + ') }
function qFull(e){ return e.players.length >= e.need }
function qMineIdx(lob){ return PL.me ? qOf(lob).findIndex(e=>e.players.some(p=>p.id === PL.me.id)) : -1 }
/* Herausfordern gibt es erst, wenn das Spiel steht (v3.75): alle Plätze besetzt, der Rest sitzt auf der Bank. */
function qGameSet(){
  if(!L) return false;
  const need = L.mode === 'single' ? 1 : 2;
  return [1,2].every(t=>L.players.filter(p=>p.team === t).length >= need);
}
function qCanChallenge(lob){
  if(!lob || !lob.open || !PL.me || !qGameSet()) return false;
  const here = lob.members.some(m=>m.player_id === PL.me.id && m.present);
  const playing = L.state === 'running' && !!pMyTeam();
  const seated = L.state === 'lobby' && !!lob.q_entry && !!pMyTeam();
  return here && !playing && !seated && qMineIdx(lob) < 0;
}
function pQueueCard(){
  const lob = L.lobby; if(!lob || !lob.open) return '';
  const q = qOf(lob), lh = pLobHost(), can = qCanChallenge(lob), mi = qMineIdx(lob);
  if(!q.length && !can && !lh) return '';
  if(!q.length && !qGameSet()) return '';
  if(!q.length && L.state === 'lobby' && !lob.games.length) return '';
  let h = '<div class="card hfcard"><h2>⚔ Als Nächstes' + tipBtn('queue') + '</h2>';
  if(!q.length) h += '<p class="hint" style="margin-top:0">Noch fordert niemand heraus. Wer herausfordert, spielt gegen den Sieger.</p>';
  const row = (e, i) => {
    let r = '<div class="hfrow' + (e.id === lob.q_entry ? ' on' : '') + (e.out ? ' out' : '') + '"><span class="hfn">' + (i + 1) + '</span><span class="hfps">';
    r += e.players.map(p=>'<span class="hfp' + (PL.me && p.id === PL.me.id ? ' me' : '') + '">' + esc(p.nickname)
      + gTag(p.kind)
      + (lh && !(PL.me && p.id === PL.me.id) ? '<button class="hfx" data-qout="' + p.id + '" aria-label="' + esc(p.nickname) + ' aus der Schlange nehmen">✕</button>' : '') + '</span>').join('<i>+</i>');
    if(!qFull(e)){
      r += '<i>+</i>' + (can ? '<button class="hffree" data-qjoin="' + e.id + '">＋ Platz frei</button>'
                           : '<span class="hffree ro">frei</span>')
        + (lh ? '<button class="hffree g" data-qguest="' + e.id + '">＋ Gast</button>' : '');
    }
    r += '</span><small class="hfst">' + (e.id === lob.q_entry ? 'ist dran' : e.out ? 'nicht da' : !qFull(e) ? 'wartet auf Partner' : '') + '</small></div>';
    return r;
  };
  q.slice(0, 2).forEach((e, i)=>{ h += row(e, i) });
  if(q.length > 2) h += '<details class="hfmore"' + (mi >= 2 ? ' open' : '') + '><summary>+' + (q.length - 2) + ' weitere' + (q.length - 2 === 1 ? 's' : '') + '</summary>'
    + q.slice(2).map((e, i)=>row(e, i + 2)).join('') + '</details>';
  if(mi >= 0) h += '<div class="hfmine"><span>Du bist <b>' + (mi + 1) + '.</b> in der Schlange</span><button class="link" id="qLeave">Verlassen</button></div>';
  else if(can) h += '<button class="big primary hfgo" id="qGo">⚔ Herausfordern</button>';
  if(lh && qGameSet()) h += '<button class="link hfguest" id="qGuestTeam">Gast fordert heraus</button>';
  return h + '</div>';
}
let QCD = {until:0, t:0}, DUELSEEN = '';
function pDuelCard(){
  const lob = L.lobby, e = qOf(lob).find(x=>x.id === lob.q_entry);
  if(!e) return '';
  const ids = e.players.map(p=>p.id);
  const ct = (L.players.find(p=>ids.includes(p.player_id)) || {}).team || 2, st = ct === 1 ? 2 : 1;
  const nm = t => L.players.filter(p=>p.team === t).map(p=>gName(p.nickname, p.kind)).join(' + ') || '…';
  const key = lob.q_entry + (lob.q_yield ? '+y' : ''), fresh = DUELSEEN !== key; DUELSEEN = key;
  const left = Math.max(0, lob.q_left || 0); QCD.until = Date.now() + left * 1000;
  const need = L.mode === 'single' ? 1 : 2, pos = L.detail === 'full' && L.mode === 'double';
  const full = [1,2].every(t=>L.players.filter(p=>p.team === t).length === need);
  const posOk = !pos || [1,2].every(t=>{ const ps = L.players.filter(p=>p.team === t);
    return ps.filter(p=>p.position === 'off').length === 1 && ps.filter(p=>p.position === 'def').length === 1 });
  const mine = pMyTeam(), others = qOf(lob).filter(x=>!x.out && qFull(x) && x.need === e.need).length;
  let h = '<div class="card hfduel' + (fresh ? ' hfanim' : '') + '"><div class="hflabel">⚔ Herausforderung</div>'
    + '<div class="hfvs"><div class="hft hfl"><small>' + (lob.q_yield ? 'Herausforderer' : 'Am Tisch') + '</small><b>' + nm(st) + '</b></div>'
    + '<i>VS</i><div class="hft hfr"><small>Herausforderer</small><b>' + nm(ct) + '</b></div></div>'
    + '<p class="hfcd">' + (left > 0 ? 'Antreten in <b data-qcd>' + pMMSS(left * 1000) + '</b>' : 'Die 3 Minuten sind um.') + '</p>';
  if(mine || pIsHost()) h += '<button class="big primary" id="qStart"' + (full && posOk ? '' : ' disabled') + '>Los!</button>'
    + (!full ? '<p class="hint">Es fehlen noch Spieler.</p>' : !posOk ? '<p class="hint">Je Team werden einmal Sturm und einmal Abwehr gebraucht.</p>' : '');
  else h += '<p class="hint center">Los geht es, sobald jemand am Tisch „Los!“ drückt.</p>';
  if(left <= 0) h += '<button class="big" id="qSkip">Nicht da – nächstes Team</button>';
  if(mine === st && !lob.q_yield && others >= 2) h += '<button class="link hfyield" id="qYield">Platz machen – die nächsten zwei spielen</button>';
  return h + '</div>';
}
function qTick(){
  clearInterval(QCD.t); QCD.t = 0;
  if(!document.querySelector('[data-qcd]')) return;
  QCD.t = setInterval(()=>{
    const el = document.querySelector('[data-qcd]');
    if(!el){ clearInterval(QCD.t); QCD.t = 0; return }
    const ms = QCD.until - Date.now();
    if(ms <= 0){ clearInterval(QCD.t); QCD.t = 0; pLobbyPoll(0); return }
    el.textContent = pMMSS(ms);
  }, 1000);
}
/* Herausfordern & Co. (v3.76): Sofort sichtbar „angekommen“ (Knopf gesperrt, Ladezeichen, kurzes Brummen) und
   eine kurze Sperre für alle Schlange-Aktionen, damit ein zweiter Tipp nicht ins Leere läuft. */
let QBUSY = false;
async function qCall(fn, args, msg, btn){
  if(QBUSY) return;
  QBUSY = true;
  const t0 = Date.now(), old = btn ? btn.innerHTML : '';
  if(btn){ btn.disabled = true; btn.classList.add('qbusy'); btn.innerHTML = '<span class="qspin"></span> ' + (btn.textContent.trim().replace(/^⚔\s*/, '') || '…') }
  try{ navigator.vibrate && navigator.vibrate(20) }catch(e){}
  let failed = false;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc(fn, args);
    if(error) throw error;
    await pLobbyPoll(0);
  }catch(e){ failed = true; toast(errText(e, msg)) }
  if(failed && btn && btn.isConnected){ btn.disabled = false; btn.classList.remove('qbusy'); btn.innerHTML = old }
  setTimeout(()=>{ QBUSY = false }, Math.max(0, 600 - (Date.now() - t0)));
}
function qWire(){
  const lob = L && L.lobby; if(!lob) return;
  const on = (id, fn)=>{ const e = $('#' + id); if(e) e.onclick = fn };
  on('qGo', ev=>qCall('queue_join', {p_lobby:lob.id}, 'Herausfordern ging nicht', ev.currentTarget));
  on('qLeave', ev=>qCall('queue_leave', {p_lobby:lob.id}, 'Ging nicht', ev.currentTarget));
  on('qStart', ev=>{ ev.currentTarget.disabled = true; ev.currentTarget.classList.add('qbusy'); try{ navigator.vibrate && navigator.vibrate(20) }catch(e){} pStartMatch() });
  on('qSkip', ev=>qCall('queue_skip', {p_lobby:lob.id}, 'Überspringen ging nicht', ev.currentTarget));
  on('qYield', async ()=>{
    if(!await ask('Ihr geht auf die Bank, die nächsten zwei Teams spielen gegeneinander. Ihr könnt danach wieder herausfordern.',
      {title:'Platz machen?', ok:'Platz machen', cancel:'Zurück'})) return;
    qCall('queue_yield', {p_lobby:lob.id}, 'Platz machen ging nicht');
  });
  on('qGuestTeam', async ()=>{ const g = await pLobbyPickGuest(); if(g) qCall('queue_join', {p_lobby:lob.id, p_entry:null, p_player:g.id}, 'Gast konnte nicht herausfordern') });
  document.querySelectorAll('#lobBody [data-qjoin]').forEach(b=>b.onclick = ev=>qCall('queue_join', {p_lobby:lob.id, p_entry:b.dataset.qjoin}, 'Platz ist schon weg', ev.currentTarget));
  document.querySelectorAll('#lobBody [data-qguest]').forEach(b=>b.onclick = async ()=>{
    const g = await pLobbyPickGuest(); if(g) qCall('queue_join', {p_lobby:lob.id, p_entry:b.dataset.qguest, p_player:g.id}, 'Gast konnte nicht dazu') });
  document.querySelectorAll('#lobBody [data-qout]').forEach(b=>b.onclick = ()=>qCall('queue_leave', {p_lobby:lob.id, p_player:b.dataset.qout}, 'Ging nicht'));
  qTick();
}
/* Einblendung „⚔ … fordern heraus“, sobald ein Team vollständig ist – am Zählbildschirm und in der Lobby */
const QANN = {lob:'', seen:null};
function qAnnounce(lob, show){
  if(!lob || !lob.queue) return;
  const full = lob.queue.filter(qFull);
  if(QANN.lob !== lob.id || !QANN.seen){ QANN.lob = lob.id; QANN.seen = new Set(full.map(e=>e.id)); return }
  const nw = full.filter(e=>!QANN.seen.has(e.id));
  full.forEach(e=>QANN.seen.add(e.id));
  if(nw.length && show) qBanner(nw.map(qNames).join(' · '));
}
function qBanner(txt){
  let b = $('#qBanner');
  if(!b){ b = document.createElement('div'); b.id = 'qBanner'; b.setAttribute('role', 'status'); document.body.appendChild(b) }
  b.innerHTML = '<span class="qsw">⚔</span><b>' + esc(txt) + '</b><small>fordern heraus</small>';
  b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  clearTimeout(b._t); b._t = setTimeout(()=>b.classList.remove('on'), 2800);
}
