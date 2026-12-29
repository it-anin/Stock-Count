# SKILL: Data Files & Persistence

โหลดไฟล์นี้เมื่อแก้ไขหรือ debug งานที่เกี่ยวกับ: อัพโหลดไฟล์ R01/R05/R16, column mapping,
DEL/P items, Export Excel, Firestore persistence layers, หรือ Location master

---

## Data Flow

```
1. Upload R01.102 + R05.106 + Product Branch Master (`{branch}_pm` — ต่อสาขา)
   → loadR01() / loadR05() / loadProductMaster()
   → rebuildMaps() → skuMap, barcodeMap, skuDirectMap
   → init scanData (pending) สำหรับทุก SKU ที่รู้จัก

2. Scan → handleBarcode() → accumulate countedQty

3. Upload R16.104 → loadR16()
   → r16SalesMap + r16RawMap (sales: ORCM/OCTM) — WH บวกกลับเฉพาะขายจากคลัง (ข้ามแถว Col A=1 หน้าร้าน — ดู §R16.104 Document Types)
   → r16InboundMap + r16InboundRawMap (inbound: OTFB/ORTS/OTFI)
   → auto reEvaluateAuditItems() ถ้า matched > 0
   → R16 Date Mismatch warning ถ้าวันไม่ overlap

4. Upload R16.103 (WH only) → loadR16_103()
   → r16_103Map + r16_103RawMap (รับเข้ายังไม่ขึ้นชั้น)

4b. สาขายา (พ.ย. 2026 · บอท auto-r16 · ไม่บังคับ flag --r103*): ใบรับ R16.103 ที่ลงหลังเวลา R01
   → ต่อท้ายช่อง "รับเข้า" ของ timeline R16.104 บน Cloud → r16InboundRawMap → หักผ่าน getInboundQtyBefore
   (ทิศ "หักออก" — ตรงข้ามกับ WH ที่ "บวกกลับ" · ไม่มีการ์ด/ไม่แตะ loadR16_103 · ดู §R16.103 ด้านล่าง)
   + เอกสารรออนุมัติ R04.166.CSV (17 พ.ย. 2026 · บังคับคู่กัน): เลขที่ (คอลัมน์ C) อยู่ใน R4166 และ FSTOCKMAIN 0
     = ใบรับที่ยังรออนุมัติ (ของขึ้นชั้นแล้ว · ไม่อยู่ใน R01) → หักด้วย และไม่ตัดด้วยเวลา R01

5. Confirm → evaluatePendingScans()
   effectiveCnt = countedQty
               + getSoldQtyBefore(sku, timestamp)      [สาขา]
               + getR16103QtyBefore(sku, timestamp)    [WH]
               - getInboundQtyBefore(sku, timestamp)
   เทียบกับ systemQty → pass / audit
```

---

## Column Mappings (zero-indexed, skip row 0 header)

### R01.102
| Col | Index | Field |
|---|---|---|
| E | 4 | SKU |
| F | 5 | ProductName |
| G | 6 | SystemQty |
| P | 15 | หมวดสินค้า → ใช้ตัดสิน "ต้องนับไหม" (เก็บเป็นธง `nc` ไม่เก็บข้อความ) |

- ข้ามเฉพาะแถวที่ qty ว่าง/ไม่ใช่ตัวเลข
- **qty ≤ 0 (ติดลบ/0) เก็บไว้ด้วยค่าจริง** ไม่ clamp — เพื่อให้ DEL ที่ระบบติดลบแต่มีของจริงบนชั้นนับได้
- **G = 0 ไม่ได้แปลว่า "ไม่ต้องนับ" เสมอไปแล้ว (ส.ค. 2026)** — `_countableSkus` = `G ≠ 0` **หรือ** PBM Col D ∈ `{A,B,C}`
  ยังต้องมีแถวใน R01 ถึงจะนับ · หมวด Col P ตัดออกได้เสมอ · **G ติดลบยังนับ** (คือการขายของขาด)
  G ยังเป็นตัวตัดสิน **pass/audit** ในสูตร Confirm ตามเดิมทุกอย่าง — เปลี่ยนแค่ "ต้องเดินไปนับไหม"
  ⚠️ อ่าน G จาก `state.r01Data` เท่านั้น — เป็นแหล่งความจริงเดียว · `skuMap.systemQty` เก็บค่าดิบเหมือนกันแล้วตั้งแต่เลิก clamp (ส.ค. 2026 รอบ 2) แต่ derive มาอีกทอดและยังไม่ถูกสร้างถ้า R05 มาไม่ถึง
- **คอลัมน์ P = หมวดที่ไม่ใช่สินค้าคงคลัง → ไม่ต้องนับ (ส.ค. 2026)** — `_isNonCountR01Category()` ติดธง `nc:1` ตอน `loadR01`
  - **ธง `nc` มี 2 ชนิด (ก.ย. 2026):**

    | ธง | หมวด | พฤติกรรม |
    |---|---|---|
    | `nc:1` | ขึ้นต้น `11.` (`R01_NON_COUNT_PREFIXES`) | ตัดเด็ดขาด ชนะทั้งยอดและชั้น A/B/C |
    | `nc:2` | มีคำว่า `DELETE` (`R01_STOCK_ONLY_KEYWORDS`) | นับเฉพาะ `G ≠ 0` — **ชั้น A/B/C ดึงของยอด 0 เข้าไม่ได้** |
    | ไม่มีธง | หมวดปกติ | `G ≠ 0` **หรือ** ชั้น A/B/C (REVIEW นับเฉพาะ `G ≠ 0` — 20 ต.ค. 2026) |

  - ⛔ **`DELETE` อยู่ใน `R01_STOCK_ONLY_KEYWORDS` เท่านั้น ห้ามย้ายกลับไป `R01_NON_COUNT_KEYWORDS`**
    745 รายการยังมียอดคงเหลือ (ติดลบ 29) และมีบาร์โค้ดครบทุกตัว = ของบนชั้นที่ต้องเดินไปนับ · ส่วนที่ยอด 0 (~6,100) ต้องไม่โผล่เป็นงานแม้จัดชั้น A/B/C/REVIEW ไว้
    `R01_NON_COUNT_KEYWORDS` ต้องคงอยู่เป็น array ว่าง — `tools/check-r01-parity.js` ดึงบรรทัดนี้ด้วย regex ลบแล้ว exit 2
  - ⚠️ อ่านธงแบบ truthy ตอน sticky แล้วเก็บค่าที่เข้มที่สุด (`1` ชนะ `2`) — doc เก่าที่มีแต่ `nc:1` ต้องให้ผลเท่าเดิมเป๊ะ
  - ⚠️ **กติกาอยู่ 3 ที่ ต้องแก้พร้อมกัน:** `index.html` · `auto-r01/auto_r01_import.py` · `tools/list-r01-categories.js` แล้วรัน `node tools/check-r01-parity.js "<Allstock.CSV>"` (ต้อง exit 0 · checker ดึงทั้ง 2 ชนิดมาเทียบ)
  - ⚠️ ธง `nc` ตรึงลง cloud ตอน parse — แก้กติกาแล้วต้อง `python auto_r01_import.py --resync-nc --yes` ถ้าอยากให้มีผลกับรอบนับที่ทำอยู่ (เขียนเฉพาะ `data_json` ไม่แตะ version/baseline/r16 · ต้องรันก่อน deploy)
  - เทียบเลขหมวดนำหน้า/คำสำคัญ **ไม่เทียบข้อความเต็ม** — ชื่อหมวดในไฟล์จริงมีช่องว่าง/วรรคตอนไม่คงที่
  - ⚠️ **เก็บแค่ธง `nc` ห้ามเก็บข้อความหมวดลง `r01Data`** — doc `{branch}_r01` มีเพดาน 1 MiB · ข้อความไทย ~45 ตัวอักษร × 5,400 แถว ≈ 750 KB ชนเพดานทันที
  - ตัดออกเฉพาะจาก `_countableSkus` เท่านั้น — SKU ยังอยู่ครบ: สแกนได้ · Confirm ได้ผลถูกต้อง · เห็นในรายการสินค้า
  - `auto-r01/auto_r01_import.py` เขียนธง `nc` ด้วยกติกาเดียวกันแล้ว (ส.ค. 2026) — **แก้กติกาฝั่งใดฝั่งหนึ่งต้องแก้อีกฝั่งพร้อมกันเสมอ** (ตรวจ parity ได้ตาม `auto-r01/TODO-safe-enable.md`)
- Re-upload: `state.r01Data = []` ก่อน → `rebuildMaps()` — scanData ของ SKU เดิมไม่ถูกรีเซ็ต
- **WH ถูก auto import ทุกเช้าแล้ว (ส.ค. 2026)** — เดิมห้าม re-upload กลางรอบ ตอนนี้เป็นพฤติกรรมปกติที่ยอมรับแล้ว
  ผลที่ตามมาและต้องรู้: **R16.104/103 ของ WH ถูก invalidate ทุกวัน** (`_loadWhR16CloudTimelines()` เช็ค `meta.r01Version !== state.r01Version` → `_clearWhR16Kind()`)
  Supervisor ต้องอัป R16 ชุดใหม่ก่อน Confirm ทุกวัน · `systemQty` ขยับใต้รอบนับที่ค้างอยู่ → Recheck ตัดสินด้วยยอดวันใหม่
  ถ้ารบกวนงานคลัง เอา `"WH"` ออกจาก `AUTO_BRANCHES` ในสคริปต์ (ไม่ต้องแตะ `index.html`)
- **สาขายา (SRC/KKL/SSS): re-upload R01 ทุกวันได้ตั้งใจ** (baseline หลัง restock) — ดู "R01 Daily Reset" ด้านล่าง
- ⚠️ **ห้ามอัปไฟล์ `Allstock.CSV` (รวมทุก branch) ผ่านหน้าเว็บ** — `loadR01` ไม่อ่าน Col D เลย และ `qtyMap.set()` ใน `_rebuildCountableSkus()`/`rebuildMaps()` เป็น last-wins
  SKU unique 6,687 ตัวมี 5,373 ตัวโผล่ใน ≥2 branch → ทุกสาขาจะได้ยอดของ branch ท้ายไฟล์ · ให้ใช้ auto-r01 หรือไฟล์ export แยก branch เท่านั้น

### R01 Daily Baseline (สาขายา เท่านั้น — เปลี่ยนพฤติกรรม July 2026)

Re-upload R01 บน**สาขายา** (`_isPharmacyBranch()` → SRC/KKL/SSS):
- **audit ที่เภสัชยังไม่ verify อยู่รอด** (ไม่รีเซ็ต — `resetUnverifiedAuditForNewR01` ถูกลบแล้ว) เภสัชสแกนรีเช็คเทียบ systemQty ใหม่ได้เลย
- **ล้าง R16 เมื่อวานทันที** ผ่าน `_clearR16ForNewBaseline()` (maps + `r16Loaded=false` + badge + `updateConfirmBtn()`) — ปุ่ม Confirm ผู้ช่วยล็อคจนอัพ R16 วันใหม่ · เหตุผล: systemQty ใหม่รวมยอดขายเมื่อวานแล้ว บวก R16 เก่าซ้ำ = ผิด
- item ที่นับก่อน baseline (`_isPreBaselineItem` — timestamp เก่ากว่า `_r01BaselineAt` เกิน `_R01_STALE_TOL_MS` 5 นาที) ถูก **freeze**: `reEvaluateAuditItems` ข้าม (audit ไม่ flip, pass เก่าคง pass ถาวร) และ `getPharmacistAuditEffectiveQty` คืน recheckQty ตรงๆ ไม่บวก R16
- ไม่แตะ item ที่มี `auditor` (เภสัชยืนยันแล้ว = final) — เหมือนเดิม
- **WH ไม่มีพฤติกรรมนี้** — ทุกจุด gate `_isPharmacyBranch()`

**มี 2 เส้นทางที่ทำให้ baseline ขยับ — ลงเอยที่ `_applyR01BaselineUpdate()` เหมือนกัน:**

