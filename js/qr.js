'use strict';
/* ---------- QR-Code für Lobby- und Gruppen-Code (v3.45) ----------
   kind 'lobby' (6 Ziffern, Link ?join=) oder 'group' (8 Zeichen, Link ?group=).
   Zeigen: kleines Symbol in der Lobby-Karte, antippen → großer QR-Code im Dialog (stört sonst nicht).
   Scannen: im Beitritts-Dialog „Code scannen“ → Kamera im App-Fenster (bleibt angemeldet, anders als die
   System-Kamera, die auf iOS in Safari öffnet). Das Kamerabild bleibt auf dem Gerät.
   Inhalt des QR-Codes: Link zur App mit ?join=CODE – wer die App noch nicht hat, kann auch mit der
   normalen Kamera scannen und landet direkt im Beitritt.
   Bibliotheken lokal und erst bei Bedarf geladen: qrcode-generator (MIT), jsQR (Apache-2.0). */

function qrLoad(src, glob){
  if(window[glob]) return Promise.resolve(window[glob]);
  return new Promise((ok, no)=>{
    const s = document.createElement('script');
    s.src = src + '?v=' + KT_VER.v; s.onload = ()=>window[glob] ? ok(window[glob]) : no(new Error(glob));
    s.onerror = ()=>no(new Error('Laden fehlgeschlagen')); document.head.appendChild(s);
  });
}
const QR_K = {
  lobby:{p:'join', re:/^\d{6}$/, url:/[?&]join=(\d{6})(?!\d)/, what:'Lobby-Code', title:'Zum Beitreten scannen',
         how:'In der KickerApp: Spiel › „Einem Spiel beitreten“ › <b>Code scannen</b>.'},
  group:{p:'group', re:/^[A-Za-z0-9]{8}$/, url:/[?&]group=([A-Za-z0-9]{8})(?![A-Za-z0-9])/, what:'Gruppen-Code', title:'Gruppe – zum Beitreten scannen',
         how:'In der KickerApp: Entdecken › Gruppen › „Mit Code beitreten“ › <b>Code scannen</b>.'},
  table:{p:'t', re:/^[A-Za-z0-9]{8}$/, url:/[?&]t=([A-Za-z0-9]{8})(?![A-Za-z0-9])/, what:'Tisch-Code', title:'Tisch – zum Spielen scannen',
         how:'In der KickerApp: Spiel › „Spiel beitreten“ › <b>Code scannen</b>. Läuft am Tisch schon eine Lobby, bist du dabei, sonst eröffnest du sie.'},
  tour:{p:'turnier', re:/^[A-Za-z0-9]{8}$/, url:/[?&]turnier=([A-Za-z0-9]{8})(?![A-Za-z0-9])/, what:'Turnier-Code', title:'Turnier – zum Anmelden scannen',
         how:'Mit der Handy-Kamera scannen: Die Turnierseite öffnet sich, dort „Anmelden“.'},
  checkin:{p:'ci', re:/^[A-Za-z0-9]{6}$/, url:/[?&]ci=([A-Za-z0-9]{6})(?![A-Za-z0-9])/, what:'Check-in-Code', title:'Einchecken',
         how:'In der KickerApp: Spiel › „Einem Spiel beitreten“ › Code scannen.'}
};
function qrJoinUrl(code, kind){ return location.origin + location.pathname.replace(/index\.html$/, '') + '?' + QR_K[kind || 'lobby'].p + '=' + code }
/* Code aus gescanntem Text: App-Link mit join=/group=, sonst der nackte Code */
function qrParse(t, kind){
  const k = QR_K[kind || 'lobby']; t = String(t || '').trim();
  const m = t.match(k.url); if(m) return m[1];
  t = t.replace(/[\s-]/g, '');
  return k.re.test(t) ? t : null;
}
const QR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="ic"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" fill="none" stroke="currentColor" stroke-width="2"/>'
  + '<path d="M14 14h2v2h-2zM18 14h2v2h-2zM16 16h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" fill="currentColor"/></svg>';
function qrBtn(code, kind){ return '<button class="qrbtn" data-qr="' + esc(code) + '" data-qrk="' + (kind || 'lobby') + '" aria-label="Code als QR-Code zeigen">' + QR_ICON + '</button>' }

async function qrShow(code, kind, label){
  const k = QR_K[kind || 'lobby'];
  let svg;
  try{
    const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
    q.addData(qrJoinUrl(code, kind)); q.make();
    svg = q.createSvgTag({cellSize:8, margin:4, scalable:true});
  }catch(e){ toast('QR-Code konnte nicht erzeugt werden'); return }
  info(k.title, '<div class="qrbig">' + svg + '</div><div class="qrcode-num' + (kind === 'group' ? ' grp' : '') + '">' + esc(label || code) + '</div>'
    + '<p class="dmsg">' + k.how + ' Ohne App geht auch die Handy-Kamera.</p>');
}
document.addEventListener('click', e=>{ const b = e.target.closest('[data-qr]'); if(b){ e.preventDefault(); qrShow(b.dataset.qr, b.dataset.qrk, b.dataset.qrl) } });

