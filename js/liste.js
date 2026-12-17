// Siemens Alsancak · Teklif Sistemi — aylık fiyat listesini tarayıcıda okur (v44, 17 Ara 2026).
// Şeref'in dinamik listesi (ÜRÜN FİYAT DETAY, FİYAT TEKLİF ET, KAHVE SÜPÜRGE KAMP, EX Liste sayfaları) ve ayrı gelen kahve-süpürge
// kampanya dosyası. Dosya yöneticinin bilgisayarında okunur, hiçbir yere gönderilmez; yalnız okunan satırlar önizlemeden sonra
// fiyat_listesi_yukle ile veritabanına yazılır. Kurallar Saturday'in aylık yükleme araçlarıyla birebir aynıdır (perakende ve ürün grubu,
// toptan ve maliyet kalemleri, kampanyalı, EX, mağaza özel fiyatı, iki fiyatlı kahve-süpürge listesi); biri değişirse öbürü de değişir.
// Bu dosya tarayıcıya ve Node'a bağlı değildir (yalnız DecompressionStream, Blob, Response, TextDecoder): Node'da da sınanır.

// ---------- xlsx okuma (zip + XML) ----------
const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const utf8 = new TextDecoder('utf-8');

function zipDizin(b) {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Dosya Excel (.xlsx) değil ya da bozuk');
  const adet = u16(b, e + 10);
  let p = u32(b, e + 16);
  if (p === 0xffffffff) throw new Error('Dosya çok büyük (zip64)');
  const dizin = new Map();
  for (let n = 0; n < adet; n++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('Excel dosyası bozuk');
    const yontem = u16(b, p + 10), boy = u32(b, p + 20), adBoy = u16(b, p + 28), ekBoy = u16(b, p + 30), notBoy = u16(b, p + 32), yer = u32(b, p + 42);
    dizin.set(utf8.decode(b.subarray(p + 46, p + 46 + adBoy)), { yontem, boy, yer });
    p += 46 + adBoy + ekBoy + notBoy;
  }
  return dizin;
}

async function zipDosya(b, dizin, ad) {
  const g = dizin.get(ad);
  if (!g) return null;
  if (u32(b, g.yer) !== 0x04034b50) throw new Error('Excel dosyası bozuk');
  const bas = g.yer + 30 + u16(b, g.yer + 26) + u16(b, g.yer + 28);
  const ham = b.subarray(bas, bas + g.boy);
  if (g.yontem === 0) return utf8.decode(ham);
  if (g.yontem !== 8) throw new Error('Excel dosyasının sıkıştırması tanınmadı');
  if (typeof DecompressionStream === 'undefined') throw new Error('Tarayıcınız Excel dosyasını açamıyor; Chrome, Safari ya da Edge\'in güncel sürümünü kullanın');
  const akis = new Blob([ham]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return utf8.decode(await new Response(akis).arrayBuffer());
}

const VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlCoz = (s) => s.replace(/\r\n?/g, '\n')
  .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : VARLIK[e]));
// <ad …>içerik</ad> ya da <ad …/>; önek (x:c) olabilir
const etiket = (ad) => new RegExp(`<(?:[\\w.-]+:)?${ad}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${ad}>)`, 'g');
const ozellik = (s, ad) => { const m = new RegExp(`(?:^|\\s)${ad}="([^"]*)"`).exec(s); return m ? xmlCoz(m[1]) : null; };
const metinler = (s) => [...(s || '').matchAll(etiket('t'))].map((m) => xmlCoz(m[2] || '')).join('');

const sutunNo = (ref) => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const satirNo = (ref) => parseInt(/(\d+)$/.exec(ref)[1], 10);

