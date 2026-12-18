// Siemens Alsancak Teklif Sistemi — veri, hesap ve yardımcılar
import { useState, useEffect } from '../vendor/preact-htm.js';
import { createClient } from '../vendor/supabase.js';
import { DEMO_KATALOG } from './katalog.js?v=46';
import { BAGLANTI, EPOSTA } from './baglanti.js?v=46';
import { TAKSIT } from './taksit.js?v=46';

export const SUBELER = ['Alsancak', 'Göztepe', 'Karşıyaka', 'Menderes'];
export const SUBE_RENK = { Alsancak: '#148A88', 'Göztepe': '#2E6BD6', 'Karşıyaka': '#D4580F', Menderes: '#7A4CD9' };
export const MERKEZ_TEL = '0850 307 02 57';

// ---------- biçim ----------
const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
export const sayi = (x) => nf.format(Math.round(x || 0));
export const tl = (x) => nf.format(Math.round(x || 0)) + ' TL';
const yuzdeYaz = (v) => (v < 0 ? '%−' : '%') + String(Math.abs(v)).replace('.', ',');
export const yuzde = (oran) => yuzdeYaz(Math.round(oran * 1000) / 10);
export const yuzdeSayi = (x) => yuzdeYaz(Math.round((x || 0) * 10) / 10);
export function tarih(iso, secenek) {
  return new Date(iso).toLocaleDateString('tr-TR', secenek || { day: 'numeric', month: 'long', year: 'numeric' });
}
export const tarihKisa = (iso) => new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
export const saat = (iso) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
export function once(iso) {
  const t = new Date(iso);
  const fark = (Date.now() - t) / 1000;
  if (fark < 60) return 'az önce';
  if (fark < 3600) return Math.floor(fark / 60) + ' dk önce';
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  if (t >= bugun) return 'bugün ' + saat(iso);
  const dun = new Date(bugun); dun.setDate(dun.getDate() - 1);
  if (t >= dun) return 'dün ' + saat(iso);
  const gun = Math.round((bugun - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
  if (gun < 30) return gun + ' gün önce';
  return tarih(iso);
}
export function kalanGun(iso) {
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  const t = new Date(iso); t.setHours(0, 0, 0, 0);
  return Math.round((t - bugun) / 864e5);
}

// ---------- normalleştirme ----------
export function telNorm(s) {
  const d = String(s || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
}
export function telGoster(s) {
  const d = telNorm(s);
  if (d.length !== 10) return s || '';
  return `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`;
}
export const trKucuk = (s) => String(s || '').toLocaleLowerCase('tr-TR');
export function adNorm(s) {
  return trKucuk(s).replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function basHarf(ad) {
  const p = String(ad || '?').trim().split(/\s+/);
  return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toLocaleUpperCase('tr-TR');
}
export const sayiOku = (s) => {
  if (typeof s === 'number') return s;
  const t = String(s || '').trim().replace(/^−/, '-'); // yazım eksisi (−) de eksi sayılır
  if (!t) return NaN;
  // 1.234,50 → 1234.50 ; 1234.5 → 1234.5 ; 44680 → 44680
  if (/,/.test(t)) return parseFloat(t.replace(/\./g, '').replace(',', '.').replace(/[^\d.\-]/g, ''));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseFloat(t.replace(/\./g, ''));
  return parseFloat(t.replace(/[^\d.\-]/g, ''));
};

// ---------- toptan ----------
// Dinamik listede toptanı olmayan ürün (SATIŞA KAPALI, PHASE-OUT ya da boş): toptan = perakende × oran
// (varsayılan 0,85, Yönetim'den değişir); teklifte, fiyat listesinde ve raporda "toptan yok" uyarısı çıkar.
export const TOPTAN_ORAN = 0.85;
export const toptanOrani = () => (db && db.ayarlar && db.ayarlar.toptanOran > 0 ? db.ayarlar.toptanOran : TOPTAN_ORAN);
export function toptanNedenYaz(n) {
  const t = String(n || '').trim();
  const b = t.toLocaleUpperCase('tr-TR');
  if (!t || b === 'BOŞ' || /^[\d.,\s-]*$/.test(t)) return 'Toptan fiyatı boş';
  if (b.includes('KAPALI')) return 'Satışa kapalı';
  if (b.includes('PHASE')) return 'Phase-out';
  return t.charAt(0).toLocaleUpperCase('tr-TR') + t.slice(1).toLocaleLowerCase('tr-TR');
}
// ürünün teklife girecek toptanı ve net toptanı (maliyet): { toptan, maliyet, toptanTahmini, toptanNeden? }
// Net toptan = toptan − montaj fiyat farkı + lojistik: bütün kullanıcılara gelir (fiyat_taban), toptanın kendisi yalnız yetkiliye
// (fiyat_toptan). Toptanı olmayan üründe ikisi de tahmindir (perakende × oran).
// Özel fiyat listesindeki üründe (kampanyalı ürün, EX stok) taban listedeki fiyattır; toptan dinamik listeden, orada yoksa (EX,
// toptanı boş ürün) listedeki fiyat (veritabanının teklif anı kaydıyla aynı).
export function toptanAl(u, oran) {
  if (u && u.ozel && u.ozel.fiyat > 0) {
    return { toptan: u.toptan > 0 ? u.toptan : u.ozel.fiyat, maliyet: u.ozel.fiyat, toptanTahmini: false, toptanNeden: undefined };
  }
  if (u && !u.toptanYok && (u.toptan > 0 || u.maliyet > 0)) return { toptan: u.toptan > 0 ? u.toptan : undefined, maliyet: u.maliyet > 0 ? u.maliyet : u.toptan, toptanTahmini: false };
  const o = oran > 0 ? oran : toptanOrani();
  const t = Math.round(((u && u.perakende) || 0) * o);
  return { toptan: t, maliyet: t, toptanTahmini: true, toptanNeden: toptanNedenYaz(u && u.toptanYok) };
}
// kâr ve fiyat hesabının tabanı: teklif anındaki maliyet; yoksa (eski teklif) toptan
export const maliyetAl = (k) => (k.maliyet > 0 ? k.maliyet : (k.toptan || 0));

// ---------- hesap ----------
export function yuvarla(x, adim) {
  adim = adim || 1;
  return Math.floor((x + 1e-6) / adim) * adim;
}
// satırın birim satış fiyatı: maliyet + kâr teklifinde kayıtlı fiyat, perakende teklifinde perakende − iskonto
export function birimNet(kalem, adim) {
  if (kalem.fiyat > 0) return kalem.fiyat;
  const i = kalem.iskonto || 0;
  if (!i) return kalem.perakende;
  return yuvarla(kalem.perakende * (1 - i / 100), adim);
}
// Kampanya (BSH'nin bayiye ödediği hak ediş, TL) satır fiyatlarından sonra toplamdan düşülür, ek iskonto en son uygulanır.
// Satır fiyatı perakende teklifinde perakende − iskonto, maliyet + kâr teklifinde maliyet × (1 + kâr) (Şeref'in set hesabı:
// ürün fiyatları − hak ediş). Hak ediş bayiye geri döndüğü için gelire ve kâra eklenir. Kâr maliyete göre (eski tekliflerde toptana).
// siemens: düşülen kampanya tutarının Siemens'in ödediği kısmı (gelire ve kâra o girer). Set kampanyasında düşülen tutar set
// fiyatına inen farktır; Siemens'in ödediği (ör. 2'li LDA 4.000) bundan azsa gerisi mağazanın set indirimidir. Verilmezse kampanyanın tamamı.
export function hesapla(kalemler, ekIskonto, adim, kampanya = 0, maliyette = false, siemens = null) {
  let liste = 0, ara = 0, toptan = 0, maliyet = 0, tahmini = 0;
  const satirlar = kalemler.map((k) => {
    const birim = birimNet(k, adim);
    const toplam = birim * k.adet;
    liste += k.perakende * k.adet;
    ara += toplam;
    toptan += (k.toptan || 0) * k.adet;
    maliyet += maliyetAl(k) * k.adet;
    if (k.toptanTahmini) tahmini++;
    return { ...k, birim, toplam };
  });
  kampanya = Math.min(kampanya || 0, ara);
  const kampanyali = ara - kampanya;
  const genel = ekIskonto ? yuvarla(kampanyali * (1 - ekIskonto / 100), adim) : kampanyali;
  const sie = siemens == null ? kampanya : Math.max(0, Math.min(siemens, kampanya));
  const gelir = genel + sie;
  return {
    satirlar, liste, ara, kampanya, siemens: sie, kampanyali, genel, toptan, maliyet, tahmini, maliyette,
    satirIndirim: liste - ara,
    ekTutar: kampanyali - genel,
    indirim: liste - genel,
    indirimOran: liste ? (liste - genel) / liste : 0,
    kar: gelir - maliyet,
    karOran: gelir ? (gelir - maliyet) / gelir : 0,
    // maliyet + kâr teklifinde maliyete göre fark (eksi: maliyetin altında; bayinin primi hesapta yok)
    karUstu: maliyet > 0 ? (gelir - maliyet) / maliyet : 0,
  };
}
export const maliyetModu = (t) => !!t && t.fiyatModu === 'maliyet';
// kayıtlı teklifte kampanya tutarının Siemens'in ödediği kısmı: set kampanyalarında düşülen fark ile Siemens hak edişi ayrıdır
export const kampanyaSiemens = (t) => (t.kampanyaTutar || 0)
  - (t.kampanyalar || []).reduce((a, x) => a + (x.tur === 'set' ? Math.max(0, (x.hakedis || 0) - (x.siemens || 0)) : 0), 0);
export const teklifHesap = (t, adim) => hesapla(t.kalemler, t.ekIskonto, adim, t.kampanyaTutar || 0, maliyetModu(t), kampanyaSiemens(t));
// Maliyet + kâr: her kampanyanın hak edişi kampanyadaki ürünlere maliyetleriyle orantılı dağıtılır (kod → toplam TL).
export function hakedisPaylari(kalemler, uygulanan) {
  const bul = new Map(kalemler.map((x) => [x.kod, x]));
  const m = (kod) => (bul.has(kod) ? maliyetAl(bul.get(kod)) : 0);
  const pay = {};
  for (const k of uygulanan || []) {
    const kodlar = (k.kodlar || []).filter((c) => bul.has(c));
    if (!(k.hakedis > 0) || !kodlar.length) continue;
    const toplam = kodlar.reduce((a, c) => a + m(c), 0);
    for (const c of kodlar) pay[c] = (pay[c] || 0) + (toplam > 0 ? k.hakedis * m(c) / toplam : k.hakedis / kodlar.length);
  }
  return pay;
}
// Net toptan teklifi (Şeref, 2 Ara 2026: "bütün fiyatlar toptan %0 ile gelsin, iskontoyu arkadaşlar girsin, en çok %10"):
// satır fiyatı = net toptan × (1 − iskonto), aşağı yuvarlanır; kampanya hak edişi toplamdan, ek iskonto en son düşülür (hesapla).
// Sınır kullanıcının iskonto sınırıdır (Yönetim → Kullanıcılar), üstü yönetici onayına gider. 1 Ara'daki ara sürümde satırda kâr
// yazılıydı (−10 = %10 iskonto): o kalemler iskontoya çevrilir. hakedisPay: hak edişin ürüne düşen adet başı payı (net toptanla
// orantılı), yalnız şubeler arası fiyat karşılaştırması ve eşitleme için.
export const maliyetIskontosu = (x) => (x.kar != null && !(x.iskonto > 0) ? -x.kar : (x.iskonto || 0));
export function fiyatla(kalemler, uygulanan, adim) {
  const pay = hakedisPaylari(kalemler, uygulanan);
  return kalemler.map(({ kar, ...x }) => {
    const iskonto = maliyetIskontosu({ ...x, kar });
    const taban = maliyetAl(x) > 0 ? maliyetAl(x) : x.perakende; // net toptanı hiç yoksa liste fiyatı
    return { ...x, iskonto, hakedisPay: (pay[x.kod] || 0) / (x.adet || 1), taban, fiyat: Math.max(adim || 1, yuvarla(taban * (1 - iskonto / 100), adim)) };
  });
}
// istenen birim fiyata en yakın (altına inmeyen) iskonto: başka şubenin fiyatına eşitlemek için
export const iskontoBul = (taban, hedef) => (taban > 0 ? Math.min(60, Math.max(0, Math.floor((1 - hedef / taban) * 10000 + 1e-6) / 100)) : 0);
// kampanya indiriminin bir ürüne düşen payı (adet başına): perakende teklifinde fiyatıyla, maliyet + kâr teklifinde maliyetiyle orantılı
export function kampanyaPayi(teklif, kod, adim) {
  const kalem = teklif.kalemler.find((y) => y.kod === kod);
  if (!kalem) return 0;
  if (maliyetModu(teklif)) return (hakedisPaylari(teklif.kalemler, teklif.kampanyalar)[kod] || 0) / (kalem.adet || 1);
  let pay = 0;
  for (const k of teklif.kampanyalar || []) {
    if (!k.hakedis || !(k.kodlar || []).length) continue;
    const toplam = k.kodlar.reduce((a, c) => { const x = teklif.kalemler.find((y) => y.kod === c); return a + (x ? birimNet(x, adim) : 0); }, 0);
    if (!toplam) continue;
    pay += k.kodlar.filter((c) => c === kod).length * k.hakedis * birimNet(kalem, adim) / toplam;
  }
  return pay / kalem.adet;
}
// Toplamdan indirim (ek iskonto, elle toplam) özel fiyatlı satıra yansımaz (Şeref, 5 Ara 2026: "Totale uygulanan iskonto özel
// fiyata yansımaması lazım"; v28). Toplam her yerde ekIskonto ile hesaplanır (müşteri sayfası da): bu tekliflerde ekIskonto, özel
// fiyatlılar hariç tutardan verilen indirimin bütün ara toplama oranıdır; satırlara düşen yüzde ekOzelsiz'dir (özel fiyatlı satıra 0).
// ekOzelsiz yazılı olmayan (eski ya da özel fiyatlı ürünü olmayan) teklifte ek iskonto her satıra aynı oranda düşer.
// Set fiyatıyla satılan ürün (satırda set: <set kodu>) da özel fiyatlı gibidir: iskonto yok, toplamdan indirim yansımaz (v31). Özel
// fiyat yalnız net toptan teklifinde geçerlidir (perakende teklifinde özel listeli satır sıradan satırdır); set iki yöntemde de sabittir.
// sabit fiyatlı satır (liste 'sabit') iki yöntemde de kilitlidir; diğer özel fiyatlar yalnız net toptan teklifinde
export const satirSabit = (x, maliyetli) => !!(x && (x.set || x.liste === 'sabit' || (maliyetli && x.liste)));
export const satirEki = (t, x) => (t && t.ekOzelsiz != null ? (satirSabit(x, maliyetModu(t)) ? 0 : t.ekOzelsiz) : (t && t.ekIskonto) || 0);
// toplamdan indirimin tabanı: ara toplamdan (kampanyalar düşülmüş) özel fiyatlı ve set fiyatlı satırlar, kendi kampanya paylarıyla
// çıkarılır. t: { kalemler, kampanyalar, fiyatModu } (set satırlarının payı set farkıdır: set satırları toplamı set fiyatına iner)
export const ozelsizTaban = (t, kampanyali, adim) => Math.max(0, kampanyali
  - t.kalemler.reduce((a, x) => a + (satirSabit(x, maliyetModu(t)) ? (birimNet(x, adim) - kampanyaPayi(t, x.kod, adim)) * x.adet : 0), 0));
// satırın kampanya ve ek iskonto dahil birim fiyatı (şubeler arası karşılaştırma için)
export const efektifBirim = (teklif, kalem, adim) => (birimNet(kalem, adim) - kampanyaPayi(teklif, kalem.kod, adim)) * (1 - satirEki(teklif, kalem) / 100);
export const toplamIskonto = (i, e) => (1 - (1 - (i || 0) / 100) * (1 - (e || 0) / 100)) * 100;

// ---------- depolama: Supabase ortak veritabanı ----------
// Uygulama bellekteki `db` nesnesiyle çalışır (ekranlar bu yapıyı okur). Girişten sonra veriler Supabase'ten gelir;
// `degistir` ile yapılan her değişikliğin farkı bulunur ve arka planda sunucuya yazılır. Başka kullanıcıların
// değişiklikleri 30 saniyede bir ve sekmeye dönüldüğünde çekilir. Müşterinin adı ve telefonu ayrı tabloda durur;
// başka şubenin müşterisi tarayıcıya hiç gelmez (veritabanı kuralları, supabase/kurulum.sql).
const SURUM = 8;
// fiyatModu: 'maliyet' = teklif fiyatı net toptan − iskonto (Şeref, 2 Ara 2026); 'perakende' = perakende − iskonto (eski yöntem).
// maliyetIskonto: net toptan teklifinde yeni ürüne uygulanan iskonto (Şeref: %0). varsayilanIskonto: perakende yönteminde.
const VARSAYILAN_AYAR = { varsayilanIskonto: 5, yuvarlama: 10, gecerlilikGun: 7, cakismaGun: 30, kdvNotu: 'Fiyatlara KDV dahildir.', merkezTel: MERKEZ_TEL, waTel: '', toptanOran: TOPTAN_ORAN,
  fiyatModu: 'maliyet', maliyetIskonto: 0 };
// Teklif geçerlilik seçenekleri (gün; Şeref, 3 Ara 2026: 1-3-7-10-15, 30 gün yok). Ayardaki varsayılan listede yoksa
// (ör. eskiden girilmiş 30) en yakın seçeneğe çekilir; eşitlikte uzun olan.
export const GECERLILIK_GUNLERI = [1, 3, 7, 10, 15];
export const gecerlilikGunu = (g) => {
  const n = Number(g);
  if (!(n > 0)) return VARSAYILAN_AYAR.gecerlilikGun;
  return GECERLILIK_GUNLERI.reduce((en, x) => (Math.abs(x - n) < Math.abs(en - n) || (Math.abs(x - n) === Math.abs(en - n) && x > en) ? x : en));
};
// Fiyat listesi her ay yenilenir; bir ayın fiyatları o ayın son günü 23.59'a kadar geçerlidir (Şeref, 3 Ara 2026).
// fiyatAyi: tarihin ayı (yıl × 12 + ay, yerel saat); aySonu: tarihin ayının son günü 23.59.59 (yerel saat, ISO).
export const fiyatAyi = (iso) => { const d = new Date(iso); return d.getFullYear() * 12 + d.getMonth(); };
export const aySonu = (iso) => { const d = new Date(iso); return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59).toISOString(); };
// teklifin bitişi: oluşturma + seçilen gün, en geç oluşturulduğu ayın son günü 23.59
export function teklifBitisi(olusturma, gun) {
  const t = new Date(olusturma); t.setDate(t.getDate() + Number(gun));
  const son = aySonu(olusturma);
  return t.toISOString() < son ? t.toISOString() : son;
}
let sb = null;
let db = null;
let anlik = null;          // sunucudaki son bilinen hal; fark bu hale göre bulunur
let sonTeklif = null;      // en son çekilen değişikliğin sunucu zamanı
let sonMusteri = null;
let sonToptan = null;      // teklif toptanı (teklif_toptan) için son çekilen zaman
let kuyruk = Promise.resolve();
let yenileme = null;
const dinleyiciler = new Set();
let surum = 0; // her değişiklikte artar; abone olmadan önce gelen haber kaçmasın diye
const haber = () => { surum++; dinleyiciler.forEach((f) => f()); };
let hataYaz = (m) => console.warn(m);
export function hataBildirici(f) { hataYaz = f; }

// liste bilgisi: katalog.js'in listesi; yönetici uygulamadan yeni liste yükleyince fiyat_listesi ayarından gelir (v44)
const varsayilanSurum = () => ({ ad: 'Aralık 2026 dinamik liste', tarih: '2026-12-01T12:00:00.000Z', yukleyen: 'Saturday Online', adet: DEMO_KATALOG.filter((u) => u.perakende && !u.pasif).length, kaynak: '2026 Aralık dinamik fiyat listesi · görseller Siemens TR' });
function bosDb() {
  return {
    surum: SURUM, oturum: null, yukleniyor: false, onayBekliyor: false, baglantiYok: false,
    kullanicilar: [], teklifler: [], kampanyalar: varsayilanKampanyalar(), ayarlar: { ...VARSAYILAN_AYAR },
    katalog: {
      urunler: DEMO_KATALOG.map((u) => ({ ...u })),
      toptanOrnek: true, // gerçek toptan girişten sonra veritabanından gelir (yalnız yetkiliye); gelene kadar listede toptan yok
      surum: varsayilanSurum(),
      gecmis: [], dinamik: { url: '', son: null },
    },
    taksitSatir: null, // yöneticinin girdiği kart oranları (ayar 'taksit'); yoksa js/taksit.js
  };
}

// kullanıcı adı: küçük harf, Türkçe harfler sadeleşir (Özgür → ozgur), boşluk ve işaret atılır
export const kullaniciAdi = (s) => trKucuk(s).replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]/g, '');

// sunucu satırı ↔ uygulama nesnesi
const profilKullanici = (p) => ({
  id: p.id, kullanici: p.kullanici, ad: p.ad || p.kullanici, unvan: p.unvan, sube: p.sube, rol: p.rol, tel: p.tel || '',
  pasif: !!p.pasif, onayli: !!p.onayli, yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10, ...(p.yetki || {}) },
});
const profilSatir = (u) => ({ ad: u.ad, unvan: u.unvan, sube: u.sube, tel: u.tel || '', pasif: !!u.pasif, onayli: !!u.onayli, yetki: u.yetki });
// teklif anındaki toptan ve maliyeti kaleme işler (veritabanının yazdığı değer gerçektir: kalem başka biri eklerken tahmini
// işaretlendiyse de düzelir). Maliyeti kaydedilmemiş eski teklifte maliyet yoktur; kâr toptana göre hesaplanır.
const toptanIsle = (x, tm, mm) => (tm && tm[x.kod] > 0
  ? { ...x, toptan: tm[x.kod], maliyet: mm && mm[x.kod] > 0 ? mm[x.kod] : undefined, toptanTahmini: false, toptanNeden: undefined }
  : { ...x, toptan: undefined, maliyet: undefined });
