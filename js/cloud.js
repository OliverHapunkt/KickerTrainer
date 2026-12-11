'use strict';
/* KickerTrainer · Konto und Cloud-Sync (optional) */
/* ---------- Konto & Cloud-Sync (optional) ---------- */
// Ohne Anmeldung passiert hier nichts: keine Netzwerkzugriffe, die Bibliothek wird nicht einmal geladen.
// Der Schlüssel ist öffentlich vorgesehen; der Schutz der Daten liegt in den Zugriffsregeln (RLS) der Datenbank.
const SB_URL='https://ihbyurdtfjwhpladpmwz.supabase.co',SB_KEY='sb_publishable_Rdw395pb94xPIKioLD8Z-A_ryjK8qTV';
// supabase-js 2.118.0 (MIT) liegt im Repo (js/vendor), kein Drittanbieter-Server mehr nötig
const SB_LIB='js/vendor/supabase.js';
const SB_AUTH='sb-ihbyurdtfjwhpladpmwz-auth-token',LS_SYNC='kt2_sync';
const SY0=()=>({uid:null,email:null,last:null,at:null,h:{},delS:[],delT:[]});
let SY=Object.assign(SY0(),load(LS_SYNC,{}));
function saveSY(){save(LS_SYNC,SY)}
var CL={sb:null,user:null,busy:false,again:false,timer:0,apply:false,err:'',step:'out',pend:'',cd:0,info:null};

/* Abbildung lokal <-> Datenbank (verlustfrei: unbekannte Felder wandern in "extra") */
const fnv=s=>{let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)}return(h>>>0).toString(36)};
const nz=v=>v===undefined?null:v;
const num=v=>typeof v==='number'&&isFinite(v)?Math.round(v):null;
const SH_K=['s','t','d','st','k','g','l','h','rt','late','sig','end','auto'],SE_K=['id','start','d','cfg','note','x'];
function extraOf(o,known){const x={};Object.keys(o).sort().forEach(k=>{if(!known.includes(k)&&o[k]!==undefined)x[k]=o[k]});return x}
const kS=x=>'s:'+x.id,kT=e=>'t:'+e.s+'|'+e.t+'|'+e.st;
const okS=x=>!!(x&&x.id),okT=e=>!!(e&&e.s&&isFinite(e.t)&&(e.st==='shot'||e.st==='pass'));
function sessRow(x){return{id:x.id,started_at:new Date(+x.start||0).toISOString(),discipline:nz(x.d),cfg:x.cfg||{},note:x.note||null,excluded:!!x.x,extra:extraOf(x,SE_K)}}
function shotRow(e){return{session_id:e.s,t:e.t,kind:e.st,discipline:nz(e.d),technique:nz(e.k),target:e.g==null?null:String(e.g),landed:num(e.l),hit:e.h==null?null:!!e.h,rt:num(e.rt),late:e.late==null?null:!!e.late,signal:!!e.sig,is_end:e.end!==false,auto:!!e.auto,extra:extraOf(e,SH_K)}}
function toSess(r){const x=Object.assign({},r.extra||{},{id:r.id,start:Date.parse(r.started_at),d:r.discipline,cfg:r.cfg||{}});if(r.note)x.note=r.note;if(r.excluded)x.x=true;return x}
function toShot(r){const e=Object.assign({},r.extra||{},{s:r.session_id,t:+r.t,d:r.discipline,st:r.kind,k:r.technique,g:r.target==null?null:(/^\d+$/.test(r.target)?+r.target:r.target),l:r.landed,h:r.hit,rt:r.rt,late:r.late,sig:!!r.signal,end:r.is_end!==false});if(r.auto)e.auto=true;return e}
const hashOf=row=>fnv(JSON.stringify(row));
function replaceIn(o,n){Object.keys(o).forEach(k=>delete o[k]);Object.assign(o,n)}

/* Bibliothek erst bei Bedarf laden (von der eigenen Adresse, mit ?v= für den Cache) */
function sbLib(){return new Promise((ok,no)=>{
  if(window.supabase&&window.supabase.createClient)return ok(window.supabase);
  const s=document.createElement('script');s.src=SB_LIB+'?v='+((window.KT_VER&&KT_VER.v)||'dev');
  s.onload=()=>window.supabase&&window.supabase.createClient?ok(window.supabase):no(new Error('Bibliothek ungültig'));
  s.onerror=()=>no(new Error('offline'));document.head.appendChild(s)})}
