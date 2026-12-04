'use strict';
/* KickerTrainer · Testseite, Export und Import */
/* ---------- Test ---------- */
const testSR={active:false,i:0,seq:[['Ja','yes'],['Drei',3],['Miss',0],['Links','ml'],['Rechts','mr'],['Fünf',5],['Bereit','ready'],['Nein',0]],
  heard(v,w){const exp=this.seq[this.i][1],ok=v===exp;
    $('#sVerdict').textContent=ok?'✓ erkannt':'✗ „'+w+'“';$('#sVerdict').style.color=ok?'var(--hit)':'var(--miss)';
    if(ok){beep(1200,.07,.2);setTimeout(()=>{this.i=(this.i+1)%this.seq.length;$('#sSay').textContent='Sag: „'+this.seq[this.i][0]+'“';$('#sVerdict').textContent=''},900)}}};
function renderTest(){
  $('#srSupport').textContent=SR?'Dieser Browser unterstützt Spracherkennung (bei Safari teils über Apple-Server, Internet nötig).':'Dieser Browser unterstützt keine Spracherkennung – Eingabe nur per Tippen.';
  $('#btnSR').disabled=!SR;$('#btnSR').textContent=testSR.active?'Test stoppen':'Test starten';
  $('#btnMicTest').textContent=(mic.on||mot.on)?'Sensoren aus':'Mikrofon + Erschütterung an';
  const b=micBlocker();if(b&&!mic.on){$('#micVerdict').textContent=b;$('#micVerdict').style.color='var(--miss)'}
  calRender();
}
$('#btnTestBack').onclick=()=>{cal.cancel();testSR.active=false;rec.onText=null;recStop();show('settings')};
function renderDataHint(){const a=typeof bkAge==='function'?bkAge():null;$('#dataHint').textContent=(a==null?'Noch keine Sicherung als Datei. ':a===0?'Zuletzt heute gesichert. ':'Zuletzt vor '+a+(a===1?' Tag':' Tagen')+' gesichert. ')+(CL&&CL.user?'Deine Daten werden mit deinem Konto abgeglichen. Die Sicherung als Datei ist zusätzlich möglich.':'Daten liegen nur auf diesem Gerät. iPad ↔ iPhone: exportieren (z. B. AirDrop) und drüben importieren – Duplikate werden erkannt.')+' Tipp: App „Zum Home-Bildschirm“ hinzufügen, sonst kann Safari Daten nach 7 Tagen ohne Besuch löschen.'}
$('#tsNum').onclick=()=>{ensureAudio();speak('Drei','de-DE',true)};
$('#tsWall').onclick=()=>{ensureAudio();speak('wall','en-US',true)};
$('#btnSR').onclick=()=>{
  if(testSR.active){testSR.active=false;rec.onText=null;recStop();$('#sSay').textContent='–';$('#sHeard').textContent='';renderTest();return}
  testSR.active=true;testSR.i=0;$('#sSay').textContent='Sag: „Ja“';$('#sVerdict').textContent='';
  rec.onText=t=>{$('#sHeard').textContent='gehört: '+t};recStart();renderTest();
};
$('#btnMicTest').onclick=async()=>{cal.cancel();if(mic.on||mot.on)detStop();else{const s=S.det;if(!S.mic)S.det='either';await Promise.all([micStart(),motStart()]);S.det=s}renderTest()};

/* ---------- Export / Import ---------- */
/* Sicherung: Trainingsdaten (shots/sessions oben, wie bisher – ältere Versionen lesen das weiter) plus noch nicht
   hochgeladene Offline-Spiele. Merkt sich den Zeitpunkt für die Wochen-Erinnerung (bkDue). */
