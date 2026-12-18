// Siemens Alsancak · Teklif Sistemi — kart oranları (v45, 17 Ara 2026; yalnız yönetici, Yönetim sayfası).
// Taksit ve tek çekim oranları koddan (js/taksit.js) veritabanına geçti: Şeref her ay aylık dinamik listenin "<AY> BANKA ORANLARI"
// sayfasından doldurur (liste.js oranOku; kurallar Saturday'in eski aracı banka_oranlari.py ile aynı) ya da elle girer. Kayıt
// taksit_kaydet ile (ayar 'taksit'); "Önceki oranlara dön" bir adım geri alır (taksit_geri). Müşteri sayfasındaki ödeme tablosu,
// yeni teklifteki tablo ve kartla satış tutarı bu oranlarla hesaplanır; kaydedilmiş satışların tutarı değişmez. Aylık liste
// yüklenirken dosyadaki oranlar da önerilir (yukle.js).
import { html, useState, useRef } from '../vendor/preact-htm.js';
import { useDb, tarih, saat, taksitOranlari, taksitKaydet, taksitGeri, TAKSIT_VARSAYILAN } from './temel.js?v=46';
import { Ikon, toast } from './ui.js?v=46';

const oranVar = (x) => x != null && x !== '' && Number.isFinite(Number(x));
// 0.05389 → "5,389" (yüzde, en çok 4 basamak)
export const yuzdeYaz = (x) => (oranVar(x) ? (Number(x) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 4, useGrouping: false }) : '');
// "5,389" ya da "%5.389" → 0.05389; boş → null; okunamazsa NaN
export const yuzdeOku = (s) => {
  const t = String(s ?? '').trim().replace(/^%\s*|\s*%$/g, '').replace(',', '.');
  if (!t) return null;
  return /^\d{1,3}(\.\d{1,6})?$/.test(t) ? Number((Number(t) / 100).toFixed(6)) : NaN;
};
const ayniOran = (x, y) => (oranVar(x) ? Number(x) : null) === (oranVar(y) ? Number(y) : null);
const hucreSayisi = (p) => (oranVar(p.tek) ? 1 : 0) + Object.values(p.oranlar || {}).filter(oranVar).length;
// iki oran tablosu arasında değişen oran sayısı (kart programları adıyla eşlenir; eklenen ya da çıkan programın bütün oranları sayılır)
export function oranFarki(a, b) {
  let n = (ayniOran(a.tekCekim, b.tekCekim) ? 0 : 1) + (ayniOran(a.debit, b.debit) ? 0 : 1);
  const am = new Map((a.programlar || []).map((p) => [p.ad, p]));
  const bm = new Map((b.programlar || []).map((p) => [p.ad, p]));
  for (const ad of new Set([...am.keys(), ...bm.keys()])) {
    const x = am.get(ad), y = bm.get(ad);
    if (!x || !y) { n += Math.max(1, hucreSayisi(x || y)); continue; }
    if ((x.banka || '') !== (y.banka || '')) n++;
    if (!ayniOran(x.tek, y.tek)) n++;
    for (const k of new Set([...Object.keys(x.oranlar || {}), ...Object.keys(y.oranlar || {})])) if (!ayniOran(x.oranlar[k], y.oranlar[k])) n++;
  }
  return n;
}
// dosyadan okunan oranlar (liste.js oranOku) → kaydedilecek tablo; genel tek çekim dosyada yoktur, şu anki kalır
export const dosyaOranlari = (o, ay, simdiki) => ({
  ay, tekCekim: simdiki.tekCekim,
  ...(o.debit != null ? { debit: o.debit } : oranVar(simdiki.debit) ? { debit: Number(simdiki.debit) } : {}),
  programlar: o.programlar,
});

