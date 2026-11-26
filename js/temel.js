// Teklif sistemi demo — veri, hesap ve yardımcılar
import { useState, useEffect } from '../vendor/preact-htm.js';
import { DEMO_KATALOG } from './katalog.js?v=2';

export const SUBELER = ['Alsancak', 'Göztepe', 'Karşıyaka', 'Menderes'];
export const SUBE_RENK = { Alsancak: '#148A88', 'Göztepe': '#2E6BD6', 'Karşıyaka': '#D4580F', Menderes: '#7A4CD9' };
export const MERKEZ_TEL = '0850 307 02 57';

// ---------- biçim ----------
const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
export const sayi = (x) => nf.format(Math.round(x || 0));
export const tl = (x) => nf.format(Math.round(x || 0)) + ' TL';
export const yuzde = (oran) => '%' + String(Math.round(oran * 1000) / 10).replace('.', ',');
export const yuzdeSayi = (x) => '%' + String(Math.round((x || 0) * 10) / 10).replace('.', ',');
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
  const t = String(s || '').trim();
  if (!t) return NaN;
  // 1.234,50 → 1234.50 ; 1234.5 → 1234.5 ; 44680 → 44680
  if (/,/.test(t)) return parseFloat(t.replace(/\./g, '').replace(',', '.').replace(/[^\d.\-]/g, ''));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseFloat(t.replace(/\./g, ''));
  return parseFloat(t.replace(/[^\d.\-]/g, ''));
};

// ---------- hesap ----------
export function yuvarla(x, adim) {
  adim = adim || 1;
  return Math.floor((x + 1e-6) / adim) * adim;
}
export function birimNet(kalem, adim) {
  const i = kalem.iskonto || 0;
  if (!i) return kalem.perakende;
  return yuvarla(kalem.perakende * (1 - i / 100), adim);
}
export function hesapla(kalemler, ekIskonto, adim) {
  let liste = 0, ara = 0, toptan = 0;
  const satirlar = kalemler.map((k) => {
    const birim = birimNet(k, adim);
    const toplam = birim * k.adet;
    liste += k.perakende * k.adet;
    ara += toplam;
    toptan += (k.toptan || 0) * k.adet;
    return { ...k, birim, toplam };
  });
  const genel = ekIskonto ? yuvarla(ara * (1 - ekIskonto / 100), adim) : ara;
  return {
    satirlar, liste, ara, genel, toptan,
    satirIndirim: liste - ara,
    ekTutar: ara - genel,
    indirim: liste - genel,
    indirimOran: liste ? (liste - genel) / liste : 0,
    kar: genel - toptan,
    karOran: genel ? (genel - toptan) / genel : 0,
  };
}
// satırın ek iskonto dahil birim fiyatı (karşılaştırma için)
export const efektifBirim = (teklif, kalem, adim) => birimNet(kalem, adim) * (1 - (teklif.ekIskonto || 0) / 100);
export const toplamIskonto = (i, e) => (1 - (1 - (i || 0) / 100) * (1 - (e || 0) / 100)) * 100;

// ---------- depolama ----------
const ANAHTAR = 'sa-teklif-demo-v1';
let db = null;
const dinleyiciler = new Set();
const haber = () => dinleyiciler.forEach((f) => f());

