<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft 아이콘">

# SkitchCraft

### Capture. Annotate. Share.

**그림 한 장으로 무엇이든 설명하는, 빠르고 무료인 오픈 소스 방법.**<br>
화면을 캡처하고, 화살표를 그리고, 민감한 부분을 가리고, PDF에 메모하고, 바로 다음 일로 넘어가세요. macOS, Windows, Linux에서 모두 사용할 수 있습니다.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · **한국어** · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/ko/hero.png" alt="대시보드 스크린샷에 메모하는 SkitchCraft: 화살표, 말풍선, 하이라이트, 도장, 모자이크 처리된 이메일 주소" width="100%">

</div>

---

## 왜 SkitchCraft인가요?

대부분의 경우 필요한 것은 사진 편집기가 아닙니다. 필요한 것은 **누군가에게 무언가를 보여 주는 것**입니다. 페이지의 버그, 눌러야 할 버튼, 계약서에서 고칠 조항, 내가 고른 사진처럼요. SkitchCraft는 바로 그 순간을 위해 만들어졌습니다.

- ⚡ **즉시 실행.** 눈 깜짝할 새에 열리고, 2억 화소 이미지에서도 빠릅니다. Rust 엔진과 GPU 타일 렌더러 덕분입니다.
- 🎯 **직관적.** 한 줄로 늘어선 도구, 크고 친근한 화살표, 따로 배울 레이어 패널은 없습니다. Skitch를 써 보셨다면 이미 사용법을 아는 셈입니다.
- 🔒 **프라이버시 보호.** 모든 작업은 내 컴퓨터 안에서 이루어집니다. 계정도, 업로드도, 구독도 필요 없습니다. 가린 부분은 픽셀에 그대로 구워 넣고, 내보낼 때 한 번 더 검증합니다.
- 📄 **스크린샷 그 이상.** PDF에 메모하고, PDF 본문의 오타를 고치고, 폴더 전체를 둘러보고, 두 이미지를 비교하고, 간단한 편집까지 할 수 있습니다.
- 🌍 **어디서나.** macOS, Windows, Linux에서 각 운영체제에 어울리는 앱을 22개 언어로 제공합니다.
- 💸 **무료 오픈 소스.** 앞으로도 계속.

## 한눈에 둘러보기

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="다크 테마에서 풍경 사진에 메모하는 모습, 스티커와 도장 패널이 열려 있음"><br>
<b>무엇이든 주석을 달 수 있어요.</b> 화살표(직선 또는 곡선), 텍스트, 사각형, 타원, 펜과 형광펜, 단계 번호, 도장, 이모지 스티커까지. 모든 개체에는 대비되는 윤곽선이 있어 어떤 배경에서도 잘 보입니다. 라이트 테마와 다크 테마를 지원합니다.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="찾기 결과가 강조 표시되고 페이지 스트립이 보이는 두 쪽짜리 PDF"><br>
<b>PDF도 제대로.</b> 모든 도구로 PDF를 열고, 주석을 달고, 저장하세요. 실제 텍스트를 선택해 복사하고, 검색하고, 링크를 따라가고, 심지어 한 줄을 그 자리에서 편집할 수도 있습니다. 편집한 글자는 해당 페이지의 글꼴을 그대로 써서 실제 텍스트로 저장됩니다.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="이미지와 PDF가 들어 있는 폴더를 격자 보기로 표시한 모습"><br>
<b>진짜 이미지 뷰어.</b> '라이브러리'가 아니라 폴더를 그대로 엽니다. 필름 스트립으로 사진을 넘겨 보고, 격자 보기(⌘J)로 바꾸고, 이름·날짜·크기·해상도 순으로 정렬하고, EXIF와 GPS 메타데이터를 확인하고, 두 이미지를 나란히 놓고 비교할 수 있습니다.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="주석이 달린 사진 위에 열린 명령 팔레트"><br>
<b>키보드 우선.</b> 모든 동작은 명령 팔레트에서 ⌘K 한 번이면 닿고, 모든 도구에는 한 글자 단축키가 있으며, 익히는 동안에는 버튼에 단축키를 표시할 수도 있습니다.
</td>
</tr>
</table>

## 기능