function teklifKur(r, m, tp) {
  const veri = r.veri || {};
  return {
    ...veri, id: r.id, no: r.id, sube: r.sube, kullaniciId: r.kullanici_id, durum: r.durum, olusturma: r.olusturma,
    // teklif anındaki toptan ve maliyet yalnız toptan yetkilisine gelir (teklif_toptan)
    kalemler: (veri.kalemler || []).map((x) => toptanIsle(x, tp && tp.kalemler, tp && tp.maliyetler)),
    musteri: m ? { ad: m.ad, tel: m.tel, telNorm: m.tel_norm, adNorm: m.ad_norm } : { ad: '', tel: '', telNorm: '', adNorm: '', gizli: true },
    linkAnahtar: m ? m.link_anahtar : null,
  };
}
function teklifSatir(t) {
  const { id, no, sube, kullaniciId, durum, olusturma, musteri, linkAnahtar, ...veri } = t;
  // toptan ve maliyet teklif satırına yazılmaz (şubeler birbirinin teklifini görür): teklif_toptan tablosunda, yalnız toptan yetkilisi okur
  if (Array.isArray(veri.kalemler)) veri.kalemler = veri.kalemler.map(({ toptan, maliyet, hakedisPay, taban, ...x }) => x);
  return { id, sube, kullanici_id: kullaniciId, durum, olusturma, veri };
}
// teklif toptanını veritabanı yazar (kayıt anında, tetikleyiciyle); tarayıcı yalnız okur. Bellekteki hali yeniden kurmak için:
const toptanSatir = (t) => {
  const ks = (t.kalemler || []).filter((x) => x.toptan > 0 && !x.toptanTahmini);
  return { teklif_id: t.id, sube: t.sube, kalemler: Object.fromEntries(ks.map((x) => [x.kod, x.toptan])), maliyetler: Object.fromEntries(ks.filter((x) => x.maliyet > 0).map((x) => [x.kod, x.maliyet])) };
};
// veritabanındaki kuralla aynı: yönetici ya da "Toptan fiyatı ve kârı görsün" açık
const toptanYetkili = (p) => !!p && (p.rol === 'yonetici' || !!(p.yetki && p.yetki.toptanGor === true));
// gerçek toptan (fiyat_toptan) yalnız yetkiliye gelir; gelmezse listede toptan yoktur, perakende × oranla tahmin edilir
// maliyet = toptan − montaj fiyat farkı + lojistik (kuruşlu)
function fiyatToptanUygula(d, satirlar) {
  if (!satirlar.length) return;
  const m = new Map(satirlar.map((r) => [r.kod, r]));
  for (const u of d.katalog.urunler) {
    const r = m.get(u.kod);
    const t = r ? Number(r.toptan) : 0;
    u.toptan = t > 0 ? t : null;
    u.maliyet = t > 0 ? Math.round((t - Number(r.montaj_ff || 0) + Number(r.lojistik || 0)) * 100) / 100 : null;
  }
  d.katalog.toptanOrnek = false;
  d.katalog.tabanVar = true;
}
// net toptan bütün onaylı kullanıcılara: toptanı göremeyen satış danışmanı da fiyatı net toptandan kurar
function tabanUygula(d, satirlar) {
  if (!satirlar.length) return;
  const m = new Map(satirlar.map((r) => [r.kod, Number(r.taban)]));
  for (const u of d.katalog.urunler) { const v = m.get(u.kod); if (v > 0 && !(u.maliyet > 0)) u.maliyet = Math.round(v * 100) / 100; }
  d.katalog.tabanVar = true;
}
// veritabanında henüz yoksa (eski kurulum) boş döner; o zaman toptanı göremeyen kullanıcı perakende yöntemiyle çalışır
async function tabanCek() {
  try { const { data, error } = await sb.rpc('fiyat_taban'); return error ? [] : (data || []); } catch (e) { return []; }
}
// Aylık liste fiyatı (v44, urun_fiyat): yönetici Şeref'in dinamik listesini uygulamadan yükler (yukle.js, liste.js). Tablo doluysa
// katalog.js'teki perakendenin yerine geçer: listedeki ürün açılır (perakende ve "toptan yok" durumu listeden), listede olmayan dinamik
// ürün pasifleşir, listede olup katalogda olmayan ürün kodu ve ürün grubuyla eklenir (görselsiz). Setin perakendesi parçalarından
// yeniden toplanır; parçası listede yoksa set pasifleşir. Tablo boşsa ya da yoksa (eski kurulum) katalog.js geçer.
async function urunFiyatCek() {
  try { return await hepsiniCek(() => sb.from('urun_fiyat').select('kod,perakende,kategori,toptan_yok').order('kod')); } catch (e) { return []; }
}
function urunFiyatUygula(d, satirlar) {
  if (!satirlar || !satirlar.length) return;
  const urunler = d.katalog.urunler;
  const m = new Map(satirlar.map((r) => [r.kod, r]));
  const bul = new Map(urunler.map((u) => [u.kod, u]));
  for (const u of urunler) {
    if (u.kategori === 'Set') continue;
    const r = m.get(u.kod);
    if (r && Number(r.perakende) > 0) {
      u.perakende = Number(r.perakende);
      if (r.toptan_yok) u.toptanYok = r.toptan_yok; else delete u.toptanYok;
      delete u.pasif;
    } else if (u.kaynak === 'dinamik') { u.perakende = null; u.pasif = true; delete u.toptanYok; }
  }
  for (const r of satirlar) {
    if (bul.has(r.kod) || !(Number(r.perakende) > 0)) continue;
    const kategori = r.kategori && r.kategori !== 'Diğer' ? r.kategori : kategoriTahmin(r.kod);
    const u = { kod: r.kod, ad: kategori !== 'Diğer' ? kategori : r.kod, kategori, seri: '', gorsel: null, ozellik: [], oneCikan: [], kaynak: 'liste', perakende: Number(r.perakende), toptan: null };
    if (r.toptan_yok) u.toptanYok = r.toptan_yok;
    urunler.push(u); bul.set(u.kod, u);
  }
  for (const u of urunler) {
    if (u.kategori !== 'Set' || !(u.parcalar || []).length) continue;
    const p = u.parcalar.map((kod) => bul.get(kod));
    if (p.every((x) => x && x.perakende > 0 && !x.pasif)) { u.perakende = p.reduce((a, x) => a + x.perakende, 0); delete u.pasif; } else { u.perakende = null; u.pasif = true; }
  }
}
// Özel fiyat listeleri (Şeref'in dinamik listesindeki "KAHVE SÜPÜRGE KAMP" ve "EX Liste" sayfaları, FİYAT TEKLİF ET sayfasının alt
// bloğundaki tekli özel fiyatlar; her ay toptanla yüklenir,
// bütün onaylı kullanıcılar okur). Tablo yoksa (eski kurulum) boş döner.
async function ozelCek() {
  try { return await hepsiniCek(() => sb.from('ozel_fiyat').select('*').order('kod')); } catch (e) { return []; }
}
// Kampanyalı ürün kendi koduyla kalır, teklif fiyatı kampanyalı fiyattan kurulur (katalogda pasifse açılır). EX listesindeki ürün
// ayrı bir üründür ("<kod>-EX"): ad, görsel ve özellikler asıl üründen, fiyat, liste fiyatı ve stok EX listesinden.
// Kampanyalı ve EX ürün başka kampanyaya (hak ediş, hediye, çek) girmez, kampanya eşiğine sayılmaz (kampanyaHesapla); kahve makinesi
// kampanyasına özel fiyatlı hiçbir ürün (dinamik dahil) girmez (yuvası ozelHaric). Özel fiyatlı satırın iskontosu kilitlidir, toplamdan indirim ona yansımaz (v28, satirEki).
// Dinamik listedeki özel fiyat (liste 'dinamik', "Özel fiyat"; Şeref, 4 Ara 2026: "dinamikte alt kısımda özel fiyatı olan bu özel
// fiyattan çıksın"): ürün kendi koduyla kalır, teklif fiyatı bu fiyattan kurulur (toptanı listeden kalkmış ürün de, ör. KG86PAXB0N),
// ama ikili kampanyalara, eşiğe ve çeke girer: Şeref'in set fiyatları özel fiyatlar − hak ediştir (9 kg çamaşır + kurutma seti: iki özel fiyat − 8.000 hak ediş).
// Sabit fiyat (liste 'sabit', "Sabit fiyat"; Şeref, 9 Ara 2026, Rota klimalar: "nakit en dip ve değiştirilemez fiyat, taksit oranları
// aynı"): ürün kendi koduyla (katalogda yoksa satırdaki ad ve kategoriyle) açılır, teklif fiyatı bu fiyattır. İki fiyat yönteminde de
// iskonto girilmez, ek iskonto ve elle tutar yansımaz (satirSabit), kampanyaya ve eşiğe girmez (kampanyaDisi); taksit her zamanki
// oranlarla bu nakit fiyattan hesaplanır. Aylık yükleme bu satırları silmez (sabit_fiyat.py ile yönetilir).
// Siemens online taksitli fiyat (liste 'online'; Şeref, 12 Ara 2026, kahve-süpürge listesinin yeşil sütunu: "Siemens online taksitli",
// "Bonus 8 taksit diğer kartlar 5 taksit"): kampanyalı ürün gibi kurulur (fiyat bu fiyattan, iskontosuz; kampanyaya ve eşiğe girmez).
// Net toptan teklifinde müşteriye "Siemens online taksitli" yazar; bu ürünlerin taksiti mağazanın banka oranlarıyla hesaplanmaz,
// ödeme tablosu bu ürünler hariç tutarı gösterir (onlineTutari, musteri.js TaksitTablosu).
function ozelUygula(d, satirlar) {
  const urunler = d.katalog.urunler;
  const bul = new Map(urunler.map((u) => [u.kod, u]));
  const sayi_ = (v) => (v == null || v === '' ? null : Number(v));
  for (const r of satirlar) {
    const fiyat = sayi_(r.fiyat);
    if (!(fiyat > 0) || !r.kod) continue;
    const per = sayi_(r.perakende) > 0 ? sayi_(r.perakende) : null;
    const ozel = { liste: r.liste, fiyat, adet: sayi_(r.adet), web: sayi_(r.web) > 0 ? sayi_(r.web) : null, aciklama: r.aciklama || '', ay: r.ay || '',
      kod: r.kod, perakende: per, elle: !!r.elle, degistiren: r.degistiren || '', guncelleme: r.guncelleme || '' };
    if (r.liste === 'kampanya' || r.liste === 'dinamik' || r.liste === 'sabit' || r.liste === 'online') {
      let u = bul.get(r.kod);
      if (!u) {
        u = { kod: r.kod, ad: r.ad || r.kod, kategori: r.kategori || kategoriTahmin(r.kod), seri: '', gorsel: null, ozellik: [], oneCikan: [], kaynak: 'ozel', perakende: null, toptan: null };
        urunler.push(u); bul.set(u.kod, u);
      }
      if (!('katalogPerakende' in u)) u.katalogPerakende = u.perakende > 0 ? u.perakende : null; // yönetici ekranındaki uyarılar için
      u.ozel = ozel;
      // sabit fiyat liste fiyatıdır da: perakende yönteminde de teklif bu fiyattan (iskontosuz) çıkar, katalogdaki perakende kullanılmaz
      if (r.liste === 'sabit') u.perakende = fiyat;
      else if (!(u.perakende > 0)) u.perakende = per || fiyat;
      delete u.pasif;
    } else if (r.liste === 'ex') {
      const asil = bul.get(r.urun_kod) || {};
      const u = { kod: r.kod, asilKod: r.urun_kod, ad: asil.ad || r.ad || r.urun_kod, kategori: asil.kategori || r.kategori || kategoriTahmin(r.urun_kod),
        seri: asil.seri || '', gorsel: asil.gorsel || null, ozellik: asil.ozellik || [], oneCikan: asil.oneCikan || [], kaynak: 'ozel',
        perakende: per || (asil.perakende > 0 ? asil.perakende : fiyat), toptan: null, maliyet: fiyat, ozel };
      if (bul.has(u.kod)) Object.assign(bul.get(u.kod), u); else { urunler.push(u); bul.set(u.kod, u); }
    } else if (r.liste === 'set') {
      // hazır setin kendi fiyatı (liste 'set', kod = katalogdaki set kodu; Şeref, 8 Ara 2026). Set katalogda yoksa ya da parçası
      // eksikse fiyat kullanılmaz. Fiyat yalnız veritabanında: herkese açık katalogda set fiyatı yok.
      const u = bul.get(r.kod);
      if (u && u.kategori === 'Set' && (u.parcalar || []).length >= 2) { u.setFiyat = fiyat; u.setAy = r.ay || ''; u.setOzel = ozel; }
    }
  }
  d.katalog.ozelVar = urunler.some((u) => u.ozel);
}
// teklif satırının özel fiyat listesi (kampanya, online, ex, dinamik, sabit) ya da undefined: satıra yazılır, müşteri linki ve teklif ekranı bunu gösterir
export const ozelListe = (u) => (u && u.ozel ? u.ozel.liste : undefined);
// görsel ve ad için ürün: EX satırı ("<kod>-EX") listeden kalkmışsa asıl ürün
export const urunGorunum = (kod) => urunBul(kod) || (/-EX$/.test(String(kod)) ? urunBul(String(kod).slice(0, -3)) : undefined);
// satır özel fiyatlı mı: satıra yazılmış liste (teklif anı) ya da ürünün bugünkü listesi
// teklif satırı özel fiyatlı mı: satırın kendi işaretine bakılır (ürün sonradan listeye girdiyse eski satır net toptanla kalır)
export const ozelSatirMi = (x) => !!(x && x.liste);
// kampanyaya girmeyen özel liste: kampanyalı ürün, Siemens online taksitli ürün, EX stok ve sabit fiyat (dinamik listedeki özel
// fiyatlı ürün kampanyaya girer)
export const kampanyaDisi = (liste) => liste === 'kampanya' || liste === 'online' || liste === 'ex' || liste === 'sabit';
// Siemens online taksitli satırların tutarı (yalnız net toptan teklifinde; perakende teklifinde özel liste kullanılmaz). Bu satırlar
// kilitli olduğundan (satirSabit) ek iskonto ve elle toplam onlara yansımaz: tutarları genel toplamın içinde aynen durur.
export const ONLINE_TAKSIT = 'Bonus kartlara 8, diğer kartlara 5 taksit';
export const onlineTutari = (satirlar, maliyetli) => (maliyetli ? (satirlar || []).reduce((a, s) => a + (s.liste === 'online' ? s.toplam : 0), 0) : 0);
// teklif toptanı kaydı olmayan kalemler (eski teklif ya da toptan yetkisi olmayan birinin eklediği ürün): güncel listeden
function toptanTamamla(d) {
  const bul = new Map(d.katalog.urunler.map((u) => [u.kod, u]));
  const oran = d.ayarlar.toptanOran > 0 ? d.ayarlar.toptanOran : TOPTAN_ORAN;
  for (const t of d.teklifler) {
    if (!(t.kalemler || []).some((x) => !(x.toptan > 0))) continue;
    t.kalemler = t.kalemler.map((x) => (x.toptan > 0 ? x : { ...x, ...toptanAl(bul.get(x.kod) || { perakende: x.perakende }, oran) }));
  }
}
const musteriSatir = (t) => ({
  teklif_id: t.id, sube: t.sube, ad: t.musteri.ad || '', tel: t.musteri.tel || '',
  tel_norm: telNorm(t.musteri.tel), ad_norm: adNorm(t.musteri.ad), link_anahtar: t.linkAnahtar,
});
const musteriYerel = (t) => ({ teklif_id: t.id, ad: t.musteri.ad, tel: t.musteri.tel, tel_norm: t.musteri.telNorm, ad_norm: t.musteri.adNorm, link_anahtar: t.linkAnahtar });
function anlikAl(d) {
  return {
    teklif: new Map(d.teklifler.map((t) => [t.id, JSON.stringify(teklifSatir(t))])),
    musteri: new Map(d.teklifler.filter((t) => !t.musteri.gizli).map((t) => [t.id, JSON.stringify(musteriSatir(t))])),
    profil: new Map(d.kullanicilar.map((u) => [u.id, JSON.stringify(profilSatir(u))])),
    ayarlar: JSON.stringify(d.ayarlar),
    kampanyalar: JSON.stringify(d.kampanyalar),
  };
}
// müşteri linkinin anahtarı: 12 harf/rakam (62^12 ≈ 3·10^21 olasılık, tahmin edilemez; link kısa kalır)
const ALFABE = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function yeniAnahtar() {
  let s = '';
  while (s.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 12) s += ALFABE[b % 62];
  return s;
}
const enGec = (satirlar, once) => satirlar.reduce((a, r) => (!a || r.guncelleme > a ? r.guncelleme : a), once || null);
// aynı anda kaydedilen iki işlemden geç biteni kaçmasın: değişiklikler 10 sn geriden istenir (tekrar gelen satır aynen yazılır)
const geriden = (s) => { const z = Date.parse(s); return Number.isNaN(z) ? s : new Date(z - 10000).toISOString(); };
const yaz = async (s) => { const { error } = await s; if (error) throw error; };
// Supabase bir istekte en çok 1000 satır döndürür: sayfa sayfa çek
async function hepsiniCek(sorgu) {
  const sonuc = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sorgu().range(i, i + 999);
    if (error) throw error;
    sonuc.push(...data);
    if (data.length < 1000) return sonuc;
  }
}
// tam: bütün ayar satırları (açılış ve 30 saniyelik yenileme); kart oranları satırı silinmişse uygulamayla gelen oranlar geçer
function ayarlariUygula(d, satirlar, tam = false) {
  if (tam) d.taksitSatir = null;
  for (const a of satirlar) {
    if (a.anahtar === 'ayarlar' && a.deger) d.ayarlar = { ...VARSAYILAN_AYAR, ...a.deger };
    else if (a.anahtar === 'kampanyalar' && Array.isArray(a.deger)) d.kampanyalar = a.deger;
    // yönetici fiyat değiştirince (ozel_fiyat_kaydet, ozel_fiyat_sil) yenilenir; açık uygulamalar fiyatları yeniden okur (deltaCek)
    else if (a.anahtar === 'fiyat_surum' && a.deger) d.fiyatSurum = String(a.deger.zaman || '');
    // yüklenen aylık liste (v44, fiyat_listesi_yukle); ilk yükleme geri alınınca boşalır, katalog.js'in listesi geçer
    else if (a.anahtar === 'fiyat_listesi') {
      const v = a.deger || {};
      d.katalog.surum = v.ad ? { ad: v.ad, tarih: v.zaman, yukleyen: v.yukleyen || '', adet: v.urun, kaynak: v.dosya || '', ay: v.ay || '' } : varsayilanSurum();
    }
    // kart oranları (v45, taksit_kaydet)
    else if (a.anahtar === 'taksit') d.taksitSatir = a.deger && typeof a.deger === 'object' ? a.deger : null;
  }
}
// fiyatlar: aylık liste fiyatı, toptan (yalnız yetkiliye gelir), net toptan (bütün onaylılara) ve özel fiyat listeleri. Katalog her
// seferinde katalog.js'den baştan kurulur: kaldırılan özel fiyat ürünün üstünde kalmasın.
const fiyatlariCek = () => Promise.all([
  hepsiniCek(() => sb.from('fiyat_toptan').select('kod,toptan,montaj_ff,lojistik').order('kod')), tabanCek(), ozelCek(), urunFiyatCek(),
]);
function fiyatlariKur(d, [ft, tb, oz, uf]) {
  d.katalog.urunler = DEMO_KATALOG.map((u) => ({ ...u }));
  d.katalog.toptanOrnek = true;
  d.katalog.tabanVar = false;
  urunFiyatUygula(d, uf);
  fiyatToptanUygula(d, ft);
  tabanUygula(d, tb);
  ozelUygula(d, oz);
}
// yönetici fiyat girişi (v43): veritabanı işlevleri yalnız yöneticiye açıktır, tutarı ve kodu denetler, her değişikliği fiyat_islem'e
// yazar. p: {kod | urun_kod, liste, fiyat, perakende?, web?, adet?, ad?, kategori?, aciklama?}; verilmeyen alan eski değerinde kalır.
// Sonuç {satir} ya da {hata}; başarılıysa fiyatlar yeniden okunur ve katalog baştan kurulur.
// tam: liste yükleme ve geri alma tekliflerin toptanını da değiştirir; ardından teklifler de yeniden okunur
const fiyatIslemi = (ad, arg, tam = false) => new Promise((ok) => {
  if (!sb || !db || !db.oturum) { ok({ hata: 'Bağlantı yok' }); return; }
  kuyrugaEkle(async () => {
    try {
      const { data, error } = await sb.rpc(ad, arg);
      if (error) throw error;
      const [fy, fs] = await Promise.all([fiyatlariCek(), sb.from('ayar').select('*').in('anahtar', ['fiyat_surum', 'fiyat_listesi'])]);
      fiyatlariKur(db, fy);
      if (fs && fs.data) ayarlariUygula(db, fs.data); // yeni fiyat sürümü: açık sayfa aynı değişikliği ikinci kez çekmesin
      if (tam) { try { await deltaCek(); } catch (e) { /* teklifler bir sonraki yenilemede (30 sn) gelir */ } }
      haber();
      ok({ satir: data });
    } catch (e) { ok({ hata: (e && e.message) || String(e) }); }
  });
});
export const ozelFiyatKaydet = (p) => fiyatIslemi('ozel_fiyat_kaydet', { p });
export const ozelFiyatSil = (kod) => fiyatIslemi('ozel_fiyat_sil', { p_kod: kod });
// aylık liste yükleme (v44, yalnız yönetici): önizleme için şu anki hal. liste: şu anki liste fiyatları (henüz yükleme yoksa
// katalog.js'teki dinamik liste), toptan, özel fiyat satırları, katalogdaki kodlar ve son yükleme (geri almak için)
export async function fiyatListesiDurum() {
  if (!sb || !db || !db.oturum) throw new Error('Bağlantı yok');
  const [oz, ft, uf, yd] = await Promise.all([
    hepsiniCek(() => sb.from('ozel_fiyat').select('*').order('kod')),
    hepsiniCek(() => sb.from('fiyat_toptan').select('kod,toptan').order('kod')),
    hepsiniCek(() => sb.from('urun_fiyat').select('kod,perakende').order('kod')),
    sb.from('fiyat_yedek').select('id,zaman,kullanici,tur,dosya,ay,geri_alindi,geri_alan').order('id', { ascending: false }).limit(1),
  ]);
  if (yd.error) throw yd.error;
  return {
    ozel: oz, toptan: ft,
    liste: uf.length ? uf : DEMO_KATALOG.filter((u) => u.kaynak === 'dinamik' && u.perakende > 0).map((u) => ({ kod: u.kod, perakende: u.perakende })),
    katalog: new Set(DEMO_KATALOG.map((u) => u.kod)),
    sonYukleme: (yd.data || [])[0] || null,
  };
}
// p: liste.js yukleVerisi; sonuç {satir: {yedek, urun, toptan, ozel, korunan, teklif}} ya da {hata}
export const fiyatListesiYukle = (p) => fiyatIslemi('fiyat_listesi_yukle', { p }, true);
// yalnız son yükleme, bir kez: fiyatlar yüklemeden önceki haline döner
export const fiyatListesiGeri = (id) => fiyatIslemi('fiyat_listesi_geri', { p_id: id }, true);
// ---------- kart oranları (v45) ----------
// Taksit ve tek çekim oranları yöneticinin girdiği ayar 'taksit' satırından gelir (Yönetim → Kart oranları, taksit_kaydet); satır yoksa
// js/taksit.js (uygulamayla gelen son oranlar). Biçim: { ay, tekCekim, debit?, programlar: [{ ad, banka, tek?, oranlar: { n: oran } }] };
// satırda ayrıca zaman, yukleyen, kaynak ve onceki (bir adım geri, taksit_geri) durur. Müşteri sayfası oranları musteri_paket'ten
// alır ('tk'). Kaydedilmiş satışlar kartla çekilen tutarı tutar: oran değişince eski satışlar değişmez.
export const TAKSIT_VARSAYILAN = TAKSIT;
const oranMi = (x, alt, ust) => typeof x === 'number' && Number.isFinite(x) && x >= alt && x < ust;
// bozuk ya da eksik oran tablosu kullanılmaz (müşteri sayfası ve tutar hesabı bozulmasın)
export function taksitGecerli(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.programlar) || !t.programlar.length || !oranMi(t.tekCekim, 0, 0.2)) return false;
  if (t.debit != null && !oranMi(t.debit, 0, 0.05)) return false;
  return t.programlar.every((p) => p && typeof p.ad === 'string' && p.ad !== '' && (p.tek == null || oranMi(p.tek, 0, 0.2))
    && p.oranlar && typeof p.oranlar === 'object' && !Array.isArray(p.oranlar)
    && Object.entries(p.oranlar).every(([n, v]) => /^\d{1,2}$/.test(n) && Number(n) >= 2 && oranMi(v, 0, 0.5)));
}
export const taksitOranlari = () => (db && taksitGecerli(db.taksitSatir) ? db.taksitSatir : TAKSIT);
// kayıt ve geri alma: sonuç {satir} ya da {hata}; ardından satır yeniden okunur, açık sayfa hemen yeni oranlarla hesaplar
const taksitIslemi = (ad, arg) => new Promise((ok) => {
  if (!sb || !db || !db.oturum) { ok({ hata: 'Bağlantı yok' }); return; }
  kuyrugaEkle(async () => {
    try {
      const { data, error } = await sb.rpc(ad, arg);
      if (error) throw error;
      const s = await sb.from('ayar').select('*').eq('anahtar', 'taksit');
      if (s.error) throw s.error;
      db.taksitSatir = s.data && s.data[0] && s.data[0].deger && typeof s.data[0].deger === 'object' ? s.data[0].deger : null;
      haber();
      ok({ satir: data });
    } catch (e) { ok({ hata: (e && e.message) || String(e) }); }
  });
});
// p: { ay, tekCekim, debit?, programlar, kaynak } (oranlar kesir: %5,389 → 0.05389)
export const taksitKaydet = (p) => taksitIslemi('taksit_kaydet', { p });
export const taksitGeri = () => taksitIslemi('taksit_geri', {});
// bir ürünün son fiyat değişiklikleri (yalnız yönetici okur)
export async function fiyatIslemleri(kodlar) {
  if (!sb || !db || !db.oturum) return [];
  try {
    const { data, error } = await sb.from('fiyat_islem').select('zaman,kullanici,islem,kod,liste,eski,yeni').in('kod', kodlar).order('zaman', { ascending: false }).limit(12);
    return error ? [] : data || [];
  } catch (e) { return []; }
}
async function veriCek(uid) {
  const [pr, ay, tk, ms, tt, fy] = await Promise.all([
    hepsiniCek(() => sb.from('profil').select('*').order('olusturma')),
    hepsiniCek(() => sb.from('ayar').select('*')),
    hepsiniCek(() => sb.from('teklif').select('*').order('olusturma')),
    hepsiniCek(() => sb.from('teklif_musteri').select('*')),
    hepsiniCek(() => sb.from('teklif_toptan').select('*')),
    fiyatlariCek(),
  ]);
  const d = bosDb();
  d.oturum = uid;
  d.kullanicilar = pr.map(profilKullanici);
  const ben = pr.find((p) => p.id === uid);
  if (!ben || !ben.onayli || ben.pasif) { d.onayBekliyor = true; db = d; anlik = null; haber(); return; }
  ayarlariUygula(d, ay, true);
  fiyatlariKur(d, fy);
  const mm = new Map(ms.map((m) => [m.teklif_id, m]));
  const tpm = new Map(tt.map((x) => [x.teklif_id, x]));
  d.teklifler = tk.map((r) => teklifKur(r, mm.get(r.id), tpm.get(r.id)));
  if (toptanYetkili(ben)) toptanTamamla(d);
  sonTeklif = enGec(tk); sonMusteri = enGec(ms); sonToptan = enGec(tt);
  db = d;
  anlik = anlikAl(d);
  haber();
  clearInterval(yenileme);
  yenileme = setInterval(() => { if (document.visibilityState === 'visible') kuyrugaEkle(deltaCek); }, 30000);
}
async function deltaCek() {
  if (!sb || !db || !db.oturum || db.onayBekliyor || !anlik) return;
  const [pr, ay, tk, ms, tt, idler] = await Promise.all([
    hepsiniCek(() => sb.from('profil').select('*').order('olusturma')),
    hepsiniCek(() => sb.from('ayar').select('*')),
    hepsiniCek(() => (sonTeklif ? sb.from('teklif').select('*').gte('guncelleme', geriden(sonTeklif)) : sb.from('teklif').select('*'))),
    hepsiniCek(() => (sonMusteri ? sb.from('teklif_musteri').select('*').gte('guncelleme', geriden(sonMusteri)) : sb.from('teklif_musteri').select('*'))),
    hepsiniCek(() => (sonToptan ? sb.from('teklif_toptan').select('*').gte('guncelleme', geriden(sonToptan)) : sb.from('teklif_toptan').select('*'))),
    hepsiniCek(() => sb.from('teklif').select('id')),
  ]);
  const ben = pr.find((p) => p.id === db.oturum);
  if (!ben || !ben.onayli || ben.pasif) { await cikisYap(); return; } // yetkisi kaldırıldı
  db.kullanicilar = pr.map(profilKullanici);
  const fiyatOnce = db.fiyatSurum;
  ayarlariUygula(db, ay, true);
  if (db.fiyatSurum !== fiyatOnce) fiyatlariKur(db, await fiyatlariCek()); // yönetici fiyat değiştirdi
  const mm = new Map(ms.map((m) => [m.teklif_id, m]));
  const tpm = new Map(tt.map((x) => [x.teklif_id, x]));
  const idx = new Map(db.teklifler.map((t, i) => [t.id, i]));
  for (const r of tk) {
    const eski = idx.has(r.id) ? db.teklifler[idx.get(r.id)] : null;
    const m = mm.get(r.id) || (eski && !eski.musteri.gizli ? musteriYerel(eski) : null);
    const tp = tpm.get(r.id) || (eski ? toptanSatir(eski) : null);
    mm.delete(r.id); tpm.delete(r.id);
    const t = teklifKur(r, m, tp);
    if (eski) db.teklifler[idx.get(r.id)] = t; else { idx.set(r.id, db.teklifler.length); db.teklifler.push(t); }
  }
  for (const [id, m] of mm) { // yalnız müşteri satırı değişenler
    const i = idx.get(id);
    if (i != null) db.teklifler[i] = { ...db.teklifler[i], musteri: { ad: m.ad, tel: m.tel, telNorm: m.tel_norm, adNorm: m.ad_norm }, linkAnahtar: m.link_anahtar };
  }
  for (const [id, tp] of tpm) { // yalnız teklif toptanı değişenler
    const i = idx.get(id);
    if (i != null) db.teklifler[i] = { ...db.teklifler[i], kalemler: (db.teklifler[i].kalemler || []).map((x) => (tp.kalemler && tp.kalemler[x.kod] > 0 ? toptanIsle(x, tp.kalemler, tp.maliyetler) : x)) };
  }
  // yöneticinin sildiği teklifler: sunucuda yoksa bellekten de çıkar (yeni açılıp henüz yazılmamış teklife 2 dakika dokunulmaz)
  const sunucuda = new Set(idler.map((r) => r.id));
  db.teklifler = db.teklifler.filter((t) => sunucuda.has(t.id) || Date.now() - Date.parse(t.olusturma) < 120000);
  if (toptanYetkili(ben)) toptanTamamla(db);
  sonTeklif = enGec(tk, sonTeklif); sonMusteri = enGec(ms, sonMusteri); sonToptan = enGec(tt, sonToptan);
  anlik = anlikAl(db);
  haber();
}
function kuyrugaEkle(is) {
  kuyruk = kuyruk.then(is).catch(async (e) => {
    hataYaz('Kaydedilemedi ya da güncellenemedi: ' + ((e && e.message) || e) + '. Sayfa sunucudaki hale getirildi.');
    try { if (db && db.oturum) await veriCek(db.oturum); } catch (x) { /* bağlantı yok */ }
  });
  return kuyruk;
}
// değişiklik farkını sunucuya yaz (teklif önce, müşteri satırı sonra: bağlı tablo)
function kaydetSunucu() {
  if (!sb || !db || !db.oturum || !anlik) return;
  for (const t of db.teklifler) if (!t.musteri.gizli && !t.linkAnahtar) t.linkAnahtar = yeniAnahtar();
  const yeni = anlikAl(db);
  const tek = []; const mus = []; const prof = []; const ayar = [];
  // silinen teklif (yalnız yönetici siler; müşteri kaydı ve teklif toptanı veritabanında kendiliğinden silinir)
  const silinen = [...anlik.teklif.keys()].filter((id) => !yeni.teklif.has(id));
  for (const [id, j] of yeni.teklif) if (anlik.teklif.get(id) !== j) tek.push(JSON.parse(j));
  for (const [id, j] of yeni.musteri) if (anlik.musteri.get(id) !== j) mus.push(JSON.parse(j));
  for (const [id, j] of yeni.profil) if (anlik.profil.get(id) !== j) prof.push({ id, ...JSON.parse(j) });
  if (yeni.ayarlar !== anlik.ayarlar) ayar.push({ anahtar: 'ayarlar', deger: db.ayarlar });
  if (yeni.kampanyalar !== anlik.kampanyalar) ayar.push({ anahtar: 'kampanyalar', deger: db.kampanyalar });
  anlik = yeni;
  if (!tek.length && !mus.length && !prof.length && !ayar.length && !silinen.length) return;
  kuyrugaEkle(async () => {
    if (tek.length) await yaz(sb.from('teklif').upsert(tek));
    if (mus.length) await yaz(sb.from('teklif_musteri').upsert(mus));
    for (const p of prof) { const { id, ...alan } = p; await yaz(sb.from('profil').update(alan).eq('id', id)); }
    if (ayar.length) await yaz(sb.from('ayar').upsert(ayar));
    for (const id of silinen) await yaz(sb.from('teklif').delete().eq('id', id));
    if (tek.length || mus.length || silinen.length) await deltaCek(); // sunucunun birleştirdiği hali (müşteri kayıtları, geçmiş, teklif toptanı) geri al
  });
}

