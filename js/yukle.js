// Fiyat listesi yükleme: Excel / CSV / Google E-Tablo bağlantısı (dinamik liste)
import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { degistir, sayiOku, kategoriTahmin, tl, yuzde, trKucuk, tarih, veri, toptanNedenYaz, toptanOrani } from './temel.js?v=21';
import { DEMO_KATALOG } from './katalog.js?v=21';
import { Ikon, Modal, toast } from './ui.js?v=21';

// ---------- okuma ----------
let xlsxSoz = null;
function xlsxYukle() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxSoz) {
    xlsxSoz = new Promise((ok, red) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.mini.min.js';
      s.onload = () => ok(window.XLSX);
      s.onerror = () => { xlsxSoz = null; red(new Error('Excel okuyucu yüklenemedi (internet bağlantısını kontrol edin)')); };
      document.head.appendChild(s);
    });
  }
  return xlsxSoz;
}
export function csvOku(metin) {
  metin = metin.replace(/^﻿/, '');
  const ilk = metin.split(/\r?\n/).slice(0, 5).join('\n');
  const say = (c) => ilk.split(c).length - 1;
  const ayrac = [';', '\t', ','].sort((a, b) => say(b) - say(a))[0];
  const satirlar = [];
  let satir = [];
  let hucre = '';
  let tirnak = false;
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (tirnak) {
      if (c === '"') { if (metin[i + 1] === '"') { hucre += '"'; i++; } else tirnak = false; } else hucre += c;
    } else if (c === '"') tirnak = true;
    else if (c === ayrac) { satir.push(hucre); hucre = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && metin[i + 1] === '\n') i++;
      satir.push(hucre); satirlar.push(satir); satir = []; hucre = '';
    } else hucre += c;
  }
  if (hucre || satir.length) { satir.push(hucre); satirlar.push(satir); }
  return satirlar.filter((r) => r.some((x) => String(x).trim()));
}
async function dosyaOku(dosya) {
  const ad = dosya.name.toLowerCase();
  if (ad.endsWith('.csv') || ad.endsWith('.txt')) return [{ ad: dosya.name, satirlar: csvOku(await dosya.text()) }];
  const X = await xlsxYukle();
  const wb = X.read(await dosya.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map((n) => ({ ad: n, satirlar: X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }).filter((r) => r.some((x) => String(x).trim())) }));
}
function sheetsCsv(url) {
  const m = url.match(/docs\.google\.com\/spreadsheets\/d\/(e\/)?([a-zA-Z0-9_-]+)/);
  if (!m) return url;
  if (m[1]) return url.includes('output=csv') ? url : url.replace(/\/pub(html)?.*$/, '/pub?output=csv');
  const gid = (url.match(/[#&?]gid=(\d+)/) || [])[1] || '0';
  return `https://docs.google.com/spreadsheets/d/${m[2]}/export?format=csv&gid=${gid}`;
}

// ---------- sütun eşleştirme ----------
const ALANLAR = [
  { ad: 'kod', etiket: 'Ürün kodu', zorunlu: true, re: /(ürün ?kodu|urun ?kodu|^kod|model|malzeme|^ürün$|^urun$|sku|stok kodu)/ },
  { ad: 'perakende', etiket: 'Perakende fiyat', zorunlu: true, re: /(perakende|satış|satis|tsf|yeni fiyat|liste|online özel|^fiyat)/ },
  { ad: 'toptan', etiket: 'Toptan fiyat', re: /(toptan|bayi|alış|alis|maliyet|net fiyat)/ },
  { ad: 'ad', etiket: 'Ürün adı', re: /(ürün ?adı|urun ?adi|açıklama|aciklama|tanım|tanim|^ad$|isim)/ },
  { ad: 'kategori', etiket: 'Kategori', re: /(kategori|grup|grub|^tür|^tur)/ },
];
const KOD_RE = /^[A-Z0-9][A-Z0-9\-/.]{3,}$/;
function baslikBul(satirlar) {
  let en = -1;
  let puan = 0;
  satirlar.slice(0, 15).forEach((r, i) => {
    const p = r.filter((x) => typeof x === 'string' && ALANLAR.some((a) => a.re.test(trKucuk(x).trim()))).length;
    if (p > puan) { puan = p; en = i; }
  });
  return en;
}
function tahmin(basliklar) {
  const kul = new Set();
  const es = {};
  for (const a of ALANLAR) {
    const i = basliklar.findIndex((b, j) => !kul.has(j) && a.re.test(trKucuk(String(b)).trim()));
    es[a.ad] = i;
    if (i >= 0) kul.add(i);
  }
  return es;
}
function coz(satirlar, bas, es) {
  const m = new Map();
  let atlanan = 0;
  for (const r of satirlar.slice(bas + 1)) {
    const kod = String(r[es.kod] ?? '').trim().toUpperCase().replace(/\s+/g, '');
    const per = es.perakende >= 0 ? sayiOku(r[es.perakende]) : NaN;
    if (!KOD_RE.test(kod) || !(per > 0)) { atlanan++; continue; }
    const ham = es.toptan >= 0 ? String(r[es.toptan] ?? '').trim() : '';
    const top = es.toptan >= 0 ? sayiOku(ham) : NaN;
    m.set(kod, {
      kod, perakende: Math.round(per), toptan: top > 0 ? Math.round(top) : null,
      // toptan sütunu seçiliyse ve rakam yoksa: neden (dosyadaki yazı ya da BOŞ); sütun seçili değilse bilinmiyor (undefined)
      toptanYok: es.toptan >= 0 && !(top > 0) ? (ham || 'BOŞ') : undefined,
      ad: es.ad >= 0 ? String(r[es.ad] || '').trim() : '', kategori: es.kategori >= 0 ? String(r[es.kategori] || '').trim() : '',
    });
  }
  return { urunler: [...m.values()], atlanan };
}
function karsilastir(mevcut, yeniler) {
  const m = new Map(mevcut.filter((u) => u.perakende && !u.pasif).map((u) => [u.kod, u]));
  const s = { yeni: [], zam: [], indirim: [], ayni: [] };
  for (const y of yeniler) {
    const e = m.get(y.kod);
    if (!e) s.yeni.push({ y });
    else if (y.perakende > e.perakende) s.zam.push({ y, e });
    else if (y.perakende < e.perakende) s.indirim.push({ y, e });
    else s.ayni.push({ y, e });
  }
  const k = new Set(yeniler.map((y) => y.kod));
  s.disarida = mevcut.filter((u) => u.perakende && !u.pasif && !k.has(u.kod));
  return s;
}
// dosyadan gelen toptan bilgisini ürüne işle: rakam varsa o, "yok" ise boşalt ve nedeni yaz, bilinmiyorsa dokunma
function toptanIsle(u, y) {
  if (y.toptan) { u.toptan = y.toptan; delete u.toptanYok; } else if (y.toptanYok !== undefined) { u.toptan = null; u.toptanYok = y.toptanYok; }
  return u;
}
function zenginlestir(y) {
  const bilinen = DEMO_KATALOG.find((u) => u.kod === y.kod);
  if (bilinen) return toptanIsle({ ...bilinen, perakende: y.perakende, pasif: false }, y);
  // kategori önce koddan (kampanya kurallarıyla aynı adlar), bulunamazsa dosyadaki grup
  const tahmin = kategoriTahmin(y.kod);
  // dosyada ürün adı yoksa (dinamik listede yok) ad yerine ürün grubu yazılır: "Buzdolabı", "Klima"
  const grup = String(y.kategori || '').trim().replace(/^A\.\s*/i, 'Ankastre ');
  const grupAdi = grup ? grup.charAt(0).toLocaleUpperCase('tr-TR') + grup.slice(1).toLocaleLowerCase('tr-TR') : '';
  const kategori = tahmin !== 'Diğer' ? tahmin : (grupAdi || 'Diğer');
  return toptanIsle({ kod: y.kod, ad: y.ad || (kategori !== 'Diğer' ? kategori : y.kod), kategori, grup, seri: '', gorsel: null, ozellik: [], oneCikan: [], perakende: y.perakende, toptan: null }, y);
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

// ---------- arayüz ----------
export function ListeYukle({ k, kapat, dinamik }) {
  const db = veri();
  const [adim, setAdim] = useState(1);
  const [kaynak, setKaynak] = useState('');
  const [sayfalar, setSayfalar] = useState([]);
  const [si, setSi] = useState(0);
  const [bas, setBas] = useState(0);
  const [es, setEs] = useState({});
  const [url, setUrl] = useState(dinamik || '');
  const [mod, setMod] = useState('guncelle');
  const [listeAdi, setListeAdi] = useState('');
  const [bekle, setBekle] = useState(false);
  const [hata, setHata] = useState('');
  const [ustunde, setUstunde] = useState(false);
  const dosyaRef = useRef(null);

  const hazirla = (sf, kaynakAdi, baglanti) => {
    if (!sf.length || !sf.some((s) => s.satirlar.length)) throw new Error('Dosyada okunacak satır bulunamadı.');
    // en çok ürün kodu içeren sayfayı seç
    let enI = 0;
    let enP = -1;
    sf.forEach((s, i) => { const p = s.satirlar.filter((r) => r.some((x) => KOD_RE.test(String(x).trim().toUpperCase()))).length; if (p > enP) { enP = p; enI = i; } });
    setSayfalar(sf); setKaynak(kaynakAdi); sayfaSec(sf, enI);
    setListeAdi((baglanti ? 'Bağlı tablo' : kaynakAdi.replace(/\.(xlsx|xls|csv|txt)$/i, '')) + ' · ' + tarih(new Date().toISOString(), { day: 'numeric', month: 'long' }));
    setAdim(2);
  };
  const sayfaSec = (sf, i) => {
    const sat = sf[i].satirlar;
    const b = Math.max(0, baslikBul(sat));
    setSi(i); setBas(b); setEs(tahmin(sat[b] || []));
  };
  const dosyaAl = async (dosya) => {
    if (!dosya) return;
    setHata(''); setBekle(true);
    try { hazirla(await dosyaOku(dosya), dosya.name, false); } catch (e) { setHata(e.message || String(e)); }
    setBekle(false);
  };
  const baglantiAl = async (u) => {
    const adres = (u || url).trim();
    if (!adres) return;
    setHata(''); setBekle(true);
    try {
      const y = await fetch(sheetsCsv(adres));
      if (!y.ok) throw new Error('Tablo okunamadı (' + y.status + ')');
      hazirla([{ ad: 'Bağlı tablo', satirlar: csvOku(await y.text()) }], adres, true);
    } catch (e) {
      setHata('Tabloya ulaşılamadı. Google E-Tablolar\'da Dosya → Paylaş → Web\'de yayınla → CSV seçip çıkan linki yapıştırın.');
    }
    setBekle(false);
  };
  useEffect(() => { if (dinamik) baglantiAl(dinamik); }, []);

  const sf = sayfalar[si];
  const basliklar = sf ? (sf.satirlar[bas] || []).map((x, i) => String(x || '').trim() || `Sütun ${i + 1}`) : [];
  const sonuc = sf && es.kod >= 0 && es.perakende >= 0 ? coz(sf.satirlar, bas, es) : { urunler: [], atlanan: 0 };
  const fark = adim === 3 ? karsilastir(db.katalog.urunler, sonuc.urunler) : null;
  const ornek = (i) => { if (!sf || i < 0) return ''; const r = sf.satirlar.slice(bas + 1).find((x) => String(x[i] ?? '').trim()); return r ? String(r[i]).slice(0, 18) : ''; };
  // toptanı olmayan satırlar, nedene göre (ör. 55 Satışa kapalı, 30 Phase-out)
  const toptansiz = sonuc.urunler.filter((u) => u.toptanYok !== undefined);
  const nedenler = Object.entries(toptansiz.reduce((a, u) => { const n = toptanNedenYaz(u.toptanYok); a[n] = (a[n] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  const toptansizOzet = toptansiz.length ? html`<div class="uyari-satir amber" style="margin-top:12px"><${Ikon} ad="uyari" boyut=${15} /><span><b>${toptansiz.length} üründe toptan fiyatı yok</b> (${nedenler.map(([n, c]) => `${c} ${n.toLocaleLowerCase('tr-TR')}`).join(', ')}). Bu ürünlerde toptan, perakende × ${yuzde(toptanOrani())} alınır; teklifte ve fiyat listesinde "toptan yok" uyarısı çıkar.</span></div>` : null;

  const yayinla = () => {
    const yeniler = sonuc.urunler;
    const baglanti = /^https?:/.test(kaynak);
    degistir((d) => {
      const eski = d.katalog;
      let urunler;
      if (mod === 'guncelle') {
        urunler = eski.urunler.map((u) => ({ ...u }));
        const idx = new Map(urunler.map((u, i) => [u.kod, i]));
        for (const y of yeniler) {
          if (idx.has(y.kod)) { const u = urunler[idx.get(y.kod)]; u.perakende = y.perakende; toptanIsle(u, y); u.pasif = false; } else urunler.push(zenginlestir(y));
        }
      } else {
        const harita = new Map(eski.urunler.map((u) => [u.kod, u]));
        urunler = yeniler.map((y) => { const e = harita.get(y.kod); return e ? toptanIsle({ ...e, perakende: y.perakende, pasif: false }, y) : zenginlestir(y); });
        const yk = new Set(yeniler.map((y) => y.kod));
        for (const u of eski.urunler) if (!yk.has(u.kod)) urunler.push({ ...u, pasif: true });
      }
      d.katalog.gecmis = [eski.surum].concat(eski.gecmis || []).slice(0, 12);
      d.katalog.urunler = urunler;
      d.katalog.surum = { ad: listeAdi.trim() || 'Yeni liste', tarih: new Date().toISOString(), yukleyen: k.ad, adet: urunler.filter((u) => u.perakende && !u.pasif).length, kaynak: baglanti ? 'Google E-Tablo (bağlı)' : kaynak };
      if (baglanti) d.katalog.dinamik = { url: kaynak, son: new Date().toISOString() };
    });
    toast(`Liste yayında · ${yeniler.length} ürün işlendi`);
    kapat();
  };

  const alttaki = adim === 2 ? html`<button class="btn" onClick=${() => setAdim(1)}>Geri</button>
      <button class="btn btn-ana" disabled=${!sonuc.urunler.length} onClick=${() => setAdim(3)}>Karşılaştır (${sonuc.urunler.length} ürün) <${Ikon} ad="sag" boyut=${16} /></button>`
    : adim === 3 ? html`<button class="btn" onClick=${() => setAdim(2)}>Geri</button>
      <button class="btn btn-ana" onClick=${yayinla}><${Ikon} ad="onay" boyut=${16} />Listeyi yayınla</button>` : null;

  return html`<${Modal} baslik="Yeni fiyat listesi" alt=${adim === 1 ? 'Excel ya da CSV yükleyin, ya da bağlı bir tablo kullanın' : adim === 2 ? 'Sütunları eşleştirin' : 'Değişiklikleri kontrol edin'} kapat=${kapat} genislik="cokgenis" alttaki=${alttaki}>
    <div class="adimlar">${[1, 2, 3].map((i) => html`<span class=${i <= adim ? 'tamam' : ''}></span>`)}</div>
    ${adim === 1 ? html`<div>
      <div class=${'yukle-alan' + (ustunde ? ' ustunde' : '')} onClick=${() => dosyaRef.current && dosyaRef.current.click()}
        onDragOver=${(e) => { e.preventDefault(); setUstunde(true); }} onDragLeave=${() => setUstunde(false)}
        onDrop=${(e) => { e.preventDefault(); setUstunde(false); dosyaAl(e.dataTransfer.files[0]); }}>
        <${Ikon} ad="yukle" boyut=${30} /><b>${bekle ? 'Okunuyor…' : 'Dosyayı buraya bırakın ya da seçin'}</b>
        <small>Excel (.xlsx, .xls) ya da CSV · başlık satırı ve sütunlar otomatik bulunur</small>
        <input ref=${dosyaRef} type="file" accept=".xlsx,.xls,.csv,.txt" class="gizli" onChange=${(e) => dosyaAl(e.target.files[0])} />
      </div>
      <div class="veya">ya da dinamik liste</div>
      <label class="alan"><span>Google E-Tablo bağlantısı</span>
        <div style="display:flex;gap:8px"><input class="girdi" value=${url} onInput=${(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
          <button class="btn btn-koyu" disabled=${!url.trim() || bekle} onClick=${() => baglantiAl()}>Bağla</button></div>
        <small>Tablo güncellendikçe "Tablodan güncelle" ile fiyatlar tek tıkla yenilenir.</small></label>
      ${hata ? html`<div class="uyari-satir kirmizi" style="margin-top:14px"><${Ikon} ad="uyari" boyut=${15} /><span>${hata}</span></div>` : null}
      <p class="ipucu">İpucu: "Listeyi indir (CSV)" ile mevcut listeyi şablon olarak alabilirsiniz. Önceden verilmiş teklifler kendi fiyatlarıyla kalır.</p>
    </div>` : null}
    ${adim === 2 && sf ? html`<div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
        <span class="rozet rozet-teal"><${Ikon} ad="tablo" boyut=${13} />${kaynak.length > 60 ? 'Bağlı tablo' : kaynak}</span>
        ${sayfalar.length > 1 ? html`<select class="girdi" style="width:auto" value=${si} onChange=${(e) => sayfaSec(sayfalar, Number(e.target.value))}>${sayfalar.map((s, i) => html`<option value=${i}>Sayfa: ${s.ad}</option>`)}</select>` : null}
        <small class="soluk">Başlık satırı: ${bas + 1}. satır · ${sonuc.urunler.length} ürün okundu${sonuc.atlanan ? ` · ${sonuc.atlanan} satır atlandı (kod ya da fiyat yok)` : ''}</small>
      </div>
      <div class="eslestir">${ALANLAR.map((a) => html`<label class="alan"><span>${a.etiket}${a.zorunlu ? ' *' : ''}</span>
        <select value=${es[a.ad]} onChange=${(e) => setEs({ ...es, [a.ad]: Number(e.target.value) })}>
          <option value="-1">— yok —</option>${basliklar.map((b, i) => html`<option value=${i}>${b}${ornek(i) ? ` (ör. ${ornek(i)})` : ''}</option>`)}
        </select></label>`)}</div>
      ${es.kod < 0 || es.perakende < 0 ? html`<div class="uyari-satir amber"><${Ikon} ad="bilgi" boyut=${15} /><span>Ürün kodu ve perakende fiyat sütunlarını seçin.</span></div>` : html`<div class="onizleme-tablo"><table class="tablo kompakt">
        <thead><tr><th>Kod</th><th>Ürün</th><th class="sag">Toptan</th><th class="sag">Perakende</th><th>Katalogda</th></tr></thead>
        <tbody>${sonuc.urunler.slice(0, 8).map((u) => { const var_ = db.katalog.urunler.some((x) => x.kod === u.kod); return html`<tr><td><b class="kod">${u.kod}</b></td><td>${u.ad || html`<span class="soluk">—</span>`}</td>
          <td class="sag">${u.toptan ? tl(u.toptan) : u.toptanYok !== undefined ? html`<span class="toptan-yok">~${tl(Math.round(u.perakende * toptanOrani()))}<small>${toptanNedenYaz(u.toptanYok)}</small></span>` : '—'}</td><td class="sag"><b>${tl(u.perakende)}</b></td><td>${var_ ? html`<span class="rozet rozet-teal">var</span>` : html`<span class="rozet rozet-gri">yeni</span>`}</td></tr>`; })}</tbody></table></div>`}
      ${es.kod >= 0 && es.perakende >= 0 ? toptansizOzet : null}
    </div>` : null}
    ${adim === 3 && fark ? html`<div>
      <div class="fark-ozet">
        <span class="f-zam"><${Ikon} ad="yukle" boyut=${14} />${fark.zam.length} zam</span>
        <span class="f-ind"><${Ikon} ad="indir" boyut=${14} />${fark.indirim.length} indirim</span>
        <span class="f-yeni"><${Ikon} ad="arti" boyut=${14} />${fark.yeni.length} yeni ürün</span>
        <span class="f-ayni">${fark.ayni.length} aynı</span>
        ${fark.disarida.length ? html`<span class="f-cik">${fark.disarida.length} ürün bu dosyada yok</span>` : null}
        ${toptansiz.length ? html`<span class="f-cik" style="background:var(--amber-50);color:var(--amber)">${toptansiz.length} üründe toptan yok</span>` : null}
      </div>
      ${toptansizOzet}
      ${fark.zam.length + fark.indirim.length + fark.yeni.length ? html`<div class="onizleme-tablo"><table class="tablo kompakt">
        <thead><tr><th>Kod</th><th>Durum</th><th class="sag">Eski perakende</th><th class="sag">Yeni perakende</th><th class="sag">Değişim</th></tr></thead>
        <tbody>${[...fark.zam, ...fark.indirim, ...fark.yeni].slice(0, 60).map(({ y, e }) => html`<tr><td><b class="kod">${y.kod}</b><small>${y.ad || (e && e.ad) || ''}</small></td>
          <td>${!e ? html`<span class="rozet" style="background:var(--blue-50);color:var(--blue)">Yeni</span>` : y.perakende > e.perakende ? html`<span class="rozet rozet-turuncu">Zam</span>` : html`<span class="rozet" style="background:var(--green-50);color:var(--green)">İndirim</span>`}</td>
          <td class="sag soluk">${e ? tl(e.perakende) : '—'}</td><td class="sag"><b>${tl(y.perakende)}</b></td>
          <td class=${'sag ' + (!e ? '' : y.perakende > e.perakende ? 'amber' : 'yesil')}>${e ? (y.perakende > e.perakende ? '+' : '') + yuzde((y.perakende - e.perakende) / e.perakende) : '—'}</td></tr>`)}</tbody></table></div>`
        : html`<div class="uyari-satir yesil"><${Ikon} ad="onay" boyut=${15} /><span>Fiyatlar mevcut listeyle aynı.</span></div>`}
      <div class="secenek-radyo">
        <label class=${mod === 'guncelle' ? 'secili' : ''}><input type="radio" name="mod" checked=${mod === 'guncelle'} onChange=${() => setMod('guncelle')} />
          <span><b>Mevcut listeyi güncelle (önerilen)</b><small>Dosyadaki ürünlerin fiyatı değişir, yeniler eklenir${fark.disarida.length ? `; dosyada olmayan ${fark.disarida.length} ürün olduğu gibi kalır` : ''}.</small></span></label>
        <label class=${mod === 'degistir' ? 'secili' : ''}><input type="radio" name="mod" checked=${mod === 'degistir'} onChange=${() => setMod('degistir')} />
          <span><b>Listeyi tamamen değiştir</b><small>Yeni tekliflerde yalnız bu dosyadaki ${sonuc.urunler.length} ürün çıkar.</small></span></label>
      </div>
      <label class="alan" style="margin-top:14px"><span>Liste adı</span><input value=${listeAdi} onInput=${(e) => setListeAdi(e.target.value)} /></label>
    </div>` : null}
  <//>`;
}
