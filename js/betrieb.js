'use strict';
/* ---------- Betrieb (v3.48) ----------
   Nur für den Betreiber: Mehr › Betrieb zeigt Zahlen zur Nutzung (Registrierungen, Spiele, Lobbys, Training, Bindung).
   Der Eintrag erscheint nur, wenn der Server das Konto als Admin kennt (is_admin). Die Zahlen liefert admin_stats();
   die Prüfung läuft in der Datenbank. Nur Zahlen, bei neuen Konten Nickname, Datum und Kontoart – keine einzelnen Spiele. */
const BB = {uid:null, admin:false, data:null, err:null, loading:false, fb:null, fbAll:false};
SET_TITLE.betrieb = 'Betrieb';

async function bbCheck(){
  const uid = CL && CL.user ? CL.user.id : null;
  if(uid === BB.uid) return;
  BB.uid = uid; BB.admin = false; BB.data = null; BB.err = null; BB.fb = null;
  if(!uid){ bbSync(); return }
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('is_admin');
    if(!error && data === true && BB.uid === uid) BB.admin = true;
  }catch(e){ /* kein Admin oder offline: Eintrag bleibt verborgen */ }
  if(BB.admin) bbFbLoad(true);
  bbSync(); if(BB.admin && SETV === 'betrieb') bbRender();
}

function bbSync(){
  const menu = $('#setMenu'); if(!menu) return;
  let row = $('#smBetrieb');
  if(!row){
    row = document.createElement('button'); row.type = 'button'; row.id = 'smBetrieb'; row.className = 'card setrow hidden';
    row.dataset.go = 'betrieb';
    row.innerHTML = '<span><b>Betrieb</b><small id="smBetriebSub">Rückmeldungen, Registrierungen, Spiele, Nutzung</small></span><i>›</i>';
    menu.appendChild(row);
  }
  row.classList.toggle('hidden', !BB.admin);
  const sub = $('#smBetriebSub'); if(sub) sub.textContent = BB.fb && BB.fb.neu ? BB.fb.neu + ' neue Rückmeldung' + (BB.fb.neu === 1 ? '' : 'en') + ' · Registrierungen, Spiele' : 'Rückmeldungen, Registrierungen, Spiele, Nutzung';
  let card = $('#betrieb');
  if(!card){
    card = document.createElement('div'); card.id = 'betrieb'; card.dataset.grp = 'betrieb';
    $('#settings').appendChild(card);
  }
  card.classList.toggle('hidden', !BB.admin);
  if(!BB.admin && SETV === 'betrieb') setView(null);
}

const bbN = v => v == null ? '–' : String(v);
const bbPct = (a, b) => b ? Math.round(100 * a / b) + ' %' : '–';
const bbKv = (k, v) => '<div class="kv"><span>' + k + '</span><b>' + v + '</b></div>';
function bbBars(arr){
  const mx = Math.max(1, ...arr.map(x => x[1]));
  return '<div class="bbbars" aria-hidden="true">' + arr.map(([d, n]) =>
    '<i title="' + esc(d.slice(8) + '.' + d.slice(5, 7) + '.: ' + n) + '" style="height:' + Math.max(n ? 8 : 2, Math.round(100 * n / mx)) + '%"></i>').join('')
    + '</div><div class="bbaxis"><span>vor 30 Tagen</span><span>heute</span></div>';
}
function bbDate(s){
  const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('de-DE', {day:'2-digit', month:'2-digit'}) + ' ' + d.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'});
}

async function bbLoad(){
  if(BB.loading) return; BB.loading = true; BB.err = null; bbRender();
  try{
    const {sb} = await pSb();
    const [r, f] = await Promise.all([sb.rpc('admin_stats'), sb.rpc('admin_feedback')]);
    if(r.error) throw r.error;
    BB.data = r.data;
    if(!f.error) BB.fb = f.data;
  }catch(e){ BB.err = errText(e) }
  BB.loading = false; bbRender(); bbSync();
}