export function dbYukle() {
  db = bosDb();
  try { Object.keys(localStorage).filter((k) => k.startsWith('sa-teklif-demo')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* yok say */ }
  if (!BAGLANTI.url || !BAGLANTI.anahtar) { db.baglantiYok = true; return db; }
  sb = createClient(BAGLANTI.url, BAGLANTI.anahtar, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'sa-teklif-oturum' } });
  sb.auth.onAuthStateChange((olay) => { if (olay === 'SIGNED_OUT' && db && db.oturum) { clearInterval(yenileme); db = bosDb(); anlik = null; haber(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && db && db.oturum && anlik) kuyrugaEkle(deltaCek); });
  db.yukleniyor = true;
  sb.auth.getSession()
    .then(({ data }) => (data.session ? veriCek(data.session.user.id) : null))
    .catch((e) => hataYaz('Sunucuya bağlanılamadı: ' + ((e && e.message) || e)))
    .finally(() => { if (db) db.yukleniyor = false; haber(); });
  return db;
}
export async function girisYap(kullanici, sifre) {
  if (!sb) throw new Error('Sunucu bağlantısı ayarlanmamış.');
  const { data, error } = await sb.auth.signInWithPassword({ email: EPOSTA(kullaniciAdi(kullanici)), password: sifre });
  if (error) throw new Error('Kullanıcı adı ya da şifre hatalı.');
  db.yukleniyor = true; haber();
  try { await veriCek(data.user.id); } finally { if (db) db.yukleniyor = false; haber(); }
}
export async function cikisYap() {
  clearInterval(yenileme);
  try { if (sb) await sb.auth.signOut(); } catch (e) { /* yok say */ }
  db = bosDb(); anlik = null; sonTeklif = null; sonMusteri = null; sonToptan = null;
  haber();
}
export async function sifreDegistir(yeni) {
  const { error } = await sb.auth.updateUser({ password: yeni });
  if (error) throw new Error(/least|short|weak/i.test(error.message) ? 'Şifre en az 6 karakter olmalı.' : error.message);
}
// yönetici yeni kullanıcı açar: önce davet (yalnız yönetici yazabilir), sonra ikinci (oturum tutmayan) istemciyle kayıt.
// Veritabanı hesabı yalnız 15 dakika içindeki davetle açar; profil davetteki şube, unvan ve yetkiyle onaylı gelir.
export async function kullaniciOlustur({ kullanici, sifre, ad, unvan, sube, tel, yetki }) {
  const k = kullaniciAdi(kullanici);
  if (!k) throw new Error('Kullanıcı adı geçersiz.');
  if (db.kullanicilar.some((u) => u.kullanici === k)) throw new Error('Bu kullanıcı adı zaten var.');
  const izin = yetki || { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 };
  const { error: davetHata } = await sb.from('davet').upsert({ kullanici: k, ad, unvan, sube, tel: tel || '', yetki: izin });
  if (davetHata) throw new Error('Kullanıcı açılamadı: ' + davetHata.message);
  const ikinci = createClient(BAGLANTI.url, BAGLANTI.anahtar, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sa-teklif-yeni-kullanici' } });
  const { data, error } = await ikinci.auth.signUp({ email: EPOSTA(k), password: sifre });
  const id = !error && data && data.user && data.user.id;
  if (!id) {
    await sb.from('davet').delete().eq('kullanici', k);
    const m = (error && error.message) || '';
    throw new Error(/registered|exists/i.test(m) ? 'Bu kullanıcı adı daha önce kullanılmış; başka bir ad seçin.'
      : /least|short|weak/i.test(m) ? 'Şifre en az 6 karakter olmalı.' : 'Kullanıcı açılamadı' + (m ? ': ' + m : '.'));
  }
  await kuyrugaEkle(deltaCek);
  return id;
}
// yönetici, şifresini unutan kullanıcıya yeni şifre verir (veritabanında yalnız yöneticiye açık işlem)
export async function sifreVer(id, yeni) {
  if ((yeni || '').length < 6) throw new Error('Şifre en az 6 karakter olmalı.');
  const { error } = await sb.rpc('sifre_ver', { p_id: id, p_sifre: yeni });
  if (error) throw new Error('Şifre kaydedilemedi: ' + error.message);
}
// teklif numarası kayıt anında sunucudan alınır: şubeler aynı anda kaydetse de çakışmaz, numara boşa gitmez
export async function yeniTeklifNo() {
  if (!sb) throw new Error('Sunucu bağlantısı yok.');
  const { data, error } = await sb.rpc('yeni_teklif_no');
  if (error || !data) throw new Error('Teklif numarası alınamadı; internet bağlantısını kontrol edin.');
  return data;
}
// müşteri sayfası (girişsiz): linkteki anahtarla "gördü" / "onayladı" yazar ya da durumu okur
export async function musteriOlay(id, anahtar, olay) {
  if (!sb || !id || !anahtar) return null;
  const { data, error } = await sb.rpc('musteri_olay', { p_id: id, p_anahtar: anahtar, p_olay: olay });
  return error ? null : data;
}
// çakışma kontrolü sunucuda: isim, soyisim, telefon ayrı ayrı; başka şubenin müşteri adı gelmez
export function useCakisma(musteri, haricId) {
  const [sonuc, setSonuc] = useState({ kesin: [], olasi: [], eslesme: {} });
  useEffect(() => {
    const tn = telNorm(musteri.tel);
    const an = adNorm(musteri.ad);
    if (!sb || (tn.length !== 10 && an.split(' ').filter(Boolean).length < 2)) { setSonuc({ kesin: [], olasi: [], eslesme: {} }); return undefined; }
    let iptal = false;
    const zaman = setTimeout(async () => {
      const { data, error } = await sb.rpc('cakisma_kontrol', { p_ad_norm: an, p_tel_norm: tn, p_haric: haricId || null, p_gun: (db && db.ayarlar.cakismaGun) || 30 });
      if (iptal || error || !data) return;
      const kesin = []; const olasi = []; const eslesme = {};
      for (const r of data) {
        const yerel = db.teklifler.find((x) => x.id === r.id);
        const t = yerel || teklifKur(r, null);
        (r.tel ? kesin : olasi).push(t);
        eslesme[r.id] = { isim: r.isim, soyisim: r.soyisim, tel: r.tel };
      }
      const sirala = (a) => a.sort((x, y) => new Date(y.olusturma) - new Date(x.olusturma));
      setSonuc({ kesin: sirala(kesin), olasi: sirala(olasi), eslesme });
    }, 350);
    return () => { iptal = true; clearTimeout(zaman); };
  }, [musteri.tel, musteri.ad, haricId]);
  return sonuc;
}
export function degistir(fn) { fn(db); kaydetSunucu(); haber(); }
// açık sekme eski sürümde kalmasın: sitenin index.html'indeki app.js sürümü yüklü olandan farklıysa true
export async function yeniSurumVarMi(yuklu) {
  try {
    const r = await fetch('index.html?s=' + Date.now(), { cache: 'no-store' });
    const m = /js\/app\.js\?v=(\d+)/.exec(await r.text());
    return !!(m && yuklu && m[1] !== String(yuklu));
  } catch (e) { return false; }
}
export const veri = () => db;
export function useDb() {
  const [, set] = useState(0);
  const gorulen = surum; // bu çizimin gördüğü sürüm
  useEffect(() => {
    const f = () => set((x) => x + 1);
    dinleyiciler.add(f);
    // oturum kontrolü gibi hızlı cevaplar abonelikten önce gelebilir: arada değişiklik olduysa yeniden çiz
    if (surum !== gorulen) f();
    return () => dinleyiciler.delete(f);
  }, []);
  return db;
}

// ---------- katalog ----------
export const katalog = () => (db ? db.katalog.urunler : DEMO_KATALOG);
export function urunBul(kod) {
  if (!kod) return null;
  const k = String(kod).toUpperCase();
  return (db && db.katalog.urunler.find((u) => u.kod === k)) || DEMO_KATALOG.find((u) => u.kod === k) || null;
}
export function urunAra(urunler, q, kategori, limit = 8) {
  const Q = String(q || '').toUpperCase().replace(/[\s.\-_/]/g, '');
  const parca = adNorm(q).split(' ').filter(Boolean);
  const sonuc = [];
  for (const u of urunler) {
    if (!u.perakende || u.pasif) continue;
    if (kategori && u.kategori !== kategori) continue;
    let puan = 0;
    if (!Q) puan = 1;
    else {
      const kod = u.kod.replace(/-/g, '');
      if (kod.startsWith(Q)) puan = 100 - Math.min(kod.length - Q.length, 30);
      else if (kod.includes(Q)) puan = 60;
      else if ((u.parcalar || []).some((p) => p.startsWith(Q))) puan = 45;
      else {
        const metin = adNorm(`${u.ad} ${u.kategori} ${u.seri || ''} ${u.kod}`);
        if (parca.length && parca.every((p) => metin.includes(p))) puan = 40;
      }
    }
    if (puan) sonuc.push([puan, u]);
  }
  sonuc.sort((a, b) => b[0] - a[0] || a[1].kategori.localeCompare(b[1].kategori, 'tr') || a[1].perakende - b[1].perakende);
  return sonuc.slice(0, limit).map((x) => x[1]);
}
export function benzerUrunler(urunler, u, limit = 6) {
  const ortak = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
  return urunler // EX stok ürünü seçeneklerde çıkmaz (aramada "EX stok" süzgeciyle bulunur)
    .filter((x) => x.kod !== u.kod && x.kategori === u.kategori && x.perakende && !x.pasif && !(x.ozel && x.ozel.liste === 'ex'))
    .map((x) => [ortak(x.kod, u.kod), x])
    .sort((a, b) => b[0] - a[0] || a[1].perakende - b[1].perakende)
    .slice(0, limit)
    .map((x) => x[1]);
}
const KATEGORI_SIRA = ['Buzdolabı', 'Derin Dondurucu', 'Ankastre Soğutucu', 'Çamaşır Makinesi', 'Kurutmalı Çamaşır Makinesi', 'Kurutma Makinesi', 'Bulaşık Makinesi', 'Ankastre Bulaşık Makinesi',
  'Ankastre Fırın', 'Ocak', 'Davlumbaz', 'Mikrodalga', 'Sıcak Tutma Çekmecesi', 'Kahve Makinesi', 'Süpürge', 'Klima', 'Sebil', 'Aksesuar', 'Set'];
export const kategoriSira = (k) => { const i = KATEGORI_SIRA.indexOf(k); return i < 0 ? 98 : i; };
export function kategoriler(urunler) {
  const var_ = [...new Set(urunler.filter((u) => u.perakende && !u.pasif).map((u) => u.kategori))];
  return var_.sort((a, b) => kategoriSira(a) - kategoriSira(b) || a.localeCompare(b, 'tr'));
}
export const kategoriKisa = (k) => ({ 'Çamaşır Makinesi': 'Çamaşır', 'Kurutma Makinesi': 'Kurutma', 'Bulaşık Makinesi': 'Bulaşık', 'Kahve Makinesi': 'Kahve', 'Ankastre Fırın': 'Fırın',
  'Ankastre Soğutucu': 'Soğutucu', 'Ankastre Bulaşık Makinesi': 'A. Bulaşık', 'Kurutmalı Çamaşır Makinesi': 'Kurutmalı', 'Derin Dondurucu': 'Dondurucu', 'Sıcak Tutma Çekmecesi': 'Çekmece' }[k] || k);
export function kategoriTahmin(kod) {
  const p = [['KG', 'Buzdolabı'], ['KD', 'Buzdolabı'], ['KI', 'Buzdolabı'], ['WG', 'Çamaşır Makinesi'], ['WM', 'Çamaşır Makinesi'], ['WQ', 'Kurutma Makinesi'], ['WT', 'Kurutma Makinesi'], ['SN', 'Bulaşık Makinesi'], ['SR', 'Bulaşık Makinesi'], ['VS', 'Süpürge'], ['BC', 'Süpürge'], ['TE', 'Kahve Makinesi'], ['TP', 'Kahve Makinesi'], ['TQ', 'Kahve Makinesi'], ['HB', 'Ankastre Fırın'], ['HI', 'Ankastre Fırın'], ['HU', 'Ankastre Fırın'], ['EO', 'Ocak'], ['EB', 'Ocak'], ['EC', 'Ocak'], ['EX', 'Ocak'], ['ET', 'Ocak'], ['LC', 'Davlumbaz'], ['LI', 'Davlumbaz'], ['GS', 'Derin Dondurucu'], ['GI', 'Derin Dondurucu'], ['SET', 'Set']];
  const k = String(kod || '').toUpperCase();
  const m = p.find(([a]) => k.startsWith(a));
  return m ? m[1] : 'Diğer';
}
// Ürün türü: farklı türden kampanyalarda (farkliTur; 2'li beyaz eşya) aynı türden iki ürün birlikte girmez (Mito, 18 Ara 2026:
// buzdolabı + buzdolabı, çamaşır + çamaşır, kurutma + kurutma indirim almaz). Türler Şeref'in LDA tanımındaki gruplardır: buzdolabı,
// derin dondurucu, çamaşır makinesi (kurutmalı dahil), kurutma makinesi, bulaşık makinesi; ankastre olması türü değiştirmez.
// Ankastre Soğutucu kategorisinde buzdolabı da derin dondurucu da var: kodu F ya da G ile başlayan (FI, GU, GI) ya da adı derin
// dondurucu olan ürün derin dondurucudur (listeden yeni eklenen ürünün adı kategori adıdır, kod yine ayırır).
const TUR_ES = { 'Kurutmalı Çamaşır Makinesi': 'Çamaşır Makinesi', 'Ankastre Bulaşık Makinesi': 'Bulaşık Makinesi' };
export function urunTuru(u) {
  const kat = (u && u.kategori) || '';
  if (kat === 'Ankastre Soğutucu') {
    const kod = String(u.kod || '').toUpperCase();
    const ad = String(u.ad || '');
    return /^[FG]/.test(kod) || (/derin dondurucu/i.test(ad) && !/buzdolab/i.test(ad)) ? 'Derin Dondurucu' : 'Buzdolabı';
  }
  return TUR_ES[kat] || kat;
}
const kategoriTurleri = (kat) => (kat === 'Ankastre Soğutucu' ? ['Buzdolabı', 'Derin Dondurucu'] : [TUR_ES[kat] || kat]);

// ---------- kampanya (bundle) ----------
// Her kampanya ürün "yuvaları"ndan oluşur (ör. seçili fırın + ocak + davlumbaz). Sepetteki ürünler yuvalara
// en çok hak ediş verecek şekilde dağıtılır; bir ürün yalnız bir kampanyada kullanılır. Hazır setler (kategori Set) dahil edilmez.
export function kodUyar(kod, desenler) {
  const k = String(kod || '').toUpperCase();
  return (desenler || []).some((d) => {
    d = String(d || '').trim().toUpperCase();
    if (!d) return false;
    return d.endsWith('*') ? k.startsWith(d.slice(0, -1)) : k === d;
  });
}
// kampanyalı fiyat ve EX stok başka kampanyaya girmez; dinamik listedeki özel fiyatlı ürün girer. ozelHaric yuvasına özel fiyatlı
// hiçbir ürün (dinamik dahil) girmez: kahve makinesi kampanyası (Mito, 5 Ara 2026: "özel fiyatlıysa kahve makinelerinde olmaması
// gerekiyor"). Teklif hesabında satırın listesi (satirListe), ürün aramasında ürünün özel listesi geçerlidir.
const urunListesi = (u) => (u.satirListe !== undefined ? u.satirListe : (u.ozel && u.ozel.liste) || '');
const ozelEngelli = (slot, u) => { const l = urunListesi(u); return slot.ozelHaric ? !!l : kampanyaDisi(l); };
export function slotUyar(slot, u) {
  if (!u || u.kategori === 'Set' || ozelEngelli(slot, u)) return false;
  if ((slot.kategoriler || []).length && !slot.kategoriler.includes(u.kategori)) return false;
  if ((slot.haric || []).length && kodUyar(u.kod, slot.haric)) return false;
  if ((slot.haricTurler || []).length && slot.haricTurler.includes(urunTuru(u))) return false;
  const kodlu = (slot.kodlar || []).length;
  const serili = (slot.seriler || []).length;
  if (kodlu || serili) return !!((kodlu && kodUyar(u.kod, slot.kodlar)) || (serili && slot.seriler.includes(u.seri)));
  return true;
}
export function kampanyaDurumu(k, iso) {
  const t = (iso || new Date().toISOString()).slice(0, 10);
  if (!k.aktif) return 'kapali';
  if (k.baslangic && t < k.baslangic) return 'bekliyor';
  if (k.bitis && t > k.bitis) return 'bitti';
  return 'aktif';
}
export function kampanyaHesapla(kalemler, kampanyalar, iso, adim) {
  // tutar eşikli kampanya (ör. 150.000 TL beyaz eşya alana kahve makinesi): ilgili ürünlerin satır iskontolu tutarı eşiği geçmeli;
  // kampanyalı ve EX satırı eşiğe sayılmaz (dinamik listedeki özel fiyatlı satır sayılır)
  const esikTutari = (k) => kalemler.reduce((a, x) => {
    const kat = k.esik.kategoriler || [];
    const u = urunBul(x.kod) || { kategori: x.kategori };
    if (kampanyaDisi(x.liste)) return a;
    return kat.length && !kat.includes(u.kategori) ? a : a + (x.fiyat > 0 ? x.fiyat : (x.perakende || 0) * (1 - (x.iskonto || 0) / 100)) * x.adet;
  }, 0);
  const esikTamam = (k) => !k.esik || !k.esik.tutar || esikTutari(k) >= k.esik.tutar;
  // set kampanyası (setKampanyalari): değeri, setin ürünlerinin iskontosuz satır fiyatları toplamı − set fiyatı (set satırlarında
  // iskonto kapalı, böylece toplam tam set fiyatı olur). Sepette olmayan ürün katalog fiyatıyla sayılır (yalnız öneri tutarı için).
  // Set fiyatı ürünlerin toplamından düşük değilse set kampanyası yoktur (ürünler kendi fiyatlarıyla, ikili kampanyalarla satılır).
  const netToptanli = kalemler.some((x) => x.taban > 0); // net toptan teklifi: satırlar fiyatla'dan gelir
  const fiyat0 = new Map();
  kalemler.forEach((x) => { if (!fiyat0.has(x.kod)) fiyat0.set(x.kod, x.taban > 0 ? yuvarla(x.taban, adim) : (x.perakende || 0)); });
  const katalogFiyat0 = (kod) => {
    const u = urunBul(kod);
    if (!u) return 0;
    const m = netToptanli ? maliyetAl(toptanAl(u)) : 0;
    return m > 0 ? yuvarla(m, adim) : (u.perakende || 0);
  };
  const setDeger = new Map();
  for (const k of kampanyalar || []) {
    if (k.tur === 'set') setDeger.set(k, (k.slotlar || []).reduce((a, sl) => { const c = (sl.kodlar || [])[0]; return a + (fiyat0.has(c) ? fiyat0.get(c) : katalogFiyat0(c)); }, 0) - (k.setFiyat || 0));
  }
  const aktif = (kampanyalar || []).filter((k) => kampanyaDurumu(k, iso) === 'aktif' && (k.slotlar || []).length && esikTamam(k) && (k.tur !== 'set' || setDeger.get(k) > 0));
  const birimler = [];
  kalemler.forEach((x) => {
    const u0 = urunBul(x.kod) || { kod: x.kod, kategori: x.kategori, seri: '' };
    // kampanyaya uygunluk satırdan: kampanyalı ve EX satırı girmez; net toptanla ya da dinamik özel fiyatla fiyatlanmış satır (ürün
    // sonradan kampanyalı listeye girmiş olsa da) girer; ozelHaric yuvasına (kahve makinesi) özel fiyatlı hiçbir satır girmez
    const u = { ...(kampanyaDisi(x.liste) ? { ...u0, ozel: { liste: x.liste } } : u0.ozel ? { ...u0, ozel: undefined } : u0), satirListe: x.liste || '' };
    const tur = urunTuru(u);
    for (let n = 0; n < x.adet; n++) birimler.push({ i: birimler.length, kod: x.kod, u, tur });
  });
  // 4'lü hazır set (Mito, 10 Ara 2026: "4'lü setler Şeref tablosundaki gibi olacak"): fiyatlı bir setin (buzdolabı + bulaşık 2'li)
  // bütün ürünlerini ve başka ürünleri de içeren büyük bir hazır set teklifte tamamsa, o birimlere küçük setin fiyatı uygulanmaz.
  // Şeref'in tablosu 4'lü seti tekli fiyatlardan hesaplar (ikili − 4.000, çamaşır + kurutma − 8.000); burada da normal kampanyalar
  // (2'li LDA + kurutma + LDA = 12.000) uygulanır. Büyük setin kendi fiyatı varsa o da yarışır. Birimler büyük setten başlayarak
  // ayrılır, bir birim tek sete; kampanya dışı satır (kampanyalı, EX, sabit) seti tamamlamaz.
  const katilir = (b) => !kampanyaDisi(urunListesi(b.u));
  const parcaKodlari = (k) => (k.slotlar || []).map((sl) => (sl.kodlar || [])[0]);
  const kapsar = (buyuk, kucuk) => kucuk.length < buyuk.length && kucuk.every((p) => buyuk.includes(p));
  const fiyatliSetler = (kampanyalar || []).filter((k) => k.tur === 'set').map(parcaKodlari);
  const ustSetler = fiyatliSetler.length
    ? katalog().filter((u) => u.kategori === 'Set' && (u.parcalar || []).length > 2 && fiyatliSetler.some((ps) => kapsar(u.parcalar, ps)))
      .sort((a, b) => b.parcalar.length - a.parcalar.length)
    : [];
  const ustSetIcinde = new Map(); // birim → içinde bulunduğu tamam üst setin ürünleri
  for (const s of ustSetler) {
    for (;;) {
      const secilen = [];
      for (const p of s.parcalar) {
        const b = birimler.find((x) => x.kod === p && katilir(x) && !ustSetIcinde.has(x.i) && !secilen.includes(x.i));
        if (!b) break;
        secilen.push(b.i);
      }
      if (secilen.length < s.parcalar.length) break;
      secilen.forEach((i) => ustSetIcinde.set(i, s.parcalar));
    }
  }
  const ustSetEngeli = (k, b) => k.tur === 'set' && ustSetIcinde.has(b.i) && kapsar(ustSetIcinde.get(b.i), parcaKodlari(k));
  // fiyatlı setin eksik ürünü eklenince üst set tamamlanacaksa ("bulaşık eklenirse set fiyatı") öneri yapılmaz: o zaman 4'lü olur
  const ustSetTamamlanir = (k, eksikKod) => ustSetler.some((s) => {
    if (!kapsar(s.parcalar, parcaKodlari(k)) || !s.parcalar.includes(eksikKod)) return false;
    const alinan = new Set();
    let eksikSayildi = false;
    return s.parcalar.every((p) => {
      if (p === eksikKod && !eksikSayildi) { eksikSayildi = true; return true; }
      const b = birimler.find((x) => x.kod === p && katilir(x) && !ustSetIcinde.has(x.i) && !alinan.has(x.i));
      if (b) alinan.add(b.i);
      return !!b;
    });
  });
  const deger = (k) => (k.tur === 'hediye' ? ((urunBul(k.hediyeKod) || {}).perakende || 1) / 1000 : k.tur === 'set' ? setDeger.get(k) : (k.hakedis || 0));
  // değerli kampanya önce denenir: arama sınırına takılan büyük sepette de ilk iniş en iyi çözümü bulur
  // (LDA'ya kurutma girince 2'li LDA kurutmaları önce kapıp 8.000 / 11.900'lük kampanyayı kaçırıyordu)
  aktif.sort((a, b) => deger(b) - deger(a));
  const eslesmeler = (k, bos) => {
    const sonuc = [];
    const secili = [];
    const yerlestir = (si) => {
      if (sonuc.length >= 24) return;
      if (si === k.slotlar.length) { sonuc.push(secili.slice()); return; }
      const denenen = new Set();
      for (const b of birimler) {
        if (!bos.has(b.i) || secili.includes(b.i) || denenen.has(b.kod)) continue;
        if (ustSetEngeli(k, b)) continue; // tamam 4'lü setin içindeki ikiliye 2'li set fiyatı uygulanmaz
        if (!slotUyar(k.slotlar[si], b.u)) continue;
        if (k.farkliTur && secili.some((i) => birimler[i].tur === b.tur)) continue; // iki buzdolabı, iki çamaşır makinesi…
        denenen.add(b.kod);
        secili.push(b.i); yerlestir(si + 1); secili.pop();
      }
    };
    yerlestir(0);
    return sonuc;
  };
  let en = { toplam: 0, secim: [] };
  let adimSay = 0;
  const ara = (bos, secim, toplam, ki0) => {
    if (++adimSay > 3000) return;
    if (toplam > en.toplam + 1e-9) en = { toplam, secim: secim.slice() };
    for (let ki = ki0; ki < aktif.length; ki++) {
      if (aktif[ki].esik && secim.some((s) => s.k === aktif[ki])) continue; // eşikli kampanya teklif başına bir kez
      for (const es of eslesmeler(aktif[ki], bos)) {
        const kalan = new Set(bos);
        es.forEach((i) => kalan.delete(i));
        secim.push({ k: aktif[ki], es });
        ara(kalan, secim, toplam + deger(aktif[ki]), ki);
        secim.pop();
      }
    }
  };
  ara(new Set(birimler.map((b) => b.i)), [], 0, 0);
  const kullanilan = new Set(en.secim.flatMap((s) => s.es));
  // set kampanyasında Siemens'in ödediği hak ediş: setin ürünleri set olmadan hangi kampanyalara girerdi (ör. 2'li LDA 4.000).
  // Düşülen tutarın kalanı mağazanın set indirimidir; rapordaki hak ediş ve kâr Siemens payıyla hesaplanır.
  const normal = (kampanyalar || []).filter((k) => k.tur !== 'set');
  const siemensPayi = (kodlar) => kampanyaHesapla(kodlar.map((c) => ({ ...kalemler.find((x) => x.kod === c), adet: 1 })), normal, iso, adim).toplam;
  const uygulanan = en.secim.map(({ k, es }) => {
    const x = {
      id: k.id, ad: k.ad, musteriAd: k.musteriAd || '', tur: k.tur || 'indirim', kampanya: k.kampanya || 0,
      hakedis: k.tur === 'hediye' ? 0 : deger(k), hediyeKod: k.tur === 'hediye' ? k.hediyeKod : null,
      kodlar: es.map((i) => birimler[i].kod),
    };
    if (k.tur === 'set') Object.assign(x, { setKod: k.setKod, setFiyat: k.setFiyat, siemens: Math.min(x.hakedis, siemensPayi(x.kodlar)) });
    return x;
  });
  // tek ürün eksik kalan kampanyalar: "şunu eklerseniz uygulanır" önerisi
  const oneriler = [];
  const bos = birimler.filter((b) => !kullanilan.has(b.i));
  for (const k of aktif) {
    if (k.slotlar.length < 2 && !k.esik) continue;
    if (k.esik && en.secim.some((s) => s.k === k)) continue; // eşikli kampanya zaten uygulandı
    const alinan = new Set();
    const turler = new Set(); // farklı türden kampanyada yuvalara giren ürünlerin türleri
    const eksik = [];
    let ozelDolu = 0; // "bir ürün daha" gibi genel yuva tek başına öneri doğurmasın
    k.slotlar.forEach((sl, si) => {
      const b = bos.find((x) => !alinan.has(x.i) && slotUyar(sl, x.u) && !(k.farkliTur && turler.has(x.tur)));
      if (b) { alinan.add(b.i); turler.add(b.tur); if ((sl.kategoriler || []).length || (sl.kodlar || []).length || (sl.seriler || []).length) ozelDolu++; } else eksik.push(si);
    });
    if (eksik.length === 1 && (ozelDolu >= 1 || k.esik)) {
      const sl0 = k.slotlar[eksik[0]];
      // farklı türden kampanyada öneri sepetteki türleri dışarıda bırakır (bir buzdolabına ikinci buzdolabı önerilmez). Ürün araması
      // yuvanın ilk kategorisiyle açıldığı için yalnız o türlerden oluşan kategoriler de çıkar (Ankastre Soğutucu'da buzdolabı da
      // dondurucu da var, kalır). Sepette aynı türden ikinci ürün varsa öneride yazılır (ayniTur: "buzdolabı + buzdolabı").
      const haricTurler = k.farkliTur ? [...turler] : [];
      const katlar0 = sl0.kategoriler || [];
      const sl = haricTurler.length
        ? { ...sl0, ad: `${sl0.ad} (farklı türden)`, haricTurler, kategoriler: katlar0.filter((kat) => !kategoriTurleri(kat).every((t) => haricTurler.includes(t))) }
        : sl0;
      if (katlar0.length && !sl.kategoriler.length) continue; // yuvanın bütün türleri sepette: uygun ürün yok
      // set: eksik ürün sepette zaten varsa (başka kampanyada ya da özel listeden) "ekleyin" denmez
      if (k.tur === 'set' && birimler.some((b) => kodUyar(b.kod, sl.kodlar))) continue;
      if (k.tur === 'set' && ustSetTamamlanir(k, (sl.kodlar || [])[0])) continue;
      // sepette aynı gruptan ama kampanyaya uymayan bir ürün varsa öneri "değiştir" olur
      // farklı türden kampanyada yalnız boştaki ürüne bakılır (başka kampanyadaki çamaşır makinesi "seçilirse" dedirtmesin)
      const adaylar = k.farkliTur ? bos.filter((x) => !alinan.has(x.i)) : birimler;
      const degisim = (sl.kategoriler || []).length > 0 && adaylar.some((b) => sl.kategoriler.includes(b.u.kategori) && !haricTurler.includes(b.tur));
      // sepetteki özel fiyatlı ürün bu yuvaya girmiyorsa (kampanyalı ya da EX; ozelHaric yuvasında dinamik de) öneride nedeni yazılır
      const ozelEngel = [...new Set(birimler.filter((b) => ozelEngelli(sl, b.u) && (sl.kategoriler || []).includes(b.u.kategori) && !haricTurler.includes(b.tur)).map((b) => b.kod))];
      const ayniTur = haricTurler.filter((t) => bos.some((x) => !alinan.has(x.i) && x.tur === t && slotUyar(sl0, x.u)));
      oneriler.push({ id: k.id, ad: k.ad, tur: k.tur || 'indirim', tutar: k.tur === 'hediye' ? 0 : deger(k), hediyeKod: k.hediyeKod || null, slot: sl, degisim, ozelEngel, ayniTur,
        ...(k.tur === 'set' ? { setFiyat: k.setFiyat } : {}) });
    }
  }
  oneriler.sort((a, b) => b.tutar - a.tutar);
  // hediye çeki: modele göre çek; fiyattan düşülmez, müşteriye ayrıca verilir
  const cekKmp = (kampanyalar || []).filter((k) => k.tur === 'cek' && kampanyaDurumu(k, iso) === 'aktif');
  const cekler = [];
  kalemler.forEach((x) => {
    if (kampanyaDisi(x.liste)) return;
    const k = cekKmp.find((c) => (c.cekler || {})[x.kod]);
    if (k) cekler.push({ id: k.id, ad: k.ad, musteriAd: k.musteriAd || '', kod: x.kod, adet: x.adet, birim: k.cekler[x.kod], tutar: k.cekler[x.kod] * x.adet });
  });
  return {
    uygulanan, toplam: uygulanan.reduce((a, x) => a + x.hakedis, 0), siemens: uygulanan.reduce((a, x) => a + (x.tur === 'set' ? x.siemens : x.hakedis), 0),
    oneriler, cekler, cekToplam: cekler.reduce((a, x) => a + x.tutar, 0),
  };
}
const yuva = (ad, kategoriler, kodlar, seriler, haric) => ({ ad, kategoriler: kategoriler || [], kodlar: kodlar || [], seriler: seriler || [], haric: haric || [] });
// Kendi fiyatı olan hazır set (ozel_fiyat 'set'; Şeref, 8 Ara 2026: buzdolabı + bulaşık ikilileri, "bu ikililere iskonto kapat"):
// setin bütün ürünleri teklifteyse toplamları set fiyatına iner. Ürün fiyatları ile set fiyatı arasındaki fark "set kampanyası"
// olarak düşülür (müşteri "Kampanya: <set adı>" görür), set satırlarında iskonto kapanır, toplamdan indirim onlara yansımaz.
// Ürünler setten değil tek tek eklense de uygulanır; bir ürün yine tek kampanyada (ikili kampanya yerine set). Teklifte setin ürünlerini
// içeren 4'lü hazır set tamamsa uygulanmaz: 4'lü set Şeref'in tablosundaki gibi tekli fiyatlardan hesaplanır. Kampanya listesine
// (Kampanyalar sayfası, ayar) yazılmaz: her açılışta katalogdaki set fiyatlarından kurulur.
export function setKampanyalari(urunler) {
  return (urunler || []).filter((u) => u.kategori === 'Set' && u.setFiyat > 0 && (u.parcalar || []).length >= 2)
    .map((u) => ({ id: 'set-' + u.kod, ad: u.ad, musteriAd: u.ad, tur: 'set', aktif: true, setKod: u.kod, setFiyat: u.setFiyat,
      slotlar: u.parcalar.map((p) => yuva(p, [], [p])) }));
}
// teklifte geçerli kampanyalar: kampanya listesi + set fiyatları
export const tumKampanyalar = (d) => [...((d && d.kampanyalar) || []), ...setKampanyalari(d && d.katalog && d.katalog.urunler)];
// Aralık 2026: "ALSANCAK SİEMENS ARALIK DİNAMİK LİSTESİ 2026" dosyasının ARALIK BUNDLE sayfası.
// Teklifte hak ediş düşülür, duyurulan indirim bilgi olarak durur. Kasım'ın hediye çeki kampanyaları Aralık dosyasında yok.
// 2'li LDA ve kurutma + LDA kampanyaları. LDA = bütün buzdolapları, çamaşır makineleri (kurutmalı dahil), bulaşık makineleri,
// derin dondurucular ve kurutma makineleri; ankastre olması fark etmez (Şeref, 3 Ara 2026, Mito üzerinden). Ankastre Soğutucu
// kategorisindeki şarap soğutucu (KU21WAHG0) buzdolabı sayılmaz. Kurutma + LDA kampanyasında ikinci ürün kurutma makinesi
// olamaz. 2'li LDA'da iki ürün farklı türden olmalı (farkliTur, urunTuru; Mito, 18 Ara 2026): iki buzdolabı, iki çamaşır makinesi,
// iki kurutma makinesi hiçbir LDA kampanyasına girmez; buzdolabı + derin dondurucu ve kurutma + kurutmalı çamaşır makinesi farklı türdür.
const LDA = ['Buzdolabı', 'Çamaşır Makinesi', 'Kurutmalı Çamaşır Makinesi', 'Bulaşık Makinesi', 'Derin Dondurucu', 'Kurutma Makinesi',
  'Ankastre Bulaşık Makinesi', 'Ankastre Soğutucu'];
const LDA_KURUTMASIZ = LDA.filter((k) => k !== 'Kurutma Makinesi');
const LDA_HARIC = ['KU21WAHG0'];
const GIRIS_OCAK = ['EB6C5PK80O', 'EB6C5PB82O'];
const GIRIS_DAVLUMBAZ = ['LC64PCC20T', 'LC64PCC50T', 'LC64PCC60T'];
const SECILI_FIRIN = ['HB012FBH1T', 'HB012FBB1T', 'HB012FBW1T', 'HB514FBR1T']; // HB514FBR1T: phase out iQ300
const DAVLUMBAZ_HEDIYE_FIRIN = ['HB557JEB6T', 'HB734G1B1', 'HB776G1B1', 'HB778G3B1', 'HR776G3B1', 'HS736G1B2', 'VB558C0S0', 'CM724G1B1', 'HJ852GYB0T', 'HJ852GYN0T', 'HJ852GYW0T', 'HU736AEN0T', 'HU736AEA0T', 'HU736AEV0T', 'HU736AEG0T', 'HR232GEB3', 'HU717ABN0T', 'HU717ABA0T', 'HU717ABV0T', 'CD714GXB1'];
const CAMASIR_11KG = ['WG64B2A0TR', 'WG64B2AXTR', 'WG64B3A0TR', 'WG64B3AXTR', 'WG64K2Y0TR', 'WG64K2Z0TR', 'WG64K2ZRTR'];
const BEYAZ_ANKASTRE = ['Buzdolabı', 'Çamaşır Makinesi', 'Kurutmalı Çamaşır Makinesi', 'Bulaşık Makinesi', 'Kurutma Makinesi', 'Derin Dondurucu',
  'Ankastre Fırın', 'Ocak', 'Davlumbaz', 'Mikrodalga', 'Ankastre Bulaşık Makinesi', 'Ankastre Soğutucu', 'Sıcak Tutma Çekmecesi', 'Set'];
const GIRIS_NOTU = 'Giriş setlerde (HB011* ve giriş segment muadili fırınlar, EB6C5PK80O, EB6C5PB82O ocak, LC64PCC20T, LC64PCC50T, LC64PCC60T davlumbaz) geçerli değil.';
export function varsayilanKampanyalar() {
  const aralik = { baslangic: '2026-12-01', bitis: '2026-12-31', aktif: true, kaynak: 'Aralık Bundle sayfası', tur: 'indirim' };
  return [
    {
      ...aralik, id: 'kmp-2612-lda-2li', ad: "2'li LDA alımında 5.000 TL indirim", musteriAd: "2'li beyaz eşya kampanyası", kampanya: 5000, hakedis: 4000, farkliTur: true,
      slotlar: [yuva('Beyaz eşya', LDA, [], [], LDA_HARIC), yuva('İkinci beyaz eşya', LDA, [], [], LDA_HARIC)],
      not: "2'li LDA alımında 5.000 TL indirim uygulanır, diğer kampanyalarla birleşemez. KDV dahil 4.000 TL fiyat farkı hak edişi ödenir. LDA: bütün buzdolapları, çamaşır makineleri (kurutmalı dahil), bulaşık makineleri, derin dondurucular ve kurutma makineleri; ankastre olması fark etmez (şarap soğutucu hariç). İki ürün farklı türden olmalı: iki buzdolabı, iki çamaşır makinesi ya da iki kurutma makinesi gibi aynı türden ikiliye uygulanmaz.",
    },
    {
      ...aralik, id: 'kmp-2612-kurutma-lda', ad: 'Seçili beyaz eşya + kurutma makinesi: 10.000 TL indirim', musteriAd: 'Kurutma makinesi kampanyası', kampanya: 10000, hakedis: 8000,
      slotlar: [yuva('Kurutma makinesi', ['Kurutma Makinesi']), yuva('Beyaz eşya', LDA_KURUTMASIZ, [], [], LDA_HARIC)],
      not: "Kurutma makinesiyle birlikte buzdolabı, çamaşır makinesi (kurutmalı dahil), bulaşık makinesi ya da derin dondurucu alımında (ankastre olması fark etmez, şarap soğutucu hariç) 10.000 TL indirim uygulanır, diğer kampanyalarla birleşemez. KDV dahil 8.000 TL fiyat farkı hak edişi ödenir.",
    },
    {
      ...aralik, id: 'kmp-2612-kurutma-11kg', ad: 'Kurutma + 11 kg çamaşır makinesi: 15.000 TL indirim', musteriAd: 'Kurutma makinesi kampanyası', kampanya: 15000, hakedis: 11900,
      slotlar: [yuva('Kurutma makinesi', ['Kurutma Makinesi']), yuva('11 kg çamaşır makinesi', ['Çamaşır Makinesi'], CAMASIR_11KG)],
      not: 'Kurutma makinesiyle birlikte 11 kg çamaşır makinesi alımında 15.000 TL indirim uygulanır, diğer kampanyalarla birleşemez. KDV dahil 11.900 TL fiyat farkı hak edişi ödenir.',
    },
    {
      ...aralik, id: 'kmp-2612-ankastre-set', ad: 'Seçili ankastre set alımına 5.000 TL indirim', musteriAd: 'Ankastre set kampanyası', kampanya: 5000, hakedis: 3700,
      slotlar: [yuva('Seçili fırın', ['Ankastre Fırın'], SECILI_FIRIN, [], ['HB011*']), yuva('Ocak', ['Ocak'], [], [], GIRIS_OCAK), yuva('Davlumbaz', ['Davlumbaz'], [], [], GIRIS_DAVLUMBAZ)],
      not: 'Seçili ankastre fırınlarla (HB012FBH1T, HB012FBB1T, HB012FBW1T ve phase out iQ300 / iQ500 modeller; listede HB514FBR1T) fırın + ocak + davlumbaz set alana 5.000 TL indirim. KDV dahil 3.700 TL hak ediş ödenir. ' + GIRIS_NOTU,
    },
    {
      ...aralik, id: 'kmp-2612-ankastre-davlumbaz', ad: 'Seçili fırınlarla ankastre set alana LC63KPJ60T davlumbaz hediye', musteriAd: 'Ankastre set kampanyası (davlumbaz hediye)', kampanya: 11200, hakedis: 8800,
      slotlar: [yuva('Seçili fırın', ['Ankastre Fırın'], DAVLUMBAZ_HEDIYE_FIRIN, [], ['HB011*']), yuva('Ocak', ['Ocak'], [], [], GIRIS_OCAK), yuva('Davlumbaz', ['Davlumbaz'], [], [], GIRIS_DAVLUMBAZ)],
      not: 'Seçili ankastre fırınlarla set (fırın + ocak + davlumbaz) alana 11.200 TL indirim uygulanır (LC63KPJ60T davlumbaz hediye). KDV dahil 8.800 TL hak ediş ödenir. Şeref\'in Aralık set listesindeki gibi giriş modeller dışındaki bütün davlumbazlarla (LC63KPJ20T/60T/61T, LC64KPJ…, LC66KPJ70T) uygulanır. ' + GIRIS_NOTU,
    },
    {
      ...aralik, id: 'kmp-2612-faem', ad: '150.000 TL ve üzeri beyaz eşya alana kahve makinesinde 14.995 TL indirim', musteriAd: 'Kahve makinesi kampanyası', kampanya: 14995, hakedis: 15000,
      // Şeref, 5 Ara 2026: "Perakende fiyatı olan tüm kahve makineleri 15.000₺ indirime giriyor": Aralık Bundle sayfasındaki 17 model
      // değil bütün kahve makineleri (hepsi tam otomatik). Özel fiyatlı kahve makinesi (kampanyalı, EX, dinamik) girmez (ozelHaric;
      // Mito, 5 Ara 2026: "özel fiyatlıysa kahve makinelerinde olmaması gerekiyor")
      slotlar: [{ ...yuva('Kahve makinesi', ['Kahve Makinesi']), ozelHaric: true }],
      esik: { tutar: 150000, kategoriler: BEYAZ_ANKASTRE },
      not: "150.000 TL ve üzeri beyaz eşya alımında (buzdolabı, çamaşır, bulaşık, kurutma, derin dondurucu ve ankastre ürünler) TP551E19 tam otomatik kahve makinesi %50 (14.995 TL) indirimli; diğer tam otomatik kahve makinelerinde aynı tutarda indirim. Perakende fiyatı olan bütün kahve makinelerine uygulanır: kahve makinesi kendi fiyatıyla kalır, hak ediş toplamdan düşülür. Özel fiyatlı (kampanyalı, EX ya da dinamik listede özel fiyatı olan) kahve makinesi bu kampanyaya girmez, özel fiyatıyla satılır. KDV dahil 15.000 TL fiyat farkı hak edişi ödenir. Kahve makineleri için 7 Ocak'a kadar montaj şartı var. Sistem 150.000 TL'yi satır iskontolarından sonraki tutarla hesaplar ve teklif başına bir kahve makinesine uygular.",
    },
  ];
}

// ---------- yetki ----------
export const aktifKullanici = (d) => (d.kullanicilar.find((k) => k.id === d.oturum) || null);
export const yoneticiMi = (k) => !!k && k.rol === 'yonetici';
export const tumunuGorur = (k) => yoneticiMi(k) || !!(k && k.yetki.tumunuGor);
export function gorunurTeklifler(d, k) {
  return tumunuGorur(k) ? d.teklifler : d.teklifler.filter((t) => t.sube === k.sube);
}
export const kullaniciBul = (d, id) => d.kullanicilar.find((k) => k.id === id);
// Şubeler birbirinin tekliflerini (ürün, fiyat, durum) görebilir; müşterinin adı ve telefonu (cari / şirket adı)
// yalnız teklifi veren şubede ve yöneticide görünür (Şeref, 28 Kas).
export const musteriGizli = (t, k) => !!t && !!k && !yoneticiMi(k) && t.sube !== k.sube;

// ---------- durum ----------
export const DURUMLAR = {
  taslak: { ad: 'Taslak', renk: 'gri' },
  'onay-bekliyor': { ad: 'Onay bekliyor', renk: 'amber' },
  gonderildi: { ad: 'Gönderildi', renk: 'mavi' },
  goruldu: { ad: 'Müşteri gördü', renk: 'teal' },
  onaylandi: { ad: 'Onaylandı', renk: 'yesil' },
  'acik-hesap': { ad: 'Açık hesap', renk: 'mor' },
  reddedildi: { ad: 'Reddedildi', renk: 'kirmizi' },
  'suresi-doldu': { ad: 'Süresi doldu', renk: 'gri' },
  'otomatik-red': { ad: 'Otomatik red', renk: 'kirmizi' },
  tamamlanmadi: { ad: 'Tamamlanmadı', renk: 'turuncu' },
};
// Fiyat listesi her ay yenilenir (Şeref, 3 Ara 2026). Geçen aydan kalıp satışa dönmeyen teklif (taslak, onay bekleyen, müşterideki)
// "Otomatik red" olur: düzenlenemez, müşteri linki kapanır, yalnız kopyalanır (kopya güncel fiyatla gelir). Satış kapanırken ödeme
// şekli (nakit / kart) girilir; onaylanıp ödemesi girilmeden ayı kapanan sipariş "Tamamlanmadı" olur ve satışlardan çıkar (raporda
// "Tamamlanmayan siparişler"); ödeme sonradan girilirse satışa döner. Durumlar hesapla bulunur, veritabanındaki durum değişmez.
export const ODEMELER = { nakit: 'Nakit / havale', kart: 'Kart', online: 'Siemens online', parcali: 'Parçalı ödeme', acik: 'Açık hesap (kapora)' };
// Siemens online (Şeref, 13 Ara 2026: "Siemens online satış oluyor bunlar. Tahsilat kısmına Siemens online tahsilat eklememiz
// lazım"; "banka farketmez zaten link müşteriye gidiyor istediği gibi ödüyor müşteri siemens alıyor ödemeyi"): müşteri Siemens'in
// ödeme linkiyle öder; banka, taksit ve vade farkı mağazanın değildir. t.odeme 'online', t.onlineTutar (linkle ödenen tutar),
// t.onlineHesap (o anki teklif tutarı). Parçalı ödemede, kaporada ve tahsilatta parça { tur: 'online', tutar }: peşin karşılığı
// tutarın kendisidir. Raporda ödeme kutularından ayrı "Siemens online" kutusunda sayılır.
// Kart türü (Şeref, 10 Ara 2026: "debit kart ve kredi kartı da farklıymış ve kredi kartlarının da bankalarına göre komisyon oranları
// mevcut … mağaza temsilcisi satışı kartla bastığında debit mi, kredit mi olduğunu bassın ve çıkan sonuca göre tutarı girerek orada
// şekillendirme yapabilsin"): t.kartTur 'debit' banka kartıdır (tek çekim, t.taksit 1, program yok; tutar peşin × (1 + debit oranı)).
// kartTur yoksa kredi kartıdır (10 Ara'dan önceki bütün kart satışları kredi kartı girildi). Kredi kartında tek çekimde de kartın
// programı (bankası) yazılır (t.kartProgram; listede olmayan kart "Diğer kart"), oran o bankanın tek çekim oranı. Parçalı ödemede,
// kaporada ve tahsilatta parça { tur: 'kart', kartTur: 'debit', taksit: 1, tutar, pesin }.
// (yalnız kart ödemesinde ve kart parçasında bakılır)
export const debitMi = (x) => !!x && x.kartTur === 'debit';
// Kartla ödemede tek çekim mi, kaç taksit mi olduğu da girilir (t.taksit: 1 = tek çekim, 2–9 = taksit; Şeref, 4 Ara 2026:
// "taksitli satış ise kaç taksit olduğu yazıyor"). 4 Ara'dan önce girilen kart satışlarında taksit yoktur, yalnız "Kredi kartı" yazar.
// Kartla çekilen tutar da girilir (Şeref, 4 Ara 2026): t.kartProgram (taksitte kartın programı, ör. Bonus), t.kartTutar (elle
// düzeltilmiş, küsüratsız tutar), t.kartHesap (taksit tablosuyla hesaplanan). Raporda satış tutarı bu tutardır (satisTutari).
// Nakit / havalede de alınan tutar düzenlenir ve paranın geldiği yer girilir (Şeref, 4 Ara 2026: "hangi bankaya havale edildiği ya
// da nakit nereye geldiği"): t.nakitYeri (NAKIT_YERLERI'nden: mağaza kasası ya da havale yapılan banka), t.nakitTutar (alınan),
// t.nakitHesap (o anki teklif tutarı).
export const NAKIT_YERLERI = ['Mağaza kasa', 'Garanti Bankası', 'Akbank', 'Yapı Kredi', 'İş Bankası', 'Ziraat Bankası', 'QNB Finansbank',
  'VakıfBank', 'Halkbank', 'TEB'];
// Parçalı ödeme (Şeref, 5 Ara 2026: "teklif tutarının bir kısmını nakit bir kısmını kartla verenler için … tutar girilme alanında
// parçalı olarak girebilsinler, … rapora da yansısın"): t.odeme 'parcali', t.parcalar (en az iki parça), t.parcaliHesap (o anki
// teklif tutarı). Parça { tur: 'nakit', yer, tutar } (alınan tutar ve paranın geldiği yer) ya da { tur: 'kart', taksit, program,
// tutar, pesin } (kartla çekilen tutar ve vade farkı düşülmüş peşin karşılığı). İki kart da olur. Parçaların peşin karşılıkları
// toplamı teklif tutarından en çok 2.000 TL oynayabilir; satış tutarı parçaların toplamıdır, raporda her parça kendi kutusunda sayılır.
const parcaTutar = (p) => Number(p && p.tutar) || 0;
const gecerliParcalar = (t) => (t.parcalar || []).filter((p) => p && parcaTutar(p) > 0);
// uzun: kart programı, kartla çekilen ya da nakit alınan tutar da yazılır (teklif sayfası, geçmiş)
export const tlKurus = (x) => (Number.isInteger(Math.round((x || 0) * 100) / 100)
  ? tl(x) : new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x) + ' TL');
