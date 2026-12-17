// Ortak arayüz parçaları
import { html, useState, useEffect, useRef } from '../vendor/preact-htm.js';
import { SUBE_RENK, DURUMLAR, gercekDurum, basHarf, urunBul, sayiOku } from './temel.js?v=43';

const IKON = {
  ev: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  arti: '<path d="M12 5v14M5 12h14"/>',
  eksi: '<path d="M5 12h14"/>',
  ara: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  kapat: '<path d="M18 6 6 18M6 6l12 12"/>',
  liste: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  kisiler: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  kutu: '<path d="m21 8-9-5-9 5v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  ayar: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  uyari: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  bilgi: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  onay: '<path d="M20 6 9 17l-5-5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  kopya: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  telefon: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  mesaj: '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/>',
  dis: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  cop: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  yukle: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  indir: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  goz: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
  saat: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  kalkan: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  yenile: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M3 21v-5h5"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  sag: '<path d="m9 18 6-6-6-6"/>',
  sol: '<path d="m15 18-6-6 6-6"/>',
  asagi: '<path d="m6 9 6 6 6-6"/>',
  degistir: '<path d="m17 1 4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
  kilit: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  kalem: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  tablo: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  bayrak: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  kamyon: '<path d="M1 3h15v13H1zM16 8h4l3 3v5h-7"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
  anahtar: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  magaza: '<path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6"/>',
  grafik: '<path d="M12 20V10M18 20V4M6 20v-4"/>',
  etiket: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  yuzde: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  takvim: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  nakit: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  kart: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  parcali: '<path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  // açık hesap (kapora): cüzdan
  acik: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  // Siemens online (müşteri Siemens'in ödeme linkiyle öder): küre
  online: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  // ürün grupları (fiyat listesi kutucukları)
  'k-tumu': '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  'k-buzdolabi': '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M6 10h12M9 5.3v2.2M9 12.8v3.2"/>',
  'k-dondurucu': '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M12 8.5v7M9 10.2l6 3.6M15 10.2l-6 3.6"/>',
  'k-camasir': '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7h16M7 4.8h.01M10 4.8h.01"/><circle cx="12" cy="14.2" r="4.4"/><path d="M9.6 14.6c.9-.7 1.8-.7 2.6 0s1.7.7 2.2 0"/>',
  'k-kurutma': '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7h16M7 4.8h.01M17 4.8h.01"/><circle cx="12" cy="14.2" r="4.4"/><path d="M10.6 12.4c.6.5.6 1.3 0 1.8s-.6 1.3 0 1.8M13.4 12.4c.6.5.6 1.3 0 1.8s-.6 1.3 0 1.8"/>',
  'k-bulasik': '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M4 7h16M7 4.8h.01M9.5 9.8h5M8 13v5.5M10.7 13v5.5M13.3 13v5.5M16 13v5.5"/>',
  'k-firin': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18M6.5 5.5h.01M9.5 5.5h.01M17.5 5.5h-3"/><rect x="6.5" y="11" width="11" height="6.8" rx="1"/>',
  'k-ocak': '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="8.5" cy="8.5" r="2.6"/><circle cx="15.5" cy="8.5" r="2"/><circle cx="8.5" cy="15.5" r="2"/><circle cx="15.5" cy="15.5" r="2.6"/>',
  'k-davlumbaz': '<path d="M10 2.5h4V9h-4zM10 9 4 15.5h16L14 9"/><rect x="3.5" y="15.5" width="17" height="2.6" rx=".8"/><path d="M8 21.2h.01M12 21.2h.01M16 21.2h.01"/>',
  'k-kahve': '<path d="M4 9.5h12v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.2c-.6.8-.6 1.7 0 2.6M12 3.2c-.6.8-.6 1.7 0 2.6M3 21.5h14"/>',
  'k-supurge': '<path d="M17.5 2.8 10.6 17.5M15.4 3h4.2"/><circle cx="14.2" cy="9.8" r="2.3"/><rect x="4" y="17.5" width="12" height="3.6" rx="1.8"/>',
  'k-set': '<path d="m12 2.8 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>',
  'k-mikrodalga': '<rect x="2.5" y="5" width="19" height="14" rx="2"/><rect x="5" y="8" width="10" height="8" rx="1"/><path d="M18 8.5v1M18 12.5v3"/>',
  'k-klima': '<rect x="2.5" y="4" width="19" height="8.5" rx="2"/><path d="M5.5 9.5h13M8 15.5c0 1.5-1 2-1 3.5M12 15.5v4.5M16 15.5c0 1.5 1 2 1 3.5"/>',
  'k-sebil': '<path d="M9.5 2.5h5v1.6l1.5 1.6V10h-8V5.7l1.5-1.6z"/><rect x="6" y="10" width="12" height="11.5" rx="1.6"/><path d="M10 13.5h4M12 13.5v2.5"/>',
  'k-cekmece': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M9.5 8h5M9.5 16h5"/>',
  'k-aksesuar': '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5l3 3 5.8-5.8a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.6-.4-.4-2.6z"/>',
};
// ürün grubu adından kutucuk ikonu (dinamik listedeki gruplar da: "Ankastre cool", "Klima"...)
export function kategoriIkon(kat) {
  const k = String(kat || '').toLocaleLowerCase('tr-TR');
  const es = [['dondurucu', 'k-dondurucu'], ['buzdolab', 'k-buzdolabi'], ['cool', 'k-buzdolabi'], ['soğutucu', 'k-buzdolabi'], ['çamaşır', 'k-camasir'], ['kurutma', 'k-kurutma'],
    ['bulaşık', 'k-bulasik'], ['mikrodalga', 'k-mikrodalga'], ['fırın', 'k-firin'], ['ocak', 'k-ocak'], ['davlumbaz', 'k-davlumbaz'], ['aspiratör', 'k-davlumbaz'],
    ['kahve', 'k-kahve'], ['süpürge', 'k-supurge'], ['klima', 'k-klima'], ['sebil', 'k-sebil'], ['çekmece', 'k-cekmece'], ['aksesuar', 'k-aksesuar'], ['set', 'k-set']];
  const m = es.find(([a]) => k.includes(a));
  return m ? m[1] : 'kutu';
}
export function Ikon({ ad, boyut = 18, sinif = '', kalinlik = 2 }) {
  return html`<svg class=${'ikon ' + sinif} width=${boyut} height=${boyut} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${kalinlik} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: IKON[ad] || '' }}></svg>`;
}

