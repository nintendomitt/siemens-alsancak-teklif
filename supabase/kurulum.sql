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
--  * Maliyet = toptan − montaj fiyat farkı + lojistik hizmet bedeli (dinamik listenin ÜRÜN FİYAT DETAY sayfası). Teklif fiyatı
--    maliyetten kurulur: satır fiyatı maliyet × (1 + kâr) (kâr eksi olabilir), kampanya hak edişi toplamdan düşülür. Teklif anındaki
--    maliyet teklif_toptan.maliyetler'de durur.
--  * Kısa müşteri linki (#/k/<teklif>.<anahtar>): müşteri sayfası teklifi musteri_paket ile okur; toptan, maliyet ve kâr dönmez.
--  * Net toptan (fiyat_taban) bütün onaylı kullanıcılara açıktır: teklif fiyatı ondan iskontoyla kurulur. Teklifi yalnız yönetici siler.
--  * Özel fiyat listeleri (ozel_fiyat: kampanyalı ürünler, EX stok listesi, dinamik listedeki tekli özel fiyatlar) bütün onaylı
--    kullanıcılara açıktır: bu ürünlerde teklif fiyatı listedeki fiyattan iskontoyla kurulur. Her ay toptanla birlikte yüklenir;
--    kullanıcı tabloya yazamaz, yönetici uygulamadan ozel_fiyat_kaydet / ozel_fiyat_sil ile değiştirir (kayıt fiyat_islem'de).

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

-- ürün toptanları: her ay dinamik listeden yüklenir (Saturday, SQL Editor). Tutarlar KDV dahil, kuruşlu.
-- maliyet = toptan − montaj_ff (montaj fiyat farkı, bayiye döner) + lojistik (lojistik hizmet bedeli)
create table if not exists public.fiyat_toptan (
  kod text primary key,
  toptan numeric(12,2) not null check (toptan > 0),
  montaj_ff numeric(12,2) not null default 0,
  lojistik numeric(12,2) not null default 0,
  guncelleme timestamptz not null default now()
);
-- Aralık 2026 öncesi kurulumu günceller (toptan tam sayıydı, montaj farkı ve lojistik yoktu)
alter table public.fiyat_toptan alter column toptan type numeric(12,2);
alter table public.fiyat_toptan add column if not exists montaj_ff numeric(12,2) not null default 0;
alter table public.fiyat_toptan add column if not exists lojistik numeric(12,2) not null default 0;

-- teklifin hazırlandığı andaki toptan ve maliyet: {"ÜRÜN KODU": tutar}. Teklif satırına toptan ve maliyet yazılmaz; bu tabloyu
-- yalnız veritabanı yazar (teklif kaydedilince, aşağıdaki tetikleyici), kullanıcı yazamaz.
create table if not exists public.teklif_toptan (
  teklif_id text primary key references public.teklif (id) on delete cascade,
  sube text not null,
  kalemler jsonb not null default '{}'::jsonb,
  maliyetler jsonb not null default '{}'::jsonb,
  guncelleme timestamptz not null default now()
);
alter table public.teklif_toptan add column if not exists maliyetler jsonb not null default '{}'::jsonb;
create index if not exists teklif_toptan_guncelleme on public.teklif_toptan (guncelleme);
drop trigger if exists toptan_guncelleme on public.teklif_toptan;
create trigger toptan_guncelleme before update on public.teklif_toptan for each row execute function public.guncelleme_zamani();

-- özel fiyat listeleri: dinamik listenin "KAHVE SÜPÜRGE KAMP" (kampanyalı ürünler), "EX Liste" (stoktaki özel fiyatlı ürünler) ve
-- "FİYAT TEKLİF ET" (alt bloktaki tekli mağaza ve reklam fiyatları, liste 'dinamik'; bunlar ikili kampanyalara da girer)
-- sayfaları (Şeref, Aralık 2026). Teklifte bu ürünlerin fiyatı net toptan yerine listedeki fiyattan iskontoyla kurulur. Her ay
-- toptanla birlikte baştan yüklenir (Saturday, SQL Editor); kullanıcı yazamaz, bütün onaylı kullanıcılar okur.
-- kod: teklif satırındaki kod. Kampanyalı üründe ürünün kodu (VSM120B); EX'te ürün kodu + "-EX" (HB557JEB6T-EX), aynı ürünün
-- yenisiyle karışmasın diye. aciklama: teşhir ve depo notu, yalnız çalışanlar görür (müşteri linkine gitmez).
-- liste 'set': hazır setin kendi fiyatı (Şeref, 8 Ara 2026; ör. Buzdolabı + Bulaşık 2'li set). kod ve urun_kod setin kodudur (SET-BB-I);
-- setin ürünleri teklifte bir aradayken toplamları bu fiyata iner, iskonto girilmez. Teklif satırı set koduyla yazılmadığı için teklif
-- anı kaydına (teklif_toptan) girmez. Aylık özel liste yüklemesi bu satırları silmez; set_fiyat.py ile ayrıca güncellenir.
-- liste 'sabit': Şeref'in "nakit en dip ve değiştirilemez" fiyatı (9 Ara 2026, Rota klimalar). kod ve urun_kod ürünün kodudur; ürün
-- katalogda yoksa uygulama satırdaki ad ve kategoriyle açar. İki fiyat yönteminde de iskonto girilmez, kampanyaya girmez; taksit her
-- zamanki oranlarla. Aylık özel liste yüklemesi bu satırları silmez; sabit_fiyat.py ile ayrıca güncellenir.
-- liste 'online': kahve-süpürge listesinin "Siemens online taksitli" fiyatı (Şeref, 12 Ara 2026; Bonus kartlara 8, diğer kartlara 5
-- taksit). Kampanyalı ürün gibi kurulur; müşteriye "Siemens online taksitli" yazar, ödeme tablosu bu ürünler hariç tutarı gösterir.
-- Kahve-süpürge listesiyle (kampanya_iki_fiyat.py) 'kampanya' satırlarıyla birlikte silinip yazılır.
create table if not exists public.ozel_fiyat (
  kod text primary key,
  liste text not null check (liste in ('kampanya', 'ex', 'dinamik', 'set', 'sabit', 'online')),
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

alter table public.fiyat_toptan enable row level security;
alter table public.teklif_toptan enable row level security;
alter table public.ozel_fiyat enable row level security;
-- eski kurulumda liste kuralı iki listelikti (kampanya, ex): üçüncü liste (dinamik, 4 Ara 2026), set fiyatları (8 Ara 2026), sabit
-- fiyat (9 Ara 2026) ve Siemens online taksitli fiyat (12 Ara 2026) için yenilenir
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.ozel_fiyat'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%liste%'
  loop
    execute format('alter table public.ozel_fiyat drop constraint %I', c);
  end loop;
  alter table public.ozel_fiyat add constraint ozel_fiyat_liste_check check (liste in ('kampanya', 'ex', 'dinamik', 'set', 'sabit', 'online'));
end $$;

drop policy if exists ozel_fiyat_oku on public.ozel_fiyat;
create policy ozel_fiyat_oku on public.ozel_fiyat for select to authenticated using (public.onayli_mi());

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

-- teklif kaydedilince (yeni ya da ürünleri değişince) o anki toptan ve maliyet yazılır. Önceki değerler korunur: teklifin
-- toptanı ve maliyeti sonradan fiyat listesi değişse de değişmez, yeni eklenen ürün o günün değerleriyle eklenir.
-- Özel fiyatlı üründe (kampanyalı, EX, dinamik listedeki özel fiyat) maliyet listedeki özel fiyattır; dinamik listede toptanı yoksa (EX) toptan da özel fiyattır.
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
drop trigger if exists teklif_toptan_kaydet on public.teklif;
create trigger teklif_toptan_kaydet after insert or update of veri, sube on public.teklif for each row execute function public.teklif_toptan_kaydet();

grant execute on function public.toptan_gorur() to authenticated;
grant select, insert, update, delete on public.fiyat_toptan to authenticated;
grant select on public.teklif_toptan to authenticated;
revoke insert, update, delete, truncate on public.teklif_toptan from authenticated;
revoke all on function public.teklif_toptan_kaydet() from public, anon, authenticated;
revoke all on public.fiyat_toptan, public.teklif_toptan from anon;
grant select on public.ozel_fiyat to authenticated;
revoke insert, update, delete, truncate on public.ozel_fiyat from authenticated;
revoke all on public.ozel_fiyat from anon;

-- 8. kısa müşteri linki ---------------------------------------------------------------------------
-- #/k/<teklif no>.<anahtar>: müşteri sayfası teklifi buradan okur (giriş gerekmez, anahtar doğruysa). Taslak ve onay bekleyen
-- teklif açılmaz. Toptan, maliyet ve kâr dönmez; kampanya müşteriye "Kampanya: <ad> −hak ediş" olarak görünür (iki fiyat yönteminde de
-- hak ediş toplamdan düşülür). Satırın 7. alanı özel fiyat listesidir (kampanya, ex, dinamik ya da null); stok ve teşhir notu dönmez.
-- 'tk': yöneticinin girdiği kart oranları (12. bölüm; ay, genel tek çekim, debit, kart programları); satır yoksa null, sayfa js/taksit.js'i
-- kullanır. Kimin girdiği ve önceki oranlar dönmez.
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

-- 10. yönetici fiyatları uygulamadan yönetir (v43, 17 Ara 2026) --------------------------------------------------
-- Özel, sabit, kampanyalı, Siemens online, EX ve set fiyatı yalnız ozel_fiyat_kaydet / ozel_fiyat_sil ile yazılır (yalnız
-- yönetici). Elle girilen satır işaretlenir (elle, degistiren); her değişiklik fiyat_islem'e yazılır (yalnız yönetici okur).
-- Fiyat değişince ayar 'fiyat_surum' yenilenir, açık uygulamalar fiyatları 30 saniye içinde yeniden okur.
alter table public.ozel_fiyat add column if not exists elle boolean not null default false;
alter table public.ozel_fiyat add column if not exists degistiren text not null default '';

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

-- 11. yönetici aylık fiyat listesini uygulamadan yükler ve geri alır (v44, 17 Ara 2026) ---------------------------
-- Dosya yöneticinin tarayıcısında okunur (js/liste.js), satırlar fiyat_listesi_yukle ile tek işlemde yazılır; yüklemeden önceki hal
-- fiyat_yedek'e alınır, son yükleme fiyat_listesi_geri ile geri alınır. Liste fiyatı ve ürün grubu urun_fiyat'ta: doluysa uygulama
-- katalog.js'teki perakendenin yerine bunu kullanır. Ayrıntı: guncelleme-2026-12-liste-yukleme.sql.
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

-- 12. kart oranları yönetici uygulamada girer (v45, 17 Ara 2026) --------------------------------------------------------------
-- Taksit ve tek çekim oranları koddan (js/taksit.js) veritabanına geçti: yönetici Yönetim → Kart oranları'nda elle girer, aylık dinamik
-- listenin "<AY> BANKA ORANLARI" sayfasından doldurur ya da liste yüklerken "Kart oranlarını da güncelle"yi seçer. Oranlar ayar 'taksit'
-- satırında durur; satır yoksa uygulama js/taksit.js'i kullanır. Müşteri sayfası oranları musteri_paket'ten alır ('tk', 8. bölüm).
-- deger: {ay, tekCekim, debit?, programlar: [{ad, banka, tek?, oranlar: {"n": oran}}], zaman, yukleyen, kaynak, onceki, geri?}; oranlar
-- kesirdir (%5,389 → 0.05389). onceki: bir önceki oranlar (bir adım geri, taksit_geri). Kaydedilmiş satışlar kartla çekilen tutarı tutar:
-- oran değişince eski satışlar değişmez. Kurallar uygulamadaki (js/oranlar.js) ile aynı; bozuk tablo kaydedilmez.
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