async function sbInit(){
  if(CL.sb)return CL.sb;
  const lib=await sbLib();
  const sb=lib.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT'&&CL.user)setTimeout(()=>{CL.user=null;CL.err='';CL.step='out';renderAcct()},0)});
  CL.sb=sb;return sb}

function errText(e,dflt){const m=String((e&&e.message)||e||'');
  if(/failed to fetch|network|load failed|offline|bibliothek/i.test(m))return'Offline – keine Verbindung';
  if(/rate limit|security purposes|too many/i.test(m))return'Zu viele Versuche – bitte kurz warten';
  if(/expired|invalid/i.test(m)&&dflt)return dflt;
  return(dflt?dflt+': ':'')+m.slice(0,100)}

/* Abgleich: erst holen, dann hochladen. Lokal geänderte Zeilen gewinnen, unveränderte werden aktualisiert. */
function mergeRows(arr,map,rows,conv,rowFn,keyFn,skip){
  let ch=0;
  for(const r of rows){
    const n=conv(r);if(skip(n))continue;
    const k=keyFn(n),nh=hashOf(rowFn(n)),cur=map.get(k);
    if(!cur){arr.push(n);map.set(k,n);SY.h[k]=nh;ch++;continue}
    const lh=hashOf(rowFn(cur));
    if(lh===nh){SY.h[k]=nh;continue}
    if(SY.h[k]!==undefined&&lh===SY.h[k]){replaceIn(cur,n);SY.h[k]=nh;ch++} // lokal unverändert: Konto gewinnt
    // sonst lokal geändert oder nie abgeglichen: lokal gewinnt und wird gleich hochgeladen
  }
  return ch}
async function pullAll(sb,table,order,since){
  const out=[];
  for(let from=0;;from+=1000){
    let q=sb.from(table).select('*');if(since)q=q.gte('updated_at',since);
    for(const o of order)q=q.order(o,{ascending:true});
    const{data,error}=await q.range(from,from+999);if(error)throw error;
    out.push(...data);if(data.length<1000)break}
  return out}
async function cloudPull(sb){
  if(!D.shots.length&&!D.sessions.length&&Object.keys(SY.h).length){SY.h={};SY.last=null} // lokale Daten weg (z. B. von iOS gelöscht): alles neu holen
  const p=Date.parse(SY.last||''),since=isNaN(p)?null:new Date(p-3e5).toISOString(); // 5 Minuten Überlappung gegen Zeitgleichheit
  const rs=await pullAll(sb,'sessions',['updated_at','id'],since);
  const rt=await pullAll(sb,'shots',['updated_at','session_id','t','kind'],since);
  const delT=new Set(SY.delT.map(a=>'t:'+a[0]+'|'+a[1]+'|'+a[2]));
  CL.apply=true;let ch=0;
  try{
    ch+=mergeRows(D.sessions,new Map(D.sessions.filter(okS).map(x=>[kS(x),x])),rs,toSess,sessRow,kS,x=>SY.delS.includes(x.id));
    ch+=mergeRows(D.shots,new Map(D.shots.filter(okT).map(e=>[kT(e),e])),rt,toShot,shotRow,kT,e=>SY.delS.includes(e.s)||delT.has(kT(e)));
    if(ch){D.shots.sort((a,b)=>a.t-b.t);D.sessions.sort((a,b)=>a.start-b.start);save(LS_DATA,D)}
  }finally{CL.apply=false}
  for(const r of rs.concat(rt))if(r.updated_at&&(!SY.last||r.updated_at>SY.last))SY.last=r.updated_at;
  saveSY();return{down:ch,rerender:ch>0}}
