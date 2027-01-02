<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft simgesi">

# SkitchCraft

### Capture. Annotate. Share.

**Her şeyi bir görselle anlatmanın hızlı, ücretsiz ve açık kaynaklı yolu.**<br>
Ekranını yakala, bir ok çiz, özel bilgileri bulanıklaştır, bir PDF'e not düş ve yoluna devam et; macOS, Windows ve Linux'ta.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · **Türkçe** · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/tr/hero.png" alt="SkitchCraft bir pano ekran görüntüsüne not ekliyor: bir ok, bir konuşma balonu, bir vurgu, bir damga ve piksellenmiş e-posta adresleri" width="100%">

</div>

---

## Neden SkitchCraft?

Çoğu zaman bir fotoğraf düzenleyiciye ihtiyacın olmaz. Birine **bir şey göstermen** gerekir: bir sayfadaki hata, tıklanacak doğru düğme, sözleşmede değiştirilecek madde, seçtiğin fotoğraf. SkitchCraft tam olarak bu an için yapıldı.

- ⚡ **Anında.** Göz açıp kapayıncaya kadar açılır ve Rust motoru ile GPU karo oluşturucusu sayesinde 200 megapiksellik görsellerde bile hızlı kalır.
- 🎯 **Apaçık.** Tek bir araç şeridi, büyük ve dost canlısı oklar, öğrenilecek katman paneli yok. Skitch kullandıysan zaten biliyorsun.
- 🔒 **Gizli.** Her şey bilgisayarında olur. Hesap yok, yükleme yok, abonelik yok. Gizlenen alanlar piksellere kazınır ve dışa aktarırken doğrulanır.
- 📄 **Ekran görüntüsünden fazlası.** PDF'lere not al, bir PDF'in kendi metnindeki yazım hatasını düzelt, bütün bir klasöre göz at, iki görseli karşılaştır, hızlı bir düzenleme yap.
- 🌍 **Her yerde.** macOS, Windows ve Linux'ta yerel gibi hissettiren uygulamalar, 22 dilde.
- 💸 **Ücretsiz ve açık kaynaklı.** Sonsuza dek.

## Kısa bir tur

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Koyu temada not eklenen bir manzara, çıkartmalar ve damgalar paneli açık"><br>
<b>Her şeye not ekle.</b> Oklar (düz veya eğri), metin, dikdörtgenler, elipsler, kalem ve fosforlu kalem, adım numaraları, damgalar ve emoji çıkartmaları; hepsinde her arka planda okunabilsin diye zıt renkli bir kenar çizgisi var. Açık ve koyu temalar.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Bulunan sonuçların vurgulandığı ve sayfa şeridinin göründüğü iki sayfalık bir PDF"><br>
<b>PDF'ler, gerçekten.</b> PDF'leri tüm araçlarla aç, not ekle ve kaydet. Gerçek metni seç ve kopyala, içinde ara, bağlantılarını izle, hatta bir metin satırını yerinde düzenle: sayfanın kendi yazı tipiyle, gerçek metin olarak kaydedilir.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Izgara görünümünde görsellerle dolu bir klasör ve bir PDF"><br>
<b>Gerçek bir görsel görüntüleyici.</b> Bir "kitaplık" değil, bir klasör aç. Film şeridiyle görseller arasında gez, ızgaraya geç (⌘J), ada, tarihe, boyuta veya ölçülere göre sırala, EXIF ve GPS üstverilerini oku, iki görseli yan yana karşılaştır.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="Not eklenmiş bir görselin üzerinde komut paleti"><br>
<b>Önce klavye.</b> Her eylem, komut paletinde ⌘K kadar yakın, her aracın tek harfli bir kısayolu var ve düğmeler, sen öğrenirken kısayollarını gösterebilir.
</td>
</tr>
</table>

## Özellikler

