# Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV

**สถานะ**
- เฟส 1a (R05.106 ตารางบาร์โค้ด): ใช้จริงตั้งแต่ 27 ธ.ค. 2026 (Task `StockAgentR05` 07:00 · `BOT05106` ยังรันเป็นตัวสำรอง)
- เฟส 2 (R01.102 ยอดคงเหลือ): อยู่[ช่วงเทียบ](#r01102-ยอดคงเหลือ-เฟส-2)กับฐานข้อมูลจริง ยังไม่ได้ใช้จริง (เทียบผ่านครั้งแรก 27 ธ.ค. 2026)

รันบน BIGYAMAINPC (เครื่องที่มี SQL Server ของ ProMaxx)

## ทำงานอย่างไร

```
MSSQL ของ ProMaxx (บัญชี stock_readonly อ่านอย่างเดียว)
  → stock_agent.py : SELECT ตามรายงาน R05.106 → เรียงแถว → เขียน out\R05.106.CSV
  → ../auto-r05/auto_r05_import.py --folder out  (บอทเดิม ด่านกันข้อมูลพังครบ) → Firestore global_r05
  → (ตั้ง R05_COPY_FOLDER ไว้) วาง out\R05.106.CSV ที่โฟลเดอร์นั้นให้ระบบอื่นอ่าน เช่น AninMasterLocation
  → Telegram: ✅ หรือ ❌ ทุกครั้ง
```

R01.102 เดินแบบเดียวกัน: `SELECT` → `out\Allstock.csv` → `../auto-r01/auto_r01_import.py --folder out --no-export` (ไม่คลิกหน้าจอ) → `{WH,SRC,KKL,SSS}_r01`

ตัวบอทเดิมไม่ถูกแก้ กติกาแปลงข้อมูลจึงอยู่ที่เดิมที่เดียว และยังอัป CSV สำรองผ่านเว็บได้เหมือนเดิม

## ติดตั้งบน BIGYAMAINPC (ทำครั้งเดียว)

### 1. สร้างบัญชี SQL อ่านอย่างเดียว

เปิด SSMS ล็อกอินด้วยบัญชีผู้ดูแล แล้วเปิด `create_stock_readonly.sql`
1. ไฮไลต์เฉพาะ **ขั้นที่ 0** แล้วกด F5 ต้องเห็น 17 ตาราง และ `schema_name` เป็น `dbo` ทั้งหมด
2. ใส่รหัสที่บรรทัด `@password` แล้วกด F5 ทั้งไฟล์ (ถ้าลืมใส่ สคริปต์จะไม่สร้างบัญชี) · ปิดไฟล์โดย **ไม่บันทึก** (repo สาธารณะ)

มีบัญชีแล้ว (ติดตั้งเฟส 1a ไปแล้ว) ไม่ต้องใส่รหัส กด F5 ทั้งไฟล์ได้เลย ขั้นที่ 1 จะขึ้นว่ามีบัญชีแล้วและข้ามไป

### 2. ก๊อปไฟล์

ดาวน์โหลด ZIP ของบรานช์ `main` จาก GitHub แล้วก๊อปไปไว้ที่ใหม่:

```
C:\Users\AninMainPC\Automation\stock-agent\
    agent\       ← โฟลเดอร์นี้
    auto-r05\    ← รุ่นใน repo (agent เรียกตัวนี้)
    auto-r01\    ← ก๊อปแค่ auto_r01_import.py (ไม่ต้องก๊อป bot-export)
```

ก๊อปรุ่นใหม่ทับได้ ไฟล์ `.env` ของคุณไม่อยู่ใน ZIP จึงไม่ถูกทับ
บนเครื่องมี `Automation\auto-r05` อีกชุดที่ `BOT05106` เรียกใช้อยู่ ไม่ต้องแตะ (คนละชุดกับใน `stock-agent`)

### 3. ติดตั้ง pyodbc

Python บนเครื่องนี้ติดตั้งแบบเฉพาะผู้ใช้ (`...\AppData\Local\Programs\Python\Python313`) คำสั่ง `py` ชี้ตัวนี้ (ดูด้วย `py -0p`)

```powershell
cd C:\Users\AninMainPC\Automation\stock-agent\agent
py -m pip install -r requirements.txt
py -c "import pyodbc; print(pyodbc.version, pyodbc.drivers())"
```

บรรทัดสุดท้ายต้องเห็น `ODBC Driver 17 for SQL Server` ในรายการ

### 4. สร้าง `.env`

คัดลอก `.env.example` เป็น `.env` แล้วใส่รหัส SQL ที่ตั้งในข้อ 1 กับ Telegram token/chat id (ใช้ของ BOT16104 ได้)

### 5. ตรวจ

```powershell
py .\stock_agent.py check
py .\stock_agent.py notify-test
```

`check` ต้องจบด้วย `ผลตรวจ: ผ่านทั้งหมด` (อ่านทุกตารางได้ และ **เขียนไม่ได้**) · `notify-test` ต้องมีข้อความเข้าแชท

แล้วลองผ่าน `.bat` (ตัวที่ Task จะเรียก) เพื่อยืนยันว่าหา Python เจอ · ผลไม่ขึ้นจอ ต้องดูใน log:

```powershell
.\run_stock_agent.bat check
Get-Content .\stock_agent.log -Tail 20 -Encoding UTF8
```

ต้องเห็น `using "C:\Users\AninMainPC\AppData\Local\Programs\Python\Python313\python.exe"` และ `ผลตรวจ: ผ่านทั้งหมด`

## ช่วงทดลอง: เทียบผลก่อนใช้จริง

CSV ของ ProMaxx ที่ใช้เทียบคือ `Desktop\run-upload-stock\R05.106.CSV` ที่ `BOT05106` export ราว 07:55
ลองเองครั้งแรกหลังเวลานั้น:

```powershell
py .\stock_agent.py r05 --compare
```

คำสั่งนี้ **ไม่เขียน Firestore** · ส่งผลเข้า Telegram และเขียนรายละเอียดที่ `out\compare-*.txt`

ตั้งให้เทียบทุกวัน 08:15 (หลัง `BOT05106`):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r05 --compare" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "08:15"
$S = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
       -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 20)
