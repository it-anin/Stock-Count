// ✅ Stock Validate ของหัวหน้าคลัง WH (11 ธ.ค. 2026 · ผู้ใช้สั่ง "รหัส WH ต้องการเมนู Stock Validate เหมือนรหัสสาขายา SRC/KKL/SSS")
//   สวิตช์ ADJ_ERP_WH (ปิด = WH เท่าเดิมทุกจุด) · ตัดสินใจร่วมกับผู้ใช้: S1 = เปิดชุด 🧾 ทั้งก้อนให้ WH (การ์ดแนบ R02.102 · คอลัมน์/ชิป/Export ตามตัวกรองใน 📦 · ป็อปอัพ
//   "เอกสารปรับปรุง LOT สินค้า" + รับทราบ) · O3 = ที่คลัง "นอกแอป" คือปรับ LOT เท่านั้น · ไม่รวมการ์ดสถิติ "Stock Adj เข้าระบบ" / แท็บ 📦 ค้างส่ง / ปุ่มบันทึกลง PROMAXX / แก้จำนวนในใบ
//   ProMaxx: WH = สาขา 0 คลัง 0 ("Warehouse") · SRC = สาขา 0 คลัง 1 ("Front Store") — SYSBRANCHID เดียวกัน แยกด้วย SYSWAREHOUSEID เท่านั้น
//
// เทสนี้ตรึง — ★ = ข้อที่พังแล้วหัวหน้าคลังสรุปผิดว่าปรับเข้า ProMaxx ถูก/ผิด หรือเลขของคลังปนกับหน้าร้าน
//   1. ค่าเริ่มต้นที่ส่งมอบ
//   2. ★ สิทธิ์: เฉพาะหัวหน้าคลัง (supervisor) Desktop · พนักงานคลัง / PDA / สวิตช์ปิด ไม่เห็น · สาขายาเท่าเดิม · การ์ดสถิติของ WH ไม่เปลี่ยน
//   3. ★ parser: เก็บเฉพาะ SYSWAREHOUSEID 0 (ใบหน้าร้านไม่นับ) · ไฟล์หน้าร้านล้วน/สาขาอื่น ถูกปฏิเสธ · SRC/KKL/SSS เท่าเดิม · stats ไม่มีคีย์ใหม่ · note บอกว่าข้ามของหน้าร้าน
//   4. ★ ตัวเลข: ยอดระบบ = ยอดแช่ตอน Recheck Confirm (ไม่ขยับตาม R01) · ข้อมูลเก่าไม่มีค่าแช่ = R01 ล่าสุด · Col 3 = ตัวเลขเดียวกับใบ 📦 · ตรง/ไม่ตรง
//   5. ★ O3: แถวนอกแอปที่คลังมีเฉพาะ "ปรับ LOT" · ใบอื่นไม่ขึ้นแถวแต่นับท้ายตาราง (ไม่หายเงียบ) · ป้าย/ชิป/Export ใช้ชื่อ "ปรับ LOT" · สาขายายังเป็น "นอกแอป"
//   6. ใบ 📦 + 🧾 ที่ WH: คอลัมน์ Report / ปรับ LOT ครบคู่ = เข้าแล้ว · ป็อปอัพ "เอกสารปรับปรุง LOT สินค้า" + รับทราบ (WH_adjerpack)
//   7. แนบไฟล์ผ่าน handler จริง · listener WH_adjerp (ฟังเฉพาะหัวหน้าคลัง)
//   8. ไฟล์จริง (opt-in ด้วย env WH_R02102_REAL_FILE=<path ของ 02102wh.CSV> — ไม่มีไฟล์ใน repo)
// (ข้อมูลสังเคราะห์ทั้งหมด — ห้ามใช้ CSV จริง)
const fs = require('fs');
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');
const { msheet } = require('../../lib/movement-report');

const EPOCH = '2026-12-01T01:00:00.000Z';      // เริ่มรอบ 1/12 (เวลาเครื่อง)
const SCAN = '2026-12-08 09:00:00';             // นับ 8/12
const RECHECK_AT = '2026-12-08T04:00:00.000Z';

// ไฟล์ R02.102 สังเคราะห์ของ WH (สาขา 0 · คลัง 0) — เอกสารชนิดอื่น (OTFB/IRVC) ขยายช่วงที่ไฟล์ครอบ · หน้าร้าน (คลัง 1) ปนมาสองใบ
const D = (no, sku, qty, extra = {}) => ({ wh: '0', date: '8/12/2026 10:00', no, sku, qty, name: 'คลังทดสอบ', ...extra });
const SPECS = [
  D('ORDS261200001', 'W-ORDS', 3), D('ORDS261200001', 'W-PART', 2), D('ORDS261200002', 'W-PART', 1),
  D('ORDS261200003', 'W-LOT', 5), D('IRPS261200001', 'W-LOT', 3), D('IRPS261200002', 'W-IRPS', 4), D('ORDS261200004', 'W-OLD2', 3),
  D('ORDS261200005', 'X-LOT', 4), D('IRPS261200003', 'X-LOT', 4),
  D('ORDS261200006', 'X-ORD', 2), D('IRPS261200004', 'X-IRP', 1),
  D('ORDS261200007', 'X-MIX', 5), D('IRPS261200005', 'X-MIX', 3),
  D('ORDS261200008', 'X-AUD', 2), D('IRPS261200006', 'X-AUD', 2),
  D('ORDS261200009', 'X-NONE', 1), D('IRPS261200007', 'X-NONE', 1),
  D('OTFB261200100', 'W-ORDS', 5, { date: '2/12/2026 8:00' }),                // ชนิดอื่นของคลัง — ไม่ใช่ใบปรับปรุง
  D('IRVC261200200', 'W-IRPS', 7, { date: '10/12/2026 17:30' }),
  D('ORDS261299001', 'W-ORDS', 9, { wh: '1', date: '9/12/2026 11:00', name: 'หน้าร้านทดสอบ' }),   // หน้าร้าน — ห้ามนับเป็นของคลัง
  D('IRPS261299002', 'W-NONE', 9, { wh: '1', date: '9/12/2026 11:05', name: 'หน้าร้านทดสอบ' }),
];
const FILE = msheet(SPECS);
const FILE_FRONT = msheet([D('ORDS261299001', 'W-ORDS', 9, { wh: '1' }), D('IRPS261299002', 'W-NONE', 9, { wh: '1' })]);   // Export หน้าร้านมา (คลัง 1 ทั้งไฟล์)
const FILE_KKL = msheet([D('ORDS261200001', 'W-ORDS', 3, { branch: '4', name: 'เก้ากิโล' })]);                              // ไฟล์ของสาขา KKL (SYSBRANCHID 4)
const FILE_ADJ_ONLY = msheet([D('ORDS261200001', 'W-ORDS', 3)]);                                                          // มีแต่ใบของ Stock Adj — ไม่เหลือแถวปรับ LOT
const FILE_NO_ADJ = msheet([D('OTFB261200100', 'W-ORDS', 5), D('IRVC261200200', 'W-IRPS', 7)]);                           // คลัง 0 ครบ แต่ไม่มีใบ ORDS/IRPS สักใบ

