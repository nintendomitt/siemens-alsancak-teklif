// Supabase bağlantısı: proje adresi ve herkese açık (anon / publishable) anahtar.
// Bu anahtar tasarım gereği tarayıcıya açıktır; veriyi veritabanındaki satır kuralları (supabase/kurulum.sql) korur.
// Gizli "service_role" / "secret" anahtarı buraya ve depoya ASLA yazılmaz.
export const BAGLANTI = {
  url: 'https://sxxshfwazdvwxxvfvxiu.supabase.co',
  anahtar: 'sb_publishable_oPRioEOeh6DMkcjz4RX-Gg_EajaFZUA',
};

// Giriş kullanıcı adıyla yapılır; Supabase'e e-posta biçiminde gider. E-posta onayı kapalıdır, adres yalnız kimlik içindir.
export const EPOSTA = (kullanici) => `hello+${kullanici}@saturdayonline.co`;
