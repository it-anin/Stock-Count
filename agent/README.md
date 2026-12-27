# Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV

**สถานะ: เฟส 1a (R05.106 ตารางบาร์โค้ด) ใช้จริงตั้งแต่ 27 ธ.ค. 2026 (Task `StockAgentR05` 07:00 · `BOT05106` ยังรันเป็นตัวสำรอง)** · รันบน BIGYAMAINPC (เครื่องที่มี SQL Server ของ ProMaxx)

## ทำงานอย่างไร

```
MSSQL ของ ProMaxx (บัญชี stock_readonly อ่านอย่างเดียว)
  → stock_agent.py : SELECT ตามรายงาน R05.106 → เรียงแถว → เขียน out\R05.106.CSV
  → ../auto-r05/auto_r05_import.py --folder out  (บอทเดิม ด่านกันข้อมูลพังครบ) → Firestore global_r05
  → Telegram: ✅ หรือ ❌ ทุกครั้ง
```

ตัวบอทเดิมไม่ถูกแก้ กติกาแปลงข้อมูลจึงอยู่ที่เดิมที่เดียว และยังอัป CSV สำรองผ่านเว็บได้เหมือนเดิม

## ติดตั้งบน BIGYAMAINPC (ทำครั้งเดียว)

### 1. สร้างบัญชี SQL อ่านอย่างเดียว

เปิด SSMS ล็อกอินด้วยบัญชีผู้ดูแล แล้วเปิด `create_stock_readonly.sql`
1. ไฮไลต์เฉพาะ **ขั้นที่ 0** แล้วกด F5 ต้องเห็น 11 ตาราง และ `schema_name` เป็น `dbo` ทั้งหมด
2. ใส่รหัสที่บรรทัด `@password` แล้วกด F5 ทั้งไฟล์ (ถ้าลืมใส่ สคริปต์จะไม่สร้างบัญชี) · ปิดไฟล์โดย **ไม่บันทึก** (repo สาธารณะ)

### 2. ก๊อปไฟล์

ดาวน์โหลด ZIP ของบรานช์ `main` จาก GitHub แล้วก๊อป **สองโฟลเดอร์** ไปไว้ที่ใหม่:

```
C:\Users\AninMainPC\Automation\stock-agent\
    agent\       ← โฟลเดอร์นี้
    auto-r05\    ← รุ่นใน repo (agent เรียกตัวนี้)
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

## เลิกใช้ BOT05106 (แผนในอนาคต)

ตัดสินใจแล้ว: จะเลิกใช้ `BOT05106` เพราะเป็นบอทคลิกเมาส์ในโปรแกรม ถ้า SeniorSoft อัปเดตแล้วหน้าจอเปลี่ยน บอทจะทำงานผิด
`BOT05106` เปิด "ตัวสำรองอัตโนมัติ" ไว้ได้แค่ช่วงเปลี่ยนผ่านเท่านั้น

ก่อนปิด ต้องมีตัวแทนให้ทุกระบบที่ใช้ข้อมูลจากมัน:

| ระบบ | ตอนนี้ได้ข้อมูลจาก | ตัวแทน |
|---|---|---|
| Stock Count (Firestore) | `BOT05106` เรียก `auto-r05` | agent ตัวนี้ |
| `anin_sale_support` (Supabase) | `BOT05106 --then-upload` และ `price-agent.mjs` | `price-agent.mjs` เปิดใช้อยู่แล้ว (อ่าน MSSQL รอบ 08:00) |
| `AninMasterLocation` | `scripts/import-catalog.mjs` อ่าน `run-upload-stock\R05.106.CSV` | export เอง หรือเปลี่ยนไปอ่าน MSSQL |

ตอนนี้ Supabase จึงถูกเขียนสองรอบทุกเช้า: `BOT05106` 07:55 แล้ว agent ราคา 08:00 (เขียนทีหลัง จึงเป็นข้อมูลสุดท้าย)
ถ้าบอทอัปล้มกลางคัน agent ราคารอบ 08:00 จะปฏิเสธ ("CSV upload is in progress") ให้กด Badge ดึงข้อมูลใหม่หลัง 15 นาที

⚠️ คู่มือ `วิธีติดตั้ง-agent-ราคา.md` สั่งให้หยุด Task `botr05106` · อย่าเพิ่งหยุดจนถึงข้อ 3
ไม่งั้นระบบนับสต็อกจะไม่ได้ R05 ใหม่

ลำดับ:

1. ช่วงเทียบผล (ต้องมี `BOT05106` เพราะใช้ CSV ของมันเทียบ) ✅ ผ่าน 25-27 ธ.ค. 2026 ตรงทุกไบต์
2. สลับ agent เป็น `r05` ใช้จริง (เริ่ม 27 ธ.ค. 2026) โดยยังเปิด `BOT05106` ไว้ 1-2 สัปดาห์ และจัดการ `AninMasterLocation` ในช่วงนี้
3. ปิด Task (ไม่ลบ): `Disable-ScheduledTask -TaskName "BOT05106"` · ย้อนกลับด้วย `Enable-ScheduledTask`

**หลังอัปเดต ProMaxx:** agent ไม่ได้คลิกหน้าจอ แต่โครงฐานข้อมูลหรือตัวรายงานยังเปลี่ยนได้
ให้ export R05.106 เองหนึ่งครั้งลง `run-upload-stock` แล้วรัน `py .\stock_agent.py r05 --compare`

## อัปเดตโค้ดบน BIGYAMAINPC

วางทั้งก้อนใน PowerShell · ดึง `agent` และ `auto-r05` จาก `main` ทับของ stock-agent แล้วรัน `check`
(`.env`, log และ `out\` ไม่อยู่ใน ZIP จึงไม่ถูกแตะ)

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
| `notify-test` | ทดสอบ Telegram | ไม่ |

exit code: `0` สำเร็จ · `1` ผิดพลาดอื่น/Firestore · `2` ตั้งค่าผิด · `3` ฐานข้อมูล · `4` ตกด่านตรวจข้อมูล

ดูผล: `Get-ScheduledTaskInfo -TaskName "StockAgentR05"` และ `Get-Content .\stock_agent.log -Tail 40 -Encoding UTF8`

## แก้ปัญหา

| ข้อความที่เจอ | สาเหตุที่พบบ่อย |
|---|---|
| ไม่พบ ODBC driver / `IM002` | ไม่มี ODBC Driver 17 (ดูด้วย `Get-OdbcDriver`) หรือตั้ง `MSSQL_DRIVER` ใน `.env` ให้ตรง |
| `Login failed` (18456) | รหัสใน `.env` ผิด หรือ SQL Server ไม่ได้เปิดโหมด "SQL Server and Windows Authentication" |
| `Invalid object name` | ตารางไม่ได้อยู่ schema `dbo` |
| `SELECT permission was denied` | ยังไม่ได้ GRANT: รัน `create_stock_readonly.sql` อีกรอบ |
| แถวหด / ราคาหาย (exit 4) | ด่านของ auto-r05 กันไว้ ตรวจว่าข้อมูลใน ProMaxx เปลี่ยนจริงไหม |
| ลำดับแถวต่างกัน | ค่าตรงกันแล้ว ไม่กระทบการใช้งาน |
| `ยังไม่ได้ติดตั้ง pyodbc` (ตอนรันจาก Task) | `.bat` หยิบ Python คนละตัว: ดูบรรทัด `using "..."` ใน `stock_agent.log` แล้วติดตั้ง pyodbc ให้ตัวนั้น |
| `PermissionError` | มีคนเปิดไฟล์ใน `out\` ค้างไว้ (เช่นเปิดใน Excel) ให้ปิดแล้วรันใหม่ |

## สำหรับคนแก้โค้ด

- ⛔ agent อ่านอย่างเดียว: ห้ามเพิ่มคำสั่งเขียนหรือ `EXEC` · ห้ามใช้บัญชี `sa`
- ⛔ ห้าม commit `.env` และ `out/` (repo สาธารณะ)
- SQL ของรายงานอยู่ใน `sql_queries.py` แก้ให้ตรงกับไฟล์ `.REP` แล้วรัน `cd tests && npm run test:logic -- stock-agent`
- การเรียงแถวอยู่ใน `R05106_SORT` (ค่าจาก `sort=` ใน `.REP`)

**กติกาที่ตกลงแล้วสำหรับเฟส R01 (ยังไม่ได้ทำ):** ถ้ามี R01 ของวันนี้แล้วห้ามเขียนทับ ·
ถ้าเลย 08:00 แล้วยังไม่มี R01 ของวันนี้ agent ห้ามเขียนเอง ให้แจ้ง Telegram แล้ว IT ตัดสินใจ
