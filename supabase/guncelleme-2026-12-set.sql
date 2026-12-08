-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 6 (canlı veritabanı)
-- Özel fiyat listelerine 'set': hazır setin kendi fiyatı (Şeref, 8 Ara 2026: Buzdolabı + Bulaşık 2'li setler, "bu ikililere iskonto
-- kapat"). Satırın kodu ve urun_kod'u setin kodudur (SET-BB-I). Uygulama bu fiyatı setin ürünlerine "set kampanyası" olarak uygular:
-- ürünler teklifte bir aradayken (set olarak ya da tek tek eklenmiş) toplamları set fiyatına iner, bu ürünlerde iskonto girilmez.
-- Teklif satırları ürün koduyla yazıldığı için teklif anı kaydı (teklif_toptan) değişmez. Fiyatlar ayrı (gizli) dosyayla yüklenir
-- (set_fiyat.py); aylık özel liste yüklemesi (ozel_liste.py) 'set' satırlarını silmez.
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
  alter table public.ozel_fiyat add constraint ozel_fiyat_liste_check check (liste in ('kampanya', 'ex', 'dinamik', 'set'));
end $$;
commit;

select pg_get_constraintdef(oid) as kural, (select count(*) from public.ozel_fiyat where liste = 'set') as set_fiyati
  from pg_constraint where conrelid = 'public.ozel_fiyat'::regclass and conname = 'ozel_fiyat_liste_check';