async function cloudPush(sb,uid){
  let up=0;
  for(const id of SY.delS.slice()){ // gemerkte Löschungen zuerst
    let r=await sb.from('shots').delete().eq('user_id',uid).eq('session_id',id);if(r.error)throw r.error;
    r=await sb.from('sessions').delete().eq('user_id',uid).eq('id',id);if(r.error)throw r.error;
    SY.delS=SY.delS.filter(x=>x!==id);saveSY()}
  for(const a of SY.delT.slice()){
    const r=await sb.from('shots').delete().eq('user_id',uid).eq('session_id',a[0]).eq('t',a[1]).eq('kind',a[2]);if(r.error)throw r.error;
    SY.delT=SY.delT.filter(x=>!(x[0]===a[0]&&x[1]===a[1]&&x[2]===a[2]));saveSY()}
  const send=async(table,conf,items)=>{
    for(let i=0;i<items.length;i+=500){
      const b=items.slice(i,i+500),{error}=await sb.from(table).upsert(b.map(x=>Object.assign({user_id:uid},x.row)),{onConflict:conf});
      if(error)throw error;
      b.forEach(x=>{SY.h[x.k]=x.h});saveSY();up+=b.length}};
  const ses=[],sh=[];
  for(const x of D.sessions){if(!okS(x))continue;const row=sessRow(x),h=hashOf(row),k=kS(x);if(SY.h[k]!==h)ses.push({row,h,k})}
  for(const e of D.shots){if(!okT(e))continue;const row=shotRow(e),h=hashOf(row),k=kT(e);if(SY.h[k]!==h)sh.push({row,h,k})}
  await send('sessions','user_id,id',ses);
  await send('shots','user_id,session_id,t,kind',sh);
  return{up}}
async function cloudSync(manual){
  if(!CL.user)return;
  if(CL.busy){CL.again=true;return}
  if(R&&R.active&&!manual){scheduleSync(60000);return} // nicht mitten im Training
  if(!navigator.onLine){CL.err='Offline – wird später abgeglichen';renderAcct();return}
  CL.busy=true;CL.err='';CL.info=null;renderAcct();
  try{
    const sb=await sbInit(),{data,error}=await sb.auth.getSession();
    if(error)throw error;
    if(!data.session){CL.user=null;CL.step='out';toast('Sitzung abgelaufen – bitte neu anmelden');return}
    const uid=data.session.user.id;
    if(SY.uid&&SY.uid!==uid)throw new Error('Gerätedaten gehören zu einem anderen Konto');
    const d=await cloudPull(sb),u=await cloudPush(sb,uid);
    SY.at=Date.now();saveSY();CL.info={up:u.up,down:d.down};
    if(d.rerender){renderHome();if(!$('#stats').classList.contains('hidden'))renderStats()}
  }catch(e){CL.err=errText(e)}
  finally{CL.busy=false;renderAcct();if(CL.again){CL.again=false;scheduleSync(2000)}}}
function scheduleSync(ms){clearTimeout(CL.timer);CL.timer=setTimeout(()=>cloudSync(false),ms)}
function cloudTouch(){if(!CL||CL.apply||!CL.user)return;scheduleSync(20000)} // von save() bei jeder Datenänderung aufgerufen
function cloudDelS(id){ // Session samt Einträgen gelöscht
  if(!SY.uid)return;
  Object.keys(SY.h).forEach(k=>{if(k==='s:'+id||k.startsWith('t:'+id+'|'))delete SY.h[k]});
  if(!SY.delS.includes(id))SY.delS.push(id);saveSY();cloudTouch()}
function cloudDelT(z){ // einzelner Eintrag gelöscht
  if(!SY.uid)return;
  delete SY.h[kT(z)];SY.delT.push([z.s,z.t,z.st]);saveSY();cloudTouch()}
async function cloudWipe(){ // alles im Konto löschen (bei "Alle Daten löschen")
  const sb=await sbInit(),{data,error}=await sb.auth.getSession();
  if(error||!data.session)throw error||new Error('Nicht angemeldet');
  const uid=data.session.user.id;
  for(const t of['shots','sessions']){const r=await sb.from(t).delete().eq('user_id',uid);if(r.error)throw r.error}
  const u=SY.uid,m=SY.email;SY=SY0();SY.uid=u;SY.email=m;saveSY()}

