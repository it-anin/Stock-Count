# Automated tests — Anin Stock Count

ชุดทดสอบอัตโนมัติของ `index.html` **แยกขาดจากระบบจริง 100%** ใช้ Firestore Emulator บนเครื่องนี้เท่านั้น
รันได้ทุกเวลา แม้ระหว่างพนักงานกำลังสแกน — ไม่แตะข้อมูลจริง ไม่กินโควต้า Firebase แม้แต่ read เดียว

## ทำไมถึงปลอดภัย (isolation 3 ชั้น)

1. **ไม่แก้ไฟล์ production เลย** — `index.html`, `sw.js`, `firestore.rules`, `vercel.json` ถูกอ่านอย่างเดียว
   การ redirect ไป emulator ทำโดย inject `<script>` ตอนเสิร์ฟไฟล์ (`lib/static-server.mjs` + `lib/routes.js`)
   ซึ่ง wrap `firebase.initializeApp` แล้วบังคับ `projectId` เป็น `demo-stock-count` + `useEmulator(127.0.0.1, 8791)`
2. **projectId ขึ้นต้นด้วย `demo-`** — firebase-tools ถือว่าเป็นโหมด offline ต่อ Google จริงไม่ได้โดยธรรมชาติ
   ทุกหน้าที่ boot จะ assert ว่า `firebase.app().options.projectId` ขึ้นต้น `demo-`
3. **default-deny ในเบราว์เซอร์เทส** — บล็อกทุก request ที่ไม่ใช่ `127.0.0.1` แล้วบันทึกลง `violations`
   ทุกเทส assert ว่า `violations` ว่างตอนจบ (`closeApp` ใน `lib/hooks.js`) — ถ้าแอปเผลอยิง `firestore.googleapis.com` เทสจะ fail ทันทีพร้อมพิมพ์ URL
   `specs/e2e/isolation.spec.js` ยิง googleapis จงใจเพื่อพิสูจน์ว่ากับดักนี้ทำงานจริง

**พิสูจน์ขั้นสุดท้าย:** ปิด Wi-Fi แล้วรัน `npm test` ต้องเขียวเหมือนเดิม (ทุกอย่าง local หมด — SDK ก็ vendor ไว้แล้ว)

> ⚠️ อย่าเปิด `http://127.0.0.1:4173` ในเบราว์เซอร์ปกติ — หน้านั้นไม่มี shim จะต่อ Firebase **ของจริง** เหมือนเว็บ production

## ติดตั้งครั้งแรก

```powershell
cd tests
npm install          # ~3-5 นาที (firebase-tools ตัวใหญ่สุด)
npm run setup        # vendor Firebase SDK + ดาวน์โหลด Chromium (~150MB ครั้งเดียว)
npm run preflight    # เช็ค Node/Java/ports/vendor
```

ถ้า preflight บอกว่าไม่มี Java: `winget install Microsoft.OpenJDK.21` แล้ว **เปิด PowerShell หน้าต่างใหม่**

## รันเทส

```powershell
npm run test:logic   # เร็ว (~7 วิ) ไม่ต้องมี Java ไม่ใช้ emulator — ใช้เป็น inner loop
npm run test:e2e     # เต็มรูปแบบผ่าน emulator (ครั้งแรกโหลด emulator JAR ~60MB)
npm test             # ทั้งหมด
npm run report       # เปิด HTML report ของรอบล่าสุด
```

Debug:

```powershell
npm run test:headed                       # เห็นเบราว์เซอร์จริง
npx playwright test --project=e2e -g "concurrent"   # เจาะเทสเดียว (ต้องมี emulator รันอยู่)
npm run emu                               # เปิด emulator ค้างไว้อีกหน้าต่าง
$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8791'; npm run e2e:attach   # แล้วเกาะตัวที่เปิดค้าง
```

## โครงสร้าง