/* Rückmeldungen: Liste laden (quiet = nur Zähler fürs Menü) */
async function bbFbLoad(quiet){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('admin_feedback');
    if(!error){ BB.fb = data; bbSync(); if(!quiet) bbRender() }
  }catch(e){ /* offline: Liste bleibt, wie sie war */ }
}
const FB_LABEL = {idee:'Idee', fehler:'Fehler', lob:'Lob', frage:'Frage'};
function bbFbHtml(){
  const f = BB.fb; if(!f) return '';
  const items = f.items || [], open = items.filter(x => x.status !== 'erledigt'), done = items.length - open.length;
  const shown = BB.fbAll ? items : open;
  return '<div class="card" id="bbFb"><h2>Rückmeldungen</h2>'
    + '<p class="hint" style="margin:0 0 8px">' + f.neu + ' neu · ' + f.gesamt + ' gesamt</p>'
    + (shown.length ? shown.map(x => '<div class="fbitem st-' + esc(x.status) + '" data-id="' + esc(x.id) + '">'
        + '<div class="fbhead"><span class="fbkind k-' + esc(x.kind) + '">' + esc(FB_LABEL[x.kind] || x.kind) + '</span><b>' + esc(x.nick) + '</b><small>' + esc(bbDate(x.created_at)) + '</small></div>'
        + '<p class="fbbody">' + esc(x.body).replace(/\n/g, '<br>') + '</p>'
        + '<small class="fbctx">' + esc([x.ctx && x.ctx.v ? 'v' + x.ctx.v : '', x.ctx && x.ctx.tab, x.ctx && x.ctx.pwa === 'true' ? 'App' : 'Browser', x.ctx && x.ctx.screen].filter(Boolean).join(' · ')) + '</small>'
        + '<div class="fbact">'
        + (x.status === 'neu' ? '<button class="link" data-fbs="gelesen">Gelesen</button>' : '')
        + (x.status !== 'erledigt' ? '<button class="link" data-fbs="erledigt">Erledigt</button>' : '<button class="link" data-fbs="neu">Wieder öffnen</button>')
        + '<button class="link danger" data-fbdel="1">Löschen</button></div></div>').join('')
      : '<p class="hint" style="margin:0">' + (items.length ? 'Alles erledigt.' : 'Noch keine Rückmeldungen.') + '</p>')
    + (done ? '<button class="link" id="bbFbAll">' + (BB.fbAll ? 'Erledigte ausblenden' : 'Erledigte zeigen (' + done + ')') + '</button>' : '')
    + '</div>';
}
async function bbFbAct(id, st, del){
  try{
    const {sb} = await pSb();
    if(del){ if(!await ask('Diese Rückmeldung endgültig löschen?', {ok: 'Löschen', danger: true})) return;
      const {error} = await sb.rpc('admin_feedback_delete', {p_id: id}); if(error) throw error }
    else { const {error} = await sb.rpc('admin_feedback_set', {p_id: id, p_status: st}); if(error) throw error }
    await bbFbLoad();
  }catch(e){ toast(errText(e, 'Nicht geklappt')) }
}