const csvText = (rows) => rows.map((r) => r.map((v) => (/[",\r\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
const upload = (page, files) => page.evaluate(async (files) => {
  const list = files.map((f) => new File([f.text], f.name, { type: 'text/csv' }));
  await handleAdjErpFiles({ target: { files: list } });
}, files.map((f) => ({ name: f.name, text: csvText(f.rows) })));

// W-* = Stock Adj ของคลัง (ยอดวัน Recheck แช่ไว้ที่ systemQty) · X-* = ไม่ใช่ Stock Adj แต่มีใบในรายงาน
//   live = R01 ล่าสุดใน skuMap (ตั้งให้ต่างจากค่าแช่เพื่อพิสูจน์ว่าไม่ถูกใช้) · legacy = ไม่มี systemQty (ข้อมูลรุ่นเก่า → ถอยไปใช้ค่าสด)
async function seed(page, { role = 'supervisor', branch = 'WH', files = [FILE], extras = true, switchOn = true } = {}) {
  await page.evaluate(({ role, branch, EPOCH, SCAN, RECHECK_AT, files, extras, switchOn }) => {
    ADJ_ERP_WH = switchOn; ADJUST_DOC_ERP_CHECK = true; STOCK_VALIDATE = true; STOCK_VALIDATE_PAGE_SIZE = 20; STOCK_VALIDATE_ERP_EXTRAS = extras;
    ADJ_ERP_LOT_AWARE = true; ADJ_ERP_OUTSIDE_ACK = true; ADJUST_DOC_HISTORY = true;
    ADJ_ERP_REQUIRE_EXPORT_DOC = false;   // ด่านเอกสารที่ส่งออกมีสเปกของตัวเอง (adj-erp-export-guard) — สเปกนี้ตรึงเรื่อง Stock Validate ของ WH (ไม่มี cloud ใน seed นี้)
    currentBranch = branch; currentRole = role; currentUser = 'Sup'; _countResetAt = EPOCH;
    _db = null; _adjErp = null; _adjErpBusy = false; _adjErpFilter = 'all'; _adjHist = null; _svFilter = 'all'; _svPage = 1;
    _adjErpAck = null; _adjErpAckBusy = false; _adjErpAckEdit = '';
    _branchScanPaused = false; _adjDocFilter = 'ords'; _adjDocPage = 1; _adjLoading = false;
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); scanListMap.clear(); _r01RawQty.clear();
    for (const el of document.querySelectorAll('[id$="Modal"]')) if (el.style.display === 'flex') el.style.display = 'none';   // หน้าเลือกสาขา/PIN ของ bootBare บังการคลิก
    window.__toasts = []; toast = (m, t) => { window.__toasts.push(`${t || 'info'}|${m}`); };
    const base = { auditor: '', countedQty: 0, timestamp: SCAN, firstScanAt: SCAN, scannedBy: 'W-A' };
    const add = (sku, live, sd, name) => {
      if (live !== null) {
        state.skuMap.set(sku, { sku, productName: name || ('สินค้า ' + sku), unitPrice: 20, systemQty: live, negSys: false, barcodes: [], isDel: false });
        state.skuDirectMap.set(sku, { barcode: 'BC-' + sku, unitName: 'เม็ด' });
        _r01RawQty.set(sku, live);
      }
      if (sd) state.scanData.set(sku, { ...base, ...sd });
    };
    // ผล Recheck Confirm ของ WH: systemQty = R01 ณ วัน Recheck (แช่) · recheckQty = ยอดที่หัวหน้าคลังยืนยัน · ไม่ตรง → stock_adjustment
    const sa = (sys, rq, extra = {}) => ({ status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'audit', auditor: 'Sup',
      countedQty: rq, recheckQty: rq, recheckBy: 'Sup', recheckAt: RECHECK_AT, ...(sys === null ? {} : { systemQty: sys }), ...extra });
    add('W-ORDS', 99, sa(10, 7));          // แช่ 10 · นับ 7 → ORDS 3 · R01 ล่าสุด 99 ต้องไม่ถูกใช้ · ใบ ORDS 3 → ตรง
    add('W-IRPS', 1, sa(5, 9));            // IRPS 4 · ใบ IRPS 4 → ตรง
    add('W-PART', 10, sa(10, 4));          // ORDS 6 · ใบ ORDS 2+1 = 3 → ไม่ตรง (ต่าง −3)
    add('W-NONE', 3, sa(3, 5));            // IRPS 2 · ไม่มีใบของคลัง (ใบ IRPS 9 เป็นของหน้าร้าน ต้องไม่นับ) → ไม่ตรง
    add('W-LOT', 6, sa(6, 4));             // ORDS 2 · ใบ ORDS 5 + IRPS 3 สุทธิ −2 → ตรง (นับ + ปรับ LOT บนสินค้าเดียวกัน)
    add('W-OLD', 8, sa(null, 5));          // ข้อมูลเก่าไม่มีค่าแช่ → ใช้ R01 ล่าสุด 8 → ORDS 3 · ไม่มีใบ → ไม่ตรง
    add('W-OLD2', 5, sa(null, 5));         // ข้อมูลเก่า · R01 ล่าสุดตามทันแล้ว (ผลต่าง 0) · ใบ ORDS 3 → ตรง (R01 ล่าสุดรวมใบแล้ว)
    add('NOSKU', null, sa(4, 6));          // Stock Adj ที่ไม่มีข้อมูลสินค้า (R05) → นับท้ายตาราง ไม่ขึ้นแถว
    add('X-LOT', 3, { status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 3 });   // ปรับ LOT ครบคู่ (ORDS 4 + IRPS 4)
    add('X-ORD', 7, { status: 'pending', auditStatus: 'pending' });                                        // ORDS 2 อย่างเดียว → ไม่ใช่ปรับ LOT
    add('X-IRP', 2, { status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 2 });    // IRPS 1 อย่างเดียว
    add('X-MIX', 9, { status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 9 });    // ORDS 5 + IRPS 3 สุทธิ −2 → ไม่ใช่ปรับ LOT
    add('X-AUD', 4, { status: 'audit', auditStatus: 'pending', initialStatus: 'audit', countedQty: 3 });   // รอ Recheck + ปรับ LOT ครบคู่
    // X-NONE: ไม่มีทั้ง skuMap และ scanData = ไม่อยู่ในรอบนับ · ปรับ LOT ครบคู่
    window.__erp = (sheets, extra = {}) => {
      let m = null;
      for (const rows of sheets) { const p = _parseAdjErpRows(rows, branch, EPOCH); if (p.error) throw new Error(p.error); m = _mergeAdjErp(m, p, { at: '2026-12-11T03:00:00.000Z', by: 'Sup' }); }
      _adjErp = { ...m, branch, epoch: EPOCH, updatedBy: 'Sup', updatedAt: '2026-12-11T03:00:00.000Z', localOnly: false, ...extra };
    };
    if (files.length) __erp(files);
  }, { role, branch, EPOCH, SCAN, RECHECK_AT, files, extras, switchOn });
}
const svRows = (page) => page.evaluate(() => _stockValidateRows());
// แถวบนจอ — ตำแหน่งช่อง (11 คอลัมน์): 0 ลำดับ · 1 รหัส · 2 ชื่อ · 3 หน่วย · 4 ระบบ · 5 นับ · 6 ควรปรับ · 7 ORDS · 8 IRPS · 9 ผล Diff · 10 ผลตรวจ
const domRows = (page) => page.evaluate(() => [...document.querySelectorAll('#svBody tr[data-sku]')].map((tr) => {
  const c = [...tr.children];
  const main = (td) => { const s = td.querySelector('span'); return s ? s.textContent : td.textContent.trim(); };
  const sub = (td) => [...td.querySelectorAll('.sv-sub')].map((x) => x.textContent).join(' | ');
  return { sku: tr.dataset.sku, sys: main(c[4]), sysTitle: c[4].title, cnt: main(c[5]), diff: main(c[6]), ords: main(c[7]), irps: main(c[8]), net: c[9].textContent.trim(),
    res: main(c[10]), resSub: sub(c[10]) };
}));
const gates = (page) => page.evaluate(() => ({ en: _adjErpEnabled(), sv: _stockValidateEnabled(), card: _adjErpCardOn(), listen: _adjErpListenOn() }));
const exportXl = (page) => page.evaluate(() => {
  let got = null; const orig = XLSX.writeFile;
  XLSX.writeFile = (wb, name) => { got = { name, sheet: wb.SheetNames[0], aoa: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }) }; };
  try { exportStockValidateExcel(); } finally { XLSX.writeFile = orig; }
  return got;
});

const MATCH = ['W-IRPS', 'W-LOT', 'W-OLD2', 'W-ORDS'];
const MISMATCH = ['W-NONE', 'W-OLD', 'W-PART'];

test('ค่าเริ่มต้นที่ส่งมอบ: ADJ_ERP_WH เปิด · ค่าคลัง = 0 · ตัวช่วยครบ', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => [typeof ADJ_ERP_WH, ADJ_ERP_WH, ADJ_ERP_WH_WAREHOUSE, ADJ_ERP_SRC_WAREHOUSE, ADJ_ERP_SRC_BRANCH_ID,
    typeof _adjErpWhOn, typeof _adjErpListenOn, typeof _whHasFrozenSys, typeof _svExtraName]))
    .toEqual(['boolean', true, '0', '1', '0', 'function', 'function', 'function', 'function']);
  await closeApp(app);
});

