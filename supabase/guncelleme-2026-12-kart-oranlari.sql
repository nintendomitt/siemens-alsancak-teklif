-- Siemens Alsancak teklif modülü · v45 (17 Ara 2026): kart oranlarını yönetici uygulamada girer.
-- Supabase SQL Editor'da bir kez çalıştırılır (kurulum.sql'in 12. bölümü ve 8. bölümdeki musteri_paket'le aynı). Tekrar çalıştırılabilir.
--
-- Taksit ve tek çekim oranları koddan (js/taksit.js) veritabanına geçer: yönetici Yönetim → Kart oranları'nda elle girer, aylık dinamik
-- listenin "<AY> BANKA ORANLARI" sayfasından doldurur ya da liste yüklerken "Kart oranlarını da güncelle"yi seçer. Oranlar ayar 'taksit'
-- satırında durur; satır yoksa uygulama js/taksit.js'i kullanır (bu dosya satır açmaz). Müşteri sayfası oranları musteri_paket'ten alır
-- ('tk': ay, genel tek çekim, debit, kart programları; kimin girdiği ve önceki oranlar dönmez). Kaydedilmiş satışlar kartla çekilen
-- tutarı tutar: oran değişince eski satışlar değişmez.
-- deger: {ay, tekCekim, debit?, programlar: [{ad, banka, tek?, oranlar: {"n": oran}}], zaman, yukleyen, kaynak, onceki, geri?}; oranlar
-- kesirdir (%5,389 → 0.05389). onceki: bir önceki oranlar (bir adım geri, taksit_geri).

