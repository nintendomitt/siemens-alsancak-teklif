// Siemens Alsancak · Teklif Sistemi — Raporlar: kim ne kadar sattı
import { html, useState, useEffect } from '../vendor/preact-htm.js';
import {
  SUBELER, tl, sayi, yuzde, tarih, teklifHesap, useDb, gorunurTeklifler, yoneticiMi,
  kullaniciBul, gercekDurum, DURUMLAR, urunBul, urunGorunum, satisTarihi, satisMi, odemeBekliyor, odemeTuru, ODEME_TURLERI, satisTutari, NAKIT_YERLERI,
  odemeParcalari, parcaTuru, odemeTurleri, parcaYazi, odemeYazi, acikKalan, acikSonGun, acikGunFarki, kaporaParcasi, gunTarihi, debitMi,
} from './temel.js?v=46';
import { Ikon, Avatar, Sube, Bos, UrunGorsel, Durum, toast } from './ui.js?v=46';

const GUN = 864e5;
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DONEMLER = [['son30', 'Son 30 gün'], ['buay', 'Bu ay'], ['gecenay', 'Geçen ay'], ['tumu', 'Tümü']];
const git = (y) => { location.hash = y; };

function donemAraligi(d) {
  const n = new Date();
  if (d === 'buay') return { bas: new Date(n.getFullYear(), n.getMonth(), 1).getTime(), son: Infinity, yazi: `${AYLAR[n.getMonth()]} ${n.getFullYear()}` };
  if (d === 'gecenay') {
    const g = new Date(n.getFullYear(), n.getMonth() - 1, 1);
    return { bas: g.getTime(), son: new Date(n.getFullYear(), n.getMonth(), 1).getTime(), yazi: `${AYLAR[g.getMonth()]} ${g.getFullYear()}` };
  }
  if (d === 'son30') {
    const b = new Date(Date.now() - 30 * GUN);
    b.setHours(0, 0, 0, 0);
    return { bas: b.getTime(), son: Infinity, yazi: `${tarih(b.toISOString(), { day: 'numeric', month: 'long' })} – bugün` };
  }
  return { bas: -Infinity, son: Infinity, yazi: 'bütün kayıtlar' };
}
// onayTutar: satışa dönen (onaylanan) tekliflerin teklifteki tutarları (peşin). Şeref, 8 Ara 2026: "onaylanan tekliflerin toplam
// tutarını görmek istiyor". Satış tutarı (tutar) ise nakitte alınan ve kartla çekilen tutardır (vade farkı ve küsürat düzeltmesiyle).
const bos = () => ({ teklif: 0, donen: 0, satis: 0, tutar: 0, onayTutar: 0, liste: 0, gelir: 0, kar: 0, hakedis: 0, cek: 0, urun: 0, acik: 0, acikTutar: 0, tahmini: 0,
  nakit: 0, nakitSay: 0, kart: 0, kartSay: 0, odemesiz: 0, odemesizSay: 0, tamam: 0, tamamTutar: 0, red: 0, redTutar: 0,
  // kart satışları tek çekim ve taksitli diye ayrılır (Şeref, 4 Ara 2026); taksitler: {taksit sayısı: {say, tutar}}. Taksiti
  // girilmemiş kart satışı (v24 öncesi) bilinmez sayılır. Satış tutarı kartla ödemede kartla çekilen tutardır (satisTutari);
  // liste, gelir ve kâr peşin (nakit) fiyattan: iskonto ve kâr oranı vade farkından etkilenmez.
  // banka kartı (debit) ayrı kutudadır (Şeref, 10 Ara 2026); kartTek yalnız kredi kartıyla tek çekim.
  kartDebit: 0, kartDebitSay: 0, kartTek: 0, kartTekSay: 0, kartTaksit: 0, kartTaksitSay: 0, kartBilinmez: 0, kartBilinmezSay: 0, taksitler: {},
  // nakit satışlar paranın geldiği yere göre (Şeref, 4 Ara 2026: mağaza kasa ya da havale yapılan banka): {yer: {say, tutar}}; '' yeri girilmemiş
  nakitYerleri: {},
  // parçalı ödenen satışlar (Şeref, 5 Ara 2026): her parça kendi kutusunda sayılır (tutarı parçanınki, satış o kutuda bir kez);
  // parcaliTur: {nakit|debit|tek|taksit|kart: o kutudaki parçalı satış sayısı}
  parcali: 0, parcaliSay: 0, parcaliTur: {},
  // Siemens online (Şeref, 13 Ara 2026): müşteri Siemens'in linkiyle öder, ödemeyi Siemens alır; kart kutularına girmez, ayrı sayılır
  online: 0, onlineSay: 0,
  // açık hesapla kapanan satışlar (kapora alındı, kalan bekleniyor; Şeref, 9 Ara 2026): ödeme kutularına yalnız alınanlar girer
  acikHesap: 0, acikHesapKalan: 0 });
// kutudaki satış sayısının alanı (parça türüne göre)
const TUR_SAY = { nakit: 'nakitSay', debit: 'kartDebitSay', tek: 'kartTekSay', taksit: 'kartTaksitSay', kart: 'kartBilinmezSay', online: 'onlineSay' };
// tamamlanmayan sipariş ve otomatik red sayısı (kişi ve şube tablolarında)
function Kapanmayan({ x }) {
  if (!x.tamam && !x.red) return '—';
  return html`<b class=${x.tamam ? 'turuncu-yazi' : ''}>${x.tamam}</b>${x.red ? html`<small>${x.red} otomatik red</small>` : null}`;
}
const kisiAlt = (u) => `${u.unvan && u.unvan !== 'Mağaza' ? u.unvan + ' · ' : ''}${u.sube} şubesi`;

function Bar({ deger, enCok, baslik }) {
  return html`<div class="rp-bar" title=${baslik}>
    <div class="iz">${deger > 0 ? html`<i style=${`width:${Math.max(1.5, (deger / enCok) * 100)}%`}></i>` : null}</div>
    <b>${tl(deger)}</b></div>`;
}