function bkMark(){S.lastExp=Date.now();saveS();renderDataHint();bkHint()}
$('#btnExport').onclick=async()=>{
  const o=Object.assign({},D,{kickerapp:{v:2,at:new Date().toISOString(),ver:KT_VER.v}},typeof OFF!=='undefined'&&OFF.length?{offm:OFF}:{});
  const name='kickerapp-sicherung-'+new Date().toISOString().slice(0,10)+'.json',blob=new Blob([JSON.stringify(o)],{type:'application/json'});
  try{const f=new File([blob],name,{type:'application/json'});
    if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:'KickerApp Sicherung'});bkMark();return}}catch(e){if(e&&e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  bkMark();
};
/* Erinnerung: ohne Konto liegen die Trainingsdaten nur auf diesem Gerät. Fällig, wenn es Daten gibt und die letzte
   Sicherung älter als 7 Tage ist (bzw. nie gemacht und die ersten Daten älter als 7 Tage). „Später“ schiebt um 7 Tage. */
const BK_DAYS=7;
function bkDue(){
  if(CL&&CL.user)return false;
  try{if(localStorage.getItem('sb-ihbyurdtfjwhpladpmwz-auth-token'))return false}catch(e){}   // angemeldet, Sitzung lädt noch
  if(!D.shots.length)return false;
  const ref=Math.max(S.lastExp||0,S.bkSnooze||0,S.lastExp?0:D.shots[0].t||0);
  return Date.now()-ref>BK_DAYS*864e5;
}
function bkAge(){return S.lastExp?Math.floor((Date.now()-S.lastExp)/864e5):null}
function bkHint(){
  let el=$('#bkHint');const due=bkDue();
  if(!due){if(el)el.remove();return}
  if(!el){el=document.createElement('div');el.id='bkHint';el.className='card bkcard';const h=$('#home .ptitle');if(!h)return;h.after(el)}
  const a=bkAge();
  el.innerHTML='<b>Sicherung fällig</b><p>'+(a==null?'Deine Trainingsdaten sind noch nie gesichert worden.':'Letzte Sicherung vor '+a+' Tagen.')
    +' Ohne Konto liegen sie nur auf diesem Gerät.</p><div class="two eq"><button class="big primary" id="bkNow">Jetzt sichern</button><button class="big" id="bkLater">Später</button></div>';
  $('#bkNow').onclick=()=>$('#btnExport').click();
  $('#bkLater').onclick=()=>{S.bkSnooze=Date.now();saveS();bkHint()};
}
$('#btnCSV').onclick=async()=>{
  const ex=exSet(),q=v=>v==null?'':String(v).includes(';')?'"'+String(v).replace(/"/g,'""')+'"':String(v);
  const rows=[['Datum','Uhrzeit','Session','Disziplin','Phase','Technik','Ziel','Gelandet','Erfolg','Richtung','Reaktion_ms','Signal','Korrigiert','Auto','Ausgeschlossen','Notiz']];
  for(const z of D.shots){const d=new Date(z.t),m=sessMeta(z.s)||{};
    rows.push([d.toLocaleDateString('de-DE'),d.toLocaleTimeString('de-DE'),z.s,discName(z.d),z.st==='pass'?'Pass':'Schuss',z.k,tl(z.g,z.st),z.l==null?'':z.l===0?'daneben':z.l,z.h?1:0,{l:'links',r:'rechts'}[missSide(z)]||'',z.rt,z.sig?1:0,z.fix?1:0,z.auto?1:0,ex.has(z.s)?1:0,m.note||''])}
  const csv='\ufeff'+rows.map(r=>r.map(q).join(';')).join('\r\n'),name='kickertrainer-'+new Date().toISOString().slice(0,10)+'.csv',blob=new Blob([csv],{type:'text/csv'});
  try{const f=new File([blob],name,{type:'text/csv'});if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:'KickerApp Tabelle'});return}}catch(e){if(e&&e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
$('#btnImport').onclick=()=>$('#fileImport').click();
$('#fileImport').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const o=JSON.parse(await f.text());if(!o||!Array.isArray(o.shots))throw 0;
    o.shots.forEach(s=>{if(!s.d){s.d='s3';s.st='shot';s.sig=s.m==='late';s.end=true}});
    const key=s=>s.s+'|'+s.t+'|'+s.st,have=new Set(D.shots.map(key));let add=0;
    for(const s of o.shots)if(!have.has(key(s))){D.shots.push(s);add++}
    D.shots.sort((a,b)=>a.t-b.t);
    const hs=new Set(D.sessions.map(x=>x.id));for(const x of(o.sessions||[]))if(!hs.has(x.id))D.sessions.push(x);
    D.sessions.sort((a,b)=>a.start-b.start);
    let om=0;if(Array.isArray(o.offm)&&typeof OFF!=='undefined'){const ho=new Set(OFF.map(m=>m.id));for(const m of o.offm)if(m&&m.id&&!ho.has(m.id)){OFF.push(m);om++}if(om)saveOFF()}
    save(LS_DATA,D);toast(add+' Einträge importiert'+(om?' · '+om+(om===1?' Offline-Spiel':' Offline-Spiele'):''));renderHome();
  }catch(err){toast('Datei ungültig')}
  e.target.value='';
};
$('#btnReset').onclick=async()=>{
  if(!await ask('Alle Sessions und Einträge auf diesem Gerät werden gelöscht.',{title:'Alle Trainingsdaten löschen?',ok:'Löschen',danger:true}))return;
  if(!await ask('Das kann nicht rückgängig gemacht werden. Tipp: vorher „Sichern (JSON)“.',{title:'Wirklich sicher?',ok:'Endgültig löschen',danger:true}))return;
  if(CL.user){
    if(!await ask('Du bist angemeldet: Die Daten werden auch aus deinem Konto gelöscht. Andere Geräte behalten ihre lokale Kopie.',{title:'Auch im Konto löschen',ok:'Fortfahren',danger:true}))return;
    try{await cloudWipe()}catch(e){toast(errText(e,'Löschen im Konto fehlgeschlagen, nichts gelöscht'));return}
  }else if(SY.uid){const u=SY.uid,m=SY.email;SY=SY0();SY.uid=u;SY.email=m;saveSY()}
  D={v:2,sessions:[],shots:[]};save(LS_DATA,D);renderHome();toast('Gelöscht');
};