/* Kamera öffnen und auf einen Code warten. → Promise<Code|null> */
async function qrScan(kind){
  kind = kind || 'lobby';
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ toast('Kamera hier nicht verfügbar – bitte eintippen'); return null }
  let jsQR;
  try{ jsQR = await qrLoad('js/vendor/jsqr.js', 'jsQR') }catch(e){ toast('Scanner konnte nicht geladen werden'); return null }
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}, audio:false}) }
  catch(e){ toast(e && e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt – bitte eintippen' : 'Kamera nicht verfügbar – bitte eintippen'); return null }
  return new Promise(res=>{
    const o = document.createElement('div');
    o.className = 'qrscan'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Code scannen');
    o.innerHTML = '<video playsinline muted autoplay></video><div class="qrframe"><svg class="qrok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>'
      + '<p class="qrtip">' + (kind === 'group' ? 'QR-Code der Gruppe' : kind === 'checkin' ? 'Check-in-Code der Turnierleitung' : 'QR-Code aus der Lobby oder vom Tisch') + ' in den Rahmen halten</p><button class="big" id="qrCancel">Abbrechen</button>';
    document.body.appendChild(o);
    const v = o.querySelector('video'), c = document.createElement('canvas'), cx = c.getContext('2d', {willReadFrequently:true});
    let done = false, last = 0;
    const end = code=>{ if(done) return; done = true; stream.getTracks().forEach(t=>t.stop()); o.remove(); res(code) };
    /* Treffer: Bild anhalten, Rahmen leuchtet grün mit Haken – erst dann weiter, sonst wirkt das Verschwinden wie ein Grafikfehler */
    const hit = code=>{
      if(done || o.classList.contains('ok')) return;
      try{ v.pause() }catch(e){}
      o.classList.add('ok'); o.querySelector('.qrtip').textContent = 'Erkannt · ' + code;
      try{ navigator.vibrate && navigator.vibrate([25, 40, 25]) }catch(e){}
      if(typeof beep === 'function') try{ beep(1320, .08, .15) }catch(e){}
      setTimeout(()=>end(code), 650);
    };
    o.querySelector('#qrCancel').onclick = ()=>end(null);
    v.srcObject = stream; v.play().catch(()=>{});
    const tick = t=>{
      if(done || o.classList.contains('ok')) return;
      if(t - last > 120 && v.readyState >= 2 && v.videoWidth){
        last = t;
        const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
        cx.drawImage(v, 0, 0, c.width, c.height);
        const r = jsQR(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, {inversionAttempts:'attemptBoth'});
        if(r){
          const code = qrParse(r.data, kind);
          if(code) return hit(code);
          // Beim Beitreten geht auch der QR-Code eines Tisches (v3.50): nur als App-Link, damit kein Gruppen-Code durchrutscht
          const tm = kind === 'lobby' && String(r.data).match(QR_K.table.url);
          if(tm) return hit('T:' + tm[1].toUpperCase());
          // v3.80: Check-in-QR eines Turniers
          const cm = kind === 'lobby' && String(r.data).match(QR_K.checkin.url);
          if(cm) return hit('C:' + cm[1].toUpperCase());
          o.querySelector('.qrtip').textContent = 'Das ist kein ' + QR_K[kind].what;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/* Link mit ?join=CODE: Adresse aufräumen, Code merken, sobald möglich beitreten (nach Anmeldung/Nickname) */
(function(){
  try{
    const u = new URL(location.href), c = u.searchParams.get('join'), g = u.searchParams.get('group'), t = u.searchParams.get('t');
    if(c && /^\d{6}$/.test(c)) sessionStorage.setItem('kt_join', c);
    if(g && /^[A-Za-z0-9]{8}$/.test(g)){ sessionStorage.setItem('kt_group', g);
      try{ localStorage.setItem('kt_group_ls', JSON.stringify({c:g, t:Date.now()})) }catch(e){} }   // v3.78: überlebt Registrierung in anderem Tab/App (48 h)
    if(t && /^[A-Za-z0-9]{8}$/.test(t)) sessionStorage.setItem('kt_table', t.toUpperCase());
    // Über einen QR-Link gekommen: Installations-Hinweis und Einführung nicht jetzt (v3.53)
    if((c && /^\d{6}$/.test(c)) || (g && /^[A-Za-z0-9]{8}$/.test(g)) || (t && /^[A-Za-z0-9]{8}$/.test(t))) sessionStorage.setItem('kt_vialink', '1');
    if(u.searchParams.has('join') || u.searchParams.has('group') || u.searchParams.has('t')){ u.searchParams.delete('join'); u.searchParams.delete('group'); u.searchParams.delete('t'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash) }
  }catch(e){}
})();
const qrKey = kind => kind === 'group' ? 'kt_group' : kind === 'table' ? 'kt_table' : 'kt_join';
function qrPending(kind){
  try{
    const v = sessionStorage.getItem(qrKey(kind)); if(v) return v;
    if(kind === 'group'){   // Einladungslink: auch nach Neuladen/Registrierung noch gültig (48 h)
      const o = JSON.parse(localStorage.getItem('kt_group_ls') || 'null');
      if(o && o.c && Date.now() - o.t < 48 * 3600 * 1000) return o.c;
      if(o) localStorage.removeItem('kt_group_ls');
    }
    return null;
  }catch(e){ return null }
}
function qrPendingClear(kind){ try{ sessionStorage.removeItem(qrKey(kind)); if(kind === 'group') localStorage.removeItem('kt_group_ls') }catch(e){} }