// tabloda her zaman görünen taksit sütunları; dosyada ya da kayıtta başka sayı varsa o da eklenir
const SUTUNLAR = [2, 3, 4, 5, 6, 7, 8, 9];
const sutunlar = (programlar) => [...new Set([...SUTUNLAR, ...programlar.flatMap((p) => Object.keys(p.oranlar || {}).map(Number))])]
  .filter((n) => Number.isInteger(n) && n >= 2).sort((a, b) => a - b);
let yeniSatir = 0;
// düzenleme taslağı: girdiler yazı olarak tutulur (yazarken biçim bozulmasın)
const taslakKur = (t) => ({
  ay: t.ay || '', tekCekim: yuzdeYaz(t.tekCekim), debit: yuzdeYaz(t.debit),
  programlar: (t.programlar || []).map((p) => ({ k: 's' + ++yeniSatir, ad: p.ad || '', banka: p.banka || '', tek: yuzdeYaz(p.tek),
    oranlar: Object.fromEntries(Object.entries(p.oranlar || {}).map(([n, v]) => [n, yuzdeYaz(v)])) })),
});
// taslak → kaydedilecek oranlar ve hatalar (anahtar: ay, tekCekim, debit, genel, '<satır>:ad', '<satır>:banka', '<satır>:tek', '<satır>:<n>');
// kurallar veritabanındaki taksit_kaydet ile aynı
function taslakOku(t) {
  const hata = {};
  const ay = t.ay.trim();
  if (!ay) hata.ay = 'Ayı yazın (ör. Ocak 2027)';
  else if (ay.length > 40) hata.ay = 'En çok 40 harf';
  const tekCekim = yuzdeOku(t.tekCekim);
  if (Number.isNaN(tekCekim)) hata.tekCekim = 'Oranı sayıyla yazın (ör. 4,25)';
  else if (tekCekim == null || !(tekCekim >= 0 && tekCekim < 0.2)) hata.tekCekim = '%0 ile %20 arasında bir oran yazın';
  const debit = yuzdeOku(t.debit);
  if (Number.isNaN(debit)) hata.debit = 'Oranı sayıyla yazın (ör. 1,092) ya da boş bırakın';
  else if (debit != null && !(debit >= 0 && debit < 0.05)) hata.debit = '%0 ile %5 arasında bir oran yazın ya da boş bırakın';
  const adlar = new Set();
  const programlar = t.programlar.map((p, i) => {
    const ad = p.ad.trim(), anahtar = ad.toLocaleLowerCase('tr-TR');
    if (!ad) hata[i + ':ad'] = 'Kart programının adını yazın';
    else if (ad.length > 40) hata[i + ':ad'] = 'Ad en çok 40 harf';
    else if (adlar.has(anahtar)) hata[i + ':ad'] = 'Bu ad iki kez yazılmış';
    adlar.add(anahtar);
    if (p.banka.trim().length > 40) hata[i + ':banka'] = 'Banka adı en çok 40 harf';
    const tek = yuzdeOku(p.tek);
    if (Number.isNaN(tek)) hata[i + ':tek'] = 'tek çekim oranını sayıyla yazın (ör. 4,059)';
    else if (tek != null && !(tek > 0 && tek < 0.2)) hata[i + ':tek'] = 'tek çekim %0 ile %20 arasında olmalı';
    const oranlar = {};
    Object.keys(p.oranlar).map(Number).sort((a, b) => a - b).forEach((n) => {
      const v = yuzdeOku(p.oranlar[n]);
      if (v == null) return;
      if (Number.isNaN(v)) hata[`${i}:${n}`] = `${n} taksit oranını sayıyla yazın (ör. 5,389)`;
      else if (v >= 0 && v < 0.5) oranlar[n] = v; else hata[`${i}:${n}`] = `${n} taksit %0 ile %50 arasında olmalı`;
    });
    if (!hata[i + ':ad'] && tek == null && !Object.keys(oranlar).length && !Object.keys(hata).some((h) => h.startsWith(i + ':'))) hata[i + ':ad'] = 'En az bir oran girin';
    return { ad, banka: p.banka.trim(), ...(tek != null && !Number.isNaN(tek) ? { tek } : {}), oranlar };
  });
  if (!programlar.length) hata.genel = 'En az bir kart programı olmalı';
  else if (programlar.length > 20) hata.genel = 'En çok 20 kart programı';
  return { hata, veri: { ay, tekCekim, ...(debit != null && !Number.isNaN(debit) ? { debit } : {}), programlar } };
}
// ilk hata, alttaki satırda (telefonda hücrenin açıklaması görünmez): "Bonus: 2 taksit oranını sayıyla yazın"
function ilkHata(hata, taslak) {
  const [a, m] = Object.entries(hata)[0] || [];
  if (!a) return '';
  const r = /^(\d+):/.exec(a);
  if (!r) return m;
  const ad = (taslak.programlar[+r[1]] && taslak.programlar[+r[1]].ad.trim()) || `${+r[1] + 1}. satır`;
  return /:ad$|:banka$/.test(a) ? `${ad}: ${m.charAt(0).toLocaleLowerCase('tr-TR')}${m.slice(1)}` : `${ad}: ${m}`;
}
export function KartOranlari() {
  const db = useDb();
  const kayitli = taksitOranlari();
  const satir = db.taksitSatir || null;
  const [taslak, setTaslak] = useState(null);
  const [dosya, setDosya] = useState(null); // Excel'den doldurulduysa { ad, sayfa, atlanan, debitYok }
  const [bekle, setBekle] = useState(''); // oku, kaydet, geri
  const [geriSor, setGeriSor] = useState(false);
  const girdi = useRef(null);
  // tek adım geri: önceki oranlar varsa onlara, ilk kayıtsa uygulamayla gelen oranlara; geri alınmış satır bir daha geri alınmaz
  const geriVar = !!satir && (!!satir.onceki || !satir.geri);

  const duzenle = () => { setTaslak(taslakKur(kayitli)); setDosya(null); setGeriSor(false); };
  const vazgec = () => { setTaslak(null); setDosya(null); };
  const set = (fn) => setTaslak((t) => { const y = JSON.parse(JSON.stringify(t)); fn(y); return y; });
  const dosyaAl = async (f) => {
    if (!f || bekle) return;
    setBekle('oku');
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Yalnız Excel (.xlsx) dosyası okunur.');
      const L = await import('./liste.js?v=46');
      const r = L.oranOku(await L.xlsxOku(await f.arrayBuffer()));
      if (!r) throw new Error('Bu dosyada "BANKA ORANLARI" sayfası yok. Aylık dinamik listeyi seçin.');
      if (!r.programlar.length) throw new Error(`"${r.sayfa}" sayfasında kart oranı okunamadı. Dosyayı Saturday'e gönderin.`);
      setTaslak(taslakKur(dosyaOranlari(r, L.ayAdi(L.ayBul(f.name, [r.sayfa])), kayitli)));
      setDosya({ ad: f.name, sayfa: r.sayfa, atlanan: r.atlanan, debitYok: r.debit == null });
      setGeriSor(false);
    } catch (e) { toast((e && e.message) || String(e), 'hata'); }
    setBekle('');
    if (girdi.current) girdi.current.value = '';
  };
  const kaydet = async (veri) => {
    if (bekle) return;
    setBekle('kaydet');
    const r = await taksitKaydet({ ...veri, kaynak: dosya ? dosya.ad.slice(0, 200) : 'elle' });
    setBekle('');
    if (r.hata) { toast('Kaydedilemedi: ' + r.hata, 'hata'); return; }
    setTaslak(null); setDosya(null);
    toast(`${veri.ay} kart oranları kaydedildi`);
  };
  const geriAl = async () => {
    if (bekle) return;
    setBekle('geri');
    const r = await taksitGeri();
    setBekle(''); setGeriSor(false);
    if (r.hata) { toast('Geri alınamadı: ' + r.hata, 'hata'); return; }
    toast('Önceki oranlara dönüldü');
  };

  const dosyaGirdi = html`<input ref=${girdi} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="gizli"
    onChange=${(e) => dosyaAl(e.target.files[0])} />`;
  const excelBtn = html`<button class="btn btn-mini" disabled=${!!bekle} onClick=${() => girdi.current && girdi.current.click()}>
    <${Ikon} ad="yukle" boyut=${14} />${bekle === 'oku' ? 'Okunuyor…' : "Excel'den doldur"}</button>`;
  let govde;
  if (taslak) {
    const { hata, veri } = taslakOku(taslak);
    const hataVar = Object.keys(hata).length > 0;
    const fark = hataVar ? null : oranFarki(kayitli, veri);
    const degisiklik = fark > 0 || (!hataVar && veri.ay !== kayitli.ay);
    const sut = sutunlar(taslak.programlar);
    const eski = new Map((kayitli.programlar || []).map((p) => [p.ad, p]));
    const cikan = (kayitli.programlar || []).filter((p) => !veri.programlar.some((x) => x.ad === p.ad)).map((p) => p.ad);
    // hücre kayıtlı orandan farklıysa sarı (yeni program satırının hepsi)
    const degisti = (i, n) => {
      const p = veri.programlar[i], e = eski.get(p.ad);
      const yeni = n === 'tek' ? yuzdeOku(taslak.programlar[i].tek) : yuzdeOku(taslak.programlar[i].oranlar[n]);
      if (Number.isNaN(yeni)) return false;
      return !e ? yeni != null : !ayniOran(n === 'tek' ? e.tek : e.oranlar[n], yeni);
    };
    const ustDegisti = (ad) => (ad === 'ay' ? taslak.ay.trim() !== (kayitli.ay || '') : !Number.isNaN(yuzdeOku(taslak[ad])) && !ayniOran(yuzdeOku(taslak[ad]), kayitli[ad]));
    const ustAlan = (ad, etiket, aciklama, yer) => html`<label class=${'alan' + (hata[ad] ? ' ko-hatali' : ustDegisti(ad) ? ' ko-degisti' : '')}><span>${etiket}</span>
      <input value=${taslak[ad]} inputmode=${ad === 'ay' ? 'text' : 'decimal'} placeholder=${yer} onInput=${(e) => { const v = e.target.value; set((t) => { t[ad] = v; }); }} />
      ${hata[ad] ? html`<small class="hata">${hata[ad]}</small>` : html`<small>${aciklama}</small>`}</label>`;
    govde = html`
      ${dosya ? html`<div class="uyari-satir mavi"><${Ikon} ad="tablo" boyut=${15} /><span><b>${dosya.ad}</b> · ${dosya.sayfa}: ${veri.programlar.length} kart programı okundu.
        Değişen oranlar sarı. Genel tek çekim oranı dosyada yok, aynı kaldı.${dosya.debitYok ? ' Banka kartı (debit) oranı dosyada bulunamadı, eskisi kaldı.' : ''}
        ${dosya.atlanan.length ? ` Alınmayan: ${dosya.atlanan.join('; ')}.` : ''}</span></div>` : null}
      <div class="ko-ust">
        ${ustAlan('ay', 'Oranların ayı', 'Müşteri tablosunda "… banka oranları" diye yazar', 'Ocak 2027')}
        ${ustAlan('tekCekim', 'Genel tek çekim (%)', 'Tek çekim oranı verilmeyen bankada, "Diğer kart"ta ve müşteri tablosunda', '4,25')}
        ${ustAlan('debit', 'Banka kartı (debit) (%)', 'Banka kartıyla ödemede; boşsa komisyon eklenmez', '1,092')}
      </div>
      <div class="ko-kap"><table class="ko-tablo duzenle">
        <thead><tr><th>Kart programı</th><th>Tek çekim</th>${sut.map((n) => html`<th key=${n}>${n} taksit</th>`)}<th aria-label="Sil"></th></tr></thead>
        <tbody>${taslak.programlar.map((p, i) => html`<tr key=${p.k}>
          <td class=${hata[i + ':ad'] || hata[i + ':banka'] ? 'ko-hatali' : ''}>
            <input class="ko-ad" value=${p.ad} placeholder="Program (ör. Bonus)" aria-label="Kart programı" onInput=${(e) => { const v = e.target.value; set((t) => { t.programlar[i].ad = v; }); }} />
            <input class="ko-banka" value=${p.banka} placeholder="Banka" aria-label="Banka" onInput=${(e) => { const v = e.target.value; set((t) => { t.programlar[i].banka = v; }); }} />
            ${hata[i + ':ad'] || hata[i + ':banka'] ? html`<small class="hata">${hata[i + ':ad'] || hata[i + ':banka']}</small>` : null}</td>
          ${['tek', ...sut].map((n) => { const h = hata[`${i}:${n}`]; return html`<td key=${n} class=${h ? 'ko-hatali' : degisti(i, n) ? 'ko-degisti' : ''}>
            <input inputmode="decimal" value=${n === 'tek' ? p.tek : p.oranlar[n] || ''} placeholder=${n === 'tek' ? 'genel' : '—'} title=${h || ''}
              aria-label=${`${p.ad || 'Kart'} ${n === 'tek' ? 'tek çekim' : n + ' taksit'} oranı (%)`}
              onInput=${(e) => { const v = e.target.value; set((t) => { if (n === 'tek') t.programlar[i].tek = v; else t.programlar[i].oranlar[n] = v; }); }} /></td>`; })}
          <td><button class="ikon-btn" title="Kart programını çıkar" aria-label=${(p.ad || 'Kart programını') + ' çıkar'} onClick=${() => set((t) => { t.programlar.splice(i, 1); })}><${Ikon} ad="cop" boyut=${15} /></button></td>
        </tr>`)}</tbody>
      </table></div>
      <div class="ko-satir-ekle"><button class="btn btn-mini" onClick=${() => set((t) => { t.programlar.push({ k: 's' + ++yeniSatir, ad: '', banka: '', tek: '', oranlar: {} }); })}>
        <${Ikon} ad="arti" boyut=${14} />Kart programı ekle</button>
        <small class="soluk">Oranlar yüzde: 5,389 yazın. Tek çekim boşsa genel oran uygulanır; taksit boşsa o taksit o kartta yoktur.</small></div>
      ${hata.genel ? html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${15} /><span>${hata.genel}</span></div>` : null}
      ${cikan.length ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span><b>${cikan.join(', ')}</b> bu tabloda yok: kaydedince müşteri tablosundan ve kart seçiminden çıkar.</span></div>` : null}
      <div class="ko-alt">
        <small class=${hataVar ? 'hata' : 'soluk'}>${hataVar ? 'Kırmızı alanı düzeltin: ' + ilkHata(hata, taslak) : degisiklik ? `${fark ? fark + ' oran değişiyor' : 'Oranlar aynı, yalnız ay değişiyor'}. Kaydedince bütün şubelerde en geç 30 saniyede geçerli olur.` : 'Değişiklik yok.'}</small>
        <span class="ko-eylem">${excelBtn}
          <button class="btn btn-mini" disabled=${!!bekle} onClick=${vazgec}>Vazgeç</button>
          <button class="btn btn-mini btn-ana" disabled=${hataVar || !degisiklik || !!bekle} onClick=${() => kaydet(veri)}><${Ikon} ad="onay" boyut=${14} />${bekle === 'kaydet' ? 'Kaydediliyor…' : 'Kaydet'}</button></span>
      </div>`;
  } else {
    const sut = sutunlar(kayitli.programlar || []);
    const onceki = satir && satir.onceki;
    govde = html`
      <div class="ko-ozet">
        <span><small>Oranlar</small><b>${kayitli.ay || '—'}</b></span>
        <span><small>Genel tek çekim</small><b>%${yuzdeYaz(kayitli.tekCekim)}</b></span>
        <span><small>Banka kartı (debit)</small><b>${oranVar(kayitli.debit) ? '%' + yuzdeYaz(kayitli.debit) : 'komisyon yok'}</b></span>
      </div>
      <div class="ko-kap"><table class="ko-tablo">
        <thead><tr><th>Kart programı</th><th>Tek çekim</th>${sut.map((n) => html`<th key=${n}>${n} taksit</th>`)}</tr></thead>
        <tbody>${(kayitli.programlar || []).map((p) => html`<tr key=${p.ad}><td><b>${p.ad}</b><small>${p.banka || ''}</small></td>
          <td>${oranVar(p.tek) ? '%' + yuzdeYaz(p.tek) : html`<span class="ko-genel" title="Bankanın tek çekim oranı listede yok; genel oran uygulanır">%${yuzdeYaz(kayitli.tekCekim)}*</span>`}</td>
          ${sut.map((n) => html`<td key=${n}>${oranVar(p.oranlar[n]) ? '%' + yuzdeYaz(p.oranlar[n]) : html`<span class="ko-genel">—</span>`}</td>`)}</tr>`)}</tbody>
      </table></div>
      <small class="ko-not">* Bankanın tek çekim oranı yok, genel oran uygulanır. — : o kartta bu taksit yok.</small>
      ${geriSor && geriVar ? html`<div class="uyari-satir kirmizi ly-onay"><${Ikon} ad="uyari" boyut=${15} />
        <span><b>Önceki oranlara dönülsün mü?</b> ${onceki ? `${onceki.ay || 'Önceki'} oranları geri gelir (${onceki.yukleyen || '—'}${onceki.zaman ? ', ' + tarih(onceki.zaman) + ' ' + saat(onceki.zaman) : ''}).` : `Uygulamayla gelen ${TAKSIT_VARSAYILAN.ay} oranları geri gelir.`} Bütün şubelerde en geç 30 saniyede geçerli olur.</span>
        <span class="ly-onay-btn"><button class="btn btn-mini" onClick=${() => setGeriSor(false)}>Vazgeç</button>
          <button class="btn btn-mini btn-tehlike-cizgi" disabled=${!!bekle} onClick=${geriAl}>${bekle === 'geri' ? 'Dönülüyor…' : 'Evet, dön'}</button></span></div>` : null}
      <div class="ko-alt">
        <small class="soluk">${satir ? `Son değişiklik: ${satir.yukleyen || '—'} · ${tarih(satir.zaman)} ${saat(satir.zaman)} · ${satir.geri ? 'önceki oranlara dönüldü' : !satir.kaynak || satir.kaynak === 'elle' ? 'elle girildi' : satir.kaynak}` : 'Uygulamayla gelen oranlar; henüz buradan değiştirilmedi.'}</small>
        <span class="ko-eylem">
          ${geriVar && !geriSor ? html`<button class="btn btn-mini btn-tehlike-cizgi" disabled=${!!bekle} onClick=${() => setGeriSor(true)}><${Ikon} ad="yenile" boyut=${13} />Önceki oranlara dön</button>` : null}
          ${excelBtn}
          <button class="btn btn-mini btn-ana" disabled=${!!bekle} onClick=${duzenle}><${Ikon} ad="kalem" boyut=${14} />Düzenle</button></span>
      </div>`;
  }
  return html`<section class="kart ko" id="kart-oranlari" style="margin-bottom:18px">
    <div class="kart-bas"><div><h3>Kart oranları</h3><small>Müşterinin ödeme tablosu, yeni teklifteki tablo ve kartla satış tutarı bu oranlarla hesaplanır. Aylık dinamik listenin "BANKA ORANLARI" sayfasından doldurabilir ya da elle değiştirebilirsiniz; kaydedilmiş satışların tutarı değişmez.</small></div></div>
    <div class="kart-govde">${govde}${dosyaGirdi}</div>
  </section>`;
}
