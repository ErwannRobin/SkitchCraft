<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Ícone do SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**O jeito rápido, gratuito e de código aberto de explicar qualquer coisa com uma imagem.**<br>
Capture sua tela, coloque uma seta, borre o que é privado, marque um PDF e siga em frente, no macOS, no Windows e no Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · **Português** · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/pt/hero.png" alt="SkitchCraft anotando a captura de um painel: uma seta, um balão de texto, um destaque, um carimbo e endereços de e-mail pixelizados" width="100%">

</div>

---

## Por que o SkitchCraft?

Na maioria das vezes você não precisa de um editor de fotos. Você precisa **mostrar algo a alguém**: um bug em uma página, o botão certo para clicar, a cláusula a alterar em um contrato, a foto que você escolheu. O SkitchCraft foi feito para esse momento.

- ⚡ **Instantâneo.** Abre num piscar de olhos e continua rápido com imagens de 200 megapixels, graças a um motor em Rust e a um renderizador de blocos na GPU.
- 🎯 **Óbvio.** Uma única barra de ferramentas, setas grandes e simpáticas, nenhum painel de camadas para aprender. Se você já usou o Skitch, já sabe usar.
- 🔒 **Privado.** Tudo acontece no seu computador. Sem conta, sem envio de arquivos, sem assinatura. As áreas ocultadas são gravadas nos pixels e verificadas na exportação.
- 📄 **Mais que capturas de tela.** Marque PDFs, corrija um erro de digitação no próprio texto de um PDF, explore uma pasta inteira, compare duas imagens, faça uma edição rápida.
- 🌍 **Em qualquer lugar.** Aplicativos com cara de nativos para macOS, Windows e Linux, em 22 idiomas.
- 💸 **Gratuito e de código aberto.** Para sempre.

## Um tour rápido

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Anotando uma paisagem no tema escuro, com o painel de adesivos e carimbos aberto"><br>
<b>Anote o que quiser.</b> Setas (retas ou curvas), texto, retângulos, elipses, caneta e marca-texto, passos numerados, carimbos e adesivos de emoji, todos com um contorno contrastante para ler bem em qualquer fundo. Temas claro e escuro.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Um PDF de duas páginas aberto, com os resultados da busca destacados e uma tira de páginas"><br>
<b>PDFs de verdade.</b> Abra, anote e salve PDFs com todas as ferramentas. Selecione e copie o texto real, pesquise nele, siga seus links e até edite uma linha de texto no próprio lugar: ela é salva como texto real, na fonte da própria página.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Uma pasta com imagens e um PDF na vista em grade"><br>
<b>Um visualizador de imagens de verdade.</b> Abra uma pasta, não uma "biblioteca". Passe pelas imagens com a tira de miniaturas, mude para uma grade (⌘J), ordene por nome, data, tamanho ou dimensões, leia os metadados EXIF e GPS, compare duas imagens lado a lado.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="A paleta de comandos sobre uma imagem anotada"><br>
<b>Teclado em primeiro lugar.</b> Cada ação está a um ⌘K de distância na paleta de comandos, cada ferramenta tem um atalho de uma só letra, e os botões podem exibir seus atalhos enquanto você os aprende.
</td>
</tr>
</table>

## Recursos

