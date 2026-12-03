/* ---------- App teilen (v3.29) ----------
   Fester QR-Code für die Adresse der App, einmal erzeugt (Version 4, Fehlerkorrektur M) –
   kein Generator zur Laufzeit, funktioniert offline. Ändert sich die Adresse, muss das Bild neu erzeugt werden. */
const APP_URL='https://oliverhapunkt.github.io/KickerTrainer/';
const APP_QR={n:33,d:'M0 0h7v1h-7zM9 0h1v1h-1zM11 0h2v1h-2zM16 0h1v1h-1zM18 0h2v1h-2zM21 0h3v1h-3zM26 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM9 1h1v1h-1zM15 1h1v1h-1zM18 1h1v1h-1zM26 1h1v1h-1zM32 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM8 2h1v1h-1zM10 2h3v1h-3zM14 2h1v1h-1zM16 2h1v1h-1zM20 2h2v1h-2zM26 2h1v1h-1zM28 2h3v1h-3zM32 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h2v1h-2zM12 3h1v1h-1zM18 3h1v1h-1zM26 3h1v1h-1zM28 3h3v1h-3zM32 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h2v1h-2zM12 4h6v1h-6zM20 4h2v1h-2zM23 4h1v1h-1zM26 4h1v1h-1zM28 4h3v1h-3zM32 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM11 5h2v1h-2zM17 5h1v1h-1zM19 5h1v1h-1zM26 5h1v1h-1zM32 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h1v1h-1zM20 6h1v1h-1zM22 6h1v1h-1zM24 6h1v1h-1zM26 6h7v1h-7zM8 7h5v1h-5zM14 7h1v1h-1zM16 7h1v1h-1zM18 7h4v1h-4zM0 8h1v1h-1zM2 8h5v1h-5zM9 8h3v1h-3zM13 8h2v1h-2zM17 8h1v1h-1zM19 8h2v1h-2zM22 8h1v1h-1zM24 8h1v1h-1zM26 8h5v1h-5zM2 9h1v1h-1zM5 9h1v1h-1zM7 9h5v1h-5zM13 9h1v1h-1zM17 9h4v1h-4zM23 9h1v1h-1zM26 9h2v1h-2zM29 9h2v1h-2zM32 9h1v1h-1zM0 10h1v1h-1zM4 10h3v1h-3zM8 10h3v1h-3zM12 10h4v1h-4zM17 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h2v1h-2zM28 10h1v1h-1zM30 10h2v1h-2zM4 11h1v1h-1zM7 11h1v1h-1zM9 11h1v1h-1zM12 11h2v1h-2zM17 11h3v1h-3zM21 11h3v1h-3zM28 11h5v1h-5zM0 12h1v1h-1zM2 12h1v1h-1zM4 12h5v1h-5zM12 12h1v1h-1zM14 12h3v1h-3zM19 12h3v1h-3zM24 12h2v1h-2zM29 12h1v1h-1zM32 12h1v1h-1zM0 13h2v1h-2zM3 13h3v1h-3zM7 13h1v1h-1zM10 13h1v1h-1zM12 13h1v1h-1zM15 13h1v1h-1zM18 13h1v1h-1zM23 13h1v1h-1zM25 13h2v1h-2zM31 13h2v1h-2zM0 14h2v1h-2zM6 14h2v1h-2zM9 14h1v1h-1zM11 14h3v1h-3zM15 14h3v1h-3zM20 14h2v1h-2zM24 14h8v1h-8zM0 15h1v1h-1zM3 15h1v1h-1zM8 15h1v1h-1zM13 15h1v1h-1zM15 15h1v1h-1zM21 15h1v1h-1zM23 15h1v1h-1zM25 15h3v1h-3zM29 15h2v1h-2zM3 16h6v1h-6zM11 16h1v1h-1zM13 16h1v1h-1zM15 16h1v1h-1zM17 16h1v1h-1zM22 16h2v1h-2zM25 16h1v1h-1zM27 16h2v1h-2zM32 16h1v1h-1zM1 17h3v1h-3zM8 17h3v1h-3zM12 17h2v1h-2zM16 17h1v1h-1zM18 17h4v1h-4zM23 17h1v1h-1zM26 17h2v1h-2zM29 17h2v1h-2zM0 18h1v1h-1zM2 18h1v1h-1zM5 18h2v1h-2zM8 18h1v1h-1zM11 18h1v1h-1zM13 18h1v1h-1zM15 18h2v1h-2zM18 18h1v1h-1zM21 18h1v1h-1zM27 18h2v1h-2zM30 18h2v1h-2zM0 19h1v1h-1zM2 19h1v1h-1zM7 19h1v1h-1zM9 19h1v1h-1zM11 19h1v1h-1zM13 19h1v1h-1zM15 19h2v1h-2zM19 19h3v1h-3zM24 19h1v1h-1zM26 19h7v1h-7zM0 20h1v1h-1zM3 20h2v1h-2zM6 20h3v1h-3zM10 20h3v1h-3zM14 20h2v1h-2zM18 20h2v1h-2zM21 20h1v1h-1zM23 20h3v1h-3zM28 20h2v1h-2zM31 20h2v1h-2zM0 21h2v1h-2zM4 21h2v1h-2zM7 21h1v1h-1zM9 21h2v1h-2zM13 21h1v1h-1zM15 21h3v1h-3zM20 21h2v1h-2zM23 21h1v1h-1zM26 21h1v1h-1zM30 21h1v1h-1zM32 21h1v1h-1zM0 22h1v1h-1zM3 22h2v1h-2zM6 22h3v1h-3zM13 22h1v1h-1zM18 22h2v1h-2zM21 22h1v1h-1zM25 22h2v1h-2zM29 22h1v1h-1zM31 22h1v1h-1zM0 23h1v1h-1zM3 23h1v1h-1zM10 23h3v1h-3zM14 23h1v1h-1zM16 23h1v1h-1zM19 23h4v1h-4zM24 23h3v1h-3zM29 23h2v1h-2zM32 23h1v1h-1zM0 24h1v1h-1zM2 24h3v1h-3zM6 24h3v1h-3zM10 24h2v1h-2zM13 24h1v1h-1zM16 24h2v1h-2zM19 24h1v1h-1zM22 24h7v1h-7zM31 24h2v1h-2zM8 25h1v1h-1zM10 25h2v1h-2zM14 25h1v1h-1zM16 25h2v1h-2zM19 25h2v1h-2zM22 25h1v1h-1zM24 25h1v1h-1zM28 25h1v1h-1zM30 25h1v1h-1zM32 25h1v1h-1zM0 26h7v1h-7zM9 26h3v1h-3zM14 26h2v1h-2zM17 26h1v1h-1zM20 26h1v1h-1zM22 26h3v1h-3zM26 26h1v1h-1zM28 26h1v1h-1zM30 26h1v1h-1zM0 27h1v1h-1zM6 27h1v1h-1zM8 27h2v1h-2zM12 27h4v1h-4zM17 27h2v1h-2zM20 27h1v1h-1zM23 27h2v1h-2zM28 27h5v1h-5zM0 28h1v1h-1zM2 28h3v1h-3zM6 28h1v1h-1zM8 28h1v1h-1zM10 28h1v1h-1zM13 28h1v1h-1zM16 28h1v1h-1zM20 28h3v1h-3zM24 28h6v1h-6zM31 28h2v1h-2zM0 29h1v1h-1zM2 29h3v1h-3zM6 29h1v1h-1zM8 29h2v1h-2zM11 29h1v1h-1zM14 29h2v1h-2zM18 29h1v1h-1zM21 29h1v1h-1zM24 29h2v1h-2zM28 29h1v1h-1zM32 29h1v1h-1zM0 30h1v1h-1zM2 30h3v1h-3zM6 30h1v1h-1zM8 30h2v1h-2zM11 30h1v1h-1zM15 30h2v1h-2zM20 30h2v1h-2zM23 30h1v1h-1zM26 30h2v1h-2zM29 30h1v1h-1zM0 31h1v1h-1zM6 31h1v1h-1zM11 31h5v1h-5zM18 31h1v1h-1zM21 31h1v1h-1zM28 31h3v1h-3zM0 32h7v1h-7zM8 32h1v1h-1zM10 32h1v1h-1zM14 32h2v1h-2zM17 32h1v1h-1zM20 32h1v1h-1zM22 32h4v1h-4zM27 32h1v1h-1zM31 32h1v1h-1z'};
function appQrSvg(){
  const b=4,s=APP_QR.n+2*b;
  return '<svg viewBox="0 0 '+s+' '+s+'" role="img" aria-label="QR-Code zur App" shape-rendering="crispEdges" style="width:100%;height:auto;display:block">'
    +'<rect width="'+s+'" height="'+s+'" fill="#fff"/><path transform="translate('+b+' '+b+')" d="'+APP_QR.d+'" fill="#000"/></svg>';
}
function appShareCard(){
  return '<div class="card" data-grp="hilfe"><h2>App teilen</h2>'
    +'<div class="qrbox" id="appQr">'+appQrSvg()+'</div>'
    +'<p class="hint" style="text-align:center">Mit der Kamera scannen. Dann „Zum Home-Bildschirm“, damit sie wie eine App läuft.</p>'
    +'<button class="big" id="btnShareApp">Link teilen</button></div>';
}
async function shareApp(){
  try{
    if(navigator.share){ await navigator.share({title:'KickerTrainer',text:'KickerTrainer – Tischfußball trainieren und zählen',url:APP_URL}); return }
    await navigator.clipboard.writeText(APP_URL); toast('Link kopiert');
  }catch(e){ if(e&&e.name==='AbortError') return; toast('Link: '+APP_URL) }
}

