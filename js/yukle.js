// Siemens Alsancak · Teklif Sistemi — aylık fiyat listesini yükleme (v44, 17 Ara 2026; yalnız yönetici) ve listeyi CSV indirme.
// Şeref'in aylık dinamik listesi (ÜRÜN FİYAT DETAY sayfası olan Excel) ya da ayrı gelen kahve-süpürge kampanya dosyası. Dosya bu
// bilgisayarda okunur (liste.js; kurallar Saturday'in aylık araçlarıyla aynı), önizlemeden sonra okunan satırlar tek işlemde
// veritabanına yazılır (fiyat_listesi_yukle). Yüklemeden önceki hal saklanır: son yükleme "Geri al" ile bir kez geri alınır.
// v45: aylık listenin "BANKA ORANLARI" sayfasındaki kart oranları şu ankilerden farklıysa "Kart oranlarını da güncelle" önerilir;
// liste yüklenince ayrıca taksit_kaydet ile kaydedilir (geri alınması Yönetim → Kart oranları'nda, liste geri alınınca değişmez).
import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { tl, tlKurus, yuzde, tarih, saat, urunBul, fiyatListesiDurum, fiyatListesiYukle, fiyatListesiGeri, taksitOranlari, taksitKaydet, veri } from './temel.js?v=45';
import { Ikon, Modal, toast } from './ui.js?v=45';
import { oranFarki, dosyaOranlari, yuzdeYaz } from './oranlar.js?v=45';

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const ayYaz = (ay) => { const [y, a] = String(ay || '').split('-').map(Number); return a >= 1 && a <= 12 ? `${AYLAR[a - 1]} ${y}` : String(ay || ''); };
const aySecenek = (ay) => {
  const [y, a] = String(ay).split('-').map(Number);
  return [-2, -1, 0, 1, 2].map((i) => { const t = new Date(y, a - 1 + i, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; });
};
const LISTE_AD = { dinamik: 'Özel fiyat', kampanya: 'Kampanyalı', online: 'Siemens online', ex: 'EX stok', sabit: 'Sabit fiyat', set: 'Set fiyatı' };
const ILK = 40; // ayrıntı tablolarında gösterilen satır
const farkYaz = (f) => (f == null ? '—' : (f > 0 ? '+' : '') + yuzde(f));
const farkSinif = (f) => (f == null ? '' : Math.abs(f) >= 0.3 ? 'kirmizi' : Math.abs(f) >= 0.1 ? 'amber' : 'soluk');
const urunAdi = (kod) => { const u = urunBul(kod); return u && u.ad && u.ad !== kod ? u.ad : ''; };
const fazlasi = (n) => (n > ILK ? html`<small class="soluk ly-fazla">ve ${n - ILK} satır daha</small>` : null);

function Detay({ baslik, sayi, acik, children }) {
  if (!sayi) return null;
  return html`<details class="ly-detay" open=${!!acik}><summary><b>${baslik}</b><span class="rozet rozet-gri">${sayi}</span></summary><div class="ly-detay-ic">${children}</div></details>`;
}

export function ListeYukle({ k, kapat }) {
  const [adim, setAdim] = useState('sec'); // sec → onizle → bitti
  const [durum, setDurum] = useState(null); // şu anki fiyatlar ve son yükleme (fiyatListesiDurum)
  const [lib, setLib] = useState(null); // liste.js (dosya seçilince yüklenir)
  const [d, setD] = useState(null); // okunan dosya (listeOku)
  const [dosyaAdi, setDosyaAdi] = useState('');
  const [ay, setAy] = useState('');
  const [koru, setKoru] = useState(null); // elle girilen satırlardan kalacak kodlar; null: varsayılan (EX stok kalır)
  const [bekle, setBekle] = useState(''); // oku, yukle, geri
  const [hata, setHata] = useState('');
  const [sonuc, setSonuc] = useState(null);
  const [geriSor, setGeriSor] = useState(false);
  const [ustunde, setUstunde] = useState(false);
  const [oranGuncelle, setOranGuncelle] = useState(true); // aylık listedeki kart oranları da kaydedilsin mi
  const [oranSonuc, setOranSonuc] = useState(null); // { ay, fark } ya da { hata }
  const dosyaRef = useRef(null);
  const durumAl = async () => {
    try { const x = await fiyatListesiDurum(); setDurum(x); return x; } catch (e) { setHata('Şu anki fiyatlar okunamadı: ' + ((e && e.message) || e)); return null; }
  };
  useEffect(() => { durumAl(); }, []);

  const dosyaAl = async (dosya) => {
    if (!dosya || bekle) return;
    setHata(''); setGeriSor(false); setBekle('oku');
    try {
      if (!/\.xlsx$/i.test(dosya.name)) throw new Error('Yalnız Excel (.xlsx) dosyası okunur. Dosya .xls ise Excel\'de "Farklı Kaydet → Excel Çalışma Kitabı (.xlsx)" ile kaydedip yeniden seçin.');
      if (dosya.size > 30 * 1024 * 1024) throw new Error('Dosya çok büyük (30 MB üstü).');
      const L = lib || (await import('./liste.js?v=45'));
      const [okunan, st] = await Promise.all([L.listeOku(await dosya.arrayBuffer(), dosya.name), durumAl()]);
      if (!st) throw new Error('Şu anki fiyatlar okunamadı; bağlantıyı kontrol edip yeniden deneyin.');
      setLib(L); setD(okunan); setDosyaAdi(dosya.name); setAy(okunan.ay); setKoru(null); setOranGuncelle(true); setOranSonuc(null); setAdim('onizle');
    } catch (e) { setHata((e && e.message) || String(e)); }
    setBekle('');
    if (dosyaRef.current) dosyaRef.current.value = '';
  };

  const plan = adim === 'onizle' && d && durum && lib ? lib.planla({ ...d, ay }, durum, koru) : null;
  // kart oranları (v45): aylık listenin BANKA ORANLARI sayfası; genel tek çekim oranı dosyada yok, şu anki kalır
  const mevcutOran = taksitOranlari();
  const oranYeni = d && d.tur === 'aylik' && d.oranlar && d.oranlar.programlar.length ? dosyaOranlari(d.oranlar, ayYaz(ay), mevcutOran) : null;
  const oranFark = oranYeni ? oranFarki(mevcutOran, oranYeni) : 0;
  const oranDegisir = !!oranYeni && (oranFark > 0 || oranYeni.ay !== mevcutOran.ay);
  const koruDegis = (kod, v) => {
    const s = new Set(plan.elle.filter((e) => e.koru).map((e) => e.kod));
    if (v) s.add(kod); else s.delete(kod);
    setKoru(s);
  };
  const yukle = async () => {
    if (!plan || plan.engel.length || bekle) return;
    setHata(''); setBekle('yukle');
    const p = lib.yukleVerisi({ ...d, ay }, plan, dosyaAdi);
    p.ozet = { urun: d.urunler ? d.urunler.length : 0, toptan: d.toptan ? d.toptan.length : 0, ozel: plan.ozel.length, uyari: d.uyari.length };
    const r = await fiyatListesiYukle(p);
    if (r.hata) { setBekle(''); setHata('Yüklenemedi: ' + r.hata + '. Hiçbir fiyat değişmedi.'); return; }
    let os = null;
    if (oranDegisir && oranGuncelle) {
      const o = await taksitKaydet({ ...oranYeni, kaynak: String(dosyaAdi || '').slice(0, 200) });
      os = o.hata ? { hata: o.hata } : { ay: oranYeni.ay, fark: oranFark };
    }
    setBekle('');
    setOranSonuc(os); setSonuc(r.satir || {}); setAdim('bitti'); durumAl();
    toast(d.tur === 'aylik' ? `${ayYaz(ay)} listesi yüklendi` : 'Kampanya fiyatları yüklendi');
  };
  const geriAl = async () => {
    const y = durum && durum.sonYukleme;
    if (!y || bekle) return;
    setHata(''); setBekle('geri');
    const r = await fiyatListesiGeri(y.id);
    setBekle(''); setGeriSor(false);
    if (r.hata) { setHata('Geri alınamadı: ' + r.hata); return; }
    toast('Son yükleme geri alındı');
    setSonuc(null); setD(null); setAdim('sec'); durumAl();
  };

  // son yükleme ve geri alma
  const y = durum && durum.sonYukleme;
  const sonKart = y ? html`<div class="ly-son">
      <${Ikon} ad="saat" boyut=${16} />
      <div><b>Son yükleme: ${y.dosya || (y.tur === 'aylik' ? 'aylık liste' : 'kampanya dosyası')}</b>
        <small>${y.tur === 'aylik' ? 'Aylık dinamik liste' : 'Kahve-süpürge kampanyası'} · ${ayYaz(y.ay)} · ${y.kullanici || '—'} · ${tarih(y.zaman)} ${saat(y.zaman)}${y.geri_alindi ? ` · geri alındı (${y.geri_alan ? y.geri_alan + ', ' : ''}${tarih(y.geri_alindi)} ${saat(y.geri_alindi)})` : ''}</small></div>
      ${!y.geri_alindi && !geriSor ? html`<button class="btn btn-mini btn-tehlike-cizgi" disabled=${!!bekle} onClick=${() => setGeriSor(true)}><${Ikon} ad="yenile" boyut=${13} />Geri al</button>` : null}
    </div>` : null;
  const ts = veri() && veri().taksitSatir;
  const oranDosyadan = !!(ts && y && !ts.geri && ts.kaynak && ts.kaynak === y.dosya);
  const geriKutu = geriSor && y && !y.geri_alindi ? html`<div class="uyari-satir kirmizi ly-onay"><${Ikon} ad="uyari" boyut=${15} />
      <span><b>Son yükleme geri alınsın mı?</b> Liste fiyatları, toptanlar ve özel fiyat listeleri ${tarih(y.zaman)} ${saat(y.zaman)} yüklemesinden önceki haline döner. Bu yüklemeden sonra elle girilen fiyat değişiklikleri de geri alınır. Tekliflere bu yüklemeyle eklenen toptan ve maliyetler silinir; tekliflerin müşteri fiyatları değişmez.${oranDosyadan ? ' Kart oranları bu dosyadan girildi ve geri almayla değişmez; gerekirse Yönetim → Kart oranları → Önceki oranlara dön.' : ''}</span>
      <span class="ly-onay-btn"><button class="btn btn-mini" onClick=${() => setGeriSor(false)}>Vazgeç</button>
        <button class="btn btn-mini btn-tehlike-cizgi" disabled=${!!bekle} onClick=${geriAl}>${bekle === 'geri' ? 'Geri alınıyor…' : 'Evet, geri al'}</button></span></div>` : null;
  const hataKutu = hata ? html`<div class="uyari-satir kirmizi" role="alert"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null;

  let govde = null;
  if (adim === 'sec') {
    govde = html`<div class="ly">
      ${sonKart}${geriKutu}
      <div class=${'yukle-alan' + (ustunde ? ' ustunde' : '')} role="button" tabindex="0" onClick=${() => dosyaRef.current && dosyaRef.current.click()}
        onKeyDown=${(e) => { if ((e.key === 'Enter' || e.key === ' ') && dosyaRef.current) { e.preventDefault(); dosyaRef.current.click(); } }}
        onDragOver=${(e) => { e.preventDefault(); setUstunde(true); }} onDragLeave=${() => setUstunde(false)}
        onDrop=${(e) => { e.preventDefault(); setUstunde(false); dosyaAl(e.dataTransfer.files[0]); }}>
        <${Ikon} ad="yukle" boyut=${30} /><b>${bekle === 'oku' ? 'Okunuyor…' : 'Excel dosyasını buraya bırakın ya da seçin'}</b>
        <small>Aylık dinamik liste ya da kahve-süpürge kampanya dosyası (.xlsx)</small>
        <input ref=${dosyaRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="gizli" onChange=${(e) => dosyaAl(e.target.files[0])} />
      </div>
      ${hataKutu}
      <p class="ipucu">Dosya bu bilgisayarda okunur; yüklemeden önce bütün değişiklikleri görürsünüz. <b>Aylık liste</b> liste fiyatlarını, toptanları ve özel fiyat listelerini (kampanyalı, Siemens online, EX stok, mağaza özel fiyatı) birlikte yeniler; dosyadaki banka oranları farklıysa kart oranlarını da güncellemeyi önerir. <b>Kampanya dosyası</b> yalnız kampanyalı ve Siemens online fiyatları yeniler. Sabit fiyatlar ve set fiyatları yüklemeyle değişmez; verilmiş teklifler kendi fiyatlarıyla kalır.</p>
    </div>`;
  } else if (adim === 'onizle' && plan) {
    const aylik = d.tur === 'aylik';
    const sayfalar = aylik ? ['ÜRÜN FİYAT DETAY', d.bilgi.kampanyaSayfa, d.bilgi.exSayfa, 'FİYAT TEKLİF ET'].filter(Boolean) : [d.bilgi.kampanyaSayfa];
    const buyuk = aylik ? plan.buyukPerakende.map((x) => ({ ...x, tur: 'Perakende' })).concat(plan.buyukToptan.map((x) => ({ ...x, tur: 'Toptan' })))
      .sort((a, b) => Math.abs(b.fark) - Math.abs(a.fark)) : [];
    const zam = aylik ? plan.perakendeDegisen.filter((x) => x.fark > 0).length : 0;
    const degisim = (l) => { const x = plan.listeler[l]; return [x.eklenen.length ? `${x.eklenen.length} yeni` : '', x.cikan.length ? `${x.cikan.length} çıkıyor` : '', x.degisen.length ? `${x.degisen.length} fiyatı değişti` : ''].filter(Boolean).join(' · '); };
    const fiyatTablo = (satirlar) => html`<div class="onizleme-tablo"><table class="tablo kompakt"><thead><tr><th>Kod</th><th class="sag">Şu an</th><th class="sag">Dosyada</th></tr></thead>
      <tbody>${satirlar.slice(0, ILK).map((x) => html`<tr><td><b class="kod">${x.kod}</b>${x.tur ? html` <small class="soluk">${x.tur}</small>` : null}<small>${urunAdi(x.kod)}</small></td>
        <td class="sag soluk">${tlKurus(x.eski)}</td><td class="sag"><b>${tlKurus(x.yeni)}</b><small class=${farkSinif(x.fark)}>${farkYaz(x.fark)}</small></td></tr>`)}</tbody></table></div>${fazlasi(satirlar.length)}`;
    govde = html`<div class="ly">
      <div class="ly-bas">
        <span class="rozet rozet-teal"><${Ikon} ad="tablo" boyut=${13} />${dosyaAdi}</span>
        <span class="rozet rozet-gri">${aylik ? 'Aylık dinamik liste' : 'Kahve-süpürge kampanyası'}</span>
        <label class="ly-ay"><span>Liste ayı</span><select class="girdi" value=${ay} onChange=${(e) => setAy(e.target.value)}>${aySecenek(d.ay).map((a) => html`<option value=${a}>${ayYaz(a)}</option>`)}</select></label>
        <small class="soluk ly-sayfalar">Okunan sayfalar: ${sayfalar.join(' · ')}</small>
      </div>
      ${plan.engel.map((m) => html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${15} /><span><b>${m}</b></span></div>`)}
      ${hataKutu}
      <div class="ly-kutular">
        ${aylik ? html`<div class="ly-kutu"><small>Ürün</small><b>${d.urunler.length}</b><span>${plan.urunYeni.length} yeni · ${plan.urunCikan.length} listeden çıkıyor</span></div>
          <div class=${'ly-kutu' + (buyuk.length ? ' uyari' : '')}><small>Perakendesi değişen</small><b>${plan.perakendeDegisen.length}</b><span>${zam} zam · ${plan.perakendeDegisen.length - zam} indirim${plan.buyukPerakende.length ? ` · ${plan.buyukPerakende.length} tanesi %10'dan çok` : ''}</span></div>
          <div class="ly-kutu"><small>Toptan</small><b>${d.toptan.length}</b><span>${plan.toptanDegisen.length} değişti · ${plan.toptanYok.length} üründe toptan yok</span></div>` : null}
        ${plan.hedef.map((l) => html`<div class="ly-kutu"><small>${LISTE_AD[l]}</small><b>${plan.listeler[l].yeni}</b><span>${degisim(l) || 'değişiklik yok'}</span></div>`)}
      </div>
      ${!aylik ? null : !d.oranlar ? html`<div class="uyari-satir mavi"><${Ikon} ad="kart" boyut=${15} /><span><b>Dosyada banka oranları sayfası yok;</b> kart oranları değişmez (Yönetim → Kart oranları).</span></div>`
        : !oranYeni ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span><b>"${d.oranlar.sayfa}" sayfasında kart oranı okunamadı;</b> kart oranları değişmez. Yönetim → Kart oranları'ndan elle girebilirsiniz.</span></div>`
        : !oranDegisir ? html`<div class="uyari-satir mavi"><${Ikon} ad="kart" boyut=${15} /><span><b>Kart oranları dosyadakiyle aynı</b> (${d.oranlar.sayfa}).</span></div>`
        : html`<label class="uyari-satir mavi ly-oran"><input type="checkbox" checked=${oranGuncelle} onChange=${(e) => setOranGuncelle(e.target.checked)} />
          <span><b>Kart oranlarını da güncelle</b> · ${d.oranlar.sayfa}: ${oranYeni.programlar.length} kart programı, ${oranFark ? `${oranFark} oran değişiyor` : 'oranlar aynı, yalnız ay değişiyor'}.
            Müşterinin ödeme tablosu ve kartla satış tutarı ${oranYeni.ay} oranlarıyla hesaplanır; genel tek çekim oranı (%${yuzdeYaz(mevcutOran.tekCekim)}) aynı kalır.${d.oranlar.debit == null ? ' Debit oranı dosyada yok, eskisi kalır.' : ''} Oranları Yönetim → Kart oranları'nda görür, gerekirse geri alırsınız.</span></label>`}
      ${buyuk.length ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span><b>${buyuk.length} fiyat %10'dan çok değişiyor.</b> Kırmızılar %30'dan çok. Dosya yanlış ya da hücreler kaymış olabilir; emin değilseniz yüklemeyin.</span></div>
        ${fiyatTablo(buyuk)}` : null}
      ${plan.sabitCakisan.length ? html`<div class="uyari-satir amber"><${Ikon} ad="kilit" boyut=${15} /><span><b>${plan.sabitCakisan.length} ürünün sabit ya da set fiyatı var</b>; dosyadaki fiyatları yazılmayacak, sabit fiyat geçer: ${plan.sabitCakisan.map((x) => x.kod).join(', ')}.</span></div>` : null}
      ${plan.baskaListe.length ? html`<div class="uyari-satir mavi"><${Ikon} ad="bilgi" boyut=${15} /><span><b>${plan.baskaListe.length} ürün şu an başka bir listede</b>; dosyadaki geçer: ${plan.baskaListe.map((x) => `${x.yeni.kod} (${LISTE_AD[x.eski.liste] || x.eski.liste} → ${LISTE_AD[x.yeni.liste]})`).join(', ')}.</span></div>` : null}
      ${plan.elle.length ? html`<div class="ly-elle">
        <div class="ly-alt-bas"><b>Uygulamadan elle girilen fiyatlar (${plan.elle.length})</b><small>Bu listeler dosyadan yenilenir. İşaretli olanlar yüklemeden sonra da kalır, işaretsizler silinir. Dosyada aynı ürün varsa dosyadaki fiyat geçer.</small></div>
        <div class="onizleme-tablo"><table class="tablo kompakt"><thead><tr><th class="ly-kalsin">Kalsın</th><th>Kod</th><th class="sag">Fiyat</th></tr></thead>
          <tbody>${plan.elle.map((e) => html`<tr><td class="ly-kalsin">${e.dosyada ? html`<small class="soluk">dosyadaki geçer</small>` : html`<label class="ly-kutucuk"><input type="checkbox" checked=${e.koru} onChange=${(ev) => koruDegis(e.kod, ev.target.checked)} aria-label=${e.kod + ' kalsın'} /></label>`}</td>
            <td><b class="kod">${e.kod}</b><small>${urunAdi(e.urun_kod) || e.ad || ''}</small><small>${LISTE_AD[e.liste] || e.liste} · ${e.degistiren || '—'} girdi${e.baskaDosyada ? ` · dosyada ${LISTE_AD[e.baskaDosyada] || e.baskaDosyada} listesinde de var` : ''}</small></td>
            <td class="sag"><b>${tlKurus(Number(e.fiyat))}</b></td></tr>`)}</tbody></table></div>
      </div>` : null}
      <div class="ly-detaylar">
        ${plan.hedef.map((l) => { const x = plan.listeler[l]; const n = x.eklenen.length + x.cikan.length + x.degisen.length; return html`<${Detay} baslik=${`${LISTE_AD[l]} · ${x.yeni} satır · ${degisim(l)}`} sayi=${n}>
          <div class="onizleme-tablo"><table class="tablo kompakt"><thead><tr><th>Kod</th><th>Durum</th><th class="sag">Şu an</th><th class="sag">Dosyada</th></tr></thead>
            <tbody>${x.eklenen.map((r) => ['Yeni', r, null, r.fiyat]).concat(x.degisen.map((r) => ['Değişti', r, r.eskiFiyat, r.fiyat]), x.cikan.map((r) => ['Çıkıyor', r, Number(r.fiyat), null])).slice(0, ILK)
              .map(([t, r, e, yn]) => html`<tr><td><b class="kod">${r.kod}</b><small>${urunAdi(r.urun_kod || r.kod) || r.ad || ''}</small></td><td><span class=${'rozet ' + (t === 'Yeni' ? 'rozet-teal' : t === 'Çıkıyor' ? 'rozet-gri' : 'rozet-amber')}>${t}</span></td>
                <td class="sag soluk">${e != null ? tlKurus(e) : '—'}</td><td class="sag"><b>${yn != null ? tlKurus(yn) : '—'}</b></td></tr>`)}</tbody></table></div>${fazlasi(n)}<//>`; })}
        ${aylik ? html`
          <${Detay} baslik="Listeye yeni giren ürünler" sayi=${plan.urunYeni.length}>
            <div class="onizleme-tablo"><table class="tablo kompakt"><thead><tr><th>Kod</th><th>Ürün grubu</th><th class="sag">Perakende</th><th>Katalogda</th></tr></thead>
              <tbody>${plan.urunYeni.slice(0, ILK).map((u) => html`<tr><td><b class="kod">${u.kod}</b><small>${urunAdi(u.kod)}</small></td><td>${u.kategori}</td><td class="sag"><b>${tl(u.perakende)}</b></td>
                <td>${u.katalogda ? html`<span class="rozet rozet-teal">adı ve görseli var</span>` : html`<span class="rozet rozet-gri">yalnız kod</span>`}</td></tr>`)}</tbody></table></div>${fazlasi(plan.urunYeni.length)}<//>
          <${Detay} baslik="Listeden çıkan ürünler (fiyat listesinde pasifleşir; özel fiyatı olan kalır)" sayi=${plan.urunCikan.length}>
            <div class="onizleme-tablo"><table class="tablo kompakt"><thead><tr><th>Kod</th><th class="sag">Şu anki perakende</th></tr></thead>
              <tbody>${plan.urunCikan.slice(0, ILK).map((u) => html`<tr><td><b class="kod">${u.kod}</b><small>${urunAdi(u.kod)}</small></td><td class="sag">${tl(Number(u.perakende))}</td></tr>`)}</tbody></table></div>${fazlasi(plan.urunCikan.length)}<//>
          <${Detay} baslik="Perakendesi değişen ürünler" sayi=${plan.perakendeDegisen.length}>${fiyatTablo(plan.perakendeDegisen)}<//>
          <${Detay} baslik="Toptanı değişen ürünler" sayi=${plan.toptanDegisen.length}>${fiyatTablo(plan.toptanDegisen)}<//>
          <${Detay} baslik="Toptanı listeden kalkan ürünler (toptan perakende × oranla tahmin edilir)" sayi=${plan.toptanKalkan.length}><p class="ly-kodlar">${plan.toptanKalkan.join(', ')}</p><//>` : null}
        <${Detay} baslik="Dosyadaki uyarılar (bu satırlar alınmadı ya da kontrol edilmeli)" sayi=${d.uyari.length} acik=${d.uyari.length <= 5}>
          <ul class="ly-uyarilar">${d.uyari.map((u) => html`<li>${u}</li>`)}</ul><//>
      </div>
      <p class="ipucu">${aylik ? `Yükleyince liste fiyatları, toptanlar ve özel fiyat listeleri bu dosyadakilerle değişir; sabit fiyatlar ve set fiyatları değişmez. Verilmiş teklifler kendi fiyatlarıyla kalır; tekliflerin eksik toptanı ve ${ayYaz(ay)} tekliflerinin eksik maliyeti yeni listeden tamamlanır.` : 'Yükleyince yalnız kampanyalı ve Siemens online fiyatlar bu dosyadakilerle değişir; liste fiyatları, toptanlar, EX stok ve mağaza özel fiyatları olduğu gibi kalır.'} Yanlışlık olursa son yüklemeyi geri alabilirsiniz.</p>
    </div>`;
  } else if (adim === 'bitti' && sonuc) {
    govde = html`<div class="ly">
      <div class="uyari-satir yesil"><${Ikon} ad="onay" boyut=${15} /><span><b>${d && d.tur === 'aylik' ? `${ayYaz(ay)} listesi yüklendi.` : 'Kampanya fiyatları yüklendi.'}</b>
        ${[sonuc.urun ? `${sonuc.urun} ürünün liste fiyatı` : '', sonuc.toptan ? `${sonuc.toptan} ürünün toptanı` : '', `${sonuc.ozel || 0} özel fiyat`].filter(Boolean).join(', ')} yazıldı${sonuc.korunan ? `; elle girilen ${sonuc.korunan} fiyat kaldı` : ''}${sonuc.teklif ? `; ${sonuc.teklif} teklifin eksik toptanı tamamlandı` : ''}. Açık olan bütün sayfalar yeni fiyatları en geç 30 saniye içinde alır.</span></div>
      ${oranSonuc && oranSonuc.ay ? html`<div class="uyari-satir yesil"><${Ikon} ad="kart" boyut=${15} /><span><b>Kart oranları da güncellendi:</b> ${oranSonuc.ay} banka oranları${oranSonuc.fark ? ` (${oranSonuc.fark} oran değişti)` : ''}.</span></div>` : null}
      ${oranSonuc && oranSonuc.hata ? html`<div class="uyari-satir kirmizi" role="alert"><${Ikon} ad="uyari" boyut=${15} /><span><b>Kart oranları kaydedilemedi:</b> ${oranSonuc.hata}. Liste yüklendi; oranları Yönetim → Kart oranları → Excel'den doldur ile aynı dosyadan girin.</span></div>` : null}
      ${hataKutu}${sonKart}${geriKutu}
    </div>`;
  }
  const alttaki = adim === 'onizle' ? html`<button class="btn" disabled=${!!bekle} onClick=${() => { setAdim('sec'); setD(null); setHata(''); }}>Başka dosya</button>
      <button class="btn btn-ana" disabled=${!plan || plan.engel.length > 0 || !!bekle} onClick=${yukle}><${Ikon} ad="onay" boyut=${16} />${bekle === 'yukle' ? 'Yükleniyor…' : d && d.tur === 'aylik' ? 'Listeyi yükle' : 'Kampanya fiyatlarını yükle'}</button>`
    : html`<button class=${'btn' + (adim === 'bitti' ? ' btn-ana' : '')} onClick=${kapat}>Kapat</button>`;
  return html`<${Modal} baslik="Fiyat listesi yükle" alt=${adim === 'sec' ? 'Aylık dinamik liste ya da kahve-süpürge kampanya dosyası' : adim === 'onizle' ? 'Değişiklikleri kontrol edin, sonra yükleyin' : 'Yüklendi'}
    kapat=${bekle ? null : kapat} genislik="cokgenis" alttaki=${alttaki}>
    <div class="adimlar">${['sec', 'onizle', 'bitti'].map((a, i) => html`<span class=${i <= ['sec', 'onizle', 'bitti'].indexOf(adim) ? 'tamam' : ''}></span>`)}</div>
    ${govde}
  <//>`;
}

export function sablonIndir(urunler) {
  const satir = [['Ürün Kodu', 'Ürün Adı', 'Kategori', 'Toptan Fiyat', 'Perakende Fiyat']]
    .concat(urunler.filter((u) => u.perakende && !u.pasif).map((u) => [u.kod, u.ad, u.kategori, u.toptan || u.toptanYok || '', u.perakende]));
  const kac = (h) => (/[;"\n]/.test(String(h)) ? '"' + String(h).replace(/"/g, '""') + '"' : String(h));
  const csv = '﻿' + satir.map((r) => r.map(kac).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'siemens-alsancak-fiyat-listesi.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