Register-ScheduledTask -TaskName "StockAgentR05" -Action $A -Trigger $T -Settings $S `
       -Description "Stock agent: R05 จาก MSSQL (ช่วงเทียบ)" -Force
```

**เกณฑ์ผ่าน (ติดกัน 3 วัน):** ข้อความ Telegram ต้องมีทั้งสองอย่าง
- `ตรงกันทุกบาร์โค้ด · ลำดับแถวตรงกัน`
- `✅ เนื้อหาเหมือนเดิมทุกไบต์` = ผลจาก MSSQL เท่ากับที่ `BOT05106` เขียนขึ้น Firestore ตอน 07:55

ถ้าขึ้น ⚠️ ให้เปิดไฟล์ `out\compare-*.txt` · ความต่างที่ปกติได้คือมีคนแก้สินค้าใน ProMaxx หลังเวลาของไฟล์ CSV
ความต่างอื่น หรือไม่มีบรรทัด `เนื้อหาเหมือนเดิม` ให้ส่งข้อความนั้นมาตรวจก่อนสลับ

## สลับใช้จริง (หลังผ่านเกณฑ์)

ตอนนี้ `BOT05106` ทำ 3 อย่างต่อกันราว 07:55 (ดูได้ใน `promaxx-bot\logs\bot.log`):

1. export `R05.106.CSV` ลง `Desktop\run-upload-stock`
2. อัป Supabase ให้โปรเจกต์ `anin_sale_support`
3. เรียก `C:\Users\AninMainPC\Automation\auto-r05\run_auto_r05.bat` เขียน Firestore

