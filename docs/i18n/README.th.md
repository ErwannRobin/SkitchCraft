<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="ไอคอน SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**วิธีที่เร็ว ฟรี และโอเพนซอร์ส ในการอธิบายทุกเรื่องด้วยภาพเพียงภาพเดียว**<br>
จับภาพหน้าจอ ใส่ลูกศร ปิดบังข้อมูลส่วนตัว ใส่หมายเหตุลงใน PDF แล้วไปทำงานต่อได้เลย ใช้ได้บน macOS, Windows และ Linux

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · **ไทย** · [Українська](README.uk.md)

<img src="../screenshots/th/hero.png" alt="SkitchCraft กำลังใส่หมายเหตุลงบนภาพหน้าจอแดชบอร์ด: ลูกศร คำบรรยายภาพ ไฮไลต์ ตราประทับ และที่อยู่อีเมลที่ถูกทำโมเสก" width="100%">

</div>

---

## ทำไมต้อง SkitchCraft?

ส่วนใหญ่แล้วคุณไม่ได้ต้องการโปรแกรมแต่งภาพ สิ่งที่ต้องการคือ**ชี้ให้ใครสักคนดูอะไรบางอย่าง** เช่น บั๊กบนหน้าเว็บ ปุ่มที่ต้องกด ข้อความในสัญญาที่ต้องแก้ หรือรูปที่คุณเลือกไว้ SkitchCraft สร้างมาเพื่อช่วงเวลานั้นโดยเฉพาะ

- ⚡ **เร็วทันใจ** เปิดได้ในพริบตา และยังลื่นไหลแม้กับภาพขนาด 200 เมกะพิกเซล ด้วยเอนจิน Rust และตัวเรนเดอร์ไทล์บน GPU
- 🎯 **เข้าใจง่าย** แถบเครื่องมือเพียงแถบเดียว ลูกศรใหญ่ใช้งานง่าย ไม่มีแผงเลเยอร์ให้ต้องเรียนรู้ ถ้าเคยใช้ Skitch คุณก็ใช้เป็นแล้ว
- 🔒 **เป็นส่วนตัว** ทุกอย่างเกิดขึ้นในคอมพิวเตอร์ของคุณ ไม่ต้องมีบัญชี ไม่ต้องอัปโหลด ไม่ต้องสมัครสมาชิก ส่วนที่ปิดบังจะถูกฝังลงในพิกเซลและตรวจสอบซ้ำตอนส่งออก
- 📄 **มากกว่าภาพหน้าจอ** ใส่หมายเหตุลงใน PDF แก้คำผิดในข้อความของ PDF เอง เปิดดูทั้งโฟลเดอร์ เปรียบเทียบภาพสองภาพ และแก้ไขภาพได้อย่างรวดเร็ว
- 🌍 **ใช้ได้ทุกที่** แอปที่ให้ความรู้สึกเป็นเนทีฟบน macOS, Windows และ Linux รองรับ 22 ภาษา
- 💸 **ฟรีและโอเพนซอร์ส** ตลอดไป

## ชมภาพรวม

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="การใส่หมายเหตุบนภาพทิวทัศน์ในธีมมืด โดยเปิดแผงสติกเกอร์และตราประทับอยู่"><br>
<b>ใส่หมายเหตุได้ทุกอย่าง</b> ลูกศร (ตรงหรือโค้ง) ข้อความ สี่เหลี่ยม วงรี ปากกาและปากกาเน้นข้อความ ลำดับขั้นตอน ตราประทับ และสติกเกอร์อีโมจิ ทุกชิ้นมีขอบสีตัดกัน จึงอ่านชัดบนพื้นหลังใดก็ได้ มีธีมสว่างและธีมมืด
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="PDF สองหน้าที่เปิดอยู่ พร้อมผลการค้นหาที่ไฮไลต์ไว้และแถบหน้า"><br>
<b>PDF แบบจัดเต็ม</b> เปิด ใส่หมายเหตุ และบันทึก PDF ได้ด้วยเครื่องมือทุกอย่าง เลือกและคัดลอกข้อความจริง ค้นหา กดลิงก์ และแก้ไขข้อความทีละบรรทัดได้ในที่เดิม โดยบันทึกเป็นข้อความจริงด้วยฟอนต์เดิมของหน้านั้น
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="โฟลเดอร์ที่มีรูปภาพและ PDF ในมุมมองตาราง"><br>
<b>โปรแกรมดูภาพตัวจริง</b> เปิดเป็นโฟลเดอร์ ไม่ต้องมี "คลังภาพ" เลื่อนดูภาพด้วยแถบฟิล์ม สลับเป็นตาราง (⌘J) เรียงตามชื่อ วันที่ ขนาด หรือมิติ อ่านข้อมูล EXIF และ GPS และเปรียบเทียบภาพสองภาพเคียงข้างกัน
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="ชุดคำสั่งที่เปิดทับภาพซึ่งใส่หมายเหตุไว้แล้ว"><br>
<b>คีย์บอร์ดมาก่อน</b> ทุกการทำงานอยู่ห่างแค่ ⌘K ในชุดคำสั่ง ทุกเครื่องมือมีทางลัดตัวอักษรเดียว และปุ่มต่าง ๆ แสดงทางลัดให้เห็นได้ระหว่างที่คุณกำลังเรียนรู้
</td>
</tr>
</table>