| ไฟล์ | หน้าที่ |
|---|---|
| `scripts/run-e2e.mjs` | คุม lifecycle เอง (emulator → static server → playwright → ปิดทุกตัว) + หา Java เองถ้า PATH ยังไม่อัปเดต · ไม่ใช้ `firebase emulators:exec` เพราะ shell ที่ซ้อนกันทำให้รันจบแล้วค้างถาวรบน Windows |
| `lib/routes.js` | **หัวใจของ isolation** — allowlist, inject emulator shim, vendor SDK, stub `?_vchk=`/`maintenance.json` |
| `lib/static-server.mjs` | เสิร์ฟ repo root + inject shim (ต้อง inject ที่ server ไม่ใช่ `route.fulfill` ไม่งั้น Chromium ตัด cross-port fetch ไป emulator) |
| `lib/boot.js` | สร้าง context/page + login ผ่าน `_autoUpdate` backdoor + บล็อก Service Worker |
| `lib/scenario.js` | flow ระดับสูง: `bootFreshCount` (เครื่องแรก → `startNewCount()` จริง), `bootJoinCount` (เครื่องที่ 2), `armR16`/`armWhR16` |
| `lib/wh-workflow.js` | fixture/helper สังเคราะห์สำหรับ WH Count/Recheck, committed operations และ legacy compatibility (**ไม่มีข้อมูล production**) |
| `lib/fixtures.js` | catalog สังเคราะห์ 20 SKU + ตัวสร้าง CSV (**ห้ามใส่ข้อมูลจริง**) |
| `lib/movement-report.js` | fixture สังเคราะห์ของ "รายงานเคลื่อนไหวสินค้ารายเอกสาร" (หัว `CF_…` 45 คอลัมน์ · ไม่มี `FCANCEL`) — `msheet(specs)` สร้างจาก spec เดียวกับ `line()` ของ R16 · `fromR16(...sheets)` แปลงชีต R16 เป็นรายงานนี้ (ตัดบรรทัดยกเลิก) · ใช้กับการ์ด 🧾 + 📥 นำเข้าประวัติ (**ห้ามใส่ข้อมูลจริง**) |
| `lib/supabase-fake.js` | PostgREST จำลองสำหรับตาราง `adj_*` (ป็อปอัพปรับปรุงสินค้า) ด้วย `page.route` — ตอบจาก fixture สังเคราะห์ ไม่ออกนอกเครื่อง · รองรับ `gen=eq.` `sku=in.()` `limit/offset` · สั่งให้ล้ม (`fail`) หรือกั้นคำตอบไว้ (`gate`) ได้ · ตัวกรองที่ไม่รู้จัก = throw |
| `lib/python.js` | เรียก **Python 3** จากเทส (`runPython(body, payload)` · `-I -B -X utf8`) — ใช้กับบอท `auto-r16` · **ไม่มี Python = เทสล้มพร้อมข้อความ ไม่ skip เงียบ** (ตั้ง `PYTHON=<path>` ถ้าไม่ได้อยู่ใน PATH) · `AUTO_R16_MODULE=<path>` ชี้ไปสำเนาที่ใส่บั๊กจงใจ (mutation testing) |
| `lib/r16-104-fixture.js` | fixture สังเคราะห์ของ `R16104.CSV` (หัว 40 คอลัมน์ตรงไฟล์จริง · `row()`/`branchRow()`/`csvText()` · catalog ที่มีของแปลก: PBM∪R01 ซ้อนกัน · barcode ตัวพิมพ์เล็ก/ใหญ่ · ซ้ำ ตัวท้ายชนะ · SKU กำพร้า · SKU ภาษาไทย) |
| `lib/r16-bot-harness.js` | รัน `main()` **จริง**ของบอท `auto-r16` กับ Firestore จำลองในหน่วยความจำ (จดทุกการเรียก get/patch/delete) — ใช้ทั้งเทส flow ของบอทและเทสตัวอ่านฝั่งแอป |
| `lib/fake_ssmaxx.py` | หน้าต่าง `ssmaxx.exe` **ปลอม** (state machine + ฉีดความล้มเหลวทุกแบบ + นาฬิกาปลอม) ให้ตัวขับของ `promaxx-helper/` — ชื่อ class/ป้ายเมนู/พิกัดในนั้นเป็นของสมมติเพื่อเทสเท่านั้น **ไม่ใช่ข้อมูลของ ProMaxx จริง** (ของจริงยังไม่เคยตรวจ — ดู CLAUDE.md §🖥️) |
| `lib/serve_fake.py` · `lib/promaxx-helper-harness.js` | เปิดเซิร์ฟเวอร์ HTTP **จริง**ของตัวช่วย + หน้าต่างปลอมบนพอร์ตสุ่ม · `runPy`/`cli`/`startServer`/`request` · `PROMAXX_HELPER_DIR=<โฟลเดอร์>` ชี้ไปสำเนาที่ใส่บั๊กจงใจ (mutation testing) |
| `lib/seed.js` / `lib/emulator.js` | seed master docs / items / ประวัติปรับปรุง `{branch}_adjhist` (`seedExportedDoc` = เอกสารที่ส่งออก 1 ใบ — ปลดล็อกด่านการ์ดรายงาน R02.102 ให้เทส e2e ที่ต้องแนบไฟล์) · `clearAll`, `waitForDoc` |
| `specs/logic/**` | เทสสูตรและ merge — ไม่ใช้ emulator |
| `specs/e2e/**` | เทสเต็ม flow ผ่าน emulator |