create or replace function public.taksit_kaydet(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kim text;
  v_eski jsonb;
  v_ay text;
  v_tek numeric;
  v_debit numeric;
  v_kaynak text;
  v_pr jsonb := '[]'::jsonb;
  v_x jsonb;
  v_ad text;
  v_banka text;
  v_ptek numeric;
  v_or jsonb;
  v_k text;
  v_v jsonb;
  v_adlar text[] := '{}';
  v_yeni jsonb;
begin
  if not public.yonetici_mi() then
    raise exception 'Kart oranlarını yalnız yönetici değiştirebilir' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Kart oranları okunamadı' using errcode = '22023';
  end if;
  v_ay := btrim(coalesce(case when jsonb_typeof(p -> 'ay') = 'string' then p ->> 'ay' end, ''));
  if v_ay = '' or length(v_ay) > 40 then
    raise exception 'Oranların ayını yazın (ör. Ocak 2027)' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'tekCekim') is distinct from 'number' then
    raise exception 'Genel tek çekim oranı eksik' using errcode = '22023';
  end if;
  v_tek := (p ->> 'tekCekim')::numeric;
  if v_tek < 0 or v_tek >= 0.2 then
    raise exception 'Genel tek çekim oranı %%0 ile %%20 arasında olmalı' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p -> 'debit'), 'null') <> 'null' then
    if jsonb_typeof(p -> 'debit') <> 'number' then
      raise exception 'Banka kartı (debit) oranı okunamadı' using errcode = '22023';
    end if;
    v_debit := (p ->> 'debit')::numeric;
    if v_debit < 0 or v_debit >= 0.05 then
      raise exception 'Banka kartı (debit) oranı %%0 ile %%5 arasında olmalı' using errcode = '22023';
    end if;
  end if;
  v_kaynak := left(btrim(coalesce(case when jsonb_typeof(p -> 'kaynak') = 'string' then p ->> 'kaynak' end, '')), 200);
  if v_kaynak = '' then v_kaynak := 'elle'; end if;
  if jsonb_typeof(p -> 'programlar') is distinct from 'array' then
    raise exception 'Kart programları okunamadı' using errcode = '22023';
  end if;
  if jsonb_array_length(p -> 'programlar') not between 1 and 20 then
    raise exception 'Kart programı sayısı 1 ile 20 arasında olmalı' using errcode = '22023';
  end if;
  for v_x in select value from jsonb_array_elements(p -> 'programlar') loop
    if jsonb_typeof(v_x) <> 'object' then
      raise exception 'Kart programı okunamadı' using errcode = '22023';
    end if;
    v_ad := btrim(coalesce(case when jsonb_typeof(v_x -> 'ad') = 'string' then v_x ->> 'ad' end, ''));
    v_banka := btrim(coalesce(case when jsonb_typeof(v_x -> 'banka') = 'string' then v_x ->> 'banka' end, ''));
    if v_ad = '' or length(v_ad) > 40 or length(v_banka) > 40 then
      raise exception 'Kart programının adı boş olamaz; program ve banka adı en çok 40 harf' using errcode = '22023';
    end if;
    if lower(v_ad) = any (v_adlar) then
      raise exception 'Kart programı iki kez yazılmış: %', v_ad using errcode = '22023';
    end if;
    v_adlar := v_adlar || lower(v_ad);
    v_ptek := null;
    if coalesce(jsonb_typeof(v_x -> 'tek'), 'null') <> 'null' then
      if jsonb_typeof(v_x -> 'tek') <> 'number' then
        raise exception '%: tek çekim oranı okunamadı', v_ad using errcode = '22023';
      end if;
      v_ptek := (v_x ->> 'tek')::numeric;
      if v_ptek <= 0 or v_ptek >= 0.2 then
        raise exception '%: tek çekim oranı %%0 ile %%20 arasında olmalı', v_ad using errcode = '22023';
      end if;
    end if;
    if jsonb_typeof(coalesce(v_x -> 'oranlar', '{}'::jsonb)) <> 'object' then
      raise exception '%: taksit oranları okunamadı', v_ad using errcode = '22023';
    end if;
    v_or := '{}'::jsonb;
    for v_k, v_v in select key, value from jsonb_each(coalesce(v_x -> 'oranlar', '{}'::jsonb)) loop
      if v_k !~ '^[0-9]{1,2}$' then
        raise exception '%: taksit sayısı okunamadı (%)', v_ad, v_k using errcode = '22023';
      end if;
      if v_k::int < 2 or v_k::int > 36 then
        raise exception '%: taksit sayısı 2 ile 36 arasında olmalı (%)', v_ad, v_k using errcode = '22023';
      end if;
      continue when jsonb_typeof(v_v) = 'null';
      if jsonb_typeof(v_v) <> 'number' then
        raise exception '%: % taksit oranı okunamadı', v_ad, v_k using errcode = '22023';
      end if;
      if (v_v #>> '{}')::numeric < 0 or (v_v #>> '{}')::numeric >= 0.5 then
        raise exception '%: % taksit oranı %%0 ile %%50 arasında olmalı', v_ad, v_k using errcode = '22023';
      end if;
      v_or := v_or || jsonb_build_object((v_k::int)::text, v_v);
    end loop;
    if v_ptek is null and v_or = '{}'::jsonb then
      raise exception '%: en az bir oran girin', v_ad using errcode = '22023';
    end if;
    v_pr := v_pr || jsonb_build_array(jsonb_build_object('ad', v_ad, 'banka', v_banka, 'oranlar', v_or)
                                      || case when v_ptek is null then '{}'::jsonb else jsonb_build_object('tek', v_ptek) end);
  end loop;

  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  select (a.deger - 'onceki') - 'geri' into v_eski from public.ayar a where a.anahtar = 'taksit' for update;
  v_yeni := jsonb_build_object('ay', v_ay, 'tekCekim', v_tek, 'programlar', v_pr, 'zaman', now(), 'yukleyen', coalesce(v_kim, ''),
                               'kaynak', v_kaynak, 'onceki', v_eski)
            || case when v_debit is null then '{}'::jsonb else jsonb_build_object('debit', v_debit) end;
  insert into public.ayar (anahtar, deger) values ('taksit', v_yeni)
  on conflict (anahtar) do update set deger = excluded.deger;
  return v_yeni - 'onceki';
end $$;

-- bir adım geri: önceki oranlar varsa onlar geri gelir (bir daha geri alınmaz); ilk kayıtsa satır silinir, js/taksit.js'e dönülür
create or replace function public.taksit_geri() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kim text;
  v_d jsonb;
  v_yeni jsonb;
begin
  if not public.yonetici_mi() then
    raise exception 'Kart oranlarını yalnız yönetici değiştirebilir' using errcode = '42501';
  end if;
  select a.deger into v_d from public.ayar a where a.anahtar = 'taksit' for update;
  if v_d is null then
    raise exception 'Kart oranları uygulamayla gelen haliyle; geri alınacak değişiklik yok' using errcode = '22023';
  end if;
  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  if jsonb_typeof(v_d -> 'onceki') = 'object' then
    v_yeni := (((v_d -> 'onceki') - 'onceki') - 'geri')
              || jsonb_build_object('zaman', now(), 'yukleyen', coalesce(v_kim, ''), 'kaynak', 'geri', 'onceki', null, 'geri', true);
    update public.ayar set deger = v_yeni where anahtar = 'taksit';
    return v_yeni;
  end if;
  if coalesce(v_d ->> 'geri', '') = 'true' then
    raise exception 'Önceki oranlara zaten dönüldü; yeni oranları Düzenle ya da Excel''den doldur ile girin' using errcode = '22023';
  end if;
  delete from public.ayar where anahtar = 'taksit';
  return null;
end $$;

revoke all on function public.taksit_kaydet(jsonb) from public, anon;
revoke all on function public.taksit_geri() from public, anon;
grant execute on function public.taksit_kaydet(jsonb) to authenticated;
grant execute on function public.taksit_geri() to authenticated;

-- müşteri linki: kart oranları da döner ('tk')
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
                     from jsonb_array_elements(coalesce(t.veri -> 'cekler', '[]'::jsonb)) with ordinality as z(c, i)), '[]'::jsonb),
    'tk', (select jsonb_build_object('ay', a.deger -> 'ay', 'tekCekim', a.deger -> 'tekCekim', 'debit', a.deger -> 'debit',
                                     'programlar', a.deger -> 'programlar')
             from public.ayar a where a.anahtar = 'taksit'))
  from public.teklif t
  join public.teklif_musteri m on m.teklif_id = t.id
  left join public.profil p on p.id = t.kullanici_id
  where t.id = p_id and m.link_anahtar = p_anahtar and t.durum not in ('taslak', 'onay-bekliyor')
$$;
revoke all on function public.musteri_paket(text, text) from public;
grant execute on function public.musteri_paket(text, text) to anon, authenticated;

-- denetim
select
  (select count(*) from public.ayar where anahtar = 'taksit') as taksit_satir,
  has_function_privilege('anon', 'public.taksit_kaydet(jsonb)', 'execute') as anon_kaydedebilir,
  has_function_privilege('anon', 'public.taksit_geri()', 'execute') as anon_geri_alabilir,
  has_function_privilege('authenticated', 'public.taksit_kaydet(jsonb)', 'execute') as girisli_cagirabilir,
  has_function_privilege('anon', 'public.musteri_paket(text, text)', 'execute') as anon_paket,
  (select position('''tk''' in prosrc) > 0 from pg_proc where oid = 'public.musteri_paket(text,text)'::regprocedure) as paket_oranli;
