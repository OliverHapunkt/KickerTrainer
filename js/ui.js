'use strict';
/* KickerTrainer · Oberflächen-Bausteine: Icons, Dialoge, Einführung */

/* ---------- Icons (Linien-Stil wie die Tab-Leiste, 24×24, currentColor) ---------- */
const ICP={
  flame:'<path d="M12 22c3.9 0 7-2.9 7-6.8 0-3.2-2.1-5.3-3.6-7.2-.5 1.8-1.4 3-2.6 3.6.3-3.4-1.2-6.4-4-8.6-.2 3.4-1.8 5.4-3.3 7.3C4.4 12 5 13.7 5 15.2 5 19.1 8.1 22 12 22z"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" class="f"/>',
  chain:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  clock:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  repeat:'<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  rocket:'<path d="M5 19l3-1 8-8a6 6 0 0 0 3-6 6 6 0 0 0-6 3l-8 8-1 3z"/><path d="M14 10l-2-2M8 16l-2-2M15 14v4l-3 3-1-4M10 9H6l-3 3 4 1"/>',
  wrench:'<path d="M14.7 6.3a4 4 0 0 0 5 5l-9.4 9.4a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3 18 3a5 5 0 0 0-3.3 3.3z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  up:'<path d="M12 19V5M5 12l7-7 7 7"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pin:'<path d="M12 17v5M8 3h8l-1 6 3 3H6l3-3z"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
  play:'<path d="M8 5v14l11-7z" class="f"/>',
  chevron:'<path d="M9 6l6 6-6 6"/>',
  share:'<path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  // Tab-Leiste (werden über renderTabbar() in core.js eingesetzt)
  swap:'<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/>',
  tTrain:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" class="f"/>',
  tChal:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  tStats:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  tSettings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  // Tisch von oben: Mittellinie und Ball
  tPlay:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14"/><circle cx="12" cy="12" r="2.2" class="f"/>',
  tExplore:'<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  tGroups:'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><circle cx="17.5" cy="9.5" r="2.4"/><path d="M16 14.6a4.6 4.6 0 0 1 4.5 4.9"/>',
  tRank:'<path d="M3 20h18"/><path d="M5 20v-6h4v6M10 20V8h4v12M15 20v-4h4v4"/>',
};
function icon(n,cls){return'<svg class="ic'+(cls?' '+cls:'')+'" viewBox="0 0 24 24" aria-hidden="true">'+(ICP[n]||'')+'</svg>'}

/* ---------- Dialoge (statt confirm/prompt: gleiche Gestaltung, keine Web-Adresse im Fenster) ---------- */
// ask('Text',{title,ok,cancel,danger}) → Promise<boolean>
// askText('Titel',{value,placeholder,ok,hint,max}) → Promise<string|null>
let dlgOpen=null;
function dlg(html,buttons,onOpen){
  return new Promise(res=>{
    if(dlgOpen)dlgOpen(null); // höchstens ein Dialog gleichzeitig
    const o=document.createElement('div');o.className='overlay dlg';o.setAttribute('role','dialog');o.setAttribute('aria-modal','true');
    o.innerHTML='<div class="sheet dsheet">'+html+'<div class="dbtns">'+buttons.map((b,i)=>'<button class="big'+(b.cls?' '+b.cls:'')+'" data-i="'+i+'">'+esc(b.t)+'</button>').join('')+'</div></div>';
    const close=v=>{if(!o.isConnected)return;o.remove();dlgOpen=null;res(v)};
    dlgOpen=close;
    o.addEventListener('click',e=>{
      const b=e.target.closest('[data-i]');
      if(b){const x=buttons[+b.dataset.i];close(x.v===undefined?true:(typeof x.v==='function'?x.v(o):x.v));return}
      if(e.target===o)close(buttons.find(x=>x.cancel)?buttons.find(x=>x.cancel).v:null);
    });
    o.addEventListener('keydown',e=>{if(e.key==='Escape')close(null);if(e.key==='Enter'&&e.target.tagName==='INPUT'){const p=buttons.find(x=>x.primary);if(p)close(typeof p.v==='function'?p.v(o):p.v)}});
    document.body.appendChild(o);if(onOpen)onOpen(o);
  });
}
function ask(msg,o={}){
  return dlg((o.title?'<h3 class="dtitle">'+esc(o.title)+'</h3>':'')+'<p class="dmsg">'+esc(msg).replace(/\n/g,'<br>')+'</p>',
    [{t:o.ok||'OK',v:true,cls:o.danger?'dangerbtn':'primary',primary:true},{t:o.cancel||'Abbrechen',v:false,cancel:true}]).then(v=>v===true);
}
function askText(title,o={}){
  return dlg('<h3 class="dtitle">'+esc(title)+'</h3>'+(o.hint?'<p class="dmsg">'+esc(o.hint)+'</p>':'')
      +'<input type="text" class="dinput" maxlength="'+(o.max||60)+'" placeholder="'+esc(o.placeholder||'')+'" value="'+esc(o.value||'')+'">'
      +(o.scan?'<button type="button" class="kpscan" style="margin-top:10px">'+(typeof QR_ICON!=='undefined'?QR_ICON:'')+' Code scannen</button>':''),
    [{t:o.ok||'Speichern',v:x=>x.querySelector('.dinput').value,cls:'primary',primary:true},{t:'Abbrechen',v:null,cancel:true}],
    x=>{const i=x.querySelector('.dinput');
      if(o.scan)x.querySelector('.kpscan').onclick=async()=>{const c=await o.scan();if(c&&x.isConnected){i.value=c;x.querySelector('[data-i="0"]').click()}};
      else setTimeout(()=>{i.focus();i.select()},60)}).then(v=>typeof v==='string'?v:null);
}
// askCode('Titel',{len,hint,ok}) → Promise<string|null>. Eigener Ziffernblock im Dialog: keine Systemtastatur, die die Oberfläche verdeckt.
function askCode(title,o={}){
  const len=o.len||6;let val='';
  const keys=['1','2','3','4','5','6','7','8','9','del','0','clr'];
  const html='<h3 class="dtitle">'+esc(title)+'</h3>'+(o.hint?'<p class="dmsg">'+esc(o.hint)+'</p>':'')
    +'<div class="kpdisp" aria-live="polite"></div>'
    +(o.scan?'<button type="button" class="kpscan">'+(typeof QR_ICON!=='undefined'?QR_ICON:'')+' Code scannen</button>':'')
    +'<div class="kp">'+keys.map(k=>'<button type="button" class="kpk" data-k="'+k+'" aria-label="'+(k==='del'?'Löschen':k==='clr'?'Alles löschen':k)+'">'+(k==='del'?'⌫':k==='clr'?'C':k)+'</button>').join('')+'</div>';
  return dlg(html,[{t:o.ok||'OK',v:()=>val,cls:'primary',primary:true},{t:'Abbrechen',v:null,cancel:true}],x=>{
    const disp=x.querySelector('.kpdisp'),ok=x.querySelector('[data-i="0"]');
    const draw=()=>{disp.innerHTML=Array.from({length:len},(_,i)=>'<span class="'+(i<val.length?'on':'')+'">'+(val[i]||'')+'</span>').join('');ok.disabled=val.length!==len};
    x.querySelector('.kp').addEventListener('click',e=>{
      const b=e.target.closest('[data-k]');if(!b)return;const k=b.dataset.k;
      if(k==='del')val=val.slice(0,-1);else if(k==='clr')val='';else if(val.length<len)val+=k;
      draw();if(val.length===len)setTimeout(()=>{if(x.isConnected&&val.length===len)ok.click()},180);
    });
    if(o.scan)x.querySelector('.kpscan').onclick=async()=>{const c=await o.scan();if(c&&x.isConnected){val=String(c).slice(0,len);draw();if(val.length===len)ok.click()}};
    draw();
  }).then(v=>typeof v==='string'?v:null);
}
function info(title,html){return dlg('<h3 class="dtitle">'+esc(title)+'</h3>'+html,[{t:'OK',v:true,cls:'primary',primary:true}])}

