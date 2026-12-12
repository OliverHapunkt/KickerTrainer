/* ---------- Gruppen (v3.28) ----------
   Eine Gruppe ist ein Verein oder Stammtisch. Wer den Code kennt, kann beitreten.
   Beitritt heißt: Die Mitglieder sehen deinen Nickname, deine Wertung und deine Bilanz
   im Gruppen-Bereich. Gäste gehören der Gruppe und stehen allen Mitgliedern zur Auswahl.
   Der Server prüft alles (join_group, group_view, group_leaderboard); hier ist nur Oberfläche. */
const GR = {list:null, open:null, detail:null, lb:null, kind:'double', busy:false, sub:'groups'};
try{ const s0 = localStorage.getItem('kt_gsub'); if(s0 === 'tische' || s0 === 'groups' || s0 === 'teams' || s0 === 'tour') GR.sub = s0 }catch(e){}

/* Gruppen finden (v3.68): Liste auffindbarer Gruppen, Beitritt nur per Anfrage. Ohne Code, Mitglieder oder Ergebnisse. */
const GRF = {q:'', res:null, err:null, tok:0, timer:null};
async function grFindLoad(){
  const tok = ++GRF.tok;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('groups_discover', {p_q:GRF.q.trim() || null, p_limit:30});
    if(error) throw error;
    if(tok !== GRF.tok) return;
    GRF.res = data || []; GRF.err = null;
  }catch(e){ if(tok !== GRF.tok) return; GRF.res = null; GRF.err = errText(e, 'Suche nicht möglich') }
  grFindDraw();
}
function grFindRow(g){
  const sub = [g.place, g.members + (g.members === 1 ? ' Mitglied' : ' Mitglieder')].filter(Boolean).join(' · ');
  const btn = g.requested ? '<button class="link" data-gcancel="' + g.id + '">Zurückziehen</button>'
    : g.declined ? '<small>abgelehnt</small>'
    : '<button class="link" data-greq="' + g.id + '" data-gname="' + esc(g.name) + '">Anfragen</button>';
  return '<div class="mrow grfrow"><div><b>' + esc(g.name) + '</b><small>' + esc(sub) + (g.requested ? ' · angefragt' : '') + '</small></div><span>' + btn + '</span></div>';
}
function grFindDraw(){
  const el = $('#grFres'); if(!el) return;
  if(GRF.err) el.innerHTML = '<p class="lead">' + esc(GRF.err) + '</p>';
  else if(GRF.res === null) el.innerHTML = '<p class="hint" style="margin:0">Suche …</p>';
  else if(!GRF.res.length) el.innerHTML = '<p class="lead">' + (GRF.q.trim() ? 'Keine Gruppe gefunden.' : 'Noch keine Gruppe auffindbar.')
    + ' Gruppen erscheinen hier, wenn ein Admin sie auffindbar macht.</p>';
  else el.innerHTML = GRF.res.map(grFindRow).join('');
}
async function grRequest(id, name){
  if(GR.busy) return;
  const ok = await ask('Die Admins von „' + name + '“ sehen deinen Nickname. Erst wenn einer bestätigt, bist du Mitglied und siehst Rangliste, '
    + 'Mitglieder und Spiele der Gruppe.', {title:'Beitritt anfragen?', ok:'Anfragen'});
  if(!ok) return;
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('group_request', {p_group:id});
    if(error) throw error;
    toast('Angefragt – ein Admin muss noch bestätigen');
    GRF.res = null; grFindLoad();
  }catch(e){ toast(errText(e, 'Anfrage nicht möglich')) }
  finally{ GR.busy = false }
}
async function grRequestCancel(id){
  if(GR.busy) return;
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('group_request_cancel', {p_group:id});
    if(error) throw error;
    GRF.res = null; grFindLoad();
  }catch(e){ toast(errText(e, 'Zurückziehen nicht möglich')) }
  finally{ GR.busy = false }
}
async function grLoadReqs(id){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('group_requests_list', {p_group:id});
    if(error) throw error;
    GR.reqs = {id, rows:data || []};
  }catch(e){ GR.reqs = {id, rows:null} }
  if(curScreen() === 'groups' && GR.open === id) renderGroups();
}
async function grAnswer(gid, pid, ok){
  if(GR.busy) return;
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('group_request_answer', {p_group:gid, p_player:pid, p_ok:ok});
    if(error) throw error;
    toast(ok ? 'Aufgenommen' : 'Abgelehnt');
    GR.reqs = null; GR.list = null; await grLoadDetail(gid);
  }catch(e){ toast(errText(e, 'Antwort nicht möglich')) }
  finally{ GR.busy = false }
}
/* Ort der Gruppe (v3.71): Name, Stadt und Standort einmal eintragen; die Tische, die ihn übernehmen, ziehen nach. Standort gerundet auf ca. 100 m. */
async function grSetLoc(d, del){
  if(GR.busy) return;
  let v = {name:'', city:'', geo:null};
  if(!del){
    const l = d.loc || {};
    let geo = l.lat != null ? {lat:+l.lat, lon:+l.lon} : null;
    const lab = (id, txt) => '<label class="hint tplab" for="' + id + '">' + txt + '</label>';
    v = await dlg('<h3 class="dtitle">Ort der Gruppe</h3>'
      + '<p class="dmsg">Wo stehen die Tische der Gruppe? Der Standort wird auf ca. 100 m gerundet gespeichert. Ob ein Tisch öffentlich auffindbar ist, entscheidest du je Tisch.</p>'
      + lab('glName', 'Ortsname') + '<input type="text" class="dinput" id="glName" maxlength="60" placeholder="z. B. Vereinsheim" value="' + esc(l.name || '') + '">'
      + lab('glCity', 'Stadt') + '<input type="text" class="dinput" id="glCity" maxlength="60" placeholder="z. B. Ulm" value="' + esc(l.city || '') + '">'
      + '<div class="tpgeo"><span class="tpgeot"></span><div class="tpgeob"><button type="button" class="link" id="glGeo">Standort hier setzen</button><button type="button" class="link" id="glGeoX">Entfernen</button></div></div>',
      [{t:'Speichern', cls:'primary', v:x => ({name:x.querySelector('#glName').value, city:x.querySelector('#glCity').value, geo})}, {t:'Abbrechen', v:null, cancel:true}],
      x => {
        const out = x.querySelector('.tpgeot'), setB = x.querySelector('#glGeo'), delB = x.querySelector('#glGeoX');
        const draw = () => { out.textContent = geo ? '📍 Standort gesetzt (' + geo.lat.toFixed(3) + ', ' + geo.lon.toFixed(3) + ')' : 'Kein Standort'; delB.classList.toggle('hidden', !geo); setB.textContent = geo ? 'Neu setzen' : 'Standort hier setzen' };
        draw();
        delB.onclick = () => { geo = null; draw() };
        setB.onclick = () => {
          if(!navigator.geolocation){ toast('Standort wird hier nicht unterstützt'); return }
          out.textContent = 'Suche Standort …';
          navigator.geolocation.getCurrentPosition(
            pos => { geo = {lat:pos.coords.latitude, lon:pos.coords.longitude}; draw() },
            err => { draw(); toast(err && err.code === 1 ? 'Standort nicht erlaubt – bitte in den Browser-Einstellungen freigeben' : 'Standort nicht gefunden, bitte noch einmal') },
            {enableHighAccuracy:true, timeout:12000, maximumAge:0});
        };
      });
    if(!v) return;
  } else if(!await ask('Der Ort wird bei der Gruppe gelöscht. Tische, die ihn übernommen haben, haben danach keinen Ort mehr und sind nicht mehr auffindbar.', {title:'Ort entfernen?', ok:'Entfernen', danger:true})) return;
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('group_set_place', {p_group:d.id, p_name:v.name, p_city:v.city, p_lat:v.geo ? v.geo.lat : null, p_lon:v.geo ? v.geo.lon : null});
    if(error) throw error;
    TQ.rows = {}; TQ.at = {};
    toast(del ? 'Ort entfernt' : 'Ort gespeichert');
    GR.detail = null; renderGroups(); grLoadDetail(d.id);
  }catch(e){ toast(errText(e, 'Speichern nicht möglich')) }
  finally{ GR.busy = false }
}
async function grSetFind(d, on){
  if(GR.busy) return;
  let place = d.place || '';
  if(on){
    const v = await askText(d.discoverable ? 'Ort ändern' : 'Gruppe auffindbar machen', {placeholder:'z. B. Köln', max:60, value:place, ok:'Speichern',
      hint:'Name, Ort und Mitgliederzahl sind dann für alle in der App sichtbar. Wer beitreten will, schickt eine Anfrage – du bestätigst. Der Ort ist freiwillig.'});
    if(v === null) return;
    place = v.trim();
    if(place && place.length < 2){ toast('Der Ort braucht mindestens 2 Zeichen'); return }
  }
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('group_set_find', {p_group:d.id, p_on:on, p_place:on ? (place || null) : null});
    if(error) throw error;
    GR.detail = null; renderGroups(); grLoadDetail(d.id);
  }catch(e){ toast(errText(e, 'Speichern nicht möglich')) }
  finally{ GR.busy = false }
}

