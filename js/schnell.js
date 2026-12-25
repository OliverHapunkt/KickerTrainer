'use strict';
/* KickerApp · Schnell zählen (v3.87)
 *
 * Namen eintippen, los: Ein Handy zählt, die anderen brauchen nichts – kein Konto, keine Lobby, kein Netz.
 * Das Spiel läuft auf dem Gerät (dieselbe Technik wie Offline-Spiele, OFF in play.js), mit m.quick = true.
 * - Mit Konto: Nach dem letzten Tor werden die Namen zu Gästen und das Spiel wird hochgeladen (qkResolve + offUpload).
 * - Ohne Konto (m.uid = null): Es bleibt auf dem Gerät. Nach dem Spiel bietet die App ein Konto an; übernommen
 *   wird nur auf Knopfdruck (qkClaim) – auf einem geteilten Handy sollen fremde Spiele nicht still im Konto landen. */
const QK_DEF={mode:'single',gps:5,names:['','','','']};
function qkS(){const q=S.qk=Object.assign(clone(QK_DEF),S.qk||{});if(!Array.isArray(q.names)||q.names.length!==4)q.names=['','','',''];return q}
function qkMe(){return pLoggedIn()&&PL.me?PL.me:null}
// Plätze: 0 = ich, 1 = Partner, 2/3 = Gegner. Leere Felder bekommen einen Platzhalter.
function qkSlots(mode){return mode==='double'?[0,1,2,3]:[0,2]}
function qkDefault(i,mode){return i===0?'Ich':i===1?'Partner':mode==='double'?'Gegner '+(i-1):'Gegner'}
function qkButton(){
  return'<button type="button" class="big primary qkbtn" id="pQuick">Spiel zählen<small>Namen eintippen, dieses Handy zählt</small></button>'}

async function qkOpen(){
  const q=qkS(),me=qkMe();let box=null;
  const read=()=>{if(box)box.querySelectorAll('[data-qn]').forEach(i=>{q.names[+i.dataset.qn]=i.value.trim()})};
  const draw=()=>{
    const f=i=>i===0&&me?'<div class="qkme"><b>'+esc(me.nickname)+'</b><small>du</small></div>'
      :'<input type="text" class="dinput" data-qn="'+i+'" maxlength="20" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="'+qkDefault(i,q.mode)+'" placeholder="'+(i===0?'Dein Name':qkDefault(i,q.mode))+'" value="'+esc(q.names[i])+'">';
    const el=box.querySelector('#qkBody');
    el.innerHTML='<div class="chips sc" id="qkMode"></div>'
      +'<div class="qkteams"><div class="qkt a">'+f(0)+(q.mode==='double'?f(1):'')+'</div><p class="qkvs">gegen</p><div class="qkt b">'+f(2)+(q.mode==='double'?f(3):'')+'</div></div>'
      +'<label class="qkl">Gewonnen hat, wer zuerst so viele Tore hat</label><div id="qkGps"></div>'
      +'<p class="hint" id="qkRule"></p>';
    chips(el.querySelector('#qkMode'),[{v:'single',t:'1 gegen 1'},{v:'double',t:'2 gegen 2'}],v=>q.mode===v,v=>{read();q.mode=v},()=>{saveS();draw()});
    const rule=()=>{el.querySelector('#qkRule').textContent='Mit 2 Toren Vorsprung, höchstens bis '+(q.gps+3)+'.'};rule();
    slider(el.querySelector('#qkGps'),{min:3,max:15,step:1,value:q.gps,fmt:n=>String(n),onInput:v=>{q.gps=v;rule()},after:()=>saveS()});
  };
  const v=await dlg('<h3 class="dtitle">Wer spielt?</h3><div id="qkBody"></div>',
    [{t:'Los',v:()=>{read();return'go'},cls:'primary',primary:true},{t:'Abbrechen',v:null,cancel:true}],o=>{box=o;draw()});
  if(v!=='go')return;
  saveS();
  const err=qkCheck();if(err){toast(err);return qkOpen()}
  qkStart();
}
function qkNames(){const q=qkS(),me=qkMe();return qkSlots(q.mode).map(i=>({i,name:i===0&&me?me.nickname:(q.names[i]||qkDefault(i,q.mode))}))}
function qkCheck(){
  const n=qkNames().map(x=>x.name);
  if(n.some(x=>x.length<2))return'Namen brauchen mindestens 2 Zeichen';
  if(new Set(n.map(x=>x.toLowerCase())).size<n.length)return'Zwei Spieler haben denselben Namen';
  return''}