## ครอบอะไรบ้าง

**ครบ 3 field test ที่ CLAUDE.md ค้างไว้:**
- `concurrent-scan.spec.js` — สอง PDA สแกน SKU เดียวกัน → **ยอดต้องรวม ไม่ใช่ทับ** (delta transaction)
- `confirm-count.spec.js` / `audit-verify.spec.js` — Confirm รอบแรก + Audit Verify บน schema v2 รวม **mid-work abort** (ข้อมูลเปลี่ยนกลางงาน = ยกเลิกทั้งชุด ไม่มี partial)
- `offline-reconcile.spec.js` — PDA offline สแกนค้าง → กลับ online → push ครบ ไม่ทับของเครื่องอื่น

**อื่นๆ:** สูตร `effectiveQty`, กฎราคา ProductMaster, zero-sys/negSys first scan, multiplier, unknown barcode,
`updatePharmacyRecheckQty`, merge rules ของ `_applyCloudScanData`, firestore.rules schema guard, CSV upload path

**WH workflow v2:** Confirm-All 577 SKU, Confirm แยกพนักงาน, Count/Recheck committed operation,
atomic reader overlay, recovery หลัง commit, Dashboard precedence, candidate/master race abort, branch lock,
canonical hash และ rules ป้องกัน stale PDA/legacy final map

**R16.104 timeline ของสาขายา (บอท `auto-r16` · ต.ค. 2026):**
- `r16-unreadable-date-guard.spec.js` (logic) + `r16-unreadable-date-guard.spec.js` (e2e) — ด่านวันที่ R16 อ่านไม่ออก (14 ต.ค. 2026): ไฟล์ `dd-Mon-yy` ถูกปฏิเสธ · R16 เดิมคงอยู่ · เกณฑ์ 5% · ช่องว่าง/ยกเลิก/ประเภทอื่นไม่นับ · สวิตช์ปิด = เดิม · WH ไม่ publish · toast ≤ 960px · e2e: พนักงานโดนปฏิเสธแล้วอัปไฟล์ปกติ → Confirm `pass` (`auto-r16-parity` ปิดสวิตช์ในตัวอัป เพราะ fuzz ใส่วันที่ขยะ ~10% ตั้งใจ)
- `auto-r16-parity.spec.js` — บอท (Python) ต้องผลิต **chunk เดียวกับ `loadR16()` ฝั่งเว็บทุกไบต์**: กติกาต่อสาขา (SRC ข้าม OTFI/OTFB ของคลัง · KKL/SSS ไม่มี carve-out) · fuzz 3 สาขา × 3 seed · หลาย chunk (16,000 SKU) · ขอบ chunk หลายเป้า (ใช้ซอร์สจริงของ `_chunkWhR16Rows`) · `Number()`/`trim()`/`parseTranDate()` ของ JS เทียบ Python · opt-in ไฟล์จริง: `R16104_REAL_FILE=<path> npm run test:logic -- auto-r16-parity`
- `auto-r16-flow.spec.js` — ลำดับ chunks → meta → master · ด่านทุกข้อ (ไม่ผ่าน = ไม่เขียน) · ล้มกลางทาง = เก็บกวาด + คืน meta เดิม · รันซ้ำไม่เขียน · ลบรุ่นเก่าหลังประกาศ · flag แปลกปลอม exit 2 (ไม่มี network เลย)
- `pharmacy-r16-cloud-timeline.spec.js` (logic) — ตัวอ่าน `_loadPharmacyR16Timeline()` + hook ของ master listener: apply กรองตามเวลาสแกนจริง · ด่านทุกข้อไม่แตะ state · ล้ม/ถูกแซงระหว่างโหลดไม่ apply บางส่วน · ของที่บอทผลิตจริงถูกอ่านได้
- `pharmacy-r16-cloud-timeline.spec.js` (e2e) — เส้นทางจริง login + listener + Confirm: ★ ขายก่อนสแกน 3 / หลังสแกน 4 → ต้อง `pass` (ยอดรวมเดิมให้ `stock_adjustment` 14≠10 — มีเทส "ทางเก่า" พิสูจน์) · PDA ไม่โหลด · R01 ใหม่ล้าง timeline เมื่อวาน

