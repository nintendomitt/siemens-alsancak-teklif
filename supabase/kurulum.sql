-- Siemens Alsancak · Teklif Sistemi — Supabase kurulumu
-- Supabase panelinde SQL Editor'a yapıştırıp bir kez çalıştırın. Yeniden çalıştırmak güvenlidir.
--
-- Kurallar
--  * Herkes kullanıcı adı + şifreyle girer. Hesabı yalnız yönetici açar (Yönetim → Kullanıcı ekle):
--    önce davet yazılır, hesap 15 dakika içinde o davetle açılır. Davetsiz kayıt veritabanında reddedilir.
--  * Teklifler: yönetici hepsini görür; şube kullanıcısı kendi şubesini, "bütün şubeleri görsün" yetkisi varsa hepsini görür.
--  * Müşterinin adı ve telefonu ayrı tabloda durur: yalnız teklifi veren şube ve yönetici okur.
--  * Çakışma kontrolü veritabanında yapılır; başka şubenin müşteri adı tarayıcıya hiç gelmez.
--  * Müşteri linki giriş istemez; "gördü" ve "onayladı" kayıtları linkteki anahtarla yazılır.
--  * Şifresini unutana yönetici yeni şifre verir.
--  * İlk kurulum: Supabase panelinden açılan hello+seref@saturdayonline.co hesabı yönetici olur (yalnız henüz yönetici yokken).
--  * Gerçek bayi toptanı yalnız burada durur (fiyat_toptan: aylık liste, teklif_toptan: teklif anındaki toptan); yalnız yönetici ve
--    "Toptan fiyatı ve kârı görsün" yetkisi olan okur. Sitenin herkese açık dosyalarına toptan konmaz.

-- 1. kullanıcı profili ve davet ------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;  -- şifre verme için (Supabase'de zaten kurulu)

create table if not exists public.profil (
  id uuid primary key references auth.users (id) on delete cascade,
  kullanici text not null unique,
  ad text not null default '',
  unvan text not null default 'Plasiyer',
  sube text not null default 'Alsancak' check (sube in ('Alsancak', 'Göztepe', 'Karşıyaka', 'Menderes')),
  rol text not null default 'satis' check (rol in ('yonetici', 'satis')),
  tel text not null default '',
  onayli boolean not null default false,
  pasif boolean not null default false,
  yetki jsonb not null default '{"tumunuGor": true, "toptanGor": true, "listeYukle": false, "maxIskonto": 10}'::jsonb,
  olusturma timestamptz not null default now(),
  guncelleme timestamptz not null default now()
);

-- yönetici kullanıcı eklerken önce davet yazar; hesap yalnız 15 dakika içindeki davetle açılabilir
create table if not exists public.davet (
  kullanici text primary key,
  ad text not null default '',
  unvan text not null default 'Plasiyer',
  sube text not null default 'Alsancak' check (sube in ('Alsancak', 'Göztepe', 'Karşıyaka', 'Menderes')),
  tel text not null default '',
  yetki jsonb not null default '{"tumunuGor": true, "toptanGor": true, "listeYukle": false, "maxIskonto": 10}'::jsonb,
  olusturma timestamptz not null default now()
);
create or replace function public.davet_zamani() returns trigger language plpgsql as $$
begin new.olusturma := now(); return new; end $$;
drop trigger if exists davet_zamani on public.davet;
create trigger davet_zamani before insert or update on public.davet for each row execute function public.davet_zamani();

-- yeni hesap: site herkese açık olsa da kimse kendi kendine hesap açamaz
create or replace function public.yeni_kullanici() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(coalesce(new.email, ''));
  k text;
  d public.davet%rowtype;
begin
  if e !~ '^hello\+[a-z0-9._-]+@saturdayonline\.co$' then
    raise exception 'Kayıt kapalı: hesapları yönetici açar.';
  end if;
  k := split_part(split_part(e, '@', 1), '+', 2);  -- hello+goztepe@… → goztepe
  -- ilk kurulum: henüz yönetici yoksa panelden açılan "seref" hesabı yönetici olur
  if k = 'seref' and not exists (select 1 from public.profil where rol = 'yonetici') then
    insert into public.profil (id, kullanici, ad, unvan, sube, rol, onayli, yetki)
    values (new.id, k, 'Şeref', 'Yönetici', 'Alsancak', 'yonetici', true,
            '{"tumunuGor": true, "toptanGor": true, "listeYukle": true, "maxIskonto": 20}'::jsonb);
    return new;
  end if;
  delete from public.davet where olusturma < now() - interval '15 minutes';
  delete from public.davet where kullanici = k returning * into d;
  if not found then
    raise exception 'Kayıt kapalı: hesapları yönetici açar.';
  end if;
  insert into public.profil (id, kullanici, ad, unvan, sube, tel, rol, onayli, yetki)
  values (new.id, k, coalesce(nullif(btrim(d.ad), ''), k), d.unvan, d.sube, d.tel, 'satis', true, d.yetki);
  return new;
end $$;
drop trigger if exists auth_yeni_kullanici on auth.users;
create trigger auth_yeni_kullanici after insert on auth.users for each row execute function public.yeni_kullanici();

-- 2. yetki yardımcıları (RLS kurallarında kullanılır) ---------------------------------------------
create or replace function public.onayli_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profil where id = auth.uid() and onayli and not pasif)
$$;
create or replace function public.yonetici_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profil where id = auth.uid() and onayli and not pasif and rol = 'yonetici')
$$;
create or replace function public.benim_subem() returns text
language sql stable security definer set search_path = public as $$
  select sube from public.profil where id = auth.uid() and onayli and not pasif
