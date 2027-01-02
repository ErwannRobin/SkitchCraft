<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft 图标">

# SkitchCraft

### Capture. Annotate. Share.

**快速、免费、开源，用一张图把任何事讲清楚。**<br>
截取屏幕、画个箭头、遮住隐私内容、批注 PDF，然后收工。支持 macOS、Windows 和 Linux。

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · **中文** · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/zh/hero.png" alt="SkitchCraft 正在批注一张仪表盘截图：箭头、标注框、高亮、印章，以及打上马赛克的电子邮件地址" width="100%">

</div>

---

## 为什么选择 SkitchCraft？

大多数时候，你并不需要一个修图软件，你只是想**给别人看点东西**：页面上的一个 bug、该点哪个按钮、合同里要改的那一条、你挑中的那张照片。SkitchCraft 就是为这一刻而生的。

- ⚡ **瞬间启动。** 眨眼间打开，即使面对 2 亿像素的大图也依然流畅，这要归功于 Rust 引擎和 GPU 分块渲染器。
- 🎯 **一目了然。** 一排工具条，大而友好的箭头，没有需要学习的图层面板。用过 Skitch 的话，你已经会用了。
- 🔒 **注重隐私。** 一切都在你的电脑上完成。无需账号，无需上传，无需订阅。遮挡内容会直接烧录进像素，并在导出时校验。
- 📄 **不只是截图。** 批注 PDF，修改 PDF 自带文字里的错别字，浏览整个文件夹，对比两张图片，快速修个图。
- 🌍 **随处可用。** macOS、Windows 和 Linux 上都是原生手感的应用，支持 22 种语言。
- 💸 **免费且开源。** 永远如此。

## 快速浏览

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="在深色主题下批注一张风景照，贴纸和印章面板已打开"><br>
<b>什么都能批注。</b> 箭头（直线或曲线）、文字、矩形、椭圆、画笔和荧光笔、步骤编号、印章和表情贴纸，每个对象都带有对比色描边，在任何背景上都清晰可读。支持浅色和深色主题。
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="打开的两页 PDF，查找结果已高亮，并带有页面缩略条"><br>
<b>PDF，是真的支持。</b> 打开、批注并保存 PDF，所有工具都能用。选择并拷贝真实文字，搜索，点击其中的链接，甚至可以原地编辑一行文字：它会以真实文字保存，并沿用页面自身的字体。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="网格视图中的一个文件夹，包含图片和一个 PDF"><br>
<b>真正的图片查看器。</b> 打开文件夹，而不是什么“图库”。用胶片条逐张翻看，切换到网格视图（⌘J），按名称、日期、大小或尺寸排序，查看 EXIF 和 GPS 元数据，并排比较两张图片。
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="覆盖在一张已批注图片上的命令面板"><br>
<b>键盘优先。</b> 所有操作都在命令面板里，⌘K 一键直达；每个工具都有单字母快捷键；学习期间，按钮上还能直接显示快捷键。
</td>
</tr>
</table>

## 功能

### 📸 截图
- **区域、窗口或整个屏幕**，支持全局快捷键（⇧⌘2 截取区域，⇧⌘1 截取屏幕），即使 SkitchCraft 在后台也能使用。
- 从剪贴板**粘贴**任何图片（⌘V），或把文件**拖放**到窗口上。
- Linux：使用桌面环境自带的截图工具（Spectacle、GNOME Screenshot、grim + slurp、maim、scrot……）。

### ✏️ 批注
- **箭头**，直线或曲线，带有 Skitch 风格的渐细箭头。
- **文字**自带自动光晕，在杂乱的图片上依然清晰。
- **形状**：矩形（圆角或直角）和椭圆，可描边也可填充。
- **画笔和荧光笔**，以及用于教程的**步骤编号**（1、2、3……）。
- **聚光灯**：让一个或多个区域（矩形或椭圆）以外的部分变暗，变暗程度可调。
- **放大镜**（高级模式）：在矩形或椭圆中放大显示其后面的内容（1.5× 到 6×）。
- **测量**（高级模式）：拖动即可测量以像素计的距离，点按某个项目即可得到其宽度和高度（自动找出边缘）；Retina 截图还会显示逻辑像素。测量结果可作为尺寸箭头印到图片上。
- **印章**：已批准、已拒绝、警告、信息、注意、喜爱、机密、暂缓，标签可编辑。
- 来自可搜索面板的**表情贴纸**。
- 移动、缩放、旋转、改色、复制和排列任何对象；样式会跟随你的选择。
- **无限次撤销**，外加**操作历史**时间线：回到任意一步，或把过去的某个版本分支到新窗口。