**ปุ่ม "🖥️ บันทึกลง PROMAXX" + ตัวช่วย `promaxx-helper/` (พ.ย. 2026 · ขั้นที่ 1: ไปถึงปุ่ม "นำเข้าไฟล์เอกสาร" แล้วหยุด):**
- `promaxx-helper-core.spec.js` (logic · ต้องมี Python 3) — แกนของตัวช่วยกับหน้าต่าง ssmaxx **ปลอม**: ค่าที่ส่งมอบ (`LOCATORS_VERIFIED=False` · `STEP_SPECS` ว่าง · O=จ่าย/I=รับ) · `.env` · ด่าน HTTP ทุกแบบ (Host · Origin · header · Content-Type · ขนาด · field แปลก · proto · type) + CORS/PNA · ด่าน preflight ปฏิเสธโดยไม่คลิก · เส้นทางสำเร็จ ORDS/IRPS (ลำดับ action ตรงตัว) · ความล้มเหลวทุกขั้น + ล็อกอินพลาดไม่ retry · `--dry-run`/`--step` · หลังปุ่มนำเข้าห้ามมี input · รหัสผ่านไม่หลุด · HTTP จริงผ่าน socket · `--inspect`/`--find`/exit code · **ตัวแยกเป้า** (หน้าต่างระดับบนซ้ำ/ซ่อน/เล็กเกิน · เมนูหัวข้อ/ระดับลึกกว่า · ปุ่มและเมนูที่ disabled · อ่านพิกัดหลังโฟกัสเท่านั้น · `--hover-ms` · launch ด้วย cwd ของ exe + argument ของ shortcut) · **รหัสผ่านสะท้อนกลับ** (หน้าต่างของโปรแกรมแสดงรหัสที่ถูกพิมพ์ → `dump.*`/`--inspect`/log ต้องไม่หลุด) · **การฟัง** (bind `127.0.0.1` เท่านั้น · เปิดซ้อนไม่ได้ · ข้อผิดพลาดภายในไม่รั่วข้อความและไม่ค้างล็อก · ตาราง exit code · flag ผิด = exit 2 โดยไม่คลิก · `prune_runs`) — รวม 16 ข้อ
- `adjust-doc-promaxx.spec.js` (logic · ต้องมี Python 3) — ฝั่งหน้าเว็บ: ปุ่มขึ้นเฉพาะ pharmacist/supervisor บน Desktop · ชนิดตามแท็บ · request ตรงสัญญา (header/body/`targetAddressSpace`) · กดซ้ำไม่ยิงซ้ำ · ทุกรหัส error → toast ที่คาด + ปุ่มกลับสภาพเดิม · ตัวช่วยไม่ตอบ/timeout/สิทธิ์ถูกปฏิเสธ · toast ≤ 960px · ฟุตเตอร์ 📦 ไม่ล้น · ตัวช่วย Python **จริง**ผ่านหน้าเว็บ · preflight/CORS จริงใน Chromium ธรรมดา (เทสอื่นใช้ route interception ซึ่งทำให้ Chromium ข้าม preflight)
- ⚠️ ทั้งสองสเปก**ไม่พิสูจน์** ว่าคลิกถูกบน ProMaxx จริง (ใช้หน้าต่างปลอม) · `promaxx_win.py` (ตัวต่อ Windows) ยังไม่เคยรันบน Windows · หน้าต่าง ProMaxx ที่ถูกย่อ (minimized) ไม่มีเทสครอบ · LNA ของ Chrome/Edge จริงเทสไม่ได้ (origin เป็น loopback) → ดู README ของตัวช่วย §ตรวจหน้าต่างจริง
- mutation: ตั้ง `PROMAXX_HELPER_DIR=<สำเนา>` (ต้องมีทั้ง `promaxx_helper.py` และ `promaxx_win.py`) แล้วรัน `promaxx-helper-core` · ฝั่งเว็บต้องใช้สำเนา repo พอร์ต 4273 ตามธรรมเนียม