$$;
create or replace function public.tumunu_gorur() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select rol = 'yonetici' or coalesce((yetki ->> 'tumunuGor')::boolean, false)
                     from public.profil where id = auth.uid() and onayli and not pasif), false)
$$;

-- 3. teklifler, müşteri kimliği, ayarlar -----------------------------------------------------------
create sequence if not exists public.teklif_sira;

create table if not exists public.teklif (
  id text primary key,
  sube text not null check (sube in ('Alsancak', 'Göztepe', 'Karşıyaka', 'Menderes')),
  kullanici_id uuid references public.profil (id),
  durum text not null default 'taslak',
  olusturma timestamptz not null default now(),
  guncelleme timestamptz not null default now(),
  veri jsonb not null default '{}'::jsonb   -- kalemler, iskontolar, kampanyalar, geçmiş… (müşteri kimliği yok)
);
create index if not exists teklif_guncelleme on public.teklif (guncelleme);

create table if not exists public.teklif_musteri (
  teklif_id text primary key references public.teklif (id) on delete cascade,
  sube text not null,
  ad text not null default '',
  tel text not null default '',
  tel_norm text not null default '',
  ad_norm text not null default '',
  link_anahtar text not null default replace(gen_random_uuid()::text, '-', ''),
  guncelleme timestamptz not null default now()
);
create index if not exists teklif_musteri_tel on public.teklif_musteri (tel_norm);
create index if not exists teklif_musteri_guncelleme on public.teklif_musteri (guncelleme);

create table if not exists public.ayar (
  anahtar text primary key,                -- ayarlar, kampanyalar
  deger jsonb not null,
  guncelleme timestamptz not null default now()
);

create or replace function public.guncelleme_zamani() returns trigger language plpgsql as $$
begin new.guncelleme := now(); return new; end $$;
drop trigger if exists profil_guncelleme on public.profil;
create trigger profil_guncelleme before update on public.profil for each row execute function public.guncelleme_zamani();
drop trigger if exists musteri_guncelleme on public.teklif_musteri;
create trigger musteri_guncelleme before update on public.teklif_musteri for each row execute function public.guncelleme_zamani();
drop trigger if exists ayar_guncelleme on public.ayar;
create trigger ayar_guncelleme before update on public.ayar for each row execute function public.guncelleme_zamani();