test('★ สิทธิ์: หัวหน้าคลัง Desktop เห็น · พนักงานคลัง / PDA / สวิตช์ปิด ไม่เห็น · สาขายาเท่าเดิม · การ์ดสถิติของ WH ไม่เปลี่ยน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { files: [] });
  expect(await gates(app.page)).toEqual({ en: true, sv: true, card: false, listen: true });   // WH หัวหน้าคลัง: การ์ดสถิติ (card) ยังเป็นของสาขายาอย่างเดียว
  // แผงซ้ายเปิดเองผ่าน hub + การ์ดที่ 4 ของ WH ยังเป็น "Recheck" เดิม (ไม่ใช่ "Stock Adj เข้าระบบ")
  expect(await app.page.evaluate(() => { updateStats(); applyAuditTerminology(); _applyStatAuditCardMode();
    return [document.getElementById('stockValidatePanel').style.display, document.getElementById('statAuditLabel').textContent,
      document.getElementById('statFail').closest('.stat-card').dataset.adjErpCard || '']; })).toEqual(['', 'Recheck', '']);
  // พนักงานคลัง · หัวหน้าคลังที่ปิดสวิตช์ · ปิดสวิตช์หลัก = ไม่เห็นเลย
  await seed(app.page, { role: 'warehouse', files: [] });
  expect(await gates(app.page)).toEqual({ en: false, sv: false, card: false, listen: false });
  await seed(app.page, { switchOn: false, files: [] });
  expect(await gates(app.page)).toEqual({ en: false, sv: false, card: false, listen: false });
  await seed(app.page, { files: [] });
  expect(await app.page.evaluate(() => { ADJUST_DOC_ERP_CHECK = false; return [_adjErpEnabled(), _stockValidateEnabled(), _adjErpListenOn()]; })).toEqual([false, false, false]);
  // สวิตช์ Stock Validate ปิด: ชุด 🧾 ยังเปิด (S1) แต่ไม่มีการ์ด/ป็อปอัพ Stock Validate
  await seed(app.page, { files: [] });
  expect(await app.page.evaluate(() => { STOCK_VALIDATE = false; _applyStatAuditCardMode(); return [_adjErpEnabled(), _stockValidateEnabled(), document.getElementById('stockValidatePanel').style.display]; })).toEqual([true, false, 'none']);
  // PDA (UA) — Stock Validate ไม่แสดง (แผงซ้ายซ่อนบน PDA อยู่แล้ว)
  await app.page.evaluate(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 StockCountPDA', configurable: true }));
  await seed(app.page, { files: [] });
  expect((await gates(app.page)).sv).toBe(false);
  await closeApp(app);

  // สาขายา: เท่าเดิมทุกตัว (เภสัช/หัวหน้า/ผู้ช่วย)
  const app2 = await bootBare(browser);
  for (const [branch, role, want] of [
    ['SRC', 'pharmacist', { en: true, sv: true, card: true, listen: true }], ['KKL', 'supervisor', { en: true, sv: true, card: true, listen: true }],
    ['SSS', 'assistant', { en: false, sv: false, card: true, listen: true }], ['SRC', '', { en: false, sv: false, card: false, listen: false }],   // ยังไม่ล็อกอิน (role ว่าง) = การ์ดเดิม ไม่ฟัง
  ]) {
    await seed(app2.page, { branch, role, files: [] });
    expect([branch, role, await gates(app2.page)]).toEqual([branch, role, want]);
  }
  // ปิด ADJ_ERP_WH ไม่กระทบสาขายา
  await seed(app2.page, { branch: 'SRC', role: 'pharmacist', switchOn: false, files: [] });
  expect(await gates(app2.page)).toEqual({ en: true, sv: true, card: true, listen: true });
  await closeApp(app2);
});