// parça yazısı. Uzun: "Mağaza kasa 50.000 TL", "Kredi kartı 6 taksit (Bonus) 75.500 TL", "Banka kartı (debit) 30.300 TL",
// "Siemens online 20.000 TL"; kısa: "nakit", "havale", "6 taksit", "tek çekim", "debit", "Siemens online"
// açık hesabın kaporası "Kapora …" diye yazılır: "Kapora Mağaza kasa 10.000 TL", kısa "kapora nakit"
export const parcaYazi = (p, uzun = true) => {
  const on = p.kapora ? (uzun ? 'Kapora ' : 'kapora ') : '';
  if (p.tur === 'nakit') {
    if (!uzun) return on + (!p.yer || p.yer === NAKIT_YERLERI[0] ? 'nakit' : 'havale');
    return `${on}${p.yer || 'Nakit / havale'} ${tlKurus(parcaTutar(p))}`;
  }
  if (p.tur === 'online') return uzun ? `${on}Siemens online ${tlKurus(parcaTutar(p))}` : on + 'Siemens online';
  if (debitMi(p)) return uzun ? `${on}${on ? 'banka' : 'Banka'} kartı (debit) ${tlKurus(parcaTutar(p))}` : on + 'debit';
  const n = Number(p.taksit) || 0;
  const tk = n > 1 ? `${n} taksit` : n === 1 ? 'tek çekim' : 'kart';
  return uzun ? `${on}${on ? 'kredi' : 'Kredi'} kartı ${tk}${p.program ? ` (${p.program})` : ''} ${tlKurus(parcaTutar(p))}` : on + tk;
};
// Açık hesap (Şeref, 9 Ara 2026: "insanlar satın almadan önce kapora bırakabiliyorlar, fiyatı sabitlemek için; daha sonra ay
// içerisinde tamamlıyorlar"; işletme kaporayı ne türde aldığını yazar; raporda "açık hesap", dokununca hangi hesaplar olduğu).
// Satış kapora alınınca kapanır, fiyat sabitlenir; kalan sonra tahsil edilir. t.odeme 'acik'; t.parcalar alınan ödemeler: ilki kapora
// ({ ...parça, kapora: true, tarih }), sonrakiler tahsilat ({ ...parça, tarih }); parça biçimi parçalı ödemedeki gibi (nakitte yer,
// kartta taksit, program, kartla çekilen tutar ve peşin karşılığı). t.acikHesap { acilis (kapora anı), sonGun ('YYYY-MM-DD', kalanın
// son ödeme günü, varsayılan kapora ayının son günü), hesap (teklif tutarı) }. Kalan (peşin) = teklif tutarı − alınanların peşin
// karşılığı (kartta vade farkı düşülür). Kalan tahsil edilince hesap kapanır: ödeme parçalı olur (kapora + tahsilatlar),
// t.acikHesap.kapanis yazılır. Müşteri vazgeçerse teklif reddedilir (t.acikHesap.iptal), kapora kaydı kalır.
// Açık hesap satıştır (kapora günü sayılır); satış tutarı alınanlar + kalan (peşin), ödeme kutularına yalnız alınanlar girer.
export const parcaPesin = (p) => (p && p.tur === 'kart' && Number(p.pesin) > 0 ? Number(p.pesin) : parcaTutar(p));
export const acikHesapMi = (t) => !!t && t.durum === 'onaylandi' && t.odeme === 'acik';
export const kaporaParcasi = (t) => ((t && t.parcalar) || []).find((p) => p && p.kapora) || null;
// kalan (peşin): teklif tutarı (genel; verilmezse kapora anındaki tutar) − alınanların peşin karşılığı
export function acikKalan(t, genel) {
  const g = Number(genel != null ? genel : t.acikHesap && t.acikHesap.hesap) || 0;
  const alinan = gecerliParcalar(t).reduce((a, p) => a + parcaPesin(p), 0);
  return Math.max(0, Math.round((g - alinan) * 100) / 100);
}
export const yerelGun = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// kalanın son ödeme günü (YYYY-MM-DD): girilmediyse kapora ayının son günü
export const acikSonGun = (t) => (t.acikHesap && /^\d{4}-\d{2}-\d{2}$/.test(t.acikHesap.sonGun || '') ? t.acikHesap.sonGun
  : yerelGun(new Date(aySonu((t.acikHesap && t.acikHesap.acilis) || new Date().toISOString()))));