/* ---------- Hinweise: verschwinden erst mit Haken „Nicht mehr anzeigen“ ----------
   Ohne Haken kommt der Hinweis beim nächsten App-Start wieder (je Start höchstens einmal).
   Alles bleibt unter Mehr › Hilfe und über das „?“ oben erreichbar. */
const NOMORE='<label class="nomore"><input type="checkbox" class="nomorecb"> Nicht mehr anzeigen</label>';
function nomoreOf(o){const c=o&&o.querySelector('.nomorecb');return!!(c&&c.checked)}
function hintShownThisStart(k){try{if(sessionStorage.getItem('kt_hint_'+k))return true;sessionStorage.setItem('kt_hint_'+k,'1')}catch(e){}return false}

/* ---------- Einführung beim ersten Start ---------- */
/* Einführung je Hälfte, höchstens zwei Folien (v3.47: Review „neuer Nutzer“) */
const ONB_T=[
  ['target','Erst spielen, dann eintippen','Such dir ein Ziel aus und spiel 10 Bälle. Das Handy kannst du weglegen. Danach tippst du ein, <b>wie viele drin waren</b>. Ziel 1 = links aus Sicht des Schützen.'],
  ['trophy','Dranbleiben','Die <b>Statistik</b> zeigt, welches Ziel dir liegt und welches nicht. Mehr Übungen und alle Einstellungen findest du unter <b>Profi</b>. Ohne Konto bleibt alles auf diesem Gerät.'],
];
const ONB_P=[
  ['tPlay','Spiel zählen','Namen eintippen, los: <b>Spieler antippen = Tor</b>. Ein Handy reicht, die anderen brauchen nichts. Will jeder am eigenen Handy zählen, öffnet ihr eine Lobby.'],
  ['tRank','Bilanz und Rangliste','Ein beendetes Spiel zählt sofort, die Gegenseite kann es bis 2 Stunden danach anfechten. Daraus entstehen deine <b>Bilanz</b>, Elo-Wertung, Teams und Ranglisten. Dafür brauchst du ein Konto – nur Nickname und Code, keine E-Mail.'],
];
const ONB=ONB_T;   // ältere Aufrufer
/* Erster Start: Was willst du? – entscheidet, in welcher Hälfte es losgeht */
function firstChoice(){
  return dlg('<h3 class="dtitle" style="text-align:center">Willkommen bei der KickerApp</h3><p class="dmsg" style="text-align:center">Womit willst du anfangen? Du kannst jederzeit unten links wechseln.</p>'
    +'<div class="fcgrid"><button type="button" class="fctile play" data-fc="play">'+icon('tPlay')+'<b>Spiele zählen</b><small>mit Freunden, Lobby, Bilanz, Rangliste</small></button>'
    +'<button type="button" class="fctile train" data-fc="train">'+icon('tTrain')+'<b>Trainieren</b><small>Schuss- und Passübungen allein am Tisch</small></button></div>',
    [],o=>o.querySelectorAll('[data-fc]').forEach(b=>b.onclick=()=>{dlgOpen&&dlgOpen(b.dataset.fc)}));
}
function onboarding(fromHelp,kind){
  const ONB=(kind||(typeof curMode==='function'?curMode():'train'))==='play'?ONB_P:ONB_T;
  let i=0;
  return new Promise(done=>{
  const step=()=>{
    const [ic,t,b]=ONB[i],last=i===ONB.length-1;let box=null;
    dlg('<div class="onbico">'+icon(ic)+'</div><h3 class="dtitle" style="text-align:center">'+t+'</h3><p class="dmsg">'+b+'</p><div class="onbdots">'+ONB.map((_,k)=>'<i'+(k===i?' class="on"':'')+'></i>').join('')+'</div>'
      +(fromHelp||S.onb?'':NOMORE),
      [{t:last?'Los geht’s':'Weiter',v:'next',cls:'primary',primary:true}].concat(last?[]:[{t:'Überspringen',v:'skip',cancel:true}]),o=>{box=o}
    ).then(v=>{
      if(!fromHelp&&nomoreOf(box)){S.onb=true;saveS()}
      if(v==='next'&&!last){i++;step()}else done();
    });
  };
  step();
  });
}
/* ---------- Web-App: Hinweis zum Installieren ---------- */
// Im Browser (nicht vom Home-Bildschirm gestartet) einmal beim ersten Aufruf, danach unter Optionen › Hilfe.
function isStandalone(){try{return matchMedia('(display-mode: standalone)').matches||navigator.standalone===true}catch(e){return false}}
function devPlatform(){const u=navigator.userAgent||'';
  if(/android/i.test(u))return'android';
  if(/iphone|ipad|ipod/i.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1))return'ios';
  return'other'}