test('★ parser: เก็บเฉพาะคลัง 0 · ใบหน้าร้านไม่นับ + บอกจำนวนที่ข้าม · ไฟล์หน้าร้านล้วน/สาขาอื่นถูกปฏิเสธ · SRC/KKL/SSS เท่าเดิม · stats ไม่มีคีย์ใหม่', async ({ browser }) => {
  const app = await bootBare(browser);
  const parse = (rows, branch) => app.page.evaluate(({ rows, branch, EPOCH }) => {
    const p = _parseAdjErpRows(rows, branch, EPOCH);
    return { error: p.error, docs: p.docs.map((d) => [d.no, d.type, d.items]), cover: p.cover, stats: p.stats, keys: Object.keys(p).sort(), branchId: p.branchId,
      note: _adjErpNote(p, branch), noteIdx: [p].map(_adjErpNote)[0] };
  }, { rows, branch, EPOCH });
  const wh = await parse(FILE, 'WH');
  expect(wh.error).toBe('');
  // 16 ใบของคลัง (ORDS 9 + IRPS 7) — ใบหน้าร้าน ORDS261299001/IRPS261299002 ต้องไม่อยู่ · OTFB/IRVC ไม่ใช่ใบปรับปรุง
  expect(wh.docs.length).toBe(16);
  expect(wh.docs.map((d) => d[0]).filter((n) => /99/.test(n))).toEqual([]);
  expect(wh.docs.filter((d) => d[1] === 'ORDS').length).toBe(9);
  expect(wh.docs.find((d) => d[0] === 'ORDS261200001')[2]).toEqual({ 'W-ORDS': 3, 'W-PART': 2 });
  // stats: ชุดคีย์เดิมเป๊ะ (เทสเดิมเทียบด้วย toEqual — ห้ามเพิ่มคีย์ใหม่) · ข้ามบรรทัดหน้าร้าน 2
  expect(Object.keys(wh.stats).sort()).toEqual(['adjLines', 'badDate', 'bad', 'beforeRound', 'cancelledDocs', 'otherWh'].sort());
  expect(wh.stats).toEqual({ adjLines: 19, otherWh: 2, beforeRound: 0, bad: 0, badDate: 0, cancelledDocs: 0 });
  expect(wh.keys).toEqual(['branchId', 'branchName', 'cancelled', 'cover', 'docs', 'error', 'fmt', 'stats']);   // ไม่มีคีย์ใหม่บนผลลัพธ์
  expect(wh.branchId).toBe('0');
  // ช่วงที่ไฟล์ครอบ = ทุกใบขึ้นต้น O/I ของไฟล์ (รวม OTFB 2/12 · IRVC 10/12 · ใบหน้าร้าน)
  expect(wh.cover).toMatchObject({ ORDS: { fromDay: '2026-12-02', toAt: '2026-12-09 11:00' }, IRPS: { fromDay: '2026-12-08', toAt: '2026-12-10 17:30' } });
  // note: WH = ข้ามของหน้าร้าน · ⚠️ ส่ง _adjErpNote ตรงๆ ให้ map (พารามิเตอร์ตัวที่ 2 = เลขลำดับ) ต้องไม่ทำให้พัง และได้ข้อความแบบสาขายา (จึงห้ามทำในโค้ดจริง)
  expect(wh.note).toBe('ข้ามใบของหน้าร้าน 2 บรรทัด');
  expect(wh.noteIdx).toBe('ข้ามใบของคลังชากค้อ 2 บรรทัด');

  // ไฟล์ Export หน้าร้านมา (สาขา 0 แต่คลัง 1 ทั้งไฟล์) → ปฏิเสธ ไม่ใช่ "ไม่มีใบ" (ไม่งั้นทุกแถวขึ้น ⬜ ยังไม่เข้าแบบหลอก)
  expect((await parse(FILE_FRONT, 'WH')).error).toBe('ไม่พบรายการของคลังกลาง (SYSWAREHOUSEID 0) ในไฟล์ — Export ของคลัง ไม่ใช่หน้าร้าน');
  // ไฟล์สาขาอื่น (KKL = SYSBRANCHID 4) → ปฏิเสธที่ WH · รับที่ KKL
  expect((await parse(FILE_KKL, 'WH')).error).toBe('ไฟล์ไม่ใช่ของคลังกลาง WH (SYSBRANCHID 4 · เก้ากิโล)');
  expect((await parse(FILE_KKL, 'KKL')).error).toBe('');
  // ไฟล์คลัง 0 ที่ไม่มีใบ ORDS/IRPS สักใบ = รับ (ไม่มีใบ ≠ ไม่ใช่ไฟล์ของคลัง) · ช่วงที่ครอบยังตั้ง → แถวขึ้น "ยังไม่เข้า" ได้
  const none = await parse(FILE_NO_ADJ, 'WH');
  expect([none.error, none.docs.length, Object.keys(none.cover).sort()]).toEqual(['', 0, ['IRPS', 'ORDS']]);
  // ไฟล์คลัง 0 ที่แนบที่สาขายา: SRC ข้ามทุกบรรทัด (ไม่ใช่คลังหน้าร้าน) · KKL/SSS ปฏิเสธ (SYSBRANCHID 0 = ชากค้อ) — พฤติกรรมเดิม
  const src = await parse(FILE, 'SRC');
  expect([src.error, src.docs.length, src.stats.otherWh, src.note]).toEqual(['', 2, 17, 'ข้ามใบของคลังชากค้อ 17 บรรทัด']);   // เหลือเฉพาะใบหน้าร้าน 2 ใบ
  expect((await parse(FILE, 'KKL')).error).toBe('ไฟล์เป็นของสาขาชากค้อ (SYSBRANCHID 0 · คลังทดสอบ) ไม่ใช่ KKL');
  expect((await parse(FILE, 'SSS')).error).toBe('ไฟล์เป็นของสาขาชากค้อ (SYSBRANCHID 0 · คลังทดสอบ) ไม่ใช่ SSS');
  expect((await parse(FILE_KKL, 'SRC')).error).toBe('ไฟล์ไม่ใช่ของสาขา SRC (SYSBRANCHID 4 · เก้ากิโล)');
  await closeApp(app);
});

test('★ parser รูปแบบ R16 ที่ WH: คลัง 0 เก็บ · คลัง 1 ข้าม — ด่านเดียวกับรายงานเคลื่อนไหวสินค้า', async ({ browser }) => {
  const app = await bootBare(browser);
  // หัว R16 ตามลำดับไฟล์จริง (ชุดเดียวกับ adjust-doc-erp.spec.js)
  const HDR = ['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'REFERENCENO1', 'SYSVOUCHERID', 'SYSSALEID', 'TOTAL', 'TOTALVAT', 'GRANDTOTAL', 'FCANCEL',
    'TAXRATE', 'SYSPERSONID', 'SYSBRANCHID', 'FPROCESS', 'SCANCODE', 'ITEMNAME', 'SYSUNITID', 'BASEQUANTITY', 'QUANTITY', 'SYSITEMID', 'PRICE',
    'AMOUNT', 'DETAILNO', 'ITEMID', 'ITEMNAME', 'TOTALTRADDISCHAVEVAT', 'TOTALTRADDISCNONEVAT', 'FSTOCKMAIN', 'FMLDISCOUNTITEM', 'FMLDISCOUNTROW',
    'DISCOUNTPROMOTION', 'NAME'];
  const line = (wh, no, sku, qty, cancel = '0') => { const r = Array(HDR.length).fill(''); r[0] = wh; r[1] = '8/12/2026 10:00'; r[2] = no; r[9] = cancel; r[12] = '0'; r[14] = sku; r[17] = String(qty); r[18] = String(qty); r[23] = sku; r[31] = 'คลังทดสอบ'; return r; };
  const rows = [HDR, line('0', 'ORDS261200001', 'A', 3), line('1', 'ORDS261299001', 'A', 9), line('0', 'IRPS261200001', 'B', 2), line('0', 'ORDS261200002', 'C', 4, '1')];
  const p = await app.page.evaluate(({ rows, EPOCH }) => { const r = _parseAdjErpRows(rows, 'WH', EPOCH); return { error: r.error, docs: r.docs.map((d) => d.no), cancelled: r.cancelled, otherWh: r.stats.otherWh, fmt: r.fmt }; }, { rows, EPOCH });
  expect(p).toEqual({ error: '', docs: ['ORDS261200001', 'IRPS261200001'], cancelled: ['ORDS261200002'], otherWh: 1, fmt: 'R16' });
  await closeApp(app);
});