export function Raporlar({ k }) {
  const db = useDb();
  const [donem, setDonem] = useState('son30');
  const [sube, setSube] = useState('');
  const [secili, setSecili] = useState(null);
  const [hepsi, setHepsi] = useState(false);
  const [odemeSec, setOdemeSec] = useState(''); // ödeme kutusuna dokununca satış listesi o ödeme türüne süzülür
  useEffect(() => { document.title = 'Raporlar · Siemens Alsancak'; }, []);
  const adim = db.ayarlar.yuvarlama;
  // ekip raporu (kim ne kadar sattı, şubeler) yalnız yöneticide; diğer kullanıcılar yalnız kendi rakamlarını görür
  const tumGorur = yoneticiMi(k);
  const toptanGor = tumGorur || !!k.yetki.toptanGor;
  const ar = donemAraligi(donem);
  const icinde = (iso) => { const x = new Date(iso).getTime(); return x >= ar.bas && x < ar.son; };

  const teklifler = (tumGorur ? gorunurTeklifler(db, k) : db.teklifler.filter((t) => t.kullaniciId === k.id)).filter((t) => !sube || t.sube === sube);
  const hesap = new Map(teklifler.map((t) => [t.id, teklifHesap(t, adim)]));
  // verilen teklif: dönemde oluşturulup müşteriye giden; satış: dönemde kapanan; açık: şu an müşteride bekleyen
  const verilen = teklifler.filter((t) => !['taslak', 'onay-bekliyor'].includes(t.durum) && icinde(t.olusturma));
  const satislar = teklifler.filter((t) => satisMi(t) && icinde(satisTarihi(t)));
  const acik = teklifler.filter((t) => ['gonderildi', 'goruldu'].includes(gercekDurum(t)));
  // ay sonunda kapanmayanlar: onaylanıp ödemesi girilmeden ayı kapanan sipariş (satış tarihine göre) ve müşteriye gidip
  // satışa dönmeden fiyat listesi değişince otomatik reddedilen teklif (oluşturma tarihine göre)
  const tamamlanmayan = teklifler.filter((t) => gercekDurum(t) === 'tamamlanmadi' && icinde(satisTarihi(t)));
  const otoRed = teklifler.filter((t) => gercekDurum(t) === 'otomatik-red' && ['gonderildi', 'goruldu'].includes(t.durum) && icinde(t.olusturma));
  // açık hesaplar (Şeref, 9 Ara 2026: kapora bırakıp fiyatı sabitleyen, kalanı ay içinde ödeyen müşteriler): "Bekleyen teklifler" gibi
  // dönemden bağımsız, şu an açık olanlar. Kapora günü satış sayılır (satışlarda da var); kalan tahsil edilince hesap kapanır.
  const acikHesaplar = teklifler.filter((t) => gercekDurum(t) === 'acik-hesap');

  const topla = (anahtar) => {
    const m = new Map();
    const al = (key) => { if (!m.has(key)) m.set(key, bos()); return m.get(key); };
    for (const t of verilen) { const r = al(anahtar(t)); r.teklif++; if (satisMi(t)) r.donen++; }
    for (const t of satislar) {
      const h = hesap.get(t.id);
      const r = al(anahtar(t));
      const st = satisTutari(t, h.genel);
      r.satis++; r.tutar += st; r.onayTutar += h.genel; r.liste += h.liste; r.gelir += h.genel + h.siemens; r.kar += h.kar;
      // hak ediş: Siemens'in ödediği kısım (set fiyatındaki mağaza indirimi hariç; h.siemens)
      r.hakedis += h.siemens; r.cek += t.cekToplam || 0; r.urun += t.kalemler.reduce((a, x) => a + x.adet, 0);
      r.tahmini += t.kalemler.filter((x) => x.toptanTahmini).length;
      // ödeme parçaları: nakit ve kart satışı tek parça, parçalı satış birkaç parça. Tutarlar parçanın, sayılar satış başına bir kez.
      const parcalar = odemeParcalari(t, h.genel);
      if (!parcalar.length) { r.odemesiz += st; r.odemesizSay++; }
      const parcali = t.odeme === 'parcali';
      if (parcali) { r.parcali += st; r.parcaliSay++; }
      if (t.odeme === 'acik') { r.acikHesap++; r.acikHesapKalan += acikKalan(t, h.genel); }
      const turler = new Set();
      const yerler = new Set();
      const sayilar = new Set();
      for (const p of parcalar) {
        const tur = parcaTuru(p);
        turler.add(tur);
        if (tur === 'nakit') {
          r.nakit += p.tutar;
          const yer = p.yer || '';
          const y = r.nakitYerleri[yer] || (r.nakitYerleri[yer] = { say: 0, tutar: 0 });
          y.tutar += p.tutar;
          if (!yerler.has(yer)) { yerler.add(yer); y.say++; }
          continue;
        }
        if (tur === 'online') { r.online += p.tutar; continue; }
        r.kart += p.tutar;
        if (tur === 'debit') r.kartDebit += p.tutar;
        else if (tur === 'tek') r.kartTek += p.tutar;
        else if (tur === 'kart') r.kartBilinmez += p.tutar;
        else {
          r.kartTaksit += p.tutar;
          const n = Number(p.taksit);
          const x = r.taksitler[n] || (r.taksitler[n] = { say: 0, tutar: 0 });
          x.tutar += p.tutar;
          if (!sayilar.has(n)) { sayilar.add(n); x.say++; }
        }
      }
      if (turler.has('debit') || turler.has('tek') || turler.has('taksit') || turler.has('kart')) r.kartSay++;
      for (const tur of turler) {
        r[TUR_SAY[tur]]++;
        if (parcali) r.parcaliTur[tur] = (r.parcaliTur[tur] || 0) + 1;
      }
    }
    for (const t of acik) { const r = al(anahtar(t)); r.acik++; r.acikTutar += hesap.get(t.id).genel; }
    for (const t of tamamlanmayan) { const r = al(anahtar(t)); r.tamam++; r.tamamTutar += hesap.get(t.id).genel; }
    for (const t of otoRed) { const r = al(anahtar(t)); r.red++; r.redTutar += hesap.get(t.id).genel; }
    return m;
  };
  const G = topla(() => 'hepsi').get('hepsi') || bos();

  // kişiler: görünen bütün aktif kullanıcılar (satışı olmayan da sıfırla görünür) + kaldırılmış ama dönemde işi olanlar
  const kisiMap = topla((t) => t.kullaniciId);
  const kisiIdler = new Set(kisiMap.keys());
  db.kullanicilar.filter((u) => !u.pasif && (tumGorur ? !sube || u.sube === sube : u.id === k.id)).forEach((u) => kisiIdler.add(u.id));
  const kisiler = [...kisiIdler].map((id) => ({ id, u: kullaniciBul(db, id) || { id, ad: 'Silinmiş kullanıcı', sube: '—', unvan: '' }, ...(kisiMap.get(id) || bos()) }))
    .sort((a, b) => b.tutar - a.tutar || b.teklif - a.teklif || a.u.ad.localeCompare(b.u.ad, 'tr'));
  const enCokKisi = Math.max(1, ...kisiler.map((x) => x.tutar));

  const subeMap = topla((t) => t.sube);
  const subeler = SUBELER.map((sb) => ({ sb, ...(subeMap.get(sb) || bos()) })).sort((a, b) => b.tutar - a.tutar);
  const enCokSube = Math.max(1, ...subeler.map((x) => x.tutar));
  const subeGoster = tumGorur && !sube;

  // en çok satılan ürünler: satır tutarı, kampanya ve ek iskonto (kartla satışta kartla çekilen tutar) teklif içinde orantılı dağıtılır
  const urunMap = new Map();
  for (const t of satislar) {
    const h = hesap.get(t.id);
    const oran = h.ara ? satisTutari(t, h.genel) / h.ara : 0;
    for (const s of h.satirlar) {
      const x = urunMap.get(s.kod) || { kod: s.kod, ad: s.ad, adet: 0, tutar: 0 };
      x.adet += s.adet; x.tutar += s.toplam * oran;
      urunMap.set(s.kod, x);
    }
  }
  const urunler = [...urunMap.values()].sort((a, b) => b.tutar - a.tutar).slice(0, 8);

  // kampanyalar: kaç satışta kullanıldı, ne kadar hak ediş / çek
  const kmpMap = new Map();
  for (const t of satislar) {
    for (const x of t.kampanyalar || []) {
      const key = x.id || x.ad;
      const y = kmpMap.get(key) || { ad: x.ad, tur: x.tur || 'indirim', adet: 0, tutar: 0 };
      y.adet++; y.tutar += x.tur === 'set' ? (x.siemens || 0) : (x.hakedis || 0); // set: Siemens'in ödediği hak ediş
      kmpMap.set(key, y);
    }
    const sayilan = new Set();
    for (const c of t.cekler || []) {
      const key = c.id || c.ad;
      const y = kmpMap.get(key) || { ad: c.ad, tur: 'cek', adet: 0, tutar: 0 };
      if (!sayilan.has(key)) { y.adet++; sayilan.add(key); }
      y.tutar += c.tutar;
      kmpMap.set(key, y);
    }
  }
  const kampanyalar = [...kmpMap.values()].sort((a, b) => b.adet - a.adet || b.tutar - a.tutar);

  const seciliU = secili ? kullaniciBul(db, secili) : null;
  // ödeme süzmesi: kutuya dokununca o türden parçası olan satışlar (parçalı satış birkaç kutuda çıkar); "parcali" parçalı satışlar
  const odemeUyar = (t) => (odemeSec === 'parcali' ? t.odeme === 'parcali' : odemeTurleri(t, hesap.get(t.id).genel).includes(odemeSec));
  const satisListe = satislar.filter((t) => (!secili || t.kullaniciId === secili) && (!odemeSec || odemeUyar(t)))
    .sort((a, b) => new Date(satisTarihi(b)) - new Date(satisTarihi(a)));
  // süzülen türün listedeki payı (parçalı satışta yalnız o türdeki parçalar)
  const secilenPay = odemeSec && odemeSec !== 'parcali'
    ? satisListe.reduce((a, t) => a + odemeParcalari(t, hesap.get(t.id).genel).filter((p) => parcaTuru(p) === odemeSec).reduce((b, p) => b + p.tutar, 0), 0) : 0;
  const gorunen = hepsi || secili ? satisListe : satisListe.slice(0, 8);
  // listenin satış tutarı (alınan / kartla çekilen) ve onaylanan teklif tutarı (teklifteki, peşin); farklıysa ikisi de yazar
  const listeSatis = satisListe.reduce((a, t) => a + satisTutari(t, hesap.get(t.id).genel), 0);
  const listeTeklif = satisListe.reduce((a, t) => a + hesap.get(t.id).genel, 0);
  // tamamlanmayan siparişler önce, sonra otomatik red; her grupta tutara göre
  const kapanmayan = [...tamamlanmayan.map((t) => [0, t]), ...otoRed.map((t) => [1, t])]
    .filter(([, t]) => !secili || t.kullaniciId === secili)
    .sort((a, b) => a[0] - b[0] || hesap.get(b[1].id).genel - hesap.get(a[1].id).genel).map(([, t]) => t);
  const odemeYaz = (t) => { const tur = odemeTuru(t); return tur ? ODEME_TURLERI[tur] : odemeBekliyor(t) ? 'Girilmedi' : ''; };
  // ödeme kutusu: nakit, banka kartı (debit), kredi kartıyla tek çekim, taksitli (kartta kartla çekilen tutarla); dokununca aşağıdaki
  // satış listesi o türe süzülür
  const listeyeKay = () => setTimeout(() => { const el = document.getElementById('rp-satislar'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
  const odemeFiltre = (tur) => {
    const yeni = odemeSec === tur ? '' : tur;
    setOdemeSec(yeni); setHepsi(false);
    if (yeni) listeyeKay();
  };
  // "Onaylanan teklifler" kutusu: ödeme süzgeci kalkar, onaylanan tekliflerin (satışların) listesine iner
  const onaylananlaraGit = () => { setOdemeSec(''); setHepsi(false); listeyeKay(); };
  const odemeKutusu = (tur, ikon, baslik, tutar, say, ek) => html`<button type="button" class=${'kart kpi tikla' + (tur === 'online' ? ' rp-online-kutu' : '') + (odemeSec === tur ? ' secili' : '')} aria-pressed=${odemeSec === tur}
    title=${odemeSec === tur ? 'Bütün satışları göster' : 'Bu satışları aşağıda listele'} onClick=${() => odemeFiltre(tur)}>
    <small><${Ikon} ad=${ikon} boyut=${15} />${baslik}</small><b>${tl(tutar)}</b>
    <span>${say} satış${G.parcaliTur[tur] ? ` (${G.parcaliTur[tur]} parçalı)` : ''}${G.tutar ? ` · satışların ${yuzde(tutar / G.tutar)}` : ''}</span>${ek || null}</button>`;
  const taksitSira = Object.keys(G.taksitler).map(Number).sort((a, b) => a - b);
  const taksitDokum = taksitSira.length ? html`<div class="rp-taksitler">${taksitSira.map((n) => html`<div key=${n}><em>${n} taksit</em><i>${G.taksitler[n].say} satış</i><strong>${tl(G.taksitler[n].tutar)}</strong></div>`)}</div>` : null;
  // nakit / havale kutusunda paranın geldiği yere göre döküm: mağaza kasa, bankalar (NAKIT_YERLERI sırası), en sonda yeri girilmeyen
  const yerSira = (y) => (y ? (NAKIT_YERLERI.indexOf(y) + 1 || 90) : 99);
  const nakitYerSira = Object.keys(G.nakitYerleri).sort((a, b) => yerSira(a) - yerSira(b));
  const nakitDokum = nakitYerSira.some(Boolean) ? html`<div class="rp-taksitler">${nakitYerSira.map((y) => html`<div key=${y}><em>${y || 'Yeri girilmedi'}</em><i>${G.nakitYerleri[y].say} satış</i><strong>${tl(G.nakitYerleri[y].tutar)}</strong></div>`)}</div>` : null;
  // açık hesap kutusu (şu an açık hesapların kalanı) ve listesi: son ödeme günü geçenler önce, sonra son güne ve kalana göre
  const acikGenel = (t) => hesap.get(t.id).genel;
  const acikAlinan = (t) => (t.parcalar || []).reduce((a, p) => a + (Number(p && p.tutar) || 0), 0);
  const AH = acikHesaplar.reduce((a, t) => ({ say: a.say + 1, kalan: a.kalan + acikKalan(t, acikGenel(t)), alinan: a.alinan + acikAlinan(t), gecikti: a.gecikti + (acikGunFarki(t) < 0 ? 1 : 0) }),
    { say: 0, kalan: 0, alinan: 0, gecikti: 0 });
  const acikListe = acikHesaplar.filter((t) => !secili || t.kullaniciId === secili)
    .sort((a, b) => Math.min(0, acikGunFarki(a)) - Math.min(0, acikGunFarki(b)) || acikSonGun(a).localeCompare(acikSonGun(b)) || acikKalan(b, acikGenel(b)) - acikKalan(a, acikGenel(a)));
  const acikListeKalan = acikListe.reduce((a, t) => a + acikKalan(t, acikGenel(t)), 0);
  const acikListeGec = acikListe.filter((t) => acikGunFarki(t) < 0).length;
  const acikHesaplaraGit = () => {
    setSecili(null);
    setTimeout(() => { const el = document.getElementById('rp-acik-hesap'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
  };
  // parçanın kısa yazısı (kapora, parçalı ödeme): "Mağaza kasa", "Banka kartı", "6 taksit · Bonus", "Tek çekim · Paraf"
  const kaporaKisa = (p) => (p.tur === 'nakit' ? p.yer || 'Nakit / havale' : p.tur === 'online' ? 'Siemens online' : debitMi(p) ? 'Banka kartı'
    : `${Number(p.taksit) > 1 ? p.taksit + ' taksit' : 'Tek çekim'}${p.program ? ' · ' + p.program : ''}`);
  // satış listesinde ödeme sütunu
  const odemeHucre = (t) => {
    const tur = odemeTuru(t);
    if (tur === 'acik') { const kp = kaporaParcasi(t); return html`<b class="mor-yazi">Açık hesap</b>${kp ? html`<small>kapora ${kaporaKisa(kp)} · ${sayi(kp.tutar)}</small>` : null}<small>kalan ${sayi(acikKalan(t, acikGenel(t)))}</small>`; }
    if (tur === 'parcali') return html`<b>Parçalı</b>${odemeParcalari(t).map((p, i) => html`<small key=${i}>${kaporaKisa(p)} · ${sayi(p.tutar)}</small>`)}`;
    if (tur === 'taksit') return html`<b>Taksitli</b><small>${t.taksit} taksit${t.kartProgram ? ' · ' + t.kartProgram : ''}</small>`;
    if (tur === 'debit') return html`<b>Banka kartı</b><small>debit · tek çekim</small>`;
    if (tur === 'tek') return html`<b>Kredi kartı</b><small>tek çekim${t.kartProgram ? ' · ' + t.kartProgram : ''}</small>`;
    if (tur === 'kart') return html`<b>Kredi kartı</b><small class="amber">taksit girilmedi</small>`;
    if (tur === 'nakit') return html`<b>Nakit / havale</b>${t.nakitYeri ? html`<small>${t.nakitYeri}</small>` : null}`;
    if (tur === 'online') return html`<b class="online-yazi">Siemens online</b><small>linkle ödendi</small>`;
    return odemeBekliyor(t) ? html`<b class="turuncu-yazi">Girilmedi</b><small>ödeme şekli</small>` : '—';
  };
  // telefonda ödeme sütunu gizlenir, aynı bilgi tutarın altında tek satır görünür
  const odemeKisa = (t) => {
    const tur = odemeTuru(t);
    if (tur === 'acik') return html`<small class="rp-odeme-mobil mor">Açık hesap · kalan ${sayi(acikKalan(t, acikGenel(t)))}</small>`;
    if (tur === 'parcali') return html`<small class="rp-odeme-mobil">${odemeYazi(t)}</small>`;
    if (tur === 'taksit') return html`<small class="rp-odeme-mobil">${t.taksit} taksit</small>`;
    if (tur === 'debit') return html`<small class="rp-odeme-mobil">Banka kartı</small>`;
    if (tur === 'tek') return html`<small class="rp-odeme-mobil">Tek çekim</small>`;
    if (tur === 'kart') return html`<small class="rp-odeme-mobil amber">Kart · taksit girilmedi</small>`;
    if (tur === 'nakit') return html`<small class="rp-odeme-mobil">${t.nakitYeri || 'Nakit / havale'}</small>`;
    if (tur === 'online') return html`<small class="rp-odeme-mobil online">Siemens online</small>`;
    return odemeBekliyor(t) ? html`<small class="rp-odeme-mobil turuncu">Ödeme girilmedi</small>` : null;
  };

  const csvIndir = () => {
    const kayitlar = [...new Set([...verilen, ...satislar, ...tamamlanmayan, ...acikHesaplar])].sort((a, b) => new Date(a.olusturma) - new Date(b.olusturma));
    const bas = ['Teklif no', 'Teklif tarihi', 'Şube', 'Hazırlayan', 'Unvan', 'Müşteri', 'Durum', 'Satış tarihi', 'Ödeme', 'Taksit (1 = tek çekim)', 'Kart / banka / kasa', 'Ürünler', 'Liste toplamı', 'Verilen iskonto', 'Kampanya hak edişi', 'Teklif tutarı', 'Satış tutarı', 'Nakit / havale', 'Kartla çekilen', 'Siemens online', 'Hediye çeki', 'Kapora', 'Açık hesap kalanı', 'Son ödeme günü'];
    if (toptanGor) bas.push('Fiyat yöntemi', db.katalog.toptanOrnek ? 'Toptan (tahmini)' : 'Toptan', 'Net toptan', db.katalog.toptanOrnek ? 'Kâr (tahmini)' : 'Kâr', 'Toptanı olmayan ürünler (tahmini)');
    const gun = (iso) => new Date(iso).toLocaleDateString('tr-TR');
    const hucre = (v) => { const s = String(v == null ? '' : v); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const satirlar = kayitlar.map((t) => {
      const h = hesap.get(t.id);
      const u = kullaniciBul(db, t.kullaniciId) || {};
      // parçalı ödemede taksit ve kart / banka / kasa sütunları parçaları " + " ile yazar; nakit ve kart kısımları ayrı sütunlarda
      const pr = odemeParcalari(t, h.genel);
      const parcali = t.odeme === 'parcali' || t.odeme === 'acik';
      const kp = kaporaParcasi(t);
      const acikMi = gercekDurum(t) === 'acik-hesap';
      // nakit / havale, kartla çekilen ve Siemens online kısımları ayrı sütunlarda
      const kisim = (tur) => (satisMi(t) && pr.length ? Math.round(pr.filter((p) => p.tur === tur).reduce((a, p) => a + p.tutar, 0)) : '');
      const r = [t.no, gun(t.olusturma), t.sube, u.ad || '', u.unvan || '', t.musteri.ad, DURUMLAR[gercekDurum(t)].ad, t.durum === 'onaylandi' ? gun(satisTarihi(t)) : '', odemeYaz(t),
        parcali ? pr.filter((p) => p.tur === 'kart').map((p) => p.taksit).join(' + ') : t.odeme === 'kart' && t.taksit ? t.taksit : '',
        parcali ? pr.map((p) => parcaYazi(p, true)).join(' + ') : t.odeme === 'kart' && debitMi(t) ? 'Banka kartı (debit)' : t.odeme === 'kart' && t.kartProgram ? t.kartProgram
          : t.odeme === 'nakit' && t.nakitYeri ? t.nakitYeri : t.odeme === 'online' ? 'Siemens online' : '',
        t.kalemler.map((x) => (x.adet > 1 ? x.adet + ' × ' : '') + x.kod).join(', '),
        Math.round(h.liste), Math.round(h.liste - h.genel - h.siemens), Math.round(h.siemens), Math.round(h.genel), satisMi(t) ? Math.round(satisTutari(t, h.genel)) : '',
        kisim('nakit'), kisim('kart'), kisim('online'), Math.round(t.cekToplam || 0), kp ? Math.round(kp.tutar) : '', acikMi ? Math.round(acikKalan(t, h.genel)) : '',
        acikMi ? gun(gunTarihi(acikSonGun(t))) : ''];
      if (toptanGor) r.push(h.maliyette ? 'Net toptan − iskonto' : 'Perakende − iskonto', Math.round(h.toptan), Math.round(h.maliyet), Math.round(h.kar), t.kalemler.filter((x) => x.toptanTahmini).map((x) => x.kod).join(', '));
      return r.map(hucre).join(';');
    });
    const metin = '﻿' + [bas.join(';'), ...satirlar].join('\r\n');
    const url = URL.createObjectURL(new Blob([metin], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `satis-raporu-${tumGorur ? '' : k.id + '-'}${donem}${sube ? '-' + sube.toLocaleLowerCase('tr-TR') : ''}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast(`${satirlar.length} teklif Excel dosyasına aktarıldı`);
  };

  const kapsam = tumGorur ? (sube ? `${sube} şubesi` : 'Dört şube') : `${k.ad} · kendi teklif ve satışlarınız`;
  const iskontoOran = G.liste ? (G.liste - G.gelir) / G.liste : 0;
  const kpiSay = toptanGor ? 9 : 7;
  const kmpToplam = kampanyalar.filter((x) => x.tur !== 'cek').reduce((a, x) => a + x.tutar, 0);
  const cekToplam = kampanyalar.filter((x) => x.tur === 'cek').reduce((a, x) => a + x.tutar, 0);
  const kampanyaliSatis = satislar.filter((t) => (t.kampanyaTutar || 0) > 0).length;

  return html`<div>
    <div class="sayfa-bas"><div><h1>Raporlar</h1><p>${kapsam} · ${ar.yazi}</p></div>
      <div class="eylemler"><button class="btn" onClick=${csvIndir} disabled=${!verilen.length && !satislar.length}><${Ikon} ad="indir" boyut=${16} />Excel'e aktar</button></div></div>
    <div class="rp-filtre">
      <div class="grup" role="group" aria-label="Dönem">${DONEMLER.map(([id, ad]) => html`<button class=${'chip' + (donem === id ? ' aktif' : '')} aria-pressed=${donem === id} onClick=${() => { setDonem(id); setHepsi(false); }}>${ad}</button>`)}</div>
      ${tumGorur ? html`<div class="grup" role="group" aria-label="Şube">
        <button class=${'chip' + (!sube ? ' aktif' : '')} aria-pressed=${!sube} onClick=${() => { setSube(''); setSecili(null); }}>Tüm şubeler</button>
        ${SUBELER.map((x) => html`<button class=${'chip' + (sube === x ? ' aktif' : '')} aria-pressed=${sube === x} onClick=${() => { setSube(x); setSecili(null); }}>${x}</button>`)}</div>` : null}
    </div>
    ${!tumGorur ? html`<div class="serit gri"><${Ikon} ad="kilit" /><div><b>Kendi raporunuz</b><small>Yalnız sizin hazırladığınız tekliflerin rakamlarını görüyorsunuz. Kimin ne kadar sattığını ve şube karşılaştırmasını yönetici görür.</small></div></div>` : null}

    <div class=${'rp-kpi n' + kpiSay}>
      <button type="button" class="kart kpi tikla" title="Onaylanan teklifleri aşağıda listele" onClick=${onaylananlaraGit}>
        <small><${Ikon} ad="onay" boyut=${15} />Onaylanan teklifler</small><b>${tl(G.onayTutar)}</b><span>${G.satis} teklif · teklifteki tutarların toplamı</span></button>
      <div class="kart kpi"><small><${Ikon} ad="grafik" boyut=${15} />Satış tutarı</small><b>${tl(G.tutar)}</b><span>${G.satis} satış · ${G.urun} ürün${G.kart ? ' · kartla çekilen tutarla' : ''}${G.acikHesap ? ` · ${G.acikHesap} açık hesap` : ''}</span></div>
      <div class="kart kpi"><small><${Ikon} ad="onay" boyut=${15} />Dönüşüm</small><b>${G.teklif ? yuzde(G.donen / G.teklif) : '—'}</b><span>${G.teklif} tekliften ${G.donen} satış</span></div>
      <div class="kart kpi"><small><${Ikon} ad="etiket" boyut=${15} />Ortalama satış</small><b>${G.satis ? tl(G.tutar / G.satis) : '—'}</b><span>verilen iskonto ort. ${yuzde(iskontoOran)}</span></div>
      <div class="kart kpi"><small><${Ikon} ad="saat" boyut=${15} />Bekleyen teklifler</small><b>${tl(G.acikTutar)}</b><span>${G.acik} teklif şu an müşteride</span></div>
      ${toptanGor ? html`<div class="kart kpi"><small><${Ikon} ad="kutu" boyut=${15} />Siemens hak edişi</small><b>${tl(G.hakedis)}</b><span>${kampanyaliSatis} kampanyalı satış${G.cek ? ` · ${tl(G.cek)} çek verildi` : ''}</span></div>
      <div class="kart kpi"><small><${Ikon} ad="yuzde" boyut=${15} />${db.katalog.toptanOrnek ? 'Kâr (tahmini toptan)' : 'Kâr'}</small><b>${tl(G.kar)}</b><span>${G.gelir ? `kâr oranı ${yuzde(G.kar / G.gelir)} · hak ediş dahil` : 'satış yok'}</span>${G.tahmini ? html`<span class="rp-tahmini"><${Ikon} ad="uyari" boyut=${13} />${G.tahmini} üründe toptan yok, tahmini</span>` : null}</div>` : null}
      <div class=${'kart kpi' + (G.tamam ? ' uyari' : '')}><small><${Ikon} ad="uyari" boyut=${15} />Tamamlanmayan siparişler</small><b>${G.tamam}</b><span>${G.tamam ? `${tl(G.tamamTutar)} · ödeme girilmeden ay kapandı` : 'onaylanıp ödemesi girilmeden ayı kapanan'}</span></div>
      <div class="kart kpi"><small><${Ikon} ad="kapat" boyut=${15} />Otomatik red</small><b>${G.red}</b><span>${G.red ? `${tl(G.redTutar)} · takip edilmeyen teklif` : 'fiyat listesi değişince satışa dönmeyen'}</span></div>
    </div>
    <div class="rp-ara-baslik"><b>Ödeme şekli</b><small>nakitte alınan, kartla satışta kartla çekilen, Siemens online'da linkle ödenen tutar · açık hesapta tahsil edilecek kalan · bir kutuya dokunun, aşağıda listelensin</small></div>
    <div class="rp-kpi n6 rp-odeme-kutular">
      ${odemeKutusu('nakit', 'nakit', 'Nakit / havale', G.nakit, G.nakitSay, nakitDokum)}
      ${odemeKutusu('debit', 'kart', 'Banka kartı (debit)', G.kartDebit, G.kartDebitSay)}
      ${odemeKutusu('tek', 'kart', 'Kredi kartı tek çekim', G.kartTek, G.kartTekSay)}
      ${odemeKutusu('taksit', 'takvim', 'Taksitli', G.kartTaksit, G.kartTaksitSay, taksitDokum)}
      ${odemeKutusu('online', 'online', 'Siemens online', G.online, G.onlineSay)}
      <button type="button" class=${'kart kpi tikla rp-acik-kutu' + (AH.gecikti ? ' gecikti' : '')} disabled=${!AH.say} title=${AH.say ? 'Açık hesapları aşağıda listele' : 'Şu an açık hesap yok'} onClick=${acikHesaplaraGit}>
        <small><${Ikon} ad="acik" boyut=${15} />Açık hesap · kalan</small><b>${tl(AH.kalan)}</b>
        <span>${AH.say ? `${AH.say} hesap şu an açık · ${tl(AH.alinan)} alındı` : 'şu an açık hesap yok · kapora bırakan müşteriler burada'}</span>
        ${AH.gecikti ? html`<span class="rp-gecikme"><${Ikon} ad="uyari" boyut=${13} />${AH.gecikti} hesabın son ödeme günü geçti</span>` : null}</button>
    </div>
    ${G.parcaliSay ? html`<button type="button" class=${'rp-parcali' + (odemeSec === 'parcali' ? ' secili' : '')} aria-pressed=${odemeSec === 'parcali'} onClick=${() => odemeFiltre('parcali')}>
      <${Ikon} ad="parcali" boyut=${15} /><span><b>${G.parcaliSay} satış parçalı ödendi</b> (${tl(G.parcali)}): nakit, kart ve Siemens online kısımları yukarıdaki kutulara bölündü.</span>
      <small>${odemeSec === 'parcali' ? 'Bütün satışlar' : 'Listele'}</small></button>` : null}
    ${G.kartBilinmezSay ? html`<div class="uyari-satir amber rp-odeme-uyari"><${Ikon} ad="bilgi" boyut=${15} /><span><b>${G.kartBilinmezSay} kart satışında taksit girilmedi</b> (${tl(G.kartBilinmez)}). Tek çekim mi, kaç taksit mi olduğu teklifin sayfasında "Ödeme şeklini değiştir" ile girilir; girilene kadar yukarıdaki kutularda sayılmaz.</span></div>` : null}
    ${G.odemesizSay ? html`<div class="uyari-satir amber rp-odeme-uyari"><${Ikon} ad="bilgi" boyut=${15} /><span><b>${G.odemesizSay} satışta ödeme şekli girilmedi</b> (${tl(G.odemesiz)}). Teklifin sayfasında ödeme şekli (nakit / havale, kart, Siemens online, parçalı ya da açık hesap) seçilir; ay sonuna kadar girilmezse sipariş tamamlanmayanlara düşer.</span></div>` : null}

    ${tumGorur ? html`<section class="kart" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>Kim ne kadar sattı</h3><small>Satış tutarına göre · bir kişiye dokunun, satışları aşağıda listelensin</small></div></div>
      <div class="tablo-kap"><table class="tablo rp-tablo">
        <thead><tr><th>Kişi</th><th class="sag">Teklif</th><th class="sag">Satış</th><th class="sag gizle-mobil">Dönüşüm</th><th>Satış tutarı</th><th class="sag gizle-mobil">Ort. iskonto</th><th class="sag gizle-mobil">Tamamlanmayan</th>${toptanGor ? html`<th class="sag gizle-mobil">Kâr</th>` : null}</tr></thead>
        <tbody>${kisiler.map((x, i) => html`<tr key=${x.id} class=${'tik' + (secili === x.id ? ' secili' : '')} aria-selected=${secili === x.id} onClick=${() => setSecili(secili === x.id ? null : x.id)}>
          <td><div class="rp-kisi"><span class=${'rp-sira' + (i === 0 && x.tutar > 0 ? ' ilk' : '')}>${i + 1}</span><${Avatar} k=${x.u} boyut=${32} />
            <div><b>${x.u.ad}${x.u.pasif ? html` <span class="rozet rozet-gri">kaldırıldı</span>` : null}</b><small>${kisiAlt(x.u)}</small></div></div></td>
          <td class="sag">${x.teklif}</td>
          <td class="sag"><b>${x.satis}</b></td>
          <td class="sag gizle-mobil">${x.teklif ? yuzde(x.donen / x.teklif) : '—'}</td>
          <td><${Bar} deger=${x.tutar} enCok=${enCokKisi} baslik=${`${x.u.ad}: ${tl(x.tutar)}${G.tutar ? ` · satışların ${yuzde(x.tutar / G.tutar)}` : ''}`} /></td>
          <td class="sag gizle-mobil">${x.liste ? yuzde((x.liste - x.gelir) / x.liste) : '—'}</td>
          <td class="sag gizle-mobil rp-kapanmayan"><${Kapanmayan} x=${x} /></td>
          ${toptanGor ? html`<td class="sag gizle-mobil" title=${x.tahmini ? `${x.tahmini} üründe toptan yok; kâr tahmini` : ''}>${x.satis ? (x.tahmini ? '~' : '') + tl(x.kar) : '—'}</td>` : null}
        </tr>`)}</tbody>
        <tfoot><tr><td><b>Toplam</b></td><td class="sag">${G.teklif}</td><td class="sag"><b>${G.satis}</b></td><td class="sag gizle-mobil">${G.teklif ? yuzde(G.donen / G.teklif) : '—'}</td>
          <td><div class="rp-bar"><div class="iz bos-iz"></div><b>${tl(G.tutar)}</b></div></td><td class="sag gizle-mobil">${G.liste ? yuzde(iskontoOran) : '—'}</td><td class="sag gizle-mobil rp-kapanmayan"><${Kapanmayan} x=${G} /></td>${toptanGor ? html`<td class="sag gizle-mobil">${tl(G.kar)}</td>` : null}</tr></tfoot>
      </table></div>
    </section>` : null}

    ${subeGoster ? html`<section class="kart" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>Şubeler</h3><small>Satış tutarına göre · bir şubeye dokunun, rapor o şubeye odaklansın</small></div></div>
      <div class="tablo-kap"><table class="tablo rp-tablo">
        <thead><tr><th>Şube</th><th class="sag">Teklif</th><th class="sag">Satış</th><th class="sag gizle-mobil">Dönüşüm</th><th>Satış tutarı</th><th class="sag gizle-mobil">Ort. iskonto</th><th class="sag gizle-mobil">Tamamlanmayan</th>${toptanGor ? html`<th class="sag gizle-mobil">Kâr</th>` : null}</tr></thead>
        <tbody>${subeler.map((x) => html`<tr key=${x.sb} class="tik" onClick=${() => { setSube(x.sb); setSecili(null); }} title=${x.sb + ' şubesine odaklan'}>
          <td><${Sube} ad=${x.sb} /></td>
          <td class="sag">${x.teklif}</td><td class="sag"><b>${x.satis}</b></td>
          <td class="sag gizle-mobil">${x.teklif ? yuzde(x.donen / x.teklif) : '—'}</td>
          <td><${Bar} deger=${x.tutar} enCok=${enCokSube} baslik=${`${x.sb}: ${tl(x.tutar)}${G.tutar ? ` · satışların ${yuzde(x.tutar / G.tutar)}` : ''}`} /></td>
          <td class="sag gizle-mobil">${x.liste ? yuzde((x.liste - x.gelir) / x.liste) : '—'}</td>
          <td class="sag gizle-mobil rp-kapanmayan"><${Kapanmayan} x=${x} /></td>
          ${toptanGor ? html`<td class="sag gizle-mobil">${x.satis ? tl(x.kar) : '—'}</td>` : null}</tr>`)}</tbody>
      </table></div>
    </section>` : null}

    <div class="rp-izgara">
        <section class="kart">
          <div class="kart-bas"><div><h3>Kampanyalar</h3><small>Satışlarda kullanılan bundle ve hediye çekleri</small></div></div>
          ${kampanyalar.length ? html`<div class="kart-govde rp-liste">${kampanyalar.map((x) => html`<div class="rp-satir">
            <span class=${'rp-ikon ' + (x.tur === 'cek' ? 'cek' : x.tur === 'hediye' ? 'hediye' : '')}><${Ikon} ad=${x.tur === 'indirim' ? 'etiket' : 'kutu'} boyut=${15} /></span>
            <div class="rp-metin"><b>${x.ad}</b><small>${x.adet} satışta${x.tur === 'cek' ? ' · fiyattan düşülmedi, müşteriye çek' : x.tur === 'hediye' ? ' · hediye ürün' : x.tur === 'set' ? ' · set fiyatıyla satış, Siemens hak edişi' : ' · tekliften düşülen hak ediş'}</small></div>
            <span class="rp-deger">${x.tur === 'hediye' ? html`<b>hediye</b>` : html`<b>${tl(x.tutar)}</b><small>${x.tur === 'cek' ? 'çek' : 'hak ediş'}</small>`}</span></div>`)}
            <div class="rp-dip"><span>Toplam hak ediş <b>${tl(kmpToplam)}</b></span>${cekToplam ? html`<span>Verilen hediye çeki <b>${tl(cekToplam)}</b></span>` : null}</div></div>`
          : html`<div class="bos-kucuk">Bu dönemde kampanyalı satış yok.</div>`}
        </section>
      <section class="kart">
        <div class="kart-bas"><div><h3>En çok satılan ürünler</h3><small>Satış tutarına göre ilk ${Math.max(urunler.length, 1)}</small></div></div>
        ${urunler.length ? html`<div class="kart-govde rp-liste">${urunler.map((x, i) => { const u = urunGorunum(x.kod); return html`<div class="rp-satir">
          <span class="rp-no">${i + 1}</span><${UrunGorsel} u=${u || x} boyut=${40} />
          <div class="rp-metin"><b class="kod">${x.kod}</b><small>${u ? u.ad : x.ad}</small></div>
          <span class="rp-deger"><b>${tl(x.tutar)}</b><small>${x.adet} adet</small></span></div>`; })}</div>`
        : html`<div class="bos-kucuk">Bu dönemde satış yok.</div>`}
      </section>
    </div>

    <section class="kart rp-satislar" id="rp-satislar" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>${seciliU ? `${seciliU.ad} · satışlar` : tumGorur ? 'Satışlar' : 'Satışlarınız'}${odemeSec ? html` <span class="rozet rozet-teal">${ODEME_TURLERI[odemeSec]}</span>` : null}</h3><small>${satisListe.length} satış · ${tl(listeSatis)}${Math.abs(listeSatis - listeTeklif) >= 1 ? ` · onaylanan teklif tutarı ${tl(listeTeklif)}` : ''}${odemeSec && odemeSec !== 'parcali' && satisListe.some((t) => t.odeme === 'parcali') ? ` · ${ODEME_TURLERI[odemeSec].toLocaleLowerCase('tr-TR')} kısmı ${tl(secilenPay)}` : ''}</small></div>
        ${odemeSec || seciliU ? html`<div class="rp-temizle">${odemeSec ? html`<button class="btn btn-mini" onClick=${() => setOdemeSec('')}><${Ikon} ad="kapat" boyut=${13} />Bütün ödemeler</button>` : null}${seciliU ? html`<button class="btn btn-mini" onClick=${() => setSecili(null)}><${Ikon} ad="kapat" boyut=${13} />Herkesi göster</button>` : null}</div>` : null}</div>
      ${satisListe.length ? html`<div class="tablo-kap"><table class="tablo">
        <thead><tr><th>Satış</th><th>Müşteri</th>${seciliU || !tumGorur ? null : html`<th class="gizle-mobil">Hazırlayan</th>`}<th class="gizle-mobil">Ödeme</th><th class="sag">Tutar</th></tr></thead>
        <tbody>${gorunen.map((t) => { const u = kullaniciBul(db, t.kullaniciId); const h = hesap.get(t.id); return html`<tr key=${t.id} class="tik" onClick=${() => git('#/teklif/' + t.id)}>
          <td><span class="t-no">${t.no}</span><small>${tarih(satisTarihi(t), { day: 'numeric', month: 'long' })}</small></td>
          <td class="t-musteri"><b>${t.musteri.ad}</b><small>${t.kalemler.slice(0, 3).map((x) => x.kod).join(', ')}${t.kalemler.length > 3 ? ` +${t.kalemler.length - 3}` : ''}</small></td>
          ${seciliU || !tumGorur ? null : html`<td class="gizle-mobil">${u ? u.ad : '—'}<small>${u ? kisiAlt(u) : ''}</small></td>`}
          <td class="rp-odeme gizle-mobil">${odemeHucre(t)}</td>
          <td class="sag"><b>${tl(satisTutari(t, h.genel))}</b>${odemeKisa(t)}${satisTutari(t, h.genel) !== h.genel ? html`<small>${t.odeme === 'kart' ? 'peşin' : 'teklif'} ${sayi(h.genel)}</small>` : null}<small>${[h.kampanya ? `kampanya −${sayi(h.kampanya)}` : '', t.cekToplam ? `+${sayi(t.cekToplam)} çek` : ''].filter(Boolean).join(' · ')}</small></td></tr>`; })}</tbody>
      </table></div>
      ${gorunen.length < satisListe.length ? html`<div class="rp-daha"><button class="btn btn-mini" onClick=${() => setHepsi(true)}>${satisListe.length - gorunen.length} satış daha</button></div>` : null}`
      : html`<${Bos} ikon="grafik" baslik=${odemeSec ? `Bu dönemde ${ODEME_TURLERI[odemeSec].toLocaleLowerCase('tr-TR')} satış yok` : 'Bu dönemde satış yok'} metin=${odemeSec ? 'Başka bir ödeme türüne dokunun ya da bütün ödemeleri gösterin.' : seciliU ? `${seciliU.ad} bu dönemde satış kapatmadı.` : 'Teklif onaylanınca ya da "Satış oldu" denince burada görünür.'} />`}
    </section>

    ${acikListe.length ? html`<section class="kart rp-acik-hesap" id="rp-acik-hesap" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>Açık hesaplar${seciliU ? ` · ${seciliU.ad}` : ''}</h3><small>${acikListe.length} hesap · kalan ${tl(acikListeKalan)}${acikListeGec ? ` · ${acikListeGec} hesabın son ödeme günü geçti` : ''} · kapora bırakıp fiyatı sabitleyen müşteriler, şu an açık olanlar</small></div></div>
      <div class="tablo-kap"><table class="tablo">
        <thead><tr><th>Teklif</th><th>Müşteri</th>${seciliU || !tumGorur ? null : html`<th class="gizle-mobil">Hazırlayan</th>`}<th class="gizle-mobil">Kapora</th><th class="sag">Kalan</th></tr></thead>
        <tbody>${acikListe.map((t) => {
          const u = kullaniciBul(db, t.kullaniciId);
          const kp = kaporaParcasi(t);
          const sonra = (t.parcalar || []).filter((p) => p && !p.kapora && Number(p.tutar) > 0);
          const gun = acikGunFarki(t);
          const sonGun = tarih(gunTarihi(acikSonGun(t)), { day: 'numeric', month: 'long' });
          return html`<tr key=${t.id} class="tik" onClick=${() => git('#/teklif/' + t.id)}>
          <td><span class="t-no">${t.no}</span><small>kapora ${tarih((kp && kp.tarih) || (t.acikHesap && t.acikHesap.acilis) || satisTarihi(t), { day: 'numeric', month: 'long' })}</small></td>
          <td class="t-musteri"><b>${t.musteri.ad}</b><small>${t.kalemler.slice(0, 3).map((x) => x.kod).join(', ')}${t.kalemler.length > 3 ? ` +${t.kalemler.length - 3}` : ''}</small></td>
          ${seciliU || !tumGorur ? null : html`<td class="gizle-mobil">${u ? u.ad : '—'}<small>${u ? kisiAlt(u) : ''}</small></td>`}
          <td class="rp-odeme gizle-mobil">${kp ? html`<b>${tl(kp.tutar)}</b><small>${kaporaKisa(kp)}</small>` : '—'}${sonra.length ? html`<small>+ ${sonra.length} tahsilat · ${sayi(sonra.reduce((a, p) => a + Number(p.tutar), 0))}</small>` : null}</td>
          <td class="sag"><b>${tl(acikKalan(t, acikGenel(t)))}</b><small class=${gun < 0 ? 'kirmizi-yazi' : ''}>${gun < 0 ? `${-gun} gün gecikti · ${sonGun}` : gun === 0 ? 'son gün bugün' : `son gün ${sonGun}`}</small><small>teklif ${sayi(acikGenel(t))}</small></td></tr>`; })}</tbody>
      </table></div>
    </section>` : null}

    ${kapanmayan.length ? html`<section class="kart" style="margin-bottom:18px">
      <div class="kart-bas"><div><h3>Tamamlanmayan siparişler ve otomatik red</h3><small>${tamamlanmayan.length} sipariş ödemesi girilmeden kaldı · ${otoRed.length} teklif fiyat listesi değişince satışa dönmeden reddedildi${seciliU ? ` · ${seciliU.ad}` : ''}</small></div></div>
      <div class="tablo-kap"><table class="tablo">
        <thead><tr><th>Teklif</th><th>Müşteri</th>${seciliU || !tumGorur ? null : html`<th class="gizle-mobil">Hazırlayan</th>`}<th class="sag">Tutar</th><th>Durum</th></tr></thead>
        <tbody>${kapanmayan.map((t) => { const u = kullaniciBul(db, t.kullaniciId); const tam = gercekDurum(t) === 'tamamlanmadi'; return html`<tr key=${t.id} class="tik" onClick=${() => git('#/teklif/' + t.id)}>
          <td><span class="t-no">${t.no}</span><small>${tam ? 'onay ' + tarih(satisTarihi(t), { day: 'numeric', month: 'long' }) : 'teklif ' + tarih(t.olusturma, { day: 'numeric', month: 'long' })}</small></td>
          <td class="t-musteri"><b>${t.musteri.ad}</b><small>${t.kalemler.slice(0, 3).map((x) => x.kod).join(', ')}${t.kalemler.length > 3 ? ` +${t.kalemler.length - 3}` : ''}</small></td>
          ${seciliU || !tumGorur ? null : html`<td class="gizle-mobil">${u ? u.ad : '—'}<small>${u ? kisiAlt(u) : ''}</small></td>`}
          <td class="sag"><b>${tl(hesap.get(t.id).genel)}</b></td>
          <td><${Durum} t=${t} /></td></tr>`; })}</tbody>
      </table></div>
    </section>` : null}

    <div class="serit gri"><${Ikon} ad="bilgi" /><div><b>Rakamlar nasıl hesaplanıyor</b>
      <small>Satış: müşterinin linkten onayladığı ya da mağazanın "Satış oldu" dediği teklif, kapandığı güne göre sayılır. Onaylanan teklifler bu tekliflerin teklifteki tutarlarının (peşin) toplamıdır. Satış tutarı KDV dahildir: nakit satışta alınan tutar (girilmediyse teklif tutarı), kartla satışta kartla çekilen tutar (vade farkı ve küsürat düzeltmesiyle) sayılır; kampanya hak edişi düşülmüştür, hediye çeki ayrıca verilir. Dönüşüm, dönemde müşteriye giden tekliflerden satışa dönenlerin payıdır. Satış kapanırken ödeme şekli (nakit / havale, kredi kartı, Siemens online ya da parçalı) girilir; nakitte alınan tutar ve paranın geldiği yer (mağaza kasa ya da havale yapılan banka), kartta tek çekim mi kaç taksit mi, hangi kartla olduğu ve kartla çekilen tutar da girilir. Parçalı ödemede (bir kısmı nakit, bir kısmı kart ya da iki kart) her parça kendi kutusunda sayılır; satış tutarı parçaların toplamıdır. Siemens online'da müşteri Siemens'in ödeme linkiyle öder, ödemeyi Siemens alır: linkle ödenen tutar sayılır, banka ve taksit girilmez, Siemens online kutusunda ayrı görünür. Açık hesapta (müşteri kapora bırakıp fiyatı sabitler, kalanı sonra öder) satış kapora günü sayılır; satış tutarı alınanlar ile kalanın (peşin) toplamıdır, ödeme kutularına yalnız alınan kapora ve tahsilatlar girer. Açık hesap kutusu dönemden bağımsız, şu an açık hesapların kalanını gösterir; kalan tahsil edilince hesap kapanır ve ödeme parçalı olarak yazar. Verilen iskonto nakit (peşin) fiyattan hesaplanır. Onaylanıp ödemesi girilmeden ayı kapanan sipariş satışlardan çıkar ve "Tamamlanmayan siparişler"e düşer (ödeme sonradan girilirse satışa döner). Fiyat listesi her ay değiştiği için müşteriye gidip ay içinde satışa dönmeyen teklif ay sonunda otomatik reddedilir.${toptanGor ? (db.katalog.toptanOrnek ? ' Gerçek toptan yüklenmediği için kâr tahminidir.' : ' Kâr, teklifin hazırlandığı andaki net toptanla (toptan − montaj fiyat farkı + lojistik; Aralık 2026 öncesi tekliflerde toptan) hesaplanır; hak ediş dahil, bayi primi hariçtir; kartla satışta vade farkı, nakitte ve kartta küsürat düzeltmesi kâra yansımaz (peşin fiyattan). Toptanı olmayan ürünlerde (satışa kapalı, phase-out) toptan perakende × oran alınır; bu satışların kârı tahminidir (~).') : ''}</small></div></div>
  </div>`;
}
