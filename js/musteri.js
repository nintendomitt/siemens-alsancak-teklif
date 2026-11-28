// Müşterinin linkten açtığı teklif sayfası (giriş gerekmez)
import { html, useState, useEffect, useMemo } from '../vendor/preact-htm.js';
import { paketCoz, urunBul, hesapla, tl, yuzde, yuzdeSayi, tarih, kalanGun, degistir, veri, SUBELER, waLink, basHarf, SUBE_RENK } from './temel.js?v=10';
import { Ikon, UrunGorsel, Modal, Toaster } from './ui.js?v=10';

const yuzdeYaz = (x) => '%' + String(x).replace('.', ',');

function UrunSayfasi({ s, kapat }) {
  const u = s.u;
  const parcalar = u && u.parcalar ? u.parcalar.map(urunBul).filter(Boolean) : [];
  return html`<${Modal} baslik=${s.kod} alt=${u ? u.ad : s.ad} kapat=${kapat} genislik="genis">
    <div class="ud">
      <div class="ud-gorsel">${u && u.gorsel && !parcalar.length ? html`<img src=${u.gorsel} alt=${u.ad} />` : html`<${UrunGorsel} u=${u || s} boyut=${200} />`}</div>
      <div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${u ? html`<span class="seri">${u.kategori}</span>` : null}${u && u.seri ? html`<span class="seri">${u.seri}</span>` : null}</div>
        <div class="mt-fiyat" style="margin-top:12px">${s.iskonto ? html`<s>${tl(s.perakende)}</s>` : null}<b style="font-size:24px">${tl(s.birim)}</b>${s.iskonto ? html`<em>${yuzdeYaz(s.iskonto)} indirim</em>` : null}</div>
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

export function MusteriTeklif({ paket, onizleme }) {
  const p = useMemo(() => paketCoz(paket), [paket]);
  const [detay, setDetay] = useState(null);
  const [onay, setOnay] = useState(() => {
    const d = veri();
    const t = p && d && d.teklifler.find((x) => x.id === p.id);
    return t && t.durum === 'onaylandi' && !onizleme ? 'tamam' : null;
  });
  useEffect(() => {
    document.title = p ? `Teklifiniz ${p.id} · Siemens Alsancak` : 'Teklif bulunamadı · Siemens Alsancak';
    if (!p || onizleme) return;
    const d = veri();
    const t = d && d.teklifler.find((x) => x.id === p.id);
    if (t && t.durum === 'gonderildi') {
      degistir((dd) => {
        const x = dd.teklifler.find((y) => y.id === p.id);
        x.durum = 'goruldu';
        x.gecmis.push({ t: new Date().toISOString(), olay: 'Müşteri linki açtı', kim: 'Müşteri' });
      });
    }
  }, [paket]);

  if (!p) {
    return html`<div class="mt"><header class="mt-ust"><div class="mt-ust-ic"><img src="img/logo-acik.png" alt="Siemens Alsancak" /></div></header>
      <main class="mt-govde"><section class="mt-ozet" style="text-align:center;padding:40px 20px"><h2>Teklif bulunamadı</h2>
      <p class="soluk" style="margin-top:8px">Link eksik kopyalanmış olabilir. Mağazamızdan yeniden isteyebilirsiniz.</p></section></main></div>`;
  }
  const d = veri();
  const adim = p.r || 10;
  const kalemler = p.l.map(([kod, ad, adet, perakende, iskonto]) => ({ kod, ad, adet, perakende, iskonto, u: urunBul(kod) }));
  const kampanyalar = (p.k || []).map(([ad, tutar, kodlar]) => ({ ad, tutar, kodlar: kodlar || [] }));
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
  const h = hesapla(kalemler, p.e, adim, kampanyalar.reduce((a, x) => a + x.tutar, 0));
  const kalan = kalanGun(p.g);
  const gecti = kalan < 0;
  const tel = (d && d.ayarlar.merkezTel) || '0850 307 02 57';
  const telLink = 'tel:' + tel.replace(/\s/g, '');
  const onayla = () => {
    if (!onizleme && d && d.teklifler.some((x) => x.id === p.id)) {
      degistir((dd) => {
        const x = dd.teklifler.find((y) => y.id === p.id);
        if (x.durum !== 'onaylandi') { x.durum = 'onaylandi'; x.gecmis.push({ t: new Date().toISOString(), olay: 'Müşteri teklifi onayladı', kim: 'Müşteri' }); }
      });
    }
    setOnay('yeni');
  };
  return html`<div class="mt">
    ${onizleme ? html`<div class="mt-onizleme"><${Ikon} ad="goz" boyut=${14} />Önizleme: müşteriniz bu sayfayı böyle görür. Buradaki onay kayda geçmez.</div>` : null}
    <header class="mt-ust"><div class="mt-ust-ic"><img src="img/logo-acik.png" alt="Siemens Alsancak" /><div class="mt-no"><small>Teklif no</small><b>${p.id}</b></div></div></header>
    <main class="mt-govde">
      <section class="mt-hero">
        <small>Size özel teklif</small>
        <h1>${p.m}</h1>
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
        <div class="mt-urunler">${h.satirlar.map((s) => html`<article class="mt-urun" key=${s.kod}>
          <button class="mt-urun-gorsel" onClick=${() => setDetay(s)} aria-label=${s.kod + ' ayrıntı'}><${UrunGorsel} u=${s.u || s} boyut=${96} /></button>
          <div class="mt-urun-bilgi">
            <div class="mt-kod-sira"><button class="mt-kod" onClick=${() => setDetay(s)}>${s.kod}<${Ikon} ad="bilgi" boyut=${14} /></button>${kmpKodlar.has(s.kod) ? html`<span class="mt-kampanyali"><${Ikon} ad="etiket" boyut=${12} />Kampanyalı</span>` : null}${cekKod[s.kod] ? html`<span class="mt-cekli"><${Ikon} ad="kutu" boyut=${12} />+${tl(cekKod[s.kod])} hediye çeki</span>` : null}</div>
            <h3>${s.u ? s.u.ad : s.ad}</h3>
            ${s.u && s.u.kategori === 'Set' ? html`<p class="mt-set">${(s.u.parcalar || []).length} parçalı set${s.u.setAvantaj ? ` · set avantajı ${tl(s.u.setAvantaj)}` : ''}</p>` : null}
            <div class="mt-fiyat">${s.iskonto ? html`<s>${tl(s.perakende)}</s>` : null}<b>${tl(s.birim)}</b>${s.iskonto ? html`<em>${yuzdeYaz(s.iskonto)} indirim</em>` : null}</div>
            ${s.adet > 1 ? html`<div class="mt-adet">${s.adet} adet · toplam <b>${tl(s.toplam)}</b></div>` : null}
          </div>
        </article>`)}</div>
      </section>
      <section class="mt-ozet">
        <div class="oz-satir"><span>Liste fiyatı toplamı</span><b>${tl(h.liste)}</b></div>
        ${h.satirIndirim ? html`<div class="oz-satir eksi"><span>Ürün indirimleri</span><b>−${tl(h.satirIndirim)}</b></div>` : null}
        ${kampanyalar.map((x) => html`<div class="oz-satir eksi"><span>Kampanya: ${x.ad}</span><b>−${tl(x.tutar)}</b></div>`)}
        ${p.e ? html`<div class="oz-satir eksi"><span>Size özel ek indirim (${yuzdeSayi(p.e)})</span><b>−${tl(h.ekTutar)}</b></div>` : null}
        ${hediyeler.map((x) => html`<div class="oz-satir"><span>Hediye: ${x.u ? x.u.ad : x.kod}</span><b class="yesil">Hediye</b></div>`)}
        ${cekToplam ? html`<div class="oz-satir oz-cek-satir"><span>${cekAd} (ayrıca verilir)</span><b>+${tl(cekToplam)}</b></div>` : null}
        <div class="oz-genel"><span>Ödenecek tutar</span><b>${tl(h.genel)}</b><small>${(d && d.ayarlar.kdvNotu) || 'Fiyatlara KDV dahildir.'}</small></div>
      </section>
      ${p.n ? html`<section class="mt-not"><${Ikon} ad="mesaj" boyut=${18} /><div><b>Mağazanın notu</b><p>${p.n}</p></div></section>` : null}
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
          ${p.ht ? html`<a class="btn btn-wa btn-buyuk" href=${waLink(p.ht, `Merhaba, ${p.id} numaralı teklif hakkında bilgi almak istiyorum.`)} target="_blank" rel="noopener"><${Ikon} ad="mesaj" />WhatsApp</a>` : null}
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
    ${onay === 'sor' ? html`<${Modal} baslik="Teklifi onaylıyor musunuz?" alt=${`${p.id} · ${tl(h.genel)}`} kapat=${() => setOnay(null)}
      alttaki=${html`<button class="btn" onClick=${() => setOnay(null)}>Vazgeç</button><button class="btn btn-ana" onClick=${onayla}><${Ikon} ad="onay" boyut=${16} />Evet, onaylıyorum</button>`}>
      <p class="soluk">Onayınız ${p.s} şubesine iletilir; ekibimiz teslimat ve ödeme için sizi arar.</p><//>` : null}
    ${onay === 'yeni' ? html`<${Modal} kapat=${() => setOnay('tamam')}>
      <div style="text-align:center;padding:10px 0 4px"><div class="basari-ikon" style="margin:0 auto 14px"><${Ikon} ad="onay" boyut=${26} /></div>
        <h3 style="font-size:20px">Teşekkürler!</h3><p class="soluk" style="margin:6px 0 18px">Onayınız ${p.s} şubesine iletildi. Ekibimiz en kısa sürede sizi arayacak.</p>
        <button class="btn btn-ana btn-buyuk tam" onClick=${() => setOnay('tamam')}>Tamam</button></div><//>` : null}
    <${Toaster} />
  </div>`;
}