| เส้นทาง | เขียน `r01BaselineAt` ที่ไหน | ใครอ่าน |
|---|---|---|
| อัพมือผ่านเว็บ | **session doc** (`syncToFirestore` พา `_r01BaselineAt` ลงไป) | 5 จุดเดิม: `startScanSessionListener` / `syncToFirestore` / `pullFromCloud` / `restoreFromFirestore` (+ v2 metadata sync) |
| **ออโต้ (`auto-r01/`)** | **master doc `{branch}_r01`** | listener ของสาขายาใน `startWhMasterListeners()` → `_applyR01BaselineUpdate(mb, data)` |

- สคริปต์ **แตะ session doc ไม่ได้** เพราะ `scanData` ฝังรวมอยู่ในก้อน `session_data_json` (schema v1) จึงพา baseline ผ่าน master doc แทน
- ส่ง `data` (doc ที่ listener ได้มาแล้ว) เป็น param ที่ 2 เพื่อไม่ต้อง `.get()` ซ้ำ — doc ใหญ่ (SRC ~540 KB) การอ่านซ้ำคือ read เปล่า
- `_adoptedMasterBaselineAt` จำค่าที่ adopt แล้วใน page session นี้ · **ห้ามลบ** — `startNewCount()` (โหมดล้าง R01: สวิตช์ `PHARMACY_KEEP_R01_ON_NEW_COUNT` ปิด / เครื่องรุ่นเก่า) ตั้ง `_r01BaselineAt=''` ถ้าไม่มีตัวจำ listener จะ adopt ค่าเดิมซ้ำแล้ว toast หลอก + ล้าง R16 ฟรี · ตั้งแต่ 28 ต.ค. 2026 โหมดคง R01 (ค่าเริ่มต้น) **ไม่รีเซ็ต baseline** แล้ว (ห้ามกลับไปรีเซ็ต — ดู CLAUDE.md §สาขายาเริ่มนับใหม่ไม่ล้าง R01)
- **toast ของเส้นทางออโต้เหลือแค่ `กำลังโหลดข้อมูล..` (ก.ย. 2026)** — เดิมอธิบายยาวว่า R16 ถูกล้างและต้องอัปใหม่ก่อน Confirm (ผู้ใช้ขอให้สั้นลงเพราะเห็นทุกเช้าที่บอทรัน)
  - ⛔→ **15 ต.ค. 2026 (ผู้ใช้สั่ง): ปิด toast นี้ทั้งหมดแล้ว** — สวิตช์ `R01_BASELINE_TOAST` (ค่าเริ่มต้น `false`) · แทรกขึ้นระหว่างล็อกอินที่มีหน้าโหลดเต็มจอแจ้งสถานะอยู่แล้ว · ปิดเฉพาะตัวข้อความ: baseline/ล้าง R16/badge ทำงานทุกรอบเหมือนเดิม (สถานะยังบอกผู้ใช้ที่ badge R16 "ยังไม่โหลด" + ปุ่ม Confirm ถูก disable) · ทางถอย `let R01_BASELINE_TOAST=true;` · เทส `r01-baseline-toast.spec.js`
  ตัดได้เพราะสถานะยังบอกอยู่ 2 จุด: **badge R16 เปลี่ยนเป็น "ยังไม่โหลด"** และ **ปุ่ม Confirm ถูก disable** (`updateConfirmBtn` อิง `state.r16Loaded`) · กดยังไงก็ติด toast `กรุณาโหลดไฟล์ R16.104 ก่อนยืนยัน`
  ⚠️ ถ้าจะแก้ให้สั้นกว่านี้หรือตัด toast ทิ้ง **ห้ามแตะ 2 จุดนั้น** ไม่งั้นอัป R16 เก่าซ้ำแล้ว Confirm ผิดแบบเงียบ · ข้อความของ**เส้นทางอัพมือผ่านเว็บ** ยังยาวเหมือนเดิมโดยเจตนา (คนกดเองรู้ว่าต้องทำอะไรต่อ)
  เทสตรึงไว้ที่ `tests/specs/logic/r01-baseline-toast.spec.js`
- **WH ไม่ใช้เส้นทางนี้** — `_applyWhR01Doc()` adopt ด้วย `r01Version` อยู่แล้ว และ `_loadWhR16CloudTimelines()` ล้าง R16 ให้เองเมื่อ `meta.r01Version` ไม่ตรง

**Cross-device sync:** `_r01BaselineAt` (module-level, ไม่ใช่ใน state) persist ใน `r01BaselineAt` field — ทุกเครื่องเช็ค `cloud.r01BaselineAt > local._r01BaselineAt` ใน `startScanSessionListener`/`syncToFirestore`/`pullFromCloud`/`restoreFromFirestore` → ถ้าใหม่กว่า เรียก `_applyR01BaselineUpdate()` โหลด R01 จาก `${branch}_r01` master doc + `_clearR16ForNewBaseline()` (นี่คือกลไกล้าง R16 ข้ามเครื่อง — จุด adopt R16 จาก session doc ทั้งหมด gate ด้วย `s.r16Loaded===true` เครื่องอื่นจึงไม่มีทาง "ล้างตาม" เอง) · เครื่องอัพ R01 เรียก `syncR16MetaToFirestore()` เขียน `r16Loaded:false` ลง `_r01` doc ด้วย

**Workflow รายวัน:**
| วัน | ขั้นตอน |
|---|---|
| Day 1 | อัพ R01 → ผู้ช่วยสแกน → อัพ R16 เย็น → Confirm → ไม่ตรง = ~~Audit~~ **`stock_adjustment` ตรง (29 ก.ย. 2026 — ไม่ผ่าน Audit)** |
| Day 2 | อัพ R01 ใหม่ (**Audit เดิมที่ค้างอยู่**คงอยู่ · R16 ถูกล้าง) → เภสัชสแกนรีเช็ค Audit เดิมเทียบ systemQty ใหม่ → ยืนยัน (ตรง=pass / ไม่ตรง=stock_adjustment) · ผู้ช่วยสแกนนับวันใหม่คู่ขนาน → อัพ R16 เย็น → Confirm |

⚠️ **หลัง 29 ก.ย. 2026 Stock Adj ตรงจากรอบแรกไม่ได้รีเบสกับ R01 วันถัดไปอีกแล้ว** — ใบปรับสต็อกใช้ `effectiveQty − systemQty` ที่แช่ไว้ตอน Confirm (R16 ต้องครอบ [เวลา export R01 → เวลานับล่าสุด] ให้ครบก่อน Confirm ไม่งั้นความคลาดไหลเข้าใบตรงๆ) · ↺ เป็นทางแก้รายตัว

⚠️ ของที่รอรีเช็คแล้วถูก**ขายระหว่างวัน**ก่อนเภสัชสแกน จะไม่ถูกชดเชย R16 (by design — เทียบตรง) → แนะนำรีเช็คให้เสร็จก่อนอัพ R16 เย็น

### R05.106
| Col | Index | Field |
|---|---|---|
| A | 0 | Barcode |
| **B** | **1** | **unitPrice — ราคาต่อหน่วยของบาร์โค้ดนั้น (ตัวตัดสินกฎกรอกจำนวน ตั้งแต่ ก.ค. 2026)** |
| E | 4 | SKU |
| G | 6 | unitName |
| H | 7 | unitMultiplier |

⚠️ อย่าสับสนกับ **R05.105** ซึ่งเป็นไฟล์ราคาคนละตัว (ใช้แนบในใบปรับปรุงสต็อก: ColB=SKU, ColE=หน่วย, ColH=ราคา, กรอง ColF===4)

- ราคาว่าง/อ่านไม่ออก → `null` = ต้องสแกนทีละชิ้น (fail-safe) · แถวที่ไม่มี Barcode หรือ SKU ถูกข้ามเหมือนเดิม
- **ข้อยกเว้นเดียวของกฎราคา (ส.ค. 2026): สินค้าที่ระบบว่าง `G ≤ 0` กรอกได้แม้ราคา ≥ 1,000 หรือไม่มีราคา — แต่รับเฉพาะค่า `0`**
  - จำเป็นเพราะกติกา A/B/C ดึง `G=0` เข้าตัวหาร Progress แต่ "ชั้นว่างจริง" คือเคสปกติของกลุ่มนี้ → สแกนไม่ได้ (ไม่มีของให้ยิง) และปุ่ม 🚫 ติดเงื่อนไข `systemQty>0` → ค้าง `pending` ถาวร
  - ไม่ขัดเจตนากฎเดิม: กฎกันการ "พิมพ์เลขผิดแล้วยอดพอง" ซึ่งการกรอก `0` ทำไม่ได้ · ของแพงที่มีของจริงบนชั้นยังต้องสแกนทีละชิ้น
  - `_canEnterZeroOnly()` = เงื่อนไขแสดงช่อง · `_canEnterCountQtyValue()` = เงื่อนไขรับค่า — **แก้พร้อมกันเสมอทั้ง 5 จุด** (`renderScanList`, `patchScanRow`, `updateInlineQty`, `updatePopupQty`, `renderPopupTable`)
  - ⚠️ อ่าน G ผ่าน `_rawSystemQty()` (map `_r01RawQty` จาก `_rebuildCountableSkus()`) **ห้ามใช้ `skuMap.systemQty`** — ค่าดิบเท่ากันแล้ว (เลิก clamp ส.ค. 2026 · `_clampNeg=false` ทุกสาขา · `negSys` เป็น `false` เสมอ) แต่ `skuMap` derive มาอีกทอดและยังไม่ถูกสร้างถ้า R05 มาไม่ถึง (`rebuildMaps()` early-return) ส่วน `_r01RawQty` ถูกสร้างก่อน early-return นั้น · คอมเมนต์ใน `index.html` เหนือ `_countableSkus`, ใน `_rebuildCountableSkus()` และเหนือ `_rawSystemQty()` ยังเขียนว่าสาขายา clamp อยู่ — **ล้าสมัย อย่าเชื่อ**
  - รายละเอียดเต็ม + ปุ่ม `📦 ค้างส่ง` ที่คู่กัน: ดู `CLAUDE.md` §กฎราคา และ §Status Lifecycle
- `rebuildMaps()` เก็บราคาไว้ทั้งสองระดับ: ต่อบาร์โค้ดใน `skuMap.barcodes[].unitPrice` (ใช้ตอนสแกน) และต่อรายการใน `skuMap.unitPrice` ที่ `_baseUnitPrice()` เลือกจากบาร์โค้ดตัวคูณต่ำสุด (ใช้คุมช่อง QTY)
- `global_r05` เป็น doc กลางใช้ร่วมทุกสาขา มีเพดาน 1 MiB — toast ตอนอัปโหลดโชว์ขนาดจริงและเตือนที่ 800 KB
- **เก็บบน cloud เป็น array-of-arrays** `[[barcode,SKU,unitName,mult,price],...]` (`format:'r05a1'`) — object form ที่ 10,619 บาร์โค้ด = 1,069 KB **เกินเพดานจริง** เขียน/อ่านผ่าน `_serializeR05()` / `_parseR05Json()` เท่านั้น (parser ยังรองรับ object form เดิม)
- **มีบอทอัปให้ทุกเช้าแล้ว** — stock agent (`agent/` · 07:00) ดึง R05.106 จาก MSSQL ของ ProMaxx แล้วส่งให้ `auto-r05/` ตรวจด่านและเขียน `global_r05` · บอทคลิกหน้าจอ `BOT05106` ที่เคย export CSV ให้ ปิดแล้ว 28 ธ.ค. 2026 (`CLAUDE.md` §🔌)
  - ⚠️ **หัวคอลัมน์ที่สคริปต์ตรวจต้องตรงตำแหน่ง 5 ตัว** — `CF_BARCODE`(0) · `CF_FMLPRICE`(1) · `CF_ITEMID`(4) · `CF_UNITNAME`(6) · `CF_BASEMULTIPLE`(7) · ProMaxx เปลี่ยนรูปแบบรายงานเมื่อไร ต้องแก้ทั้งตารางด้านบน, `loadR05()` และ `auto-r05/auto_r05_import.py` พร้อมกัน
  - ⚠️ **ตรรกะ parse + serialize อยู่ 2 ภาษา** — แก้ฝั่งใดฝั่งหนึ่งต้องแก้อีกฝั่งเสมอ แล้วรัน `node tools/check-r05-parity.js "<R05.106.CSV>"` (เทียบถึงระดับสตริง JSON ไม่ใช่แค่โครงข้อมูล)
  - บอทไม่เขียนถ้าเนื้อหาเหมือนเดิมทุกไบต์ ⇒ วันปกติไม่มี write และไม่มี toast · รายละเอียดด่านทั้ง 8 อยู่ใน `auto-r05/README.md`