function grCodeShow(c){ return c ? c.slice(0,4) + ' ' + c.slice(4) : '' }

async function grLoadList(){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('my_groups');
    if(error) throw error;
    GR.list = data || []; GR.err = null;
    PL.groups = GR.list.map(g=>({id:g.id, name:g.name})); savePL();
  }catch(e){ GR.list = GR.list || null; GR.err = errText(e, 'Gruppen konnten nicht geladen werden') }
  if(curScreen() === 'groups') renderGroups();
}

async function grLoadDetail(id){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('group_view', {p_group:id});
    if(error) throw error;
    if(GR.open === id){ GR.detail = data; if(data && data.requests && !(GR.reqs && GR.reqs.id === id)) grLoadReqs(id) }
  }catch(e){
    if(GR.open === id){ GR.detail = {err:errText(e, 'Gruppe konnte nicht geladen werden')} }
  }
  if(curScreen() === 'groups' && GR.open === id) renderGroups();
}

async function grLoadLb(id){
  const kind = GR.kind;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('group_leaderboard', {p_group:id, p_kind:kind});
    if(error) throw error;
    GR.lb = {id, kind, rows:data || []};
  }catch(e){ GR.lb = {id, kind, rows:null} }
  if(curScreen() === 'groups' && GR.open === id) renderGroups();
}