/* Konto mit Nickname + Code (ohne E-Mail) – Server: supabase/functions/code-login */
// Ein Code-Konto hat intern eine Platzhalter-Adresse, die nie angezeigt wird.
const CODE_DOM='@code.kickertrainer.invalid';
const isCodeUser=u=>!!(u&&typeof u.email==='string'&&u.email.toLowerCase().endsWith(CODE_DOM));
const fmtCode=c=>String(c).replace(/(.{3})(?=.)/g,'$1-');
const normNickC=v=>String(v||'').trim().replace(/\s+/g,' ');
const CODE_ERR={nick_taken:'Dieser Nickname ist schon vergeben',nick_len:'Nickname: 3 bis 20 Zeichen',login_failed:'Nickname oder Code stimmt nicht',
  email_taken:'Diese E-Mail gehört schon zu einem anderen Konto',has_email:'Dieses Konto hat schon eine E-Mail',auth:'Sitzung abgelaufen – bitte neu anmelden',
  no_player:'Leg zuerst unter „Spielen“ deinen Nickname an'};
const codeErr=(e,d)=>CODE_ERR[e&&e.code]||errText(e,d);
async function codeFn(body,token){
  let r;
  try{r=await fetch(SB_URL+'/functions/v1/code-login',{method:'POST',headers:{'Content-Type':'application/json',apikey:SB_KEY,Authorization:'Bearer '+(token||SB_KEY)},body:JSON.stringify(body)})}
  catch(e){throw new Error('offline')}
  let j={};try{j=await r.json()}catch(e){}
  if(!r.ok){const e=new Error(j.error||('HTTP '+r.status));e.code=String(j.error||'').split(':')[0];throw e}
  return j}
async function accessToken(){const sb=await sbInit(),{data}=await sb.auth.getSession();return data&&data.session?data.session.access_token:null}
// Code groß anzeigen. Schließen nur über „Weiter“ nach dem Haken „gesichert“.
async function showCode(code,o={}){
  const c=fmtCode(code);
  for(;;){
    const v=await dlg('<h3 class="dtitle">'+(o.first?'Dein Anmelde-Code':'Dein neuer Anmelde-Code')+'</h3>'
      +'<div class="codeshot">Jetzt einen Screenshot machen!</div>'
      +'<div class="codewarn"><b>Jetzt sichern!</b> Du siehst diesen Code nur jetzt. Ohne Code kommst du nicht mehr in dein Konto'+(o.first?', es gibt keine E-Mail zum Zurücksetzen':'')+'. Mach einen <b>Screenshot</b>, schreib ihn ab oder speichere ihn in Notizen oder Passwörtern.</div>'
      +'<div class="codebox"><div class="cbrow"><small>Nickname</small><b class="cbnick">'+esc(o.nick||'–')+'</b></div><div class="cbrow"><small>Code</small><span class="cbcode">'+c+'</span></div></div>'
      +'<div class="codeact"><button class="big" data-cc="copy">Kopieren</button>'+(navigator.share?'<button class="big" data-cc="share">Teilen / Speichern</button>':'')+'</div>'
      +'<label class="acchk"><input type="checkbox" class="codeok"> Screenshot gemacht bzw. Code gesichert.</label>',
      [{t:'Weiter',v:true,cls:'primary'}],
      x=>{const b=x.querySelector('.dbtns button');b.disabled=true;
        x.querySelector('.codeok').onchange=e=>{b.disabled=!e.target.checked};
        // Rückmeldung am Knopf selbst: eine Meldung am Bildschirmrand liegt hinter dem Dialog
        const flash=(btn,txt,bad)=>{const old=btn.dataset.t||(btn.dataset.t=btn.textContent);btn.textContent=txt;btn.classList.toggle('flashbad',!!bad);btn.classList.add('flash');
          clearTimeout(btn._t);btn._t=setTimeout(()=>{btn.textContent=old;btn.classList.remove('flash','flashbad')},2200)};
        x.querySelectorAll('[data-cc]').forEach(btn=>btn.onclick=async()=>{
          if(btn.dataset.cc==='copy'){try{await navigator.clipboard.writeText((o.nick?'Nickname: '+o.nick+'\n':'')+'Code: '+c);flash(btn,'Kopiert ✓')}catch(e){flash(btn,'Geht hier nicht – bitte abschreiben',true)}}
          else{try{await navigator.share({title:'KickerApp Anmelde-Code',text:'KickerApp · Nickname: '+(o.nick||'–')+' · Code: '+c});flash(btn,'Geteilt ✓')}catch(e){if(e&&e.name!=='AbortError')flash(btn,'Teilen nicht möglich',true)}}})});
    if(v===true)return}}
async function loginWith(sess,nick){
  const sb=await sbInit(),{data,error}=await sb.auth.setSession(sess);
  if(error)throw error;
  await adopt(data.user,nick)}