-- müşterinin linkten yazdığı "gördü / onayladı" eski bir kopyayla ezilmesin; geçmiş kayıtları birleşsin
create or replace function public.teklif_birlestir() returns trigger language plpgsql as $$
declare
  sira jsonb := '{"taslak": 0, "onay-bekliyor": 1, "gonderildi": 2, "goruldu": 3, "onaylandi": 4, "reddedildi": 4}';
begin
  new.guncelleme := now();
  if old.durum in ('goruldu', 'onaylandi', 'reddedildi') and new.durum in ('gonderildi', 'goruldu')
     and coalesce((sira ->> old.durum)::int, 0) > coalesce((sira ->> new.durum)::int, 0) then
    new.durum := old.durum;
  end if;
  new.veri := jsonb_set(new.veri, '{gecmis}', (
    select coalesce(jsonb_agg(e order by e ->> 't'), '[]'::jsonb)
      from (select distinct on (e ->> 't', e ->> 'olay') e
              from (select jsonb_array_elements(coalesce(old.veri -> 'gecmis', '[]'::jsonb)) as e
                    union all
                    select jsonb_array_elements(coalesce(new.veri -> 'gecmis', '[]'::jsonb))) x
             order by e ->> 't', e ->> 'olay') y));
  return new;
end $$;
drop trigger if exists teklif_birlestir on public.teklif;
create trigger teklif_birlestir before update on public.teklif for each row execute function public.teklif_birlestir();

-- 4. satır düzeyinde güvenlik ---------------------------------------------------------------------
alter table public.profil enable row level security;
alter table public.teklif enable row level security;
alter table public.teklif_musteri enable row level security;
alter table public.ayar enable row level security;
alter table public.davet enable row level security;

drop policy if exists davet_yonetici on public.davet;
create policy davet_yonetici on public.davet for all to authenticated using (public.yonetici_mi()) with check (public.yonetici_mi());

drop policy if exists profil_oku on public.profil;
drop policy if exists profil_yaz on public.profil;
drop policy if exists profil_sil on public.profil;
create policy profil_oku on public.profil for select to authenticated using (id = auth.uid() or public.onayli_mi());
create policy profil_yaz on public.profil for update to authenticated using (public.yonetici_mi()) with check (public.yonetici_mi());
create policy profil_sil on public.profil for delete to authenticated using (public.yonetici_mi());

drop policy if exists teklif_oku on public.teklif;
drop policy if exists teklif_ekle on public.teklif;
drop policy if exists teklif_guncelle on public.teklif;
drop policy if exists teklif_sil on public.teklif;
create policy teklif_oku on public.teklif for select to authenticated
  using (public.onayli_mi() and (public.tumunu_gorur() or sube = public.benim_subem()));
create policy teklif_ekle on public.teklif for insert to authenticated
  with check (public.onayli_mi() and (public.yonetici_mi() or sube = public.benim_subem()));
create policy teklif_guncelle on public.teklif for update to authenticated
  using (public.onayli_mi() and (public.yonetici_mi() or sube = public.benim_subem()))
  with check (public.yonetici_mi() or sube = public.benim_subem());
create policy teklif_sil on public.teklif for delete to authenticated using (public.yonetici_mi());

drop policy if exists musteri_oku on public.teklif_musteri;
drop policy if exists musteri_ekle on public.teklif_musteri;
drop policy if exists musteri_guncelle on public.teklif_musteri;
drop policy if exists musteri_sil on public.teklif_musteri;
create policy musteri_oku on public.teklif_musteri for select to authenticated
  using (public.onayli_mi() and (public.yonetici_mi() or sube = public.benim_subem()));