// "YYYY-MM-DD" → yerel gün başı (tarih() ile yazmak için ISO)
export const gunTarihi = (g) => { const [y, m, d] = String(g).split('-').map(Number); return new Date(y, m - 1, d, 12).toISOString(); };
// son ödeme gününe kalan gün: bugün son günse 0, geçtiyse eksi
export function acikGunFarki(t) {
  const [y, m, g] = acikSonGun(t).split('-').map(Number);
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, g) - bugun) / 864e5);
}
export const odemeYazi = (t, uzun = false) => {
  if (!t || !t.odeme) return '';
  const ad = ODEMELER[t.odeme] || t.odeme;
  if (t.odeme === 'acik') {
    // kısa yazı (listeler) yuvarlar; uzun yazı (geçmiş kaydı) kartlı kaporada kuruşu da yazar
    const k = acikKalan(t);
    if (!uzun) return `Açık hesap · kalan ${tl(k)}`;
    return [ad, gecerliParcalar(t).map((x) => parcaYazi(x, true)).join(' + '), `kalan ${tlKurus(k)}`].filter(Boolean).join(' · ');
  }
  if (t.odeme === 'parcali') {
    const p = gecerliParcalar(t);
    return [uzun ? ad : 'Parçalı', p.map((x) => parcaYazi(x, uzun)).join(' + ')].filter(Boolean).join(' · ');
  }
  if (t.odeme === 'nakit') return [ad, t.nakitYeri, uzun && t.nakitTutar > 0 ? tlKurus(t.nakitTutar) : ''].filter(Boolean).join(' · ');
  if (t.odeme === 'online') return [ad, uzun && t.onlineTutar > 0 ? tlKurus(t.onlineTutar) : ''].filter(Boolean).join(' · ');
  if (t.odeme !== 'kart') return ad;
  if (debitMi(t)) return ['Banka kartı (debit)', uzun && t.kartTutar > 0 ? tlKurus(t.kartTutar) : ''].filter(Boolean).join(' · ');
  if (!t.taksit) return 'Kredi kartı';
  let s = `Kredi kartı · ${t.taksit > 1 ? t.taksit + ' taksit' : 'tek çekim'}`;
  if (uzun && t.kartProgram) s += ` (${t.kartProgram})`;
  if (uzun && t.kartTutar > 0) s += ` · ${tlKurus(t.kartTutar)}`;
  return s;
};
// raporda ödeme türü: nakit, debit (banka kartı), tek (kredi kartıyla tek çekim), taksit (kredi kartıyla 2+ taksit), kart (taksiti
// girilmemiş eski kart satışı), online (Siemens online), '' (ödeme girilmedi). Şeref, 4 Ara 2026: "taksitli mi kredi kartı mı olduğu
// ve kaç taksit olduğu" raporda görünsün; 10 Ara 2026: debit kart ayrı; 13 Ara 2026: Siemens online ayrı.
export const odemeTuru = (t) => {
  if (t.odeme === 'parcali') return 'parcali';
  if (t.odeme === 'acik') return 'acik';
  if (t.odeme === 'nakit') return 'nakit';
  if (t.odeme === 'online') return 'online';
  if (t.odeme !== 'kart') return '';
  if (debitMi(t)) return 'debit';
  const n = Number(t.taksit) || 0;
  return n > 1 ? 'taksit' : n === 1 ? 'tek' : 'kart';
};
// satış tutarı (rapor, özet): kartla ödenen satışta kartla çekilen tutar, nakitte alınan tutar, girilmediyse teklif tutarı (peşin).
// Şeref, 4 Ara 2026: "taksit tutarı belirlendikten sonra raporda satış tutarı da aynı tutar yazmalı". Kâr ve iskonto peşin (nakit)
// fiyattan hesaplanır: vade farkı ve küsürat düzeltmesi kâra yansımaz.
export const satisTutari = (t, genel) => {
  // açık hesap: alınanlar (kapora ve tahsilatlar, kartta kartla çekilen) + kalan (peşin); kalan tahsil edilince parçalı ödemeye döner
  if (t && t.odeme === 'acik') return Math.round((gecerliParcalar(t).reduce((a, p) => a + parcaTutar(p), 0) + acikKalan(t, genel)) * 100) / 100;
  if (t && t.odeme === 'parcali') {
    const s = gecerliParcalar(t).reduce((a, p) => a + parcaTutar(p), 0);
    if (s > 0) return Math.round(s * 100) / 100;
  }
  if (t && t.odeme === 'kart' && Number(t.kartTutar) > 0) return Number(t.kartTutar);
  if (t && t.odeme === 'nakit' && Number(t.nakitTutar) > 0) return Number(t.nakitTutar);
  if (t && t.odeme === 'online' && Number(t.onlineTutar) > 0) return Number(t.onlineTutar);
  return genel;
};
export const ODEME_TURLERI = { nakit: 'Nakit / havale', debit: 'Banka kartı (debit)', tek: 'Kredi kartı tek çekim', taksit: 'Taksitli',
  kart: 'Kredi kartı (taksit girilmedi)', online: 'Siemens online', parcali: 'Parçalı ödeme', acik: 'Açık hesap' };