/* Oberfläche */
function renderAcct(){
  const li=!!CL.user,s=CL.step;
  $('#acOut').classList.toggle('hidden',li||s!=='out');
  $('#acMail').classList.toggle('hidden',li||s!=='mail');
  $('#acCode').classList.toggle('hidden',li||s!=='code');
  $('#acCNew').classList.toggle('hidden',li||s!=='cnew');
  $('#acCLogin').classList.toggle('hidden',li||s!=='clogin');
  $('#acIn').classList.toggle('hidden',!li);
  if(li){
    const cu=isCodeUser(CL.user);
    $('#acUser').textContent=cu?(SY.nick||'Code-Konto')+' (mit Code)':(CL.user.email||'–');
    $('#acLink').classList.toggle('hidden',!cu);
    $('#acInHint').textContent=cu
      ?'Code verloren? Solange du hier angemeldet bist, kannst du einen neuen erzeugen. Beim Konto löschen verschwinden alle Daten im Konto, die Daten auf diesem Gerät bleiben.'
      :'Mit einem Anmelde-Code kannst du dich auch ohne E-Mail mit Nickname + Code anmelden. Beim Konto löschen verschwinden E-Mail-Adresse und alle Daten im Konto, die Daten auf diesem Gerät bleiben.';
    const st=$('#acState');
    st.textContent=CL.busy?'Synchronisiere …':CL.err?CL.err:SY.at?'Zuletzt '+new Date(SY.at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'Noch nicht abgeglichen';
    st.style.color=CL.err&&!CL.busy?'var(--miss)':'';
    $('#acSync').disabled=CL.busy}
  if(typeof renderDataHint==='function')renderDataHint();
  // Die Spielen-Hälfte hängt am Konto: Beim Anmelden, Abmelden oder wenn die
  // Sitzung beim Start eintrifft, muss ihr Bildschirm neu aufgebaut werden.
  if(typeof renderPlayHome==='function'&&!$('#play').classList.contains('hidden'))renderPlayHome();
  if(typeof renderGroups==='function'&&!$('#groups').classList.contains('hidden'))renderGroups();
  if(typeof applySetView==='function')applySetView();
  $('#acResend').disabled=CL.cd>0;
  $('#acResend').textContent=CL.cd>0?'Neuen Code senden ('+CL.cd+')':'Neuen Code senden'}
function acStep(s){CL.step=s;renderAcct()}
function startCd(n){CL.cd=n;clearInterval(startCd.t);startCd.t=setInterval(()=>{CL.cd--;if(CL.cd<=0){CL.cd=0;clearInterval(startCd.t)}renderAcct()},1000)}
async function signOutLocal(){
  try{if(CL.sb)await CL.sb.auth.signOut({scope:'local'})}catch(e){}
  try{localStorage.removeItem(SB_AUTH)}catch(e){}
  clearTimeout(CL.timer);CL.user=null;CL.err='';CL.step='out';renderAcct()}
async function sendCode(again){
  const em=again?CL.pend:$('#acEmail').value.trim().toLowerCase();
  if(!/^\S+@\S+\.\S+$/.test(em)){toast('Bitte eine gültige E-Mail eintragen');return}
  const b=$(again?'#acResend':'#acSend');b.disabled=true;
  try{
    const sb=await sbInit(),{error}=await sb.auth.signInWithOtp({email:em,options:{shouldCreateUser:false}});
    if(error)throw error;
    CL.pend=em;$('#acCodeHint').textContent='Wir haben einen Code an '+em+' geschickt. Gib ihn hier ein.';
    startCd(60);acStep('code');$('#acToken').value='';setTimeout(()=>$('#acToken').focus(),50)
  }catch(e){toast(/signups? not allowed|user not found|otp_disabled/i.test((e&&(e.message||e.code))||'')?'Zu dieser Adresse gibt es kein Konto. Neue Konten gehen vorerst nur mit Code.':errText(e,'Code konnte nicht gesendet werden'))}
  finally{b.disabled=false;renderAcct()}}
/* Gerätedaten beim Anmelden (v3.73): zusammenführen, löschen oder wieder abmelden.
   „Löschen“ ist der Weg, sich mit einem ganz anderen Konto anzumelden (Testkonto, geliehenes Gerät): Das Gerät startet leer mit den Daten des neuen Kontos. */
async function adoptChoice(n,other){
  const mail=other&&SY.email?' ('+esc(SY.email)+')':'';
  return dlg('<h3 class="dtitle">'+(other?'Anderes Konto':'Daten übernehmen')+'</h3>'
    +'<p class="dmsg">'+(other?'Auf diesem Gerät liegen Daten eines anderen Kontos'+mail+(n?' ('+n+' Einträge)':'')+'.'
        :'Auf diesem Gerät liegen '+n+' Einträge, die noch zu keinem Konto gehören.')+' Was soll damit passieren?</p>'
    +'<p class="hint"><b>'+(other?'Zusammenführen':'Übernehmen')+'</b>: Die Gerätedaten kommen in dein Konto dazu.<br>'
    +'<b>Gerätedaten löschen</b>: Das Gerät startet leer, nur mit den Daten deines Kontos. So meldest du dich mit einem ganz anderen Konto an.</p>',
    [{t:other?'Zusammenführen':'Übernehmen',v:'merge',cls:'primary',primary:true},{t:'Gerätedaten löschen',v:'wipe',cls:'dangerbtn'},{t:'Wieder abmelden',v:null,cancel:true}]);
}
async function adopt(user,nick){ // nach erfolgreicher Anmeldung: Gerätedaten zuordnen
  const n=D.shots.length,other=!!(SY.uid&&SY.uid!==user.id);
  if(other&&!n)SY=SY0();   // nichts auf dem Gerät: nur die Verknüpfung zum alten Konto lösen
  else if(other||(!SY.uid&&n>0)){
    const how=await adoptChoice(n,other);
    if(how!=='merge'&&how!=='wipe'){await signOutLocal();return}
    if(how==='wipe'){
      const nOff=typeof offMine==='function'?offMine().length:0;
      if(!await ask('Die '+n+' Einträge auf diesem Gerät werden gelöscht'+(other?'. Was in '+(SY.email?SY.email:'dem anderen Konto')+' noch nicht abgeglichen war, geht verloren; was dort schon liegt, bleibt dort':'')+'. Du startest mit den Daten deines Kontos.'+(nOff?' Offline-Spiele, die noch warten, bleiben auf dem Gerät.':''),
        {title:'Gerätedaten löschen?',ok:'Löschen',cancel:'Zurück',danger:true})){await signOutLocal();return}
      D={v:2,sessions:[],shots:[]};
    }
    if(other||how==='wipe')SY=SY0();
    if(how==='wipe'){save(LS_DATA,D);if(typeof renderHome==='function')renderHome()}
  }
  SY.uid=user.id;SY.email=isCodeUser(user)?null:(user.email||null);if(nick)SY.nick=nick;saveSY();
  CL.user=user;CL.step='out';CL.err='';renderAcct();cloudSync(true);legalSync()}
$('#acStart').onclick=async()=>{if(!await legalGate())return;acStep('mail');setTimeout(()=>$('#acEmail').focus(),50)};
$('#acCancel1').onclick=()=>acStep('out');
$('#acCancel2').onclick=()=>acStep('out');
$('#acSend').onclick=()=>sendCode(false);
$('#acResend').onclick=()=>sendCode(true);
$('#acVerify').onclick=async()=>{
  const tok=$('#acToken').value.replace(/\s/g,'');
  if(!/^\d{6,10}$/.test(tok)){toast('Bitte den Code aus der E-Mail eintragen');return}
  const b=$('#acVerify');b.disabled=true;
  try{
    const sb=await sbInit(),{data,error}=await sb.auth.verifyOtp({email:CL.pend,token:tok,type:'email'});
    if(error)throw error;
    await adopt(data.user)
  }catch(e){toast(errText(e,'Code ungültig oder abgelaufen'))}
  finally{b.disabled=false}};
$('#acSync').onclick=async()=>{
  await cloudSync(true);
  if(!CL.err&&CL.info)toast(CL.info.up||CL.info.down?'Abgeglichen: '+CL.info.up+' hochgeladen, '+CL.info.down+' geholt':'Alles aktuell')};
$('#acOutBtn').onclick=async()=>{
  const nOff=typeof offMine==='function'?offMine().length:0;
  if(!await ask('Deine Daten bleiben im Konto und auf diesem Gerät erhalten.'+(nOff?' '+(nOff===1?'Ein Offline-Spiel wartet':nOff+' Offline-Spiele warten')+' noch aufs Hochladen. Es bleibt auf dem Gerät und wird hochgeladen, sobald du dich wieder anmeldest.':''),{title:'Abmelden?',ok:'Abmelden'}))return;
  if(navigator.onLine&&!CL.busy)await cloudSync(true); // letzter Abgleich vor dem Abmelden
  await signOutLocal();toast('Abgemeldet')};
$('#acDelete').onclick=async()=>{
  if(!await ask((isCodeUser(CL.user)?'Dein Konto':'Deine E-Mail-Adresse')+' und ALLE Daten im Konto werden unwiderruflich gelöscht. Die Daten auf diesem Gerät bleiben erhalten.',{title:'Konto löschen?',ok:'Konto löschen',danger:true}))return;
  if(!await ask('Das kann nicht rückgängig gemacht werden.',{title:'Wirklich sicher?',ok:'Endgültig löschen',danger:true}))return;
  const b=$('#acDelete');b.disabled=true;
  try{
    const sb=await sbInit(),{error}=await sb.rpc('delete_my_account');
    if(error)throw error;
    SY=SY0();saveSY();await signOutLocal();toast('Konto gelöscht')
  }catch(e){toast(errText(e,'Löschen fehlgeschlagen'))}
  finally{b.disabled=false}};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&CL.user&&CL.sb&&Date.now()-(SY.at||0)>6e4)scheduleSync(1500)});