การสลับคือให้ agent เขียนก่อน แล้ว**ปล่อย `BOT05106` ไว้เป็นตัวสำรองอัตโนมัติ** (ไม่ต้องแก้บอท):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r05" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:00"
Set-ScheduledTask -TaskName "StockAgentR05" -Action $A -Trigger $T
```

ผลในแต่ละวัน: agent เขียนตอน 07:00 · ตอน 07:55 ข้อมูลเท่ากันจึงไม่เขียนซ้ำ · ถ้า agent ล้ม `BOT05106` อัปจาก CSV ให้เอง

**ย้อนกลับ:** `Disable-ScheduledTask -TaskName "StockAgentR05"` (ของเดิมทำงานต่อเหมือนไม่เคยมี agent)

## R01.102 ยอดคงเหลือ (เฟส 2)

ตอนนี้ Task `AutoR01-CycleCount` (07:30) สั่งบอทคลิก ProMaxx ส่งออก `Allstock.CSV` แล้วเขียน `{สาขา}_r01` ราว 07:31
agent ทำแทนได้โดยดึงจากฐานข้อมูลตรง แล้วให้บอท `auto-r01` ตัวเดิมตรวจและเขียน

กติกาตอนใช้จริง (`r01`):

| สถานการณ์ | agent ทำ | Telegram |
|---|---|---|
| ยังไม่มี R01 ของวันนี้ และก่อน 08:00 | ดึงและเขียนครบ 4 สาขา | ✅ หรือ ❌ |
| มี R01 ของวันนี้ครบแล้ว (บอทเดิมหรือ IT อัป) | ไม่เขียนทับ (exit 0) | ⏭️ |
| มีบางสาขา | ไม่เขียนเลย ให้ IT อัปสาขาที่ขาดเอง (exit 4) | ❌ |
| เลย 08:00 แล้วยังไม่มี | ไม่เขียน ให้ IT ตัดสินใจ (exit 4) | ❌ |

### ช่วงเทียบ (ยังไม่เขียนอะไร)

รันสคริปต์ SQL ข้อ 1 และอัปเดตโค้ด (หัวข้อ [อัปเดตโค้ด](#อัปเดตโค้ดบน-bigyamainpc)) แล้วลองหลังบอทเดิมเขียนเสร็จ (07:35 เป็นต้นไป):

```powershell
cd C:\Users\AninMainPC\Automation\stock-agent\agent
py .\stock_agent.py r01 --compare
```

คำสั่งนี้อ่าน `{สาขา}_r01` ที่บอทเดิมเขียนเช้านี้ ดึงยอดจาก MSSQL แล้วเทียบรายสินค้า (ไม่เทียบกับ `Allstock.CSV` เพราะบอทอื่นอาจเขียนทับ)
ยอดต่างกันได้ถ้ามีการเคลื่อนไหวระหว่างสองรอบ จึงแยกให้ว่า
ใบถือว่ามีผลต่อยอดตอน**อนุมัติ** ใบลงวันที่ย้อนหลังที่อนุมัติหลังบอทเดิมจึงนับเป็นเคลื่อนไหว (สคริปต์ SQL ให้อ่าน `DATEAPPROVE` ไว้แล้ว)

| ในข้อความ | หมายความว่า | ต้องทำอะไร |
|---|---|---|
| เคลื่อนไหวหลังบอทเดิม | มีใบที่อนุมัติหลังบอทเดิมรัน ยอดตรงกับใบเหล่านั้นพอดี | ไม่ต้อง |
| เอกสารลงวันที่ล่วงหน้า | ProMaxx น่าจะนับ "ถึงวันนี้" แต่ agent นับทุกวันที่ | ส่งไฟล์รายละเอียดมา ต้องแก้ SQL |
| อธิบายไม่ได้ / ธง nc ต่าง | ดึงไม่ตรง | เปิดไฟล์ `out\compare-r01-*.txt` แล้วส่งมาตรวจ |

ตั้งให้เทียบทุกวัน 07:40:

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r01 --compare" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:40"
$S = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
       -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 0
Register-ScheduledTask -TaskName "StockAgentR01" -Action $A -Trigger $T -Settings $S `
       -Description "Stock agent: R01 จาก MSSQL (ช่วงเทียบ)" -Force
