'use strict';
/* ---------- Ergebnis eintragen (v3.49) ----------
   Ein Spiel ohne Zähler und ohne Uhr: Satzstände direkt eintragen, auch nachträglich (z. B. Turnier).
   Zwei Wege, ein Formular:
   - ergSolo(): ohne Lobby, Ich + eigene Gäste. Mit Gästen ist das Spiel immer „locker“ (Server erzwingt es).
   - ergLive(): für das laufende, noch leere Lobby-Spiel (Host). Spieler und Regeln stehen fest; mit Konten kann es
     Wertung sein, dann zählt es sofort, die Gegenseite kann anfechten.
   Der Server (record_result / enter_result) spielt die Stände Tor für Tor durch record_goal: Regeln, Elo, Bestätigung gelten wie bisher. */
const ERG_MAX = 30;
const ergFmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ergToday = () => ergFmt(new Date());
const ergMin = () => ergFmt(new Date(Date.now() - 360 * 864e5));
/* Heute → Server nimmt „jetzt“; früherer Tag → 12 Uhr dieses Tages */
function ergAt(day){ return !day || day === ergToday() ? null : new Date(day + 'T12:00:00').toISOString() }

/* Ist ein (Teil-)Stand erlaubt? Ein Satz endet genau mit dem Tor, das ihn entscheidet:
   steht der Stand schon vor dem letzten Tor des Siegers als beendet fest, ist er unmöglich (z. B. 5:7 bei Satz bis 5 ohne Vorsprungsregel). */
function ergSetOk(st, w1, w2, a, b){
  // erreichbar = es gibt eine Torfolge, bei der der Satz erst mit dem letzten Tor endet
  const open = (x, y) => rlSetEnd(st.rules, st.gps, st.stw, w1, w2, x, y) === null;
  const R = [];
  for(let x = 0; x <= a; x++){ R[x] = [];
    for(let y = 0; y <= b; y++)
      R[x][y] = x === 0 && y === 0 ? true : ((x > 0 && R[x-1][y] && open(x-1, y)) || (y > 0 && R[x][y-1] && open(x, y-1)));
  }
  return !!R[a][b];
}
/* Größter erlaubter Wert für ein Feld (Gegenseite bleibt wie sie ist) */
function ergMaxFor(st, i, side){
  let w1 = 0, w2 = 0;
  for(let k = 0; k < i; k++){
    const e = rlSetEnd(st.rules, st.gps, st.stw, w1, w2, st.sets[k][0], st.sets[k][1]);
    if(e === 1) w1++; else if(e === 2) w2++;
  }
  const o = st.sets[i][1 - side]; let v = 0;
  while(v < ERG_MAX){
    const a = side === 0 ? v + 1 : o, b = side === 0 ? o : v + 1;
    if(!ergSetOk(st, w1, w2, a, b)) break; v++;
  }
  return v;
}

/* Satzliste aufräumen: nur bis zum ersten offenen Satz, nach Spielende nichts mehr, nach einem fertigen Satz eine neue Zeile */
function ergNorm(st){
  let w1 = 0, w2 = 0, over = false, lastEnded = false; const out = [];
  st.bad = -1;
  for(let i = 0; i < st.sets.length; i++){
    const a = st.sets[i][0], b = st.sets[i][1]; out.push([a, b]);
    if(!ergSetOk(st, w1, w2, a, b)){ st.bad = i; break }
    const e = rlSetEnd(st.rules, st.gps, st.stw, w1, w2, a, b);
    lastEnded = e !== null;
    if(e === null) break;
    if(e === 1) w1++; else if(e === 2) w2++;
    if(e === 0 || w1 >= st.stw || w2 >= st.stw){ over = true; break }
  }
  if(!out.length) out.push([0, 0]);
  else if(st.bad < 0 && !over && lastEnded) out.push([0, 0]);
  if(st.bad >= 0){ over = false }
  st.sets = out; st.w1 = w1; st.w2 = w2; st.over = over;
  st.draw = over && out.some((s, i)=>i === out.length - 1 && s[0] === s[1]);
}

