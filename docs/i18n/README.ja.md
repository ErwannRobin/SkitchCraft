<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft のアイコン">

# SkitchCraft

### Capture. Annotate. Share.

**絵ひとつで何でも伝えられる、速くて無料でオープンソースの方法。**<br>
画面をキャプチャして、矢印を置いて、見せたくない部分をぼかして、PDF に書き込んで、すぐ次の作業へ。macOS、Windows、Linux に対応しています。

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · **日本語** · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/ja/hero.png" alt="ダッシュボードのスクリーンショットに書き込んでいる SkitchCraft。矢印、吹き出し、ハイライト、スタンプ、モザイクをかけたメールアドレス" width="100%">

</div>

---

## なぜ SkitchCraft？

たいていの場面で必要なのは、写真編集ソフトではありません。必要なのは、**誰かに何かを見せること**です。ページ上の不具合、クリックすべきボタン、契約書の直すべき条項、選んだ写真。SkitchCraft は、まさにその瞬間のために作られています。

- ⚡ **一瞬で起動。** まばたきする間に開き、2 億画素の画像でも軽快です。Rust 製のエンジンと GPU タイルレンダラーのおかげです。
- 🎯 **わかりやすい。** ツールは 1 列に並び、矢印は大きくて親しみやすく、覚えるべきレイヤーパネルもありません。Skitch を使ったことがあれば、もう使いこなせます。
- 🔒 **プライベート。** すべてあなたのコンピュータの中で完結します。アカウントも、アップロードも、サブスクリプションも不要。隠した部分はピクセルに焼き込まれ、書き出し時に検証されます。
- 📄 **スクリーンショットだけじゃない。** PDF への書き込み、PDF 自体の文字の誤字修正、フォルダまるごとの閲覧、2 枚の画像の比較、ちょっとした編集まで。
- 🌍 **どこでも。** macOS、Windows、Linux それぞれで自然に使えるアプリを、22 の言語で提供します。
- 💸 **無料でオープンソース。** この先もずっと。

## ざっと見てみよう

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="ダークテーマで風景写真に書き込んでいる様子。ステッカーとスタンプのパネルが開いている"><br>
<b>何にでも書き込める。</b> 矢印（直線も曲線も）、テキスト、長方形、楕円、ペンと蛍光ペン、手順番号、スタンプ、絵文字ステッカー。どれも輪郭がはっきりした色で縁取られ、どんな背景でも読みやすくなります。ライトテーマとダークテーマに対応。
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="2 ページの PDF を開き、検索結果をハイライトしてページストリップを表示している様子"><br>
<b>PDF も、本格的に。</b> PDF を開いて、すべてのツールで書き込み、保存できます。本物のテキストを選択してコピーし、検索し、リンクをたどり、さらに 1 行をその場で編集することも可能。編集した文字は、ページ本来のフォントで本物のテキストとして保存されます。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="画像と PDF が入ったフォルダをグリッド表示している様子"><br>
<b>ちゃんとした画像ビューア。</b> 「ライブラリ」ではなく、フォルダをそのまま開きます。フィルムストリップで画像をめくり、グリッド表示（⌘J）に切り替え、名前・日付・サイズ・寸法で並べ替え、EXIF や GPS のメタデータを確認し、2 枚の画像を並べて比較できます。
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="書き込み済みの画像の上に表示されたコマンドパレット"><br>
<b>キーボード第一。</b> すべての操作はコマンドパレットから ⌘K ですぐ呼び出せ、どのツールにも 1 文字のショートカットがあり、覚えるまではボタンにショートカットを表示することもできます。
</td>
</tr>
</table>

## 機能

### 📸 キャプチャ
- **範囲、ウインドウ、画面全体**をキャプチャ。グローバルショートカット（⇧⌘2 で範囲、⇧⌘1 で画面）は、SkitchCraft がバックグラウンドにあっても使えます。
- クリップボードの画像を**ペースト**（⌘V）、またはファイルをウインドウに**ドロップ**。
- Linux：お使いのデスクトップ標準のスクリーンショットツール（Spectacle、GNOME Screenshot、grim + slurp、maim、scrot など）を使用します。