```

**เกณฑ์ผ่าน (ติดกัน 3 วัน):** ข้อความขึ้นต้นด้วย ✅ (ทุกสาขายอดตรง หรือต่างเพราะเคลื่อนไหวหลังบอทเดิมเท่านั้น และด่านของ auto-r01 ผ่าน)

### สลับใช้จริง (หลังผ่านเกณฑ์)

1. เช็กว่าไม่มีคนหรือระบบอื่นใช้ `Desktop\run-upload-stock\Allstock.CSV` เพราะ agent เขียนไฟล์ของตัวเองใน `out\` เท่านั้น
2. เช็กว่าเว็บ sale support ไม่ต้องพึ่ง `r01102-bot` (บอทนี้อัป `Allstock.CSV` เข้าตาราง `stock` บน Supabase ซึ่ง agent นี้ไม่ทำ): หน้า **CHECK STOCK** กด **ดึงข้อมูลล่าสุด** แล้วเวลา **ข้อมูล ณ** ต้องอัปเดต (`stock-agent` ของ `anin_sale_support` เป็นคนดึง · 28 ธ.ค. 2026 ผ่าน) ถ้าไม่อัปเดต อย่าเพิ่งปิดบอท
3. เปลี่ยน Task ของ agent เป็นเขียนจริง 07:30 แล้วปิด (ไม่ลบ) Task เดิมทั้งสาม ทำต่อกันในรอบเดียว (`BOTR01102-CycleCount` จะเลิกใช้ และมีขั้นเขียน `{สาขา}_r01` ได้เหมือนกัน):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r01" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:30"
Set-ScheduledTask -TaskName "StockAgentR01" -Action $A -Trigger $T
Disable-ScheduledTask -TaskName "AutoR01-CycleCount"
Disable-ScheduledTask -TaskName "BOTR01102-CycleCount"
Disable-ScheduledTask -TaskName "BOTR01102_Allstock"
```

4. เช้าแรกต้องมีข้อความ ✅ และในหน้าเว็บ R01 เป็นเวลาเช้าวันนั้น

**ย้อนกลับ:** `Enable-ScheduledTask -TaskName "AutoR01-CycleCount"` แล้ว `Disable-ScheduledTask -TaskName "StockAgentR01"`

### ถ้าเลย 08:00 แล้วยังไม่มี R01

IT เลือกเอง:
- **รันบอทเดิมด้วยมือ** `C:\Users\AninMainPC\Automation\auto-r01\run_auto_r01.bat` (คลิกหน้าจอ ProMaxx ให้ครบ 4 สาขา)
- **`py .\stock_agent.py r01 --late`** ดึงจากฐานข้อมูล ไม่คลิกหน้าจอ
- **export R01.102 จาก ProMaxx ทีละคลัง** แล้วอัปผ่านเว็บใน Admin Mode (ห้ามอัปไฟล์รวมหลายคลังผ่านเว็บ: หน้าเว็บไม่แยกคลัง)

⚠️ ทุกวิธีมีความเสี่ยงเดียวกัน ถ้ามีการ**ขายหลังเปิดร้าน**ไปแล้ว ยอดที่ดึงใหม่หักยอดขายช่วงนั้นแล้ว
แต่ R16 ตอนเย็นครอบทั้งวัน ตอน Confirm จะบวกกลับซ้ำ → ขึ้น Stock Adj ปลอม ให้ดูรายการที่ขายช่วงนั้นก่อน Confirm

## เลิกใช้ BOT05106 (แผนในอนาคต)

ตัดสินใจแล้ว: จะเลิกใช้ `BOT05106` เพราะเป็นบอทคลิกเมาส์ในโปรแกรม ถ้า SeniorSoft อัปเดตแล้วหน้าจอเปลี่ยน บอทจะทำงานผิด
`BOT05106` เปิด "ตัวสำรองอัตโนมัติ" ไว้ได้แค่ช่วงเปลี่ยนผ่านเท่านั้น