function ergHtml(st){
  const nm = t => st['t' + t].map(p=>p ? gName(p.nickname, p.kind) : '…').join(' &amp; ');
  const row = (s, i) => {
    const stp = (side, v) => '<div class="ergstep"><button type="button" class="ergb" data-set="' + i + '" data-side="' + side + '" data-d="-1" aria-label="weniger">−</button>'
      + '<input type="number" inputmode="numeric" min="0" max="' + ERG_MAX + '" value="' + v + '" data-set="' + i + '" data-side="' + side + '" aria-label="Tore">'
      + '<button type="button" class="ergb" data-set="' + i + '" data-side="' + side + '" data-d="1" aria-label="mehr"' + (v >= ergMaxFor(st, i, side) ? ' disabled' : '') + '>+</button></div>';
    return '<div class="ergset">' + (st.stw > 1 || st.sets.length > 1 ? '<small>Satz ' + (i + 1) + '</small>' : '') + '<div class="ergpair">' + stp(0, s[0]) + '<b>:</b>' + stp(1, s[1]) + '</div></div>';
  };
  const slot = (t, k) => {
    const p = st['t' + t][k];
    return '<button type="button" class="ergslot' + (p ? '' : ' empty') + '" data-pick="' + t + ':' + k + '"' + (st.fixed || (t === 1 && k === 0) ? ' disabled' : '') + '>'
      + (p ? gName(p.nickname, p.kind) : 'Spieler wählen') + (st.fixed || (t === 1 && k === 0) ? '' : '<i>›</i>') + '</button>';
  };
  let res;
  if(st.bad >= 0){
    res = '<p class="ergres bad">Satz ' + (st.bad + 1) + ': Dieser Stand ist nach den Regeln nicht möglich. ' + esc(rlShort(st.gps, st.stw, st.rules)) + '</p>';
  } else if(st.over){
    const w = st.draw ? 'Unentschieden' : (st.w1 > st.w2 ? nm(1) + ' gewinnt' : nm(2) + ' gewinnt');
    res = '<p class="ergres ok">' + (st.stw > 1 ? 'Endstand ' + st.w1 + ' : ' + st.w2 + ' Sätze · ' : '') + w + '</p>';
  } else {
    res = '<p class="ergres">Satz ' + st.sets.length + ' ist noch nicht entschieden. ' + esc(rlShort(st.gps, st.stw, st.rules)) + '</p>';
  }
  const guests = [].concat(st.t1, st.t2).some(p=>p && p.kind === 'guest');
  return (st.fixed
      ? '<div class="ergteams"><b>' + nm(1) + '</b><span>gegen</span><b>' + nm(2) + '</b></div>'
      : '<div class="sub"><label>Spielart</label><button type="button" class="ergrow" id="ergRules">' + esc((st.mode === 'single' ? 'Einzel' : 'Doppel') + ' · ' + rlShort(st.gps, st.stw, st.rules) + ' · ' + (st.cat === 'ranked' && !guests ? 'Wertung' : 'locker')) + '<i>›</i></button></div>'
        + '<div class="sub"><label>Team 1</label><div class="ergslots">' + slot(1, 0) + (st.mode === 'double' ? slot(1, 1) : '') + '</div></div>'
        + '<div class="sub"><label>Team 2</label><div class="ergslots">' + slot(2, 0) + (st.mode === 'double' ? slot(2, 1) : '') + '</div></div>'
        + '<p class="hint ergh">Gegner ohne App legst du als Gast an. Spiele mit Gästen zählen nicht für die Wertung. Für Wertungsspiele startest du eine Lobby und tippst dort auf „Endergebnis eintragen“.</p>')
    + '<div class="sub"><label>Ergebnis</label>' + (st.fixed ? '<p class="hint" style="margin:0 0 6px">' + esc(rlShort(st.gps, st.stw, st.rules)) + '</p>' : '') + st.sets.map(row).join('') + res + '</div>'
    + '<div class="sub"><label>Gespielt am</label><input type="date" class="dinput" id="ergDate" min="' + ergMin() + '" max="' + ergToday() + '" value="' + esc(st.date) + '"></div>'
    + '<div class="sub"><label>Turnier / Anlass (optional)</label><input type="text" class="dinput" id="ergEvent" maxlength="40" placeholder="z. B. Betriebssport-Cup" value="' + esc(st.event) + '"></div>'
    + (st.fixed && st.mixed ? '<p class="hint ergh">Mit Gästen im Spiel zählt es nicht für die Wertung.</p>' : '');
}