create policy musteri_ekle on public.teklif_musteri for insert to authenticated
  with check (public.onayli_mi() and (public.yonetici_mi() or sube = public.benim_subem()));
create policy musteri_guncelle on public.teklif_musteri for update to authenticated
  using (public.onayli_mi() and (public.yonetici_mi() or sube = public.benim_subem()))
  with check (public.yonetici_mi() or sube = public.benim_subem());
create policy musteri_sil on public.teklif_musteri for delete to authenticated using (public.yonetici_mi());

drop policy if exists ayar_oku on public.ayar;
drop policy if exists ayar_yaz on public.ayar;
create policy ayar_oku on public.ayar for select to authenticated using (public.onayli_mi());
create policy ayar_yaz on public.ayar for all to authenticated using (public.yonetici_mi()) with check (public.yonetici_mi());

-- 5. sunucu işlemleri -----------------------------------------------------------------------------
-- teklif numarası: şubeler aynı anda teklif açsa da numara çakışmaz
create or replace function public.yeni_teklif_no() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.onayli_mi() then raise exception 'yetkisiz'; end if;
  return 'TK-' || lpad(nextval('public.teklif_sira')::text, 4, '0');
end $$;

-- çakışma: isim, soyisim ve telefon ayrı ayrı karşılaştırılır; telefon aynıysa ya da isim + soyisim aynıysa döner.
-- Dönen satırda müşteri adı ve telefonu YOK; yalnız teklifin kendisi ve hangi alanların eşleştiği.
create or replace function public.cakisma_kontrol(p_ad_norm text, p_tel_norm text, p_haric text default null, p_gun int default 30)
returns table (id text, sube text, kullanici_id uuid, durum text, olusturma timestamptz, veri jsonb, isim boolean, soyisim boolean, tel boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  g text[] := coalesce(string_to_array(nullif(btrim(coalesce(p_ad_norm, '')), ''), ' '), '{}');
  g_n int := coalesce(array_length(g, 1), 0);
  g_isim text[] := case when g_n >= 2 then g[1:g_n - 1] else g end;
  g_soy text := case when g_n >= 2 then g[g_n] else '' end;
  r record;
  b text[]; b_n int; b_isim text[]; b_soy text;
  e_isim boolean; e_soy boolean; e_tel boolean;
begin
  if not public.onayli_mi() then return; end if;
  for r in
    select t.id as t_id, t.sube as t_sube, t.kullanici_id as t_kul, t.durum as t_durum, t.olusturma as t_olus, t.veri as t_veri,
           m.ad_norm as m_ad, m.tel_norm as m_tel
      from public.teklif t join public.teklif_musteri m on m.teklif_id = t.id
     where t.id <> coalesce(p_haric, '') and t.durum <> 'taslak'
       and t.olusturma >= now() - make_interval(days => greatest(coalesce(p_gun, 30), 1))
  loop
    b := coalesce(string_to_array(nullif(btrim(coalesce(r.m_ad, '')), ''), ' '), '{}');
    b_n := coalesce(array_length(b, 1), 0);
    b_isim := case when b_n >= 2 then b[1:b_n - 1] else b end;
    b_soy := case when b_n >= 2 then b[b_n] else '' end;
    e_isim := coalesce(array_length(g_isim, 1), 0) > 0 and coalesce(array_length(b_isim, 1), 0) > 0
              and (g_isim[1] = b_isim[1] or exists (select 1 from unnest(g_isim) as x(ad) where length(x.ad) >= 3 and x.ad = any (b_isim)));
    e_soy := g_soy <> '' and g_soy = b_soy;
    e_tel := length(coalesce(p_tel_norm, '')) = 10 and p_tel_norm = r.m_tel;
    if e_tel or (e_isim and e_soy) then
      id := r.t_id; sube := r.t_sube; kullanici_id := r.t_kul; durum := r.t_durum; olusturma := r.t_olus; veri := r.t_veri;
      isim := e_isim; soyisim := e_soy; tel := e_tel;
      return next;
    end if;
  end loop;
end $$;

-- müşteri linki: giriş gerekmez, linkteki anahtar doğruysa "gördü" / "onayladı" yazılır; p_olay = 'durum' yalnız okur
create or replace function public.musteri_olay(p_id text, p_anahtar text, p_olay text)
returns text language plpgsql security definer set search_path = public as $$
declare
  d text;
  bitis timestamptz;
  zaman text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select t.durum, (t.veri ->> 'gecerlilik')::timestamptz into d, bitis
    from public.teklif t join public.teklif_musteri m on m.teklif_id = t.id
   where t.id = p_id and m.link_anahtar = p_anahtar;
  if d is null then return null; end if;
  if p_olay = 'gordu' and d = 'gonderildi' then
    update public.teklif
       set durum = 'goruldu',
           veri = jsonb_set(veri, '{gecmis}', coalesce(veri -> 'gecmis', '[]'::jsonb)
                  || jsonb_build_array(jsonb_build_object('t', zaman, 'olay', 'Müşteri linki açtı', 'kim', 'Müşteri')))
     where id = p_id;
    d := 'goruldu';
  elsif p_olay = 'onay' and d in ('gonderildi', 'goruldu') and (bitis is null or bitis >= now()) then
    update public.teklif
       set durum = 'onaylandi',
           veri = jsonb_set(veri, '{gecmis}', coalesce(veri -> 'gecmis', '[]'::jsonb)
                  || jsonb_build_array(jsonb_build_object('t', zaman, 'olay', 'Müşteri teklifi onayladı', 'kim', 'Müşteri')))
     where id = p_id;
    d := 'onaylandi';
  end if;
  return d;
end $$;

-- yönetici, şifresini unutan kullanıcıya yeni şifre verir (kendi şifresini "Şifremi değiştir"den değiştirir)
create or replace function public.sifre_ver(p_id uuid, p_sifre text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.yonetici_mi() then raise exception 'yetkisiz'; end if;
  if length(coalesce(p_sifre, '')) < 6 then raise exception 'Şifre en az 6 karakter olmalı.'; end if;
  if not exists (select 1 from public.profil where id = p_id and rol <> 'yonetici') then raise exception 'Kullanıcı bulunamadı.'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_sifre, extensions.gen_salt('bf', 10)), updated_at = now()
   where id = p_id;
end $$;

-- 6. erişim izinleri ------------------------------------------------------------------------------
-- İzinler tek tek verilir: Supabase'te "Grant API access to new tables automatically" kapalı olsa da çalışır.
grant usage on schema public to anon, authenticated;
grant execute on function public.onayli_mi(), public.yonetici_mi(), public.benim_subem(), public.tumunu_gorur() to authenticated;
revoke all on function public.yeni_teklif_no() from public, anon;
revoke all on function public.cakisma_kontrol(text, text, text, int) from public, anon;
revoke all on function public.sifre_ver(uuid, text) from public, anon;
grant execute on function public.yeni_teklif_no() to authenticated;
grant execute on function public.cakisma_kontrol(text, text, text, int) to authenticated;
grant execute on function public.sifre_ver(uuid, text) to authenticated;
grant execute on function public.musteri_olay(text, text, text) to anon, authenticated;
grant select, insert, update, delete on public.profil, public.teklif, public.teklif_musteri, public.ayar, public.davet to authenticated;
revoke all on public.profil, public.teklif, public.teklif_musteri, public.ayar, public.davet from anon;

-- 7. toptan: gerçek bayi toptanı yalnız yetkiliye -------------------------------------------------
create or replace function public.toptan_gorur() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select rol = 'yonetici' or coalesce((yetki ->> 'toptanGor')::boolean, false)
                     from public.profil where id = auth.uid() and onayli and not pasif), false)