### ✏️ 注釈
- **矢印**は直線も曲線も、Skitch ならではの先細りの矢じりで。
- **テキスト**には自動でふちどりが付くので、ごちゃごちゃした画像の上でも読みやすいままです。
- **図形**：長方形（角丸もあり）と楕円。線だけでも塗りつぶしでも。
- **ペンと蛍光ペン**、チュートリアル向けの**手順番号**（1、2、3…）。
- **スポットライト**：1 つまたは複数の領域（長方形または楕円）以外を暗くします。暗さは調整できます。
- **拡大鏡**（詳細モード）：長方形または楕円の中に、その背後にあるものを拡大して表示します（1.5×〜6×）。
- **計測**（詳細モード）：ドラッグで距離をピクセル単位で測り、クリックで項目の幅と高さを測ります（境界は自動で検出）。Retina のキャプチャでは論理ピクセルでも表示します。計測値は寸法矢印として画像に書き込めます。
- **スタンプ**：承認、却下、警告、情報、お知らせ、ラブ、社外秘、保留。ラベルは編集できます。
- 検索できるパネルから選べる**絵文字ステッカー**。
- すべてのオブジェクトを移動、サイズ変更、回転、色変更、複製、配置。スタイルは選択に追従します。
- **無制限の取り消し**に加えて、**操作履歴**のタイムライン：好きなステップまで戻ったり、過去のバージョンを新しいウインドウに分岐させたりできます。

### 🕶️ 安全に隠す
- **モザイク**、**塗りつぶし**、**消去**を、長方形や楕円で。リアルタイムでプレビューされます。
- 隠した部分は**書き出すピクセルに焼き込まれ、検証されます**。あとから外せるレイヤーとして残ることはありません。隠したはずのピクセルがまだ残っている編集可能な書類を保存しようとすると、プライバシーの警告が表示されます。

### 📄 PDF
- 複数ページの PDF を開き、どのページにもすべてのツールで書き込み、PDF として保存できます。
- ページの本物のテキストを**選択、コピー、検索**（⌘F、⌘G / ⇧⌘G）。
- **テキストをその場で編集**：行をダブルクリックして入力するだけ。必要な文字が含まれていれば、ページ本来のフォントで本物のテキストとして保存されます。
- クリックできるリンク、ページ移動（⌥↑ / ⌥↓）、パスワード保護された書類にも対応。

### 🖼️ 表示と閲覧
- **巨大な画像も一瞬で開きます**：タイル分割した GPU レンダリングのピラミッドと、カラーマネジメント（埋め込み ICC プロファイルを sRGB に変換）を採用。
- キャッシュされたサムネールを使う**フォルダのフィルムストリップ**と**グリッド表示**。PDF もページごとストリップに並びます。
- **アニメーション GIF、APNG、WebP** は再生でき、すべてのツールで書き込めます。**ビデオ**（MP4、MOV、WebM）は再生でき、回転や反転もできます。
- **インスペクタ**で、カメラ、レンズ、露出、日付、GPS のメタデータを確認。
- 2 枚の画像を、ズームとパンを同期させながら並べて**比較**。
- **どんな画像からでもテキストをコピー**（macOS では、デバイス上のテキスト認識を利用）。

### 🪄 かんたん編集
- 縦横比を指定できる**切り取り**、**傾きの補正**、**遠近補正**。
- 90° または好きな角度の**回転**、**反転**、**サイズ変更**。
- **色の調整**：明るさ、コントラスト、彩度、露出、色温度。
- デバイス上で動くスマートコマンド：**背景を削除**（macOS）、**2 倍 / 4 倍に拡大**、**キャンバスを拡張**、**書類の傾きを補正**、**赤目を修正**。クラウドは一切使いません。

### 💾 ファイルと共有
- **PNG、JPEG、WebP、TIFF、BMP、OpenRaster**、**PDF** に書き出せるほか、アニメーションの **GIF / APNG / WebP** にも対応。
- **`.skitchcraft` 編集可能な書類**：あとで開き直しても、矢印は矢印のまま。中身は OpenRaster ファイルなので、ほかのアプリでも表示できます。
- 統合した画像を**コピー**（⌘C）、ウインドウからチャットやメールへ直接**ドラッグ**、またはシステムの**共有**メニューを使えます。
- **クラッシュからの復旧**：次回起動時に未保存の作業を復元できます。開いているファイルが外部で変更された場合も検出します。

### 🧭 使いやすさ
- 22 のインターフェイス言語。システムの言語に合わせることも、設定で選ぶこともできます。
- ライトテーマとダークテーマ、複数ウインドウ、本物のフルスクリーン、種類ごとに設定できる通知センター。
- アクセシビリティにも配慮：どこでもキーボードで操作でき、コントロールにはラベルが付いています。