/* Einladungslink ohne Konto (v3.78): „Du wurdest eingeladen“, dann zur Anmeldung; der Code bleibt gemerkt (qr.js). */
let GRW = {code:null, name:undefined};
async function grWelcome(el, code){
  if(GRW.code !== code){ GRW = {code, name:undefined};
    (async()=>{ try{ const sb = await sbInit(); const {data} = await sb.rpc('group_invite_info', {p_code:code}); GRW.name = data && data.name || null }catch(e){ GRW.name = null }
      if(curScreen() === 'groups' && !pLoggedIn()) renderGroups() })() }
  const nm = GRW.name;
  el.innerHTML = '<div class="card grwelcome"><h2>' + (nm ? 'Einladung: „' + esc(nm) + '“' : 'Du wurdest in eine Gruppe eingeladen') + '</h2>'
    + '<p class="lead">' + (nm === undefined ? 'Einladung wird geprüft …' : 'Mit einem Konto trittst du bei und siehst Wertung und Bilanz der Gruppe. Das Konto legst du nur einmal an.') + '</p>'
    + '<button class="big primary" id="grwGo">Konto anlegen und beitreten</button>'
    + '<button class="link" id="grwHave">Ich habe schon ein Konto</button>'
    + '<button class="link" id="grwNo">Einladung verwerfen</button></div>';
  const toAcct = ()=>{ AC_BACK = 'groups'; go('settings'); setView('profil') };
  $('#grwGo').onclick = toAcct; $('#grwHave').onclick = toAcct;
  $('#grwNo').onclick = ()=>{ qrPendingClear('group'); GRW = {code:null, name:undefined}; renderGroups() };
}

