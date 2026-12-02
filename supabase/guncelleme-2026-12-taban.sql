-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 3 (canlı veritabanı)
-- Net toptan (fiyat_taban) bütün onaylı kullanıcılara: toptanı göremeyen satış danışmanı da fiyatı net toptandan kurar.
-- Yeniden çalıştırmak güvenlidir.

begin;

-- 9. net toptan bütün kullanıcılara ------------------------------------------------------------------
-- Teklif fiyatı net toptandan (toptan − montaj fiyat farkı + lojistik) iskontoyla kurulur (Şeref, 2 Ara 2026: "bütün fiyatlar
-- toptan %0 ile gelsin, iskontoyu arkadaşlar girsin"). Toptanı göremeyen satış danışmanı da fiyatı kurabilsin diye net toptan
-- bütün onaylı kullanıcılara açılır; toptanın kendisi, montaj farkı ve lojistik (fiyat_toptan) yalnız yetkilide kalır.
create or replace function public.fiyat_taban()
returns table (kod text, taban numeric) language sql stable security definer set search_path = public as $$
  select f.kod, f.toptan - f.montaj_ff + f.lojistik from public.fiyat_toptan f where public.onayli_mi() order by f.kod
$$;
revoke all on function public.fiyat_taban() from public, anon;
grant execute on function public.fiyat_taban() to authenticated;

commit;

select has_function_privilege('authenticated', 'public.fiyat_taban()', 'execute') as girisli_okur,
  has_function_privilege('anon', 'public.fiyat_taban()', 'execute') as girissiz_okur,
  (select count(*) from public.fiyat_toptan) as urun;
