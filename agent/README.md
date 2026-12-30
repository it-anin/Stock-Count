# Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV

**สถานะ**
- เฟส 1a (R05.106 ตารางบาร์โค้ด): ใช้จริงตั้งแต่ 27 ธ.ค. 2026 (Task `StockAgentR05` 07:00 · [ปิด `BOT05106` แล้ว](#bot05106-ปิดแล้ว-28-ธค-2026) 28 ธ.ค. 2026)
- เฟส 2 (R01.102 ยอดคงเหลือ): อยู่[ช่วงเทียบ](#r01102-ยอดคงเหลือ-เฟส-2) ยังไม่ได้ใช้จริง · ผ่าน 28 และ 29 ธ.ค. 2026 · กำหนด[สลับ](#สลับใช้จริง-หลังผ่านเกณฑ์) จันทร์ 4 ม.ค. 2027
- เฟส 3 (R16 สาขายา): อยู่[ช่วงเทียบ](#r16-สาขายา-เฟส-3) ยังไม่ได้ใช้จริง · ผ่านคืนแรก 28 ธ.ค. 2026
- เฟส 4 ([LOT และราคาของใบ 📦](#lot-และราคาของใบปรับปรุง-เฟส-4)): โค้ดพร้อม 30 ธ.ค. 2026 ยังไม่ได้ติดตั้งและยังไม่เคยรันกับฐานข้อมูลจริง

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

R16 สาขายา: `SELECT` → `out\r16\R16104.CSV` · `R16103.CSV` · `R04.166.CSV` แล้ว `auto-r16` ตัวเดิม (Task 21:10) อ่านจากโฟลเดอร์นั้นด้วย `--folder` · agent ไม่เขียน Firestore และไม่ Confirm เอง

LOT และราคา: `SELECT` → `out\adj\ADJ_R14.102.CSV` · `ADJ_R05105.CSV` → `../auto-adj/auto_adj_import.py --folder out\adj` → Supabase (`adj_r14_lots` · `adj_r05_prices`)

ตัวบอทเดิมไม่ถูกแก้ กติกาแปลงข้อมูลจึงอยู่ที่เดิมที่เดียว และยังอัป CSV สำรองผ่านเว็บได้เหมือนเดิม

## ติดตั้งบน BIGYAMAINPC (ทำครั้งเดียว)

### 1. สร้างบัญชี SQL อ่านอย่างเดียว

เปิด SSMS ล็อกอินด้วยบัญชีผู้ดูแล แล้วเปิด `create_stock_readonly.sql`
1. ไฮไลต์เฉพาะ **ขั้นที่ 0** แล้วกด F5 ต้องเห็น 19 ตาราง และ `schema_name` เป็น `dbo` ทั้งหมด
2. ใส่รหัสที่บรรทัด `@password` แล้วกด F5 ทั้งไฟล์ (ถ้าลืมใส่ สคริปต์จะไม่สร้างบัญชี) · ปิดไฟล์โดย **ไม่บันทึก** (repo สาธารณะ)

มีบัญชีแล้ว (ติดตั้งเฟสก่อนหน้าไปแล้ว) ไม่ต้องใส่รหัส กด F5 ทั้งไฟล์ได้เลย ขั้นที่ 1 จะขึ้นว่ามีบัญชีแล้วและข้ามไป

### 2. ก๊อปไฟล์

ดาวน์โหลด ZIP ของบรานช์ `main` จาก GitHub แล้วก๊อปไปไว้ที่ใหม่:

```
C:\Users\AninMainPC\Automation\stock-agent\
    agent\       ← โฟลเดอร์นี้
    auto-r05\    ← รุ่นใน repo (agent เรียกตัวนี้)
    auto-r01\    ← ก๊อปแค่ auto_r01_import.py (ไม่ต้องก๊อป bot-export)
    auto-adj\    ← ก๊อปแค่ auto_adj_import.py
```

ก๊อปรุ่นใหม่ทับได้ ไฟล์ `.env` ของคุณไม่อยู่ใน ZIP จึงไม่ถูกทับ
บนเครื่องมี `Automation\auto-r05` อีกชุดที่ `BOT05106` เคยเรียก เก็บไว้เผื่อเปิดบอทกลับ ไม่ต้องแตะ (คนละชุดกับใน `stock-agent`)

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

## ตั้ง Task R05 ทุกวัน 07:00

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r05" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:00"
$S = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
       -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 20)
Register-ScheduledTask -TaskName "StockAgentR05" -Action $A -Trigger $T -Settings $S `
       -Description "Stock agent: R05 จาก MSSQL" -Force
```

ก่อนใช้จริง ผลจาก MSSQL ตรงกับ CSV ของ ProMaxx ทุกไบต์ (25–27 ธ.ค. 2026)

### เทียบกับ ProMaxx อีกครั้ง

ทำหลังอัปเดต ProMaxx หรือเมื่อสงสัยว่าข้อมูลเพี้ยน (agent ไม่ได้คลิกหน้าจอ แต่โครงฐานข้อมูลหรือตัวรายงานยังเปลี่ยนได้)
export R05.106 จาก ProMaxx ลง `Desktop\run-upload-stock` (ทับไฟล์เดิม) แล้วรัน

```powershell
cd C:\Users\AninMainPC\Automation\stock-agent\agent
py .\stock_agent.py r05 --compare
```

คำสั่งนี้ **ไม่เขียน Firestore** · ส่งผลเข้า Telegram และเขียนรายละเอียดที่ `out\compare-*.txt`
ผ่าน = มีทั้ง `ตรงกันทุกบาร์โค้ด · ลำดับแถวตรงกัน` และ `ด่านของ auto-r05 (ซ้อม ไม่เขียน): ผ่าน`
ความต่างที่ปกติได้คือมีคนแก้สินค้าใน ProMaxx หลังเวลาของไฟล์ ความต่างอื่นให้ส่งข้อความกับไฟล์ `compare-*.txt` มาตรวจ
(ถ้าในโฟลเดอร์ยังเป็นไฟล์ที่ agent วางเอง `--compare` จะไม่ยอมเทียบกับตัวเอง)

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
   - หน้า **เบิกด่วน** และ **BackOrder** อ่านตาราง `stock` เดียวกันแต่ไม่สั่งดึงเอง หลังปิดบอทจะเห็นยอดคลังเท่าครั้งล่าสุดที่มีคนเปิดหน้า CHECK STOCK
3. เปลี่ยน Task ของ agent เป็นเขียนจริง 07:30 แล้วปิด (ไม่ลบ) Task เดิมทั้งสาม ทำต่อกันในรอบเดียว (`BOTR01102-CycleCount` จะเลิกใช้ และมีขั้นเขียน `{สาขา}_r01` ได้เหมือนกัน)
   - ทำหลัง 07:45 เมื่อช่วงเทียบเช้านั้นขึ้น ✅ แล้ว: เช้านั้นยังเป็น R01 ของบอทเดิม agent เขียนจริงเช้าถัดไป
   - อย่าทำช่วง 07:25–07:45 (บอทเดิมเขียนราว 07:31 และ agent เทียบ 07:40)

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r01" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:30"
Set-ScheduledTask -TaskName "StockAgentR01" -Action $A -Trigger $T
foreach ($name in "AutoR01-CycleCount", "BOTR01102-CycleCount", "BOTR01102_Allstock") {
  Get-ScheduledTask -TaskName $name | Disable-ScheduledTask
}
```

4. ตรวจ: `StockAgentR01` ต้องเป็น `Ready` และ Arguments เป็น `r01` · อีกสามตัวต้องเป็น `Disabled`

```powershell
Get-ScheduledTask -TaskName "StockAgentR01", "AutoR01-CycleCount", "BOTR01102-CycleCount", "BOTR01102_Allstock" |
  Select-Object TaskName, State, @{ Name = 'Arguments'; Expression = { $_.Actions[0].Arguments } }
```

5. เช้าแรกที่ agent เขียนจริงต้องมีข้อความ ✅ และในหน้าเว็บ R01 เป็นเวลาเช้าวันนั้น
   (ถ้ามี ⏭️ เข้ามาทันทีหลังสลับ คือ Task รันชดเชยแล้วเห็นว่าเช้านั้นมี R01 ครบแล้ว ปกติ)

**ย้อนกลับ:**

```powershell
Get-ScheduledTask -TaskName "AutoR01-CycleCount" | Enable-ScheduledTask
Disable-ScheduledTask -TaskName "StockAgentR01"
```

### ได้ ❌ ก่อน 08:00

Task นี้ไม่ลองใหม่เอง ให้สั่งซ้ำ (มี R01 ของวันนี้แล้ว agent จะไม่เขียนทับ):

```powershell
Start-ScheduledTask -TaskName "StockAgentR01"
```

- ยังไม่ผ่าน: รันบอทเดิมด้วยมือ `C:\Users\AninMainPC\Automation\auto-r01\run_auto_r01.bat` ให้เสร็จก่อนเปิดร้าน
- ข้อความบอกว่า `บางสาขามี R01 ของวันนี้แล้ว`: สั่งซ้ำไม่ช่วย ให้ทำตามที่ข้อความบอก

### ถ้าเลย 08:00 แล้วยังไม่มี R01

IT เลือกเอง:
- **รันบอทเดิมด้วยมือ** `C:\Users\AninMainPC\Automation\auto-r01\run_auto_r01.bat` (คลิกหน้าจอ ProMaxx ให้ครบ 4 สาขา)
- **`py .\stock_agent.py r01 --late`** ดึงจากฐานข้อมูล ไม่คลิกหน้าจอ
- **export R01.102 จาก ProMaxx ทีละคลัง** แล้วอัปผ่านเว็บใน Admin Mode (ห้ามอัปไฟล์รวมหลายคลังผ่านเว็บ: หน้าเว็บไม่แยกคลัง)

⚠️ ทุกวิธีมีความเสี่ยงเดียวกัน ถ้ามีการ**ขายหลังเปิดร้าน**ไปแล้ว ยอดที่ดึงใหม่หักยอดขายช่วงนั้นแล้ว
แต่ R16 ตอนเย็นครอบทั้งวัน ตอน Confirm จะบวกกลับซ้ำ → ขึ้น Stock Adj ปลอม ให้ดูรายการที่ขายช่วงนั้นก่อน Confirm

## R16 สาขายา (เฟส 3)

แทนบอท `BOT16104` (R16.104) และ `BOT16103` (R16.103 + R04.166) ที่คลิกหน้าจอ ProMaxx
agent ดึง 3 ไฟล์ของวันนี้จากฐานข้อมูล หัวคอลัมน์เหมือนของจริง แต่เติมแค่คอลัมน์ที่ `auto-r16` อ่าน (ไม่ดึงชื่อคน ยอดเงิน ราคา)
การหักยอด ใบรับ เอกสารรออนุมัติ และ Confirm ยังอยู่ใน `auto-r16` ตัวเดิมทั้งหมด

### เตรียม (ครั้งเดียว · ทำตามลำดับ)

1. [อัปเดตโค้ด](#อัปเดตโค้ดบน-bigyamainpc) agent ก่อน เพราะสคริปต์สิทธิ์รุ่นใหม่มากับโค้ด
   `check` ท้ายบล็อกจะขึ้น ❌ ที่ `TRANS`, `TRANDETAILITEM`, `VOUCHER`, `PERSON`, `EMPLOYEE` เพราะยังไม่ได้ให้สิทธิ์ใหม่ (`r05` และ `r01` ยังทำงานได้)
2. เปิด `agent\create_stock_readonly.sql` ใน SSMS แล้วรันทั้งไฟล์ (ถ้ามีแท็บไฟล์เก่าค้างอยู่ให้ปิดก่อน)
   เพิ่มสิทธิ์อ่านคอลัมน์ของ R16 · `PERSON`/`EMPLOYEE` ได้แค่คอลัมน์ ID
3. เพิ่มบรรทัดนี้ใน `agent\.env` (ให้ชี้ไฟล์เดียวกับที่ Task `AutoR16Import` รัน):
   `AUTO_R16_SCRIPT=C:\Users\AninMainPC\Automation\auto-r16\auto_r16_import.py`
4. `py .\stock_agent.py check` ต้องเห็น `✅ บอท auto-r16` และ `ผลตรวจ: ผ่านทั้งหมด`

### ช่วงเทียบ (บอทเดิมยังทำงานตามปกติ)

รันหลังบอทเดิม export เสร็จและหลัง `auto-r16` รอบ 21:10 (ไฟล์ R16104 เสร็จราว 21:05) เช่น 21:20:

```powershell
cd C:\Users\AninMainPC\Automation\stock-agent\agent
py .\stock_agent.py r16 --compare
```

คำสั่งนี้ **ไม่เขียน Firestore** · เขียนไฟล์ของ agent ที่ `out\r16-compare` เทียบกับไฟล์ของบอทใน `Desktop\run-upload-stock`
แล้วให้ `auto-r16 --dry-run` ตรวจไฟล์ของ agent (พร้อมใบรับ 3 สาขา) · รายละเอียดอยู่ที่ `out\r16-compare\compare-r16-*.txt`

| ในข้อความ | หมายความว่า | ต้องทำอะไร |
|---|---|---|
| ตรงกัน | ข้อมูลเท่าของบอท | ไม่ต้อง |
| บันทึกหลังบอท export | บิล/ใบที่เกิดหลังไฟล์ของบอท | ไม่ต้อง |
| อนุมัติหลังบอท export | ใบรับรออนุมัติถูกอนุมัติ (ProMaxx ออกใบใหม่แทน) | ไม่ต้อง |
| ยกเลิกบิลหลังบอท export | บิลหรือใบถูกยกเลิกหลังบอท export | ไม่ต้อง |
| อธิบายไม่ได้ | ดึงไม่ตรง | ส่งข้อความกับไฟล์รายละเอียดมาตรวจ |

ตั้งให้เทียบทุกคืน 21:20:

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r16 --compare" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "21:20"
$S = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName "StockAgentR16" -Action $A -Trigger $T -Settings $S `
       -Description "Stock agent: R16 จาก MSSQL (ช่วงเทียบ)" -Force
```

(ไม่ใส่ `-StartWhenAvailable`: ถ้าเครื่องปิดตอน 21:20 การรันชดเชยตอนเช้าจะได้ข้อมูลของวันใหม่ที่ยังไม่มีอะไร)

**เกณฑ์ผ่าน:** ✅ ติดกัน 7 คืน และในนั้นมีคืนที่มีใบรับอย่างน้อย 2 คืน กับคืนที่มีใบรออนุมัติ (R04.166) อย่างน้อย 1 คืน
ถ้าไม่เกิดเอง ให้สาขาทำใบทดสอบด้วยสินค้า TEST

### สลับใช้จริง (หลังผ่านเกณฑ์)

1. เช็กสองอย่างก่อน:
   - ไม่มีคนหรือระบบอื่นอ่าน `R16104.CSV` `R16103.CSV` `R04.166.CSV` ใน `Desktop\run-upload-stock`
   - Telegram ของ `auto-r16` ตั้งค่าไว้ข้างสคริปต์ (คำสั่งนี้ส่งข้อความทดสอบเข้าแชท):

```powershell
py C:\Users\AninMainPC\Automation\auto-r16\auto_r16_import.py --notify-test
```

   ต้องขึ้น `ใช้ค่าจาก .env ข้างสคริปต์` (หรือ `ตัวแปรระบบ`) · ถ้าขึ้น `.env ในโฟลเดอร์ CSV` ให้ก๊อปมาไว้ข้างสคริปต์แล้วทดสอบอีกครั้ง
   ไม่งั้นหลังข้อ 3 ที่เปลี่ยนโฟลเดอร์ `auto-r16` จะหาไม่เจอ แล้วไม่ส่ง Telegram อีกเลยโดยไม่มีอะไรเตือน:

```powershell
Copy-Item "$env:USERPROFILE\Desktop\run-upload-stock\.env" "C:\Users\AninMainPC\Automation\auto-r16\.env"
```

2. ให้ agent สร้างไฟล์ 21:02 (ก่อน `auto-r16` 21:10):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "r16" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "21:02"
$S = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4) `
       -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 2)
Set-ScheduledTask -TaskName "StockAgentR16" -Action $A -Trigger $T -Settings $S
```

ยังไม่ได้พิสูจน์บนเครื่องจริงว่า `-RestartCount` ลองใหม่ให้เมื่อ agent จบด้วย ❌ เห็น ❌ แล้วให้ทำตาม[คืนที่ agent ล้ม](#คืนที่-agent-ล้ม)เสมอ

3. ให้ `auto-r16` อ่านจากโฟลเดอร์ของ agent (ต่อท้าย flag เดิม ไม่แตะ flag อื่น):

```powershell
$t = Get-ScheduledTask -TaskName "AutoR16Import"
$t.Actions[0].Arguments                     # จดของเดิมไว้
if ($t.Actions[0].Arguments -match '--folder') { throw 'มี --folder อยู่แล้ว' }
$t.Actions[0].Arguments += ' --folder C:\Users\AninMainPC\Automation\stock-agent\agent\out\r16'
Set-ScheduledTask -InputObject $t
```

4. คืนแรก: Telegram ของ agent ต้องขึ้น ✅ ราว 21:02 และของ `auto-r16` ราว 21:10 · เช้าถัดมาตรวจผล Stock Adj ในเว็บ
5. เปิด `BOT16104`/`BOT16103` คู่ไว้อีก 1 สัปดาห์ (เป็นทางสำรอง) แล้วจึงปิด:
   `Disable-ScheduledTask -TaskName "BOT16104"` และ `Disable-ScheduledTask -TaskName "BOT16103"`

**ย้อนกลับ** (ถ้าปิดบอทแล้ว ให้เปิดกลับก่อนด้วย `Enable-ScheduledTask`):

```powershell
$t = Get-ScheduledTask -TaskName "AutoR16Import"
$t.Actions[0].Arguments = $t.Actions[0].Arguments -replace ' --folder \S+', ''
Set-ScheduledTask -InputObject $t
Disable-ScheduledTask -TaskName "StockAgentR16"
```

### คืนที่ agent ล้ม

Telegram จะมี `❌ Stock agent · R16 ล้ม` และ `auto-r16` จะ ❌ ตาม (ไม่มีไฟล์) ทำก่อนเที่ยงคืน:

- **บอทเดิมยังเปิดอยู่:** รัน `auto-r16` ด้วยมือโดย **ไม่ใส่** `--folder` (flag อื่นเหมือนใน Task) จะอ่านไฟล์ของบอท · ผลดูใน Telegram หรือ `auto_r16.log`

  ```powershell
  cd C:\Users\AninMainPC\Automation\auto-r16
  .\run_auto_r16.bat --confirm --confirm-branch "SSS,KKL,SRC" --r103 --r103-branch "SSS,KKL,SRC"
  ```

- **ปิดบอทแล้ว:** แก้สาเหตุ รัน `Start-ScheduledTask -TaskName "StockAgentR16"` รอเกิน 1 นาที (auto-r16 ต้องการไฟล์ที่นิ่ง) แล้ว `Start-ScheduledTask -TaskName "AutoR16Import"`

หลังอัปเดต ProMaxx ให้เทียบใหม่ด้วย `r16 --compare` อีกรอบ (ต้องมีไฟล์ของบอท: ถ้าปิดบอทแล้ว เปิดกลับชั่วคราว)

## LOT และราคาของใบปรับปรุง (เฟส 4)

ข้อมูลของการ์ด LOT และการ์ดราคาในป็อปอัพ 📦 ปรับปรุงสินค้า
แทนบอท `BOT14102` (R14.102 LOT และวันหมดอายุ) และ `BOT05105` (R05.105 ราคา Level 4) ที่คลิกหน้าจอ ProMaxx
agent ดึงสองชุดนี้จากฐานข้อมูล แล้วให้ `auto-adj` ตัวเดิมตรวจและเขียนขึ้น Supabase

- ตัวกรองเท่าที่บอทเลือก: ชากค้อ (คลังและหน้าร้าน) เก้ากิโล ศรีราชา · LOT ที่ยังมียอด · รับเข้าตั้งแต่ปี 2023
- ไม่มีปีสิ้นสุด จึงไม่ต้องคอยแก้ช่วงปีแบบใน `BOT14102`
- agent ล้มวันไหน ใบ 📦 ยังใช้ชุดล่าสุดที่อัปสำเร็จ และสั่งซ้ำได้ตลอดวัน (ไม่มีเส้นตายแบบ R01)

### เตรียม (ครั้งเดียว · ทำตามลำดับ)

1. [อัปเดตโค้ด](#อัปเดตโค้ดบน-bigyamainpc) ก่อน · `check` ท้ายบล็อกจะขึ้น ❌ ที่ `TRANDETAILITEM` เพราะยังไม่ได้ให้สิทธิ์อ่าน LOT (`r05` `r01` `r16` ยังทำงานได้)
2. เปิด `agent\create_stock_readonly.sql` ใน SSMS แล้วรันทั้งไฟล์ (ถ้ามีแท็บไฟล์เก่าค้างอยู่ให้ปิดก่อน)
3. `py .\stock_agent.py check` ต้องเห็น `✅ บอท auto-adj`, `✅ พบ SUPABASE_SERVICE_KEY` และ `ผลตรวจ: ผ่านทั้งหมด`

ถ้าข้อ 3 ขึ้นว่า `ไม่พบ SUPABASE_SERVICE_KEY` ให้ก๊อป `.env` ของ `auto-adj` ที่ใช้อยู่มาไว้ข้างตัวใหม่ แล้วรัน `check` อีกครั้ง (คำสั่งนี้ไม่แสดง key):

```powershell
Copy-Item "$env:USERPROFILE\Desktop\auto-adj\.env" "C:\Users\AninMainPC\Automation\stock-agent\auto-adj\.env"
```

### ช่วงเทียบ LOT และราคา (บอทเดิมยังทำงานตามปกติ)

ดูก่อนว่าบอททั้งสองได้ไฟล์กี่โมง และ Task ชื่ออะไร:

```powershell
Get-ChildItem "$env:USERPROFILE\Desktop\run-upload-stock\ADJ_*.CSV" | Select-Object Name, LastWriteTime
Get-ScheduledTask | Where-Object TaskName -match 'adj|14102|05105' | Select-Object TaskName, State
```

รันหลังไฟล์ตัวสุดท้ายอย่างน้อย 1 นาที:

```powershell
cd C:\Users\AninMainPC\Automation\stock-agent\agent
py .\stock_agent.py adj --compare
```

คำสั่งนี้ **ไม่เขียน Supabase** · เทียบ LOT + วันหมดอายุ และหน่วย + ราคาของทุกสินค้ากับไฟล์ของบอท แล้วซ้อม `auto-adj` กับไฟล์ของ agent
รายละเอียดอยู่ที่ `out\adj-compare\compare-adj-*.txt`

| ในข้อความ | หมายความว่า | ต้องทำอะไร |
|---|---|---|
| ตรงกัน | ข้อมูลเท่าของบอท | ไม่ต้อง |
| มีเอกสารหลังบอท export | LOT นั้นขายหมดหรือรับเข้าใหม่หลังไฟล์ของบอท | ไม่ต้อง |
| LOT ยอดศูนย์ในไฟล์บอท | ไฟล์ของบอทมี LOT ที่หมดแล้วปนอยู่ (agent ตัดออก ตามที่อ่านได้จากไฟล์ `.REP`) | ส่งไฟล์รายละเอียดมา ต้องแก้ SQL |
| หน่วยหรือราคาไม่ตรง | มีคนแก้ราคาหลังบอท export หรือดึงไม่ตรง (ระบบแยกให้ไม่ได้) | เปิดสินค้านั้นใน ProMaxx ถ้าราคา Level 4 ตอนนี้ตรงกับฝั่ง MSSQL ไม่ต้องทำอะไร |
| อธิบายไม่ได้ | ดึงไม่ตรง | ส่งข้อความกับไฟล์รายละเอียดมาตรวจ |
| เทียบไม่ได้ | ไฟล์ของบอทไม่ใช่ของวันนี้ หรือเพิ่งเขียน | ดูว่าบอทล้มไหม หรือเลื่อนเวลา Task ให้ช้าลง |

ตั้งให้เทียบทุกวัน (30 ธ.ค. 2026 ไฟล์ตัวสุดท้ายเสร็จ 08:00 จึงใช้ `08:20` · บอทช้าลงเมื่อไรให้เลื่อนตาม):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "adj --compare" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "08:20"
$S = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
       -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName "StockAgentADJ" -Action $A -Trigger $T -Settings $S `
       -Description "Stock agent: LOT และราคาจาก MSSQL (ช่วงเทียบ)" -Force
```

**เกณฑ์ผ่าน:** ✅ ติดกัน 3 วัน (วันที่ขึ้น ⚠️ เพราะมีคนแก้ราคา และตรวจใน ProMaxx แล้วว่าฝั่ง MSSQL ถูก นับเป็นผ่าน)
รอบแรก 30 ธ.ค. 2026 ตรงทุกรายการ (33,440 LOT · 6,727 สินค้า)

ใน `stock_agent_adj.log` จะเห็น `เนื้อหาเปลี่ยน` ทุกวันช่วงเทียบ เป็นปกติ: `auto-adj` นับรูปแบบวันและลำดับแถวด้วย ให้ดูผลจากข้อความ Telegram

ผลเทียบนี้ใช้เช็ก LOT ของที่รับปี 2027 ได้ด้วย: ถ้า `BOT14102` ตกหล่น จะขึ้น ⚠️ `อธิบายไม่ได้` พร้อมรหัสสินค้า

### สลับใช้จริง LOT และราคา (หลังผ่านเกณฑ์)

1. บอกคนที่อัปไฟล์สำรองเข้า WH-Branch ว่า `ADJ_R14.102.CSV` และ `ADJ_R05105.CSV` ใน `Desktop\run-upload-stock` จะหยุดอัปเดต ต้องใช้เมื่อไรให้ export จาก ProMaxx เอง
   - WH-Branch ดึงจาก SQL เป็นหลักอยู่แล้ว ใช้ไฟล์เฉพาะตอนเครื่อง agent ของมันปิดหรือ LAN ขัดข้อง
   - ห้ามเอาไฟล์ LOT จาก `out\adj` ไปแทน: หัวคอลัมน์ครบ แต่ไม่มีชื่อคลัง หน่วย และวันหมดอายุในช่องที่ WH-Branch อ่าน
   - sale support ไม่ได้ใช้ `ADJ_R05105.CSV` แล้ว (ผู้ใช้ยืนยัน 30 ธ.ค. 2026)
2. เปลี่ยน Task ของ agent เป็นเขียนจริง 07:15 แล้วปิด (ไม่ลบ) Task เดิมทั้งสาม (ชื่อตรงกับในเครื่องแล้ว 30 ธ.ค. 2026):

```powershell
$Root = "C:\Users\AninMainPC\Automation\stock-agent\agent"
$A = New-ScheduledTaskAction -Execute "$Root\run_stock_agent.bat" -Argument "adj" -WorkingDirectory $Root
$T = New-ScheduledTaskTrigger -Daily -At "07:15"
$S = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
       -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 20)
Set-ScheduledTask -TaskName "StockAgentADJ" -Action $A -Trigger $T -Settings $S
foreach ($name in "AutoAdjCycleCount", "BOT14102", "BOT05105") {
  Get-ScheduledTask -TaskName $name | Disable-ScheduledTask
}
```

3. สั่งเขียนจริงรอบแรกเลย ไม่ต้องรอพรุ่งนี้: `Start-ScheduledTask -TaskName "StockAgentADJ"`
   - Telegram ต้องขึ้น `✅ Stock agent · LOT และราคาจาก MSSQL` ภายในไม่กี่นาที
   - ในเว็บเปิด 📦 ปรับปรุงสินค้า การ์ด LOT และการ์ดราคาต้องเป็นเวลาของรอบนี้
   - รอบแรกเขียนใหม่ทั้งสองชุดแม้ข้อมูลเท่าเดิม: วันหมดอายุเปลี่ยนรูปแบบจาก `31-Dec-27` เป็น `31/12/2027` (ในใบแสดงวันเดิม) และราคาเรียงตามรหัสสินค้าแทนหมวด

⚠️ อย่าลบโฟลเดอร์ `Desktop\run-upload-stock` หลังสลับ: agent อ่าน key ของ Supabase จาก `.env` ในนั้น และระบบอื่นอาจยังวางไฟล์ไว้ที่นี่

**ย้อนกลับ:**

```powershell
Disable-ScheduledTask -TaskName "StockAgentADJ"
foreach ($name in "BOT14102", "BOT05105", "AutoAdjCycleCount") {
  Get-ScheduledTask -TaskName $name | Enable-ScheduledTask
}
```

### วันที่ LOT และราคาขึ้น ❌

ข้อความบอกแยกว่า LOT หรือราคาที่ล้ม (ล้มอันเดียว อีกอันยังขึ้นให้) แก้ตามข้อความแล้วสั่งซ้ำ:

```powershell
Start-ScheduledTask -TaskName "StockAgentADJ"
```

- `แถวหดจาก ... เหลือ ...`: ด่านของ `auto-adj` กันไว้ ถ้าตรวจแล้วว่าสินค้าหรือ LOT ลดลงจริง รันจากโฟลเดอร์ `agent`:
  `py ..\auto-adj\auto_adj_import.py --folder out\adj --allow-shrink` (ขึ้นว่าไม่พบ key: ดูว่า `check` เจอ key จากไหน แล้วก๊อป `.env` นั้นมาไว้ที่ `stock-agent\auto-adj`)
- ยังแก้ไม่ได้: ไม่ต้องรีบ ใบ 📦 ใช้ชุดล่าสุดได้ หรือเปิดบอทเดิมกลับตามหัวข้อย้อนกลับ

## BOT05106 ปิดแล้ว (28 ธ.ค. 2026)

เลิกใช้เพราะเป็นบอทคลิกเมาส์ในโปรแกรม ถ้า SeniorSoft อัปเดตแล้วหน้าจอเปลี่ยน บอทจะทำงานผิด · Task ถูกปิด (`Disabled`) ไม่ได้ลบ

| งานเดิมของบอท | ตอนนี้ใครทำ |
|---|---|
| เขียน R05 ขึ้น Firestore | agent ตัวนี้ (07:00) |
| อัปสินค้าขึ้น Supabase ของ `anin_sale_support` | `price-agent.mjs` ของ repo นั้น (อ่าน MSSQL รอบ 08:00) |
| export `run-upload-stock\R05.106.CSV` ที่ `AninMasterLocation` เคยใช้ | ไม่มี · ใช้ `stock-agent\agent\out\R05.106.CSV` (สร้างใหม่ทุกรอบ) หรือให้ agent วางไฟล์ที่เดิม (ด้านล่าง) |

**เช้าไหน Telegram ขึ้น ❌** ให้รัน agent ซ้ำ:

```powershell
Start-ScheduledTask -TaskName "StockAgentR05"
```

ยังไม่ผ่าน = export R05.106 จาก ProMaxx แล้วอัปผ่านเว็บใน Admin Mode หรือเปิดบอทกลับ (บอทจะรันทุกวันต่อจนกว่าจะปิดใหม่):

```powershell
Get-ScheduledTask -TaskName "BOT05106" | Enable-ScheduledTask
Start-ScheduledTask -TaskName "BOT05106"
```

ถ้าจะเลิกใช้ agent สำหรับ R05 ให้เปิดบอทก่อน แล้วจึง `Disable-ScheduledTask -TaskName "StockAgentR05"`

### ให้ agent วางไฟล์ให้ระบบอื่น (`R05_COPY_FOLDER` · ยังไม่เปิด)

1. อัปเดตโค้ด agent (หัวข้อ [อัปเดตโค้ด](#อัปเดตโค้ดบน-bigyamainpc)) แล้วตรวจว่าเป็นรุ่นที่มีการวางไฟล์ ต้องได้ `True`:
   `Select-String -Path .\stock_agent.py -Pattern "def publish_r05" -Quiet`
2. เพิ่มบรรทัดนี้ใน `agent\.env`: `R05_COPY_FOLDER=C:\Users\AninMainPC\Desktop\run-upload-stock`
3. `py .\stock_agent.py check` ต้องเห็น `✅ R05_COPY_FOLDER: ...`
4. `py .\stock_agent.py r05` หนึ่งครั้ง · Telegram ต้องมี `📄 ก๊อปไฟล์ไป ...run-upload-stock\R05.106.CSV`
   (ข้อมูลเท่าเดิมจะไม่เขียน Firestore ซ้ำ)

ถ้า agent ล้มเช้าไหน ไฟล์ของวันก่อนจะค้างอยู่ (มี ❌ ใน Telegram)
⚠️ ถ้าเปิด `BOT05106` กลับ ให้ลบบรรทัด `R05_COPY_FOLDER` ก่อน: เมื่อบอท export ไม่สำเร็จ ไฟล์ของ agent จะค้างอยู่แทน แล้วบอทจะดูเหมือนยังปกติ

## อัปเดตโค้ดบน BIGYAMAINPC

วางทั้งก้อนใน PowerShell · ดึง `agent`, `auto-r05`, `auto_r01_import.py` และ `auto_adj_import.py` จาก `main` ทับของ stock-agent แล้วรัน `check`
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
  New-Item -ItemType Directory -Force -Path "$root\auto-r01", "$root\auto-adj" | Out-Null
  Copy-Item -Path "$tmp\Stock-Count-main\auto-r01\auto_r01_import.py" -Destination "$root\auto-r01" -Force
  Copy-Item -Path "$tmp\Stock-Count-main\auto-adj\auto_adj_import.py" -Destination "$root\auto-adj" -Force
  Remove-Item -Path $tmp -Recurse -Force
  py "$root\agent\stock_agent.py" check
}
```

`check` ต้องจบด้วย `ผลตรวจ: ผ่านทั้งหมด`

## คำสั่งและ exit code

| คำสั่ง | ทำอะไร | เขียน Firestore / Supabase |
|---|---|---|
| `check` | ตรวจการตั้งค่า ฐานข้อมูล สิทธิ์ | ไม่ |
| `r05 --compare` | เทียบกับ CSV ของ ProMaxx + แจ้ง Telegram | ไม่ |
| `r05 --dry-run` | ให้ auto-r05 ตรวจด่าน ไม่แจ้ง Telegram | ไม่ |
| `r05` | ใช้จริง + แจ้ง Telegram | เขียนเมื่อข้อมูลเปลี่ยน |
| `r01 --compare` | เทียบกับ R01 ที่บอทเดิมเขียน + แจ้ง Telegram | ไม่ (อ่านอย่างเดียว) |
| `r01 --dry-run` | ให้ auto-r01 ตรวจด่าน ไม่แจ้ง Telegram | ไม่ |
| `r01` | ใช้จริงตามตาราง[กติกา R01](#r01102-ยอดคงเหลือ-เฟส-2) | 4 สาขา |
| `r01 --late` | เหมือน `r01` แต่เขียนแม้เลย 08:00 | 4 สาขา |
| `r16 --compare` | เทียบกับไฟล์ของบอท แล้วซ้อม `auto-r16` + แจ้ง Telegram | ไม่ |
| `r16` | เขียน 3 ไฟล์ที่ `out\r16` ให้ `auto-r16` + แจ้ง Telegram | ไม่ (`auto-r16` เป็นคนเขียน) |
| `adj --compare` | เทียบ LOT และราคากับไฟล์ของบอท แล้วซ้อม `auto-adj` + แจ้ง Telegram | ไม่ |
| `adj --dry-run` | ให้ `auto-adj` ตรวจด่าน ไม่แจ้ง Telegram | ไม่ |
| `adj` | ใช้จริง + แจ้ง Telegram | เขียนเมื่อข้อมูลเปลี่ยน (Supabase) |
| `notify-test` | ทดสอบ Telegram | ไม่ |

exit code: `0` สำเร็จ · `1` ผิดพลาดอื่น/Firestore/Supabase/วางไฟล์ให้ระบบอื่นไม่สำเร็จ · `2` ตั้งค่าผิด · `3` ฐานข้อมูล · `4` ตกด่านตรวจข้อมูล

ดูผล: `Get-ScheduledTaskInfo -TaskName "StockAgentR05"` (หรือ `StockAgentR01` / `StockAgentR16` / `StockAgentADJ`) และ `Get-Content .\stock_agent.log -Tail 40 -Encoding UTF8` (งาน `r01` เขียนที่ `stock_agent_r01.log` · `r16` ที่ `stock_agent_r16.log` · `adj` ที่ `stock_agent_adj.log`)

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
| `ไฟล์ของบอท... ยังเทียบไม่ได้` (ตอน `r16 --compare` หรือ `adj --compare`) | บอท export ยังไม่เสร็จ หรือรอบนั้นบอทไม่รัน รันใหม่ภายหลัง |
| `ไม่มีเอกสารจ่ายของวันนี้` | 3 สาขาไม่มีบิลเลย หรือวันที่ของเครื่องผิด |
| `ไม่ผ่านด่านหัวคอลัมน์ของ auto-r16` | `auto-r16` บนเครื่องใหม่กว่า agent ให้อัปเดตโค้ด agent |
| `ไม่พบบอท auto-r16` | ตั้ง `AUTO_R16_SCRIPT` ใน `.env` ให้ตรงกับไฟล์ที่ Task `AutoR16Import` รัน |
| `ไม่พบ SUPABASE_SERVICE_KEY` | ก๊อป `.env` ของ `auto-adj` เดิมมาไว้ที่ `stock-agent\auto-adj` (หัวข้อเตรียมของเฟส 4) |
| `HTTP 401` ตอน `adj` | key ใน `.env` ของ `auto-adj` ผิดหรือถูกเปลี่ยน |

## สำหรับคนแก้โค้ด

- ⛔ agent อ่านอย่างเดียว: ห้ามเพิ่มคำสั่งเขียนหรือ `EXEC` · ห้ามใช้บัญชี `sa`
- ⛔ ห้าม commit `.env` และ `out/` (repo สาธารณะ)
- SQL ของรายงานอยู่ใน `sql_queries.py` แก้ให้ตรงกับไฟล์ `.REP` แล้วรัน `cd tests && npm run test:logic -- stock-agent`
- การเรียงแถวอยู่ใน `R05106_SORT` / `R01102_SORT` (ค่าจาก `sort=` ใน `.REP`)
- วางไฟล์ให้ระบบอื่นเฉพาะเมื่อ auto-r05 ผ่านด่าน (`publish_r05`) · ห้ามถอด `is_own_copy`: `--compare` จะเทียบกับไฟล์ตัวเองแล้วขึ้น ✅ หลอก
- `R01102_MOVES_SQL` (ใช้ตอน `--compare`) ต้องมีเงื่อนไขเอกสารชุดเดียวกับ subquery `CF_QUANTITY` (เทสตรวจ)
- R01: กติกา "มีของวันนี้แล้วไม่เขียนทับ" และ "เลย 08:00 ไม่เขียนเอง" เป็นคำสั่งของผู้ใช้ ห้ามผ่อน
- R16: เงื่อนไขของ `R16_ROWS_SQL` / `R04166_ROWS_SQL` ต้องเท่ารายงาน (`R16104_REPORT_SQL` / `R04166_REPORT_SQL` ในไฟล์เดียวกัน) บวกแค่วันและสาขา (เทสตรวจ)
- R16: ⛔ ดึง R04.166 ก่อน R16.103 เสมอ · คอลัมน์ bit ต้องเป็น `1`/`0` (auto-r16 เช็คบิลยกเลิกด้วย `== "1"`) · ห้ามดึงชื่อคน ยอดเงิน ราคา · ห้ามแก้ `auto-r16` เพื่อให้ agent ผ่าน
- LOT: `CF_QUANTITY <> 0` ใน `R14102_ROWS_SQL` มาจาก `filter="compute_12 <> 0"` ของ DataWindow ไม่ได้อยู่ใน SQL ของ `.REP` · ⛔ ถอดแล้ว LOT ที่หมดจะโผล่ในใบ 📦
- LOT: ⛔ ห้ามเปลี่ยน `R14102_SORT` ลำดับ LOT ให้เลือก และวันหมดอายุของ LOT ที่คีย์ไว้หลายแบบ (ใช้แถวแรก) ขึ้นกับลำดับนี้
- LOT และราคา: SQL ต้นฉบับจาก `.REP` อยู่ที่ `tests/lib/promaxx-reports/` เทส `stock-agent-adj` รันทั้งสองชุดกับข้อมูลสุ่มบน SQLite แล้วต้องได้แถวเท่ากัน · รายงานเปลี่ยนให้แก้ไฟล์นั้นก่อน แล้วแก้ `sql_queries.py` จนเทสผ่าน
- service key ของ Supabase: agent ให้ `auto-adj` หาเอง แล้วส่งต่อทาง env เท่านั้น ห้าม log ห้ามใส่ใน `.env` ของ agent