test('★ ตัวเลข: ยอดระบบ = ยอดแช่ตอน Recheck Confirm ไม่ขยับตาม R01 · ข้อมูลเก่าไม่มีค่าแช่ = R01 ล่าสุด · ที่มาของยอด · ตรง/ไม่ตรง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { extras: false });
  const r = await svRows(app.page);
  expect(r.rows.map((x) => x.sku).sort()).toEqual([...MATCH, ...MISMATCH].sort());
  expect(r.skipped).toEqual({ noSku: 1, noBasis: 0 });               // NOSKU นับท้ายตาราง ไม่หายเงียบ
  expect(r.extra).toBe(0);
  const pick = Object.fromEntries(r.rows.map((x) => [x.sku, [x.sys, x.cnt, x.diff, x.src]]));
  expect(pick).toEqual({
    'W-ORDS': [10, 7, -3, 'recheck'], 'W-IRPS': [5, 9, 4, 'recheck'], 'W-PART': [10, 4, -6, 'recheck'], 'W-NONE': [3, 5, 2, 'recheck'], 'W-LOT': [6, 4, -2, 'recheck'],
    'W-OLD': [8, 5, -3, 'live'], 'W-OLD2': [5, 5, 0, 'live'],
  });
  // ผลตรวจ: นับ = ใบของคลัง (ใบหน้าร้านไม่ปน) · W-LOT = นับ + ปรับ LOT สินค้าเดียวกัน → ตรง · W-OLD2 = R01 ล่าสุดตามทัน
  const res = Object.fromEntries(r.rows.map((x) => [x.sku, [x.state, x.ords, x.irps, x.net, x.caughtUp]]));
  expect(res).toEqual({
    'W-ORDS': ['match', 3, 0, -3, false], 'W-IRPS': ['match', 0, 4, 4, false], 'W-PART': ['mismatch', 3, 0, -3, false], 'W-NONE': ['mismatch', 0, 0, 0, false],
    'W-LOT': ['match', 5, 3, -2, false], 'W-OLD': ['mismatch', 0, 0, 0, false], 'W-OLD2': ['match', 3, 0, -3, true],
  });
  expect(r.counts).toEqual({ mismatch: 3, match: 4 });

  // R01 ล่าสุดขยับ (บอทอัปทุกเช้า): ค่าแช่เท่าเดิม · แถวข้อมูลเก่า (ใช้ R01 ล่าสุด) ขยับตาม — ถ้าต่อ wh=false ผิด ค่าแช่จะขยับตามทันที (W-ORDS ได้ 7−1 = 6 หรือหลุดไปเป็น "ไม่มีเลข")
  await app.page.evaluate(() => { for (const s of ['W-ORDS', 'W-IRPS', 'W-PART', 'W-NONE', 'W-LOT']) state.skuMap.get(s).systemQty = 1; state.skuMap.get('W-OLD').systemQty = 6; });
  const after = Object.fromEntries((await svRows(app.page)).rows.map((x) => [x.sku, [x.sys, x.diff]]));
  expect(after).toMatchObject({ 'W-ORDS': [10, -3], 'W-IRPS': [5, 4], 'W-PART': [10, -6], 'W-NONE': [3, 2], 'W-LOT': [6, -2], 'W-OLD': [6, -1] });

  // บนจอ: ป้ายที่มาของยอดระบบอยู่ใน tooltip (ไม่ใช่ข้อความใต้ตัวเลข) · ใบของหน้าร้านไม่โผล่ในช่อง IRPS ของ W-NONE
  await app.page.evaluate(() => { openStockValidatePopup(); });
  const d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  expect([d['W-ORDS'].sysTitle, d['W-OLD'].sysTitle]).toEqual([expect.stringContaining('ตอนรีเช็ค'), expect.stringContaining('R01 ล่าสุด')]);
  expect([d['W-NONE'].irps, d['W-NONE'].res, d['W-NONE'].resSub]).toEqual(['0', 'ไม่ตรง', 'ต่าง +2']);
  expect([d['W-PART'].res, d['W-PART'].resSub, d['W-OLD2'].res, d['W-OLD2'].resSub]).toEqual(['ไม่ตรง', 'ต่าง -3', 'ตรง', 'R01 ล่าสุดรวมใบแล้ว']);
  await closeApp(app);
});

test('★ Col 3 = ตัวเลขเดียวกับใบ 📦 ทุกแถวที่อยู่ในใบ (ทิศ + จำนวน) · _adjErpItemNeed ใช้กติกา WH ตัวเดียวกับใบ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { extras: false });
  const out = await app.page.evaluate(() => {
    const sv = new Map(_stockValidateRows().rows.map((x) => [x.sku, x.diff]));
    const doc = [..._buildAdjustDocRows('ords').map((r) => [r.sku, -r.baseQty]), ..._buildAdjustDocRows('irps').map((r) => [r.sku, r.baseQty])];
    const need = ['W-ORDS', 'W-OLD', 'W-OLD2'].map((s) => { const n = _adjErpItemNeed(s, state.scanData.get(s)); return [s, n.ev && n.ev.sys, n.ev && n.ev.diff, !!n.settled, !!n.inY]; });
    return { pairs: doc.map(([sku, d]) => [sku, d, sv.get(sku)]), need };
  });
  expect(out.pairs.map((p) => p[0]).sort()).toEqual(['W-IRPS', 'W-LOT', 'W-NONE', 'W-OLD', 'W-ORDS', 'W-PART']);   // W-OLD2 ผลต่าง 0 ไม่อยู่ในใบ
  for (const [sku, d, v] of out.pairs) expect([sku, v]).toEqual([sku, d]);
  expect(out.need).toEqual([['W-ORDS', 10, -3, false, true], ['W-OLD', 8, -3, false, true], ['W-OLD2', 5, 0, true, false]]);
  await closeApp(app);
});