## ฟีเจอร์

### 📸 จับภาพ
- **พื้นที่ หน้าต่าง หรือเต็มหน้าจอ** พร้อมทางลัดส่วนกลาง (⇧⌘2 พื้นที่, ⇧⌘1 หน้าจอ) ที่ใช้ได้แม้ SkitchCraft ทำงานอยู่เบื้องหลัง
- **วาง**ภาพจากคลิปบอร์ด (⌘V) หรือ**ลากไฟล์มาวาง**บนหน้าต่าง
- Linux: ใช้เครื่องมือจับภาพหน้าจอของเดสก์ท็อปคุณเอง (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…)

### ✏️ ใส่หมายเหตุ
- **ลูกศร** ตรงหรือโค้ง พร้อมหัวลูกศรเรียวแหลมสไตล์ Skitch
- **ข้อความ**ที่มีขอบเรืองแสงอัตโนมัติ จึงอ่านง่ายแม้บนภาพที่ลายตา
- **รูปทรง**: สี่เหลี่ยม (มุมมนหรือไม่ก็ได้) และวงรี แบบมีเส้นขอบหรือเติมสี
- **ปากกาและปากกาเน้นข้อความ** รวมถึง**ลำดับขั้นตอน** (1, 2, 3…) สำหรับสอนทำ
- **สปอตไลต์** ทำให้ทุกอย่างมืดลง ยกเว้นพื้นที่หนึ่งหรือหลายพื้นที่ (สี่เหลี่ยมหรือวงรี) ปรับความมืดได้
- **แว่นขยาย** (โหมดขั้นสูง) สี่เหลี่ยมหรือวงรีที่แสดงสิ่งที่อยู่ด้านหลังแบบขยาย (1.5× ถึง 6×)
- **วัด** (โหมดขั้นสูง) ลากเพื่อวัดระยะเป็นพิกเซล หรือคลิกที่รายการเพื่อวัดความกว้างและความสูง (หาขอบให้อัตโนมัติ) แสดงเป็นพิกเซลเชิงตรรกะด้วยสำหรับภาพจับจอ Retina ประทับค่าที่วัดลงบนภาพเป็นลูกศรบอกขนาดได้
- **ตราประทับ**: อนุมัติ, ปฏิเสธ, คำเตือน, ข้อมูล, ประกาศ, ชอบ, ลับ, พักไว้ แก้ไขป้ายกำกับได้
- **สติกเกอร์อีโมจิ**จากแผงที่ค้นหาได้
- ย้าย ปรับขนาด หมุน เปลี่ยนสี ทำซ้ำ และจัดเรียงวัตถุใดก็ได้ สไตล์จะตามสิ่งที่คุณเลือก
- **เลิกทำได้ไม่จำกัด** พร้อมไทม์ไลน์**ประวัติการทำงาน** ย้อนกลับไปยังขั้นตอนไหนก็ได้ หรือแตกเวอร์ชันในอดีตออกเป็นหน้าต่างใหม่

### 🕶️ ปิดบังอย่างปลอดภัย
- **โมเสก** **บล็อกสีทึบ** หรือ**ลบ** ในรูปสี่เหลี่ยมหรือวงรี พร้อมตัวอย่างแบบเรียลไทม์
- ส่วนที่ปิดบังจะ**ถูกฝังลงในพิกเซลที่ส่งออกและผ่านการตรวจสอบ** ไม่ถูกทิ้งไว้เป็นเลเยอร์ที่ลบออกได้ หากบันทึกเอกสารที่แก้ไขได้ซึ่งยังมีพิกเซลที่ซ่อนอยู่ จะมีคำเตือนเรื่องความเป็นส่วนตัวขึ้นมา