$$;

-- ürün toptanları: her ay dinamik listeden yüklenir (Saturday, SQL Editor)
create table if not exists public.fiyat_toptan (
  kod text primary key,
  toptan integer not null check (toptan > 0),
  guncelleme timestamptz not null default now()
);

-- teklifin hazırlandığı andaki toptan: {"ÜRÜN KODU": toptan}. Teklif satırına toptan yazılmaz; bu tabloyu yalnız
-- veritabanı yazar (teklif kaydedilince, aşağıdaki tetikleyici), kullanıcı yazamaz.
create table if not exists public.teklif_toptan (
  teklif_id text primary key references public.teklif (id) on delete cascade,
  sube text not null,
  kalemler jsonb not null default '{}'::jsonb,
  guncelleme timestamptz not null default now()
);
create index if not exists teklif_toptan_guncelleme on public.teklif_toptan (guncelleme);
drop trigger if exists toptan_guncelleme on public.teklif_toptan;
create trigger toptan_guncelleme before update on public.teklif_toptan for each row execute function public.guncelleme_zamani();

alter table public.fiyat_toptan enable row level security;
alter table public.teklif_toptan enable row level security;

drop policy if exists fiyat_toptan_oku on public.fiyat_toptan;
drop policy if exists fiyat_toptan_yaz on public.fiyat_toptan;
create policy fiyat_toptan_oku on public.fiyat_toptan for select to authenticated using (public.toptan_gorur());
create policy fiyat_toptan_yaz on public.fiyat_toptan for all to authenticated using (public.yonetici_mi()) with check (public.yonetici_mi());