let pwaPrompt=null; // Android/Chrome: Installationsdialog des Browsers, falls angeboten
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pwaPrompt=e});
const PWA_HOW={
  ios:['iPhone / iPad','In <b>Safari</b> unten bzw. oben auf <b>Teilen</b> tippen (Quadrat mit Pfeil nach oben) › <b>Zum Home-Bildschirm</b> › <b>Hinzufügen</b>.'],
  android:['Android','In <b>Chrome</b> oben rechts auf <b>⋮</b> tippen › <b>App installieren</b> oder <b>Zum Startbildschirm hinzufügen</b>.'],
  other:['Computer','In Chrome oder Edge rechts in der Adresszeile auf das Installieren-Symbol klicken. Safari am Mac: Ablage › Zum Dock hinzufügen.'],
};
function pwaHelpHtml(){
  const p=devPlatform(),order=[p].concat(['ios','android','other'].filter(x=>x!==p));
  return'<p class="dmsg">KickerApp ist eine <b>Web-App</b>: Sie läuft im Browser, ganz ohne App Store. Legst du sie auf den Home-Bildschirm, startet sie wie eine normale App im Vollbild, läuft auch offline und das Handy löscht ihre Daten nicht nach ein paar Tagen ohne Besuch.</p>'
    +order.map((k,i)=>'<div class="pwahow'+(i?'':' on')+'"><b>'+PWA_HOW[k][0]+'</b><span>'+PWA_HOW[k][1]+'</span></div>').join('')
    +'<p class="dmsg pwawarn"><b>Erst installieren, dann anmelden.</b> Auf iPhone und iPad haben Safari und die App vom Home-Bildschirm getrennte Speicher: Was du in Safari anmeldest oder trainierst, ist in der App nicht da.</p>'}
function pwaHint(fromHelp,after){
  const btns=[{t:'Verstanden',v:true,cls:'primary',primary:true}];
  if(pwaPrompt)btns.unshift({t:'Jetzt installieren',v:'install',cls:'primary'});
  let box=null,body=pwaHelpHtml();
  if(after)body='<p class="dmsg"><b>Das erste Spiel ist geschafft.</b> Fürs nächste Mal: Leg die App auf den Home-Bildschirm.</p>'
    +body.replace(/<p class="dmsg pwawarn">[\s\S]*?<\/p>/,'<p class="dmsg pwawarn"><b>In der App meldest du dich einmal neu an</b> – mit deinem Nickname und dem Code, den du gesichert hast. Danach scannst du QR-Codes am besten direkt in der App: Spiel › „Spiel beitreten“.</p>');
  return dlg('<h3 class="dtitle">App auf den Home-Bildschirm</h3>'+body+(fromHelp||S.pwa?'':NOMORE),btns,o=>{box=o}).then(v=>{
    if(!fromHelp&&nomoreOf(box)){S.pwa=true;saveS()}
    if(v==='install'&&pwaPrompt){const e=pwaPrompt;pwaPrompt=null;try{e.prompt()}catch(x){}}})}
/* Nach dem ersten Spiel im Browser (nur wer per QR-Link kam): jetzt passt der Installations-Hinweis (v3.53) */
function pwaAfterGame(){
  try{if(S.pwa||isStandalone()||!viaLink()||sessionStorage.getItem('kt_pwa_after'))return;sessionStorage.setItem('kt_pwa_after','1')}catch(e){return}
  setTimeout(()=>pwaHint(false,true),700)}
/* Beim Start: erst der Installations-Hinweis (nur im Browser), dann die Einführung.
   Beide kommen bei jedem App-Start wieder, bis „Nicht mehr anzeigen“ angehakt wurde. */
const viaLink=()=>{try{return sessionStorage.getItem('kt_vialink')==='1'}catch(e){return false}};
async function maybeOnboarding(){
  // Wer einen QR-Code gescannt hat, will spielen: kein Installieren (würde den Scan verlieren), keine Einführung (v3.53)
  if(viaLink()){if(!S.onb){S.onb=true;if(!S.first)S.first='play';saveS()}return}
  if(!S.pwa&&!isStandalone()&&!hintShownThisStart('pwa')){await new Promise(r=>setTimeout(r,400));await pwaHint()}
  if(S.onb)return;
  if(D.shots.length){S.onb=true;saveS();return} // bestehende Nutzer: nicht mehr zeigen
  if(hintShownThisStart('onb'))return;
  await new Promise(r=>setTimeout(r,400));
  let kind=S.first;
  if(!kind){
    kind=await firstChoice();
    if(kind!=='play'&&kind!=='train')return;   // weggetippt: beim nächsten Start wieder fragen
    S.first=kind;saveS();
    if(kind!==curMode())setMode(kind);
  }
  onboarding(false,kind);
}