function renderGroups(){
  const el = $('#groupsBody'); if(!el) return;
  if(!pLoggedIn() && typeof qrPending === 'function' && qrPending('group')) return grWelcome(el, qrPending('group'));
  if(!pLoggedIn()){
    el.innerHTML = '<div class="card"><h2>Konto nötig</h2><p class="lead">Gruppen liegen auf dem Server. Dafür brauchst du ein Konto.</p>'
      + '<button class="big primary" id="grToAcct">Zur Anmeldung</button></div>';
    $('#grToAcct').onclick = ()=>{ AC_BACK = 'groups'; go('settings'); setView('profil') };
    return;
  }
  if(!PL.me){
    el.innerHTML = '<div class="card"><p class="hint" style="margin:0">Wird geladen …</p></div>';
    if(!GR.meTry){ GR.meTry = true; pLoadMe().catch(()=>{}).then(()=>{ GR.meTry = false; if(curScreen()==='groups') renderGroups() }) }
    return;
  }
  if(GR.open) return renderGroupDetail(el);
  const subHead = '<div class="filters"><div class="chips sc" id="grSub"></div></div>';
  if(typeof qrPending === 'function' && qrPending('group')) GR.sub = 'groups';   // Gruppen-Link: gleich zur Gruppenansicht
  const subChips = ()=>chips($('#grSub'), [{v:'tische',t:'Tische'},{v:'groups',t:'Gruppen'},{v:'tour',t:'Turniere'},{v:'teams',t:'Teams'}], v=>GR.sub===v,
    v=>{ GR.sub = v; try{ localStorage.setItem('kt_gsub', v) }catch(e){} if(v === 'teams') TM.list = null }, ()=>{ renderGroups(); window.scrollTo(0,0) });
  if(GR.sub === 'tische' && typeof renderTische === 'function'){ renderTische(el, subHead); subChips(); return }
  if(GR.sub === 'teams'){ renderTeams(el, subHead); subChips(); return }
  if(GR.sub === 'tour' && typeof renderTourList === 'function'){ renderTourList(el, subHead); subChips(); return }
  if(GR.list === null && GR.err){
    el.innerHTML = '<div class="card"><p class="lead">' + esc(GR.err) + '</p><button class="big" id="grRetry">Nochmal versuchen</button></div>';
    $('#grRetry').onclick = ()=>{ GR.err = null; GR.tried = false; renderGroups() };
    return;
  }
  if(GR.list === null){
    el.innerHTML = '<div class="card"><p class="hint" style="margin:0">Wird geladen …</p></div>';
    if(!GR.loading){ GR.loading = true; grLoadList().then(()=>{ GR.loading = false }) }
    return;
  }
  let h = subHead;
  if(GR.list.length){
    h += '<div class="card"><h2>Meine Gruppen</h2>' + GR.list.map(g=>'<button class="pickrow" data-gid="' + g.id + '">' + esc(g.name)
      + '<small>' + g.members + (g.members === 1 ? ' Mitglied' : ' Mitglieder') + (g.role === 'owner' ? ' · Gründer' : '') + (g.requests ? ' · ' + g.requests + (g.requests === 1 ? ' Anfrage' : ' Anfragen') : '') + '</small></button>').join('') + '</div>';
  } else {
    h += '<div class="card"><h2>Gruppen</h2><p class="lead">Eine Gruppe ist ein Verein oder Stammtisch: gemeinsame Gästeliste und eine eigene Rangliste.</p></div>';
  }
  h += '<div class="card"><button class="big primary" id="grNew">Gruppe anlegen</button>'
     + '<button class="big" id="grJoin" style="margin-top:8px">Mit Code beitreten</button></div>';
  h += '<div class="card" id="grFindCard"><h2>Gruppen finden</h2><input type="search" id="grFq" class="dinput" placeholder="Name oder Ort" autocomplete="off" value="' + esc(GRF.q) + '">'
     + '<div id="grFres"></div></div>';
  el.innerHTML = h; subChips();
  el.onclick = e=>{
    const b = e.target.closest('[data-gid]'); if(b) return grOpen(b.dataset.gid);
    const rq = e.target.closest('[data-greq]'); if(rq) return grRequest(rq.dataset.greq, rq.dataset.gname);
    const cn = e.target.closest('[data-gcancel]'); if(cn) return grRequestCancel(cn.dataset.gcancel);
  };
  $('#grFq').oninput = e=>{ GRF.q = e.target.value; GRF.res = null; grFindDraw(); clearTimeout(GRF.timer); GRF.timer = setTimeout(grFindLoad, 350) };
  if(GRF.res === null && !GRF.err) grFindLoad(); else grFindDraw();
  $('#grNew').onclick = grCreate;
  $('#grJoin').onclick = ()=>grJoin();
  if(typeof qrPending === 'function' && qrPending('group')){ const gc = qrPending('group'); qrPendingClear('group'); setTimeout(()=>grJoin(gc), 50) }
}

