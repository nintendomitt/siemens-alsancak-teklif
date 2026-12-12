-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 8 (canlı veritabanı)
-- Özel fiyat listelerine 'online': kahve-süpürge listesinin "Siemens online taksitli" fiyatı (Şeref, 12 Ara 2026: yeşil sütun
-- "Siemens online taksitli", "Bonus 8 taksit diğer kartlar 5 taksit"). Satırın kodu ve urun_kod'u ürünün kodudur. Uygulama (v39)
-- bu satırı kampanyalı ürün gibi kurar (net toptan teklifinde fiyat bu fiyattan, iskontosuz; kampanyaya ve eşiğe girmez) ve
-- müşteriye "Siemens online taksitli" yazar: bu ürünlerin taksiti mağazanın banka oranlarıyla hesaplanmaz, ödeme tablosu kalan
-- tutarı gösterir. Fiyatlar kahve-süpürge listesiyle birlikte ayrı (gizli) dosyayla yüklenir (kampanya_iki_fiyat.py); bu liste
-- değişince 'kampanya' ve 'online' satırları birlikte silinip yazılır.
-- Yeniden çalıştırmak güvenlidir.

begin;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.ozel_fiyat'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%liste%'
  loop
    execute format('alter table public.ozel_fiyat drop constraint %I', c);
  end loop;
  alter table public.ozel_fiyat add constraint ozel_fiyat_liste_check check (liste in ('kampanya', 'ex', 'dinamik', 'set', 'sabit', 'online'));
end $$;
commit;
select pg_get_constraintdef(oid) as kural, (select count(*) from public.ozel_fiyat where liste = 'online') as online_fiyat
  from pg_constraint where conrelid = 'public.ozel_fiyat'::regclass and conname = 'ozel_fiyat_liste_check';
