'use strict';
/* ---------- QR-Code für den Lobby-Code (v3.45) ----------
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
function qrJoinUrl(code){ return location.origin + location.pathname.replace(/index\.html$/, '') + '?join=' + code }
/* Code aus gescanntem Text: Link mit join=…, sonst genau sechs Ziffern */
function qrParse(t){
  t = String(t || '').trim();
  const m = t.match(/[?&]join=(\d{6})(?!\d)/); if(m) return m[1];
  return /^\d{6}$/.test(t) ? t : null;
}
const QR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="ic"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" fill="none" stroke="currentColor" stroke-width="2"/>'
  + '<path d="M14 14h2v2h-2zM18 14h2v2h-2zM16 16h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" fill="currentColor"/></svg>';
function qrBtn(code){ return '<button class="qrbtn" data-qr="' + esc(code) + '" aria-label="Code als QR-Code zeigen">' + QR_ICON + '</button>' }

async function qrShow(code){
  let svg;
  try{
    const q = (await qrLoad('js/vendor/qrcode.js', 'qrcode'))(0, 'M');
    q.addData(qrJoinUrl(code)); q.make();
    svg = q.createSvgTag({cellSize:8, margin:4, scalable:true});
  }catch(e){ toast('QR-Code konnte nicht erzeugt werden'); return }
  info('Zum Beitreten scannen', '<div class="qrbig">' + svg + '</div><div class="qrcode-num">' + esc(code) + '</div>'
    + '<p class="dmsg">In der KickerApp: Spiel › „Einem Spiel beitreten“ › <b>Code scannen</b>. Ohne App geht auch die Handy-Kamera.</p>');
}
document.addEventListener('click', e=>{ const b = e.target.closest('[data-qr]'); if(b){ e.preventDefault(); qrShow(b.dataset.qr) } });

/* Kamera öffnen und auf einen Lobby-Code warten. → Promise<Code|null> */
async function qrScan(){
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ toast('Kamera hier nicht verfügbar – bitte eintippen'); return null }
  let jsQR;
  try{ jsQR = await qrLoad('js/vendor/jsqr.js', 'jsQR') }catch(e){ toast('Scanner konnte nicht geladen werden'); return null }
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}, audio:false}) }
  catch(e){ toast(e && e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt – bitte eintippen' : 'Kamera nicht verfügbar – bitte eintippen'); return null }
  return new Promise(res=>{
    const o = document.createElement('div');
    o.className = 'qrscan'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Code scannen');
    o.innerHTML = '<video playsinline muted autoplay></video><div class="qrframe"></div>'
      + '<p class="qrtip">QR-Code vom Host-Handy in den Rahmen halten</p><button class="big" id="qrCancel">Abbrechen</button>';
    document.body.appendChild(o);
    const v = o.querySelector('video'), c = document.createElement('canvas'), cx = c.getContext('2d', {willReadFrequently:true});
    let done = false, last = 0;
    const end = code=>{ if(done) return; done = true; stream.getTracks().forEach(t=>t.stop()); o.remove(); res(code) };
    o.querySelector('#qrCancel').onclick = ()=>end(null);
    v.srcObject = stream; v.play().catch(()=>{});
    const tick = t=>{
      if(done) return;
      if(t - last > 120 && v.readyState >= 2 && v.videoWidth){
        last = t;
        const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
        cx.drawImage(v, 0, 0, c.width, c.height);
        const r = jsQR(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, {inversionAttempts:'attemptBoth'});
        if(r){
          const code = qrParse(r.data);
          if(code){ try{ navigator.vibrate && navigator.vibrate(30) }catch(e){} return end(code) }
          o.querySelector('.qrtip').textContent = 'Das ist kein Lobby-Code';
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
    const u = new URL(location.href), c = u.searchParams.get('join');
    if(c && /^\d{6}$/.test(c)) sessionStorage.setItem('kt_join', c);
    if(u.searchParams.has('join')){ u.searchParams.delete('join'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash) }
  }catch(e){}
})();
function qrPending(){ try{ return sessionStorage.getItem('kt_join') }catch(e){ return null } }
function qrPendingClear(){ try{ sessionStorage.removeItem('kt_join') }catch(e){} }