function grOpen(id){
  GR.open = id; GR.detail = null; GR.lb = null; GR.reqs = null; renderGroups(); window.scrollTo(0,0);
  grLoadDetail(id); grLoadLb(id);
}
function grClose(){ GR.open = null; GR.detail = null; GR.lb = null; GR.reqs = null; GR.list = null; GR.tried = false; renderGroups(); window.scrollTo(0,0) }

async function grCreate(){
  if(GR.busy) return;
  const v = await askText('Neue Gruppe', {placeholder:'z. B. Kickerfreunde', max:40, ok:'Anlegen',
    hint:'Der Name ist für alle sichtbar, die beitreten. Du bekommst danach einen Code zum Weitergeben.'});
  if(v === null) return;
  if(v.trim().length < 2){ toast('Mindestens 2 Zeichen'); return }
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('create_group', {p_name:v.trim()});
    if(error) throw error;
    GR.list = null; grOpen(data.id);
  }catch(e){ toast(errText(e, 'Gruppe konnte nicht angelegt werden')) }
  finally{ GR.busy = false }
}

async function grJoin(pre){
  if(GR.busy) return;
  const v = typeof pre === 'string' ? pre : await askText('Mit Code beitreten', {placeholder:'8 Zeichen', max:12, ok:'Weiter',
    scan:typeof qrScan === 'function' ? ()=>qrScan('group') : null,
    hint:'Den Code bekommst du von jemandem aus der Gruppe – eintippen oder den QR-Code scannen.'});
  if(v === null) return;
  GR.busy = true;
  try{
    const {sb} = await pSb();
    const pv = await sb.rpc('group_preview', {p_code:v});
    if(pv.error) throw pv.error;
    if(pv.data.already){ toast('Du bist schon in „' + pv.data.name + '“'); GR.busy = false; GR.list = null; renderGroups(); return }
    const ok = await ask('Wer in „' + pv.data.name + '“ ist (' + pv.data.members + ' Mitglieder), sieht danach deinen Nickname, '
      + 'deine Wertung und deine Bilanz im Gruppen-Bereich. Du kannst jederzeit wieder austreten.',
      {title:'Dieser Gruppe beitreten?', ok:'Beitreten'});
    if(!ok){ GR.busy = false; return }
    const {data, error} = await sb.rpc('join_group', {p_code:v});
    if(error) throw error;
    GR.list = null; GR.busy = false; grOpen(data.id);
  }catch(e){ toast(errText(e, 'Beitritt nicht möglich')) }
  finally{ GR.busy = false }
}