// her ödemeyi parçalara çevirir (rapor, Excel): nakit ve kart satışı tek parçadır (tutarı satış tutarı); ödeme girilmediyse boş
export const odemeParcalari = (t, genel) => {
  if (!t || !t.odeme) return [];
  if (t.odeme === 'parcali' || t.odeme === 'acik') return gecerliParcalar(t); // açık hesapta yalnız alınanlar (kalan parça değil)
  const tutar = satisTutari(t, genel);
  if (t.odeme === 'nakit') return [{ tur: 'nakit', yer: t.nakitYeri || '', tutar }];
  if (t.odeme === 'online') return [{ tur: 'online', tutar }];
  if (t.odeme === 'kart') return [{ tur: 'kart', ...(debitMi(t) ? { kartTur: 'debit' } : {}), taksit: Number(t.taksit) || 0, program: t.kartProgram || '', tutar }];
  return [];
};
// parçanın rapordaki ödeme türü: nakit, debit (banka kartı), tek (kredi kartıyla tek çekim), taksit (2+ taksit), kart (taksiti
// girilmemiş eski kart satışı), online (Siemens online)
export const parcaTuru = (p) => (p.tur === 'nakit' ? 'nakit' : p.tur === 'online' ? 'online' : debitMi(p) ? 'debit' : Number(p.taksit) > 1 ? 'taksit' : Number(p.taksit) === 1 ? 'tek' : 'kart');
// satışın değdiği ödeme türleri (rapordaki kutular ve süzme): parçalı satış birden çok türe değer
export const odemeTurleri = (t, genel) => [...new Set(odemeParcalari(t, genel).map(parcaTuru))];
const ODEME_BASLANGIC = '2026-12-01'; // bu tarihten önce kapanan satışlarda ödeme şekli sorulmaz
// satış tarihi: teklifin "satış oldu" ya da müşteri onayı anı
export function satisTarihi(t) {
  const g = [...(t.gecmis || [])].reverse().find((x) => /Satış kapandı|Müşteri teklifi onayladı/.test(x.olay));
  return g ? g.t : t.olusturma;
}
// onaylanmış ama ödeme şekli girilmemiş sipariş
export const odemeBekliyor = (t) => t.durum === 'onaylandi' && !t.odeme && satisTarihi(t) >= ODEME_BASLANGIC;
export function gercekDurum(t) {
  if (acikHesapMi(t)) return 'acik-hesap'; // kapora alındı, kalan bekleniyor: satış sayılır, fiyat sabit (otomatik red ve tamamlanmadı olmaz)
  const buAy = fiyatAyi(new Date().toISOString());
  if (['taslak', 'onay-bekliyor', 'gonderildi', 'goruldu'].includes(t.durum) && fiyatAyi(t.olusturma) < buAy) return 'otomatik-red';
  if (odemeBekliyor(t) && fiyatAyi(satisTarihi(t)) < buAy) return 'tamamlanmadi';
  if ((t.durum === 'gonderildi' || t.durum === 'goruldu') && kalanGun(t.gecerlilik) < 0) return 'suresi-doldu';
  return t.durum;
}
// satış: onaylanmış ve tamamlanmamış sayılmayan sipariş (bu ay ödemesi girilmemiş olan da satıştır); açık hesap (kaporalı) da satıştır
export const satisMi = (t) => ['onaylandi', 'acik-hesap'].includes(gercekDurum(t));
export const acikMi = (t) => ['gonderildi', 'goruldu', 'onay-bekliyor'].includes(gercekDurum(t));