### R16.104 — Document Types (Col C)

> ไฟล์ R16 export รวมทุกสาขา + WH ในไฟล์เดียว → Col C prefix เป็น filter หลัก

| Col C prefix | ประเภท | ผลต่อ effectiveCnt | WH |
|---|---|---|---|
| ORCM, OCTM | ยอดขาย | **บวกกลับ** → `r16SalesMap` | **บวกกลับ เฉพาะแถว Col A≠`1`** (ขายจากคลัง) · Col A=`1` (Front Store) **ข้าม** — ดู "ขายหน้าร้านของ WH" ด้านล่าง |
| OTFB, ORTS | รับเข้าคลัง | **หักออก** → `r16InboundMap`. **SRC เท่านั้น:** OTFB ใช้ Col A — Col A=`0`/ว่าง (คลังส่ง) → **ข้าม**; Col A=`1` (สาขาส่ง) → **บวกกลับ**. KKL/SSS: OTFB ทุกแถวเป็น inbound ตามปกติ | ใช้ |
| OTFI | ดูด้านล่าง | branch-aware | ดูด้านล่าง |
| ORDS | ใบปรับปรุง**ลด** (ไม่ใช่ขาย/รับเข้า) | **ข้าม** (ไม่อยู่ใน prefix — ⛔ ห้ามเพิ่ม: ใบปรับปรุงไม่ใช่สิ่งที่ต้องชดเชยตอน Confirm) | ข้าม |

💡 **R16.104 = รายงานเอกสารขาออก (`O…` + `BYUSE`) — มี ORDS อยู่แล้ว** (ไฟล์จริง SRC 28/9/2026: 8 ใบ · 193 บรรทัด · `SYSVOUCHERID 31` · `FSTOCKMAIN −1` · 1 ใบหลายบรรทัดต่อ SKU) ⇒ การ์ด **🧾 ตรวจกับ ERP** ในป็อปอัพ 📦 ใช้ไฟล์นี้ตรวจว่า ORDS ไหนเข้าระบบแล้ว (parser แยก `_parseAdjErpRows` — ไม่แตะ `loadR16`) · **IRPS ไม่อยู่ใน R16.104** · ไม่มีคอลัมน์ LOT · ดูกติกาที่ CLAUDE.md §🧾 ตรวจกับ ERP

⚠️ **SRC ("อนิน สาขาแยกชากค้อ")** สาขา+คลังอยู่ `SYSBRANCHID` เดียวกัน (`0`) แต่**แยกได้ด้วย Col A = `SYSWAREHOUSEID`**: `0` = Warehouse (คลังชากค้อ) · `1` = Front Store (= SRC · ตรงกับ Allstock Col B) → OTFB **และ OTFI** ใช้ Col A (`isSrcOtfb` / `isSrcOtfiSkip` ใน `loadR16`) สาขาอื่น (KKL/SSS) ไม่มี carve-out นี้

**OTFI — ทิศสองทาง (สาขายา KKL/SSS):**
- Col A (index 0) = `'1'` → สาขา→คลัง (โอนออก) → **บวกกลับ** (`r16SalesMap`)
- Col A = `'0'` หรือว่าง → คลัง→สาขา (รับเข้า) → **หักออก** (`r16InboundMap`)

**OTFI (SRC · แก้ 29 ก.ย. 2026):**
- Col A = `'1'` (หน้าร้านโอนออก) → **บวกกลับ** เหมือน KKL/SSS
- Col A = `'0'`/ว่าง (**คลังชากค้อโอนออก**) → **ข้าม** — ของไม่ได้เข้าหน้าร้าน
- หลักฐาน (R16 28 ก.ย. 2026 · 1,836 แถว): OTFI ทุกแถวมี `FSTOCKMAIN = -1` = ขาตัดของออกจากคลังตาม Col A (Col A=0 470 แถว/36 ใบ · Col A=1 3 ใบ) · ยอด R01 เช้า (แช่บน item) + การเคลื่อนไหวหน้าร้าน เทียบ Allstock ปลายวัน: **11/12 SKU หน้าร้านไม่ขยับตาม OTFI จากคลัง · 0/12 ขยับ**
- เดิมหักเป็น "รับเข้า" ⇒ ของที่นับตรงติด audit/Stock Adj · วันที่ 28 ก.ย. โดน **14/16 รายการ** (เช่น 900202: รีเช็ค 2 · ระบบ 2 · OTFI คลัง 1 → `2−1=1≠2`)
- ⛔ **ห้ามขยายไป KKL/SSS โดยไม่มีไฟล์ของสาขานั้นยืนยัน** — Col A=`0` ของ KKL/SSS คือตัวร้านเอง (Main KKL/Main SSS = `SYSWAREHOUSEID 0`) ความหมายอาจกลับด้าน
- ยังไม่ยืนยัน: ORCM/OCTM ที่ Col A=0 (ขายจากคลังชากค้อ · 43 แถว/วัน) ยังถูกบวกกลับให้หน้าร้าน — ทดสอบได้แค่ 1 SKU (ผลบอกว่าไม่กระทบหน้าร้าน) ต้องเก็บตัวอย่างเพิ่มก่อนแก้ · ไฟล์ 7 ต.ค. 2026 (`16104all.CSV`) มี 25 แถว/25 SKU/182 ชิ้น — ฝั่ง SRC ยังไม่แก้ (เป็นด้านกลับของหัวข้อ "ขายหน้าร้านของ WH" ด้านล่าง)
- เทส `tests/specs/logic/r16-src-otfi.spec.js` (ตรึงทั้ง "SRC ข้าม" และ **"KKL ต้องเหมือนเดิมเป๊ะ"**)

**ขายหน้าร้านของ WH (ORCM/OCTM Col A=`1` · แก้ 8 ต.ค. 2026):**
- ไฟล์ R16.104 ของ "อนิน สาขาแยกชากค้อ" รวมสองคลังไว้ในไฟล์เดียว (`SYSBRANCHID` 0 ทั้งหมด · Col A: `0` = Warehouse · `1` = Front Store) แต่ R01 ของ WH คือแถว Warehouse เท่านั้น (`BRANCH_MAP` Col D ใน `auto_r01_import.py`) ⇒ ขายหน้าร้านไม่กระทบสต็อกคลัง
- เดิม WH บวกกลับ ORCM/OCTM ทุกแถวไม่ดู Col A (commit `87fd463` 26 มิ.ย. 2026) ⇒ ของที่นับตรงติด audit ปลอม · เคสจริง SKU 800082 (7 ต.ค.): นับ 39 = ระบบ 39, บิล `ORCMBY001261001910` 08:24:40 Col A=1 → `soldQty=1` → `effectiveQty=40` → audit
- หลักฐานจากไฟล์จริง 7 ต.ค. (955 แถว): ขาย ORCM/OCTM ที่ไม่ยกเลิก 819 แถว = Col A=1 **794** (522 SKU · 1,964 ชิ้น) + Col A=0 **25** (25 SKU · 182 ชิ้น) · WH หลังแก้เหลือ 25 แถว/182 ชิ้น · SRC เท่าเดิม 827 แถว/2,170 ชิ้น
- `loadR16` ติดธง `skipWh` ที่แถวใน `r16Data` (แถวยังอยู่ — ด่านวันที่/coverage ต้องเห็นช่วงเวลาทั้งไฟล์) แล้วข้ามตอนสะสมเข้า map · `matched` นับเท่าเดิม · toast บอกจำนวนที่ข้าม
- ⛔ เช็คเฉพาะ `colA==='1'` (fail-open) — ห้ามเปลี่ยนเป็น "เก็บเฉพาะ `0`" · ใช้กับ WH เท่านั้น · สวิตช์ `WH_R16_SKIP_FRONT_STORE` · เทส `tests/specs/logic/r16-wh-front-store.spec.js` · รายละเอียด/ทางถอย: CLAUDE.md §สูตร Confirm รอบแรก
- ยังไม่ได้ตรวจ: OTFB ของ WH (ไฟล์ 7 ต.ค. มี 1 แถว Col A=0 `FSTOCKMAIN −1` SKU 300097 ×2 — น่าเข้ากติกาเดียวกับ OTFI แต่ยังไม่มีแถวที่นับแล้วให้ยืนยัน จึงไม่แตะ)

**OTFI (WH · แก้ 8 ต.ค. 2026 — ตามทิศ Col A · เดิมไม่อ่าน Col A หักเป็นรับเข้าทุกแถว):**
- ใบ OTFI ทุกแถวมี `FSTOCKMAIN −1` = ตัดของออกจากคลังตาม Col A · ฝั่งรับของเปลี่ยนตอนมีใบรับ (ITSW → ITFW) ไม่ใช่ตอน OTFI
- **Col A=0** (คลังโอนออก) → **บวกกลับ** เหมือนยอดขาย (`isWhOtfiOut` → `isOutbound` → `r16SalesMap`/`r16RawMap`) · **Col A=1** (หน้าร้านโอนออก) → **ข้าม** (`skipWh:'otfi'`) · ว่าง/ค่าอื่น → หักเป็นรับเข้าเหมือนเดิม (fail-open) · สวิตช์ `WH_R16_OTFI_OUT` (Col A=0) + `WH_R16_SKIP_FRONT_STORE` (Col A=1)
- หลักฐาน (WH · Confirm แล้ว 7 ต.ค.): **101378** ระบบ 250 · นับ 150 · คลังส่งออก 100 @13:13 + ขายหน้าร้าน 50 @12:59 → เดิม `150+50−100=100` (audit) · ใหม่ `150+100=250` pass · **100865** ระบบ 510 · นับ 510 · หน้าร้านส่ง 2 @10:22 → เดิม 508 (audit) · ใหม่ 510 pass · ตรวจกับไฟล์จริง 16104all.CSV (7 ต.ค. · 955 แถว): OTFI Col A=0 **7 แถว/148 ชิ้น** (101378 ×100 · 101343 ×10 · 101195 ×8 · 900222 ×4 · 101351 ×1 · 990088 ×5 · 900024 ×20) · Col A=1 **8 แถว** · WH หลังแก้ขาย+OTFI ออก 32 แถว/330 ชิ้น · inbound 2 (OTFB เท่านั้น) · ข้าม 802 แถว
- ⚠️ **OTFB/ORTS ของ WH ยังเป็น inbound ทุก Col A** (ไม่แตะ) · เทส `tests/specs/logic/r16-wh-transfer.spec.js`

logic: `isOutbound = (!isWhBranch && (match(OUTBOUND) && colA==='1' || isSrcOtfbOut)) || isWhSale || isWhOtfiOut` · `isInbound = match(inbound) && !isOutbound && !isSrcOtfbSkip && !isSrcOtfiSkip` (แถว WH ที่ `skipWh` ถูกข้ามที่ลูปสะสมก่อนถึงสาขา inbound/sales)

💡 **วินิจฉัยทิศของแถว R16 ให้ดู `FSTOCKMAIN` (col 27: `+1` เข้า · `-1` ออก · `0` ไม่กระทบ) คู่กับ `SYSWAREHOUSEID`** แทนการเดาจากชื่อเอกสาร · ⚠️ ไฟล์ที่ผ่าน Excel มาแล้ว SCANCODE จะกลายเป็น `8.85274E+12` — จับคู่ SKU ยังได้เพราะถอยไปใช้ Col X แต่ควรใช้ไฟล์ export ตรงจาก ProMaxx