## สิ่งที่เทสแทนไม่ได้ (ยังต้องทดสอบมือ)

- **PDA จริง**: Intent scanner, จังหวะ keystroke, WebView, เสียง, APK — เทสจำลองแค่ viewport + User-Agent
- **composite index บน production** (`countResetAt` + `status`) — emulator ไม่บังคับ index ปัญหานี้โผล่เฉพาะของจริง
- **KKL/SSS v1 blob path** — โดนทางอ้อมผ่าน merge tests ไม่ใช่ E2E เต็ม
- **ระยะเวลา transaction บนเครือข่าย production สำหรับ Confirm ชุดใหญ่มาก** — emulator ยืนยัน contract/atomicity แต่จำลอง WAN latency และ contention จริงไม่ได้
- โควต้า/backoff ของ Firestore จริง — เทสได้แค่ logic ฝั่ง client

## เกร็ดสำคัญตอนเขียนเทสเพิ่ม

- **ห้าม sleep** — ใช้ `page.waitForFunction(..., { polling: 100 })` (rAF polling ค้างเมื่อหน้าไม่ได้ focus) และ `waitForDoc()` ยืนยันความจริงที่ emulator
- บังคับ flush ตรงๆ ด้วย `evaluate(() => _flushDirtySkus())` ข้าม debounce 800 ms ได้
- เทส offline ต้องปลด backoff ก่อน flush: `_scanItemBackoffUntil = 0; _scanItemFailStreak = 0`
- Confirm ต้อง `armR16()` ก่อน (ตั้งทั้ง state ในหน้าและ master doc) ไม่งั้นติด version mismatch
- Audit Verify: ต้องรอ marker ลงเครื่องก่อนแก้ `recheckQty` — marker เป็น authoritative และจะลบ draft ที่ใส่มาก่อนหน้า
- `firebase-admin` ใน `lib/emulator.js` **bypass rules** — ใช้ seed/ตรวจเท่านั้น อะไรที่ต้องพิสูจน์ rules ให้ยิงผ่าน web SDK ในหน้า
- **ห้ามรันสองรอบพร้อมกัน** — ทุกเทสเรียก `clearAll()` ล้าง emulator ถ้าซ้อนกันจะลบข้อมูลที่อีกรอบเพิ่ง seed แล้วขึ้น timeout 20 วิ กระจายมั่ว
  (`npm run test:e2e` เช็คพอร์ต 8791/4400 ให้แล้ว ถ้าไม่ว่างจะหยุดพร้อมบอกเหตุผล — เจอเมื่อไหร่ให้ปิดรอบเก่าก่อน)