export function dbYukle() {
  try {
    const s = localStorage.getItem(ANAHTAR);
    if (s) {
      const d = JSON.parse(s);
      if (d && d.surum === 1) { db = d; return db; }
    }
  } catch (e) { /* bozuk veri → yeniden tohumla */ }
  db = tohumla();
  kaydet();
  return db;
}
export function kaydet() {
  try { localStorage.setItem(ANAHTAR, JSON.stringify(db)); } catch (e) { console.warn('kaydedilemedi', e); }
}
export function degistir(fn) { fn(db); kaydet(); haber(); }
export function sifirla() { localStorage.removeItem(ANAHTAR); db = tohumla(); kaydet(); haber(); }
export const veri = () => db;
export function useDb() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((x) => x + 1);
    dinleyiciler.add(f);
    return () => dinleyiciler.delete(f);
  }, []);
  return db;
}
// başka sekmede (ör. müşteri sayfası) yapılan değişikliği yakala
window.addEventListener('storage', (e) => {
  if (e.key === ANAHTAR && e.newValue) {
    try { db = JSON.parse(e.newValue); haber(); } catch (er) { /* yok say */ }
  }
});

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
  return urunler
    .filter((x) => x.kod !== u.kod && x.kategori === u.kategori && x.perakende && !x.pasif)
    .map((x) => [ortak(x.kod, u.kod), x])
    .sort((a, b) => b[0] - a[0] || a[1].perakende - b[1].perakende)
    .slice(0, limit)
    .map((x) => x[1]);
}
export function kategoriler(urunler) {
  const sira = ['Buzdolabı', 'Çamaşır Makinesi', 'Kurutma Makinesi', 'Bulaşık Makinesi', 'Ankastre Fırın', 'Ocak', 'Davlumbaz', 'Kahve Makinesi', 'Süpürge', 'Set'];
  const var_ = [...new Set(urunler.filter((u) => u.perakende && !u.pasif).map((u) => u.kategori))];
  return var_.sort((a, b) => (sira.indexOf(a) + 99) % 99 - (sira.indexOf(b) + 99) % 99 || a.localeCompare(b, 'tr'));
}
export const kategoriKisa = (k) => ({ 'Çamaşır Makinesi': 'Çamaşır', 'Kurutma Makinesi': 'Kurutma', 'Bulaşık Makinesi': 'Bulaşık', 'Kahve Makinesi': 'Kahve', 'Ankastre Fırın': 'Fırın' }[k] || k);
export function kategoriTahmin(kod) {
  const p = [['KG', 'Buzdolabı'], ['KD', 'Buzdolabı'], ['KI', 'Buzdolabı'], ['WG', 'Çamaşır Makinesi'], ['WM', 'Çamaşır Makinesi'], ['WQ', 'Kurutma Makinesi'], ['WT', 'Kurutma Makinesi'], ['SN', 'Bulaşık Makinesi'], ['SR', 'Bulaşık Makinesi'], ['VS', 'Süpürge'], ['BC', 'Süpürge'], ['TE', 'Kahve Makinesi'], ['TP', 'Kahve Makinesi'], ['TQ', 'Kahve Makinesi'], ['HB', 'Ankastre Fırın'], ['HI', 'Ankastre Fırın'], ['HU', 'Ankastre Fırın'], ['EO', 'Ocak'], ['EC', 'Ocak'], ['EX', 'Ocak'], ['ET', 'Ocak'], ['LC', 'Davlumbaz'], ['LI', 'Davlumbaz'], ['SET', 'Set']];
  const k = String(kod || '').toUpperCase();
  const m = p.find(([a]) => k.startsWith(a));
  return m ? m[1] : 'Diğer';
}

// ---------- yetki ----------
export const aktifKullanici = (d) => (d.kullanicilar.find((k) => k.id === d.oturum) || null);
export const yoneticiMi = (k) => !!k && k.rol === 'yonetici';
export const tumunuGorur = (k) => yoneticiMi(k) || !!(k && k.yetki.tumunuGor);
export function gorunurTeklifler(d, k) {
  return tumunuGorur(k) ? d.teklifler : d.teklifler.filter((t) => t.sube === k.sube);
}
export const kullaniciBul = (d, id) => d.kullanicilar.find((k) => k.id === id);

// ---------- durum ----------
export const DURUMLAR = {
  taslak: { ad: 'Taslak', renk: 'gri' },
  'onay-bekliyor': { ad: 'Onay bekliyor', renk: 'amber' },
  gonderildi: { ad: 'Gönderildi', renk: 'mavi' },
  goruldu: { ad: 'Müşteri gördü', renk: 'teal' },
  onaylandi: { ad: 'Onaylandı', renk: 'yesil' },
  reddedildi: { ad: 'Reddedildi', renk: 'kirmizi' },
  'suresi-doldu': { ad: 'Süresi doldu', renk: 'gri' },
};
export function gercekDurum(t) {
  if ((t.durum === 'gonderildi' || t.durum === 'goruldu') && kalanGun(t.gecerlilik) < 0) return 'suresi-doldu';
  return t.durum;
}
export const acikMi = (t) => ['gonderildi', 'goruldu', 'onay-bekliyor'].includes(gercekDurum(t));