### 📸 Captura
- **Área, janela ou tela inteira**, com atalhos globais (⇧⌘2 área, ⇧⌘1 tela) que funcionam mesmo com o SkitchCraft em segundo plano.
- **Cole** qualquer imagem da área de transferência (⌘V) ou **solte** um arquivo sobre a janela.
- Linux: usa a própria ferramenta de captura da sua área de trabalho (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Anotar
- **Setas**, retas ou curvas, com pontas afiladas no estilo do Skitch.
- **Texto** com um halo automático, para continuar legível em imagens carregadas.
- **Formas**: retângulos (arredondados ou não) e elipses, com contorno ou preenchidos.
- **Caneta e marca-texto**, **passos numerados** (1, 2, 3…) para tutoriais.
- **Holofote**: escurece tudo, exceto uma ou mais áreas (retângulo ou elipse), com intensidade ajustável.
- **Lupa** (modo avançado): um retângulo ou uma elipse que mostra ampliado o que está por trás (de 1,5× a 6×).
- **Medir** (modo avançado): mede uma distância em píxeis ao arrastar, ou a largura e a altura de um elemento com um clique (as bordas são encontradas automaticamente); também em píxeis lógicos nas capturas Retina. Uma medida pode ser carimbada na imagem como seta de cota.
- **Carimbos**: Aprovado, Rejeitado, Atenção, Info, Aviso, Amei, Confidencial, Em espera, com rótulos editáveis.
- **Adesivos de emoji** a partir de um painel com busca.
- Mova, redimensione, gire, troque a cor, duplique e organize qualquer objeto; o estilo acompanha a sua seleção.
- **Desfazer ilimitado**, mais uma linha do tempo do **histórico de ações**: volte a qualquer passo ou crie uma bifurcação de uma versão anterior em uma nova janela.

### 🕶️ Ocultar com segurança
- **Pixelizar**, **bloco sólido** ou **apagar**, em retângulos ou elipses, com pré-visualização ao vivo.
- As áreas ocultadas são **gravadas nos pixels exportados e verificadas**, nunca ficam como uma camada que dê para remover. Salvar um documento editável que ainda contém os pixels ocultos exibe um aviso de privacidade.

### 📄 PDFs
- Abra PDFs de várias páginas, anote qualquer página com todas as ferramentas e salve de volta em PDF.
- **Selecione, copie e pesquise** o texto real da página (⌘F, ⌘G / ⇧⌘G).
- **Edite o texto no próprio lugar**: dê um duplo clique em uma linha, digite, e ela é salva como texto real, na fonte da própria página quando ela tem as letras.
- Links clicáveis, navegação entre páginas (⌥↑ / ⌥↓), documentos protegidos por senha.

### 🖼️ Ver e explorar
- Abre **imagens enormes na hora**: uma pirâmide de blocos renderizada na GPU, com gerenciamento de cores (perfis ICC incorporados convertidos para sRGB).
- **Tira de miniaturas da pasta** e **vista em grade** com cache de miniaturas; os PDFs aparecem na tira com suas páginas.
- **GIF, APNG e WebP animados** são reproduzidos e podem ser anotados com todas as ferramentas; **vídeos** (MP4, MOV, WebM) são reproduzidos e podem ser girados ou espelhados.
- **Inspetor** com metadados de câmera, lente, exposição, data e GPS.
- **Compare** duas imagens lado a lado, com zoom e rolagem sincronizados.
- **Copie o texto de qualquer imagem** (no macOS, por meio de reconhecimento de texto no próprio dispositivo).

### 🪄 Edições rápidas
- **Recorte** com proporções, **endireite** e corrija a **perspectiva**.
- **Gire** em 90° ou em qualquer ângulo, **espelhe**, **redimensione**.
- **Ajuste as cores**: brilho, contraste, saturação, exposição, temperatura.
- Comandos inteligentes no próprio dispositivo: **remover fundo** (macOS), **ampliar 2× / 4×**, **ampliar tela**, **endireitar um documento**, **corrigir olhos vermelhos**. Sem nuvem no meio.

### 💾 Arquivos e compartilhamento
- Exporte para **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** e **PDF**, além de **GIF / APNG / WebP** animados.
- **Documentos editáveis `.skitchcraft`**: reabra depois e cada seta continua sendo uma seta. Por baixo, são arquivos OpenRaster, então outros aplicativos ainda conseguem exibi-los.
- **Copie** a imagem achatada (⌘C), **arraste-a** direto da janela para um chat ou um e-mail, ou use o menu **Compartilhar** do sistema.
- A **recuperação após falhas** devolve o trabalho não salvo na próxima abertura; mudanças externas em um arquivo aberto são detectadas.

### 🧭 Conforto
- 22 idiomas de interface, seguindo o do sistema ou escolhido em Ajustes.
- Temas claro e escuro, várias janelas, tela inteira de verdade, uma central de notificações com ajustes por tipo.
- Pensado com acessibilidade em mente: navegação pelo teclado em todo lugar, controles com rótulo.

## Comparativo

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratuito | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Código aberto | ✅ | — | — | — | ✅ | ✅ |
| Mantido ativamente | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Captura de tela | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Setas, texto, formas, marca-texto | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pixelizar / borrar informações sensíveis | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Anotar PDFs | ✅ | ✅ | — | — | — | — |
| Editar o texto de um PDF | ✅ | — | — | — | — | — |
| Copiar texto de uma imagem (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Visualizador de pastas com tira de miniaturas e grade | ✅ | — | — | — | — | — |
| Abrir e anotar GIFs animados | ✅ | — | — | — | — | — |
| Recortar, girar, redimensionar, ajustes de cor | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Captura com rolagem | — | — | ✅ | ✅ | — | ✅ |
| Gravação de tela | — | — | ✅ | — | — | ✅ |

✅ sim · ◐ em parte · — não

¹ O Skitch para Windows foi descontinuado. ² Gratuito, com licença paga opcional. ³ Somente no macOS por enquanto.

*Com base na documentação pública de cada produto em novembro de 2026. Encontrou algum erro? Abra uma issue, por favor.*

**Ainda fora da lista:** captura com rolagem, gravação de tela e links na nuvem estão no roteiro. O SkitchCraft se concentra primeiro em fazer muito bem, e offline, as tarefas do dia a dia com imagens.

## Baixe o SkitchCraft

O SkitchCraft está em beta. Os testadores obtêm os instaladores em [skitchcraft.com](https://skitchcraft.com):

| Sistema | Instalador |
|---|---|
| macOS (Apple silicon e Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (qualquer distribuição), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) ou Flatpak |

O app se atualiza sozinho, exceto o Flatpak: instale o novo arquivo `.flatpak` por cima do antigo (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Você também pode compilá-lo a partir do código-fonte em poucos minutos (veja [Desenvolvimento](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Atalhos de teclado

| Ação | macOS | Windows / Linux |
|---|---|---|
| Paleta de comandos | ⌘K | Ctrl+K |
| Capturar uma área / a tela | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Abrir imagem / pasta | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Colar uma imagem | ⌘V | Ctrl+V |
| Copiar a imagem anotada | ⌘C | Ctrl+C |
| Salvar / Salvar como | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Salvar documento editável | ⌥⌘S | Ctrl+Alt+S |
| Vista em grade / Inspetor | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Localizar em um PDF | ⌘F | Ctrl+F |
| Ferramentas: selecionar, seta, texto, forma, caneta, ocultar, recortar, medir, passo | V A T R P B C M N | V A T R P B C M N |
| Todos os atalhos | ⌘/ | Ctrl+/ |

<details>
<summary><b>Dicas e limites que vale a pena conhecer</b></summary>

- **Tela inteira** (⌃⌘F no macOS, ⌘↩ nos demais, o botão verde, o menu Janela): a janela ocupa toda a tela, sem cantos arredondados nem faixa transparente, e volta ao quadro anterior ao sair. Igual por qualquer caminho.
- As **notificações** têm uma lista fixa de tipos (salvamento, captura, área de transferência, edição, mudança de arquivo, PDF, compartilhamento, texto, app, erro). **Ajustes ▸ Notificações** sempre lista todas; cada uma pode ser exibida como aviso, silenciada (fica só na central de notificações) ou ocultada. Erros podem ser silenciados, mas nunca ocultados. A central (⌥⌘N) agrupa as entradas por tipo, das mais recentes às mais antigas, com um botão Limpar por tipo.
- O **texto do PDF** é o texto real da página: arraste para selecionar, dê um duplo clique em uma palavra, um triplo clique em uma linha, ⌘A seleciona o texto da página e ⌘C o copia com as quebras de linha (a imagem é copiada quando nada está selecionado).
- **Editar o texto do PDF**: com a ferramenta Texto, clique em uma linha, ou pressione Enter sobre uma seleção, ou clique com o botão direito ▸ Editar texto. A linha é alterada no próprio lugar e salva como texto real na fonte da própria página quando ela tem as letras; caso contrário, na fonte padrão mais próxima. Limites: linhas giradas e da direita para a esquerda podem ser copiadas, mas não editadas; o texto dentro de form XObjects ou de fontes Type 3 é coberto em vez de removido ao salvar; salvar um PDF protegido por senha é recusado.
- **Busca e páginas no PDF**: ⌘F abre a barra de busca em todas as páginas (⌘G / ⇧⌘G próxima / anterior ocorrência, Esc fecha; os destaques não são desenhados em uma página cuja imagem foi editada). ⌥↑ / ⌥↓ ou PageUp / PageDown mudam de página; a barra de status mostra "Página n de m" e aceita um número de página. Um PDF protegido por senha pede a senha.
- A **grade** é ⌘J (⌘G localiza a próxima ocorrência em um PDF).

</details>

---

<a id="development"></a>
## Desenvolvimento

O SkitchCraft é um aplicativo [Tauri 2](https://v2.tauri.app/): um núcleo em Rust (decodificação, gerenciamento de cores, pirâmide de blocos, rasterizador de anotações, gravador de PDF) e uma interface em React + TypeScript com um renderizador de blocos WebGL2.

Pré-requisitos: rustup (a toolchain fixada em `rust-toolchain.toml` se instala sozinha), Node.js 22+, GNU make e os [pré-requisitos de plataforma do Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools no macOS; MSVC Build Tools e WebView2 no Windows, use o Git Bash para o `make`; WebKitGTK 4.1 e GTK 3 no Linux, veja abaixo).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

As capturas de tela do README são geradas a partir da interface com o backend simulado e imagens de exemplo: veja [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

No Debian ou no Ubuntu, instale primeiro as bibliotecas do sistema:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

No Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Para gerar todos os instaladores Linux, Flatpak incluído, no Linux ou num Mac (no Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

O `make bundle` gera os pacotes `.deb`, `.rpm` e `.AppImage`. Observações:

- A **captura de tela** usa a ferramenta de captura da própria área de trabalho, encontrada no `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) ou, no X11, `maim`, `scrot` ou o `import` do ImageMagick. Os Ajustes mostram qual está em uso. Se nenhuma estiver instalada, a captura fica desativada.
- Os **atalhos globais de captura** só são confiáveis no X11. No Wayland, podem funcionar apenas enquanto uma janela do SkitchCraft está em foco; use os botões de captura ou um atalho da área de trabalho.
- **Janela em branco** em alguns drivers de GPU (geralmente NVIDIA no Wayland): inicie com `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Os carimbos de emoji usam a fonte *Noto Color Emoji* quando ela está instalada; caso contrário, a arte incluída.
- **Flatpak**: a captura usa a ferramenta de captura instalada no computador (via `flatpak-spawn --host`). A gravação de tela e a edição de vídeo usam o `ffmpeg` do runtime GNOME, que pode não ter alguns codecs; se falharem, use o AppImage, o `.deb` ou o `.rpm`.

### Estrutura do repositório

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

| Documento | Finalidade |
|---|---|
| [docs/PRD.md](../PRD.md) | Requisitos do produto e arquitetura-alvo |
| [docs/decisions.md](../decisions.md) | Decisões de engenharia e quando revisitá-las |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | O que sobrevive a uma ida e volta por ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Contratos dos módulos (APIs em Rust, IPC, protocolo `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Questões de desempenho, critérios de saída, procedimento de benchmark |

## Contribuindo

Relatos de bugs, ideias, traduções e pull requests são bem-vindos. Antes de abrir uma pull request, rode `make check` (formatação, lints, verificação de tipos e todos os testes). Os textos da interface ficam em `app/src/i18n/locales/`, um arquivo por idioma, com o texto em inglês como chave.

## Créditos

O SkitchCraft se apoia em [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) e na arte do [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). É inspirado no Skitch, o querido aplicativo de anotação. O SkitchCraft é um projeto independente, sem afiliação nem endosso da Evernote; Skitch é marca registrada de seu proprietário.

## Licença

O SkitchCraft é distribuído sob a [licença MIT](../../LICENSE). As artes incluídas mantêm a própria licença: os [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), os [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) e a [fonte Gabarito](../../site/public/fonts/OFL.txt) do site (SIL Open Font License 1.1).