### 📄 PDF
- เปิด PDF หลายหน้า ใส่หมายเหตุหน้าใดก็ได้ด้วยเครื่องมือทุกอย่าง แล้วบันทึกกลับเป็น PDF
- **เลือก คัดลอก และค้นหา**ข้อความจริงของหน้า (⌘F, ⌘G / ⇧⌘G)
- **แก้ไขข้อความในที่เดิม**: ดับเบิลคลิกที่บรรทัด พิมพ์ แล้วบันทึกเป็นข้อความจริง ด้วยฟอนต์เดิมของหน้านั้นหากมีตัวอักษรที่ต้องใช้
- ลิงก์ที่กดได้ การเลื่อนหน้า (⌥↑ / ⌥↓) และเอกสารที่ป้องกันด้วยรหัสผ่าน

### 🖼️ ดูและเรียกดู
- **เปิดภาพขนาดมหึมาได้ทันที**: พีระมิดไทล์ที่เรนเดอร์ด้วย GPU พร้อมการจัดการสี (โปรไฟล์ ICC ที่ฝังมาจะถูกแปลงเป็น sRGB)
- **แถบฟิล์มของโฟลเดอร์**และ**มุมมองตาราง** พร้อมแคชภาพตัวอย่าง PDF ก็แสดงในแถบพร้อมหน้าต่าง ๆ ด้วย
- **GIF แบบเคลื่อนไหว, APNG และ WebP** เล่นได้และใส่หมายเหตุได้ด้วยเครื่องมือทุกอย่าง ส่วน**วิดีโอ** (MP4, MOV, WebM) เล่นได้ และหมุนหรือพลิกได้
- **ตัวตรวจสอบ**แสดงข้อมูลกล้อง เลนส์ การรับแสง วันที่ และ GPS
- **เปรียบเทียบ**ภาพสองภาพเคียงข้างกัน โดยซูมและเลื่อนไปพร้อมกัน
- **คัดลอกข้อความจากภาพใดก็ได้** (บน macOS ผ่านการรู้จำข้อความบนเครื่อง)

### 🪄 แก้ไขด่วน
- **ครอป**ตามอัตราส่วน พร้อมการ**ปรับให้ตรง**และแก้**มุมมอง**
- **หมุน** 90° หรือมุมใดก็ได้ **พลิก** และ**ปรับขนาด**
- **ปรับสี**: ความสว่าง คอนทราสต์ ความอิ่มตัว การรับแสง อุณหภูมิสี
- คำสั่งอัจฉริยะบนเครื่อง: **ลบพื้นหลัง** (macOS), **ขยายภาพ 2× / 4×**, **ขยายผืนผ้าใบ**, **ปรับเอกสารให้ตรง**, **แก้ตาแดง** ไม่ต้องพึ่งคลาวด์เลย

### 💾 ไฟล์และการแชร์
- ส่งออกเป็น **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** และ **PDF** รวมถึง **GIF / APNG / WebP** แบบเคลื่อนไหว
- **เอกสารที่แก้ไขได้ `.skitchcraft`**: เปิดใหม่ภายหลังได้ ลูกศรทุกอันยังคงเป็นลูกศร ข้างในเป็นไฟล์ OpenRaster แอปอื่นจึงยังเปิดดูได้
- **คัดลอก**ภาพที่รวมเลเยอร์แล้ว (⌘C) **ลาก**ออกจากหน้าต่างไปใส่ในแชตหรืออีเมลได้ทันที หรือใช้เมนู**แชร์**ของระบบ
- **การกู้คืนจากการแครช**จะนำงานที่ยังไม่ได้บันทึกกลับมาให้ในการเปิดแอปครั้งถัดไป และตรวจพบเมื่อไฟล์ที่เปิดอยู่ถูกเปลี่ยนจากภายนอก

### 🧭 ความสะดวกสบาย
- 22 ภาษาของอินเทอร์เฟซ ตามระบบของคุณหรือเลือกเองในการตั้งค่า
- ธีมสว่างและมืด หลายหน้าต่าง โหมดเต็มหน้าจอจริง ศูนย์การแจ้งเตือนที่ตั้งค่าแยกตามประเภทได้
- สร้างโดยคำนึงถึงการเข้าถึง: ใช้คีย์บอร์ดนำทางได้ทุกที่ และตัวควบคุมทุกอย่างมีป้ายกำกับ