test('★ O3: แถวนอกแอปที่คลังมีเฉพาะ "ปรับ LOT" · ใบอื่นไม่ขึ้นแถวแต่นับท้ายตาราง · ป้าย/ชิป/tooltip/Export ใช้ชื่อ "ปรับ LOT"', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  const r = await svRows(app.page);
  expect(r.rows.filter((x) => x.extra).map((x) => [x.sku, x.state, x.appSt, x.ords, x.irps, x.net, x.sys]).sort((a, b) => (a[0] < b[0] ? -1 : 1))).toEqual([
    ['X-AUD', 'lot', 'รอ Recheck', 2, 2, 0, 4],
    ['X-LOT', 'lot', 'Pass', 4, 4, 0, 3],
    ['X-NONE', 'lot', 'ไม่อยู่ในรอบนับ', 1, 1, 0, null],
  ]);
  expect([r.extra, r.hiddenExtra, r.counts]).toEqual([3, 3, { mismatch: 3, match: 4 }]);   // ซ่อน X-ORD / X-IRP / X-MIX (ใบทิศเดียว/สองทิศไม่เท่ากัน) · Stock Adj เท่าเดิม
  expect(r.rows.some((x) => ['X-ORD', 'X-IRP', 'X-MIX'].includes(x.sku))).toBe(false);
  await app.page.evaluate(() => { _applyStatAuditCardMode(); openStockValidatePopup(); });
  // ข้อความท้ายตาราง + tooltip + ปุ่มแผงซ้าย
  expect(await app.page.textContent('#svRowCount')).toBe('10 รายการ · ไม่ตรง 3 · ตรง 4 · ปรับ LOT 3 · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1 · ใบอื่นที่ไม่ใช่ปรับ LOT 3');
  expect(await app.page.evaluate(() => document.getElementById('svRowCount').title)).toContain('ไม่ใช่การปรับ LOT');
  expect(await app.page.evaluate(() => [document.getElementById('stockValidateCount').textContent, document.getElementById('stockValidateCount').closest('button').title]))
    .toEqual(['3', 'ไม่ตรง 3 · ตรง 4 · Stock Adj ทั้งหมด 7 รายการ · ปรับ LOT 3']);
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent))).toEqual(['ทั้งหมด 10', '❌ ไม่ตรง 3', '✅ ตรง 4', '🔁 ปรับ LOT 3']);
  // กรอง "ปรับ LOT" → เหลือสามแถว · ป้ายผล "ปรับปรุง LOT" + นับจริงตามสถานะในแอป (WH เรียก audit ว่า Recheck)
  await app.page.evaluate(() => setStockValidateFilter('outside'));
  const d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  expect(Object.keys(d).sort()).toEqual(['X-AUD', 'X-LOT', 'X-NONE']);
  expect(d['X-LOT']).toMatchObject({ ords: '-4', irps: '+4', net: '0', res: 'ปรับปรุง LOT', resSub: 'นับจริง: Pass', cnt: '—', diff: '—' });
  expect(d['X-AUD']).toMatchObject({ res: 'ปรับปรุง LOT', resSub: 'นับจริง: รอ Recheck' });
  expect(d['X-NONE']).toMatchObject({ sys: '—', res: 'ปรับปรุง LOT', resSub: 'นับจริง: ไม่อยู่ในรอบนับ' });
  // Export: ชื่อไฟล์ของ WH · toast เฉพาะปรับ LOT · ยอดระบบ ณ ของแถวค่าแช่ = ตอนรีเช็ค / ข้อมูลเก่า = R01 ล่าสุด
  const n0 = await app.page.evaluate(() => window.__toasts.length);
  const xl = await exportXl(app.page);
  expect(xl.name).toMatch(/^stock_validate_WH_\d{2}-\d{2}-\d{4}\.xlsx$/);
  expect(xl.aoa.length - 1).toBe(3);
  expect((await app.page.evaluate((n) => window.__toasts.slice(n), n0))[0]).toBe('success|Export Stock Validate 3 รายการ (Excel) สำเร็จ · เฉพาะปรับ LOT');
  await app.page.evaluate(() => setStockValidateFilter('all'));
  const all = await exportXl(app.page);
  expect(all.aoa.find((x) => x[0] === 'W-ORDS').slice(0, 11)).toEqual(['W-ORDS', 'สินค้า W-ORDS', 'เม็ด', 10, 'ตอนรีเช็ค', 7, -3, -3, 0, -3, 'ตรง']);
  expect(all.aoa.find((x) => x[0] === 'W-OLD')[4]).toBe('R01 ล่าสุด');
  expect(all.aoa.find((x) => x[0] === 'W-PART')[12]).toBe('ต่าง -3');
  await app.page.evaluate(() => setStockValidateFilter('match'));
  expect((await exportXl(app.page)).aoa.length - 1).toBe(4);

  // ตัวกรองค้างที่ปรับ LOT แล้วแถวหมด → กลับ "ทั้งหมด" เอง (ไม่ค้างตัวกรองที่ไม่มีชิป)
  expect(await app.page.evaluate((f) => { setStockValidateFilter('outside'); __erp([f]); renderStockValidateTable(); return [_svFilter, _stockValidateRows().extra]; }, FILE_ADJ_ONLY)).toEqual(['all', 0]);
  await closeApp(app);
});

test('O3 ปิดแถวนอกแอป (STOCK_VALIDATE_ERP_EXTRAS=false) = เฉพาะ Stock Adj · ไม่มีชิป · ไม่มีตัวนับใบอื่น · ตัวกรองค้างแล้วแถวหมด = ทั้งหมด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { extras: false });
  const r = await svRows(app.page);
  expect([r.extra, r.hiddenExtra, r.rows.length]).toEqual([0, 0, 7]);
  await app.page.evaluate(() => { openStockValidatePopup(); });
  expect(await app.page.textContent('#svRowCount')).toBe('7 รายการ · ไม่ตรง 3 · ตรง 4 · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1');
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent))).toEqual(['ทั้งหมด 7', '❌ ไม่ตรง 3', '✅ ตรง 4']);
  // ตัวกรอง "ปรับ LOT" ค้าง (สวิตช์เพิ่งปิด) → กลับ "ทั้งหมด"
  expect(await app.page.evaluate(() => { _svFilter = 'outside'; renderStockValidateTable(); return _svFilter; })).toBe('all');
  await closeApp(app);
});

test('★ สาขายายังเป็น "นอกแอป": แสดงใบทุกแบบ (ไม่ซ่อน) · ชิป "⚠️ นอกแอป" · toast เฉพาะนอกแอป · ไม่มีตัวนับ "ใบอื่นที่ไม่ใช่ปรับ LOT"', async ({ browser }) => {
  const app = await bootBare(browser);
  // ไฟล์ของสาขายา (คลัง 1) · SKU ชุดเดียวกับ O3 แต่ไม่มี Stock Adj
  const sheet = msheet([D('ORDS261200005', 'X-LOT', 4, { wh: '1' }), D('IRPS261200003', 'X-LOT', 4, { wh: '1' }), D('ORDS261200006', 'X-ORD', 2, { wh: '1' }),
    D('ORDS261200007', 'X-MIX', 5, { wh: '1' }), D('IRPS261200005', 'X-MIX', 3, { wh: '1' })]);
  await seed(app.page, { branch: 'SRC', role: 'pharmacist', files: [sheet] });
  await app.page.evaluate(() => { for (const s of [...state.scanData.keys()]) if (s.startsWith('W-') || s === 'NOSKU') state.scanData.delete(s); });
  const r = await svRows(app.page);
  expect(r.rows.map((x) => [x.sku, x.state]).sort((a, b) => (a[0] < b[0] ? -1 : 1))).toEqual([['X-LOT', 'lot'], ['X-MIX', 'outside'], ['X-ORD', 'outside']]);
  expect([r.extra, r.hiddenExtra]).toEqual([3, 0]);
  await app.page.evaluate(() => { _applyStatAuditCardMode(); openStockValidatePopup(); });
  expect(await app.page.textContent('#svRowCount')).toBe('3 รายการ · ไม่ตรง 0 · ตรง 0 · นอกแอป 3');
  expect(await app.page.evaluate(() => document.getElementById('svRowCount').hasAttribute('title'))).toBe(false);
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent))).toEqual(['ทั้งหมด 3', '❌ ไม่ตรง 0', '✅ ตรง 0', '⚠️ นอกแอป 3']);
  expect(await app.page.evaluate(() => [_svExtraName(), _svFilterLabel('outside'), _svFilterLabel('match')])).toEqual(['นอกแอป', 'นอกแอป', 'ตรง']);
  await app.page.evaluate(() => setStockValidateFilter('outside'));
  const n0 = await app.page.evaluate(() => window.__toasts.length);
  await exportXl(app.page);
  expect((await app.page.evaluate((n) => window.__toasts.slice(n), n0))[0]).toBe('success|Export Stock Validate 3 รายการ (Excel) สำเร็จ · เฉพาะนอกแอป');
  expect(await app.page.evaluate(() => document.getElementById('stockValidateCount').closest('button').title)).toBe('ไม่ตรง 0 · ตรง 0 · Stock Adj ทั้งหมด 0 รายการ · นอกแอป 3');
  await closeApp(app);
});