function bbRender(){
  const el = $('#betrieb'); if(!el || !BB.admin) return;
  const d = BB.data;
  if(!d){
    el.innerHTML = '<div class="card"><h2>Betrieb</h2><p class="hint" style="margin:0">' + esc(BB.err || 'Lade …') + '</p></div>';
    if(!BB.loading && !BB.err) bbLoad();
    return;
  }
  const k = d.konten, a = d.aktiv, s = d.spiele, l = d.lobbys, g = d.gruppen, t = d.training, b = d.bindung, z = d.zustimmung;
  el.innerHTML = bbFbHtml()
    + '<div class="card"><h2>Registrierungen</h2>'
    + bbKv('Konten gesamt', k.gesamt) + bbKv('neu in 7 Tagen', k.tage7) + bbKv('neu in 30 Tagen', k.tage30)
    + bbKv('Anmeldung per Code / E-Mail', k.code + ' / ' + k.email) + bbKv('Gäste angelegt', k.gaeste)
    + bbBars(k.verlauf)
    + '<div class="blockh">Zuletzt neu</div>'
    + (k.neu.length ? k.neu.map(n => '<div class="kv"><span>' + esc(n.nick) + ' <small>' + esc(n.art) + ' · ' + esc(bbDate(n.at)) + '</small></span><b>'
        + n.spiele + ' Sp. · ' + n.training + ' Tr.</b></div>').join('') : '<p class="hint">Noch keine.</p>')
    + '</div>'
    + '<div class="card"><h2>Aktive Konten</h2>'
    + bbKv('mit Spiel in 7 / 30 Tagen', a.spiel7 + ' / ' + a.spiel30) + bbKv('mit Training in 7 / 30 Tagen', a.training7 + ' / ' + a.training30) + '</div>'
    + '<div class="card"><h2>Spiele</h2>'
    + bbKv('gespielt gesamt', s.gespielt) + bbKv('in 7 / 30 Tagen', s.tage7 + ' / ' + s.tage30)
    + bbBars(s.verlauf)
    + bbKv('Einzel / Doppel', s.einzel + ' / ' + s.doppel) + bbKv('Wertung / locker', s.wertung + ' / ' + s.locker)
    + bbKv('mit Torerfassung', bbPct(s.mit_toren, s.gespielt)) + bbKv('gewertet / angefochten', s.bestaetigt + ' / ' + s.strittig)
    + bbKv('abgebrochen', s.abgebrochen + ' (' + bbPct(s.abgebrochen, s.abgebrochen + s.gespielt) + ')') + bbKv('gerade offen', s.offen)
    + bbKv('Ø Spielzeit', s.minuten == null ? '–' : String(s.minuten).replace('.', ',') + ' min') + '</div>'
    + '<div class="card"><h2>Lobbys, Gruppen, Teams</h2>'
    + bbKv('Lobbys gesamt / 30 Tage', l.gesamt + ' / ' + l.tage30) + bbKv('Ø Spieler je Lobby', bbN(l.spieler)) + bbKv('Ø Spiele je Lobby', bbN(l.spiele))
    + bbKv('Lobbys mit mehreren Spielen', l.mehrere) + bbKv('Lobbys ohne Spiel', l.ohne_spiel)
    + bbKv('Gruppen / Mitglieder', g.gruppen + ' / ' + g.mitglieder) + bbKv('Teams mit Namen', g.teams_benannt) + '</div>'
    + '<div class="card"><h2>Training</h2>'
    + bbKv('Einheiten gesamt', t.einheiten) + bbKv('in 7 / 30 Tagen', t.tage7 + ' / ' + t.tage30) + bbKv('Schüsse erfasst', t.schuesse)
    + bbBars(t.verlauf) + '</div>'
    + '<div class="card"><h2>Bindung</h2>'
    + bbKv('Konten mit mind. 1 Spiel', b.ein_spiel + ' von ' + b.konten + ' (' + bbPct(b.ein_spiel, b.konten) + ')')
    + bbKv('mit mind. 3 Spielen', b.drei_spiele + ' (' + bbPct(b.drei_spiele, b.konten) + ')')
    + bbKv('mit Training', b.training + ' (' + bbPct(b.training, b.konten) + ')') + bbKv('mit beidem', b.beides)
    + bbKv('weder noch', b.weder + ' (' + bbPct(b.weder, b.konten) + ')') + '</div>'
    + '<div class="card"><h2>Zustimmung</h2>'
    + bbKv('in der Rangliste', z.rangliste + ' von ' + k.gesamt) + bbKv('Profil verborgen', z.profil_privat) + bbKv('Rechtliches bestätigt', z.rechtliches)
    + '</div>'
    + '<div class="card"><button class="big" id="bbReload">Neu laden</button><p class="hint" style="margin:6px 0 0">Stand ' + esc(bbDate(d.stand)) + ' · nur du siehst diese Seite</p></div>';
  $('#bbReload').onclick = () => { BB.data = null; bbLoad() };
  el.onclick = e => {
    const it = e.target.closest('.fbitem'); if(!it) return;
    const s = e.target.closest('[data-fbs]'), d = e.target.closest('[data-fbdel]');
    if(s) bbFbAct(it.dataset.id, s.dataset.fbs); else if(d) bbFbAct(it.dataset.id, null, true);
  };
  const all = $('#bbFbAll'); if(all) all.onclick = () => { BB.fbAll = !BB.fbAll; bbRender() };
}

/* Mehr-Menü: Eintrag je Anmeldung prüfen, Seite beim Öffnen frisch laden */
(function(){
  const base = applySetView;
  applySetView = function(){
    bbSync(); base();
    bbCheck().catch(()=>{});
    if(SETV === 'betrieb' && BB.admin){ if(!BB.data && !BB.loading) bbLoad(); else bbRender() }
  };
})();
