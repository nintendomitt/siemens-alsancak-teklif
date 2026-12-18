# Siemens Alsancak · Teklif Sistemi (taslak demo)

Dört şube için ortak teklif modülünün taslak demosu. Hazırlayan: Saturday Online, Kasım 2026.

- Teklif hazırlama: kodla ürün arama, %5 varsayılan iskonto, satır iskontosu, en alta ek iskonto
- Aynı müşteriye başka şubeden verilen teklifin uyarısı (çakışma kontrolü)
- Müşteriye link olarak giden teklif sayfası
- Şube bazında giriş ve yetkiler, iskonto sınırı, yönetici onayı
- Yönetici aylık dinamik listeyi ve kahve-süpürge kampanya dosyasını (Excel) uygulamadan yükler; yüklemeden önce değişiklikleri görür, son yüklemeyi geri alabilir
- Yönetici kart taksit oranlarını uygulamadan girer: elle ya da aylık listenin banka oranları sayfasından; müşterinin ödeme tablosu bu oranlarla hesaplanır, bir önceki oranlara dönülebilir
- Kampanyada ürünlerin farklı türden olması istenebilir: 2'li beyaz eşya kampanyası iki buzdolabına, iki çamaşır makinesine ya da iki kurutma makinesine uygulanmaz (ankastre olması türü değiştirmez)

Demo verileri tarayıcıda saklanır; toptan fiyatlar örnektir. Ürün görselleri ve özellikleri Siemens Türkiye sitesinden alınmıştır.

Yerelde çalıştırmak için klasörde `python3 -m http.server` çalıştırıp `http://localhost:8000` adresini açın.
