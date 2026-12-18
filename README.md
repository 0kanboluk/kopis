<div align="center">

<img src="src-tauri/icons/128x128.png" alt="Kopis Logo" width="88" />

# Kopis

**Masaüstünün kenarında sessizce yaşayan, cam efektli (glassmorphism) verimlilik merkezi.**

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Rust](https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=black)](https://www.rust-lang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-Local_First-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows-0078D6?logo=windows&logoColor=white)](#)

</div>

---

## ✨ Neden Kopis?

Kopis, masaüstünde çalışırken akışını bozan küçük işleri (kopyalanan metin/link arama, hızlı ekran görüntüsü alma, görsel/PDF dönüştürme, medya kontrolü ve not/hatırlatıcı tutma) tek bir hafif çekmecede toplar. Arka planda System Tray üzerinde yaşar, fareyi ekranın belirlediğin kenarına getirdiğinde yumuşak bir animasyonla açılır.

- **🔒 Tamamen Yerel (Offline-First):** Hesap girişi veya bulut senkronizasyonu yoktur; tüm notlar, ayarlar ve pano geçmişi yalnızca diskindeki SQLite veritabanında tutulur.
- **🪶 Hafif Mimari:** Electron yerine Tauri v2 (Rust) kullanıldığı için arka planda düşük RAM ve boşta neredeyse sıfır CPU tüketir.
- **🪟 Çoklu Pencere (Tear-off):** Herhangi bir sekmeyi dışarı sürükleyerek bağımsız, her zaman üstte durabilen yüzen bir pencereye dönüştürebilirsin.

---

## 🚀 MVP (Faz 1) Özellikleri

| Modül | Öne Çıkan Özellikler |
| :--- | :--- |
| **Hızlı Bakış (Home)** | CPU/RAM/ağ kullanım özeti, Windows medya kontrolü (Play/Pause/Next/Prev), açılıp kapanabilir masaüstü dostu (maskot) alanı |
| **Pano & Ekran Görüntüsü** | Metin, link ve görsel geçmişi (maks. 50) + geçici ekran görüntüleri (maks. 20), tek tıkla **Kalıcı Yap (Pin)** ve otomatik temizleme (`1/3/8/12/24s` veya `Sistem kapatılınca`) |
| **Notlar & Mini Takvim** | Debounce'lu otomatik kaydeden not defteri, etiket renkleri, ay/gün takvimi ve uygulama içi bildirim bandı tetikleyen hatırlatıcılar |
| **Dosya Dönüştürücü** | Sürükle-bırak ile `PNG`, `JPEG`, `WEBP`, `ICO` (çoklu boyut) dönüşümleri ve saf Rust (`lopdf`) ile **Görsel → PDF**, PDF birleştirme/ayırma |
| **Edge Trigger & Sistem** | Üst/sağ/sol kenara yapışma, tam ekran oyun/video koruması, Light/Dark glassmorphism tema ve TR/EN dil desteği |

---

## ⌨️ Varsayılan Global Kısayollar

| Aksiyon | Kısayol | Not |
| :--- | :--- | :--- |
| Çekmeceyi Aç / Kapat | `Alt + Space` | Çakışma varsa otomatik `Ctrl + Alt + K` |
| Ekran Görüntüsü Al | `Alt + Shift + S` | Geçici panoya kaydeder |
| Pano Sekmesini Aç | `Alt + Shift + V` | Doğrudan geçmişe odaklanır |

*(Tüm kısayollar Ayarlar sekmesinden klavye düzeninden bağımsız olarak değiştirilebilir.)*

---

## 🛠️ Teknoloji Yığını

- **Masaüstü Çatısı:** Tauri v2 (Rust)
- **Arayüz:** React, TypeScript, Vite, Tailwind CSS, Lucide Icons
- **Tipografi:** `Space Grotesk` (başlık) · `Geist` (gövde) · `JetBrains Mono` (sistem verileri)
- **Veri & Sistem:** `SQLite`, `sysinfo`, `image`, `lopdf`, `windows` (WinRT GSMTC & Clipboard)
- **Çoklu Dil:** `i18next` (`tr`, `en`)

---

## 📦 Yerelde Çalıştırma

### Gereksinimler
- [Node.js](https://nodejs.org/) (v20+)
- [Rust & Cargo](https://www.rust-lang.org/tools/install)
- **Windows:** C++ derleme araçları ve **Windows 10/11 SDK**

### Kurulum
```bash
# Bağımlılıkları yükle
npm install

# Geliştirme modunda başlat
npx tauri dev