### 📸 캡처
- **영역, 윈도우, 전체 화면** 캡처. 전역 단축키(⇧⌘2 영역, ⇧⌘1 화면)는 SkitchCraft가 백그라운드에 있어도 동작합니다.
- 클립보드의 이미지를 **붙여넣거나**(⌘V) 파일을 창에 **끌어다 놓을** 수 있습니다.
- Linux: 데스크톱 자체 스크린샷 도구(Spectacle, GNOME Screenshot, grim + slurp, maim, scrot 등)를 사용합니다.

### ✏️ 주석
- **화살표**: 직선 또는 곡선, Skitch 스타일의 끝이 뾰족해지는 화살촉.
- **텍스트**에는 자동으로 테두리 효과가 붙어서, 복잡한 이미지 위에서도 읽기 쉽습니다.
- **도형**: 사각형(모서리가 둥글거나 각진 것)과 타원, 윤곽선만 또는 채우기.
- **펜과 형광펜**, 튜토리얼에 좋은 **단계 번호**(1, 2, 3…).
- **스포트라이트**: 하나 이상의 영역(사각형 또는 타원)만 남기고 나머지를 어둡게 하며, 어둡기를 조절할 수 있습니다.
- **돋보기** (고급 모드): 사각형 또는 타원 안에 그 뒤에 있는 내용을 확대해 보여 줍니다(1.5×~6×).
- **측정** (고급 모드): 드래그하여 거리를 픽셀 단위로 재거나, 항목을 클릭하여 너비와 높이를 잽니다(가장자리는 자동으로 찾습니다). Retina 캡처에서는 논리 픽셀로도 표시합니다. 측정값은 치수 화살표로 이미지에 찍을 수 있습니다.
- **도장**: 승인, 거부, 경고, 정보, 알림, 좋아요, 기밀, 보류. 레이블은 편집할 수 있습니다.
- 검색 가능한 패널의 **이모지 스티커**.
- 모든 개체를 이동, 크기 조절, 회전, 색상 변경, 복제, 정렬할 수 있고, 스타일은 선택한 개체를 따라갑니다.
- **무제한 실행 취소**와 **작업 기록** 타임라인: 어느 단계로든 돌아가거나, 과거 버전을 새 윈도우로 분기할 수 있습니다.

### 🕶️ 안전하게 가리기
- **모자이크**, **단색 블록**, **지우기**를 사각형이나 타원으로 적용하고, 실시간 미리보기로 확인합니다.
- 가린 부분은 **내보내는 픽셀에 그대로 구워지고 검증됩니다.** 나중에 떼어 낼 수 있는 레이어로 남지 않습니다. 가려진 픽셀이 아직 들어 있는 편집 가능한 문서를 저장하려 하면 개인정보 경고가 나타납니다.

### 📄 PDF
- 여러 쪽짜리 PDF를 열고, 모든 도구로 어느 페이지에든 주석을 달고, PDF로 다시 저장합니다.
- 페이지의 실제 텍스트를 **선택, 복사, 검색**(⌘F, ⌘G / ⇧⌘G)할 수 있습니다.
- **텍스트를 그 자리에서 편집**: 줄을 더블클릭하고 입력하면, 필요한 글자가 있을 때는 해당 페이지의 글꼴로 실제 텍스트로 저장됩니다.
- 클릭할 수 있는 링크, 페이지 이동(⌥↑ / ⌥↓), 암호로 보호된 문서도 지원합니다.

### 🖼️ 보기와 탐색
- **초대형 이미지도 즉시 열립니다.** 색상 관리(내장 ICC 프로필을 sRGB로 변환)를 갖춘, 타일 방식 GPU 렌더링 피라미드를 사용합니다.
- 썸네일 캐시를 쓰는 **폴더 필름 스트립**과 **격자 보기**. PDF도 페이지와 함께 스트립에 나타납니다.
- **애니메이션 GIF, APNG, WebP**는 재생되고 모든 도구로 주석을 달 수 있으며, **비디오**(MP4, MOV, WebM)는 재생과 함께 회전이나 뒤집기도 가능합니다.
- **속성 보기**에서 카메라, 렌즈, 노출, 날짜, GPS 메타데이터를 확인합니다.
- 확대/축소와 이동이 동기화된 상태로 두 이미지를 나란히 **비교**합니다.
- **어떤 이미지에서든 텍스트 복사**(macOS에서는 기기 내 텍스트 인식 사용).