drop policy if exists teklif_toptan_oku on public.teklif_toptan;
drop policy if exists teklif_toptan_ekle on public.teklif_toptan;
drop policy if exists teklif_toptan_guncelle on public.teklif_toptan;
drop policy if exists teklif_toptan_sil on public.teklif_toptan;
create policy teklif_toptan_oku on public.teklif_toptan for select to authenticated
  using (public.toptan_gorur() and (public.tumunu_gorur() or sube = public.benim_subem()));

-- teklif kaydedilince (yeni ya da ürünleri değişince) o anki toptan yazılır. Önceki değerler korunur: teklifin
-- toptanı sonradan fiyat listesi değişse de değişmez, yeni eklenen ürün o günün toptanıyla eklenir.
create or replace function public.teklif_toptan_kaydet() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eski jsonb;
  simdiki jsonb;
begin
  select kalemler into eski from public.teklif_toptan where teklif_id = new.id;
  select coalesce(jsonb_object_agg(f.kod, f.toptan), '{}'::jsonb) into simdiki
    from (select distinct k ->> 'kod' as kod from jsonb_array_elements(coalesce(new.veri -> 'kalemler', '[]'::jsonb)) k) x
    join public.fiyat_toptan f on f.kod = x.kod;
  insert into public.teklif_toptan (teklif_id, sube, kalemler)
    values (new.id, new.sube, simdiki || coalesce(eski, '{}'::jsonb))
    on conflict (teklif_id) do update set sube = excluded.sube, kalemler = excluded.kalemler
    where public.teklif_toptan.kalemler is distinct from excluded.kalemler or public.teklif_toptan.sube is distinct from excluded.sube;
  return new;
end $$;
drop trigger if exists teklif_toptan_kaydet on public.teklif;
create trigger teklif_toptan_kaydet after insert or update of veri, sube on public.teklif for each row execute function public.teklif_toptan_kaydet();

grant execute on function public.toptan_gorur() to authenticated;
grant select, insert, update, delete on public.fiyat_toptan to authenticated;
grant select on public.teklif_toptan to authenticated;
revoke insert, update, delete, truncate on public.teklif_toptan from authenticated;
revoke all on function public.teklif_toptan_kaydet() from public, anon, authenticated;
revoke all on public.fiyat_toptan, public.teklif_toptan from anon;