function renderGroupDetail(el){
  const d = GR.detail;
  let h = '<button class="link" id="grBack" style="padding-left:0">‹ Gruppen</button>';
  if(!d){ el.innerHTML = h + '<div class="card"><p class="hint" style="margin:0">Wird geladen …</p></div>'; $('#grBack').onclick = grClose; return }
  if(d.err){ el.innerHTML = h + '<div class="card"><p class="lead">' + esc(d.err) + '</p></div>'; $('#grBack').onclick = grClose; return }
  const admin = d.role === 'owner' || d.role === 'admin';
  h += '<div class="card"><h2>' + esc(d.name) + '</h2>'
     + '<p class="lead grchead">Einladungscode' + qrBtn(d.code, 'group').replace('data-qrk', 'data-qrl="' + esc(grCodeShow(d.code)) + '" data-qrk') + '</p><p class="grcode" id="grCode">' + esc(grCodeShow(d.code)) + '</p>'
     + '<button class="big primary" id="grShare">Einladungslink teilen</button>'
     + '<button class="link" id="grCopy">Nur den Code kopieren</button>'
     + '<p class="hint">Wer den Code kennt, kann beitreten und sieht dann Nickname, Wertung und Bilanz der Mitglieder.</p></div>';
  if(admin){
    const rq = GR.reqs && GR.reqs.id === d.id ? GR.reqs : null;
    if(d.requests){
      h += '<div class="card"><h2>Anfragen (' + d.requests + ')</h2>';
      if(!rq) h += '<p class="hint" style="margin:0">Wird geladen …</p>';
      else if(!rq.rows) h += '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>';
      else h += rq.rows.map(r=>'<div class="mrow"><div><b>' + esc(r.nick) + '</b></div><span><button class="link" data-gans="' + r.id + '" data-ok="1">Aufnehmen</button>'
        + ' <button class="link" data-gans="' + r.id + '" data-ok="0">Ablehnen</button></span></div>').join('');
      h += '</div>';
    }
    h += '<div class="card"><h2>Auffindbarkeit</h2>'
      + (d.discoverable ? '<p class="lead">Die Gruppe ist auffindbar' + (d.place ? ' (' + esc(d.place) + ')' : '') + '. Andere sehen Name, Ort und Mitgliederzahl und können den Beitritt anfragen.</p>'
          + '<button class="big" id="grFindPlace">Ort ändern</button><button class="big" id="grFindOff" style="margin-top:8px">Nicht mehr auffindbar</button>'
        : '<p class="lead">Aus. Beitreten geht nur mit dem Einladungscode.</p><button class="big" id="grFindOn">Gruppe auffindbar machen</button>')
      + '</div>';
  }
  // v3.71: Ort der Gruppe – Tische der Gruppe können ihn übernehmen (Tischseite › Ort und Seriennummer)
  if(d.loc || d.role === 'owner' || d.role === 'admin'){
    const adm = d.role === 'owner' || d.role === 'admin';
    h += '<div class="card"><h2>Ort der Gruppe</h2>'
      + (d.loc ? '<p class="lead">' + esc([d.loc.name, d.loc.city].filter(Boolean).join(', ') || 'Nur Standort') + (d.loc.lat != null ? ' · 📍 Standort gesetzt' : '') + '</p>'
          + '<p class="hint" style="margin-top:0">Neue Tische der Gruppe übernehmen den Ort von selbst. Bestehende Tische schalten das auf ihrer Tischseite unter „Ort und Seriennummer“ ein.</p>'
        : '<p class="lead">Noch kein Ort. Trage ihn einmal ein, dann können alle Tische der Gruppe ihn übernehmen (praktisch für Vereine mit mehreren Tischen am selben Ort).</p>')
      + (adm ? '<button class="big" id="grLocEdit">' + (d.loc ? 'Ort ändern' : 'Ort festlegen') + '</button>'
          + (d.loc ? '<button class="big" id="grLocDel" style="margin-top:8px">Ort entfernen</button>' : '') : '')
      + '</div>';
  }
  if(typeof tqPlacesCard === 'function') h += tqPlacesCard(d.id);
  if(typeof tqCard === 'function') h += tqCard(d.id);
  if(typeof tourGroupCard === 'function') h += tourGroupCard(d.id);
  h += '<div class="filters"><div class="chips sc" id="grKind"></div></div>';
  const lb = GR.lb && GR.lb.id === d.id && GR.lb.kind === GR.kind ? GR.lb : null;
  h += '<div class="card"><h2>Rangliste</h2>';
  if(!lb) h += '<p class="hint" style="margin:0">Wird geladen …</p>';
  else if(!lb.rows) h += '<p class="hint" style="margin:0">Konnte nicht geladen werden.</p>';
  else if(!lb.rows.length) h += '<p class="lead">Noch keine gewerteten Spiele. Zählt nur, wenn beide Seiten ein Konto haben und bestätigen.</p>';
  else h += lb.rows.map((r,i)=>'<div class="mrow lbrow' + (r.me ? ' me' : '') + '"><b class="lbpos">' + (i + 1) + '</b><div><b>' + esc(r.tname || r.nick)
      + '</b><small>' + (r.tname ? esc(r.nick) + ' · ' : '') + r.games + (r.games === 1 ? ' Spiel' : ' Spiele') + '</small></div><span><b>' + r.rating + '</b></span></div>').join('');
  h += '</div>';
  h += '<div class="card"><h2>Mitglieder (' + d.members.length + ')</h2>'
     + d.members.map(m=>'<div class="mrow"><div><b class="plink" data-prof="' + m.id + '" data-nick="' + esc(m.nick) + '">' + esc(m.nick) + '</b>' + (m.me ? '<small>du</small>' : '')
       + '</div><span><small>' + (m.role === 'owner' ? 'Gründer' : m.role === 'admin' ? 'Stellvertreter' : '') + '</small></span></div>').join('') + '</div>';
  h += '<div class="card"><h2>Gäste der Gruppe</h2>'
     + (d.guests.length ? d.guests.map(g=>'<div class="mrow"><div><b>' + esc(g.nick) + '</b></div>'
         + (admin ? '<button class="link" data-gdel="' + g.id + '">Löschen</button>' : '') + '</div>').join('')
       : '<p class="lead">Noch keine. Gäste der Gruppe stehen allen Mitgliedern bei der Aufstellung zur Auswahl.</p>')
     + '<button class="big" id="grGuest" style="margin-top:8px">Gast anlegen</button></div>';
  h += '<div class="card">' + (d.role === 'owner'
      ? '<p class="hint" style="margin:0">Als Gründer kannst du nicht austreten. Löschen ist möglich, sobald keine Gäste mehr in der Gruppe sind.</p>'
        + '<button class="big dangerbtn" id="grDel" style="margin-top:8px">Gruppe löschen</button>'
      : '<button class="big" id="grLeave">Gruppe verlassen</button>') + '</div>';
  el.innerHTML = h;
  el.onclick = null;
  $('#grBack').onclick = grClose;
  $('#grShare').onclick = async ()=>{
    const url = qrJoinUrl(d.code, 'group'), text = 'Komm in unsere Kickergruppe „' + d.name + '“ in der KickerApp:';
    try{
      if(navigator.share){ await navigator.share({title:'KickerApp · ' + d.name, text, url}); return }
      await navigator.clipboard.writeText(text + '\n' + url); toast('Einladungslink kopiert')
    }catch(e){ if(e && e.name === 'AbortError') return; try{ await navigator.clipboard.writeText(url); toast('Link kopiert') }catch(e2){ toast('Teilen geht hier nicht – Code abschreiben') } }
  };
  $('#grCopy').onclick = async ()=>{
    try{ await navigator.clipboard.writeText(d.code); toast('Code kopiert') }catch(e){ toast('Kopieren nicht möglich – Code abschreiben') }
  };
  chips($('#grKind'), [{v:'single',t:'Einzel'},{v:'double',t:'Doppel'},{v:'team',t:'Paarungen'}], v=>GR.kind===v,
    v=>{ GR.kind = v }, ()=>{ renderGroups(); grLoadLb(d.id) });
  $('#grGuest').onclick = ()=>grAddGuest(d.id);
  el.querySelectorAll('[data-gans]').forEach(b=>b.onclick = ()=>grAnswer(d.id, b.dataset.gans, b.dataset.ok === '1'));
  { const b1 = $('#grLocEdit'), b2 = $('#grLocDel'); if(b1) b1.onclick = ()=>grSetLoc(d, false); if(b2) b2.onclick = ()=>grSetLoc(d, true) }
  [['#grFindOn', true], ['#grFindPlace', true], ['#grFindOff', false]].forEach(([q, on])=>{ const b = $(q); if(b) b.onclick = ()=>grSetFind(d, on) });
  el.querySelectorAll('[data-gdel]').forEach(b=>b.onclick = ()=>grDelGuest(d.id, b.dataset.gdel));
  const lv = $('#grLeave'); if(lv) lv.onclick = ()=>grLeave(d);
  const dl = $('#grDel'); if(dl) dl.onclick = ()=>grDelete(d);
  if(typeof tqWire === 'function') tqWire(d.id);
  if(typeof tourGroupWire === 'function') tourGroupWire(d.id);
}

