-- Siemens Alsancak teklif modülü · v44 (17 Ara 2026): yönetici aylık fiyat listesini uygulamadan yükler ve geri alır.
-- Supabase SQL Editor'da bir kez çalıştırılır (kurulum.sql'in 11. bölümüyle aynı). Tekrar çalıştırılabilir.
--
-- Şeref'in aylık dinamik listesi ya da ayrı gelen kahve-süpürge kampanya dosyası yöneticinin tarayıcısında okunur (js/liste.js);
-- dosya hiçbir yere gönderilmez. Okunan satırlar fiyat_listesi_yukle ile tek işlemde yazılır:
--   aylık liste: liste fiyatı ve ürün grubu (urun_fiyat), toptan ve maliyet kalemleri (fiyat_toptan), kampanyalı, Siemens online,
--     EX ve mağaza özel fiyatı listeleri (ozel_fiyat); tekliflerin eksik toptanı ve bu ayın tekliflerinin eksik maliyeti tamamlanır.
--   kampanya dosyası: yalnız kampanyalı ve Siemens online listeleri.
-- Sabit ve set fiyatları yüklemeye girmez, silinmez. Elle girilmiş (elle) satırlardan yöneticinin seçtikleri (koru) kalır; dosyada aynı
-- kod varsa dosyadaki geçer. Yüklemeden önceki hal fiyat_yedek'e alınır; son yükleme fiyat_listesi_geri ile geri alınır.
-- urun_fiyat doluysa uygulama katalog.js'teki perakendenin yerine bunu kullanır; listede olmayan ürün pasifleşir.

create table if not exists public.urun_fiyat (
  kod text primary key,
  perakende numeric(12,2) not null check (perakende > 0),
  kategori text not null default '',
  toptan_yok text,
  guncelleme timestamptz not null default now()
);
alter table public.urun_fiyat enable row level security;
drop policy if exists urun_fiyat_oku on public.urun_fiyat;
create policy urun_fiyat_oku on public.urun_fiyat for select to authenticated using (public.onayli_mi());
revoke all on public.urun_fiyat from anon;
grant select on public.urun_fiyat to authenticated;
revoke insert, update, delete, truncate on public.urun_fiyat from authenticated;

create table if not exists public.fiyat_yedek (
  id bigint generated always as identity primary key,
  zaman timestamptz not null default now(),
  kullanici_id uuid,
  kullanici text not null default '',
  tur text not null check (tur in ('aylik', 'kampanya')),
  dosya text not null default '',
  ay text not null default '',
  ozet jsonb not null default '{}'::jsonb,
  veri jsonb not null,
  eklenen jsonb not null default '{}'::jsonb,
  geri_alindi timestamptz,
  geri_alan text not null default ''
);
alter table public.fiyat_yedek enable row level security;
drop policy if exists fiyat_yedek_oku on public.fiyat_yedek;
create policy fiyat_yedek_oku on public.fiyat_yedek for select to authenticated using (public.yonetici_mi());
revoke all on public.fiyat_yedek from anon;
grant select on public.fiyat_yedek to authenticated;
revoke insert, update, delete, truncate on public.fiyat_yedek from authenticated;