## 他のアプリとの比較

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| 無料 | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| オープンソース | ✅ | — | — | — | ✅ | ✅ |
| 積極的にメンテナンス | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| 画面キャプチャ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 矢印、テキスト、図形、蛍光ペン | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 機密情報のモザイク / ぼかし | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| PDF への書き込み | ✅ | ✅ | — | — | — | — |
| PDF のテキストを編集 | ✅ | — | — | — | — | — |
| 画像からテキストをコピー (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| フィルムストリップとグリッドのあるフォルダビューア | ✅ | — | — | — | — | — |
| アニメーション GIF を開いて書き込み | ✅ | — | — | — | — | — |
| 切り取り、回転、サイズ変更、色調整 | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| スクロールキャプチャ | — | — | ✅ | ✅ | — | ✅ |
| 画面収録 | — | — | ✅ | — | — | ✅ |

✅ 対応 · ◐ 一部対応 · — 非対応

¹ Windows 版 Skitch は提供が終了しています。 ² 無料。有料ライセンスは任意です。 ³ 現時点では macOS のみ。

*2026 年 11 月時点での各製品の公開ドキュメントに基づいています。間違いを見つけたら、issue を作成してお知らせください。*

**まだ載っていない機能：** スクロールキャプチャ、画面収録、クラウドリンクはロードマップに入っています。SkitchCraft はまず、日常的な画像の作業をオフラインで抜群にこなすことに力を入れています。

## SkitchCraft を入手する

SkitchCraft はベータ版です。テスターは [skitchcraft.com](https://skitchcraft.com) からインストーラーを入手できます。

| システム | インストーラー |
|---|---|
| macOS (Apple シリコンと Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (すべてのディストリビューション), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) または Flatpak |

アプリは自動で更新されます（Flatpak を除く）。Flatpak は新しい `.flatpak` ファイルを古いものの上にインストールしてください（`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`）。

数分でソースからビルドすることもできます（[開発](#development)を参照）。

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## キーボードショートカット

| 操作 | macOS | Windows / Linux |
|---|---|---|
| コマンドパレット | ⌘K | Ctrl+K |
| 範囲 / 画面をキャプチャ | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| 画像 / フォルダを開く | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| 画像をペースト | ⌘V | Ctrl+V |
| 注釈付きの画像をコピー | ⌘C | Ctrl+C |
| 保存 / 別名で保存 | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| 編集可能な書類を保存 | ⌥⌘S | Ctrl+Alt+S |
| グリッド表示 / インスペクタ | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| PDF 内を検索 | ⌘F | Ctrl+F |
| ツール：選択、矢印、テキスト、図形、ペン、隠す、切り取り、計測、手順 | V A T R P B C M N | V A T R P B C M N |
| すべてのショートカット | ⌘/ | Ctrl+/ |

<details>
<summary><b>知っておくと便利なヒントと制限</b></summary>

- **フルスクリーン**（macOS では ⌃⌘F、それ以外では ⌘↩、緑のボタン、「ウインドウ」メニュー）：ウインドウは角丸や透明な余白なしで画面全体に広がり、終了すると元のフレームに戻ります。どの方法で入っても同じ動作です。
- **通知**の種類は固定です（保存、キャプチャ、クリップボード、編集、ファイルの変更、PDF、共有、テキスト、アプリ、エラー）。**設定 ▸ 通知**にはすべての種類が常に並び、それぞれトーストで表示、ミュート（通知センターにだけ残す）、非表示のいずれかにできます。エラーはミュートできますが、非表示にはできません。通知センター（⌥⌘N）は種類ごとに新しい順でまとめて表示し、種類ごとに「消去」ボタンがあります。
- **PDF のテキスト**はページの本物のテキストです。ドラッグで選択、単語をダブルクリック、行をトリプルクリック、⌘A でページのテキストをすべて選択、⌘C で改行つきのままコピーします（何も選択していないときは画像がコピーされます）。
- **PDF のテキストを編集**：テキストツールで行をクリックするか、選択した状態で Enter を押すか、右クリック ▸ テキストを編集。行はその場で書き換えられ、ページ本来のフォントに必要な文字があればそのフォントで、なければ最も近い標準フォントで、本物のテキストとして保存されます。制限：回転した行や右から左へ書く行はコピーはできますが編集はできません。フォーム XObject や Type 3 フォント内のテキストは、保存時に削除されるのではなく上から覆われます。パスワードで保護された PDF の保存はできません。
- **PDF の検索とページ移動**：⌘F で全ページを対象にした検索バーが開きます（⌘G / ⇧⌘G で次 / 前の一致、Esc で閉じる。画像を編集したページにはハイライトは描かれません）。⌥↑ / ⌥↓ または PageUp / PageDown でページを移動できます。ステータスバーには「m ページ中 n ページ」の形で表示され、ページ番号を入力して移動もできます。パスワードで保護された PDF では、パスワードの入力を求められます。
- **グリッド表示**は ⌘J です（PDF では ⌘G で次の一致を検索）。

</details>

---

<a id="development"></a>
## 開発

SkitchCraft は [Tauri 2](https://v2.tauri.app/) アプリです。Rust 製のコア（デコード、カラーマネジメント、タイルピラミッド、注釈のラスタライザ、PDF ライター）と、WebGL2 タイルレンダラーを備えた React + TypeScript の UI で構成されています。

必要なもの：rustup（`rust-toolchain.toml` で固定されたツールチェーンは自動でインストールされます）、Node.js 22 以降、GNU make、そして [Tauri 2 のプラットフォーム要件](https://v2.tauri.app/start/prerequisites/)（macOS では Xcode Command Line Tools、Windows では MSVC Build Tools と WebView2 で、`make` には Git Bash を使います。Linux では WebKitGTK 4.1 と GTK 3 で、詳しくは下記）。

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

README のスクリーンショットは、モックバックエンドとサンプル画像を使って UI から生成しています。詳しくは [scripts/screenshots](../../scripts/screenshots/README.md) を参照してください。

### Linux

Debian や Ubuntu では、まずシステムライブラリをインストールします。

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Fedora の場合：

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Flatpak を含むすべての Linux 用インストーラーを、Linux 上または Mac 上（Docker 内）でビルドするには：

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` は `.deb`、`.rpm`、`.AppImage` パッケージをビルドします。補足：

- **画面キャプチャ**には、`PATH` 上にあるデスクトップ標準のスクリーンショットツールを使います。`spectacle`（KDE）、`gnome-screenshot`（GNOME）、`grim` + `slurp`（Sway、Hyprland）、X11 では `maim`、`scrot`、ImageMagick の `import` が対象です。どれが使われているかは設定に表示されます。どれもインストールされていない場合、キャプチャは無効になります。
- **グローバルキャプチャのショートカット**が確実に動くのは X11 だけです。Wayland では、SkitchCraft のウインドウにフォーカスがあるときしか反応しない場合があります。その場合はキャプチャボタンかデスクトップのショートカットを使ってください。
- 一部の GPU ドライバ（Wayland 上の NVIDIA に多い）で**ウインドウが真っ白**になる場合：`WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft` で起動してください。
- 絵文字スタンプは、*Noto Color Emoji* フォントがインストールされていればそれを使い、なければ同梱のアートワークを使います。
- **Flatpak**：キャプチャには、コンピューターにインストールされたスクリーンショットツールを使います（`flatpak-spawn --host` 経由）。画面収録と動画編集は GNOME ランタイムの `ffmpeg` を使うため、一部のコーデックがない場合があります。うまくいかないときは AppImage、`.deb`、`.rpm` を使ってください。

### リポジトリの構成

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

### ドキュメント

| ドキュメント | 目的 |
|---|---|
| [docs/PRD.md](../PRD.md) | 製品要件とターゲットアーキテクチャ |
| [docs/decisions.md](../decisions.md) | 技術的な意思決定と、見直すべきタイミング |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | ORA の往復で保持されるもの |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | モジュール間の取り決め（Rust API、IPC、`sc://` プロトコル） |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | パフォーマンスに関する問い、終了基準、ベンチマークの手順 |

## コントリビューション

バグ報告、アイデア、翻訳、プルリクエストを歓迎します。プルリクエストを送る前に、`make check`（フォーマット、lint、型チェック、すべてのテスト）を実行してください。インターフェイスの文字列は `app/src/i18n/locales/` にあり、言語ごとに 1 ファイルで、英語のテキストがキーになっています。

## クレジット

SkitchCraft は、[Tauri](https://tauri.app/)、[pdf.js](https://mozilla.github.io/pdf.js/)（Apache-2.0）、[lopdf](https://github.com/J-F-Liu/lopdf)、[tiny-skia](https://github.com/RazrFalcon/tiny-skia)、[resvg](https://github.com/linebender/resvg)、そして [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) のアートワーク（MIT）という先人の成果の上に成り立っています。長く愛されてきた注釈アプリ Skitch に着想を得ています。SkitchCraft は独立したプロジェクトであり、Evernote とは提携しておらず、承認も受けていません。Skitch はその所有者の商標です。

## ライセンス

SkitchCraft は [MIT ライセンス](../../LICENSE)で公開されています。同梱の素材はそれぞれのライセンスに従います：[Fluent Emoji](../../assets/emoji/LICENSE)（MIT）、[Fluent UI System Icons](../../assets/icons/LICENSE)（MIT）、[Community Sans](../../assets/fonts/OFL.txt)（SIL Open Font License 1.1）と、ウェブサイトの [Gabarito フォント](../../site/public/fonts/OFL.txt)（SIL Open Font License 1.1）。