### 🕶️ 放心遮挡
- **马赛克**、**纯色块**或**擦除**，可用矩形或椭圆，并有实时预览。
- 遮挡内容会**直接烧录进导出的像素并经过校验**，绝不会留成可以移除的图层。如果存储的可编辑文稿里仍保留着被隐藏的像素，会弹出隐私警告。

### 📄 PDF
- 打开多页 PDF，用所有工具批注任意一页，再存回 PDF。
- **选择、拷贝和搜索**页面的真实文字（⌘F，⌘G / ⇧⌘G）。
- **原地编辑文字**：双击一行，输入新内容，它会以真实文字保存；如果页面字体包含所需字形，就沿用页面自身的字体。
- 可点击的链接、页面导航（⌥↑ / ⌥↓）、受密码保护的文档。

### 🖼️ 查看与浏览
- **瞬间打开超大图片**：采用分块、GPU 渲染的金字塔，并带色彩管理（内嵌 ICC 配置文件会转换为 sRGB）。
- **文件夹胶片条**和**网格视图**，带缩略图缓存；PDF 也会连同各页出现在胶片条中。
- **GIF 动图、APNG 和 WebP** 可播放，并能用所有工具批注；**视频**（MP4、MOV、WebM）可播放，也可旋转或翻转。
- **检查器**可查看相机、镜头、曝光、日期和 GPS 元数据。
- **并排比较**两张图片，缩放和平移同步。
- **拷贝任意图片中的文字**（在 macOS 上通过设备端文字识别）。

### 🪄 快速编辑
- **裁剪**支持多种宽高比，还有**拉直**和**透视**校正。
- **旋转** 90° 或任意角度，**翻转**，**调整大小**。
- **调整颜色**：亮度、对比度、饱和度、曝光、色温。
- 设备端智能命令：**移除背景**（macOS）、**放大 2× / 4×**、**扩展画布**、**拉直文档**、**修复红眼**。全程不经过云端。

### 💾 文件与分享
- 导出为 **PNG、JPEG、WebP、TIFF、BMP、OpenRaster** 和 **PDF**，以及动态的 **GIF / APNG / WebP**。
- **`.skitchcraft` 可编辑文稿**：以后重新打开，每个箭头仍然是箭头。它们底层是 OpenRaster 文件，所以其他应用依然可以显示。
- **拷贝**合并后的图片（⌘C），直接从窗口里**拖出**到聊天或邮件中，或使用系统的**共享**菜单。
- **崩溃恢复**会在下次启动时帮你找回未保存的工作；打开的文件在外部被改动时也会被检测到。

### 🧭 贴心细节
- 22 种界面语言，跟随系统或在设置中自行选择。
- 浅色和深色主题、多窗口、真正的全屏、可按类型单独设置的通知中心。
- 注重无障碍：处处支持键盘导航，控件都带有标签。

