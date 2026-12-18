// Siemens Alsancak · Teklif Sistemi — Saturday Online
import { html, render, useState, useEffect, useMemo, useRef } from '../vendor/preact-htm.js';
import {
  SUBELER, SUBE_RENK, tl, yuzde, yuzdeSayi, tarih, saat, once, kalanGun, telNorm, telGoster, adNorm,
  hesapla, efektifBirim, toplamIskonto, dbYukle, degistir, useDb, urunBul, urunAra, benzerUrunler,
  kategoriler, kategoriKisa, aktifKullanici, yoneticiMi, tumunuGorur, gorunurTeklifler, kullaniciBul, gercekDurum,
  fiyatKarsilastir, musteriLinki, waLink, sayiOku, girisYap, cikisYap, sifreDegistir, sifreVer, kullaniciOlustur, yeniTeklifNo, useCakisma, hataBildirici, kullaniciAdi,
  kampanyaHesapla, kampanyaDurumu, slotUyar, sayi, toptanAl, toptanOrani, kategoriSira, musteriGizli,
  teklifHesap, maliyetModu, fiyatla, iskontoBul, maliyetIskontosu, maliyetAl, yeniSurumVarMi, ozelListe, urunGorunum, kampanyaDisi, satirEki, ozelsizTaban, onlineTutari, ONLINE_TAKSIT,
  GECERLILIK_GUNLERI, gecerlilikGunu, fiyatAyi, aySonu, teklifBitisi, odemeBekliyor, ODEMELER, NAKIT_YERLERI, odemeYazi, satisTarihi, yuvarla, tlKurus, satisTutari,
  odemeParcalari, parcaYazi, tumKampanyalar, acikKalan, acikSonGun, acikGunFarki, kaporaParcasi, parcaPesin as pesinKarsiligi, yerelGun, gunTarihi, satisMi, debitMi,
  ozelFiyatKaydet, ozelFiyatSil, fiyatIslemleri, taksitOranlari,
} from './temel.js?v=46';
import { Ikon, Toaster, toast, Modal, Avatar, Durum, Sube, Anahtar, UrunGorsel, Adet, IskontoGirdi, Bos, panoyaKopyala, disTiklama, kategoriIkon } from './ui.js?v=46';
import { MusteriTeklif, TaksitTablosu } from './musteri.js?v=46';
import { ListeYukle, sablonIndir } from './yukle.js?v=46';
import { KartOranlari } from './oranlar.js?v=46';
import { Raporlar } from './rapor.js?v=46';

// sunucu hataları ekranda bildirim olarak çıkar
hataBildirici((m) => toast(m, 'hata'));

// ---------- yardımcılar ----------
const sonraGun = (iso, g) => { const t = new Date(iso); t.setDate(t.getDate() + Number(g)); return t.toISOString(); };
const tutar = (t, adim) => teklifHesap(t, adim).genel;
const toptanGorur = (k) => yoneticiMi(k) || !!(k && k.yetki && k.yetki.toptanGor);
// kartla ödemede seçilebilen taksit sayıları: 1 = tek çekim, sonra kart oranlarındaki sayılar (taksitOranlari: yöneticinin girdiği
// oranlar, yoksa js/taksit.js; tablo boşsa 2–9)
const taksitSayilari = () => {
  const s = new Set();
  (taksitOranlari().programlar || []).forEach((p) => Object.keys(p.oranlar || {}).forEach((n) => { if (Number(n) > 1) s.add(Number(n)); }));
  return [1, ...(s.size ? [...s].sort((a, b) => a - b) : [2, 3, 4, 5, 6, 7, 8, 9])];
};
// kartla çekilecek tutar (Şeref, 4 Ara 2026: taksit seçilince tutar görünsün, küsürat elle girilsin, 2.000 TL'ye kadar oynama
// kabul): peşin × (1 + oran), müşteri sayfasındaki ödeme tablosuyla aynı yuvarlama. Raporda satış tutarı bu tutardır (satisTutari).
// Oran (Şeref, 10 Ara 2026: debit ve kredi kartı farklı, kredi kartında bankaya göre komisyon; v45'ten beri Yönetim → Kart oranları):
//   banka kartı (debit): debit oranı; kredi kartıyla tek çekim: kartın bankasının tek çekim oranı (programlar[].tek; sayfada oranı
//   verilmeyen bankada ve "Diğer kart"ta genel tek çekim oranı); n taksit: kartın programının oranı. Bu yüzden kredi kartında
//   tek çekimde de kart (program) seçilir.
const KART_OYNAMA = 2000;
// nakit / havalede alınan tutar da teklif tutarından aynı sınırla oynayabilir (Şeref, 4 Ara 2026: "nakit ya da havale seçtikten sonra
// tutarı tekrar düzenleyebilmesi gerekiyor"); daha büyük indirim teklifte iskontoyla (yetki sınırı, yönetici onayı) verilir.
const NAKIT_OYNAMA = KART_OYNAMA;
const DIGER_KART = 'Diğer kart';
const oranVar = (x) => x != null && x !== '' && Number.isFinite(Number(x));
const genelTek = () => Number(taksitOranlari().tekCekim) || 0;
const debitOrani = () => { const d = taksitOranlari().debit; return oranVar(d) ? Number(d) : 0; };
// n taksitte seçilebilen kartlar ({ ad, banka, oranlar: { n: oran } }). Tek çekimde her program (oranı yoksa genel oranla, genel: true)
// ve "Diğer kart"; taksit tablosu boşsa tek çekimde de kart sorulmaz (genel oran).
const kartProgramlari = (n) => {
  const pr = taksitOranlari().programlar || [];
  if (Number(n) === 1) {
    if (!pr.length) return [];
    return [...pr.map((p) => ({ ad: p.ad, banka: p.banka, genel: !oranVar(p.tek), oranlar: { 1: oranVar(p.tek) ? Number(p.tek) : genelTek() } })),
      { ad: DIGER_KART, banka: '', genel: true, diger: true, oranlar: { 1: genelTek() } }];
  }
  return pr.filter((p) => p.oranlar && oranVar(p.oranlar[n]));
};
// kart ödemesinin (ya da parçasının) vade farkı oranı. tur 'debit': debit oranı. Kredi kartında taksit seçilmediyse ya da o sayıda
// kart programı varken kart seçilmediyse NaN (henüz hesaplanamaz); o taksit sayısında kart programı yoksa taksitte 0, tek çekimde genel oran.
const kartOrani = (n, programAd, tur) => {
  if (tur === 'debit') return debitOrani();
  if (!n) return NaN;
  const pr = kartProgramlari(n);
  if (!pr.length) return Number(n) === 1 ? genelTek() : 0;
  const p = pr.find((x) => x.ad === programAd);
  return p ? Number(p.oranlar[n]) : NaN;
};
const kartTutari = (pesin, n, programAd, tur) => {
  const r = kartOrani(n, programAd, tur);
  return pesin > 0 && Number.isFinite(r) ? Math.round(pesin * (1 + r)) : 0;
};
// ödeme parçası türleri (parçalı ödeme, kapora, tahsilat): girdide 'debit' ayrı tür, kayıtta { tur: 'kart', kartTur: 'debit' };
// Siemens online (v41) { tur: 'online', tutar }
const PARCA_TURLERI = [['nakit', 'Nakit / havale', 'nakit'], ['kart', 'Kredi kartı', 'kart'], ['debit', 'Banka kartı', 'kart'], ['online', 'Siemens online', 'online']];
const parcaGirdiTuru = (p) => (p && p.tur === 'kart' && debitMi(p) ? 'debit' : (p && p.tur) || 'nakit');
// vade farkı ya da komisyon olmayan parça: nakit / havale ve Siemens online (peşin karşılığı tutarın kendisi)
const oransiz = (tur) => tur === 'nakit' || tur === 'online';
// girdideki parçanın kayıt biçimi (nakitte yer, kartta taksit, program, kartla çekilen tutar ve peşin karşılığı)
const parcaKaydi = (x, tutar, pesin) => (x.tur === 'nakit' ? { tur: 'nakit', yer: x.yer, tutar }
  : x.tur === 'online' ? { tur: 'online', tutar }
  : x.tur === 'debit' ? { tur: 'kart', kartTur: 'debit', taksit: 1, tutar, pesin }
  : { tur: 'kart', taksit: x.taksit, ...(x.program ? { program: x.program } : {}), tutar, pesin });
