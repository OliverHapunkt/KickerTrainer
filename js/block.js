'use strict';
/* KickerApp · 10-Bälle-Training (v3.87)
 *
 * Warum: Nach jedem Schuss die Hand vom Griff nehmen und tippen hat Neue nach etwa 3 Schüssen aufhören lassen.
 * Hier spielst du einen ganzen Block und tippst danach einmal ein, wie viele drin waren.
 *
 * Gespeichert wird trotzdem je Ball ein Eintrag wie überall (Quote je Ziel, XP, Abgleich laufen unverändert mit).
 * Bekannt ist aber nur „7 von 10“, nicht die Reihenfolge: Jeder Eintrag trägt deshalb blk = Nummer des Blocks,
 * und Serien, Verlauf in der Session und Ermüdungskurve lassen solche Einträge aus. */
const BLK_N=10,BLK_ALL=5;
function blkCfg(d,targets,per){
  const pass=DISC[d].kind==='pass';
  return Object.assign(clone(DEFCFG),{d,tech:'Frei',tech2:'Frei',wt:['Frei'],wt2:['Frei'],tS:pass?[1,2,3,4,5]:targets,tP:pass?targets:['wall','lane'],
    order:'series',ser:per,timing:'free',ready:'off',scoring:'simple',pr:0,amt:'count',count:per*targets.length,blk:per});
}
const blkTargets=c=>DISC[c.d].kind==='pass'?c.tP:c.tS;
const blkBall=()=>DISC[R.cfg.d].kind==='pass'?'Pässe':'Bälle';
const blkName=t=>typeof t==='number'?'Ziel '+t:tl(t,'pass');

/* ---------- Startseite: drei fertige Übungen ---------- */
function blkLast(test){ // letztes Ergebnis dieser Übung, z. B. „zuletzt 7 von 10“
  for(let i=D.sessions.length-1;i>=0;i--){const x=D.sessions[i];if(!x.cfg||!x.cfg.blk||x.x||!test(x.cfg))continue;
    const a=D.shots.filter(s=>s.s===x.id);if(a.length)return'zuletzt '+a.filter(s=>s.h).length+' von '+a.length}
  return''}
function blkGoal(seg,tap){ // Tor mit fünf Zielen, eins hervorgehoben
  return'<div class="bkgoal'+(tap?' tap':'')+'">'+[1,2,3,4,5].map(n=>(tap?'<button type="button" data-bseg="'+n+'" aria-pressed="'+(n===seg)+'" aria-label="Ziel '+n+'"':'<span')
    +' class="'+(n===seg?'on':'')+'" style="--sc:'+SEGC[n]+'">'+n+(tap?'</button>':'</span>')).join('')+'</div>'}
function renderEasy(){
  const s=S.blkSeg>=1&&S.blkSeg<=5?S.blkSeg:3,l1=blkLast(c=>c.d==='s3'&&c.tS.length===1&&c.tS[0]===s),l2=blkLast(c=>c.d==='s3'&&c.tS.length===5),l3=blkLast(c=>c.d==='p53');
  const row=(k,ic,t,sub,l)=>'<button type="button" class="card bkrow" data-bk="'+k+'"><span class="bkic">'+icon(ic)+'</span><span><b>'+t+'</b><small>'+sub+(l?' · '+l:'')+'</small></span><i aria-hidden="true">›</i></button>';
  $('#easyHome').innerHTML='<div class="card bkmain"><h2>10 Bälle auf ein Ziel</h2>'
    +'<p class="lead">Spiel 10 Bälle. Danach tippst du ein, wie viele drin waren.</p>'+blkGoal(s,true)
    +'<p class="hint bklast">Ziel '+s+(l1?' · '+l1:s===1?' · links':s===5?' · rechts':s===3?' · Mitte':'')+'</p>'
    +'<button type="button" class="big primary" data-bk="one">Start</button></div>'
    +row('all','target','Alle 5 Ziele','je '+BLK_ALL+' Bälle',l2)
    +row('pass','repeat','Pässe 5er auf 3er','je '+BLK_N+' an der Bande und durch die Lücke',l3)
    +'<button type="button" class="link lvlpro" id="lvlPro">Mehr Übungen und Einstellungen (Profi) ›</button>';
}
$('#easyHome').addEventListener('click',e=>{
  const g=e.target.closest('[data-bseg]');if(g){S.blkSeg=+g.dataset.bseg;saveS();renderEasy();return}
  if(e.target.closest('#lvlPro')){S.lvl='pro';saveS();renderHome();window.scrollTo(0,0);return}
  const b=e.target.closest('[data-bk]');if(!b)return;
  const k=b.dataset.bk;
  blkRun(k==='all'?blkCfg('s3',[1,2,3,4,5],BLK_ALL):k==='pass'?blkCfg('p53',['wall','lane'],BLK_N):blkCfg('s3',[S.blkSeg>=1&&S.blkSeg<=5?S.blkSeg:3],BLK_N));
});