### 🪄 빠른 편집
- 가로세로 비율을 지정하는 **자르기**, **수평 맞추기**, **원근** 보정.
- 90° 또는 원하는 각도로 **회전**, **뒤집기**, **크기 조절**.
- **색상 조정**: 밝기, 대비, 채도, 노출, 색온도.
- 기기 안에서 실행되는 스마트 명령: **배경 제거**(macOS), **2× / 4× 확대**, **캔버스 확장**, **문서 수평 맞추기**, **적목 현상 수정**. 클라우드는 전혀 쓰지 않습니다.

### 💾 파일과 공유
- **PNG, JPEG, WebP, TIFF, BMP, OpenRaster**와 **PDF**로 내보내고, 애니메이션 **GIF / APNG / WebP**도 지원합니다.
- **`.skitchcraft` 편집 가능한 문서**: 나중에 다시 열어도 모든 화살표가 그대로 화살표입니다. 내부는 OpenRaster 파일이라서 다른 앱에서도 볼 수 있습니다.
- 병합된 이미지를 **복사**(⌘C)하거나, 창에서 채팅이나 이메일로 바로 **끌어다 놓거나**, 시스템 **공유** 메뉴를 사용할 수 있습니다.
- **충돌 복구**는 다음에 실행할 때 저장하지 않은 작업을 되살려 주고, 열려 있는 파일이 외부에서 바뀌면 이를 감지합니다.

### 🧭 편의 기능
- 22개 인터페이스 언어: 시스템 언어를 따르거나 설정에서 직접 고를 수 있습니다.
- 라이트 및 다크 테마, 여러 윈도우, 진짜 전체 화면, 유형별로 설정할 수 있는 알림 센터.
- 접근성을 염두에 두고 만들었습니다. 어디서나 키보드로 탐색할 수 있고, 모든 컨트롤에 레이블이 있습니다.

