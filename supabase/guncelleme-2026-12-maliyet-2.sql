-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 2 (canlı veritabanı)
-- Kampanya hak edişi maliyet + kâr tekliflerinde de toplamdan düşülür: kısa link kampanya tutarını döndürür.
-- Kayıtlı ayarda eski varsayılan kâr (+5) ve en düşük kâr (0) kaldıysa yeni varsayılana (−10, sınır yok) döner. Yeniden çalıştırmak güvenlidir.

begin;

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

update public.ayar set deger = (deger - 'enDusukKar') || jsonb_build_object('varsayilanKar', -10)
 where anahtar = 'ayarlar' and coalesce((deger ->> 'varsayilanKar')::numeric, 5) = 5 and coalesce((deger ->> 'enDusukKar')::numeric, 0) = 0;

commit;

select anahtar, deger ->> 'varsayilanKar' as varsayilan_kar, deger ->> 'enDusukKar' as en_dusuk_kar, deger ->> 'fiyatModu' as fiyat_modu from public.ayar order by 1;