// Her sayfa: satirlar (XML'deki satır sırasıyla; boş hücre ''), hucre (gerçek satır no → sütun → boş olmayan değer), birlesik hücreler
export async function xlsxOku(veri) {
  const b = veri instanceof Uint8Array ? veri : new Uint8Array(veri);
  const dizin = zipDizin(b);
  const ss = [];
  const ssXml = await zipDosya(b, dizin, 'xl/sharedStrings.xml');
  if (ssXml) for (const m of ssXml.matchAll(etiket('si'))) ss.push(metinler(m[2]));
  const wb = await zipDosya(b, dizin, 'xl/workbook.xml');
  const rels = await zipDosya(b, dizin, 'xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('Dosya Excel (.xlsx) değil');
  const hedefler = new Map([...rels.matchAll(etiket('Relationship'))].map((m) => [ozellik(m[1], 'Id'), ozellik(m[1], 'Target')]));
  const sayfaBlok = (etiket('sheets').exec(wb) || [])[2] || '';
  const sayfalar = [];
  for (const m of sayfaBlok.matchAll(etiket('sheet'))) {
    const ad = ozellik(m[1], 'name') || '';
    const rid = ozellik(m[1], '[\\w.-]+:id');
    let hedef = (hedefler.get(rid) || '').replace(/^\/+/, '');
    if (!hedef.startsWith('xl/')) hedef = 'xl/' + hedef;
    const xml = (await zipDosya(b, dizin, hedef)) || '';
    const satirlar = [], hucre = new Map(), birlesik = [];
    for (const r of xml.matchAll(etiket('row'))) {
      const h = new Map();
      let son = -1;
      for (const c of (r[2] || '').matchAll(etiket('c'))) {
        const ref = ozellik(c[1], 'r');
        const sut = ref ? sutunNo(ref) : son + 1;
        son = sut;
        const t = ozellik(c[1], 't');
        const vm = /<(?:[\w.-]+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?v>/.exec(c[2] || '');
        let deger;
        if (t === 's' && vm) deger = ss[parseInt(vm[1], 10)] ?? '';
        else if (t === 'inlineStr') deger = metinler(c[2]);
        else deger = vm ? xmlCoz(vm[1]) : '';
        h.set(sut, deger);
        if (ref && deger.trim() !== '') {
          const no = satirNo(ref);
          if (!hucre.has(no)) hucre.set(no, new Map());
          hucre.get(no).set(sut, deger);
        }
      }
      if (h.size) { const mx = Math.max(...h.keys()); satirlar.push(Array.from({ length: mx + 1 }, (_, i) => (h.has(i) ? h.get(i) : ''))); }
      else satirlar.push([]);
    }
    for (const mc of xml.matchAll(etiket('mergeCell'))) {
      const [a, z] = (ozellik(mc[1], 'ref') || '').split(':');
      if (a && z) birlesik.push([satirNo(a), satirNo(z), sutunNo(a), sutunNo(z)]);
    }
    sayfalar.push({ ad, satirlar, hucre, birlesik });
  }
  return sayfalar;
}

// ---------- metin ve sayı (Python kurallarıyla aynı) ----------
const BOSLUK = '[\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const BOSLUKLAR = new RegExp(BOSLUK + '+', 'g');
const KIRP = new RegExp(`^${BOSLUK}+|${BOSLUK}+$`, 'g');
const kirp = (s) => String(s ?? '').replace(KIRP, '');
const sade = (s) => kirp(String(s ?? '').replace(BOSLUKLAR, ' '));
const norm = (s) => sade(s).toUpperCase();
const hc = (r, i) => sade(r && i != null && r.length > i && r[i] != null ? r[i] : '');
const SAYI = /^-?\d+([.,]\d+)?$/;
// Python round(x, 2): en yakın; tam yarıda çifte
export function yuvarla2(x) {
  const y = x * 100;
  if (Number.isInteger(x * 1000) && Math.abs((x * 1000) % 10) === 5) { const a = Math.floor(y); return (a % 2 === 0 ? a : a + 1) / 100; }
  return Number(x.toFixed(2));
}
const yuvarla0 = (x) => { const a = Math.floor(x); const f = x - a; return f > 0.5 || (f === 0.5 && a % 2 !== 0) ? a + 1 : a; };
const sayi = (t) => { const s = kirp(t); return SAYI.test(s) ? yuvarla2(Number(s.replace(',', '.'))) : null; };
const pyFloat = (t) => { const s = kirp(t).replace(',', '.'); return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? Number(s) : NaN; };
const KOD = /^[A-Z0-9][A-Z0-9./-]{3,}$/;
const kod = (t) => { const k = kirp(t).toUpperCase(); return KOD.test(k) && /\d/.test(k) ? k : null; };
const TESHIR = /te[şŞ]h[iİIı]r/i;
const notSade = (t) => sade(t.replace(/te[şŞ]h[iİIı]r/gi, 'teşhir').replace(/(?<![\p{L}\p{N}_])DEPO(?![\p{L}\p{N}_])/gu, 'depo'));
const SETRE = /(?<![\p{L}\p{N}_])SET(?![\p{L}\p{N}_])/u;

// ürün grubundan ve koddan uygulamanın kategori adı (kampanya kuralları bu adları kullanır)
const GRUP = {
  'BUZDOLABI': 'Buzdolabı', 'A.SOĞUTUCU': 'Ankastre Soğutucu', 'A.COOL': 'Ankastre Soğutucu', 'D.DONDURUCU': 'Derin Dondurucu',
  'ÇAMAŞIR MAKİNESİ': 'Çamaşır Makinesi', 'KURUTMALI ÇAMAŞIR': 'Kurutmalı Çamaşır Makinesi',
  'KURUTMA': 'Kurutma Makinesi', 'KURUTMA MAKİNESİ': 'Kurutma Makinesi',
  'BULAŞIK MAKİNESİ': 'Bulaşık Makinesi', 'A.BULAŞIK': 'Ankastre Bulaşık Makinesi',
  'A.FIRIN': 'Ankastre Fırın', 'A.OCAK': 'Ocak', 'SOLO OCAK': 'Ocak', 'DAVLUMBAZ': 'Davlumbaz',
  'A.MİKRODALGA': 'Mikrodalga', 'SOLO MİKRODALGA': 'Mikrodalga', 'S.TUTMA ÇEKMECESİ': 'Sıcak Tutma Çekmecesi',
  'FAEM': 'Kahve Makinesi', 'A.KAHVE MAKİNESİ': 'Kahve Makinesi', 'SÜPÜRGE': 'Süpürge', 'KLİMA': 'Klima', 'SEBİL': 'Sebil',
  'AKSESUAR': 'Aksesuar', 'AirFry Tepsi': 'Aksesuar',
};
const ONEK = [['KG', 'Buzdolabı'], ['KD', 'Buzdolabı'], ['KF', 'Buzdolabı'], ['GS', 'Derin Dondurucu'], ['GU', 'Derin Dondurucu'],
  ['WG', 'Çamaşır Makinesi'], ['WM', 'Çamaşır Makinesi'], ['WN', 'Kurutmalı Çamaşır Makinesi'], ['WQ', 'Kurutma Makinesi'],
  ['WT', 'Kurutma Makinesi'], ['SN', 'Bulaşık Makinesi'], ['VS', 'Süpürge'], ['TE', 'Kahve Makinesi'], ['TP', 'Kahve Makinesi'],
  ['TQ', 'Kahve Makinesi'], ['CT', 'Kahve Makinesi'], ['HB', 'Ankastre Fırın'], ['HU', 'Ankastre Fırın'], ['EO', 'Ocak'],
  ['EB', 'Ocak'], ['LC', 'Davlumbaz'], ['AS', 'Klima'], ['DW', 'Sebil'],
  ['EN', 'Ocak'], ['EP', 'Ocak'], ['ER', 'Ocak'], ['BI', 'Sıcak Tutma Çekmecesi'], ['CI', 'Ankastre Soğutucu'],
  ['FI', 'Ankastre Soğutucu'], ['LB', 'Davlumbaz']];
export function grupKategori(k, grup) {
  const on = (ONEK.find(([p]) => k.startsWith(p)) || [])[1] || null;
  if (on === 'Klima') return 'Klima';
  return GRUP[grup] || on || 'Diğer';
}
function adKategori(k, ad, cinsi = '') {
  const s = (ad + ' ' + cinsi).toLowerCase().replace(/İ/g, 'i').replace(/I/g, 'ı');
  const s2 = (ad + ' ' + cinsi).toUpperCase();
  for (const [a, kat] of [['kahve', 'Kahve Makinesi'], ['süpürge', 'Süpürge'], ['mikrodalga', 'Mikrodalga'], ['davlumbaz', 'Davlumbaz'],
    ['dondurucu', 'Derin Dondurucu'], ['ocak', 'Ocak'], ['set üstü', 'Ocak'], ['fırın', 'Ankastre Fırın']]) {
    if (s.includes(a) || s2.includes(a.toUpperCase())) return kat;
  }
  if (s.includes('bulaşık') || s2.includes('BULAŞIK')) return /(TAM|YARI) ANKASTRE/.test(s2) ? 'Ankastre Bulaşık Makinesi' : 'Bulaşık Makinesi';
  for (const [on, kat] of [['VS', 'Süpürge'], ['TE', 'Kahve Makinesi'], ['TP', 'Kahve Makinesi'], ['TQ', 'Kahve Makinesi'], ['CT', 'Kahve Makinesi'],
    ['EO', 'Ocak'], ['EN', 'Ocak'], ['EP', 'Ocak'], ['EB', 'Ocak'], ['LC', 'Davlumbaz'], ['HB', 'Ankastre Fırın'],
    ['HR', 'Ankastre Fırın'], ['HS', 'Ankastre Fırın'], ['HI', 'Ankastre Fırın'], ['BF', 'Mikrodalga'], ['BE', 'Mikrodalga'],
    ['SN', 'Bulaşık Makinesi'], ['SE', 'Ankastre Bulaşık Makinesi'], ['GU', 'Derin Dondurucu']]) if (k.startsWith(on)) return kat;
  return '';
}

const tlYaz = (x) => (x == null ? '—' : new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(x) + ' TL');

// ---------- ÜRÜN FİYAT DETAY: perakende, ürün grubu, toptan ve maliyet kalemleri ----------
const detaySayfasi = (sayfalar) => sayfalar.find((s) => norm(s.ad) === 'ÜRÜN FİYAT DETAY');
function detayBaslik(rows) {
  const i = rows.slice(0, 6).findIndex((r) => r.some((c) => norm(c) === 'ÜRÜN KODU'));
  return i < 0 ? null : { i, bas: rows[i].map((c) => norm(c)) };
}

// perakende ve ürün grubu: perakendesi rakam ve 0'dan büyük olan her satır; kod iki kez geçerse ilki
function urunleriOku(sayfa, uyari) {
  const b = detayBaslik(sayfa.satirlar);
  if (!b) throw new Error('"ÜRÜN FİYAT DETAY" sayfasında "Ürün Kodu" başlığı bulunamadı');
  const ik = b.bas.indexOf('ÜRÜN KODU'), ig = b.bas.indexOf('ÜRÜN GRUBU'), it = b.bas.indexOf('TOPTAN'), ip = b.bas.indexOf('PERAKENDE');
  const eksik = [[ig, 'ÜRÜN GRUBU'], [it, 'TOPTAN'], [ip, 'PERAKENDE']].filter(([i]) => i < 0).map(([, a]) => a);
  if (eksik.length) throw new Error(`"ÜRÜN FİYAT DETAY" sayfasında şu sütun yok: ${eksik.join(', ')}`);
  const out = [], gor = new Set();
  let atla = 0, kodsuz = [];
  for (const r of sayfa.satirlar.slice(b.i + 1)) {
    if (!r.length || r.length <= ip || !r[ik]) continue;
    const k = kirp(String(r[ik])).toUpperCase();
    const f = pyFloat(r[ip]);
    if (!Number.isFinite(f)) { atla++; continue; }
    const per = yuvarla0(f);
    if (per <= 0) { atla++; continue; }
    if (gor.has(k)) continue;
    gor.add(k);
    if (!/^[A-Z0-9][A-Z0-9._/-]{1,39}$/.test(k)) { kodsuz.push(k); continue; }
    const t = kirp(r[it] || '');
    const yok = /^\d+([.,]\d+)?$/.test(t) ? null : (t || 'BOŞ');
    // kategori yalnız katalogda olmayan yeni ürüne gerekir (katalogdaki ürün kendi kategorisinde kalır); ürün grubu bozuksa
    // (ör. Aralık 2026 dosyasında "#NAME?") koddan
    const kat = grupKategori(k, kirp(r[ig] || ''));
    out.push({ kod: k, perakende: per, kategori: kat !== 'Diğer' ? kat : adKategori(k, '') || 'Diğer', toptan_yok: yok });
  }
  if (kodsuz.length) uyari.push(`Ürün kodu okunamayan ${kodsuz.length} satır alınmadı: ${kodsuz.slice(0, 8).join(', ')}`);
  return { urunler: out, atla };
}

// toptan, montaj fiyat farkı ve lojistik (maliyet = toptan − montaj fiyat farkı + lojistik); toptanı rakam olmayan ürün alınmaz
function toptanOku(sayfa) {
  const b = detayBaslik(sayfa.satirlar);
  const ik = b.bas.indexOf('ÜRÜN KODU'), it = b.bas.indexOf('TOPTAN');
  const im = b.bas.indexOf('MONTAJ FF KDV DAHIL'), il = b.bas.indexOf('LOJISTIK HIZMET BEDELI');
  if (im < 0 || il < 0) throw new Error(`"ÜRÜN FİYAT DETAY" sayfasında şu sütun yok: ${[im < 0 ? 'MONTAJ FF KDV DAHIL' : '', il < 0 ? 'Lojistik Hizmet Bedeli' : ''].filter(Boolean).join(', ')}`);
  const deger = (r, i) => { const t = kirp(r.length > i && r[i] != null ? r[i] : ''); return SAYI.test(t) ? yuvarla2(Number(t.replace(',', '.'))) : 0; };
  const out = new Map(), gor = new Set();
  let atla = 0;
  for (const r of sayfa.satirlar.slice(b.i + 1)) {
    if (!r.length || r.length <= it || !r[ik]) continue;
    const k = kirp(String(r[ik])).toUpperCase();
    if (gor.has(k)) continue;
    gor.add(k);
    const t = kirp(r[it] || '');
    if (!SAYI.test(t) || !/^[A-Z0-9][A-Z0-9._/-]*$/.test(k)) { atla++; continue; }
    const v = yuvarla2(Number(t.replace(',', '.')));
    if (v > 0) out.set(k, { kod: k, toptan: v, montaj_ff: deger(r, im), lojistik: deger(r, il) });
  }
  return { toptan: [...out.values()].sort((a, b) => (a.kod < b.kod ? -1 : a.kod > b.kod ? 1 : 0)), atla };
}

// ---------- özel fiyat listeleri ----------
function kampanyaOku(rows, uyari) {
  const bi = rows.findIndex((r) => r.some((c) => norm(c) === 'KAMPANYALI'));
  if (bi < 0) return [];
  const bas = rows[bi].map((c) => norm(c));
  const sutun = (...adlar) => { for (const a of adlar) { const i = bas.indexOf(norm(a)); if (i >= 0) return i; } return null; };
  const ik = sutun('Stok No', 'Ürün Kodu'), ia = sutun('Stok Adı'), im = sutun('Miktar', 'Adet');
  const ip = sutun('PERAKENDE'), ikp = sutun('KAMPANYALI'), iw = sutun('WEB EN UCUZ');
  if (ik == null) { uyari.push('Kampanya sayfasında "Stok No" sütunu yok; kampanyalı fiyatlar okunamadı'); return []; }
  const out = [], gor = new Set();
  for (const r of rows.slice(bi + 1)) {
    const k = kod(hc(r, ik));
    if (!k) continue;
    if (gor.has(k)) { uyari.push(`Kampanya sayfasında ${k} iki kez var; ilk satır alındı`); continue; }
    gor.add(k);
    const fiyat = sayi(hc(r, ikp));
    if (!fiyat || fiyat <= 0) { uyari.push(`Kampanya sayfasında ${k} ürününün kampanyalı fiyatı rakam değil; alınmadı`); continue; }
    const ad = ia != null ? hc(r, ia) : '';
    const per = ip != null ? sayi(hc(r, ip)) : null, web = iw != null ? sayi(hc(r, iw)) : null, adet = im != null ? sayi(hc(r, im)) : null;
    out.push({ kod: k, liste: 'kampanya', urun_kod: k, ad: ad.slice(0, 120), kategori: adKategori(k, ad), perakende: per && per > 0 ? per : null,
      fiyat, web: web && web > 0 ? web : null, adet: adet != null ? Math.trunc(adet) : null, aciklama: '' });
  }
  return out;
}

// iki fiyatlı kahve-süpürge listesi (12 Ara 2026'dan beri): sarı "<tarih> KAMPANYALI … MONTAJ" nakit kampanya fiyatı, yeşil
// "<tarih> SIEMENS ONLINE TAKSITLI" Siemens online fiyatı; her üründe yalnız biri dolu olmalı
const ONLINE_NOT = 'Siemens online taksitli: Bonus 8, diğer kartlar 5 taksit';
function ikiFiyatOku(sayfalar, uyari) {
  for (const sf of sayfalar) {
    let bulunan = null;
    for (const no of [...sf.hucre.keys()].sort((a, b) => a - b)) {
      const s = new Map([...sf.hucre.get(no)].sort((a, b) => a[0] - b[0]).map(([i, v]) => [i, norm(v)]));
      const bul = (f) => { for (const [i, v] of s) if (f(v)) return i; return null; };
      const ik = bul((v) => v === 'STOK NO' || v === 'ÜRÜN KODU'), inak = bul((v) => v.includes('KAMPANYALI')), ion = bul((v) => v.includes('ONLINE'));
      if (ik != null && inak != null && ion != null) { bulunan = { no, s, ik, inak, ion, bul }; break; }
    }
    if (!bulunan) continue;
    const { no: bno, s, ik, inak, ion, bul } = bulunan;
    const ia = bul((v) => v === 'STOK ADI'), im = bul((v) => v === 'MIKTAR' || v === 'ADET'), ip = bul((v) => v === 'PERAKENDE'), iw = bul((v) => v === 'WEB EN UCUZ');
    const mt = /(\d{1,2})\s+([A-ZÇĞİÖŞÜ]+)\s+MONTAJ/.exec(s.get(inak));
    const nakitNot = 'Nakit kampanya' + (mt ? ` · montaj son tarihi ${mt[1]} ${mt[2].slice(0, 1)}${mt[2].slice(1).replace(/I/g, 'ı').replace(/İ/g, 'i').toLowerCase()}` : '');
    // sarı sütunda rakam yerine yazı olan (birleşikse bütün satırlarına) hücre o satırların notuna eklenir
    const ekNot = new Map();
    for (const [no, sat] of sf.hucre) {
      const t = sat.get(inak);
      if (no > bno && t != null && sayi(t) == null && norm(t) !== s.get(inak)) {
        let ilk = no, son = no;
        for (const [r1, r2, c1, c2] of sf.birlesik) if (r1 === no && c1 <= inak && inak <= c2) { ilk = r1; son = r2; }
        for (let n = ilk; n <= son; n++) ekNot.set(n, sade(t));
      }
    }
    const out = [], gor = new Set(), atlanan = [];
    let ikinci = false;
    for (const no of [...sf.hucre.keys()].filter((n) => n > bno).sort((a, b) => a - b)) {
      const sat = sf.hucre.get(no);
      const h = (i) => (i != null ? sat.get(i) ?? '' : '');
      if (norm(h(inak)) === s.get(inak) || norm(h(ion)) === s.get(ion)) { ikinci = true; continue; }
      const k = kod(h(ik));
      if (!k) continue;
      if (ikinci) { atlanan.push(k); continue; }
      if (gor.has(k)) { uyari.push(`Kampanya dosyasında ${k} iki kez var; ilk satır alındı`); continue; }
      gor.add(k);
      let nak = sayi(h(inak)), onl = sayi(h(ion));
      nak = nak && nak > 0 ? nak : null;
      onl = onl && onl > 0 ? onl : null;
      if (nak && onl) { uyari.push(`${k}: hem nakit (${tlYaz(nak)}) hem Siemens online (${tlYaz(onl)}) fiyatı var; alınmadı`); continue; }
      if (!nak && !onl) { uyari.push(`${k}: iki fiyat sütunu da boş; alınmadı`); continue; }
      const per = sayi(h(ip));
      const fiyat = nak || onl;
      if (per && !(per * 0.3 <= fiyat && fiyat <= per)) { uyari.push(`${k}: fiyat ${tlYaz(fiyat)} perakendenin (${tlYaz(per)}) %30 ile %100'ü arasında değil; alınmadı`); continue; }
      const notlar = [nak ? nakitNot : ONLINE_NOT].concat(ekNot.has(no) ? [ekNot.get(no)] : []);
      const adet = sayi(h(im)), web = sayi(h(iw)), ad = h(ia);
      out.push({ kod: k, liste: nak ? 'kampanya' : 'online', urun_kod: k, ad: ad.slice(0, 120), kategori: adKategori(k, ad),
        perakende: per && per > 0 ? per : null, fiyat, web: web && web > 0 ? web : null, adet: adet != null ? Math.trunc(adet) : null, aciklama: notlar.join(' · ') });
    }
    if (atlanan.length) uyari.push(`Başlık satırı ikinci kez geçiyor; altındaki ${atlanan.length} satır alınmadı (${atlanan.join(', ')})`);
    return { sayfa: sf.ad, satir: out };
  }
  return null;
}

// EX Liste: B kod, C cinsi, D açıklama, E özel fiyat; G rakamsa F perakende, G adet, H… notlar; değilse F adet (küçük sayı), G… notlar
function exOku(rows, uyari) {
  const out = [], gor = new Set();
  for (const r of rows) {
    const k = kod(hc(r, 1));
    if (!k) continue;
    if (gor.has(k)) { uyari.push(`EX listesinde ${k} iki kez var; ilk satır alındı`); continue; }
    const fiyat = sayi(hc(r, 4));
    if (!fiyat || fiyat <= 0) { uyari.push(`EX listesinde ${k} ürününün özel fiyatı rakam değil; alınmadı`); continue; }
    gor.add(k);
    const f = sayi(hc(r, 5)), g = sayi(hc(r, 6));
    let per, adet, ilkNot;
    if (g != null) [per, adet, ilkNot] = [f, g, 7];
    else if (f != null && f < 1000) [per, adet, ilkNot] = [null, f, 6];
    else [per, adet, ilkNot] = [f, null, 6];
    const notlar = [];
    for (let i = ilkNot; i < r.length; i++) notlar.push(notSade(hc(r, i)));
    const cinsi = hc(r, 2), aciklama = hc(r, 3);
    if (TESHIR.test(aciklama) && !notlar.some((n) => n.includes('teşhir'))) notlar.unshift('teşhir');
    const kat = adKategori(k, TESHIR.test(aciklama) ? '' : aciklama, cinsi);
    const ad = aciklama.length >= 15 && !/^(?:te[şŞ]h[iİIı]r)$/i.test(aciklama) ? aciklama
      : (kat + (aciklama.length >= 4 && !TESHIR.test(aciklama) ? ' ' + aciklama : '')).trim();
    out.push({ kod: k + '-EX', liste: 'ex', urun_kod: k, ad: ad.slice(0, 120), kategori: kat, perakende: per && per > 0 ? per : null,
      fiyat, web: null, adet: adet != null ? Math.trunc(adet) : null, aciklama: notlar.filter(Boolean).join(' · ').slice(0, 200) });
  }
  return out;
}

// FİYAT TEKLİF ET: listedeki bir ürün kodu ve hemen sağındaki rakam (mağaza özel fiyatı; set blokları hariç)
function dinamikOku(sayfalar, uyari, kampanya) {
  const sf = sayfalar.find((s) => norm(s.ad).startsWith('FİYAT TEKLİF'));
  const dt = detaySayfasi(sayfalar);
  const detay = new Map();
  if (dt) {
    const b = detayBaslik(dt.satirlar);
    if (b && b.bas.includes('PERAKENDE')) {
      const ik = b.bas.indexOf('ÜRÜN KODU'), ip = b.bas.indexOf('PERAKENDE');
      for (const r of dt.satirlar.slice(b.i + 1)) { const k = kod(hc(r, ik)); if (k && !detay.has(k)) detay.set(k, sayi(hc(r, ip))); }
    }
  }
  if (!sf || !detay.size) { uyari.push('"FİYAT TEKLİF ET" ya da "ÜRÜN FİYAT DETAY" sayfası yok: mağaza özel fiyatları boşalacak'); return []; }
  const rows = sf.satirlar;
  const out = [], gor = new Map();
  rows.forEach((r, i) => {
    for (let j = 0; j < r.length; j++) {
      const k = kod(hc(r, j));
      const fiyat = k && detay.has(k) ? sayi(hc(r, j + 1)) : null;
      if (!fiyat || fiyat <= 0) continue;
      let y = i - 1; // set parçası mı: sütunda yukarı doğru kodlar geçilir, ilk yazı adında SET geçen başlıksa setin toplamıdır
      while (y >= 0 && kod(hc(rows[y], j))) y--;
      if (y >= 0 && SETRE.test(norm(hc(rows[y], j)))) continue;
      if (gor.has(k)) { if (gor.get(k) !== fiyat) uyari.push(`Mağaza özel fiyatı: ${k} iki farklı fiyatla var (${tlYaz(gor.get(k))} / ${tlYaz(fiyat)}); ilki alındı`); continue; }
      gor.set(k, fiyat);
      if (kampanya.has(k)) { if (kampanya.get(k) !== fiyat) uyari.push(`Mağaza özel fiyatı: ${k} kampanya listesinde (${tlYaz(kampanya.get(k))}); alttaki ${tlYaz(fiyat)} alınmadı`); continue; }
      const per = detay.get(k);
      if (!per || !(per * 0.5 <= fiyat && fiyat < per)) { uyari.push(`Mağaza özel fiyatı: ${k} ${tlYaz(fiyat)} perakendeyle (${tlYaz(per || 0)}) uyuşmuyor (yarısı ile kendisi arasında olmalı); alınmadı`); continue; }
      out.push({ kod: k, liste: 'dinamik', urun_kod: k, ad: '', kategori: '', perakende: per, fiyat, web: null, adet: null, aciklama: '' });
    }
  });
  if (!out.length) uyari.push('"FİYAT TEKLİF ET" sayfasında mağaza özel fiyatı yok: bu liste boşalacak');
  return out;
}

// ---------- dosyanın ayı ----------
const AYLAR = ['OCAK', 'ŞUBAT', 'MART', 'NİSAN', 'MAYIS', 'HAZİRAN', 'TEMMUZ', 'AĞUSTOS', 'EYLÜL', 'EKİM', 'KASIM', 'ARALIK'];
export const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const trBuyuk = (s) => String(s || '').toLocaleUpperCase('tr-TR');
export function ayBul(dosyaAdi, sayfaAdlari, bugun = new Date()) {
  const metin = [dosyaAdi].concat(sayfaAdlari || []).map(trBuyuk);
  let ay = -1;
  for (const m of metin) { ay = AYLAR.findIndex((a) => new RegExp(`(^|[^A-ZÇĞİÖŞÜ])${a}($|[^A-ZÇĞİÖŞÜ])`).test(m)); if (ay >= 0) break; }
  const simdiY = bugun.getFullYear(), simdiA = bugun.getMonth();
  if (ay < 0) return `${simdiY}-${String(simdiA + 1).padStart(2, '0')}`;
  const yilM = /(?:^|\D)(20\d\d)(?:\D|$)/.exec(String(dosyaAdi || ''));
  let yil = yilM ? Number(yilM[1]) : simdiY;
  if (!yilM && simdiA === 11 && ay === 0) yil = simdiY + 1;
  if (!yilM && simdiA === 0 && ay === 11) yil = simdiY - 1;
  return `${yil}-${String(ay + 1).padStart(2, '0')}`;
}
export const ayAdi = (ay) => { const [y, a] = String(ay || '').split('-').map(Number); return a >= 1 && a <= 12 ? `${AY_ADLARI[a - 1]} ${y}` : ay; };

// ---------- kart oranları (v45): "<AY> BANKA ORANLARI" sayfası ----------
// Saturday'in eski aylık aracı banka_oranlari.py'nin karşılığı. Her kart programının bloğu "BLOKELİ" yazan satırla başlar; ERTESİ GÜN
// sütunları ve TOPLAM (ya da Toplam Kesinti Oranı) satırı okunur:
//   - 2–9 taksitte bankanın toplam kesintisi (oranlar);
//   - kredi kartıyla tek çekimde bankanın kendi kartının oranı ("Tek Ödeme İşlem" altındaki ilk ERTESİ GÜN sütunu; tek). Sayfada oran
//     yerine "şubenize başvurunuz" yazan bankada yoktur: uygulama orada genel tek çekim oranını kullanır;
//   - banka kartında (debit) bankaların ERTESİ GÜN "Debit Kart" oranlarının en yükseği (Şeref, 10 Ara 2026).
// Puan, bloke gün, "vadelerinde" ve diğer banka kartı oranları alınmaz. Advantage (HSBC) gösterilmez (Şeref, 2 Ara 2026).
// Python round(x, n): sayının tam ikili değeri üzerinden en yakın, tam yarıda çift (toFixed(100) 1e-8'den büyük sayılarda tamdır)
function pyYuvarla(x, n) {
  if (!Number.isFinite(x) || x === 0) return x;
  const [tam, kesir] = Math.abs(x).toFixed(100).split('.');
  const kalan = kesir.slice(n);
  let b = tam + kesir.slice(0, n);
  if (kalan[0] > '5' || (kalan[0] === '5' && (/[1-9]/.test(kalan.slice(1)) || Number(b.slice(-1)) % 2 === 1))) b = (BigInt(b) + 1n).toString().padStart(b.length, '0');
  return (x < 0 ? -1 : 1) * Number(n ? b.slice(0, b.length - n) + '.' + b.slice(b.length - n) : b);
}
const KART_ADLARI = [[/Bonus.*Bireysel/i, 'Bonus', 'Garanti BBVA'], [/Bonus.*Ticari/i, 'Bonus Ticari', 'Garanti BBVA'], [/World/i, 'World', 'Yapı Kredi'],
  [/Maximum/i, 'Maximum', 'İş Bankası'], [/Axess/i, 'Axess', 'Akbank'], [/CardFinans/i, 'CardFinans', 'QNB'], [/Paraf/i, 'Paraf', 'Halkbank'],
  [/Combo/i, 'Combo', 'Ziraat Bankası']];
// Sonuç null (sayfa yok) ya da { sayfa, programlar: [{ad, banka, tek?, oranlar: {n: oran}}], debit (yoksa null), debitler, atlanan }
export function oranOku(sayfalar) {
  const sayfa = sayfalar.find((s) => norm(s.ad).includes('BANKA ORANLARI'));
  if (!sayfa) return null;
  const hucre = (r, i) => (r && i != null && r.length > i && r[i] != null ? kirp(String(r[i])) : '');
  const bloklar = [];
  let b = null;
  for (const r of sayfa.satirlar) {
    if (/^BLOKEL[İI]$/.test(hucre(r, 1).toUpperCase()) && hucre(r, 0)) {
      const e = r.findIndex((_, i) => /ERTES/i.test(hucre(r, i)));
      b = { ham: hucre(r, 0), sutun: new Map(), oran: null, ertesi: e >= 0 ? e : null, debit: null };
      bloklar.push(b);
      continue;
    }
    if (!b) continue;
    (r || []).forEach((_, i) => {
      const m = /^(\d+)\s*taks[iıİI]t$/i.exec(hucre(r, i));
      if (m) b.sutun.set(i, Number(m[1]));
      // debit sütunu: ERTESİ GÜN tarafındaki "Debit Kart" (bloke tarafındaki aynı adlı sütun değil)
      if (b.debit == null && b.ertesi != null && i >= b.ertesi && /deb[iıİI]t/i.test(hucre(r, i))) b.debit = i;
    });
    if (b.oran == null && /^(TOPLAM|Toplam Kesinti Oran)/i.test(hucre(r, 0))) b.oran = r;
  }
  // hücredeki oran (0 < oran < üst); boş ya da yazıysa (ör. "şubenize başvurunuz") null
  const oranAl = (r, i, ust) => {
    if (i == null) return null;
    const v = pyYuvarla(pyFloat(hucre(r, i)), 6);
    return v > 0 && v < ust ? v : null;
  };
  const programlar = [], debitler = new Map(), atlanan = [];
  for (const x of bloklar) {
    if (/Advantage/i.test(x.ham)) { atlanan.push(`${x.ham}: Şeref istemedi`); continue; }
    if (!x.sutun.size || !x.oran) { atlanan.push(`${x.ham}: oran satırı yok`); continue; }
    const k = KART_ADLARI.find(([d]) => d.test(x.ham));
    const [ad, banka] = k ? [k[1], k[2]] : [x.ham, ''];
    const oranlar = {};
    [...x.sutun.entries()].sort((a, z) => a[1] - z[1]).forEach(([i, n]) => {
      const v = pyYuvarla(pyFloat(hucre(x.oran, i)), 6);
      if (v >= 0 && v < 0.5) oranlar[n] = v;
    });
    const tek = oranAl(x.oran, x.ertesi, 0.2);
    const debit = oranAl(x.oran, x.debit, 0.05);
    if (debit != null) debitler.set(banka || ad, debit);
    if (Object.keys(oranlar).length) programlar.push({ ad, banka, ...(tek != null ? { tek } : {}), oranlar });
    else atlanan.push(`${x.ham}: taksit oranı okunamadı`);
  }
  return { sayfa: sayfa.ad, programlar, debit: debitler.size ? Math.max(...debitler.values()) : null, debitler: Object.fromEntries(debitler), atlanan };
}

// ---------- dosyayı oku ----------
// Sonuç: { tur: 'aylik' | 'kampanya', ay, urunler?, toptan?, ozel, uyari, bilgi, oranlar? (aylık listede kart oranları; oranOku) }
// aylik: ÜRÜN FİYAT DETAY sayfası olan dinamik liste; kampanya: yalnız kahve-süpürge kampanya listesi (kampanyalı ve Siemens online)
export async function listeOku(veri, dosyaAdi = '', bugun = new Date()) {
  const sayfalar = await xlsxOku(veri);
  const uyari = [];
  const ay = ayBul(dosyaAdi, sayfalar.map((s) => s.ad), bugun);
  const kampSayfa = sayfalar.find((s) => s.satirlar.slice(0, 6).some((r) => r.some((c) => norm(c) === 'KAMPANYALI')));
  const kampanyaSatir = () => {
    if (kampSayfa) return { sayfa: kampSayfa.ad, satir: kampanyaOku(kampSayfa.satirlar, uyari), tur: 'tek' };
    const iki = ikiFiyatOku(sayfalar, uyari);
    return iki ? { ...iki, tur: 'iki' } : null;
  };
  const dt = detaySayfasi(sayfalar);
  if (dt) {
    const { urunler, atla } = urunleriOku(dt, uyari);
    const tp = toptanOku(dt);
    const ozel = [];
    const kamp = kampanyaSatir();
    if (kamp) ozel.push(...kamp.satir);
    else uyari.push('Kahve-süpürge kampanya sayfası yok: kampanyalı ve Siemens online fiyatlar boşalacak');
    const exs = sayfalar.find((s) => /^EX(?![\p{L}\p{N}_])/u.test(norm(s.ad)));
    if (exs) ozel.push(...exOku(exs.satirlar, uyari));
    else uyari.push('"EX Liste" sayfası yok: EX listesi boşalacak');
    const kampanya = new Map(ozel.filter((x) => x.liste === 'kampanya' || x.liste === 'online').map((x) => [x.kod, x.fiyat]));
    ozel.push(...dinamikOku(sayfalar, uyari, kampanya));
    return { tur: 'aylik', ay, urunler, toptan: tp.toptan, ozel, uyari, oranlar: oranOku(sayfalar),
      bilgi: { perakendesiz: atla, toptansiz: tp.atla, kampanyaSayfa: kamp ? kamp.sayfa : '', kampanyaTur: kamp ? kamp.tur : '', exSayfa: exs ? exs.ad : '' } };
  }
  const kamp = kampanyaSatir();
  if (!kamp) throw new Error('Bu dosyayı tanımadım: "ÜRÜN FİYAT DETAY" sayfası (aylık dinamik liste) ya da başlığında "Stok No" ve "KAMPANYALI" sütunları olan bir sayfa (kahve-süpürge kampanyası) yok. Dosyayı Saturday\'e gönderin.');
  if (!kamp.satir.length) throw new Error(`"${kamp.sayfa}" sayfasında kampanyalı fiyat okunamadı. Dosyayı Saturday'e gönderin.`);
  return { tur: 'kampanya', ay, ozel: kamp.satir, uyari, bilgi: { kampanyaSayfa: kamp.sayfa, kampanyaTur: kamp.tur } };
}

// ---------- yükleme planı ve önizleme ----------
export const LISTE_ADI = { dinamik: 'Özel fiyat', sabit: 'Sabit fiyat', kampanya: 'Kampanyalı', online: 'Siemens online', ex: 'EX stok', set: 'Set fiyatı' };
export const hedefListeler = (tur) => (tur === 'aylik' ? ['kampanya', 'online', 'ex', 'dinamik'] : ['kampanya', 'online']);
const fark = (eski, yeni) => (eski > 0 ? (yeni - eski) / eski : null);
const BUYUK = 0.1;
// d: listeOku sonucu; durum: { liste: [{kod, perakende}] (geçen ayın listesi), toptan: [{kod, toptan}], ozel: ozel_fiyat satırları,
// katalog: Set<kod> (katalogda adı ve görseli olan ürünler) }; koru: elle girilmiş satırlardan korunacak kodlar (Set) ya da null (varsayılan)
export function planla(d, durum, koru = null) {
  const hedef = hedefListeler(d.tur);
  const mevcut = new Map((durum.ozel || []).map((r) => [r.kod, r]));
  const kilitli = (r) => r && (r.liste === 'sabit' || r.liste === 'set');
  // sabit ve set fiyatı olan kodun dosyadaki satırı yazılmaz (sabit fiyat geçer)
  const sabitCakisan = d.ozel.filter((x) => kilitli(mevcut.get(x.kod)));
  const ozel = d.ozel.filter((x) => !kilitli(mevcut.get(x.kod)));
  const dosyaKod = new Set(ozel.map((x) => x.kod));
  // elle girilen satırlar: dosyada aynı kod varsa dosyadaki geçer; yoksa yönetici seçer. EX stok varsayılan olarak korunur; ürün
  // dosyada başka bir özel listedeyse (eski fiyatsız EX listesindeki gibi, ozel_liste.py) varsayılan olarak silinir.
  const dosyaUrun = new Map(ozel.map((x) => [x.urun_kod, x.liste]));
  const elle = (durum.ozel || []).filter((r) => r.elle && hedef.includes(r.liste)).map((r) => {
    const dosyada = dosyaKod.has(r.kod);
    const baskaDosyada = !dosyada && r.liste === 'ex' ? dosyaUrun.get(r.urun_kod) || null : null;
    const varsayilan = r.liste === 'ex' && !baskaDosyada;
    return { ...r, dosyada, baskaDosyada, koru: dosyada ? false : koru ? koru.has(r.kod) : varsayilan };
  });
  // kampanya listesi yüklenirken aynı kodun başka listedeki (ör. mağaza özel fiyatı) satırı: dosyadaki geçer
  const baskaListe = ozel.filter((x) => { const r = mevcut.get(x.kod); return r && !hedef.includes(r.liste) && !kilitli(r); })
    .map((x) => ({ yeni: x, eski: mevcut.get(x.kod) }));
  // özel listelerin değişimi
  const listeler = {};
  for (const l of hedef) {
    const yeni = ozel.filter((x) => x.liste === l);
    const eski = (durum.ozel || []).filter((r) => r.liste === l && !(r.elle && elle.find((e) => e.kod === r.kod && e.koru)));
    const eskiM = new Map(eski.map((r) => [r.kod, r]));
    const yeniM = new Map(yeni.map((x) => [x.kod, x]));
    listeler[l] = {
      yeni: yeni.length, eski: eski.length,
      eklenen: yeni.filter((x) => !eskiM.has(x.kod)), cikan: eski.filter((r) => !yeniM.has(r.kod)),
      degisen: yeni.filter((x) => eskiM.has(x.kod) && Number(eskiM.get(x.kod).fiyat) !== x.fiyat).map((x) => ({ ...x, eskiFiyat: Number(eskiM.get(x.kod).fiyat) })),
    };
  }
  const o = { tur: d.tur, ay: d.ay, hedef, ozel, sabitCakisan, elle, baskaListe, listeler, engel: [] };
  if (d.tur === 'aylik') {
    const eskiP = new Map((durum.liste || []).map((u) => [u.kod, Number(u.perakende)]));
    const yeniP = new Map(d.urunler.map((u) => [u.kod, u]));
    const katalog = durum.katalog || new Set();
    o.urunYeni = d.urunler.filter((u) => !eskiP.has(u.kod)).map((u) => ({ ...u, katalogda: katalog.has(u.kod) }));
    o.urunCikan = (durum.liste || []).filter((u) => !yeniP.has(u.kod));
    o.perakendeDegisen = d.urunler.filter((u) => eskiP.has(u.kod) && eskiP.get(u.kod) !== u.perakende)
      .map((u) => ({ kod: u.kod, eski: eskiP.get(u.kod), yeni: u.perakende, fark: fark(eskiP.get(u.kod), u.perakende) }))
      .sort((a, b) => Math.abs(b.fark) - Math.abs(a.fark));
    const eskiT = new Map((durum.toptan || []).map((r) => [r.kod, Number(r.toptan)]));
    const yeniT = new Map(d.toptan.map((r) => [r.kod, r.toptan]));
    o.toptanDegisen = d.toptan.filter((r) => eskiT.has(r.kod) && eskiT.get(r.kod) !== r.toptan)
      .map((r) => ({ kod: r.kod, eski: eskiT.get(r.kod), yeni: r.toptan, fark: fark(eskiT.get(r.kod), r.toptan) }))
      .sort((a, b) => Math.abs(b.fark) - Math.abs(a.fark));
    o.toptanKalkan = [...eskiT.keys()].filter((k) => !yeniT.has(k) && yeniP.has(k));
    o.toptanYok = d.urunler.filter((u) => u.toptan_yok);
    o.buyukPerakende = o.perakendeDegisen.filter((x) => Math.abs(x.fark) >= BUYUK);
    o.buyukToptan = o.toptanDegisen.filter((x) => Math.abs(x.fark) >= BUYUK);
    // yanlış dosya koruması: ürün ya da toptan sayısı geçen ayın yarısından azsa yüklenmez
    if (eskiP.size >= 20 && d.urunler.length < eskiP.size / 2) o.engel.push(`Dosyada ${d.urunler.length} ürün var, şu anki listede ${eskiP.size}. Yanlış dosya olabilir; yükleme yapılmadı.`);
    if (eskiT.size >= 20 && d.toptan.length < eskiT.size / 2) o.engel.push(`Dosyada ${d.toptan.length} ürünün toptanı var, şu anki listede ${eskiT.size}. Yanlış dosya olabilir; yükleme yapılmadı.`);
  }
  if (!ozel.length && d.tur === 'kampanya') o.engel.push('Dosyada yüklenecek kampanyalı fiyat yok.');
  return o;
}

// fiyat_listesi_yukle'ye gidecek veri
export function yukleVerisi(d, plan, dosyaAdi) {
  const p = {
    tur: d.tur, ay: plan.ay, dosya: String(dosyaAdi || '').slice(0, 200),
    ozel: plan.ozel.map((x) => ({ kod: x.kod, liste: x.liste, urun_kod: x.urun_kod, ad: x.ad, kategori: x.kategori, perakende: x.perakende,
      fiyat: x.fiyat, web: x.web, adet: x.adet != null && x.adet < 0 ? null : x.adet, aciklama: x.aciklama })),
    koru: plan.elle.filter((e) => e.koru).map((e) => e.kod),
  };
  if (d.tur === 'aylik') {
    p.ad = `${ayAdi(plan.ay)} dinamik liste`;
    p.urunler = d.urunler;
    p.toptan = d.toptan;
  }
  return p;
}