window.addEventListener('online',()=>{if(!CL.user)return;if(CL.sb)scheduleSync(2000);else cloudBoot()});
$('#acCodeNew').onclick=async()=>{if(!await legalGate())return;acStep('cnew');setTimeout(()=>$('#acCNick').focus(),50)};
$('#acCodeLogin').onclick=async()=>{if(!await legalGate())return;acStep('clogin');setTimeout(()=>$('#acLNick').focus(),50)};
$('#acCancel3').onclick=()=>acStep('out');
$('#acCancel4').onclick=()=>acStep('out');
/* Konto mit Nickname anlegen bzw. mit Nickname + Code anmelden. Ergebnis true/false; Fehler als Hinweis.
   Genutzt im Profil und direkt auf der Spiel-Seite (v3.53). Alter: bestätigt im Zustimmungsfenster davor. */
async function acSignupNick(raw){
  const nick=normNickC(raw);
  if(nick.length<3||nick.length>20){toast('Nickname: 3 bis 20 Zeichen');return false}
  try{
    const j=await codeFn({action:'signup',nick});
    await showCode(j.code,{nick,first:true});
    await loginWith(j.session,nick);return true
  }catch(e){toast(codeErr(e,'Konto konnte nicht angelegt werden'));return false}}
async function acLoginNick(raw,code){
  const nick=normNickC(raw);code=String(code||'');
  if(nick.length<3||code.replace(/[^A-Za-z0-9]/g,'').length!==12){toast('Bitte Nickname und den 12-stelligen Code eintragen');return false}
  try{
    const j=await codeFn({action:'login',nick,code});
    await loginWith(j.session,nick);return true
  }catch(e){toast(codeErr(e,'Anmeldung fehlgeschlagen'));return false}}