/* ---------- „?“ oben: Kurzanleitung zum Reiter ---------- */
const HELP={
  home:['Training','<p class="dmsg"><b>Fertige Übungen</b>: Ziel wählen, 10 Bälle spielen, danach eintippen, wie viele drin waren. Du musst nicht nach jedem Schuss tippen.</p><p class="dmsg"><b>Profi</b> öffnet alle Übungen: Technik, Ziele, Ansage, Wertung je Schuss, Schusserkennung. Zurück geht es oben über „Zu den fertigen Übungen“.</p>'],
  chal:['Challenges','<p class="dmsg">Feste Ziele zum Abhaken. Fortschritt zählt aus deinen Trainings automatisch mit.</p>'],
  stats:['Statistik','<p class="dmsg">Deine Trainings ausgewertet: Trefferquoten je Ziel und Technik, Verlauf, Schwachstellen. Die Filter oben grenzen ein. Tippen auf eine Einheit öffnet sie.</p>'],
  settings:['Mehr','<p class="dmsg">Profil und Konto, Trainings-Einstellungen, Daten &amp; Sicherung sowie <b>Hilfe</b> (Einführung, App installieren) und Rechtliches.</p>'],
  play:['Spiel','<p class="dmsg"><b>Spiel zählen</b>: Namen eintippen, dieses Handy zählt. Die anderen brauchen keine App.</p><p class="dmsg"><b>Lobby öffnen</b>: für Runden, in denen jeder sein eigenes Handy nutzt. Die anderen treten mit dem 6-stelligen Code oder dem QR-Code bei, freie Plätze besetzt ihr mit Gästen. Einen Host gibt es nicht: Jeder in der Lobby stellt Modus, Regeln, Gruppe und den Ablauf (Bank zuerst, Gewinner bleibt) ein, die anderen sehen oben einen Hinweis. Ein Handy zählt für alle – mit „Ich zähle“ übernimmt es jeder – die App merkt sich die letzten Einstellungen. Die Lobby bleibt den Abend über offen.</p><p class="dmsg"><b>Spiel beitreten</b>: Code eintippen oder scannen. In der Lobby wählst du, ob du auf dem eigenen Handy mitzählst.</p><p class="dmsg"><b>Ohne Netz</b>: Spiel nur mit Gästen, es wird später hochgeladen.</p><p class="dmsg"><b>Im Spiel</b>: Spieler antippen = Tor. Die <b>Zeit oben</b> antippen = Pause/weiter. Das Ergebnis zählt sofort. Stimmt es nicht, fechten Mitspieler es bis 2 Stunden nach Spielende an.</p>'],
  groups:['Gruppen','<p class="dmsg">Feste Runden, mit denen du regelmäßig spielst. Spiele einer Gruppe lassen sich gemeinsam auswerten.</p>'],
  rank:['Bilanz','<p class="dmsg"><b>Mein Bereich</b>: Elo (antippen für den Verlauf je Spiel), Übersicht, Tore, Spielverhalten, Spielzeit.</p><p class="dmsg"><b>Spiele</b>: alle deine Spiele je Tag, antippen für die Details mit Zeitleiste. <b>Gegner</b>: Bilanz gegen jeden, Direktvergleich. <b>Rangliste</b>: nur mit deiner Zustimmung.</p><p class="dmsg">Der <b>Filter</b> oben gilt für alle Unterreiter außer der Rangliste.</p>'],
};
const HELP_PAGE={home:'t=training',chal:'t=training&i=lernpfad',stats:'t=training&i=statistik',settings:'t=konto',play:'t=spielen',groups:'t=gruppen',rank:'t=bilanz'};
function helpDialog(id){
  const h=HELP[id]||HELP.home;
  return dlg('<h3 class="dtitle">'+h[0]+'</h3>'+h[1]
    +'<a class="big hlink" href="hilfe.html#'+(HELP_PAGE[id]||'')+'">Ausführliche Hilfe mit Bildern ›</a>'
    +'<div class="blockh">Hinweise erneut ansehen</div><div class="two eq"><button class="big" data-hh="intro">Einführung</button><button class="big" data-hh="pwa">App installieren</button></div>',
    [{t:'Schließen',v:true,cls:'primary',primary:true}],o=>{
      o.querySelectorAll('[data-hh]').forEach(b=>b.onclick=()=>{const k=b.dataset.hh;dlgOpen&&dlgOpen(null);setTimeout(()=>k==='intro'?onboarding(true):pwaHint(true),50)});
    });
}