-- p: {tur: 'aylik' | 'kampanya', ay: 'YYYY-MM', dosya, ad?, urunler?: [{kod, perakende, kategori, toptan_yok}],
--     toptan?: [{kod, toptan, montaj_ff, lojistik}], ozel: [{kod, liste, urun_kod, ad, kategori, perakende, fiyat, web, adet, aciklama}],
--     koru?: [kod], ozet?: {}}
create or replace function public.fiyat_listesi_yukle(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tur text := coalesce(p ->> 'tur', '');
  v_ay text := coalesce(p ->> 'ay', '');
  v_dosya text := left(btrim(coalesce(p ->> 'dosya', '')), 200);
  v_urun jsonb := coalesce(p -> 'urunler', '[]'::jsonb);
  v_toptan jsonb := coalesce(p -> 'toptan', '[]'::jsonb);
  v_ozel jsonb := coalesce(p -> 'ozel', '[]'::jsonb);
  v_listeler text[];
  v_koru text[];
  v_kim text;
  v_hata text;
  v_yedek bigint;
  v_eklenen jsonb := '{}'::jsonb;
  v_su integer := 0;
  v_st integer := 0;
  v_so integer := 0;
  v_sk integer := 0;
  v_tamam integer := 0;
  v_k text[];
  v_m text[];
  r record;
begin
  if not public.yonetici_mi() then
    raise exception 'Fiyat listesini yalnız yönetici yükleyebilir' using errcode = '42501';
  end if;
  if v_tur not in ('aylik', 'kampanya') then
    raise exception 'Bilinmeyen liste türü' using errcode = '22023';
  end if;
  if v_ay !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then
    raise exception 'Listenin ayı YYYY-AA biçiminde olmalı' using errcode = '22023';
  end if;
  if jsonb_typeof(v_urun) <> 'array' or jsonb_typeof(v_toptan) <> 'array' or jsonb_typeof(v_ozel) <> 'array' then
    raise exception 'Liste satırları okunamadı' using errcode = '22023';
  end if;
  v_listeler := case when v_tur = 'aylik' then array['kampanya', 'online', 'ex', 'dinamik'] else array['kampanya', 'online'] end;
  select coalesce(array_agg(distinct upper(btrim(x))), '{}') into v_koru from jsonb_array_elements_text(coalesce(p -> 'koru', '[]'::jsonb)) x;

  -- denetim: tarayıcı aynı kurallarla süzer; buraya bozuk satır gelirse hiçbir şey yazılmaz
  if v_tur = 'aylik' then
    if jsonb_array_length(v_urun) = 0 or jsonb_array_length(v_urun) > 5000 or jsonb_array_length(v_toptan) > 5000 then
      raise exception 'Listedeki ürün sayısı 1 ile 5.000 arasında olmalı' using errcode = '22023';
    end if;
    select coalesce(x.kod, '(kodsuz)') into v_hata from jsonb_to_recordset(v_urun) as x(kod text, perakende numeric)
     where x.kod is null or x.kod !~ '^[A-Z0-9][A-Z0-9._/-]{1,39}$' or x.perakende is null or x.perakende <= 0 or x.perakende >= 10000000 limit 1;
    if found then raise exception 'Ürün satırı geçersiz: %', v_hata using errcode = '22023'; end if;
    select x.kod into v_hata from jsonb_to_recordset(v_urun) as x(kod text) group by x.kod having count(*) > 1 limit 1;
    if found then raise exception '% listede iki kez var', v_hata using errcode = '22023'; end if;
    select coalesce(x.kod, '(kodsuz)') into v_hata from jsonb_to_recordset(v_toptan) as x(kod text, toptan numeric, montaj_ff numeric, lojistik numeric)
     where x.kod is null or x.kod !~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$' or x.toptan is null or x.toptan <= 0 or x.toptan >= 10000000
        or abs(coalesce(x.montaj_ff, 0)) >= 10000000 or abs(coalesce(x.lojistik, 0)) >= 10000000 limit 1;
    if found then raise exception 'Toptan satırı geçersiz: %', v_hata using errcode = '22023'; end if;
    select x.kod into v_hata from jsonb_to_recordset(v_toptan) as x(kod text) group by x.kod having count(*) > 1 limit 1;
    if found then raise exception '% toptan listesinde iki kez var', v_hata using errcode = '22023'; end if;
  elsif jsonb_array_length(v_ozel) = 0 then
    raise exception 'Dosyada kampanyalı fiyat yok' using errcode = '22023';
  end if;
  if jsonb_array_length(v_ozel) > 2000 then
    raise exception 'Özel fiyat satırı en çok 2.000 olabilir' using errcode = '22023';
  end if;
  select coalesce(x.kod, '(kodsuz)') into v_hata
    from jsonb_to_recordset(v_ozel) as x(kod text, liste text, urun_kod text, ad text, kategori text, perakende numeric, fiyat numeric,
                                         web numeric, adet integer, aciklama text)
   where x.kod is null or x.urun_kod is null or not (x.liste = any(v_listeler))
      or x.urun_kod !~ '^[A-Z0-9][A-Z0-9./-]{2,39}$'
      or x.kod <> case when x.liste = 'ex' then x.urun_kod || '-EX' else x.urun_kod end
      or x.fiyat is null or x.fiyat <= 0 or x.fiyat >= 10000000
      or (x.perakende is not null and (x.perakende <= 0 or x.perakende >= 10000000))
      or (x.web is not null and (x.web <= 0 or x.web >= 10000000))
      or (x.adet is not null and (x.adet < 0 or x.adet > 100000))
      or length(coalesce(x.ad, '')) > 120 or length(coalesce(x.kategori, '')) > 60 or length(coalesce(x.aciklama, '')) > 500
   limit 1;
  if found then raise exception 'Özel fiyat satırı geçersiz: %', v_hata using errcode = '22023'; end if;
  select x.kod into v_hata from jsonb_to_recordset(v_ozel) as x(kod text) group by x.kod having count(*) > 1 limit 1;
  if found then raise exception '% özel fiyat listesinde iki kez var', v_hata using errcode = '22023'; end if;

  -- yüklemeden önceki hal (geri almak için)
  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  insert into public.fiyat_yedek (kullanici_id, kullanici, tur, dosya, ay, ozet, veri)
  values (auth.uid(), coalesce(v_kim, ''), v_tur, v_dosya, v_ay,
          case when jsonb_typeof(p -> 'ozet') = 'object' then p -> 'ozet' else '{}'::jsonb end,
          jsonb_build_object(
            'urun_fiyat', coalesce((select jsonb_agg(to_jsonb(u) order by u.kod) from public.urun_fiyat u), '[]'::jsonb),
            'fiyat_toptan', coalesce((select jsonb_agg(to_jsonb(f) order by f.kod) from public.fiyat_toptan f), '[]'::jsonb),
            'ozel_fiyat', coalesce((select jsonb_agg(to_jsonb(o) order by o.kod) from public.ozel_fiyat o), '[]'::jsonb),
            'fiyat_listesi', (select a.deger from public.ayar a where a.anahtar = 'fiyat_listesi')))
  returning id into v_yedek;

  if v_tur = 'aylik' then
    delete from public.urun_fiyat where true;
    insert into public.urun_fiyat (kod, perakende, kategori, toptan_yok)
      select x.kod, round(x.perakende, 2), left(coalesce(x.kategori, ''), 60), nullif(left(btrim(coalesce(x.toptan_yok, '')), 60), '')
        from jsonb_to_recordset(v_urun) as x(kod text, perakende numeric, kategori text, toptan_yok text);
    get diagnostics v_su = row_count;
    delete from public.fiyat_toptan where true;
    insert into public.fiyat_toptan (kod, toptan, montaj_ff, lojistik)
      select x.kod, round(x.toptan, 2), round(coalesce(x.montaj_ff, 0), 2), round(coalesce(x.lojistik, 0), 2)
        from jsonb_to_recordset(v_toptan) as x(kod text, toptan numeric, montaj_ff numeric, lojistik numeric);
    get diagnostics v_st = row_count;
  end if;

  -- özel fiyat listeleri: hedef listeler boşalır (seçilen elle satırlar kalır); dosyadaki kod başka listede de varsa dosyadaki geçer
  delete from public.ozel_fiyat where liste = any(v_listeler) and not (elle and kod = any(v_koru));
  delete from public.ozel_fiyat o using jsonb_to_recordset(v_ozel) as x(kod text) where o.kod = x.kod and o.liste not in ('sabit', 'set');
  select o.kod into v_hata from public.ozel_fiyat o join jsonb_to_recordset(v_ozel) as x(kod text) on x.kod = o.kod limit 1;
  if found then raise exception '% ürününün sabit ya da set fiyatı var; dosyadaki satırı yazılamaz', v_hata using errcode = '23505'; end if;
  insert into public.ozel_fiyat (kod, liste, urun_kod, ad, kategori, perakende, fiyat, web, adet, aciklama, ay, elle, degistiren)
    select x.kod, x.liste, x.urun_kod, coalesce(x.ad, ''), coalesce(x.kategori, ''), round(x.perakende, 2), round(x.fiyat, 2), round(x.web, 2),
           x.adet, coalesce(x.aciklama, ''), v_ay, false, ''
      from jsonb_to_recordset(v_ozel) as x(kod text, liste text, urun_kod text, ad text, kategori text, perakende numeric, fiyat numeric,
                                           web numeric, adet integer, aciklama text);
  get diagnostics v_so = row_count;
  select count(*) into v_sk from public.ozel_fiyat where liste = any(v_listeler) and elle;

  -- aylık listede tekliflerin eksik toptanı ve bu ayın tekliflerinin eksik maliyeti yeni listeden tamamlanır (teklif anı tetikleyicisiyle
  -- aynı kural: özel fiyatlı üründe maliyet özel fiyat). Var olan değerler korunur; eklenen anahtarlar geri almak için yedeğe yazılır.
  if v_tur = 'aylik' then
    for r in
      select t.id, t.sube, tt.kalemler as ek, tt.maliyetler as em,
             coalesce((select jsonb_object_agg(x.kod, coalesce(f.toptan, o.fiyat))
                         from (select distinct k ->> 'kod' as kod from jsonb_array_elements(coalesce(t.veri -> 'kalemler', '[]'::jsonb)) k) x
                         left join public.fiyat_toptan f on f.kod = x.kod left join public.ozel_fiyat o on o.kod = x.kod
                        where f.kod is not null or o.kod is not null), '{}'::jsonb) as yk,
             case when t.olusturma >= (v_ay || '-01')::date then
               coalesce((select jsonb_object_agg(x.kod, coalesce(o.fiyat, f.toptan - f.montaj_ff + f.lojistik))
                           from (select distinct k ->> 'kod' as kod from jsonb_array_elements(coalesce(t.veri -> 'kalemler', '[]'::jsonb)) k) x
                           left join public.fiyat_toptan f on f.kod = x.kod left join public.ozel_fiyat o on o.kod = x.kod
                          where f.kod is not null or o.kod is not null), '{}'::jsonb)
             else '{}'::jsonb end as ym
        from public.teklif t
        left join public.teklif_toptan tt on tt.teklif_id = t.id
    loop
      select coalesce(array_agg(k), '{}') into v_k from jsonb_object_keys(r.yk) k where not (coalesce(r.ek, '{}'::jsonb) ? k);
      select coalesce(array_agg(k), '{}') into v_m from jsonb_object_keys(r.ym) k where not (coalesce(r.em, '{}'::jsonb) ? k);
      continue when cardinality(v_k) = 0 and cardinality(v_m) = 0;
      insert into public.teklif_toptan (teklif_id, sube, kalemler, maliyetler) values (r.id, r.sube, r.yk, r.ym)
        on conflict (teklif_id) do update set kalemler = excluded.kalemler || public.teklif_toptan.kalemler,
          maliyetler = excluded.maliyetler || public.teklif_toptan.maliyetler;
      v_eklenen := v_eklenen || jsonb_build_object(r.id, jsonb_build_object('k', to_jsonb(v_k), 'm', to_jsonb(v_m)));
      v_tamam := v_tamam + 1;
    end loop;
    update public.fiyat_yedek set eklenen = v_eklenen where id = v_yedek;
    insert into public.ayar (anahtar, deger)
    values ('fiyat_listesi', jsonb_build_object('ad', left(coalesce(nullif(btrim(p ->> 'ad'), ''), 'Dinamik liste'), 80), 'zaman', now(),
            'yukleyen', coalesce(v_kim, ''), 'dosya', v_dosya, 'ay', v_ay, 'urun', v_su))
    on conflict (anahtar) do update set deger = excluded.deger;
  end if;

  insert into public.fiyat_islem (kullanici_id, kullanici, islem, kod, liste, eski, yeni)
  values (auth.uid(), coalesce(v_kim, ''), 'liste', '', v_tur, null,
          jsonb_build_object('yedek', v_yedek, 'dosya', v_dosya, 'ay', v_ay, 'urun', v_su, 'toptan', v_st, 'ozel', v_so, 'korunan', v_sk, 'teklif', v_tamam));
  perform public.fiyat_surum_artir('liste:' || v_yedek);
  delete from public.fiyat_yedek where id not in (select y.id from public.fiyat_yedek y order by y.id desc limit 12);
  return jsonb_build_object('yedek', v_yedek, 'urun', v_su, 'toptan', v_st, 'ozel', v_so, 'korunan', v_sk, 'teklif', v_tamam);
end $$;

-- son yükleme geri alınır: liste fiyatı, toptan ve özel fiyatlar yüklemeden önceki haline döner (arada elle yapılan fiyat değişiklikleri
-- de), tekliflere eklenen toptan ve maliyetler silinir. Yalnız en son yükleme ve bir kez.
create or replace function public.fiyat_listesi_geri(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_y public.fiyat_yedek;
  v_kim text;
  r record;
begin
  if not public.yonetici_mi() then
    raise exception 'Fiyat listesini yalnız yönetici geri alabilir' using errcode = '42501';
  end if;
  select * into v_y from public.fiyat_yedek order by id desc limit 1 for update;
  if v_y.id is null or v_y.id is distinct from p_id then
    raise exception 'Yalnız son yükleme geri alınabilir' using errcode = '22023';
  end if;
  if v_y.geri_alindi is not null then
    raise exception 'Bu yükleme zaten geri alındı' using errcode = '22023';
  end if;
  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  delete from public.urun_fiyat where true;
  insert into public.urun_fiyat select * from jsonb_populate_recordset(null::public.urun_fiyat, coalesce(v_y.veri -> 'urun_fiyat', '[]'::jsonb));
  delete from public.fiyat_toptan where true;
  insert into public.fiyat_toptan select * from jsonb_populate_recordset(null::public.fiyat_toptan, coalesce(v_y.veri -> 'fiyat_toptan', '[]'::jsonb));
  delete from public.ozel_fiyat where true;
  insert into public.ozel_fiyat select * from jsonb_populate_recordset(null::public.ozel_fiyat, coalesce(v_y.veri -> 'ozel_fiyat', '[]'::jsonb));
  if v_y.tur = 'aylik' then
    insert into public.ayar (anahtar, deger)
    values ('fiyat_listesi', case when jsonb_typeof(v_y.veri -> 'fiyat_listesi') = 'object' then v_y.veri -> 'fiyat_listesi' else '{}'::jsonb end)
    on conflict (anahtar) do update set deger = excluded.deger;
  end if;
  for r in select e.key as id, e.value as v from jsonb_each(v_y.eklenen) e loop
    update public.teklif_toptan
       set kalemler = kalemler - array(select jsonb_array_elements_text(coalesce(r.v -> 'k', '[]'::jsonb))),
           maliyetler = maliyetler - array(select jsonb_array_elements_text(coalesce(r.v -> 'm', '[]'::jsonb)))
     where teklif_id = r.id;
  end loop;
  update public.fiyat_yedek set geri_alindi = now(), geri_alan = coalesce(v_kim, '') where id = v_y.id;
  insert into public.fiyat_islem (kullanici_id, kullanici, islem, kod, liste, eski, yeni)
  values (auth.uid(), coalesce(v_kim, ''), 'geri', '', v_y.tur, jsonb_build_object('yedek', v_y.id, 'dosya', v_y.dosya, 'ay', v_y.ay), null);
  perform public.fiyat_surum_artir('geri:' || v_y.id);
  return jsonb_build_object('yedek', v_y.id, 'tur', v_y.tur, 'dosya', v_y.dosya);
end $$;

revoke all on function public.fiyat_listesi_yukle(jsonb) from public, anon;
revoke all on function public.fiyat_listesi_geri(bigint) from public, anon;
grant execute on function public.fiyat_listesi_yukle(jsonb) to authenticated;
grant execute on function public.fiyat_listesi_geri(bigint) to authenticated;

-- denetim: tablolar, kurallar ve işlevler
select
  (select count(*) from public.urun_fiyat) as urun_fiyat_satir,
  (select count(*) from public.fiyat_yedek) as yedek_satir,
  (select count(*) from public.ozel_fiyat where elle) as elle_satir,
  has_table_privilege('anon', 'public.urun_fiyat', 'select') as anon_okuyabilir,
  has_table_privilege('authenticated', 'public.urun_fiyat', 'insert') as girisli_yazabilir,
  has_function_privilege('anon', 'public.fiyat_listesi_yukle(jsonb)', 'execute') as anon_yukleyebilir,
  has_function_privilege('authenticated', 'public.fiyat_listesi_yukle(jsonb)', 'execute') as girisli_cagirabilir;
