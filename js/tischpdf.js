'use strict';
/* ---------- Bierdeckel als PDF (v3.54) ----------
   Quadratischer Bierdeckel mit abgerundeten Ecken, 107 mm: türkiser Rand, oben „KickerApp“ und worum es geht,
   in der Mitte der QR-Code mit dem Tischnamen, unten „Mit der KickerApp scannen“ und der Weg ohne App. Die PDF entsteht direkt im Gerät (kleiner eigener PDF-Schreiber, nur Vektoren
   und die Standardschriften Helvetica/Courier) – keine Bibliothek, kein Server, funktioniert auch offline.
   Fehlerkorrektur „H“, damit das Namensfeld in der Mitte den Code nicht unlesbar macht. */
const TP_MM = 72 / 25.4, TP_S = 107;   // Seitengröße in mm
const TP_TURQ = [0.122, 0.725, 0.639], TP_DARK = [0.075, 0.502, 0.435], TP_GRAY = [0.33, 0.35, 0.37];

/* Text für PDF (WinAnsi): Sonderzeichen als Oktal, Unbekanntes als „?“ */
function tpEsc(s){
  const map = {'–':0x96, '—':0x97, '›':0x9B, '‹':0x8B, '…':0x85, '„':0x84, '“':0x93, '”':0x94, '‚':0x82, '‘':0x91, '’':0x92, '€':0x80};
  let o = '';
  for(const ch of String(s)){
    let c = map[ch] !== undefined ? map[ch] : ch.charCodeAt(0);
    if(c > 255) c = 63;
    if(ch === '(' || ch === ')' || ch === '\\') o += '\\' + ch;
    else if(c < 32 || c > 126) o += '\\' + c.toString(8).padStart(3, '0');
    else o += ch;
  }
  return o;
}
/* Breite in pt: Arial hat dieselben Maße wie Helvetica – also über die Leinwand messen */
let tpCtx = null;
function tpWidth(s, size, bold, mono){
  if(mono) return String(s).length * 0.6 * size;
  tpCtx = tpCtx || document.createElement('canvas').getContext('2d');
  tpCtx.font = (bold ? 'bold ' : '') + '100px Helvetica, Arial, sans-serif';
  return tpCtx.measureText(String(s)).width / 100 * size;
}