$('#acCCreate').onclick=async()=>{
  const b=$('#acCCreate');b.disabled=true;
  try{if(await acSignupNick($('#acCNick').value)){$('#acCNick').value='';acReturn()}}
  finally{b.disabled=false}};
$('#acLGo').onclick=async()=>{
  const b=$('#acLGo');b.disabled=true;
  try{if(await acLoginNick($('#acLNick').value,$('#acLCode').value)){$('#acLCode').value='';acReturn()}}
  finally{b.disabled=false}};
/* Wer über „Konto nötig – Zur Anmeldung“ kam, landet nach dem Anmelden wieder dort (v3.47) */
let AC_BACK=null;
function acReturn(){const b=AC_BACK;AC_BACK=null;if(b&&CL.user)setTimeout(()=>go(b),300)}
$('#acRegen').onclick=async()=>{
  if(!await ask('Du bekommst einen neuen Code. Der bisherige Code funktioniert danach nicht mehr.',{title:'Neuen Code erzeugen?',ok:'Neuen Code erzeugen'}))return;
  const b=$('#acRegen');b.disabled=true;
  try{
    const j=await codeFn({action:'regen'},await accessToken());
    const nick=(typeof PL!=='undefined'&&PL&&PL.me&&PL.me.nickname)||SY.nick||'';
    await showCode(j.code,{nick})
  }catch(e){toast(codeErr(e,'Neuer Code fehlgeschlagen'))}
  finally{b.disabled=false}};