// kart seçeneğinin yazısı (seçim listeleri): "Bonus · vade farkı %4,06", "World · vade farkı %4,25 (genel oran)"
const programSecenek = (p, n) => `${p.ad} · vade farkı ${oranYaz(p.oranlar[n])}${p.genel && !p.diger ? ' (genel oran)' : ''}`;
const PARCA_EN_COK = 4;
const kurus = (x) => Math.round(x * 100) / 100;
const oranYaz = (r) => '%' + ((Number(r) || 0) * 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tutarMetni = (x) => (Number.isInteger(x) ? sayi(x) : x.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const araligi = (v) => (v.length === 1 ? yuzdeSayi(v[0]) : `${yuzdeSayi(v[0])} … ${yuzdeSayi(v[v.length - 1])}`);
// ek iskontonun kısa açıklaması. Elle yazılan genel toplam ara toplamın üstündeyse ek iskonto eksidir: fiyat farkı (Şeref, 4 Ara 2026).
// v28: özel fiyatlı ürünü olan teklifte yüzde özel fiyatlılar hariç tutara göredir (ekOzelsiz)
// v31: set fiyatıyla satılan ürünler de hariçtir ("set fiyatı hariç")
const sabitHaric = (t) => {
  const set = (t.kalemler || []).some((x) => x.set);
  const ozel = (t.kalemler || []).some((x) => x.liste && !x.set && (maliyetModu(t) || x.liste === 'sabit'));
  return set && ozel ? 'özel ve set fiyatı hariç' : set ? 'set fiyatı hariç' : 'özel fiyat hariç';
};
const ekAciklama = (t) => {
  if (!t.ekIskonto) return '';
  const ozelsiz = t.ekOzelsiz != null;
  const e = ozelsiz ? t.ekOzelsiz : t.ekIskonto;
  if (e < 0) return ` · elle tutar +${yuzdeSayi(-e)}${ozelsiz ? ', ' + sabitHaric(t) : ''}`;
  const notlar = [t.elleToplam ? 'elle tutar' : '', ozelsiz ? sabitHaric(t) : ''].filter(Boolean);
  return ` + ${yuzdeSayi(e)} ek${notlar.length ? ` (${notlar.join(', ')})` : ''}`;
};
// teklifin fiyat özeti: satır iskontoları (net toptan teklifinde net toptandan, perakende teklifinde perakendeden)
function iskontoOzeti(t) {
  const net = maliyetModu(t);
  const v = [...new Set(t.kalemler.map((x) => (net ? maliyetIskontosu(x) : x.iskonto || 0)))].sort((a, b) => a - b);
  let s = araligi(v);
  if (v.length === 1 && v[0] === 0) s = net ? 'net toptan' : 'liste';
  else if (net) s = 'net toptan −' + s;
  s += ekAciklama(t);
  return t.kampanyaTutar ? `${s} + kampanya` : s;
}
// satırın fiyat açıklaması (başka şubenin teklifiyle karşılaştırmada)
const satirAciklama = (t, x) => (maliyetModu(t) ? `net toptan −${yuzdeSayi(maliyetIskontosu(x))}` : yuzdeSayi(x.iskonto || 0)) + ekAciklama(t);
// onay bekleyen teklifin sınır açıklaması
function sinirOzeti(t, ku) {
  const mx = Math.max(...t.kalemler.map((x) => toplamIskonto(maliyetModu(t) ? maliyetIskontosu(x) : x.iskonto, satirEki(t, x))));
  return `iskonto ${yuzdeSayi(mx)} (sınır ${yuzdeSayi(ku ? ku.yetki.maxIskonto : 10)})`;
}
const kampanyaKodlari = (kampanyalar) => {
  const m = {};
  (kampanyalar || []).forEach((k) => k.kodlar.forEach((c) => { (m[c] = m[c] || []).push(k.ad); }));
  return m;
};
// kampanya bloğu: uygulanan kampanyalar ve tek ürün eksik olanların önerisi
function KampanyaBlok({ uygulanan, cekler, oneriler, oneriSec, kapat, kapali, geriAc, maliyetli }) {
  if (!uygulanan.length && !(cekler || []).length && !(oneriler || []).length && !(kapali || []).length) return null;
  return html`<div class="kampanya-blok">
    ${(cekler || []).map((c) => html`<div class="kmp-satir cek">
      <span class="kmp-ikon"><${Ikon} ad="etiket" boyut=${16} /></span>
      <div><b>${c.ad}</b><small>${c.kod}${c.adet > 1 ? ` × ${c.adet}` : ''} · fiyattan düşülmez, müşteriye çek verilir</small></div>
      <span class="rozet rozet-cek">+${tl(c.tutar)} çek</span>
    </div>`)}
    ${uygulanan.map((k) => html`<div class=${'kmp-satir ' + (k.tur === 'hediye' ? 'hediye' : 'uygulandi')}>
      <span class="kmp-ikon"><${Ikon} ad=${k.tur === 'hediye' ? 'kutu' : 'etiket'} boyut=${16} /></span>
      <div><b>${k.ad}</b><small>${k.kodlar.join(' + ')}${k.tur === 'hediye' ? ` · ${k.hediyeKod} hediye` : k.tur === 'set' ? ` · set fiyatı ${tl(k.setFiyat)}, iskonto yok` : ` · duyurulan ${k.kampanya ? tl(k.kampanya) : '—'} · teklife hak ediş ${tl(k.hakedis)}`}</small></div>
      <span class="kmp-sag">${k.tur === 'hediye' ? html`<span class="rozet rozet-teal">Hediye</span>` : html`<b class="eksi">−${tl(k.hakedis)}</b>`}
        ${kapat ? html`<button class="ikon-btn kmp-kapat" title="Bu teklifte uygulama" aria-label="Bu teklifte uygulama" onClick=${() => kapat(k.id)}><${Ikon} ad="kapat" boyut=${14} /></button>` : null}</span>
    </div>`)}
    ${(oneriler || []).map((o) => html`<div class="kmp-satir oneri">
      <span class="kmp-ikon"><${Ikon} ad="arti" boyut=${16} /></span>
      <div><b>${o.slot.ad} ${o.degisim ? 'seçilirse' : 'eklenirse'} ${o.tur === 'set' ? 'set fiyatı' : 'kampanya'} uygulanır</b><small>${o.ad}${o.tur === 'set' ? ` · set fiyatı ${tl(o.setFiyat)}` : ''}${o.tutar ? ` · teklifte ${tl(o.tutar)} düşülür` : o.hediyeKod ? ` · ${o.hediyeKod} hediye` : ''}</small>
        ${(o.ozelEngel || []).length ? html`<small class="oneri-ozel">${o.ozelEngel.join(', ')} özel fiyatlı olduğu için bu kampanyaya girmez</small>` : null}
        ${(o.ayniTur || []).length ? html`<small class="oneri-ozel">Aynı türden iki ürüne uygulanmaz (${o.ayniTur.map((t) => { const a = t.toLocaleLowerCase('tr-TR'); return `${a} + ${a}`; }).join(', ')})</small>` : null}</div>
      ${oneriSec ? html`<button class="btn btn-mini btn-ikincil" onClick=${() => oneriSec(o)}>Uygun ürünler</button>` : null}
    </div>`)}
    ${(kapali || []).length ? html`<div class="kmp-kapali"><${Ikon} ad="bilgi" boyut=${14} />Bu teklifte uygulanmayan: ${kapali.map((x, i) => html`${i ? ', ' : ''}<button class="baglanti" onClick=${() => geriAc(x.id)}>${x.ad} (geri al)</button>`)}</div>` : null}
  </div>`;
}
function ozetSatiri(u) {
  if (!u) return '';
  if (u.kategori === 'Set') return (u.parcalar || []).join(' + ') + (u.setFiyat ? ` · set fiyatı ${tl(u.setFiyat)}, iskonto yok` : '') + (u.setAvantaj ? ` · set avantajı ${tl(u.setAvantaj)}` : '');
  return (u.ozellik || []).slice(0, 3).map(([a, b]) => `${a} ${b}`).join(' · ');
}
function useRota() {
  const [h, set] = useState(location.hash || '#/');
  useEffect(() => {
    const f = () => set(location.hash || '#/');
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const [yol, sorgu] = h.replace(/^#/, '').split('?');
  return { parca: yol.split('/').filter(Boolean), sorgu: new URLSearchParams(sorgu || ''), ham: h };
}
const git = (y) => { location.hash = y; };
// yeni sürüm yayınlanınca uzun süre açık kalan sekmeye haber ver (eski sürüm eski fiyat yöntemiyle çalışır)
const BU_SURUM = new URL(import.meta.url).searchParams.get('v');
function useYeniSurum() {
  const [var_, setVar] = useState(false);
  useEffect(() => {
    let iptal = false;
    const bak = async () => { if (await yeniSurumVarMi(BU_SURUM) && !iptal) setVar(true); };
    const gorunur = () => { if (document.visibilityState === 'visible') bak(); };
    const zaman = setInterval(bak, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', gorunur);
    bak();
    return () => { iptal = true; clearInterval(zaman); document.removeEventListener('visibilitychange', gorunur); };
  }, []);
  return var_;
}
async function cikis() { await cikisYap(); git('#/giris'); }

// ---------- giriş ----------
function GirisSol() {
  return html`<section class="giris-sol">
      <img src="img/logo-koyu.png" alt="Siemens Alsancak" class="giris-logo" />
      <h1>Dört şube.<br />Tek teklif sistemi.</h1>
      <ul>
        <li><${Ikon} ad="link" />Teklifi hazırla, müşteriye link olarak gönder</li>
        <li><${Ikon} ad="kalkan" />Aynı müşteriye iki şubeden iki fiyat çıkmasın</li>
        <li><${Ikon} ad="kisiler" />Kim kime ne teklif verdi, tek ekranda</li>
      </ul>
      <div class="giris-subeler">${SUBELER.map((s) => html`<span><i style=${'background:' + SUBE_RENK[s]}></i>${s}</span>`)}</div>
    </section>`;
}
function Giris() {
  const db = useDb();
  const [k, setK] = useState('');
  const [sifre, setSifre] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  useEffect(() => { document.title = 'Giriş · Siemens Alsancak Teklif Sistemi'; }, []);
  const gonder = async (e) => {
    e.preventDefault();
    if (!k.trim() || !sifre) { setHata('Kullanıcı adı ve şifreyi yazın.'); return; }
    setHata(''); setBekle(true);
    try { await girisYap(k, sifre); git('#/ozet'); } catch (er) { setHata(er.message || String(er)); }
    setBekle(false);
  };
  return html`<div class="giris">
    <${GirisSol} />
    <section class="giris-sag">
      <form class="giris-kart" onSubmit=${gonder}>
        <h2>Giriş yap</h2>
        <p>Kullanıcı adınız ve şifrenizle girin. Hesabınız yoksa yöneticiden isteyin.</p>
        ${db.baglantiYok ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span>Sunucu bağlantısı henüz ayarlanmadı.</span></div>` : null}
        <label class="alan"><span>Kullanıcı adı</span><input value=${k} onInput=${(e) => setK(e.target.value)} placeholder="ör. goztepe" autocomplete="username" autocapitalize="none" spellcheck="false" /></label>
        <label class="alan"><span>Şifre</span><input type="password" value=${sifre} onInput=${(e) => setSifre(e.target.value)} autocomplete="current-password" /></label>
        ${hata ? html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null}
        <button type="submit" class="btn btn-ana btn-buyuk tam" disabled=${bekle || db.baglantiYok}>${bekle ? 'Giriş yapılıyor…' : html`Giriş yap <${Ikon} ad="sag" />`}</button>
      </form>
      <p class="giris-not">Siemens Alsancak · Saturday Online</p>
    </section>
  </div>`;
}
function Bekleme({ baslik, metin, cikisVar }) {
  return html`<div class="giris">
    <${GirisSol} />
    <section class="giris-sag"><div class="giris-kart">
      <h2>${baslik}</h2><p>${metin}</p>
      ${cikisVar ? html`<button class="btn btn-buyuk tam" onClick=${cikis}><${Ikon} ad="degistir" boyut=${16} />Çıkış yap</button>` : null}
    </div></section>
  </div>`;
}
function SifreDegistir({ kapat }) {
  const [s1, setS1] = useState('');
  const [s2, setS2] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const kaydet = async () => {
    if (s1.length < 6) { setHata('Şifre en az 6 karakter olmalı.'); return; }
    if (s1 !== s2) { setHata('İki şifre aynı değil.'); return; }
    setBekle(true);
    try { await sifreDegistir(s1); toast('Şifreniz değişti'); kapat(); } catch (e) { setHata(e.message || String(e)); }
    setBekle(false);
  };
  return html`<${Modal} baslik="Şifremi değiştir" alt="Yeni şifre bir sonraki girişte geçerli olur." kapat=${kapat}
    alttaki=${html`<button class="btn" onClick=${kapat}>Vazgeç</button><button class="btn btn-ana" disabled=${bekle} onClick=${kaydet}>Kaydet</button>`}>
    <div class="kk-form">
      <label class="alan"><span>Yeni şifre</span><input type="password" value=${s1} onInput=${(e) => setS1(e.target.value)} autocomplete="new-password" /></label>
      <label class="alan"><span>Yeni şifre (tekrar)</span><input type="password" value=${s2} onInput=${(e) => setS2(e.target.value)} autocomplete="new-password" /></label>
    </div>
    ${hata ? html`<div class="uyari-satir kirmizi" style="margin-top:12px"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null}
  <//>`;
}
// yönetici, şifresini unutan kullanıcıya yeni şifre verir
function SifreVer({ u, kapat }) {
  const [s, setS] = useState('');
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const kaydet = async () => {
    if (s.length < 6) { setHata('Şifre en az 6 karakter olmalı.'); return; }
    setHata(''); setBekle(true);
    try { await sifreVer(u.id, s); toast(`${u.ad} için yeni şifre kaydedildi; kişiye iletin`); kapat(); } catch (e) { setHata(e.message || String(e)); }
    setBekle(false);
  };
  return html`<${Modal} baslik=${u.ad + ' · yeni şifre'} alt=${'Kullanıcı adı: ' + u.kullanici + '. Kendisi girince "Şifremi değiştir"den değiştirebilir.'} kapat=${kapat}
    alttaki=${html`<button class="btn" onClick=${kapat}>Vazgeç</button><button class="btn btn-ana" disabled=${bekle} onClick=${kaydet}>${bekle ? 'Kaydediliyor…' : 'Kaydet'}</button>`}>
    <div class="kk-form">
      <label class="alan"><span>Yeni şifre</span><input value=${s} onInput=${(e) => setS(e.target.value)} placeholder="en az 6 karakter" autocomplete="new-password" autocapitalize="none" spellcheck="false" autofocus /><small>Kişiye siz iletin.</small></label>
    </div>
    ${hata ? html`<div class="uyari-satir kirmizi" style="margin-top:12px"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null}
  <//>`;
}

// ---------- kabuk ----------
function Kabuk({ k, aktif, children }) {
  const db = useDb();
  const [menu, setMenu] = useState(false);
  const [sifreAcik, setSifreAcik] = useState(false);
  const yon = yoneticiMi(k);
  // dikkat: açık çakışma ve onay bekleyen (bütün şubeleri görene); bu ay onaylanıp ödeme şekli girilmemiş satış (yöneticiye hepsi, diğerlerine kendi)
  const dikkat = (tumunuGorur(k)
    ? db.teklifler.filter((t) => (t.cakisma && t.cakisma.var && t.cakisma.durum === 'acik') || gercekDurum(t) === 'onay-bekliyor').length : 0)
    + db.teklifler.filter((t) => (yon || t.kullaniciId === k.id) && ((odemeBekliyor(t) && gercekDurum(t) === 'onaylandi')
      || (gercekDurum(t) === 'acik-hesap' && acikGunFarki(t) < 0))).length; // açık hesabın son ödeme günü geçti
  const linkler = [
    ['ozet', 'Özet', 'ev'], ['yeni', 'Yeni teklif', 'arti'], ['teklifler', 'Teklifler', 'liste'],
    ['musteriler', 'Müşteriler', 'kisiler'], ['urunler', 'Fiyat listesi', 'kutu'], ['kampanyalar', 'Kampanyalar', 'etiket'], ['raporlar', 'Raporlar', 'grafik'], yon ? ['yonetim', 'Yönetim', 'ayar'] : null,
  ].filter(Boolean);
  return html`<div class="kabuk">
    <aside class=${'yan' + (menu ? ' acik' : '')}>
      <div class="yan-logo"><img src="img/logo-koyu.png" alt="Siemens Alsancak" /><span>Teklif Sistemi</span></div>
      <nav>${linkler.map(([y, ad, ik]) => html`<a href=${'#/' + y} class=${'yan-link' + (aktif === y ? ' aktif' : '') + (y === 'yeni' ? ' vurgu' : '')} onClick=${() => setMenu(false)}>
        <${Ikon} ad=${ik} /><span>${ad}</span>${y === 'ozet' && dikkat > 0 ? html`<em>${dikkat}</em>` : null}</a>`)}</nav>
      <div class="yan-alt">
        <div class="yan-kisi"><${Avatar} k=${k} boyut=${34} /><div><b>${k.ad}</b><small>${k.unvan} · ${k.sube}</small></div></div>
        <a class="yan-cikis" href="#/giris" onClick=${(e) => { e.preventDefault(); setSifreAcik(true); }}><${Ikon} ad="kilit" boyut=${16} />Şifremi değiştir</a>
        <a class="yan-cikis" href="#/giris" onClick=${(e) => { e.preventDefault(); cikis(); }}><${Ikon} ad="degistir" boyut=${16} />Çıkış yap</a>
      </div>
    </aside>
    ${menu ? html`<div class="yan-perde" onClick=${() => setMenu(false)}></div>` : null}
    <div class="ana">
      <header class="ust-mobil">
        <button class="ikon-btn" onClick=${() => setMenu(true)} aria-label="Menü"><${Ikon} ad="menu" /></button>
        <img src="img/logo-acik.png" alt="Siemens Alsancak" />
        <${Avatar} k=${k} boyut=${30} />
      </header>
      <main class="icerik">${children}</main>
    </div>
    ${sifreAcik ? html`<${SifreDegistir} kapat=${() => setSifreAcik(false)} />` : null}
    <${Toaster} />
  </div>`;
}

// başka şubenin teklifinde müşteri adı ve telefonu yerine "Gizli müşteri" (yönetici hepsini görür)
function MusteriAdi({ t, k, tel }) {
  if (musteriGizli(t, k)) return html`<b class="gizli-musteri" title="Başka şubenin müşterisi: adı ve telefonu gizli"><${Ikon} ad="kilit" boyut=${12} />Gizli müşteri</b>${tel ? html`<small>${t.sube} şubesinin müşterisi</small>` : null}`;
  return html`<b>${t.musteri.ad}</b>${tel ? html`<small>${telGoster(t.musteri.tel)}</small>` : null}`;
}
const musteriYazi = (t, k) => (musteriGizli(t, k) ? `${t.sube} şubesinin müşterisi` : t.musteri.ad);

// ---------- özet ----------
function Ozet({ k }) {
  const db = useDb();
  const adim = db.ayarlar.yuvarlama;
  const yon = tumunuGorur(k);
  const yonetici = yoneticiMi(k);
  const tum = gorunurTeklifler(db, k);
  const otuz = Date.now() - 30 * 864e5;
  // satış rakamları: yönetici ekibin tamamını, diğer kullanıcılar yalnız kendi tekliflerini görür
  const kendi = yonetici ? tum : tum.filter((t) => t.kullaniciId === k.id);
  const son = kendi.filter((t) => t.durum !== 'taslak' && new Date(t.olusturma).getTime() >= otuz);
  const toplam = son.reduce((a, t) => a + tutar(t, adim), 0);
  const onay = son.filter((t) => t.durum === 'onaylandi');
  // onaylanan tekliflerin teklifteki tutarları (Şeref, 8 Ara 2026: "onaylanan tekliflerin toplam tutarını görmek istiyor"); kutu rapora gider
  const onayTutar = onay.reduce((a, t) => a + tutar(t, adim), 0);
  const acik = son.filter((t) => ['gonderildi', 'goruldu'].includes(gercekDurum(t)));
  const cakisma = tum.filter((t) => t.cakisma && t.cakisma.var && t.cakisma.durum === 'acik');
  const onayBek = tum.filter((t) => gercekDurum(t) === 'onay-bekliyor');
  // bu ay onaylanıp ödeme şekli girilmemiş satışlar (yönetici hepsini, diğerleri kendi satışlarını görür)
  const odemeBek = kendi.filter((t) => odemeBekliyor(t) && gercekDurum(t) === 'onaylandi');
  // açık hesaplar (kapora alındı, kalan bekleniyor); son ödeme günü geçenler dikkat listesinde (Şeref, 9 Ara 2026)
  const acikHesap = kendi.filter((t) => gercekDurum(t) === 'acik-hesap');
  const acikGec = acikHesap.filter((t) => acikGunFarki(t) < 0).sort((a, b) => acikGunFarki(a) - acikGunFarki(b));
  const s = new Date().getHours();
  const selam = s < 12 ? 'Günaydın' : s < 18 ? 'İyi günler' : 'İyi akşamlar';
  const sonTeklifler = [...tum].sort((a, b) => new Date(b.olusturma) - new Date(a.olusturma)).slice(0, 7);
  const subeVeri = SUBELER.map((sb) => {
    const ts = son.filter((t) => t.sube === sb);
    return { sb, adet: ts.length, tutar: ts.reduce((a, t) => a + tutar(t, adim), 0) };
  });
  const enCok = Math.max(1, ...subeVeri.map((x) => x.tutar));
  return html`<div>
    <div class="sayfa-bas">
      <div><h1 class="selam">${selam}, ${k.ad.split(' ')[0]}</h1><p>${yon ? 'Dört şubenin teklifleri' : `${k.sube} şubesinin teklifleri`} · ${tarih(new Date().toISOString(), { day: 'numeric', month: 'long', weekday: 'long' })}</p></div>
      <div class="eylemler"><a class="btn btn-ana btn-buyuk" href="#/yeni"><${Ikon} ad="arti" />Yeni teklif</a></div>
    </div>
    ${!yonetici ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>${yon ? 'Kendi rakamlarınız' : 'Şube görünümü'}</b><small>${yon ? '' : `Teklif listelerinde ${k.sube} şubesinin tekliflerini görüyorsunuz. `}Aşağıdaki satış rakamları yalnız sizin tekliflerinizden; ekibin raporunu yönetici görür.${yon ? '' : ' Başka şubenin verdiği teklif, aynı müşteriye teklif hazırlarken uyarı olarak çıkar.'}</small></div></div>` : null}
    <div class="kpi-izgara">
      <div class="kart kpi"><small><${Ikon} ad="liste" boyut=${15} />${yonetici ? 'Son 30 gün teklif' : 'Son 30 gün teklifleriniz'}</small><b>${son.length}</b><span>${acik.length} teklif müşteride açık</span></div>
      <div class="kart kpi"><small><${Ikon} ad="etiket" boyut=${15} />${yonetici ? 'Teklif tutarı' : 'Teklif tutarınız'}</small><b>${tl(toplam)}</b><span>son 30 gün, KDV dahil</span></div>
      <a class="kart kpi tikla" href="#/raporlar" title="Raporda onaylanan teklifler ve satışlar"><small><${Ikon} ad="onay" boyut=${15} />${yonetici ? 'Onaylanan teklifler' : 'Onaylanan teklifleriniz'}<${Ikon} ad="sag" boyut=${15} sinif="kpi-git" /></small><b>${tl(onayTutar)}</b><span>${onay.length} teklif · dönüşüm ${son.length ? yuzde(onay.length / son.length) : '%0'}${acikHesap.length ? ` · ${acikHesap.length} açık hesap` : ''}</span></a>
      <a class=${'kart kpi tikla' + (cakisma.length ? ' uyari' : '')} href="#/cakismalar" title="Çakışan teklifleri yan yana karşılaştır"><small><${Ikon} ad="uyari" boyut=${15} />Açık çakışma<${Ikon} ad="sag" boyut=${15} sinif="kpi-git" /></small><b>${cakisma.length}</b><span>aynı müşteriye farklı fiyat${cakisma.length ? ' · karşılaştır' : ''}</span></a>
    </div>
    <div class="ozet-izgara">
      <div>
        <section class="kart">
          <div class="kart-bas"><h3>Son teklifler</h3><a class="btn btn-mini" href="#/teklifler">Tümü <${Ikon} ad="sag" boyut=${14} /></a></div>
          <div class="tablo-kap"><table class="tablo"><thead><tr><th>Teklif</th><th>Müşteri</th><th class="gizle-mobil">Şube</th><th class="sag">Tutar</th><th>Durum</th></tr></thead>
            <tbody>${sonTeklifler.map((t) => html`<tr class="tik" onClick=${() => git('#/teklif/' + t.id)}>
              <td><span class="t-no">${t.no}${t.cakisma && t.cakisma.var && t.cakisma.durum === 'acik' ? html`<span class="rozet rozet-turuncu" title="Çakışma"><${Ikon} ad="uyari" boyut=${12} /></span>` : null}</span><small>${once(t.olusturma)}</small></td>
              <td class="t-musteri"><${MusteriAdi} t=${t} k=${k} /><small>${t.kalemler.slice(0, 2).map((x) => x.kod).join(', ')}${t.kalemler.length > 2 ? ` +${t.kalemler.length - 2}` : ''}</small></td>
              <td class="gizle-mobil"><${Sube} ad=${t.sube} /></td>
              <td class="sag"><b>${tl(tutar(t, adim))}</b><small>${iskontoOzeti(t)}</small></td>
              <td><${Durum} t=${t} /></td></tr>`)}</tbody></table></div>
        </section>
      </div>
      <div>
        <section class="kart">
          <div class="kart-bas"><h3>Dikkat gerektirenler</h3><small>${cakisma.length + onayBek.length + odemeBek.length + acikGec.length} kayıt</small></div>
          ${onayBek.map((t) => {
            const ku = kullaniciBul(db, t.kullaniciId);
            return html`<a class="dikkat-satir" href=${'#/teklif/' + t.id}><span class="ikon-kutu amber"><${Ikon} ad="kilit" boyut=${17} /></span>
              <div><b>${t.no} · ${musteriYazi(t, k)} — onay bekliyor</b><small>${t.sube} · ${sinirOzeti(t, ku)} · ${once(t.olusturma)}</small></div><${Ikon} ad="sag" boyut=${16} /></a>`;
          })}
          ${odemeBek.map((t) => html`<a class="dikkat-satir" href=${'#/teklif/' + t.id}><span class="ikon-kutu teal"><${Ikon} ad="kart" boyut=${17} /></span>
            <div><b>${t.no} · ${musteriYazi(t, k)} — ödeme şekli girilmedi</b><small>${t.sube} · ${tl(tutar(t, adim))} · onay ${once(satisTarihi(t))}</small></div><${Ikon} ad="sag" boyut=${16} /></a>`)}
          ${acikGec.map((t) => html`<a class="dikkat-satir" href=${'#/teklif/' + t.id}><span class="ikon-kutu mor"><${Ikon} ad="acik" boyut=${17} /></span>
            <div><b>${t.no} · ${musteriYazi(t, k)} — açık hesap, son ödeme günü geçti</b><small>${t.sube} · kalan ${tl(acikKalan(t, tutar(t, adim)))} · son gün ${tarih(gunTarihi(acikSonGun(t)), { day: 'numeric', month: 'long' })} (${-acikGunFarki(t)} gün geçti)</small></div><${Ikon} ad="sag" boyut=${16} /></a>`)}
          ${cakisma.map((t) => {
            const ilk = db.teklifler.find((x) => x.id === (t.cakisma.ilgili || [])[0]);
            const fark = ilk ? tutar(t, adim) - tutar(ilk, adim) : 0;
            const ku = kullaniciBul(db, t.kullaniciId);
            return html`<a class="dikkat-satir" href=${'#/cakismalar?t=' + t.id} title="Çakışan teklifleri karşılaştır"><span class="ikon-kutu turuncu"><${Ikon} ad="uyari" boyut=${17} /></span>
              <div><b>${t.no} · ${musteriYazi(t, k)} — farklı fiyat</b><small>${t.sube}${ku ? ` (${ku.ad})` : ''}, ${ilk ? `${ilk.sube} şubesinin ${ilk.no} teklifinden ${tl(Math.abs(fark))} ${fark < 0 ? 'düşük' : 'yüksek'}` : 'önceki teklifle farklı'}</small></div><${Ikon} ad="sag" boyut=${16} /></a>`;
          })}
          ${!cakisma.length && !onayBek.length && !odemeBek.length && !acikGec.length ? html`<div class="bos-kucuk">Bekleyen onay, ödeme ya da çakışma yok.</div>` : null}
        </section>
        ${yonetici ? html`<section class="kart">
          <div class="kart-bas"><h3>Şubeler</h3><small>son 30 gün</small></div>
          <div class="kart-govde" style="padding-top:8px;padding-bottom:10px">${subeVeri.map((x) => html`<div class="sube-bar">
            <${Sube} ad=${x.sb} /><div class="iz"><i style=${`width:${Math.max(3, (x.tutar / enCok) * 100)}%;background:${SUBE_RENK[x.sb]}`}></i></div>
            <span><b>${tl(x.tutar)}</b><small>${x.adet} teklif</small></span></div>`)}</div>
        </section>` : null}
      </div>
    </div>
  </div>`;
}

// ---------- ürün arama ----------
function vurgulaKod(kod, q) {
  const Q = String(q || '').toUpperCase().replace(/[\s.\-_/]/g, '');
  if (Q && kod.replace(/-/g, '').startsWith(Q) && !kod.includes('-')) return html`<mark>${kod.slice(0, Q.length)}</mark>${kod.slice(Q.length)}`;
  return kod;
}
function UrunArama({ urunler, ekle, toptanGor, baslangic, istek }) {
  const [q, setQ] = useState(baslangic || '');
  const [acik, setAcik] = useState(!!baslangic);
  const [kat, setKat] = useState(null);
  const [yuva, setYuva] = useState(null); // kampanya önerisinden gelen filtre
  const [sec, setSec] = useState(0);
  const kutu = useRef(null);
  const girdi = useRef(null);
  const katlar = useMemo(() => kategoriler(urunler), [urunler]);
  // özel fiyat listeleri ayrı süzgeç: "ozel:sabit" (Sabit fiyat), "ozel:dinamik" (Özel fiyat), "ozel:kampanya", "ozel:online"
  // (Siemens online taksitli), "ozel:ex"
  const ozelSayi = useMemo(() => Object.fromEntries(['sabit', 'dinamik', 'kampanya', 'online', 'ex'].map((l) => [l, urunler.filter((u) => u.ozel && u.ozel.liste === l && u.perakende && !u.pasif).length])), [urunler]);
  const sonuc = useMemo(() => {
    if (yuva) return urunAra(urunler, q, kat, 60).filter((u) => slotUyar(yuva.slot, u)).slice(0, 40);
    const ozelKat = kat && kat.startsWith('ozel:') ? kat.slice(5) : null;
    if (ozelKat) return urunAra(urunler.filter((u) => u.ozel && u.ozel.liste === ozelKat), q, null, 80);
    // tam listede (370+ ürün) aynı aileden çok model çıkar: liste kayar, sınıra gelince "+" yazar
    return (q || kat) ? urunAra(urunler, q, kat, kat && !q ? 60 : 30) : [];
  }, [q, kat, urunler, yuva]);
  disTiklama(kutu, () => setAcik(false), acik);
  useEffect(() => { if (baslangic && girdi.current) girdi.current.focus(); }, []);
  useEffect(() => { setSec(0); }, [q, kat, yuva]);
  useEffect(() => {
    if (!istek) return;
    setYuva(istek); setKat((istek.slot.kategoriler || [])[0] || null); setQ(''); setAcik(true);
    if (kutu.current) kutu.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (girdi.current) girdi.current.focus({ preventScroll: true });
  }, [istek]);
  const sec_ = (u) => { ekle(u); setQ(''); setKat(null); setYuva(null); setAcik(false); if (girdi.current) girdi.current.focus(); };
  const tus = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAcik(true); setSec((s) => Math.min(s + 1, sonuc.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSec((s) => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (sonuc[sec]) sec_(sonuc[sec]); }
    else if (e.key === 'Escape') setAcik(false);
  };
  return html`<div class="arama" ref=${kutu}>
    <div class="arama-kutu">
      <${Ikon} ad="ara" />
      <input ref=${girdi} value=${q} placeholder="Ürün kodu ya da adı yazın — ör. EO6, KG55, kahve" autocomplete="off" spellcheck="false"
        onInput=${(e) => { setQ(e.target.value); setAcik(true); }} onFocus=${() => setAcik(true)} onKeyDown=${tus} aria-label="Ürün ara" />
      ${q ? html`<button class="ikon-btn temizle" onClick=${() => { setQ(''); if (girdi.current) girdi.current.focus(); }} aria-label="Temizle"><${Ikon} ad="kapat" boyut=${16} /></button>` : null}
    </div>
    <div class="kat-cipler">${[['ozel:sabit', 'Sabit fiyat', ozelSayi.sabit, 'chip-sabit', 'Nakit en dip sabit fiyat: iskonto ve kampanya yok, taksit her zamanki oranlarla'], ['ozel:dinamik', 'Özel fiyat', ozelSayi.dinamik, 'chip-dinamik', 'Dinamik listedeki özel fiyatlı ürünler (mağaza ve reklam fiyatı)'], ['ozel:kampanya', 'Kampanyalı', ozelSayi.kampanya, 'chip-ozel', 'Kahve ve süpürge kampanya listesi'], ['ozel:online', 'Siemens online', ozelSayi.online, 'chip-online', 'Kahve-süpürge listesinin Siemens online taksitli ürünleri: ' + ONLINE_TAKSIT], ['ozel:ex', 'EX stok', ozelSayi.ex, 'chip-ex', 'Stoktaki özel fiyatlı ürünler (EX listesi)']].filter((x) => x[2]).map(([c, ad, n, sinif, baslik]) => html`<button class=${'chip ' + sinif + (kat === c ? ' aktif' : '')} title=${baslik} onClick=${() => { setKat(kat === c ? null : c); setYuva(null); setAcik(true); }}>${ad}<em>${n}</em></button>`)}
      ${katlar.map((c) => html`<button class=${'chip' + (kat === c ? ' aktif' : '')} onClick=${() => { setKat(kat === c ? null : c); setYuva(null); setAcik(true); }}>${kategoriKisa(c)}</button>`)}</div>
    ${acik && (q || kat || yuva) ? html`<div class="arama-sonuc" role="listbox">
      ${yuva ? html`<div class="sonuc-ust"><${Ikon} ad="etiket" boyut=${14} /><span>${yuva.ad} kampanyasına uygun ${yuva.slot.ad.toLocaleLowerCase('tr-TR')} seçenekleri</span><button class="ikon-btn" style="width:24px;height:24px" onClick=${() => setYuva(null)} aria-label="Filtreyi kaldır"><${Ikon} ad="kapat" boyut=${13} /></button></div>` : null}
      ${sonuc.length ? sonuc.map((u, i) => html`<button class=${'sonuc-satir' + (i === sec ? ' aktif' : '')} onMouseEnter=${() => setSec(i)} onClick=${() => sec_(u)} role="option">
          <${UrunGorsel} u=${u} boyut=${46} />
          <span class="ss-orta"><span class="kod">${vurgulaKod(u.kod, q)}${u.kategori === 'Set' ? html`<span class="ss-set">SET</span>` : null}${u.ozel ? html`<span class=${'ss-ozel ' + u.ozel.liste}>${u.ozel.liste === 'ex' ? 'EX' : u.ozel.liste === 'dinamik' ? 'ÖZEL FİYAT' : u.ozel.liste === 'sabit' ? 'SABİT FİYAT' : u.ozel.liste === 'online' ? 'SIEMENS ONLINE' : 'KAMPANYALI'}</span>` : null}</span><span class="ss-ad">${u.ad}${u.ozel && u.ozel.aciklama ? html` · <em class="ss-not">${u.ozel.aciklama}</em>` : null}</span></span>
          <span class="ss-fiyat"><b>${tl(u.setFiyat || u.perakende)}</b>${u.kategori === 'Set' ? html`<small>${u.setFiyat ? 'set fiyatı · ' : ''}${(u.parcalar || []).length} ürün eklenir</small>` : null}${toptanGor && u.perakende ? html`<${ToptanEtiket} u=${u} />` : null}</span>
        </button>`) : html`<div class="bos-kucuk">${yuva ? 'Listede bu kampanyaya uygun ürün yok.' : `“${q}” için ürün bulunamadı. Kodun ilk harflerini yazmayı deneyin.`}</div>`}
      ${sonuc.length ? html`<div class="sonuc-alt"><span><kbd>↑</kbd> <kbd>↓</kbd> seç</span><span><kbd>Enter</kbd> ekle</span><span>${sonuc.length}${!yuva && sonuc.length >= (kat && !q ? 60 : 30) ? '+ sonuç · kodu uzatarak daraltın' : ' sonuç'}</span></div>` : null}
    </div>` : null}
  </div>`;
}

// toptanı olmayan ürün (dinamik listede SATIŞA KAPALI / PHASE-OUT): tahmini toptan + uyarı
const tahminiAcikla = (neden, oran) => `${neden || 'Toptan fiyatı yok'}: toptan fiyatı yok, perakende × ${yuzde(oran)} alındı`;
// ürünün ana fiyatı nihai maliyettir (toptan − montaj fiyat farkı + lojistik; Şeref, 1 Ara); hazır sette parçaların toplamı
function urunMaliyet(u) {
  if (u && u.kategori === 'Set' && (u.parcalar || []).length) {
    const ps = u.parcalar.map(urunBul).filter(Boolean).map((p) => toptanAl(p));
    const tahmini = ps.some((x) => x.toptanTahmini);
    return { toptan: ps.reduce((a, x) => a + x.toptan, 0), maliyet: ps.reduce((a, x) => a + x.maliyet, 0), toptanTahmini: tahmini, toptanNeden: tahmini ? 'Sette toptanı olmayan ürün var' : undefined };
  }
  return toptanAl(u);
}
// özel fiyat listeleri (dinamik listenin FİYAT TEKLİF ET alt bloğu, "KAHVE SÜPÜRGE KAMP" ve "EX Liste" sayfaları): teklif fiyatı
// listedeki fiyattan kurulur
const TABAN_ADI = {
  dinamik: { ad: 'Özel fiyat', den: 'özel fiyattan', in: 'özel fiyatın', i: 'özel fiyatı' },
  kampanya: { ad: 'Kampanyalı fiyat', den: 'kampanyalı fiyattan', in: 'kampanyalı fiyatın', i: 'kampanyalı fiyatı' },
  ex: { ad: 'EX fiyatı', den: 'EX fiyatından', in: 'EX fiyatının', i: 'EX fiyatını' },
  sabit: { ad: 'Sabit fiyat', den: 'sabit fiyattan', in: 'sabit fiyatın', i: 'sabit fiyatı' },
  online: { ad: 'Siemens online fiyatı', den: 'Siemens online fiyatından', in: 'Siemens online fiyatının', i: 'Siemens online fiyatını' },
};
const NET_TOPTAN_ADI = { ad: 'Net toptan', den: 'net toptandan', in: 'net toptanın', i: 'net toptanı' };
const tabanAdi = (liste) => TABAN_ADI[liste] || NET_TOPTAN_ADI;
const ozelFiyatAd = (liste) => tabanAdi(liste).ad;
// ürün ya da satır etiketi: Özel fiyat / Kampanyalı / Siemens online / EX / Sabit fiyat; stok ve not yalnız teklif ekranında ve ürün listesinde (müşteriye gitmez)
function OzelRozet({ u, liste, stok }) {
  const l = liste || (u && u.ozel && u.ozel.liste);
  if (!l) return null;
  const o = u && u.ozel;
  return html`${l === 'ex'
      ? html`<span class="rozet rozet-ex" title="EX listesi: stoktaki özel fiyatlı ürün">EX</span>`
      : l === 'sabit'
        ? html`<span class="rozet rozet-sabit" title="Sabit fiyat: nakit en dip fiyat; iskonto, ek indirim ve kampanya yok, taksit her zamanki oranlarla">Sabit fiyat</span>`
      : l === 'online'
        ? html`<span class="rozet rozet-online" title=${'Siemens online taksitli fiyat (kahve-süpürge listesi): ' + ONLINE_TAKSIT + '. Müşteriye “Siemens online taksitli” yazar; mağazanın banka oranları bu ürüne uygulanmaz, ödeme tablosu bu ürün hariç tutardan kurulur'}>Siemens online</span>`
      : l === 'dinamik'
        ? html`<span class="rozet rozet-dinamik" title="Dinamik listedeki özel fiyat (mağaza ve reklam fiyatı); ikili kampanyalara girer">Özel fiyat</span>`
        : html`<span class="rozet rozet-ozel" title="Kahve ve süpürge kampanya listesi: fiyat kampanyalı fiyattan">Kampanyalı</span>`}
    ${stok && o && o.adet != null ? html`<span class=${'rozet rozet-stok' + (o.adet > 0 ? '' : ' yok')} title="Listedeki stok adedi">Stok ${o.adet}</span>` : null}
    ${stok && o && o.aciklama ? html`<span class="rozet rozet-not" title=${o.aciklama}>${o.aciklama}</span>` : null}`;
}
// Özel fiyat (kampanyalı, online, EX, dinamik, sabit) personel ekranında veritabanındaki gibi kuruşuyla yazılır (v40). Teklif satırı
// fiyatı yuvarlama adımına (varsayılan 10 TL) aşağı iner, müşteri onu görür; tl() en yakın liraya yuvarladığı için ,50 1 TL fazla görünüyordu.
function ToptanEtiket({ u, kisa }) {
  if (u && u.ozel && u.ozel.fiyat > 0) {
    return html`<small class=${(kisa ? 'sp-toptan ' : '') + 'ozel-fiyat ' + u.ozel.liste} title=${ozelFiyatAd(u.ozel.liste) + ': teklif fiyatı bu fiyattan kurulur, iskonto girilmez'}>${kisa ? (u.ozel.liste === 'ex' ? 'EX ' : u.ozel.liste === 'dinamik' ? 'ÖF ' : u.ozel.liste === 'sabit' ? 'SF ' : u.ozel.liste === 'online' ? 'SO ' : 'KF ') : ozelFiyatAd(u.ozel.liste) + ' '}${tlKurus(u.ozel.fiyat)}${!kisa && u.ozel.adet != null ? ` · stok ${u.ozel.adet}` : ''}</small>`;
  }
  const tp = urunMaliyet(u);
  if (!tp.toptanTahmini) return html`<small class=${kisa ? 'sp-toptan' : ''} title=${tp.toptan ? `Toptan ${tl(tp.toptan)} − montaj fiyat farkı + lojistik` : 'Toptan − montaj fiyat farkı + lojistik'}>${kisa ? 'NT ' : 'Net toptan '}${tl(tp.maliyet)}</small>`;
  return html`<small class=${(kisa ? 'sp-toptan ' : '') + 'toptan-yok'} title=${tahminiAcikla(tp.toptanNeden, toptanOrani())}>${kisa ? 'NT ~' : 'Toptan yok · ~'}${tl(tp.maliyet)}</small>`;
}

// ---------- teklif satırı ----------
function SecenekPaneli({ u, urunler, sec, kapat, toptanGor }) {
  const ref = useRef(null);
  disTiklama(ref, kapat);
  const liste = benzerUrunler(urunler, u, 7);
  return html`<div class="secenek-panel" ref=${ref}>
    <div class="sp-bas"><span>${u.kategori} · seçenekler</span><button class="ikon-btn" style="width:26px;height:26px" onClick=${kapat}><${Ikon} ad="kapat" boyut=${14} /></button></div>
    ${liste.length ? liste.map((y) => html`<button class="sp-satir" onClick=${() => sec(y)}>
      <${UrunGorsel} u=${y} boyut=${38} />
      <span><b class="kod">${y.kod}</b><small>${y.ad}</small></span>
      <span class="sp-fiyat">${tl(y.perakende)}<small class=${y.perakende === u.perakende ? '' : y.perakende > u.perakende ? 'art' : 'eks'}>${y.perakende === u.perakende ? 'aynı fiyat' : (y.perakende > u.perakende ? '+' : '−') + tl(Math.abs(y.perakende - u.perakende))}</small>
      ${toptanGor && y.perakende ? html`<${ToptanEtiket} u=${y} kisa />` : null}</span>
    </button>`) : html`<div class="bos-kucuk">Bu kategoride başka ürün yok.</div>`}
  </div>`;
}
function KarsiUyari({ karsi, kalem, uygula, maliyetli }) {
  const t = karsi.teklif;
  if (Math.abs(karsi.fark) < 1) {
    return html`<div class="uyari-satir yesil"><${Ikon} ad="onay" boyut=${15} /><span>${t.sube} şubesinin ${t.no} teklifiyle aynı fiyat (${tl(karsi.once)}).</span></div>`;
  }
  // net toptan teklifinde iskonto, önceki fiyata en yakın (altına inmeyen) yüzdeye ayarlanır
  // özel fiyatlı satır (iskonto kilitli) eşitlenmez: uygula verilmez
  const dugme = !uygula ? '' : maliyetli ? 'Aynı fiyatı uygula' : karsi.kalem.iskonto !== kalem.iskonto && !maliyetModu(t) ? 'Aynı iskontoyu uygula' : '';
  return html`<div class="uyari-satir turuncu"><${Ikon} ad="uyari" boyut=${15} />
    <span><b>${t.sube}</b> ${once(t.olusturma)} bu ürüne <b>${tl(karsi.once)}</b> verdi (${satirAciklama(t, karsi.kalem)}). Sizin fiyatınız <b>${tl(karsi.simdi)}</b>: ${karsi.fark < 0 ? `${tl(-karsi.fark)} daha düşük` : `${tl(karsi.fark)} daha yüksek`}.</span>
    ${dugme ? html`<button class="btn btn-mini" onClick=${uygula}>${dugme}</button>` : html`<small style="flex:none;opacity:.8">${!uygula ? 'özel fiyat sabit' : t.ekIskonto ? (t.elleToplam ? 'fark elle tutardan' : 'fark ek iskontodan') : 'fark fiyat yönteminden'}</small>`}
  </div>`;
}
function KalemSatiri({ s, karsi, toptanGor, limit, ek, degis, sil, takas, urunler, vurgu, kampanyaAdlari, cek, maliyetli, kilit }) {
  const [secenek, setSecenek] = useState(false);
  const u = urunBul(s.kod);
  const net = s.birim * (1 - ek / 100);
  const toplamIsk = toplamIskonto(s.iskonto, ek);
  // perakende teklifinde zarar = net fiyat net toptanın altında; net toptan teklifinde fiyat zaten net toptandan iskontoyla kurulur
  const zarar = !maliyetli && toptanGor && s.toptan && net < maliyetAl(s);
  const asim = toplamIsk > limit + 1e-9;
  const listeUstu = maliyetli && s.perakende > 0 && s.birim > s.perakende;
  // özel fiyatlı satır (kampanyalı ürün, EX stok): taban listedeki fiyat; listedeki stoktan fazla adet uyarısı
  const ozelL = s.liste;
  const ta = tabanAdi(ozelL);
  const tabanAd = ta.ad;
  const tabanBaslik = ozelL ? (toptanGor && s.toptan > 0 && Math.abs(s.toptan - maliyetAl(s)) >= 1 ? `Dinamik listede toptan ${tl(s.toptan)}; teklif fiyatı ${ta.den} kurulur, iskonto girilmez` : `Teklif fiyatı ${ta.den} kurulur, iskonto girilmez`)
    : toptanGor && s.toptan ? `Toptan ${tl(s.toptan)} − montaj fiyat farkı + lojistik` : 'Toptan − montaj fiyat farkı + lojistik';
  const stok = ozelL && u && u.ozel && u.ozel.adet != null ? u.ozel.adet : null;
  const exYok = ozelL === 'ex' && !(u && u.ozel); // EX satırı ama ürün artık EX listesinde yok (stok bitmiş olabilir)
  const stokAsim = stok != null && s.adet > stok;
  // önceki fiyat kampanya payı düşülmüş birim fiyattır: satır fiyatı = önceki + bu satırın kampanya payı
  const karsiUygula = kilit ? null : maliyetli ? () => degis({ iskonto: iskontoBul(s.taban, karsi.once / (1 - ek / 100) + (s.hakedisPay || 0)) }) : () => degis({ iskonto: karsi.kalem.iskonto });
  return html`<div class=${'kalem' + (vurgu ? ' yeni' : '')}>
    <${UrunGorsel} u=${u || urunGorunum(s.kod) || s} boyut=${64} />
    <div class="kalem-bilgi">
      <div class="kalem-ust">
        <button class="kod-cip" onClick=${() => setSecenek(!secenek)} title="Aynı kategorideki seçenekleri göster">${s.kod}<${Ikon} ad="asagi" boyut=${14} /></button>
        ${u && u.seri ? html`<span class="seri">${u.seri}</span>` : null}
        ${s.kategori === 'Set' ? html`<span class="seri set">Set</span>` : null}
        <${OzelRozet} u=${u && u.ozel ? u : null} liste=${ozelL} stok />
        ${u && u.stokNot ? html`<span class="rozet rozet-amber">${u.stokNot}</span>` : null}
        ${(kampanyaAdlari || []).length ? html`<span class="rozet rozet-kampanya" title=${kampanyaAdlari.join(', ')}><${Ikon} ad="etiket" boyut=${12} />Kampanyada</span>` : null}
        ${cek ? html`<span class="rozet rozet-cek">+${tl(cek)} çek</span>` : null}
      </div>
      <div class="kalem-ad">${s.ad}</div>
      ${maliyetli ? html`<div class="kalem-fiyatlar"><span>Liste fiyatı <b>${tl(s.perakende)}</b></span>
          <span class=${'toptan' + (s.toptanTahmini ? ' tahmini' : '') + (ozelL ? ' ozel ' + ozelL : '')} title=${s.toptanTahmini ? '' : tabanBaslik}>${tabanAd} <b>${(s.toptanTahmini ? '~' : '') + (ozelL ? tlKurus : tl)(s.taban || maliyetAl(s))}</b>${s.toptanTahmini ? ' (tahmini)' : ''}</span></div>`
        : html`<div class="kalem-fiyatlar"><span>Perakende <b>${tl(s.perakende)}</b></span>${toptanGor ? html`<span class=${'toptan' + (s.toptanTahmini ? ' tahmini' : '') + (ozelL ? ' ozel ' + ozelL : '')} title=${tabanBaslik}>${tabanAd} <b>${s.toptan || s.maliyet ? (s.toptanTahmini ? '~' : '') + (ozelL ? tlKurus : tl)(maliyetAl(s)) : '—'}</b>${s.toptanTahmini ? ' (tahmini)' : ''}</span>` : null}</div>`}
      <div class="kalem-ozet">${ozetSatiri(u)}</div>
      ${secenek ? html`<${SecenekPaneli} u=${u || s} urunler=${urunler} toptanGor=${toptanGor || maliyetli} kapat=${() => setSecenek(false)} sec=${(y) => { takas(y); setSecenek(false); }} />` : null}
    </div>
    <div class="kalem-kontrol">
      <div class="kalem-adet"><${Adet} deger=${s.adet} degis=${(a) => degis({ adet: a })} /></div>
      <div class="kalem-iskonto">${kilit
        ? html`<span class="isk-kilit" title=${(s.set ? 'Set fiyatıyla satılan' : 'Özel fiyatlı') + ' üründe iskonto yapılmaz; ek iskonto ve elle yazılan toplam da bu ürüne yansımaz'}><${Ikon} ad="kilit" boyut=${14} /><span><b>${s.set ? 'Set fiyatı' : 'Sabit'}</b><small>iskonto yok</small></span></span>`
        : html`<${IskontoGirdi} deger=${s.iskonto} degis=${(i) => degis({ iskonto: i })} />`}</div>
      <div class="kalem-toplam">
        <b>${tl(s.toplam)}</b>
        <small>${s.adet > 1 ? `${s.adet} × ${tl(s.birim)}` : s.birim < s.perakende ? html`<s>${tl(s.perakende)}</s>` : 'liste fiyatı'}</small>
      </div>
    </div>
    <button class="ikon-btn kalem-sil" onClick=${sil} title="Satırı kaldır" aria-label="Satırı kaldır"><${Ikon} ad="cop" boyut=${16} /></button>
    ${karsi || zarar || asim || listeUstu || stokAsim || exYok || (s.toptanTahmini && (toptanGor || maliyetli)) ? html`<div class="kalem-uyarilar">
      ${exYok ? html`<div class="uyari-satir amber"><${Ikon} ad="kutu" boyut=${15} /><span>Bu ürün artık EX listesinde yok (stok bitmiş olabilir). Satırı kaldırın ya da koda tıklayıp normal ürünle değiştirin.</span></div>` : null}
      ${stokAsim ? html`<div class="uyari-satir amber"><${Ikon} ad="kutu" boyut=${15} /><span>${ozelL === 'ex' ? 'EX listesinde' : 'Kampanya listesinde'} ${stok > 0 ? `${stok} adet stok var` : 'stok yok (0)'}; teklifte ${s.adet} adet. Stoğu mağazayla kontrol edin.</span></div>` : null}
      ${karsi ? html`<${KarsiUyari} karsi=${karsi} kalem=${s} uygula=${karsiUygula} maliyetli=${maliyetli} />` : null}
      ${asim ? html`<div class="uyari-satir amber"><${Ikon} ad="kilit" boyut=${15} /><span>Toplam iskonto ${yuzdeSayi(toplamIsk)}, yetki sınırınız ${yuzdeSayi(limit)}. Teklif oluşturulunca yönetici onayına gider.</span></div>` : null}
      ${zarar ? html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${15} /><span>Net fiyat ${ta.in} altında: ${tl(net)} < ${(ozelL ? tlKurus : tl)(maliyetAl(s))}.</span></div>` : null}
      ${listeUstu ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span>Fiyat liste fiyatının üstünde: ${tl(s.birim)} > ${tl(s.perakende)}. ${ta.i.charAt(0).toLocaleUpperCase('tr-TR') + ta.i.slice(1)} kontrol edin.</span></div>` : null}
      ${s.toptanTahmini && (toptanGor || maliyetli) ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${15} /><span><b>Bu ürünün toptanı listede yok</b> (${s.toptanNeden || 'listede boş'}). ${maliyetli ? 'Net toptan' : 'Kâr hesabında toptan'} olarak perakende × ${yuzde(s.perakende ? maliyetAl(s) / s.perakende : toptanOrani())} = ${tl(maliyetAl(s))} alındı; fiyatı kontrol edin.</span></div>` : null}
    </div>` : null}
  </div>`;
}

// ---------- müşterinin önceki teklifleri ----------
// çakışma uyarısında her önceki teklif için isim, soyisim ve telefonun ayrı ayrı eşleşip eşleşmediği
function EslesmeCipleri({ e }) {
  if (!e) return null;
  const cip = (ok, ad) => html`<span class=${'es-cip' + (ok ? ' ok' : '')}><${Ikon} ad=${ok ? 'onay' : 'kapat'} boyut=${11} />${ad}${ok ? '' : ' farklı'}</span>`;
  return html`<span class="es-cipler">${cip(e.isim, 'İsim')}${cip(e.soyisim, 'Soyisim')}${cip(e.tel, 'Telefon')}</span>`;
}
function OncekiUyari({ db, onceki, sube, tabanAl, gor }) {
  const [acik, setAcik] = useState(null);
  const { kesin, olasi, eslesme = {} } = onceki;
  if (!kesin.length && !olasi.length) return null;
  const adim = db.ayarlar.yuvarlama;
  const liste = [...kesin, ...olasi];
  const baska = kesin.filter((t) => t.sube !== sube);
  const tamMi = kesin.some((t) => eslesme[t.id] && eslesme[t.id].isim && eslesme[t.id].soyisim);
  const tip = kesin.length ? (baska.length ? '' : 'notr') : 'amber';
  const baslik = kesin.length
    ? (baska.length ? `Dikkat: bu müşteriye son ${db.ayarlar.cakismaGun} günde ${baska.length === 1 ? baska[0].sube + ' şubesi' : baska.length + ' teklif'} fiyat verdi` : 'Bu müşteriye daha önce siz teklif verdiniz')
    : 'Aynı isim ve soyisimle bir teklif var, telefon farklı';
  const aciklama = kesin.length
    ? (tamMi ? 'İsim, soyisim ve telefon eşleşti: aynı müşteri.' : 'Telefon eşleşti, isim farklı: aynı hane ya da aynı kişi olabilir.')
    : 'Aynı kişi olabilir; müşteriye başka şubeden teklif alıp almadığını sorun.';
  return html`<div class=${'cakisma-kutu ' + tip}>
    <div class="ck-bas"><${Ikon} ad="uyari" boyut=${20} /><div><b>${baslik}</b>
      <small>${aciklama} Müşteri iki şubeden farklı fiyat almasın diye önceki teklife göre hazırlayın.</small></div></div>
    ${liste.slice(0, 4).map((t) => {
      const ku = kullaniciBul(db, t.kullaniciId);
      return html`<div class="ck-teklif">
        <${Sube} ad=${t.sube} />
        <div class="ck-orta"><b>${t.no} · ${ku ? ku.ad : ''}</b><small>${once(t.olusturma)} · ${t.kalemler.map((x) => x.kod).join(', ')} · ${iskontoOzeti(t)}</small><${EslesmeCipleri} e=${eslesme[t.id]} /></div>
        <div class="ck-tutar"><b>${tl(tutar(t, adim))}</b><${Durum} t=${t} /></div>
        ${acik === t.id ? html`<div class="ck-detay">${t.kalemler.map((x) => html`<div><span>${x.adet} × ${x.kod}</span><b>${tl(efektifBirim(t, x, adim))} / adet</b></div>`)}</div>` : null}
        <div class="ck-btnlar">
          <button class="btn btn-mini" onClick=${() => setAcik(acik === t.id ? null : t.id)}>${acik === t.id ? 'Fiyatları gizle' : 'Fiyatları gör'}</button>
          <button class="btn btn-mini btn-ana" onClick=${() => tabanAl(t)}><${Ikon} ad="kopya" boyut=${13} />Bu teklifi baz al</button>
        </div>
      </div>`;
    })}
  </div>`;
}

// ---------- teklif formu ----------
function TeklifFormu({ k, kaynakId, duzenleId, demo }) {
  const db = useDb();
  const adim = db.ayarlar.yuvarlama;
  const urunler = db.katalog.urunler;
  const kaynak = useMemo(() => db.teklifler.find((t) => t.id === (duzenleId || kaynakId)) || null, []);
  // satırın fiyat bilgisi: net toptan ya da listedeki fiyat (dinamik özel fiyat, kampanyalı, EX); satır "liste" alanıyla işaretlenir
  // (kampanyalı ve EX satırı kampanyaya girmez, özel fiyatlı satır girer)
  const fiyatBilgisi = (u) => ({ ...toptanAl(u), liste: ozelListe(u) });
  const guncel = (x) => { const u = urunBul(x.kod); return u && u.perakende && !u.pasif ? { perakende: u.perakende, ...fiyatBilgisi(u), ad: u.ad } : {}; };
  const toptanGor = toptanGorur(k);
  // fiyat yöntemi: net toptan − iskonto (net toptan bütün kullanıcılara gelir; Yönetim'den kapatılabilir) ya da perakende − iskonto.
  // Düzenlenen teklif kendi yöntemiyle kalır.
  const maliyetVar = !!db.katalog.tabanVar;
  const [maliyetli] = useState(() => (duzenleId && kaynak ? maliyetModu(kaynak) : db.ayarlar.fiyatModu !== 'perakende' && maliyetVar));
  const duzenlenemez = !!(duzenleId && kaynak && maliyetModu(kaynak) && !maliyetVar);
  const iskonto0 = Number(maliyetli ? (db.ayarlar.maliyetIskonto || 0) : db.ayarlar.varsayilanIskonto) || 0;
  // satırı fiyat yöntemine hazırla. Net toptan: iskonto net toptandandır (aynı yöntemle hazırlanmış teklifinki korunur, eski ara
  // sürümün kârı iskontoya çevrilir); net toptanı bilinmeyen kalem (başkasının teklifi, satır toptanı gizli) güncel listeden tamamlanır.
  // Perakende: kayıtlı fiyat ve kâr kalmaz.
  // Özel fiyatlı satırda (özel fiyat, kampanyalı, EX) iskonto yok (Şeref, 5 Ara 2026: "özel fiyatı varsa iskonto girişi kapalı
  // olsun"); eski tekliften düzenlenen ya da kopyalanan satırın iskontosu da sıfırlanır.
  const hazirla = (x, kt) => {
    const { fiyat, hakedisPay, taban, kar, ...y } = x;
    if (maliyetli) {
      const eksik = y.maliyet > 0 ? {} : fiyatBilgisi(urunBul(y.kod) || { perakende: y.perakende });
      const z = { ...y, ...eksik };
      const iskonto = z.liste ? 0 : kt ? (maliyetModu(kt) ? maliyetIskontosu(x) : iskonto0) : (x.iskonto != null ? x.iskonto : iskonto0);
      return { ...z, iskonto };
    }
    return y.liste === 'sabit' ? { ...y, iskonto: 0 } : y; // sabit fiyat perakende yönteminde de iskontosuz
  };
  // satırın iskontosu kilitli mi: net toptan teklifinde özel fiyatlı satır (perakende yönteminde özel fiyat kullanılmaz), sabit
  // fiyatlı satır ve set fiyatıyla satılan ürün (iki yöntemde de). setKod (ürün kodu → set kodu) kampanya hesabından sonra dolar.
  const setKod = {};
  const kilitli = (x) => (maliyetli && !!x.liste) || x.liste === 'sabit' || !!setKod[x.kod];
  const [musteri, setMusteri] = useState(() => (kaynak && !musteriGizli(kaynak, k) ? { ad: kaynak.musteri.ad, tel: kaynak.musteri.tel }
    : demo === 'cakisma' ? { ad: 'Ayşe Demir', tel: '0532 000 00 11' } : { ad: '', tel: '' }));
  const [kalemler, setKalemler] = useState(() => {
    if (kaynak) return kaynak.kalemler.map((x) => hazirla({ ...x, ...(duzenleId ? {} : guncel(x)) }, kaynak));
    if (demo === 'kampanya') {
      return ['HB012FBB1T', 'EO6C6PP30O'].map(urunBul).filter(Boolean).map((u) => hazirla({ kod: u.kod, ad: u.ad, kategori: u.kategori, adet: 1, perakende: u.perakende, ...fiyatBilgisi(u), iskonto: iskonto0 }, null));
    }
    return [];
  });
  // en altta ek iskonto (%) ya da elle yazılan genel toplam (TL). Şeref, 3 Ara 2026: küsuratlı toplam yerine tutar elle girilir;
  // indirim satış yapanın sınırını (%10) aşarsa teklif yine yönetici onayına gider. Elle tutar düzenlemede geri gelir, kopyada gelmez
  // (kopyada fiyatlar güncellenir). Şeref, 4 Ara 2026: alt sınır kalır, üst sınır yok; ara toplamın (kampanyalı fiyatın) üstünde
  // tutar da yazılır, fark ekIskonto'da eksi yüzde olarak saklanır (personele "fiyat farkı", müşteriye tek "size özel indirim").
  const elleKaynak = !!(kaynak && kaynak.elleToplam);
  // ek: kullanıcının yazdığı yüzde; özel fiyatlı ürünü olan teklifte özel fiyatlılar hariç tutara uygulanır (ekOzelsiz)
  const kaynakEk = kaynak && !elleKaynak ? (kaynak.ekOzelsiz != null ? kaynak.ekOzelsiz : kaynak.ekIskonto) || 0 : 0;
  const [ek, setEk] = useState(() => kaynakEk);
  const [ekAcik, setEkAcik] = useState(() => !!kaynakEk);
  const [elleAcik, setElleAcik] = useState(() => !!(duzenleId && elleKaynak));
  const [elleMetin, setElleMetin] = useState(() => (duzenleId && elleKaynak ? sayi(kaynak.elleToplam) : ''));
  const [gun, setGun] = useState(() => gecerlilikGunu(db.ayarlar.gecerlilikGun));
  const [not, setNot] = useState(() => (kaynak && kaynak.notMusteri) || '');
  const [hata, setHata] = useState({});
  const [modal, setModal] = useState(null);
  const [gerekce, setGerekce] = useState('');
  const [vurgu, setVurgu] = useState(null);
  const [aramaIstegi, setAramaIstegi] = useState(null);
  const [kapaliKmp, setKapaliKmp] = useState([]); // bu teklifte elle kapatılan kampanyalar
  const [hazirlayanId, setHazirlayanId] = useState(() => (duzenleId && kaynak ? kaynak.kullaniciId : k.id));
  useEffect(() => { document.title = (duzenleId ? duzenleId + ' düzenle' : 'Yeni teklif') + ' · Siemens Alsancak'; }, []);
  // net toptan: satır fiyatı net toptan × (1 − iskonto); kampanya eşiği (ör. 150.000 TL) bu fiyatlarla, hak ediş toplamdan düşülür
  // kampanyalar: kampanya listesi + kendi fiyatı olan hazır setler (set kampanyası; Şeref, 8 Ara 2026)
  const kmpListe = useMemo(() => tumKampanyalar(db), [db.kampanyalar, db.katalog]);
  const kmp = useMemo(() => kampanyaHesapla(maliyetli ? fiyatla(kalemler, [], adim) : kalemler, kmpListe.filter((c) => !kapaliKmp.includes(c.id)), new Date().toISOString(), adim), [kalemler, kmpListe, kapaliKmp, adim]);
  const kapaliListe = kmpListe.filter((c) => kapaliKmp.includes(c.id));
  // set fiyatıyla satılan ürünler ("bu ikililere iskonto kapat"): iskonto 0, satırda set kodu; toplamları set fiyatı olur
  kmp.uygulanan.forEach((x) => { if (x.tur === 'set') x.kodlar.forEach((c) => { setKod[c] = x.setKod; }); });
  const kalemlerS = kalemler.map((x) => (setKod[x.kod] ? { ...x, iskonto: 0, set: setKod[x.kod] } : x.set ? (({ set, ...y }) => y)(x) : x));
  const kmpKod = kampanyaKodlari(kmp.uygulanan);
  const cekKod = Object.fromEntries(kmp.cekler.map((c) => [c.kod, c.tutar]));
  const kalemlerF = maliyetli ? fiyatla(kalemlerS, kmp.uygulanan, adim) : kalemlerS;
  // elle tutar: yuvarlama adımının (10 TL) katı; ara toplamın (kampanya düşülmüş) en çok %30 altı, üstünde sınır yok. Ek indirim
  // yüzdesi bundan bulunur ve teklifte ekIskonto olarak saklanır (üstündeyse eksi); müşteri sayfası aynı toplamı hesaplar
  const araToplam = hesapla(kalemlerF, 0, adim, kmp.toplam, maliyetli).kampanyali;
  // Şeref, 5 Ara 2026: "Totale uygulanan iskonto özel fiyata yansımaması lazım". Ek iskonto ve elle toplam yalnız özel fiyatsız
  // ürünlerin tutarına (taban: ara toplamdan özel fiyatlı satırlar, kampanya paylarıyla çıkarılır) uygulanır. Kaydedilen ekIskonto
  // bu indirimin bütün ara toplama oranıdır (müşteri sayfası ve rapor aynı toplamı bulur); ekOzelsiz satırlara düşen yüzdedir.
  const ozelVar = kalemlerF.some(kilitli);
  // kilitli satırların mesajlardaki adı: net toptanda özel fiyatlı satırlar, iki yöntemde set fiyatıyla satılanlar
  const setliVar = kalemlerF.some((x) => setKod[x.kod]);
  const ozelliVar = kalemlerF.some((x) => x.liste && !setKod[x.kod] && (maliyetli || x.liste === 'sabit'));
  const sabitAd = setliVar && ozelliVar ? 'özel ve set fiyatlı' : setliVar ? 'set fiyatlı' : 'özel fiyatlı';
  const SabitAd = sabitAd.charAt(0).toLocaleUpperCase('tr-TR') + sabitAd.slice(1);
  const taban = ozelVar ? ozelsizTaban({ kalemler: kalemlerF, kampanyalar: kmp.uygulanan, fiyatModu: maliyetli ? 'maliyet' : 'perakende' }, araToplam, adim) : araToplam;
  const toplamKapali = ozelVar && !(taban > 0); // bütün ürünler özel fiyatlı: toplamdan indirim yok
  const elleSayi = elleAcik && elleMetin.trim() ? sayiOku(elleMetin) : NaN;
  const elleT = elleSayi > 0 ? yuvarla(elleSayi, adim) : null;
  const elleHata = !elleAcik || !elleMetin.trim() || toplamKapali ? '' : !(elleSayi > 0) ? 'Tutarı rakamla yazın' : !(araToplam > 0) ? 'Önce ürün ekleyin'
    : (araToplam - elleT) / taban * 100 > 30 + 1e-9 ? `Ek indirim en çok %30 olabilir${ozelVar ? ` (${sabitAd} ürünler hariç tutarın)` : ''}` : '';
  const elleGecerli = elleAcik && !toplamKapali && elleT != null && !elleHata && Math.abs(elleT - araToplam) > 1e-6;
  const ekOzelsiz = toplamKapali ? 0 : elleGecerli ? (araToplam - elleT) / taban * 100 : ekAcik && !elleAcik ? ek : 0;
  const ekG = elleGecerli ? (1 - elleT / araToplam) * 100 : !ozelVar ? ekOzelsiz : araToplam > 0 ? ekOzelsiz * taban / araToplam : 0;
  const h = hesapla(kalemlerF, ekG, adim, kmp.toplam, maliyetli, kmp.siemens);
  const onceki = useCakisma(musteri, duzenleId);
  const hazirlayan = kullaniciBul(db, hazirlayanId) || k;
  const sube = hazirlayan.sube;
  const hazirlayanlar = db.kullanicilar.filter((u) => u.id === hazirlayanId || (!u.pasif && (yoneticiMi(k) || u.sube === k.sube)));
  const karsi = fiyatKarsilastir(db, { kalemler: kalemlerF, ekIskonto: ekG, ...(ozelVar && ekG ? { ekOzelsiz } : {}), kampanyalar: kmp.uygulanan, fiyatModu: maliyetli ? 'maliyet' : 'perakende' }, onceki.kesin, sube);
  // iskonto sınırı kullanıcının (Yönetim → Kullanıcılar, varsayılan %10; Şeref: "maksimum iskonto %10"); üstü yönetici onayına gider
  const limit = yoneticiMi(k) ? 100 : k.yetki.maxIskonto;
  const limitAsim = kalemlerF.some((x) => toplamIskonto(x.iskonto, kilitli(x) ? 0 : ekOzelsiz) > limit + 1e-9);
  // geçerlilik: bugün + seçilen gün, en geç ayın son günü 23.59 (fiyat listesi her ay yenilenir; Şeref, 3 Ara 2026)
  const simdiIso = new Date().toISOString();
  const bitis = teklifBitisi(simdiIso, gun);
  const ayKesti = sonraGun(simdiIso, gun) > bitis;
  const adetToplam = kalemler.reduce((a, x) => a + x.adet, 0);
  const ozelSatirVar = kalemler.some((x) => x.liste);
  const sabitSatirVar = kalemler.some((x) => x.liste === 'sabit');
  const onlineSatirVar = maliyetli && kalemler.some((x) => x.liste === 'online');
  const kampanyaDisiVar = kalemler.some((x) => kampanyaDisi(x.liste));

  const ekle = (u) => {
    if (u.kategori === 'Set' && (u.parcalar || []).length) { // hazır set: parçaları ayrı satır olarak ekler, fiyat ve kampanya her zamanki gibi
      const parcalar = u.parcalar.map(urunBul).filter((p) => p && p.perakende);
      if (!parcalar.length) { toast(u.ad + ': ürünler listede yok', 'hata'); return; }
      parcalar.forEach((p) => ekle(p));
      toast(`${u.ad}: ${parcalar.length} ürün eklendi`);
      return;
    }
    setKalemler((ks) => {
      if (ks.some((x) => x.kod === u.kod)) return ks.map((x) => (x.kod === u.kod ? { ...x, adet: x.adet + 1 } : x));
      return [...ks, hazirla({ kod: u.kod, ad: u.ad, kategori: u.kategori, adet: 1, perakende: u.perakende, ...fiyatBilgisi(u), iskonto: u.kategori === 'Set' ? 0 : iskonto0 }, null)];
    });
    setVurgu(u.kod);
    setTimeout(() => setVurgu(null), 1300);
    setHata((e) => ({ ...e, kalem: null }));
  };
  const degis = (kod, p) => setKalemler((ks) => ks.map((x) => (x.kod === kod ? { ...x, ...p } : x)));
  const sil = (kod) => setKalemler((ks) => ks.filter((x) => x.kod !== kod));
  const takas = (kod, u) => {
    if (kalemler.some((x) => x.kod === u.kod)) { toast(u.kod + ' zaten teklifte', 'hata'); return; }
    setKalemler((ks) => ks.map((x) => (x.kod === kod ? { ...x, kod: u.kod, ad: u.ad, kategori: u.kategori, perakende: u.perakende, toptanNeden: undefined, ...fiyatBilgisi(u), ...((maliyetli && ozelListe(u)) || ozelListe(u) === 'sabit' ? { iskonto: 0 } : {}) } : x)));
    setVurgu(u.kod); setTimeout(() => setVurgu(null), 1300);
  };
  const tabanAl = (t) => {
    setKalemler(t.kalemler.map((x) => hazirla({ ...x, ...guncel(x) }, t)));
    if (maliyetModu(t) === maliyetli) { const e = t.elleToplam ? 0 : (t.ekOzelsiz != null ? t.ekOzelsiz : t.ekIskonto) || 0; setEk(e); setEkAcik(!!e); setElleAcik(false); setElleMetin(''); }
    toast(`${t.no} ürünleri ve iskontoları eklendi`);
  };
  // önceki teklifin fiyatına eşitle: perakende teklifinde aynı iskonto; net toptan teklifinde iskonto, fiyat önceki fiyata inecek
  // (altına inmeyecek) şekilde ayarlanır (net toptan iki teklif arasında değişmiş olabilir)
  const esitle = (farklar) => {
    const m = {};
    // satır fiyatları değişince elle tutar tutmaz: indirimse yüzde ek iskonto olarak kalır, fiyat farkıysa (eksi) düşer
    // özel fiyatlı satır eşitlenmez (iskonto kilitli); diğer satırlara ek iskonto ekOzelsiz oranında düşer
    const ekSonra = elleAcik ? Math.max(0, ekOzelsiz) : ekOzelsiz;
    if (elleAcik) { setEk(ekSonra); setEkAcik(ekSonra > 0); setElleAcik(false); setElleMetin(''); }
    if (maliyetli) {
      const bul = new Map(kalemlerF.map((x) => [x.kod, x]));
      farklar.forEach((f) => { const x = bul.get(f.kalem.kod); if (x && !kilitli(x)) m[f.kalem.kod] = iskontoBul(x.taban, f.once / (1 - ekSonra / 100) + (x.hakedisPay || 0)); });
      setKalemler((ks) => ks.map((x) => (x.kod in m ? { ...x, iskonto: m[x.kod] } : x)));
    } else {
      farklar.forEach((f) => { m[f.kalem.kod] = f.kalem.iskonto; });
      setKalemler((ks) => ks.map((x) => (x.kod in m ? { ...x, iskonto: m[x.kod] } : x)));
      const ekler = [...new Set(farklar.map((f) => f.teklif.ekIskonto || 0))];
      if (ekler.length === 1) { setEk(Math.max(0, ekler[0])); setEkAcik(ekler[0] > 0); setElleAcik(false); setElleMetin(''); }
    }
    setModal(null);
    toast(farklar.some((f) => kilitli(f.kalem)) ? 'Fiyatlar eşitlendi; özel fiyatlı ürünler sabit kaldı. Kontrol edip oluşturun.' : 'Fiyatlar önceki teklifle eşitlendi. Kontrol edip oluşturun.');
  };
  async function kaydetVeGit(durum, cakisma) {
    let id = null;
    let yeniNo = null;
    if (!(duzenleId && db.teklifler.some((x) => x.id === duzenleId))) {
      try { yeniNo = await yeniTeklifNo(); } catch (e) { toast(e.message || String(e), 'hata'); return; }
    }
    degistir((d) => {
      const simdi = new Date().toISOString();
      let t = duzenleId ? d.teklifler.find((x) => x.id === duzenleId) : null;
      const yeniMi = !t;
      if (!t) {
        t = { id: yeniNo, olusturma: simdi, kullaniciId: hazirlayan.id, sube: hazirlayan.sube, gecmis: [] };
        t.no = t.id;
        d.teklifler.push(t);
      }
      t.musteri = { ad: musteri.ad.trim(), tel: telGoster(musteri.tel), telNorm: telNorm(musteri.tel), adNorm: adNorm(musteri.ad) };
      // toptan ve net toptan bellekte kalır, sunucuya yazılmaz (veritabanı teklif anındaki değeri kendisi kaydeder); satış fiyatı yazılır
      t.kalemler = kalemlerF.map((x) => ({ kod: x.kod, ad: x.ad, kategori: x.kategori, adet: x.adet, perakende: x.perakende, toptan: x.toptan, maliyet: x.maliyet,
        ...(x.toptanTahmini ? { toptanTahmini: true, toptanNeden: x.toptanNeden } : {}), ...(x.liste ? { liste: x.liste } : {}), ...(x.set ? { set: x.set } : {}), iskonto: x.iskonto || 0, ...(maliyetli ? { fiyat: x.fiyat } : {}) }));
      t.fiyatModu = maliyetli ? 'maliyet' : 'perakende';
      delete t.kar;
      t.ekIskonto = ekG;
      if (ozelVar && ekG) t.ekOzelsiz = ekOzelsiz; else delete t.ekOzelsiz;
      if (elleGecerli) t.elleToplam = elleT; else delete t.elleToplam;
      t.kampanyalar = kmp.uygulanan;
      t.kampanyaTutar = kmp.toplam;
      t.cekler = kmp.cekler;
      t.cekToplam = kmp.cekToplam;
      if (!yeniMi && t.kullaniciId !== hazirlayan.id) { t.kullaniciId = hazirlayan.id; t.sube = hazirlayan.sube; }
      t.notMusteri = not.trim();
      t.gecerlilik = teklifBitisi(simdi, gun);
      t.durum = durum;
      if (cakisma) t.cakisma = cakisma;
      t.gecmis.push({ t: simdi, olay: durum === 'taslak' ? 'Taslak kaydedildi' : yeniMi ? 'Teklif oluşturuldu' : 'Teklif güncellendi', kim: k.ad });
      if (durum === 'onay-bekliyor') t.gecmis.push({ t: simdi, olay: 'Yönetici onayına gönderildi (iskonto sınırı aşıldı)', kim: 'Sistem' });
      if (cakisma) t.gecmis.push({ t: simdi, olay: `Çakışma: ${cakisma.ilgili.join(', ')} ile farklı fiyat. Gerekçe: ${cakisma.gerekce}`, kim: 'Sistem' });
      id = t.id;
    });
    git('#/teklif/' + id + (durum === 'gonderildi' || durum === 'onay-bekliyor' ? '?yeni' : ''));
  }
  function olustur(taslak) {
    const e = {};
    if (!musteri.ad.trim()) e.ad = 'Müşterinin adını yazın';
    if (telNorm(musteri.tel).length !== 10) e.tel = 'Telefonu 10 hane yazın (05xx xxx xx xx)';
    if (!kalemler.length) e.kalem = 'En az bir ürün ekleyin';
    if (elleHata) e.elle = elleHata;
    setHata(e);
    if (Object.keys(e).length) { toast(Object.values(e)[0], 'hata'); return; }
    if (taslak) { kaydetVeGit('taslak'); return; }
    const farklar = Object.values(karsi).filter((x) => Math.abs(x.fark) >= 1);
    if (farklar.length) { setGerekce(''); setModal({ tip: 'cakisma', farklar }); return; }
    kaydetVeGit(limitAsim ? 'onay-bekliyor' : 'gonderildi');
  }
  // Mağazanın isteği (16 Ara 2026, Mito üzerinden): taksitli tutarları görmek için teklifi oluşturmak gerekiyordu. Ödeme tablosu
  // artık formun altında canlı (müşteri sayfasındaki TaksitTablosu, genel toplamla değişir), "Müşteri görünümü" de teklifi
  // oluşturmadan müşterinin göreceği sayfayı yeni sekmede açar. Teklif linkin içinde taşınır (#/t/…?onizleme), sunucuya bir şey
  // yazılmaz; düzenlenen teklifte kayıtlı hali değil ekrandaki hali görünür (linkAnahtar verilmez, o: önizleme işareti).
  const onizle = () => {
    if (elleHata) { setHata((x) => ({ ...x, elle: elleHata })); toast(elleHata, 'hata'); return; }
    const simdi = new Date().toISOString();
    const t = { id: duzenleId || '', onizleme: true, olusturma: simdi, gecerlilik: teklifBitisi(simdi, gun), sube, kullaniciId: hazirlayan.id,
      musteri: { ad: musteri.ad.trim() }, ekIskonto: ekG, notMusteri: not.trim(), fiyatModu: maliyetli ? 'maliyet' : 'perakende',
      kalemler: kalemlerF.map((x) => ({ kod: x.kod, ad: x.ad, adet: x.adet, perakende: x.perakende, iskonto: x.iskonto || 0, ...(maliyetli ? { fiyat: x.fiyat } : {}), ...(x.liste ? { liste: x.liste } : {}) })),
      kampanyalar: kmp.uygulanan, cekler: kmp.cekler };
    window.open(musteriLinki(t, db, true), '_blank', 'noopener');
  };
  const gerekceyleDevam = () => {
    const f = modal.farklar;
    const ilgili = [...new Set(f.map((x) => x.teklif.id))];
    setModal(null);
    kaydetVeGit(limitAsim ? 'onay-bekliyor' : 'gonderildi', { var: true, durum: 'acik', ilgili, gerekce: gerekce.trim() });
  };
  // "Tüm satırlara iskonto" özel fiyatlı satırları atlar
  const acikKalemler = kalemler.filter((x) => !kilitli(x));
  const hepsi = (v) => acikKalemler.length > 0 && acikKalemler.every((x) => (x.iskonto || 0) === v);
  if (duzenlenemez) {
    return html`<${Bos} ikon="kilit" baslik="Bu teklif net toptandan hazırlandı" metin="Net toptan listesi yüklenemedi; sayfayı yenileyip tekrar deneyin ya da teklifi kopyalayıp yeni teklif açın." />`;
  }
  // geçen ayın fiyat listesinden teklif düzenlenmez (otomatik red); kopyası güncel fiyatlarla açılır
  if (duzenleId && kaynak && fiyatAyi(kaynak.olusturma) < fiyatAyi(simdiIso)) {
    return html`<${Bos} ikon="kilit" baslik="Bu teklif geçen ayın fiyat listesinden" metin="Fiyat listesi değiştiği için teklif otomatik reddedildi; düzenlenemez. Kopyalayın, ürünler güncel fiyatlarla gelir.">
      <a class="btn btn-ana" style="margin-top:12px" href=${'#/yeni?kaynak=' + kaynak.id}><${Ikon} ad="kopya" boyut=${16} />Güncel fiyatlarla kopyala</a><//>`;
  }

  return html`<div>
    <div class="sayfa-bas">
      <div><a class="geri" href="#/teklifler"><${Ikon} ad="sol" boyut=${16} />Teklifler</a>
        <h1>${duzenleId ? duzenleId + ' düzenle' : 'Yeni teklif'}</h1><p>${sube} şubesi · ${hazirlayan.ad}${kaynakId && kaynak ? ` · ${kaynak.no} kopyası, güncel fiyatlarla` : ''}</p></div>
    </div>
    <div class="form-izgara">
      <div class="form-sol">
        <section class="kart">
          <div class="kart-bas"><h3>Müşteri</h3><small>Telefon, aynı müşteriye verilmiş teklifleri bulur</small></div>
          <div class="kart-govde">
            <div class="musteri-alanlar">
              <label class=${'alan' + (hata.ad ? ' hatali' : '')}><span>Ad soyad</span>
                <input value=${musteri.ad} placeholder="Ör. Ayşe Demir" autocomplete="off" onInput=${(e) => setMusteri((m) => ({ ...m, ad: e.target.value }))} />
                ${hata.ad ? html`<small class="hata">${hata.ad}</small>` : null}</label>
              <label class=${'alan' + (hata.tel ? ' hatali' : '')}><span>Telefon</span>
                <input value=${musteri.tel} placeholder="05xx xxx xx xx" inputmode="tel" autocomplete="off" onInput=${(e) => setMusteri((m) => ({ ...m, tel: e.target.value }))}
                  onBlur=${() => setMusteri((m) => ({ ...m, tel: telNorm(m.tel).length === 10 ? telGoster(m.tel) : m.tel }))} />
                ${hata.tel ? html`<small class="hata">${hata.tel}</small>` : null}</label>
              <label class="alan"><span>Teklifi hazırlayan</span>
                <select value=${hazirlayanId} onChange=${(e) => setHazirlayanId(e.target.value)}>
                  ${hazirlayanlar.map((u) => html`<option value=${u.id}>${u.ad} · ${u.unvan} · ${u.sube}</option>`)}</select>
                <small>Müşteri teklif linkinde bu kişiyi görür.</small></label>
            </div>
            <${OncekiUyari} db=${db} onceki=${onceki} sube=${sube} tabanAl=${tabanAl} gor=${toptanGor} />
          </div>
        </section>
        <section class="kart">
          <div class="kart-bas"><h3>Ürünler</h3><small>${kalemler.length ? `${kalemler.length} kalem · ${adetToplam} adet` : 'Kod ya da ad ile arayın'}</small></div>
          <div class="kart-govde" style="padding-bottom:14px"><${UrunArama} urunler=${urunler} ekle=${ekle} toptanGor=${toptanGor || maliyetVar} baslangic=${demo === 'kod' ? 'EO6' : ''} istek=${aramaIstegi} /></div>
          ${kalemler.length ? html`
            <div class="toplu-isk">${acikKalemler.length ? html`<span>Tüm satırlara iskonto</span>
              ${[0, 5, 8, 10].map((v) => html`<button class=${'chip' + (hepsi(v) ? ' aktif' : '')} onClick=${() => setKalemler((ks) => ks.map((x) => (kilitli(x) ? x : { ...x, iskonto: v })))}>${v ? yuzdeSayi(v) : maliyetli ? 'Net toptan' : 'Liste'}</button>`)}`
              : html`<span class="isk-yok"><${Ikon} ad="kilit" boyut=${14} />Bütün ürünler ${sabitAd}: iskonto yapılmaz</span>`}
              ${maliyetli ? html`<small class="fiyat-yontem">Fiyat net toptandan (toptan − montaj farkı + lojistik); iskonto satırdan, kampanya toplamdan düşülür${ozelSatirVar ? '. Özel fiyatlı, kampanyalı, Siemens online, EX ve sabit fiyatlı ürünler listedeki fiyattan ve iskontosuz gelir: tüm satırlara iskonto, ek iskonto ve elle toplam bunlara yansımaz' : ''}${kampanyaDisiVar ? '. Kampanyalı, Siemens online, EX ve sabit fiyatlı ürün başka kampanyaya girmez' : ''}${onlineSatirVar ? `. Siemens online taksitli ürünün taksiti mağazanın banka oranlarıyla hesaplanmaz (${ONLINE_TAKSIT}); müşteri sayfasında ayrı yazar, ödeme tablosu bu ürünler hariç tutardan kurulur` : ''}</small>`
                : sabitSatirVar ? html`<small class="fiyat-yontem">Sabit fiyatlı ürün nakit en dip fiyattan gelir: iskonto, ek iskonto, elle toplam ve kampanya ona yansımaz; taksit her zamanki oranlarla</small>` : null}
            </div>
            <div class="kalem-baslik"><span></span><span>Ürün</span><span>Adet</span><span>İskonto</span><span>Tutar</span><span></span></div>
            ${h.satirlar.map((s) => html`<${KalemSatiri} key=${s.kod} s=${s} karsi=${karsi[s.kod]} toptanGor=${toptanGor} limit=${limit} ek=${kilitli(s) ? 0 : ekOzelsiz} kampanyaAdlari=${kmpKod[s.kod]} cek=${cekKod[s.kod]}
              maliyetli=${maliyetli} kilit=${kilitli(s)}
              degis=${(p) => degis(s.kod, p)} sil=${() => sil(s.kod)} takas=${(u) => takas(s.kod, u)} urunler=${urunler} vurgu=${vurgu === s.kod} />`)}
            <${KampanyaBlok} maliyetli=${maliyetli} uygulanan=${kmp.uygulanan} cekler=${kmp.cekler} oneriler=${kmp.oneriler} oneriSec=${(o) => setAramaIstegi({ slot: o.slot, ad: o.ad, n: Date.now() })}
              kapat=${(id) => setKapaliKmp((x) => [...x, id])} kapali=${kapaliListe} geriAc=${(id) => setKapaliKmp((x) => x.filter((y) => y !== id))} />`
          : html`<div class="kalemler-bos"><${Ikon} ad="kutu" boyut=${30} /><b>Henüz ürün eklenmedi</b>Yukarıya ürün kodunu yazın ya da bir kategori seçin.${hata.kalem ? html`<div class="hata" style="color:var(--red);font-weight:600;margin-top:6px">${hata.kalem}</div>` : null}</div>`}
        </section>
      </div>
      <aside class="kart ozet-kart">
        <h3>Teklif özeti</h3>
        ${maliyetli ? html`
          <div class="oz-satir"><span>Liste fiyatı toplamı</span><b>${tl(h.liste)}</b></div>
          <div class="oz-satir"><span>${ozelSatirVar ? 'Net toptan / özel fiyat toplamı' : 'Net toptan toplamı'}</span><b>${tl(h.satirlar.reduce((a, x) => a + (x.taban || 0) * x.adet, 0))}</b></div>
          ${h.satirlar.some((x) => x.iskonto) ? html`<div class="oz-satir eksi"><span>Satır iskontoları</span><b>−${tl(h.satirlar.reduce((a, x) => a + ((x.taban || 0) - x.birim) * x.adet, 0))}</b></div>` : null}`
        : html`
          <div class="oz-satir"><span>Liste toplamı</span><b>${tl(h.liste)}</b></div>
          <div class="oz-satir eksi"><span>Satır iskontoları</span><b>${h.satirIndirim ? '−' + tl(h.satirIndirim) : tl(0)}</b></div>`}
          ${h.kampanya ? html`<div class="oz-satir eksi"><span>${kmp.uygulanan.some((x) => x.tur === 'set') ? (kmp.uygulanan.some((x) => x.tur !== 'set' && x.hakedis) ? 'Kampanya ve set fiyatı' : 'Set fiyatı farkı') : 'Kampanya (hak ediş)'}</span><b>−${tl(h.kampanya)}</b></div>` : null}
          <div class="oz-satir"><span>Ara toplam</span><b>${tl(h.kampanyali)}</b></div>
          ${toplamKapali ? html`<small class="elle-not ozel-not"><${Ikon} ad="kilit" boyut=${13} />Bütün ürünler ${sabitAd}: ek iskonto ve elle toplam yapılmaz.</small>`
          : elleAcik ? html`<div class="oz-ek oz-elle"><span>Genel toplam</span>
              <label class="elle-girdi"><input inputmode="decimal" value=${elleMetin} placeholder=${sayi(yuvarla(araToplam, adim))} aria-label="Genel toplam, TL"
                onInput=${(e) => setElleMetin(e.target.value.replace(/[^\d.,]/g, '').slice(0, 13))} onBlur=${() => { if (elleT != null && !elleHata) setElleMetin(sayi(elleT)); }} /><b>TL</b></label>
              <button class="ikon-btn" onClick=${() => { setElleAcik(false); setElleMetin(''); setHata((x) => ({ ...x, elle: null })); }} aria-label="Elle tutarı kaldır"><${Ikon} ad="kapat" boyut=${15} /></button></div>
            <small class=${'elle-not' + (elleHata ? ' hata' : elleGecerli && (limitAsim || h.genel > h.liste) ? ' amber' : '')}>${elleHata || (elleGecerli
              ? `${ekG > 0 ? `Ek indirim −${tl(h.ekTutar)} (${yuzdeSayi(ekOzelsiz)}${ozelVar ? `, ${sabitAd}lar hariç` : ''})` : `Ara toplamın ${tl(-h.ekTutar)} üstünde (+${yuzdeSayi(-ekOzelsiz)}${ozelVar ? `, ${sabitAd}lar hariç` : ''})${h.genel > h.liste ? ` · liste fiyatının (${tl(h.liste)}) üstünde, tutarı kontrol edin` : ' · müşteri liste fiyatından tek indirim olarak görür'}`}${elleSayi !== elleT ? ` · ${sayi(adim)} TL'nin katına yuvarlandı` : ''}${limitAsim ? ' · sınırınızı aşıyor, yönetici onayına gider' : ''}`
              : `Müşterinin ödeyeceği tutarı yazın (ara toplam ${tl(araToplam)})${ozelVar ? `. ${SabitAd} ürünler değişmez, fark diğer ürünlere düşer` : ''}`)}</small>`
          : ekAcik ? html`<div class="oz-ek"><span>Ek iskonto</span><${IskontoGirdi} deger=${ek} degis=${setEk} kucuk enFazla=${30} /><b class="eksi">−${tl(h.ekTutar)}</b>
              <button class="ikon-btn" onClick=${() => { setEk(0); setEkAcik(false); }} aria-label="Ek iskontoyu kaldır"><${Ikon} ad="kapat" boyut=${15} /></button></div>
            ${ozelVar ? html`<small class="elle-not">${SabitAd} ürünler hariç tutara (${tl(taban)}) uygulanır; bu ürünlerin fiyatı değişmez.</small>` : null}`
          : html`<div class="ek-butonlar"><button class="ek-ekle" onClick=${() => { setEkAcik(true); setEk(3); }}><${Ikon} ad="arti" boyut=${15} />Ek iskonto (%)</button>
              <button class="ek-ekle" disabled=${!kalemler.length} title="Küsuratlı toplam yerine müşterinin ödeyeceği tutarı yazın" onClick=${() => { setElleAcik(true); setElleMetin(''); setTimeout(() => { const g = document.querySelector('.elle-girdi input'); if (g) g.focus(); }, 0); }}><${Ikon} ad="kalem" boyut=${15} />Toplamı elle yaz</button></div>`}
        <div class="oz-genel"><span>Genel toplam</span><b>${tl(h.genel)}</b><small>${db.ayarlar.kdvNotu}</small></div>
        ${h.indirim > 0 ? html`<div class="oz-kazanc">Müşterinin kazancı <b>${tl(h.indirim)}</b> (${yuzde(h.indirimOran)})${maliyetli ? ' · liste fiyatına göre' : ''}</div>` : null}
        ${kmp.cekToplam ? html`<div class="oz-cek"><${Ikon} ad="etiket" boyut=${14} /><span>Müşteriye ayrıca <b>${tl(kmp.cekToplam)}</b> market hediye çeki</span></div>` : null}
        ${toptanGor && h.toptan > 0 && !maliyetli ? html`<div class=${'oz-kar ' + (h.kar < 0 ? 'kirmizi' : h.karOran < 0.05 ? 'amber' : '')}><span>Kâr (maliyete göre${h.kampanya ? ', hak ediş dahil' : ''})</span><b>${tl(h.kar)} · ${yuzde(h.karOran)}</b></div>` : null}
        ${(toptanGor || maliyetli) && h.tahmini ? html`<div class="oz-tahmini"><${Ikon} ad="uyari" boyut=${14} /><span>${h.tahmini} üründe toptan listede yok; bu ürünlerde perakende × ${yuzde(toptanOrani())} alındı, ${maliyetli ? 'fiyat' : 'kâr'} tahminidir.</span></div>` : null}
        ${toptanGor && h.siemens ? html`<small class="soluk" style="font-size:11.5px">Müşteriden ${tl(h.genel)} + Siemens'ten hak ediş ${tl(h.siemens)}.</small>` : null}
        ${maliyetli && toptanGor && h.maliyet > 0 ? html`<div class="oz-kar"><span>Net toptana göre fark <small>(hak ediş dahil, prim hariç)</small></span><b>${h.kar < 0 ? '−' : '+'}${tl(Math.abs(h.kar))} · ${yuzde(h.karUstu)}</b></div>` : null}
        ${toptanGor && db.katalog.toptanOrnek ? html`<small class="soluk" style="font-size:11.5px">Gerçek toptan henüz yüklenmedi; kâr tahminidir.</small>` : null}
        <div class="ayrac"></div>
        <div class="oz-gec"><label for="gec">Geçerlilik</label>
          <select id="gec" value=${gun} onChange=${(e) => setGun(Number(e.target.value))}>${GECERLILIK_GUNLERI.map((g) => html`<option value=${g}>${g} gün</option>`)}</select>
          <small>${tarih(bitis)} tarihine kadar geçerli${ayKesti ? ' · fiyatlar ay sonunda yenilenir' : ''}</small></div>
        <label class="alan"><span>Müşteriye not <em>(isteğe bağlı)</em></span>
          <textarea rows="2" placeholder="Ör. Eski cihazınızı teslimatta alıyoruz." value=${not} onInput=${(e) => setNot(e.target.value)}></textarea></label>
        <div class="yetki-not"><${Ikon} ad="kalkan" boyut=${14} />${limit >= 100 ? 'İskonto sınırınız yok (yönetici)' : `İskonto sınırınız ${yuzdeSayi(limit)}${maliyetli ? ' (net toptandan)' : ''}; üstü yönetici onayına gider`}</div>
        <button class="btn btn-ana btn-buyuk tam" onClick=${() => olustur(false)}><${Ikon} ad="link" />${limitAsim ? 'Onaya gönder' : 'Teklifi oluştur, link al'}</button>
        <button class="btn tam" disabled=${!kalemler.length} title="Teklifi oluşturmadan müşterinin göreceği sayfayı yeni sekmede açar" onClick=${onizle}><${Ikon} ad="goz" boyut=${16} />Müşteri görünümü</button>
        <button class="btn tam" onClick=${() => olustur(true)}>Taslak olarak kaydet</button>
      </aside>
      ${kalemler.length && h.genel > 0 ? html`<section class="kart form-taksit"><div class="taksit-ic"><${TaksitTablosu} tutar=${h.genel} online=${onlineTutari(h.satirlar, maliyetli)} /></div></section>` : null}
    </div>
    ${modal && modal.tip === 'cakisma' ? html`<${Modal} baslik="Farklı fiyat uyarısı" alt="Bu müşteriye başka şubeden verilen fiyatla sizin fiyatınız aynı değil." kapat=${() => setModal(null)} genislik="genis">
      <div class="tablo-kap" style="border:1px solid var(--line);border-radius:12px"><table class="tablo kompakt"><thead><tr><th>Ürün</th><th>Önceki teklif</th><th class="sag">Onların fiyatı</th><th class="sag">Sizin fiyatınız</th><th class="sag">Fark</th></tr></thead>
        <tbody>${modal.farklar.map((f) => html`<tr><td><b class="kod">${f.kalem.kod}</b></td><td><${Sube} ad=${f.teklif.sube} /><small>${f.teklif.no} · ${once(f.teklif.olusturma)}</small></td>
          <td class="sag">${tl(f.once)}</td><td class="sag"><b>${tl(f.simdi)}</b></td><td class=${'sag ' + (f.fark < 0 ? 'kirmizi' : 'amber')}><b>${f.fark < 0 ? '−' : '+'}${tl(Math.abs(f.fark))}</b></td></tr>`)}</tbody></table></div>
      <div class="secim-kutu">
        <button class="secim" onClick=${() => esitle(modal.farklar)}><b><${Ikon} ad="onay" boyut=${15} /> Fiyatları eşitle</b><small>${maliyetli ? 'İskonto, satır fiyatı önceki teklife eşit olacak şekilde ayarlanır' : 'Önceki teklifteki iskontolar uygulanır'}; müşteri iki şubeden aynı fiyatı alır.</small></button>
        <div class="secim"><b>Gerekçe yazıp devam et</b><small>Teklif "çakışma" işaretiyle kaydedilir, yönetici görür.</small>
          <textarea placeholder="Ör. Müşteri peşin ödüyor, iki ürün birden alıyor" value=${gerekce} onInput=${(e) => setGerekce(e.target.value)}></textarea>
          <button class="btn btn-koyu" disabled=${!gerekce.trim()} onClick=${gerekceyleDevam}>Gerekçeyle oluştur</button></div>
      </div>
    <//>` : null}
  </div>`;
}

// ---------- teklif detay ----------
const mobilMi = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
function PaylasModal({ t, db, k, yeni, kapat }) {
  const link = musteriLinki(t, db, false);
  const ku = kullaniciBul(db, t.kullaniciId);
  const kim = ku && ku.unvan !== 'Mağaza' ? `${t.sube} şubesinden ${ku.ad} olarak` : `${t.sube} şubesi olarak`;
  const mesaj = `Merhaba, Siemens Alsancak ${kim} size özel teklifimizi hazırladık. Ürünleri ve fiyatları bu linkten inceleyebilirsiniz:\n${link}\n\nTeklif no: ${t.no} · ${tarih(t.gecerlilik)} tarihine kadar geçerlidir.`;
  const no = telNorm(t.musteri.tel);
  const sorgu = `${no.length === 10 ? 'phone=90' + no + '&' : ''}text=${encodeURIComponent(mesaj)}`;
  const mobil = mobilMi();
  const ornekNo = /^5320000/.test(no);
  const kayit = () => degistir((d) => {
    const x = d.teklifler.find((y) => y.id === t.id);
    if (x && !x.gecmis.some((g) => g.olay === 'WhatsApp ile gönderildi')) x.gecmis.push({ t: new Date().toISOString(), olay: 'WhatsApp ile gönderildi', kim: k.ad });
  });
  const kopyala = async (metin, bildiri) => { if (await panoyaKopyala(metin)) toast(bildiri); else toast('Kopyalanamadı, elle seçin', 'hata'); };
  return html`<${Modal} baslik=${yeni ? `${t.no} hazır` : 'Teklifi gönder'} alt=${`${t.musteri.ad} · ${telGoster(t.musteri.tel)}`} kapat=${kapat}>
    ${yeni ? html`<div class="basari-ikon"><${Ikon} ad="onay" boyut=${26} /></div>` : null}
    <div class="link-kutu"><input readonly value=${link} onFocus=${(e) => e.target.select()} aria-label="Müşteri linki" /><button class="btn" onClick=${() => kopyala(link, 'Link kopyalandı')}><${Ikon} ad="kopya" boyut=${16} />Kopyala</button></div>
    ${ornekNo ? html`<div class="uyari-satir amber" style="margin-top:10px"><${Ikon} ad="bilgi" boyut=${15} /><span>Bu bir örnek numara (0532 000 …); WhatsApp'ta böyle bir kişi olmadığı için sohbet açılmaz. Denemek için teklifi kendi cep numaranızla oluşturun.</span></div>` : null}
    <div class="paylas-btnlar">
      ${mobil
        ? html`<a class="btn btn-wa btn-buyuk" href=${waLink(t.musteri.tel, mesaj)} target="_blank" rel="noopener" onClick=${kayit}><${Ikon} ad="mesaj" />WhatsApp'ta müşteriye gönder</a>`
        : html`<a class="btn btn-wa btn-buyuk" href=${'https://web.whatsapp.com/send?' + sorgu} target="_blank" rel="noopener" onClick=${kayit}><${Ikon} ad="mesaj" />WhatsApp Web'de gönder</a>
          <a class="btn btn-buyuk" href=${'whatsapp://send?' + sorgu} onClick=${kayit}><${Ikon} ad="mesaj" />WhatsApp masaüstü uygulamasıyla gönder</a>`}
      <button class="btn btn-buyuk" onClick=${() => { kopyala(mesaj, 'Mesaj kopyalandı; WhatsApp sohbetine yapıştırın'); kayit(); }}><${Ikon} ad="kopya" />Mesajı kopyala</button>
      <a class="btn btn-ikincil btn-buyuk" href=${musteriLinki(t, db, true)} target="_blank" rel="noopener"><${Ikon} ad="goz" />Müşterinin göreceği sayfayı aç</a>
    </div>
    <p class="ipucu">${mobil ? '' : 'WhatsApp Web açılmazsa web.whatsapp.com\'da oturum açın ya da "Mesajı kopyala" ile sohbete yapıştırın. '}Müşteri linki açınca teklif "Müşteri gördü" olur, onaylarsa "Onaylandı". Linkte toptan fiyat ve kâr yer almaz.</p>
  <//>`;
}
function TeklifDetay({ k, id, yeni }) {
  const db = useDb();
  const t = db.teklifler.find((x) => x.id === id);
  const [paylas, setPaylas] = useState(!!yeni);
  const [not, setNot] = useState('');
  const [silSor, setSilSor] = useState(false);
  const [odemeSor, setOdemeSor] = useState(null); // 'satis': satış oldu, 'odeme': ödeme şeklini değiştir
  const [kartAdim, setKartAdim] = useState(false); // ödeme penceresinde kart seçildi: banka kartı mı, kredi kartı mı?
  const [kartTur, setKartTur] = useState(''); // 'debit' (banka kartı: tutar adımı) ya da 'kredi' (tek çekim mi, kaç taksit?)
  const [kartN, setKartN] = useState(null); // kredi kartında seçilen taksit sayısı (1 = tek çekim); seçilince kart ve tutar adımı
  const [kartPr, setKartPr] = useState(''); // kredi kartının programı (Bonus, World…, tek çekimde "Diğer kart" da)
  const [kartMetin, setKartMetin] = useState(''); // kartla çekilen tutar: hesaplanan gelir, küsürat elle düzeltilir
  const [nakitAdim, setNakitAdim] = useState(false); // ödeme penceresinde nakit / havale seçildi: alınan tutar ve paranın geldiği yer
  const [nakitMetin, setNakitMetin] = useState(''); // alınan tutar: teklif tutarı gelir, elle düzeltilir
  const [nakitYer, setNakitYer] = useState(''); // mağaza kasası ya da havale yapılan banka (NAKIT_YERLERI)
  const [onlineAdim, setOnlineAdim] = useState(false); // ödeme penceresinde Siemens online seçildi: linkle ödenen tutar (v41)
  const [onlineMetin, setOnlineMetin] = useState(''); // linkle ödenen tutar: teklif tutarı gelir, elle düzeltilir
  const [parcaAdim, setParcaAdim] = useState(false); // ödeme penceresinde parçalı ödeme seçildi: nakit ve kart parçaları
  // parçalar: { tur: 'nakit' | 'kart' | 'debit', yer, taksit, program, metin, elle }; son parça elle yazılmadıysa kalanı alır
  const [parcalar, setParcalar] = useState([]);
  // açık hesap (Şeref, 9 Ara 2026: kapora bırakıp fiyatı sabitleyen müşteri kalanı ay içinde öder): kapora adımı ("Satış oldu" ya da
  // ödeme şekli) ve tahsilat penceresi (odemeSor 'tahsil'). Girdi: { tur: 'nakit' | 'kart' | 'debit', yer, taksit, program, metin, elle, sonGun,
  // kapat }; tahsilatta tutar elle yazılmadıkça kalanı alır (kartta kalan × (1 + vade farkı)).
  const [kaporaAdim, setKaporaAdim] = useState(false);
  const [ak, setAk] = useState(null);
  const [vazgecSor, setVazgecSor] = useState(false);
  const [vazgecNot, setVazgecNot] = useState('');
  useEffect(() => { document.title = id + ' · Siemens Alsancak'; }, [id]);
  if (!t) return html`<${Bos} baslik="Teklif bulunamadı" metin=${id} />`;
  if (!(tumunuGorur(k) || t.sube === k.sube)) {
    return html`<${Bos} ikon="kilit" baslik="Bu teklifi görme yetkiniz yok" metin=${`${t.sube} şubesinin teklifleri yalnız yetki verilen kullanıcılara açık.`} />`;
  }
  const adim = db.ayarlar.yuvarlama;
  const h = teklifHesap(t, adim);
  const maliyetli = maliyetModu(t);
  const kmpKod = kampanyaKodlari(t.kampanyalar);
  const ku = kullaniciBul(db, t.kullaniciId);
  const durum = gercekDurum(t);
  const yon = yoneticiMi(k);
  const toptanGor = toptanGorur(k);
  const sahibi = t.kullaniciId === k.id || yon;
  const gizli = musteriGizli(t, k);
  // açık hesapta tahsilatı teklifi hazırlayan, yönetici ya da aynı şubeden biri girer (müşteri ödemeye geldiğinde mağazada kim varsa)
  const subeden = sahibi || t.sube === k.sube;
  // otomatik red (geçen ayın fiyat listesi): link kapanır, düzenlenmez, onaylanmaz; kopyalanır, yönetici satışı yine kapatabilir
  const kilitli = durum === 'otomatik-red';
  const linkHazir = !['taslak', 'onay-bekliyor'].includes(t.durum) && !kilitli;
  const maxIsk = Math.max(...t.kalemler.map((x) => toplamIskonto(maliyetli ? maliyetIskontosu(x) : x.iskonto, satirEki(t, x))));
  // v28: toplamdan indirim özel fiyatlı ürünlere yansımaz; yüzde özel fiyatlılar hariç tutara göre gösterilir
  const ekGoster = t.ekOzelsiz != null ? t.ekOzelsiz : t.ekIskonto;
  const ekSet = t.kalemler.some((x) => x.set);
  const ekOzel = t.kalemler.some((x) => x.liste && !x.set && (maliyetli || x.liste === 'sabit'));
  const ekHaric = t.ekOzelsiz != null ? `, ${ekSet && ekOzel ? 'özel ve set fiyatlı' : ekSet ? 'set fiyatlı' : 'özel fiyatlı'} ürünler hariç` : '';
  const ilgili = ((t.cakisma && t.cakisma.ilgili) || []).map((i) => db.teklifler.find((x) => x.id === i)).filter(Boolean);
  // bu teklifi "önceki teklif" gösterip farklı fiyat veren (çakışma işaretli) başka şube teklifleri
  const cakisanlar = db.teklifler.filter((x) => x.id !== t.id && x.cakisma && x.cakisma.var && (x.cakisma.ilgili || []).includes(t.id));
  // teklifi yalnız yönetici siler: müşteri kaydı ve teklif toptanı veritabanında kendiliğinden silinir, müşteri linki açılmaz
  const sil = () => {
    degistir((d) => { d.teklifler = d.teklifler.filter((x) => x.id !== t.id); });
    toast(t.no + ' silindi');
    git('#/teklifler');
  };
  const kalan = kalanGun(t.gecerlilik);
  const guncelle = (fn, olay) => degistir((d) => {
    const x = d.teklifler.find((y) => y.id === t.id);
    fn(x);
    if (olay) x.gecmis.push({ t: new Date().toISOString(), olay, kim: k.ad });
  });
  // satış kapanırken ya da onaylanmış siparişte ödeme şekli (Şeref, 3 Ara 2026: kartla mı nakit mi seçilir); kartla ödemede
  // tek çekim mi, kaç taksit mi (Şeref, 4 Ara 2026). taksit: 1 = tek çekim, 2–9 = taksit; nakitte silinir
  // nakit adımı (Şeref, 4 Ara 2026): daha önce nakit girildiyse önceki yer ve tutar gelir, yoksa teklif tutarı; yer seçilmeden kaydedilmez
  const nakitAc = () => {
    const once = t.odeme === 'nakit';
    setNakitYer(once && NAKIT_YERLERI.includes(t.nakitYeri) ? t.nakitYeri : '');
    setNakitMetin(tutarMetni(once && t.nakitTutar > 0 ? t.nakitTutar : h.genel));
    setNakitAdim(true);
  };
  // Siemens online (Şeref, 13 Ara 2026): daha önce girildiyse önceki tutar gelir, yoksa teklif tutarı; banka ve taksit sorulmaz
  // (müşteri Siemens'in linkinde istediği kartla öder). onlineT: teklifteki Siemens online fiyatlı ürünlerin tutarı
  const onlineT = kurus(onlineTutari(h.satirlar, maliyetli));
  const onlineKarisik = onlineT > 0.5 && onlineT < h.genel - 0.5; // online ürünlerin yanında başka ürün de var
  const onlineAc = () => {
    setOnlineMetin(tutarMetni(t.odeme === 'online' && t.onlineTutar > 0 ? t.onlineTutar : h.genel));
    setOnlineAdim(true);
  };
  // parçalı ödeme (Şeref, 5 Ara 2026): daha önce parçalı girildiyse önceki parçalar gelir, yoksa nakit + kart (kart kalanı alır).
  // Teklifte Siemens online ürünlerle başka ürünler varsa ilk parça Siemens online (online ürünlerin tutarı), ikincisi kalanı alır.
  const parcaAc = () => {
    const once = t.odeme === 'parcali' && (t.parcalar || []).length >= 2;
    setParcalar(once
      ? t.parcalar.map((p) => ({ tur: parcaGirdiTuru(p), yer: p.yer || '', taksit: debitMi(p) ? null : Number(p.taksit) || null, program: p.program || '', metin: tutarMetni(Number(p.tutar) || 0), elle: true,
        ...(p.kapora ? { kapora: true } : {}), ...(p.tarih ? { tarih: p.tarih } : {}) }))
      : [onlineKarisik ? { tur: 'online', yer: '', taksit: null, program: '', metin: tutarMetni(onlineT), elle: true } : { tur: 'nakit', yer: '', taksit: null, program: '', metin: '', elle: false },
        { tur: 'kart', yer: '', taksit: null, program: '', metin: '', elle: false }]);
    setParcaAdim(true);
  };
  // açık hesap: kapora adımı. Açık hesap düzeltilirken önceki kapora ve son ödeme günü gelir; yeni açık hesapta son gün bu ayın son günü
  // (Şeref: kalanı ay içinde tamamlıyorlar)
  const kaporaAc = () => {
    const once = t.odeme === 'acik' ? kaporaParcasi(t) : null;
    setAk({ tur: once ? parcaGirdiTuru(once) : 'nakit', yer: (once && once.yer) || '', taksit: (once && !debitMi(once) && Number(once.taksit)) || null, program: (once && once.program) || '',
      metin: once ? tutarMetni(Number(once.tutar) || 0) : '', elle: true,
      sonGun: t.odeme === 'acik' ? acikSonGun(t) : yerelGun(new Date(aySonu(new Date().toISOString()))) });
    setKaporaAdim(true);
  };
  // tahsilat: tutar kalanı alır (elle yazılmadıkça); kalan bitince (2.000 TL'ye kadar kalan küsürat sayılabilir) hesap kapanır
  const tahsilAc = () => {
    setKartAdim(false); setKartTur(''); setNakitAdim(false); setOnlineAdim(false); setParcaAdim(false); setKaporaAdim(false);
    setAk({ tur: 'nakit', yer: '', taksit: null, program: '', metin: '', elle: false, kapat: true });
    setOdemeSor('tahsil');
  };
  const odemeAc = (tur, kart = false, nakit = false, parca = false, kapora = false, online = false) => {
    setKartAdim(kart); setKartTur(''); setKartN(null); setKartPr(''); setKartMetin(''); setNakitAdim(false); setOnlineAdim(false); setParcaAdim(false); setKaporaAdim(false); setAk(null);
    if (nakit) nakitAc();
    if (online) onlineAc();
    if (parca) parcaAc();
    if (kapora) kaporaAc();
    setOdemeSor(tur);
  };
  const odemeKapat = () => { setOdemeSor(null); setKartAdim(false); setKartTur(''); setKartN(null); setNakitAdim(false); setOnlineAdim(false); setParcaAdim(false); setKaporaAdim(false); setAk(null); };
  // kart: { tur ('debit' | 'kredi'), program, tutar, hesap } (kart türü, kartla çekilen tutar ve oranla hesaplanan); nakit: { yer, tutar, hesap } (paranın
  // geldiği yer, alınan tutar, o anki teklif tutarı); parca: parçalı ödemenin parçaları. Ödeme şekli değişince öbürlerinin bilgileri silinir.
  // acik: açık hesabın son ödeme günü ({ sonGun }); parca açık hesapta alınanlar (kapora + varsa tahsilatlar)
  // online: Siemens online { tutar, hesap } (linkle ödenen tutar, o anki teklif tutarı)
  const odemeGir = (o, satis, taksit, kart, nakit, parca, acik, online) => {
    const bilgi = o === 'parcali' ? { odeme: o, parcalar: parca }
      : o === 'acik' ? { odeme: o, parcalar: parca, acikHesap: { hesap: h.genel } }
      : { odeme: o, taksit, kartTur: kart && kart.tur === 'debit' ? 'debit' : undefined, kartProgram: kart && kart.program, kartTutar: kart && kart.tutar,
        nakitYeri: nakit && nakit.yer, nakitTutar: nakit && nakit.tutar, onlineTutar: online && online.tutar };
    const yazi = odemeYazi(bilgi, true);
    const ek = o === 'kart' ? kart : o === 'nakit' ? nakit : o === 'online' ? online : null;
    const olayYazi = yazi + (ek && ek.hesap > 0 && ek.tutar > 0 && Math.abs(ek.tutar - ek.hesap) >= 0.5 ? ` (${o === 'kart' ? 'hesaplanan' : 'teklif tutarı'} ${tl(ek.hesap)})` : '')
      + (o === 'parcali' ? ` · toplam ${tlKurus(kurus(parca.reduce((a, p) => a + p.tutar, 0)))} (teklif tutarı ${tl(h.genel)})` : '')
      + (o === 'acik' ? ` · son ödeme ${tarih(gunTarihi(acik.sonGun), { day: 'numeric', month: 'long' })} (teklif tutarı ${tl(h.genel)})` : '');
    const kisa = o === 'parcali' || o === 'acik' ? odemeYazi(bilgi) : yazi;
    const yaz = (x) => {
      const eskiOdeme = x.odeme;
      const eskiAcik = x.acikHesap;
      x.odeme = o;
      delete x.taksit; delete x.kartTur; delete x.kartProgram; delete x.kartTutar; delete x.kartHesap; delete x.nakitYeri; delete x.nakitTutar; delete x.nakitHesap;
      delete x.onlineTutar; delete x.onlineHesap; delete x.parcalar; delete x.parcaliHesap; delete x.acikHesap;
      if (o === 'acik') {
        x.parcalar = parca;
        x.acikHesap = { acilis: (eskiOdeme === 'acik' && eskiAcik && eskiAcik.acilis) || new Date().toISOString(), sonGun: acik.sonGun, hesap: h.genel };
        return;
      }
      // kapanmış açık hesabın parçaları düzeltilirse kaporalı satış bilgisi kalır
      if (o === 'parcali') { x.parcalar = parca; x.parcaliHesap = h.genel; if (eskiAcik && eskiAcik.kapanis) x.acikHesap = eskiAcik; return; }
      if (o === 'nakit' && nakit) {
        if (nakit.yer) x.nakitYeri = nakit.yer;
        if (nakit.tutar > 0) { x.nakitTutar = nakit.tutar; if (nakit.hesap > 0) x.nakitHesap = nakit.hesap; }
        return;
      }
      if (o === 'online' && online) {
        if (online.tutar > 0) { x.onlineTutar = online.tutar; if (online.hesap > 0) x.onlineHesap = online.hesap; }
        return;
      }
      if (o !== 'kart' || !taksit) return;
      x.taksit = taksit;
      if (kart && kart.tur === 'debit') x.kartTur = 'debit';
      else if (kart && kart.program) x.kartProgram = kart.program;
      if (kart && kart.tutar > 0) { x.kartTutar = kart.tutar; if (kart.hesap > 0) x.kartHesap = kart.hesap; }
    };
    if (satis) guncelle((x) => { x.durum = 'onaylandi'; yaz(x); }, `Satış kapandı: ${o === 'acik' ? 'müşteri kapora bıraktı' : 'müşteri onayladı'} · ${olayYazi}`);
    else guncelle(yaz, `${t.odeme === 'acik' && o === 'acik' ? 'Açık hesap düzeltildi' : t.odeme ? 'Ödeme şekli değiştirildi' : 'Ödeme şekli girildi'}: ${olayYazi}`);
    odemeKapat();
    toast(satis ? `Satış kapandı · ${kisa}` : `Ödeme şekli kaydedildi: ${kisa}`);
  };
  // banka kartı (debit): tek çekim, tutar debit oranıyla; daha önce debit girildiyse önceki tutar gelir
  const debitSec = () => {
    const ayni = t.odeme === 'kart' && debitMi(t);
    const hes = kartTutari(h.genel, 1, '', 'debit');
    setKartTur('debit'); setKartN(null); setKartPr('');
    setKartMetin(ayni && t.kartTutar > 0 ? tutarMetni(t.kartTutar) : hes ? tutarMetni(hes) : '');
  };
  const krediSec = () => { setKartTur('kredi'); setKartN(null); setKartPr(''); setKartMetin(''); };
  // kredi kartında taksit sayısı seçilince: aynı sayı daha önce girildiyse önceki kart ve tutar gelir, yoksa (kart seçilince) hesaplanan tutar
  const kartSec = (n) => {
    const ayni = t.odeme === 'kart' && !debitMi(t) && Number(t.taksit) === n;
    const prVar = kartProgramlari(n).length > 0;
    const pr = ayni && kartProgramlari(n).some((p) => p.ad === t.kartProgram) ? t.kartProgram : '';
    const hes = kartTutari(h.genel, n, pr);
    setKartN(n); setKartPr(pr);
    setKartMetin(ayni && t.kartTutar > 0 && (pr || !prVar) ? tutarMetni(t.kartTutar) : hes ? tutarMetni(hes) : '');
  };
  const programSec = (ad) => {
    const hes = kartTutari(h.genel, kartN, ad);
    setKartPr(ad); setKartMetin(hes ? tutarMetni(hes) : '');
    setTimeout(() => { const el = document.getElementById('kart-tutar'); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 30);
  };
  const kartDebit = kartTur === 'debit';
  const kartSecildi = kartDebit || (kartTur === 'kredi' && !!kartN); // tür ve (kredi kartında) taksit sayısı seçildi
  const kartPrVar = kartTur === 'kredi' && kartN > 0 && kartProgramlari(kartN).length > 0;
  const kartHes = kartDebit ? kartTutari(h.genel, 1, '', 'debit') : kartTur === 'kredi' && kartN ? kartTutari(h.genel, kartN, kartPr) : 0;
  const kartSayi = kartMetin.trim() ? sayiOku(kartMetin) : NaN;
  const kartFark = kartSayi - kartHes;
  const kartHata = !kartSecildi ? '' : kartPrVar && !kartPr ? 'Kartı seçin' : !(kartSayi > 0) ? 'Tutarı rakamla yazın'
    : kartHes > 0 && Math.abs(kartFark) > KART_OYNAMA + 1e-9 ? `Hesaplanan tutardan en çok ${tl(KART_OYNAMA)} oynanabilir (${sayi(Math.max(0, kartHes - KART_OYNAMA))} – ${tl(kartHes + KART_OYNAMA)})` : '';
  const kartKaydet = () => {
    if (!kartSecildi || kartHata) return;
    odemeGir('kart', odemeSor === 'satis', kartDebit ? 1 : kartN,
      { tur: kartDebit ? 'debit' : 'kredi', program: kartDebit ? '' : kartPr, tutar: Math.round(kartSayi * 100) / 100, hesap: kartHes });
  };
  const nakitSayi = nakitMetin.trim() ? sayiOku(nakitMetin) : NaN;
  const nakitFark = nakitSayi - h.genel;
  const nakitHata = !nakitAdim ? '' : !(nakitSayi > 0) ? 'Tutarı rakamla yazın'
    : Math.abs(nakitFark) > NAKIT_OYNAMA + 1e-9 ? `Teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynanabilir (${sayi(Math.max(0, h.genel - NAKIT_OYNAMA))} – ${tl(h.genel + NAKIT_OYNAMA)})` : '';
  const nakitKaydet = () => {
    if (!nakitAdim || nakitHata || !nakitYer) return;
    odemeGir('nakit', odemeSor === 'satis', null, null, { yer: nakitYer, tutar: Math.round(nakitSayi * 100) / 100, hesap: h.genel });
  };
  // Siemens online: linkle ödenen tutar teklif tutarından en çok NAKIT_OYNAMA oynar (nakitteki gibi); vade farkı yok
  const onlineSayi = onlineMetin.trim() ? sayiOku(onlineMetin) : NaN;
  const onlineFark = onlineSayi - h.genel;
  const onlineHata = !onlineAdim ? '' : !(onlineSayi > 0) ? 'Tutarı rakamla yazın'
    : Math.abs(onlineFark) > NAKIT_OYNAMA + 1e-9 ? `Teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynanabilir (${sayi(Math.max(0, h.genel - NAKIT_OYNAMA))} – ${tl(h.genel + NAKIT_OYNAMA)})` : '';
  const onlineKaydet = () => {
    if (!onlineAdim || onlineHata) return;
    odemeGir('online', odemeSor === 'satis', null, null, null, null, null, { tutar: Math.round(onlineSayi * 100) / 100, hesap: h.genel });
  };
  // parçalı ödemenin hesabı: her parçanın tutarı (yazılan; son parça elle yazılmadıysa kalan peşin, kartta × (1 + vade farkı)) ve
  // peşin karşılığı (kartta vade farkı düşülür). Parçaların peşin karşılıkları toplamı teklif tutarından en çok NAKIT_OYNAMA oynar.
  const parcaHesap = (() => {
    const son = parcalar.length - 1;
    const pesinOf = (x) => (x.sayi > 0 && Number.isFinite(x.oran) ? x.sayi / (1 + x.oran) : 0);
    const s = parcalar.map((p, i) => ({ ...p, oran: oransiz(p.tur) ? 0 : kartOrani(p.taksit, p.program, p.tur), sayi: p.metin.trim() ? sayiOku(p.metin) : NaN, oto: i === son && !p.elle }));
    const diger = s.filter((x) => !x.oto).reduce((a, x) => a + pesinOf(x), 0);
    s.forEach((x) => {
      if (!x.oto) return;
      x.kalan = Math.max(0, kurus(h.genel - diger));
      x.sayi = x.kalan > 0 && Number.isFinite(x.oran) ? (oransiz(x.tur) ? x.kalan : Math.round(x.kalan * (1 + x.oran))) : NaN;
      x.metin = x.sayi > 0 ? tutarMetni(x.sayi) : '';
    });
    s.forEach((x) => { x.pesin = pesinOf(x); });
    return s;
  })();
  const parcaPesin = kurus(parcaHesap.reduce((a, x) => a + x.pesin, 0));
  const parcaToplam = kurus(parcaHesap.reduce((a, x) => a + (x.sayi > 0 ? x.sayi : 0), 0));
  const parcaFark = parcaPesin - h.genel;
  const parcaHata = (() => {
    if (!parcaAdim) return '';
    if (parcalar.length < 2) return 'En az iki parça girin';
    for (let i = 0; i < parcaHesap.length; i++) {
      const x = parcaHesap[i];
      const no = `${i + 1}. parça: `;
      if (x.tur === 'nakit' && !x.yer) return no + 'paranın geldiği yeri seçin';
      if (x.tur === 'kart' && !x.taksit) return no + 'tek çekim mi, kaç taksit mi seçin';
      if (x.tur === 'kart' && !Number.isFinite(x.oran)) return no + 'kartı seçin';
      if (x.oto && !(x.kalan > 0)) return no + (parcalar.length > 2 ? 'kalan tutar yok; bu parçayı silin ya da önceki parçaların tutarını azaltın'
        : 'kalan tutar yok; önceki parçanın tutarını azaltın ya da ödeme tek parçaysa geri dönüp nakit ya da kartı seçin');
      if (!(x.sayi > 0)) return no + 'tutarı rakamla yazın';
    }
    if (Math.abs(parcaFark) > NAKIT_OYNAMA + 1e-9) return `Parçaların peşin karşılığı teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynayabilir (${sayi(Math.max(0, h.genel - NAKIT_OYNAMA))} – ${tl(h.genel + NAKIT_OYNAMA)})`;
    return '';
  })();
  const parcaDegis = (i, alan) => setParcalar((ps) => ps.map((p, j) => (j === i ? { ...p, ...alan } : p)));
  const parcaTur = (i, tur) => parcaDegis(i, tur === 'kart' ? { tur, yer: '' } : { tur, yer: tur === 'nakit' ? parcalar[i].yer : '', taksit: null, program: '' });
  // taksit sayısı değişince seçili kart o sayıda da varsa kalır
  const parcaTaksit = (i, n) => parcaDegis(i, { taksit: n, program: n && kartProgramlari(n).some((p) => p.ad === parcalar[i].program) ? parcalar[i].program : '' });
  // yeni parça kalanı alır; kalanı alan eski son parçanın o anki tutarı sabitlenir
  const parcaEkle = () => {
    if (parcalar.length >= PARCA_EN_COK) return;
    const sabit = parcalar.map((p, i) => (i === parcalar.length - 1 && !p.elle && parcaHesap[i].metin ? { ...p, metin: parcaHesap[i].metin, elle: true } : p));
    setParcalar([...sabit, { tur: 'kart', yer: '', taksit: null, program: '', metin: '', elle: false }]);
  };
  const parcaSil = (i) => { if (parcalar.length > 2) setParcalar(parcalar.filter((_, j) => j !== i)); };
  const parcaKaydet = () => {
    if (!parcaAdim || parcaHata) return;
    odemeGir('parcali', odemeSor === 'satis', null, null, null, parcaHesap.map((x) => ({ ...parcaKaydi(x, kurus(x.sayi), kurus(x.pesin)),
    ...(x.kapora ? { kapora: true } : {}), ...(x.tarih ? { tarih: x.tarih } : {}) })));
  };
  // parçanın altındaki not: kalanı aldıysa ne kadar kaldığı, kartta vade farkı, peşin karşılığı ve aylık taksit
  const parcaNot = (x) => {
    if (oransiz(x.tur)) return x.oto && x.kalan > 0 ? 'kalan tutar' : '';
    if ((x.tur === 'kart' && !x.taksit) || !Number.isFinite(x.oran)) return x.oto && x.kalan > 0 ? `kalan ${tl(x.kalan)} peşin` : '';
    const ad = x.tur === 'debit' ? 'debit komisyonu' : 'vade farkı';
    return [x.oto ? `kalan ${tl(x.kalan)} peşin + ${ad} ${oranYaz(x.oran)}` : `${ad} ${oranYaz(x.oran)}`,
      !x.oto && x.pesin > 0 ? `peşin karşılığı ${tlKurus(kurus(x.pesin))}` : '',
      x.taksit > 1 && x.sayi > 0 ? `aylık ${tlKurus(kurus(x.sayi / x.taksit))}` : ''].filter(Boolean).join(' · ');
  };
  // ---- açık hesap: kapora ve tahsilat girdisi (ak) ----
  const gunYaz = (iso) => tarih(iso, { day: 'numeric', month: 'long' });
  const bugunGun = yerelGun(new Date());
  const akOran = !ak ? NaN : oransiz(ak.tur) ? 0 : kartOrani(ak.taksit, ak.program, ak.tur);
  const acikSimdi = t.odeme === 'acik' ? acikKalan(t, h.genel) : h.genel; // tahsilattan önceki kalan (peşin)
  // tahsilatta tutar elle yazılmadıkça kalanı alır: nakitte kalan, kartta kalan × (1 + vade farkı)
  const akOto = odemeSor === 'tahsil' && ak && !ak.elle
    ? (acikSimdi > 0 && Number.isFinite(akOran) ? (oransiz(ak.tur) ? acikSimdi : Math.round(acikSimdi * (1 + akOran))) : 0) : null;
  const akMetin = !ak ? '' : akOto != null ? (akOto > 0 ? tutarMetni(akOto) : '') : ak.metin;
  const akSayi = akMetin.trim() ? sayiOku(akMetin) : NaN;
  const akPesin = akSayi > 0 && Number.isFinite(akOran) ? kurus(akSayi / (1 + akOran)) : 0;
  const akDegis = (alan) => setAk((a) => ({ ...a, ...alan }));
  const akTur = (tur) => akDegis(tur === 'kart' ? { tur, yer: '' } : { tur, yer: tur === 'nakit' && ak ? ak.yer : '', taksit: null, program: '' });
  const akTaksit = (n) => akDegis({ taksit: n, program: n && ak && kartProgramlari(n).some((p) => p.ad === ak.program) ? ak.program : '' });
  const akHataTur = () => {
    if (ak.tur === 'nakit' && !ak.yer) return 'Paranın geldiği yeri seçin';
    if (ak.tur === 'kart' && !ak.taksit) return 'Tek çekim mi, kaç taksit mi seçin';
    if (ak.tur === 'kart' && !Number.isFinite(akOran)) return 'Kartı seçin';
    if (!(akSayi > 0)) return 'Tutarı rakamla yazın';
    return '';
  };
  // parça biçimi parçalı ödemedeki gibi: nakitte yer, kartta taksit, program, kartla çekilen tutar ve peşin karşılığı
  const akParca = () => parcaKaydi(ak, kurus(akSayi), akPesin);
  // kapora: düzeltilirken sonraki tahsilatlar kalır; kapora (ve tahsilatlar) teklif tutarını karşılıyorsa açık hesap olmaz
  const kaporaSonrasi = t.odeme === 'acik' ? (t.parcalar || []).filter((p) => p && !p.kapora && Number(p.tutar) > 0) : [];
  const kaporaSonrasiPesin = kurus(kaporaSonrasi.reduce((a, p) => a + pesinKarsiligi(p), 0));
  const kaporaKalan = kurus(h.genel - akPesin - kaporaSonrasiPesin);
  const kaporaHata = !kaporaAdim || !ak ? '' : akHataTur()
    || (kaporaKalan < 0.5 ? 'Kapora teklif tutarını karşılıyor; tamamı ödendiyse geri dönüp nakit, kart ya da parçalı ödemeyi seçin'
      : !/^\d{4}-\d{2}-\d{2}$/.test(ak.sonGun || '') ? 'Kalanın son ödeme gününü seçin'
      : t.odeme !== 'acik' && ak.sonGun < bugunGun ? 'Son ödeme günü bugünden önce olamaz' : '');
  const kaporaKaydet = () => {
    if (!kaporaAdim || kaporaHata) return;
    const eski = t.odeme === 'acik' ? kaporaParcasi(t) : null;
    odemeGir('acik', odemeSor === 'satis', null, null, null,
      [{ ...akParca(), kapora: true, tarih: (eski && eski.tarih) || new Date().toISOString() }, ...kaporaSonrasi], { sonGun: ak.sonGun });
  };
  // tahsilat: kalan 0,5 TL'nin altına inerse hesap kapanır; 2.000 TL'ye kadar kalan küsürat sayılıp kapatılabilir (kutucuk)
  const tahsilSonra = kurus(acikSimdi - akPesin);
  const tahsilKusurat = tahsilSonra > 0.5 && tahsilSonra <= NAKIT_OYNAMA + 1e-9;
  const tahsilKapanir = odemeSor === 'tahsil' && !!ak && akPesin > 0 && (tahsilSonra <= 0.5 || (tahsilKusurat && !!ak.kapat));
  const tahsilHata = odemeSor !== 'tahsil' || !ak ? '' : akHataTur()
    || (-tahsilSonra > NAKIT_OYNAMA + 1e-9 ? `Kalandan en çok ${tl(NAKIT_OYNAMA)} fazla alınabilir (kalan ${tlKurus(acikSimdi)} peşin)` : '');
  // kapanınca ödeme parçalı olur (kapora + tahsilatlar), açık hesap bilgisi kapanış tarihiyle kalır
  const tahsilKaydet = () => {
    if (odemeSor !== 'tahsil' || tahsilHata) return;
    const p = { ...akParca(), tarih: new Date().toISOString() };
    const yazi = parcaYazi(p, true);
    if (tahsilKapanir) {
      const toplam = kurus([...(t.parcalar || []), p].reduce((a, x) => a + (Number(x && x.tutar) || 0), 0));
      guncelle((x) => {
        x.parcalar = [...(x.parcalar || []), p];
        x.odeme = 'parcali'; x.parcaliHesap = h.genel;
        x.acikHesap = { ...(x.acikHesap || {}), kapanis: p.tarih };
      }, `Açık hesap kapandı: tahsilat ${yazi}${tahsilSonra > 0.5 ? ` · kalan ${tlKurus(tahsilSonra)} küsürat sayıldı` : ''} · toplam alınan ${tlKurus(toplam)} (teklif tutarı ${tl(h.genel)})`);
      toast('Açık hesap kapandı · satış tamamlandı');
    } else {
      guncelle((x) => { x.parcalar = [...(x.parcalar || []), p]; }, `Tahsilat: ${yazi} · kalan ${tlKurus(tahsilSonra)}`);
      toast(`Tahsilat kaydedildi · kalan ${tlKurus(tahsilSonra)}`);
    }
    odemeKapat();
  };
  // müşteri vazgeçti: teklif reddedilir, satışlardan çıkar; alınan kapora kayıtta kalır (iadesi mağazanın işi, nota yazılır)
  const vazgecKaydet = () => {
    const not = vazgecNot.trim();
    guncelle((x) => { x.durum = 'reddedildi'; x.acikHesap = { ...(x.acikHesap || {}), iptal: new Date().toISOString(), ...(not ? { iptalNot: not } : {}) }; },
      `Açık hesap iptal edildi: müşteri vazgeçti${not ? ' · ' + not : ''}`);
    setVazgecSor(false); setVazgecNot('');
    toast('Açık hesap iptal edildi');
  };
  const akNot = () => {
    if (!ak) return '';
    const oto = akOto != null && akOto > 0;
    if (oransiz(ak.tur)) return oto ? 'kalan tutar' : '';
    if ((ak.tur === 'kart' && !ak.taksit) || !Number.isFinite(akOran)) return '';
    const ad = ak.tur === 'debit' ? 'debit komisyonu' : 'vade farkı';
    return [oto ? `kalan ${tlKurus(acikSimdi)} peşin + ${ad} ${oranYaz(akOran)}` : `${ad} ${oranYaz(akOran)}`,
      !oto && akPesin > 0 ? `peşin karşılığı ${tlKurus(akPesin)}` : '',
      ak.taksit > 1 && akSayi > 0 ? `aylık ${tlKurus(kurus(akSayi / ak.taksit))}` : ''].filter(Boolean).join(' · ');
  };
  // parça girdisinin ortak parçaları: tür düğmeleri (nakit / havale, kredi kartı, banka kartı, Siemens online) ve türe göre seçimler
  // (nakitte paranın geldiği yer; kredi kartında tek çekim mi, kaç taksit ve kart; banka kartında ve Siemens online'da seçim yok)
  const parcaTurDugmeleri = (x, etiket, sec) => html`<div class="parca-tur" role="radiogroup" aria-label=${etiket}>${PARCA_TURLERI.map(([tr, ad, ikon]) => html`<button key=${tr} type="button" role="radio" aria-checked=${x.tur === tr} class=${(x.tur === tr ? 'secili' : '') + (tr === 'online' ? ' online' : '')} title=${tr === 'debit' ? 'Banka kartı (debit), tek çekim' : tr === 'online' ? "Siemens online: müşteri Siemens'in ödeme linkiyle öder" : ad} onClick=${() => sec(tr)}><${Ikon} ad=${ikon} boyut=${14} />${ad}</button>`)}</div>`;
  const parcaSecimleri = (x, degis, taksitSec) => (x.tur === 'nakit'
    ? html`<select aria-label="Paranın geldiği yer" value=${x.yer} onChange=${(e) => degis({ yer: e.currentTarget.value })}>
        <option value="">Para nereye geldi?</option>${NAKIT_YERLERI.map((y, j) => html`<option key=${y} value=${y}>${j === 0 ? y + ' (nakit)' : y + ' (havale / EFT)'}</option>`)}</select>`
    : x.tur === 'debit'
    ? html`<span class="parca-bilgi">Banka kartıyla tek çekim</span>`
    : x.tur === 'online'
    ? html`<span class="parca-bilgi">Siemens'in ödeme linkiyle; banka ve taksit müşterinin seçimi</span>`
    : html`<select aria-label="Tek çekim ya da taksit sayısı" value=${x.taksit || ''} onChange=${(e) => taksitSec(Number(e.currentTarget.value) || null)}>
        <option value="">Tek çekim mi, kaç taksit?</option>${taksitSayilari().map((n) => html`<option key=${n} value=${n}>${n > 1 ? n + ' taksit' : 'Tek çekim'}</option>`)}</select>
      ${x.taksit && kartProgramlari(x.taksit).length ? html`<select aria-label="Kart programı" value=${x.program} onChange=${(e) => degis({ program: e.currentTarget.value })}>
        <option value="">Hangi kartla?</option>${kartProgramlari(x.taksit).map((pr) => html`<option key=${pr.ad} value=${pr.ad}>${programSecenek(pr, x.taksit)}</option>`)}</select>` : null}`);
  // kapora ve tahsilat girdisi: tür (nakit / havale, kredi kartı, banka kartı, Siemens online), yer ya da taksit ve kart, tutar
  const akGirdi = (baslik, tutarAd, kaydet) => html`<div class="kart-adim-bas"><b>${baslik}</b><small>Nakit ya da havaleyse paranın geldiği yer, kredi kartıysa taksit ve kart; Siemens online'da yalnız tutar</small></div>
    <div class="parca ak-parca">
      <div class="parca-bas">${parcaTurDugmeleri(ak, 'Ödeme türü', akTur)}</div>
      <div class="parca-satir">
        ${parcaSecimleri(ak, akDegis, akTaksit)}
        <span class="kart-girdi"><input inputmode="decimal" autocomplete="off" aria-label=${tutarAd} placeholder=${tutarAd} value=${akMetin}
          onInput=${(e) => { const v = e.currentTarget.value; akDegis({ metin: v, elle: odemeSor !== 'tahsil' || v.trim() !== '' }); }} onKeyDown=${(e) => { if (e.key === 'Enter') kaydet(); }} /><b>TL</b></span>
      </div>
      ${((n) => n && html`<small class="parca-not">${n}</small>`)(akNot())}
    </div>`;
  const kapora = kaporaParcasi(t);
  const tahsilatlar = (t.parcalar || []).filter((p) => p && !p.kapora && Number(p.tutar) > 0);
  const acikGun = durum === 'acik-hesap' ? acikGunFarki(t) : 0;
  const odemeDugmeleri = () => Object.entries(ODEMELER).map(([o, ad]) => html`<button class="btn" onClick=${() => odemeAc('odeme', o === 'kart', o === 'nakit', o === 'parcali', o === 'acik', o === 'online')}><${Ikon} ad=${o} boyut=${15} />${ad}…</button>`);
  const satisAn = satisTarihi(t);
  return html`<div>
    <a class="geri" href="#/teklifler"><${Ikon} ad="sol" boyut=${16} />Teklifler</a>
    <div class="detay-bas">
      <div>
        <h1>${t.no} <${Durum} t=${t} /></h1>
        <div class="detay-meta"><span>${gizli ? html`<b class="gizli-musteri"><${Ikon} ad="kilit" boyut=${12} />Gizli müşteri</b>` : html`<b>${t.musteri.ad}</b> · ${telGoster(t.musteri.tel)}`}</span><${Sube} ad=${t.sube} /><span>${ku ? ku.ad : ''}</span><span>${tarih(t.olusturma)} ${saat(t.olusturma)}</span></div>
      </div>
      <div class="eylemler" style="display:flex;gap:8px;flex-wrap:wrap">
        ${linkHazir && !gizli ? html`<a class="btn" href=${musteriLinki(t, db, true)} target="_blank" rel="noopener"><${Ikon} ad="goz" boyut=${16} />Müşteri görünümü</a>
          <button class="btn btn-ana" onClick=${() => setPaylas(true)}><${Ikon} ad="link" boyut=${16} />Linki gönder</button>` : null}
        ${durum === 'taslak' && sahibi ? html`<a class="btn btn-ana" href=${'#/duzenle/' + t.id}><${Ikon} ad="kalem" boyut=${16} />Düzenle ve gönder</a>` : null}
        <a class="btn" href=${'#/yeni?kaynak=' + t.id} title=${gizli ? 'Ürünler ve iskontolar kopyalanır; müşteri bilgisi gelmez' : ''}><${Ikon} ad="kopya" boyut=${16} />Kopyala</a>
        ${yon ? html`<button class="btn btn-tehlike-cizgi" onClick=${() => setSilSor(true)} title="Teklifi kalıcı olarak sil"><${Ikon} ad="cop" boyut=${16} />Sil</button>` : null}
      </div>
    </div>
    ${gizli ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>${t.sube} şubesinin teklifi</b><small>Ürünleri, fiyatları ve durumu görebilirsiniz; müşterinin adı ve telefonu yalnız ${t.sube} şubesinde ve yöneticide görünür.</small></div></div>` : null}

    ${durum === 'onay-bekliyor' ? html`<div class="serit amber"><${Ikon} ad="kilit" /><div><b>Yönetici onayı bekleniyor</b>
      <small>En yüksek toplam iskonto ${yuzdeSayi(maxIsk)}${maliyetli ? ' (net toptandan)' : ''}; ${ku ? ku.ad : 'kullanıcı'} için sınır ${yuzdeSayi(ku ? ku.yetki.maxIskonto : 10)}. Onaylanınca müşteri linki açılır.</small>
      ${yon ? html`<div class="eylem"><button class="btn btn-ana" onClick=${() => { guncelle((x) => { x.durum = 'gonderildi'; }, `Yönetici onayladı (${k.ad})`); setPaylas(true); }}><${Ikon} ad="onay" boyut=${16} />Onayla, linki aç</button>
        <button class="btn" onClick=${() => guncelle((x) => { x.durum = 'reddedildi'; }, `Yönetici onaylamadı (${k.ad})`)}>Onaylama</button></div>` : null}</div></div>` : null}

    ${t.cakisma && t.cakisma.var ? html`<div class=${'serit ' + (t.cakisma.durum === 'acik' ? 'turuncu' : 'gri')}><${Ikon} ad="uyari" /><div>
      <b>${t.cakisma.durum === 'acik' ? 'Çakışma: aynı müşteriye farklı fiyat' : 'Çakışma kapatıldı'}</b>
      <small>Gerekçe: ${t.cakisma.gerekce}${t.cakisma.not ? ` · Yönetici notu: ${t.cakisma.not}` : ''}</small>
      ${ilgili.map((x) => html`<small>Önceki: <a href=${'#/teklif/' + x.id} style="text-decoration:underline"><b style="display:inline">${x.no}</b></a> · ${x.sube} · ${tl(tutar(x, adim))} (${iskontoOzeti(x)}) · ${once(x.olusturma)}</small>`)}
      ${yon && t.cakisma.durum === 'acik' ? html`<textarea placeholder="Not (isteğe bağlı): ör. Göztepe fiyatı geçerli, Karşıyaka'ya bilgi verildi" value=${not} onInput=${(e) => setNot(e.target.value)}></textarea>` : null}
      <div class="eylem"><a class="btn" href=${'#/cakismalar?t=' + t.id}><${Ikon} ad="tablo" boyut=${15} />Yan yana karşılaştır</a>
        ${yon && t.cakisma.durum === 'acik' ? html`<button class="btn btn-koyu" onClick=${() => guncelle((x) => { x.cakisma.durum = 'kapandi'; x.cakisma.not = not.trim(); }, `Çakışma kapatıldı${not.trim() ? ': ' + not.trim() : ''}`)}>Çakışmayı kapat</button>` : null}</div>
    </div></div>` : null}
    ${cakisanlar.length ? html`<div class=${'serit ' + (cakisanlar.some((x) => x.cakisma.durum === 'acik') ? 'turuncu' : 'gri')}><${Ikon} ad="uyari" /><div>
      <b>Bu müşteriye başka şube farklı fiyat verdi</b>
      ${cakisanlar.map((x) => { const xu = kullaniciBul(db, x.kullaniciId); return html`<small><a href=${'#/teklif/' + x.id} style="text-decoration:underline"><b style="display:inline">${x.no}</b></a> · ${x.sube}${xu ? ' · ' + xu.ad : ''} · ${tl(tutar(x, adim))} (${iskontoOzeti(x)}) · ${once(x.olusturma)} · ${x.cakisma.durum === 'acik' ? 'çakışma açık' : 'çakışma kapatıldı'}</small>`; })}
      <div class="eylem"><a class="btn" href=${'#/cakismalar?t=' + (cakisanlar.find((x) => x.cakisma.durum === 'acik') || cakisanlar[0]).id}><${Ikon} ad="tablo" boyut=${15} />Yan yana karşılaştır</a></div>
    </div></div>` : null}

    ${kilitli ? html`<div class="serit kirmizi"><${Ikon} ad="kilit" /><div><b>Otomatik red: fiyat listesi değişti</b>
      <small>Bu teklif ${tarih(t.olusturma, { month: 'long', year: 'numeric' })} fiyat listesinden. Fiyatlar ${tarih(aySonu(t.olusturma), { day: 'numeric', month: 'long' })} gecesi yenilendi, teklif satışa dönmediği için otomatik reddedildi: düzenlenemez, müşteri linki kapandı. Kopyalayınca ürünler güncel fiyatlarla gelir.</small>
      <div class="eylem"><a class="btn btn-ana" href=${'#/yeni?kaynak=' + t.id}><${Ikon} ad="kopya" boyut=${15} />Güncel fiyatlarla kopyala</a>
        ${yon ? html`<button class="btn" onClick=${() => odemeAc('satis')} title="Müşteri bu fiyatla aldıysa satışı kapatın">Satış olduysa kapat</button>` : null}</div></div></div>` : null}
    ${durum === 'suresi-doldu' ? html`<div class="serit gri"><${Ikon} ad="saat" /><div><b>Teklifin süresi doldu</b><small>${tarih(t.gecerlilik)} tarihinde bitti. Güncel fiyatlarla yeniden oluşturabilirsiniz.</small>
      <div class="eylem"><a class="btn" href=${'#/yeni?kaynak=' + t.id}>Güncel fiyatlarla yeniden oluştur</a></div></div></div>` : null}
    ${t.durum !== 'onaylandi' ? null : durum === 'tamamlanmadi'
      ? html`<div class="serit turuncu"><${Ikon} ad="uyari" /><div><b>Sipariş tamamlanmadı</b>
        <small>${tarih(satisAn, { day: 'numeric', month: 'long' })} günü onaylandı, ödeme şekli girilmeden ay kapandı; raporda tamamlanmayan siparişlerde. Ödeme yapıldıysa şimdi girin, satış olarak sayılır.</small>
        ${sahibi ? html`<div class="eylem">${odemeDugmeleri()}</div>` : null}</div></div>`
      : odemeBekliyor(t)
        ? html`<div class="serit amber"><${Ikon} ad="kart" /><div><b>Teklif onaylandı · ödeme şekli girilmedi</b>
          <small>Onay ${once(satisAn)}. Müşteri nasıl ödedi? Ay sonuna kadar girilmezse sipariş raporda tamamlanmayanlara düşer.</small>
          ${sahibi ? html`<div class="eylem">${odemeDugmeleri()}</div>` : null}</div></div>`
        : durum === 'acik-hesap'
        ? html`<div class="serit mor"><${Ikon} ad="acik" /><div><b>Açık hesap · kalan ${tlKurus(acikKalan(t, h.genel))}</b>
          <small>${kapora ? `Kapora ${parcaYazi({ ...kapora, kapora: false }, true)}${kapora.tarih ? ` · ${gunYaz(kapora.tarih)}` : ''} · fiyat sabitlendi.` : 'Fiyat sabitlendi.'} Kalanın son ödeme günü ${gunYaz(gunTarihi(acikSonGun(t)))}${acikGun > 0 ? ` (${acikGun} gün kaldı)` : acikGun === 0 ? ' (bugün)' : ''}.</small>
          ${tahsilatlar.map((p, i) => html`<small key=${i}>Tahsilat: ${parcaYazi(p, true)}${p.tarih ? ` · ${gunYaz(p.tarih)}` : ''}</small>`)}
          ${acikGun < 0 ? html`<small class="gecikme">Son ödeme günü ${-acikGun} gün önce geçti. Kalan ödendiyse tahsilatı girin; müşteri vazgeçtiyse hesabı kapatın.</small>` : null}
          ${subeden ? html`<div class="eylem"><button class="btn btn-ana" onClick=${tahsilAc}><${Ikon} ad="nakit" boyut=${15} />Tahsilat gir</button>
            ${sahibi ? html`<button class="btn" onClick=${() => odemeAc('odeme', false, false, false, true)}><${Ikon} ad="kalem" boyut=${15} />Kaporayı düzenle</button>
            <button class="btn" onClick=${() => setVazgecSor(true)}>Müşteri vazgeçti</button>` : null}</div>` : null}</div></div>`
        : html`<div class="serit yesil"><${Ikon} ad="onay" /><div><b>${t.odeme ? `Satış tamamlandı · ${odemeYazi(t, true)}` : 'Teklif onaylandı'}</b><small>${once(satisAn)}${t.acikHesap && t.acikHesap.kapanis ? ` · açık hesap ${gunYaz(t.acikHesap.kapanis)} kapandı` : ''}</small>
          ${sahibi && t.odeme ? html`<div class="eylem"><button class="btn btn-mini" onClick=${() => odemeAc('odeme')}>Ödeme şeklini değiştir</button></div>` : null}</div></div>`}
    ${t.durum === 'reddedildi' && t.acikHesap && t.acikHesap.iptal ? html`<div class="serit gri"><${Ikon} ad="acik" /><div><b>Açık hesap iptal edildi · müşteri vazgeçti</b>
      <small>${gunYaz(t.acikHesap.iptal)}${(t.parcalar || []).length ? ` · alınan: ${(t.parcalar || []).filter((p) => p && Number(p.tutar) > 0).map((p) => parcaYazi(p, true)).join(' + ')}` : ''}${t.acikHesap.iptalNot ? ` · not: ${t.acikHesap.iptalNot}` : ''}</small></div></div>` : null}

    <div class="detay-izgara">
      <section class="kart">
        <div class="kart-bas"><h3>Ürünler</h3><small>${t.kalemler.length} kalem · ${iskontoOzeti(t)}</small></div>
        <div class="tablo-kap"><table class="tablo kalem-tablo"><thead><tr><th>Ürün</th><th class="sag">Adet</th><th class="sag">${maliyetli ? 'Liste fiyatı' : 'Liste · iskonto'}</th><th class="sag">${maliyetli ? 'Birim fiyat' : 'Net birim'}</th><th class="sag">Tutar</th>${toptanGor ? html`<th class="sag gizle-mobil">${maliyetli ? 'Net toptan · iskonto' : 'Net toptan'}</th>` : null}</tr></thead>
          <tbody>${h.satirlar.map((s) => { const u = urunGorunum(s.kod); return html`<tr>
            <td><div class="urun-hucre"><${UrunGorsel} u=${u || s} boyut=${46} /><div><span class="kod">${s.kod}</span>${s.liste ? html`<span class="ozel-detay"><${OzelRozet} liste=${s.liste} /></span>` : null}${s.set ? html`<span class="rozet rozet-kampanya" style="margin:3px 4px 2px 0" title="Set fiyatıyla satılır: iskonto ve toplamdan indirim yok">Set fiyatı</span>` : null}${kmpKod[s.kod] ? html`<span class="rozet rozet-kampanya" style="margin:3px 0 2px" title=${kmpKod[s.kod].join(', ')}><${Ikon} ad="etiket" boyut=${11} />Kampanyada</span>` : null}${(t.cekler || []).some((c) => c.kod === s.kod) ? html`<span class="rozet rozet-cek" style="margin:3px 0 2px 4px">+${tl(t.cekler.find((c) => c.kod === s.kod).tutar)} çek</span>` : null}<small>${s.ad}</small></div></div></td>
            <td class="sag">${s.adet}</td><td class="sag">${tl(s.perakende)}<small>${maliyetli ? (s.birim < s.perakende ? `liste −${yuzde(1 - s.birim / s.perakende)}` : 'liste fiyatı') : s.iskonto ? yuzdeSayi(s.iskonto) + ' iskonto' : 'iskontosuz'}</small></td>
            <td class="sag">${tl(s.birim)}</td><td class="sag"><b>${tl(s.toplam)}</b></td>
            ${toptanGor ? html`<td class="sag gizle-mobil soluk">${maliyetli
              ? (s.toptan || s.maliyet ? html`<span class=${s.toptanTahmini ? 'toptan-yok' : ''} title=${s.toptanTahmini ? tahminiAcikla(s.toptanNeden, s.perakende ? s.toptan / s.perakende : toptanOrani()) : ''}>${s.toptanTahmini ? '~' : ''}${(s.liste ? tlKurus : tl)(maliyetAl(s))}<small>${s.liste ? ozelFiyatAd(s.liste) + ' · ' : ''}${s.set ? 'set fiyatıyla' : maliyetIskontosu(s) ? 'iskonto ' + yuzdeSayi(maliyetIskontosu(s)) : 'iskontosuz'}</small></span>` : html`<span>—<small>${maliyetIskontosu(s) ? 'iskonto ' + yuzdeSayi(maliyetIskontosu(s)) : 'iskontosuz'}</small></span>`)
              : s.toptan ? (s.toptanTahmini ? html`<span class="toptan-yok" title=${tahminiAcikla(s.toptanNeden, s.perakende ? s.toptan / s.perakende : toptanOrani())}>~${tl(s.toptan)}<small>toptan yok</small></span>` : (s.liste ? tlKurus : tl)(maliyetAl(s))) : '—'}</td>` : null}</tr>`; })}</tbody></table></div>
        <div class="toplam-kutu">
          <div class="oz-satir"><span>Liste toplamı</span><b>${tl(h.liste)}</b></div>
          ${h.satirIndirim ? html`<div class="oz-satir eksi"><span>${maliyetli ? 'Ürün indirimleri (liste fiyatına göre)' : 'Satır iskontoları'}</span><b>−${tl(h.satirIndirim)}</b></div>` : null}
          ${(t.kampanyalar || []).filter((x) => x.hakedis).map((x) => html`<div class="oz-satir eksi">${x.tur === 'set'
            ? html`<span>Set fiyatı: ${x.ad} <small class="soluk">(set ${tl(x.setFiyat)}${toptanGor ? `, Siemens hak edişi ${tl(x.siemens || 0)}` : ''})</small></span>`
            : html`<span>Kampanya: ${x.ad} <small class="soluk">(duyurulan ${x.kampanya ? tl(x.kampanya) : '—'}, hak ediş)</small></span>`}<b>−${tl(x.hakedis)}</b></div>`)}
          ${(t.kampanyalar || []).filter((x) => x.tur === 'hediye').map((x) => html`<div class="oz-satir"><span>Hediye: ${x.hediyeKod} (${x.ad})</span><b>0 TL</b></div>`)}
          ${t.cekToplam ? html`<div class="oz-cek"><${Ikon} ad="etiket" boyut=${14} /><span>Müşteriye ayrıca <b>${tl(t.cekToplam)}</b> market hediye çeki (${(t.cekler || []).map((c) => c.kod).join(', ')})</span></div>` : null}
          ${t.ekIskonto > 0 ? html`<div class="oz-satir eksi"><span>${t.elleToplam ? `Ek indirim ${yuzdeSayi(ekGoster)} (genel toplam elle yazıldı${ekHaric})` : `Ek iskonto ${yuzdeSayi(ekGoster)}${ekHaric ? ` (${ekHaric.slice(2)})` : ''}`}</span><b>−${tl(h.ekTutar)}</b></div>`
            : t.ekIskonto < 0 ? html`<div class="oz-satir"><span>Fiyat farkı +${yuzdeSayi(-ekGoster)} (genel toplam elle yazıldı${ekHaric})</span><b>+${tl(-h.ekTutar)}</b></div>` : null}
          <div class="oz-genel"><span>Genel toplam</span><b>${tl(h.genel)}</b><small>${db.ayarlar.kdvNotu}${h.indirim > 0 ? ` · müşterinin kazancı ${tl(h.indirim)} (${yuzde(h.indirimOran)})` : h.indirim < 0 ? ` · liste fiyatının ${tl(-h.indirim)} üstünde` : ''}</small></div>
          ${toptanGor && h.toptan > 0 ? (maliyetli
            ? html`<div class="oz-kar"><span>Net toptan ${tl(h.maliyet)} · fark <small>(hak ediş dahil, prim hariç)</small></span><b>${h.kar < 0 ? '−' : '+'}${tl(Math.abs(h.kar))} · ${yuzde(h.karUstu)}</b></div>`
            : html`<div class=${'oz-kar ' + (h.kar < 0 ? 'kirmizi' : h.karOran < 0.05 ? 'amber' : '')}><span>Kâr (${h.satirlar.some((x) => x.maliyet > 0) ? 'maliyete' : 'toptana'} göre${h.kampanya ? ', hak ediş dahil' : ''})</span><b>${tl(h.kar)} · ${yuzde(h.karOran)}</b></div>`) : null}
        ${toptanGor && h.tahmini ? html`<div class="oz-tahmini"><${Ikon} ad="uyari" boyut=${14} /><span>${h.tahmini} üründe toptan fiyatı yok; bu ürünlerde perakende × ${yuzde(toptanOrani())} alındı, kâr tahminidir.</span></div>` : null}
        </div>
        <div class="taksit-ic"><${TaksitTablosu} tutar=${h.genel} online=${onlineTutari(h.satirlar, maliyetli)} /></div>
      </section>
      <div class="detay-sag">
        <section class="kart"><div class="kart-govde" style="display:grid;gap:12px">
          <div style="display:flex;justify-content:space-between;align-items:center"><b>Durum</b><${Durum} t=${t} /></div>
          <div class="yetki-not"><${Ikon} ad="takvim" boyut=${14} />${kilitli ? `Fiyat listesi ${tarih(aySonu(t.olusturma), { day: 'numeric', month: 'long' })} gecesi değişti` : `${tarih(t.gecerlilik)} tarihine kadar geçerli${kalan >= 0 ? ` · ${kalan} gün kaldı` : ''}`}</div>
          ${t.odeme === 'acik' ? (durum === 'acik-hesap' ? html`<div class="yetki-not parcali-not"><${Ikon} ad="acik" boyut=${14} /><div>Ödeme: açık hesap · kalan ${tlKurus(acikKalan(t, h.genel))} · son ödeme ${gunYaz(gunTarihi(acikSonGun(t)))}
            <ul class="parca-liste">${(t.parcalar || []).filter((p) => p && Number(p.tutar) > 0).map((p, i) => html`<li key=${i}>${parcaYazi(p, true)}${p.tarih ? ` · ${gunYaz(p.tarih)}` : ''}</li>`)}</ul></div></div>` : null)
            : t.odeme === 'parcali' ? html`<div class="yetki-not parcali-not"><${Ikon} ad="parcali" boyut=${14} /><div>Ödeme: ${ODEMELER.parcali} · toplam ${tlKurus(satisTutari(t, h.genel))}
            <ul class="parca-liste">${odemeParcalari(t, h.genel).map((p, i) => html`<li key=${i}>${parcaYazi(p, true)}${p.tur === 'kart' && p.taksit > 1 ? ` · aylık ${tlKurus(kurus(p.tutar / p.taksit))}` : ''}${p.tarih ? ` · ${gunYaz(p.tarih)}` : ''}</li>`)}</ul></div></div>`
            : t.odeme ? html`<div class="yetki-not"><${Ikon} ad=${t.odeme} boyut=${14} />Ödeme: ${odemeYazi(t, true)}${t.taksit > 1 && t.kartTutar > 0 ? ` · aylık ${tlKurus(Math.round((t.kartTutar / t.taksit) * 100) / 100)}` : ''}</div>` : null}
          ${t.notMusteri ? html`<div class="ipucu" style="margin:0"><b>Müşteriye not:</b> ${t.notMusteri}</div>` : null}
          ${sahibi && ['gonderildi', 'goruldu', 'suresi-doldu'].includes(durum) ? html`<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button class="btn" onClick=${() => odemeAc('satis')}><${Ikon} ad="onay" boyut=${15} />Satış oldu</button>
            <button class="btn" onClick=${() => guncelle((x) => { x.durum = 'reddedildi'; }, 'Müşteri almadı')}>Almadı</button></div>` : null}
          ${linkHazir && !gizli ? html`<button class="btn btn-wa tam" onClick=${() => setPaylas(true)}><${Ikon} ad="mesaj" boyut=${16} />WhatsApp'tan tekrar gönder</button>` : null}
        </div></section>
        <section class="kart"><div class="kart-bas"><h3>Geçmiş</h3><small>kim, ne zaman</small></div>
          <div class="kart-govde"><ul class="zaman">${t.gecmis.map((g) => html`<li>${g.olay}<small>${g.kim} · ${once(g.t)}</small></li>`)}</ul></div></section>
      </div>
    </div>
    ${paylas && linkHazir ? html`<${PaylasModal} t=${t} db=${db} k=${k} yeni=${!!yeni} kapat=${() => { setPaylas(false); if (yeni) history.replaceState(null, '', '#/teklif/' + t.id); }} />` : null}
    ${silSor ? html`<${Modal} baslik=${t.no + ' silinsin mi?'} alt=${gizli ? t.sube + ' şubesinin teklifi' : `${t.musteri.ad} · ${tl(h.genel)}`} kapat=${() => setSilSor(false)}
      alttaki=${html`<button class="btn" onClick=${() => setSilSor(false)}>Vazgeç</button><button class="btn btn-tehlike" onClick=${sil}><${Ikon} ad="cop" boyut=${15} />Kalıcı olarak sil</button>`}>
      <p class="soluk">Teklif, müşteri bilgisi ve geçmişi bütün kullanıcılardan kalıcı olarak silinir; geri alınamaz. Müşteriye gönderilen link "Teklif bulunamadı" der. Raporlarda da görünmez.</p><//>` : null}
    ${vazgecSor ? html`<${Modal} baslik="Müşteri vazgeçti mi?" alt=${`${gizli ? t.sube + ' şubesinin teklifi' : t.musteri.ad} · açık hesap · kalan ${tlKurus(acikKalan(t, h.genel))}`} kapat=${() => setVazgecSor(false)}
      alttaki=${html`<button class="btn" onClick=${() => setVazgecSor(false)}>Hayır, açık kalsın</button><button class="btn btn-tehlike" onClick=${vazgecKaydet}>Açık hesabı iptal et</button>`}>
      <p class="soluk">Teklif reddedilir, satışlardan ve açık hesaplardan çıkar; fiyat sabitlemesi biter. Alınan kapora${kapora ? ` (${parcaYazi({ ...kapora, kapora: false }, true)})` : ''} kayıtta kalır; iade edildiyse ya da kaldıysa nota yazın.</p>
      <textarea class="girdi" rows="3" style="width:100%;margin-top:10px" placeholder="Not (isteğe bağlı): ör. kapora iade edildi" value=${vazgecNot} onInput=${(e) => setVazgecNot(e.target.value)}></textarea><//>` : null}
    ${odemeSor ? html`<${Modal} baslik=${odemeSor === 'tahsil' ? 'Tahsilat' : kaporaAdim ? 'Açık hesap · kapora' : kartAdim ? (kartDebit ? 'Banka kartı (debit)' : kartTur === 'kredi' ? 'Kredi kartı' : 'Kart') : nakitAdim ? 'Nakit / havale' : onlineAdim ? 'Siemens online' : parcaAdim ? 'Parçalı ödeme' : odemeSor === 'satis' ? 'Satış oldu' : 'Ödeme şekli'}
      alt=${`${gizli ? t.sube + ' şubesinin teklifi' : t.musteri.ad} · ${odemeSor === 'tahsil' ? `açık hesap · kalan ${tlKurus(acikSimdi)} peşin`
        : kaporaAdim ? `teklif ${tl(h.genel)} · kaporanın tutarı ve nasıl alındığı`
        : `${kartAdim ? 'peşin ' : nakitAdim || parcaAdim || onlineAdim ? 'teklif ' : ''}${tl(h.genel)} · ${nakitAdim ? 'alınan tutar ve paranın geldiği yer' : onlineAdim ? "Siemens'in linkiyle ödenen tutar" : parcaAdim ? 'her parçanın tutarı ve nereye ödendiği' : !kartAdim ? 'müşteri nasıl ödedi?' : !kartTur ? 'banka kartı mı, kredi kartı mı?' : kartDebit ? 'tek çekim' : !kartN ? 'tek çekim mi, kaç taksit?' : kartN > 1 ? kartN + ' taksit' : 'tek çekim'}`}`} kapat=${odemeKapat}
      alttaki=${odemeSor === 'tahsil' ? html`<button class="btn" style="margin-right:auto" onClick=${odemeKapat}>Vazgeç</button>
        <button class="btn btn-ana" disabled=${!!tahsilHata} title=${tahsilHata} onClick=${tahsilKaydet}><${Ikon} ad="onay" boyut=${15} />${tahsilKapanir ? 'Kaydet, hesabı kapat' : 'Tahsilatı kaydet'}</button>`
        : kaporaAdim ? html`<button class="btn" style="margin-right:auto" onClick=${() => setKaporaAdim(false)}><${Ikon} ad="sol" boyut=${15} />Geri</button>
        <button class="btn btn-ana" disabled=${!!kaporaHata} title=${kaporaHata} onClick=${kaporaKaydet}><${Ikon} ad="onay" boyut=${15} />${odemeSor === 'satis' ? 'Satışı kapat' : 'Kaydet'}</button>`
        : parcaAdim ? html`<button class="btn" style="margin-right:auto" onClick=${() => setParcaAdim(false)}><${Ikon} ad="sol" boyut=${15} />Geri</button>
        <button class="btn btn-ana" disabled=${!!parcaHata} title=${parcaHata} onClick=${parcaKaydet}><${Ikon} ad="onay" boyut=${15} />${odemeSor === 'satis' ? 'Satışı kapat' : 'Kaydet'}</button>`
        : nakitAdim ? html`<button class="btn" style="margin-right:auto" onClick=${() => setNakitAdim(false)}><${Ikon} ad="sol" boyut=${15} />Geri</button>
        <button class="btn btn-ana" disabled=${!!nakitHata || !nakitYer} title=${nakitYer ? '' : 'Önce paranın geldiği yeri seçin'} onClick=${nakitKaydet}><${Ikon} ad="onay" boyut=${15} />${odemeSor === 'satis' ? 'Satışı kapat' : 'Kaydet'}</button>`
        : onlineAdim ? html`<button class="btn" style="margin-right:auto" onClick=${() => setOnlineAdim(false)}><${Ikon} ad="sol" boyut=${15} />Geri</button>
        <button class="btn btn-ana" disabled=${!!onlineHata} title=${onlineHata} onClick=${onlineKaydet}><${Ikon} ad="onay" boyut=${15} />${odemeSor === 'satis' ? 'Satışı kapat' : 'Kaydet'}</button>`
        : kartAdim ? html`<button class="btn" style="margin-right:auto" onClick=${() => (kartN ? setKartN(null) : kartTur ? setKartTur('') : setKartAdim(false))}><${Ikon} ad="sol" boyut=${15} />Geri</button>
        ${kartSecildi ? html`<button class="btn btn-ana" disabled=${!!kartHata} onClick=${kartKaydet}><${Ikon} ad="onay" boyut=${15} />${odemeSor === 'satis' ? 'Satışı kapat' : 'Kaydet'}</button>` : null}` : null}>
      ${odemeSor === 'tahsil' && ak
        ? html`${akGirdi('Ödeme nasıl alındı?', 'Alınan tutar', tahsilKaydet)}
          <div class="parca-ozet">
            <div><span>Kalan (peşin)</span><b>${tlKurus(acikSimdi)}</b></div>
            <div><span>${ak.tur === 'kart' ? 'Bu tahsilat (peşin karşılığı)' : 'Bu tahsilat'}</span><b>${tlKurus(akPesin)}</b></div>
            <div class="toplam"><span>${tahsilKapanir ? 'Hesap kapanır' : 'Sonra kalan'}<small>${tahsilKapanir ? 'satış tamamlanır' : `son ödeme ${gunYaz(gunTarihi(acikSonGun(t)))}`}</small></span><b>${tlKurus(Math.max(0, tahsilSonra))}</b></div>
          </div>
          ${tahsilKusurat && akPesin > 0 ? html`<label class="ak-kapat"><input type="checkbox" checked=${!!ak.kapat} onChange=${(e) => akDegis({ kapat: e.currentTarget.checked })} /><span>Hesabı kapat · kalan ${tlKurus(tahsilSonra)} küsürat sayılır</span></label>` : null}
          <small class=${'kart-not' + (tahsilHata ? ' hata' : '')}>${tahsilHata || (tahsilKapanir ? 'Kayıtla açık hesap kapanır; ödeme kapora ve tahsilatlarla parçalı olarak yazar.' : 'Hesap açık kalır; kalan ödendikçe yeni tahsilat girilir.')}</small>
          <p class="ipucu" style="margin-top:14px">Tutar kalanı kendiliğinden alır; kartta kalana vade farkı eklenir, küsüratı elle düzeltebilirsiniz. Kalandan az alınırsa hesap açık kalır. Raporda tahsilat kendi ödeme kutusunda (nakit / havale, banka kartı, kredi kartı tek çekim, taksitli, Siemens online) sayılır.</p>`
        : kaporaAdim && ak
        ? html`${akGirdi('Kapora nasıl alındı?', ak.tur === 'kart' ? 'Kartla çekilen kapora' : 'Kapora tutarı', kaporaKaydet)}
          <label class="kart-girdi-satir ak-gun"><span><b>Kalan ne zamana kadar ödenecek?</b><small>Önerilen: ayın son günü</small></span>
            <input type="date" class="girdi" aria-label="Kalanın son ödeme günü" value=${ak.sonGun} min=${t.odeme === 'acik' ? undefined : bugunGun} onInput=${(e) => akDegis({ sonGun: e.currentTarget.value })} /></label>
          <div class="parca-ozet">
            <div><span>Teklif tutarı (fiyat sabitlenir)</span><b>${tl(h.genel)}</b></div>
            <div><span>${ak.tur === 'kart' ? 'Kapora (peşin karşılığı)' : 'Kapora'}</span><b>${tlKurus(akPesin)}</b></div>
            ${kaporaSonrasi.length ? html`<div><span>Sonraki tahsilatlar (peşin)</span><b>${tlKurus(kaporaSonrasiPesin)}</b></div>` : null}
            <div class="toplam"><span>Kalan<small>peşin${/^\d{4}-\d{2}-\d{2}$/.test(ak.sonGun || '') ? ` · ${gunYaz(gunTarihi(ak.sonGun))} tarihine kadar` : ''}</small></span><b>${tlKurus(Math.max(0, kaporaKalan))}</b></div>
          </div>
          <small class=${'kart-not' + (kaporaHata ? ' hata' : '')}>${kaporaHata || (odemeSor === 'satis' ? 'Kayıtla satış kapanır, fiyat sabitlenir; teklif ay sonunda otomatik reddolmaz.' : 'Fiyat sabit kalır; teklif ay sonunda otomatik reddolmaz.')}</small>
          <p class="ipucu" style="margin-top:14px">Kalan ödendikçe teklif sayfasındaki <b>Tahsilat gir</b> düğmesiyle girilir (aynı şubeden herkes girebilir). Kalan bitince hesap kapanır, ödeme parçalı olarak yazar. Raporlarda <b>Açık hesap</b> kutusunda görünür; kartla alınan kaporada vade farkı peşin karşılığından düşülür.</p>`
        : parcaAdim
        ? html`<div class="parcalar">${parcaHesap.map((x, i) => html`<div class="parca" key=${i}>
            <div class="parca-bas"><b>${i + 1}. parça</b>
              ${parcaTurDugmeleri(x, `${i + 1}. parçanın ödeme türü`, (tr) => parcaTur(i, tr))}
              ${parcalar.length > 2 ? html`<button type="button" class="ikon-btn parca-sil" aria-label=${`${i + 1}. parçayı sil`} title="Parçayı sil" onClick=${() => parcaSil(i)}><${Ikon} ad="cop" boyut=${15} /></button>` : null}</div>
            <div class="parca-satir">
              ${parcaSecimleri(x, (alan) => parcaDegis(i, alan), (n) => parcaTaksit(i, n))}
              <span class="kart-girdi"><input inputmode="decimal" autocomplete="off" aria-label=${x.tur === 'nakit' ? `${i + 1}. parça: alınan tutar` : x.tur === 'online' ? `${i + 1}. parça: Siemens online tutarı` : `${i + 1}. parça: kartla çekilen tutar`} value=${x.metin}
                onInput=${(e) => { const v = e.currentTarget.value; parcaDegis(i, { metin: v, elle: v.trim() !== '' }); }} onKeyDown=${(e) => { if (e.key === 'Enter') parcaKaydet(); }} /><b>TL</b></span>
            </div>
            ${((n) => n && html`<small class="parca-not">${n}</small>`)(parcaNot(x))}
          </div>`)}</div>
          ${parcalar.length < PARCA_EN_COK ? html`<button type="button" class="btn btn-mini parca-ekle" onClick=${parcaEkle}><${Ikon} ad="arti" boyut=${14} />Parça ekle</button>` : null}
          <div class="parca-ozet">
            <div><span>Teklif tutarı</span><b>${tl(h.genel)}</b></div>
            <div><span>Parçaların peşin karşılığı</span><b>${tlKurus(Math.abs(parcaFark) < 0.5 ? h.genel : parcaPesin)}</b></div>
            <div class="toplam"><span>Toplam alınan <small>vade farkı dahil · raporda satış tutarı</small></span><b>${tlKurus(parcaToplam)}</b></div>
          </div>
          <small class=${'kart-not' + (parcaHata ? ' hata' : '')}>${parcaHata || (Math.abs(parcaFark) >= 0.5 ? `Teklif tutarına göre fark ${parcaFark > 0 ? '+' : '−'}${tlKurus(kurus(Math.abs(parcaFark)))}` : 'Parçalar teklif tutarını karşılıyor')}</small>
          <p class="ipucu" style="margin-top:14px">Son parça kalanı kendiliğinden alır; kartta kalan peşin tutara vade farkı eklenir, küsüratı elle düzeltebilirsiniz. Parçaların peşin karşılığı teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynayabilir. Raporda her parça kendi kutusunda (nakit / havale, banka kartı, kredi kartı tek çekim, taksitli, Siemens online) sayılır; satış tutarı parçaların toplamıdır.${onlineKarisik ? html` Teklifteki Siemens online ürünlerin tutarı ${tlKurus(onlineT)}; müşteri onları Siemens'in linkiyle ödediyse bir parça Siemens online olur.` : ''}</p>`
        : onlineAdim
        ? html`<div class="kart-adim-bas"><b>Siemens'in linkiyle ödenen tutar</b><small>Banka ve taksit sorulmaz: müşteri linkte istediği kartla, istediği taksitle öder; ödemeyi Siemens alır</small></div>
          <label class="kart-girdi-satir" id="online-tutar"><span><b>Linkle ödenen tutar</b><small>Küsüratı elle düzeltebilirsiniz</small></span>
            <span class="kart-girdi"><input inputmode="decimal" autocomplete="off" aria-label="Siemens online tutarı" value=${onlineMetin} onInput=${(e) => setOnlineMetin(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') onlineKaydet(); }} /><b>TL</b></span></label>
          <small class=${'kart-not' + (onlineHata ? ' hata' : '')}>${onlineHata || `Teklif tutarı ${tl(h.genel)}${Math.abs(onlineFark) >= 0.5 ? ` · fark ${onlineFark > 0 ? '+' : '−'}${tlKurus(Math.abs(onlineFark))}` : ''}`}</small>
          ${onlineKarisik ? html`<small class="kart-not uyari">Teklifte Siemens online olmayan ürünler de var (Siemens online ürünler ${tlKurus(onlineT)}). Kalanı mağazada ödendiyse geri dönüp Parçalı ödemeyi seçin.</small>` : null}
          <p class="ipucu" style="margin-top:14px">Teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynanabilir. Raporda satış tutarı olarak bu tutar yazar; Siemens online kutusunda ayrı sayılır.</p>`
        : nakitAdim
        ? html`<div class="kart-adim-bas"><b>Para nereye geldi?</b><small>Nakitse mağaza kasası, havale ya da EFT ise banka</small></div>
          <div class="nakit-yerler" role="radiogroup" aria-label="Paranın geldiği yer">${NAKIT_YERLERI.map((y, i) => html`<button key=${y} type="button" role="radio" aria-checked=${nakitYer === y} class=${'nakit-yer' + (i === 0 ? ' kasa' : '') + (nakitYer === y ? ' secili' : '')} onClick=${() => setNakitYer(y)}>
              ${i === 0 ? html`<${Ikon} ad="nakit" boyut=${17} />` : null}<b>${y}</b>${i === 0 ? html`<small>nakit</small>` : null}</button>${i === 0 ? html`<small class="nakit-ara">Havale / EFT yapılan banka</small>` : null}`)}</div>
          <label class="kart-girdi-satir" id="nakit-tutar"><span><b>Alınan tutar</b><small>Küsüratı elle düzeltebilirsiniz</small></span>
            <span class="kart-girdi"><input inputmode="decimal" autocomplete="off" aria-label="Alınan tutar" value=${nakitMetin} onInput=${(e) => setNakitMetin(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') nakitKaydet(); }} /><b>TL</b></span></label>
          <small class=${'kart-not' + (nakitHata ? ' hata' : '')}>${nakitHata || `Teklif tutarı ${tl(h.genel)}${Math.abs(nakitFark) >= 0.5 ? ` · fark ${nakitFark > 0 ? '+' : '−'}${tlKurus(Math.abs(nakitFark))}` : ''}`}</small>
          <p class="ipucu" style="margin-top:14px">Teklif tutarından en çok ${tl(NAKIT_OYNAMA)} oynanabilir; daha büyük indirim teklifte iskontoyla verilir. Raporda satış tutarı olarak alınan bu tutar, paranın geldiği yerle yazar.</p>`
        : kartAdim && !kartTur
        ? html`<div class="secim-kutu odeme-secim">
            <button class=${'secim' + (t.odeme === 'kart' && debitMi(t) ? ' secili' : '')} onClick=${debitSec}>
              <b><${Ikon} ad="kart" boyut=${18} />Banka kartı (debit)</b><small>Tek çekim · komisyon ${oranYaz(debitOrani())}${h.genel > 0 ? ` · ${tl(kartTutari(h.genel, 1, '', 'debit'))}` : ''}</small></button>
            <button class=${'secim' + (t.odeme === 'kart' && !debitMi(t) ? ' secili' : '')} onClick=${krediSec}>
              <b><${Ikon} ad="kart" boyut=${18} />Kredi kartı</b><small>Tek çekim ya da taksit; vade farkı kartın bankasına göre</small></button></div>
          <p class="ipucu" style="margin-top:12px">Sonraki adımda kartla çekilecek tutar çıkar; küsüratı orada elle düzeltebilirsiniz.</p>`
        : kartAdim && !kartDebit && !kartN
        ? html`<div class="taksit-secim">${taksitSayilari().map((n) => html`<button class=${'secim' + (t.odeme === 'kart' && !debitMi(t) && Number(t.taksit) === n ? ' secili' : '')} onClick=${() => kartSec(n)}>
            <b>${n > 1 ? `${n} taksit` : 'Tek çekim'}</b></button>`)}</div>
          <p class="ipucu" style="margin-top:12px">Sonraki adımda kart seçilir, kartla çekilecek tutar çıkar; küsüratı orada elle düzeltebilirsiniz.</p>`
        : kartAdim
        ? html`${kartDebit
            ? html`<div class="kart-adim-bas"><b>Banka kartı (debit) · tek çekim</b><small>peşin ${tl(h.genel)} + komisyon ${oranYaz(debitOrani())}</small></div>`
            : kartPrVar
            ? html`<div class="kart-adim-bas"><b>Hangi kartla?</b><small>${kartN > 1 ? kartN + ' taksit' : 'tek çekim'} toplamı · ${taksitOranlari().ay || ''} banka oranları</small></div>
              <div class="kart-programlar" role="radiogroup" aria-label="Kart programı">${kartProgramlari(kartN).map((p) => { const top = kartTutari(h.genel, kartN, p.ad); const sec = kartPr === p.ad; return html`<button key=${p.ad} type="button" role="radio" aria-checked=${sec} class=${'kart-program' + (sec ? ' secili' : '')} title=${p.diger ? 'Listede olmayan kredi kartı (genel tek çekim oranı)' : p.genel ? `${p.banka || p.ad}: tek çekim oranı listede yok, genel oran` : p.banka || p.ad} onClick=${() => programSec(p.ad)}>
                <span><b>${p.ad}</b><small>vade farkı ${oranYaz(p.oranlar[kartN])}${p.genel && !p.diger ? ' · genel' : ''}</small></span>
                <span><b class="kp-tutar">${tl(top)}</b><small>${kartN > 1 ? `aylık ${tl(top / kartN)}` : 'tek çekim'}</small></span></button>`; })}</div>`
            : html`<div class="kart-adim-bas"><b>${kartN > 1 ? kartN + ' taksit' : 'Tek çekim'}</b>${kartN === 1 ? html`<small>peşin ${tl(h.genel)} + vade farkı ${oranYaz(kartOrani(1, ''))}</small>` : null}</div>`}
          ${kartDebit || kartPr || !kartPrVar ? html`<label class="kart-girdi-satir" id="kart-tutar"><span><b>Kartla çekilen tutar</b><small>Küsüratı elle düzeltebilirsiniz</small></span>
              <span class="kart-girdi"><input inputmode="decimal" autocomplete="off" aria-label="Kartla çekilen tutar" value=${kartMetin} onInput=${(e) => setKartMetin(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter') kartKaydet(); }} /><b>TL</b></span></label>
            <small class=${'kart-not' + (kartHata ? ' hata' : '')}>${kartHata || [kartHes > 0 ? `Hesaplanan ${tl(kartHes)}${Math.abs(kartFark) >= 0.5 ? ` · fark ${kartFark > 0 ? '+' : '−'}${tlKurus(Math.abs(kartFark))}` : ''}` : '', kartN > 1 && kartSayi > 0 ? `aylık ${tlKurus(Math.round((kartSayi / kartN) * 100) / 100)}` : ''].filter(Boolean).join(' · ')}</small>` : null}
          <p class="ipucu" style="margin-top:14px">Hesaplanan tutardan en çok ${tl(KART_OYNAMA)} oynanabilir. Raporda satış tutarı olarak kartla çekilen bu tutar yazar.</p>`
        : html`${onlineT > 0.5 ? html`<div class="online-not"><${Ikon} ad="online" boyut=${15} /><span>${onlineKarisik
            ? html`Bu teklifte <b>${tlKurus(onlineT)}</b> Siemens online ürün var. Müşteri onları Siemens'in linkiyle, kalanı mağazada ödediyse <b>Parçalı ödeme</b>yi seçin: Siemens online parçası hazır gelir.`
            : html`Bu teklifteki ürünler Siemens online fiyatlı. Müşteri Siemens'in linkiyle ödediyse <b>Siemens online</b>'ı seçin.`}</span></div>` : null}
          <div class="secim-kutu odeme-secim">${Object.entries(ODEMELER).map(([o, ad]) => html`<button class=${'secim' + (o === 'parcali' || o === 'acik' || o === 'online' ? ' ' + o : '') + (t.odeme === o ? ' secili' : '')} onClick=${() => (o === 'kart' ? (setKartTur(''), setKartN(null), setKartAdim(true)) : o === 'parcali' ? parcaAc() : o === 'acik' ? kaporaAc() : o === 'online' ? onlineAc() : nakitAc())}>
            <b><${Ikon} ad=${o} boyut=${18} />${ad}</b><small>${o === 'kart' ? 'Banka kartı (debit) mı, kredi kartı mı; taksit, kart ve kartla çekilen tutar sonraki adımda' : o === 'online' ? "Müşteriye Siemens'in ödeme linki gitti; istediği kartla, istediği taksitle öder, ödemeyi Siemens alır. Banka ve taksit sorulmaz, tutar sonraki adımda" : o === 'parcali' ? 'Bir kısmı nakit, bir kısmı kartla (ya da iki kartla, ya da Siemens online ile); her parçanın tutarı sonraki adımda' : o === 'acik' ? 'Müşteri fiyatı sabitlemek için kapora bıraktı, kalanı sonra (ay içinde) ödeyecek; kaporanın tutarı ve nasıl alındığı sonraki adımda' : 'Alınan tutar ve paranın geldiği yer (mağaza kasa ya da banka) sonraki adımda'}</small></button>`)}</div>
          <p class="ipucu" style="margin-top:12px">Satış raporda ödeme şekliyle görünür; Siemens online satışlar ayrı kutuda sayılır, açık hesaplar raporda ayrıca listelenir.</p>`}
    <//>` : null}
  </div>`;
}

// ---------- teklif listesi ----------
function Teklifler({ k }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const [sube, setSube] = useState('');
  const [filtre, setFiltre] = useState('hepsi');
  useEffect(() => { document.title = 'Teklifler · Siemens Alsancak'; }, []);
  const adim = db.ayarlar.yuvarlama;
  const tum = gorunurTeklifler(db, k);
  const F = {
    hepsi: ['Tümü', () => true],
    acik: ['Müşteride', (t) => ['gonderildi', 'goruldu'].includes(gercekDurum(t))],
    onay: ['Onay bekliyor', (t) => gercekDurum(t) === 'onay-bekliyor'],
    onaylandi: ['Onaylandı', (t) => satisMi(t)],
    acikhesap: ['Açık hesap', (t) => gercekDurum(t) === 'acik-hesap'],
    tamamlanmadi: ['Tamamlanmayan', (t) => gercekDurum(t) === 'tamamlanmadi'],
    red: ['Otomatik red', (t) => gercekDurum(t) === 'otomatik-red'],
    cakisma: ['Çakışmalı', (t) => !!(t.cakisma && t.cakisma.var)],
    taslak: ['Taslak', (t) => gercekDurum(t) === 'taslak'],
  };
  // "Açık hesap", "Tamamlanmayan" ve "Otomatik red" kutucukları yalnız kaydı varsa görünür
  const gorunenF = Object.entries(F).filter(([key, [, fn]]) => !['acikhesap', 'tamamlanmadi', 'red'].includes(key) || filtre === key || tum.some(fn));
  const qn = adNorm(q);
  const qt = telNorm(q);
  const liste = tum.filter(F[filtre][1]).filter((t) => !sube || t.sube === sube)
    .filter((t) => !q || (!musteriGizli(t, k) && (adNorm(t.musteri.ad).includes(qn) || (qt.length >= 3 && t.musteri.telNorm.includes(qt)))) || t.no.toLowerCase().includes(q.trim().toLowerCase()) || t.kalemler.some((x) => x.kod.includes(q.trim().toUpperCase())))
    .sort((a, b) => new Date(b.olusturma) - new Date(a.olusturma));
  return html`<div>
    <div class="sayfa-bas"><div><h1>Teklifler</h1><p>${tumunuGorur(k) ? 'Dört şubenin bütün teklifleri tek yerde' : `${k.sube} şubesinin teklifleri`}</p></div>
      <div class="eylemler"><a class="btn btn-ana" href="#/yeni"><${Ikon} ad="arti" />Yeni teklif</a></div></div>
    ${!tumunuGorur(k) ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>Yalnız kendi şubenizin tekliflerini görüyorsunuz</b><small>Diğer şubelerin tekliflerini görmek için yöneticinin yetki vermesi gerekir (Yönetim → Kullanıcılar).</small></div></div>` : !yoneticiMi(k) ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>Diğer şubelerin müşterileri gizli</b><small>Bütün şubelerin tekliflerini, ürünlerini ve fiyatlarını görüyorsunuz; başka şubenin müşterisinin adı ve telefonu yalnız o şubede ve yöneticide görünür.</small></div></div>` : null}
    <section class="kart">
      <div class="filtre-bar">
        <div class="arama-mini"><${Ikon} ad="ara" boyut=${16} /><input class="girdi" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Müşteri, telefon, teklif no ya da ürün kodu" /></div>
        ${tumunuGorur(k) ? html`<select class="girdi" value=${sube} onChange=${(e) => setSube(e.target.value)}><option value="">Bütün şubeler</option>${SUBELER.map((s) => html`<option value=${s}>${s}</option>`)}</select>` : null}
        <div class="cip-sira">${gorunenF.map(([key, [ad, fn]]) => html`<button class=${'chip' + (filtre === key ? ' aktif' : '')} onClick=${() => setFiltre(key)}>${ad} <em>${tum.filter(fn).length}</em></button>`)}</div>
      </div>
      ${liste.length ? html`<div class="tablo-kap"><table class="tablo"><thead><tr><th>Teklif</th><th>Müşteri</th><th>Şube · hazırlayan</th><th class="gizle-mobil">Ürünler</th><th class="sag">Tutar</th><th>Durum</th></tr></thead>
        <tbody>${liste.map((t) => { const ku = kullaniciBul(db, t.kullaniciId); return html`<tr class="tik" onClick=${() => git('#/teklif/' + t.id)}>
          <td><span class="t-no">${t.no}${t.cakisma && t.cakisma.var ? html`<span class=${'rozet ' + (t.cakisma.durum === 'acik' ? 'rozet-turuncu' : 'rozet-gri')} title="Çakışma"><${Ikon} ad="uyari" boyut=${12} /></span>` : null}</span><small>${once(t.olusturma)}</small></td>
          <td class="t-musteri"><${MusteriAdi} t=${t} k=${k} tel /></td>
          <td><${Sube} ad=${t.sube} /><small>${ku ? ku.ad : ''}</small></td>
          <td class="gizle-mobil">${t.kalemler.slice(0, 3).map((x) => html`<span class="kod-mini">${x.kod}</span>`)}${t.kalemler.length > 3 ? html`<span class="kod-mini">+${t.kalemler.length - 3}</span>` : null}</td>
          <td class="sag"><b>${tl(tutar(t, adim))}</b><small>${iskontoOzeti(t)}</small></td>
          <td><${Durum} t=${t} />${t.durum === 'onaylandi' && (t.odeme || odemeBekliyor(t)) ? html`<small class=${t.odeme ? (t.odeme === 'acik' && acikGunFarki(t) < 0 ? 'kirmizi' : '') : 'amber'}>${t.odeme === 'acik' ? `kalan ${tl(acikKalan(t, tutar(t, adim)))}${acikGunFarki(t) < 0 ? ' · gecikti' : ''}` : t.odeme ? odemeYazi(t) : 'ödeme girilmedi'}</small>` : null}</td></tr>`; })}</tbody>
        ${yoneticiMi(k) ? html`<tfoot><tr><td colspan="3"><b>${F[filtre][0]}</b> · ${liste.length} teklif${filtre === 'onaylandi' ? ' · teklifteki tutarlar' : ''}</td><td class="gizle-mobil"></td>
          <td class="sag"><b>${tl(liste.reduce((a, t) => a + tutar(t, adim), 0))}</b><small>toplam</small></td><td></td></tr></tfoot>` : null}</table></div>`
        : html`<${Bos} ikon="liste" baslik="Teklif yok" metin="Filtreye uyan teklif bulunamadı." />`}
    </section>
  </div>`;
}

// ---------- çakışmalar ----------
// Şeref, 8 Ara 2026: "çakışmalara basınca hangilerinin çakıştığını karşılaştırma olarak gösterelim; o tekliflerin kime ait olduğunu
// da bu ekranda hızlıca görmek istiyor". Çakışma: gerekçe yazılarak kaydedilen teklif (t.cakisma.ilgili = farklı fiyatlı önceki
// teklifler). Teklifler eskiden yeniye yan yana: şube, hazırlayan, durum, tutar; altta ürün ürün adet fiyatı ve fark.
const kisiAltYazi = (u) => `${u.unvan && u.unvan !== 'Mağaza' ? u.unvan + ' · ' : ''}${u.sube} şubesi`;
function CakismaKarti({ t, k, db, odak }) {
  const adim = db.ayarlar.yuvarlama;
  const yon = yoneticiMi(k);
  const [not, setNot] = useState('');
  const ilgili = (t.cakisma.ilgili || []).map((id) => db.teklifler.find((x) => x.id === id) || { id, yok: true });
  // görme yetkisi olmayan (başka şubenin, "bütün şubeleri görsün" kapalı) önceki teklif yalnız numarasıyla
  const gorulmeyen = ilgili.filter((x) => x.yok);
  const ts = [...ilgili.filter((x) => !x.yok).sort((a, b) => new Date(a.olusturma) - new Date(b.olusturma)), t];
  const tablo = karsilastirmaTablosu(ts, adim);
  const toplamlar = ts.map((x) => tutar(x, adim));
  const ikili = ts.length === 2;
  // fark: iki teklifte çakışan teklif − önceki teklif (adet fiyatı); daha çok teklifte en yüksek − en düşük
  const satirFark = (r) => {
    if (ikili) return r.hucre[0] != null && r.hucre[1] != null ? r.hucre[1] - r.hucre[0] : null;
    return r.hucre.filter((v) => v != null).length > 1 ? r.max - r.min : null;
  };
  const adetBul = (x, kod) => (x.kalemler.find((y) => y.kod === kod) || {}).adet || 0;
  // ortak ürünlerde çakışan teklifin önceki tekliften farkı: adet fiyatı farkı × çakışan teklifteki adet
  const ortak = ikili ? tablo.filter((r) => r.hucre[0] != null && r.hucre[1] != null) : [];
  const ortakFark = ortak.reduce((a, r) => a + (r.hucre[1] - r.hucre[0]) * (adetBul(t, r.kod) || 1), 0);
  const acik = t.cakisma.durum === 'acik';
  const ku = kullaniciBul(db, t.kullaniciId);
  const kapanis = [...(t.gecmis || [])].reverse().find((g) => /^Çakışma kapatıldı/.test(g.olay));
  // müşteri: kullanıcının görebildiği ilk teklifteki ad (yönetici hepsini görür; şube kendi müşterisini)
  const mGor = ts.find((x) => !musteriGizli(x, k));
  const urunAdi = (kod) => { const u = urunGorunum(kod); if (u) return u.ad; const x = ts.map((y) => y.kalemler.find((z) => z.kod === kod)).find(Boolean); return x ? x.ad : ''; };
  const kapat = () => {
    degistir((d) => {
      const x = d.teklifler.find((y) => y.id === t.id);
      if (!x || !x.cakisma) return;
      x.cakisma.durum = 'kapandi';
      x.cakisma.not = not.trim();
      x.gecmis.push({ t: new Date().toISOString(), olay: `Çakışma kapatıldı${not.trim() ? ': ' + not.trim() : ''}`, kim: k.ad });
    });
    toast(t.no + ' çakışması kapatıldı');
  };
  const once0 = ts[0];
  // yalnız bir teklifte olan ürün sayısı (toplam farkının bir kısmı ürün farkından gelir)
  const tekTaraf = ikili ? tablo.length - ortak.length : 0;
  const toplamFark = ikili ? Math.abs(toplamlar[1] - toplamlar[0]) : 0;
  const ozet = ikili && ortak.length
    ? html`<b>${t.sube}${ku ? ` (${ku.ad})` : ''}</b>, ${once0.sube} şubesinin ${once0.no} teklifinden ortak ${ortak.length} üründe ${Math.abs(ortakFark) < 1
      ? 'aynı fiyatı verdi.' : html`<b class=${ortakFark < 0 ? 'kirmizi' : 'amber'}>${tl(Math.abs(ortakFark))} ${ortakFark < 0 ? 'daha düşük' : 'daha yüksek'}</b> fiyat verdi.`}${toplamFark >= 1
      ? ` Teklif toplamları arasında ${tl(toplamFark)} fark var${tekTaraf ? `; ${tekTaraf} ürün yalnız bir teklifte` : ''}.` : ''}`
    : html`<b>${t.sube}${ku ? ` (${ku.ad})` : ''}</b>, bu müşteriye daha önce verilen ${ts.length - 1 + gorulmeyen.length} tekliften farklı fiyat verdi.`;
  return html`<section class=${'kart ck-kart' + (odak ? ' odak' : '')} id=${'ck-' + t.id}>
    <div class="kart-bas">
      <div class="ck-musteri"><span class=${'ikon-kutu ' + (acik ? 'turuncu' : 'gri')}><${Ikon} ad="uyari" boyut=${17} /></span>
        <div>${mGor ? html`<b>${mGor.musteri.ad}</b><small>${telGoster(mGor.musteri.tel)} · ${ts.length + gorulmeyen.length} teklif</small>`
          : html`<b class="gizli-musteri"><${Ikon} ad="kilit" boyut=${12} />Gizli müşteri</b><small>başka şubenin müşterisi</small>`}</div></div>
      <div class="ck-sag">${acik ? html`<span class="rozet rozet-turuncu">Açık çakışma</span>` : html`<span class="rozet rozet-gri">Kapatıldı</span>`}<small>${once(t.olusturma)}</small></div>
    </div>
    <p class="ck-ozet">${ozet}</p>
    <div class="ck-kolonlar" style=${`grid-template-columns:repeat(${ts.length + gorulmeyen.length}, minmax(0, 1fr))`}>
      ${gorulmeyen.map((x) => html`<div class="ck-kolon yetkisiz" key=${x.id}><div class="ck-etiket">Önceki teklif</div>
        <div class="ck-teklif-bas"><${Ikon} ad="kilit" boyut=${14} /><b>${x.id}</b></div>
        <small>Başka şubenin teklifi; görme yetkiniz yok. Yönetici bütün teklifleri görür.</small></div>`)}
      ${ts.map((x, i) => {
        const u = kullaniciBul(db, x.kullaniciId);
        const son = x === t;
        return html`<div class=${'ck-kolon' + (son ? ' cakisan' : '')} key=${x.id}>
          <div class="ck-etiket">${son ? 'Çakışan teklif · gerekçeyle kaydedildi' : 'Önceki teklif'}</div>
          <div class="ck-teklif-bas"><${Sube} ad=${x.sube} /><a class="t-no" href=${'#/teklif/' + x.id}>${x.no}</a><${Durum} t=${x} /></div>
          <div class="ck-kisi"><${Avatar} k=${u || { ad: '?', sube: x.sube }} boyut=${36} />
            <div><b>${u ? u.ad : 'Silinmiş kullanıcı'}</b><small>${u ? kisiAltYazi(u) : x.sube + ' şubesi'}</small>
              ${yon && u && telNorm(u.tel).length === 10 ? html`<a href=${'tel:0' + telNorm(u.tel)}><${Ikon} ad="telefon" boyut=${13} />${telGoster(u.tel)}</a>` : null}</div></div>
          <div class="ck-tutar-satir"><b>${tl(toplamlar[i])}</b><small>${iskontoOzeti(x)}</small></div>
          <small class="ck-tarih">${tarih(x.olusturma, { day: 'numeric', month: 'long' })} ${saat(x.olusturma)} · ${x.kalemler.reduce((a, y) => a + y.adet, 0)} ürün</small>
        </div>`;
      })}
    </div>
    ${ts.length > 1 ? html`<div class="ck-karsilastir karsilastirma"><div class="tablo-kap"><table class="tablo kompakt">
      <thead><tr><th>Ürün (adet fiyatı)</th>${ts.map((x) => html`<th class="sag">${x.no}<small>${x.sube}</small></th>`)}<th class="sag">${ikili ? 'Fark' : 'En yüksek − en düşük'}</th></tr></thead>
      <tbody>${tablo.map((r) => {
        const f = satirFark(r);
        return html`<tr key=${r.kod}><td><b class="kod">${r.kod}</b><small>${urunAdi(r.kod)}</small></td>
          ${r.hucre.map((v, i) => { const a = adetBul(ts[i], r.kod); return html`<td class=${'sag' + (r.farkli && v === r.min ? ' min' : '') + (r.farkli && v === r.max ? ' max' : '')}>${v == null ? html`<span class="soluk">yok</span>` : tl(v)}${a > 1 ? html`<small>${a} adet</small>` : null}</td>`; })}
          <td class=${'sag' + (f != null && Math.abs(f) >= 1 ? (f < 0 && ikili ? ' kirmizi' : ' amber') : '')}><b>${f == null ? '—' : Math.abs(f) < 1 ? 'aynı' : `${ikili ? (f < 0 ? '−' : '+') : ''}${tl(Math.abs(f))}`}</b></td></tr>`;
      })}
        <tr class="ck-toplam"><td><b>Teklif toplamı</b></td>${toplamlar.map((v) => html`<td class="sag"><b>${tl(v)}</b></td>`)}
          <td class="sag">${ikili && Math.abs(toplamlar[1] - toplamlar[0]) >= 1 ? html`<b class=${toplamlar[1] < toplamlar[0] ? 'kirmizi' : 'amber'}>${toplamlar[1] < toplamlar[0] ? '−' : '+'}${tl(Math.abs(toplamlar[1] - toplamlar[0]))}</b>` : '—'}</td></tr>
      </tbody></table></div></div>
    <p class="ck-ipucu">Adet fiyatları iskonto, kampanya ve ek indirim düşülmüş fiyattır. <b class="yesil">Yeşil</b> en düşük, <b class="turuncu-yazi">turuncu</b> en yüksek fiyat${ikili ? `; fark ${t.no} − ${once0.no}` : ''}.</p>` : null}
    <div class="ck-gerekce"><${Ikon} ad="mesaj" boyut=${16} /><div><b>Gerekçe · ${ku ? ku.ad : t.sube}</b><p>${t.cakisma.gerekce || '—'}</p>
      ${!acik ? html`<small>Kapatıldı${kapanis ? ` · ${kapanis.kim} · ${tarih(kapanis.t, { day: 'numeric', month: 'long' })}` : ''}${t.cakisma.not ? ` · Yönetici notu: ${t.cakisma.not}` : ''}</small>` : null}</div></div>
    ${acik && yon ? html`<div class="ck-eylem"><textarea placeholder="Not (isteğe bağlı): ör. Alsancak fiyatı geçerli, Menderes'e bilgi verildi" value=${not} onInput=${(e) => setNot(e.target.value)}></textarea>
      <button class="btn btn-koyu" onClick=${kapat}><${Ikon} ad="onay" boyut=${15} />Çakışmayı kapat</button></div>`
      : acik ? html`<p class="ck-not">Çakışmayı yönetici fiyatlara bakıp kapatır.</p>` : html`<div class="ck-bosluk"></div>`}
  </section>`;
}
function Cakismalar({ k, odak }) {
  const db = useDb();
  const tum = gorunurTeklifler(db, k).filter((t) => t.cakisma && t.cakisma.var).sort((a, b) => new Date(b.olusturma) - new Date(a.olusturma));
  const acikMi = (t) => t.cakisma.durum === 'acik';
  const odakT = odak ? tum.find((t) => t.id === odak) : null;
  const [filtre, setFiltre] = useState(() => (odakT ? (acikMi(odakT) ? 'acik' : 'kapandi') : tum.some(acikMi) || !tum.length ? 'acik' : 'hepsi'));
  useEffect(() => {
    document.title = 'Çakışmalar · Siemens Alsancak';
    if (odakT) setTimeout(() => { const el = document.getElementById('ck-' + odakT.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  }, []);
  const F = { acik: ['Açık', acikMi], kapandi: ['Kapatılan', (t) => !acikMi(t)], hepsi: ['Tümü', () => true] };
  const liste = tum.filter(F[filtre][1]);
  return html`<div>
    <div class="sayfa-bas"><div><a class="geri" href="#/ozet"><${Ikon} ad="sol" boyut=${16} />Özet</a><h1>Çakışmalar</h1>
      <p>Aynı müşteriye farklı şubelerden verilen farklı fiyatlar, teklif teklif yan yana</p></div></div>
    <div class="cip-sira ck-filtre">${Object.entries(F).map(([key, [ad, fn]]) => html`<button class=${'chip' + (filtre === key ? ' aktif' : '')} aria-pressed=${filtre === key} onClick=${() => setFiltre(key)}>${ad} <em>${tum.filter(fn).length}</em></button>`)}</div>
    ${liste.length ? liste.map((t) => html`<${CakismaKarti} key=${t.id} t=${t} k=${k} db=${db} odak=${!!odakT && odakT.id === t.id} />`)
      : html`<section class="kart" style="margin-bottom:18px"><${Bos} ikon="onay" baslik=${filtre === 'acik' ? 'Açık çakışma yok' : filtre === 'kapandi' ? 'Kapatılan çakışma yok' : 'Çakışma yok'}
        metin=${filtre === 'acik' && tum.length ? 'Bütün çakışmalar kapatıldı; "Kapatılan"dan eskilerine bakabilirsiniz.' : 'Aynı müşteriye farklı şubeden farklı fiyat verilip gerekçeyle kaydedilen teklif burada görünür.'} /></section>`}
    <div class="serit gri"><${Ikon} ad="bilgi" /><div><b>Çakışma nasıl oluşur</b>
      <small>Bir şube, son ${db.ayarlar.cakismaGun} günde başka şubenin teklif verdiği müşteriye (aynı telefon) farklı fiyat yazınca sistem "fiyatları eşitle" uyarısı verir. Satış danışmanı fiyatı eşitlemeyip gerekçe yazarsa teklif çakışma işaretiyle kaydedilir. Yönetici iki teklifi burada karşılaştırıp not yazarak çakışmayı kapatır.</small></div></div>
  </div>`;
}

// ---------- müşteriler ----------
function karsilastirmaTablosu(ts, adim) {
  const kodlar = [...new Set(ts.flatMap((t) => t.kalemler.map((x) => x.kod)))];
  return kodlar.map((kod) => {
    const hucre = ts.map((t) => { const x = t.kalemler.find((y) => y.kod === kod); return x ? efektifBirim(t, x, adim) : null; });
    const dolu = hucre.filter((v) => v != null);
    return { kod, hucre, min: Math.min(...dolu), max: Math.max(...dolu), farkli: dolu.length > 1 && Math.max(...dolu) - Math.min(...dolu) >= 1 };
  });
}
function Musteriler({ k }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const [acik, setAcik] = useState(null);
  useEffect(() => { document.title = 'Müşteriler · Siemens Alsancak'; }, []);
  const adim = db.ayarlar.yuvarlama;
  const tum = gorunurTeklifler(db, k).filter((t) => t.durum !== 'taslak');
  const gruplar = {};
  for (const t of tum) { const key = t.musteri.telNorm || adNorm(t.musteri.ad); (gruplar[key] = gruplar[key] || []).push(t); }
  const liste = Object.entries(gruplar).filter(([, ts]) => yoneticiMi(k) || ts.some((t) => t.sube === k.sube)).map(([key, ts]) => {
    ts.sort((a, b) => new Date(a.olusturma) - new Date(b.olusturma));
    const tablo = karsilastirmaTablosu(ts, adim);
    return { key, ad: ts[ts.length - 1].musteri.ad, tel: ts[0].musteri.tel, ts, tablo, subeler: [...new Set(ts.map((t) => t.sube))], farkli: tablo.some((r) => r.farkli && new Set(ts.filter((t, i) => r.hucre[i] != null).map((t) => t.sube)).size > 1) };
  }).filter((m) => !q || adNorm(m.ad).includes(adNorm(q)) || (telNorm(q).length >= 3 && m.key.includes(telNorm(q))))
    .sort((a, b) => (b.farkli - a.farkli) || (new Date(b.ts[b.ts.length - 1].olusturma) - new Date(a.ts[a.ts.length - 1].olusturma)));
  return html`<div>
    <div class="sayfa-bas"><div><h1>Müşteriler</h1><p>${yoneticiMi(k) ? 'Her müşterinin bütün teklifleri, şube şube fiyat karşılaştırmasıyla' : `${k.sube} şubesinin müşterileri; aynı müşteriye diğer şubelerin verdiği fiyatlarla karşılaştırma`}</p></div></div>
    <section class="kart">
      <div class="filtre-bar"><div class="arama-mini"><${Ikon} ad="ara" boyut=${16} /><input class="girdi" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Ad ya da telefon" /></div>
        <small class="soluk">${liste.length} müşteri · ${liste.filter((m) => m.farkli).length} müşteride şubeler arası fiyat farkı</small></div>
      ${liste.map((m) => html`<div class="musteri-satir">
        <button class="ms-bas" onClick=${() => setAcik(acik === m.key ? null : m.key)}>
          <span class="avatar" style="width:40px;height:40px;background:#E9EEEF;color:var(--ink-2);font-size:14px">${m.ad.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>
          <span><b>${m.ad} ${m.farkli ? html`<span class="rozet rozet-turuncu" style="margin-left:6px"><${Ikon} ad="uyari" boyut=${12} />fiyat farkı</span>` : null}</b><small>${telGoster(m.tel)} · ${m.ts.length} teklif</small></span>
          <span class="ms-subeler">${m.subeler.map((s) => html`<${Sube} ad=${s} />`)}</span>
          <span class="ms-sag"><b>${tl(tutar(m.ts[m.ts.length - 1], adim))}</b><small>son teklif ${once(m.ts[m.ts.length - 1].olusturma)}</small></span>
          <${Ikon} ad=${acik === m.key ? 'asagi' : 'sag'} boyut=${16} />
        </button>
        ${acik === m.key ? html`<div class="ms-govde"><div class="karsilastirma tablo-kap"><table class="tablo kompakt">
          <thead><tr><th>Ürün (adet fiyatı)</th>${m.ts.map((t) => html`<th class="sag"><a href=${'#/teklif/' + t.id} style="color:var(--ink)">${t.no}</a><small>${t.sube} · ${once(t.olusturma)}</small></th>`)}</tr></thead>
          <tbody>${m.tablo.map((r) => html`<tr><td><b class="kod">${r.kod}</b></td>${r.hucre.map((v) => html`<td class=${'sag' + (r.farkli && v === r.min ? ' min' : '') + (r.farkli && v === r.max ? ' max' : '')}>${v == null ? '—' : tl(v)}</td>`)}</tr>`)}
            <tr><td><b>Teklif toplamı</b></td>${m.ts.map((t) => html`<td class="sag"><b>${tl(tutar(t, adim))}</b><small><${Durum} t=${t} /></small></td>`)}</tr></tbody>
        </table></div>
        ${m.farkli ? html`<p class="ipucu" style="margin-top:10px"><b style="color:var(--green)">Yeşil</b> en düşük, <b style="color:var(--orange)">turuncu</b> en yüksek fiyat. Fiyatlar ek iskonto dahil adet fiyatıdır.</p>` : null}</div>` : null}
      </div>`)}
      ${!liste.length ? html`<${Bos} ikon="kisiler" baslik="Müşteri bulunamadı" />` : null}
    </section>
  </div>`;
}

// ---------- ürünler ----------
// ---------- yönetici fiyat girişi (v43; Şeref'e devir, 17 Ara 2026) ----------
// Ürün ayrıntısında fiyat türü (listeden, özel, sabit, kampanyalı, Siemens online), EX stok satırı ve set fiyatı; listede olmayan ürün
// de eklenir. Veritabanı işlevleri yalnız yöneticiye açıktır; her değişiklik kaydedilir (fiyat_islem), herkese 30 sn içinde geçer.
const tutarGirdi = (x) => (x > 0 ? new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(x) : '');
const FIYAT_TURU = {
  '': { ad: 'Listeden', acik: 'Teklif fiyatı aylık listedeki net toptandan iskontoyla kurulur.' },
  dinamik: { ad: 'Özel fiyat', acik: 'Teklif bu fiyattan kurulur, iskonto girilmez; ikili kampanyalara, kampanya eşiğine ve çeke girer.' },
  sabit: { ad: 'Sabit fiyat', acik: 'Nakit en dip fiyat: iskonto, ek iskonto ve kampanya yok; kartla ödemede taksit her zamanki oranlarla bu fiyattan.' },
  kampanya: { ad: 'Kampanyalı', acik: 'Kampanyalı fiyat: iskonto girilmez, başka kampanyaya ve eşiğe girmez; müşteriye “Kampanyalı fiyat” yazar.' },
  online: { ad: 'Siemens online', acik: `Siemens online taksitli fiyat (${ONLINE_TAKSIT}): iskonto girilmez, mağazanın taksit tablosuna girmez.` },
  ex: { ad: 'EX stok', acik: 'Stoktaki (teşhir, depo) ürün: teklife ayrı “EX” satırı olarak girer, fiyatı bu fiyattır; stok ve not yalnız içeride görünür.' },
  set: { ad: 'Set fiyatı', acik: 'Setin ürünleri teklifte bir aradayken toplamları bu fiyata iner; iskonto girilmez.' },
};
const turAdi = (l) => (l === 'set' ? 'Set fiyatı' : l ? ozelFiyatAd(l) : 'Liste fiyatı');
const KOD_DESEN = /^[A-Z0-9][A-Z0-9./-]{2,39}$/;
// ürünün katalogdaki liste fiyatı: sabit fiyatlı üründe u.perakende sabit fiyatın kendisidir, uyarılar katalog fiyatıyla karşılaştırır
const listeFiyati = (u) => (u.katalogPerakende > 0 ? u.katalogPerakende : u.ozel ? (u.ozel.perakende > 0 ? u.ozel.perakende : 0) : (u.perakende > 0 ? u.perakende : 0));
// girilen fiyatın uyarısı: perakendenin üstü, net toptanın altı (zarar) ya da perakendenin yarısının altı
function fiyatUyarisi(f, u, liste) {
  if (!(f > 0) || !u) return '';
  const per = liste === 'ex' ? 0 : listeFiyati(u);
  if (per > 0 && f > per) return `Perakendenin (${tl(per)}) üstünde.`;
  const net = liste !== 'ex' && liste !== 'set' && !u.toptanYok && u.maliyet > 0 && !(u.ozel && u.ozel.liste === 'ex') ? u.maliyet : 0;
  if (net > 0 && f < net) return `Net toptanın (${tlKurus(net)}) altında: bu fiyattan satış zarar.`;
  if (per > 0 && f < per * 0.5) return `Perakendenin yarısından düşük; tutarı kontrol edin.`;
  return '';
}
// tek satırlık fiyat formu: turler arasından seçilir (tek türse seçim gösterilmez). mevcut: veritabanındaki satır (u.ozel, u.setOzel)
function FiyatFormu({ u, kod, turler, mevcut, baslik, kaldirYazi, acYazi }) {
  const [acik, setAcik] = useState(!acYazi || !!mevcut);
  const ilk = mevcut ? mevcut.liste : turler[0];
  const [tur, setTur] = useState(ilk);
  const [fiyat, setFiyat] = useState(tutarGirdi(mevcut && mevcut.fiyat));
  const [adet, setAdet] = useState(mevcut && mevcut.adet != null ? String(mevcut.adet) : '');
  const [not, setNot] = useState((mevcut && mevcut.aciklama) || '');
  const [per, setPer] = useState(tutarGirdi(mevcut && mevcut.perakende));
  const [bekle, setBekle] = useState(false);
  const [silOnay, setSilOnay] = useState(false);
  const [hata, setHata] = useState('');
  // satır değişince (kaydedildi ya da başka yönetici değiştirdi) form yenilenir
  const imza = mevcut ? [mevcut.liste, mevcut.fiyat, mevcut.adet, mevcut.aciklama, mevcut.perakende, mevcut.guncelleme].join('|') : '';
  useEffect(() => {
    setTur(mevcut ? mevcut.liste : turler[0]); setFiyat(tutarGirdi(mevcut && mevcut.fiyat)); setAdet(mevcut && mevcut.adet != null ? String(mevcut.adet) : '');
    setNot((mevcut && mevcut.aciklama) || ''); setPer(tutarGirdi(mevcut && mevcut.perakende)); setSilOnay(false); setHata('');
  }, [imza]);
  const f = sayiOku(fiyat);
  const ayni = mevcut && mevcut.liste === tur;
  const notlu = tur === 'kampanya' || tur === 'online' || tur === 'ex';
  const uyari = tur ? fiyatUyarisi(f, u, tur) : '';
  const degisti = !mevcut ? !!tur && f > 0 : tur !== mevcut.liste || Math.abs((f || 0) - mevcut.fiyat) >= 0.005
    || (notlu && (adet.trim() !== (mevcut.adet != null ? String(mevcut.adet) : '') || not.trim() !== (mevcut.aciklama || '')))
    || (tur === 'ex' && Math.abs((sayiOku(per) || 0) - (mevcut.perakende || 0)) >= 0.005);
  const kaydet = async () => {
    setHata('');
    if (!(f > 0) || f >= 1e7) { setHata('Fiyatı yazın (KDV dahil, TL).'); return; }
    const a = adet.trim() === '' ? null : Number(adet.trim());
    if (notlu && a != null && !(Number.isInteger(a) && a >= 0)) { setHata('Adet tam sayı olmalı.'); return; }
    const pr = per.trim() === '' ? null : sayiOku(per);
    if (tur === 'ex' && pr != null && !(pr > 0)) { setHata('Liste fiyatını rakamla yazın ya da boş bırakın.'); return; }
    const p = { kod, liste: tur, fiyat: Math.round(f * 100) / 100 };
    if (!mevcut) { p.ad = u.ad || ''; p.kategori = u.kategori || ''; if (tur !== 'ex' && tur !== 'set' && listeFiyati(u) > 0) p.perakende = listeFiyati(u); }
    if (notlu) { p.adet = a; p.aciklama = not.trim(); }
    else if (!ayni) { p.adet = null; p.aciklama = ''; p.web = null; } // türü değişen satırda eski stok, not ve web fiyatı kalmasın
    if (tur === 'ex') p.perakende = pr;
    setBekle(true);
    const r = await ozelFiyatKaydet(p);
    setBekle(false);
    if (r.hata) setHata(r.hata); else toast(`${turAdi(tur)} kaydedildi · ${tlKurus(p.fiyat)}`);
  };
  const kaldir = async () => {
    setBekle(true);
    const r = await ozelFiyatSil(mevcut.kod);
    setBekle(false);
    if (r.hata) setHata(r.hata); else { toast(`${turAdi(mevcut.liste)} kaldırıldı`); if (acYazi) setAcik(false); }
  };
  // satırı yoksa yalnız düğme (ör. "EX stok ekle"); tıklanınca form açılır
  if (!acik && !mevcut) return html`<div class="fy-blok"><div class="fy-eylem"><button class="btn btn-mini" onClick=${() => setAcik(true)}><${Ikon} ad="arti" boyut=${13} />${acYazi}</button></div></div>`;
  return html`<div class="fy-blok">
    ${baslik ? html`<div class="fy-alt-bas"><b>${baslik}</b>${mevcut ? html`<small>${mevcut.elle ? `elle girildi${mevcut.degistiren ? ' · ' + mevcut.degistiren : ''}${mevcut.guncelleme ? ' · ' + tarih(mevcut.guncelleme) : ''}` : `${mevcut.ay ? tarih(mevcut.ay + '-01T12:00:00', { month: 'long' }) + ' ' : ''}listesinden`}</small>` : null}</div>` : null}
    ${turler.length > 1 ? html`<div class="cip-sira" role="group" aria-label="Fiyat türü">${turler.map((l) => html`<button type="button" class=${'chip mini' + (tur === l ? ' aktif' : '')} aria-pressed=${tur === l} onClick=${() => { setTur(l); setSilOnay(false); setHata(''); }}>${FIYAT_TURU[l].ad}</button>`)}</div>` : null}
    <small class="fy-acik">${FIYAT_TURU[tur].acik}</small>
    ${tur ? html`<div class="fy-alanlar">
      <label class="alan"><span>${tur === 'ex' ? 'EX fiyatı' : FIYAT_TURU[tur].ad} <em>KDV dahil</em></span><input inputmode="decimal" value=${fiyat} onInput=${(e) => setFiyat(e.target.value)} placeholder="ör. 12.500" /></label>
      ${notlu ? html`<label class="alan"><span>Stok <em>adet, isteğe bağlı</em></span><input inputmode="numeric" value=${adet} onInput=${(e) => setAdet(e.target.value)} /></label>` : null}
      ${tur === 'ex' ? html`<label class="alan"><span>Liste fiyatı <em>isteğe bağlı</em></span><input inputmode="decimal" value=${per} onInput=${(e) => setPer(e.target.value)} placeholder=${listeFiyati(u) > 0 ? tutarGirdi(listeFiyati(u)) : ''} /></label>` : null}
      ${notlu ? html`<label class="alan fy-not"><span>Not <em>yalnız içeride görünür</em></span><input value=${not} maxlength="200" onInput=${(e) => setNot(e.target.value)} placeholder=${tur === 'ex' ? 'ör. teşhir · Göztepe depo' : ''} /></label>` : null}
    </div>` : null}
    ${uyari ? html`<div class="uyari-satir amber"><${Ikon} ad="uyari" boyut=${14} /><span>${uyari}</span></div>` : null}
    ${hata ? html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${14} /><span>${hata}</span></div>` : null}
    <div class="fy-eylem">
      ${tur ? html`<button class="btn btn-ana btn-mini" disabled=${bekle || !degisti} onClick=${kaydet}>${bekle ? 'Kaydediliyor…' : mevcut ? 'Kaydet' : 'Fiyatı ekle'}</button>` : null}
      ${mevcut && (!tur || turler.length === 1) ? (silOnay
        ? html`<span class="fy-onay">${turAdi(mevcut.liste)} kaldırılsın mı?</span><button class="btn btn-mini btn-tehlike" disabled=${bekle} onClick=${kaldir}>Evet, kaldır</button><button class="btn btn-mini" onClick=${() => setSilOnay(false)}>Vazgeç</button>`
        : html`<button class="btn btn-mini" disabled=${bekle} onClick=${() => setSilOnay(true)}><${Ikon} ad="cop" boyut=${13} />${kaldirYazi || turAdi(mevcut.liste) + 'ı kaldır'}</button>`) : null}
    </div>
  </div>`;
}
// fiyat değişiklik kaydı (yalnız yönetici okur)
function FiyatGecmisi({ kodlar, surum }) {
  const [liste, setListe] = useState(null);
  const anahtar = kodlar.join(',');
  useEffect(() => { let iptal = false; fiyatIslemleri(kodlar).then((x) => { if (!iptal) setListe(x); }); return () => { iptal = true; }; }, [anahtar, surum]);
  if (!liste || !liste.length) return null;
  const yaz = (x) => {
    const e = x.eski || {}; const y = x.yeni || {};
    if (x.islem === 'ekle') return `${turAdi(y.liste)} ${tlKurus(Number(y.fiyat))} girildi`;
    if (x.islem === 'sil') return `${turAdi(e.liste)} ${tlKurus(Number(e.fiyat))} kaldırıldı`;
    if (x.islem === 'degistir') return e.liste === y.liste ? `${turAdi(y.liste)} ${tlKurus(Number(e.fiyat))} → ${tlKurus(Number(y.fiyat))}`
      : `${turAdi(e.liste)} ${tlKurus(Number(e.fiyat))} → ${turAdi(y.liste)} ${tlKurus(Number(y.fiyat))}`;
    if (x.islem === 'liste') return 'Aylık liste yüklendi';
    if (x.islem === 'geri') return 'Önceki liste geri alındı';
    return x.islem;
  };
  return html`<div class="fy-blok"><div class="fy-alt-bas"><b>Son değişiklikler</b></div>
    <ul class="fy-gecmis">${liste.slice(0, 8).map((x) => html`<li><span class="soluk">${tarih(x.zaman)} ${saat(x.zaman)}</span><span>${yaz(x)}</span><span class="soluk">${x.kullanici}</span></li>`)}</ul></div>`;
}
function FiyatYonet({ u }) {
  const db = useDb();
  const exUrun = /-EX$/.test(u.kod);
  const set = u.kategori === 'Set';
  const asilKod = exUrun ? (u.asilKod || u.kod.slice(0, -3)) : u.kod;
  const exSatir = !exUrun && !set ? urunBul(u.kod + '-EX') : null;
  return html`<section class="fy" aria-label="Fiyatı yönet">
    <div class="fy-bas"><${Ikon} ad="anahtar" boyut=${15} /><b>Fiyatı yönet</b><small>Yalnız yönetici · değişiklik kaydedilir, bütün kullanıcılara 30 saniye içinde geçer</small></div>
    ${set ? html`<${FiyatFormu} u=${u} kod=${u.kod} turler=${['set']} baslik="Set fiyatı" mevcut=${u.setOzel} kaldirYazi="Set fiyatını kaldır" />`
      : exUrun ? html`<${FiyatFormu} u=${u} kod=${asilKod} turler=${['ex']} baslik="EX stok" mevcut=${u.ozel} kaldirYazi="EX satırını kaldır" />`
      : html`<${FiyatFormu} u=${u} kod=${u.kod} turler=${['', 'dinamik', 'sabit', 'kampanya', 'online']} baslik="Teklif fiyatı" mevcut=${u.ozel && u.ozel.liste !== 'ex' ? u.ozel : null} kaldirYazi=${u.kaynak === 'ozel' ? 'Ürünü listeden kaldır' : 'Özel fiyatı kaldır, listeden gelsin'} />
        <${FiyatFormu} key=${'ex-' + u.kod} u=${u} kod=${u.kod} turler=${['ex']} baslik="EX stok" acYazi="EX stok ekle" mevcut=${exSatir && exSatir.ozel ? exSatir.ozel : null} kaldirYazi="EX satırını kaldır" />`}
    <${FiyatGecmisi} kodlar=${[asilKod, asilKod + '-EX']} surum=${db.fiyatSurum || ''} />
  </section>`;
}
// listede olmayan ürüne fiyat (ör. Rota klima, yeni model): kod, ad, ürün grubu, fiyat türü
function UrunEkle({ kapat, ac }) {
  const db = useDb();
  const [kod, setKod] = useState('');
  const [ad, setAd] = useState('');
  const [kat, setKat] = useState('');
  const [tur, setTur] = useState('sabit');
  const [fiyat, setFiyat] = useState('');
  const [per, setPer] = useState('');
  const [adet, setAdet] = useState('');
  const [not, setNot] = useState('');
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  const k = kod.trim().toUpperCase(); // ürün kodu ASCII: Türkçe büyük harf (i → İ) kullanılmaz
  const var_ = k ? urunBul(k) : null;
  const aktif = var_ && var_.perakende > 0 && !var_.pasif;
  const gruplar = kategoriler(db.katalog.urunler).filter((c) => c !== 'Set');
  const f = sayiOku(fiyat);
  const kaydet = async () => {
    setHata('');
    if (!KOD_DESEN.test(k) || k.startsWith('SET-') || k.endsWith('-EX')) { setHata('Ürün kodunu yazın (harf, rakam; ör. KG56NXIBF).'); return; }
    if (!var_ && !ad.trim()) { setHata('Ürünün adını yazın.'); return; }
    if (!var_ && !kat) { setHata('Ürün grubunu seçin.'); return; }
    if (!(f > 0) || f >= 1e7) { setHata('Fiyatı yazın (KDV dahil, TL).'); return; }
    const pr = tur === 'sabit' || per.trim() === '' ? null : sayiOku(per); // sabit fiyat liste fiyatının kendisidir
    if (pr != null && !(pr > 0)) { setHata('Liste fiyatını rakamla yazın ya da boş bırakın.'); return; }
    const a = adet.trim() === '' ? null : Number(adet.trim());
    if (tur === 'ex' && a != null && !(Number.isInteger(a) && a >= 0)) { setHata('Adet tam sayı olmalı.'); return; }
    const p = { kod: k, liste: tur, fiyat: Math.round(f * 100) / 100, ad: var_ ? var_.ad : ad.trim(), kategori: var_ ? var_.kategori : kat, perakende: pr };
    if (tur === 'ex') { p.adet = a; p.aciklama = not.trim(); }
    setBekle(true);
    const r = await ozelFiyatKaydet(p);
    setBekle(false);
    if (r.hata) { setHata(r.hata); return; }
    toast(`${k} eklendi · ${turAdi(tur)} ${tlKurus(p.fiyat)}`);
    kapat();
    ac(tur === 'ex' ? k + '-EX' : k);
  };
  return html`<${Modal} baslik="Listede olmayan ürün" alt="Aylık listede olmayan ya da fiyatı olmayan bir ürüne fiyat verin" kapat=${kapat}
    alttaki=${html`<button class="btn" onClick=${kapat}>Vazgeç</button><button class="btn btn-ana" disabled=${bekle || !!aktif} onClick=${kaydet}>${bekle ? 'Kaydediliyor…' : 'Ürünü ekle'}</button>`}>
    <div class="fy-form">
      <label class="alan"><span>Ürün kodu</span><input value=${kod} onInput=${(e) => setKod(e.target.value)} placeholder="ör. KG56NXIBF" autocapitalize="characters" spellcheck="false" /></label>
      ${aktif ? html`<div class="uyari-satir yesil"><${Ikon} ad="bilgi" boyut=${14} /><span>${k} listede var: ${var_.ad}. Fiyatını ürünün ayrıntısından değiştirin.</span><button class="btn btn-mini" onClick=${() => { kapat(); ac(k); }}>Ürünü aç</button></div>`
        : var_ ? html`<div class="uyari-satir amber"><${Ikon} ad="bilgi" boyut=${14} /><span>${var_.ad} (${var_.kategori}): katalogda var, bu ay fiyatı yok. Verdiğiniz fiyatla listeye girer.</span></div>`
        : html`<label class="alan"><span>Ürün adı</span><input value=${ad} maxlength="120" onInput=${(e) => setAd(e.target.value)} placeholder="ör. Rota klima 12000 BTU" /></label>
          <label class="alan"><span>Ürün grubu</span><select value=${kat} onChange=${(e) => setKat(e.target.value)}><option value="">Seçin</option>${gruplar.map((c) => html`<option value=${c}>${c}</option>`)}</select></label>`}
      ${!aktif ? html`<div class="alan"><span>Fiyat türü</span><div class="cip-sira">${['sabit', 'dinamik', 'ex'].map((l) => html`<button type="button" class=${'chip mini' + (tur === l ? ' aktif' : '')} aria-pressed=${tur === l} onClick=${() => setTur(l)}>${FIYAT_TURU[l].ad}</button>`)}</div><small>${FIYAT_TURU[tur].acik}</small></div>
        <label class="alan"><span>${tur === 'ex' ? 'EX fiyatı' : FIYAT_TURU[tur].ad} <em>KDV dahil</em></span><input inputmode="decimal" value=${fiyat} onInput=${(e) => setFiyat(e.target.value)} placeholder="ör. 12.500" /></label>
        ${tur !== 'sabit' ? html`<label class="alan"><span>Liste fiyatı <em>isteğe bağlı; teklifte iskontodan önceki fiyat</em></span><input inputmode="decimal" value=${per} onInput=${(e) => setPer(e.target.value)} /></label>` : null}
        ${tur === 'ex' ? html`<label class="alan"><span>Stok <em>adet, isteğe bağlı</em></span><input inputmode="numeric" value=${adet} onInput=${(e) => setAdet(e.target.value)} /></label>
          <label class="alan"><span>Not <em>yalnız içeride görünür</em></span><input value=${not} maxlength="200" onInput=${(e) => setNot(e.target.value)} placeholder="ör. teşhir · Göztepe depo" /></label>` : null}` : null}
      ${hata ? html`<div class="uyari-satir kirmizi"><${Ikon} ad="uyari" boyut=${14} /><span>${hata}</span></div>` : null}
    </div>
  <//>`;
}
function UrunDetay({ u: u0, k, toptanGor, tabanGor, kapat }) {
  // yönetici fiyatı değiştirince katalog yeniden kurulur: ürün her çizimde güncel haliyle bulunur
  const db = useDb();
  const u = db.katalog.urunler.find((x) => x.kod === u0.kod) || u0;
  // satırı kaldırılan EX ya da listede olmayan ürün katalogdan çıkar: ayrıntı kapanır
  const kayboldu = u === u0 && !db.katalog.urunler.includes(u0);
  useEffect(() => { if (kayboldu) kapat(); }, [kayboldu]);
  const parcalar = (u.parcalar || []).map(urunBul).filter(Boolean);
  return html`<${Modal} baslik=${u.kod} alt=${u.ad} kapat=${kapat} genislik="genis">
    <div class="ud">
      <div class="ud-gorsel">${u.gorsel ? html`<img src=${u.gorsel} alt=${u.ad} />` : html`<${UrunGorsel} u=${u} boyut=${200} />`}</div>
      <div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="seri">${u.kategori}</span>${u.seri ? html`<span class="seri">${u.seri}</span>` : null}<${OzelRozet} u=${u} stok />${u.stokNot ? html`<span class="rozet rozet-amber">${u.stokNot}</span>` : null}</div>
        <div style="display:flex;gap:22px;margin-top:14px;flex-wrap:wrap">
          <div><small class="soluk">${u.kategori === 'Set' ? 'Liste fiyatı toplamı' : 'Perakende'}</small><div style="font-size:22px;font-weight:800">${tl(u.perakende)}</div></div>
          ${tabanGor && u.ozel ? html`<div><small class="soluk">${ozelFiyatAd(u.ozel.liste)}</small><div style="font-size:22px;font-weight:700;color:var(--teal-700)">${tlKurus(u.ozel.fiyat)}</div>
              <small class="soluk">${toptanGor && u.toptan > 0 && Math.abs(u.toptan - u.ozel.fiyat) >= 1 ? `Dinamik listede toptan ${tl(u.toptan)} · ` : ''}Teklif fiyatı bu fiyattan kurulur, iskonto girilmez; ${kampanyaDisi(u.ozel.liste) ? 'başka kampanyaya girmez' : u.kategori === 'Kahve Makinesi' ? 'kahve makinesi kampanyasına girmez' : 'ikili kampanyalara girer'}</small></div>
            ${u.ozel.web ? html`<div><small class="soluk">Web'de en ucuz</small><div style="font-size:22px;font-weight:700">${tlKurus(u.ozel.web)}</div><small class="soluk">Kampanya listesindeki web fiyatı</small></div>` : null}`
          : tabanGor ? (() => { const tp = urunMaliyet(u); return html`<div><small class="soluk">Net toptan</small><div style="font-size:22px;font-weight:700;color:var(${tp.toptanTahmini ? '--amber' : '--teal-700'})">${tp.toptanTahmini ? '~' : ''}${tl(tp.maliyet)}</div>${tp.toptanTahmini ? html`<small class="toptan-yok">${tp.toptanNeden || 'Toptan fiyatı yok'} · perakende × ${yuzde(toptanOrani())}</small>` : html`<small class="soluk">${toptanGor && tp.toptan ? `Toptan ${tl(tp.toptan)} − montaj fiyat farkı + lojistik` : 'Teklif fiyatı bundan iskontoyla kurulur'}</small>`}</div>`; })() : null}
          ${u.setFiyat ? html`<div><small class="soluk">Set fiyatı</small><div style="font-size:22px;font-weight:800;color:var(--teal-700)">${tl(u.setFiyat)}</div><small class="soluk">İskonto girilmez</small></div>` : null}
          ${u.setAvantaj ? html`<div><small class="soluk">Set avantajı</small><div style="font-size:22px;font-weight:700;color:var(--green)">${tl(u.setAvantaj)}</div></div>` : null}
        </div>
        ${parcalar.length ? html`<p class="ipucu" style="margin-top:12px">${u.setFiyat ? 'Teklife eklenince setin ürünleri ayrı satır olarak girer; ürünler bir aradayken (tek tek eklenseler de) toplamları set fiyatına iner. Bu ürünlerde iskonto yoktur, ek iskonto ve elle yazılan toplam da yansımaz.' : 'Teklife eklenince setin ürünleri ayrı satır olarak girer; fiyat net toptandan, kampanya kendiliğinden uygulanır.'}</p><h4>Set içeriği</h4><div style="display:grid;gap:8px">${parcalar.map((p) => html`<div class="urun-hucre"><${UrunGorsel} u=${p} boyut=${44} /><div><span class="kod">${p.kod}</span><small>${p.ad}</small></div></div>`)}</div>` : null}
        ${(u.ozellik || []).length && !parcalar.length ? html`<h4>Teknik özellikler</h4><div class="ozellik-tablo">${u.ozellik.map(([a, b]) => html`<span>${a}</span><b>${b}</b>`)}</div>` : null}
        ${(u.oneCikan || []).length ? html`<h4>Öne çıkanlar</h4><ul class="one-cikan">${u.oneCikan.map((o) => html`<li><${Ikon} ad="onay" boyut=${15} /><span><b>${o.baslik}</b><small>${o.detay}</small></span></li>`)}</ul>` : null}
        ${k && yoneticiMi(k) ? html`<${FiyatYonet} u=${u} />` : null}
        ${u.kategori !== 'Set' && u.gorsel ? html`<p style="margin-top:16px"><a class="btn btn-mini" href=${'https://www.siemens-home.bsh-group.com/tr/tr/product/' + (u.asilKod || u.kod)} target="_blank" rel="noopener"><${Ikon} ad="dis" boyut=${13} />Siemens sayfası</a></p>` : null}
      </div>
    </div>
  <//>`;
}
// fiyat listesi: ürün grubu kutucuğu (ikon + ad + ürün sayısı)
function KatKutu({ ikon, ad, sayi, aktif, tikla, ton }) {
  return html`<button type="button" class=${'kat-kutu' + (aktif ? ' aktif' : '') + (ton ? ' ' + ton : '')} aria-pressed=${aktif} onClick=${tikla} title=${ad}>
    <${Ikon} ad=${ikon} boyut=${28} kalinlik=${1.6} /><b>${ad}</b><small>${sayi} ürün</small></button>`;
}
function Urunler({ k, yukleAc }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const [kat, setKat] = useState(null);
  const [detay, setDetay] = useState(null);
  const [ekle, setEkle] = useState(false);
  const yon = yoneticiMi(k);
  // aylık dinamik listeyi yönetici yükler (v44, yukle.js); veritabanı işlevi de yalnız yöneticiye açık
  const yukleyebilir = yon;
  const [yukle, setYukle] = useState(!!yukleAc && yukleyebilir);
  useEffect(() => { document.title = 'Fiyat listesi · Siemens Alsancak'; }, []);
  useEffect(() => { if (yukleAc && yukleyebilir) setYukle(true); }, [yukleAc]);
  const toptanGor = yoneticiMi(k) || k.yetki.toptanGor;
  const tabanGor = toptanGor || !!db.katalog.tabanVar; // net toptan bütün kullanıcılara; toptan, marj yalnız yetkiliye
  const urunler = db.katalog.urunler.filter((u) => u.perakende && !u.pasif);
  const katlar = kategoriler(urunler);
  const toptansiz = urunler.filter((u) => u.kategori !== 'Set' && toptanAl(u).toptanTahmini);
  // özel fiyat listeleri: dinamik listedeki özel fiyatlar, kampanyalı ve Siemens online taksitli ürünler (kahve, süpürge) ve EX stok;
  // süzgeç adı "ozel:<liste>"
  const ozelSay = Object.fromEntries(['sabit', 'dinamik', 'kampanya', 'online', 'ex'].map((l) => [l, urunler.filter((u) => u.ozel && u.ozel.liste === l).length]));
  const ozelAy = ((urunler.find((u) => u.ozel && u.ozel.ay) || {}).ozel || {}).ay;
  const ozelKat = kat && kat.startsWith('ozel:') ? kat.slice(5) : null;
  const sanalKat = kat === 'toptansiz' || !!ozelKat; // ürün grubu olmayan süzgeç
  // aramada en uygun önce; aramasız listede ürün grubu sırası (Buzdolabı, Dondurucu, …), grup içinde koda göre
  const tumListe = q ? urunAra(urunler, q, sanalKat ? null : kat, 999)
    : urunler.filter((u) => !kat || sanalKat || u.kategori === kat).sort((a, b) => kategoriSira(a.kategori) - kategoriSira(b.kategori) || a.kod.localeCompare(b.kod));
  const liste = kat === 'toptansiz' ? tumListe.filter((u) => u.kategori !== 'Set' && toptanAl(u).toptanTahmini)
    : ozelKat ? tumListe.filter((u) => u.ozel && u.ozel.liste === ozelKat) : tumListe;
  const katAdi = kat === 'toptansiz' ? 'Toptanı yok' : ozelKat === 'sabit' ? 'Sabit fiyat' : ozelKat === 'dinamik' ? 'Özel fiyat' : ozelKat === 'kampanya' ? 'Kampanyalı' : ozelKat === 'online' ? 'Siemens online' : ozelKat === 'ex' ? 'EX stok' : kat ? kategoriKisa(kat) : '';
  const s = db.katalog.surum;
  const din = db.katalog.dinamik || {};
  return html`<div>
    <div class="sayfa-bas"><div><h1>Fiyat listesi</h1><p>Teklif fiyatları net toptandan (toptan − montaj fiyat farkı + lojistik) iskontoyla kurulur; perakende müşteriye liste fiyatı olarak görünür</p></div>
      <div class="eylemler">${yon ? html`<button class="btn" onClick=${() => setEkle(true)}><${Ikon} ad="arti" boyut=${16} />Listede olmayan ürün</button>` : null}<button class="btn" onClick=${() => sablonIndir(db.katalog.urunler)}><${Ikon} ad="indir" boyut=${16} />Listeyi indir (CSV)</button>
        ${yukleyebilir ? html`<button class="btn btn-ana" onClick=${() => setYukle(true)}><${Ikon} ad="yukle" boyut=${16} />Fiyat listesi yükle</button>` : null}</div></div>
    <section class="kart liste-kart">
      <span class="ikon-kutu"><${Ikon} ad="tablo" boyut=${22} /></span>
      <div><b>${s.ad}</b><small>${urunler.length} ürün · ${s.yukleyen} yükledi · ${tarih(s.tarih)} ${saat(s.tarih)}${s.kaynak ? ' · ' + s.kaynak : ''}</small>
        ${din.url ? html`<small style="display:block;margin-top:4px;color:var(--teal-700)"><${Ikon} ad="link" boyut=${12} /> Bağlı tablo (dinamik liste) · son güncelleme ${din.son ? once(din.son) : '—'}</small>` : null}</div>
            ${(db.katalog.gecmis || []).length ? html`<small class="soluk">${db.katalog.gecmis.length} önceki liste arşivde</small>` : null}
    </section>
    ${toptanGor ? html`<div class="not-serit"><${Ikon} ad="bilgi" boyut=${15} />${db.katalog.toptanOrnek ? `${db.katalog.surum.ad}: ${urunler.length} ürün, perakende fiyatlar listeden, görseller Siemens'ten. Gerçek toptan henüz yüklenmedi; toptanlar perakende × oranla tahmini.` : `${db.katalog.surum.ad}: ${urunler.length} ürün. Toptan fiyatlar dinamik listeden: yalnız yönetici ve toptan yetkisi olanlar görür, sitenin dosyalarında yer almaz. Yeni ayın listesini yönetici "Fiyat listesi yükle" ile yükler.`}</div>` : null}
    ${toptanGor && toptansiz.length ? html`<div class="serit amber"><${Ikon} ad="uyari" /><div><b>${toptansiz.length} üründe toptan fiyatı yok</b><small>Dinamik listede "satışa kapalı" ya da "phase-out" yazan ürünler. Bu ürünlerde toptan, perakende × ${yuzde(toptanOrani())} alınır; teklifte ve raporda "toptan yok" uyarısı çıkar. Oranı Yönetim'den değiştirebilirsiniz.</small>
      <div class="eylem"><button class="btn btn-mini" onClick=${() => setKat(kat === 'toptansiz' ? null : 'toptansiz')}>${kat === 'toptansiz' ? 'Bütün ürünleri göster' : 'Bu ürünleri göster'}</button></div></div></div>` : null}
    ${ozelSay.sabit ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>${ozelSay.sabit} sabit fiyatlı ürün</b>
      <small>Nakit en dip, değiştirilemez fiyat (ör. Rota klimalar). Teklifte iskonto girilmez, ek iskonto ve elle toplam yansımaz, kampanyaya girmez ve kampanya eşiğine sayılmaz; kartla ödemede taksit her zamanki oranlarla bu fiyattan hesaplanır.</small>
      <div class="eylem"><button class="btn btn-mini" onClick=${() => setKat(kat === 'ozel:sabit' ? null : 'ozel:sabit')}>${kat === 'ozel:sabit' ? 'Bütün ürünler' : 'Sabit fiyatlıları göster'}</button></div></div></div>` : null}
    ${ozelSay.dinamik || ozelSay.kampanya || ozelSay.online || ozelSay.ex ? html`<div class="serit ozel"><${Ikon} ad="etiket" /><div><b>${ozelAy ? tarih(ozelAy + '-01T12:00:00', { month: 'long' }) + ' ' : ''}özel fiyat listeleri: ${[ozelSay.dinamik ? `${ozelSay.dinamik} özel fiyatlı ürün (mağaza fiyatı)` : '', ozelSay.kampanya ? `${ozelSay.kampanya} kampanyalı ürün (kahve, süpürge)` : '', ozelSay.online ? `${ozelSay.online} Siemens online taksitli ürün` : '', ozelSay.ex ? `${ozelSay.ex} EX stok ürünü` : ''].filter(Boolean).join(', ')}</b>
      <small>Bu ürünlerde teklif fiyatı listedeki fiyattan kurulur, iskonto girilmez (özel fiyat, kampanyalı fiyat, Siemens online fiyatı, EX fiyatı). Özel fiyatlı ürünler ikili kampanyalara girer, kahve makinesi kampanyasına girmez; kampanyalı, Siemens online ve EX ürünler başka kampanyaya girmez, kampanya eşiğine sayılmaz. Siemens online taksitli ürünün taksiti mağazanın banka oranlarıyla hesaplanmaz (${ONLINE_TAKSIT}): müşteri sayfasında ayrı yazar. EX ürünleri "-EX" koduyla ayrı satırdır; stok ve teşhir notu yalnız burada ve teklif ekranında görünür, müşteriye gitmez.</small>
      <div class="eylem">${ozelSay.dinamik ? html`<button class="btn btn-mini" onClick=${() => setKat(kat === 'ozel:dinamik' ? null : 'ozel:dinamik')}>${kat === 'ozel:dinamik' ? 'Bütün ürünler' : 'Özel fiyatlıları göster'}</button>` : null}
        ${ozelSay.kampanya ? html`<button class="btn btn-mini" onClick=${() => setKat(kat === 'ozel:kampanya' ? null : 'ozel:kampanya')}>${kat === 'ozel:kampanya' ? 'Bütün ürünler' : 'Kampanyalıları göster'}</button>` : null}
        ${ozelSay.online ? html`<button class="btn btn-mini" onClick=${() => setKat(kat === 'ozel:online' ? null : 'ozel:online')}>${kat === 'ozel:online' ? 'Bütün ürünler' : 'Siemens online olanları göster'}</button>` : null}
        ${ozelSay.ex ? html`<button class="btn btn-mini" onClick=${() => setKat(kat === 'ozel:ex' ? null : 'ozel:ex')}>${kat === 'ozel:ex' ? 'Bütün ürünler' : 'EX stoğu göster'}</button>` : null}</div></div></div>` : null}
    <section class="kart">
      <div class="filtre-bar">
        <div class="arama-mini"><${Ikon} ad="ara" boyut=${16} /><input class="girdi" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Kod ya da ürün adı" /></div>
        ${kat ? html`<button class="btn btn-mini" onClick=${() => setKat(null)}><${Ikon} ad="kapat" boyut=${13} />${katAdi} · süzgeci kaldır</button>` : null}
        <small class="soluk" style="margin-left:auto">${liste.length} ürün</small>
      </div>
      <div class="kat-izgara" role="group" aria-label="Ürün grupları">
        <${KatKutu} ikon="k-tumu" ad="Tümü" sayi=${urunler.length} aktif=${!kat} tikla=${() => setKat(null)} />
        ${ozelSay.sabit ? html`<${KatKutu} ikon="kilit" ad="Sabit fiyat" sayi=${ozelSay.sabit} ton="sabit" aktif=${kat === 'ozel:sabit'} tikla=${() => setKat(kat === 'ozel:sabit' ? null : 'ozel:sabit')} />` : null}
        ${ozelSay.dinamik ? html`<${KatKutu} ikon="etiket" ad="Özel fiyat" sayi=${ozelSay.dinamik} ton="dinamik" aktif=${kat === 'ozel:dinamik'} tikla=${() => setKat(kat === 'ozel:dinamik' ? null : 'ozel:dinamik')} />` : null}
        ${ozelSay.kampanya ? html`<${KatKutu} ikon="etiket" ad="Kampanyalı" sayi=${ozelSay.kampanya} ton="ozel" aktif=${kat === 'ozel:kampanya'} tikla=${() => setKat(kat === 'ozel:kampanya' ? null : 'ozel:kampanya')} />` : null}
        ${ozelSay.online ? html`<${KatKutu} ikon="kart" ad="Siemens online" sayi=${ozelSay.online} ton="online" aktif=${kat === 'ozel:online'} tikla=${() => setKat(kat === 'ozel:online' ? null : 'ozel:online')} />` : null}
        ${ozelSay.ex ? html`<${KatKutu} ikon="kutu" ad="EX stok" sayi=${ozelSay.ex} ton="ex" aktif=${kat === 'ozel:ex'} tikla=${() => setKat(kat === 'ozel:ex' ? null : 'ozel:ex')} />` : null}
        ${katlar.map((c) => html`<${KatKutu} key=${c} ikon=${kategoriIkon(c)} ad=${kategoriKisa(c)} sayi=${urunler.filter((u) => u.kategori === c).length} aktif=${kat === c} tikla=${() => setKat(kat === c ? null : c)} />`)}
        ${toptanGor && toptansiz.length ? html`<${KatKutu} ikon="uyari" ad="Toptanı yok" sayi=${toptansiz.length} ton="amber" aktif=${kat === 'toptansiz'} tikla=${() => setKat(kat === 'toptansiz' ? null : 'toptansiz')} />` : null}
      </div>
      <div class="tablo-kap"><table class="tablo"><thead><tr><th>Ürün</th><th class="gizle-mobil">Kategori</th>${tabanGor ? html`<th class="sag">Net toptan</th>` : null}<th class="sag">Perakende</th>${toptanGor ? html`<th class="sag gizle-mobil">Marj</th>` : null}</tr></thead>
        <tbody>${liste.map((u) => { const tp = urunMaliyet(u);
          // özel fiyatlı üründe marj: listedeki fiyatın dinamik listedeki toptana göre payı (EX'te ve toptanı kalkmış üründe yok)
          const marj = u.ozel ? (toptanGor && u.ozel.liste !== 'ex' && u.toptan > 0 ? (u.ozel.fiyat - u.toptan) / u.ozel.fiyat : null) : tp.maliyet ? (u.perakende - tp.maliyet) / u.perakende : null;
          return html`<tr class="tik" onClick=${() => setDetay(u)}>
          <td><div class="urun-hucre"><${UrunGorsel} u=${u} boyut=${48} /><div><span class="kod">${u.kod}${u.ozel ? html`<span class="kod-rozet"><${OzelRozet} u=${u} stok /></span>` : null}${u.setFiyat ? html`<span class="kod-rozet"><span class="rozet rozet-teal">Set fiyatı ${tl(u.setFiyat)}</span></span>` : null}</span><small>${u.ad}</small></div></div></td>
          <td class="gizle-mobil"><span class="seri">${kategoriKisa(u.kategori)}</span></td>
          ${tabanGor ? html`<td class="sag">${tp.toptanTahmini ? html`<span class="toptan-yok" title=${tahminiAcikla(tp.toptanNeden, toptanOrani())}>~${tl(tp.maliyet)}<small>${tp.toptanNeden}</small></span>` : html`<span><b class="maliyet-sayi">${(u.ozel ? tlKurus : tl)(tp.maliyet)}</b>${u.ozel ? html`<small class=${'ozel-fiyat ' + u.ozel.liste}>${ozelFiyatAd(u.ozel.liste)}</small>` : null}${toptanGor && tp.toptan && Math.abs(tp.maliyet - tp.toptan) >= 1 ? html`<small class="soluk">toptan ${tl(tp.toptan)}</small>` : null}</span>`}</td>` : null}
          <td class="sag"><b>${tl(u.perakende)}</b></td>
          ${toptanGor ? html`<td class="sag gizle-mobil"><span class=${'marj ' + (marj == null ? '' : tp.toptanTahmini ? 'gri' : marj < 0.08 ? 'amber' : 'yesil')} title=${u.ozel ? (marj == null ? 'Özel fiyatlı ürün' : `Toptana göre payı (${ozelFiyatAd(u.ozel.liste).toLocaleLowerCase('tr-TR')})`) : tp.toptanTahmini ? 'Tahmini toptanla' : 'Perakendenin maliyete göre payı'}>${marj == null ? '—' : (tp.toptanTahmini ? '~' : '') + yuzde(marj)}</span></td>` : null}</tr>`; })}</tbody></table></div>
      ${!liste.length ? html`<${Bos} ikon="kutu" baslik="Ürün bulunamadı" />` : null}
    </section>
    ${detay ? html`<${UrunDetay} u=${detay} k=${k} toptanGor=${toptanGor} tabanGor=${tabanGor} kapat=${() => setDetay(null)} />` : null}
    ${ekle ? html`<${UrunEkle} kapat=${() => setEkle(false)} ac=${(kod) => { const x = urunBul(kod); if (x) setDetay(x); }} />` : null}
    ${yukle ? html`<${ListeYukle} k=${k} kapat=${() => { setYukle(false); if (location.hash.includes('yukle')) history.replaceState(null, '', '#/urunler'); }} />` : null}
  </div>`;
}

// ---------- kampanyalar (bundle) ----------
const KMP_DURUM = { aktif: ['Yayında', 'yesil'], kapali: ['Kapalı', 'gri'], bekliyor: ['Başlamadı', 'mavi'], bitti: ['Süresi doldu', 'gri'] };
const gunYaz = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yuvaBos = () => ({ ad: '', kategoriler: [], kodlar: [], seriler: [], haric: [] });
function tarihAraligi(c) {
  const f = (s) => (s ? tarih(s + 'T12:00:00', { day: 'numeric', month: 'long' }) : '');
  if (c.baslangic && c.bitis) return `${f(c.baslangic)} – ${f(c.bitis)}`;
  return c.bitis ? `${f(c.bitis)} tarihine kadar` : 'süresiz';
}
function KampanyaDuzenle({ kmp, urunler, kapat, kaydet, sil, yeniMi }) {
  const [c, setC] = useState(kmp);
  // hediye çeki: her satıra "MODEL TUTAR" (ör. TQ905R03 3000)
  const [cekMetin, setCekMetin] = useState(() => Object.entries(kmp.cekler || {}).map(([kod, t]) => `${kod} ${t}`).join('\n'));
  const cekOku = (metin) => {
    const o = {};
    metin.split(/\n+/).forEach((satir) => {
      const m = satir.trim().match(/^([A-Za-z0-9][A-Za-z0-9\-_.\/]*)[\s;:,=]+(.+)$/);
      if (!m) return;
      const t = Math.round(sayiOku(m[2].replace(/tl/gi, '').trim()));
      if (t > 0) o[m[1].toUpperCase()] = t;
    });
    return o;
  };
  const katlar = [...new Set(kategoriler(urunler).filter((x) => x !== 'Set').concat(['Derin Dondurucu'], c.slotlar.flatMap((s) => s.kategoriler || [])))];
  const al = (f, v) => setC((x) => ({ ...x, [f]: v }));
  const katDegis = (i, kat) => setC((x) => ({ ...x, slotlar: x.slotlar.map((s, j) => {
    if (j !== i) return s;
    const v = s.kategoriler || [];
    return { ...s, kategoriler: v.includes(kat) ? v.filter((y) => y !== kat) : [...v, kat] };
  }) }));
  const yuvaAl = (i, f, v) => setC((x) => ({ ...x, slotlar: x.slotlar.map((s, j) => (j === i ? { ...s, [f]: v } : s)) }));
  const kodListe = (s) => s.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const metin = (a) => (a || []).join(', ');
  const tutarAl = (v) => Math.max(0, Math.round(sayiOku(v)) || 0);
  const cekKodlar = Object.keys(c.cekler || {});
  const cekTutar = Object.values(c.cekler || {});
  const cekBilinmeyen = cekKodlar.filter((kod) => !urunBul(kod));
  const cekOzet = cekKodlar.length
    ? `${cekKodlar.length} model · ${Math.min(...cekTutar) === Math.max(...cekTutar) ? tl(cekTutar[0]) : `${sayi(Math.min(...cekTutar))} – ${tl(Math.max(...cekTutar))}`} çek${cekBilinmeyen.length ? ` · listede olmayan: ${cekBilinmeyen.join(', ')}` : ''}`
    : 'Her satıra model kodu ve çek tutarı: TQ905R03 3000';
  const gecerli = c.ad.trim() && (c.tur === 'cek' ? cekKodlar.length > 0 : c.slotlar.length >= 1 && (c.tur === 'hediye' ? !!c.hediyeKod : c.hakedis > 0));
  return html`<${Modal} baslik=${yeniMi ? 'Yeni kampanya' : 'Kampanyayı düzenle'} alt="Uygun ürünler teklife girince kampanya kendiliğinden uygulanır." kapat=${kapat} genislik="cokgenis"
    alttaki=${html`${!yeniMi ? html`<button class="btn btn-tehlike" style="margin-right:auto" onClick=${() => { sil(c.id); kapat(); toast('Kampanya silindi'); }}><${Ikon} ad="cop" boyut=${15} />Sil</button>` : null}
      <button class="btn" onClick=${kapat}>Vazgeç</button>
      <button class="btn btn-ana" disabled=${!gecerli} onClick=${() => { kaydet(c.tur === 'cek' ? { ...c, ad: c.ad.trim(), slotlar: [], kampanya: 0, hakedis: 0, hediyeKod: null } : { ...c, ad: c.ad.trim(), slotlar: c.slotlar.map((s, i) => ({ ...s, ad: s.ad.trim() || `${i + 1}. ürün` })) }); kapat(); toast('Kampanya kaydedildi'); }}>Kaydet</button>`}>
    <div class="kmp-form">
      <label class="alan kmp-ad"><span>Kampanya adı (Siemens'in yazdığı gibi)</span><input value=${c.ad} onInput=${(e) => al('ad', e.target.value)} placeholder="Ör. Seçili ankastre set alımına 5.000 TL indirim" /></label>
      <label class="alan kmp-ad"><span>Müşterinin göreceği ad</span><input value=${c.musteriAd || ''} onInput=${(e) => al('musteriAd', e.target.value)} placeholder="Ör. Ankastre set kampanyası" /><small>Teklif linkinde bu yazar; duyurulan indirim ve hak ediş müşteriye gösterilmez.</small></label>
      <label class="alan"><span>Tür</span><select value=${c.tur} onChange=${(e) => al('tur', e.target.value)}><option value="indirim">İndirim (TL)</option><option value="hediye">Hediye ürün</option><option value="cek">Hediye çeki (fiyattan düşülmez)</option></select></label>
      ${c.tur === 'hediye'
        ? html`<label class="alan"><span>Hediye ürün kodu</span><input value=${c.hediyeKod || ''} onInput=${(e) => al('hediyeKod', e.target.value.trim().toUpperCase())} placeholder="LC63KPJ60T" /></label><span></span>`
        : c.tur === 'cek'
        ? html`<label class="alan kmp-tam"><span>Model ve çek tutarı (her satıra bir model)</span><textarea class="cek-metin" rows="6" value=${cekMetin} onInput=${(e) => { setCekMetin(e.target.value); al('cekler', cekOku(e.target.value)); }} placeholder=${'TQ905R03 3000\nTE651209RW 1000'}></textarea><small class=${cekBilinmeyen.length ? 'uyari-yazi' : ''}>${cekOzet}. Çek teklif fiyatından düşülmez; müşteriye ayrıca verilir ve teklif linkinde görünür.</small></label>`
        : html`<label class="alan"><span>Kampanyada duyurulan indirim</span><input inputmode="numeric" value=${c.kampanya || ''} onInput=${(e) => al('kampanya', tutarAl(e.target.value))} placeholder="5.000 TL" /><small>Bilgi için; teklife yansımaz.</small></label>
          <label class="alan"><span>Hak ediş (teklifte düşülür)</span><input inputmode="numeric" value=${c.hakedis || ''} onInput=${(e) => al('hakedis', tutarAl(e.target.value))} placeholder="3.700 TL" /><small>KDV dahil, Siemens'in ödediği tutar.</small></label>`}
      <label class="alan"><span>Başlangıç</span><input type="date" value=${c.baslangic || ''} onInput=${(e) => al('baslangic', e.target.value)} /></label>
      <label class="alan"><span>Bitiş</span><input type="date" value=${c.bitis || ''} onInput=${(e) => al('bitis', e.target.value)} /></label>
      <label class="alan"><span>Kaynak</span><input value=${c.kaynak || ''} onInput=${(e) => al('kaynak', e.target.value)} placeholder="Ör. Aralık Bundle sayfası" /></label>
    </div>
    ${c.tur !== 'cek' ? html`<h4 class="kmp-alt-baslik">Hangi ürünler birlikte alınınca?</h4>
    <div style="display:grid;gap:8px">
      ${c.slotlar.map((s, i) => { const uygun = urunler.filter((u) => slotUyar(s, u)); return html`<div class="yuva-duzen">
        <label class="alan"><span>${i + 1}. ürün</span><input value=${s.ad} onInput=${(e) => yuvaAl(i, 'ad', e.target.value)} placeholder="Ör. Davlumbaz" /></label>
        <label class="alan"><span>Yalnız bu kodlar</span><input value=${metin(s.kodlar)} onChange=${(e) => yuvaAl(i, 'kodlar', kodListe(e.target.value))} placeholder="boşsa hepsi · HB012*" /></label>
        <label class="alan"><span>Ya da bu seriler</span><input value=${metin(s.seriler)} onChange=${(e) => yuvaAl(i, 'seriler', e.target.value.split(/[,;]+/).map((x) => x.trim()).filter(Boolean))} placeholder="iQ300, iQ500" /></label>
        <label class="alan"><span>Hariç kodlar</span><input value=${metin(s.haric)} onChange=${(e) => yuvaAl(i, 'haric', kodListe(e.target.value))} placeholder="HB011*, EB6C5PK80O" /></label>
        <button class="ikon-btn" title="Bu ürünü kaldır" disabled=${c.slotlar.length <= 1} onClick=${() => setC((x) => ({ ...x, slotlar: x.slotlar.filter((_, j) => j !== i) }))}><${Ikon} ad="cop" boyut=${16} /></button>
        <div class="alan yuva-gruplar"><span>Ürün grubu</span><div class="kat-secim">
          <button type="button" class=${'chip mini' + (!(s.kategoriler || []).length ? ' aktif' : '')} onClick=${() => yuvaAl(i, 'kategoriler', [])}>Herhangi bir ürün</button>
          ${katlar.map((x) => html`<button type="button" class=${'chip mini' + ((s.kategoriler || []).includes(x) ? ' aktif' : '')} onClick=${() => katDegis(i, x)}>${kategoriKisa(x)}</button>`)}
        </div></div>
        <small class="yuva-uygun">${uygun.length ? `Listede ${uygun.length} uygun ürün: ${uygun.slice(0, 6).map((u) => u.kod).join(', ')}${uygun.length > 6 ? '…' : ''}` : 'Listede uygun ürün yok'}</small>
      </div>`; })}
      <button class="ek-ekle" onClick=${() => setC((x) => ({ ...x, slotlar: [...x.slotlar, yuvaBos()] }))}><${Ikon} ad="arti" boyut=${15} />Ürün ekle</button>
    </div>
    ${c.slotlar.length >= 2 ? html`<div style="margin-top:12px"><${Anahtar} acik=${!!c.farkliTur} degis=${(v) => al('farkliTur', v)} etiket="Ürünler farklı türden olsun"
      aciklama="Aynı türden iki ürüne uygulanmaz: buzdolabı + buzdolabı, çamaşır + çamaşır, kurutma + kurutma. Ankastre olması türü değiştirmez; kurutmalı çamaşır makinesi çamaşır makinesi sayılır, derin dondurucu buzdolabından ayrı türdür." /></div>` : null}` : null}
    <label class="alan" style="margin-top:14px"><span>Uygulama koşulları</span><textarea rows="3" value=${c.not || ''} onInput=${(e) => al('not', e.target.value)} placeholder="Kampanya metnindeki koşullar"></textarea></label>
    <div style="margin-top:12px"><${Anahtar} acik=${c.aktif} degis=${(v) => al('aktif', v)} etiket="Kampanya açık" aciklama="Kapalıyken yeni tekliflerde uygulanmaz; önceki teklifler kendi kampanyasıyla kalır." /></div>
  <//>`;
}
function Kampanyalar({ k }) {
  const db = useDb();
  const [duzen, setDuzen] = useState(null);
  useEffect(() => { document.title = 'Kampanyalar · Siemens Alsancak'; }, []);
  const yon = yoneticiMi(k);
  const liste = db.kampanyalar || [];
  const urunler = db.katalog.urunler.filter((u) => u.perakende && !u.pasif);
  const kaydet = (c) => degistir((d) => {
    d.kampanyalar = d.kampanyalar || [];
    const i = d.kampanyalar.findIndex((x) => x.id === c.id);
    if (i >= 0) d.kampanyalar[i] = c; else d.kampanyalar.push(c);
  });
  const sil = (id) => degistir((d) => { d.kampanyalar = (d.kampanyalar || []).filter((x) => x.id !== id); });
  const yeni = () => {
    const n = new Date();
    setDuzen({ yeniMi: true, c: { id: 'kmp-' + Date.now().toString(36), ad: '', musteriAd: '', tur: 'indirim', kampanya: 0, hakedis: 0, baslangic: gunYaz(new Date(n.getFullYear(), n.getMonth(), 1)), bitis: gunYaz(new Date(n.getFullYear(), n.getMonth() + 1, 0)), aktif: true, kaynak: '', slotlar: [yuvaBos(), yuvaBos()], not: '' } });
  };
  const kullanim = (c) => db.teklifler.filter((t) => ((c.tur === 'cek' ? t.cekler : t.kampanyalar) || []).some((x) => x.id === c.id)).length;
  const cekGrup = (c) => {
    const g = {};
    Object.entries(c.cekler || {}).forEach(([kod, t]) => { (g[t] = g[t] || []).push(kod); });
    return Object.entries(g).map(([t, kodlar]) => [Number(t), kodlar]).sort((a, b) => b[0] - a[0]);
  };
  const cekAralik = (c) => {
    const v = Object.values(c.cekler || {});
    if (!v.length) return '—';
    const a = Math.min(...v), b = Math.max(...v);
    return a === b ? tl(a) : `${sayi(a)} – ${tl(b)}`;
  };
  const yayinda = liste.filter((c) => kampanyaDurumu(c) === 'aktif').length;
  return html`<div>
    <div class="sayfa-bas"><div><h1>Kampanyalar</h1><p>Siemens'in aylık bundle kampanyaları · ${yayinda} kampanya yayında</p></div>
      ${yon ? html`<div class="eylemler"><button class="btn btn-ana" onClick=${yeni}><${Ikon} ad="arti" boyut=${16} />Yeni kampanya</button></div>` : null}</div>
    <div class="serit gri"><${Ikon} ad="bilgi" /><div><b>Teklife duyurulan indirim değil, hak ediş düşülür</b>
      <small>Kampanya "5.000 TL indirim" diyor, Siemens bize 3.700 TL hak ediş ödüyor: teklifte 3.700 TL düşülür ve bu tutar kâr hesabına geri eklenir. Uygun ürünler teklife girince kampanya kendiliğinden uygulanır; tek ürün eksikse sistem önerir. Bir ürün aynı anda tek kampanyada kullanılır, hazır set fiyatlarına kampanya ayrıca eklenmez. Hediye çeki kampanyalarında çek fiyattan düşülmez; teklifte ve müşteri linkinde ayrıca yazar.</small></div></div>
    <div class="kmp-izgara">${liste.map((c) => {
      const d = kampanyaDurumu(c);
      const [dAd, dRenk] = KMP_DURUM[d];
      const hediye = c.tur === 'hediye' ? urunBul(c.hediyeKod) : null;
      return html`<section class=${'kart kmp-kart' + (d !== 'aktif' ? ' soluk-kart' : '')}>
        <div class="kmp-kart-bas"><div><h3>${c.ad}</h3><small>${tarihAraligi(c)}${c.kaynak ? ' · ' + c.kaynak : ''}${c.musteriAd ? html`<br />Müşteri görür: “${c.musteriAd}”` : ''}</small></div><span class=${'durum durum-' + dRenk}>${dAd}</span></div>
        ${c.tur === 'cek' ? html`<div class="cek-liste">${cekGrup(c).map(([t, kodlar]) => html`<div class="cek-grup"><b>${tl(t)}</b><span>${kodlar.join(', ')}</span></div>`)}</div>` : html`<div class="kmp-yuvalar">${c.slotlar.map((s, i) => html`${i ? html`<span class="kmp-arti">+</span>` : null}<span class="kmp-yuva">${s.ad}<small>${(s.kategoriler || []).length ? s.kategoriler.map(kategoriKisa).join(' / ') : 'herhangi bir ürün'}${(s.kodlar || []).length ? ` · ${s.kodlar.length} model` : ''} · listede ${urunler.filter((u) => slotUyar(s, u)).length}</small></span>`)}</div>
          ${c.farkliTur && c.slotlar.length >= 2 ? html`<small class="kmp-kosul">Ürünler farklı türden olmalı: iki buzdolabı, iki çamaşır ya da iki kurutma makinesine uygulanmaz</small>` : null}`}
        ${c.tur === 'cek'
          ? html`<div class="kmp-tutarlar"><div class="kmp-tutar yansiyan"><small>Müşteriye verilen çek</small><b>${cekAralik(c)}</b></div><div class="kmp-tutar"><small>Teklif fiyatından</small><b>düşülmez</b></div></div>`
          : c.tur === 'hediye'
          ? html`<div class="kmp-tutarlar"><div class="kmp-tutar yansiyan"><small>Hediye ürün</small><b>${c.hediyeKod || '—'}</b></div><div class="kmp-tutar"><small>Değeri</small><b>${hediye && hediye.perakende ? tl(hediye.perakende) : '—'}</b></div></div>`
          : html`<div class="kmp-tutarlar"><div class="kmp-tutar duyurulan"><small>Kampanyada duyurulan</small><b>${c.kampanya ? tl(c.kampanya) : '—'}</b></div><div class="kmp-tutar yansiyan"><small>Teklifte düşülen (hak ediş)</small><b>${tl(c.hakedis)}</b></div></div>`}
        ${c.not ? html`<p class="kmp-not">${c.not}</p>` : null}
        <div class="kmp-alt-satir"><small class="soluk">${kullanim(c)} teklifte uygulandı</small>
          ${yon ? html`<div style="display:flex;gap:10px;align-items:center"><${Anahtar} acik=${c.aktif} degis=${(v) => kaydet({ ...c, aktif: v })} etiket="Açık" />
            <button class="btn btn-mini" onClick=${() => setDuzen({ yeniMi: false, c: JSON.parse(JSON.stringify(c)) })}><${Ikon} ad="kalem" boyut=${13} />Düzenle</button></div>` : null}</div>
      </section>`;
    })}</div>
    ${!liste.length ? html`<${Bos} ikon="etiket" baslik="Kampanya yok" metin="Ayın bundle kampanyalarını buradan ekleyin." />` : null}
    ${duzen ? html`<${KampanyaDuzenle} kmp=${duzen.c} yeniMi=${duzen.yeniMi} urunler=${urunler} kaydet=${kaydet} sil=${sil} kapat=${() => setDuzen(null)} />` : null}
  </div>`;
}

// ---------- yönetim ----------
const UNVANLAR = [['Plasiyer', 'Plasiyer'], ['Satış danışmanı', 'Satış danışmanı'], ['Mağaza müdürü', 'Mağaza müdürü'], ['Mağaza', 'Mağaza (ortak hesap)']];
const unvanSecenek = (v) => (!v || UNVANLAR.some((x) => x[0] === v) ? UNVANLAR : [[v, v], ...UNVANLAR]);
function KullaniciEkle({ k, kapat }) {
  const [u, setU] = useState({ ad: '', kullanici: '', sifre: '', unvan: 'Plasiyer', sube: k.sube || SUBELER[0], tel: '' });
  const [hata, setHata] = useState('');
  const [bekle, setBekle] = useState(false);
  const al = (f) => (e) => { const v = e.target.value; setU((x) => ({ ...x, [f]: v })); };
  const ad = u.ad.trim();
  const kAdi = kullaniciAdi(u.kullanici || u.ad.split(' ')[0] || '');
  const ekle = async () => {
    if (!ad) { setHata('Ad soyadı yazın.'); return; }
    if (!kAdi) { setHata('Kullanıcı adı yazın.'); return; }
    if (u.sifre.length < 6) { setHata('Şifre en az 6 karakter olmalı.'); return; }
    setHata(''); setBekle(true);
    try {
      await kullaniciOlustur({ kullanici: kAdi, sifre: u.sifre, ad, unvan: u.unvan, sube: u.sube, tel: u.tel.trim() });
      toast(`${ad} eklendi · kullanıcı adı: ${kAdi}`);
      kapat();
    } catch (e) { setHata(e.message || String(e)); }
    setBekle(false);
  };
  return html`<${Modal} baslik="Kullanıcı ekle" alt="Plasiyer, satış danışmanı ya da mağaza hesabı. Kullanıcı adı ve şifreyle girer." kapat=${kapat}
    alttaki=${html`<button class="btn" onClick=${kapat}>Vazgeç</button><button class="btn btn-ana" disabled=${bekle} onClick=${ekle}><${Ikon} ad="arti" boyut=${15} />${bekle ? 'Açılıyor…' : 'Ekle'}</button>`}>
    <div class="kk-form">
      <label class="alan"><span>Ad soyad</span><input value=${u.ad} onInput=${al('ad')} placeholder="Ör. Sinan Yılmaz" autofocus /></label>
      <label class="alan"><span>Kullanıcı adı</span><input value=${u.kullanici} onInput=${al('kullanici')} placeholder=${kAdi || 'ör. sinan'} autocapitalize="none" spellcheck="false" /><small>Girişte bu yazılır: <b>${kAdi || '—'}</b></small></label>
      <label class="alan"><span>Şifre</span><input value=${u.sifre} onInput=${al('sifre')} placeholder="en az 6 karakter" autocomplete="new-password" /><small>Kişiye siz iletin; kendisi sonra değiştirebilir.</small></label>
      <label class="alan"><span>Unvan</span><select value=${u.unvan} onChange=${al('unvan')}>${UNVANLAR.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>
      <label class="alan"><span>Şube</span><select value=${u.sube} onChange=${al('sube')}>${SUBELER.map((x) => html`<option value=${x}>${x}</option>`)}</select></label>
      <label class="alan"><span>WhatsApp / cep <em>(isteğe bağlı)</em></span><input value=${u.tel} inputmode="tel" onInput=${al('tel')} placeholder="05xx xxx xx xx" /></label>
    </div>
    ${hata ? html`<div class="uyari-satir kirmizi" style="margin-top:12px"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null}
    <div class="kk-onizleme"><${Ikon} ad="goz" boyut=${15} /><span>Müşteri teklif linkinde ${u.unvan === 'Mağaza' ? html`<b>${u.sube} şubesi</b> görür` : html`<b>${ad || 'Ad'} · ${u.unvan}</b>, ${u.sube} şubesi görür`}. Başlangıç yetkisi: bütün şubelerin tekliflerini görür (diğer şubelerin müşteri adı gizli), iskonto sınırı %10; karttan değiştirebilirsiniz.</span></div>
  <//>`;
}
function Yonetim({ k }) {
  const db = useDb();
  const [ekleAcik, setEkleAcik] = useState(false);
  const [kaldirK, setKaldirK] = useState(null);
  const [sifreK, setSifreK] = useState(null);
  const teklifSay = (id) => db.teklifler.filter((t) => t.kullaniciId === id).length;
  const aktifler = db.kullanicilar.filter((u) => !u.pasif && u.onayli);
  const bekleyenler = db.kullanicilar.filter((u) => !u.pasif && !u.onayli);
  const pasifler = db.kullanicilar.filter((u) => u.pasif);
  const kaldir = (u) => degistir((d) => { d.kullanicilar.find((x) => x.id === u.id).pasif = true; });
  useEffect(() => { document.title = 'Yönetim · Siemens Alsancak'; }, []);
  const kd = (id, fn) => degistir((d) => fn(d.kullanicilar.find((x) => x.id === id)));
  const ay = (fn) => degistir((d) => fn(d.ayarlar));
  const A = db.ayarlar;
  const sayiAl = (v, min, max) => Math.max(min, Math.min(max, Number(String(v).replace(',', '.')) || 0));
  return html`<div>
    <div class="sayfa-bas"><div><h1>Yönetim</h1><p>Kullanıcılar, yetkiler, teklif kuralları ve kart oranları</p></div></div>
    <section class="kart" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>Kullanıcılar ve yetkiler</h3><small>B2B gibi: kim neyi görür, ne kadar iskonto verir. Müşteri, teklifi hazırlayanın adını ve unvanını görür.</small></div>
        <button class="btn btn-ana btn-mini" onClick=${() => setEkleAcik(true)}><${Ikon} ad="arti" boyut=${14} />Kullanıcı ekle</button></div>
      ${bekleyenler.length ? html`<div class="kart-govde" style="padding-bottom:0"><div class="serit amber" style="margin:0"><${Ikon} ad="kilit" /><div><b>${bekleyenler.length} hesap onay bekliyor</b>
        <small>Supabase panelinden ya da başka yoldan açılan hesaplar onaylanana kadar hiçbir şeyi göremez.</small>
        <div class="eylem">${bekleyenler.map((u) => html`<button class="btn btn-mini" onClick=${() => { kd(u.id, (x) => { x.onayli = true; }); toast(u.ad + ' onaylandı'); }}>${u.ad} (${u.kullanici}) · onayla</button>`)}</div></div></div></div>` : null}
      <div class="kart-govde"><div class="kullanici-izgara">${aktifler.map((u) => { const yon = yoneticiMi(u); return html`<div class="kart kullanici-kart" key=${u.id}>
        <div class="kk-bas"><${Avatar} k=${u} boyut=${40} /><div><input value=${u.ad} onChange=${(e) => kd(u.id, (x) => { x.ad = e.target.value.trim() || x.ad; })} aria-label="Kullanıcı adı" />
          ${yon ? html`<small>${u.sube} şubesi · ${u.unvan}</small>` : html`<div class="kk-secim">
            <select value=${u.unvan} aria-label="Unvan" onChange=${(e) => { const v = e.target.value; kd(u.id, (x) => { x.unvan = v; }); }}>${unvanSecenek(u.unvan).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
            <select value=${u.sube} aria-label="Şube" onChange=${(e) => { const v = e.target.value; kd(u.id, (x) => { x.sube = v; }); }}>${SUBELER.map((x) => html`<option value=${x}>${x} şubesi</option>`)}</select></div>`}</div>
          ${yon ? html`<span class="rozet rozet-teal">Yönetici</span>` : u.id !== k.id ? html`<span class="kk-eylem">
            <button class="ikon-btn" title="Yeni şifre ver" aria-label=${u.ad + ' için yeni şifre ver'} onClick=${() => setSifreK(u)}><${Ikon} ad="kilit" boyut=${16} /></button>
            <button class="ikon-btn" title="Kullanıcıyı kaldır" aria-label=${u.ad + ' kullanıcısını kaldır'} onClick=${() => setKaldirK(u)}><${Ikon} ad="cop" boyut=${16} /></button></span>` : null}</div>
        <${Anahtar} acik=${yon || u.yetki.tumunuGor} kapali=${yon} degis=${(v) => kd(u.id, (x) => { x.yetki.tumunuGor = v; })} etiket="Bütün şubelerin tekliflerini görsün" aciklama="Başka şubenin tekliflerinde müşteri adı ve telefonu gizli kalır. Kapalıyken yalnız kendi şubesini görür; çakışma uyarısı her durumda çıkar." />
        <${Anahtar} acik=${yon || u.yetki.toptanGor} kapali=${yon} degis=${(v) => kd(u.id, (x) => { x.yetki.toptanGor = v; })} etiket="Toptan fiyatı ve kârı görsün" />
        <div class="kk-sinir"><span>İskonto sınırı</span>${yon ? html`<span class="soluk">sınırsız</span>` : html`<${IskontoGirdi} deger=${u.yetki.maxIskonto} degis=${(v) => kd(u.id, (x) => { x.yetki.maxIskonto = v; })} kucuk enFazla=${50} />`}</div>
        <label class="alan"><span>WhatsApp / cep <em>(müşteri sayfasında görünür)</em></span><input value=${u.tel || ''} placeholder="05xx xxx xx xx" onChange=${(e) => kd(u.id, (x) => { x.tel = e.target.value.trim(); })} /></label>
      </div>`; })}</div>
      ${pasifler.length ? html`<div class="pasif-liste"><span class="soluk">Kaldırılanlar (teklifleri ve raporları duruyor):</span>${pasifler.map((u) => html`<span class="pasif-k" key=${u.id}>${u.ad} · ${u.sube}<button class="btn btn-mini" onClick=${() => { kd(u.id, (x) => { delete x.pasif; }); toast(u.ad + ' geri alındı'); }}>Geri al</button></span>`)}</div>` : null}</div>
    </section>
    ${ekleAcik ? html`<${KullaniciEkle} k=${k} kapat=${() => setEkleAcik(false)} />` : null}
    ${sifreK ? html`<${SifreVer} u=${sifreK} kapat=${() => setSifreK(null)} />` : null}
    ${kaldirK ? html`<${Modal} baslik=${kaldirK.ad + ' kaldırılsın mı?'} alt="Giriş ekranından çıkar." kapat=${() => setKaldirK(null)}
      alttaki=${html`<button class="btn" onClick=${() => setKaldirK(null)}>Vazgeç</button><button class="btn btn-tehlike" onClick=${() => { kaldir(kaldirK); toast(kaldirK.ad + ' kaldırıldı'); setKaldirK(null); }}><${Ikon} ad="cop" boyut=${15} />Kaldır</button>`}>
      <p class="soluk">${teklifSay(kaldirK.id) ? `${teklifSay(kaldirK.id)} teklifi var. ` : ''}Giriş yapamaz; teklifleri silinmez, raporlarda adıyla kalır. İsterseniz sonra "Geri al" ile döndürürsünüz.</p><//>` : null}
    <section class="kart" style="margin-bottom:18px">
      <div class="kart-bas"><h3>Teklif kuralları</h3><small>Bütün şubeler için geçerli</small></div>
      <div class="kart-govde"><div class="ayar-izgara">
        <label class="alan"><span>Teklif fiyatı</span><select value=${A.fiyatModu || 'maliyet'} onChange=${(e) => ay((x) => { x.fiyatModu = e.target.value; })}><option value="maliyet">Net toptan − iskonto</option><option value="perakende">Perakende − iskonto</option></select><small>Net toptan = toptan − montaj fiyat farkı + lojistik. Kampanya hak edişi toplamdan düşülür; perakende müşteriye liste fiyatı olarak görünür. İskonto sınırı kullanıcıların sınırıdır (yukarıda).</small></label>
        <label class="alan"><span>Varsayılan iskonto, net toptandan (%)</span><input value=${String(A.maliyetIskonto || 0).replace('.', ',')} inputmode="decimal" onChange=${(e) => ay((x) => { x.maliyetIskonto = sayiAl(e.target.value, 0, 50); })} /><small>Yeni eklenen ürüne uygulanır; 0 = net toptan fiyatı. Satış yapan satırda değiştirir.</small></label>
        <label class="alan"><span>Varsayılan iskonto, perakendeden (%)</span><input value=${A.varsayilanIskonto} inputmode="decimal" onChange=${(e) => ay((x) => { x.varsayilanIskonto = sayiAl(e.target.value, 0, 50); })} /><small>Yalnız "Perakende − iskonto" yönteminde.</small></label>
        <label class="alan"><span>Fiyat yuvarlama</span><select value=${A.yuvarlama} onChange=${(e) => ay((x) => { x.yuvarlama = Number(e.target.value); })}><option value="1">1 TL</option><option value="10">10 TL (aşağı)</option><option value="100">100 TL (aşağı)</option></select><small>21.990 × %5 → 20.890 (Excel'inizdeki gibi)</small></label>
        <label class="alan"><span>Varsayılan teklif geçerliliği</span><select value=${gecerlilikGunu(A.gecerlilikGun)} onChange=${(e) => ay((x) => { x.gecerlilikGun = Number(e.target.value); })}>${GECERLILIK_GUNLERI.map((g) => html`<option value=${g}>${g} gün</option>`)}</select><small>Yeni teklifte seçili gelir; satış yapan 1, 3, 7, 10 ya da 15 gün seçer. Teklif en geç ayın son günü biter (fiyat listesi ay sonunda yenilenir); satışa dönmeyen teklif ay sonunda otomatik red olur.</small></label>
        <label class="alan"><span>Toptanı olmayan üründe toptan (%)</span><input value=${Math.round((A.toptanOran || 0.85) * 100)} inputmode="numeric" onChange=${(e) => ay((x) => { x.toptanOran = sayiAl(e.target.value, 50, 100) / 100; })} /><small>Dinamik listede satışa kapalı ya da phase-out yazan ürünlerde toptan = perakende × bu oran; teklifte uyarı çıkar.</small></label>
        <label class="alan"><span>Çakışma kontrolü (gün)</span><input value=${A.cakismaGun} inputmode="numeric" onChange=${(e) => ay((x) => { x.cakismaGun = sayiAl(e.target.value, 1, 365); })} /><small>Bu süredeki teklifler aynı müşteri için uyarı verir.</small></label>
        <label class="alan"><span>Fiyat notu</span><input value=${A.kdvNotu} onChange=${(e) => ay((x) => { x.kdvNotu = e.target.value; })} /></label>
        <label class="alan"><span>Mağaza telefonu</span><input value=${A.merkezTel} onChange=${(e) => ay((x) => { x.merkezTel = e.target.value; })} /><small>Müşteri sayfasındaki "Ara" düğmesi.</small></label>
      </div></div>
    </section>
    <${KartOranlari} />
  </div>`;
}

// ---------- uygulama ----------
function App() {
  const db = useDb();
  const r = useRota();
  const yeniSurum = useYeniSurum();
  const yol = r.parca.join('/');
  useEffect(() => { window.scrollTo(0, 0); }, [yol]);
  if (r.parca[0] === 't') return html`<${MusteriTeklif} key=${(r.parca[1] || '') + (r.sorgu.has('onizleme') ? '-o' : '')} paket=${r.parca[1] || ''} onizleme=${r.sorgu.has('onizleme')} />`;
  if (r.parca[0] === 'k') return html`<${MusteriTeklif} key=${'k' + (r.parca[1] || '') + (r.sorgu.has('onizleme') ? '-o' : '')} kisa=${r.parca[1] || ''} onizleme=${r.sorgu.has('onizleme')} />`;
  if (db.yukleniyor) return html`<${Bekleme} baslik="Yükleniyor…" metin="Teklifler sunucudan alınıyor." />`;
  if (db.onayBekliyor) return html`<${Bekleme} baslik="Hesabınız onay bekliyor" metin="Yönetici hesabınızı onaylayıp şubenizi seçince teklifleri görebilirsiniz." cikisVar />`;
  const k = aktifKullanici(db);
  if (!k) return html`<${Giris} />`;
  const s = r.parca[0] && r.parca[0] !== 'giris' ? r.parca[0] : 'ozet';
  let sayfa;
  let aktif = s;
  if (s === 'ozet') sayfa = html`<${Ozet} k=${k} />`;
  else if (s === 'yeni') sayfa = html`<${TeklifFormu} k=${k} kaynakId=${r.sorgu.get('kaynak')} demo=${r.sorgu.get('demo')} key=${'yeni-' + (r.sorgu.get('kaynak') || '') + (r.sorgu.get('demo') || '') + '-' + k.id} />`;
  else if (s === 'duzenle') { sayfa = html`<${TeklifFormu} k=${k} duzenleId=${r.parca[1]} key=${'duzenle-' + r.parca[1]} />`; aktif = 'teklifler'; }
  else if (s === 'teklif') { sayfa = html`<${TeklifDetay} k=${k} id=${r.parca[1]} yeni=${r.sorgu.has('yeni')} key=${r.parca[1]} />`; aktif = 'teklifler'; }
  else if (s === 'teklifler') sayfa = html`<${Teklifler} k=${k} key=${'tl-' + k.id} />`;
  else if (s === 'cakismalar') { sayfa = html`<${Cakismalar} k=${k} odak=${r.sorgu.get('t')} key=${'ck-' + k.id + '-' + (r.sorgu.get('t') || '')} />`; aktif = 'ozet'; }
  else if (s === 'musteriler') sayfa = html`<${Musteriler} k=${k} key=${'ms-' + k.id} />`;
  else if (s === 'urunler') sayfa = html`<${Urunler} k=${k} yukleAc=${r.sorgu.has('yukle')} key=${'ur-' + k.id} />`;
  else if (s === 'kampanyalar') sayfa = html`<${Kampanyalar} k=${k} key=${'kmp-' + k.id} />`;
  else if (s === 'raporlar') sayfa = html`<${Raporlar} k=${k} key=${'rp-' + k.id} />`;
  else if (s === 'yonetim' && yoneticiMi(k)) sayfa = html`<${Yonetim} k=${k} />`;
  else if (s === 'yonetim') sayfa = html`<${Bos} ikon="kilit" baslik="Yönetim yalnız yöneticiye açık" metin="Kullanıcılar, yetkiler ve teklif kuralları yönetici hesabından değişir." />`;
  else sayfa = html`<${Bos} baslik="Sayfa bulunamadı" metin="Soldaki menüden devam edin." />`;
  if (s === 'ozet') document.title = 'Özet · Siemens Alsancak Teklif Sistemi';
  const serit = yeniSurum ? html`<div class="serit teal surum-serit"><${Ikon} ad="yenile" /><div><b>Sistem güncellendi</b><small>Yeni fiyat hesabı ve düzeltmeler için sayfayı yenileyin. Kaydetmediğiniz teklif varsa önce kaydedin.</small>
    <div class="eylem"><button class="btn btn-ana" onClick=${() => location.reload()}>Sayfayı yenile</button></div></div></div>` : null;
  return html`<${Kabuk} k=${k} aktif=${aktif}>${serit}${sayfa}<//>`;
}

dbYukle();
const kok = document.getElementById('app');
kok.textContent = '';
render(html`<${App} />`, kok);