function qkStart(){
  const q=qkS(),two=q.mode==='double',id=offNewId();
  const m={id,quick:true,uid:qkMe()?offUid():null,mode:q.mode,detail:'full',gps:q.gps,stw:1,cat:'casual',
    rules:{win_by:2,scope:'decider',cap:q.gps+3,draw_at:null},group:null,tbl:tblCur().t,tn:tblCur().t==='other'?tblCur().n:'',started:Date.now(),goals:[],err:'',
    players:qkNames().map(({i,name})=>({player_id:'loc'+i,team:i<2?1:2,position:two?(i%2===0?'off':'def'):null,is_host:i===0,nickname:name,kind:i===0&&qkMe()?'account':null}))};
  OFF.push(m);saveOFF();offOpen(m);
}
const qkDone=m=>offState(m).match_done;
/* Namen → Gäste des Kontos. Vorhandene Gäste mit gleichem Namen werden wiederverwendet. */
async function qkResolve(m){
  if(!m.quick||m.res)return;
  await pLoadGuests();
  const {sb}=await pSb(),map={};
  for(const p of m.players){
    if(p.is_host){map[p.player_id]=PL.me.id;continue}
    let g=PL.guests.find(x=>x.nickname.toLowerCase()===p.nickname.toLowerCase());
    if(!g){const r=await sb.from('players').insert({owner_id:PL.me.id,nickname:p.nickname,kind:'guest'}).select('id,nickname').single();
      if(r.error)throw r.error;g=r.data;PL.guests.push(g)}
    map[p.player_id]=g.id;
  }
  savePL();
  // dieselben Objekte ändern: P.players (offenes Ergebnis) zeigt auf sie
  m.players.forEach(p=>{p.player_id=map[p.player_id];if(p.is_host){p.kind='account';p.nickname=PL.me.nickname}else p.kind='guest'});
  m.goals.forEach(g=>{if(g.scorer)g.scorer=map[g.scorer]||null});
  m.res=true;saveOFF();
}
/* Spiele ohne Konto (uid = null) */
function qkLocal(){return OFF.filter(m=>m.quick&&!m.uid)}
async function qkClaim(){
  if(!qkMe())return;
  qkLocal().filter(qkDone).forEach(m=>{m.uid=offUid()});saveOFF();
  await offUpload();
}
/* Konto nach dem Spiel: anlegen, dann die Spiele dieses Geräts übernehmen */
async function qkAccount(){
  if(!await legalGate())return;
  const nick=await askText('Wie sollen dich die anderen sehen?',{max:20,ok:'Konto anlegen',placeholder:'Dein Nickname',value:(qkS().names[0]||''),
    hint:'3 bis 20 Zeichen. Nimm nicht deinen vollen echten Namen. Gleich bekommst du einen Code, mit dem du dich später wieder anmeldest.'});
  if(nick===null)return;
  if(!await acSignupNick(nick))return;
  $('#msummary').classList.add('hidden');wake(false);P=null;
  try{await pLoadMe();pMeLoaded=true;await qkClaim()}catch(e){toast(errText(e,'Spiele noch nicht übernommen'))}
  go('play');
}
/* Karte auf der Spiel-Seite: ohne Konto die eigene Liste, mit Konto das Angebot zum Übernehmen */
function qkCard(){
  const list=qkLocal();if(!list.length)return'';
  const me=qkMe(),fin=list.filter(qkDone).length;
  return'<div class="card"><div class="qhead"><h2>'+(me?'Ohne Konto gezählt':'Deine Spiele')+'</h2><button type="button" class="link" id="qkClear">Löschen</button></div>'
    +'<p class="lead">Nur auf diesem Gerät gespeichert.</p>'
    +list.slice().reverse().slice(0,10).map(offRow).join('')
    +(me&&fin?'<button type="button" class="big" id="qkTake">In meine Bilanz übernehmen</button>':'')+'</div>'}
function qkWire(el){
  const c=el.querySelector('#qkClear');if(c)c.onclick=async()=>{
    if(!await ask('Alle ohne Konto gezählten Spiele werden von diesem Gerät gelöscht.',{title:'Spiele löschen?',ok:'Löschen',danger:true}))return;
    OFF=OFF.filter(m=>!(m.quick&&!m.uid));saveOFF();offRenderCard()};
  const t=el.querySelector('#qkTake');if(t)t.onclick=()=>{t.disabled=true;qkClaim()};
}