**Columns อื่น R16.104:**
- **Col J (9) = FCANCEL** — `1` = บิลถูกยกเลิก **ข้ามทั้งแถว** · ดูด้านล่าง
- Col O (14) = Barcode
- Col R (17) = BASEQUANTITY (แปลงเป็นหน่วยเล็กสุดแล้ว)
- Col X (23) = SKU
- TRANDATE = auto-detect จาก header row (case-insensitive match `TRANDATE`)

**Col J — FCANCEL (บิลยกเลิก · ก.ย. 2026):**

บิลที่ถูกยกเลิกยังอยู่ในไฟล์ R16 แต่**สินค้าไม่ได้ออกจากชั้นจริง** → นับเป็นยอดขายไม่ได้
เดิมไม่เคยอ่านคอลัมน์นี้ ⇒ `soldQty` พองเกินจริง → `effectiveQty` ไม่ตรงยอดระบบ → **ของที่พนักงานนับถูกต้องติด audit** (เคสที่ทำให้ต้องแก้)

ด่านอยู่ใน `loadR16()` ต้น loop **ก่อน**ตรรกะแยกทิศทุกตัว ⇒ กรองเหมือนกันทุกสาขา ไม่มี carve-out

⛔ **เช็คเฉพาะค่าเท่ากับ `'1'` ห้ามเปลี่ยนเป็น "เก็บเฉพาะ `0`"** — ถ้าวันหนึ่ง export ไม่มีคอลัมน์นี้ หรือส่งค่าว่าง/`null` มา กติกา "เก็บเฉพาะ 0" จะทิ้งทุกแถวเงียบๆ แล้วยอดขายเป็น 0 ทั้งไฟล์ ⇒ **ติด audit ยกแผง = แย่กว่าบั๊กเดิม**
แบบที่ใช้อยู่ ถ้าคอลัมน์หายจะกลับไปให้ผลเท่าพฤติกรรมก่อน ก.ย. 2026 เป๊ะ (ตรึงไว้ที่ `tests/specs/logic/r16-cancel-filter.spec.js`)

⚠️ **ต้องกรองตอน parse เท่านั้น** — `_whR16Rows()` ย่อข้อมูลเหลือ `[sku, ยอดขายรวม, ยอดรับเข้ารวม, raw[], raw[]]` **ไม่มีคอลัมน์ดิบเหลือเลย** ทั้งใน Firestore chunks และ IndexedDB cache ⇒ กรองทีหลังทำไม่ได้

⚠️ **ไม่มีตัวไหนทำให้ chunk เก่าหมดอายุตามรุ่นของ parser** (`version`/`generation`/`countResetAt`/`r01Version` ไม่ผูกกับตรรกะ) ⇒ **หลัง deploy ต้องอัปโหลด R16.104 ใหม่ 1 ครั้ง** ถึงจะมีผล

⚠️ **ไม่ใช้กับ R16.103** (`loadR16_103`) — เป็นรายงานคนละตัว ยังไม่ยืนยันว่ามีคอลัมน์นี้ · จะใส่ต้องตรวจกับไฟล์จริงก่อน

**Upload date sync (cross-device):** `loadR16()` เขียน `r16UploadedAt`+`r16Loaded` ลง master doc `${branch}_r01` ผ่าน `syncR16MetaToFirestore()` (merge, ไม่ใช่ session doc) — อ่านกลับทุก login ผ่าน `_applyR16MetaFromDoc()` ใน `restoreMasterFromFirestore()` เหมือน pattern ของ R01 ดู Known Pitfalls ด้านล่าง

**R16.104 timeline ของสาขายาบน Cloud (บอท `auto-r16` · 13 ต.ค. 2026):** `R16104.CSV` ของ BOTR16104 = เอกสารจ่าย "วันนี้วันเดียว" ของ 3 สาขาในไฟล์เดียว (`SYSBRANCHID` 0=ชากค้อ SRC+WH ปน Col A · 4=เก้ากิโล KKL · 5=ศรีราชา SSS · ชื่อสาขาใน `NAME` idx 31) — **`loadR16` ไม่กรองสาขาเอง** บอทจึงแยกแถวตาม `SYSBRANCHID` แล้วพอร์ต `loadR16` (กติกา non-WH) เป็น `build_timeline()` ใน `auto-r16/auto_r16_import.py` → เขียน `{branch}_r16_104_meta` + chunks `{branch}_r16_104_{gen}_{idx}` (รูปแบบเดียวกับ `WH_r16_104_*` · `_whR16Rows`/`_chunkWhR16Rows`) + ประกาศ 3 field ที่ master · Desktop สาขายา (ไม่ PDA) โหลดผ่าน `_loadPharmacyR16Timeline()` (สวิตช์ `PHARMACY_R16_CLOUD_TIMELINE`) · กติกา/ข้อห้าม/ทางถอยอยู่ CLAUDE.md §R16.104 timeline ของสาขายาบน Cloud · ด่านของบอท/ติดตั้ง/Task อยู่ `auto-r16/README.md` · parity เทียบ `loadR16` ทุกไบต์: `tests/specs/logic/auto-r16-parity.spec.js` · ⚠️ **รูปแบบ `TRANDATE` ต่างกันตามเครื่อง export** (เครื่องพัฒนา `13/10/2026 13:06:32` · BIGYAMAINPC `14-Oct-26 09:17:17`) — `parseTranDate()` ของแอปอ่านแบบหลังไม่ได้ (→ `null` → ยอดขายไม่ถูกนับ) บอทจึงแปลงด้วย `normalize_tran_date()` ก่อนเก็บ timeline (ข้อยกเว้นเดียวของ parity "สตริงดิบ") · อย่าให้ `parse_tran_date()` อ่านชื่อเดือนเอง

### R16.103 (WH only) — Document Types

> **สาขายา (SRC/KKL/SSS · พ.ย. 2026) ใช้ R16.103 คนละทาง — "หักออก" ไม่ใช่ "บวกกลับ":** บอท `auto-r16` (flag `--r103*` · ค่าเริ่มต้นปิด) อ่าน `R16103.CSV`
> แล้วต่อใบรับ (`FSTOCKMAIN` +1 พอดี · ประเภท IRNC/IRVC/IRNM/ICSM/ITFB/ITFW/IRCN/ITFS · ไม่มี IRPS · Col A = คลังของ R01: SRC 1 · KKL/SSS 0 · ลงหลังเวลา R01)
> เข้าช่อง "รับเข้า" ของ timeline R16.104 → สูตร Confirm เดิมหักเฉพาะใบที่ลง ≤ เวลาสแกน (ของที่รับก่อนนับอยู่บนชั้นแล้วแต่ R01 ไม่รู้)
> + **เอกสารรออนุมัติ (`R04.166.CSV` · 17 พ.ย. 2026):** ใบรับที่รออนุมัติมี `FSTOCKMAIN` **0** ใน R16.103 (ไฟล์จริง SSS `ITFS…`) — เลขที่ (คอลัมน์ C ทั้งสองไฟล์) อยู่ใน R4166 **และ** 0 = หัก + ไม่ตัดด้วยเวลา R01 ·
>   อยู่ใน R4166 แต่ +1 = กติกาปกติ (กันหักซ้ำ) · `FPROCESS` = 1 ทุกแถว ใช้แยกใบรออนุมัติไม่ได้ · R4166 = รายงานรายเอกสาร 19 คอลัมน์ (คอลัมน์ C = `TRANNO` · ไม่มี SCANCODE/BASEQUANTITY/FSTOCKMAIN)
> ⛔ ห้ามเอากติกาตารางด้านล่าง (ของ WH) ไปใช้กับสาขายา และห้ามเอาสาขายาเข้า `loadR16_103` · ⏳ ยังไม่ได้ยืนยันกับไฟล์จริงของสาขายา
> รายละเอียด/ข้อห้าม/ทางถอย: CLAUDE.md §📥 ใบรับ R16.103 ของสาขายา + §📥➕ เอกสารรออนุมัติ R4166 · `auto-r16/README.md`

| Col C prefix | ประเภท | ผลต่อ effectiveCnt |
|---|---|---|
| IRNC, IRVC, IRNM, ICSM, ITFB, ITFW, IRCN (`FSTOCKMAIN +1`) | รับเข้ายังไม่ขึ้นชั้น | **บวกกลับ — เฉพาะเอกสารที่ `TRANDATE ≤ เวลา R01`** → `r16_103Map` |
| IPOS (`FSTOCKMAIN 0`) และทุกแถวที่ `FSTOCKMAIN` เป็นตัวเลข 0 | ไม่ตัด stock หลัก | **ข้าม** (ตัดตอนโหลด · ไม่เข้า map) |

⚠️ **คำอธิบายเดิม "อยู่ใน systemQty แต่พนักงานไม่ได้นับ → บวกกลับ" ใช้ไม่ได้กับข้อมูล ต.ค. 2026 (แก้ 14 ต.ค.):** (1) IPOS ทุกแถว `FSTOCKMAIN=0` (774/774 ไฟล์ 1–14 ต.ค. · 667/667 ไฟล์ มิ.ย.) = ไม่ตัด stock หลัก ไม่เข้า R01 (ระบบ < ยอด IPOS ทุกบรรทัดที่ตรวจ) (2) ไฟล์รายวันทุกแถวลงหลัง R01 (14/10: 134/134 หลัง 07:31) → ใบที่ลงหลัง R01 ไม่อยู่ใน systemQty จึงไม่มีอะไรให้บวกกลับ · ใบ +1 ที่ลงก่อน R01 นับ = ระบบ (136 บรรทัด) ⇒ บวกกลับ = audit ปลอม · สวิตช์ `WH_R16_103_SKIP_NO_STOCK` (ตัดตอนโหลด · หา header `FSTOCKMAIN` ตามชื่อ · ข้ามเฉพาะ "ไม่ว่าง + ตัวเลข = 0" · fail-open) + `WH_R16_103_BEFORE_R01_ONLY` (ตอนอ่าน · `state.r01Version` ต้องเป็น ISO ไม่งั้นไม่กรอง) · **ต้องอัป R16.103 ใหม่หลัง deploy** (chunk ไม่มี FSTOCKMAIN) · ⛔ ห้ามอัปข้ามวัน · ⏳ ของขึ้นชั้นแล้วแต่ใบลงหลัง R01 (400210/200241) ยังเป็น audit — ต้องใช้สูตร "หักออก" (งานแยก) · รายละเอียด/ข้อห้าม/ทางถอย: CLAUDE.md §WH R16.103 ไม่บวกกลับใบที่ไม่อยู่ใน R01
ปุ่มแสดงเฉพาะ Desktop WH (`window.innerWidth > 600 && currentBranch === 'WH'`)

⚠️ **ไฟล์ R16.103 ของ "อนิน สาขาแยกชากค้อ" ก็รวมสองคลังเหมือน R16.104 (แก้ 8 ต.ค. 2026):** Col A=`0` = Warehouse · `1` = Front Store · **WH ข้ามแถว Col A=`1` ทุก prefix** (`WH_R16_SKIP_FRONT_STORE` · เช็ค `'1'` ตรงๆ = fail-open · แถวที่ข้ามนับ `matched` เท่าเดิม · toast บอกจำนวน · สาขาอื่นไม่เปลี่ยน)
- ไฟล์จริง 8 ต.ค. (309 แถว · 11:06–18:01 · ไม่มีบิลยกเลิก): ตัวโหลดรับ 97 แถว = **IPOS Col A=0 96 แถว/24 ใบ/11,151 ชิ้น** (`FSTOCKMAIN 0` · ของคลังจริง) + **ITFW Col A=1 1 แถว** (`ITFW261000100` · 700129 · 310 ลัง · อ้าง `OTFI261000120` · `FSTOCKMAIN +1` ที่หน้าร้าน = หน้าร้านรับโอน) → เดิมถูกบวกเข้าคลัง · หลังแก้ WH เหลือ 96 SKU/11,151 ชิ้น (700129 = 0) · แถวที่ตัวโหลดข้ามตาม prefix: ITSW 196 (195 หน้าร้าน · ใบรอรับ `FSTOCKMAIN 0` อ้าง OTFI) · IRPS 11 · IFVP 4 · ITFS 1
- คู่กับ OTFI ของ R16.104: OTFI120 (คลังส่งออก 310) บวกกลับ + ITFW หน้าร้านข้าม ⇒ SKU 700129 ต้องลงตัว (เดิม −310+310 หักล้างกันโดยบังเอิญ แต่ที่ถูกคือ +310) · ⏳ รอยืนยันตอน 700129 ถูกนับ

