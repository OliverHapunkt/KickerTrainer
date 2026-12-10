'use strict';
/* ---------- Feedback (v3.63) ----------
   Mehr › Feedback: Idee, Fehler, Lob oder Frage an den Betreiber schicken (RPC send_feedback, nur mit Konto).
   Mitgeschickt werden nur App-Version, Seite (beim Link unten) bzw. zuletzt geöffneter Bereich, Sprache und ob als App installiert – kein Nutzungsverlauf.
   Gelesen wird im Betrieb-Bereich (nur Admin). */
const FB_KINDS = [['idee', 'Idee'], ['fehler', 'Fehler'], ['lob', 'Lob'], ['frage', 'Frage']];
const FB = {last: 'home', busy: false};
const FB_FOOT = true; // Beta-Phase: unten auf jeder Seite ein unauffälliger Link „Feedback zu dieser Seite“. Zum Abschalten auf false setzen.
const FB_PAGES = {home:'Training', chal:'Challenges', stats:'Statistik', settings:'Mehr', play:'Spiel', groups:'Entdecken', rank:'Bilanz', lobby:'Lobby'};

(function(){ // zuletzt geöffneten Bereich merken (ohne „Mehr“ selbst)
  const base = show;
  show = function(id){ if(id !== 'settings') FB.last = id; return base.apply(this, arguments) };
})();

function fbCtx(page){
  return {
    v: KT_VER.v, tab: page ? fbPage(page) : FB.last, lang: navigator.language || '',
    pwa: !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone),
    screen: window.innerWidth + 'x' + window.innerHeight,
    ua: (navigator.userAgent || '').slice(0, 120)
  };
}

async function fbOpen(pre){
  if(!CL || !CL.user){
    if(await ask('Zum Senden brauchst du ein Konto (nur Nickname, ohne E-Mail). Jetzt anlegen?', {ok: 'Zum Konto', cancel: 'Später', title: 'Feedback'})){ setView('profil') }
    return;
  }
  const st = Object.assign({kind: 'idee', text: '', page: null}, pre || {});
  const v = await dlg('<h3 class="dtitle">Feedback</h3>'
    + '<p class="dmsg">Das geht direkt an den Entwickler. Was fehlt, was nervt, was gefällt?</p>'
    + (st.page ? '<p class="fbpage">Betrifft: <b>' + esc(fbPage(st.page)) + '</b></p>' : '')
    + '<div class="fbkinds" role="radiogroup" aria-label="Art">' + FB_KINDS.map(([k, t]) =>
        '<button type="button" role="radio" data-k="' + k + '" aria-checked="' + (k === st.kind) + '" class="' + (k === st.kind ? 'on' : '') + '">' + t + '</button>').join('') + '</div>'
    + '<textarea class="dinput fbtext" maxlength="2000" rows="6" placeholder="Schreib einfach los …">' + esc(st.text) + '</textarea>'
    + '<p class="hint fbhint">Mitgeschickt werden Nickname, App-Version und der zuletzt geöffnete Bereich. Eine Antwort gibt es hier nicht, dafür fehlt der Kontakt. Bitte keine Daten anderer Personen.</p>',
    [{t: 'Senden', v: x => ({kind: x.querySelector('.fbkinds .on').dataset.k, text: x.querySelector('.fbtext').value}), cls: 'primary'},
     {t: 'Abbrechen', v: null, cancel: true}],
    x => {
      x.querySelector('.fbkinds').addEventListener('click', e => {
        const b = e.target.closest('[data-k]'); if(!b) return;
        x.querySelectorAll('.fbkinds button').forEach(y => { const on = y === b; y.classList.toggle('on', on); y.setAttribute('aria-checked', on) });
      });
      setTimeout(() => x.querySelector('.fbtext').focus(), 80);
    });
  if(!v) return;
  const text = v.text.trim();
  if(text.length < 5){ toast('Bitte schreib etwas mehr'); return fbOpen({kind: v.kind, text: v.text, page: st.page}) }
  if(FB.busy) return; FB.busy = true;
  try{
    const {sb} = await pSb();
    const {error} = await sb.rpc('send_feedback', {p_kind: v.kind, p_body: text, p_ctx: fbCtx(st.page)});
    if(error) throw error;
    toast('Danke! Dein Feedback ist angekommen');
  }catch(e){
    FB.busy = false;
    toast(errText(e, 'Nicht gesendet'));
    return fbOpen({kind: v.kind, text: v.text, page: st.page}); // Text nicht verlieren
  }
  FB.busy = false;
}

$('#smFeedback').addEventListener('click', () => fbOpen());

/* Beta: unten auf jeder Seite ein Link; die Seite wird mitgeschickt und im Dialog genannt */
function fbPage(id){
  if(id === 'settings' && typeof SETV !== 'undefined' && SETV) return 'Mehr › ' + (SET_TITLE[SETV] || SETV);
  return FB_PAGES[id] || id;
}
(function(){
  if(!FB_FOOT) return;
  Object.keys(FB_PAGES).forEach(id => {
    const sec = $('#' + id); if(!sec || sec.querySelector('.fbfoot')) return;
    const d = document.createElement('div'); d.className = 'fbfoot';
    d.innerHTML = '<button type="button" class="link">Etwas aufgefallen? Feedback zu dieser Seite</button>';
    d.firstChild.onclick = () => fbOpen({page: id});
    sec.appendChild(d);
  });
})();
