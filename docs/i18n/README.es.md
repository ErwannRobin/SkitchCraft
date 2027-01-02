<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Icono de SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**La forma rápida, gratuita y de código abierto de explicar cualquier cosa con una imagen.**<br>
Captura tu pantalla, pon una flecha, difumina lo privado, marca un PDF y sigue con lo tuyo, en macOS, Windows y Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · **Español** · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/es/hero.png" alt="SkitchCraft anotando la captura de un panel de control: una flecha, una llamada, un resaltado, un sello y direcciones de correo pixeladas" width="100%">

</div>

---

## ¿Por qué SkitchCraft?

La mayoría de las veces no necesitas un editor de fotos. Necesitas **enseñarle algo a alguien**: un error en una página, el botón exacto donde hacer clic, la cláusula que hay que cambiar en un contrato, la foto que has elegido. SkitchCraft está hecho para ese momento.

- ⚡ **Instantáneo.** Se abre en un parpadeo y sigue yendo fluido con imágenes de 200 megapíxeles, gracias a un motor en Rust y a un renderizador de teselas en GPU.
- 🎯 **Intuitivo.** Una sola barra de herramientas, flechas grandes y amigables, ningún panel de capas que aprender. Si has usado Skitch, ya sabes usarlo.
- 🔒 **Privado.** Todo ocurre en tu ordenador. Sin cuenta, sin subidas, sin suscripción. Los ocultados se graban en los píxeles y se comprueban al exportar.
- 📄 **Más que capturas de pantalla.** Marca PDF, corrige una errata en el propio texto de un PDF, explora una carpeta entera, compara dos imágenes, haz una edición rápida.
- 🌍 **En todas partes.** Aplicaciones nativas para macOS, Windows y Linux, en 22 idiomas.
- 💸 **Gratis y de código abierto.** Para siempre.

## Un vistazo rápido

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Anotando un paisaje con el tema oscuro, con el panel de pegatinas y sellos abierto"><br>
<b>Anota lo que quieras.</b> Flechas (rectas o curvas), texto, rectángulos, elipses, lápiz y rotulador, pasos numerados, sellos y pegatinas de emoji, todo con un contorno contrastado para que se lea sobre cualquier fondo. Temas claro y oscuro.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Un PDF de dos páginas abierto con los resultados de búsqueda resaltados y una tira de páginas"><br>
<b>PDF de verdad.</b> Abre, anota y guarda PDF con todas las herramientas. Selecciona y copia el texto real, búscalo, sigue sus enlaces e incluso edita una línea de texto en el sitio: se guarda como texto real, con la tipografía de la propia página.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Una carpeta con imágenes y un PDF en la vista de cuadrícula"><br>
<b>Un visor de imágenes de verdad.</b> Abre una carpeta, no una «biblioteca». Pasa las imágenes con la tira de miniaturas, cambia a una cuadrícula (⌘J), ordena por nombre, fecha, tamaño o dimensiones, consulta los metadatos EXIF y GPS, compara dos imágenes lado a lado.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="La paleta de comandos sobre una imagen anotada"><br>
<b>Pensado para el teclado.</b> Cada acción está a un ⌘K en la paleta de comandos, cada herramienta tiene un atajo de una sola letra y los botones pueden mostrar sus atajos mientras los aprendes.
</td>
</tr>
</table>

## Funciones

