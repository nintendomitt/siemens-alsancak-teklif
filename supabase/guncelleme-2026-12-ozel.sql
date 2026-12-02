-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 4 (canlı veritabanı)
-- Özel fiyat listeleri: dinamik listenin "KAHVE SÜPÜRGE KAMP" ve "EX Liste" sayfaları. Kampanyalı ürünün teklif fiyatı kampanyalı
-- fiyattan, EX ürününki listedeki özel fiyattan iskontoyla kurulur. Liste verisi ayrı (gizli) dosyayla yüklenir.
-- Yeniden çalıştırmak güvenlidir.

begin;

-- 7. özel fiyat listeleri (kurulum.sql ile aynı) -------------------------------------------------------
create table if not exists public.ozel_fiyat (
  kod text primary key,
  liste text not null check (liste in ('kampanya', 'ex')),
  urun_kod text not null,
  ad text not null default '',
  kategori text not null default '',
  perakende numeric(12,2),
  fiyat numeric(12,2) not null check (fiyat > 0),
  web numeric(12,2),
  adet integer,
  aciklama text not null default '',
  ay text not null default '',
  guncelleme timestamptz not null default now()
);
alter table public.ozel_fiyat enable row level security;
drop policy if exists ozel_fiyat_oku on public.ozel_fiyat;
create policy ozel_fiyat_oku on public.ozel_fiyat for select to authenticated using (public.onayli_mi());
grant select on public.ozel_fiyat to authenticated;
revoke insert, update, delete, truncate on public.ozel_fiyat from authenticated;
revoke all on public.ozel_fiyat from anon;

-- teklif anındaki toptan ve maliyet: özel fiyatlı üründe maliyet listedeki özel fiyat; dinamik listede toptanı yoksa (EX) toptan da
create or replace function public.teklif_toptan_kaydet() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eski_t jsonb;
  eski_m jsonb;
  simdi_t jsonb;
  simdi_m jsonb;
begin
  select kalemler, maliyetler into eski_t, eski_m from public.teklif_toptan where teklif_id = new.id;
  select coalesce(jsonb_object_agg(x.kod, coalesce(f.toptan, o.fiyat)), '{}'::jsonb),
         coalesce(jsonb_object_agg(x.kod, coalesce(o.fiyat, f.toptan - f.montaj_ff + f.lojistik)), '{}'::jsonb)
    into simdi_t, simdi_m
    from (select distinct k ->> 'kod' as kod from jsonb_array_elements(coalesce(new.veri -> 'kalemler', '[]'::jsonb)) k) x
    left join public.fiyat_toptan f on f.kod = x.kod
    left join public.ozel_fiyat o on o.kod = x.kod
   where f.kod is not null or o.kod is not null;
  insert into public.teklif_toptan (teklif_id, sube, kalemler, maliyetler)
    values (new.id, new.sube, simdi_t || coalesce(eski_t, '{}'::jsonb), simdi_m || coalesce(eski_m, '{}'::jsonb))
    on conflict (teklif_id) do update set sube = excluded.sube, kalemler = excluded.kalemler, maliyetler = excluded.maliyetler
    where public.teklif_toptan.kalemler is distinct from excluded.kalemler
       or public.teklif_toptan.maliyetler is distinct from excluded.maliyetler
       or public.teklif_toptan.sube is distinct from excluded.sube;
  return new;
end $$;
revoke all on function public.teklif_toptan_kaydet() from public, anon, authenticated;

-- 8. kısa müşteri linki: satırın 7. alanı özel fiyat listesi (kampanya, ex ya da null); stok ve teşhir notu dönmez
create or replace function public.musteri_paket(p_id text, p_anahtar text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'v', 1, 'id', t.id, 'd', t.olusturma, 'g', t.veri -> 'gecerlilik', 's', t.sube,
    'h', coalesce(nullif(p.ad, ''), p.kullanici, ''), 'hu', coalesce(p.unvan, ''), 'ht', coalesce(p.tel, ''), 'm', m.ad,
    'e', coalesce(t.veri -> 'ekIskonto', '0'::jsonb), 'n', coalesce(t.veri ->> 'notMusteri', ''),
    'r', coalesce((select a.deger -> 'yuvarlama' from public.ayar a where a.anahtar = 'ayarlar'), '10'::jsonb),
    'fm', coalesce(t.veri ->> 'fiyatModu', 'perakende'),
    'l', coalesce((select jsonb_agg(jsonb_build_array(x.k -> 'kod', x.k -> 'ad', x.k -> 'adet', x.k -> 'perakende',
                                                    coalesce(x.k -> 'iskonto', '0'::jsonb), x.k -> 'fiyat', x.k -> 'liste') order by x.i)
                     from jsonb_array_elements(coalesce(t.veri -> 'kalemler', '[]'::jsonb)) with ordinality as x(k, i)), '[]'::jsonb),
    'k', coalesce((select jsonb_agg(jsonb_build_array(coalesce(nullif(y.c ->> 'musteriAd', ''), y.c ->> 'ad'),
                                                    (y.c ->> 'hakedis')::numeric,
                                                    coalesce(y.c -> 'kodlar', '[]'::jsonb)) order by y.i)
                     from jsonb_array_elements(coalesce(t.veri -> 'kampanyalar', '[]'::jsonb)) with ordinality as y(c, i)
                    where coalesce((y.c ->> 'hakedis')::numeric, 0) > 0), '[]'::jsonb),
    'hd', coalesce((select jsonb_agg(jsonb_build_array(y.c ->> 'ad', y.c ->> 'hediyeKod') order by y.i)
                      from jsonb_array_elements(coalesce(t.veri -> 'kampanyalar', '[]'::jsonb)) with ordinality as y(c, i)
                     where y.c ->> 'tur' = 'hediye' and coalesce(y.c ->> 'hediyeKod', '') <> ''), '[]'::jsonb),
    'c', coalesce((select jsonb_agg(jsonb_build_array(z.c ->> 'kod', z.c -> 'tutar', coalesce(nullif(z.c ->> 'musteriAd', ''), 'Hediye çeki')) order by z.i)
                     from jsonb_array_elements(coalesce(t.veri -> 'cekler', '[]'::jsonb)) with ordinality as z(c, i)), '[]'::jsonb))
  from public.teklif t
  join public.teklif_musteri m on m.teklif_id = t.id
  left join public.profil p on p.id = t.kullanici_id
  where t.id = p_id and m.link_anahtar = p_anahtar and t.durum not in ('taslak', 'onay-bekliyor')
$$;
revoke all on function public.musteri_paket(text, text) from public;
grant execute on function public.musteri_paket(text, text) to anon, authenticated;

commit;

select has_table_privilege('authenticated', 'public.ozel_fiyat', 'select') as girisli_okur,
  has_table_privilege('authenticated', 'public.ozel_fiyat', 'insert') as girisli_yazar,
  has_table_privilege('anon', 'public.ozel_fiyat', 'select') as girissiz_okur,
  (select relrowsecurity from pg_class where oid = 'public.ozel_fiyat'::regclass) as satir_kurali,
  (select count(*) from public.ozel_fiyat) as urun;
