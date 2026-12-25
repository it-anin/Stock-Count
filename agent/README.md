# Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV

**สถานะ: เฟส 1a (R05.106 ตารางบาร์โค้ด) อยู่ระหว่างติดตั้ง ยังไม่ได้ใช้จริง** · รันบน BIGYAMAINPC (เครื่องที่มี SQL Server ของ ProMaxx)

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

ดาวน์โหลด ZIP ของ repo จาก GitHub (ถ้ายังไม่ merge เข้า main ให้เลือกบรานช์ `claude/amazing-brahmagupta-b65tg0` ก่อน)
แล้วก๊อป **สองโฟลเดอร์** ไปไว้ที่ใหม่:

```
C:\Users\AninMainPC\Automation\stock-agent\
    agent\       ← โฟลเดอร์นี้
    auto-r05\    ← รุ่นใน repo (agent เรียกตัวนี้)
```

ก๊อปรุ่นใหม่ทับได้ ไฟล์ `.env` ของคุณไม่อยู่ใน ZIP จึงไม่ถูกทับ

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

**เกณฑ์ผ่าน:** ✅ `ตรงกันทุกบาร์โค้ด` ติดกัน 3 วัน · ถ้าขึ้น ⚠️ ให้เปิดไฟล์ `out\compare-*.txt`
ความต่างที่ปกติได้คือมีคนแก้สินค้าใน ProMaxx หลังเวลาของไฟล์ CSV · ความต่างอื่นให้ส่งไฟล์นั้นมาตรวจ

## สลับใช้จริง (ยังไม่พร้อม)

บน BIGYAMAINPC มีตัวอื่นเขียน R05 ขึ้น Firestore อยู่แล้ว ราว 07:55 หลังไฟล์ CSV ออกไม่กี่วินาที
น่าจะเป็น `BOT05106` รุ่นที่ใหม่กว่าโค้ดบน GitHub (Task สั่ง `--hidden` ซึ่งใน repo `it-anin/botr05106` ไม่มี)
ต้องรู้ก่อนว่าเป็นตัวไหน แล้วจึงกำหนดขั้นตอนสลับ ไม่งั้นจะมีสองตัวเขียนที่เดียวกัน

ดู log ของบอท (อ่านอย่างเดียว):

```powershell
$B = "C:\Users\AninMainPC\Automation\promaxx-bot"
Get-ChildItem $B -File | Select-Object Name, LastWriteTime
Select-String -Path "$B\logs\bot.log" -Pattern 'firestore','global_r05','อัปโหลด' -SimpleMatch |
  Select-Object -Last 15 -ExpandProperty Line
```

`BOT05106` ต้องรันต่อไม่ว่าจะสลับแบบไหน: export CSV สำรอง และอัป Supabase ให้โปรเจกต์ `anin_sale_support` (`--then-upload`)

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
