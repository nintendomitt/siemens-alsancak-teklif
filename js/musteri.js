// Müşterinin linkten açtığı teklif sayfası (giriş gerekmez)
import { html, useState, useEffect, useMemo } from '../vendor/preact-htm.js';
import { paketCoz, urunBul, hesapla, tl, yuzde, yuzdeSayi, tarih, kalanGun, fiyatAyi, veri, SUBELER, waLink, basHarf, SUBE_RENK, musteriOlay, musteriPaketAl, onlineTutari, ONLINE_TAKSIT, taksitOranlari, taksitGecerli } from './temel.js?v=46';
import { Ikon, UrunGorsel, Modal, Toaster } from './ui.js?v=46';

const yuzdeYaz = (x) => '%' + String(x).replace('.', ',');
// ürünün liste fiyatına göre indirimi: perakende teklifinde satır iskontosu, maliyet + kâr teklifinde fiyat farkından (tam sayı)
const indirimYuzde = (s) => (s.fiyat > 0 ? (s.birim < s.perakende ? Math.round((1 - s.birim / s.perakende) * 100) : 0) : s.iskonto || 0);
const farkYaz = (f) => '%' + (f * 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ödeme tablosu (Şeref, 3 Ara 2026): nakit / havale peşin fiyat (kalın çerçeve); kartla tek çekim peşin × (1 + genel tek çekim
// oranı, %4,25); n taksit peşin × (1 + bankanın oranı), vade farkı bankanın oranının kendisi (ör. Garanti Bonus 7 taksit %8,99).
// Oranlar (v45): müşteri linkinde sunucudan gelen oranlar (taksit, musteri_paket 'tk'); yoksa uygulamadaki oranlar (taksitOranlari:
// yöneticinin Yönetim → Kart oranları'nda girdiği, yoksa js/taksit.js).
// online: Siemens online taksitli ürünlerin tutarı (Şeref, 12 Ara 2026; onlineTutari). Bu ürünlerin taksiti mağazanın banka
// oranlarıyla hesaplanmaz: ayrı kutuda "Bonus kartlara 8, diğer kartlara 5 taksit" yazar, tablo kalan tutardan kurulur.
// Aylık tutar ve vade farkı yazılmaz (Siemens online'ın koşulu bizde yok).
export function TaksitTablosu({ tutar, online = 0, taksit = null }) {
  const [sec, setSec] = useState(0);
  const T = taksitGecerli(taksit) ? taksit : taksitOranlari();
  const programlar = T.programlar || [];
  const onl = online > 0 && tutar > 0 ? Math.min(online, tutar) : 0;
  const kalan = (tutar || 0) - onl;
  const tablo = kalan > 0 && programlar.length > 0;
  if (!onl && !tablo) return null;
  const pr = programlar[Math.min(sec, programlar.length - 1)];
  const tek = Number(T.tekCekim) || 0;
  const satir = (n, r) => ({ n, toplam: Math.round(kalan * (1 + r)), fark: r });
  const satirlar = tablo ? [satir(0, 0), satir(1, tek)].concat(Object.entries(pr.oranlar).map(([n, r]) => satir(Number(n), r))) : [];
  return html`<section class="taksit">
    <h2 class="mt-baslik">Ödeme seçenekleri${tablo ? html` <small>Kartla ödemede kartınızın programını seçin</small>` : null}</h2>
    ${onl ? html`<div class="online-taksit"><${Ikon} ad="kart" />
      <div><b>Siemens online taksitli ürünler</b><span>${ONLINE_TAKSIT}${tablo ? '. Bu tutar aşağıdaki tabloya dahil değildir.' : ''}</span></div>
      <em>${tl(onl)}</em></div>` : null}
    ${tablo ? html`${onl ? html`<p class="taksit-ara">Diğer ürünler · <b>${tl(kalan)}</b></p>` : null}
    <div class="taksit-kartlar" role="tablist" aria-label="Kart programı">${programlar.map((x, i) => html`<button key=${x.ad} role="tab" aria-selected=${i === sec} class=${'taksit-kart' + (i === sec ? ' secili' : '')} onClick=${() => setSec(i)}>${x.ad}</button>`)}</div>
    <div class="taksit-kap"><table class="taksit-tablo">
      <thead><tr><th>Ödeme</th><th class="sag">Vade farkı</th><th class="sag">Aylık</th><th class="sag">Toplam</th></tr></thead>
      <tbody>${satirlar.map((s) => html`<tr key=${s.n} class=${s.n === 0 ? 'farksiz' : ''}>
        <td>${s.n === 0 ? 'Nakit / havale' : s.n === 1 ? 'Kartla tek çekim' : s.n + ' taksit'}</td>
        <td class="sag">${s.n === 0 ? 'Yok' : farkYaz(s.fark)}</td>
        <td class="sag">${s.n <= 1 ? '—' : tl(s.toplam / s.n)}</td>
        <td class="sag"><b>${tl(s.toplam)}</b></td>
      </tr>`)}</tbody>
    </table></div>
    <p class="taksit-not">${pr.banka ? pr.banka + ' · ' : ''}${pr.ad} kartlarla ${T.ay} banka oranları. Ödeme günündeki banka oranları geçerlidir.</p>` : null}
  </section>`;
}

function UrunSayfasi({ s, kapat }) {
  const u = s.u;
  const parcalar = u && u.parcalar ? u.parcalar.map(urunBul).filter(Boolean) : [];
  return html`<${Modal} baslik=${s.gkod || s.kod} alt=${u ? u.ad : s.ad} kapat=${kapat} genislik="genis">
    <div class="ud">
      <div class="ud-gorsel">${u && u.gorsel && !parcalar.length ? html`<img src=${u.gorsel} alt=${u.ad} />` : html`<${UrunGorsel} u=${u || s} boyut=${200} />`}</div>
      <div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${u ? html`<span class="seri">${u.kategori}</span>` : null}${u && u.seri ? html`<span class="seri">${u.seri}</span>` : null}</div>
        <div class="mt-fiyat" style="margin-top:12px">${s.birim < s.perakende ? html`<s>${tl(s.perakende)}</s>` : null}<b style="font-size:24px">${tl(s.birim)}</b>${indirimYuzde(s) ? html`<em>${yuzdeYaz(indirimYuzde(s))} indirim</em>` : null}</div>
        ${parcalar.length ? html`<h4>Sette neler var</h4><div style="display:grid;gap:12px">${parcalar.map((p) => html`<div class="urun-hucre" style="align-items:flex-start">
          <${UrunGorsel} u=${p} boyut=${56} /><div><span class="kod">${p.kod}</span><small style="white-space:normal;max-width:none">${p.ad}</small>
          <small style="white-space:normal;max-width:none;margin-top:2px">${(p.ozellik || []).slice(0, 3).map(([a, b]) => `${a}: ${b}`).join(' · ')}</small></div></div>`)}</div>
          ${u.setAvantaj ? html`<p class="mt-set" style="margin-top:12px">Set olarak alındığında ${tl(u.setAvantaj)} avantaj.</p>` : null}` : null}
        ${u && (u.ozellik || []).length && !parcalar.length ? html`<h4>Teknik özellikler</h4><div class="ozellik-tablo">${u.ozellik.map(([a, b]) => html`<span>${a}</span><b>${b}</b>`)}</div>` : null}
        ${u && (u.oneCikan || []).length ? html`<h4>Öne çıkanlar</h4><ul class="one-cikan">${u.oneCikan.map((o) => html`<li><${Ikon} ad="onay" boyut=${15} /><span><b>${o.baslik}</b><small>${o.detay}</small></span></li>`)}</ul>` : null}
        ${!u ? html`<p class="soluk" style="margin-top:14px">Bu ürünün ayrıntıları için mağazamızı arayabilirsiniz.</p>` : null}
        ${u && u.kategori !== 'Set' && u.gorsel ? html`<a class="btn btn-mini" style="margin-top:16px" href=${'https://www.siemens-home.bsh-group.com/tr/tr/product/' + u.kod} target="_blank" rel="noopener"><${Ikon} ad="dis" boyut=${13} />Siemens sayfasında incele</a>` : null}
      </div>
    </div>
  <//>`;
}

// kısa link (#/k/<teklif no>.<anahtar>) teklifi sunucudan okur; eski uzun link (#/t/…) teklifi linkin içinde taşır
function anahtarAyir(kisa) {
  const i = (kisa || '').lastIndexOf('.');
  return i > 0 ? { id: kisa.slice(0, i), anahtar: kisa.slice(i + 1) } : { id: '', anahtar: '' };
}
const kabuk = (icerik) => html`<div class="mt"><header class="mt-ust"><div class="mt-ust-ic"><img src="img/logo-acik.png" alt="Siemens Alsancak" /></div></header>
  <main class="mt-govde"><section class="mt-ozet" style="text-align:center;padding:40px 20px">${icerik}</section></main></div>`;

export function MusteriTeklif({ paket, kisa, onizleme }) {
  const ka = useMemo(() => anahtarAyir(kisa), [kisa]);
  const [sunucu, setSunucu] = useState(kisa ? 'yukleniyor' : null);
  const p = useMemo(() => (kisa ? (sunucu && sunucu !== 'yukleniyor' && sunucu !== 'yok' ? sunucu : null) : paketCoz(paket)), [paket, kisa, sunucu]);
  const anahtar = kisa ? ka.anahtar : p && p.a;
  const [detay, setDetay] = useState(null);
  const [onay, setOnay] = useState(null);
  useEffect(() => {
    if (!kisa) return;
    let iptal = false;
    const dene = (n) => musteriPaketAl(ka.id, ka.anahtar)
      .then((x) => { if (!iptal) setSunucu(x || 'yok'); })
      .catch(() => { if (iptal) return; if (n > 0) setTimeout(() => dene(n - 1), 1500); else setSunucu('yok'); });
    dene(2);
    return () => { iptal = true; };
  }, [kisa]);
  // müşteri linki açınca sunucuya "gördü" yazılır (giriş gerekmez, linkteki anahtarla); daha önce onayladıysa gösterilir
  useEffect(() => {
    document.title = p ? `Teklifiniz${p.id ? ' ' + p.id : ''} · Siemens Alsancak` : 'Teklif bulunamadı · Siemens Alsancak';
    if (!p || !anahtar) return;
    musteriOlay(p.id, anahtar, onizleme ? 'durum' : 'gordu').then((d) => { if (d === 'onaylandi' && !onizleme) setOnay('tamam'); });
  }, [p]);

  if (kisa && sunucu === 'yukleniyor') {
    document.title = 'Teklifiniz · Siemens Alsancak';
    return kabuk(html`<div class="mt-yukleniyor" role="status"><span class="mt-donen"></span><p class="soluk">Teklifiniz açılıyor…</p></div>`);
  }
  if (!p) {
    return kabuk(html`<h2>Teklif bulunamadı</h2>
      <p class="soluk" style="margin-top:8px">${kisa ? 'Link eksik kopyalanmış ya da teklif artık açık değil.' : 'Link eksik kopyalanmış olabilir.'} Mağazamızdan yeniden isteyebilirsiniz.</p>`);
  }
  const d = veri();
  const adim = p.r || 10;
  // maliyet + kâr teklifinde satır fiyatı hazır gelir (iskonto yok); kampanya hak edişi iki yöntemde de toplamdan düşülür
  const maliyetli = p.fm === 'maliyet';
  // satırın 7. alanı özel fiyat listesi (kampanya, online, ex, dinamik, sabit). EX satırı ayrı koddur ("<kod>-EX"): müşteri asıl kodu, görseli ve özellikleri
  // görür; stok ve teşhir notu müşteriye gelmez
  const kalemler = p.l.map(([kod, ad, adet, perakende, iskonto, fiyat, liste]) => {
    const gkod = /-EX$/.test(String(kod)) ? String(kod).slice(0, -3) : kod;
    const ortak = { kod, gkod, ad, adet, perakende, liste: liste || (gkod !== kod ? 'ex' : null), u: urunBul(gkod) || urunBul(kod) };
    return maliyetli && fiyat > 0 ? { ...ortak, iskonto: 0, fiyat } : { ...ortak, iskonto };
  });
  const kampanyalar = (p.k || []).map(([ad, tutar, kodlar]) => ({ ad, tutar: tutar || 0, kodlar: kodlar || [] }));
  const hediyeler = (p.hd || []).map(([ad, kod]) => ({ ad, kod, u: urunBul(kod) }));
  const kmpKodlar = new Set(kampanyalar.flatMap((x) => x.kodlar));
  // hediye çeki: fiyattan düşülmez, müşteriye ayrıca verilir
  const cekler = (p.c || []).map(([kod, tutar, ad]) => ({ kod, tutar, ad: ad || 'Hediye çeki' }));
  const cekKod = {};
  cekler.forEach((x) => { cekKod[x.kod] = (cekKod[x.kod] || 0) + x.tutar; });
  const cekToplam = cekler.reduce((a, x) => a + x.tutar, 0);
  const cekAd = cekler.length ? cekler[0].ad : '';
  // teklifi hazırlayan: ortak mağaza hesabında yalnız şube yazar
  const kisi = p.h && p.hu !== 'Mağaza' ? p.h : '';
  // ek iskonto (elle yazılan toplam da ek iskonto olarak gelir) iki fiyat yönteminde de en son düşülür; teklif ekranıyla aynı hesap
  const h = hesapla(kalemler, p.e || 0, adim, kampanyalar.reduce((a, x) => a + x.tutar, 0), maliyetli);
  const kalan = kalanGun(p.g);
  // fiyatlar ayın son günü gece yarısına kadar geçerli: önceki ayın teklifi yeni ayda süresi dolmuş sayılır (Şeref, 3 Ara 2026)
  const gecti = kalan < 0 || fiyatAyi(p.d) < fiyatAyi(new Date().toISOString());
  // ek indirimin yüzdesi yalnız yuvarlak ise yazılır (elle yazılan toplamda yüzde küsuratlıdır, yalnız tutar görünür)
  const ekYuzde = p.e && Math.abs(p.e * 10 - Math.round(p.e * 10)) < 1e-6 ? ` (${yuzdeSayi(p.e)})` : '';
  // elle yazılan toplam ara toplamın üstündeyse (p.e < 0; Şeref, 4 Ara 2026) fiyat farkı müşteriye ayrı satır olarak gösterilmez:
  // ürünler liste fiyatıyla görünür, toplam liste fiyatından tek "size özel indirim" olarak düşülür (kampanyalar fiyata dahil)
  const fark = p.e < 0;
  const satirlar = fark ? h.satirlar.map((s) => ({ ...s, birim: s.perakende, toplam: s.perakende * s.adet, fiyat: 0, iskonto: 0 })) : h.satirlar;
  const tel = (d && d.ayarlar.merkezTel) || '0850 307 02 57';
  const telLink = 'tel:' + tel.replace(/\s/g, '');
  const onayla = () => {
    if (!onizleme && anahtar) musteriOlay(p.id, anahtar, 'onay'); // sunucuya "onayladı" yazılır, mağaza görür
    setOnay('yeni');
  };
  return html`<div class="mt">
    ${onizleme ? html`<div class="mt-onizleme"><${Ikon} ad="goz" boyut=${14} />${!p.o ? 'Önizleme: müşteriniz bu sayfayı böyle görür. Buradaki onay kayda geçmez.'
      : p.id ? 'Önizleme: ekrandaki değişiklikler henüz kaydedilmedi. Sekmeyi kapatıp teklife dönebilirsiniz.'
      : 'Önizleme: teklif henüz oluşturulmadı. Müşteriniz linki açınca bu sayfayı görür; sekmeyi kapatıp teklife dönebilirsiniz.'}</div>` : null}
    <header class="mt-ust"><div class="mt-ust-ic"><img src="img/logo-acik.png" alt="Siemens Alsancak" />${p.id ? html`<div class="mt-no"><small>Teklif no</small><b>${p.id}</b></div>` : null}</div></header>
    <main class="mt-govde">
      <section class="mt-hero">
        <small>Size özel teklif</small>
        ${p.m ? html`<h1>${p.m}</h1>` : null}
        <p>Siemens Alsancak · ${p.s} şubesi · ${tarih(p.d)}</p>
        ${kisi ? html`<p class="mt-kisi">Hazırlayan: <b>${kisi}</b>${p.hu ? ` (${p.hu})` : ''}</p>` : null}
        <div class="mt-hero-alt">
          <div><span class="mt-hero-etiket">Toplam, KDV dahil</span><b>${tl(h.genel)}</b>${h.indirim > 0 ? html`<s>${tl(h.liste)}</s>` : null}</div>
          <span class=${'mt-gecerli' + (gecti ? ' gecti' : kalan <= 2 ? ' az' : '')}><${Ikon} ad="saat" boyut=${14} />${gecti ? 'Teklifin süresi doldu' : kalan === 0 ? 'Bugün son gün' : `${tarih(p.g, { day: 'numeric', month: 'long' })} tarihine kadar geçerli`}</span>
        </div>
      </section>
      ${h.indirim > 0 ? html`<div class="mt-kazanc"><${Ikon} ad="etiket" /><span>Bu teklifle <b>${tl(h.indirim)}</b> kazanıyorsunuz</span><em>${yuzde(h.indirimOran)}</em></div>` : null}
      ${cekToplam ? html`<div class="mt-cek-kutu"><${Ikon} ad="kutu" /><span>Ayrıca <b>${tl(cekToplam)}</b> ${cekAd.toLocaleLowerCase('tr-TR')} kazanıyorsunuz</span><em>Hediye</em></div>` : null}
      <section>
        <h2 class="mt-baslik">Ürünler <small>Koda dokunun, özellikler açılsın</small></h2>
        <div class="mt-urunler">${satirlar.map((s) => html`<article class="mt-urun" key=${s.kod}>
          <button class="mt-urun-gorsel" onClick=${() => setDetay(s)} aria-label=${s.gkod + ' ayrıntı'}><${UrunGorsel} u=${s.u || s} boyut=${96} /></button>
          <div class="mt-urun-bilgi">
            <div class="mt-kod-sira"><button class="mt-kod" onClick=${() => setDetay(s)}>${s.gkod}<${Ikon} ad="bilgi" boyut=${14} /></button>${kmpKodlar.has(s.kod) ? html`<span class="mt-kampanyali"><${Ikon} ad="etiket" boyut=${12} />Kampanyalı</span>` : null}${s.liste === 'kampanya' && !kmpKodlar.has(s.kod) && !fark ? html`<span class="mt-kampanyali"><${Ikon} ad="etiket" boyut=${12} />Kampanyalı fiyat</span>` : null}${s.liste === 'dinamik' && !kmpKodlar.has(s.kod) && !fark ? html`<span class="mt-kampanyali"><${Ikon} ad="etiket" boyut=${12} />Özel fiyat</span>` : null}${maliyetli && s.liste === 'online' ? html`<span class="mt-online"><${Ikon} ad="kart" boyut=${12} />Siemens online taksitli</span>` : null}${s.liste === 'ex' ? html`<span class="mt-ozel"><${Ikon} ad="kutu" boyut=${12} />${fark ? 'Stok ürünü' : 'Stoktan özel fiyat'}</span>` : null}${cekKod[s.kod] ? html`<span class="mt-cekli"><${Ikon} ad="kutu" boyut=${12} />+${tl(cekKod[s.kod])} hediye çeki</span>` : null}</div>
            <h3>${s.u ? s.u.ad : s.ad}</h3>
            ${s.u && s.u.kategori === 'Set' ? html`<p class="mt-set">${(s.u.parcalar || []).length} parçalı set${s.u.setAvantaj ? ` · set avantajı ${tl(s.u.setAvantaj)}` : ''}</p>` : null}
            ${maliyetli && s.birim < s.perakende ? html`<small class="mt-liste">Liste fiyatı <s>${tl(s.perakende)}</s></small>` : fark ? html`<small class="mt-liste">Liste fiyatı</small>` : null}
            <div class="mt-fiyat">${!maliyetli && s.birim < s.perakende ? html`<s>${tl(s.perakende)}</s>` : null}<b>${tl(s.birim)}</b>${indirimYuzde(s) ? html`<em>${yuzdeYaz(indirimYuzde(s))} indirim</em>` : null}</div>
            ${s.adet > 1 ? html`<div class="mt-adet">${s.adet} adet · toplam <b>${tl(s.toplam)}</b></div>` : null}
          </div>
        </article>`)}</div>
      </section>
      <section class="mt-ozet">
        <div class="oz-satir"><span>Liste fiyatı toplamı</span><b>${tl(h.liste)}</b></div>
        ${fark ? (h.indirim > 0 ? html`<div class="oz-satir eksi"><span>Size özel indirim</span><b>−${tl(h.indirim)}</b></div>` : null)
          : h.satirIndirim ? html`<div class="oz-satir eksi"><span>${maliyetli ? 'Size özel indirim' : 'Ürün indirimleri'}</span><b>−${tl(h.satirIndirim)}</b></div>` : null}
        ${kampanyalar.map((x) => (fark ? (h.indirim > 0 ? html`<div class="oz-satir"><span>Kampanya: ${x.ad}</span><b class="yesil">Fiyata dahil</b></div>` : null)
          : x.tutar > 0
          ? html`<div class="oz-satir eksi"><span>Kampanya: ${x.ad}</span><b>−${tl(x.tutar)}</b></div>`
          : html`<div class="oz-satir"><span>Kampanya: ${x.ad}</span><b class="yesil">Fiyata dahil</b></div>`))}
        ${p.e > 0 ? html`<div class="oz-satir eksi"><span>Size özel ek indirim${ekYuzde}</span><b>−${tl(h.ekTutar)}</b></div>` : null}
        ${hediyeler.map((x) => html`<div class="oz-satir"><span>Hediye: ${x.u ? x.u.ad : x.kod}</span><b class="yesil">Hediye</b></div>`)}
        ${cekToplam ? html`<div class="oz-satir oz-cek-satir"><span>${cekAd} (ayrıca verilir)</span><b>+${tl(cekToplam)}</b></div>` : null}
        <div class="oz-genel"><span>Ödenecek tutar</span><b>${tl(h.genel)}</b><small>${(d && d.ayarlar.kdvNotu) || 'Fiyatlara KDV dahildir.'}</small></div>
      </section>
      ${p.n ? html`<section class="mt-not"><${Ikon} ad="mesaj" boyut=${18} /><div><b>Mağazanın notu</b><p>${p.n}</p></div></section>` : null}
      <${TaksitTablosu} tutar=${h.genel} online=${onlineTutari(h.satirlar, maliyetli)} taksit=${p.tk} />
      <section class="mt-hizmet">
        <div><${Ikon} ad="kamyon" /><span>Ücretsiz teslimat</span></div>
        <div><${Ikon} ad="anahtar" /><span>Ücretsiz montaj</span></div>
        <div><${Ikon} ad="magaza" /><span>İzmir'de 4 mağaza</span></div>
      </section>
      <section class="mt-iletisim">
        <div class="mt-hazirlayan"><span class="avatar" style=${`width:44px;height:44px;font-size:15px;background:${SUBE_RENK[p.s] || '#148A88'}`}>${basHarf(p.h || p.s)}</span>
          <div><small>Teklifi hazırlayan</small><b>${p.h || 'Satış ekibi'}</b><small>${kisi && p.hu ? p.hu + ' · ' : ''}${p.s} şubesi</small></div></div>
        <div class="mt-iletisim-btn">
          <a class="btn btn-buyuk" href=${telLink}><${Ikon} ad="telefon" />Ara</a>
          ${p.ht ? html`<a class="btn btn-wa btn-buyuk" href=${waLink(p.ht, p.id ? `Merhaba, ${p.id} numaralı teklif hakkında bilgi almak istiyorum.` : 'Merhaba, teklif hakkında bilgi almak istiyorum.')} target="_blank" rel="noopener"><${Ikon} ad="mesaj" />WhatsApp</a>` : null}
        </div>
      </section>
      <footer class="mt-alt"><img src="img/logo-acik.png" alt="Siemens Alsancak" /><p>${SUBELER.join(' · ')}</p><p>${tel}</p></footer>
    </main>
    <div class="mt-bar"><div class="mt-bar-ic">
      <div><small>Toplam · KDV dahil</small><b>${tl(h.genel)}</b></div>
      ${onay === 'tamam' || onay === 'yeni' ? html`<span class="mt-onaylandi"><${Ikon} ad="onay" />Onayladınız</span>`
        : gecti ? html`<a class="btn btn-koyu btn-buyuk" href=${telLink}>Güncel teklif isteyin</a>`
          : html`<button class="btn btn-ana btn-buyuk" onClick=${() => setOnay('sor')}>Teklifi onayla</button>`}
    </div></div>
    ${detay ? html`<${UrunSayfasi} s=${detay} kapat=${() => setDetay(null)} />` : null}
    ${onay === 'sor' ? html`<${Modal} baslik="Teklifi onaylıyor musunuz?" alt=${p.id ? `${p.id} · ${tl(h.genel)}` : tl(h.genel)} kapat=${() => setOnay(null)}
      alttaki=${html`<button class="btn" onClick=${() => setOnay(null)}>Vazgeç</button><button class="btn btn-ana" onClick=${onayla}><${Ikon} ad="onay" boyut=${16} />Evet, onaylıyorum</button>`}>
      <p class="soluk">Onayınız ${p.s} şubesine iletilir; ekibimiz teslimat ve ödeme için sizi arar.</p><//>` : null}
    ${onay === 'yeni' ? html`<${Modal} kapat=${() => setOnay('tamam')}>
      <div style="text-align:center;padding:10px 0 4px"><div class="basari-ikon" style="margin:0 auto 14px"><${Ikon} ad="onay" boyut=${26} /></div>
        <h3 style="font-size:20px">Teşekkürler!</h3><p class="soluk" style="margin:6px 0 18px">Onayınız ${p.s} şubesine iletildi. Ekibimiz en kısa sürede sizi arayacak.</p>
        <button class="btn btn-ana btn-buyuk tam" onClick=${() => setOnay('tamam')}>Tamam</button></div><//>` : null}
    <${Toaster} />
  </div>`;
}