- **`bootJoinCount({ localSession })` = จำลองเครื่องที่มี localStorage ค้าง** (รูปเดียวกับที่ `saveSession` เขียน) — ตัวช่วยจะรอ `_scanSessionUnsubscribe` ก่อนโหลด master ซ้ำ
  เพราะ `loadSession()` ตั้ง `_countResetAt` จาก localStorage ทันที `expectEpoch` จึงไม่ใช่จุดรอ ถ้าไม่รอ `restoreMasterFromFirestore(true)` จะล้าง `r01Data` ระหว่างที่หน้าเว็บตัดสิน `hasLocalMasterData`
  → หน้าเว็บวิ่งเส้นทาง full-replace ที่ล้าง scanData ทั้งหมด แล้วเทสผ่านแบบไม่ได้พิสูจน์อะไร (เจอจริงตอนเขียน `stale-round-resurrect.spec.js` — ล้ม/ผ่านสลับกัน) · เทสแนวนี้ควร assert precondition ว่าข้อมูลในเครื่องยังอยู่หลัง login
- **`bootFreshCount`/`bootJoinCount` ต้องผ่าน `restoreMastersUntilReady`** ห้ามเรียก `restoreMasterFromFirestore` ตรงๆ แล้วเชื่อว่า catalog พร้อม มีสองกับดักที่เจอมาแล้ว:
  1. `startNewCount()` ลบ `{branch}_r01` ผ่าน SDK ของหน้านั้น → cache จำว่า doc ถูกลบ พอ seed ด้วย admin แล้ว `.get()` ยังคืนค่า cache เก่า → `r01Data` ว่างถาวร (ต้อง retry)
  2. `skuMap` ถูก derive โดยไฟล์ที่โหลดเสร็จทีหลัง อาจถูกสร้างจาก PM ล้วน → **`systemQty` เป็น 0 ทุกตัว** เทสจะผ่านแบบผิดๆ หรือล้มงงๆ (ต้อง `rebuildMaps()` + ตรวจ canary `S-NORM.systemQty===10`)
  3. **ประวัติ fixture ที่เคย flaky ใน `wh-workflow-rules.spec.js:157`** (`legacy WH final documents are read/delete-only`) — `startNewCount()` ที่ [index.html:3453](../index.html#L3453) ลบ `WH_count_confirmations`/`WH_recheck_confirmations` ผ่าน `Promise.all` ของหน้านั้น
     ถ้าเทส seed doc กลับด้วย admin ก่อน delete ชุดนั้น commit เสร็จ → delete มาถึงทีหลังแล้วลบทับ → `recheckRead:false` (ตัวสุดท้ายใน `Promise.all` จึงโดนบ่อยสุด)
     **เป็นเทสที่ flaky อยู่แล้วก่อนหน้านี้ ไม่ใช่บั๊กของ production** — วัดแล้วล้ม 2/3 รอบบน `index.html` ที่ยังไม่แก้อะไร
     ⚠️ **สาเหตุยังไม่ทราบ** — ที่เคยเดาว่าเป็น context ค้างจากเทสที่ล้มก่อนหน้า **พิสูจน์แล้วว่าไม่ใช่**
     (ทดลอง: ให้เทสหนึ่งล้มจงใจแล้วดูเทสถัดไป → ผ่านทั้งตอนเปิดและปิด auto-fixture `_closeLeakedContexts`)
     เดิมรันเดี่ยวผ่านและล้มเป็นครั้งคราวตอนรันทั้งชุด
     **8 พ.ย. 2026: แยก fixture ของเทสกฎออกจาก app bootstrap แล้ว** — ใช้ bare SDK client สำหรับทดสอบ create ที่ถูกปฏิเสธ จากนั้น seed ด้วย admin และใช้ bare client ใหม่อ่าน/update/delete เอกสารจริง เพื่อไม่ปนกับงานล้าง legacy map และ negative cache ของ client เดิม · ตรวจ WH rules ทั้ง 5 ข้อซ้ำ 3 รอบ ผ่าน 15/15 · เทสยังตรวจ rules ผ่าน web SDK และใช้ `closeApp()` ตรวจ isolation ตามเดิม