/* Teilen-Symbol oben rechts auf allen Tab-Seiten: öffnet den QR-Code zum Weitergeben der App.
   Nicht auf Zähl-, Lobby- und Übungsbildschirmen – dort darf nichts versehentlich aufgehen. */
function appShareDialog(){
  return dlg('<h3 class="dtitle">App weitergeben</h3><div class="qrbox">'+appQrSvg()+'</div>'
    +'<p class="dmsg" style="text-align:center">Mit der Kamera scannen. Dann „Zum Home-Bildschirm“, damit sie wie eine App läuft.</p>',
    [{t:'Link teilen',v:()=>{shareApp();return true},cls:'primary',primary:true},{t:'Schließen',v:false,cancel:true}]);
}
function initShareButtons(){
  ['home','chal','stats','settings','play','groups','rank'].forEach(id=>{
    const h=document.querySelector('#'+id+' > header.ptitle'); if(!h||h.querySelector('.sharebtn')) return;
    const b=document.createElement('button'); b.type='button'; b.className='sharebtn'; b.setAttribute('aria-label','App teilen');
    const q=document.createElement('button'); q.type='button'; q.className='sharebtn helpbtn'; q.setAttribute('aria-label','Hilfe zu diesem Reiter');
    q.textContent='?'; q.onclick=()=>helpDialog(id); h.appendChild(q);
    b.innerHTML=icon('share'); b.onclick=appShareDialog; h.appendChild(b);
  });
}
initShareButtons();