$('#acLink').onclick=async()=>{
  const em=((await askText('E-Mail hinzufügen',{hint:'Wir schicken dir einen Code an diese Adresse. Danach meldest du dich wahlweise mit E-Mail oder weiter mit Nickname + Code an.',placeholder:'name@beispiel.de',ok:'Code senden'}))||'').trim().toLowerCase();
  if(!em)return;
  if(!/^\S+@\S+\.\S+$/.test(em)){toast('Bitte eine gültige E-Mail eintragen');return}
  try{
    // Eigener Hilfs-Client ohne Speicher: Die laufende Anmeldung bleibt unberührt.
    const lib=await sbLib(),tmp=lib.createClient(SB_URL,SB_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'kt-link-tmp'}});
    let r=await tmp.auth.signInWithOtp({email:em,options:{shouldCreateUser:true}});
    if(r.error)throw r.error;
    const tok=((await askText('Code aus der E-Mail',{hint:'Wir haben einen Code an '+em+' geschickt.',ok:'Bestätigen',max:10}))||'').replace(/\s/g,'');
    if(!tok)return;
    r=await tmp.auth.verifyOtp({email:em,token:tok,type:'email'});
    if(r.error)throw r.error;
    await codeFn({action:'link',email_token:r.data.session.access_token},await accessToken());
    const sb=await sbInit(),{data}=await sb.auth.refreshSession();
    if(data&&data.user){CL.user=data.user;SY.email=data.user.email||null;saveSY()}
    renderAcct();toast('E-Mail hinzugefügt')
  }catch(e){toast(codeErr(e,'E-Mail konnte nicht hinzugefügt werden'))}};
$('#btnPwa').onclick=()=>pwaHint(true);
{const as=$('#appShare'); if(as){ as.outerHTML=appShareCard().replace('<div class="card"','<div id="appShare" class="card"'); $('#btnShareApp').onclick=shareApp }}
$('#btnIntro').onclick=()=>onboarding(true);
/* Zustimmung beim Konto nachweisen: einmal je Textversion, bei Netzfehler später wieder */
async function legalSync(){
  if(!CL.user||!legalLocal()||SY.legal===LEGAL_VER||legalSync.busy)return;
  legalSync.busy=true;
  try{const sb=await sbInit(),{error}=await sb.rpc('accept_legal',{p_version:LEGAL_VER});if(!error){SY.legal=LEGAL_VER;saveSY()}}
  catch(e){}finally{legalSync.busy=false}}
/* Schon angemeldet, aber noch nicht (oder nicht mit der aktuellen Fassung) zugestimmt: Zustimmen oder abmelden.
   Wartet, bis kein anderer Dialog offen ist (Einführung, Installationshinweis). */
async function legalBoot(n){
  if(!CL.user)return;
  if(legalLocal()){legalSync();return}
  if(typeof dlgOpen!=='undefined'&&dlgOpen&&(n||0)<20){setTimeout(()=>legalBoot((n||0)+1),1500);return}
  if(!await legalGate(true)){await signOutLocal();toast('Abgemeldet – du kannst weiter ohne Konto üben')}}
async function cloudBoot(){
  let raw=null;try{raw=localStorage.getItem(SB_AUTH)}catch(e){}
  if(!raw){renderAcct();return} // nie angemeldet: nichts laden, nichts senden
  try{const u=JSON.parse(raw).user;if(u&&u.id)CL.user={id:u.id,email:u.email}}catch(e){}
  renderAcct();
  try{
    const sb=await sbInit(),{data}=await sb.auth.getSession();
    CL.user=data.session?data.session.user:null;
    if(!CL.user)toast('Sitzung abgelaufen – bitte neu anmelden');
    CL.err=''
  }catch(e){CL.err='Offline – wird später abgeglichen'}
  renderAcct();if(CL.user&&!CL.err){scheduleSync(1500);legalBoot()}}
