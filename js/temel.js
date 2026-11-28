// Teklif sistemi demo — veri, hesap ve yardımcılar
import { useState, useEffect } from '../vendor/preact-htm.js';
import { DEMO_KATALOG } from './katalog.js?v=10';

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
// ürünün teklife girecek toptanı: { toptan, toptanTahmini, toptanNeden? }
export function toptanAl(u, oran) {
  if (u && u.toptan > 0 && !u.toptanYok) return { toptan: u.toptan, toptanTahmini: false };
  const o = oran > 0 ? oran : toptanOrani();
  return { toptan: Math.round(((u && u.perakende) || 0) * o), toptanTahmini: true, toptanNeden: toptanNedenYaz(u && u.toptanYok) };
}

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
// kampanya: BSH'nin bayiye ödediği hak ediş (TL) satır iskontolarından sonra düşülür, ek iskonto en son uygulanır.
// Hak ediş bayiye geri döndüğü için kâra eklenir.
export function hesapla(kalemler, ekIskonto, adim, kampanya = 0) {
  let liste = 0, ara = 0, toptan = 0, tahmini = 0;
  const satirlar = kalemler.map((k) => {
    const birim = birimNet(k, adim);
    const toplam = birim * k.adet;
    liste += k.perakende * k.adet;
    ara += toplam;
    toptan += (k.toptan || 0) * k.adet;
    if (k.toptanTahmini) tahmini++;
    return { ...k, birim, toplam };
  });
  kampanya = Math.min(kampanya || 0, ara);
  const kampanyali = ara - kampanya;
  const genel = ekIskonto ? yuvarla(kampanyali * (1 - ekIskonto / 100), adim) : kampanyali;
  const gelir = genel + kampanya;
  return {
    satirlar, liste, ara, kampanya, kampanyali, genel, toptan, tahmini,
    satirIndirim: liste - ara,
    ekTutar: kampanyali - genel,
    indirim: liste - genel,
    indirimOran: liste ? (liste - genel) / liste : 0,
    kar: gelir - toptan,
    karOran: gelir ? (gelir - toptan) / gelir : 0,
  };
}
// kampanya indiriminin bir ürüne düşen payı (adet başına), fiyatıyla orantılı
export function kampanyaPayi(teklif, kod, adim) {
  const kalem = teklif.kalemler.find((y) => y.kod === kod);
  if (!kalem) return 0;
  let pay = 0;
  for (const k of teklif.kampanyalar || []) {
    if (!k.hakedis || !(k.kodlar || []).length) continue;
    const toplam = k.kodlar.reduce((a, c) => { const x = teklif.kalemler.find((y) => y.kod === c); return a + (x ? birimNet(x, adim) : 0); }, 0);
    if (!toplam) continue;
    pay += k.kodlar.filter((c) => c === kod).length * k.hakedis * birimNet(kalem, adim) / toplam;
  }
  return pay / kalem.adet;
}
// satırın kampanya ve ek iskonto dahil birim fiyatı (şubeler arası karşılaştırma için)
export const efektifBirim = (teklif, kalem, adim) => (birimNet(kalem, adim) - kampanyaPayi(teklif, kalem.kod, adim)) * (1 - (teklif.ekIskonto || 0) / 100);
export const toplamIskonto = (i, e) => (1 - (1 - (i || 0) / 100) * (1 - (e || 0) / 100)) * 100;

// ---------- depolama ----------
const SURUM = 7;
const ANAHTAR = 'sa-teklif-demo-v7';
const ESKI_ANAHTARLAR = ['sa-teklif-demo-v6', 'sa-teklif-demo-v5', 'sa-teklif-demo-v4', 'sa-teklif-demo-v3', 'sa-teklif-demo-v2', 'sa-teklif-demo-v1'];
const TOHUM_IDLER = Array.from({ length: 30 }, (_, i) => 'TK-0' + (111 + i));
const TOHUM_KULLANICI = ['seref', 'goztepe', 'karsiyaka', 'menderes', 'sinan', 'ozgur'];
let db = null;
const dinleyiciler = new Set();
const haber = () => dinleyiciler.forEach((f) => f());