## เปรียบเทียบกับโปรแกรมอื่น

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| ฟรี | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| โอเพนซอร์ส | ✅ | — | — | — | ✅ | ✅ |
| ยังได้รับการดูแลอย่างต่อเนื่อง | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| จับภาพหน้าจอ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| ลูกศร ข้อความ รูปทรง ปากกาเน้นข้อความ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| ทำโมเสก / เบลอข้อมูลสำคัญ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| ใส่หมายเหตุลงใน PDF | ✅ | ✅ | — | — | — | — |
| แก้ไขข้อความของ PDF | ✅ | — | — | — | — | — |
| คัดลอกข้อความจากภาพ (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| ตัวดูโฟลเดอร์พร้อมแถบฟิล์มและตาราง | ✅ | — | — | — | — | — |
| เปิดและใส่หมายเหตุลงใน GIF เคลื่อนไหว | ✅ | — | — | — | — | — |
| ครอป หมุน ปรับขนาด ปรับสี | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| จับภาพแบบเลื่อน | — | — | ✅ | ✅ | — | ✅ |
| บันทึกหน้าจอ | — | — | ✅ | — | — | ✅ |

✅ มี · ◐ มีบางส่วน · — ไม่มี

¹ Skitch สำหรับ Windows เลิกพัฒนาแล้ว ² ใช้ฟรี และมีใบอนุญาตแบบเสียเงินให้เลือกซื้อเพิ่ม ³ ตอนนี้ใช้ได้เฉพาะ macOS

*อ้างอิงจากเอกสารสาธารณะของแต่ละผลิตภัณฑ์ ณ เดือนพฤศจิกายน 2026 พบข้อผิดพลาดหรือไม่? โปรดเปิด issue*

**ยังไม่มีในรายการ:** การจับภาพแบบเลื่อน การบันทึกหน้าจอ และลิงก์คลาวด์อยู่ในแผนงานแล้ว SkitchCraft เน้นทำงานภาพที่ใช้ทุกวันให้ดีเยี่ยมก่อน และทำได้แบบออฟไลน์

## ดาวน์โหลด SkitchCraft

SkitchCraft อยู่ในช่วงเบต้า ผู้ทดสอบดาวน์โหลดตัวติดตั้งได้ที่ [skitchcraft.com](https://skitchcraft.com):

| ระบบ | ตัวติดตั้ง |
|---|---|
| macOS (Apple silicon และ Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (ทุกดิสทริบิวชัน), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) หรือ Flatpak |

แอปอัปเดตตัวเองได้ ยกเว้น Flatpak: ให้ติดตั้งไฟล์ `.flatpak` ใหม่ทับไฟล์เดิม (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`)

คุณยังสามารถบิลด์จากซอร์สโค้ดได้ภายในไม่กี่นาที (ดู [การพัฒนา](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## ทางลัดคีย์บอร์ด

| การทำงาน | macOS | Windows / Linux |
|---|---|---|
| ชุดคำสั่ง | ⌘K | Ctrl+K |
| จับภาพพื้นที่ / หน้าจอ | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| เปิดภาพ / โฟลเดอร์ | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| วางภาพ | ⌘V | Ctrl+V |
| คัดลอกภาพที่ใส่หมายเหตุแล้ว | ⌘C | Ctrl+C |
| บันทึก / บันทึกเป็น | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| บันทึกเอกสารที่แก้ไขได้ | ⌥⌘S | Ctrl+Alt+S |
| มุมมองตาราง / ตัวตรวจสอบ | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| ค้นหาใน PDF | ⌘F | Ctrl+F |
| เครื่องมือ: เลือก ลูกศร ข้อความ รูปทรง ปากกา ปิดบัง ครอป วัด ขั้นตอน | V A T R P B C M N | V A T R P B C M N |
| ทางลัดทั้งหมด | ⌘/ | Ctrl+/ |

<details>
<summary><b>เคล็ดลับและข้อจำกัดที่ควรรู้</b></summary>

- **เต็มหน้าจอ** (⌃⌘F บน macOS, ⌘↩ บนระบบอื่น, ปุ่มสีเขียว, เมนูหน้าต่าง): หน้าต่างจะเต็มทั้งหน้าจอโดยไม่มีมุมมนหรือแถบโปร่งใส และกลับไปยังกรอบเดิมเมื่อออกจากโหมด ทำงานเหมือนกันไม่ว่าจะเข้าด้วยวิธีใด
- **การแจ้งเตือน**มีรายการประเภทที่แน่นอน (บันทึก, จับภาพ, คลิปบอร์ด, แก้ไข, ไฟล์เปลี่ยนแปลง, PDF, แชร์, ข้อความ, แอป, ข้อผิดพลาด) **การตั้งค่า ▸ การแจ้งเตือน**จะแสดงครบทุกประเภทเสมอ แต่ละประเภทเลือกได้ว่าจะแสดงเป็นทอสต์ ปิดเสียง (เก็บไว้ในศูนย์การแจ้งเตือนเท่านั้น) หรือซ่อน ข้อผิดพลาดปิดเสียงได้แต่ซ่อนไม่ได้ ศูนย์การแจ้งเตือน (⌥⌘N) จัดกลุ่มตามประเภท เรียงจากใหม่สุด และมีปุ่มล้างสำหรับแต่ละประเภท
- **ข้อความใน PDF** คือข้อความจริงของหน้า ลากเพื่อเลือก ดับเบิลคลิกเพื่อเลือกคำ ทริปเปิลคลิกเพื่อเลือกบรรทัด ⌘A เลือกข้อความทั้งหน้า ⌘C คัดลอกพร้อมการขึ้นบรรทัดใหม่ (ถ้าไม่ได้เลือกอะไร จะคัดลอกเป็นภาพ)
- **การแก้ไขข้อความใน PDF**: ใช้เครื่องมือข้อความคลิกที่บรรทัด หรือกด Enter ขณะเลือกอยู่ หรือคลิกขวา ▸ แก้ไขข้อความ บรรทัดนั้นจะถูกแก้ในที่เดิมและบันทึกเป็นข้อความจริงด้วยฟอนต์เดิมของหน้าหากมีตัวอักษรที่ต้องใช้ ไม่เช่นนั้นจะใช้ฟอนต์มาตรฐานที่ใกล้เคียงที่สุด ข้อจำกัด: บรรทัดที่หมุนหรือเขียนจากขวาไปซ้ายคัดลอกได้แต่แก้ไขไม่ได้ ข้อความใน form XObject หรือฟอนต์ Type 3 จะถูกปิดทับแทนการลบออกเมื่อบันทึก และไม่รองรับการบันทึก PDF ที่ป้องกันด้วยรหัสผ่าน
- **การค้นหาและหน้าใน PDF**: ⌘F เปิดแถบค้นหาที่ครอบคลุมทุกหน้า (⌘G / ⇧⌘G ไปยังผลลัพธ์ถัดไป / ก่อนหน้า, Esc เพื่อปิด ไฮไลต์จะไม่ถูกวาดบนหน้าที่ภาพถูกแก้ไขแล้ว) ⌥↑ / ⌥↓ หรือ PageUp / PageDown เปลี่ยนหน้า แถบสถานะแสดง "หน้า n จาก m" และพิมพ์เลขหน้าเพื่อข้ามไปได้ PDF ที่ป้องกันด้วยรหัสผ่านจะถามรหัสผ่าน
- **มุมมองตาราง**คือ ⌘J (⌘G ค้นหาผลลัพธ์ถัดไปใน PDF)

</details>

---

<a id="development"></a>
## การพัฒนา

SkitchCraft เป็นแอป [Tauri 2](https://v2.tauri.app/): แกนหลักเขียนด้วย Rust (ถอดรหัสภาพ การจัดการสี พีระมิดไทล์ ตัวแรสเตอร์ไรซ์หมายเหตุ ตัวเขียน PDF) และส่วนติดต่อผู้ใช้ด้วย React + TypeScript พร้อมตัวเรนเดอร์ไทล์ WebGL2

สิ่งที่ต้องมี: rustup (ชุดเครื่องมือที่กำหนดไว้ใน `rust-toolchain.toml` จะติดตั้งเอง), Node.js 22+, GNU make และ[ข้อกำหนดเบื้องต้นของ Tauri 2 ตามแพลตฟอร์ม](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools บน macOS; MSVC Build Tools และ WebView2 บน Windows โดยใช้ Git Bash สำหรับ `make`; WebKitGTK 4.1 และ GTK 3 บน Linux ดูด้านล่าง)

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

ภาพหน้าจอใน README สร้างจากส่วนติดต่อผู้ใช้บนแบ็กเอนด์จำลองด้วยภาพตัวอย่าง ดู [scripts/screenshots](../../scripts/screenshots/README.md)

### Linux

บน Debian หรือ Ubuntu ให้ติดตั้งไลบรารีของระบบก่อน:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

บน Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

หากต้องการบิลด์ตัวติดตั้ง Linux ทั้งหมด รวมถึง Flatpak บน Linux หรือบน Mac (ใน Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` จะสร้างแพ็กเกจ `.deb`, `.rpm` และ `.AppImage` ข้อควรทราบ:

- **การจับภาพหน้าจอ**ใช้เครื่องมือจับภาพของเดสก์ท็อป ซึ่งหาได้จาก `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) หรือบน X11 ใช้ `maim`, `scrot` หรือ `import` ของ ImageMagick หน้าการตั้งค่าจะแสดงว่าใช้ตัวไหนอยู่ หากไม่ได้ติดตั้งเลย การจับภาพจะถูกปิด
- **ทางลัดจับภาพส่วนกลาง**ใช้งานได้น่าเชื่อถือบน X11 เท่านั้น บน Wayland อาจทำงานได้เฉพาะเมื่อหน้าต่าง SkitchCraft อยู่ในโฟกัส ให้ใช้ปุ่มจับภาพหรือทางลัดของเดสก์ท็อปแทน
- **หน้าต่างว่างเปล่า**บนไดรเวอร์ GPU บางรุ่น (มักเป็น NVIDIA บน Wayland): เริ่มด้วย `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`
- ตราประทับอีโมจิใช้ฟอนต์ *Noto Color Emoji* หากติดตั้งไว้ ไม่เช่นนั้นจะใช้งานภาพที่มากับแอป
- **Flatpak**: การจับภาพใช้เครื่องมือจับภาพหน้าจอที่ติดตั้งอยู่ในคอมพิวเตอร์ (ผ่าน `flatpak-spawn --host`) การบันทึกหน้าจอและการตัดต่อวิดีโอใช้ `ffmpeg` ของรันไทม์ GNOME ซึ่งอาจไม่มีโคเดกบางตัว หากใช้ไม่ได้ ให้ใช้ AppImage, `.deb` หรือ `.rpm`

### โครงสร้างรีโพสิทอรี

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

### เอกสาร

| เอกสาร | วัตถุประสงค์ |
|---|---|
| [docs/PRD.md](../PRD.md) | ความต้องการของผลิตภัณฑ์และสถาปัตยกรรมเป้าหมาย |
| [docs/decisions.md](../decisions.md) | การตัดสินใจทางวิศวกรรม และเวลาที่ควรกลับมาทบทวน |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | สิ่งที่คงอยู่หลังการแปลงไปกลับผ่าน ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | สัญญาของแต่ละโมดูล (Rust API, IPC, โปรโตคอล `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | คำถามด้านประสิทธิภาพ เกณฑ์การผ่าน และขั้นตอนการทดสอบเปรียบเทียบ |

## การมีส่วนร่วม

ยินดีรับรายงานบั๊ก ไอเดีย งานแปล และ pull request ก่อนเปิด pull request ให้รัน `make check` (การจัดรูปแบบ lint การตรวจชนิดข้อมูล และการทดสอบทั้งหมด) สตริงของอินเทอร์เฟซอยู่ใน `app/src/i18n/locales/` หนึ่งไฟล์ต่อหนึ่งภาษา โดยใช้ข้อความภาษาอังกฤษเป็นคีย์

## เครดิต

SkitchCraft ต่อยอดจากผลงานของ [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) และงานภาพ [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT) ได้แรงบันดาลใจจาก Skitch แอปใส่หมายเหตุที่หลายคนรัก SkitchCraft เป็นโปรเจกต์อิสระ ไม่มีส่วนเกี่ยวข้องหรือได้รับการรับรองจาก Evernote Skitch เป็นเครื่องหมายการค้าของเจ้าของ

## สัญญาอนุญาต

SkitchCraft เผยแพร่ภายใต้[สัญญาอนุญาต MIT](../../LICENSE) ส่วนงานกราฟิกที่รวมมาด้วยใช้สัญญาอนุญาตของตนเอง ได้แก่ [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) และ[ฟอนต์ Gabarito](../../site/public/fonts/OFL.txt) ของเว็บไซต์ (SIL Open Font License 1.1)