// ---------- çakışma ----------
// "Ayşe Nur Demir" → { isimler: ['ayse', 'nur'], soyisim: 'demir' } (Türkçe harfler sadeleşir: ş→s, ı→i)
export function adParcala(ad) {
  const p = adNorm(ad).split(' ').filter(Boolean);
  if (p.length < 2) return { isimler: p, soyisim: '' };
  return { isimler: p.slice(0, -1), soyisim: p[p.length - 1] };
}
// girilen müşteri ile önceki teklifin müşterisini isim, soyisim ve telefonda ayrı ayrı karşılaştırır
export function musteriEslesme(a, b) {
  const ta = telNorm(a.tel);
  const tb = b.telNorm || telNorm(b.tel);
  const pa = adParcala(a.ad);
  const pb = adParcala(b.ad);
  const isim = pa.isimler.length > 0 && pb.isimler.length > 0
    && (pa.isimler[0] === pb.isimler[0] || pa.isimler.some((x) => x.length >= 3 && pb.isimler.includes(x))); // "Ayşe" ile "Ayşe Nur" eşleşir
  const soyisim = !!pa.soyisim && pa.soyisim === pb.soyisim;
  const tel = ta.length === 10 && ta === tb;
  return { isim, soyisim, tel };
}
// çakışma: telefon aynıysa kesin (aynı kişi ya da aynı hane); telefon farklı ama isim ve soyisim aynıysa olası (adaşı olabilir)
export function oncekiTeklifler(d, musteri, haricId) {
  const sinir = Date.now() - d.ayarlar.cakismaGun * 864e5;
  const aday = d.teklifler.filter((t) => t.id !== haricId && t.durum !== 'taslak' && new Date(t.olusturma).getTime() >= sinir);
  const sirala = (a) => a.sort((x, y) => new Date(y.olusturma) - new Date(x.olusturma));
  const kesin = [];
  const olasi = [];
  const eslesme = {};
  for (const t of aday) {
    const e = musteriEslesme(musteri, t.musteri);
    if (e.tel) kesin.push(t);
    else if (e.isim && e.soyisim) olasi.push(t);
    else continue;
    eslesme[t.id] = e;
  }
  return { kesin: sirala(kesin), olasi: sirala(olasi), eslesme };
}
// teklifteki her kalem için başka şubenin aynı müşteriye verdiği son fiyat
export function fiyatKarsilastir(d, teklif, onceki, sube) {
  const adim = d.ayarlar.yuvarlama;
  const diger = onceki.filter((t) => t.sube !== sube);
  const sonuc = {};
  for (const k of teklif.kalemler) {
    for (const t of diger) {
      const pk = t.kalemler.find((x) => x.kod === k.kod);
      if (pk) {
        const once_ = efektifBirim(t, pk, adim);
        const simdi = efektifBirim(teklif, k, adim);
        sonuc[k.kod] = { teklif: t, kalem: pk, once: once_, simdi, fark: simdi - once_ };
        break;
      }
    }
  }
  return sonuc;
}