💡 R16.103 = รายงานเอกสารขาเข้า (`I…`) — **คาดว่ามี IRPS (ใบปรับปรุงเพิ่ม)** จึงเป็นไฟล์ที่การ์ด 🧾 ตรวจกับ ERP ใช้ตรวจ IRPS ของสาขายา ⏳ **ยังไม่ยืนยันกับไฟล์จริงที่มี IRPS** (ตรวจ prefix `IRPS` + หัวคอลัมน์ชุดเดียวกับ R16.104) · `loadR16_103` ไม่นับ IRPS (ไม่อยู่ใน `R16_103_PREFIXES` — ⛔ ห้ามเพิ่ม)

---

## R16 TRANDATE Filter

`getSoldQtyBefore(sku, scanTimestamp)`:
- `TRANDATE <= scanTimestamp` → include (ขายก่อน/ระหว่างนับ)
- `TRANDATE > scanTimestamp` → exclude
- TRANDATE ว่าง/parse ไม่ได้ → exclude (conservative)
- ⚠️ **ด่านวันที่อ่านไม่ออก (14 ต.ค. 2026 · `R16_UNREADABLE_DATE_GUARD`)**: `loadR16()` ปฏิเสธทั้งไฟล์ (ก่อนล้าง state · R16 เดิมคงอยู่) เมื่อแถวประเภทที่ใช้ชดเชยที่ "มีค่าวันที่" อ่านไม่ออก > 5% — เพราะกติกา "parse ไม่ได้ → exclude" ข้างบนทำให้ยอดขายก่อนเวลาสแกนไม่ถูกชดเชยโดยหน้าจอขึ้น Ready ปกติ (เคส `14-Oct-26 09:17:17` จาก BIGYAMAINPC) · ช่องว่าง/บิลยกเลิก/ประเภทอื่นไม่นับ · ไม่ใช่ `r16DateMismatch` (นั่นเป็นหน้าต่างเตือนที่กดข้ามได้) · ดู CLAUDE.md §🛡️ ด่านวันที่ R16 อ่านไม่ออก

⚠️ **โค้ดกรองแค่ขอบบน ไม่มีขอบล่าง — ช่วงเริ่มต้นถูกกำหนดโดย "ตัวไฟล์" ล้วนๆ** (เหมือนกันทั้ง `getInboundQtyBefore` / `getR16103QtyBefore` — ข้อยกเว้น 14 ต.ค. 2026: **WH R16.103 มีขอบบนเพิ่มอีกข้อ = เวลา R01** (`WH_R16_103_BEFORE_R01_ONLY`) เพราะใบที่ลงหลัง R01 ไม่อยู่ใน systemQty · และข้ามแถว `FSTOCKMAIN=0` ตอนโหลด — ดู §R16.103 ด้านบน)
ไฟล์ที่อัปต้องครอบ **[เวลาที่ export R01.102 ที่ใช้อยู่ → เวลานับล่าสุด]** เท่านั้น
- ใส่รายการที่เกิด**ก่อน** R01 snapshot → ยอดพวกนั้นถูกบันทึกใน R01 อยู่แล้ว → **บวกซ้ำ** → `effectiveQty` พองเกิน → ตัดสินผิด
- ใส่ไฟล์ที่เริ่ม**หลัง**เวลานับ (เช่นนับ 10/8 แต่อัป R16 ของวันนี้) → ทุก SKU คืน 0 → **การชดเชย R16 หายหมด** → ของที่เคย pass พลิกเป็น audit ยกกอง
ไม่มี guard ในโค้ดสำหรับสองเคสนี้ — คนอัปไฟล์เป็นคนรับผิดชอบช่วงเวลาเอง

`parseTranDate()` รองรับ:
- `DD/MM/YYYY H:mm[:ss] [AM/PM]`
- `DD-MM-YY H:mm[:ss] [AM/PM]` (เช่น `25-04-26 8:07`)
- `DD-MM-YYYY H:mm[:ss] [AM/PM]`
- `YYYY-MM-DD HH:mm:ss`

`r16RawMap` ไม่ persist (in-memory only) — หลัง refresh ใช้ `r16SalesMap` (no time filter)
Debug: `console.log('[R16] TRANDATE col index:')` ใน browser Console

---

## R16 Date Mismatch Warning

หลังโหลด R16: เปรียบเทียบ TRANDATE กับ scan dates (รวม +1 วันสำหรับ cross-night / อัพ R16 เช้าก่อนสแกน)
⚠️ การคำนวณ +1 วัน**ห้ามใช้ `toISOString()`** — UTC ถอย 7 ชม. ทำให้วัน+1 กลายเป็นวันเดิม (บั๊กเดิม แก้แล้ว ก.ค. 2026 — ใช้ local format)
ถ้าไม่ overlap:
1. Toast warn 7 วินาที
2. Badge เปลี่ยน "Ready" → "⚠️ ตรวจสอบวันที่" (class `upload-file-badge-warn`)
3. `state.r16DateMismatch = true`

กด Confirm ขณะ `r16DateMismatch === true` → `r16MismatchModal` ต้อง confirm ก่อน

⚠️ **ธง `r16DateMismatch` กั้นแค่ Confirm รอบแรก (`validateAndProcess`, `_confirmWhCountItems`) เท่านั้น**
`if(matched>0) await reEvaluateAuditItems();` ท้าย `loadR16()`/`loadR16_103()` **รันต่อทันทีโดยไม่ดูธงนี้** —
อัปไฟล์ผิดช่วงแล้วสถานะ `audit`/`pass` ที่ยังไม่มี `auditor` จะถูกตัดสินใหม่ + เขียนลง `{branch}_pharmacy_audit_markers`
และ `stock_audit_log` **ทันทีก่อนที่ใครจะเห็น toast เตือน** · ตัวเดียวที่กันไว้คือ `_isPreBaselineItem()` (freeze ของที่นับก่อน `_r01BaselineAt`)
⇒ ก่อนอัป R16 ในรอบนับที่ค้างข้ามวัน ให้ตรวจก่อนว่ามีรายการที่นับ **หลัง** baseline ปนอยู่กี่ตัว:
```js
let n=0; for(const[,sd] of state.scanData) if(sd.status!=='pending' && !_isPreBaselineItem(sd)) n++;
```

---

## Product Branch Master — Col D (ส.ค. 2026)

Col D ทำ **2 หน้าที่แยกกัน** อย่าสับสน:

**1) Filter — `D` / `P` → ข้ามแถวทิ้งทั้งหมด · อื่น → เก็บ** (เดิมข้ามเฉพาะ `REVIEW`, ต่อมาข้าม `D`/`P`/`REVIEW`, ตอนนี้ **`REVIEW` ไม่ถูกกรองแล้ว** — ดู 2)
- **ไม่มี field `isP` ใน `skuMap` แล้ว** — โหมด Progress CatA, ปุ่มกรอง `CAT[A]` / `P` และแท็ก `P` ถูกถอดออกหมด

**2) การจัดชั้นตามยอดขาย — `A` = ขายดีมาก · `B` = ปานกลาง · `C` = ขายได้เรื่อยๆ · `REVIEW` = รอตรวจสอบ**
- `loadProductMaster()` เก็บตัวอักษรไว้เป็น field **`cat` เฉพาะแถว A/B/C/REVIEW** (`_isForceCountColD()` เทียบเป๊ะ trim+uppercase)
- **`A`/`B`/`C` ดึง SKU เข้า `_countableSkus` แม้ R01 จะขึ้นสต็อก 0** — สินค้าขายดีต้องเดินไปดูของบนชั้นจริงเสมอ
- ⚠️ **`REVIEW` (สินค้าใหม่/รอพิจารณาปรับ) ไม่ดึง SKU ยอด 0 เข้าชุดนับ** (20 ต.ค. 2026 · ผู้ใช้สั่ง · สวิตช์ `REVIEW_ZERO_NOT_COUNTED` ใน `_rebuildCountableSkus()`) — นับเฉพาะเมื่อ `G ≠ 0` เหมือนสินค้าทั่วไป · `cat:'REVIEW'` ยังถูกเก็บลง PBM ตามเดิม (ไม่ต้องอัป PBM ใหม่)
- ⚠️ เป็นเงื่อนไข **OR** กับ `G ≠ 0` เท่านั้น (มีแต่เพิ่ม ไม่มีตัด) — ค่าอื่นที่รอด filter (ว่าง, `N`, `E`, …) ยังนับได้ตามปกติถ้ามีสต็อก
  ผลพลอยได้: PBM ไฟล์เก่าที่ไม่มี `cat` ให้ผลเท่ากติกาเดิมเป๊ะ **จึงไม่ต้องมี feature flag / migration**
- ⚠️ **`REVIEW` ยังได้สิทธิ์ catalog เหมือน `A`/`B`/`C`** (ส.ค. 2026 รอบ 2) — ยกเว้นกติกานับยอด 0 ด้านบน: ยังอยู่ใน PBM catalog ปกติ, **ไม่ติดแท็ก DEL**, ชื่อสินค้ามาจาก PBM ไม่ใช่ R01 — ต่างจาก `D`/`P` ที่ยังถูกกรองทิ้งและติด DEL เหมือนเดิม
- ⚠️ **ห้ามเก็บ `cat` ให้ทุกแถว** — `{branch}_pm` มีเพดาน 1 MiB เหมือน `global_r05` ที่เคยชนแล้วเงียบ
- doc เก็บ `cat_coded:true` เป็น **marker สำหรับดูบน Firebase Console เท่านั้น** ว่าสาขาไหนอัปไฟล์รุ่นใหม่แล้ว — ไม่มีโค้ดอ่าน อย่าเอาไปทำ logic
- toast ตอนอัปโชว์จำนวน A/B/C/REVIEW เสมอ · **เป็น 0 = ไฟล์ไม่มี Col D** ให้ตรวจไฟล์ก่อนใช้งานต่อ

## DEL Items

SKU อยู่ใน R01 แต่ไม่อยู่ใน Product Branch Master → `isDel: true` ใน `skuMap`
- ครอบทั้ง SKU ที่ **ไม่มีในไฟล์เลย** และ SKU ที่ **ถูกกรองออกด้วย Col D = D/P** (ไม่รวม `REVIEW` อีกแล้ว) → หลัง ส.ค. 2026 จำนวน DEL เพิ่มขึ้นมาก (ตั้งใจ)
- นับ + evaluate ปกติ · เข้าใบปรับสต็อก/Export ครบ · **ยังนับใน Total SKU / Progress** ถ้ามีสต็อก (`G ≠ 0`)
- ⚠️ `isDel` = "ไม่อยู่ใน PBM" **ไม่ใช่** "ไม่ต้องนับ" — สองเรื่องนี้แยกกันคนละแกน
- **badge แดง `DEL` ขึ้นทุกตัวที่ `isDel`** (`renderPopupTable`) แต่ **ปุ่ม filter 🗑️ DEL กรองด้วย `_countableSkus` ด้วย** (ส.ค. 2026)
  เจตนา: ปุ่มนี้คือ "งานที่ต้องเดินไปหา" ไม่ใช่รายงานสินค้านอกแคตตาล็อกทั้งหมด → DEL ที่ของหมดแล้วหรืออยู่ในหมวด `11.` ไม่โผล่
  ⚠️ ก.ย. 2026: DEL ที่มาจากหมวด `DELETE` **โผล่ในปุ่มนี้แล้ว**ถ้ายังมียอด (776 รายการทั้งระบบ) — เป็นงานที่ตั้งใจให้เห็น ไม่ใช่บั๊ก
  แก้ที่ `getFilteredPopupRows()` จุดเดียว จึงมีผลกับ **Export Excel ของ filter นี้ด้วย** (ตั้งใจ — filter chain ร่วมกัน)