ก่อนปิด ต้องมีตัวแทนให้ทุกระบบที่ใช้ข้อมูลจากมัน:

| ระบบ | ตอนนี้ได้ข้อมูลจาก | ตัวแทน |
|---|---|---|
| Stock Count (Firestore) | `BOT05106` เรียก `auto-r05` | agent ตัวนี้ |
| `anin_sale_support` (Supabase) | `BOT05106 --then-upload` และ `price-agent.mjs` | `price-agent.mjs` เปิดใช้อยู่แล้ว (อ่าน MSSQL รอบ 08:00) |
| `AninMasterLocation` | `scripts/import-catalog.mjs` (หรือแท็บ นำเข้าสินค้า) อ่าน `run-upload-stock\R05.106.CSV` | agent วางไฟล์ให้ที่เดิม (`R05_COPY_FOLDER` · ขั้นตอนข้อ 3) |

ตอนนี้ Supabase จึงถูกเขียนสองรอบทุกเช้า: `BOT05106` 07:55 แล้ว agent ราคา 08:00 (เขียนทีหลัง จึงเป็นข้อมูลสุดท้าย)
ถ้าบอทอัปล้มกลางคัน agent ราคารอบ 08:00 จะปฏิเสธ ("CSV upload is in progress") ให้กด Badge ดึงข้อมูลใหม่หลัง 15 นาที

⚠️ คู่มือ `วิธีติดตั้ง-agent-ราคา.md` สั่งให้หยุด Task `botr05106` · อย่าเพิ่งหยุดจนถึงข้อ 3
ไม่งั้นระบบนับสต็อกจะไม่ได้ R05 ใหม่

ลำดับ:

1. ช่วงเทียบผล (ต้องมี `BOT05106` เพราะใช้ CSV ของมันเทียบ) ✅ ผ่าน 25-27 ธ.ค. 2026 ตรงทุกไบต์
2. สลับ agent เป็น `r05` ใช้จริง (เริ่ม 27 ธ.ค. 2026) โดยยังเปิด `BOT05106` ไว้ 1-2 สัปดาห์
3. ปิดบอท และให้ agent วางไฟล์ให้ `AninMasterLocation` แทน ทำต่อกันในรอบเดียว:
   1. อัปเดตโค้ด agent (หัวข้อ [อัปเดตโค้ด](#อัปเดตโค้ดบน-bigyamainpc) · ต้อง merge เข้า `main` ก่อน) แล้วตรวจว่าเป็นรุ่นที่มีการวางไฟล์ ต้องได้ `True`:
      `Select-String -Path .\stock_agent.py -Pattern "def publish_r05" -Quiet`
   2. ปิด Task (ไม่ลบ): `Disable-ScheduledTask -TaskName "BOT05106"`
   3. เพิ่มบรรทัดนี้ใน `agent\.env`: `R05_COPY_FOLDER=C:\Users\AninMainPC\Desktop\run-upload-stock`
   4. `py .\stock_agent.py check` ต้องเห็น `✅ R05_COPY_FOLDER: ...`
   5. `py .\stock_agent.py r05` หนึ่งครั้ง · Telegram ต้องมี `📄 ก๊อปไฟล์ไป ...run-upload-stock\R05.106.CSV`
      (ข้อมูลเท่าเดิมจะไม่เขียน Firestore ซ้ำ)

**ย้อนกลับ:** ลบบรรทัด `R05_COPY_FOLDER` ออกจาก `.env` แล้ว `Enable-ScheduledTask -TaskName "BOT05106"`

⚠️ อย่าตั้ง `R05_COPY_FOLDER` ระหว่างที่ `BOT05106` ยังรัน: ถ้าบอท export ไม่สำเร็จ ไฟล์ของ agent จะค้างอยู่แทน แล้วบอทจะดูเหมือนยังปกติ
ถ้า agent ล้มเช้าไหน ไฟล์ของวันก่อนจะค้างอยู่ (มี ❌ ใน Telegram) · เทียบชื่อสินค้าและหมวดกับของ ProMaxx แล้วตรงกัน 28 ธ.ค. 2026

**หลังอัปเดต ProMaxx:** agent ไม่ได้คลิกหน้าจอ แต่โครงฐานข้อมูลหรือตัวรายงานยังเปลี่ยนได้
ให้ export R05.106 เองหนึ่งครั้งลง `run-upload-stock` (ทับไฟล์เดิม) แล้วรัน `py .\stock_agent.py r05 --compare`
(ถ้าในโฟลเดอร์ยังเป็นไฟล์ที่ agent วางเอง `--compare` จะไม่ยอมเทียบกับตัวเอง)

## อัปเดตโค้ดบน BIGYAMAINPC

วางทั้งก้อนใน PowerShell · ดึง `agent`, `auto-r05` และ `auto_r01_import.py` จาก `main` ทับของ stock-agent แล้วรัน `check`
(`.env`, log และ `out\` ไม่อยู่ใน ZIP จึงไม่ถูกแตะ)

⚠️ จนกว่าเฟส 2 จะ merge เข้า `main` ห้ามรันคำสั่งนี้บนเครื่องที่ใช้ `r01` อยู่: จะได้รุ่นที่ไม่มีคำสั่ง `r01`

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $root = 'C:\Users\AninMainPC\Automation\stock-agent'
  if (-not (Test-Path "$root\agent\.env")) { throw "ไม่พบ $root\agent\.env ตรวจ path ก่อน" }
  $tmp = Join-Path $env:TEMP ('stock-agent-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/it-anin/Stock-Count/archive/refs/heads/main.zip' -OutFile "$tmp\main.zip"
  Expand-Archive -Path "$tmp\main.zip" -DestinationPath $tmp
  Copy-Item -Path "$tmp\Stock-Count-main\agent\*" -Destination "$root\agent" -Force
  Copy-Item -Path "$tmp\Stock-Count-main\auto-r05\*" -Destination "$root\auto-r05" -Force
  New-Item -ItemType Directory -Force -Path "$root\auto-r01" | Out-Null
  Copy-Item -Path "$tmp\Stock-Count-main\auto-r01\auto_r01_import.py" -Destination "$root\auto-r01" -Force
  Remove-Item -Path $tmp -Recurse -Force
  py "$root\agent\stock_agent.py" check
}
```

`check` ต้องจบด้วย `ผลตรวจ: ผ่านทั้งหมด`

## คำสั่งและ exit code

| คำสั่ง | ทำอะไร | เขียน Firestore |
|---|---|---|
| `check` | ตรวจการตั้งค่า ฐานข้อมูล สิทธิ์ | ไม่ |
| `r05 --compare` | เทียบกับ CSV ของ ProMaxx + แจ้ง Telegram | ไม่ |
| `r05 --dry-run` | ให้ auto-r05 ตรวจด่าน ไม่แจ้ง Telegram | ไม่ |
| `r05` | ใช้จริง + แจ้ง Telegram | เขียนเมื่อข้อมูลเปลี่ยน |
| `r01 --compare` | เทียบกับ R01 ที่บอทเดิมเขียน + แจ้ง Telegram | ไม่ (อ่านอย่างเดียว) |
| `r01 --dry-run` | ให้ auto-r01 ตรวจด่าน ไม่แจ้ง Telegram | ไม่ |
| `r01` | ใช้จริงตามตาราง[กติกา R01](#r01102-ยอดคงเหลือ-เฟส-2) | 4 สาขา |
| `r01 --late` | เหมือน `r01` แต่เขียนแม้เลย 08:00 | 4 สาขา |
| `notify-test` | ทดสอบ Telegram | ไม่ |

exit code: `0` สำเร็จ · `1` ผิดพลาดอื่น/Firestore/วางไฟล์ให้ระบบอื่นไม่สำเร็จ · `2` ตั้งค่าผิด · `3` ฐานข้อมูล · `4` ตกด่านตรวจข้อมูล

ดูผล: `Get-ScheduledTaskInfo -TaskName "StockAgentR05"` (หรือ `StockAgentR01`) และ `Get-Content .\stock_agent.log -Tail 40 -Encoding UTF8` (งาน `r01` เขียนที่ `stock_agent_r01.log`)

## แก้ปัญหา

| ข้อความที่เจอ | สาเหตุที่พบบ่อย |
|---|---|
| ไม่พบ ODBC driver / `IM002` | ไม่มี ODBC Driver 17 (ดูด้วย `Get-OdbcDriver`) หรือตั้ง `MSSQL_DRIVER` ใน `.env` ให้ตรง |
| `Login failed` (18456) | รหัสใน `.env` ผิด หรือ SQL Server ไม่ได้เปิดโหมด "SQL Server and Windows Authentication" |
| `Invalid object name` | ตารางไม่ได้อยู่ schema `dbo` |
| `SELECT permission was denied` | ยังไม่ได้ GRANT: รัน `create_stock_readonly.sql` อีกรอบ |
| `คอลัมน์ของ R01 ไม่ตรง` | SQL ใน `sql_queries.py` ถูกแก้จนลำดับคอลัมน์เปลี่ยน (auto-r01 อ่านตามตำแหน่ง) |
| `ยังไม่มี R01 ของวันนี้บน Firestore` (ตอน `--compare`) | บอทเดิมยังไม่รันหรือล้ม ดู log ของ auto-r01 แล้วลองใหม่ |
| query R01 ช้าจนหมดเวลา | ยอดคงเหลือคิดจากเอกสารทุกใบ agent รอ 10 นาที ถ้ายังไม่พอให้ส่ง log มาตรวจ |
| แถวหด / ราคาหาย (exit 4) | ด่านของ auto-r05 กันไว้ ตรวจว่าข้อมูลใน ProMaxx เปลี่ยนจริงไหม |
| ลำดับแถวต่างกัน | ค่าตรงกันแล้ว ไม่กระทบการใช้งาน |
| `ยังไม่ได้ติดตั้ง pyodbc` (ตอนรันจาก Task) | `.bat` หยิบ Python คนละตัว: ดูบรรทัด `using "..."` ใน `stock_agent.log` แล้วติดตั้ง pyodbc ให้ตัวนั้น |
| `PermissionError` | มีคนเปิดไฟล์ใน `out\` ค้างไว้ (เช่นเปิดใน Excel) ให้ปิดแล้วรันใหม่ |
| `ก๊อปไฟล์ R05 ไป ... ไม่สำเร็จ` | path ใน `R05_COPY_FOLDER` ผิด หรือมีคนเปิดไฟล์ปลายทางค้าง (เช่นใน Excel) แก้แล้วรัน `r05` ซ้ำได้ |

## สำหรับคนแก้โค้ด

- ⛔ agent อ่านอย่างเดียว: ห้ามเพิ่มคำสั่งเขียนหรือ `EXEC` · ห้ามใช้บัญชี `sa`
- ⛔ ห้าม commit `.env` และ `out/` (repo สาธารณะ)
- SQL ของรายงานอยู่ใน `sql_queries.py` แก้ให้ตรงกับไฟล์ `.REP` แล้วรัน `cd tests && npm run test:logic -- stock-agent`
- การเรียงแถวอยู่ใน `R05106_SORT` / `R01102_SORT` (ค่าจาก `sort=` ใน `.REP`)
- วางไฟล์ให้ระบบอื่นเฉพาะเมื่อ auto-r05 ผ่านด่าน (`publish_r05`) · ห้ามถอด `is_own_copy`: `--compare` จะเทียบกับไฟล์ตัวเองแล้วขึ้น ✅ หลอก
- `R01102_MOVES_SQL` (ใช้ตอน `--compare`) ต้องมีเงื่อนไขเอกสารชุดเดียวกับ subquery `CF_QUANTITY` (เทสตรวจ)
- R01: กติกา "มีของวันนี้แล้วไม่เขียนทับ" และ "เลย 08:00 ไม่เขียนเอง" เป็นคำสั่งของผู้ใช้ ห้ามผ่อน
