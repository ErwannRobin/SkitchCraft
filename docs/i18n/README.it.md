<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Icona di SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**Il modo veloce, gratuito e open source per spiegare qualsiasi cosa con un'immagine.**<br>
Cattura lo schermo, aggiungi una freccia, sfoca ciò che è privato, annota un PDF e vai avanti, su macOS, Windows e Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · **Italiano** · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/it/hero.png" alt="SkitchCraft che annota lo screenshot di una dashboard: una freccia, un fumetto, un'evidenziazione, un timbro e indirizzi e-mail pixelati" width="100%">

</div>

---

## Perché SkitchCraft?

Il più delle volte non serve un editor di foto. Serve **mostrare qualcosa a qualcuno**: un bug in una pagina, il pulsante giusto su cui cliccare, la clausola da cambiare in un contratto, la foto che hai scelto. SkitchCraft è fatto proprio per questo momento.

- ⚡ **Istantaneo.** Si apre in un lampo e resta veloce anche con immagini da 200 megapixel, grazie a un motore in Rust e a un renderer a tasselli su GPU.
- 🎯 **Intuitivo.** Una sola barra di strumenti, frecce grandi e simpatiche, nessun pannello dei livelli da imparare. Se hai usato Skitch, lo sai già usare.
- 🔒 **Privato.** Tutto avviene sul tuo computer. Nessun account, nessun upload, nessun abbonamento. Le aree oscurate vengono impresse nei pixel e verificate all'esportazione.
- 📄 **Più che screenshot.** Annota PDF, correggi un refuso nel testo stesso di un PDF, sfoglia un'intera cartella, confronta due immagini, fai una modifica al volo.
- 🌍 **Ovunque.** App dall'aspetto nativo per macOS, Windows e Linux, in 22 lingue.
- 💸 **Gratuito e open source.** Per sempre.

## Una rapida panoramica

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Annotazione di un paesaggio nel tema scuro, con il pannello di adesivi e timbri aperto"><br>
<b>Annota qualsiasi cosa.</b> Frecce (dritte o curve), testo, rettangoli, ellissi, penna ed evidenziatore, passaggi numerati, timbri e adesivi emoji, ognuno con un contorno a contrasto per essere leggibile su qualsiasi sfondo. Temi chiaro e scuro.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Un PDF di due pagine aperto con i risultati della ricerca evidenziati e una striscia di pagine"><br>
<b>PDF per davvero.</b> Apri, annota e salva PDF con tutti gli strumenti. Seleziona e copia il testo vero, cercalo, segui i suoi link e perfino modifica una riga di testo sul posto: viene salvata come testo vero, con il font della pagina stessa.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Una cartella di immagini e un PDF nella vista a griglia"><br>
<b>Un vero visualizzatore di immagini.</b> Apri una cartella, non una «libreria». Scorri le immagini con la sequenza miniature, passa a una griglia (⌘J), ordina per nome, data, dimensione o dimensioni in pixel, leggi i metadati EXIF e GPS, confronta due immagini affiancate.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="La tavolozza comandi sopra un'immagine annotata"><br>
<b>Prima di tutto la tastiera.</b> Ogni azione è a un ⌘K di distanza nella tavolozza comandi, ogni strumento ha una scorciatoia di una sola lettera e i pulsanti possono mostrare le loro scorciatoie mentre le impari.
</td>
</tr>
</table>

## Funzionalità