### 📸 Yakalama
- **Bölge, pencere veya tam ekran**; SkitchCraft arka plandayken bile çalışan genel kısayollarla (⇧⌘2 bölge, ⇧⌘1 ekran).
- Panodaki herhangi bir görseli **yapıştır** (⌘V) veya pencereye bir dosya **bırak**.
- Linux: masaüstünün kendi ekran görüntüsü aracını kullanır (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Not ekleme
- Skitch tarzı sivrilen uçlarla, düz veya eğri **oklar**.
- Kalabalık görsellerde okunaklı kalması için otomatik hale eklenen **metin**.
- **Şekiller**: dikdörtgenler (yuvarlatılmış veya değil) ve elipsler, çerçeveli veya dolu.
- **Kalem ve fosforlu kalem**, öğreticiler için **adım numaraları** (1, 2, 3…).
- **Spot ışığı**: bir veya birkaç alan (dikdörtgen veya elips) dışındaki her şeyi karartır; gücü ayarlanabilir.
- **Büyüteç** (gelişmiş mod): arkasında kalanı büyütülmüş olarak gösteren bir dikdörtgen veya elips (1,5× ile 6× arası).
- **Ölç** (gelişmiş mod): sürükleyerek bir mesafeyi piksel olarak, tıklayarak da bir öğenin genişliğini ve yüksekliğini ölçer (kenarlar otomatik bulunur); Retina yakalamalarında mantıksal piksel olarak da gösterir. Ölçüm, resmin üzerine ölçü oku olarak basılabilir.
- **Damgalar**: Onaylandı, Reddedildi, Uyarı, Bilgi, Not, Sevgi, Gizli, Beklemede; etiketleri düzenlenebilir.
- Aranabilir bir panelden **emoji çıkartmaları**.
- Her nesneyi taşı, boyutlandır, döndür, yeniden renklendir, çoğalt ve sırala; stil seçimini izler.
- **Sınırsız geri alma** ve bir **eylem geçmişi** zaman çizelgesi: herhangi bir adıma geri dön veya geçmiş bir sürümü yeni bir pencereye dallandır.

### 🕶️ Güvenle gizle
- Dikdörtgenlerde veya elipslerde, canlı önizlemeyle **pikselleştir**, **düz blok** veya **sil**.
- Gizlenen alanlar **dışa aktarılan piksellere kazınır ve doğrulanır**, asla kaldırılabilir bir katman olarak bırakılmaz. Gizli pikselleri hâlâ içeren düzenlenebilir bir belgeyi kaydetmek bir gizlilik uyarısı gösterir.

### 📄 PDF'ler
- Çok sayfalı PDF'leri aç, herhangi bir sayfaya tüm araçlarla not ekle, PDF olarak geri kaydet.
- Sayfanın gerçek metnini **seç, kopyala ve ara** (⌘F, ⌘G / ⇧⌘G).
- **Metni yerinde düzenle**: bir satıra çift tıkla, yaz; harfler varsa sayfanın kendi yazı tipiyle, gerçek metin olarak kaydedilir.
- Tıklanabilir bağlantılar, sayfa gezintisi (⌥↑ / ⌥↓), parola korumalı belgeler.

### 🖼️ Görüntüleme ve gezinme
- **Dev görselleri anında** açar: renk yönetimli (gömülü ICC profilleri sRGB'ye dönüştürülür), karolara bölünmüş, GPU ile oluşturulan bir piramit.
- Küçük resim önbellekli **klasör film şeridi** ve **ızgara görünümü**; PDF'ler sayfalarıyla birlikte şeritte görünür.
- **Hareketli GIF, APNG ve WebP** dosyaları oynatılır ve tüm araçlarla not eklenebilir; **videolar** (MP4, MOV, WebM) oynatılır, döndürülebilir veya çevrilebilir.
- Kamera, lens, pozlama, tarih ve GPS üstverilerini gösteren **Denetçi**.
- İki görseli eşzamanlı yakınlaştırma ve kaydırmayla yan yana **karşılaştır**.
- **Herhangi bir görselden metin kopyala** (macOS'ta, cihaz üzerinde metin tanıma ile).

### 🪄 Hızlı düzenlemeler
- En-boy oranlarıyla **kırpma**, **düzeltme** ve **perspektif** düzeltmesi.
- 90° veya herhangi bir açıyla **döndürme**, **çevirme**, **yeniden boyutlandırma**.
- **Renkleri ayarla**: parlaklık, karşıtlık, doygunluk, pozlama, sıcaklık.
- Cihaz üzerinde çalışan akıllı komutlar: **arka planı kaldır** (macOS), **büyüt 2× / 4×**, **tuvali genişlet**, **bir belgeyi düzelt**, **kırmızı gözleri düzelt**. Bulut yok.

### 💾 Dosyalar ve paylaşım
- **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** ve **PDF** olarak, ayrıca hareketli **GIF / APNG / WebP** olarak dışa aktar.
- **Düzenlenebilir `.skitchcraft` belgeleri**: sonra yeniden aç, her ok hâlâ bir ok. Altta OpenRaster dosyalarıdır, yani diğer uygulamalar yine de gösterebilir.
- Düzleştirilmiş görseli **kopyala** (⌘C), doğrudan pencereden bir sohbete veya e-postaya **sürükle** ya da sistemin **Paylaş** menüsünü kullan.
- **Çökme kurtarma**, kaydedilmemiş işi bir sonraki açılışta geri sunar; açık bir dosyada yapılan harici değişiklikler algılanır.

### 🧭 Konfor
- Sistemini izleyen veya Ayarlar'dan seçilen 22 arayüz dili.
- Açık ve koyu temalar, birden çok pencere, gerçek tam ekran, her tür için ayrı ayarlı bir bildirim merkezi.
- Erişilebilirlik gözetilerek yapıldı: her yerde klavye gezintisi, etiketli denetimler.

## Nasıl karşılaştırılıyor

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Ücretsiz | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Açık kaynak | ✅ | — | — | — | ✅ | ✅ |
| Aktif olarak geliştiriliyor | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Ekran yakalama | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Oklar, metin, şekiller, fosforlu kalem | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Hassas bilgileri pikselleştirme / bulanıklaştırma | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| PDF'lere not ekleme | ✅ | ✅ | — | — | — | — |
| Bir PDF'in metnini düzenleme | ✅ | — | — | — | — | — |
| Bir görselden metin kopyalama (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Film şeridi ve ızgaralı klasör görüntüleyici | ✅ | — | — | — | — | — |
| Hareketli GIF'leri açma ve not ekleme | ✅ | — | — | — | — | — |
| Kırpma, döndürme, yeniden boyutlandırma, renk ayarları | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Kaydırmalı yakalama | — | — | ✅ | ✅ | — | ✅ |
| Ekran kaydı | — | — | ✅ | — | — | ✅ |

✅ evet · ◐ kısmen · — hayır

¹ Windows için Skitch durduruldu. ² İsteğe bağlı ücretli lisansla ücretsiz. ³ Şimdilik yalnızca macOS.

*Her ürünün Kasım 2026 itibarıyla herkese açık belgelerine dayanır. Bir hata mı fark ettin? Lütfen bir issue aç.*

**Listede henüz yok:** kaydırmalı yakalama, ekran kaydı ve bulut bağlantıları yol haritasında. SkitchCraft önce günlük görsel işlerini, çevrimdışı olarak, çok iyi yapmaya odaklanıyor.

## SkitchCraft'ı edin

SkitchCraft beta aşamasında. Test kullanıcıları yükleyicileri [skitchcraft.com](https://skitchcraft.com) adresinden alır:

| Sistem | Yükleyici |
|---|---|
| macOS (Apple silicon ve Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (her dağıtım), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) veya Flatpak |

Uygulama kendini günceller, Flatpak hariç: yeni `.flatpak` dosyasını eskisinin üzerine kurun (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Birkaç dakikada kaynak koddan da derleyebilirsiniz (bkz. [Geliştirme](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Klavye kısayolları

| Eylem | macOS | Windows / Linux |
|---|---|---|
| Komut paleti | ⌘K | Ctrl+K |
| Bir bölgeyi / ekranı yakala | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Görsel / klasör aç | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Bir görsel yapıştır | ⌘V | Ctrl+V |
| Not eklenmiş görseli kopyala | ⌘C | Ctrl+C |
| Kaydet / Farklı kaydet | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Düzenlenebilir belgeyi kaydet | ⌥⌘S | Ctrl+Alt+S |
| Izgara görünümü / Denetçi | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Bir PDF'te bul | ⌘F | Ctrl+F |
| Araçlar: seç, ok, metin, şekil, kalem, gizle, kırp, ölç, adım | V A T R P B C M N | V A T R P B C M N |
| Tüm kısayollar | ⌘/ | Ctrl+/ |

<details>
<summary><b>Bilmeye değer ipuçları ve sınırlar</b></summary>

- **Tam ekran** (macOS'ta ⌃⌘F, diğerlerinde ⌘↩, yeşil düğme, Pencere menüsü): pencere, yuvarlak köşeler veya saydam şerit olmadan tüm ekranı kaplar ve çıkıldığında önceki çerçevesine döner. Her yolda aynı.
- **Bildirimlerin** sabit bir tür listesi vardır (kaydetme, yakalama, pano, düzenleme, dosya değişikliği, PDF, paylaşma, metin, uygulama, hata). **Ayarlar ▸ Bildirimler** her zaman hepsini listeler; her biri bir bildirim balonu olarak gösterilebilir, sessize alınabilir (yalnızca bildirim merkezinde tutulur) veya gizlenebilir. Hatalar sessize alınabilir ama asla gizlenemez. Merkez (⌥⌘N) girişleri türe göre, en yeniler üstte olacak şekilde gruplar ve her tür için bir Temizle düğmesi bulunur.
- **PDF metni** sayfanın gerçek metnidir: seçmek için sürükle, bir kelimeye çift tıkla, bir satıra üç kez tıkla, ⌘A sayfanın metnini seçer, ⌘C satır sonlarıyla birlikte kopyalar (hiçbir şey seçili değilse görsel kopyalanır).
- **PDF metnini düzenleme**: Metin aracıyla bir satıra tıkla, ya da bir seçimdeyken Enter'a bas, ya da sağ tıkla ▸ Metni düzenle. Satır yerinde değiştirilir ve harfler varsa sayfanın kendi yazı tipiyle, yoksa en yakın standart yazı tipiyle gerçek metin olarak kaydedilir. Sınırlar: döndürülmüş ve sağdan sola yazılan satırlar kopyalanabilir ama düzenlenemez; form XObject'lerin veya Type 3 yazı tiplerinin içindeki metin kaydederken kaldırılmaz, üstü örtülür; parola korumalı bir PDF'i kaydetme reddedilir.
- **PDF'te bulma ve sayfalar**: ⌘F, tüm sayfalarda arama çubuğunu açar (⌘G / ⇧⌘G sonraki / önceki eşleşme, Esc kapatır; görseli düzenlenmiş bir sayfada vurgular çizilmez). ⌥↑ / ⌥↓ veya PageUp / PageDown sayfayı değiştirir; durum çubuğu "Sayfa n / m" gösterir ve bir sayfa numarası kabul eder. Parola korumalı bir PDF parolasını sorar.
- **Izgara** ⌘J'dir (⌘G bir PDF'te sonraki eşleşmeyi bulur).

</details>

---

<a id="development"></a>
## Geliştirme

SkitchCraft bir [Tauri 2](https://v2.tauri.app/) uygulamasıdır: bir Rust çekirdeği (kod çözme, renk yönetimi, karo piramidi, not rasterleştirici, PDF yazıcı) ve WebGL2 karo oluşturuculu bir React + TypeScript arayüzü.

Ön koşullar: rustup (`rust-toolchain.toml` içindeki sabitlenmiş araç zinciri kendini kurar), Node.js 22+, GNU make ve [Tauri 2 platform ön koşulları](https://v2.tauri.app/start/prerequisites/) (macOS'ta Xcode Command Line Tools; Windows'ta MSVC Build Tools ve WebView2, `make` için Git Bash kullan; Linux'ta WebKitGTK 4.1 ve GTK 3, aşağıya bak).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

README ekran görüntüleri, örnek görsellerle sahte arka uç üzerinde arayüzden üretilir: bkz. [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Debian veya Ubuntu'da önce sistem kitaplıklarını kur:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Fedora'da:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Flatpak dahil tüm Linux yükleyicilerini Linux'ta ya da bir Mac'te (Docker içinde) derlemek için:

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle`, `.deb`, `.rpm` ve `.AppImage` paketlerini oluşturur. Notlar:

- **Ekran yakalama**, `PATH` içinde bulunan masaüstünün kendi ekran görüntüsü aracını kullanır: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) veya X11'de `maim`, `scrot` ya da ImageMagick `import`. Ayarlar hangisinin kullanıldığını gösterir. Hiçbiri kurulu değilse yakalama kapatılır.
- **Genel yakalama kısayolları** yalnızca X11'de güvenilirdir. Wayland'de yalnızca bir SkitchCraft penceresi odaktayken tetiklenebilirler; bunun yerine yakalama düğmelerini veya bir masaüstü kısayolunu kullan.
- Bazı GPU sürücülerinde (çoğunlukla Wayland'de NVIDIA) **boş pencere**: `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft` ile başlat.
- Emoji damgaları kuruluysa *Noto Color Emoji* yazı tipini kullanır, değilse pakete dahil çizimleri.
- **Flatpak**: yakalama, bilgisayarda kurulu ekran görüntüsü aracını kullanır (`flatpak-spawn --host` ile). Ekran kaydı ve video düzenleme, GNOME çalışma ortamının `ffmpeg` programını kullanır ve bazı kodekler eksik olabilir; çalışmazlarsa AppImage, `.deb` veya `.rpm` kullanın.

### Depo yapısı

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, color, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
```

### Belgeler

| Belge | Amaç |
|---|---|
| [docs/PRD.md](../PRD.md) | Ürün gereksinimleri ve hedef mimari |
| [docs/decisions.md](../decisions.md) | Mühendislik kararları ve ne zaman yeniden değerlendirileceği |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Bir ORA gidiş-dönüşünden neler sağ çıkar |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Modül sözleşmeleri (Rust API'leri, IPC, `sc://` protokolü) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Performans soruları, çıkış ölçütleri, kıyaslama yöntemi |

## Katkıda bulunma

Hata raporları, fikirler, çeviriler ve pull request'ler memnuniyetle karşılanır. Bir pull request açmadan önce `make check` çalıştır (biçimlendirme, lint kontrolleri, tür denetimleri ve tüm testler). Arayüz metinleri `app/src/i18n/locales/` içinde, dil başına bir dosya olarak ve İngilizce metin anahtar olacak şekilde bulunur.

## Teşekkürler

SkitchCraft; [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) ve [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) çizimlerinin (MIT) omuzları üzerinde duruyor. İlhamını, çok sevilen not ekleme uygulaması Skitch'ten alır. SkitchCraft bağımsız bir projedir; Evernote ile bağlantılı değildir ve onun tarafından onaylanmamıştır; Skitch, sahibinin ticari markasıdır.

## Lisans

SkitchCraft, [MIT Lisansı](../../LICENSE) ile yayımlanır. Birlikte gelen görseller kendi lisanslarını korur: [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) ve web sitesinin [Gabarito yazı tipi](../../site/public/fonts/OFL.txt) (SIL Open Font License 1.1).