/* ---------- Übung ---------- */
function blkRun(cfg){
  ensureAudio();beep(660,.08,.2);
  $('#summary').classList.add('hidden');
  cfg=Object.assign({},cfg,{tbl:tblCur().t,tn:tblCur().t==='other'?tblCur().n:''});
  R={id:Date.now().toString(36),cfg:clone(cfg),D:DISC[cfg.d],plan:null,entries:[],reps:0,stage:DISC[cfg.d].kind,timers:[],active:true,phase:'blk',t0:Date.now(),
     lp0:null,gam0:gamSnapshot(),blk:{list:blkTargets(cfg).slice(),i:0,ask:false,t:Date.now(),last:''}};
  D.sessions.push({id:R.id,start:Date.now(),d:cfg.d,cfg:clone(cfg)});save(LS_DATA,D);
  show('block');wake(true);renderBlock();blkSay();
}
function blkSay(){const t=R.blk.list[R.blk.i];if(typeof t==='number')speak(NUM[t]);else speak(t,'en-US')}
function renderBlock(){
  const b=R.blk,n=R.cfg.blk,t=b.list[b.i],many=b.list.length>1;
  const head='<div class="bkhead"><button type="button" class="bkend" data-b="end">Beenden</button><b>'+(many?(b.i+1)+' von '+b.list.length:'')+'</b>'
    +'<button type="button" class="bkend" data-b="undo"'+(b.i?'':' style="visibility:hidden"')+'>Zurück</button></div>'
    +'<p class="bklastres">'+(b.last||'&nbsp;')+'</p>';
  $('#block').innerHTML=head+(b.ask
    ?'<div class="bkbody"><h1>Wie viele waren drin?</h1><p class="lead">'+blkName(t)+' · '+n+' '+blkBall()+'</p></div>'
      +'<div class="bkpad">'+Array.from({length:n+1},(_,i)=>'<button type="button" data-hits="'+i+'">'+i+'</button>').join('')+'</div>'
      +'<button type="button" class="big" data-b="back">Noch nicht fertig</button>'
    :'<div class="bkbody"><p class="lead">'+n+' '+blkBall()+' auf</p><h1 class="bktgt">'+blkName(t)+'</h1>'
      +(typeof t==='number'?blkGoal(t,false):'<p class="lead">'+(t==='wall'?'an der Bande entlang':'durch die Lücke')+'</p>')
      +'<p class="hint">Das Handy kannst du weglegen. Zähl mit, wie viele '+(typeof t==='number'?'ins Ziel gehen':'ankommen')+'.</p></div>'
      +'<button type="button" class="big primary bkdone" data-b="ask">Fertig – Treffer eintragen</button>');
}
function blkEnter(h){
  const b=R.blk,n=R.cfg.blk,t=b.list[b.i],k=R.D.kind,now=Date.now();
  // Zeiten gleichmäßig über den Block verteilt: eindeutig (Schlüssel in der Datenbank) und die Trainingsdauer stimmt
  const last=R.entries.length?R.entries[R.entries.length-1].t:0,t0=Math.max(b.t,last),step=Math.max(1,Math.floor((now-t0)/n));
  for(let i=0;i<n;i++){
    const e={s:R.id,t:t0+(i+1)*step,d:R.cfg.d,st:k,k:'Frei',g:t,l:null,h:i<h,rt:null,late:null,sig:false,end:true,blk:b.i+1};
    R.entries.push(e);D.shots.push(e)}
  R.reps+=n;save(LS_DATA,D);beep(h/n>=.5?1200:700,.08,.2);
  b.last=blkName(t)+': '+h+' von '+n;b.i++;b.ask=false;b.t=Date.now();
  if(b.i>=b.list.length)return finish();
  renderBlock();blkSay();
}
function blkUndo(){ // letzter Block noch einmal eintippen
  const b=R.blk;if(!b.i)return;
  const gone=new Set(R.entries.filter(e=>e.blk===b.i));
  b.t=Math.min(...[...gone].map(e=>e.t))-1;
  R.entries=R.entries.filter(e=>!gone.has(e));D.shots=D.shots.filter(e=>!gone.has(e));R.reps-=R.cfg.blk;save(LS_DATA,D);
  b.i--;b.ask=true;b.last='';renderBlock();
}
$('#block').addEventListener('click',async e=>{
  if(!R||!R.active||!R.blk)return;
  const h=e.target.closest('[data-hits]');if(h)return blkEnter(+h.dataset.hits);
  const b=e.target.closest('[data-b]');if(!b)return;
  const k=b.dataset.b;
  if(k==='ask'){R.blk.ask=true;renderBlock()}
  else if(k==='back'){R.blk.ask=false;renderBlock()}
  else if(k==='undo')blkUndo();
  else if(k==='end'){
    if(R.blk.ask||Date.now()-R.blk.t>20000){if(!await ask('Der angefangene Block zählt dann nicht.'+(R.blk.i?' Was du schon eingetragen hast, bleibt.':''),{title:'Übung beenden?',ok:'Beenden',cancel:'Weiter üben'}))return}
    if(R&&R.blk){finish();if(!R)renderHome()}}
});