async function grAddGuest(gid){
  const v = await askText('Gast der Gruppe', {placeholder:'Vorname oder Kürzel', max:20, ok:'Anlegen',
    hint:'Alle Mitglieder sehen den Namen und können den Gast in Spiele aufnehmen.'});
  if(v === null) return;
  const nick = v.trim();
  if(nick.length < 3){ toast('Mindestens 3 Zeichen'); return }
  try{
    const {sb} = await pSb();
    const {error} = await sb.from('players').insert({group_id:gid, nickname:nick, kind:'guest'});
    if(error) throw error;
    grLoadDetail(gid);
  }catch(e){
    toast(/duplicate|unique/i.test(String(e.message||e)) ? 'Den Namen gibt es schon – unterscheide ihn, z. B. „' + nick + ' M.“' : errText(e, 'Nicht angelegt'));
  }
}

async function grDelGuest(gid, pid){
  if(!await ask('Der Gast wird gelöscht. Hat er schon gespielt, geht das nicht.', {title:'Gast löschen?', ok:'Löschen', danger:true})) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.from('players').delete().eq('id', pid);
    if(error) throw error;
    grLoadDetail(gid);
  }catch(e){ toast('Der Gast hat schon gespielt und bleibt erhalten') }
}

async function grLeave(d){
  if(!await ask('Du siehst die Gruppe danach nicht mehr. Mit dem Code kannst du wieder beitreten.', {title:'„' + d.name + '“ verlassen?', ok:'Verlassen'})) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('leave_group', {p_group:d.id});
    if(error) throw error;
    if(PL.cfg.group === d.id){ PL.cfg.group = null; savePL() }
    grClose();
  }catch(e){ toast(errText(e, 'Austreten nicht möglich')) }
}

