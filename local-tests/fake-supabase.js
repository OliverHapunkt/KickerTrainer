/* Ersatz für supabase-js im Browsertest.
   Bildet nur die Aufrufe nach, die die App macht, und spiegelt die Spiellogik
   aus record_goal/undo_goal. KEIN Supabase – die Serverlogik selbst ist mit
   SQL-Tests geprüft (supabase/local-tests). */
(function(){
  // v3.47: Ältere Tests prüfen das direkte Spiel über das alte Formular. Neue Startseite nur mit __newstart.
  try{ Object.defineProperty(window, '__ktClassic', {configurable:true, get(){ try{ return !localStorage.getItem('__newstart') }catch(e){ return true } }}) }catch(e){}
  // Schlüssel = echte Tabellennamen, sonst gehen Abfragen ins Leere
  const EMPTY = {players:[], matches:[], match_players:[], match_sets:[], goals:[], match_confirmations:[],
                 ratings:[], team_ratings:[], rating_history:[], groups:[], group_members:[], teams:[]};
  // Gemeinsame beendete Doppel je Partner (wie team_games): {pid:{g,w,d}}
  function tmGames(me){ const out={};
    DB.matches.filter(m=>m.mode==='double'&&['finished','confirmed'].includes(m.state)).forEach(m=>{
      const x=DB.match_players.find(r=>r.match_id===m.id&&r.player_id===me); if(!x) return;
      const ss=DB.match_sets.filter(s=>s.match_id===m.id), w=ss.filter(s=>s.winner_team===x.team).length, l=ss.filter(s=>s.winner_team&&s.winner_team!==x.team).length;
      DB.match_players.filter(r=>r.match_id===m.id&&r.team===x.team&&r.player_id!==me).forEach(r=>{
        const o=out[r.player_id]||(out[r.player_id]={g:0,w:0,d:0}); o.g++; if(w>l)o.w++; else if(w===l)o.d++; }) });
    return out; }
  // Datenbank und angemeldetes Konto überleben einen Neustart der Seite. Nur so
  // lassen sich zwei Personen nacheinander in derselben Umgebung nachstellen.
  let DB, seq;
  // Zustimmungsfenster (v3.41): Tests laufen mit schon erteilter Zustimmung, außer __nolegal ist gesetzt.
  // LEGAL_VER in js/ui.js hochgezählt → hier mitziehen.
  try{ if(!localStorage.getItem('kt2_legal') && !localStorage.getItem('__nolegal')) localStorage.setItem('kt2_legal', JSON.stringify({v:'2026-12-11.2'})) }catch(e){}
  try{ const raw = JSON.parse(localStorage.getItem('__fakedb') || 'null');
       DB = raw ? raw.db : JSON.parse(JSON.stringify(EMPTY)); seq = raw ? raw.seq : 0; }
  catch(e){ DB = JSON.parse(JSON.stringify(EMPTY)); seq = 0 }
  for(const k of Object.keys(EMPTY)) if(!DB[k]) DB[k] = [];
  DB.lobbies = DB.lobbies || []; DB.lobby_members = DB.lobby_members || []; DB.lobby_queue = DB.lobby_queue || [];
  const RTCH = [];
  function rtEmit(){ if(!(window.__fake&&window.__fake.rt)) return; setTimeout(()=>RTCH.slice().forEach(c=>c.h&&c.h({event:'chg'})),30) }
  // Uhr wie der Trigger match_clock: läuft ab Start, steht nach dem Ende, Korrektur bleibt in Pause
  function clockFix(){ for(const m of (DB.matches||[])){
    if(m.state==='running'&&!m.run_since&&!m.played_ms&&!m._clk){ m.run_since=m.started_at||new Date().toISOString(); m._clk=true }
    else if(m.state!=='running'&&m.run_since){ m.played_ms=(m.played_ms||0)+Math.max(0,Date.now()-Date.parse(m.run_since)); m.run_since=null }
    if(m.played_ms==null) m.played_ms=0 } }
  function persist(){ clockFix(); rtEmit(); try{ localStorage.setItem('__fakedb', JSON.stringify({db:DB, seq})) }catch(e){} }
  const uid = () => { seq++; persist(); return 'id-' + seq };
  // Konto bei JEDEM Zugriff frisch lesen, nicht einmal beim Laden: Im Test werden
  // die Startskripte in fester Reihenfolge ausgeführt, und das Konto wird danach gesetzt.
  const UID = () => { try{ return localStorage.getItem('__fakeuid') ||
    '11111111-0000-4000-8000-000000000001' }catch(e){ return '11111111-0000-4000-8000-000000000001' } };
  window.__fake = {get DB(){return DB}, offline:false, calls:[], persist, recompute:()=>{recompute();persist()},
    rt:false, channels:RTCH, emit:rtEmit, drop(){ RTCH.forEach(c=>c.cb&&c.cb('CLOSED')) },
    setUid(u){ try{ localStorage.setItem('__fakeuid', u) }catch(e){} },
    // Test-Helfer (v3.66): alle anderen verlassen meine offenen Lobbys – Schließen geht nur allein
    othersLeave(){ const me=DB.players.find(p=>p.user_id===UID()); if(!me) return;
      const mine=DB.lobby_members.filter(x=>x.player_id===me.id&&!x.left_at).map(x=>x.lobby_id);
      DB.lobby_members.forEach(x=>{ if(mine.includes(x.lobby_id)&&x.player_id!==me.id&&!x.left_at) x.left_at=new Date().toISOString() }); persist() },
    reset(){ DB = JSON.parse(JSON.stringify(EMPTY)); DB.lobbies=[]; DB.lobby_members=[]; DB.lobby_queue=[]; seq = 0; persist() }};

  const res = (data, error) => ({data: data === undefined ? null : data, error: error || null});

  function rows(table){ return DB[table] || [] }

  class Q {
    constructor(table){ this.t = table; this.f = []; this.ord = null; this.lim = null; this.sel = null }
    select(s){ this.sel = s; return this }
    eq(k,v){ this.f.push(r=>r[k] === v); return this }
    is(k,v){ this.f.push(r=>(r[k] === undefined ? null : r[k]) === v); return this }
    in(k,v){ this.f.push(r=>v.includes(r[k])); return this }
    not(k,op,v){ this.f.push(r=>op==='is' ? (r[k] === undefined ? null : r[k]) !== v : r[k] !== v); return this }
    order(k,o){ this.ord = [k, !o || o.ascending !== false]; return this }
    limit(n){ this.lim = n; return this }
    range(){ return this }
    get _rows(){
      let a = rows(this.t).filter(r=>this.f.every(fn=>fn(r)));
      if(this.ord){ const [k,asc]=this.ord; a=a.slice().sort((x,y)=>(x[k]>y[k]?1:x[k]<y[k]?-1:0)*(asc?1:-1)) }
      if(this.lim != null) a = a.slice(0, this.lim);
      return a;
    }
    _run(){
      if(window.__fake.offline) return Promise.resolve(res(null,{message:'Failed to fetch'}));
      if(this.ins){
        const made = this.ins.map(v=>{
          const r = Object.assign({id:uid()}, v);
          if(this.t === 'players'){
            // Wie die Indizes: Konten weltweit eindeutig, Gäste je Besitzer bzw. Gruppe
            const nk = x => String(x.nickname).trim().toLowerCase();
            if(DB.players.some(p=>!p.deleted_at && nk(p)===nk(r) && p.kind===r.kind
               && (r.kind==='account' || (r.owner_id ? p.owner_id===r.owner_id : p.group_id===r.group_id)))) return '__dup';
            r.deleted_at = r.deleted_at || null; r.ranking_opt_in = !!r.ranking_opt_in;
          }
          return r;
        });
        if(made.includes('__dup'))
          return Promise.resolve(res(null,{message:'duplicate key value violates unique constraint', code:'23505'}));
        made.forEach(r=>rows(this.t).push(r));
        persist();
        return Promise.resolve(res(made));
      }
      if(this.upd){ const a=this._rows; a.forEach(r=>Object.assign(r,this.upd)); if(this.t==='matches') recompute(); persist(); return Promise.resolve(res(a)) }
      if(this.del && this.t==='groups'){ const a=this._rows;
        if(a.some(g=>DB.players.some(p=>p.group_id===g.id&&p.kind==='guest'&&!p.deleted_at)))
          return Promise.resolve(res(null,{message:'Die Gruppe hat noch Gäste. Diese zuerst übernehmen oder löschen.',code:'P0001'}));
        DB.groups=DB.groups.filter(g=>!a.includes(g)); DB.group_members=DB.group_members.filter(m=>!a.some(g=>g.id===m.group_id));
        persist(); return Promise.resolve(res(a)) }
      if(this.del){ const a=this._rows; DB[this.t]=rows(this.t).filter(r=>!a.includes(r)); persist(); return Promise.resolve(res(a)) }
      // Eingebettete Unterabfrage wie select('...,match_sets(...)') nachbilden:
      // PostgREST hängt die verknüpften Zeilen an. Reicht für match_id-Beziehungen.
      let out = this._rows;
      const emb = /([a-z_]+)\s*\(/.exec(String(this.sel||''));
      if(emb && DB[emb[1]]){
        const tbl = emb[1];
        out = out.map(r=>Object.assign({}, r, {[tbl]: DB[tbl].filter(x=>x.match_id===r.id)}));
      }
      return Promise.resolve(res(out));
    }
    then(ok, no){ return this._run().then(ok, no) }
    single(){ return this._run().then(r=>r.error?r:(r.data&&r.data.length?res(r.data[0]):res(null,{message:'JSON object requested, multiple (or no) rows returned',code:'PGRST116'}))) }
    maybeSingle(){ return this._run().then(r=>r.error?r:res((r.data&&r.data[0])||null)) }
    insert(v){ this.ins = Array.isArray(v)?v:[v]; return this }
    update(v){ this.upd = v; return this }
    delete(){ this.del = true; return this }
    upsert(){ this.ups = true; return this }
  }

  /* ---- Spiellogik, gespiegelt aus den SQL-Funktionen ---- */
  function lobJoin(l, pid){ const r = DB.lobby_members.find(x=>x.lobby_id===l&&x.player_id===pid);
    if(r){ if(!r.banned) r.left_at=null } else DB.lobby_members.push({lobby_id:l,player_id:pid,left_at:null,banned:false,joined_at:Date.now()}) }
  function lobPresent(l, pid){ return DB.lobby_members.some(x=>x.lobby_id===l&&x.player_id===pid&&!x.left_at&&!x.banned) }
  // v3.66: kein Host – jeder anwesende mit Konto darf in der Lobby alles
  function lobCan(l, me){ return !!(me && l && lobPresent(l, me.id) && me.kind !== 'guest') }
  function lobNote(lob, me, text){ if(lob && text){ lob.note_by=me.id; lob.note_text=text; lob.note_at=new Date().toISOString() } }
  function lobCurrent(l){ const ms = DB.matches.filter(x=>x.lobby_id===l&&x.state!=='cancelled');
    return ms.filter(x=>['lobby','running'].includes(x.state)).pop() || ms.pop() || null }
  function lobPut(m, pid, t){
    if(!m || m.state!=='lobby') return false;
    if(DB.match_players.some(x=>x.match_id===m.id&&x.player_id===pid)) return true;
    const cap = m.mode==='single'?1:2, n = tt => DB.match_players.filter(x=>x.match_id===m.id&&x.team===tt).length;
    if(!t) t = n(1) <= n(2) ? 1 : 2;
    if(n(t)>=cap){ t = t===1?2:1; if(n(t)>=cap) return false }
    const off = DB.match_players.some(x=>x.match_id===m.id&&x.team===t&&x.position==='off');
    DB.match_players.push({match_id:m.id,player_id:pid,team:t,position:(m.detail==='full'&&m.mode==='double')?(off?'def':'off'):null,is_host:pid===m.host_id});
    return true;
  }
  function lobTransfer(lob, to){ lob.host_id = to; lob.claim_by = null; lob.claim_at = null;
    DB.matches.filter(x=>x.lobby_id===lob.id&&['lobby','running'].includes(x.state)).forEach(x=>{ x.host_id=to; x.end_req=null;
      DB.match_players.filter(y=>y.match_id===x.id).forEach(y=>y.is_host=y.player_id===to) }) }
  function grReqOpen(gid){ DB.group_requests=DB.group_requests||[]; return DB.group_requests.filter(x=>x.group_id===gid&&!x.declined_at) }
  function lobShut(lob){ lob.state='closed'; lob.code=null; lob.claim_by=null;
    DB.matches.filter(x=>x.lobby_id===lob.id&&x.state==='lobby').forEach(x=>{ x.state='cancelled'; x.join_code=null }) }
  // Herausfordern (v3.59): vereinfachte Kopie von lobby_lineup/lobby_q_apply/lobby_spawn
  const qFull = e => !!e.p1 && (e.need===1 || !!e.p2);
  const qList = l => DB.lobby_queue.filter(e=>e.lobby_id===l).sort((u,v)=>u.ord-v.ord);
  const fin = x => ['finished','confirmed','disputed'].includes(x.state);
  function qLineup(m){
    const lob=DB.lobbies.find(l=>l.id===m.lobby_id); if(!lob||m.state!=='lobby') return false;
    const need=m.mode==='single'?1:2, pres=p=>lobPresent(lob.id,p);
    const qe=qList(lob.id).filter(e=>e.need===need&&qFull(e)&&e.skip_match!==m.id&&pres(e.p1)&&(need===1||pres(e.p2)));
    if(!qe.length){ lob.q_entry=null; lob.q_since=null; return false }
    const ps=e=>[e.p1,e.p2].filter(Boolean), ch=ps(qe[0]);
    let ids=[], tms=[];
    if(lob.q_yield===m.id && qe[1]){ ids=ch.concat(ps(qe[1])); tms=ch.map(()=>1).concat(ps(qe[1]).map(()=>2)) }
    else {
      const games=DB.matches.filter(x=>x.lobby_id===lob.id&&fin(x)&&x.id!==m.id).sort((u,v)=>String(u.finished_at||u.created_at)<String(v.finished_at||v.created_at)?-1:1);
      const pv=games[games.length-1]; let side=1, stay=[];
      if(pv){ const ss=DB.match_sets.filter(x=>x.match_id===pv.id), w1=ss.filter(x=>x.winner_team===1).length, w2=ss.filter(x=>x.winner_team===2).length;
        const pw=w1>w2?1:w2>w1?2:null;
        if(pw){ stay=DB.match_players.filter(x=>x.match_id===pv.id&&x.team===pw&&pres(x.player_id)&&!ch.includes(x.player_id)).map(x=>x.player_id); side=pw } }
      if(stay.length!==need){ side=1; const qd=new Set(qList(lob.id).flatMap(ps));
        stay=DB.lobby_members.filter(x=>x.lobby_id===lob.id&&!x.left_at&&!x.banned&&!ch.includes(x.player_id)&&!qd.has(x.player_id)).map(x=>x.player_id).slice(0,need) }
      ids=stay.concat(ch); tms=stay.map(()=>side).concat(ch.map(()=>side===1?2:1));
    }
    DB.match_players=DB.match_players.filter(x=>x.match_id!==m.id);
    [1,2].forEach(t=>ids.filter((_,i)=>tms[i]===t).forEach((pid,k)=>DB.match_players.push({match_id:m.id,player_id:pid,team:t,
      position:(m.mode==='double'&&m.detail==='full')?(k===0?'off':'def'):null,is_host:pid===m.host_id})));
    if(lob.q_entry!==qe[0].id){ lob.q_entry=qe[0].id; lob.q_since=Date.now() }
    return true;
  }
  function qApply(lob){
    DB.lobby_queue.filter(e=>e.lobby_id===lob.id).forEach(e=>{ if(e.p1&&!lobPresent(lob.id,e.p1)) e.p1=null; if(e.p2&&!lobPresent(lob.id,e.p2)) e.p2=null; if(!e.p1&&e.p2){ e.p1=e.p2; e.p2=null } });
    DB.lobby_queue=DB.lobby_queue.filter(e=>e.p1);
    const cur=DB.matches.filter(x=>x.lobby_id===lob.id&&['lobby','running'].includes(x.state)).pop();
    if(cur){ if(cur.state==='lobby') qLineup(cur); return }
    const last=DB.matches.filter(x=>x.lobby_id===lob.id).pop();
    if(last && lob.state==='open' && (fin(last)||last.state==='cancelled') && qList(lob.id).some(qFull)
       && !DB.matches.some(x=>x.prev_match_id===last.id&&x.state!=='cancelled')){
      const m=Object.assign({}, last, {id:uid(), state:'lobby', join_code:null, host_id:lob.host_id, created_at:new Date().toISOString(), finished_at:null, started_at:null, rev:1, rated:false,
        end_req:null,end_req_by:null,end_req_at:null, prev_match_id:last.id, played_ms:0, run_since:null, _clk:false});
      DB.matches.push(m); qLineup(m);
    }
  }
  function lobSettle(lob){ if(!lob.claim_by) return;
    if(!lobPresent(lob.id, lob.claim_by)){ lob.claim_by=null; persist(); return }
    if(Date.now() - lob.claim_at > 60000){ lobTransfer(lob, lob.claim_by); persist() } }
  function lobLeaveAs(lob, who, ban){
    if(DB.matches.some(x=>x.lobby_id===lob.id&&x.state==='running'&&DB.match_players.some(y=>y.match_id===x.id&&y.player_id===who))) return 'Spielt gerade – erst nach dem Spiel';
    DB.match_players = DB.match_players.filter(y=>!(y.player_id===who && DB.matches.some(x=>x.id===y.match_id&&x.lobby_id===lob.id&&x.state==='lobby')));
    const r = DB.lobby_members.find(x=>x.lobby_id===lob.id&&x.player_id===who); if(r){ r.left_at=Date.now(); r.banned=!!ban }
    if(lob.claim_by===who) lob.claim_by=null;
    if(lob.state!=='open') return null;
    if(lob.host_id===who){
      const nx = DB.lobby_members.filter(x=>x.lobby_id===lob.id&&!x.left_at&&!x.banned&&x.player_id!==who)
        .map(x=>DB.players.find(p=>p.id===x.player_id)).filter(p=>p&&p.kind==='account')[0];
      if(nx) lobTransfer(lob, nx.id); else if(!lob.table_id) lobShut(lob);
    } else if(!lob.table_id && !DB.lobby_members.some(x=>x.lobby_id===lob.id&&!x.left_at&&!x.banned)) lobShut(lob);
    return null;
  }
  function lobLeaveOthers(me, keep){
    DB.lobby_members.filter(x=>x.player_id===me&&!x.left_at&&!x.banned&&x.lobby_id!==keep).forEach(x=>{
      const l = DB.lobbies.find(y=>y.id===x.lobby_id); if(l && l.state==='open') lobLeaveAs(l, me, false) }) }
  function useOf(tid){ const lobs=DB.lobbies.filter(l=>l.table_id===tid).map(l=>l.id);
    const at=DB.matches.filter(m=>lobs.includes(m.lobby_id)&&['finished','confirmed'].includes(m.state)).map(m=>m.finished_at||m.created_at);
    const wd=[0,0,0,0,0,0,0]; at.forEach(x=>wd[(new Date(x).getDay()+6)%7]++);
    return {games:at.length, last:at.length?at.slice().sort().pop():null, wd} }
  function state(id){
    const m = DB.matches.find(x=>x.id===id);
    const ss = DB.match_sets.filter(s=>s.match_id===id).sort((a,b)=>a.set_no-b.set_no);
    const cur = ss.find(s=>s.winner_team==null);
    return {state:m.state, set_no:cur?cur.set_no:null,
      score1:cur?cur.score1:0, score2:cur?cur.score2:0,
      sets1:ss.filter(s=>s.winner_team===1).length, sets2:ss.filter(s=>s.winner_team===2).length,
      match_done:m.state!=='running',
      sets:ss.map(s=>({set_no:s.set_no,score1:s.score1,score2:s.score2,winner_team:s.winner_team}))};
  }
  // Spiegelt team_confirmed() und settle_match() aus der Datenbank
  function teamDone(id, t){
    const m = DB.matches.find(x=>x.id===id);
    const ps = DB.match_players.filter(p=>p.match_id===id && p.team===t);
    if(ps.some(p=>p.player_id===m.host_id)) return true;
    const able = ps.filter(p=>{const q=DB.players.find(y=>y.id===p.player_id);
      return q && q.kind==='account' && !q.deleted_at && q.user_id});
    if(!able.length) return true;
    return DB.match_confirmations.some(c=>c.match_id===id && c.rev===m.rev
      && c.decision==='ok' && able.some(a=>a.player_id===c.player_id));
  }
  /* Spiegelt set_end(): 1/2 Sieger, 0 Remis, null weiter */
  function setEnd(m,setNo,s1,s2){
    const prev=DB.match_sets.filter(x=>x.match_id===m.id&&x.set_no<setNo);
    const w1=prev.filter(x=>x.winner_team===1).length,w2=prev.filter(x=>x.winner_team===2).length;
    const dec=w1===m.sets_to_win-1&&w2===m.sets_to_win-1;
    if(m.draw_at!=null&&dec&&s1===m.draw_at&&s2===m.draw_at) return 0;
    if(m.goal_cap!=null&&Math.max(s1,s2)>=m.goal_cap&&s1!==s2) return s1>s2?1:2;
    const lead=(m.win_by===2&&(m.win_by_scope==='all'||dec))?2:1;
    if(Math.max(s1,s2)>=m.goals_per_set&&Math.abs(s1-s2)>=lead) return s1>s2?1:2;
    return null;
  }
  function applyRules(m,r){ if(!r) return;
    m.win_by=r.win_by||1; m.win_by_scope=r.scope||'decider'; m.goal_cap=r.cap??null; m.draw_at=r.draw_at??null }
  /* Spiegelt recompute_ratings(): komplett neu aus allen bestätigten Wertungsspielen */
  function recompute(){
    DB.ratings=[]; DB.team_ratings=[]; DB.rating_history=[];
    const at=m=>m.finished_at||m.started_at||m.created_at;
    const ms=DB.matches.filter(m=>m.state==='confirmed'&&(m.category||'ranked')==='ranked')
      .sort((a,b)=>at(a)<at(b)?-1:at(a)>at(b)?1:(a.id<b.id?-1:1));
    const R=(pid,k)=>{let r=DB.ratings.find(x=>x.player_id===pid&&x.kind===k);
      if(!r){r={player_id:pid,kind:k,rating:1000,games:0,wins:0,draws:0};DB.ratings.push(r)}return r};
    for(const m of ms){
      const ss=DB.match_sets.filter(x=>x.match_id===m.id);
      const w1=ss.filter(x=>x.winner_team===1).length,w2=ss.filter(x=>x.winner_team===2).length;
      const draw=ss.some(x=>x.winner_team===0);
      if(w1===w2&&!draw) continue;
      const k=m.mode==='single'?'single':'double';
      const acc=id=>{const p=DB.players.find(y=>y.id===id);return p&&p.kind==='account'};
      const t1=DB.match_players.filter(x=>x.match_id===m.id&&x.team===1).map(x=>x.player_id).filter(acc).sort();
      const t2=DB.match_players.filter(x=>x.match_id===m.id&&x.team===2).map(x=>x.player_id).filter(acc).sort();
      if(!t1.length||!t2.length) continue;   // Option A: Gast-Seite zählt nicht
      const avg=t=>t.reduce((a,p)=>a+R(p,k).rating,0)/t.length;
      const r1=avg(t1),r2=avg(t2),e1=1/(1+Math.pow(10,(r2-r1)/400)),s1=draw?0.5:w1>w2?1:0;
      for(const p of t1.concat(t2)){
        const sc=t1.includes(p)?s1:1-s1, ex=t1.includes(p)?e1:1-e1, r=R(p,k), K=r.games<10?48:24, b=r.rating;
        r.rating=b+K*(sc-ex); r.games++; if(sc===1)r.wins++; if(sc===0.5)r.draws=(r.draws||0)+1;
        DB.rating_history.push({match_id:m.id,player_id:p,kind:k,before:b,after:r.rating,at:at(m)});
      }
      if(k==='double'&&t1.length===2&&t2.length===2){
        const T=t=>{let r=DB.team_ratings.find(x=>x.p1===t[0]&&x.p2===t[1]);if(!r){r={p1:t[0],p2:t[1],rating:1000,games:0,wins:0};DB.team_ratings.push(r)}return r};
        const a=T(t1),b=T(t2),e=1/(1+Math.pow(10,(b.rating-a.rating)/400));
        for(const [x,sc,ex] of [[a,s1,e],[b,1-s1,1-e]]){x.rating+=(x.games<10?48:24)*(sc-ex);x.games++;if(sc===1)x.wins++}
      }
    }
    DB.matches.forEach(m=>{m.rated=DB.rating_history.some(h=>h.match_id===m.id)});
  }

  // ---------- Turnier-Hilfen (v3.80) ----------
  function TDB(){ for(const k of ['tournaments','tournament_editions','tournament_staff','tournament_tables','tournament_players','tournament_rounds','tournament_byes','tournament_slots','tournament_teams','tournament_ko']) DB[k]=DB[k]||[] }
  // K.-o. (v3.82): Setzung, Bereitstellen, Weitertragen – wie tour_seed_order/tour_ko_ready/tour_ko_win
  const TSEED=p=>{ let o=[1]; while(o.length<p){ const l=o.length; o=o.flatMap(x=>[x,2*l+1-x]) } return o };
  const TKOR=eid=>Math.max(0,...DB.tournament_ko.filter(k=>k.edition_id===eid&&k.kind==='main').map(k=>k.rnd));
  const TTEAM=(eid,no)=>DB.tournament_teams.find(t=>t.edition_id===eid&&t.team_no===no);
  function TKOREADY(eid){ const e=DB.tournament_editions.find(x=>x.id===eid), st=e.settings||{}, rr=TKOR(eid);
    DB.tournament_ko.filter(k=>k.edition_id===eid&&k.t1&&k.t2&&k.winner==null&&!k.slot_id).sort((a,b)=>a.rnd-b.rnd||a.kind.localeCompare(b.kind)||a.pos-b.pos).forEach(k=>{
      const a=TTEAM(eid,k.t1), b=TTEAM(eid,k.t2), r=DB.tournament_rounds.find(x=>x.edition_id===eid&&x.phase==='ko'&&x.no===k.rnd);
      const o=Math.max(0,...DB.tournament_slots.filter(x=>x.edition_id===eid).map(x=>x.ord))+1;
      const sl={id:uid(), edition_id:eid, round_id:r.id, ord:o, p1:a.p1, p2:a.p2, p3:b.p1, p4:b.p2, state:'queued', gps:st.ko_gps||7, stw:k.kind==='main'&&k.rnd===rr?(st.final_stw||2):(st.ko_stw||1)};
      DB.tournament_slots.push(sl); k.slot_id=sl.id }) }
  function TKOWIN(eid,k,team){ const rr=TKOR(eid), third=DB.tournament_ko.some(x=>x.edition_id===eid&&x.kind==='third'), loser=team===k.t1?k.t2:k.t1;
    const setSt=(no,f)=>{ const t=TTEAM(eid,no); if(!t) return; DB.tournament_players.filter(x=>x.edition_id===eid&&[t.p1,t.p2].includes(x.player_id)&&['active','done'].includes(x.status)).forEach(f) };
    const fin=k.kind==='third'||k.rnd===rr;
    // Folgepartie schon gestartet?
    const par=k.kind==='main'&&k.rnd<rr?DB.tournament_ko.find(x=>x.edition_id===eid&&x.kind==='main'&&x.rnd===k.rnd+1&&x.pos===(k.pos>>1)):null;
    const thr=k.kind==='main'&&third&&k.rnd===rr-1?DB.tournament_ko.find(x=>x.edition_id===eid&&x.kind==='third'):null;
    for(const n of [par,thr]) if(n&&n.slot_id){ const ps=DB.tournament_slots.find(x=>x.id===n.slot_id); if(ps&&['playing','done'].includes(ps.state)) return 'Die nächste Partie hat schon begonnen' }
    k.winner=team;
    setSt(team,x=>{ x.status=fin?'done':'active' });
    if(loser) setSt(loser,x=>{ x.status=thr?'active':'done' });
    for(const [n,v] of [[par,team],[thr,loser]]) if(n){ if(n.slot_id){ const ps=DB.tournament_slots.find(x=>x.id===n.slot_id); if(ps) ps.state='void' }
      if(k.pos%2===0) n.t1=v; else n.t2=v; n.slot_id=null; n.winner=null }
    TKOREADY(eid); return null }
  function TKOAFTER(sl){ const k=DB.tournament_ko.find(x=>x.slot_id===sl.id); if(!k) return null;
    const ss=DB.match_sets.filter(x=>x.match_id===sl.match_id), w1=ss.filter(x=>x.winner_team===1).length, w2=ss.filter(x=>x.winner_team===2).length;
    return w1===w2?null:TKOWIN(sl.edition_id,k,w1>w2?k.t1:k.t2) }
  const TME=()=>DB.players.find(p=>p.user_id===UID());
  const TSET=p=>{ p=p||{}; return {gps:p.gps||7, time:p.time||null, draw:p.draw!==false, ko_gps:p.ko_gps||7, ko_stw:p.ko_stw||1, final_stw:p.final_stw||2, third:!!p.third, max:p.max||60} };
  const TLIVE=tid=>{ TDB(); const l=DB.tournament_editions.filter(e=>e.tournament_id===tid&&['signup','open','prelim','ko'].includes(e.state));
    return l.find(e=>e.state!=='signup')||l.sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at))[0]||null };
  function TPLAN(tid){ const t=DB.tournaments.find(x=>x.id===tid); if(!t||t.deleted_at||t.ended_at) return; const sc=t.schedule||{kind:'once'};
    const add=ts=>{ if(Date.parse(ts)<=Date.now()) return; if(t.paused_until&&(t.paused_until==='infinity'||Date.parse(ts)<Date.parse(t.paused_until))) return;
      if(DB.tournament_editions.some(e=>e.tournament_id===tid&&new Date(e.starts_at).toDateString()===new Date(ts).toDateString())) return;
      DB.tournament_editions.push({id:uid(), tournament_id:tid, starts_at:new Date(ts).toISOString(), state:'signup', settings:t.settings, created_at:new Date().toISOString()}) };
    if(sc.kind==='dates'){ (sc.dates||[]).forEach(x=>add(new Date(x).toISOString())); return }
    if(sc.kind==='once') return;
    const step=(sc.kind==='biweekly'?14:sc.kind==='monthly'?28:7)*864e5; let ts=Date.parse(sc.start+'T'+(sc.time||'20:00'));
    for(let i=0;i<60&&DB.tournament_editions.filter(e=>e.tournament_id===tid&&e.state==='signup'&&Date.parse(e.starts_at)>Date.now()).length<4;i++){ add(new Date(ts).toISOString()); ts+=step } }
  const TSTAFF=tid=>{ TDB(); const me=TME(); const t=DB.tournaments.find(x=>x.id===tid); return !!me&&(DB.tournament_staff.some(s=>s.tournament_id===tid&&s.player_id===me.id)||(!!t&&DB.group_members.some(x=>x.group_id===t.group_id&&x.player_id===me.id&&['owner','admin'].includes(x.role)))) };
  function TTAB(tid, ids){ ids=ids||[]; DB.tournament_tables.forEach(x=>{ if(x.tournament_id===tid) x.active=ids.includes(x.table_id) });
    ids.forEach(id=>{ if(!DB.tournament_tables.some(x=>x.tournament_id===tid&&x.table_id===id)) DB.tournament_tables.push({tournament_id:tid, table_id:id, active:true}) }) }
  const TMISS=(eid,pid)=>DB.tournament_rounds.filter(r=>r.edition_id===eid&&!DB.tournament_slots.some(s=>s.round_id===r.id&&s.state!=='void'&&[s.p1,s.p2,s.p3,s.p4].includes(pid))&&!DB.tournament_byes.some(b=>b.round_id===r.id&&b.player_id===pid)).length;
  function TDISP(eid){ TDB(); const e=DB.tournament_editions.find(x=>x.id===eid); if(!['prelim','ko'].includes(e.state)) return;
    const busy=()=>DB.tournament_slots.filter(s=>s.edition_id===eid&&s.state==='playing').flatMap(s=>[s.p1,s.p2,s.p3,s.p4]);
    const tabs=DB.tournament_tables.filter(x=>x.tournament_id===e.tournament_id&&x.active).map(x=>(DB.kicker_tables||[]).find(k=>k.id===x.table_id)).filter(Boolean).sort((x,y)=>x.name.localeCompare(y.name));
    const t=DB.tournaments.find(x=>x.id===e.tournament_id);
    for(const tb of tabs){
      if(DB.tournament_slots.some(s=>s.edition_id===eid&&s.state==='playing'&&s.table_id===tb.id)) continue;
      const b=busy(); const s=DB.tournament_slots.filter(q=>q.edition_id===eid&&q.state==='queued'&&![q.p1,q.p2,q.p3,q.p4].some(p=>b.includes(p))
        &&[q.p1,q.p2,q.p3,q.p4].every(p=>DB.tournament_players.some(x=>x.edition_id===eid&&x.player_id===p&&x.status==='active'))).sort((x,y)=>x.ord-y.ord)[0];
      if(!s) break;
      const m={id:uid(), host_id:s.p1, mode:'double', detail:'full', goals_per_set:s.gps||e.settings.gps, sets_to_win:s.stw||1, state:'running', category:'ranked', group_id:t.group_id, join_code:null,
        started_at:new Date().toISOString(), rev:1, win_by:1, win_by_scope:'decider', goal_cap:null, draw_at:null, edition_id:eid, slot_id:s.id, time_limit:(s.stw||1)===1?e.settings.time||null:null, count_all:false};
      DB.matches.push(m);
      [[s.p1,1,'off'],[s.p2,1,'def'],[s.p3,2,'off'],[s.p4,2,'def']].forEach(([p,tm,pos])=>DB.match_players.push({match_id:m.id, player_id:p, team:tm, position:pos, is_host:p===s.p1, device:'own'}));
      DB.match_sets.push({match_id:m.id, set_no:1, score1:0, score2:0, winner_team:null});
      Object.assign(s,{state:'playing', table_id:tb.id, match_id:m.id});
    } }
  function TRESH(eid, pid){ DB.tournament_slots.filter(s=>s.edition_id===eid&&['queued','playing'].includes(s.state)&&[s.p1,s.p2,s.p3,s.p4].includes(pid)).forEach(s=>{
      if(s.state==='playing'){ if(DB.goals.some(g=>g.match_id===s.match_id)) return; DB.matches.find(m=>m.id===s.match_id).state='cancelled' } s.state='void' }); TDISP(eid) }
  function TSTAND(eid){ TDB();
    const done=DB.tournament_slots.filter(s=>s.edition_id===eid&&s.state==='done'&&(DB.tournament_rounds.find(r=>r.id===s.round_id)||{}).phase!=='ko').map(s=>({s, ms:DB.match_sets.find(x=>x.match_id===s.match_id&&x.set_no===1)})).filter(x=>x.ms);
    const rows=DB.tournament_players.filter(x=>x.edition_id===eid&&['active','left','done'].includes(x.status)).map(x=>{
      let w=0,d=0,l=0,gd=0,games=0; done.forEach(({s,ms})=>{ const tm=[s.p1,s.p2].includes(x.player_id)?1:[s.p3,s.p4].includes(x.player_id)?2:0; if(!tm) return; games++;
        if(ms.winner_team===0) d++; else if(ms.winner_team===tm) w++; else l++; gd+=tm===1?ms.score1-ms.score2:ms.score2-ms.score1 });
      const byes=DB.tournament_byes.filter(b=>b.player_id===x.player_id&&DB.tournament_rounds.some(r=>r.id===b.round_id&&r.edition_id===eid)).length+(x.bonus||0);
      return {id:x.player_id, nick:(DB.players.find(p=>p.id===x.player_id)||{}).nickname, status:x.status, pts:2*w+d+byes, games, w, d, l, gd, byes, bh:0} });
    return rows.sort((a,b)=>b.pts-a.pts||b.gd-a.gd||b.w-a.w||a.nick.localeCompare(b.nick)) }
  function TKOVIEW(eid){ if(!DB.tournament_teams.some(t=>t.edition_id===eid)) return null; const nm=id=>(DB.players.find(p=>p.id===id)||{}).nickname;
    return {rounds:TKOR(eid), teams:DB.tournament_teams.filter(t=>t.edition_id===eid).sort((a,b)=>a.team_no-b.team_no).map(t=>({no:t.team_no, p:[t.p1,t.p2], n:[nm(t.p1),nm(t.p2)]})),
      games:DB.tournament_ko.filter(k=>k.edition_id===eid).map(k=>{ const s=DB.tournament_slots.find(x=>x.id===k.slot_id)||{}, tb=(DB.kicker_tables||[]).find(x=>x.id===s.table_id);
        const ss=s.match_id?DB.match_sets.filter(x=>x.match_id===s.match_id).sort((x,y)=>x.set_no-y.set_no).map(x=>[x.score1,x.score2,x.winner_team]):null;
        return {kind:k.kind, rnd:k.rnd, pos:k.pos, t1:k.t1, t2:k.t2, winner:k.winner, slot:k.slot_id, state:s.state||null, match:s.match_id||null, table:tb?tb.name:null, stw:s.stw||null, sets:ss&&ss.length?ss:null} })} }
  function settle(id){
    const m = DB.matches.find(x=>x.id===id);
    if(!m || !['finished','confirmed','disputed'].includes(m.state)) return;
    if(m.edition_id){ m.state='confirmed'; const sl=(DB.tournament_slots||[]).find(x=>x.id===m.slot_id); if(sl&&sl.state==='playing') sl.state='done'; if(sl) TKOAFTER(sl); recompute(); TDISP(m.edition_id); return }
    if(DB.match_confirmations.some(c=>c.match_id===id&&c.rev===m.rev&&c.decision==='reject')){
      m.state='disputed'; recompute(); return }
    m.state='confirmed'; recompute();   // v3.84: sofort gewertet
  }

  const gLoc=t=>{ const me=DB.players.find(p=>p.user_id===UID()); const g=t.group_id&&(DB.groups||[]).find(x=>x.id===t.group_id);
    return g&&g.loc&&me&&DB.group_members.some(m=>m.group_id===g.id&&m.player_id===me.id)?g.loc:null };
  const applyGroupPlace=t=>{ if(!t.group_id){ t.place_from_group=false; return } const g=(DB.groups||[]).find(x=>x.id===t.group_id);
    if(t.place_from_group) t.place=g&&g.loc?Object.assign({},g.loc):null; if(!t.place) t.listed=false };
  const RPC = {
    match_state: a => res(state(a.p_match)),
    update_match_rules: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(m.host_id!==me.id && !(m.state==='lobby' && (lobCan(m.lobby_id, me) || DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id))))
        return res(null,{message: m.state==='lobby' ? 'Nur wer in der Lobby ist, ändert die Regeln' : 'Im laufenden Spiel ändert die Regeln nur, wer zählt',code:'42501'});
      if(!['lobby','running'].includes(m.state)) return res(null,{message:'Das Spiel ist schon vorbei',code:'P0001'});
      if(m.state==='running'&&a.p_mode&&a.p_mode!==m.mode) return res(null,{message:'Einzel oder Doppel nur in der Lobby',code:'P0001'});
      if(m.state==='running'&&a.p_category&&a.p_category!==m.category) return res(null,{message:'Die Art wird vor dem Spiel festgelegt',code:'P0001'});
      const n=Object.assign({},m);
      if(a.p_mode)n.mode=a.p_mode; if(a.p_detail)n.detail=a.p_detail; if(a.p_gps)n.goals_per_set=a.p_gps;
      if(a.p_stw)n.sets_to_win=a.p_stw; if(a.p_win_by)n.win_by=a.p_win_by; if(a.p_scope)n.win_by_scope=a.p_scope;
      if(a.p_category)n.category=a.p_category;
      n.goal_cap=a.p_clear_cap?null:(a.p_cap??m.goal_cap); n.draw_at=a.p_clear_draw?null:(a.p_draw_at??m.draw_at);
      if(n.goal_cap!=null&&n.goal_cap<=n.goals_per_set) return res(null,{message:'Die Obergrenze muss über dem Satzziel liegen',code:'P0001'});
      if(n.mode!==m.mode){const need=n.mode==='single'?1:2;
        if([1,2].some(t=>DB.match_players.filter(x=>x.match_id===m.id&&x.team===t).length>need))
          return res(null,{message:'Für Einzel erst einen Spieler je Team entfernen',code:'P0001'})}
      if(m.state==='running'){
        const ss=DB.match_sets.filter(x=>x.match_id===m.id);
        if(Math.max(ss.filter(x=>x.winner_team===1).length,ss.filter(x=>x.winner_team===2).length)>=n.sets_to_win)
          return res(null,{message:'So wäre das Spiel schon entschieden',code:'P0001'});
        const cur=ss.filter(x=>x.winner_team==null).sort((x,y)=>x.set_no-y.set_no)[0];
        if(cur&&setEnd(n,cur.set_no,cur.score1,cur.score2)!==null)
          return res(null,{message:'So wäre der laufende Satz ('+cur.score1+' : '+cur.score2+') schon entschieden',code:'P0001'});
      }
      const ch=[]; if(n.mode!==m.mode) ch.push(n.mode==='single'?'Einzel':'Doppel'); if(n.goals_per_set!==m.goals_per_set) ch.push(n.goals_per_set+' Tore je Satz');
      if(n.sets_to_win!==m.sets_to_win) ch.push(n.sets_to_win+(n.sets_to_win===1?' Gewinnsatz':' Gewinnsätze')); if(n.category!==m.category) ch.push(n.category==='ranked'?'Wertungsspiel':'Freundschaftsspiel');
      if(m.lobby_id && ch.length) lobNote(DB.lobbies.find(l=>l.id===m.lobby_id), me, ch.join(', '));
      Object.assign(m,n);
      const mps=DB.match_players.filter(x=>x.match_id===m.id);
      if(m.mode==='single') mps.forEach(x=>{x.position=null});
      else if(m.detail==='full') [1,2].forEach(t=>{const ps=mps.filter(x=>x.team===t);
        if(ps.length===2&&ps[0].position===ps[1].position){ps[0].position='off';ps[1].position='def'}
        else ps.forEach((x,i)=>{if(!x.position)x.position=i?'def':'off'})});
      persist(); return res(m);
    },
    player_profile: a => {
      const p=DB.players.find(x=>x.id===a.p_player), me=DB.players.find(x=>x.user_id===UID());
      if(!me) return res(null,{message:'Kein Spielerprofil',code:'28000'});
      if(!p||p.kind!=='account'||p.deleted_at) return res(null,{message:'Kein Profil',code:'P0002'});
      if(p.id!==me.id&&p.profile_vis==='private') return res(null,{message:'Profil nicht sichtbar',code:'42501'});
      const rs={}; DB.ratings.filter(r=>r.player_id===p.id).forEach(r=>{rs[r.kind]={rating:Math.round(r.rating),games:r.games,wins:r.wins,draws:r.draws||0}});
      const conf=new Set(DB.matches.filter(m=>m.state==='confirmed').map(m=>m.id));
      const gl=DB.goals.filter(g=>g.scorer_id===p.id&&conf.has(g.match_id));
      const hist=(DB.rating_history||[]).filter(h=>h.player_id===p.id).sort((x,y)=>String(x.at)<String(y.at)?-1:1).map(h=>[h.kind,Math.round(h.after),h.at]);
      return res({id:p.id,nick:p.nickname,me:p.id===me.id,vis:p.profile_vis||'mates',ratings:rs,rank:{},form:[],since:null,history:hist,
        goals:{off:gl.filter(g=>g.scorer_position==='off'&&!g.own_goal).length,def:gl.filter(g=>g.scorer_position==='def'&&!g.own_goal).length,own:gl.filter(g=>g.own_goal).length,games:new Set(gl.map(g=>g.match_id)).size}});
    },
    is_admin: () => res(!!(window.__fakeAdmin||localStorage.getItem('__fakeadmin'))),
    // v3.83: alle beendeten Spiele; Namen nur, wenn sichtbar (vereinfacht wie players_select)
    games_feed: a => { const me=(DB.players.find(p=>p.user_id===UID())||{}).id, adm=!!(window.__fakeAdmin||localStorage.getItem('__fakeadmin'));
      const inM=(mid,pid)=>DB.match_players.some(x=>x.match_id===mid&&x.player_id===pid);
      const myGroups=new Set((DB.group_members||[]).filter(x=>x.player_id===me).map(x=>x.group_id));
      const sees=p=>adm||p.id===me||p.owner_id===me||(p.group_id&&myGroups.has(p.group_id))||(p.kind==='account'&&p.ranking_opt_in)
        ||DB.match_players.some(x=>x.player_id===p.id&&(inM(x.match_id,me)||(DB.matches.find(m=>m.id===x.match_id)||{}).host_id===me))
        ||(DB.group_members||[]).some(x=>x.player_id===p.id&&myGroups.has(x.group_id));
      const nm=id=>{ const p=DB.players.find(x=>x.id===id)||{}; return sees(p)?p.nickname:(p.kind==='guest'?'Gast':'Spieler') };
      let ms=DB.matches.filter(m=>['finished','confirmed','disputed'].includes(m.state)&&m.finished_at&&(!a.p_before||m.finished_at<a.p_before));
      if(a.p_mine) ms=ms.filter(m=>m.host_id===me||inM(m.id,me));
      ms=ms.sort((x,y)=>String(y.finished_at).localeCompare(String(x.finished_at))).slice(0,a.p_limit||30);
      return res(ms.map(m=>{ const mp=DB.match_players.filter(x=>x.match_id===m.id), mine=m.host_id===me||inM(m.id,me);
        return {id:m.id, mode:m.mode, category:m.category, state:m.state, finished_at:m.finished_at, tbl:m.tbl||null, tbl_name:m.tbl_name||null, tour:!!m.edition_id,
          mine, can_open:adm||mine||(m.group_id&&myGroups.has(m.group_id))||(m.lobby_id&&(DB.lobby_members||[]).some(x=>x.lobby_id===m.lobby_id&&x.player_id===me)),
          t1:mp.filter(x=>x.team===1).map(x=>nm(x.player_id)), t2:mp.filter(x=>x.team===2).map(x=>nm(x.player_id)),
          sets:DB.match_sets.filter(x=>x.match_id===m.id).sort((x,y)=>x.set_no-y.set_no).map(x=>[x.score1,x.score2,x.winner_team])} })) },
    admin_delete_match: a => { if(!(window.__fakeAdmin||localStorage.getItem('__fakeadmin'))) return res(null,{message:'Nur für Admins',code:'42501'});
      const m=DB.matches.find(x=>x.id===a.p_match); if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(!['finished','confirmed','disputed'].includes(m.state)) return res(null,{message:'Löschen geht nur bei beendeten Spielen',code:'P0001'});
      DB.matches=DB.matches.filter(x=>x.id!==m.id); DB.match_players=DB.match_players.filter(x=>x.match_id!==m.id);
      DB.match_sets=DB.match_sets.filter(x=>x.match_id!==m.id); DB.goals=DB.goals.filter(x=>x.match_id!==m.id); recompute(); persist(); return res(null) },
    send_feedback: a => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!UID()) return res(null,{message:'Bitte zuerst anmelden'});
      const b=String(a.p_body||'').trim();
      if(b.length<5) return res(null,{message:'Bitte schreib etwas mehr'});
      DB.feedback=DB.feedback||[];
      if(window.__fbFail) return res(null,{message:'Zu viele Rückmeldungen, bitte später noch einmal'});
      const id='fb-'+(DB.feedback.length+1);
      DB.feedback.push({id,nick:(me||{}).nickname||'Ich',kind:a.p_kind,body:b,ctx:a.p_ctx||{},status:'neu',created_at:new Date().toISOString()});
      persist(); return res(id);
    },
    admin_feedback: () => {
      if(!(window.__fakeAdmin||localStorage.getItem('__fakeadmin'))) return res(null,{message:'Kein Zugriff',code:'42501'});
      const L=(DB.feedback||[]).slice().sort((x,y)=>String(y.created_at).localeCompare(String(x.created_at)));
      return res({neu:L.filter(x=>x.status==='neu').length,gesamt:L.length,items:L});
    },
    admin_feedback_set: a => { const f=(DB.feedback||[]).find(x=>x.id===a.p_id); if(f) f.status=a.p_status; persist(); return res(null) },
    admin_feedback_delete: a => { DB.feedback=(DB.feedback||[]).filter(x=>x.id!==a.p_id); persist(); return res(null) },
    admin_stats: () => {
      if(!(window.__fakeAdmin||localStorage.getItem('__fakeadmin'))) return res(null,{message:'Kein Zugriff',code:'42501'});
      const z=n=>Array.from({length:30},(_,i)=>['2026-11-'+String((i%30)+1).padStart(2,'0'),i===29?n:0]);
      return res({stand:new Date().toISOString(),
        konten:{gesamt:13,tage7:4,tage30:9,code:9,email:4,gaeste:5,verlauf:z(3),neu:[{nick:'Cara',at:new Date().toISOString(),art:'Code',spiele:2,training:0},{nick:'Paul',at:new Date().toISOString(),art:'E-Mail',spiele:0,training:5}]},
        aktiv:{spiel7:5,spiel30:8,training7:2,training30:4},
        spiele:{gespielt:31,tage7:12,tage30:28,verlauf:z(4),abgebrochen:6,offen:1,einzel:20,doppel:11,wertung:25,locker:6,mit_toren:22,bestaetigt:24,strittig:1,minuten:9.5},
        lobbys:{gesamt:9,tage30:9,spieler:3.2,spiele:2.5,mehrere:5,ohne_spiel:2},
        gruppen:{gruppen:1,mitglieder:2,teams_benannt:0},
        training:{einheiten:94,tage7:6,tage30:30,schuesse:985,verlauf:z(2)},
        bindung:{konten:13,ein_spiel:8,drei_spiele:5,training:7,beides:4,weder:2},
        zustimmung:{rangliste:6,profil_privat:1,rechtliches:3}});
    },
    my_teams: () => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!me) return res(null,{message:'Kein Spielerprofil',code:'28000'});
      const T=tmGames(me.id), out=[];
      Object.keys(T).forEach(pid=>{ const o=DB.players.find(p=>p.id===pid); if(!o||o.kind!=='account'||o.deleted_at) return;
        const k=[me.id,pid].sort(), tm=(DB.teams||[]).find(t=>t.p1===k[0]&&t.p2===k[1]), tr=DB.team_ratings.find(t=>t.p1===k[0]&&t.p2===k[1]);
        out.push({partner:pid,nick:o.nickname,games:T[pid].g,wins:T[pid].w,draws:T[pid].d,name:tm?tm.name:null,
          named_by:tm?(DB.players.find(p=>p.id===tm.named_by)||{}).nickname:null,rating:tr?Math.round(tr.rating):null,rgames:tr?tr.games:null}) });
      return res(out.sort((x,y)=>y.games-x.games));
    },
    set_team_name: a => {
      const me=DB.players.find(p=>p.user_id===UID()), o=DB.players.find(p=>p.id===a.p_partner);
      if(!me||!o||o.id===me.id||o.kind!=='account') return res(null,{message:'Teams gibt es nur mit einem anderen Konto',code:'P0002'});
      const n=(tmGames(me.id)[o.id]||{g:0}).g; if(n<6) return res(null,{message:'Einen Teamnamen gibt es ab 6 gemeinsamen Spielen (bisher '+n+')',code:'P0001'});
      const nm=String(a.p_name||'').trim(); if(nm.length>24) return res(null,{message:'Höchstens 24 Zeichen',code:'22023'});
      const k=[me.id,o.id].sort(); DB.teams=(DB.teams||[]).filter(t=>!(t.p1===k[0]&&t.p2===k[1]));
      if(nm) DB.teams.push({p1:k[0],p2:k[1],name:nm,named_by:me.id}); persist(); return res({name:nm||null});
    },
    accept_legal: a => { (window.__fake.legal=window.__fake.legal||[]).push(a.p_version); return res(null) },
    match_clock: a => {
      const m=DB.matches.find(x=>x.id===a.p_match); if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0002'});
      if(m.state!=='running') return res(null,{message:'Das Spiel läuft nicht',code:'P0001'});
      if(a.p_run&&!m.run_since) m.run_since=new Date().toISOString();
      else if(!a.p_run&&m.run_since){ m.played_ms=(m.played_ms||0)+Math.max(0,Date.now()-Date.parse(m.run_since)); m.run_since=null }
      persist(); return res({played_ms:m.played_ms,run_since:m.run_since,now:new Date().toISOString()});
    },
    my_ratings: () => {
      const me = DB.players.find(p=>p.user_id===UID()); if(!me) return res({});
      const one=k=>{const r=DB.ratings.find(x=>x.player_id===me.id&&x.kind===k);return r?{rating:Math.round(r.rating),games:r.games,wins:r.wins,draws:r.draws||0}:null};
      return res({me:me.id, single:one('single'), double:one('double'),
        teams:DB.team_ratings.filter(t=>t.p1===me.id||t.p2===me.id).map(t=>{const o=DB.players.find(p=>p.id===(t.p1===me.id?t.p2:t.p1));
          return {partner:o.id,nick:o.nickname,kind:o.kind,rating:Math.round(t.rating),games:t.games,wins:t.wins}}),
        history:DB.rating_history.filter(h=>h.player_id===me.id).map(h=>({at:h.at,kind:h.kind,after:Math.round(h.after),
          delta:Math.round(h.after-h.before),match:h.match_id}))});
    },
    leaderboard: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const ok=p=>p&&p.kind==='account'&&p.ranking_opt_in&&!p.deleted_at;
      if(a.p_kind==='team') return res(DB.team_ratings.filter(t=>t.games>=10&&ok(DB.players.find(p=>p.id===t.p1))&&ok(DB.players.find(p=>p.id===t.p2)))
        .sort((x,y)=>y.rating-x.rating).map(t=>({id:t.p1+'+'+t.p2,nick:DB.players.find(p=>p.id===t.p1).nickname+' & '+DB.players.find(p=>p.id===t.p2).nickname,
          rating:Math.round(t.rating),games:t.games,wins:t.wins,tname:((DB.teams||[]).find(x=>x.p1===t.p1&&x.p2===t.p2)||{}).name||null,me:!!me&&(t.p1===me.id||t.p2===me.id)})));
      return res(DB.ratings.filter(r=>r.kind===a.p_kind&&r.games>=10&&ok(DB.players.find(p=>p.id===r.player_id)))
        .sort((x,y)=>y.rating-x.rating).map(r=>{const p=DB.players.find(q=>q.id===r.player_id);
          return {id:p.id,nick:p.nickname,rating:Math.round(r.rating),games:r.games,wins:r.wins,me:!!me&&p.id===me.id}}));
    },
    // Spiegelt my_match_history(): eigene Spiele mit Ergebnis, neueste zuerst
    my_match_history: () => {
      const me = DB.players.find(p=>p.user_id===UID()); if(!me) return res([]);
      const ids = DB.match_players.filter(x=>x.player_id===me.id).map(x=>x.match_id);
      const at = m => m.finished_at || m.started_at || m.created_at;
      const out = DB.matches.filter(m=>ids.includes(m.id) && ['finished','confirmed','disputed'].includes(m.state))
        .sort((a,b)=>at(a)<at(b)?1:-1).map(m=>({id:m.id, me:me.id, at:at(m), mode:m.mode, detail:m.detail,
          category:m.category||'ranked', result_only:!!m.result_only, event:m.event||null, table:m.tbl||null, table_name:m.tbl_name||null, state:m.state, host:m.host_id===me.id,
          team:DB.match_players.find(x=>x.match_id===m.id&&x.player_id===me.id).team,
          players:DB.match_players.filter(x=>x.match_id===m.id).map(x=>{const p=DB.players.find(y=>y.id===x.player_id)||{};
            const r=DB.ratings.find(y=>y.player_id===x.player_id&&y.kind===(m.mode==='single'?'single':'double'));
            return {id:x.player_id, nick:p.nickname, kind:p.kind, team:x.team, pos:x.position, del:!!p.deleted_at,
                    elo:r?Math.round(r.rating):null}}),
          elo:(h=>h?Math.round(h.after-h.before):null)(DB.rating_history.find(h=>h.match_id===m.id&&h.player_id===me.id)),
          sets:DB.match_sets.filter(x=>x.match_id===m.id).sort((a,b)=>a.set_no-b.set_no).map(x=>[x.score1,x.score2,x.winner_team]),
          dur:m.played_ms>0?Math.round(m.played_ms/1000):(ts=>ts.length>=2?Math.round((Math.max(...ts)-Math.min(...ts))/1000):null)(DB.goals.filter(g=>g.match_id===m.id&&g.t).map(g=>Date.parse(g.t))),
          goals:m.detail==='full' ? DB.goals.filter(g=>g.match_id===m.id).map(g=>[g.set_no,g.team,g.scorer_id,g.scorer_position,g.own_goal]) : []}));
      return res(out);
    },
    // Wie enter_result/record_result: Stände Satz für Satz über record_goal einspielen, danach Tor-Zeilen weg
    enter_result: a => {
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      window.__fake.enterResult = {sets:a.p_sets, event:a.p_event, at:a.p_at};
      const backup = JSON.stringify(DB);
      if(a.p_event && a.p_event.length > 40) return res(null,{message:'Die Bezeichnung ist zu lang',code:'P0001'});
      if(DB.goals.some(g=>g.match_id===m.id)) return res(null,{message:'Es wurde schon gezählt',code:'P0001'});
      for(const s of a.p_sets){
        const order = s[0] >= s[1] ? [[2,s[1]],[1,s[0]]] : [[1,s[0]],[2,s[1]]];   // Verlierer zuerst, damit der Satz erst beim letzten Tor endet
        for(const [t,n] of order) for(let i=0;i<n;i++){ const r=RPC.record_goal({p_match:m.id,p_team:t}); if(r.error){ DB=JSON.parse(backup); persist(); return res(null,{message:'Der Stand passt nicht zu den Regeln dieses Spiels',code:'P0001'}) } }
      }
      m.detail='simple'; m.result_only=true; m.event=a.p_event||null;
      DB.goals = DB.goals.filter(g=>g.match_id!==m.id);
      if(a.p_at){ m.finished_at=a.p_at; m.started_at=a.p_at }
      if(DB.match_players.some(x=>x.match_id===m.id&&DB.players.find(p=>p.id===x.player_id).kind==='guest')) m.category='casual';
      persist(); return res(state(m.id));
    },
    record_result: a => {
      const backup = JSON.stringify(DB);
      window.__fake.recordResult = a;
      const c = RPC.create_match({p_id:a.p_id,p_mode:a.p_mode,p_detail:'simple',p_goals_per_set:a.p_goals_per_set,p_sets_to_win:a.p_sets_to_win,p_players:a.p_players,p_category:a.p_category,p_rules:a.p_rules});
      if(c.error) return c;
      const r = RPC.enter_result({p_match:a.p_id,p_sets:a.p_sets,p_event:a.p_event,p_at:a.p_at});
      if(r.error){ DB=JSON.parse(backup); persist() }
      return r;
    },
    create_match: a => {
      const need = a.p_mode==='single'?1:2;
      const n1=a.p_players.filter(p=>p.team===1).length, n2=a.p_players.filter(p=>p.team===2).length;
      if(n1!==need||n2!==need) return res(null,{message:'Teamgröße',code:'P0001'});
      if(a.p_id && DB.matches.some(x=>x.id===a.p_id)) return res(null,{message:'duplicate key',code:'23505'});
      const m={id:a.p_id||uid(),host_id:DB.players.find(p=>p.user_id===UID()).id,mode:a.p_mode,detail:a.p_detail,
        goals_per_set:a.p_goals_per_set,sets_to_win:a.p_sets_to_win,state:'running',category:a.p_category||'ranked',
        group_id:a.p_group_id||null,join_code:null,started_at:new Date().toISOString(),rev:1,win_by:1,win_by_scope:'decider',goal_cap:null,draw_at:null};
      applyRules(m,a.p_rules);
      DB.matches.push(m);
      a.p_players.forEach(p=>DB.match_players.push({match_id:m.id,player_id:p.player_id,team:p.team,
        position:(a.p_detail==='full'&&a.p_mode==='double')?p.position:null,
        is_host:p.player_id===m.host_id}));
      DB.match_sets.push({match_id:m.id,set_no:1,score1:0,score2:0,winner_team:null});
      persist(); return res(m);
    },
    // Wie import_match: anlegen, Tore der Reihe nach einspielen; alles oder nichts
    import_match: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const ex = DB.matches.find(x=>x.id===a.p_id);
      if(ex){
        if(ex.host_id !== me.id) return res(null,{message:'Diese Spiel-Nummer ist schon vergeben',code:'P0001'});
        if(ex.state !== 'running' || DB.goals.some(g=>g.match_id===ex.id)) return res(state(ex.id));
      }
      const backup = JSON.stringify(DB);
      window.__fake.imports = (window.__fake.imports||0) + 1;
      if(!ex){ const r = RPC.create_match(a); if(r.error) return r }
      if(a.p_table) RPC.set_match_table({p_match:a.p_id,p_table:a.p_table,p_name:a.p_table_name});
      for(const g of a.p_goals){
        const r = RPC.record_goal({p_match:a.p_id, p_team:g.team, p_scorer:g.scorer, p_position:g.position, p_own:g.own});
        if(r.error){ DB = JSON.parse(backup); persist(); return r }
      }
      const m = DB.matches.find(x=>x.id===a.p_id);
      m.started_at = a.p_started_at; persist();
      return res(state(a.p_id));
    },
    record_goal: a => {
      const m=DB.matches.find(x=>x.id===a.p_match);
      const meP=DB.players.find(p=>p.user_id===UID());
      let scorer=a.p_scorer||null;
      if(meP && m.host_id!==meP.id){
        const mine=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===meP.id);
        if(!mine||!mine.device) return res(null,{message:'Nur der Host zählt die Tore',code:'42501'});
        if(m.count_all){ const hp=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===m.host_id&&!x.device);
          if(hp) return res(null,{message:((DB.players.find(p=>p.id===hp.player_id)||{}).nickname)+' zählt für alle',code:'P0001'}) }
        let gside=false;
        if(mine.team!==a.p_team){
          const mp=DB.match_players.filter(x=>x.match_id===m.id), hp=mp.find(x=>x.player_id===m.host_id);
          const cand=(!mp.some(x=>x.team===a.p_team&&x.device) && hp && hp.device) ? mp.filter(x=>x.team!==a.p_team&&x.device==='own').sort((x,y)=>(x.position==='off'?0:1)-(y.position==='off'?0:1)||(x.player_id<y.player_id?-1:1))[0] : null;
          if(a.p_own || !cand || cand.player_id!==meP.id) return res(null,{message:'Du zählst nur Tore für dein Team',code:'42501'});
          const sg=a.p_scorer&&DB.players.find(p=>p.id===a.p_scorer);
          if(m.detail==='full' && !(sg&&sg.kind==='guest'&&(mp.find(x=>x.player_id===sg.id)||{}).team===a.p_team)) return res(null,{message:'Für die Gegenseite zählst du nur Tore ihrer Gäste',code:'42501'});
          gside=true;
        }
        if(m.detail==='full' && !gside){
          const tm=id=>(DB.match_players.find(x=>x.match_id===m.id&&x.player_id===id)||{}).team;
          if(a.p_own){ if(!scorer||tm(scorer)===mine.team) return res(null,{message:'Beim Eigentor steht der Schütze im anderen Team',code:'P0001'}) }
          else if(mine.device==='own'){ const gst=scorer&&(DB.players.find(p=>p.id===scorer)||{}).kind==='guest'&&tm(scorer)===mine.team; if(scorer&&scorer!==meP.id&&!gst) return res(null,{message:'Mit dem eigenen Handy zählst du nur deine eigenen Tore',code:'42501'}); scorer=meP.id }
          else if(scorer&&tm(scorer)!==mine.team) return res(null,{message:'Der Schütze muss in deinem Team spielen',code:'42501'});
        }
      }
      let pos=a.p_position||null;
      if(!pos&&scorer&&m.detail==='full'&&m.mode==='double') pos=(DB.match_players.find(x=>x.match_id===m.id&&x.player_id===scorer)||{}).position||null;
      a=Object.assign({},a,{p_scorer:scorer,p_position:pos,by:meP?meP.id:null});
      if(m.state!=='running') return res(null,{message:'Das Spiel läuft nicht mehr',code:'P0001'});
      const cur=DB.match_sets.filter(s=>s.match_id===m.id&&s.winner_team==null).sort((x,y)=>x.set_no-y.set_no)[0];
      // seit v3.23 immer eine Tor-Zeile; Schütze/Position/Eigentor nur bei „Voll“
      const fullM=m.detail==='full';
      DB.goals.push({match_id:m.id,set_no:cur.set_no,
        seq:DB.goals.filter(g=>g.match_id===m.id&&g.set_no===cur.set_no).length+1,
        team:a.p_team,scorer_id:fullM?(a.p_scorer||null):null,scorer_position:fullM&&m.mode==='double'?a.p_position:null,
        own_goal:fullM&&!!a.p_own,by_player:a.by});
      if(a.p_team===1)cur.score1++;else cur.score2++;
      const sw=setEnd(m,cur.set_no,cur.score1,cur.score2);
      if(sw!==null){
        cur.winner_team=sw;
        const wins=DB.match_sets.filter(s=>s.match_id===m.id&&s.winner_team===sw).length;
        if(sw===0||wins>=m.sets_to_win){ m.state='finished'; m.finished_at=new Date().toISOString(); settle(m.id) }
        else DB.match_sets.push({match_id:m.id,set_no:cur.set_no+1,score1:0,score2:0,winner_team:null});
      }
      persist(); return res(state(m.id));
    },
    team_confirmed: a => res(teamDone(a.p_match, a.p_team)),
    confirm_match: a => {   // v3.84: anfechten ('reject') oder Anfechtung zurückziehen ('ok')
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(m.edition_id) return res(null,{message:'Im Turnier korrigiert die Turnierleitung',code:'P0001'});
      if(!['finished','confirmed','disputed'].includes(m.state))
        return res(null,{message:'Anfechten geht nur bei beendeten Spielen',code:'P0001'});
      if(!DB.match_players.some(p=>p.match_id===m.id&&p.player_id===me.id))
        return res(null,{message:'Du hast bei diesem Spiel nicht mitgespielt',code:'42501'});
      if(a.p_decision==='reject' && (!m.finished_at || Date.parse(m.finished_at) < Date.now()-7200000))
        return res(null,{message:'Nach 2 Stunden ist das Ergebnis endgültig',code:'P0001'});
      DB.match_confirmations=DB.match_confirmations.filter(c=>!(c.match_id===m.id&&c.player_id===me.id&&c.rev===m.rev));
      if(a.p_decision==='reject') DB.match_confirmations.push({match_id:m.id,player_id:me.id,rev:m.rev,
        decision:'reject',comment:a.p_comment||null,at:new Date().toISOString()});
      settle(m.id); persist();
      return res(DB.matches.find(x=>x.id===m.id));
    },
    reopen_match: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(m.host_id!==me.id && !DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id)) return res(null,{message:'Korrigieren kann nur, wer mitgespielt hat',code:'42501'});
      if(!['finished','confirmed','disputed'].includes(m.state)) return res(null,{message:'In diesem Zustand nicht möglich',code:'P0001'});
      if(!m.finished_at || Date.parse(m.finished_at) < Date.now()-7200000) return res(null,{message:'Die Korrekturzeit von 2 Stunden ist abgelaufen',code:'P0001'});
      reopenDo(m, me.id); persist(); return res(m);
    },
    // ---------- Turnier (v3.80): vereinfachte Abbildung von 20261213090000_turnier.sql ----------
    tour_create: a => { const me=TME(); if(!me||!DB.group_members.some(x=>x.group_id===a.p_group&&x.player_id===me.id)) return res(null,{message:'Turniere legt an, wer in der Gruppe ist',code:'42501'});
      TDB(); const sc=a.p_schedule||{kind:'once'}; const t={id:uid(), group_id:a.p_group, name:String(a.p_name).trim(), is_public:!!a.p_public, code:'TU'+String(seq).padStart(6,'0'), weekly:sc.kind!=='once', schedule:sc, settings:TSET(a.p_settings), created_by:me.id, deleted_at:null};
      DB.tournaments.push(t); DB.tournament_staff.push({tournament_id:t.id, player_id:me.id, role:'lead'});
      TTAB(t.id, a.p_tables); if(sc.kind==='once') DB.tournament_editions.push({id:uid(), tournament_id:t.id, starts_at:a.p_starts_at, state:'signup', checkin_code:null, settings:t.settings, created_at:new Date().toISOString()});
      TPLAN(t.id);
      persist(); return res({id:t.id, code:t.code}) },
    tour_update: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'});
      const t=DB.tournaments.find(x=>x.id===a.p_tour); const sc=a.p_schedule||{kind:'once'}, changed=JSON.stringify(sc)!==JSON.stringify(t.schedule);
      Object.assign(t,{name:String(a.p_name).trim(), settings:TSET(a.p_settings), is_public:!!a.p_public, schedule:sc, weekly:sc.kind!=='once'}); TTAB(t.id, a.p_tables);
      if(changed) DB.tournament_editions=DB.tournament_editions.filter(e=>!(e.tournament_id===t.id&&e.state==='signup'&&!DB.tournament_players.some(p=>p.edition_id===e.id)));
      const e=TLIVE(t.id); if(e){ e.settings=t.settings; if(e.state==='signup'&&sc.kind==='once') e.starts_at=a.p_starts_at; TDISP(e.id) }
      else if(sc.kind==='once') DB.tournament_editions.push({id:uid(), tournament_id:t.id, starts_at:a.p_starts_at, state:'signup', settings:t.settings, created_at:new Date().toISOString()});
      TPLAN(t.id); persist(); return res(null) },
    tour_edition: a => { TDB(); const e=DB.tournament_editions.find(x=>x.id===a.p_edition); if(!TSTAFF(e.tournament_id)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'});
      if(a.p_action==='cancel'){ e.state='cancelled'; TPLAN(e.tournament_id) } else if(a.p_action==='move') e.starts_at=a.p_starts_at; else if(a.p_action==='restore') e.state='signup';
      persist(); return res(null) },
    tour_edition_add: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const t=DB.tournaments.find(x=>x.id===a.p_tour);
      if(DB.tournament_editions.some(e=>e.tournament_id===t.id&&e.state==='signup'&&new Date(e.starts_at).toDateString()===new Date(a.p_starts_at).toDateString())) return res(null,{message:'An diesem Tag gibt es schon einen Termin',code:'P0001'});
      const e={id:uid(), tournament_id:t.id, starts_at:a.p_starts_at, state:'signup', settings:t.settings, created_at:new Date().toISOString()}; DB.tournament_editions.push(e); t.ended_at=null; persist(); return res(e.id) },
    tour_series: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const t=DB.tournaments.find(x=>x.id===a.p_tour);
      const fut=e=>e.tournament_id===t.id&&e.state==='signup';
      if(a.p_action==='pause'){ t.paused_until=a.p_until||'infinity'; const lim=a.p_until?Date.parse(a.p_until):Infinity;
        DB.tournament_editions.filter(e=>fut(e)&&Date.parse(e.starts_at)<lim).forEach(e=>{ e.state='cancelled' }); TPLAN(t.id) }
      else if(a.p_action==='resume'){ t.paused_until=null; t.ended_at=null; TPLAN(t.id) }
      else if(a.p_action==='end'){ t.ended_at=new Date().toISOString(); DB.tournament_editions.filter(fut).forEach(e=>{ e.state='cancelled' }) }
      persist(); return res(null) },
    tour_match_view: a => { TDB(); const m=DB.matches.find(x=>x.id===a.p_match); if(!m||!m.edition_id) return res(null,{message:'Kein Turnierspiel',code:'P0001'});
      const sl=DB.tournament_slots.find(x=>x.id===m.slot_id), tb=sl&&(DB.kicker_tables||[]).find(k=>k.id===sl.table_id);
      return res({id:m.id, state:m.state, detail:m.detail, mode:m.mode, gps:m.goals_per_set, stw:m.sets_to_win, started_at:m.started_at, time_limit:m.time_limit, table:tb?tb.name:null,
        players:DB.match_players.filter(x=>x.match_id===m.id).map(x=>{ const p=DB.players.find(y=>y.id===x.player_id)||{}; return {player_id:x.player_id, team:x.team, position:x.position, nickname:p.nickname, kind:p.kind} }),
        sets:DB.match_sets.filter(x=>x.match_id===m.id), goals:DB.goals.filter(g=>g.match_id===m.id).sort((x,y)=>x.set_no-y.set_no||x.seq-y.seq)}) },
    tour_delete: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      if(e&&['prelim','ko'].includes(e.state)) return res(null,{message:'Das Turnier läuft. Beende es zuerst.',code:'P0001'});
      if(e){ e.state='cancelled'; e.checkin_code=null } DB.tournaments.find(x=>x.id===a.p_tour).deleted_at=new Date().toISOString(); persist(); return res(null) },
    tour_staff: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'});
      if(a.p_on){ if(!DB.tournament_staff.some(s=>s.tournament_id===a.p_tour&&s.player_id===a.p_player)) DB.tournament_staff.push({tournament_id:a.p_tour, player_id:a.p_player, role:'co'}) }
      else DB.tournament_staff=DB.tournament_staff.filter(s=>!(s.tournament_id===a.p_tour&&s.player_id===a.p_player&&s.role==='co')); persist(); return res(null) },
    tour_view: a => { TDB(); const me=TME(); const t=DB.tournaments.find(x=>!x.deleted_at&&(x.code===String(a.p_ref).toUpperCase()||x.id===a.p_ref||DB.tournament_editions.some(e=>e.id===a.p_ref&&e.tournament_id===x.id)));
      if(!t) return res(null,{message:'Turnier nicht gefunden',code:'P0001'});
      const staff=!!me&&TSTAFF(t.id), g=DB.groups.find(x=>x.id===t.group_id)||{};
      const e=TLIVE(t.id)||DB.tournament_editions.filter(x=>x.tournament_id===t.id).slice(-1)[0];
      const nm=id=>(DB.players.find(p=>p.id===id)||{}).nickname, rounds=DB.tournament_rounds.filter(r=>r.edition_id===e.id&&r.phase!=='ko').length;
      const mine=me&&DB.tournament_players.find(x=>x.edition_id===e.id&&x.player_id===me.id);
      const slots=DB.tournament_slots.filter(s=>s.edition_id===e.id&&s.state!=='void').sort((x,y)=>(x.state==='playing'?0:x.state==='queued'?1:2)-(y.state==='playing'?0:y.state==='queued'?1:2)||x.ord-y.ord)
        .map(s=>{ const all=DB.match_sets.filter(z=>z.match_id===s.match_id).sort((x,y)=>x.set_no-y.set_no), ms=all.find(z=>z.winner_team==null)||all[all.length-1]||{}, m=DB.matches.find(z=>z.id===s.match_id)||{}, tb=(DB.kicker_tables||[]).find(k=>k.id===s.table_id);
          const rd=DB.tournament_rounds.find(r=>r.id===s.round_id)||{}, kn=DB.tournament_ko.find(k=>k.slot_id===s.id);
          return {id:s.id, round:rd.no, phase:rd.phase||'prelim', kokind:kn?kn.kind:null, stw:m.sets_to_win||s.stw||1, sets:all.length?all.map(z=>[z.score1,z.score2,z.winner_team]):null, ord:s.ord, state:s.state, table:tb?tb.name:null, table_id:s.table_id||null, match:s.match_id||null,
            t1:[s.p1,s.p2], t2:[s.p3,s.p4], n:[nm(s.p1),nm(s.p2),nm(s.p3),nm(s.p4)], s1:ms.score1==null?null:ms.score1, s2:ms.score2==null?null:ms.score2, w:(m.sets_to_win||1)===1&&ms.winner_team!=null?ms.winner_team:null, started:m.started_at||null, limit:m.time_limit||null} });
      const lr=DB.tournament_rounds.filter(r=>r.edition_id===e.id&&r.phase!=='ko').sort((x,y)=>y.no-x.no)[0];
      const meP=me;
      const upcoming=DB.tournament_editions.filter(x=>x.tournament_id===t.id&&x.id!==e.id&&(x.state==='signup'||(staff&&x.state==='cancelled'&&Date.parse(x.starts_at)>Date.now()))).sort((x,y)=>Date.parse(x.starts_at)-Date.parse(y.starts_at))
        .map(x=>({id:x.id, starts_at:x.starts_at, state:x.state, count:DB.tournament_players.filter(p=>p.edition_id===x.id&&['registered','active'].includes(p.status)).length,
          mine:meP?((DB.tournament_players.find(p=>p.edition_id===x.id&&p.player_id===meP.id)||{}).status||null):null}));
      return res({id:t.id, name:t.name, code:t.code, public:t.is_public, weekly:t.weekly, settings:t.settings, schedule:t.schedule||{kind:'once'}, paused_until:t.paused_until||null, ended:!!t.ended_at, upcoming,
        group:{id:g.id, name:g.name, place:g.loc&&g.loc.name||null, city:g.loc&&g.loc.city||null, member:!!me&&DB.group_members.some(x=>x.group_id===g.id&&x.player_id===me.id)},
        staff, lead:DB.tournament_staff.filter(s=>s.tournament_id===t.id).map(s=>({id:s.player_id, nick:nm(s.player_id), role:s.role})),
        tables:DB.tournament_tables.filter(x=>x.tournament_id===t.id).map(x=>({id:x.table_id, name:((DB.kicker_tables||[]).find(k=>k.id===x.table_id)||{}).name, active:x.active})),
        edition:{id:e.id, state:e.state, starts_at:e.starts_at, settings:e.settings, rounds, checkin:staff?e.checkin_code:null, finished_at:e.finished_at||null},
        me:me?Object.assign({}, mine?{player_id:mine.player_id,status:mine.status,bonus:mine.bonus}:{}, {id:me.id}):null,
        players:DB.tournament_players.filter(x=>x.edition_id===e.id&&x.status!=='out').map(x=>({id:x.player_id, nick:nm(x.player_id), status:x.status, in:!!x.checked_in_at, rank:x.final_rank||null})),
        ko:TKOVIEW(e.id),
        slots, byes:lr&&lr.phase!=='ko'&&['open','prelim'].includes(e.state)?DB.tournament_byes.filter(b=>b.round_id===lr.id).map(b=>({round:lr.no, id:b.player_id, nick:nm(b.player_id)})):[], standings:TSTAND(e.id)}) },
    tour_list: a => { TDB(); const me=TME();
      return res(DB.tournaments.filter(t=>!t.deleted_at&&(a.p_group?(t.group_id===a.p_group&&me&&DB.group_members.some(x=>x.group_id===a.p_group&&x.player_id===me.id)):(t.is_public&&TLIVE(t.id)&&(!a.p_q||t.name.toLowerCase().includes(String(a.p_q).toLowerCase())))))
        .map(t=>{ const e=TLIVE(t.id)||DB.tournament_editions.filter(x=>x.tournament_id===t.id).slice(-1)[0], g=DB.groups.find(x=>x.id===t.group_id)||{};
          return {id:t.id, name:t.name, code:a.p_group?t.code:null, group:g.name, weekly:t.weekly, public:t.is_public, state:e.state, starts_at:e.starts_at,
            count:DB.tournament_players.filter(x=>x.edition_id===e.id&&['registered','active'].includes(x.status)).length} })) },
    tour_mine: () => { TDB(); const me=TME(); if(!me) return res([]);
      return res(DB.tournaments.filter(t=>!t.deleted_at).map(t=>{ const e=TLIVE(t.id); if(!e) return null; const tp=DB.tournament_players.find(x=>x.edition_id===e.id&&x.player_id===me.id);
        const st=DB.tournament_staff.some(s=>s.tournament_id===t.id&&s.player_id===me.id);
        return (tp&&['registered','waitlist','active'].includes(tp.status))||st ? {id:t.id, name:t.name, edition:e.id, state:e.state, starts_at:e.starts_at, status:tp?tp.status:null, staff:st} : null }).filter(Boolean)) },
    tour_register: a => { TDB(); const me=TME(); const t=DB.tournaments.find(x=>x.code===String(a.p_code).toUpperCase()&&!x.deleted_at); if(!t) return res(null,{message:'Turnier nicht gefunden',code:'P0001'});
      const e=a.p_edition?DB.tournament_editions.find(x=>x.id===a.p_edition):TLIVE(t.id); if(!e||e.state==='ko') return res(null,{message:'Anmeldung ist geschlossen',code:'P0001'});
      const ex=DB.tournament_players.find(x=>x.edition_id===e.id&&x.player_id===me.id); if(ex&&['registered','waitlist','active'].includes(ex.status)) return res(ex.status);
      const n=DB.tournament_players.filter(x=>x.edition_id===e.id&&['registered','active'].includes(x.status)).length, st=n>=e.settings.max?'waitlist':'registered';
      if(ex) Object.assign(ex,{status:st}); else DB.tournament_players.push({edition_id:e.id, player_id:me.id, status:st, checked_in_at:null, bonus:0});
      persist(); return res(st) },
    tour_leave: a => { TDB(); const me=TME(), e=a.p_edition?DB.tournament_editions.find(x=>x.id===a.p_edition):TLIVE(a.p_tour); const x=e&&DB.tournament_players.find(y=>y.edition_id===e.id&&y.player_id===me.id); if(!x) return res(null);
      if(x.status==='active'){ x.status='left'; TRESH(e.id, me.id) } else DB.tournament_players=DB.tournament_players.filter(y=>y!==x); persist(); return res(null) },
    tour_open: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      if(e.state!=='signup') return res(e.checkin_code); if(!DB.tournament_tables.some(x=>x.tournament_id===a.p_tour&&x.active)) return res(null,{message:'Wähle zuerst mindestens einen Tisch',code:'P0001'});
      e.state='open'; e.checkin_code='CI'+String(seq).padStart(4,'0').slice(-4); persist(); return res(e.checkin_code) },
    tour_checkin: a => { TDB(); const me=TME(); const e=DB.tournament_editions.find(x=>x.checkin_code===String(a.p_code).toUpperCase()&&['open','prelim'].includes(x.state));
      if(!e) return res(null,{message:'Dieser Check-in-Code gilt nicht (mehr)',code:'P0001'});
      let x=DB.tournament_players.find(y=>y.edition_id===e.id&&y.player_id===me.id); if(x&&x.status==='out') return res(null,{message:'Die Turnierleitung hat dich herausgenommen',code:'P0001'});
      if(!x){ x={edition_id:e.id, player_id:me.id}; DB.tournament_players.push(x) } Object.assign(x,{status:'active', checked_in_at:new Date().toISOString(), bonus:TMISS(e.id, me.id)});
      DB.lobby_members.forEach(m=>{ if(m.player_id===me.id&&!m.left_at) m.left_at=new Date().toISOString() });
      persist(); return res({tournament:e.tournament_id, edition:e.id}) },
    tour_player: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      const x=DB.tournament_players.find(y=>y.edition_id===e.id&&y.player_id===a.p_player); if(!x) return res(null,{message:'Nicht angemeldet',code:'P0001'});
      if(e.state==='ko') return res(null,{message:'Im K.-o. stehen die Teams fest',code:'P0001'});
      if(a.p_action==='checkin') Object.assign(x,{status:'active', checked_in_at:new Date().toISOString(), bonus:TMISS(e.id, x.player_id)});
      else if(a.p_action==='checkout'||a.p_action==='remove'){ x.status=a.p_action==='remove'?'out':DB.tournament_slots.some(s=>s.edition_id===e.id&&s.state==='done'&&[s.p1,s.p2,s.p3,s.p4].includes(x.player_id))?'left':'registered'; TRESH(e.id, x.player_id) }
      persist(); return res(null) },
    tour_round: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      if(!e||!['open','prelim'].includes(e.state)) return res(null,{message:'Die Vorrunde ist vorbei oder das Turnier ist noch nicht geöffnet',code:'P0001'});
      const act=DB.tournament_players.filter(x=>x.edition_id===e.id&&x.status==='active').map(x=>x.player_id); if(act.length<4) return res(null,{message:'Es braucht mindestens 4 eingecheckte Spieler',code:'P0001'});
      const no=DB.tournament_rounds.filter(r=>r.edition_id===e.id&&r.phase!=='ko').length+1, r={id:uid(), edition_id:e.id, no, phase:'prelim'}; DB.tournament_rounds.push(r); e.state='prelim';
      const nb=act.length%4, byeCnt=p=>DB.tournament_byes.filter(b=>b.player_id===p&&DB.tournament_rounds.some(rr=>rr.id===b.round_id&&rr.edition_id===e.id)).length;
      const byes=act.slice().sort((x,y)=>byeCnt(x)-byeCnt(y)).slice(0,nb);
      byes.forEach(p=>DB.tournament_byes.push({round_id:r.id, player_id:p}));
      const pool=act.filter(p=>!byes.includes(p)); let o=Math.max(0,...DB.tournament_slots.filter(s=>s.edition_id===e.id).map(s=>s.ord));
      for(let i=0;i+3<pool.length;i+=4) DB.tournament_slots.push({id:uid(), edition_id:e.id, round_id:r.id, ord:++o, p1:pool[i], p2:pool[i+1], p3:pool[i+2], p4:pool[i+3], state:'queued'});
      TDISP(e.id); persist(); return res({round:no, games:pool.length/4|0, byes:nb}) },
    tour_away: a => { TDB(); const me=TME(), e=TLIVE(a.p_tour); const s=DB.tournament_slots.filter(x=>x.edition_id===e.id&&x.state==='queued'&&[x.p1,x.p2,x.p3,x.p4].includes(me.id)).sort((x,y)=>x.ord-y.ord)[0];
      if(!s) return res(null,{message:'Du hast gerade keine wartende Partie',code:'P0001'}); s.ord=Math.max(...DB.tournament_slots.filter(x=>x.edition_id===e.id).map(x=>x.ord))+1; TDISP(e.id); persist(); return res(s.ord) },
    tour_table: a => { TDB(); const x=DB.tournament_tables.find(y=>y.tournament_id===a.p_tour&&y.table_id===a.p_table); x.active=!!a.p_active; const e=TLIVE(a.p_tour);
      if(!a.p_active){ const s=DB.tournament_slots.find(y=>y.edition_id===e.id&&y.state==='playing'&&y.table_id===a.p_table); if(s&&!DB.goals.some(g=>g.match_id===s.match_id)){ DB.matches.find(m=>m.id===s.match_id).state='cancelled'; Object.assign(s,{state:'queued', table_id:null, match_id:null}) } }
      TDISP(e.id); persist(); return res(null) },
    tour_move: a => { TDB(); const s=DB.tournament_slots.find(x=>x.id===a.p_slot); s.table_id=a.p_table; persist(); return res(null) },
    tour_result: a => { TDB(); const m=DB.matches.find(x=>x.id===a.p_match); const e=DB.tournament_editions.find(x=>x.id===m.edition_id);
      if(!TSTAFF(e.tournament_id)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'});
      const sets=a.p_sets||[[a.p_s1,a.p_s2]], kn=DB.tournament_ko.find(k=>k.slot_id===m.slot_id);
      if(sets.some(([x,y])=>x===y)&&(kn||m.sets_to_win>1||e.settings.draw===false)) return res(null,{message:kn?'Im K.-o. gibt es kein Unentschieden':'Unentschieden ist ausgeschaltet',code:'P0001'});
      const w1=sets.filter(([x,y])=>x>y).length, w2=sets.filter(([x,y])=>y>x).length;
      if(m.sets_to_win>1&&Math.max(w1,w2)!==m.sets_to_win) return res(null,{message:'Ein Team braucht '+m.sets_to_win+' gewonnene Sätze',code:'P0001'});
      const was=m.state==='confirmed', sl=DB.tournament_slots.find(x=>x.id===m.slot_id);
      if(was&&kn){ const old=DB.match_sets.filter(x=>x.match_id===m.id); const keep=JSON.parse(JSON.stringify(old)), kw=kn.winner;
        DB.match_sets=DB.match_sets.filter(x=>x.match_id!==m.id); sets.forEach(([x,y],i)=>DB.match_sets.push({match_id:m.id, set_no:i+1, score1:x, score2:y, winner_team:x>y?1:2}));
        const err=TKOAFTER(sl); if(err){ DB.match_sets=DB.match_sets.filter(x=>x.match_id!==m.id).concat(keep); kn.winner=kw; return res(null,{message:err,code:'P0001'}) }
        recompute(); persist(); return res(null) }
      DB.match_sets=DB.match_sets.filter(x=>x.match_id!==m.id); sets.forEach(([x,y],i)=>DB.match_sets.push({match_id:m.id, set_no:i+1, score1:x, score2:y, winner_team:x===y?0:x>y?1:2}));
      if(was){ recompute(); persist(); return res(null) }
      m.state='finished'; m.finished_at=new Date().toISOString(); settle(m.id); persist(); return res(null) },
    tour_ko_preview: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      const w=a.p_weight==null?100:a.p_weight, st=TSTAND(e.id).filter(r=>r.status==='active');
      const elo=id=>{ const r=(DB.ratings||[]).find(x=>x.player_id===id&&x.kind==='double'); return r?{rating:r.rating, games:r.games||0}:{rating:1000, games:0} };
      const rows=st.map((r,i)=>({id:r.id, nick:r.nick, rv:i+1, elo:elo(r.id).rating, games:elo(r.id).games}));
      rows.forEach(r=>{ r.re=1+rows.filter(o=>o.elo>r.elo).length; r.score=r.games<5?r.rv:(w*r.rv+(100-w)*r.re)/100 });
      rows.sort((x,y)=>x.score-y.score||x.rv-y.rv); const ids=rows.map(r=>r.id); let k=Math.min(a.p_size||ids.length, ids.length); k-=k%2;
      if(k<4) return res(null,{message:'Für den K.-o. braucht es mindestens 4 eingecheckte Spieler',code:'P0001'});
      const teams=[]; for(let i=0;i<k/2;i++) teams.push(a.p_mode==='strong'?[ids[2*i],ids[2*i+1]]:[ids[i],ids[k-1-i]]);
      return res({players:rows, teams, out:ids.slice(k), size:k}) },
    tour_ko_start: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour);
      if(!e||!['open','prelim'].includes(e.state)) return res(null,{message:'Der K.-o. geht aus der Vorrunde heraus',code:'P0001'});
      const n=(a.p_teams||[]).length, all=(a.p_teams||[]).flat(); if(n<2) return res(null,{message:'Es braucht mindestens 2 Teams',code:'P0001'});
      if(new Set(all).size!==all.length||a.p_teams.some(t=>t.length!==2)) return res(null,{message:'Jedes Team braucht zwei verschiedene Spieler, niemand doppelt',code:'P0001'});
      if(DB.tournament_slots.some(s=>s.edition_id===e.id&&s.state==='playing'&&DB.goals.some(g=>g.match_id===s.match_id))) return res(null,{message:'Es laufen noch Vorrundenpartien. Trage die Ergebnisse ein oder warte, bis sie fertig sind.',code:'P0001'});
      DB.tournament_slots.filter(s=>s.edition_id===e.id&&['queued','playing'].includes(s.state)).forEach(s=>{ if(s.match_id){ const m=DB.matches.find(x=>x.id===s.match_id); if(m&&m.state==='running') m.state='cancelled' } s.state='void' });
      a.p_teams.forEach((t,i)=>DB.tournament_teams.push({edition_id:e.id, team_no:i+1, p1:t[0], p2:t[1]}));
      DB.tournament_players.filter(x=>x.edition_id===e.id&&x.status==='active'&&!all.includes(x.player_id)).forEach(x=>{ x.status='done' });
      e.state='ko'; let p=1, rr=0; while(p<n){ p*=2; rr++ }
      for(let i=1;i<=rr;i++){ DB.tournament_rounds.push({id:uid(), edition_id:e.id, no:i, phase:'ko'}); for(let q=0;q<(p>>i);q++) DB.tournament_ko.push({edition_id:e.id, kind:'main', rnd:i, pos:q, t1:null, t2:null, winner:null, slot_id:null}) }
      if(a.p_third&&rr>=2) DB.tournament_ko.push({edition_id:e.id, kind:'third', rnd:rr, pos:0, t1:null, t2:null, winner:null, slot_id:null});
      const o=TSEED(p); for(let i=0;i<p/2;i++){ const k=DB.tournament_ko.find(x=>x.edition_id===e.id&&x.kind==='main'&&x.rnd===1&&x.pos===i); k.t1=o[2*i]<=n?o[2*i]:null; k.t2=o[2*i+1]<=n?o[2*i+1]:null }
      DB.tournament_ko.filter(x=>x.edition_id===e.id&&x.kind==='main'&&x.rnd===1&&(!x.t1||!x.t2)&&(x.t1||x.t2)).forEach(k=>TKOWIN(e.id,k,k.t1||k.t2));
      TKOREADY(e.id); TDISP(e.id); persist(); return res({teams:n, rounds:rr, byes:p-n}) },
    tour_time_up: a => { TDB(); const m=DB.matches.find(x=>x.id===a.p_match); if(m.state!=='running') return res(m.state);
      if(Date.now()<Date.parse(m.started_at)+m.time_limit*60000-5000) return res(null,{message:'Die Zeit läuft noch',code:'P0001'});
      const ms=DB.match_sets.find(x=>x.match_id===m.id&&x.set_no===1); ms.winner_team=ms.score1===ms.score2?0:ms.score1>ms.score2?1:2;
      m.state='finished'; settle(m.id); persist(); return res('finished') },
    tour_finish: a => { TDB(); if(!TSTAFF(a.p_tour)) return res(null,{message:'Nur die Turnierleitung darf das',code:'42501'}); const e=TLIVE(a.p_tour), t=DB.tournaments.find(x=>x.id===a.p_tour);
      DB.tournament_slots.filter(s=>s.edition_id===e.id&&['queued','playing'].includes(s.state)).forEach(s=>{ if(s.match_id){ const m=DB.matches.find(x=>x.id===s.match_id); if(m&&m.state==='running') m.state='cancelled' } s.state='void' });
      if(!a.p_cancel){ const rr=TKOR(e.id), ko=DB.tournament_ko.filter(k=>k.edition_id===e.id);
        const lv=no=>{ const f=ko.find(k=>k.kind==='main'&&k.rnd===rr), t3=ko.find(k=>k.kind==='third');
          if(f&&f.winner===no) return 1000; if(f&&[f.t1,f.t2].includes(no)) return 900; if(t3&&t3.winner===no) return 800; if(t3&&[t3.t1,t3.t2].includes(no)) return 700;
          return 10*Math.max(0,...ko.filter(k=>k.kind==='main'&&[k.t1,k.t2].includes(no)).map(k=>k.rnd)) };
        const plv=id=>{ const t=DB.tournament_teams.find(x=>x.edition_id===e.id&&[x.p1,x.p2].includes(id)); return t?lv(t.team_no):-1 };
        TSTAND(e.id).map((r,i)=>({id:r.id, i, l:plv(r.id)})).sort((x,y)=>y.l-x.l||x.i-y.i).forEach((r,i)=>{ DB.tournament_players.find(x=>x.edition_id===e.id&&x.player_id===r.id).final_rank=i+1 }) }
      DB.tournament_players.filter(x=>x.edition_id===e.id&&x.status==='active').forEach(x=>{ x.status='done' });
      e.state=a.p_cancel?'cancelled':'finished'; e.checkin_code=null; e.finished_at=new Date().toISOString();
      TPLAN(t.id);
      persist(); return res(null) },
    // Tische mit QR (v3.50) – vereinfachte Abbildung von tables_list/table_create/table_edit/table_delete/table_enter
    tables_list: a => {
      const me = DB.players.find(p=>p.user_id===UID()); DB.kicker_tables = DB.kicker_tables||[];
      const st = t => { const lob = DB.lobbies.find(l=>l.table_id===t.id && l.state==='open'); if(!lob) return {state:'free'};
        const run = DB.matches.find(m=>m.lobby_id===lob.id && m.state==='running');
        const nm = id => (DB.players.find(p=>p.id===id)||{}).nickname;
        if(run){ const ss=state(run.id); return {state:'playing', stw:run.sets_to_win, sets1:ss.sets1, sets2:ss.sets2, score1:ss.score1, score2:ss.score2,
          team1:DB.match_players.filter(x=>x.match_id===run.id&&x.team===1).map(x=>nm(x.player_id)), team2:DB.match_players.filter(x=>x.match_id===run.id&&x.team===2).map(x=>nm(x.player_id))} }
        return {state:'lobby', players:DB.lobby_members.filter(x=>x.lobby_id===lob.id&&!x.left_at&&!x.banned).map(x=>nm(x.player_id))} };
      return res(DB.kicker_tables.filter(t=>a.p_group ? t.group_id===a.p_group : (!t.group_id && t.created_by===me.id))
        .map(t=>({id:t.id, name:t.name, code:t.code, group:t.group_id||null, model:t.model||null, model_name:t.model_name||null, locked:!!t.locked, house:t.house||null,place:t.place||null,listed:!!t.listed,place_from_group:!!t.place_from_group,group_loc:gLoc(t),serial:t.serial||null,
          manage:t.created_by===me.id, mine:t.created_by===me.id, status:st(t), use:useOf(t.id)})));
    },
    table_create: a => {
      const me = DB.players.find(p=>p.user_id===UID()); DB.kicker_tables = DB.kicker_tables||[];
      const t = {id:uid(), name:a.p_name, code:'TQ'+String(DB.kicker_tables.length+1).padStart(6,'0'), group_id:a.p_group||null, model:a.p_model||null, model_name:a.p_model_name||null, created_by:me.id, locked:false};
      DB.kicker_tables.push(t); { const gg=t.group_id&&DB.groups.find(x=>x.id===t.group_id); if(gg&&gg.loc){ t.place_from_group=true; applyGroupPlace(t) } } window.__fake.tableCreate = a; persist();
      return res({id:t.id, name:t.name, code:t.code, group:t.group_id, model:t.model, model_name:t.model_name, locked:false, manage:true, mine:true, status:{state:'free'}});
    },
    table_edit: a => {
      const t = (DB.kicker_tables||[]).find(x=>x.id===a.p_table); if(!t) return res(null,{message:'Diesen Tisch kannst du nicht ändern',code:'42501'});
      Object.assign(t, {name:a.p_name, group_id:a.p_group, model:a.p_model, model_name:a.p_model_name, locked:!!a.p_locked});
      if(a.p_new_code) t.code = 'NEW'+String(Date.now()).slice(-5);
      persist(); return res({id:t.id});
    },
    table_watch: a => {
      const t=(DB.kicker_tables||[]).find(x=>x.id===a.p_table); const lob=DB.lobbies.find(l=>l.table_id===a.p_table&&l.state==='open');
      if(!lob) return res({table:t.name, state:'free'});
      const nm=id=>(DB.players.find(p=>p.id===id)||{}).nickname;
      let m=DB.matches.find(x=>x.lobby_id===lob.id&&x.state==='running'), live=!!m;
      if(!m) m=DB.matches.filter(x=>x.lobby_id===lob.id&&['finished','confirmed'].includes(x.state)).pop();
      if(!m) return res({table:t.name, state:'lobby', players:DB.lobby_members.filter(x=>x.lobby_id===lob.id&&!x.left_at).map(x=>nm(x.player_id))});
      const team=k=>DB.match_players.filter(x=>x.match_id===m.id&&x.team===k).map(x=>({id:x.player_id,nick:nm(x.player_id),pos:x.position||null}));
      return res({table:t.name, state:live?'playing':'done', match:m.id, mode:m.mode, detail:m.detail, gps:m.goals_per_set, stw:m.sets_to_win,
        started_at:m.started_at, played_ms:m.played_ms||0, run_since:m.run_since||null, st:state(m.id),
        sets:DB.match_sets.filter(x=>x.match_id===m.id).sort((u,v)=>u.set_no-v.set_no).map(x=>[x.score1,x.score2,x.winner_team]),
        team1:team(1), team2:team(2),
        goals:DB.goals.filter(g=>g.match_id===m.id).map(g=>({set:g.set_no,team:g.team,t:g.t||new Date().toISOString(),own:!!g.own_goal,nick:m.detail==='full'?nm(g.scorer_id):null,pos:g.scorer_position||null}))});
    },
    table_book: a => {
      const lobs = DB.lobbies.filter(l=>l.table_id===a.p_table).map(l=>l.id);
      const nm = id => (DB.players.find(p=>p.id===id)||{}).nickname;
      const gs = DB.matches.filter(m=>lobs.includes(m.lobby_id) && ['finished','confirmed'].includes(m.state)).map(m=>{
        const ss = DB.match_sets.filter(x=>x.match_id===m.id), w1=ss.filter(x=>x.winner_team===1).length, w2=ss.filter(x=>x.winner_team===2).length;
        return {id:m.id, at:m.finished_at||m.created_at, mode:m.mode, w1, w2,
          team1:DB.match_players.filter(x=>x.match_id===m.id&&x.team===1).map(x=>nm(x.player_id)), team2:DB.match_players.filter(x=>x.match_id===m.id&&x.team===2).map(x=>nm(x.player_id))} });
      const cnt = {}; gs.forEach(g=>{ [[g.team1,g.w1>g.w2],[g.team2,g.w2>g.w1]].forEach(([t,w])=>t.forEach(n=>{ cnt[n]=cnt[n]||{games:0,wins:0}; cnt[n].games++; if(w) cnt[n].wins++ })) });
      return res({games:gs.length, players:Object.keys(cnt).length, first:gs.length?gs[0].at:null,
        top:Object.entries(cnt).map(([nick,v])=>({id:nick,nick,games:v.games,wins:v.wins})).sort((a,b)=>b.wins-a.wins),
        last:gs.slice().reverse().slice(0,8)});
    },
    // v3.61: Tischseite (vereinfachte Nachbildung von table_stats)
    table_stats: a => {
      const t=(DB.kicker_tables||[]).find(x=>x.id===a.p_table); if(!t) return res(null,{message:'Tisch nicht gefunden',code:'P0001'});
      window.__fake.tsArgs=a;
      const lobs=DB.lobbies.filter(l=>l.table_id===a.p_table).map(l=>l.id), since=a.p_days?Date.now()-a.p_days*864e5:null;
      const pl=id=>DB.players.find(p=>p.id===id)||{}, me=DB.players.find(p=>p.user_id===UID())||{};
      const gs=DB.matches.filter(m=>lobs.includes(m.lobby_id)&&['finished','confirmed'].includes(m.state)&&(!a.p_mode||m.mode===a.p_mode)
          &&(!since||Date.parse(m.finished_at||m.created_at)>=since)).map(m=>{
        const ss=DB.match_sets.filter(x=>x.match_id===m.id), w1=ss.filter(x=>x.winner_team===1).length, w2=ss.filter(x=>x.winner_team===2).length;
        const names=k=>DB.match_players.filter(x=>x.match_id===m.id&&x.team===k).map(x=>({n:pl(x.player_id).nickname,g:pl(x.player_id).kind==='guest'}));
        return {m, id:m.id, at:m.finished_at||m.created_at, w1, w2, ss, t1:names(1), t2:names(2)} }).sort((u,v)=>Date.parse(u.at)-Date.parse(v.at));
      const rk={}; gs.forEach(g=>DB.match_players.filter(x=>x.match_id===g.id).forEach(x=>{ const p=pl(x.player_id); if(p.kind!=='account') return;
        const r=rk[p.id]=rk[p.id]||{id:p.id,nick:p.nickname,games:0,wins:0,losses:0}; r.games++; if(g.w1!==g.w2){ if((g.w1>g.w2)===(x.team===1)) r.wins++; else r.losses++ } }));
      const rank=Object.values(rk).sort((u,v)=>v.wins-u.wins||v.wins/v.games-u.wins/u.games||u.games-v.games||u.nick.localeCompare(v.nick));
      const gl=DB.goals.filter(g=>gs.some(x=>x.id===g.match_id)), sc={};
      gl.filter(g=>!g.own_goal&&pl(g.scorer_id).kind==='account').forEach(g=>{ const n=pl(g.scorer_id).nickname, md=(DB.matches.find(m=>m.id===g.match_id)||{}).mode; sc[n]=sc[n]||{nick:n,n:0,off:0,def:0,single:0,nopos:0}; sc[n].n++; sc[n][md==='single'?'single':g.scorer_position==='def'?'def':g.scorer_position==='off'?'off':'nopos']++ });
      const zs=[]; gs.forEach(g=>g.ss.forEach(s=>{ if(s.winner_team&&(s.score1===0||s.score2===0)&&s.score1+s.score2>0) zs.push({at:g.at,set:s.set_no,s1:s.score1,s2:s.score2,loser:s.score1===0?1:2,t1:g.t1,t2:g.t2}) }));
      const wd=[0,0,0,0,0,0,0], hr=Array(24).fill(0), wk=Array(8).fill(0);
      gs.forEach(g=>{ const d=new Date(g.at); wd[(d.getDay()+6)%7]++; hr[d.getHours()]++; const w=Math.floor((Date.now()-d)/6048e5); if(w<8) wk[7-w]++ });
      const eh=(DB.rating_history||[]).filter(h=>gs.some(g=>g.id===h.match_id)), el={};
      eh.forEach(h=>{ const p=pl(h.player_id); if(!p.ranking_opt_in) return; el[p.nickname]=el[p.nickname]||{nick:p.nickname,d:0,n:0}; el[p.nickname].d+=Math.round(h.after-h.before); el[p.nickname].n++ });
      const els=Object.values(el), withMs=gs.filter(g=>g.m.played_ms>0), wk7=gs.filter(g=>Date.parse(g.at)>=Date.now()-6048e5).length;
      const king=rank.find(r=>r.games>=3)||null, longest=withMs.slice().sort((u,v)=>v.m.played_ms-u.m.played_ms)[0];
      return res({table:{id:t.id,name:t.name,code:t.code,group:t.group_id||null,group_name:null,model:t.model||null,model_name:t.model_name||null,locked:!!t.locked,house:t.house||null,place:t.place||null,listed:!!t.listed,place_from_group:!!t.place_from_group,group_loc:gLoc(t),serial:t.serial||null,
          manage:t.created_by===me.id,mine:t.created_by===me.id,status:{state:'free'}},
        days:a.p_days||null, mode:a.p_mode||null, games:gs.length, players:rank.length, first:gs.length?gs[0].at:null, last_at:gs.length?gs[gs.length-1].at:null,
        week:wk7, prev_week:gs.filter(g=>{ const x=Date.parse(g.at); return x<Date.now()-6048e5&&x>=Date.now()-12096e5 }).length,
        avg_ms:withMs.length?Math.round(withMs.reduce((u,g)=>u+g.m.played_ms,0)/withMs.length):null,
        rank:rank.slice(0,10), king:king&&{id:king.id,nick:king.nick,wins:king.wins,games:king.games},
        elo_up:els.filter(x=>x.d>0).sort((u,v)=>v.d-u.d).slice(0,3), elo_down:els.filter(x=>x.d<0).sort((u,v)=>u.d-v.d).slice(0,3), elo_avg:null,
        goals:{total:gl.filter(g=>!g.own_goal).length,off:gl.filter(g=>!g.own_goal&&g.scorer_position!=='def').length,def:gl.filter(g=>!g.own_goal&&g.scorer_position==='def').length,
          own:gl.filter(g=>g.own_goal).length,games:gs.filter(g=>g.m.detail==='full').length},
        scorers:Object.values(sc).sort((u,v)=>v.n-u.n).slice(0,5), duo:[], streak:null,
        longest:longest?{ms:longest.m.played_ms,at:longest.at,t1:longest.t1,t2:longest.t2}:null,
        zero_count:zs.length, zero:zs.reverse().slice(0,10), zero_most:null, weekday:wd, hours:hr, weeks:wk,
        last:gs.slice().reverse().slice(0,8).map(g=>({id:g.id,at:g.at,mode:g.m.mode,cat:g.m.category,w1:g.w1,w2:g.w2,sets:g.ss.slice().sort((u,v)=>u.set_no-v.set_no).map(q=>[q.score1,q.score2]),t1:g.t1,t2:g.t2}))});
    },
    // v3.57: gespielte und verwaltete Tische, Zusammenführen
    tables_played: () => {
      const me = DB.players.find(p=>p.user_id===UID()); if(!me) return res([]);
      const ids = [...new Set(DB.lobby_members.filter(x=>x.player_id===me.id&&!x.banned).map(x=>(DB.lobbies.find(l=>l.id===x.lobby_id)||{}).table_id).filter(Boolean))];
      return res((DB.kicker_tables||[]).filter(t=>ids.includes(t.id) && t.created_by!==me.id && !(t.group_id && DB.group_members && DB.group_members.some(g=>g.group_id===t.group_id&&g.player_id===me.id)))
        .map(t=>({id:t.id, name:t.name, code:t.code, group:t.group_id||null, locked:!!t.locked, manage:false, mine:false, status:{state:'free'}, use:useOf(t.id)})));
    },
    tables_managed: () => {
      const me = DB.players.find(p=>p.user_id===UID());
      return res((DB.kicker_tables||[]).filter(t=>t.created_by===me.id).map(t=>({id:t.id, name:t.name, code:t.code, group:t.group_id||null, group_name:null, manage:true})));
    },
    table_merge: a => {
      window.__fake.merge = a;
      DB.lobbies.filter(l=>l.table_id===a.p_from).forEach(l=>l.table_id=a.p_into);
      DB.kicker_tables = (DB.kicker_tables||[]).filter(x=>x.id!==a.p_from); persist(); return res({id:a.p_into});
    },
    tables_mine: () => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!me) return res([]);
      const gids=DB.group_members.filter(m=>m.player_id===me.id).map(m=>m.group_id);
      const played=new Set(DB.lobbies.filter(l=>l.table_id&&DB.lobby_members.some(x=>x.lobby_id===l.id&&x.player_id===me.id)).map(l=>l.table_id));
      const rows=(DB.kicker_tables||[]).filter(t=>t.created_by===me.id||(t.group_id&&gids.includes(t.group_id))||played.has(t.id));
      return res(rows.map(t=>({id:t.id,name:t.name,code:t.code,group:t.group_id||null,group_name:null,model:t.model||null,model_name:t.model_name||null,locked:!!t.locked,house:t.house||null,place:t.place||null,listed:!!t.listed,place_from_group:!!t.place_from_group,group_loc:gLoc(t),serial:t.serial||null,
        manage:t.created_by===me.id,mine:t.created_by===me.id,status:{state:'free'},use:useOf(t.id)})));
    },
    tables_search: a => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!me) return res([]);
      window.__fake.search=a;
      const q=String(a.p_q||'').toLowerCase();
      const gids=DB.group_members.filter(m=>m.player_id===me.id).map(m=>m.group_id);
      const km=(t)=>{ if(a.p_lat==null||!t.place||t.place.lat==null) return null; const R=6371,r=x=>x*Math.PI/180;
        const h=Math.sin(r(t.place.lat-a.p_lat)/2)**2+Math.cos(r(a.p_lat))*Math.cos(r(t.place.lat))*Math.sin(r(t.place.lon-a.p_lon)/2)**2; return Math.round(2*R*Math.asin(Math.sqrt(h))*10)/10 };
      const rows=(DB.kicker_tables||[]).filter(t=>t.listed&&t.place&&(!q||[t.name,t.place.name,t.place.city,t.model_name].some(v=>v&&String(v).toLowerCase().includes(q))))
        .map(t=>({id:t.id,name:t.name,model:t.model||null,model_name:t.model_name||null,place:t.place,state:'free',locked:!!t.locked,seen:t.created_by===me.id||(t.group_id&&gids.includes(t.group_id)),dist_km:km(t)}))
        .sort((x,y)=>(x.dist_km==null)-(y.dist_km==null)||(x.dist_km||0)-(y.dist_km||0)||x.name.localeCompare(y.name));
      return res(rows.slice(0,a.p_limit||30));
    },
    table_enter_id: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      const t=(DB.kicker_tables||[]).find(x=>x.id===a.p_table);
      const gids=DB.group_members.filter(m=>me&&m.player_id===me.id).map(m=>m.group_id);
      const seen=t&&me&&(t.created_by===me.id||(t.group_id&&gids.includes(t.group_id)));
      if(!t||!(t.listed||seen)) return res(null,{message:'Diesen Tisch gibt es nicht (mehr).',code:'P0001'});
      window.__fake.enterId=a.p_table;
      return RPC.table_enter(Object.assign({},a,{p_code:t.code}));
    },
    table_set_place: a => {
      const t=(DB.kicker_tables||[]).find(x=>x.id===a.p_table); if(!t) return res(null,{message:'Tisch nicht gefunden'});
      const nz=v=>{v=String(v==null?'':v).trim();return v||null};
      const pn=nz(a.p_place_name), pc=nz(a.p_place_city), sn=nz(a.p_serial);
      if((a.p_lat==null)!==(a.p_lon==null)) return res(null,{message:'Standort unvollständig'});
      const hasP=!!(pn||pc||a.p_lat!=null);
      if(a.p_from_group===true&&!(((DB.groups||[]).find(x=>x.id===t.group_id)||{}).loc)) return res(null,{message:'Die Gruppe hat noch keinen Ort'});
      t.place=hasP?{name:pn,city:pc,lat:a.p_lat==null?null:Math.round(a.p_lat*1e3)/1e3,lon:a.p_lon==null?null:Math.round(a.p_lon*1e3)/1e3}:null; t.serial=sn; t.listed=(a.p_listed==null?!!t.listed:a.p_listed)&&hasP;
      if(a.p_from_group!=null) t.place_from_group=a.p_from_group; applyGroupPlace(t); if(a.p_listed===true&&!t.listed) return res(null,{message:'Zum Auflisten brauchst du einen Ortsnamen, eine Stadt oder einen Standort'});
      const dup=!!sn&&DB.kicker_tables.some(o=>o.id!==t.id&&o.serial&&o.serial.toLowerCase().replace(/\s/g,'')===sn.toLowerCase().replace(/\s/g,'')&&(o.model||null)===(t.model||null));
      window.__fake.place=a; persist();
      return res({id:t.id,name:t.name,place:t.place,listed:!!t.listed,place_from_group:!!t.place_from_group,serial:t.serial,serial_dup:dup});
    },
    table_set_house: a => { const t=(DB.kicker_tables||[]).find(x=>x.id===a.p_table); t.house=a.p_house; window.__fake.house=a.p_house; persist(); return res({id:t.id}) },
    table_delete: a => { DB.kicker_tables = (DB.kicker_tables||[]).filter(x=>x.id!==a.p_table); DB.lobbies.filter(l=>l.table_id===a.p_table&&l.state==='open').forEach(l=>l.state='closed'); persist(); return res(null) },
    table_enter: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const t = (DB.kicker_tables||[]).find(x=>x.code===String(a.p_code||'').toUpperCase());
      if(!t) return res(null,{message:'Diesen Tisch gibt es nicht (mehr). Der Code wurde vielleicht erneuert.',code:'P0001'});
      if(t.locked) return res(null,{message:'Dieser Tisch ist gerade gesperrt',code:'P0001'});
      const lob = DB.lobbies.find(l=>l.table_id===t.id && l.state==='open');
      if(lob){
        lobLeaveOthers(me.id, lob.id); lobJoin(lob.id, me.id);
        if(!DB.lobby_members.some(x=>x.lobby_id===lob.id&&x.player_id===lob.host_id&&!x.left_at&&!x.banned)) lobTransfer(lob, me.id);
        const cur = lobCurrent(lob.id); const seated = false;   // v3.86: Bank, nicht automatisch ins Team
        persist(); return res({lobby:lob.id, match:cur?cur.id:null, seated, created:false, table:{id:t.id, name:t.name}});
      }
      if(t.house){ a = Object.assign({}, a, {p_mode:t.house.mode, p_detail:t.house.detail, p_goals_per_set:t.house.gps, p_sets_to_win:t.house.stw, p_category:t.house.cat, p_rules:t.house.rules}) }
      const r = RPC.create_lobby({p_mode:a.p_mode, p_detail:a.p_detail, p_goals_per_set:a.p_goals_per_set, p_sets_to_win:a.p_sets_to_win, p_group_id:null, p_category:a.p_category, p_rules:a.p_rules});
      if(r.error) return r;
      DB.lobbies.find(l=>l.id===r.data.lobby_id).table_id = t.id;
      if(t.model){ r.data.tbl = t.model; r.data.tbl_name = t.model_name }
      persist(); return res({lobby:r.data.lobby_id, match:r.data.id, seated:true, created:true, table:{id:t.id, name:t.name}});
    },
    create_lobby: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      if(!me) return res(null,{message:'Zum Spielen wird erst ein Nickname benötigt',code:'P0001'});
      const m={id:uid(),host_id:me.id,mode:a.p_mode,detail:a.p_detail,
        goals_per_set:a.p_goals_per_set,sets_to_win:a.p_sets_to_win,state:'lobby',category:a.p_category||'ranked',
        join_code:String(Math.floor(Math.random()*1e6)).padStart(6,'0'),
        created_at:new Date().toISOString(),rev:1,win_by:1,win_by_scope:'decider',goal_cap:null,draw_at:null};
      applyRules(m,a.p_rules);
      lobLeaveOthers(me.id, null);
      const lob={id:uid(),host_id:me.id,code:m.join_code,state:'open',created_at:new Date().toISOString(),group_id:a.p_group_id||null};
      DB.lobbies.push(lob); DB.lobby_members.push({lobby_id:lob.id,player_id:me.id,left_at:null,banned:false,joined_at:Date.now()});
      m.lobby_id=lob.id;
      DB.matches.push(m);
      DB.match_players.push({match_id:m.id,player_id:me.id,team:1,
        position:(a.p_detail==='full'&&a.p_mode==='double')?'off':null,is_host:true});
      persist(); return res(m);
    },
    next_match: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const p = DB.matches.find(x=>x.id===a.p_prev);
      if(!p) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      let lob = p.lobby_id && DB.lobbies.find(l=>l.id===p.lobby_id);
      if(!me || (lob ? !lobCan(lob.id, me) : (p.host_id!==me.id && !DB.match_players.some(x=>x.match_id===p.id&&x.player_id===me.id)))) return res(null,{message:'Nur wer in der Lobby ist, startet das nächste Spiel',code:'42501'});
      if(lob && lob.state!=='open') return res(null,{message:'Die Lobby ist geschlossen',code:'P0001'});
      if(!['finished','confirmed','disputed'].includes(p.state)) return res(null,{message:'Das Spiel ist noch nicht beendet',code:'P0001'});
      let m = DB.matches.find(x=>x.prev_match_id===p.id && x.state!=='cancelled')
        || (lob && DB.matches.find(x=>x.lobby_id===lob.id && ['lobby','running'].includes(x.state)));
      if(m) return res(m);
      if(!lob){
        lob={id:uid(),host_id:me.id,code:String(Math.floor(Math.random()*1e6)).padStart(6,'0'),state:'open',created_at:new Date().toISOString()};
        DB.lobbies.push(lob); p.lobby_id=lob.id;
        DB.match_players.filter(x=>x.match_id===p.id).forEach(x=>lobJoin(lob.id,x.player_id));
      }
      m = Object.assign({}, p, {id:uid(), state:'lobby', join_code:null, host_id:me.id,
        created_at:new Date().toISOString(), finished_at:null, started_at:null, rev:1, rated:false,
        end_req:null,end_req_by:null,end_req_at:null, prev_match_id:p.id, lobby_id:lob.id});
      DB.matches.push(m);
      DB.match_players.filter(x=>x.match_id===p.id && lobPresent(lob.id,x.player_id))
        .forEach(x=>DB.match_players.push(Object.assign({},x,{match_id:m.id,is_host:x.player_id===me.id})));
      persist(); return res(m);
    },
    join_lobby: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      if(!me) return res(null,{message:'Zum Mitspielen wird erst ein Nickname benötigt',code:'P0001'});
      const lob = DB.lobbies.find(l=>l.code===String(a.p_code||'').trim() && l.state==='open');
      if(!lob){ const r = RPC.join_match_by_code(a); return r.error ? r : res({match:r.data}) }
      if(DB.lobby_members.some(x=>x.lobby_id===lob.id&&x.player_id===me.id&&x.banned)) return res(null,{message:'Kein offenes Spiel mit diesem Code',code:'P0001'});
      lobLeaveOthers(me.id, lob.id);
      lobJoin(lob.id, me.id);
      const cur = lobCurrent(lob.id); const seated = cur && !(a.p_bank && window.__bankJoin) ? lobPut(cur, me.id, null) : false;
      persist(); return res({lobby:lob.id, match:cur?cur.id:null, seated});
    },
    lobby_view: a => {
      const lob = DB.lobbies.find(l=>l.id===a.p_lobby), me = DB.players.find(p=>p.user_id===UID());
      if(!lob || !me || !DB.lobby_members.some(x=>x.lobby_id===lob.id&&x.player_id===me.id&&!x.banned)) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      // wer in einem offenen Spiel der Lobby steht, ist Mitglied (in der Datenbank per Trigger)
      DB.matches.filter(x=>x.lobby_id===lob.id && ['lobby','running'].includes(x.state)).forEach(x=>
        DB.match_players.filter(y=>y.match_id===x.id).forEach(y=>{ if(!DB.lobby_members.some(z=>z.lobby_id===lob.id&&z.player_id===y.player_id)) lobJoin(lob.id,y.player_id) }));
      lobSettle(lob);
      if(lob.state==='open' && !DB.matches.some(x=>x.lobby_id===lob.id&&['lobby','running'].includes(x.state)) && qList(lob.id).some(qFull)){ qApply(lob); persist() }
      const cur = lobCurrent(lob.id), qc = DB.matches.filter(x=>x.lobby_id===lob.id&&x.state==='lobby').pop();
      const pl = id => { const p=DB.players.find(y=>y.id===id)||{}; return {id, nickname:p.nickname, kind:p.kind} };
      return res({id:lob.id, host:lob.host_id,
        queue: qList(lob.id).map(e=>({id:e.id, need:e.need, skips:e.skips||0, out:!!e.skip_match, players:[e.p1,e.p2].filter(Boolean).map(pl)})),
        q_entry: lob.q_entry||null, q_left: lob.q_entry ? Math.max(0, Math.round(180-(Date.now()-lob.q_since)/1000)) : null,
        q_yield: !!(lob.q_yield && qc && lob.q_yield===qc.id), rot:lob.rot||'same', balance:lob.balance!==false, host_plays:lob.host_plays!==false, locked:!!lob.seats_locked, note: lob.note_at ? {by:lob.note_by, nickname:(DB.players.find(p=>p.id===lob.note_by)||{}).nickname, text:lob.note_text, at:lob.note_at} : null, group:lob.group_id||null, table:lob.table_id||null, table_name:lob.table_id?(((DB.kicker_tables||[]).find(t=>t.id===lob.table_id)||{}).name||null):null, group_name:lob.group_id?((DB.groups.find(g=>g.id===lob.group_id)||{}).name||null):null,
        claim: lob.claim_by ? {by:lob.claim_by, nickname:(DB.players.find(p=>p.id===lob.claim_by)||{}).nickname, left:Math.max(0,Math.round(60-(Date.now()-lob.claim_at)/1000))} : null, open:lob.state==='open', code:lob.state==='open'?lob.code:null, current:cur?cur.id:null,
        members: DB.lobby_members.filter(x=>x.lobby_id===lob.id&&!x.banned).map(x=>{ const p=DB.players.find(y=>y.id===x.player_id)||{};
          return {player_id:x.player_id, nickname:p.nickname, kind:p.kind, present:!x.left_at} }),
        games: DB.matches.filter(x=>x.lobby_id===lob.id && ['finished','confirmed','disputed'].includes(x.state)).map(x=>({id:x.id, state:x.state, mode:x.mode,
          sets: DB.match_sets.filter(y=>y.match_id===x.id).sort((u,v)=>u.set_no-v.set_no).map(y=>({s1:y.score1,s2:y.score2,w:y.winner_team})),
          players: DB.match_players.filter(y=>y.match_id===x.id).map(y=>({id:y.player_id, team:y.team}))}))});
    },
    my_lobby: () => {
      const me = DB.players.find(p=>p.user_id===UID()); if(!me) return res(null);
      const lm = DB.lobby_members.filter(x=>x.player_id===me.id&&!x.left_at&&!x.banned)
        .map(x=>DB.lobbies.find(l=>l.id===x.lobby_id)).filter(l=>l&&l.state==='open').pop();
      if(!lm) return res(null);
      const cur = lobCurrent(lm.id); return res({lobby:lm.id, match:cur?cur.id:null, host:lm.host_id});
    },
    // Ablauf (v3.46). Im Ersatz gilt eine Lobby ohne Einstellung als „gleiche Aufstellung“ (alte Tests);
    // die echte Datenbank startet mit „Bank zuerst“. Die Rechnung ist eine vereinfachte Kopie von lobby_lineup().
    lobby_set_mode: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob || !me) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      if(!lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, ändert den Ablauf',code:'42501'});
      if(a.p_rot!=null && !['same','bank','king'].includes(a.p_rot)) return res(null,{message:'Unbekannter Ablauf',code:'P0001'});
      if(a.p_rot!=null && a.p_rot!==(lob.rot||'same')) lobNote(lob, me, 'Ablauf: '+({same:'gleiche Aufstellung',bank:'Bank zuerst',king:'Gewinner bleibt'})[a.p_rot]);
      if(a.p_rot!=null) lob.rot=a.p_rot; if(a.p_balance!=null) lob.balance=a.p_balance; if(a.p_host_plays!=null) lob.host_plays=a.p_host_plays;
      if(lob.host_plays===false){ const cur=lobCurrent(lob.id); if(cur && cur.state==='lobby') DB.match_players=DB.match_players.filter(x=>!(x.match_id===cur.id&&x.player_id===lob.host_id)) }
      persist(); return res({rot:lob.rot||'same', balance:lob.balance!==false, host_plays:lob.host_plays!==false});
    },
    lobby_set_group: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob || !me) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      if(!lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, wählt die Gruppe',code:'42501'});
      if(a.p_group && !DB.group_members.some(x=>x.group_id===a.p_group&&x.player_id===me.id)) return res(null,{message:'Du bist in dieser Gruppe nicht Mitglied',code:'42501'});
      lob.group_id=a.p_group||null; DB.matches.filter(x=>x.lobby_id===lob.id&&x.state==='lobby').forEach(x=>x.group_id=lob.group_id);
      persist(); return res({group:lob.group_id});
    },
    lobby_suggest: a => {
      const me = DB.players.find(p=>p.user_id===UID()), m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      const lob = DB.lobbies.find(l=>l.id===m.lobby_id);
      if(!lob || !lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, stellt auf',code:'42501'});
      if(m.state!=='lobby') return res(null,{message:'Das Spiel läuft schon',code:'P0001'});
      const need = m.mode==='single'?1:2, fin = x=>['finished','confirmed','disputed'].includes(x.state);
      const games = DB.matches.filter(x=>x.lobby_id===lob.id && fin(x) && x.id!==m.id).sort((u,v)=>String(u.finished_at||u.created_at)<String(v.finished_at||v.created_at)?-1:1);
      const pv = games[games.length-1];
      const pool = DB.lobby_members.filter(x=>x.lobby_id===lob.id && !x.left_at && !x.banned && (lob.host_plays!==false || x.player_id!==lob.host_id))
        .map(x=>{ const pm = pv && DB.match_players.find(y=>y.match_id===pv.id&&y.player_id===x.player_id);
          return {pid:x.player_id, joined:x.joined_at||0, n:games.filter(g=>DB.match_players.some(y=>y.match_id===g.id&&y.player_id===x.player_id)).length,
            pteam:pm?pm.team:null, ppos:pm?pm.position:null, elo:((DB.ratings.find(r=>r.player_id===x.player_id&&r.kind===m.mode)||{}).rating)||1000} });
      let ids=[], tms=[];
      if((lob.rot||'same')==='same') pool.filter(x=>x.pteam).forEach(x=>{ids.push(x.pid);tms.push(x.pteam)});
      else {
        pool.filter(x=>!ids.includes(x.pid)).sort((u,v)=>(!!u.pteam-!!v.pteam)||(u.n-v.n)||(u.joined-v.joined)).forEach(x=>{ if(ids.length<2*need){ids.push(x.pid);tms.push(0)} });
        if(ids.length===4 && lob.balance!==false){ const e=i=>pool.find(x=>x.pid===ids[i]).elo;
          const sp=[[1,2,3],[2,1,3],[3,1,2]].map(([o,c,d])=>({o,d:Math.abs(e(0)+e(o)-e(c)-e(d))})).sort((u,v)=>u.d-v.d)[0];
          tms=ids.map((_,i)=>i===0||i===sp.o?1:2); }
        else tms=tms.map((_,i)=>{ const c1=tms.slice(0,i).filter(t=>t===1).length, c2=i-c1; return c1<=c2?1:2 });
      }
      DB.match_players=DB.match_players.filter(x=>x.match_id!==m.id);
      [1,2].forEach(t=>ids.filter((_,i)=>tms[i]===t).forEach((pid,k)=>DB.match_players.push({match_id:m.id,player_id:pid,team:t,
        position:(m.mode==='double'&&m.detail==='full')?(k===0?'off':'def'):null,is_host:pid===m.host_id})));
      persist(); return res(ids.length);
    },
    lobby_take_seat: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match);
      if(!m||m.state!=='lobby'||!m.lobby_id) return res(null,{message:'Das Spiel läuft schon',code:'P0001'});
      const lob=DB.lobbies.find(l=>l.id===m.lobby_id);
      if(!lobPresent(lob.id,me.id)) return res(null,{message:'Du bist nicht in der Lobby',code:'P0001'});
      if(lob.q_entry) return res(null,{message:'Gerade ist eine Herausforderung gesetzt – fordere heraus, dann bist du dran',code:'P0001'});
      const need=m.mode==='single'?1:2, t=+a.p_team, oth=DB.match_players.filter(x=>x.match_id===m.id&&x.team===t&&x.player_id!==me.id);
      if(oth.length>=need) return res(null,{message:'Der Platz ist schon belegt',code:'P0001'});
      let pos=null;
      if(m.mode==='double'&&m.detail==='full'){ pos=a.p_pos||(oth.some(x=>x.position==='off')?'def':'off'); if(oth.some(x=>x.position===pos)) return res(null,{message:'Der Platz ist schon belegt',code:'P0001'}) }
      const mine=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===me.id);
      if(mine){ mine.team=t; mine.position=pos } else DB.match_players.push({match_id:m.id,player_id:me.id,team:t,position:pos,is_host:me.id===m.host_id});
      if(me.id===lob.host_id) lob.host_plays=true;
      DB.lobby_queue.forEach(e=>{ if(e.lobby_id===lob.id){ if(e.p1===me.id) e.p1=null; if(e.p2===me.id) e.p2=null; if(!e.p1&&e.p2){e.p1=e.p2;e.p2=null} } });
      DB.lobby_queue=DB.lobby_queue.filter(e=>e.p1);
      persist(); return res(null);
    },
    lobby_swap_pos: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match), who=a.p_player||me.id;
      if(!m||m.state!=='lobby') return res(null,{message:'Das Spiel läuft schon',code:'P0001'});
      if(!(m.mode==='double'&&m.detail==='full')) return res(null,{message:'In diesem Spiel gibt es kein Sturm und Abwehr',code:'P0001'});
      const w=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===who); if(!w) return res(null,{message:'Nicht im Spiel',code:'P0001'});
      if(!lobCan(m.lobby_id, me)&&!DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id&&x.team===w.team)) return res(null,{message:'Tauschen kann nur, wer in der Lobby ist',code:'42501'});
      DB.match_players.filter(x=>x.match_id===m.id&&x.team===w.team).forEach(x=>{ x.position=x.position==='off'?'def':'off' });
      persist(); return res(null);
    },
    lobby_set_lock: a => {
      const me=DB.players.find(p=>p.user_id===UID()), lob=DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob||!lobCan(lob.id, me)) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      lob.seats_locked=false; persist(); return res(null);
    },
    lobby_seat: a => {
      const me = DB.players.find(p=>p.user_id===UID()), m = DB.matches.find(x=>x.id===a.p_match);
      if(!m || !lobCan(m.lobby_id, me)) return res(null,{message:'Nur wer in der Lobby ist, verteilt Plätze',code:'42501'});
      if(!lobPresent(m.lobby_id,a.p_player)) return res(null,{message:'Nicht in der Lobby',code:'P0001'});
      if(!lobPut(m, a.p_player, a.p_team)) return res(null,{message:'Kein Platz frei',code:'P0001'});
      persist(); return res(null);
    },
    lobby_remove: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      const who = a.p_player || me.id;
      if(who!==me.id && !lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, nimmt andere heraus',code:'42501'});
      const err = lobLeaveAs(lob, who, false);
      if(err) return res(null,{message:err,code:'P0001'});
      persist(); return res(null);
    },
    lobby_claim: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      lobSettle(lob);
      if(lob.host_id===me.id) return res('host');
      if(!lobCan(lob.id, me)) return res(null,{message:'Zählen kann nur, wer mit Konto in der Lobby ist',code:'P0001'});
      if(lob.count_at && Date.now()-lob.count_at<120000 && DB.matches.some(x=>x.lobby_id===lob.id&&x.state==='running')) return res(null,{message:'Gerade hat jemand übernommen – in '+Math.ceil((120000-(Date.now()-lob.count_at))/1000)+' s wieder möglich',code:'P0001'});
      lobTransfer(lob, me.id); lob.count_at=DB.matches.some(x=>x.lobby_id===lob.id&&x.state==='running')?Date.now():null; persist(); return res('host');
    },
    lobby_claim_answer: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      lobSettle(lob);
      if(!lob.claim_by) return res('none');
      if(me.id===lob.claim_by){ lob.claim_by=null; persist(); return res('withdrawn') }
      if(me.id!==lob.host_id) return res(null,{message:'Das entscheidet der Host',code:'42501'});
      if(a.p_ok){ lobTransfer(lob, lob.claim_by); persist(); return res('done') }
      lob.claim_by=null; persist(); return res('rejected');
    },
    lobby_new_code: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob || !lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, erneuert den Code',code:'42501'});
      lob.code = String(Math.floor(Math.random()*1e6)).padStart(6,'0');
      DB.matches.filter(x=>x.lobby_id===lob.id).forEach(x=>x.join_code=null);
      persist(); return res(lob.code);
    },
    lobby_set_host: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob || !lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, gibt das Zählen weiter',code:'42501'});
      lobTransfer(lob, a.p_player); persist(); return res(null);
    },
    lobby_close: a => {
      const me = DB.players.find(p=>p.user_id===UID()), lob = DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob || !lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, schließt sie',code:'42501'});
      if(lob.table_id) return res(null,{message:'Die Lobby eines Tisches läuft den ganzen Spieltag (bis 6:00). Tippe „Ich bin weg“',code:'P0001'});
      if(DB.lobby_members.some(x=>x.lobby_id===lob.id&&!x.left_at&&!x.banned&&x.player_id!==me.id)) return res(null,{message:'Solange noch andere da sind, bleibt die Lobby offen. Tippe „Ich bin weg“ – mit dem Letzten schließt sie',code:'P0001'});
      lobShut(lob); persist(); return res(null);
    },
    successor_of: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.prev_match_id===a.p_match && ['lobby','running'].includes(x.state)
        && me && DB.match_players.some(y=>y.match_id===x.id && y.player_id===me.id));
      return res(m ? m.id : null);
    },
    join_match_by_code: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      if(!me) return res(null,{message:'Zum Mitspielen wird erst ein Nickname benötigt',code:'P0001'});
      const m = DB.matches.find(x=>x.join_code===String(a.p_code||'').trim() && x.state==='lobby');
      if(!m) return res(null,{message:'Kein offenes Spiel mit diesem Code',code:'P0001'});
      if(DB.match_players.some(p=>p.match_id===m.id&&p.player_id===me.id)) return res(m.id);
      const cap=m.mode==='single'?1:2;
      const ps=DB.match_players.filter(p=>p.match_id===m.id);
      const n1=ps.filter(p=>p.team===1).length, n2=ps.filter(p=>p.team===2).length;
      if(n1+n2>=cap*2) return res(null,{message:'Das Spiel ist schon voll',code:'P0001'});
      let t=(n1<=n2&&n1<cap)?1:2; if(t===2&&n2>=cap)t=1;
      const taken=ps.filter(p=>p.team===t).map(p=>p.position);
      DB.match_players.push({match_id:m.id,player_id:me.id,team:t,
        position:(m.detail==='full'&&m.mode==='double')?(taken.includes('off')?'def':'off'):null,is_host:false});
      persist(); return res(m.id);
    },
    leave_match: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null);
      if(m.state!=='lobby') return res(null,{message:'Das Spiel läuft schon',code:'P0001'});
      if(m.host_id===me.id && !m.lobby_id) return res(null,{message:'Wer zählt, kann nicht austreten – nur abbrechen oder das Zählen abgeben',code:'P0001'});
      DB.match_players=DB.match_players.filter(p=>!(p.match_id===m.id&&p.player_id===me.id));
      persist(); return res(null);
    },
    queue_join: a => {
      const me=DB.players.find(p=>p.user_id===UID()), lob=DB.lobbies.find(l=>l.id===a.p_lobby);
      if(!lob||!me||!lobPresent(lob.id,me.id)) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      const who=a.p_player||me.id;
      if(who!==me.id){ if(!lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, stellt andere an',code:'42501'}); lobJoin(lob.id,who) }
      const cur=DB.matches.filter(x=>x.lobby_id===lob.id&&['lobby','running'].includes(x.state)).pop();
      if(cur&&cur.state==='running'&&DB.match_players.some(x=>x.match_id===cur.id&&x.player_id===who)) return res(null,{message:'Du spielst gerade – fordern können nur die auf der Bank',code:'P0001'});
      if(DB.lobby_queue.some(e=>e.lobby_id===lob.id&&(e.p1===who||e.p2===who))) return res(null,{message:'Steht schon in der Schlange',code:'P0001'});
      if(cur&&cur.state==='lobby'&&lob.q_entry&&DB.match_players.some(x=>x.match_id===cur.id&&x.player_id===who)) return res(null,{message:'Steht schon im nächsten Spiel',code:'P0001'});
      let e;
      if(!a.p_entry){ const md=(cur||lobCurrent(lob.id)||{}).mode; e={id:uid(), lobby_id:lob.id, ord:Math.max(0,...qList(lob.id).map(x=>x.ord))+1, need:md==='single'?1:2, p1:who, p2:null, skips:0, skip_match:null}; DB.lobby_queue.push(e) }
      else { e=DB.lobby_queue.find(x=>x.id===a.p_entry&&x.lobby_id===lob.id); if(!e) return res(null,{message:'Das Team gibt es nicht mehr',code:'P0001'});
        if(qFull(e)) return res(null,{message:'Kein Platz frei',code:'P0001'}); e.p2=who }
      qApply(lob); persist(); return res(e.id);
    },
    queue_leave: a => {
      const me=DB.players.find(p=>p.user_id===UID()), lob=DB.lobbies.find(l=>l.id===a.p_lobby), who=a.p_player||(me&&me.id);
      if(!lob||!me) return res(null,{message:'Lobby nicht gefunden',code:'P0001'});
      if(who!==me.id&&!lobCan(lob.id, me)) return res(null,{message:'Nur wer in der Lobby ist, ändert die Schlange',code:'42501'});
      DB.lobby_queue.forEach(e=>{ if(e.lobby_id===lob.id){ if(e.p1===who) e.p1=null; if(e.p2===who) e.p2=null } });
      qApply(lob); persist(); return res(null);
    },
    queue_skip: a => {
      const lob=DB.lobbies.find(l=>l.id===a.p_lobby), cur=lob&&DB.matches.filter(x=>x.lobby_id===lob.id&&x.state==='lobby').pop();
      const e=lob&&DB.lobby_queue.find(x=>x.id===lob.q_entry);
      if(!cur||!e) return res(null,{message:'Gerade wartet niemand auf ein Herausforderer-Team',code:'P0001'});
      const w=180-Math.floor((Date.now()-lob.q_since)/1000); if(w>0) return res(null,{message:'Noch '+w+' s warten – dann darf übersprungen werden',code:'P0001'});
      const q=qList(lob.id);
      if(e.skips>=1){ e.skips=0; e.skip_match=cur.id; e.ord=Math.max(...q.map(x=>x.ord))+1 }
      else { const nx=q.find(x=>x.ord>e.ord&&qFull(x)); e.skips=1; e.skip_match=cur.id;
        if(nx){ const nx2=q.find(x=>x.ord>nx.ord); e.ord=nx2?(nx.ord+nx2.ord)/2:nx.ord+1 } }
      qLineup(cur); persist(); return res(null);
    },
    queue_yield: a => {
      const me=DB.players.find(p=>p.user_id===UID()), lob=DB.lobbies.find(l=>l.id===a.p_lobby), cur=lob&&DB.matches.filter(x=>x.lobby_id===lob.id&&x.state==='lobby').pop();
      const e=lob&&DB.lobby_queue.find(x=>x.id===lob.q_entry);
      if(!cur||!e) return res(null,{message:'Gerade gibt es keine Herausforderung',code:'P0001'});
      if(!DB.match_players.some(x=>x.match_id===cur.id&&x.player_id===me.id)||e.p1===me.id||e.p2===me.id) return res(null,{message:'Platz machen kann nur, wer am Tisch bleibt',code:'42501'});
      if(qList(lob.id).filter(x=>x.need===e.need&&qFull(x)&&x.skip_match!==cur.id).length<2) return res(null,{message:'Platz machen geht, wenn mindestens zwei Teams warten',code:'P0001'});
      lob.q_yield=cur.id; qLineup(cur); persist(); return res(null);
    },
    start_match: a => {
      const me = DB.players.find(p=>p.user_id===UID());
      const m = DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      const sl = m.lobby_id && DB.lobbies.find(l=>l.id===m.lobby_id);
      if(m.host_id!==me.id && !(sl && !sl.q_entry && lobCan(sl.id, me)) && !(sl && sl.q_entry && DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id))) return res(null,{message:'Nur wer in der Lobby ist, startet das Spiel',code:'42501'});
      if(m.state!=='lobby') return res(null,{message:'Das Spiel läuft schon',code:'P0001'});
      const need=m.mode==='single'?1:2;
      const ps=DB.match_players.filter(p=>p.match_id===m.id);
      const n1=ps.filter(p=>p.team===1).length, n2=ps.filter(p=>p.team===2).length;
      if(n1!==need||n2!==need) return res(null,{message:'Es fehlen noch Spieler ('+n1+' und '+n2+' von je '+need+')',code:'P0001'});
      if(m.mode==='double'&&m.detail==='full'){
        for(const t of [1,2]){ const q=ps.filter(p=>p.team===t);
          if(q.filter(p=>p.position==='off').length!==1||q.filter(p=>p.position==='def').length!==1)
            return res(null,{message:'Je Team werden Sturm und Abwehr gebraucht',code:'P0001'}) }
      }
      m.state='running'; m.join_code=null; m.started_at=new Date().toISOString();
      if(sl){ const seat=new Set(ps.map(x=>x.player_id)); DB.lobby_queue=DB.lobby_queue.filter(e=>!(e.lobby_id===sl.id&&(seat.has(e.p1)||seat.has(e.p2))));
        DB.lobby_queue.forEach(e=>{ if(e.lobby_id===sl.id) e.skip_match=null }); sl.q_entry=null; sl.q_since=null; sl.q_yield=null }
      if(!DB.match_sets.some(s=>s.match_id===m.id))
        DB.match_sets.push({match_id:m.id,set_no:1,score1:0,score2:0,winner_team:null});
      persist(); return res(m);
    },
    // Wie request_end/answer_end/end_approvers
    request_end: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(m.host_id!==me.id && !DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id) && !(m.state==='lobby'&&lobCan(m.lobby_id, me))) return res(null,{message:'Du spielst in diesem Spiel nicht mit',code:'42501'});
      if(a.p_kind==='reopen'&&!endFits(m.state,'reopen')) return res(null,{message:'Beantragen musst du nur bei einem bestätigten Spiel. Sonst korrigierst du direkt',code:'P0001'});
      if(['delete','reopen'].includes(a.p_kind)&&(!m.finished_at||Date.parse(m.finished_at)<Date.now()-7200000)) return res(null,{message:'Nach 2 Stunden ist das Spiel endgültig – ändern und löschen geht nicht mehr',code:'P0001'});
      if(!endFits(m.state,a.p_kind)) return res(null,{message:a.p_kind==='cancel'?'Abbrechen geht nur, solange das Spiel läuft. Ein beendetes Spiel kannst du löschen':'Löschen geht erst, wenn das Spiel beendet ist. Ein laufendes Spiel brichst du ab',code:'P0001'});
      if(m.state==='lobby'){ endExec(m,'cancel'); return res('done') }
      if(m.end_req===a.p_kind&&m.end_req_by&&approvers(m.id,m.end_req_by).includes(me.id)){ endExec(m,a.p_kind); return res('done') }
      if(!approvers(m.id,me.id).length){ endExec(m,a.p_kind); return res('done') }
      m.end_req=a.p_kind; m.end_req_by=me.id; m.end_req_at=new Date().toISOString(); persist(); return res('requested');
    },
    host_end: a => RPC.request_end(a),   // v3.66: kein Host – immer über die Gegenseite

    answer_end: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(!m.end_req) return res(null,{message:'Es gibt keine offene Anfrage',code:'P0001'});
      const clear=()=>{m.end_req=null;m.end_req_by=null;m.end_req_at=null;persist()};
      if(!endFits(m.state,m.end_req)){ clear(); return res('stale') }
      if(me.id===m.end_req_by){ if(a.p_ok) return res(null,{message:'Zustimmen muss die Gegenseite',code:'42501'}); clear(); return res('withdrawn') }
      if(!approvers(m.id,m.end_req_by).includes(me.id)) return res(null,{message:'Darüber entscheidet die Gegenseite',code:'42501'});
      if(a.p_ok){ endExec(m,m.end_req); return res('done') }
      clear(); return res('rejected');
    },
    count_mode: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match);
      const mine=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===me.id);
      if(!mine) return res(null,{message:'Zählen kann nur, wer mit Konto mitspielt',code:'P0001'});
      if(!['lobby','running'].includes(m.state)) return res(null,{message:'Das Spiel läuft nicht mehr',code:'P0001'});
      const hostRow=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===m.host_id);
      if(a.p_all){
        if(m.host_id!==me.id){ const lob=m.lobby_id&&DB.lobbies.find(l=>l.id===m.lobby_id); if(lob) lobTransfer(lob,me.id); else m.host_id=me.id;
          if(hostRow&&!hostRow.device) hostRow.device='own'; }
        mine.device=null; m.count_all=true;
      } else {
        m.count_all=false;
        if(hostRow&&!hostRow.device) hostRow.device='own';
        mine.device='own';
      }
      persist(); return res(null);
    },
    set_device: a => {
      const meP=DB.players.find(p=>p.user_id===UID());
      const m=DB.matches.find(x=>x.id===a.p_match);
      const mine=DB.match_players.find(x=>x.match_id===a.p_match&&x.player_id===meP.id);
      if(!mine) return res(null,{message:'Du spielst in diesem Spiel nicht mit',code:'42501'});
      if(!['lobby','running'].includes(m.state)) return res(null,{message:'Das Spiel läuft nicht mehr',code:'P0001'});
      let d=a.p_device||null; if(m.mode==='single'&&d==='team') d='own';
      if(d){ const mate=DB.match_players.find(x=>x.match_id===m.id&&x.team===mine.team&&x.player_id!==meP.id&&x.device);
        const nick=mate&&(DB.players.find(p=>p.id===mate.player_id)||{}).nickname;
        if(mate&&mate.device==='team') return res(null,{message:nick+' zählt schon mit dem Team-Handy für euch',code:'P0001'});
        if(mate&&d==='team') return res(null,{message:nick+' zählt schon selbst. Dann zählt jeder seine eigenen Tore',code:'P0001'}); }
      mine.device=d; persist(); return res(null);
    },
    swap_positions: a => {
      const meP=DB.players.find(p=>p.user_id===UID());
      const m=DB.matches.find(x=>x.id===a.p_match);
      if(m.host_id!==meP.id&&!DB.match_players.some(x=>x.match_id===m.id&&x.player_id===meP.id&&x.team===a.p_team))
        return res(null,{message:'Nur das eigene Team tauscht seine Positionen',code:'42501'});
      DB.match_players.filter(x=>x.match_id===m.id&&x.team===a.p_team&&x.position)
        .forEach(x=>{x.position=x.position==='off'?'def':'off'});
      persist(); return res(null);
    },
    // ---- Tisch (v3.30) ----
    set_match_table: a => {
      const me=DB.players.find(p=>p.user_id===UID()), m=DB.matches.find(x=>x.id===a.p_match);
      if(!m) return res(null,{message:'Spiel nicht gefunden',code:'P0001'});
      if(!me||(m.host_id!==me.id && !DB.match_players.some(x=>x.match_id===m.id&&x.player_id===me.id) && !lobCan(m.lobby_id, me))) return res(null,{message:'Nur wer mitspielt, legt den Tisch fest',code:'42501'});
      if(!['lobby','running','finished'].includes(m.state)) return res(null,{message:'Das Spiel ist schon bestätigt',code:'P0001'});
      if(a.p_table!=null&&!['leonhart','bonzini','garlando','roberto','tornado','fireball','warrior','rosengart','ullrich','other'].includes(a.p_table))
        return res(null,{message:'Unbekannter Tisch',code:'P0001'});
      m.tbl=a.p_table||null; m.tbl_name=a.p_table==='other'?(String(a.p_name||'').trim().slice(0,40)||null):null;
      persist(); return res(m);
    },
    // ---- Gruppen (v3.28), gespiegelt aus 20261130100000_gruppen.sql ----
    create_group: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      if(!me) return res(null,{message:'Zum Anlegen einer Gruppe wird erst ein Nickname benötigt',code:'P0001'});
      if(String(a.p_name||'').trim().length<2) return res(null,{message:'Die Gruppe braucht einen Namen',code:'P0001'});
      const g={id:uid(),name:a.p_name.trim(),invite_code:('GRP'+String(seq).padStart(5,'0')).slice(0,8).replace(/0/g,'2')};
      DB.groups.push(g); DB.group_members.push({group_id:g.id,player_id:me.id,role:'owner'}); persist(); return res(g);
    },
    group_invite_info: a => {
      const c=String(a.p_code||'').toUpperCase().replace(/[^A-Z0-9]/g,''), g=DB.groups.find(x=>x.invite_code===c);
      return res(g?{name:g.name}:null);
    },
    group_preview: a => {
      const c=String(a.p_code||'').toUpperCase().replace(/[^A-Z0-9]/g,''), g=DB.groups.find(x=>x.invite_code===c);
      if(!g) return res(null,{message:'Keine Gruppe mit diesem Code',code:'P0001'});
      const me=DB.players.find(p=>p.user_id===UID());
      return res({name:g.name,members:DB.group_members.filter(m=>m.group_id===g.id).length,
        already:!!me&&DB.group_members.some(m=>m.group_id===g.id&&m.player_id===me.id)});
    },
    join_group: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      if(!me) return res(null,{message:'Zum Beitreten wird erst ein Nickname benötigt',code:'P0001'});
      const c=String(a.p_code||'').toUpperCase().replace(/[^A-Z0-9]/g,''), g=DB.groups.find(x=>x.invite_code===c);
      if(!g) return res(null,{message:'Keine Gruppe mit diesem Code',code:'P0001'});
      if(!DB.group_members.some(m=>m.group_id===g.id&&m.player_id===me.id)) DB.group_members.push({group_id:g.id,player_id:me.id,role:'member'});
      persist(); return res({id:g.id,name:g.name});
    },
    leave_group: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      const mine=DB.group_members.find(m=>m.group_id===a.p_group&&m.player_id===me.id);
      if(!mine) return res(null,{message:'Du bist in dieser Gruppe nicht Mitglied',code:'P0001'});
      if(mine.role==='owner') return res(null,{message:'Als Gründer kannst du nicht austreten.',code:'P0001'});
      DB.group_members=DB.group_members.filter(m=>m!==mine); persist(); return res(null);
    },
    my_groups: () => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!me) return res([]);
      return res(DB.group_members.filter(m=>m.player_id===me.id).map(m=>{const g=DB.groups.find(x=>x.id===m.group_id);
        return {id:g.id,name:g.name,role:m.role,members:DB.group_members.filter(x=>x.group_id===g.id).length,
          requests:(m.role==='owner'||m.role==='admin')?grReqOpen(g.id).length:null}}).sort((a,b)=>a.name.localeCompare(b.name,'de')));
    },
    // ---- Gruppen finden (v3.68), gespiegelt aus 20261210220000_gruppen_finden.sql ----
    group_set_find: a => {
      const me=DB.players.find(p=>p.user_id===UID()), mine=me&&DB.group_members.find(m=>m.group_id===a.p_group&&m.player_id===me.id);
      if(!mine||!['owner','admin'].includes(mine.role)) return res(null,{message:'Das dürfen nur Gründer und Stellvertreter',code:'42501'});
      const pl=String(a.p_place||'').trim()||null;
      if(pl&&(pl.length<2||pl.length>60)) return res(null,{message:'Der Ort braucht 2 bis 60 Zeichen',code:'P0001'});
      const g=DB.groups.find(x=>x.id===a.p_group); g.discoverable=!!a.p_on; g.place=pl; persist(); return res(null);
    },
    groups_discover: a => {
      const me=DB.players.find(p=>p.user_id===UID()); if(!me) return res(null,{message:'Zum Suchen wird erst ein Nickname benötigt',code:'P0001'});
      const q=String(a.p_q||'').trim().toLowerCase(); DB.group_requests=DB.group_requests||[];
      const rows=DB.groups.filter(g=>g.discoverable && !DB.group_members.some(m=>m.group_id===g.id&&m.player_id===me.id)
        && (!q || g.name.toLowerCase().includes(q) || String(g.place||'').toLowerCase().includes(q))).map(g=>{
          const r=DB.group_requests.find(x=>x.group_id===g.id&&x.player_id===me.id);
          return {id:g.id,name:g.name,place:g.place||null,members:DB.group_members.filter(m=>m.group_id===g.id).length,
            requested:!!r&&!r.declined_at, declined:!!r&&(r.declines||0)>=3&&!!r.declined_at&&Date.now()-r.declined_at<7*864e5}});
      rows.sort((x,y)=>y.members-x.members||x.name.localeCompare(y.name,'de')); return res(rows.slice(0,Math.min(a.p_limit||30,50)));
    },
    group_request: a => {
      const me=DB.players.find(p=>p.user_id===UID()); DB.group_requests=DB.group_requests||[];
      if(!me||me.kind!=='account') return res(null,{message:'Zum Anfragen wird ein Konto mit Nickname benötigt',code:'P0001'});
      const g=DB.groups.find(x=>x.id===a.p_group);
      if(!g||!g.discoverable) return res(null,{message:'Diese Gruppe nimmt keine Anfragen an',code:'P0001'});
      if(DB.group_members.some(m=>m.group_id===g.id&&m.player_id===me.id)) return res(null,{message:'Du bist schon in dieser Gruppe',code:'P0001'});
      const r=DB.group_requests.find(x=>x.group_id===g.id&&x.player_id===me.id);
      if(r&&!r.declined_at) return res('requested');
      if(r&&(r.declines||0)>=3&&r.declined_at&&Date.now()-r.declined_at<7*864e5) return res(null,{message:'Die Gruppe hat deine Anfrage dreimal abgelehnt. Eine neue ist nach 7 Tagen möglich',code:'P0001'});
      if(DB.group_requests.filter(x=>x.player_id===me.id&&!x.declined_at).length>=5) return res(null,{message:'Du hast schon 5 offene Anfragen. Ziehe eine zurück oder warte auf die Antwort',code:'P0001'});
      if(r){ r.declined_at=null; r.created_at=Date.now(); if((r.declines||0)>=3) r.declines=0 } else DB.group_requests.push({group_id:g.id,player_id:me.id,created_at:Date.now(),declined_at:null});
      persist(); return res('requested');
    },
    group_request_cancel: a => {
      const me=DB.players.find(p=>p.user_id===UID()); DB.group_requests=DB.group_requests||[];
      DB.group_requests=DB.group_requests.filter(x=>!(x.group_id===a.p_group&&x.player_id===me.id&&!x.declined_at)); persist(); return res(null);
    },
    group_requests_list: a => {
      const me=DB.players.find(p=>p.user_id===UID()), mine=me&&DB.group_members.find(m=>m.group_id===a.p_group&&m.player_id===me.id);
      if(!mine||!['owner','admin'].includes(mine.role)) return res(null,{message:'Das dürfen nur Gründer und Stellvertreter',code:'42501'});
      return res(grReqOpen(a.p_group).map(r=>({id:r.player_id,nick:(DB.players.find(p=>p.id===r.player_id)||{}).nickname,at:r.created_at})));
    },
    group_request_answer: a => {
      const me=DB.players.find(p=>p.user_id===UID()), mine=me&&DB.group_members.find(m=>m.group_id===a.p_group&&m.player_id===me.id);
      if(!mine||!['owner','admin'].includes(mine.role)) return res(null,{message:'Das dürfen nur Gründer und Stellvertreter',code:'42501'});
      const r=grReqOpen(a.p_group).find(x=>x.player_id===a.p_player);
      if(!r) return res(null,{message:'Die Anfrage gibt es nicht mehr',code:'P0001'});
      if(a.p_ok){ if(!DB.group_members.some(m=>m.group_id===a.p_group&&m.player_id===a.p_player)) DB.group_members.push({group_id:a.p_group,player_id:a.p_player,role:'member'});
        DB.group_requests=DB.group_requests.filter(x=>x!==r); persist(); return res('accepted') }
      r.declined_at=Date.now(); r.declines=(r.declines||0)+1; persist(); return res('declined');
    },
    group_set_place: a => {
      const me=DB.players.find(p=>p.user_id===UID()), mine=me&&DB.group_members.find(m=>m.group_id===a.p_group&&m.player_id===me.id);
      if(!mine||!['owner','admin'].includes(mine.role)) return res(null,{message:'Das dürfen nur Gründer und Stellvertreter',code:'42501'});
      const nz=v=>{v=String(v==null?'':v).trim();return v||null}, pn=nz(a.p_name), pc=nz(a.p_city);
      if((a.p_lat==null)!==(a.p_lon==null)) return res(null,{message:'Standort unvollständig'});
      const g=DB.groups.find(x=>x.id===a.p_group); window.__fake.groupPlace=a;
      g.loc=(pn||pc||a.p_lat!=null)?{name:pn,city:pc,lat:a.p_lat==null?null:Math.round(a.p_lat*1e3)/1e3,lon:a.p_lon==null?null:Math.round(a.p_lon*1e3)/1e3}:null;
      (DB.kicker_tables||[]).filter(t=>t.group_id===g.id).forEach(t=>{ if(g.loc&&!t.place_from_group&&!t.place) t.place_from_group=true; applyGroupPlace(t) });
      persist(); return res({tables:(DB.kicker_tables||[]).filter(t=>t.group_id===g.id&&t.place_from_group).length});
    },
    group_view: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      if(!me||!DB.group_members.some(m=>m.group_id===a.p_group&&m.player_id===me.id)) return res(null,{message:'Du bist in dieser Gruppe nicht Mitglied',code:'42501'});
      const g=DB.groups.find(x=>x.id===a.p_group), mine=DB.group_members.find(m=>m.group_id===g.id&&m.player_id===me.id);
      const rk=r=>r==='owner'?0:r==='admin'?1:2;
      return res({id:g.id,name:g.name,code:g.invite_code,role:mine.role,discoverable:!!g.discoverable,place:g.place||null,loc:g.loc||null,
        requests:(mine.role==='owner'||mine.role==='admin')?grReqOpen(g.id).length:null,
        members:DB.group_members.filter(m=>m.group_id===g.id).map(m=>{const p=DB.players.find(x=>x.id===m.player_id);return {id:p.id,nick:p.nickname,role:m.role,me:p.id===me.id}})
          .sort((x,y)=>rk(x.role)-rk(y.role)||x.nick.localeCompare(y.nick,'de')),
        guests:DB.players.filter(p=>p.group_id===g.id&&p.kind==='guest'&&!p.deleted_at).map(p=>({id:p.id,nick:p.nickname}))});
    },
    group_leaderboard: a => {
      const me=DB.players.find(p=>p.user_id===UID());
      if(!me||!DB.group_members.some(m=>m.group_id===a.p_group&&m.player_id===me.id)) return res(null,{message:'Du bist in dieser Gruppe nicht Mitglied',code:'42501'});
      if(!['single','double','team'].includes(a.p_kind)) return res(null,{message:'Unbekannte Wertung',code:'P0001'});
      if(a.p_kind==='team') return res([]);
      return res(DB.ratings.filter(r=>r.kind===a.p_kind&&r.games>=1&&DB.group_members.some(m=>m.group_id===a.p_group&&m.player_id===r.player_id))
        .map(r=>{const p=DB.players.find(x=>x.id===r.player_id);return {id:p.id,nick:p.nickname,rating:Math.round(r.rating),games:r.games,wins:r.wins,draws:r.draws||0,me:p.id===me.id}})
        .sort((x,y)=>y.rating-x.rating));
    },
    undo_goal: a => {
      const m=DB.matches.find(x=>x.id===a.p_match);
      const meP=DB.players.find(p=>p.user_id===UID());
      if(m && meP && m.host_id!==meP.id){
        const mine=DB.match_players.find(x=>x.match_id===m.id&&x.player_id===meP.id);
        if(!mine||!mine.device) return res(null,{message:'Nur der Host zählt die Tore',code:'42501'});
        if(m.state!=='running') return res(null,{message:'Korrigieren kann nach Spielende nur der Host',code:'42501'});
        const lg=DB.goals.filter(g=>g.match_id===m.id).sort((x,y)=>y.set_no-x.set_no||y.seq-x.seq)[0];
        if(!lg) return res(null,{message:'Es gibt kein Tor zum Zurücknehmen',code:'P0001'});
        if(!(lg.by_player===meP.id||(lg.scorer_id===meP.id&&!lg.own_goal)||(mine.device==='team'&&mine.team===lg.team)))
          return res(null,{message:'Das letzte Tor hat jemand anderes eingetragen',code:'42501'});
      }
      if(m && m.state!=='running'){
        if(!['finished','confirmed','disputed'].includes(m.state))
          return res(null,{message:'In diesem Zustand nicht möglich',code:'P0001'});
        if(!m.finished_at || Date.parse(m.finished_at) < Date.now()-7200000)
          return res(null,{message:'Die Korrekturzeit von 2 Stunden ist abgelaufen',code:'P0001'});
      }
      DB.match_sets=DB.match_sets.filter(s=>!(s.match_id===m.id&&s.winner_team==null&&s.score1===0&&s.score2===0&&s.set_no>1));
      const tgt=DB.match_sets.filter(s=>s.match_id===m.id&&(s.score1+s.score2)>0).sort((x,y)=>y.set_no-x.set_no)[0];
      if(!tgt) return res(null,{message:'Es gibt kein Tor zum Zurücknehmen',code:'P0001'});
      let team=null;
      { const gs=DB.goals.filter(g=>g.match_id===m.id&&g.set_no===tgt.set_no).sort((x,y)=>y.seq-x.seq);
        if(gs[0]){team=gs[0].team;DB.goals=DB.goals.filter(g=>g!==gs[0])} }
      if(team==null) team=tgt.score1>=tgt.score2?1:2;
      if(team===1)tgt.score1=Math.max(0,tgt.score1-1);else tgt.score2=Math.max(0,tgt.score2-1);
      tgt.winner_team=null;
      if(['finished','confirmed','disputed'].includes(m.state)){
        m.state='running'; m.finished_at=null; m.rev=(m.rev||1)+1;
      }
      persist(); return res(state(m.id));
    }
  };

  function endFits(st,k){ return k==='cancel'?['lobby','running'].includes(st):k==='delete'?['finished','confirmed','disputed'].includes(st):k==='reopen'?st==='confirmed':false }
  function reopenDo(m, by){
    DB.match_sets=DB.match_sets.filter(s=>!(s.match_id===m.id&&s.winner_team==null&&s.score1===0&&s.score2===0&&s.set_no>1));
    const last=DB.match_sets.filter(s=>s.match_id===m.id).sort((x,y)=>y.set_no-x.set_no)[0];
    if(last) last.winner_team=null;
    m.state='running'; m.finished_at=null; m.rated=false; m.rev=(m.rev||1)+1; m.host_id=by; m.end_req=null; m.end_req_by=null; m.end_req_at=null;
    DB.match_players.filter(x=>x.match_id===m.id).forEach(x=>{ x.is_host = x.player_id===by });
    recompute();
  }
  function approvers(mid, by){
    const m=DB.matches.find(x=>x.id===mid), mp=DB.match_players.filter(x=>x.match_id===mid);
    const t=(mp.find(x=>x.player_id===by)||{}).team;
    const other=mp.filter(x=>x.team!==t).filter(x=>{const p=DB.players.find(y=>y.id===x.player_id)||{};return p.kind==='account'&&!p.deleted_at}).map(x=>x.player_id);
    return other.length?other:(m.host_id!==by?[m.host_id]:[]);
  }
  function endExec(m,k){
    if(k==='cancel'){ const wasRun=m.state==='running'; m.state='cancelled'; m.join_code=null; m.end_req=null; m.end_req_by=null; m.end_req_at=null;
      // v3.60.1: Abbruch in der Lobby → neues offenes Spiel mit gleicher Aufstellung (wie lobby_after_cancel)
      const lob=m.lobby_id&&DB.lobbies.find(l=>l.id===m.lobby_id);
      if(wasRun&&lob&&lob.state==='open'&&!DB.matches.some(x=>x.lobby_id===lob.id&&['lobby','running'].includes(x.state))){
        const n=Object.assign({}, m, {id:uid(), state:'lobby', join_code:null, host_id:lob.host_id, created_at:new Date().toISOString(), finished_at:null, started_at:null, rev:1, rated:false, prev_match_id:m.id, played_ms:0, run_since:null});
        DB.matches.push(n);
        DB.match_players.filter(x=>x.match_id===m.id&&lobPresent(lob.id,x.player_id)).forEach(x=>DB.match_players.push(Object.assign({}, x, {match_id:n.id, is_host:x.player_id===n.host_id})));
      } }
    else if(k==='reopen'){ reopenDo(m, m.end_req_by) }
    else{ const id=m.id; const was=m.state;
      DB.matches=DB.matches.filter(x=>x.id!==id);
      for(const t of ['match_players','match_sets','goals','match_confirmations','rating_history']) DB[t]=DB[t].filter(x=>x.match_id!==id);
      if(was==='confirmed') recompute(); }
    persist();
  }
  const ME = () => { let e=null; try{ e=localStorage.getItem('__fakeemail') }catch(x){}
    return {id:UID(), email:e||UID().slice(0,4)+'@example.org'} };
  window.supabase = {createClient(){ return {
    realtime:{ setAuth:async()=>{} },
    channel(topic){ const c = {topic, h:null,
        on(type, f, cb){ c.h = cb; return c },
        subscribe(cb){ c.cb = cb; RTCH.push(c); setTimeout(()=>cb && cb(window.__fake.rt ? 'SUBSCRIBED' : 'CHANNEL_ERROR'), 20); return c } };
      return c },
    removeChannel(c){ const i = RTCH.indexOf(c); if(i >= 0) RTCH.splice(i, 1) },
    auth:{
      getSession:()=>Promise.resolve(res({session:{access_token:'fake|'+UID()+'|'+ME().email,user:ME()}})),
      onAuthStateChange(){}, signOut(){return Promise.resolve(res(null))},
      // Code-Anmeldung (code-login.test im Browser): Token = 'fake|<uid>|<email>'
      setSession(s){ const p=String(s&&s.access_token||'').split('|');
        if(p[0]!=='fake'||!p[1]) return Promise.resolve(res(null,{message:'Invalid session'}));
        try{localStorage.setItem('__fakeuid',p[1]);localStorage.setItem('__fakeemail',p[2]||'')}catch(e){}
        return Promise.resolve(res({session:{access_token:s.access_token,user:ME()},user:ME()})) },
      // Nach „E-Mail hinzufügen“ liefert der Server die neue Adresse beim nächsten Auffrischen
      refreshSession(){ if(window.__fake.linked){try{localStorage.setItem('__fakeemail',window.__fake.linked)}catch(e){} window.__fake.linked=null}
        return Promise.resolve(res({session:{user:ME()},user:ME()})) },
      signInWithOtp(a){ (window.__fake.otp=window.__fake.otp||[]).push(a); return Promise.resolve(a&&a.options&&a.options.shouldCreateUser===false&&a.email==='neu@beispiel.de'?res(null,{message:'Signups not allowed for otp',code:'otp_disabled'}):res({})) },
      verifyOtp({email}){ window.__fake.linked=email; return Promise.resolve(res({session:{access_token:'otp|'+email},user:{id:'otp-'+email,email}})) }
    },
    from:t=>new Q(t),
    rpc:(name,args)=>{ window.__fake.calls.push(name);
      if(window.__fake.offline) return Promise.resolve(res(null,{message:'Failed to fetch'}));
      return Promise.resolve(RPC[name]?RPC[name](args||{}):res(null,{message:'rpc '+name+' fehlt'})) }
  }}};
})();
// Nur für Tests: „Mehr“ in der Lobby (v3.60) offen halten, damit ältere Tests die Knöpfe direkt finden.
// Ein Test, der das Zuklappen prüft, setzt localStorage.__ktMoreClosed = '1'.
(function(){
  const open = () => { if(localStorage.getItem('__ktMoreClosed')) return; document.querySelectorAll('details.lpmore:not([open])').forEach(d=>d.open = true) };
  const start = () => { new MutationObserver(open).observe(document.documentElement, {childList:true, subtree:true}); open() };
  if(document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start);
})();
