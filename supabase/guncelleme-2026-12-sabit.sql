-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 7 (canlı veritabanı)
-- Özel fiyat listelerine 'sabit': Şeref'in "nakit en dip ve değiştirilemez" fiyatı (9 Ara 2026, Rota klimalar; "taksit oranları
-- aynı"). Satırın kodu ve urun_kod'u ürünün kodudur; ürün katalogda yoksa uygulama satırdaki ad ve kategoriyle açar. Uygulama (v34)
-- bu satırda iki fiyat yönteminde de iskontoyu kapatır, ek iskonto ve elle tutar yansımaz, kampanyaya ve eşiğe girmez; taksit her
-- zamanki banka oranlarıyla bu nakit fiyattan hesaplanır. Fiyatlar ayrı (gizli) dosyayla yüklenir (sabit_fiyat.py); aylık özel liste
-- yüklemesi (ozel_liste.py) 'sabit' satırlarını silmez.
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
  alter table public.ozel_fiyat add constraint ozel_fiyat_liste_check check (liste in ('kampanya', 'ex', 'dinamik', 'set', 'sabit'));
end $$;
commit;

select pg_get_constraintdef(oid) as kural, (select count(*) from public.ozel_fiyat where liste = 'sabit') as sabit_fiyat
  from pg_constraint where conrelid = 'public.ozel_fiyat'::regclass and conname = 'ozel_fiyat_liste_check';