- **filter `'pending'` (ปุ่ม ⏳ "ยังไม่ได้นับ") = "ส่วนที่ยังไม่เข้าตัวเศษ Progress"** (ส.ค. 2026) —
  `_countableSkus.has(sku) && (status==='pending' || status==='scanning')`
  ⚠️ **ต้องตรงกับเงื่อนไข skip ใน `updateStats()` เป๊ะ** (ข้าม `pending`/`scanning`) เพื่อให้ **จำนวนแถว = ตัวหาร − ตัวเศษ** เสมอ
  - **ห้ามตัด `scanning` ออก** ไม่งั้นเกิดอาการ "สแกนจนรายการหมดแล้วแต่ Progress ไม่ถึง 100%" (ของที่รอ Confirm หายจากรายการแต่ยังไม่นับเป็นตัวเศษ)
  - **ห้ามถอด `_countableSkus`** ไม่งั้นรายการจะยาวกว่าที่เหลือจริง พนักงานเดินไปหาของที่ไม่ต้องนับ
  - label ปุ่มเป็น **"ยังไม่ได้นับ"** (เดิมชื่อ "เหลือ", เดิมกว่านั้นคือ "รอนับ") เพราะรวมของที่สแกนแล้วรอ Confirm ด้วย · key ภายในยังเป็น `pending` (ชื่อไฟล์ Export `stock_pending` จึงไม่เปลี่ยน)
  - DEL ที่ยังต้องนับยังโผล่ในรายการนี้พร้อม badge ตามเดิม (July 2026 — เดิม exclude); ปุ่ม **🗑️ DEL** ใช้กรองดูเฉพาะ DEL

---

## Export Excel (3 ปุ่ม)

### 1. exportExcel() — popup toolbar
เนื้อหา: **ตรงกับปุ่ม filter ที่เลือกอยู่ในป็อปอัพเสมอ** (ใช้ `getFilteredPopupRows()` ตัวเดียวกับที่ตารางแสดงผล — รวม status filter + staff filter + คำค้นหา) ไม่ใช่ audit/stock_adj ตายตัวแบบเดิม
คอลัมน์: SKU, Barcode, ProductName, SystemQty, CountedQty, Status, Timestamp, Audit Status
ไฟล์: `audit_${date}.xlsx` เมื่อ filter เป็น Audit, อื่นๆ เป็น `stock_<filter>_${date}.xlsx` (เช่น `stock_p_${date}.xlsx`, `stock_del_${date}.xlsx`)

### 2. exportStockAdjExcel() — History Stats tab 🔴 Stock Adj
Layout เดียวกันทั้งสาขา/WH (10 คอลัมน์):
A=Location / B=SKU / C=Barcode / D=ProductName / E=หน่วย /
F=จำนวนคงเหลือ / G=จำนวนปรับปรุง / H=Diff (sysQty−recheckQty; บวก=ขาด) /
I=พนักงานที่สแกน / J=เวลาที่นับ
ไฟล์: `stockadj_${branch}_${date}.xlsx`

### 3. exportHsCountExcel() — History Stats tab 👥 / 🧑‍⚕️
คอลัมน์: Location, SKU, Barcode, NAME, Unit, CountQty, SystemQty, Diff, ชื่อพนักงาน, เวลา

ชื่อพนักงาน:
- นับครั้งแรก: `scannedBy` (header WH "ชื่อผู้สแกน" / สาขา "ชื่อผู้ช่วย")
- รีเช็ค WH: **`recheckBy`** (ไม่ใช่ `auditor` ซึ่งเป็นหัวหน้าที่กดยืนยัน)
- รีเช็ค สาขา: `auditor` (เภสัชสแกนและยืนยันเอง)

ไฟล์: `count_` / `recheck_${branch}_${date}.xlsx`

### exportCountReportExcel() — History Stats tab 📋 (WH supervisor)

12 คอลัมน์ สร้างจาก `_buildCountReportRows()`:
A=วันที่สแกน (`firstScanAt` || `timestamp`) / B=Location / C=SKU / D=Barcode / E=Name /
F=SystemQty / G=หน่วย / H=Count / I=DIFF (countedQty−systemQty; บวก=เกิน) /
J=Recheck / K=DIFF Recheck / L=Check By

ไฟล์: `count_report_${branch}_${date}.xlsx`

---

## ปรับปรุงสินค้า — ORDS/IRPS popup (เภสัช + WH supervisor)

Panel-card `#adjustDocPanel` + popup `#adjustDocPopupOverlay` — แสดงเฉพาะ role ที่ยืนยัน
(`currentRole==='pharmacist' || 'supervisor'`) อยู่ใน `.left-panel` → **desktop-only** อัตโนมัติ (PDA ซ่อนทั้งคอลัมน์)

ชื่อปุ่มและหัวป็อปอัพเป็น **📦 ปรับปรุงสินค้า** เหมือนกัน (ก.ย. 2026 — หัวป็อปอัพเดิมเขียน "ปรับปรุง**ลด**สินค้า"
ทั้งที่ข้างในมีแท็บ IRPS ที่เป็นใบ**เพิ่ม**) · ชื่อในแท็บ `ORDS (ใบปรับปรุงลดสินค้า)` / `IRPS (ใบปรับปรุงเพิ่มสินค้า)` คงเดิม — เป็นชื่อเอกสารจริงของ ERP

**รายการที่แสดง:** เฉพาะ `status==='stock_adjustment'` แยก 2 แท็บด้วยทิศของ diff (`_buildAdjustDocRows(dir)`):
- **ORDS** = ขาด (count < systemQty) → ตัวเลขแดง
- **IRPS** = เกิน (count > systemQty) → ตัวเลขเขียว

⚠️ **diff convention ต้องตรงกับ `exportStockAdjExcel()`:** count = `recheckQty ?? countedQty`, diff = `count − systemQty`,
จำนวนที่แสดง = `Math.abs(diff)` — ถ้าแก้ convention ที่ `exportStockAdjExcel` **ต้องแก้ที่นี่ด้วย** ไม่งั้นตัวเลข 2 ที่ไม่ตรงกัน

⛔ **ใบรับเฉพาะยอดรีเช็คที่ยังสด** (ก.ย. 2026) — เป้าหมายของใบคือ *ทำให้ระบบเหลือเท่ากับยอดที่นับได้*
จึงต้องคิดจาก `si.systemQty` **ค่าสด** เสมอ (**ห้ามคำนวณด้วย `recheckSystemQty`** — จะได้ `ปัจจุบัน − ส่วนต่างเก่า`)
แต่ใช้ได้เมื่อ *ยอดที่นับยังล่าสุด* เท่านั้น · พอบอท auto-r01 อัป R01 ทุกเช้า `cnt − live` กลายเป็น `0` ได้
⇒ เดิมหลุด**ทั้งสองแท็บพร้อมกัน** (`diff>=0` / `diff<=0`) ขณะที่ badge (`_countAdjustDocItems()`) ยังนับทุก `stock_adjustment`
- `_isAdjustRowFresh(sku,sd,liveSys)` = ด่านใน `_buildAdjustDocRows()` — `_recheckBaselineSystemQty()===live` เท่านั้นถึงขึ้นใบ
  ⚠️ **ตัวกรองต้องอยู่ในฟังก์ชันนั้นจุดเดียว** เพื่อให้ตาราง · Export Text · Export Excel ใช้ประตูเดียวกัน
- `_adjustDocAudit()` คืน `{stale, noSku, settled}` · `_warnAdjustDocDropped()` เด้ง toast ตอน Export (จำนวน + สาเหตุ ไม่มีรหัสสินค้า)
  แถบ `#adjustDocWarn` ในป็อปอัพ**ถูกถอดออกตามที่ผู้ใช้สั่ง (24 ก.ย. 2026)** ⇒ toast นี้เป็นสัญญาณเดียวที่เหลือ ห้ามถอดตาม
  `stale` = ต้องรีเช็คใหม่ · `noSku` = R05.106 ยังไม่โหลด · `settled` = สดแล้วตรงพอดี **ไม่ต้องปรับ (งานจบ ห้ามไล่ไปรีเช็คซ้ำ)**
- ไม่เตือนผิดตัว: `noStock` จากรอบนับแรกไม่มี `recheckSystemQty` → fallback เป็นค่าสด ⇒ ถือว่าสด ⇒ ขึ้นใบเหมือนเดิม
- **`exportStockAdjExcel()` จงใจไม่ใช้ด่านนี้** — เป็นรายงานภาพรวม ไม่ใช่ไฟล์ import เข้า ERP · มี `skipZero`/`skipNoSku` + toast ของตัวเอง **อย่าทำให้ตรงกัน**
- เทส: `tests/specs/logic/adjust-doc-dropped.spec.js`
- ⚠️ **ทั้งหมดข้างบนเป็นกติกาสาขายา — WH คิด Stock Adj จาก "R01 ของวันที่ Recheck" (24 ก.ย. 2026 · ผู้ใช้สั่ง)**
  ฐาน = `sd.systemQty` ที่แช่ไว้ตอนยืนยันรีเช็ค (ตัวเดียวกับที่ใช้ตัดสิน) ผ่าน `_whStockAdjBaseQty()` ครบ 4 จุด: ใบ ORDS/IRPS · Audit Verify แท็บ Stock Adj · ประวัติการนับ · `exportStockAdjExcel()` · ไม่มีด่านความสด · ข้อมูลเก่าไม่มีค่า → ค่าสด
  ผลข้างเคียง: ใบ WH ไม่หายเองหลังส่ง ERP ⇒ Export ซ้ำได้เลขเดิม ระวังส่งซ้ำ · เทส: `tests/specs/logic/wh-stock-adj-base.spec.js`

**คอลัมน์:** ลำดับ / รหัสสินค้า(SKU) / ชื่อสินค้า / หน่วย(`skuDirectMap`) / จำนวน / ราคา / LOT / EXP / รวมเงิน
→ ราคา + รวมเงิน จาก R05.105 · **EXP จาก R14.102 (ของ LOT ที่เลือก)** · ช่องที่ยังไม่มีข้อมูล = `—`

**ที่มาของ LOT/ราคา (ก.ย. 2026) — ไม่ต้องแนบไฟล์แล้ว:** บอท `auto-adj/` อัป R14.102 + R05.105 ขึ้น Supabase (`adj_r14_lots` / `adj_r05_prices` / `adj_meta`) ทุกเช้า
`openAdjustDocPopup()` → `_refreshAdjMaster()` **ทุกครั้งที่เปิด** (เดิมโหลดเฉพาะตอน local ว่าง ⇒ SKU ที่เพิ่งกลายเป็น Stock Adjustment ไม่ได้ข้อมูล) ดึงเฉพาะ SKU ในใบผ่าน `_fetchAdjMasterFromSupabase(need)`
- ลำดับความสำคัญ **แยกต่อไฟล์** (`_adjSource.Lot` / `_adjSource.Price`): **ไฟล์ที่แนบเองในรอบนี้** (`'file'`) → **Supabase** (`'supabase'`) → ถ้า Supabase ไม่มี/ไม่ตอบ ใช้ `lotMap`/`priceMap` ใน `{branch}_adjlot` (`'cloud'` · `_applyAdjCloudFallback`)
  ⇒ **deploy เว็บก่อนรัน SQL/ก่อนบอทรันก็ไม่พัง** — ถอยกลับไปพฤติกรรมเดิมเอง