// ---------- çakışma ----------
export function oncekiTeklifler(d, musteri, haricId) {
  const tn = telNorm(musteri.tel);
  const an = adNorm(musteri.ad);
  const sinir = Date.now() - d.ayarlar.cakismaGun * 864e5;
  const aday = d.teklifler.filter((t) => t.id !== haricId && t.durum !== 'taslak' && new Date(t.olusturma).getTime() >= sinir);
  const sirala = (a) => a.sort((x, y) => new Date(y.olusturma) - new Date(x.olusturma));
  const kesin = tn.length === 10 ? aday.filter((t) => t.musteri.telNorm === tn) : [];
  const olasi = !kesin.length && an.length >= 5 ? aday.filter((t) => t.musteri.adNorm === an) : [];
  return { kesin: sirala(kesin), olasi: sirala(olasi) };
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
    v: 1, id: t.id, d: t.olusturma, g: t.gecerlilik, s: t.sube, h: k ? k.ad : '', ht: (k && k.tel) || '',
    m: t.musteri.ad, e: t.ekIskonto || 0, n: t.notMusteri || '', r: d.ayarlar.yuvarlama,
    l: t.kalemler.map((x) => [x.kod, x.ad, x.adet, x.perakende, x.iskonto || 0]),
  };
}
export function musteriLinki(t, d, onizleme) {
  const p = b64Yaz(JSON.stringify(teklifPaketi(t, d)));
  return location.origin + location.pathname + '#/t/' + p + (onizleme ? '?onizleme' : '');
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
function tohumla() {
  const simdi = Date.now();
  const gunOnce = (g, s, dk) => { const t = new Date(simdi); t.setDate(t.getDate() - g); t.setHours(s, dk, 0, 0); return t.toISOString(); };
  const saatOnce = (h) => new Date(simdi - h * 3600e3).toISOString();
  const sonra = (iso, g) => { const t = new Date(iso); t.setDate(t.getDate() + g); return t.toISOString(); };
  const kullanicilar = [
    { id: 'seref', ad: 'Şeref', unvan: 'Yönetici', sube: 'Alsancak', rol: 'yonetici', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: true, maxIskonto: 20 } },
    { id: 'goztepe', ad: 'Göztepe Satış', unvan: 'Satış danışmanı', sube: 'Göztepe', rol: 'satis', tel: '', yetki: { tumunuGor: false, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'karsiyaka', ad: 'Karşıyaka Satış', unvan: 'Satış danışmanı', sube: 'Karşıyaka', rol: 'satis', tel: '', yetki: { tumunuGor: false, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'menderes', ad: 'Menderes Satış', unvan: 'Satış danışmanı', sube: 'Menderes', rol: 'satis', tel: '', yetki: { tumunuGor: false, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
  ];
  const urunler = DEMO_KATALOG.map((u) => ({ ...u }));
  const bul = (kod) => urunler.find((u) => u.kod === kod);
  const T = (no, kid, olusturma, ad, tel, satir, ek, durum, ekstra) => {
    const k = kullanicilar.find((x) => x.id === kid);
    const t = {
      id: no, no, olusturma, kullaniciId: kid, sube: k.sube,
      musteri: { ad, tel, telNorm: telNorm(tel), adNorm: adNorm(ad) },
      kalemler: satir.map(([kod, adet, iskonto]) => {
        const u = bul(kod);
        return { kod, ad: u.ad, kategori: u.kategori, adet, perakende: u.perakende, toptan: u.toptan, iskonto };
      }),
      ekIskonto: ek, durum, gecerlilik: sonra(olusturma, 7), notMusteri: '',
      gecmis: [{ t: olusturma, olay: durum === 'taslak' ? 'Taslak kaydedildi' : 'Teklif oluşturuldu', kim: k.ad }],
    };
    if (durum !== 'taslak' && durum !== 'onay-bekliyor') t.gecmis.push({ t: sonra(olusturma, 0), olay: 'WhatsApp ile gönderildi', kim: k.ad });
    return Object.assign(t, ekstra || {});
  };
  const teklifler = [
    T('TK-0131', 'seref', gunOnce(12, 11, 20), 'Burak Öztürk', '0532 000 00 66', [['WG64K2Z0TR', 1, 5], ['WQ52K200TR', 1, 5]], 0, 'gonderildi'),
    T('TK-0132', 'goztepe', gunOnce(8, 15, 5), 'Hakan Şahin', '0532 000 00 55', [['TQ905R03', 1, 8]], 0, 'reddedildi'),
    T('TK-0133', 'seref', gunOnce(6, 10, 40), 'Elif Arslan', '0532 000 00 33', [['TE657319RW', 1, 5]], 0, 'onaylandi'),
    T('TK-0134', 'seref', gunOnce(5, 16, 10), 'Can Yıldız', '0532 000 00 44', [['SET-ANK-S5', 1, 0], ['KG76NCXE0N', 1, 5]], 0, 'goruldu'),
    T('TK-0135', 'karsiyaka', gunOnce(4, 12, 30), 'Zeynep Koç', '0532 000 00 77', [['VSM120HYG', 1, 5]], 0, 'onaylandi'),
    T('TK-0136', 'menderes', gunOnce(3, 14, 15), 'Ayşe Demir', '0532 000 00 11', [['WG52A203TR', 1, 8], ['WQ52G201TR', 1, 8]], 0, 'goruldu',
      { notMusteri: 'Eski makinenizi teslimatta ücretsiz alıyoruz.' }),
    T('TK-0137', 'karsiyaka', gunOnce(2, 11, 0), 'Murat Kaya', '0532 000 00 22', [['KG86NAID2N', 1, 5], ['SN23II62KT', 1, 5]], 0, 'gonderildi'),
    T('TK-0138', 'goztepe', gunOnce(1, 17, 45), 'Murat Kaya', '0532 000 00 22', [['KG86NAID2N', 1, 8], ['SN23II62KT', 1, 8]], 2, 'gonderildi',
      { cakisma: { var: true, durum: 'acik', ilgili: ['TK-0137'], gerekce: 'Müşteri Karşıyaka\'nın teklifini gösterdi, pazarlıkla indik.' } }),
    T('TK-0139', 'menderes', saatOnce(5), 'Selin Aydın', '0532 000 00 88', [['SET-4B-1', 1, 5]], 7, 'onay-bekliyor'),
    T('TK-0140', 'goztepe', saatOnce(2), 'Kemal Arslan', '0532 000 00 99', [['HU717ABA0T', 1, 5], ['EO6C6PP30O', 1, 5], ['LC64KPJ60T', 1, 5]], 0, 'taslak'),
  ];
  // geçmişe "görüldü" / "onaylandı" adımları
  const ek = (id, olay, iso, kim) => teklifler.find((t) => t.id === id).gecmis.push({ t: iso, olay, kim: kim || 'Müşteri' });
  ek('TK-0133', 'Müşteri linki açtı', gunOnce(6, 13, 2)); ek('TK-0133', 'Müşteri teklifi onayladı', gunOnce(6, 13, 9));
  ek('TK-0134', 'Müşteri linki açtı', gunOnce(4, 21, 30));
  ek('TK-0135', 'Müşteri linki açtı', gunOnce(4, 19, 12)); ek('TK-0135', 'Müşteri teklifi onayladı', gunOnce(3, 10, 4));
  ek('TK-0136', 'Müşteri linki açtı', gunOnce(1, 20, 14));
  ek('TK-0132', 'Müşteri linki açtı', gunOnce(7, 9, 50)); ek('TK-0132', 'Reddedildi: fiyat yüksek bulundu', gunOnce(5, 12, 0), 'Göztepe Satış');
  ek('TK-0138', 'Çakışma uyarısı: Karşıyaka TK-0137 ile farklı fiyat', gunOnce(1, 17, 45), 'Sistem');
  ek('TK-0139', 'Yönetici onayına gönderildi (iskonto sınırı aşıldı)', saatOnce(5), 'Sistem');
  return {
    surum: 1,
    oturum: null,
    sayac: 140,
    kullanicilar,
    ayarlar: { varsayilanIskonto: 5, yuvarlama: 10, gecerlilikGun: 7, cakismaGun: 30, kdvNotu: 'Fiyatlara KDV dahildir.', merkezTel: MERKEZ_TEL, waTel: '' },
    katalog: {
      urunler,
      surum: { ad: 'Kasım 2026 demo listesi', tarih: new Date(simdi).toISOString(), yukleyen: 'Saturday Online', adet: urunler.filter((u) => u.perakende).length, kaynak: 'Fiyat teyit listesi + Kasım %5 çalışma (Excel)' },
      gecmis: [],
      dinamik: { url: '', son: null },
    },
    teklifler,
    demoTuru: true,
  };
}