function tpPdf(t, link, qr){
  const P = v => (v * TP_MM).toFixed(2);              // mm → pt
  const Y = v => ((TP_S - v) * TP_MM).toFixed(2);      // von oben gemessen → PDF (unten = 0)
  const col = c => c.map(x=>x.toFixed(3)).join(' ');
  const ops = [];
  const circle = (cx, cy, r) => {
    const k = 0.5523 * r;
    ops.push(P(cx + r) + ' ' + Y(cy) + ' m',
      P(cx + r) + ' ' + Y(cy - k) + ' ' + P(cx + k) + ' ' + Y(cy - r) + ' ' + P(cx) + ' ' + Y(cy - r) + ' c',
      P(cx - k) + ' ' + Y(cy - r) + ' ' + P(cx - r) + ' ' + Y(cy - k) + ' ' + P(cx - r) + ' ' + Y(cy) + ' c',
      P(cx - r) + ' ' + Y(cy + k) + ' ' + P(cx - k) + ' ' + Y(cy + r) + ' ' + P(cx) + ' ' + Y(cy + r) + ' c',
      P(cx + k) + ' ' + Y(cy + r) + ' ' + P(cx + r) + ' ' + Y(cy + k) + ' ' + P(cx + r) + ' ' + Y(cy) + ' c', 'h f');
  };
  const text = (s, y, size, color, font) => {   // zentriert; font F1 fett, F2 normal, F3 Courier
    const w = tpWidth(s, size, font === 'F1', font === 'F3');
    ops.push('BT /' + font + ' ' + size + ' Tf ' + col(color) + ' rg ' + ((TP_S * TP_MM - w) / 2).toFixed(2) + ' ' + Y(y) + ' Td (' + tpEsc(s) + ') Tj ET');
  };
  const rrect = (x, y, w, h, r) => {   // abgerundetes Rechteck, x/y = links oben in mm
    const k = 0.5523 * r;
    ops.push(P(x + r) + ' ' + Y(y) + ' m', P(x + w - r) + ' ' + Y(y) + ' l',
      P(x + w - r + k) + ' ' + Y(y) + ' ' + P(x + w) + ' ' + Y(y + r - k) + ' ' + P(x + w) + ' ' + Y(y + r) + ' c',
      P(x + w) + ' ' + Y(y + h - r) + ' l',
      P(x + w) + ' ' + Y(y + h - r + k) + ' ' + P(x + w - r + k) + ' ' + Y(y + h) + ' ' + P(x + w - r) + ' ' + Y(y + h) + ' c',
      P(x + r) + ' ' + Y(y + h) + ' l',
      P(x + r - k) + ' ' + Y(y + h) + ' ' + P(x) + ' ' + Y(y + h - r + k) + ' ' + P(x) + ' ' + Y(y + h - r) + ' c',
      P(x) + ' ' + Y(y + r) + ' l',
      P(x) + ' ' + Y(y + r - k) + ' ' + P(x + r - k) + ' ' + Y(y) + ' ' + P(x + r) + ' ' + Y(y) + ' c', 'h f');
  };
  const c = TP_S / 2;
  // Quadratischer Deckel mit abgerundeten Ecken: türkiser Rand, weiße Fläche
  ops.push(col(TP_TURQ) + ' rg'); rrect(0.5, 0.5, TP_S - 1, TP_S - 1, 9);
  ops.push('1 1 1 rg'); rrect(4, 4, TP_S - 8, TP_S - 8, 6);
  // Oben: Name und worum es geht – auch für jemanden, der die App nicht kennt
  text('KickerApp', 15.5, 17, TP_DARK, 'F1');
  text('An diesem Kickertisch zählt das Handy mit:', 21.2, 7.5, TP_GRAY, 'F2');
  text('Tore zählen · Spiele speichern · Statistik · Rangliste', 25.8, 8, TP_DARK, 'F1');
  // QR-Code: 46 mm
  const n = qr.getModuleCount(), size = 46, x0 = c - size / 2, y0 = 29, m = size / n;
  ops.push('0.07 0.08 0.09 rg');
  for(let r = 0; r < n; r++) for(let k = 0; k < n; k++) if(qr.isDark(r, k))
    ops.push(P(x0 + k * m) + ' ' + Y(y0 + (r + 1) * m) + ' ' + P(m + 0.02) + ' ' + P(m + 0.02) + ' re');
  ops.push('f');
  // Tischname in der Mitte des Codes (max. ~24 mm breit, sonst kleiner bzw. gekürzt)
  let name = String(t.name || 'Tisch'), fs = 9;
  while(fs > 5.5 && tpWidth(name, fs, true) > 20 * TP_MM) fs -= 0.5;
  while(name.length > 3 && tpWidth(name, fs, true) > 20 * TP_MM) name = name.slice(0, -2) + '…';
  const bw = Math.min(24, tpWidth(name, fs, true) / TP_MM + 4.5), bh = fs * 0.353 + 4.2, cy = y0 + size / 2;
  ops.push(col(TP_TURQ) + ' rg ' + P(c - bw / 2 - 0.6) + ' ' + Y(cy + bh / 2 + 0.6) + ' ' + P(bw + 1.2) + ' ' + P(bh + 1.2) + ' re f');
  ops.push('1 1 1 rg ' + P(c - bw / 2) + ' ' + Y(cy + bh / 2) + ' ' + P(bw) + ' ' + P(bh) + ' re f');
  text(name, cy + fs * 0.353 * 0.36, fs, TP_DARK, 'F1');
  // Unten: was zu tun ist
  text('Mit der KickerApp scannen', 82.5, 11.5, TP_DARK, 'F1');
  text('Noch keine App? Einfach mit der Handy-Kamera scannen –', 88, 7, TP_GRAY, 'F2');
  text('kostenlos, läuft im Browser, ohne App Store.', 91.6, 7, TP_GRAY, 'F2');
  const code = String(t.code || '');
  text('In der App: Spiel › „Spiel beitreten“ › Code scannen · ' + code.slice(0, 4) + ' ' + code.slice(4), 97.5, 6.2, TP_GRAY, 'F2');

  const stream = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + P(TP_S) + ' ' + P(TP_S) + '] /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Title (' + tpEsc('KickerApp – ' + (t.name || 'Tisch')) + ') /Creator (KickerApp) >>'
  ];
  let pdf = '%PDF-1.4\n', offs = [];
  objs.forEach((o, i)=>{ offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n' });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(o=>String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info 8 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return pdf;   // nur ASCII – Länge = Bytes
}

/* PDF bauen und ausgeben: auf dem Handy übers Teilen-Menü (Drucken, In Dateien sichern), sonst als Download */
async function tqCoaster(t){
  try{
    const lib = await qrLoad('js/vendor/qrcode.js', 'qrcode');
    const link = qrJoinUrl(t.code, 'table');
    const q = lib(0, 'H'); q.addData(link); q.make();
    const pdf = tpPdf(t, link, q);
    const base = String(t.name || 'Tisch').replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/Ä/g,'Ae').replace(/Ö/g,'Oe').replace(/Ü/g,'Ue').replace(/ß/g,'ss')
      .replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'Tisch';
    const fname = 'KickerApp-Tisch-' + base + '.pdf';
    const blob = new Blob([pdf], {type:'application/pdf'});
    window.__lastCoaster = pdf;   // für die Tests
    const file = typeof File === 'function' ? new File([blob], fname, {type:'application/pdf'}) : null;
    if(file && navigator.canShare && navigator.canShare({files:[file]})){
      try{ await navigator.share({files:[file], title:'Bierdeckel ' + (t.name || '')}); return }
      catch(e){ if(e && e.name === 'AbortError') return }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href), 30e3);
  }catch(e){ toast('PDF konnte nicht erstellt werden') }
}