## 横向对比

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| 免费 | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| 开源 | ✅ | — | — | — | ✅ | ✅ |
| 持续维护 | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| 屏幕截图 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 箭头、文字、形状、荧光笔 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 为敏感信息打马赛克 / 模糊 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 批注 PDF | ✅ | ✅ | — | — | — | — |
| 编辑 PDF 中的文字 | ✅ | — | — | — | — | — |
| 拷贝图片中的文字 (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| 带胶片条和网格的文件夹查看器 | ✅ | — | — | — | — | — |
| 打开并批注 GIF 动图 | ✅ | — | — | — | — | — |
| 裁剪、旋转、调整大小、颜色调整 | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| 滚动截图 | — | — | ✅ | ✅ | — | ✅ |
| 屏幕录制 | — | — | ✅ | — | — | ✅ |

✅ 支持 · ◐ 部分支持 · — 不支持

¹ Skitch 的 Windows 版已停止开发。 ² 免费，另有可选的付费许可。 ³ 目前仅限 macOS。

*依据各产品截至 2026 年 11 月的公开文档整理。发现错误？欢迎提交 issue。*

**暂未支持：** 滚动截图、屏幕录制和云端链接已列入路线图。SkitchCraft 首先专注于把日常的图片工作做到极致，而且完全离线。

## 获取 SkitchCraft

SkitchCraft 正处于测试阶段。测试者可在 [skitchcraft.com](https://skitchcraft.com) 获取安装包：

| 系统 | 安装包 |
|---|---|
| macOS (Apple 芯片和 Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (任意发行版), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) 或 Flatpak |

应用会自动更新，Flatpak 版除外：请用新的 `.flatpak` 文件覆盖安装旧版（`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`）。

你也可以在几分钟内从源码构建（参见[开发](#development)）：

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## 键盘快捷键

| 操作 | macOS | Windows / Linux |
|---|---|---|
| 命令面板 | ⌘K | Ctrl+K |
| 截取区域 / 屏幕 | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| 打开图像 / 文件夹 | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| 粘贴图片 | ⌘V | Ctrl+V |
| 拷贝已批注的图片 | ⌘C | Ctrl+C |
| 保存 / 另存为 | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| 存储可编辑文稿 | ⌥⌘S | Ctrl+Alt+S |
| 网格视图 / 检查器 | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| 在 PDF 中查找 | ⌘F | Ctrl+F |
| 工具：选择、箭头、文字、形状、画笔、遮挡、裁剪、测量、步骤 | V A T R P B C M N | V A T R P B C M N |
| 所有快捷键 | ⌘/ | Ctrl+/ |

<details>
<summary><b>值得了解的小技巧和限制</b></summary>

- **全屏**（macOS 上为 ⌃⌘F，其他系统为 ⌘↩，绿色按钮，“窗口”菜单）：窗口铺满整个屏幕，没有圆角，也没有透明边条，退出时恢复到之前的位置和大小。无论通过哪种方式进入，效果都一样。
- **通知**有一份固定的类型列表（保存、截图、剪贴板、编辑、文件变更、PDF、共享、文字、应用、错误）。**设置 ▸ 通知**始终列出所有类型；每一种都可以显示为弹出提示、静音（仅保留在通知中心）或隐藏。错误可以静音，但不能隐藏。通知中心（⌥⌘N）按类型分组，最新的在前，每个类型都有“清除”按钮。
- **PDF 文字**就是页面的真实文字：拖动选择，双击选词，三击选行，⌘A 选中页面全部文字，⌘C 连同换行一起拷贝（没有选中任何文字时，拷贝的是图片）。
- **编辑 PDF 文字**：用“文字”工具点击一行，或在选中后按 Enter，或右键 ▸ 编辑文字。这一行会被原地修改；如果页面自身的字体包含所需字形，就以该字体保存为真实文字，否则使用最接近的标准字体。限制：旋转的文字和从右向左书写的文字可以拷贝但不能编辑；表单 XObject 或 Type 3 字体中的文字在保存时会被覆盖而不是移除；不支持保存受密码保护的 PDF。
- **PDF 查找与翻页**：⌘F 会打开覆盖所有页面的查找栏（⌘G / ⇧⌘G 跳到下一个 / 上一个匹配项，Esc 关闭；图片被编辑过的页面不会绘制高亮）。⌥↑ / ⌥↓ 或 PageUp / PageDown 可翻页；状态栏显示“第 n 页，共 m 页”，并可输入页码跳转。受密码保护的 PDF 会要求输入密码。
- **网格视图**是 ⌘J（⌘G 在 PDF 中查找下一个匹配项）。

</details>

---

<a id="development"></a>
## 开发

SkitchCraft 是一个 [Tauri 2](https://v2.tauri.app/) 应用：Rust 核心（解码、色彩管理、分块金字塔、批注光栅化、PDF 写入）加上 React + TypeScript 界面，以及 WebGL2 分块渲染器。

前置条件：rustup（`rust-toolchain.toml` 中固定的工具链会自动安装）、Node.js 22+、GNU make，以及 [Tauri 2 平台前置条件](https://v2.tauri.app/start/prerequisites/)（macOS 上需要 Xcode Command Line Tools；Windows 上需要 MSVC Build Tools 和 WebView2，并用 Git Bash 运行 `make`；Linux 上需要 WebKitGTK 4.1 和 GTK 3，详见下文）。

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

README 中的截图是在模拟后端上用示例图片从界面生成的：参见 [scripts/screenshots](../../scripts/screenshots/README.md)。

### Linux

在 Debian 或 Ubuntu 上，请先安装系统库：

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

在 Fedora 上：

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

要在 Linux 上或在 Mac 上（通过 Docker）构建全部 Linux 安装包（含 Flatpak）：

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` 会构建 `.deb`、`.rpm` 和 `.AppImage` 包。注意事项：

- **屏幕截图**使用桌面环境自带的截图工具，需在 `PATH` 中能找到：`spectacle`（KDE）、`gnome-screenshot`（GNOME）、`grim` + `slurp`（Sway、Hyprland），或在 X11 上使用 `maim`、`scrot` 或 ImageMagick 的 `import`。“设置”里会显示当前使用的是哪一个。如果一个都没装，截图功能将被关闭。
- **全局截图快捷键**仅在 X11 上可靠。在 Wayland 上，它们可能只在 SkitchCraft 窗口获得焦点时才会触发；请改用截图按钮或桌面环境的快捷键。
- 在某些 GPU 驱动上（通常是 Wayland 下的 NVIDIA）**窗口显示空白**：请用 `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft` 启动。
- 表情印章在已安装 *Noto Color Emoji* 字体时使用该字体，否则使用内置的图稿。
- **Flatpak**：截图使用电脑上已安装的截图工具（通过 `flatpak-spawn --host`）。屏幕录制和视频编辑使用 GNOME 运行时自带的 `ffmpeg`，可能缺少部分编解码器；如果失败，请使用 AppImage、`.deb` 或 `.rpm`。

### 仓库结构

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

### 文档

| 文档 | 用途 |
|---|---|
| [docs/PRD.md](../PRD.md) | 产品需求与目标架构 |
| [docs/decisions.md](../decisions.md) | 工程决策，以及何时需要重新审视 |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | ORA 往返转换后哪些内容会保留 |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | 模块约定（Rust API、IPC、`sc://` 协议） |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | 性能问题、退出标准、基准测试流程 |

## 参与贡献

欢迎提交 bug 报告、想法、翻译和 pull request。在提交 pull request 之前，请运行 `make check`（格式、lint、类型检查和全部测试）。界面文案位于 `app/src/i18n/locales/`，每种语言一个文件，以英文原文作为键。

## 致谢

SkitchCraft 站在 [Tauri](https://tauri.app/)、[pdf.js](https://mozilla.github.io/pdf.js/)（Apache-2.0）、[lopdf](https://github.com/J-F-Liu/lopdf)、[tiny-skia](https://github.com/RazrFalcon/tiny-skia)、[resvg](https://github.com/linebender/resvg) 以及 [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) 图稿（MIT）这些项目的肩膀上。它的灵感来自备受喜爱的批注应用 Skitch。SkitchCraft 是一个独立项目，与 Evernote 无任何关联，也未获其认可；Skitch 是其所有者的商标。

## 许可证

SkitchCraft 以 [MIT 许可证](../../LICENSE)发布。随附的图形素材保留各自的许可证：[Fluent Emoji](../../assets/emoji/LICENSE)（MIT）、[Fluent UI System Icons](../../assets/icons/LICENSE)（MIT）、[Community Sans](../../assets/fonts/OFL.txt)（SIL Open Font License 1.1）以及网站使用的 [Gabarito 字体](../../site/public/fonts/OFL.txt)（SIL Open Font License 1.1）。