## 다른 앱과 비교

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| 무료 | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| 오픈 소스 | ✅ | — | — | — | ✅ | ✅ |
| 활발한 유지 관리 | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| 화면 캡처 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 화살표, 텍스트, 도형, 형광펜 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 민감한 정보 모자이크 / 블러 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| PDF에 주석 달기 | ✅ | ✅ | — | — | — | — |
| PDF의 텍스트 편집 | ✅ | — | — | — | — | — |
| 이미지에서 텍스트 복사 (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| 필름 스트립과 격자를 갖춘 폴더 뷰어 | ✅ | — | — | — | — | — |
| 애니메이션 GIF 열기 및 주석 달기 | ✅ | — | — | — | — | — |
| 자르기, 회전, 크기 조절, 색상 조정 | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| 스크롤 캡처 | — | — | ✅ | ✅ | — | ✅ |
| 화면 녹화 | — | — | ✅ | — | — | ✅ |

✅ 지원 · ◐ 부분 지원 · — 미지원

¹ Windows용 Skitch는 서비스가 종료되었습니다. ² 무료이며, 유료 라이선스는 선택 사항입니다. ³ 현재는 macOS에서만 가능합니다.

*2026년 11월 기준 각 제품의 공개 문서를 바탕으로 작성했습니다. 잘못된 내용을 발견하셨나요? 이슈를 열어 알려 주세요.*

**아직 목록에 없는 기능:** 스크롤 캡처, 화면 녹화, 클라우드 링크는 로드맵에 있습니다. SkitchCraft는 우선 일상적인 이미지 작업을 오프라인에서 아주 잘 해내는 데 집중합니다.

## SkitchCraft 받기

SkitchCraft는 베타 단계입니다. 테스터는 [skitchcraft.com](https://skitchcraft.com)에서 설치 파일을 받습니다.

| 시스템 | 설치 파일 |
|---|---|
| macOS (Apple 실리콘 및 Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (모든 배포판), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) 또는 Flatpak |

앱은 스스로 업데이트됩니다. 단, Flatpak은 새 `.flatpak` 파일을 기존 파일 위에 설치하세요(`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

몇 분이면 소스에서 직접 빌드할 수도 있습니다([개발](#development) 참고).

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## 키보드 단축키

| 동작 | macOS | Windows / Linux |
|---|---|---|
| 명령 팔레트 | ⌘K | Ctrl+K |
| 영역 / 화면 캡처 | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| 이미지 / 폴더 열기 | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| 이미지 붙여넣기 | ⌘V | Ctrl+V |
| 주석이 달린 이미지 복사 | ⌘C | Ctrl+C |
| 저장 / 다른 이름으로 저장 | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| 편집 가능한 문서 저장 | ⌥⌘S | Ctrl+Alt+S |
| 격자 보기 / 속성 보기 | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| PDF에서 찾기 | ⌘F | Ctrl+F |
| 도구: 선택, 화살표, 텍스트, 도형, 펜, 가리기, 자르기, 측정, 단계 | V A T R P B C M N | V A T R P B C M N |
| 모든 단축키 | ⌘/ | Ctrl+/ |

<details>
<summary><b>알아 두면 좋은 팁과 제한 사항</b></summary>

- **전체 화면**(macOS에서는 ⌃⌘F, 그 외에는 ⌘↩, 초록색 버튼, 윈도우 메뉴): 창이 둥근 모서리나 투명한 띠 없이 화면 전체를 채우고, 나갈 때는 이전 프레임으로 돌아갑니다. 어떤 방법으로 들어가도 동작은 같습니다.
- **알림**은 유형이 정해져 있습니다(저장, 캡처, 클립보드, 편집, 파일 변경, PDF, 공유, 텍스트, 앱, 오류). **설정 ▸ 알림**에는 항상 모든 유형이 나열되며, 각각 토스트로 표시하거나, 음소거(알림 센터에만 남김)하거나, 숨길 수 있습니다. 오류는 음소거할 수는 있지만 숨길 수는 없습니다. 알림 센터(⌥⌘N)는 유형별로 최신순으로 묶어서 보여 주고, 유형마다 지우기 버튼이 있습니다.
- **PDF 텍스트**는 페이지의 실제 텍스트입니다. 드래그해서 선택하고, 단어를 더블클릭하고, 줄을 트리플클릭하고, ⌘A로 페이지의 텍스트를 모두 선택하고, ⌘C로 줄바꿈까지 그대로 복사합니다(선택한 것이 없으면 이미지가 복사됩니다).
- **PDF 텍스트 편집**: 텍스트 도구로 줄을 클릭하거나, 선택한 상태에서 Enter를 누르거나, 오른쪽 클릭 ▸ 텍스트 편집을 선택하세요. 해당 줄이 그 자리에서 바뀌고, 페이지 자체 글꼴에 필요한 글자가 있으면 그 글꼴로, 없으면 가장 가까운 표준 글꼴로 실제 텍스트로 저장됩니다. 제한 사항: 회전된 줄과 오른쪽에서 왼쪽으로 쓰는 줄은 복사할 수는 있지만 편집할 수는 없습니다. 폼 XObject나 Type 3 글꼴 안의 텍스트는 저장할 때 제거되지 않고 덮어씌워집니다. 암호로 보호된 PDF는 저장할 수 없습니다.
- **PDF 찾기와 페이지 이동**: ⌘F를 누르면 모든 페이지를 대상으로 하는 찾기 막대가 열립니다(⌘G / ⇧⌘G로 다음 / 이전 일치 항목, Esc로 닫기. 이미지가 편집된 페이지에는 강조 표시가 그려지지 않습니다). ⌥↑ / ⌥↓ 또는 PageUp / PageDown으로 페이지를 넘기고, 상태 막대에는 'm쪽 중 n쪽' 형식으로 표시되며 페이지 번호를 입력해 이동할 수도 있습니다. 암호로 보호된 PDF는 암호를 물어봅니다.
- **격자 보기**는 ⌘J입니다(PDF에서 ⌘G는 다음 일치 항목 찾기).

</details>

---

<a id="development"></a>
## 개발

SkitchCraft는 [Tauri 2](https://v2.tauri.app/) 앱입니다. Rust 코어(디코딩, 색상 관리, 타일 피라미드, 주석 래스터라이저, PDF 작성기)와 WebGL2 타일 렌더러를 갖춘 React + TypeScript UI로 구성됩니다.

사전 준비: rustup(`rust-toolchain.toml`에 고정된 툴체인은 자동으로 설치됩니다), Node.js 22 이상, GNU make, 그리고 [Tauri 2 플랫폼 요구 사항](https://v2.tauri.app/start/prerequisites/)(macOS에서는 Xcode Command Line Tools, Windows에서는 MSVC Build Tools와 WebView2이며 `make`에는 Git Bash를 사용, Linux에서는 WebKitGTK 4.1과 GTK 3이며 아래 참고).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

README의 스크린샷은 목(mock) 백엔드에서 샘플 이미지를 사용해 UI로부터 생성합니다. [scripts/screenshots](../../scripts/screenshots/README.md)를 참고하세요.

### Linux

Debian 또는 Ubuntu에서는 먼저 시스템 라이브러리를 설치하세요.

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Fedora에서:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Flatpak을 포함한 모든 Linux 설치 파일을 Linux 또는 Mac(Docker 안)에서 빌드하려면:

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle`은 `.deb`, `.rpm`, `.AppImage` 패키지를 빌드합니다. 참고 사항:

- **화면 캡처**는 `PATH`에서 찾은 데스크톱 자체 스크린샷 도구를 사용합니다. `spectacle`(KDE), `gnome-screenshot`(GNOME), `grim` + `slurp`(Sway, Hyprland), X11에서는 `maim`, `scrot` 또는 ImageMagick의 `import`가 해당됩니다. 어떤 도구를 쓰는지는 설정에 표시됩니다. 아무것도 설치되어 있지 않으면 캡처가 꺼집니다.
- **전역 캡처 단축키**는 X11에서만 안정적으로 동작합니다. Wayland에서는 SkitchCraft 창에 포커스가 있을 때만 작동할 수 있으니, 캡처 버튼이나 데스크톱 단축키를 대신 사용하세요.
- 일부 GPU 드라이버(주로 Wayland의 NVIDIA)에서 **창이 하얗게 나올 때**는 `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`로 실행하세요.
- 이모지 도장은 *Noto Color Emoji* 글꼴이 설치되어 있으면 그것을 사용하고, 없으면 함께 들어 있는 아트워크를 사용합니다.
- **Flatpak**: 캡처는 컴퓨터에 설치된 스크린샷 도구를 사용합니다(`flatpak-spawn --host`를 통해). 화면 녹화와 동영상 편집은 GNOME 런타임의 `ffmpeg`를 사용하므로 일부 코덱이 없을 수 있습니다. 실패하면 AppImage, `.deb` 또는 `.rpm`을 사용하세요.

### 저장소 구조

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

### 문서

| 문서 | 용도 |
|---|---|
| [docs/PRD.md](../PRD.md) | 제품 요구 사항과 목표 아키텍처 |
| [docs/decisions.md](../decisions.md) | 엔지니어링 결정 사항과 다시 검토할 시점 |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | ORA 왕복 변환에서 유지되는 것 |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | 모듈 규약(Rust API, IPC, `sc://` 프로토콜) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | 성능 관련 질문, 종료 기준, 벤치마크 절차 |

## 기여하기

버그 신고, 아이디어, 번역, 풀 리퀘스트를 환영합니다. 풀 리퀘스트를 열기 전에 `make check`(포맷, 린트, 타입 검사, 모든 테스트)를 실행해 주세요. 인터페이스 문자열은 `app/src/i18n/locales/`에 있으며, 언어당 파일 하나로 영어 텍스트가 키입니다.

## 크레딧

SkitchCraft는 [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/)(Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg), 그리고 [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) 아트워크(MIT)라는 거인들의 어깨 위에 서 있습니다. 많은 사랑을 받은 주석 앱 Skitch에서 영감을 받았습니다. SkitchCraft는 독립 프로젝트이며 Evernote와 제휴 관계가 아니고 승인을 받지도 않았습니다. Skitch는 해당 소유자의 상표입니다.

## 라이선스

SkitchCraft는 [MIT 라이선스](../../LICENSE)로 배포됩니다. 함께 포함된 그래픽은 각자의 라이선스를 따릅니다: [Fluent Emoji](../../assets/emoji/LICENSE)(MIT), [Fluent UI System Icons](../../assets/icons/LICENSE)(MIT), [Community Sans](../../assets/fonts/OFL.txt)(SIL Open Font License 1.1)와 웹사이트의 [Gabarito 글꼴](../../site/public/fonts/OFL.txt)(SIL Open Font License 1.1).