### 📸 Captura
- **Zona, ventana o pantalla completa**, con atajos globales (⇧⌘2 zona, ⇧⌘1 pantalla) que funcionan incluso cuando SkitchCraft está en segundo plano.
- **Pega** cualquier imagen del portapapeles (⌘V) o **suelta** un archivo sobre la ventana.
- Linux: usa la herramienta de captura de tu propio escritorio (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Anotar
- **Flechas**, rectas o curvas, con puntas afiladas al estilo Skitch.
- **Texto** con un halo automático, para que se lea bien sobre imágenes cargadas.
- **Formas**: rectángulos (redondeados o no) y elipses, con contorno o rellenas.
- **Lápiz y rotulador**, **pasos numerados** (1, 2, 3…) para tutoriales.
- **Foco**: oscurece todo salvo una o varias zonas (rectángulo o elipse), con intensidad ajustable.
- **Lupa** (modo avanzado): un rectángulo o una elipse que muestra ampliado lo que tiene detrás (de 1,5× a 6×).
- **Medir** (modo avanzado): mide una distancia en píxeles al arrastrar, o el ancho y el alto de un elemento al hacer clic en él (sus bordes se detectan automáticamente); también en píxeles lógicos en las capturas Retina. Una medida se puede estampar en la imagen como flecha de cota.
- **Sellos**: Aprobado, Rechazado, Aviso, Info, Nota, Me encanta, Confidencial, En espera, con etiquetas editables.
- **Pegatinas de emoji** desde un panel con buscador.
- Mueve, redimensiona, gira, cambia el color, duplica y ordena cualquier objeto; el estilo sigue a tu selección.
- **Deshacer ilimitado**, más una línea de tiempo del **historial de acciones**: vuelve a cualquier paso o bifurca una versión anterior en una ventana nueva.

### 🕶️ Ocultar con seguridad
- **Pixelar**, **bloque sólido** o **borrar**, en rectángulos o elipses, con vista previa en directo.
- Los ocultados se **graban en los píxeles exportados y se verifican**, nunca quedan como una capa que se pueda quitar. Guardar un documento editable que aún contiene los píxeles ocultos muestra un aviso de privacidad.

### 📄 PDF
- Abre PDF de varias páginas, anota cualquier página con todas las herramientas y guarda de nuevo en PDF.
- **Selecciona, copia y busca** el texto real de la página (⌘F, ⌘G / ⇧⌘G).
- **Edita el texto en el sitio**: doble clic en una línea, escribe y se guarda como texto real, con la tipografía de la propia página si tiene esas letras.
- Enlaces en los que se puede hacer clic, navegación entre páginas (⌥↑ / ⌥↓), documentos protegidos con contraseña.

### 🖼️ Ver y explorar
- Abre **imágenes enormes al instante**: una pirámide de teselas renderizada en GPU con gestión del color (los perfiles ICC incrustados se convierten a sRGB).
- **Tira de miniaturas de la carpeta** y **vista de cuadrícula** con caché de miniaturas; los PDF aparecen en la tira con sus páginas.
- **GIF animados, APNG y WebP** se reproducen y se pueden anotar con todas las herramientas; los **vídeos** (MP4, MOV, WebM) se reproducen y se pueden girar o voltear.
- **Inspector** con metadatos de cámara, objetivo, exposición, fecha y GPS.
- **Compara** dos imágenes lado a lado con zoom y desplazamiento sincronizados.
- **Copia el texto de cualquier imagen** (en macOS, mediante reconocimiento de texto en el propio equipo).

### 🪄 Ediciones rápidas
- **Recorta** con proporciones, y corrige la **inclinación** y la **perspectiva**.
- **Gira** 90° o cualquier ángulo, **voltea**, **cambia el tamaño**.
- **Ajusta los colores**: brillo, contraste, saturación, exposición, temperatura.
- Comandos inteligentes en el propio equipo: **quitar fondo** (macOS), **ampliar 2× / 4×**, **ampliar lienzo**, **enderezar un documento**, **corregir ojos rojos**. Sin nube de por medio.

### 💾 Archivos y uso compartido
- Exporta a **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** y **PDF**, y a **GIF / APNG / WebP** animados.
- **Documentos editables `.skitchcraft`**: vuelve a abrirlos más tarde y cada flecha sigue siendo una flecha. Por debajo son archivos OpenRaster, así que otras aplicaciones aún pueden mostrarlos.
- **Copia** la imagen aplanada (⌘C), **arrástrala** directamente fuera de la ventana a un chat o un correo, o usa el menú **Compartir** del sistema.
- La **recuperación tras un fallo** te devuelve el trabajo sin guardar en el siguiente arranque; se detectan los cambios externos en un archivo abierto.

### 🧭 Comodidad
- 22 idiomas de interfaz, que siguen el del sistema o se eligen en Ajustes.
- Temas claro y oscuro, varias ventanas, pantalla completa de verdad, un centro de notificaciones con ajustes por tipo.
- Pensado con la accesibilidad en mente: navegación con teclado en todas partes, controles con etiqueta.

## Comparativa

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratis | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Código abierto | ✅ | — | — | — | ✅ | ✅ |
| Mantenimiento activo | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Captura de pantalla | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Flechas, texto, formas, rotulador | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pixelar / difuminar información sensible | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Anotar PDF | ✅ | ✅ | — | — | — | — |
| Editar el texto de un PDF | ✅ | — | — | — | — | — |
| Copiar texto de una imagen (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Visor de carpetas con tira de miniaturas y cuadrícula | ✅ | — | — | — | — | — |
| Abrir y anotar GIF animados | ✅ | — | — | — | — | — |
| Recortar, girar, redimensionar, ajustes de color | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Captura con desplazamiento | — | — | ✅ | ✅ | — | ✅ |
| Grabación de pantalla | — | — | ✅ | — | — | ✅ |

✅ sí · ◐ en parte · — no

¹ Skitch para Windows se descontinuó. ² Gratis, con licencia de pago opcional. ³ Solo en macOS por ahora.

*Basado en la documentación pública de cada producto a noviembre de 2026. ¿Has visto algún error? Abre una incidencia, por favor.*

**Todavía no está en la lista:** la captura con desplazamiento, la grabación de pantalla y los enlaces en la nube están en la hoja de ruta. SkitchCraft se centra primero en hacer muy bien, y sin conexión, las tareas cotidianas con imágenes.

## Consigue SkitchCraft

SkitchCraft está en beta. Los testers obtienen los instaladores en [skitchcraft.com](https://skitchcraft.com):

| Sistema | Instalador |
|---|---|
| macOS (Apple silicon e Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (cualquier distribución), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) o Flatpak |

La app se actualiza sola, salvo el Flatpak: instala el nuevo archivo `.flatpak` sobre el anterior (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

También puedes compilarla desde el código fuente en unos minutos (ver [Desarrollo](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Atajos de teclado

| Acción | macOS | Windows / Linux |
|---|---|---|
| Paleta de comandos | ⌘K | Ctrl+K |
| Capturar una zona / la pantalla | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Abrir imagen / carpeta | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Pegar una imagen | ⌘V | Ctrl+V |
| Copiar la imagen anotada | ⌘C | Ctrl+C |
| Guardar / Guardar como | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Guardar documento editable | ⌥⌘S | Ctrl+Alt+S |
| Vista de cuadrícula / Inspector | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Buscar en un PDF | ⌘F | Ctrl+F |
| Herramientas: seleccionar, flecha, texto, forma, lápiz, ocultar, recortar, medir, paso | V A T R P B C M N | V A T R P B C M N |
| Todos los atajos | ⌘/ | Ctrl+/ |

<details>
<summary><b>Consejos y límites que conviene conocer</b></summary>

- **Pantalla completa** (⌃⌘F en macOS, ⌘↩ en el resto, el botón verde, el menú Ventana): la ventana llena toda la pantalla sin esquinas redondeadas ni franja transparente, y recupera su marco anterior al salir. Igual por cualquier vía.
- Las **notificaciones** tienen una lista fija de tipos (guardado, captura, portapapeles, edición, cambio de archivo, PDF, compartir, texto, aplicación, error). **Ajustes ▸ Notificaciones** las muestra siempre todas; cada una puede mostrarse como aviso emergente, silenciarse (solo se guarda en el centro de notificaciones) u ocultarse. Los errores se pueden silenciar, pero nunca ocultar. El centro (⌥⌘N) agrupa las entradas por tipo, las más recientes primero, con un botón Borrar por tipo.
- El **texto del PDF** es el texto real de la página: arrastra para seleccionar, doble clic en una palabra, triple clic en una línea, ⌘A selecciona el texto de la página y ⌘C lo copia con sus saltos de línea (si no hay nada seleccionado, se copia la imagen).
- **Editar el texto de un PDF**: con la herramienta Texto haz clic en una línea, o pulsa Intro sobre una selección, o clic derecho ▸ Editar texto. La línea se cambia en el sitio y se guarda como texto real con la tipografía de la propia página si tiene esas letras; si no, con la fuente estándar más parecida. Límites: las líneas giradas y de derecha a izquierda se pueden copiar pero no editar; el texto dentro de form XObjects o de fuentes Type 3 se cubre en lugar de eliminarse al guardar; no se permite guardar un PDF protegido con contraseña.
- **Búsqueda y páginas en PDF**: ⌘F abre la barra de búsqueda sobre todas las páginas (⌘G / ⇧⌘G siguiente / anterior resultado, Esc la cierra; los resaltados no se dibujan en una página cuya imagen se ha editado). ⌥↑ / ⌥↓ o RePág / AvPág cambian de página; la barra de estado muestra «Página n de m» y acepta un número de página. Un PDF protegido con contraseña la pide.
- La **cuadrícula** es ⌘J (⌘G busca la siguiente coincidencia en un PDF).

</details>

---

<a id="development"></a>
## Desarrollo

SkitchCraft es una aplicación [Tauri 2](https://v2.tauri.app/): un núcleo en Rust (decodificación, gestión del color, pirámide de teselas, rasterizador de anotaciones, escritor de PDF) y una interfaz en React + TypeScript con un renderizador de teselas WebGL2.

Requisitos previos: rustup (la toolchain fijada en `rust-toolchain.toml` se instala sola), Node.js 22+, GNU make y los [requisitos de plataforma de Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools en macOS; MSVC Build Tools y WebView2 en Windows, usa Git Bash para `make`; WebKitGTK 4.1 y GTK 3 en Linux, ver más abajo).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Las capturas del README se generan a partir de la interfaz con el backend simulado y imágenes de ejemplo: consulta [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

En Debian o Ubuntu, instala primero las bibliotecas del sistema:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

En Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Para crear todos los instaladores de Linux, Flatpak incluido, en Linux o en un Mac (en Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` genera los paquetes `.deb`, `.rpm` y `.AppImage`. Notas:

- La **captura de pantalla** usa la herramienta de captura del propio escritorio, que se busca en el `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) o, en X11, `maim`, `scrot` o `import` de ImageMagick. Ajustes indica cuál se usa. Si no hay ninguna instalada, la captura se desactiva.
- Los **atajos globales de captura** solo son fiables en X11. En Wayland puede que solo funcionen mientras una ventana de SkitchCraft tiene el foco; usa los botones de captura o un atajo del escritorio.
- **Ventana en blanco** con algunos controladores de GPU (a menudo NVIDIA en Wayland): inicia con `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Los sellos de emoji usan la fuente *Noto Color Emoji* si está instalada y, si no, las ilustraciones incluidas.
- **Flatpak**: la captura usa la herramienta de capturas instalada en el ordenador (mediante `flatpak-spawn --host`). La grabación de pantalla y la edición de vídeo usan el `ffmpeg` del runtime de GNOME, al que pueden faltarle códecs; si fallan, usa el AppImage, el `.deb` o el `.rpm`.

### Estructura del repositorio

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

### Documentos

| Documento | Para qué sirve |
|---|---|
| [docs/PRD.md](../PRD.md) | Requisitos del producto y arquitectura objetivo |
| [docs/decisions.md](../decisions.md) | Decisiones de ingeniería y cuándo revisarlas |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Qué sobrevive a un viaje de ida y vuelta por ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Contratos de los módulos (API de Rust, IPC, protocolo `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Preguntas de rendimiento, criterios de salida, procedimiento de benchmark |

## Contribuir

Se agradecen los informes de errores, las ideas, las traducciones y las pull requests. Antes de abrir una pull request, ejecuta `make check` (formato, lints, comprobación de tipos y todos los tests). Los textos de la interfaz están en `app/src/i18n/locales/`, un archivo por idioma, con el texto en inglés como clave.

## Créditos

SkitchCraft se apoya en [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) y las ilustraciones de [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Está inspirado en Skitch, la querida aplicación de anotación. SkitchCraft es un proyecto independiente, sin afiliación ni respaldo de Evernote; Skitch es una marca registrada de su propietario.

## Licencia

SkitchCraft se publica bajo la [licencia MIT](../../LICENSE). Los gráficos incluidos conservan su propia licencia: los [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), los [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) y la [fuente Gabarito](../../site/public/fonts/OFL.txt) del sitio web (SIL Open Font License 1.1).