/* st: {mode,gps,stw,rules,cat,t1:[p…],t2:[p…],fixed,date,event,sets}. Ergibt {sets,at,event} oder null. */
function ergForm(st){
  return new Promise(res=>{
    const o = document.createElement('div'); o.className = 'overlay dlg ergov'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    o.innerHTML = '<div class="sheet dsheet ergsheet"><h3 class="dtitle">Ergebnis eintragen</h3><div id="ergBody"></div>'
      + '<div class="dbtns"><button class="big primary" id="ergOk">Speichern</button><button class="big" id="ergNo">Abbrechen</button></div></div>';
    document.body.appendChild(o);
    const body = o.querySelector('#ergBody'), ok = o.querySelector('#ergOk');
    const full = () => st.t1.concat(st.t2).every(Boolean);
    const draw = () => {
      ergNorm(st); body.innerHTML = ergHtml(st);
      ok.disabled = !(st.over && st.bad < 0 && full());
    };
    const soft = () => {   // Plus-Tasten und Speichern nachziehen, ohne den Fokus zu verlieren
      o.querySelectorAll('.ergb[data-d="1"]').forEach(b=>{ if(!st.sets[+b.dataset.set]) return; b.disabled = st.sets[+b.dataset.set][+b.dataset.side] >= ergMaxFor(st, +b.dataset.set, +b.dataset.side) });
      ok.disabled = !(st.over && st.bad < 0 && full());
    };
    const done = v => { o.remove(); res(v) };
    const sync = () => {   // Datum und Bezeichnung sofort merken (kein Neuzeichnen beim Tippen)
      const d = o.querySelector('#ergDate'), e = o.querySelector('#ergEvent');
      if(d && d.value) st.date = d.value; if(e) st.event = e.value;
    };
    o.addEventListener('click', async ev=>{
      const b = ev.target.closest('button'); if(!b) { if(ev.target === o) done(null); return }
      sync();
      if(b.id === 'ergNo') return done(null);
      if(b.id === 'ergOk'){
        if(b.disabled) return;
        return done({sets:st.sets.filter((s, i)=>i < st.sets.length - (st.over ? 0 : 1)), at:ergAt(st.date), event:(st.event || '').trim() || null});
      }
      if(b.dataset.d){
        const i = +b.dataset.set, k = +b.dataset.side;
        st.sets[i][k] = Math.max(0, Math.min(ergMaxFor(st, i, k), st.sets[i][k] + (+b.dataset.d)));
        return draw();
      }
      if(b.id === 'ergRules'){
        const ch = await rlEditDialog({mode:st.mode, detail:'simple', gps:st.gps, stw:st.stw, cat:st.cat, rules:st.rules, state:'lobby', noDetail:true});
        if(!ch) return;
        st.mode = ch.p_mode; st.cat = ch.p_category; st.gps = ch.p_gps; st.stw = ch.p_stw;
        st.rules = {win_by:ch.p_win_by, scope:ch.p_scope, cap:ch.p_cap, draw_at:ch.p_draw_at};
        const need = st.mode === 'single' ? 1 : 2;
        st.t1.length = need; st.t2.length = need; for(let i = 0; i < need; i++){ if(st.t1[i] === undefined) st.t1[i] = null; if(st.t2[i] === undefined) st.t2[i] = null }
        st.sets = [[0, 0]];
        return draw();
      }
      if(b.dataset.pick){
        const [t, k] = b.dataset.pick.split(':').map(Number);
        const used = st.t1.concat(st.t2).filter(Boolean).map(p=>p.id);
        const g = await ergPick(used);
        if(g){ st['t' + t][k] = g; draw() }
      }
    });
    o.addEventListener('input', ev=>{   // Zahl getippt: nur neu zeichnen, wenn sich Satzzahl oder Ende ändert (sonst springt der Cursor)
      const i = ev.target;
      if(!(i.matches && i.matches('input[data-set]'))) return;
      const n = Math.max(0, Math.min(ERG_MAX, parseInt(i.value, 10) || 0));
      st.sets[+i.dataset.set][+i.dataset.side] = Math.min(n, ergMaxFor(st, +i.dataset.set, +i.dataset.side));
      if(+i.value !== st.sets[+i.dataset.set][+i.dataset.side] && i.value !== '') i.value = st.sets[+i.dataset.set][+i.dataset.side];
      const len = st.sets.length, ov = st.over, bd = st.bad; ergNorm(st);
      if(st.sets.length !== len || st.over !== ov || st.bad !== bd) draw(); else soft();
    });
    o.addEventListener('change', ev=>{
      const i = ev.target;
      if(i.matches && i.matches('input[data-set]')){
        const n = Math.max(0, Math.min(ERG_MAX, parseInt(i.value, 10) || 0));
        const mx = Math.min(n, ergMaxFor(st, +i.dataset.set, +i.dataset.side)); st.sets[+i.dataset.set][+i.dataset.side] = mx; i.value = mx; sync(); ergNorm(st); if(o.querySelectorAll('.ergset').length !== st.sets.length) draw(); else soft();   // kein Neuzeichnen: sonst verliert das nächste Feld den Fokus
      } else sync();
    });
    draw();
  });
}