test('ใบ 📦 + 🧾 ที่ WH: การ์ดแนบ R02.102 · คอลัมน์ Report ตามใบของคลัง · นับ + ปรับ LOT บนสินค้าเดียวกัน = เข้าแล้ว · ใบหน้าร้านไม่นับ', async ({ browser }) => {
  const app = await bootBare(browser);
  await app.page.evaluate(() => { _refreshAdjMaster = async () => {}; });
  await seed(app.page, { files: [] });
  // แนบผ่าน handler จริง (File → parseFile → parser → merge) — ไฟล์หน้าร้านล้วน/สาขา KKL ถูกปฏิเสธพร้อมข้อความ · ไฟล์ของคลังเข้า
  await upload(app.page, [{ name: 'front.csv', rows: FILE_FRONT }, { name: 'kkl.csv', rows: FILE_KKL }, { name: '02102wh.csv', rows: FILE }]);
  const t = await app.page.evaluate(() => window.__toasts);
  expect(t.filter((m) => m.startsWith('error|'))).toEqual([
    'error|front.csv: ไม่พบรายการของคลังกลาง (SYSWAREHOUSEID 0) ในไฟล์ — Export ของคลัง ไม่ใช่หน้าร้าน',
    'error|kkl.csv: ไฟล์ไม่ใช่ของคลังกลาง WH (SYSBRANCHID 4 · เก้ากิโล)',
  ]);
  const st = await app.page.evaluate(() => ({ docs: Object.keys(_adjErp.docs).length, note: _adjErp.note, branch: _adjErp.branch, rpt: _adjErpRptName(_adjErp) }));
  expect(st).toEqual({ docs: 16, note: 'ข้ามใบของหน้าร้าน 2 บรรทัด', branch: 'WH', rpt: 'R02.102' });
  // การ์ด 🧾 ในป็อปอัพ 📦 เปิดให้หัวหน้าคลัง
  await app.page.evaluate(() => { _refreshAdjCards(); renderAdjustDocTable(); });
  expect(await app.page.evaluate(() => getComputedStyle(document.getElementById('adjErpCard')).display)).not.toBe('none');
  // สถานะต่อแถว (คอลัมน์ Report) — W-LOT: ORDS 5 + IRPS 3 สุทธิ −2 = ตรงกับที่ต้องปรับ → เข้าแล้ว · W-PART บางส่วน · W-OLD ยังไม่เข้า · W-NONE (ใบ IRPS เป็นของหน้าร้าน) ยังไม่เข้า
  const states = (dir) => app.page.evaluate((dir) => { const rows = _buildAdjustDocRows(dir); const ev = _adjErpEval(rows, dir); return Object.fromEntries(rows.map((r) => { const e = ev.get(r.sku); return [r.sku, e ? [e.state, e.got, e.need] : null]; })); }, dir);
  expect(await states('ords')).toEqual({ 'W-LOT': ['done', 5, 2], 'W-ORDS': ['done', 3, 3], 'W-OLD': ['none', 0, 3], 'W-PART': ['partial', 3, 6] });   // W-LOT: ORDS 5 − IRPS 3 = 2 (ปรับ LOT ครบคู่) → เข้าแล้ว
  expect(await states('irps')).toEqual({ 'W-IRPS': ['done', 4, 4], 'W-NONE': ['none', 0, 2] });
  // ป็อปอัพ "เอกสารปรับปรุง LOT สินค้า": ปรับ LOT ครบคู่ 3 · ใบที่ไม่ใช่ปรับ LOT 3 (ที่ Stock Validate ซ่อน) อยู่ที่นี่
  const list = await app.page.evaluate(() => _adjErpOutsideList().map((x) => [x.sku, x.kind]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  expect(list).toEqual([['X-AUD', 'lotswap'], ['X-IRP', 'outside'], ['X-LOT', 'lotswap'], ['X-MIX', 'outside'], ['X-NONE', 'lotswap'], ['X-ORD', 'outside']]);
  expect(await app.page.evaluate(() => { const b = document.getElementById('adjErpOutsideBtn'); return b ? [b.textContent, b.classList.contains('warn')] : null; }))
    .toEqual(['⚠️ ใบปรับปรุงลดสินค้า 2 · ใบปรับปรุงเพิ่มสินค้า 1 · 🔁 ปรับปรุง LOT สินค้า 3', true]);
  // ป็อปอัพรายการ: คอลัมน์ "สถานะในแอป" ของ WH เรียก audit ว่า Recheck (เหมือนทุกจอของคลัง) · สาขายายังเป็น "รอรีเช็ค"
  expect(await app.page.evaluate(() => { openAdjErpOutsidePopup(); return Object.fromEntries([...document.querySelectorAll('#adjErpOutsideBody tr')].map((tr) => [tr.dataset.sku, tr.children[5].textContent.trim()])); }))
    .toMatchObject({ 'X-AUD': 'รอ Recheck', 'X-LOT': '✅ Pass', 'X-ORD': 'ยังไม่นับ' });
  expect(await app.page.evaluate(() => [_adjErpStatusLabel('audit'), (currentBranch = 'SRC', _adjErpStatusLabel('audit')), (currentBranch = 'WH', 0)].slice(0, 2))).toEqual(['รอ Recheck', 'รอรีเช็ค']);
  // พนักงานคลัง: ไม่เห็นการ์ด/ปุ่ม (ผลค้างในหน่วยความจำก็ไม่ใช้)
  await app.page.evaluate(() => { currentRole = 'warehouse'; _refreshAdjCards(); renderAdjustDocTable(); });
  expect(await app.page.evaluate(() => [getComputedStyle(document.getElementById('adjErpCard')).display, _adjErpCurrent(), !!document.getElementById('adjErpOutsideBtn')])).toEqual(['none', null, false]);
  await closeApp(app);
});

test('รับทราบรายการนอกใบที่ WH: เก็บ stock_sessions/WH_adjerpack ผูกรอบนับ · หัวหน้าคลังเท่านั้น · ปิด ADJ_ERP_WH = ไม่มีรับทราบ', async ({ browser }) => {
  const app = await bootBare(browser);
  await app.page.evaluate(() => { _refreshAdjMaster = async () => {}; });
  await seed(app.page);
  await app.page.evaluate(() => {
    window.__store = {};
    const ref = (p) => ({ path: p, get: async () => { const d = window.__store[p]; return { exists: !!d, data: () => d }; } });
    _db = { collection: (c) => ({ doc: (id) => ref(c + '/' + id) }),
      runTransaction: async (fn) => { let pending = null;
        await fn({ get: async (r) => { const d = window.__store[r.path]; return { exists: !!d, data: () => d }; }, set: (r, data) => { pending = [r.path, data]; } });
        if (pending) window.__store[pending[0]] = { ...pending[1], updatedAt: { toDate: () => new Date('2026-12-11T03:05:00.000Z') } }; } };
    renderAdjustDocTable(true); document.getElementById('adjustDocPopupOverlay').style.display = 'flex';
    openAdjErpOutsidePopup();
  });
  expect(await app.page.evaluate(() => [_adjErpAckOn(), [...document.querySelectorAll('#adjErpOutsideBody tr')].map((tr) => [tr.dataset.sku, tr.dataset.kind])]))
    .toEqual([true, [['X-IRP', 'outside'], ['X-MIX', 'outside'], ['X-ORD', 'outside'], ['X-AUD', 'lotswap'], ['X-LOT', 'lotswap'], ['X-NONE', 'lotswap']]]);
  await app.page.evaluate(async () => { armAdjErpAck('X-ORD'); await confirmAdjErpAck('X-ORD'); });
  const doc = await app.page.evaluate(() => window.__store['stock_sessions/WH_adjerpack']);
  expect(doc.countResetAt).toBe(EPOCH);
  expect(JSON.parse(doc.acks_json)['X-ORD']).toMatchObject({ note: 'ปรับปรุง LOT สินค้า', by: 'Sup' });
  expect(await app.page.evaluate(() => Object.keys(window.__store))).toEqual(['stock_sessions/WH_adjerpack']);   // เขียนเฉพาะเอกสารรับทราบ — ไม่แตะ items/session
  // พนักงานคลัง / ปิดสวิตช์ = ไม่มีรับทราบ
  expect(await app.page.evaluate(() => { currentRole = 'warehouse'; const a = _adjErpAckOn(); currentRole = 'supervisor'; ADJ_ERP_WH = false; const b = _adjErpAckOn(); ADJ_ERP_WH = true; return [a, b]; })).toEqual([false, false]);
  await closeApp(app);
});

test('listener WH_adjerp: หัวหน้าคลังฟัง → เครื่องอื่นแนบแล้วป้ายบนปุ่มขยับเอง · พนักงานคลัง/ปิดสวิตช์ไม่ฟัง · เปลี่ยน role ระหว่างฟัง = ทิ้ง · รอบอื่น = ว่าง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { files: [] });
  await app.page.evaluate(({ FILE, EPOCH }) => {
    window.__subs = []; window.__store = {};
    const ref = (p) => ({ path: p, onSnapshot: (cb) => { const s = { p, cb, on: true }; window.__subs.push(s); return () => { s.on = false; }; },
      get: async () => { const d = window.__store[p]; return { exists: !!d, data: () => d }; } });
    _db = { collection: (c) => ({ doc: (id) => ref(c + '/' + id) }) };
    window.__emit = (p, d) => { window.__store[p] = d; for (const s of window.__subs) if (s.on && s.p === p) s.cb({ exists: !!d, data: () => d }); };
    window.__docOf = (epoch) => { const m = _mergeAdjErp(null, _parseAdjErpRows(FILE, 'WH', EPOCH), { at: '2026-12-11T03:00:00.000Z', by: 'Sup' });
      return { countResetAt: epoch, docs_json: JSON.stringify(Object.values(m.docs)), cover_json: JSON.stringify(m.cover), branchName: '', note: '', updatedBy: 'Sup', updatedAt: { toDate: () => new Date('2026-12-11T03:00:00.000Z') } }; };
  }, { FILE, EPOCH });
  const P = 'stock_sessions/WH_adjerp';
  const badge = () => app.page.evaluate(() => [document.getElementById('stockValidateCount').textContent, document.getElementById('stockValidatePanel').style.display]);
  // ยังไม่มีรายงาน → "—"
  await app.page.evaluate(() => { startAdjErpListener(); _applyStatAuditCardMode(); });
  expect(await app.page.evaluate(() => window.__subs.filter((s) => s.on).map((s) => s.p))).toEqual([P]);
  expect(await badge()).toEqual(['—', '']);
  // เครื่องอื่นแนบ → ป้ายขยับเอง (ไม่เปิดป็อปอัพ ไม่เรียกอะไรเอง)
  await app.page.evaluate(({ P, EPOCH }) => __emit(P, __docOf(EPOCH)), { P, EPOCH });
  expect(await badge()).toEqual(['3', '']);                                           // ไม่ตรง 3 (W-PART · W-NONE · W-OLD)
  expect(await app.page.evaluate(() => [_adjErp.branch, Object.keys(_adjErp.docs).length, _adjErp.localOnly])).toEqual(['WH', 16, false]);
  // doc ของรอบนับอื่น = ว่าง
  await app.page.evaluate(({ P }) => __emit(P, __docOf('2026-11-01T01:00:00.000Z')), { P });
  expect(await badge()).toEqual(['—', '']);
  // เปลี่ยน role เป็นพนักงานคลังระหว่างฟัง → snapshot ถัดไปไม่ทำอะไร (callback ตรวจสิทธิ์ทุกครั้ง)
  await app.page.evaluate(({ P, EPOCH }) => { currentRole = 'warehouse'; __emit(P, __docOf(EPOCH)); }, { P, EPOCH });
  expect(await app.page.evaluate(() => _adjErp)).toBeNull();
  // พนักงานคลัง / ปิดสวิตช์ = ไม่สมัครฟัง
  expect(await app.page.evaluate(() => {
    currentRole = 'warehouse'; startAdjErpListener(); const staff = window.__subs.filter((s) => s.on).length;
    currentRole = 'supervisor'; ADJ_ERP_WH = false; startAdjErpListener(); const off = window.__subs.filter((s) => s.on).length;
    ADJ_ERP_WH = true; stopAdjErpListener(); return [staff, off, window.__subs.filter((s) => s.on).length];
  })).toEqual([0, 0, 0]);
  await closeApp(app);
});

test('opt-in ไฟล์จริง (WH_R02102_REAL_FILE): ไฟล์ R02.102 ของคลัง 1–11 ธ.ค. 2026 — ผ่านด่านของ WH · 12 ใบ 6 SKU · ทุกตัวเป็นปรับ LOT', async ({ browser }) => {
  const path = process.env.WH_R02102_REAL_FILE;
  test.skip(!path, 'ตั้ง WH_R02102_REAL_FILE=<path ของ 02102wh.CSV> (ไฟล์จริงห้ามอยู่ใน repo)');
  const text = fs.readFileSync(path, 'utf8').replace(/^﻿/, '');
  const app = await bootBare(browser);
  await seed(app.page, { files: [] });
  const out = await app.page.evaluate(async ({ text, EPOCH }) => {
    const rows = await _parseFileAsync(new File([text], '02102wh.CSV', { type: 'text/csv' }));
    const p = _parseAdjErpRows(rows, 'WH', EPOCH);
    const asSrc = _parseAdjErpRows(rows, 'SRC', EPOCH);
    const asKkl = _parseAdjErpRows(rows, 'KKL', EPOCH);
    // ช่วง 1–11 ธ.ค. ไม่มี Stock Adj ของแอป (ยังไม่มีผลรีเช็คของคลังในช่วงนั้น) → ล้างข้อมูลสังเคราะห์ของ seed ออก เหลือเฉพาะสิ่งที่มาจากไฟล์
    state.scanData.clear(); state.skuMap.clear(); _r01RawQty.clear();
    _adjErp = { ..._mergeAdjErp(null, p, { at: '2026-12-11T03:00:00.000Z', by: 'Sup' }), branch: 'WH', epoch: EPOCH, localOnly: false };
    const sv = _stockValidateRows();
    return { error: p.error, fmt: p.fmt, docs: p.docs.length, ords: p.docs.filter((d) => d.type === 'ORDS').length, irps: p.docs.filter((d) => d.type === 'IRPS').length,
      stats: p.stats, srcDocs: asSrc.docs.length, kklError: asKkl.error, rows: sv.rows.map((x) => [x.sku, x.state]), extra: sv.extra, hiddenExtra: sv.hiddenExtra };
  }, { text, EPOCH });
  expect(out.error).toBe('');
  expect(out.fmt).toBe('R02.102');
  expect([out.docs, out.ords, out.irps]).toEqual([12, 6, 6]);
  expect(out.stats.otherWh).toBe(0);                  // ไฟล์ของคลังล้วน — ไม่มีบรรทัดหน้าร้านปน
  expect(out.srcDocs).toBe(0);                        // แนบที่ SRC (หน้าร้าน) = ข้ามทุกบรรทัด → เป็นเหตุที่ต้องมีกติกา WH แยก
  expect(out.kklError).toContain('ไม่ใช่ KKL');
  expect(out.rows.length).toBe(6);
  expect(out.rows.every(([, s]) => s === 'lot')).toBe(true);   // ใบ ORDS/IRPS ของช่วงนี้ทั้งหมดเป็นปรับ LOT (ยอดรวมเท่ากันทุก SKU)
  expect([out.extra, out.hiddenExtra]).toEqual([6, 0]);
  await closeApp(app);
});