- ⚠️ **ต้องกรอง `gen=eq.<adj_meta.active_gen>` ทุก query** — ตารางเก็บหลาย generation (ชุดที่บอทกำลังเขียน + ชุดก่อนหน้าไว้ย้อนกลับ) ไม่กรอง = LOT ซ้ำ/ของเก่าโผล่
- ⚠️ **ต้องวนเพจละ 1,000 แถว** (`ADJ_SB_PAGE`) — Supabase ตัดผลที่ 1,000 แถวต่อ request โดยปริยาย ไม่วน = LOT หายเงียบ · เรียง `sku,seq` ให้เพจนิ่ง
- `_adjLoading` กั้น Export ระหว่างโหลด (`_adjExportBusy`) · ⚠️ **ต้องล้างธงนี้ที่ต้น `_refreshAdjMaster` ทุกรอบ** — รอบที่ถูกแซงจะ return ก่อนล้าง ถ้ารอบใหม่ไม่มี SKU ธงค้าง = Export ถูกบล็อกถาวร
- ตัวอ่าน `{branch}_adjlot` (`_readAdjlotDoc`) วิ่งคู่ขนาน **ไม่ขวาง Supabase** · ไม่แตะ state เอง · ใช้ `lotSelected` เมื่อ local ยังไม่ได้เลือกอะไร
- การ์ดโชว์ที่มา + เวลา (`_adjCardState`): `checked_at` ไม่ใช่วันนี้ → `⚠️ บอทยังไม่ได้ตรวจวันนี้` (บอทอัปเดต `checked_at` ทุกรอบแม้เนื้อหาไม่เปลี่ยน — ต่างจาก `global_r05`)
- ⛔ anon key ใน `index.html` อ่านได้อย่างเดียว (RLS) · **ห้ามใส่ service_role key** · ข้อมูลในตาราง adj_* อ่านได้โดยทุกคนที่มี anon key (ผู้ใช้ยืนยันแล้วว่ารับได้)

**การ์ดแนบไฟล์ LOT/EXP R14.102 (`handleAdjLotFile`) — เป็นทางสำรองแล้ว:**
- ไฟล์ **ColJ=SKU, ColL=LOT, ColB=EXP** (ไม่ skip header — ค่า SKU ในแถว header ไม่ตรง adjustment set เลยถูกกรองทิ้งเอง)
- ลูป parse อยู่ใน **`_parseAdjLotRows(rows, need)`** (ฟังก์ชันบริสุทธิ์) → `_lotMap: Map<SKU, [{lot, exp}]>` คู่ SKU+LOT ซ้ำเก็บตัวแรก
- คอลัมน์ LOT = `<select>` ต่อ SKU (1 SKU หลาย LOT), เลือกแล้วเก็บใน `_lotSelected` + **คอลัมน์ EXP โชว์ `exp` ของ LOT ที่เลือก** (`onAdjLotSelect` สั่ง re-render)
- **แนบไฟล์แล้วไม่ล้าง `_lotSelected` อีก** (เดิมล้างทิ้งหมด) — LOT ที่เลือกแต่ไม่มีในไฟล์ถูกกันด้วย `_adjSelectedEntry()` แทน
- render normalize format เก่า (`_lotMap` เคยเก็บ string) → `_adjlot` doc ที่ sync ไว้ก่อนเปลี่ยนยังโหลดได้ไม่ crash

**การ์ดแนบไฟล์ราคา R05.105 (`handleAdjPriceFile`) — เป็นทางสำรองแล้ว:**
- **ColB=SKU, ColE=หน่วย, ColH=ราคา, กรองเฉพาะแถว `ColF===4`** → ลูปอยู่ใน **`_parseAdjPriceRows(rows, need)`** → `_priceMap: Map<SKU, {unit, price}>`
- หน่วยใช้ R05.105 ก่อน fallback `skuDirectMap`; ราคา raw (ไม่ใส่ comma); รวมเงิน = ราคา × จำนวน

⚠️ **`_parseAdjLotRows`/`_parseAdjPriceRows` มีคู่แฝดใน `auto-adj/auto_adj_import.py`** (`parse_lot_rows`/`parse_price_rows`)
แก้ที่ใดต้องแก้อีกที่ แล้วรัน `node tools/check-adj-parity.js "<R14.102.CSV>" "<R05.105.CSV>"` (ต้อง exit 0) · **ห้ามเปลี่ยนชื่อ/signature** — ตัวตรวจดึงไปรันตรง ๆ

**ปุ่ม 💾 บันทึก LOT (`saveAdjustDocToCloud`) — Sync ข้ามเครื่อง:**
- เขียน `_lotMap`+`_lotSelected`+`_priceMap` (JSON strings) ลง doc แยก **`${branch}_adjlot`** — **เขียนตอนกดบันทึกเท่านั้น** (ไม่ใช่ทุก 3 วิ)
- ตั้งแต่มี Supabase งานหลักของ doc นี้คือ **"LOT ที่เลือก"** · `lotMap`/`priceMap` ยังเขียนต่อเพื่อเครื่องที่ยังไม่ reload ระหว่าง rollout และเป็นข้อมูลสำรองตอน Supabase ไม่ตอบ
- ⚠️ sync ได้เพราะ **กรองเหลือเฉพาะ SKU ที่ปรับ = เล็ก** — **ไฟล์ raw 200k ห้ามขึ้น Firestore** (ดู Known Pitfalls)
- ล้าง local + สถานะแหล่งข้อมูลตอน logout (`updateAdjustDocPanel`) · ล้าง local + ลบ cloud doc ตอน `startNewCount` (**ไม่แตะ Supabase** — ไม่ผูกรอบนับ แนวเดียวกับ `global_r05`)

**การ์ด 🧾 ตรวจกับ ERP (ต.ค. 2026 · สาขายาเท่านั้น):** เภสัชแนบ R16.104 (ORDS) / R16.103 (IRPS) เอง (ไม่ล็อก Admin · หลายไฟล์ได้) → คอลัมน์ **ERP** ✅/⬜/⚠️ ต่อแถว + ชิปตัวกรอง · ผลเก็บ `${branch}_adjerp` · **Export ตามตัวกรองที่เลือก** ผ่านประตูเดียว `_adjustDocViewRows(dir)` (ค่าเริ่มต้น "ทั้งหมด" = ไฟล์เดิมทุกไบต์) · กติกา/ข้อห้าม/ทางถอยอยู่ CLAUDE.md §🧾 ตรวจกับ ERP · เทส `adjust-doc-erp.spec.js` + `e2e/adjust-doc-erp-sync.spec.js`

**ปุ่ม ⬇️ Export Text (`exportAdjustDocText`):** ตามแท็บที่เลือก **ทีละหน้าที่เห็นบนตาราง** (20 แถว · 7 ต.ค. 2026 · ผู้ใช้สั่ง — ผ่าน `_adjustDocPageView` ตัวเดียวกับตาราง · สวิตช์ `ADJUST_DOC_EXPORT_TEXT_BY_PAGE`) (และตัวกรอง ERP ถ้าแท็บนั้นมีไฟล์) · format `บาร์โค้ดหน่วยเล็กสุด⇥จำนวน⇥ราคา⇥⇥⇥⇥⇥⇥LOT⇥EXP` (1,1,6,1 TAB · คอลัมน์แรกเป็น SKU ถึง 26 ธ.ค. 2026 — ProMaxx เลือกหน่วยเองแล้วปรับผิด · สวิตช์ `ADJUST_DOC_EXPORT_BARCODE` · ⛔ ห้ามถอยไปใช้ SKU · CLAUDE.md §🏷️) · CRLF · ไฟล์ `stockadj_<ords|irps>_<date>.txt` (หลายหน้า = ต่อท้าย `_p<หน้า>` เช่น `_p2`) · 📊 Export Excel ยังส่งออกทุกแถวของแท็บ · แถวที่แก้จำนวนเป็น 0 ไม่ลงไฟล์และอยู่**ท้ายตาราง** (25 ธ.ค. 2026 · `ADJUST_DOC_ZERO_LAST`) จึงกดซ้ำที่หน้า 1 ได้จนหมด — ⛔ ห้ามจัดลำดับใหม่ระหว่างที่ผู้ใช้พิมพ์/เปลี่ยนหน้า (CLAUDE.md §🔚) · รายละเอียด/ทางถอยอยู่ CLAUDE.md §📤 Export Text ทีละหน้าที่เห็น
- EXP = ของ LOT ที่เลือก แปลงเป็น `DD/MM/YYYY` ปี **พ.ศ.** (`_toBeDMY`, +543 จากปี ค.ศ. ที่ `parseTranDate` parse ได้) — ว่างถ้ายังไม่เลือก LOT หรือ parse วันที่ไม่ได้
- ⚠️ **LOT อ่านผ่าน `_adjSelectedEntry(sku)` เท่านั้น** (ทั้ง Text และ Excel) — LOT ที่เลือกไว้แต่ไม่มีในข้อมูลชุดปัจจุบัน = ว่าง
  เดิมอ่าน `_lotSelected` ตรง ๆ ⇒ พอข้อมูลบน Supabase เปลี่ยน ไฟล์จะมี LOT ที่จอแสดง "— เลือก —" (ไม่ถูกลบจาก `_lotSelected` — เลือกใหม่ได้ ไม่ทำลายงานที่บันทึกไว้)
- เทส: `tests/specs/logic/adjust-doc-supabase.spec.js` (Supabase จำลองด้วย `tests/lib/supabase-fake.js`)

---

## Persistence Layers

| Layer | Key/Path | เมื่อไหร่เขียน |
|---|---|---|
| localStorage | `stockCountSession_${branch}` | `scheduleSave()` trailing 4 วิ + maxWait 12 วิ (ออฟไลน์ 1.5 / 3 วิ) + flush ตอน background/ปิดหน้า · โควต้า 5,242,880 ตัวอักษรต่อเว็บไซต์ **รวมทุกสาขาและทุกคีย์** — เต็ม → ลบคีย์เก่า/backup สาขาอื่นแล้วเขียนซ้ำ (CLAUDE.md §💾) |
| Firestore `stock_sessions/${branch}` | scan data | 3s หลัง localStorage |
| Firestore `stock_sessions/${branch}_r01` | R01 master + R16 upload metadata | หลัง upload R01; R16: `r16UploadedAt`/`r16Loaded` merge เข้า `_r01` doc ทุกครั้ง `loadR16()` |
| Firestore `stock_sessions/${branch}_adjlot` | LOT ที่เลือก + LOT/ราคา สำรอง ใบปรับปรุง (เฉพาะ SKU ที่ปรับ) | **กดปุ่ม 💾 บันทึก LOT เท่านั้น**; อ่านทุกครั้งที่เปิด popup (`_readAdjlotDoc`) |
| Firestore `stock_sessions/${branch}_adjerp` | ผล 🧾 ตรวจกับ ERP — ใบ ORDS/IRPS จาก R16 ที่เภสัชแนบ (สาขายา · ผูก `countResetAt`) | ตอนแนบไฟล์ (`runTransaction` อ่าน-รวม-เขียน); อ่านทุกครั้งที่เปิด popup (`_loadAdjErpFromCloud`) · **`startNewCount()` ไม่ลบ** — รอบอื่น = ถือว่าว่าง |
| **Supabase** `adj_r14_lots` / `adj_r05_prices` / `adj_meta` (project `eogqnedbdpjuptwlqudn`) | R14.102 + R05.105 **ทั้งไฟล์** (ใช้ร่วมทุกสาขา · ไม่ผูกรอบนับ) | บอท `auto-adj` ทุกเช้าเท่านั้น (service key) · เว็บอ่านอย่างเดียว เฉพาะ SKU ในใบ + `gen=active_gen` |
| Firestore `stock_sessions/${branch}_pm` | **Product Branch Master** — catalog ต่อสาขา รวม WH (ส.ค. 2026 — เดิม `global_pm` ใช้ร่วมกัน) | หลัง PM upload; real-time listener · **ไม่ persist localStorage** ทุก reload ดึงจาก cloud |
| Firestore `stock_sessions/global_r05` | R05 Barcode mapping (ใช้ร่วมทุกสาขา ก.ค. 2026 —เดิม `${branch}_r05`) | หลัง R05 upload (`loadR05`); real-time listener (`startR05Listener`, mirror PM) |
| Firestore `stock_sessions/WH_location` | Location + zone-staff | หลัง Save ใน Location popup |
| Firestore `stock_audit_log/${branch}_${date}` | Audit log | หลัง evaluatePendingScans + verify + recheck confirm |