async function grDelete(d){
  if(!await ask('Die Gruppe und ihre Mitgliederliste werden gelöscht. Gespielte Spiele bleiben in der Bilanz.', {title:'„' + d.name + '“ löschen?', ok:'Löschen', danger:true})) return;
  try{
    const {sb} = await pSb();
    const {error, count} = await sb.from('groups').delete({count:'exact'}).eq('id', d.id);
    if(error) throw error;
    if(PL.cfg.group === d.id){ PL.cfg.group = null; savePL() }
    grClose();
  }catch(e){ toast(/Gäste/.test(String(e.message||e)) ? 'Die Gruppe hat noch Gäste – zuerst löschen' : errText(e, 'Löschen nicht möglich')) }
}

/* Für die Spielansicht: Gruppen-Gäste der gewählten Gruppe laden */
async function grLoadGuestsFor(gid){
  PL.groupGuests = [];
  if(!gid) return;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('group_view', {p_group:gid});
    if(error) throw error;
    PL.groupGuests = (data.guests || []).map(g=>({id:g.id, nickname:g.nick}));
  }catch(e){}
}

// Tische einer offenen Gruppe alle 20 s auffrischen, solange man draufschaut (v3.50)
setInterval(()=>{ if(typeof tqWant === 'function' && curScreen() === 'groups' && GR.open && document.visibilityState === 'visible') tqWant(GR.open) }, 20e3);