/* ---------- Erklärungen (ⓘ) ---------- */
// Ein Knopf mit data-tip-k="schlüssel" öffnet die passende Erklärung. Neue Erklärung = neuer Eintrag in TIPS, Knopf mit tipBtn('schlüssel') einbauen.
// (data-tip ohne -k gehört den Diagrammen in der Statistik und ist etwas anderes.)
function tipBtn(k){return'<button type="button" class="tipb" data-tip-k="'+k+'" aria-label="Erklärung">ⓘ</button>'}
// Wörter zu einer Bedeutung, direkt aus dem Wörterbuch (WORDS in sensors.js), damit Hilfe und Verhalten nicht auseinanderlaufen
function vw(t){return Object.keys(WORDS).filter(w=>WORDS[w]===t&&!/^\d$/.test(w)).map(w=>'„'+w+'“').join(' ')}
function vocabHtml(){
  const row=(w,m)=>'<tr><td>'+w+'</td><td>'+m+'</td></tr>';
  return'<table class="vt">'
    +'<tr><th colspan="2">Aufbauzeit</th></tr>'+row(vw('yes')+' '+vw('ready'),'bereit – beendet die Aufbauzeit früher (wie Tippen auf BEREIT)')
    +'<tr><th colspan="2">Schuss · Wertung „Genau“</th></tr>'
    +row('„eins“ … „fünf“','Ball landete in diesem Segment')
    +row(vw('ml'),'Ball ging <b>links neben</b> das Tor (aus Sicht des Schützen)')
    +row(vw('mr'),'Ball ging <b>rechts neben</b> das Tor')
    +row('„miss“ („daneben“, „nein“ …)','daneben, unklar wohin – kommt nicht in die genaue Auswertung')
    +row('„ja“','Zielsegment getroffen (nur wenn ein bestimmtes Ziel angesagt war)')
    +'<tr><th colspan="2">Schuss · Wertung „Einfach“</th></tr>'
    +row('„ja“ („treffer“)','Treffer')+row('„miss“ („daneben“ …)','Daneben')
    +'<tr><th colspan="2">Pass</th></tr>'
    +row('„ja“ („gefangen“)','gefangen')+row('„miss“ („nein“, „verloren“)','verloren')
    +'<tr><th colspan="2">Nach einem erkannten Schuss</th></tr>'
    +row('„ja“','stimmt so, weiter ohne Restzeit des Korrekturfensters')
    +'</table>'
    +'<p class="dmsg">Ein Wort pro Ergebnis genügt. Bei Wortgruppen wie „links daneben“ zählt nur das erste Wort. Antippen geht immer.</p>'
    +'<p class="dmsg">Alle erkannten Wörter: '+Object.keys(WORDS).filter(w=>!/^\d$/.test(w)).map(w=>'„'+w+'“').join(' ')+'</p>'
    +'<p class="dmsg">Wie gut „miss“ erkannt wird, hängt von iOS ab. Probier es auf der Testseite (Training › Für alle Übungen › Schusserkennung › „Kalibrieren &amp; testen“).</p>';
}
const TIPS={
  react:{t:'Reaktionsschießen',h:()=>rxHelpFor(S.cfg)},
  vocab:{t:'Sprachbefehle',h:vocabHtml},
  voiceAvail:{t:'Spracheingabe: Verfügbarkeit',h:'<p class="dmsg">Safari erkennt Sprache teils über Apple-Server. Dafür braucht die App <b>Internet</b>. Ohne Netz oder (evtl.) bei ausgeschalteter Diktierfunktion (iOS: Einstellungen › Allgemein › Tastatur) fällt sie aus, dann bleibt nur <b>Tippen</b>.</p><p class="dmsg">Außerdem kann iOS Mikrofon (Schusserkennung) und Spracheingabe nicht immer gleichzeitig bedienen. Zeigt die Schusserkennung „Mikrofon stumm“, tippe auf die Anzeige zum Neustart.</p><p class="dmsg">Tippen funktioniert immer und gleichwertig.</p>'},
  segs:{t:'Segmente 1–5',h:'<svg viewBox="0 0 320 160" width="100%" role="img" aria-label="Tor mit den Segmenten 1 bis 5, links und rechts daneben" style="display:block;margin:4px 0 10px"><rect x="52" y="8" width="216" height="40" rx="6" style="fill:none;stroke:var(--mute);stroke-width:2.5"/><text x="160" y="34" text-anchor="middle" style="fill:var(--mute);font:700 14px sans-serif">Tor</text><rect x="52" y="58" width="40" height="62" rx="8" style="fill:var(--s1)"/><text x="72" y="97" text-anchor="middle" style="fill:#111;font:800 22px sans-serif">1</text><rect x="96" y="58" width="40" height="62" rx="8" style="fill:var(--s2)"/><text x="116" y="97" text-anchor="middle" style="fill:#111;font:800 22px sans-serif">2</text><rect x="140" y="58" width="40" height="62" rx="8" style="fill:var(--s3)"/><text x="160" y="97" text-anchor="middle" style="fill:#111;font:800 22px sans-serif">3</text><rect x="184" y="58" width="40" height="62" rx="8" style="fill:var(--s4)"/><text x="204" y="97" text-anchor="middle" style="fill:#111;font:800 22px sans-serif">4</text><rect x="228" y="58" width="40" height="62" rx="8" style="fill:var(--s5)"/><text x="248" y="97" text-anchor="middle" style="fill:#111;font:800 22px sans-serif">5</text><path d="M42 89H14M22 80l-9 9 9 9" style="fill:none;stroke:#ff6b6d;stroke-width:3.5;stroke-linecap:round;stroke-linejoin:round"/><path d="M278 89h28M298 80l9 9-9 9" style="fill:none;stroke:#ff6b6d;stroke-width:3.5;stroke-linecap:round;stroke-linejoin:round"/><text x="28" y="116" text-anchor="middle" style="fill:#ff8a8c;font:700 10.5px sans-serif">links</text><text x="28" y="129" text-anchor="middle" style="fill:#ff8a8c;font:700 10.5px sans-serif">daneben</text><text x="292" y="116" text-anchor="middle" style="fill:#ff8a8c;font:700 10.5px sans-serif">rechts</text><text x="292" y="129" text-anchor="middle" style="fill:#ff8a8c;font:700 10.5px sans-serif">daneben</text><text x="160" y="150" text-anchor="middle" style="fill:var(--mute);font:600 12px sans-serif">Blick vom Schützen aufs Tor</text></svg><p class="dmsg">Das Tor ist in fünf Segmente geteilt, von links nach rechts <b>aus Sicht des Schützen</b>: <b>1</b> = ganz links, <b>5</b> = ganz rechts.</p><p class="dmsg">Bei der Wertung „Genau“ meldest du das Segment, in dem der Ball landete – nicht das angesagte Ziel.</p>'},
  miss:{t:'Daneben: links, rechts, unklar',h:'<p class="dmsg"><b>← links</b> und <b>rechts →</b>: Der Ball ging neben dem Tor in die Wand. Links/rechts immer aus Sicht des Schützen.</p><p class="dmsg"><b>Daneben (unklar)</b> bzw. „Miss“: Fehlschuss, du weißt oder willst nicht sagen, wohin. Er zählt in der Quote als Fehlschuss, kommt aber nicht in „Wohin geht der Ball?“.</p>'},
  scoring:{t:'Wertung Schuss',h:'<p class="dmsg"><b>Einfach</b>: Du meldest Treffer („Ja“) oder Daneben („Miss“). Ein erkannter Schuss kann automatisch als Treffer zählen.</p><p class="dmsg"><b>Genau</b>: Du meldest, wohin der Ball ging (1–5, links, rechts, Miss). Daraus entsteht die Auswertung „Wohin geht der Ball?“. Ohne Auto-Treffer kannst du dir beliebig Zeit lassen.</p>'},
  setup:{t:'Aufbauzeit',h:'<p class="dmsg">Nach jedem Versuch bleibt Zeit zum Aufbauen: Ball holen, hinlegen, positionieren, Hände an die Griffe.</p><p class="dmsg"><b>Auto</b>: Ein Countdown läuft. „Ja“ oder Tippen auf BEREIT beendet ihn früher. <b>Tippen</b>: Die App wartet auf „Ja“ oder Tippen. <b>Aus</b>: Das Ziel kommt sofort (nur bei freiem Tempo).</p><p class="dmsg">Nach „Bereit“ folgen 0,5 s Griffzeit, dann kommt die Ansage. Bei „Auf Signal“ kommt danach noch eine Zufallszeit.</p>'},
  timing:{t:'Timing',h:'<p class="dmsg"><b>Freies Tempo</b>: Nach der Aufbauzeit wird das Ziel angesagt, du spielst in deinem Rhythmus.</p><p class="dmsg"><b>Auf Signal</b>: Nach „Bereit“ kommt das Ziel zu einem zufälligen Zeitpunkt. Du reagierst darauf; nach 2 Sekunden ertönen zwei tiefe Töne, und die Statistik zählt, wie oft du im Fenster geschossen hast. Das trainiert Reaktion statt Ablauf.</p>'},
  calib:{t:'Kalibrierung',h:'<p class="dmsg">Jeder Tisch klingt anders, und jedes Gerät liegt anders. Statt an Reglern zu raten, hört die App deinen Tisch einmal an:</p><p class="dmsg"><b>1.</b> Drei Sekunden Ruhe: Sie misst, wie laut und wie unruhig die Umgebung ist.</p><p class="dmsg"><b>2.</b> Drei Schüsse aufs Tor: Sie merkt sich, wie laut und wie kräftig der Tisch dabei wird – jeweils Ton und Erschütterung.</p><p class="dmsg"><b>3.</b> Die Schwelle wird auf 40 % des leisesten Schusses gesetzt, aber nie unter das Dreifache der Ruhe. Damit liegt jeder Schuss sicher darüber und der Lärm weit darunter.</p><p class="dmsg">Außerdem wählt die App, worüber erkannt wird: Sind Ton <i>und</i> Erschütterung klar zu erkennen, nimmt sie beides zusammen. Das Ergebnis gilt für dieses Gerät und diese Aufstellung – bei anderem Tisch oder Ort einfach neu kalibrieren.</p>'},
  detect:{t:'So erkennt die App Schüsse',h:'<p class="dmsg">Ein Schuss ist ein <b>plötzlicher, lauter Knall</b>. Die App löst aus, wenn beides stimmt: Er ist laut genug (über der Schwelle) <b>und</b> deutlich lauter als das, was gerade davor zu hören war. Dauerhaftes Sprechen, Musik oder rollender Ball sind laut, aber nicht plötzlich – sie lösen nichts aus.</p><p class="dmsg"><b>Ton</b>: Das Mikrofon hört den Knall. <b>Erschütterung</b>: Der Bewegungssensor spürt den Ruck, der durch den Tisch geht. Das Gerät muss direkt auf dem Tisch liegen.</p><p class="dmsg"><b>Ton + Erschütterung</b>: Beides innerhalb von 0,25 s. Das löst am seltensten falsch aus (Stimmen, Nachbartisch).</p><p class="dmsg"><b>Schwelle</b>: Am besten kalibrieren (Knopf „Kalibrieren &amp; testen“) – dann ist sie auf deinen Tisch abgestimmt. Ohne Kalibrierung folgt sie dem Umgebungspegel.</p><p class="dmsg">Nach einer Erkennung ist 0,4 s Pause. Eigene Signaltöne und Sprachansagen werden ignoriert. Erkannt wird nur, solange ein Ziel läuft, nicht beim Aufbauen. Das Ergebnis ist die <b>Reaktionszeit</b> ab Ansage.</p>'},
  autocount:{t:'Auto-Treffer',h:'<p class="dmsg"><b>Schusserkennung</b> misst nur die Reaktionszeit. <b>Auto-Treffer</b> geht einen Schritt weiter: Ein erkannter Schuss zählt sofort als Treffer auf das <b>angesagte Ziel</b> (bei „Genau“ auf dessen Segment).</p><p class="dmsg">Danach läuft das <b>Korrekturfenster</b> (2/3/5 s, mit Restzeit in der Statusleiste). Stimmt es nicht, überschreibst du den Eintrag: Segment, links, rechts oder „Miss“ sagen bzw. antippen. „Ja“ bestätigt und geht sofort weiter. Ohne Eingabe bleibt es ein Treffer.</p><p class="dmsg">Achtung: Wer im Fenster nichts sagt, bestätigt damit einen Treffer. Willst du jedes Ergebnis bewusst melden, schalte Auto-Treffer aus.</p>'},
  missdir:{t:'Daneben mit Richtung',h:'<p class="dmsg">Gilt für Wertung „Einfach“: „Daneben“ wird in <b>← links</b> und <b>rechts →</b> geteilt (aus Sicht des Schützen), damit die Statistik zeigt, wohin du verziehst. Bei Wertung „Genau“ sind links, rechts und unklar immer da.</p>'},
  voiceOut:{t:'Sprachansage',h:'<p class="dmsg">Schuss: nur die Zahl des Segments. Pass: „wall“ oder „lane“. Bei „Auf Signal“ kommt zusätzlich ein Ton, bei Ziel „egal“ nur ein Ton.</p>'},
  torkarte:{t:'Torkarte',h:'<p class="dmsg">Trefferquote je <b>angesagtem</b> Zielsegment. Segment 1 = links aus Sicht des Schützen. Blass = weniger als 5 Versuche. Daneben-Schüsse zählen als nicht getroffen.</p>'},
  pJoin:{t:'Mitspieler',h:'<p class="dmsg"><b>Nur Gäste</b>: Du trägst alle Mitspieler selbst ein. Das Spiel beginnt sofort, es braucht kein zweites Gerät.</p><p class="dmsg"><b>Per Code einladen</b>: Die App öffnet eine Lobby und zeigt einen sechsstelligen Code. Wer ihn in seiner App eingibt, ist dabei – mit eigenem Konto und eigener Wertung. Freie Plätze kannst du trotzdem mit Gästen auffüllen.</p><p class="dmsg">Der Code gilt nur, solange die Lobby offen ist, längstens 12 Stunden. Mit dem Start wird er ungültig.</p>'},
  queue:{t:'Herausfordern',h:'<p class="dmsg">Wer auf der Bank sitzt, tippt <b>⚔ Herausfordern</b> und kommt in die Schlange. Fehlt im Doppel ein Partner, tippt der nächste auf <b>＋ Platz frei</b>.</p><p class="dmsg">Ist das Spiel vorbei, steht das nächste sofort: <b>Sieger bleiben</b>, das erste vollständige Team fordert. Gleiche Regeln wie eben. Jeder im Spiel drückt <b>Los!</b>, vorher kann jeder in der Lobby noch umstellen. Verlierer gehen auf die Bank und fordern bei Bedarf neu heraus.</p><p class="dmsg">Erscheint ein Team nicht, darf nach <b>3 Minuten</b> jeder „Nicht da“ drücken: Beim ersten Mal tauscht es mit dem nächsten Team, beim zweiten Mal geht es ans Ende. Ein Team, dem noch der Partner fehlt, wird übersprungen, ohne seinen Platz zu verlieren.</p><p class="dmsg">Die Sieger können <b>Platz machen</b>, wenn mindestens zwei Teams warten – dann spielen die beiden gegeneinander.</p>'},
  ctx:{t:'Was zählt wo?',h:'<p class="dmsg"><b>Gewertet</b>: Das Ergebnis zählt für die Elo jedes Spielers mit Konto – für die Person, egal mit wem oder an welchem Tisch. <b>Locker</b> zählt für keine Wertung, steht aber in deiner Bilanz.</p><p class="dmsg"><b>👥 Gruppe</b>: Mitglieder sehen das Spiel, Gäste der Gruppe können mitspielen. Die Rangliste der Gruppe zeigt die Elo ihrer Mitglieder – es gibt keine eigene Gruppen-Elo.</p><p class="dmsg"><b>📍 Tisch</b>: Das Spiel kommt ins Tischbuch dieses Tisches, gewertet oder locker. Das Tischbuch sehen alle, die an diesem Tisch gespielt haben. Antippen öffnet es.</p>'},
  pCat:{t:'Wertung oder locker',h:'<p class="dmsg"><b>Wertung</b>: Das Spiel zählt für die Wertung (Elo und Ranglisten, sobald es sie gibt). Mitspieler mit Konto sehen das in der Lobby, bevor es losgeht.</p><p class="dmsg"><b>Locker</b>: einfach kicken, ausprobieren. Das Spiel steht in deiner Bilanz, beeinflusst aber keine Wertung.</p><p class="dmsg">Das legst du vor dem Spiel fest, nicht danach.</p>'},
  bzSum:{t:'Bilanz',h:'<p class="dmsg">Alle deine zu Ende gespielten Spiele aus deiner Sicht: <b>S</b> = Sieg, <b>N</b> = Niederlage. Ein Spiel gewinnt, wer die nötigen Sätze zuerst hat.</p><p class="dmsg">Enthalten sind alle gewerteten Spiele. <b>Angefochtene</b> Spiele zählen nicht, bis sie korrigiert sind.</p><p class="dmsg">Die <b>Quote</b> erscheint erst ab 5 Spielen – bei weniger sagt sie nichts aus. Gegner werden als Person geführt, nicht nach Namen.</p>'},
  bzElo:{t:'Wertung (Elo)',h:'<p class="dmsg">Jeder startet bei <b>1000</b>. Wer gewinnt, bekommt Punkte vom Verlierer – gegen Stärkere mehr, gegen Schwächere weniger. Nur Sieg oder Niederlage zählt, nicht der Abstand.</p><p class="dmsg">Gewertet werden nur nicht angefochtene Spiele mit der Art <b>Wertung</b>, bei denen auf <b>beiden Seiten mindestens ein Konto</b> spielt. Spiele gegen reine Gäste stehen in der Bilanz, zählen aber nicht – dort hat niemand gegengeprüft. Ein Remis zählt halb. Wird ein Spiel korrigiert, wird alles neu gerechnet.</p><p class="dmsg">Drei getrennte Wertungen: <b>Einzel</b>, <b>Doppel</b> (über alle Partner, Teamstärke = Mittel beider) und <b>feste Paarungen</b>.</p><p class="dmsg">In den ersten 10 Spielen ist die Wertung <b>vorläufig</b> und bewegt sich doppelt so schnell, damit sie zügig dort ankommt, wo du stehst.</p>'},
  bzRanking:{t:'Rangliste',h:'<p class="dmsg">Hier stehen nur Spieler mit Konto, die zugestimmt haben und mindestens <b>10 gewertete Spiele</b> haben. Gäste nie.</p><p class="dmsg">Die Zustimmung ist freiwillig und jederzeit widerrufbar. Deine Spiele bleiben dabei erhalten.</p>'},
  rlRules:{t:'Regeln',h:'<p class="dmsg">Jede Spielstätte zählt ein bisschen anders. Hier stellst du ein, wie dieses Spiel gezählt wird. Häufige Einstellungen speicherst du oben als <b>Vorlage</b>.</p><p class="dmsg">Während des Spiels ändert die Regeln über ⚙, wer für alle zählt – solange damit nichts rückwirkend entschieden wäre.</p>'},
  rlLead:{t:'Zwei Tore Vorsprung',h:'<p class="dmsg"><b>Entscheid</b>: nur im entscheidenden Satz (bei 2 Gewinnsätzen also beim Stand 1:1). <b>Jeder Satz</b>: in allen Sätzen.</p><p class="dmsg">Mit <b>Obergrenze</b> endet der Satz spätestens dort, auch ohne Vorsprung – z. B. Satz bis 5, höchstens bis 8.</p>'},
  rlDraw:{t:'Unentschieden',h:'<p class="dmsg">Steht es im <b>entscheidenden Satz</b> ein Tor vor dem Ziel unentschieden (bei Satz bis 5 also 4:4), endet das Spiel als Remis.</p><p class="dmsg">In der Wertung zählt ein Remis halb, in der Bilanz als <b>U</b>.</p>'},
  bzPlay:{t:'Spielverhalten',h:'<p class="dmsg"><b>Knapp</b>: letzter Satz mit höchstens 2 Toren Unterschied. <b>Entscheidungssatz</b>: Spiel ging über alle Sätze.</p><p class="dmsg"><b>Zuerst treffen</b>, <b>Comebacks</b> (im letzten Satz 2 Tore zurück und gewonnen) und <b>Führung verspielt</b> gibt es nur bei Spielen mit Erfassung <b>Erweitert</b>, weil nur dort die Reihenfolge der Tore feststeht.</p><p class="dmsg"><b>Lieblings-/Angstgegner</b> und <b>bester Partner</b> ab 3 gemeinsamen Spielen.</p>'},
  bzGoals:{t:'Deine Tore',h:'<p class="dmsg">Nur aus Spielen mit Erfassung <b>Erweitert</b> – nur dort steht bei jedem Tor, wer es geschossen hat. Eigentore zählen getrennt.</p>'},
  pMode:{t:'Modus',h:'<p class="dmsg"><b>Einzel</b> ist 1 gegen 1, <b>Doppel</b> 2 gegen 2. Die Wertungen werden getrennt geführt: Einzel, Doppel über alle Partner, und feste Doppel-Paarungen.</p>'},
  pDetail:{t:'Erfassung: einfach oder erweitert',h:'<p class="dmsg"><b>Einfach</b>: Du tippst nur, welches Team getroffen hat. Schnell am Tisch, aber ohne Torschützen.</p><p class="dmsg"><b>Erweitert</b>: Du tippst die Person, die getroffen hat. Daraus entstehen Torschützen und – im Doppel – Tore je Position.</p><p class="dmsg">Für die Wertungen reicht beides: Einzel, Doppel und Doppel-Team laufen auch mit „Einfach“.</p>'},
  pLineup:{t:'Aufstellung',h:'<p class="dmsg">Du musst selbst mitspielen. Die anderen Plätze füllst du mit <b>Gästen</b> – Mitspielern ohne eigenes Konto, die du selbst anlegst.</p><p class="dmsg">Ein Gast bleibt gespeichert und taucht beim nächsten Mal wieder auf, damit seine Wertung über Wochen zusammenläuft.</p><p class="dmsg">Im Doppel steht oben der Sturm, darunter die Abwehr. Während des Spiels kannst du jederzeit tauschen.</p>'},
  matrix:{t:'Wohin geht der Ball?',h:'<p class="dmsg">Jede Zeile ist ein angesagtes Ziel, jede Spalte der Ort, an dem der Ball landete: Segment 1–5, <b>←</b> links neben dem Tor, <b>→</b> rechts neben dem Tor (aus Schützensicht). Die Werte sind Prozent der Zeile. Der Rahmen markiert den Treffer.</p><p class="dmsg">„Miss“ ohne Angabe wohin ist hier nicht enthalten, zählt aber in der Trefferquote als Fehlschuss.</p><p class="dmsg">Der Pfeil rechts zeigt, auf welche Seite die Fehlschüsse dieses Ziels eher gehen.</p>'},
};
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-tip-k]');if(!b)return;
  e.preventDefault();e.stopPropagation();
  const x=TIPS[b.dataset.tipK];if(!x)return;
  const h=typeof x.h==='function'?x.h():x.h;
  // In einem offenen Dialog nicht per zweitem Dialog erklären (der würde den ersten schließen), sondern aufklappen
  const d=b.closest('.dlg');
  if(d){
    const host=b.closest('.sub,.row,label')||b.parentNode;
    const open=host.nextElementSibling&&host.nextElementSibling.classList.contains('tipinline')?host.nextElementSibling:null;
    if(open){open.remove();return}
    const box=document.createElement('div');box.className='tipinline';box.innerHTML='<b>'+esc(x.t)+'</b>'+h;
    box.addEventListener('click',()=>box.remove());host.after(box);return;
  }
  info(x.t,h);
});

