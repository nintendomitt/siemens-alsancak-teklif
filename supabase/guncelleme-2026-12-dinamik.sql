-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 5 (canlı veritabanı)
-- Özel fiyat listelerine üçüncü liste: 'dinamik' (uygulamada "Özel fiyat"). Şeref'in dinamik listesindeki FİYAT TEKLİF ET sayfasının
-- alt bloğundaki tekli mağaza ve reklam fiyatları (ör. toptan listeden kalkan KG86PAXB0N). Teklifte bu ürünün fiyatı net toptan
-- yerine bu fiyattan iskontoyla kurulur; kampanyalı ve EX ürünlerin aksine ikili kampanyalara girer. Teklif anı kaydı (teklif_toptan)
-- değişmeden çalışır: özel fiyatlı üründe maliyet listedeki fiyattır. Liste verisi ayrı (gizli) dosyayla yüklenir (ozel_liste.py).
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
  alter table public.ozel_fiyat add constraint ozel_fiyat_liste_check check (liste in ('kampanya', 'ex', 'dinamik'));
end $$;
commit;

select pg_get_constraintdef(oid) as kural, (select count(*) from public.ozel_fiyat) as ozel_urun
  from pg_constraint where conrelid = 'public.ozel_fiyat'::regclass and conname = 'ozel_fiyat_liste_check';