export function dbYukle() {
  try {
    const s = localStorage.getItem(ANAHTAR);
    if (s) {
      const d = JSON.parse(s);
      if (d && d.surum === SURUM) { db = d; return db; }
    }
    // v6 → v7: bütün veri aynen kalır; şube kullanıcıları diğer şubelerin tekliflerini (müşteri adı gizli) görür
    const s6 = localStorage.getItem('sa-teklif-demo-v6');
    const d6 = s6 ? JSON.parse(s6) : null;
    if (d6 && d6.surum === 6 && Array.isArray(d6.kullanicilar)) {
      d6.kullanicilar.forEach((u) => { if (u.rol !== 'yonetici' && u.yetki) u.yetki.tumunuGor = true; });
      d6.surum = SURUM;
      db = d6;
      kaydet();
      localStorage.removeItem('sa-teklif-demo-v6');
      return db;
    }
  } catch (e) { /* bozuk veri → yeniden tohumla */ }
  db = tohumla();
  // önceki demo sürümünde kullanıcının açtığı teklifleri, eklediği kampanyaları ve oturumu taşı
  try {
    const anahtar = ESKI_ANAHTARLAR.find((a) => localStorage.getItem(a));
    const eski = anahtar ? JSON.parse(localStorage.getItem(anahtar)) : null;
    if (eski && Array.isArray(eski.teklifler)) {
      const kendi = eski.teklifler.filter((t) => !TOHUM_IDLER.includes(t.id));
      db.teklifler.push(...kendi.map((t) => ({ ...t, kampanyalar: t.kampanyalar || [], kampanyaTutar: t.kampanyaTutar || 0 })));
      const varsayilanId = new Set(db.kampanyalar.map((k) => k.id).concat(['kmp-kurutma', 'kmp-camasir-bulasik', 'kmp-davlumbaz-hediye', 'kmp-lda-2li', 'kmp-kurutma-lda', 'kmp-ankastre-set', 'kmp-ankastre-davlumbaz']));
      db.kampanyalar.push(...(eski.kampanyalar || []).filter((k) => !varsayilanId.has(k.id)));
      db.kullanicilar.push(...(eski.kullanicilar || []).filter((u) => !TOHUM_KULLANICI.includes(u.id)));
      db.sayac = Math.max(db.sayac, eski.sayac || 0);
      if (eski.oturum) db.oturum = eski.oturum;
      if (eski.ayarlar) db.ayarlar = { ...db.ayarlar, ...eski.ayarlar };
      // kullanıcının yüklediği fiyat listesi korunur (demo listesi yeni sürümüyle gelir)
      if (eski.katalog && eski.katalog.surum && !/demo/i.test(eski.katalog.surum.ad || '') && Array.isArray(eski.katalog.urunler)) db.katalog = eski.katalog;
    }
    ESKI_ANAHTARLAR.forEach((a) => localStorage.removeItem(a));
  } catch (e) { /* eski veri okunamadı */ }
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
export function slotUyar(slot, u) {
  if (!u || u.kategori === 'Set') return false;
  if ((slot.kategoriler || []).length && !slot.kategoriler.includes(u.kategori)) return false;
  if ((slot.haric || []).length && kodUyar(u.kod, slot.haric)) return false;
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
export function kampanyaHesapla(kalemler, kampanyalar, iso) {
  const aktif = (kampanyalar || []).filter((k) => kampanyaDurumu(k, iso) === 'aktif' && (k.slotlar || []).length);
  const birimler = [];
  kalemler.forEach((x) => {
    const u = urunBul(x.kod) || { kod: x.kod, kategori: x.kategori, seri: '' };
    for (let n = 0; n < x.adet; n++) birimler.push({ i: birimler.length, kod: x.kod, u });
  });
  const deger = (k) => (k.tur === 'hediye' ? ((urunBul(k.hediyeKod) || {}).perakende || 1) / 1000 : (k.hakedis || 0));
  const eslesmeler = (k, bos) => {
    const sonuc = [];
    const secili = [];
    const yerlestir = (si) => {
      if (sonuc.length >= 24) return;
      if (si === k.slotlar.length) { sonuc.push(secili.slice()); return; }
      const denenen = new Set();
      for (const b of birimler) {
        if (!bos.has(b.i) || secili.includes(b.i) || denenen.has(b.kod)) continue;
        if (!slotUyar(k.slotlar[si], b.u)) continue;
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
  const uygulanan = en.secim.map(({ k, es }) => ({
    id: k.id, ad: k.ad, musteriAd: k.musteriAd || '', tur: k.tur || 'indirim', kampanya: k.kampanya || 0,
    hakedis: k.tur === 'hediye' ? 0 : (k.hakedis || 0), hediyeKod: k.tur === 'hediye' ? k.hediyeKod : null,
    kodlar: es.map((i) => birimler[i].kod),
  }));
  // tek ürün eksik kalan kampanyalar: "şunu eklerseniz uygulanır" önerisi
  const oneriler = [];
  const bos = birimler.filter((b) => !kullanilan.has(b.i));
  for (const k of aktif) {
    if (k.slotlar.length < 2) continue;
    const alinan = new Set();
    const eksik = [];
    let ozelDolu = 0; // "bir ürün daha" gibi genel yuva tek başına öneri doğurmasın
    k.slotlar.forEach((sl, si) => {
      const b = bos.find((x) => !alinan.has(x.i) && slotUyar(sl, x.u));
      if (b) { alinan.add(b.i); if ((sl.kategoriler || []).length || (sl.kodlar || []).length || (sl.seriler || []).length) ozelDolu++; } else eksik.push(si);
    });
    if (eksik.length === 1 && ozelDolu >= 1) {
      const sl = k.slotlar[eksik[0]];
      // sepette aynı gruptan ama kampanyaya uymayan bir ürün varsa öneri "değiştir" olur
      const degisim = (sl.kategoriler || []).length > 0 && birimler.some((b) => sl.kategoriler.includes(b.u.kategori));
      oneriler.push({ id: k.id, ad: k.ad, tur: k.tur || 'indirim', tutar: k.tur === 'hediye' ? 0 : (k.hakedis || 0), hediyeKod: k.hediyeKod || null, slot: sl, degisim });
    }
  }
  oneriler.sort((a, b) => b.tutar - a.tutar);
  // hediye çeki: modele göre çek; fiyattan düşülmez, müşteriye ayrıca verilir
  const cekKmp = (kampanyalar || []).filter((k) => k.tur === 'cek' && kampanyaDurumu(k, iso) === 'aktif');
  const cekler = [];
  kalemler.forEach((x) => {
    const k = cekKmp.find((c) => (c.cekler || {})[x.kod]);
    if (k) cekler.push({ id: k.id, ad: k.ad, musteriAd: k.musteriAd || '', kod: x.kod, adet: x.adet, birim: k.cekler[x.kod], tutar: k.cekler[x.kod] * x.adet });
  });
  return { uygulanan, toplam: uygulanan.reduce((a, x) => a + x.hakedis, 0), oneriler, cekler, cekToplam: cekler.reduce((a, x) => a + x.tutar, 0) };
}
const yuva = (ad, kategoriler, kodlar, seriler, haric) => ({ ad, kategoriler: kategoriler || [], kodlar: kodlar || [], seriler: seriler || [], haric: haric || [] });
// Kasım 2026: "2026 KASIM DİNAMİK FİYAT" dosyasının KASIM BUNDLE sayfası (hak edişler FİYAT TEKLİF ET sayfasındaki bundle seçimiyle aynı)
const LDA = ['Buzdolabı', 'Çamaşır Makinesi', 'Bulaşık Makinesi', 'Derin Dondurucu'];
const GIRIS_OCAK = ['EB6C5PK80O', 'EB6C5PB82O'];
const GIRIS_DAVLUMBAZ = ['LC64PCC20T', 'LC64PCC50T', 'LC64PCC60T'];
export function varsayilanKampanyalar() {
  const kasim = { baslangic: '2026-11-01', bitis: '2026-11-30', aktif: true, kaynak: 'Kasım Bundle sayfası', tur: 'indirim' };
  return [
    {
      ...kasim, id: 'kmp-lda-2li', ad: "2'li LDA alımında 5.000 TL indirim", musteriAd: "2'li beyaz eşya kampanyası", kampanya: 5000, hakedis: 4000,
      slotlar: [yuva('Beyaz eşya', LDA), yuva('İkinci beyaz eşya', LDA)],
      not: "2'li LDA alımında 5.000 TL indirim uygulanır, diğer kampanyalarla birleşemez. KDV dahil 4.000 TL fiyat farkı hak edişi ödenir. Geçerli ürünler: buzdolabı, çamaşır, bulaşık, derin dondurucu.",
    },
    {
      ...kasim, id: 'kmp-kurutma-lda', ad: 'Seçili beyaz eşya + kurutma makinesi: 10.000 TL indirim', musteriAd: 'Kurutma makinesi kampanyası', kampanya: 10000, hakedis: 8000,
      slotlar: [yuva('Kurutma makinesi', ['Kurutma Makinesi']), yuva('Beyaz eşya', LDA)],
      not: 'Kurutma makinesiyle birlikte buzdolabı, çamaşır, bulaşık ya da derin dondurucu alımında 10.000 TL indirim uygulanır, diğer kampanyalarla birleşemez. KDV dahil 8.000 TL fiyat farkı hak edişi ödenir.',
    },
    {
      ...kasim, id: 'kmp-ankastre-set', ad: 'Seçili ankastre set alımına 5.000 TL indirim', musteriAd: 'Ankastre set kampanyası', kampanya: 5000, hakedis: 3700,
      slotlar: [
        yuva('Seçili fırın', ['Ankastre Fırın'], ['HB012FBH1T', 'HB012FBB1T', 'HB012FBW1T'], [], ['HB011*']),
        yuva('Ocak', ['Ocak'], [], [], GIRIS_OCAK),
        yuva('Davlumbaz', ['Davlumbaz'], [], [], GIRIS_DAVLUMBAZ),
      ],
      not: 'Seçili ankastre fırınlarla (HB012FBH1T, HB012FBB1T, HB012FBW1T ve phase out iQ300 / iQ500 modeller) fırın + ocak + davlumbaz set alana 5.000 TL indirim. KDV dahil 3.700 TL hak ediş ödenir. Giriş setlerde (HB011*, EB6C5PK80O, EB6C5PB82O ocak, LC64PCC20T, LC64PCC50T, LC64PCC60T davlumbaz) geçerli değil. Phase out fırın kodları "Yalnız bu kodlar"a eklenmeli.',
    },
    {
      ...kasim, id: 'kmp-ankastre-davlumbaz', ad: 'Seçili fırınlarla ankastre set alana LC63KPJ60T davlumbaz hediye', musteriAd: 'Ankastre set kampanyası (davlumbaz hediye)', kampanya: 11200, hakedis: 8800,
      slotlar: [
        yuva('Seçili fırın', ['Ankastre Fırın'], ['HB557JEB6T', 'HB734G1B1', 'HB776G1B1', 'HB778G3B1', 'HR776G3B1', 'HS736G1B2', 'VB558C0S0', 'CM724G1B1', 'HJ852GYB0T', 'HJ852GYN0T', 'HJ852GYW0T', 'HU736AEN0T', 'HU736AEA0T', 'HU736AEV0T', 'HU736AEG0T', 'HR232GEB3', 'HU717ABN0T', 'HU717ABA0T', 'HU717ABV0T', 'CD714GXB1'], [], ['HB011*']),
        yuva('Ocak', ['Ocak'], [], [], GIRIS_OCAK),
        yuva('LC63KPJ60T davlumbaz', ['Davlumbaz'], ['LC63KPJ60T']),
      ],
      not: 'Seçili ankastre fırınlarla set (fırın + ocak + davlumbaz) alana 11.200 TL indirim uygulanır (LC63KPJ60T davlumbaz hediye). KDV dahil 8.800 TL hak ediş ödenir. Giriş setlerde (HB011*, EB6C5PK80O, EB6C5PB82O ocak, LC64PCC20T, LC64PCC50T, LC64PCC60T davlumbaz) geçerli değil.',
    },
    {
      ...kasim, id: 'kmp-kahve-cek', tur: 'cek', ad: 'Kahve makinesi alana market hediye çeki', musteriAd: 'Market hediye çeki', kaynak: 'Kasım %5 çalışma dosyası (HEDİYE ÇEKİ sütunu)', kampanya: 0, hakedis: 0, slotlar: [],
      cekler: { TE651209RW: 1000, TE655203RW: 2000, TE657319RW: 2000, TP516RX3: 2000, TP517R03: 1000, TP713R19: 2000, TQ713R03: 2000, TQ905R03: 3000, TQ927EZ3: 3000 },
      not: 'Kahve makinesi alana modele göre 1.000 – 3.000 TL market hediye çeki. Çek fiyattan düşülmez, müşteriye ayrıca verilir. Teklifte ve müşteri sayfasında "market hediye çeki" yazar.',
    },
    {
      ...kasim, id: 'kmp-supurge-cek', tur: 'cek', ad: 'Süpürge alana market hediye çeki', musteriAd: 'Market hediye çeki', kaynak: 'Kasım %5 çalışma dosyası (HEDİYE ÇEKİ sütunu)', kampanya: 0, hakedis: 0, slotlar: [],
      cekler: { VSM120B: 1000, VSM120XXL: 1000, VSM120HYG: 1000, VSX7XTRM: 1000, VS06B1110: 500, VSC3A210: 500, VSP3AAAA: 500, VSX21A300: 500, VSX21A320: 500, VSX41XTRM: 500 },
      not: 'Süpürge alana modele göre 500 – 1.000 TL market hediye çeki. Çek fiyattan düşülmez, müşteriye ayrıca verilir.',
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
  reddedildi: { ad: 'Reddedildi', renk: 'kirmizi' },
  'suresi-doldu': { ad: 'Süresi doldu', renk: 'gri' },
};
export function gercekDurum(t) {
  if ((t.durum === 'gonderildi' || t.durum === 'goruldu') && kalanGun(t.gecerlilik) < 0) return 'suresi-doldu';
  return t.durum;
}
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
    v: 1, id: t.id, d: t.olusturma, g: t.gecerlilik, s: t.sube, h: k ? k.ad : '', hu: (k && k.unvan) || '', ht: (k && k.tel) || '',
    m: t.musteri.ad, e: t.ekIskonto || 0, n: t.notMusteri || '', r: d.ayarlar.yuvarlama,
    l: t.kalemler.map((x) => [x.kod, x.ad, x.adet, x.perakende, x.iskonto || 0]),
    // kampanyalar: [ad, düşülen tutar, ürün kodları]; hediyeler: [ad, hediye ürün kodu]. Duyurulan indirim ve hak ediş müşteriye gitmez.
    k: (t.kampanyalar || []).filter((x) => x.hakedis > 0).map((x) => [x.musteriAd || x.ad, x.hakedis, x.kodlar]),
    hd: (t.kampanyalar || []).filter((x) => x.tur === 'hediye' && x.hediyeKod).map((x) => [x.ad, x.hediyeKod]),
    c: (t.cekler || []).map((x) => [x.kod, x.tutar, x.musteriAd || 'Hediye çeki']),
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
    { id: 'goztepe', ad: 'Göztepe Mağaza', unvan: 'Mağaza', sube: 'Göztepe', rol: 'satis', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'karsiyaka', ad: 'Karşıyaka Mağaza', unvan: 'Mağaza', sube: 'Karşıyaka', rol: 'satis', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'menderes', ad: 'Menderes Mağaza', unvan: 'Mağaza', sube: 'Menderes', rol: 'satis', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'sinan', ad: 'Sinan', unvan: 'Plasiyer', sube: 'Menderes', rol: 'satis', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
    { id: 'ozgur', ad: 'Özgür', unvan: 'Plasiyer', sube: 'Menderes', rol: 'satis', tel: '', yetki: { tumunuGor: true, toptanGor: true, listeYukle: false, maxIskonto: 10 } },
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
        return { kod, ad: u.ad, kategori: u.kategori, adet, perakende: u.perakende, ...toptanAl(u, TOPTAN_ORAN), iskonto };
      }),
      ekIskonto: ek, durum, gecerlilik: sonra(olusturma, 7), notMusteri: '',
      gecmis: [{ t: olusturma, olay: durum === 'taslak' ? 'Taslak kaydedildi' : 'Teklif oluşturuldu', kim: k.ad }],
    };
    if (durum !== 'taslak' && durum !== 'onay-bekliyor') t.gecmis.push({ t: sonra(olusturma, 0), olay: 'WhatsApp ile gönderildi', kim: k.ad });
    return Object.assign(t, ekstra || {});
  };
  // ay içinden geçmiş teklifler (raporlar için): [no, kullanıcı, kaç gün önce, saat, müşteri, tel, satırlar, ek iskonto, durum]
  const gecmisTeklifler = [
    ['TK-0111', 'sinan', 27, 10, 'Hüseyin Aksoy', '0532 000 01 01', [['KG86NAID2N', 1, 5], ['SN23II62KT', 1, 5]], 0, 'onaylandi'],
    ['TK-0112', 'seref', 26, 11, 'Derya Yalçın', '0532 000 01 02', [['TE657319RW', 1, 5]], 0, 'onaylandi'],
    ['TK-0113', 'goztepe', 26, 15, 'Okan Tekin', '0532 000 01 03', [['WG64K2Z0TR', 1, 5], ['WQ52K200TR', 1, 5]], 0, 'onaylandi'],
    ['TK-0114', 'karsiyaka', 25, 12, 'Pınar Güneş', '0532 000 01 04', [['HU717ABA0T', 1, 5], ['EO6C6PP30O', 1, 5], ['LC63KPJ60T', 1, 5]], 0, 'onaylandi'],
    ['TK-0115', 'ozgur', 24, 16, 'Emre Kılıç', '0532 000 01 05', [['VSM120B', 1, 5]], 0, 'onaylandi'],
    ['TK-0116', 'menderes', 23, 11, 'Gizem Uçar', '0532 000 01 06', [['KG55NCIE0N', 1, 5]], 0, 'reddedildi'],
    ['TK-0117', 'sinan', 22, 14, 'Serkan Polat', '0532 000 01 07', [['SET-ANK-S5', 1, 0], ['SN216I00DT', 1, 5]], 0, 'onaylandi'],
    ['TK-0118', 'seref', 21, 10, 'Burcu Erdem', '0532 000 01 08', [['TQ905R03', 1, 5]], 0, 'onaylandi'],
    ['TK-0119', 'goztepe', 20, 17, 'Cem Avcı', '0532 000 01 09', [['WG42A2X3TR', 1, 8], ['SN216W00DT', 1, 8]], 0, 'reddedildi'],
    ['TK-0120', 'karsiyaka', 19, 13, 'Merve Kara', '0532 000 01 10', [['KG76NCXE0N', 1, 5]], 0, 'onaylandi'],
    ['TK-0121', 'ozgur', 19, 15, 'Tolga Şen', '0532 000 01 11', [['WQ52G201TR', 1, 5], ['WG52A203TR', 1, 5]], 0, 'onaylandi'],
    ['TK-0122', 'menderes', 18, 12, 'Esra Doğan', '0532 000 01 12', [['TE651209RW', 1, 5]], 0, 'gonderildi'],
    ['TK-0123', 'sinan', 17, 11, 'Kaan Yurt', '0532 000 01 13', [['HB012FBB1T', 1, 5], ['EO6C2PP30O', 1, 5], ['LC64KPJ20T', 1, 5]], 0, 'onaylandi'],
    ['TK-0124', 'seref', 16, 16, 'Aslı Ekinci', '0532 000 01 14', [['KG86PFIC0N', 1, 5], ['SN23II62KT', 1, 5], ['WG64K2Z0TR', 1, 5], ['WQ52K200TR', 1, 5]], 2, 'onaylandi'],
    ['TK-0125', 'goztepe', 15, 10, 'Volkan Çetin', '0532 000 01 15', [['VSX7XTRM', 1, 5]], 0, 'onaylandi'],
    ['TK-0126', 'karsiyaka', 15, 14, 'Sibel Aktaş', '0532 000 01 16', [['HU717ABV0T', 1, 8], ['EO6C2PP30O', 1, 8], ['LC63KPJ60T', 1, 8]], 0, 'reddedildi'],
    ['TK-0127', 'ozgur', 14, 12, 'Barış Yıldırım', '0532 000 01 17', [['TP713R19', 1, 5]], 0, 'onaylandi'],
    ['TK-0128', 'menderes', 14, 16, 'Nur Şimşek', '0532 000 01 18', [['KG55NCWE0N', 1, 5], ['SN216W00DT', 1, 5]], 0, 'onaylandi'],
    ['TK-0129', 'sinan', 13, 11, 'Onur Özkan', '0532 000 01 19', [['TE655203RW', 1, 8]], 0, 'goruldu'],
    ['TK-0130', 'seref', 13, 15, 'Ece Bulut', '0532 000 01 20', [['WG52A203TR', 1, 5]], 0, 'reddedildi'],
  ].map(([no, kid, g, sa, ad, tel, satir, ek_, durum]) => {
    const t = T(no, kid, gunOnce(g, sa, 10 + (g % 5) * 9), ad, tel, satir, ek_, durum);
    const k = kullanicilar.find((x) => x.id === kid);
    if (durum !== 'gonderildi') t.gecmis.push({ t: gunOnce(g - 1, 19, 30), olay: 'Müşteri linki açtı', kim: 'Müşteri' });
    if (durum === 'onaylandi') t.gecmis.push({ t: gunOnce(g - 2, 11, 5), olay: 'Satış kapandı: müşteri onayladı', kim: k.ad });
    if (durum === 'reddedildi') t.gecmis.push({ t: gunOnce(g - 3, 12, 40), olay: 'Müşteri almadı', kim: k.ad });
    return t;
  });
  const teklifler = [
    ...gecmisTeklifler,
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
    T('TK-0139', 'menderes', saatOnce(5), 'Selin Aydın', '0532 000 00 88', [['KG55NCWE0N', 1, 5], ['SN216W00DT', 1, 5], ['WG42A2X3TR', 1, 5], ['WQ42A201TR', 1, 5]], 7, 'onay-bekliyor'),
    T('TK-0140', 'goztepe', saatOnce(2), 'Kemal Arslan', '0532 000 00 99', [['HU717ABA0T', 1, 5], ['EO6C6PP30O', 1, 5], ['LC63KPJ60T', 1, 5]], 0, 'taslak'),
  ];
  // geçmişe "görüldü" / "onaylandı" adımları
  const ek = (id, olay, iso, kim) => teklifler.find((t) => t.id === id).gecmis.push({ t: iso, olay, kim: kim || 'Müşteri' });
  ek('TK-0133', 'Müşteri linki açtı', gunOnce(6, 13, 2)); ek('TK-0133', 'Müşteri teklifi onayladı', gunOnce(6, 13, 9));
  ek('TK-0134', 'Müşteri linki açtı', gunOnce(4, 21, 30));
  ek('TK-0135', 'Müşteri linki açtı', gunOnce(4, 19, 12)); ek('TK-0135', 'Müşteri teklifi onayladı', gunOnce(3, 10, 4));
  ek('TK-0136', 'Müşteri linki açtı', gunOnce(1, 20, 14));
  ek('TK-0132', 'Müşteri linki açtı', gunOnce(7, 9, 50)); ek('TK-0132', 'Reddedildi: fiyat yüksek bulundu', gunOnce(5, 12, 0), 'Göztepe Mağaza');
  ek('TK-0138', 'Çakışma uyarısı: Karşıyaka TK-0137 ile farklı fiyat', gunOnce(1, 17, 45), 'Sistem');
  ek('TK-0139', 'Yönetici onayına gönderildi (iskonto sınırı aşıldı)', saatOnce(5), 'Sistem');
  // Kasım kampanyaları teklif tarihine göre uygulanır (fiyat donar: teklif kendi kampanyasıyla saklanır)
  const kampanyalar = varsayilanKampanyalar();
  teklifler.forEach((t) => {
    const kmp = kampanyaHesapla(t.kalemler, kampanyalar, t.olusturma);
    t.kampanyalar = kmp.uygulanan;
    t.kampanyaTutar = kmp.toplam;
    t.cekler = kmp.cekler;
    t.cekToplam = kmp.cekToplam;
  });
  return {
    surum: SURUM,
    kampanyalar,
    oturum: null,
    sayac: 140,
    kullanicilar,
    ayarlar: { varsayilanIskonto: 5, yuvarlama: 10, gecerlilikGun: 7, cakismaGun: 30, kdvNotu: 'Fiyatlara KDV dahildir.', merkezTel: MERKEZ_TEL, waTel: '', toptanOran: TOPTAN_ORAN },
    katalog: {
      urunler,
      surum: { ad: 'Kasım 2026 dinamik liste (demo)', tarih: new Date(simdi).toISOString(), yukleyen: 'Saturday Online', adet: urunler.filter((u) => u.perakende && !u.pasif).length, kaynak: '2026 Kasım dinamik fiyat listesi · görseller Siemens TR' },
      gecmis: [],
      dinamik: { url: '', son: null },
    },
    teklifler,
    demoTuru: true,
  };
}