/* ---------- Zustimmung vor Konto und Spielen ----------
   Kurzfassung der Datenschutz-Information plus Nutzungsregeln, zwei Haken. Gespeichert wird die Textversion
   (LEGAL_VER = Datum der Fassung, bei Textänderung hochzählen → alle sehen das Fenster erneut;
   dann auch local-tests/fake-supabase.js und die Texte in datenschutz.html/nutzung.html anpassen) lokal und,
   mit Konto, über accept_legal() in der Datenbank. Reines Üben ohne Konto bleibt davon frei. */
const LEGAL_VER='2026-12-11.2',LS_LEGAL='kt2_legal';
function legalLocal(){try{const o=JSON.parse(localStorage.getItem(LS_LEGAL)||'null');return !!(o&&o.v===LEGAL_VER)}catch(e){return false}}
function legalDialog(must){
  const html='<h3 class="dtitle">Bevor es losgeht</h3>'
    +'<p class="dmsg lgp">Für Konto und Spiele speichert die App Daten auf einem Server in der <b>EU</b>:</p>'
    +'<ul class="lglist">'
    +'<li><b>Nickname</b>, <b>Spiele und Tore</b>, bei E-Mail-Anmeldung deine Adresse, auf Wunsch Trainingsdaten.</li>'
    +'<li>Mitspieler und Gruppen sehen Nickname und dein <b>Spielerprofil</b> (Elo, Tore) – verbergen geht jederzeit. Nie E-Mail oder Training.</li>'
    +'<li>Nach dem Löschen bleiben gemeinsame Spiele, du wirst <b>anonymisiert</b>.</li></ul>'
    +'<p class="dmsg lglinks"><a href="datenschutz.html" target="_blank" rel="noopener">Datenschutz</a> · <a href="nutzung.html" target="_blank" rel="noopener">Nutzungsregeln</a> · <a href="impressum.html" target="_blank" rel="noopener">Impressum</a></p>'
    +'<label class="acchk"><input type="checkbox" id="lgDs"> <span>Datenschutzerklärung zur Kenntnis genommen.</span></label>'
    +'<label class="acchk"><input type="checkbox" id="lgNr"> <span>Nutzungsregeln akzeptiert. Ich bin mindestens 16 – oder meine Eltern sind einverstanden.</span></label>';
  const btns=[{t:'Zustimmen',v:true,cls:'primary',primary:false}].concat(must?[{t:'Abmelden',v:false}]:[{t:'Abbrechen',v:null,cancel:true}]);
  return dlg(html,btns,o=>{
    const b=o.querySelector('[data-i="0"]'),c1=o.querySelector('#lgDs'),c2=o.querySelector('#lgNr');
    const upd=()=>{b.disabled=!(c1.checked&&c2.checked)};upd();
    c1.onchange=upd;c2.onchange=upd;
  });
}
/* must=true: bereits angemeldete Person; entweder zustimmen oder abmelden. Sonst: zustimmen oder abbrechen. */
async function legalGate(must){
  if(legalLocal())return true;
  for(;;){
    const r=await legalDialog(!!must);
    if(r===true){
      try{localStorage.setItem(LS_LEGAL,JSON.stringify({v:LEGAL_VER,at:new Date().toISOString()}))}catch(e){}
      if(typeof legalSync==='function')legalSync();
      return true;
    }
    if(r===false||!must)return false;
  }
}