// ---------- bildirim ----------
let toastAyarla = null;
export function toast(mesaj, tip = 'ok') { if (toastAyarla) toastAyarla({ mesaj, tip, id: Date.now() }); }
export function Toaster() {
  const [t, set] = useState(null);
  toastAyarla = set;
  useEffect(() => {
    if (!t) return undefined;
    const z = setTimeout(() => set(null), 2800);
    return () => clearTimeout(z);
  }, [t]);
  return t ? html`<div class=${'toast toast-' + t.tip} key=${t.id} role="status">${t.mesaj}</div>` : null;
}

// ---------- modal ----------
export function Modal({ baslik, alt, kapat, children, genislik = 'orta', alttaki }) {
  useEffect(() => {
    const f = (e) => { if (e.key === 'Escape' && kapat) kapat(); };
    addEventListener('keydown', f);
    document.body.classList.add('kilitli');
    return () => { removeEventListener('keydown', f); document.body.classList.remove('kilitli'); };
  }, []);
  return html`<div class="modal-arka" onMouseDown=${(e) => { if (e.target === e.currentTarget && kapat) kapat(); }}>
    <div class=${'modal modal-' + genislik} role="dialog" aria-modal="true">
      ${baslik ? html`<div class="modal-bas"><div><h3>${baslik}</h3>${alt ? html`<p>${alt}</p>` : null}</div>
        ${kapat ? html`<button class="ikon-btn" onClick=${kapat} aria-label="Kapat"><${Ikon} ad="kapat" /></button>` : null}</div>` : null}
      <div class="modal-govde">${children}</div>
      ${alttaki ? html`<div class="modal-alt">${alttaki}</div>` : null}
    </div>
  </div>`;
}