**Persisted scan fields:** `scannedBy`, `auditor`, `recheckQty`, `recheckBy`, `initialStatus`, `firstScanAt`
Strip เฉพาะ: `retries`, `scans`

⚠️ **ไม่มี history snapshot** — Export Excel ก่อนกด "เริ่มนับใหม่"
⚠️ `startNewCount()` ลบ `${branch}_r01` (ล้าง `r16UploadedAt`/`r16Loaded` อัตโนมัติ) **+ `${branch}_adjlot`** (LOT/ราคารอบเก่า) + ล้าง `_lotMap`/`_lotSelected`/`_priceMap` local — ไม่ลบ `global_r05` (shared ทุกสาขา) · **ยกเว้น WH (15 ต.ค. 2026): ไม่ลบ `WH_r01`** — คง R01 ของบอทไว้ เคลียร์เฉพาะ field R16 ของ doc นั้น (ดู CLAUDE.md §WH เริ่มนับใหม่ไม่ล้าง R01) · **และสาขายา SRC/KKL/SSS (28 ต.ค. 2026): ไม่ลบ `{branch}_r01` เช่นกัน** (`PHARMACY_KEEP_R01_ON_NEW_COUNT` — ดู CLAUDE.md §สาขายาเริ่มนับใหม่ไม่ล้าง R01) — `${branch}_adjlot` ยังถูกลบ
⚠️ `clearAllData()` (admin PIN) ก็**ไม่ลบ** `global_r05` และ `${branch}_pm` — ล้างแค่ local state, resync กลับจาก cloud ตอน reload
⚠️ `global_pm` เดิมเป็น **legacy read-only** ไม่มีโค้ดอ่าน/เขียนแล้ว **ห้ามลบบน cloud** (เส้นชีวิตของ rollback) และ **ห้ามใส่ fallback กลับไปอ่าน** — สาขาที่ยังไม่อัป PBM ต้องเห็น badge "ยังไม่โหลด"
⚠️ ลำดับ: `syncToFirestore(true)` → `rebuildMaps()` (scanData ว่างก่อน)
⚠️ **ไฟล์ raw LOT/ราคา (200k แถว) ห้ามขึ้น Firestore** (ทั้งไฟล์อยู่บน Supabase แทนแล้ว ก.ย. 2026 · ดูหัวข้อป็อปอัพปรับปรุงสินค้า) — sync เฉพาะ "ผลกรอง" (`_lotMap`/`_lotSelected`/`_priceMap` ของ SKU ที่ปรับ = เล็ก) ผ่านปุ่ม 💾 บันทึก → `${branch}_adjlot` ดู Known Pitfalls

---

## Known Pitfalls

**R16 upload date ไม่ตรงกันข้ามเครื่อง (มิ.ย. 2026, แก้แล้ว):**
- **อาการ:** เครื่อง A อัพ R16 วันนี้ badge ขึ้นวันที่ใหม่ แต่เครื่อง B สาขาเดียวกันยังเห็นวันที่เก่าเป็นเดือน
- **สาเหตุ:** `r16UploadedAt` เดิมเก็บใน session doc (`stock_sessions/${branch}`) ใบเดียวกับ scanData — ทุกเครื่องที่สแกนแล้ว trigger `syncToFirestore()` (ทุก ~3s) ดันค่า `r16UploadedAt` ของตัวเอง (อาจเก่าค้าง) ทับ cloud แบบ last-write-wins ไม่เทียบว่าใหม่กว่าใคร + `restoreFromFirestore()` รีเฟรช badge จาก cloud แค่ครั้งเดียวตอน `r16Loaded` เปลี่ยน false→true เครื่องที่เคยโหลด R16 แล้วจะไม่เช็ค cloud ซ้ำอีกเลย
- **แก้:** ย้าย `r16UploadedAt`/`r16Loaded` ไปเก็บใน master doc เดียวกับ R01 (`${branch}_r01`) เขียนผ่าน `syncR16MetaToFirestore()` (เรียกจาก `loadR16()` เท่านั้น ไม่ถูก sync รอบสแกนแตะ) + อ่านกลับทุก login ผ่าน `_applyR16MetaFromDoc()` ใน `restoreMasterFromFirestore()` — pattern เดียวกับที่ R01 ใช้อยู่แล้ว
- **ผลข้างเคียงที่ต้องรู้:** `syncMasterToFirestore()` เปลี่ยนเป็น `.set(...,{merge:true})` ไม่งั้น R01 re-upload จะลบ field r16 ที่เพิ่งเขียนทิ้งไปด้วย
- **Transitional:** สาขาที่ยังไม่มีใครอัพ R16 ใหม่หลัง deploy fix นี้ — `_r01` doc จะยังไม่มี field `r16UploadedAt` → `_applyR16MetaFromDoc` guard (`r16UploadedAt===undefined`) ข้ามไปเฉยๆ ไม่เด้ง badge ผิด จะ sync ถูกต้องทันทีที่มีคนอัพ R16 ครั้งต่อไปของสาขานั้น

**ไฟล์ LOT 200k+ แถว — ห้ามยัดเข้า pattern sync เดิม (ก.ค. 2026):**
- ไฟล์ LOT จริงมี **200,000+ แถว** (ทุก LOT ทั้งระบบ)
- master file เดิม (R01/R05) เก็บเป็น JSON string ก้อนเดียวใน 1 Firestore doc (`data_json`) — Firestore จำกัด **1 MB/doc ตายตัว**, localStorage ~5–10 MB
- 200k แถวเป็น JSON ~10–40 MB → `.set()` **throw ทั้งก้อน** / `QuotaExceededError` + stringify ทุก `saveSession` = แอปค้าง
- **วิธีที่ใช้:** ใบปรับปรุงมีแค่ item `stock_adjustment` (หลักสิบ–ร้อย) → `handleAdjLotFile()` กรองเฉพาะ SKU เหล่านั้น**ตอนอ่าน** เก็บ `_lotMap` in-memory เท่านั้น ไม่ sync ไม่ persist
- **Cross-device sync (ทำแล้ว ก.ค. 2026):** ปุ่ม 💾 บันทึก LOT → `saveAdjustDocToCloud()` เก็บ **เฉพาะผลกรอง** (`_lotMap`/`_lotSelected`/`_priceMap` ของ SKU ที่ปรับ ~ร้อยแถว) ลง doc เดียว `${branch}_adjlot` (JSON strings) เขียนตอนกดเท่านั้น — **ยังคงห้ามเอาไฟล์ raw ทั้งก้อนขึ้น Firestore**
- **การ์ดแนบไฟล์กดไม่ได้แล้ว ยกเว้น Admin Mode (ก.ย. 2026):** `openAdjFilePicker()` เป็นด่านจุดเดียว · ข้อความบนการ์ดใช้คำว่า `Ready` ไม่เอ่ยชื่อ Supabase · เคสโหลดไม่ได้ให้ "แจ้ง IT" ไม่ใช่ชวนแนบไฟล์
- **ทั้งไฟล์ย้ายไป Supabase (ก.ย. 2026):** ข้อจำกัดข้างบนทำให้ต้องแนบไฟล์ใหม่ทุกครั้งที่มี SKU ใหม่ในใบ ⇒ บอท `auto-adj/` อัปทั้งไฟล์ขึ้น Postgres ของ Supabase (ไม่มีเพดาน 1 MiB ต่อ document และค้นด้วย `sku in (...)` ได้) · ป็อปอัพดึงเฉพาะ SKU ในใบทุกครั้งที่เปิด (ไม่ใช่ "เฉพาะตอน local ว่าง" แบบเดิมแล้ว)

**Audit count ไม่ตรงข้ามเครื่อง — badge R16 sync แต่การคำนวณไม่ sync (ก.ค. 2026, แก้บางส่วน):**
- **อาการ:** เภสัชเปิดหลาย browser/เครื่อง เห็นจำนวน Audit ไม่เท่ากัน (เช่น 36 / 19 / 19) ทั้งที่ badge วันที่ R16 ตรงกันหมด
- **สาเหตุ:** audit/pass เป็น **derived state คิด local ต่อเครื่อง** ผ่าน `reEvaluateAuditItems()` จาก `r16SalesMap` ของเครื่องนั้น — แต่ที่ sync ข้ามเครื่องคือ **แค่ป้ายวันที่** (`_applyR16MetaFromDoc` เขียน badge + `_setR16Ts` เท่านั้น ไม่โหลดยอด ไม่ re-evaluate). ⚠️ **วันที่บน badge ไม่ได้แปลว่าเครื่องนั้นคิด audit ด้วย R16 นั้นแล้ว**
- **ทำไมค้าง:** (1) guard `!state.r16Loaded` ใน `restoreFromFirestore` บล็อกไม่ให้เครื่องที่ `r16Loaded=true` รับ R16 ใหม่ (2) listener `_applyCloudScanData` ไม่แตะ R16 เลย (3) merge เป็น **one-way** — cloud audit ดัน local เป็น audit ได้ แต่ cloud pass/pending ไม่เคยดึง local audit กลับ (+ guard `5f8649d` กัน local audit ทับ cloud pass) → เครื่องที่คิด audit เกินไว้ไม่มีทางกลับ
- **แก้ (ขอบเขต "ข้อ 2" เท่านั้น):** ใน `restoreFromFirestore` early-return path **เฉพาะสาขายา (`_isPharmacyBranch`)** → refresh `r16SalesMap`/`r16InboundMap` จาก cloud แม้ `r16Loaded` แล้ว + เรียก `reEvaluateAuditItems({silent:true})` (ข้าม item ที่มี `auditor` → ไม่ revert งาน verify) — เครื่องแก้เองตอน **login/reload** (deploy ครั้งถัดไป PWA reload → หายรอบแรก)
- **ข้อจำกัดที่ยังเหลือ:** (1) **ไม่ live** — ถ้าอัป R16 ใหม่กลางวันตอนเภสัชเปิดจอค้าง จอนั้นหายต่อเมื่อ reload (2) ใช้ **ยอดรวม** ไม่กรอง TRANDATE เพราะ `r16RawMap` ไม่ sync (in-memory) → เครื่องที่รับ R16 ผ่าน sync คิดจากยอดขายรวม ส่วนเครื่องที่อัปไฟล์เองกรองเวลา (ถ้าต้องเป๊ะทุกเครื่องต้อง sync `r16RawMap` ผ่าน master doc — "ข้อ 3" · **ส่งมอบบางส่วนแล้ว 13 ต.ค. 2026 สำหรับ R16.104 ที่บอท `auto-r16` อัปให้: Desktop สาขายาโหลด timeline จาก Cloud เอง — ดู §R16.104 timeline ของสาขายาบน Cloud ด้านบน · อัปมือที่การ์ดยังเป็น local เหมือนเดิม**)
- **WH ไม่แตะ** — gate `_isPharmacyBranch()` ทั้งหมด flow ยืนยัน/รีเช็ค WH เหมือนเดิม

---

## CSV/Excel Parsing

`parseFile()` รองรับ `.csv` และ `.xlsx`/`.xls`
CSV encoding auto-detect: UTF-8 BOM → UTF-8 → Windows-874 (Thai Excel default)

---

## Location Master (WH only)

Firestore: `stock_sessions/WH_location` — `{locationData:{SKU:loc}, zoneStaff:{zone:staff}, updatedAt}`

**CSV Import format:**
| Col | Index | เนื้อหา |
|---|---|---|
| A | 0 | SKU หรือ Barcode |
| E | 4 | **Location** |

Header auto-detect (ข้ามแถวที่ col A = `sku`, `barcode`, `รหัสสินค้า`, `location`)
SKU lookup: `productMasterMap` → `barcodeMap` → `skuMap`

Zone: A–O (15 โซน), Staff: มุก/ตั๋ง/แล็ค
`_LOCATION_ZONES = ['A'...'O']`

---

## Firebase Config

Project: `stock-count-1d6e7`
`FIREBASE_CONFIG` hardcoded ใน `index.html`
ใช้แค่ Firestore (ไม่มี Auth, Storage, Functions)