/* ---------- Hintergrund sperren, solange ein Fenster offen ist (v3.52.1) ----------
   iOS scrollt sonst die Seite hinter Dialog, Zuschauer-Ansicht oder Scanner mit („durch das Fenster durch“).
   overscroll-behavior allein reicht auf iOS nicht, wenn der Inhalt des Fensters nicht selbst scrollt.
   Deshalb wird der Körper fixiert und die Scrollposition beim Schließen wiederhergestellt. Gilt für alle Fenster zentral. */
(function(){
  const SEL = '.overlay:not(.hidden), .twview, .tsview, .qrscan';
  let y = null;
  const sync = ()=>{
    const open = !!document.querySelector(SEL), b = document.body;
    if(open && y === null){
      y = window.scrollY || 0;
      b.style.position = 'fixed'; b.style.top = -y + 'px'; b.style.left = '0'; b.style.right = '0'; b.style.width = '100%';
      b.classList.add('locked');
    } else if(!open && y !== null){
      const k = y; y = null;
      b.style.position = b.style.top = b.style.left = b.style.right = b.style.width = '';
      b.classList.remove('locked');
      window.scrollTo(0, k);
    }
  };
  const mo = new MutationObserver(sync);
  mo.observe(document.body, {childList:true});
  document.querySelectorAll('body > .overlay').forEach(o=>mo.observe(o, {attributes:true, attributeFilter:['class']}));
  window.scrollLockSync = sync;
})();