// ---------- küçük parçalar ----------
export function Avatar({ k, boyut = 32 }) {
  const renk = SUBE_RENK[k.sube] || '#148A88';
  return html`<span class="avatar" style=${`width:${boyut}px;height:${boyut}px;background:${renk};font-size:${Math.round(boyut * 0.36)}px`}>${basHarf(k.ad)}</span>`;
}
export function Durum({ t, durum }) {
  const d = DURUMLAR[durum || gercekDurum(t)] || DURUMLAR.taslak;
  return html`<span class=${'durum durum-' + d.renk}>${d.ad}</span>`;
}
export function Sube({ ad }) {
  return html`<span class="sube-etiket"><i style=${'background:' + (SUBE_RENK[ad] || '#999')}></i>${ad}</span>`;
}
export function Anahtar({ acik, degis, etiket, aciklama, kapali }) {
  return html`<label class=${'anahtar' + (kapali ? ' pasif' : '')}>
    <input type="checkbox" checked=${acik} disabled=${kapali} onChange=${(e) => degis(e.target.checked)} />
    <span class="anahtar-iz"></span>
    <span class="anahtar-metin"><b>${etiket}</b>${aciklama ? html`<small>${aciklama}</small>` : null}</span>
  </label>`;
}
export function UrunGorsel({ u, boyut = 56 }) {
  const st = `width:${boyut}px;height:${boyut}px`;
  if (u && u.parcalar && u.parcalar.length) {
    const p = u.parcalar.slice(0, 4).map(urunBul).filter(Boolean);
    return html`<div class="ugorsel ugorsel-set" style=${st}>${p.map((x) => html`<img src=${x.gorsel} alt="" loading="lazy" />`)}</div>`;
  }
  return html`<div class="ugorsel" style=${st}>${u && u.gorsel ? html`<img src=${u.gorsel} alt="" loading="lazy" />` : html`<span>${String((u && u.kod) || '?').slice(0, 3)}</span>`}</div>`;
}
export function Adet({ deger, degis }) {
  return html`<div class="adet">
    <button onClick=${() => degis(Math.max(1, deger - 1))} aria-label="Azalt"><${Ikon} ad="eksi" boyut=${15} /></button>
    <span>${deger}</span>
    <button onClick=${() => degis(Math.min(99, deger + 1))} aria-label="Arttır"><${Ikon} ad="arti" boyut=${15} /></button>
  </div>`;
}
const isFmt = (x) => String(Math.round((x || 0) * 100) / 100).replace('.', ',').replace('-', '−');
// enAz < 0 ise eksi yazılabilir (kâr: −10 = maliyetin %10 altı); telefonda eksi tuşu için tam klavye açılır
export function IskontoGirdi({ deger, degis, kucuk, enFazla = 60, enAz = 0, ad = 'İskonto' }) {
  const [metin, setMetin] = useState(isFmt(deger));
  const ref = useRef(null);
  useEffect(() => {
    const n = sayiOku(metin);
    if (Math.abs((isNaN(n) ? 0 : n) - (deger || 0)) > 1e-9) setMetin(isFmt(deger));
  }, [deger]);
  const yaz = (e) => {
    const eksi = enAz < 0 && /^\s*[-−]/.test(e.target.value);
    const v = (eksi ? '-' : '') + e.target.value.replace(/[^\d.,]/g, '').slice(0, 5);
    setMetin(v);
    const n = sayiOku(v);
    if (!isNaN(n)) degis(Math.max(enAz, Math.min(enFazla, n)));
    else if (v === '') degis(0);
  };
  return html`<label class=${'isk' + (kucuk ? ' kucuk' : '') + (ad !== 'İskonto' ? ' kar' : '')} title=${ad + ' oranı'}>
    <b>%</b><input ref=${ref} inputmode=${enAz < 0 ? 'text' : 'decimal'} value=${metin} onInput=${yaz} onFocus=${(e) => e.target.select()}
      onBlur=${() => setMetin(isFmt(deger))} aria-label=${ad + ' yüzdesi'} />
  </label>`;
}
export function Bos({ ikon = 'liste', baslik, metin, children }) {
  return html`<div class="bos"><${Ikon} ad=${ikon} boyut=${36} /><h3>${baslik}</h3>${metin ? html`<p>${metin}</p>` : null}${children}</div>`;
}
export async function panoyaKopyala(metin) {
  try { await navigator.clipboard.writeText(metin); return true; } catch (e) {
    const t = document.createElement('textarea');
    t.value = metin; document.body.appendChild(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (er) { ok = false; }
    t.remove();
    return ok;
  }
}
export function disTiklama(ref, kapat, aktif = true) {
  useEffect(() => {
    if (!aktif) return undefined;
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) kapat(); };
    document.addEventListener('mousedown', f);
    document.addEventListener('touchstart', f);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('touchstart', f); };
  }, [aktif]);
}