/* Gast wählen oder neu anlegen (Spieler dieses Formulars ausgenommen) */
async function ergPick(used){
  const list = PL.guests.filter(g=>!used.includes(g.id));
  if(!list.length) return await pAddGuest();
  let chosen = null;
  const v = await dlg('<h3 class="dtitle">Spieler wählen</h3><div class="picklist">'
    + list.map(p=>'<button class="pickrow" data-pid="' + p.id + '">' + esc(p.nickname) + '<small>Gast</small></button>').join('') + '</div>',
    [{t:'Neuer Gast', v:'new', cls:'primary'}, {t:'Abbrechen', v:null, cancel:true}],
    o => o.addEventListener('click', ev=>{
      const b = ev.target.closest('[data-pid]'); if(!b) return;
      chosen = b.dataset.pid; o.querySelector('.dbtns [data-i="1"]').click();
    }));
  if(chosen) return PL.guests.find(g=>g.id === chosen);
  if(v === 'new') return await pAddGuest();
  return null;
}

/* ---------- ohne Lobby ---------- */
async function ergSolo(){
  if(!PL.me){ toast('Zum Eintragen brauchst du ein Konto'); return }
  const c = PL.cfg, mode = c.mode === 'double' ? 'double' : 'single', need = mode === 'single' ? 1 : 2;
  const mk = n => Array.from({length:n}, () => null);
  const st = {mode, gps:c.gps, stw:c.stw, rules:rlFromCfg(c), cat:'casual', fixed:false,
    t1:[PL.me].concat(mk(need - 1)), t2:mk(need), date:ergToday(), event:'', sets:[[0, 0]]};
  for(;;){
    const r = await ergForm(st); if(!r) return;
    const players = st.t1.map(p=>({player_id:p.id, team:1})).concat(st.t2.map(p=>({player_id:p.id, team:2})));
    const ru = st.rules;
    try{
      const {sb} = await pSb();
      const {error} = await sb.rpc('record_result', {
        p_id:crypto.randomUUID(), p_mode:st.mode, p_goals_per_set:st.gps, p_sets_to_win:st.stw, p_players:players,
        p_category:st.cat, p_rules:{win_by:ru.win_by, scope:ru.scope, cap:ru.cap, draw_at:ru.draw_at},
        p_sets:r.sets, p_event:r.event, p_at:r.at});
      if(error) throw error;
    }catch(e){ toast(errText(e, 'Nicht gespeichert')); continue }
    toast('Gespeichert');
    if(typeof renderPlayHome === 'function') renderPlayHome();
    const again = await ask('Das Ergebnis ist gespeichert und steht in deiner Bilanz.', {title:'Noch eins?', ok:'Noch eins eintragen', cancel:'Fertig'});
    if(!again) return;
    st.sets = [[0, 0]];   // gleiche Spieler, Regeln, Datum und Turnier
  }
}

/* ---------- laufendes, noch leeres Spiel (Lobby) ---------- */
async function ergLive(){
  if(!P || P.off || !PL.me || P.host !== PL.me.id) return;
  const team = t => P.players.filter(p=>p.team === t).map(p=>({id:p.player_id, nickname:p.nickname, kind:p.kind}));
  const st = {mode:P.mode, gps:P.gps, stw:P.stw, rules:P.rules, cat:P.cat, fixed:true, t1:team(1), t2:team(2),
    date:ergToday(), event:'', sets:[[0, 0]]};
  st.mixed = st.t1.concat(st.t2).some(p=>p.kind === 'guest');
  const r = await ergForm(st); if(!r) return;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('enter_result', {p_match:P.id, p_sets:r.sets, p_event:r.event, p_at:r.at});
    if(error) throw error;
  }catch(e){ toast(errText(e, 'Nicht gespeichert')); return }
  toast('Gespeichert');
  await pOpen(P.id);
}
