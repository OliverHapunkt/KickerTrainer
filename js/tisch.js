/* ---------- Tisch (v3.30) ----------
   Auf welchem Tisch trainiert oder gespielt wird. Die Liste folgt der ITSF: fünf offizielle Marken
   (Leonhart, Bonzini, Garlando, Roberto Sport, Tornado) und einige anerkannte; dazu „Anderer“ mit
   optionalem Namen. Schlüssel stehen so auch in der Datenbank (matches.tbl). Beim Training geht der
   Tisch in die Konfiguration der Einheit (cfg.tbl/cfg.tn) und wird mit ihr synchronisiert. */
const TBL_OFFICIAL=[['leonhart','Leonhart Tournament'],['bonzini','Bonzini B90'],['garlando','Garlando'],['roberto','Roberto Sport'],['tornado','Tornado']];
const TBL_RECOGNIZED=[['fireball','Fireball'],['warrior','Warrior'],['rosengart','Rosengart'],['ullrich','Ullrich Sport']];
const TBL_ALL=TBL_OFFICIAL.concat(TBL_RECOGNIZED,[['other','Anderer']]);
const TBL_DEF={t:'leonhart',n:''};
function tblLabel(t,n){
  if(!t) return 'Ohne Angabe';
  if(t==='other') return n?String(n):'Anderer Tisch';
  const x=TBL_ALL.find(a=>a[0]===t); return x?x[1]:'Ohne Angabe';
}
function tblCur(){ const c=S.tbl; return c&&TBL_ALL.some(a=>a[0]===c.t)?c:TBL_DEF }
function tblDef(){ const c=S.tblDef; return c&&TBL_ALL.some(a=>a[0]===c.t)?c:TBL_DEF }
function tblRemember(n){
  n=String(n||'').trim(); if(!n) return;
  S.tblNames=[n].concat((S.tblNames||[]).filter(x=>x!==n)).slice(0,5);
}
/* Auswahl-Dialog. Gibt {t,n} zurück oder null bei Abbrechen. */
async function tblPick(cur){
  cur=cur||tblCur(); const def=tblDef();
  const row=(a,group)=>'<button class="pickrow" data-t="'+a[0]+'">'+esc(a[1])
    +'<small>'+[a[0]===cur.t?'✓':'',a[0]===def.t&&a[0]!=='other'?'Standard':''].filter(Boolean).join(' · ')+'</small></button>';
  const html='<h3 class="dtitle">Tischmodell wählen</h3><p class="dmsg" style="margin-bottom:4px">Offizielle ITSF-Tische</p>'
    +'<div class="picklist tblpick" style="max-height:56vh">'
    +TBL_OFFICIAL.map(a=>row(a)).join('')
    +'<p class="dmsg" style="margin:8px 0 0">Anerkannt</p>'+TBL_RECOGNIZED.map(a=>row(a)).join('')
    +'<p class="dmsg" style="margin:8px 0 0">Sonstige</p>'+row(['other','Anderer'])+'</div>';
  let chosen=null;
  await dlg(html,[{t:'Abbrechen',v:null,cancel:true}],o=>o.addEventListener('click',e=>{
    const b=e.target.closest('[data-t]'); if(!b) return; chosen=b.dataset.t; o.querySelector('.dbtns [data-i="0"]').click();
  }));
  if(!chosen) return null;
  if(chosen!=='other') return {t:chosen,n:''};
  return tblPickName(cur.t==='other'?cur.n:'');
}
/* „Anderer“: Name wählen oder neu eingeben (optional). Gibt {t:'other',n} oder null zurück. */
async function tblPickName(curName){
  const rec=(S.tblNames||[]);
  let chosen=null;
  const rows=rec.map((n,i)=>'<button class="pickrow" data-n="'+i+'">'+esc(n)+'<small>'+(n===curName?'✓':'zuletzt')+'</small></button>').join('');
  const v=await dlg('<h3 class="dtitle">Anderes Tischmodell</h3><p class="dmsg">Hersteller oder Bezeichnung, z. B. „Lehmacher“. Optional, hilft bei der Auswertung.</p>'
    +(rows?'<div class="picklist">'+rows+'</div>':'')
    +'<input type="text" class="dinput" maxlength="40" placeholder="Neuer Name" value="">',
    [{t:'Übernehmen',v:x=>x.querySelector('.dinput').value,cls:'primary',primary:true},{t:'Abbrechen',v:null,cancel:true}],
    o=>o.addEventListener('click',e=>{ const b=e.target.closest('[data-n]'); if(!b) return;
      chosen=rec[+b.dataset.n]; o.querySelector('.dbtns [data-i="0"]').click() }));
  if(v===null) return null;
  const n=(chosen!==null?chosen:String(v)).trim().slice(0,40);
  tblRemember(n);
  return {t:'other',n};
}
/* Aktuellen Tisch ändern (Training und Spiele teilen sich ihn) */
async function tblChange(){
  const r=await tblPick(); if(!r) return false;
  S.tbl=r; saveS(); tblRefresh(); return true;
}
async function tblChangeDef(){
  const r=await tblPick(tblDef()); if(!r) return false;
  S.tblDef=r; S.tbl=r; saveS(); tblRefresh(); return true;
}
/* Anzeigen: Trainingsseite, Einstellungen, Neues Spiel */
function tblRefresh(){
  const a=$('#cTbl'); if(a) a.innerHTML='Tischmodell: <b>'+esc(tblLabel(tblCur().t,tblCur().n))+'</b> <span aria-hidden="true">›</span>';
  const d=$('#oTblDef'); if(d) d.innerHTML=esc(tblLabel(tblDef().t,tblDef().n))+' <span aria-hidden="true">›</span>';
  if(typeof curScreen==='function'&&curScreen()==='play'&&typeof renderPlayHome==='function') renderPlayHome();
}
function tblInit(){
  const a=$('#cTbl'); if(a) a.onclick=tblChange;
  const d=$('#oTblDef'); if(d) d.onclick=tblChangeDef;
  tblRefresh();
}
/* Für die Statistik: Tisch einer Einheit (Schlüssel oder 'none') */
let TBL_MEMO={n:-1,m:null};
function tblOfSession(id){
  if(TBL_MEMO.n!==D.sessions.length||!TBL_MEMO.m){ TBL_MEMO={n:D.sessions.length,m:new Map(D.sessions.map(x=>[x.id,(x.cfg&&x.cfg.tbl)||'none']))} }
  return TBL_MEMO.m.get(id)||'none';
}