// ---------- müşteri linki ----------
function b64Yaz(str) {
  const b = new TextEncoder().encode(str);
  let s = '';
  b.forEach((x) => { s += String.fromCharCode(x); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64Oku(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
export function teklifPaketi(t, d) {
  const k = kullaniciBul(d, t.kullaniciId);
  return {
    v: 1, id: t.id, a: t.linkAnahtar || '', d: t.olusturma, g: t.gecerlilik, s: t.sube, h: k ? k.ad : '', hu: (k && k.unvan) || '', ht: (k && k.tel) || '',
    m: t.musteri.ad, e: t.ekIskonto || 0, n: t.notMusteri || '', r: d.ayarlar.yuvarlama, fm: t.fiyatModu || 'perakende',
    // 7. alan: özel fiyat listesi (kampanya, ex); stok ve teşhir notu müşteriye gitmez
    l: t.kalemler.map((x) => [x.kod, x.ad, x.adet, x.perakende, x.iskonto || 0, x.fiyat, x.liste || null]),
    // kampanyalar: [ad, düşülen tutar, ürün kodları]; hediyeler: [ad, hediye ürün kodu]. Duyurulan indirim müşteriye gitmez.
    k: (t.kampanyalar || []).filter((x) => x.hakedis > 0).map((x) => [x.musteriAd || x.ad, x.hakedis, x.kodlar]),
    hd: (t.kampanyalar || []).filter((x) => x.tur === 'hediye' && x.hediyeKod).map((x) => [x.ad, x.hediyeKod]),
    c: (t.cekler || []).map((x) => [x.kod, x.tutar, x.musteriAd || 'Hediye çeki']),
    // o: oluşturulmamış teklifin önizlemesi (yeni teklif ekranındaki "Müşteri görünümü"; teklif no ve anahtar yok)
    ...(t.onizleme ? { o: 1 } : {}),
  };
}
// kısa link: #/k/<teklif no>.<anahtar>; müşteri sayfası teklifi sunucudan okur (musteri_paket). Eski uzun linkler (#/t/…) çalışmaya devam eder.
export function musteriLinki(t, d, onizleme) {
  const kok = location.origin + location.pathname;
  if (!t.linkAnahtar) return kok + '#/t/' + b64Yaz(JSON.stringify(teklifPaketi(t, d))) + (onizleme ? '?onizleme' : '');
  return kok + '#/k/' + t.id + '.' + t.linkAnahtar + (onizleme ? '?onizleme' : '');
}
export async function musteriPaketAl(id, anahtar) {
  if (!sb || !id || !anahtar) return null;
  const { data, error } = await sb.rpc('musteri_paket', { p_id: id, p_anahtar: anahtar });
  if (error) throw new Error(error.message);
  return data && data.v === 1 && Array.isArray(data.l) ? data : null;
}
export function paketCoz(p) {
  try {
    const o = JSON.parse(b64Oku(p));
    if (!o || o.v !== 1 || !Array.isArray(o.l)) return null;
    return o;
  } catch (e) { return null; }
}
export function waLink(tel, metin) {
  const d = telNorm(tel);
  return 'https://wa.me/' + (d.length === 10 ? '90' + d : '') + '?text=' + encodeURIComponent(metin);
}

// ---------- tohum veri ----------