### 📸 Cattura
- **Area, finestra o schermo intero**, con scorciatoie globali (⇧⌘2 area, ⇧⌘1 schermo) che funzionano anche quando SkitchCraft è in background.
- **Incolla** qualsiasi immagine dagli appunti (⌘V) oppure **trascina** un file sulla finestra.
- Linux: usa lo strumento di screenshot del tuo desktop (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Annota
- **Frecce**, dritte o curve, con punte affusolate in stile Skitch.
- **Testo** con un alone automatico, così resta leggibile anche su immagini piene di dettagli.
- **Forme**: rettangoli (arrotondati o no) ed ellissi, con solo contorno o riempiti.
- **Penna ed evidenziatore**, **passaggi numerati** (1, 2, 3…) per i tutorial.
- **Riflettore**: scurisce tutto tranne una o più aree (rettangolo o ellisse), con intensità regolabile.
- **Lente d'ingrandimento** (modalità avanzata): un rettangolo o un'ellisse che mostra ingrandito ciò che ha dietro (da 1,5× a 6×).
- **Misura** (modalità avanzata): misura una distanza in pixel trascinando, oppure la larghezza e l'altezza di un elemento con un clic (i bordi vengono trovati automaticamente); anche in pixel logici per le catture Retina. Una misura può essere impressa sull'immagine come freccia di quota.
- **Timbri**: Approvato, Rifiutato, Attenzione, Info, Nota, Adoro, Riservato, In attesa, con etichette modificabili.
- **Adesivi emoji** da un pannello con ricerca.
- Sposta, ridimensiona, ruota, ricolora, duplica e riordina qualsiasi oggetto; lo stile segue la tua selezione.
- **Annulla illimitato**, più una linea del tempo della **cronologia azioni**: torna a qualsiasi passaggio o crea una versione alternativa di uno stato passato in una nuova finestra.

### 🕶️ Oscurare in sicurezza
- **Pixel**, **blocco pieno** o **cancella**, in rettangoli o ellissi, con anteprima dal vivo.
- Le aree oscurate vengono **impresse nei pixel esportati e verificate**, mai lasciate come livello rimovibile. Salvare un documento modificabile che contiene ancora i pixel nascosti mostra un avviso sulla privacy.

### 📄 PDF
- Apri PDF di più pagine, annota qualsiasi pagina con tutti gli strumenti, salva di nuovo in PDF.
- **Seleziona, copia e cerca** il testo vero della pagina (⌘F, ⌘G / ⇧⌘G).
- **Modifica il testo sul posto**: doppio clic su una riga, scrivi, e viene salvata come testo vero, con il font della pagina stessa quando contiene quelle lettere.
- Link cliccabili, navigazione tra le pagine (⌥↑ / ⌥↓), documenti protetti da password.

### 🖼️ Visualizzare e sfogliare
- Apre **immagini enormi all'istante**: una piramide a tasselli renderizzata su GPU con gestione del colore (profili ICC incorporati convertiti in sRGB).
- **Sequenza miniature della cartella** e **vista a griglia** con cache delle miniature; i PDF compaiono nella striscia con le loro pagine.
- **GIF, APNG e WebP animati** vengono riprodotti e si possono annotare con tutti gli strumenti; i **video** (MP4, MOV, WebM) vengono riprodotti e si possono ruotare o riflettere.
- **Ispettore** con metadati di fotocamera, obiettivo, esposizione, data e GPS.
- **Confronta** due immagini affiancate con zoom e scorrimento sincronizzati.
- **Copia il testo da qualsiasi immagine** (su macOS, tramite riconoscimento del testo sul dispositivo).

### 🪄 Modifiche rapide
- **Ritaglia** con proporzioni, **raddrizza** e correggi la **prospettiva**.
- **Ruota** di 90° o di un angolo qualsiasi, **rifletti**, **ridimensiona**.
- **Regola i colori**: luminosità, contrasto, saturazione, esposizione, temperatura.
- Comandi intelligenti sul dispositivo: **rimuovi sfondo** (macOS), **ingrandisci 2× / 4×**, **estendi tela**, **raddrizza un documento**, **correggi occhi rossi**. Nessun cloud di mezzo.

### 💾 File e condivisione
- Esporta in **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** e **PDF**, oltre a **GIF / APNG / WebP** animati.
- **Documenti modificabili `.skitchcraft`**: riaprili più tardi e ogni freccia è ancora una freccia. Sotto il cofano sono file OpenRaster, quindi altre app possono comunque mostrarli.
- **Copia** l'immagine appiattita (⌘C), **trascinala** direttamente fuori dalla finestra in una chat o in un'e-mail, oppure usa il menu **Condividi** del sistema.
- Il **ripristino dopo un arresto anomalo** ti restituisce il lavoro non salvato al successivo avvio; le modifiche esterne a un file aperto vengono rilevate.

### 🧭 Comodità
- 22 lingue dell'interfaccia, che seguono il sistema o si scelgono in Impostazioni.
- Temi chiaro e scuro, più finestre, vero schermo intero, un centro notifiche con impostazioni per tipo.
- Pensato con l'accessibilità in mente: navigazione da tastiera ovunque, controlli con etichetta.

## Il confronto

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratuito | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Open source | ✅ | — | — | — | ✅ | ✅ |
| Manutenzione attiva | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Cattura dello schermo | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Frecce, testo, forme, evidenziatore | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pixel / sfocatura di informazioni sensibili | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Annotare PDF | ✅ | ✅ | — | — | — | — |
| Modificare il testo di un PDF | ✅ | — | — | — | — | — |
| Copiare il testo da un'immagine (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Visualizzatore di cartelle con sequenza miniature e griglia | ✅ | — | — | — | — | — |
| Aprire e annotare GIF animate | ✅ | — | — | — | — | — |
| Ritaglio, rotazione, ridimensionamento, regolazioni colore | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Cattura a scorrimento | — | — | ✅ | ✅ | — | ✅ |
| Registrazione dello schermo | — | — | ✅ | — | — | ✅ |

✅ sì · ◐ in parte · — no

¹ Skitch per Windows è stato dismesso. ² Gratuito, con licenza a pagamento opzionale. ³ Per ora solo su macOS.

*Basato sulla documentazione pubblica di ciascun prodotto a novembre 2026. Hai notato un errore? Apri una issue, per favore.*

**Non ancora in elenco:** cattura a scorrimento, registrazione dello schermo e link nel cloud sono nella roadmap. SkitchCraft si concentra prima di tutto sul fare benissimo, e offline, i lavori di tutti i giorni con le immagini.

## Scarica SkitchCraft

SkitchCraft è in beta. I tester ottengono gli installer su [skitchcraft.com](https://skitchcraft.com):

| Sistema | Installer |
|---|---|
| macOS (Apple silicon e Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (qualsiasi distribuzione), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) o Flatpak |

L'app si aggiorna da sola, tranne il Flatpak: installa il nuovo file `.flatpak` sopra il vecchio (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Puoi anche compilarla dai sorgenti in pochi minuti (vedi [Sviluppo](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Scorciatoie da tastiera

| Azione | macOS | Windows / Linux |
|---|---|---|
| Tavolozza comandi | ⌘K | Ctrl+K |
| Catturare un'area / lo schermo | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Aprire immagine / cartella | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Incollare un'immagine | ⌘V | Ctrl+V |
| Copiare l'immagine annotata | ⌘C | Ctrl+C |
| Salva / Salva come | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Salva documento modificabile | ⌥⌘S | Ctrl+Alt+S |
| Vista a griglia / Ispettore | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Trova in un PDF | ⌘F | Ctrl+F |
| Strumenti: seleziona, freccia, testo, forma, penna, oscura, ritaglia, misura, passaggio | V A T R P B C M N | V A T R P B C M N |
| Tutte le scorciatoie | ⌘/ | Ctrl+/ |

<details>
<summary><b>Consigli e limiti da conoscere</b></summary>

- **Schermo intero** (⌃⌘F su macOS, ⌘↩ altrove, il pulsante verde, il menu Finestra): la finestra riempie tutto lo schermo senza angoli arrotondati né strisce trasparenti, e torna alla posizione precedente all'uscita. Allo stesso modo con qualsiasi percorso.
- Le **notifiche** hanno un elenco fisso di tipi (salvataggio, cattura, appunti, modifica, cambio di file, PDF, condivisione, testo, app, errore). **Impostazioni ▸ Notifiche** le elenca sempre tutte; ognuna può essere mostrata come avviso, silenziata (resta solo nel centro notifiche) o nascosta. Gli errori si possono silenziare ma mai nascondere. Il centro (⌥⌘N) raggruppa le voci per tipo, dalla più recente, con un pulsante Cancella per ogni tipo.
- Il **testo del PDF** è il testo vero della pagina: trascina per selezionare, doppio clic su una parola, triplo clic su una riga, ⌘A seleziona il testo della pagina e ⌘C lo copia con le sue interruzioni di riga (se non c'è nulla di selezionato si copia l'immagine).
- **Modificare il testo di un PDF**: con lo strumento Testo clicca su una riga, oppure premi Invio su una selezione, oppure clic destro ▸ Modifica testo. La riga viene cambiata sul posto e salvata come testo vero con il font della pagina stessa quando contiene quelle lettere, altrimenti con il font standard più vicino. Limiti: le righe ruotate e da destra a sinistra si possono copiare ma non modificare; il testo dentro form XObject o font Type 3 viene coperto anziché rimosso al salvataggio; il salvataggio di un PDF protetto da password viene rifiutato.
- **Ricerca e pagine nei PDF**: ⌘F apre la barra di ricerca su tutte le pagine (⌘G / ⇧⌘G risultato successivo / precedente, Esc la chiude; le evidenziazioni non vengono disegnate su una pagina la cui immagine è stata modificata). ⌥↑ / ⌥↓ oppure PagSu / PagGiù cambiano pagina; la barra di stato mostra «Pagina n di m» e accetta un numero di pagina. Un PDF protetto da password ne chiede la password.
- La **griglia** è ⌘J (⌘G trova il risultato successivo in un PDF).

</details>

---

<a id="development"></a>
## Sviluppo

SkitchCraft è un'app [Tauri 2](https://v2.tauri.app/): un nucleo in Rust (decodifica, gestione del colore, piramide a tasselli, rasterizzatore delle annotazioni, scrittore di PDF) e un'interfaccia in React + TypeScript con un renderer a tasselli WebGL2.

Prerequisiti: rustup (la toolchain fissata in `rust-toolchain.toml` si installa da sola), Node.js 22+, GNU make e i [prerequisiti di piattaforma di Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools su macOS; MSVC Build Tools e WebView2 su Windows, usa Git Bash per `make`; WebKitGTK 4.1 e GTK 3 su Linux, vedi sotto).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Gli screenshot del README sono generati dall'interfaccia con il backend simulato e immagini di esempio: vedi [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Su Debian o Ubuntu, installa prima le librerie di sistema:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Su Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Per creare tutti gli installer Linux, Flatpak compreso, su Linux o su un Mac (in Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` crea i pacchetti `.deb`, `.rpm` e `.AppImage`. Note:

- La **cattura dello schermo** usa lo strumento di screenshot del desktop, trovato nel `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) oppure, su X11, `maim`, `scrot` o `import` di ImageMagick. Impostazioni mostra quale viene usato. Se non ne è installato nessuno, la cattura è disattivata.
- Le **scorciatoie globali di cattura** sono affidabili solo su X11. Su Wayland potrebbero scattare solo mentre una finestra di SkitchCraft ha il focus; usa i pulsanti di cattura o una scorciatoia del desktop.
- **Finestra vuota** con alcuni driver GPU (spesso NVIDIA su Wayland): avvia con `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- I timbri emoji usano il font *Noto Color Emoji* se è installato, altrimenti la grafica inclusa.
- **Flatpak**: la cattura usa lo strumento per screenshot installato sul computer (tramite `flatpak-spawn --host`). La registrazione dello schermo e il montaggio video usano il `ffmpeg` del runtime GNOME, che può non avere alcuni codec; se non funzionano, usa l'AppImage, il `.deb` o l'`.rpm`.

### Struttura del repository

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

### Documenti

| Documento | Scopo |
|---|---|
| [docs/PRD.md](../PRD.md) | Requisiti del prodotto e architettura di riferimento |
| [docs/decisions.md](../decisions.md) | Decisioni ingegneristiche e quando rivederle |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Cosa sopravvive a un'andata e ritorno in ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Contratti dei moduli (API Rust, IPC, protocollo `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Domande sulle prestazioni, criteri di uscita, procedura di benchmark |

## Contribuire

Segnalazioni di bug, idee, traduzioni e pull request sono benvenute. Prima di aprire una pull request, esegui `make check` (formattazione, lint, controllo dei tipi e tutti i test). Le stringhe dell'interfaccia si trovano in `app/src/i18n/locales/`, un file per lingua, con il testo inglese come chiave.

## Crediti

SkitchCraft poggia sulle spalle di [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) e della grafica di [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Si ispira a Skitch, l'amatissima app di annotazione. SkitchCraft è un progetto indipendente, non affiliato né approvato da Evernote; Skitch è un marchio del suo proprietario.

## Licenza

SkitchCraft è distribuito con [licenza MIT](../../LICENSE). La grafica inclusa mantiene la propria licenza: le [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), le [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) e il [font Gabarito](../../site/public/fonts/OFL.txt) del sito (SIL Open Font License 1.1).
