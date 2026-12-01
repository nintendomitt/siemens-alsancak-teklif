-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi (canlı veritabanı)
-- Maliyet + kâr fiyatlaması ve kısa müşteri linki. kurulum.sql'in yalnız değişen kısımları; yeniden çalıştırmak güvenlidir.
-- Önce bu dosya, sonra maliyet verisi (toptan_sql.py çıktısı), en son sitenin yeni sürümü.

begin;

-- Aralık 2026 öncesi kurulumu günceller (toptan tam sayıydı, montaj farkı ve lojistik yoktu)
alter table public.fiyat_toptan alter column toptan type numeric(12,2);
alter table public.fiyat_toptan add column if not exists montaj_ff numeric(12,2) not null default 0;
alter table public.fiyat_toptan add column if not exists lojistik numeric(12,2) not null default 0;

alter table public.teklif_toptan add column if not exists maliyetler jsonb not null default '{}'::jsonb;

-- teklif kaydedilince (yeni ya da ürünleri değişince) o anki toptan ve maliyet yazılır. Önceki değerler korunur: teklifin
-- toptanı ve maliyeti sonradan fiyat listesi değişse de değişmez, yeni eklenen ürün o günün değerleriyle eklenir.
create or replace function public.teklif_toptan_kaydet() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eski_t jsonb;
  eski_m jsonb;
  simdi_t jsonb;
  simdi_m jsonb;
begin
  select kalemler, maliyetler into eski_t, eski_m from public.teklif_toptan where teklif_id = new.id;
  select coalesce(jsonb_object_agg(f.kod, f.toptan), '{}'::jsonb),
         coalesce(jsonb_object_agg(f.kod, f.toptan - f.montaj_ff + f.lojistik), '{}'::jsonb)
    into simdi_t, simdi_m
    from (select distinct k ->> 'kod' as kod from jsonb_array_elements(coalesce(new.veri -> 'kalemler', '[]'::jsonb)) k) x
    join public.fiyat_toptan f on f.kod = x.kod;
  insert into public.teklif_toptan (teklif_id, sube, kalemler, maliyetler)
    values (new.id, new.sube, simdi_t || coalesce(eski_t, '{}'::jsonb), simdi_m || coalesce(eski_m, '{}'::jsonb))
    on conflict (teklif_id) do update set sube = excluded.sube, kalemler = excluded.kalemler, maliyetler = excluded.maliyetler
    where public.teklif_toptan.kalemler is distinct from excluded.kalemler
       or public.teklif_toptan.maliyetler is distinct from excluded.maliyetler
       or public.teklif_toptan.sube is distinct from excluded.sube;
  return new;
end $$;
-- 8. kısa müşteri linki ---------------------------------------------------------------------------
-- #/k/<teklif no>.<anahtar>: müşteri sayfası teklifi buradan okur (giriş gerekmez, anahtar doğruysa). Taslak ve onay bekleyen
-- teklif açılmaz. Toptan, maliyet ve kâr dönmez. Maliyet + kâr fiyatlı teklifte kampanyanın hak edişi fiyata zaten yansıdığı
-- için tutarı dönmez (0): müşteri ürünün kampanyalı olduğunu görür.
create or replace function public.musteri_paket(p_id text, p_anahtar text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'v', 1, 'id', t.id, 'd', t.olusturma, 'g', t.veri -> 'gecerlilik', 's', t.sube,
    'h', coalesce(nullif(p.ad, ''), p.kullanici, ''), 'hu', coalesce(p.unvan, ''), 'ht', coalesce(p.tel, ''), 'm', m.ad,
    'e', coalesce(t.veri -> 'ekIskonto', '0'::jsonb), 'n', coalesce(t.veri ->> 'notMusteri', ''),
    'r', coalesce((select a.deger -> 'yuvarlama' from public.ayar a where a.anahtar = 'ayarlar'), '10'::jsonb),
    'fm', coalesce(t.veri ->> 'fiyatModu', 'perakende'),
    'l', coalesce((select jsonb_agg(jsonb_build_array(x.k -> 'kod', x.k -> 'ad', x.k -> 'adet', x.k -> 'perakende',
                                                    coalesce(x.k -> 'iskonto', '0'::jsonb), x.k -> 'fiyat') order by x.i)
                     from jsonb_array_elements(coalesce(t.veri -> 'kalemler', '[]'::jsonb)) with ordinality as x(k, i)), '[]'::jsonb),
    'k', coalesce((select jsonb_agg(jsonb_build_array(coalesce(nullif(y.c ->> 'musteriAd', ''), y.c ->> 'ad'),
                                                    case when t.veri ->> 'fiyatModu' = 'maliyet' then 0 else (y.c ->> 'hakedis')::numeric end,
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
