-- Siemens Alsancak · Teklif Sistemi — Aralık 2026 güncellemesi 10 (canlı veritabanı)
-- Yönetici fiyatları uygulamadan yönetir (v43; Şeref'e devir, Mito 17 Ara 2026: "Üçünü sırayla yap"). Fiyat listesinde bir ürünün
-- ayrıntısından özel fiyat, sabit fiyat, kampanyalı ve Siemens online fiyatı, EX stok satırı ve set fiyatı girilir, değiştirilir,
-- kaldırılır; listede olmayan ürün de eklenebilir.
--  * ozel_fiyat tablosuna kullanıcı yine doğrudan yazamaz: yalnız ozel_fiyat_kaydet ve ozel_fiyat_sil yazar, ikisi de yalnız yöneticiye
--    açıktır ve tutarı, kodu, liste türünü denetler.
--  * Elle girilen ya da değiştirilen satır işaretlenir (elle, degistiren): aylık liste yüklemesi bu satırları ayrıca gösterir.
--  * Her değişiklik fiyat_islem'e yazılır (kim, ne zaman, eski ve yeni satır); yalnız yönetici okur, kimse yazamaz ya da silemez.
--  * Fiyat değişince ayar 'fiyat_surum' yenilenir: açık uygulamalar 30 saniye içinde fiyatları yeniden okur.
-- Yeniden çalıştırmak güvenlidir.

begin;

alter table public.ozel_fiyat add column if not exists elle boolean not null default false;
alter table public.ozel_fiyat add column if not exists degistiren text not null default '';
-- Canlıda bir kerelik: 17 Ara 2026'da SQL Editor'dan elle girilen tek özel fiyat satırı da elle olarak işaretlendi
-- (ürün kodu ve tutar burada yazılmaz; özel fiyatlar yalnız veritabanında durur).

create table if not exists public.fiyat_islem (
  id bigint generated always as identity primary key,
  zaman timestamptz not null default now(),
  kullanici_id uuid,
  kullanici text not null default '',
  islem text not null check (islem in ('ekle', 'degistir', 'sil', 'liste', 'geri')),
  kod text not null default '',
  liste text not null default '',
  eski jsonb,
  yeni jsonb
);
create index if not exists fiyat_islem_kod on public.fiyat_islem (kod, zaman desc);
alter table public.fiyat_islem enable row level security;
drop policy if exists fiyat_islem_oku on public.fiyat_islem;
create policy fiyat_islem_oku on public.fiyat_islem for select to authenticated using (public.yonetici_mi());
revoke all on public.fiyat_islem from anon;
grant select on public.fiyat_islem to authenticated;
revoke insert, update, delete, truncate on public.fiyat_islem from authenticated;

-- fiyat sürümü: açık uygulamalar ayar satırlarını 30 saniyede bir okur; bu satır değişince fiyatları yeniden çeker
create or replace function public.fiyat_surum_artir(p_neden text) returns void
language sql security definer set search_path = public as $$
  insert into public.ayar (anahtar, deger) values ('fiyat_surum', jsonb_build_object('zaman', now(), 'neden', left(coalesce(p_neden, ''), 80)))
  on conflict (anahtar) do update set deger = excluded.deger;
$$;
revoke all on function public.fiyat_surum_artir(text) from public, anon, authenticated;

-- p: {kod, liste, fiyat, urun_kod?, perakende?, web?, adet?, ad?, kategori?, aciklama?}. Verilmeyen alan (anahtarı yoksa)
-- satırdaki eski değerinde kalır. EX satırının kodu ürünün kodu + "-EX"; set fiyatı yalnız "SET-" kodlu sete girer.
create or replace function public.ozel_fiyat_kaydet(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_liste text := coalesce(p ->> 'liste', '');
  v_urun text := upper(btrim(coalesce(nullif(p ->> 'urun_kod', ''), p ->> 'kod', '')));
  v_kod text;
  v_kim text;
  v_eski public.ozel_fiyat;
  v_yeni public.ozel_fiyat;
  v_fiyat numeric(12,2);
  v_per numeric(12,2);
  v_web numeric(12,2);
  v_adet integer;
begin
  if not public.yonetici_mi() then
    raise exception 'Fiyatı yalnız yönetici değiştirebilir' using errcode = '42501';
  end if;
  if v_liste not in ('dinamik', 'sabit', 'set', 'ex', 'kampanya', 'online') then
    raise exception 'Bilinmeyen fiyat türü' using errcode = '22023';
  end if;
  v_urun := regexp_replace(v_urun, '-EX$', '');
  if v_urun !~ '^[A-Z0-9][A-Z0-9./-]{2,39}$' then
    raise exception 'Ürün kodu geçersiz' using errcode = '22023';
  end if;
  if (v_liste = 'set') <> (v_urun like 'SET-%') then
    raise exception 'Set fiyatı yalnız set koduna, diğer fiyatlar yalnız ürün koduna girer' using errcode = '22023';
  end if;
  v_kod := case when v_liste = 'ex' then v_urun || '-EX' else v_urun end;
  begin
    v_fiyat := round((p ->> 'fiyat')::numeric, 2);
    v_per := round(nullif(p ->> 'perakende', '')::numeric, 2);
    v_web := round(nullif(p ->> 'web', '')::numeric, 2);
    v_adet := nullif(p ->> 'adet', '')::integer;
  exception when others then
    raise exception 'Tutar ya da adet sayı değil' using errcode = '22023';
  end;
  if v_fiyat is null or v_fiyat <= 0 or v_fiyat >= 10000000 then
    raise exception 'Fiyat 0 ile 10.000.000 TL arasında olmalı' using errcode = '22023';
  end if;
  if (v_per is not null and (v_per <= 0 or v_per >= 10000000)) or (v_web is not null and (v_web <= 0 or v_web >= 10000000)) then
    raise exception 'Perakende ve web fiyatı 0 ile 10.000.000 TL arasında olmalı' using errcode = '22023';
  end if;
  if v_adet is not null and (v_adet < 0 or v_adet > 100000) then
    raise exception 'Adet 0 ile 100.000 arasında olmalı' using errcode = '22023';
  end if;
  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  select * into v_eski from public.ozel_fiyat where kod = v_kod for update;
  insert into public.ozel_fiyat as o (kod, liste, urun_kod, ad, kategori, perakende, fiyat, web, adet, aciklama, ay, elle, degistiren, guncelleme)
  values (
    v_kod, v_liste, v_urun,
    case when p ? 'ad' then left(btrim(coalesce(p ->> 'ad', '')), 120) else coalesce(v_eski.ad, '') end,
    case when p ? 'kategori' then left(btrim(coalesce(p ->> 'kategori', '')), 60) else coalesce(v_eski.kategori, '') end,
    case when p ? 'perakende' then v_per else v_eski.perakende end,
    v_fiyat,
    case when p ? 'web' then v_web else v_eski.web end,
    case when p ? 'adet' then v_adet else v_eski.adet end,
    case when p ? 'aciklama' then left(btrim(coalesce(p ->> 'aciklama', '')), 200) else coalesce(v_eski.aciklama, '') end,
    to_char(now() at time zone 'Europe/Istanbul', 'YYYY-MM'), true, coalesce(v_kim, ''), now())
  on conflict (kod) do update set liste = excluded.liste, urun_kod = excluded.urun_kod, ad = excluded.ad, kategori = excluded.kategori,
    perakende = excluded.perakende, fiyat = excluded.fiyat, web = excluded.web, adet = excluded.adet, aciklama = excluded.aciklama,
    ay = excluded.ay, elle = true, degistiren = excluded.degistiren, guncelleme = now()
  returning * into v_yeni;
  insert into public.fiyat_islem (kullanici_id, kullanici, islem, kod, liste, eski, yeni)
  values (auth.uid(), coalesce(v_kim, ''), case when v_eski.kod is null then 'ekle' else 'degistir' end, v_kod, v_liste,
          case when v_eski.kod is null then null else to_jsonb(v_eski) end, to_jsonb(v_yeni));
  perform public.fiyat_surum_artir('ozel:' || v_kod);
  return to_jsonb(v_yeni);
end $$;

create or replace function public.ozel_fiyat_sil(p_kod text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kim text;
  v_eski public.ozel_fiyat;
begin
  if not public.yonetici_mi() then
    raise exception 'Fiyatı yalnız yönetici değiştirebilir' using errcode = '42501';
  end if;
  delete from public.ozel_fiyat where kod = upper(btrim(coalesce(p_kod, ''))) returning * into v_eski;
  if v_eski.kod is null then
    raise exception 'Bu kodda özel fiyat yok' using errcode = 'P0002';
  end if;
  select coalesce(nullif(ad, ''), kullanici) into v_kim from public.profil where id = auth.uid();
  insert into public.fiyat_islem (kullanici_id, kullanici, islem, kod, liste, eski, yeni)
  values (auth.uid(), coalesce(v_kim, ''), 'sil', v_eski.kod, v_eski.liste, to_jsonb(v_eski), null);
  perform public.fiyat_surum_artir('sil:' || v_eski.kod);
  return to_jsonb(v_eski);
end $$;

revoke all on function public.ozel_fiyat_kaydet(jsonb) from public, anon;
revoke all on function public.ozel_fiyat_sil(text) from public, anon;
grant execute on function public.ozel_fiyat_kaydet(jsonb) to authenticated;
grant execute on function public.ozel_fiyat_sil(text) to authenticated;

commit;

select (select count(*) from public.ozel_fiyat where elle) as elle_satir,
       (select count(*) from public.ozel_fiyat) as ozel_satir,
       (select count(*) from public.fiyat_islem) as islem_kaydi,
       has_function_privilege('anon', 'public.ozel_fiyat_kaydet(jsonb)', 'execute') as anon_yazabilir,
       has_function_privilege('authenticated', 'public.ozel_fiyat_kaydet(jsonb)', 'execute') as girisli_cagirabilir,
       has_table_privilege('authenticated', 'public.ozel_fiyat', 'insert') as girisli_dogrudan_yazabilir;
