'use strict';
/* ---------- Teams (v3.43) ----------
   Ein Team ist eine feste Doppel-Paarung aus zwei Konten. Es entsteht durch gemeinsame Spiele.
   Ab 6 gemeinsamen Doppeln darf jeder der beiden einen Namen vergeben oder ändern (Server: set_team_name).
   Stufen nach gemeinsamen Spielen (Wertung und locker, strittige nicht): 6 Team · 25 Eingespielt · 50 Veteranen · 100 Legenden.
   Team-Elo zählt nur Wertungsspiele (team_ratings). Gäste bilden keine Teams. */
const TM = {names:{}, list:null, err:null, loading:false};
const TM_NAME_AT = 6;
const TM_STAGES = [[6,'Team'],[25,'Eingespielt'],[50,'Veteranen'],[100,'Legenden']];

function tmKey(a, b){ return a < b ? a + '+' + b : b + '+' + a }
/* Teamname einer Paarung, sonst null */
function tmName(a, b){ return a && b && a !== b ? TM.names[tmKey(a, b)] || null : null }
/* Stufe zu n gemeinsamen Spielen: {i, name, next:[n,name]|null, from} – i = -1 vor der ersten Stufe */
function tmStage(n){
  let i = -1; TM_STAGES.forEach(([m],k)=>{ if(n >= m) i = k });
  return {i, name:i >= 0 ? TM_STAGES[i][1] : null, from:i >= 0 ? TM_STAGES[i][0] : 0, next:TM_STAGES[i + 1] || null};
}
function tmBadge(n){
  const s = tmStage(n);
  return s.i < 0 ? '' : '<span class="tmbadge s' + s.i + '">' + esc(s.name) + '</span>';
}

/* Namen aller sichtbaren Teams (für Spielkarte, Lobby, Ranglisten). Fehler sind egal: dann eben ohne Namen. */
async function tmLoadNames(){
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.from('teams').select('p1,p2,name');
    if(error) throw error;
    TM.names = {}; (data || []).forEach(t=>{ TM.names[tmKey(t.p1, t.p2)] = t.name });
  }catch(e){}
}

async function tmLoad(){
  if(TM.loading) return; TM.loading = true;
  try{
    const {sb} = await pSb();
    const {data, error} = await sb.rpc('my_teams');
    if(error) throw error;
    TM.list = data || []; TM.err = null;
    const me = PL.me && PL.me.id;
    if(me) TM.list.forEach(t=>{ const k = tmKey(me, t.partner); if(t.name) TM.names[k] = t.name; else delete TM.names[k] });
  }catch(e){ TM.err = errText(e, 'Teams konnten nicht geladen werden') }
  finally{ TM.loading = false }
  if(curScreen() === 'groups' && GR.sub === 'teams' && !GR.open) renderGroups();
}

function renderTeams(el, head){
  let h = head;
  if(TM.list === null){
    h += '<div class="card"><p class="hint" style="margin:0">' + (TM.err ? esc(TM.err) : 'Wird geladen …') + '</p>'
      + (TM.err ? '<button class="big" id="tmRetry" style="margin-top:10px">Nochmal versuchen</button>' : '') + '</div>';
    el.innerHTML = h;
    if(TM.err) $('#tmRetry').onclick = ()=>{ TM.err = null; renderGroups(); tmLoad() };
    else tmLoad();
    return;
  }
  if(!TM.list.length){
    h += '<div class="card"><h2>Teams</h2><p class="lead">Ein Team entsteht von selbst, wenn du mit jemandem im Doppel spielst – beide mit Konto.</p>'
      + '<p class="hint">Ab ' + TM_NAME_AT + ' gemeinsamen Spielen könnt ihr einen Teamnamen vergeben. Danach steigt ihr auf: '
      + TM_STAGES.map(([n,t])=>t + ' (' + n + ')').join(' · ') + '.</p></div>';
  } else {
    h += '<div class="card"><h2>Meine Teams</h2>' + TM.list.map(t=>{
      const s = tmStage(t.games), l = t.games - t.wins - (t.draws || 0);
      const title = t.name ? esc(t.name) : 'Du &amp; ' + esc(t.nick);
      let x = '<div class="tmrow"><div class="tmtop"><div><b class="tmname">' + title + '</b>'
        + (t.name ? '<small>mit ' + esc(t.nick) + '</small>' : '') + '</div>' + tmBadge(t.games) + '</div>'
        + '<div class="tmstats"><span><b>' + t.games + '</b> ' + (t.games === 1 ? 'Spiel' : 'Spiele') + '</span>'
        + '<span><b>' + bzSL({w:t.wins, d:t.draws || 0, l}) + '</b> Bilanz</span>'
        + (t.rgames ? '<span><b>' + t.rating + '</b> Team-Elo' + (t.rgames < 10 ? ' <small>vorläufig</small>' : '') + '</span>' : '') + '</div>';
      if(s.next){
        const span = s.next[0] - s.from, done = t.games - s.from;
        x += '<div class="tmprog"><i style="width:' + Math.round(100 * done / span) + '%"></i></div>'
          + '<small class="tmnext">Noch ' + (s.next[0] - t.games) + ' bis „' + esc(s.next[1]) + '“</small>';
      } else x += '<small class="tmnext">Höchste Stufe erreicht</small>';
      if(t.games >= TM_NAME_AT)
        x += '<button class="link tmren" data-tm="' + t.partner + '">' + (t.name ? 'Name ändern' : 'Teamnamen vergeben') + ' ›</button>'
          + (t.name && t.named_by ? '<small class="tmby">Name von ' + (PL.me && t.named_by === PL.me.nickname ? 'dir' : esc(t.named_by)) + '</small>' : '');
      return x + '</div>';
    }).join('') + '</div>'
      + '<p class="hint" style="padding:0 4px">Stufen nach gemeinsamen Doppeln (Wertung und locker): '
      + TM_STAGES.map(([n,t])=>t + ' ab ' + n).join(' · ') + '. Team-Elo zählt nur Wertungsspiele. Den Namen darf jeder von euch beiden ändern.</p>';
  }
  el.innerHTML = h;
  el.querySelectorAll('[data-tm]').forEach(b=>b.onclick = ()=>tmRename(b.dataset.tm));
}

async function tmRename(partner){
  const t = (TM.list || []).find(x=>x.partner === partner); if(!t) return;
  const v = await askText(t.name ? 'Teamname ändern' : 'Teamname für dich & ' + t.nick,
    {value:t.name || '', max:24, ok:'Speichern', hint:'Höchstens 24 Zeichen. Sehen alle, die mit oder gegen euch spielen. ' + t.nick + ' kann ihn auch ändern. Leer lassen löscht den Namen.'});
  if(v === null) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('set_team_name', {p_partner:partner, p_name:v});
    if(error) throw error;
    toast(v.trim() ? 'Teamname gespeichert' : 'Teamname gelöscht');
    await tmLoad();
  }catch(e){ toast(errText(e, 'Nicht gespeichert')) }
}
