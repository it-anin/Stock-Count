// ✅ Stock Validate (14 ต.ค. 2026 · ผู้ใช้สั่ง · สาขายา) — การ์ดแผงซ้ายใต้ 📦 → ตาราง SKU ที่ status stock_adjustment
//   Col 1/2 = ตัวเลขตอนตัดสิน (แช่ไว้) · Col 3 = นับ − ระบบ · Col 4 = −ORDS · Col 5 = +IRPS · Col 6 = Col 4 + Col 5 · Col 7 = ตรง/ไม่ตรง
//   ORDS/IRPS = ทุกใบของสินค้านั้นในรายงานที่แนบที่การ์ด 🧾 ของรอบนี้ ("ทั้งเดือน" — ไม่ใช้ขอบล่างรายแถวแบบคอลัมน์ Report ใน 📦)
//
// เทสนี้ตรึง — ★ = ข้อที่พังแล้วเภสัชสรุปผิดว่าปรับเข้า ProMaxx ถูก/ผิด
//   1. ค่าเริ่มต้นที่ส่งมอบ + DOM (การ์ดอยู่ใต้ 📦)
//   2. ★ เลือกเฉพาะ stock_adjustment (รอรีเช็ค/Pass ไม่ขึ้น) · ไม่มีข้อมูลสินค้านับโชว์ท้ายตาราง (ไม่หายเงียบ)
//   3. ★ ตัวเลขตอนตัดสิน: Stock Adj ตรงไม่ขยับตาม R01 ล่าสุด · ยอดนับชดเชย R16 · รีเช็คเดิม/stale = ตอนรีเช็ค · 🚫 ไม่มีของ = R01 ล่าสุด
//   4. ★ Col 3 = ตัวเลขเดียวกับใบ 📦 ทุกแถว
//   5. ★ ORDS/IRPS ทั้งรายงาน (รวมใบก่อนวันที่นับสินค้านั้น) · หลายใบรวม · ปรับปรุง LOT สุทธิ
//   6. ★ ผลตรวจ + สี/เครื่องหมาย · ข้อยกเว้น "R01 ล่าสุดรวมใบแล้ว" เฉพาะแถว R01 ล่าสุด · ค่าที่แก้ในใบ 📦
//   7. ไม่มีรายงาน / ขาด IRPS / เห็นเฉพาะเครื่องนี้
//   8. เรียง · ชิป · แบ่งหน้า 20 · Export Excel ครบทุกแถวของตัวกรอง
//   9. สิทธิ์ (ผู้ช่วย · พนักงานคลัง · PDA · สวิตช์ปิด · WH ปิด ADJ_ERP_WH · logout ปิดป็อปอัพ — หัวหน้าคลัง WH เปิดแล้ว 11 ธ.ค. 2026: เทสอยู่ที่ wh-stock-validate.spec.js) · 10. รีเฟรชเองผ่าน hub คงหน้า · XSS · 11. คลิกในป็อปอัพไม่ดึงโฟกัสไปช่องสแกน
//   12. ตารางไม่ล้นที่หน้าต่าง 960px (แบ่งครึ่งจอคู่ ProMaxx)
//   13. ★ คอลัมน์หน่วย (16 ต.ค. 2026) ถัดจากชื่อสินค้า (ไม่นับเป็น Col) → ตาราง 11 คอลัมน์ · หน่วยเล็กสุดตามแอป (skuDirectMap) ตรงกับ 📦/📊 · ไม่มี = "—" (Excel เว้นว่าง) · กัน XSS
// (ข้อมูลสังเคราะห์ทั้งหมด — ห้ามใช้ CSV จริง)
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const EPOCH = '2026-08-05T01:00:00.000Z';   // เริ่มรอบ 5/8
const SCAN = '2026-08-10 16:00:00';          // นับ 10/8
const XSS_DOC = 'ORDS" ONMOUSEOVER="__SVXSS2=1';   // หลุดจาก title="…" ได้ถ้าไม่ escape
const XSS_UNIT = '<b onmouseover="window.__SVXSS3=1">เม็ด</b>';   // หน่วยมาจากไฟล์ CSV (R05.106) ต้อง escape เหมือนชื่อสินค้า
// หน่วยตามแอป (state.skuDirectMap = หน่วยเล็กสุดจาก R05.106) — SKU ที่ไม่ระบุได้ 'เม็ด' · null = ไม่มีบาร์โค้ดตัวคูณ 1 (ไม่มีรายการใน skuDirectMap)
const UNITS = { 'D-PART': 'กล่อง', 'D-IRPS': 'แผง', 'D-XSS': XSS_UNIT, 'D-NONE': null };

const HDR = ['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'REFERENCENO1', 'SYSVOUCHERID', 'SYSSALEID', 'TOTAL', 'TOTALVAT', 'GRANDTOTAL', 'FCANCEL',
  'TAXRATE', 'SYSPERSONID', 'SYSBRANCHID', 'FPROCESS', 'SCANCODE', 'ITEMNAME', 'SYSUNITID', 'BASEQUANTITY', 'QUANTITY', 'SYSITEMID', 'PRICE',
  'AMOUNT', 'DETAILNO', 'ITEMID', 'ITEMNAME', 'TOTALTRADDISCHAVEVAT', 'TOTALTRADDISCNONEVAT', 'FSTOCKMAIN', 'FMLDISCOUNTITEM', 'FMLDISCOUNTROW',
  'DISCOUNTPROMOTION', 'NAME'];
function line({ date, no, sku, qty }) {
  const r = Array(HDR.length).fill('');
  r[0] = '1'; r[1] = date; r[2] = no; r[9] = '0'; r[12] = '0'; r[14] = sku; r[17] = String(qty); r[18] = String(qty); r[23] = sku; r[31] = 'สาขาทดสอบ';
  return r;
}
const sheet = (rows) => [HDR.slice(), ...rows];
const O = (no, sku, qty) => line({ date: '24/9/2026 14:43', no, sku, qty });
const I = (no, sku, qty) => line({ date: '24/9/2026 13:33', no, sku, qty });
const FILE_O = sheet([O('ORDSBY001', 'D-ORDS', 2), O('ORDSBY001', 'D-COMP', 1), O('ORDSBY001', 'D-PART', 2), O('ORDSBY002', 'D-PART', 1),
  O('ORDSBY001', 'D-LOT', 3), O('ORDSBY001', 'D-EARLY', 1), O('ORDSBY001', 'D-EDIT', 3), O('ORDSBY001', 'R-OLD', 2), O('ORDSBY001', 'NS-CAUGHT', 4),
  O('ORDSBY001', 'R-FROZEN0', 1), O('ORDSBY001', 'PASS', 1), O('ORDSBY001', 'AUD', 1), O(XSS_DOC, 'D-XSS', 1)]);
const FILE_I = sheet([I('IRPSBY001', 'D-IRPS', 2), I('IRPSBY001', 'D-LOT', 1)]);
const FILE_I2 = sheet([line({ date: '25/9/2026 09:00', no: 'IRPSBY002', sku: 'D-NONE', qty: 2 })]);   // ใบที่มาทีหลัง (ทดสอบรีเฟรช · คนละวันกับ IRPSBY001 — merge ทับเฉพาะช่วงของไฟล์ใหม่)

const MISMATCH = ['D-EDIT', 'D-NONE', 'D-PART', 'NS-LIVE', 'R-FRESH', 'R-FROZEN0'];
const MATCH = ['D-COMP', 'D-EARLY', 'D-IRPS', 'D-LOT', 'D-ORDS', 'D-XSS', 'NS-CAUGHT', 'R-OLD'];

async function seed(page, { role = 'pharmacist', branch = 'SRC', files = [FILE_O, FILE_I], pages = 0, extras = false } = {}) {
  await page.evaluate(({ role, branch, EPOCH, SCAN, files, pages, extras, UNITS }) => {
    ADJ_ERP_WH = true; STOCK_VALIDATE = true; STOCK_VALIDATE_PAGE_SIZE = 20; STOCK_VALIDATE_ERP_EXTRAS = extras;   // เทสเดิมตรึงพฤติกรรม "เฉพาะ Stock Adj" (= ทางถอย) · แถวนอกแอปมีเทสของตัวเองท้ายไฟล์ ADJUST_DOC_ERP_CHECK = true; PHARMACY_ADJ_ERP_CARD = true; ADJ_ERP_LOT_AWARE = true;
    ADJUST_DOC_QTY_EDIT = true; PHARMACY_AUDIT_IN_ADJUST_DOC = true; ADJUST_DOC_SKIP_REOPENED = true; ADJUST_DOC_HISTORY = true;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = EPOCH;
    _db = null; _adjErp = null; _adjErpBusy = false; _adjErpFilter = 'all'; _adjHist = null; _svFilter = 'all'; _svPage = 1;
    _branchScanPaused = false; _adjDocFilter = 'ords'; _adjDocPage = 1; _adjLoading = false;
    _pharmacyAuditMarkerData = { branch, countResetAt: EPOCH, items: {} };
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); scanListMap.clear();
    for (const el of document.querySelectorAll('[id$="Modal"]')) if (el.style.display === 'flex') el.style.display = 'none';   // หน้าเลือกสาขา/PIN ของ bootBare บังการคลิก
    const base = { auditor: '', countedQty: 0, timestamp: SCAN, firstScanAt: SCAN, scannedBy: 'Asst' };
    const add = (sku, live, sd, name) => {
      if (live !== null) {
        state.skuMap.set(sku, { sku, productName: name || ('สินค้า ' + sku), unitPrice: 20, systemQty: live, negSys: false, barcodes: [], isDel: false });
        const unit = Object.prototype.hasOwnProperty.call(UNITS, sku) ? UNITS[sku] : 'เม็ด';
        if (unit !== null) state.skuDirectMap.set(sku, { barcode: 'BC-' + sku, unitName: unit });
      }
      if (sd) state.scanData.set(sku, { ...base, ...sd });
    };
    const direct = (eff, sys, extra = {}) => ({ status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment',
      directAdj: true, effectiveQty: eff, systemQty: sys, countedQty: eff, ...extra });
    const recheck = (rq, frozen) => ({ status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'audit', auditor: 'Pharm',
      countedQty: rq + 1, recheckQty: rq, recheckSystemQty: frozen, recheckAt: '2026-08-23T04:57:18.978Z' });
    const noStock = { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', noStock: true, countedQty: 0 };
    add('D-ORDS', 99, direct(8, 10));                                    // R01 ล่าสุด 99 — ต้องไม่ถูกใช้ (ค่าแช่ตอน Confirm = 10)
    add('D-IRPS', 10, direct(12, 10), '<img src=x onerror="window.__SVXSS=1">ยา IRPS');
    add('D-COMP', 10, direct(9, 10, { countedQty: 7, rawCountedQty: 7, soldQty: 2 }));   // นับ 7 + ขายก่อนสแกน 2 = 9
    add('D-PART', 10, direct(5, 10));                                    // ต้อง ORDS 5 · ERP 2+1 = 3 → ไม่ตรง
    add('D-NONE', 4, direct(6, 4));                                      // ต้อง IRPS 2 · ไม่มีใบ → ไม่ตรง
    add('D-LOT', 10, direct(8, 10));                                     // ORDS 3 + IRPS 1 สุทธิ −2 → ตรง
    add('D-EARLY', 4, direct(3, 4, { firstScanAt: '2026-09-25 10:00:00', timestamp: '2026-09-25 10:00:00' }));   // นับ 25/9 · ใบ 24/9 (ก่อนวันที่นับ แต่อยู่ในรอบ)
    add('D-EDIT', 10, direct(6, 10, { adjQty: 3, adjBase: -4, adjBy: 'Pharm', adjAt: '2026-09-20T00:00:00.000Z' }));   // แก้ในใบเป็น 3 · ERP 3
    add('D-XSS', 10, direct(9, 10));
    add('R-OLD', 3, recheck(3, 5));                                      // รีเช็ค (ระบบตอนนั้น 5) · R01 ล่าสุด 3 = stale ในใบ 📦 · ERP ORDS 2
    add('R-FRESH', 6, recheck(4, 6));                                    // สด · ต้อง ORDS 2 · ไม่มีใบ
    add('R-FROZEN0', 5, recheck(5, 5));                                  // ผลต่างตอนรีเช็ค 0 · มีใบ ORDS 1 → ไม่ตรง (ข้อยกเว้นห้ามใช้)
    add('NS-LIVE', 5, noStock);                                          // 🚫 R01 ล่าสุด 5 · ไม่มีใบ
    add('NS-CAUGHT', 0, noStock);                                        // 🚫 R01 ล่าสุด 0 แล้ว · ใบ ORDS 4 → ตรง (R01 ตามทัน)
    add('PASS', 4, { status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 4 });
    add('AUD', 4, { status: 'audit', auditStatus: 'pending', initialStatus: 'audit', countedQty: 3, effectiveQty: 3, systemQty: 4 });
    add('NOSKU', null, direct(1, 2));                                    // ไม่มีใน skuMap (R05 ยังไม่โหลด)
    for (let i = 1; i <= pages; i++) add('PG-' + String(i).padStart(2, '0'), 2, direct(1, 2));   // ไม่ตรงทั้งหมด (ไม่มีใบ)
    window.__erp = (sheets, extra = {}) => {
      let m = null;
      for (const rows of sheets) { const p = _parseAdjErpRows(rows, branch, EPOCH); if (p.error) throw new Error(p.error); m = _mergeAdjErp(m, p, { at: '2026-10-10T03:00:00.000Z', by: 'Pharm' }); }
      _adjErp = { ...m, branch, epoch: EPOCH, updatedBy: 'Pharm', updatedAt: '2026-10-10T03:00:00.000Z', localOnly: false, ...extra };
    };
    if (files.length) __erp(files);
  }, { role, branch, EPOCH, SCAN, files, pages, extras, UNITS });
}
const svRows = (page) => page.evaluate(() => _stockValidateRows());
// แถวบนจอ: sku → ข้อความ/สีของทุกช่อง
const domRows = (page) => page.evaluate(() => [...document.querySelectorAll('#svBody tr[data-sku]')].map((tr) => {
  const c = [...tr.children];
  const main = (td) => { const s = td.querySelector('span'); return s ? s.textContent : td.textContent.trim(); };
  const color = (td) => { const s = td.querySelector('span'); return s ? s.style.color : ''; };
  const sub = (td) => [...td.querySelectorAll('.sv-sub')].map((x) => x.textContent).join(' | ');
  // ตำแหน่งช่อง (11 คอลัมน์): 0 ลำดับ · 1 รหัส · 2 ชื่อ · 3 หน่วย · 4 ระบบ · 5 นับ · 6 ควรปรับ · 7 ORDS · 8 IRPS · 9 ผล Diff · 10 ผลตรวจ
  return { sku: tr.dataset.sku, no: c[0].textContent, name: c[2].textContent, unit: c[3].textContent.trim(), unitColor: c[3].style.color,
    sys: main(c[4]), sysSub: sub(c[4]), sysTitle: c[4].title, cnt: main(c[5]), cntSub: sub(c[5]),
    diff: main(c[6]), diffColor: color(c[6]), diffSub: sub(c[6]), ords: main(c[7]), ordsColor: color(c[7]), ordsSub: sub(c[7]), ordsTitle: c[7].title,
    irps: main(c[8]), irpsColor: color(c[8]), irpsTitle: c[8].title, net: c[9].textContent.trim(), netColor: c[9].style.color,
    res: main(c[10]), resColor: color(c[10]), resSub: sub(c[10]) };
}));

test('ค่าเริ่มต้นที่ส่งมอบ: STOCK_VALIDATE เปิด · หน้าละ 20 · การ์ดอยู่ใต้ 📦 ซ่อนจนล็อกอิน · มีป็อปอัพใน DOM', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => [typeof STOCK_VALIDATE, STOCK_VALIDATE, STOCK_VALIDATE_PAGE_SIZE, STOCK_VALIDATE_ERP_EXTRAS,
    document.getElementById('adjustDocPanel').nextElementSibling?.id, document.getElementById('stockValidatePanel').style.display,
    !!document.getElementById('stockValidateOverlay'), !!document.getElementById('svBody'), !!document.getElementById('svPager')]))
    .toEqual(['boolean', true, 20, true, 'stockValidatePanel', 'none', true, true, true]);
  await closeApp(app);
});

test('★ เลือกเฉพาะ stock_adjustment · รอรีเช็ค/Pass ไม่ขึ้น · ไม่มีข้อมูลสินค้า (R05) นับโชว์ท้ายตาราง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  const r = await svRows(app.page);
  expect(r.rows.map((x) => x.sku).sort()).toEqual([...MISMATCH, ...MATCH].sort());
  expect(r.rows.some((x) => ['PASS', 'AUD', 'NOSKU'].includes(x.sku))).toBe(false);
  expect(r.skipped).toEqual({ noSku: 1, noBasis: 0 });
  await app.page.evaluate(() => openStockValidatePopup());
  expect(await app.page.textContent('#svRowCount')).toBe('14 รายการ · ไม่ตรง 6 · ตรง 8 · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1');
  await closeApp(app);
});

test('★ ตัวเลขตอนตัดสิน: ค่าแช่ไม่ขยับตาม R01 ล่าสุด · ยอดนับชดเชย R16 · รีเช็คเดิม/stale ใช้ยอดตอนรีเช็ค · 🚫 ใช้ R01 ล่าสุด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  const pick = async () => Object.fromEntries((await svRows(app.page)).rows.map((x) => [x.sku, [x.sys, x.cnt, x.diff, x.src]]));
  expect(await pick()).toMatchObject({
    'D-ORDS': [10, 8, -2, 'confirm'], 'D-IRPS': [10, 12, 2, 'confirm'], 'D-COMP': [10, 9, -1, 'confirm'], 'D-EDIT': [10, 6, -4, 'confirm'],
    'R-OLD': [5, 3, -2, 'recheck'], 'R-FRESH': [6, 4, -2, 'recheck'], 'R-FROZEN0': [5, 5, 0, 'recheck'],
    'NS-LIVE': [5, 0, -5, 'live'], 'NS-CAUGHT': [0, 0, 0, 'live'],
  });
  // R01 ล่าสุดเปลี่ยน (บอทอัปทุกเช้า): แถวค่าแช่เท่าเดิม · แถว R01 ล่าสุดขยับตาม
  await app.page.evaluate(() => { for (const s of ['D-ORDS', 'D-COMP', 'R-OLD', 'R-FRESH']) state.skuMap.get(s).systemQty = 1; state.skuMap.get('NS-LIVE').systemQty = 4; });
  expect(await pick()).toMatchObject({ 'D-ORDS': [10, 8, -2, 'confirm'], 'D-COMP': [10, 9, -1, 'confirm'], 'R-OLD': [5, 3, -2, 'recheck'],
    'R-FRESH': [6, 4, -2, 'recheck'], 'NS-LIVE': [4, 0, -4, 'live'] });
  // บนจอ: ป้ายที่มา · ยอดนับดิบ + R16
  await app.page.evaluate(() => openStockValidatePopup());
  const d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  expect([d['D-ORDS'].sys, d['D-ORDS'].sysSub, d['R-OLD'].sysSub, d['NS-LIVE'].sysSub]).toEqual(['10', '', '', '']);   // 16 ต.ค. 2026: ไม่มีข้อความที่มาใต้ตัวเลขแล้ว (ที่มายังอยู่ใน tooltip + Excel)
  expect([d['D-ORDS'].sysTitle, d['R-OLD'].sysTitle, d['NS-LIVE'].sysTitle]).toEqual([
    expect.stringContaining('ตอน Confirm'), expect.stringContaining('ตอนรีเช็ค'), expect.stringContaining('R01 ล่าสุด')]);
  expect([d['D-COMP'].cnt, d['D-COMP'].cntSub, d['D-ORDS'].cntSub]).toEqual(['9', 'นับ 7 · R16 +2', '']);
  await closeApp(app);
});

test('★ Col 3 = ตัวเลขเดียวกับใบ 📦 ทุกแถวที่อยู่ในใบ (ทิศ + จำนวน) · การ์ดสถิติยังคำนวณได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  const out = await app.page.evaluate(() => {
    const sv = new Map(_stockValidateRows().rows.map((x) => [x.sku, x.diff]));
    // ใบ 📦 มีรอรีเช็ค (audit) ด้วย — Stock Validate เฉพาะ stock_adjustment (ผู้ใช้เลือก) จึงเทียบเฉพาะแถวที่ไม่ใช่ pending
    const doc = [..._buildAdjustDocRows('ords').filter((r) => !r.pending).map((r) => [r.sku, -r.baseQty]), ..._buildAdjustDocRows('irps').filter((r) => !r.pending).map((r) => [r.sku, r.baseQty])];
    const s = _adjErpCardStats();
    return { pairs: doc.map(([sku, d]) => [sku, d, sv.get(sku)]), card: [s.done, s.total] };
  });
  expect(out.pairs.length).toBe(11);
  for (const [sku, d, v] of out.pairs) expect([sku, v]).toEqual([sku, d]);
  expect(out.card.every(Number.isFinite)).toBe(true);
  await closeApp(app);
});

test('★ ORDS/IRPS ทั้งรายงาน: รวมใบก่อนวันที่นับ (คอลัมน์ Report ใน 📦 ไม่นับ) · หลายใบรวม · ORDS ลบ IRPS บวก · ผล Diff = ผลรวม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  const r = Object.fromEntries((await svRows(app.page)).rows.map((x) => [x.sku, [x.ords, x.irps, x.net, x.docs.length]]));
  expect(r).toMatchObject({ 'D-EARLY': [1, 0, -1, 1], 'D-PART': [3, 0, -3, 2], 'D-LOT': [3, 1, -2, 2], 'D-IRPS': [0, 2, 2, 1], 'D-NONE': [0, 0, 0, 0] });
  // คอลัมน์ Report ใน 📦 ใช้ขอบล่างรายแถว → ใบ 24/9 ไม่ใช่ของการนับ 25/9
  expect(await app.page.evaluate(() => { const r = _buildAdjustDocRows('ords').find((x) => x.sku === 'D-EARLY'); return _adjErpEval([r], 'ords').get('D-EARLY').state; })).toBe('none');
  await app.page.evaluate(() => openStockValidatePopup());
  const d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  expect([d['D-PART'].ords, d['D-PART'].ordsColor, d['D-PART'].ordsSub, d['D-PART'].irps, d['D-PART'].irpsColor, d['D-PART'].net]).toEqual(['-3', 'var(--red)', '2 เอกสาร', '0', 'var(--text3)', '-3']);
  expect(d['D-PART'].ordsTitle).toBe('ORDSBY001 · 24/09/2026 14:43 · ORDS 2\nORDSBY002 · 24/09/2026 14:43 · ORDS 1');
  expect([d['D-IRPS'].irps, d['D-IRPS'].irpsColor, d['D-IRPS'].ords, d['D-IRPS'].net, d['D-IRPS'].netColor]).toEqual(['+2', 'var(--green)', '0', '+2', 'var(--green)']);
  expect(d['D-NONE'].ordsTitle).toBe('ไม่มีใบ ORDS ของสินค้านี้ในรายงาน');
  await closeApp(app);
});

test('★ ผลตรวจ + สี/เครื่องหมาย · ข้อยกเว้น R01 ตามทันเฉพาะแถว R01 ล่าสุด · ค่าที่แก้ในใบ 📦', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await app.page.evaluate(() => openStockValidatePopup());
  const d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  for (const s of MATCH) expect([s, d[s].res, d[s].resColor]).toEqual([s, 'ตรง', 'var(--green)']);
  for (const s of MISMATCH) expect([s, d[s].res, d[s].resColor]).toEqual([s, 'ไม่ตรง', 'var(--red)']);
  // เครื่องหมาย + สีของ Col 3: ลบแดง · บวกเขียว · 0 เทา
  expect([d['D-ORDS'].diff, d['D-ORDS'].diffColor, d['D-IRPS'].diff, d['D-IRPS'].diffColor, d['NS-CAUGHT'].diff, d['NS-CAUGHT'].diffColor])
    .toEqual(['-2', 'var(--red)', '+2', 'var(--green)', '0', 'var(--text3)']);
  expect([d['D-PART'].resSub, d['D-NONE'].resSub, d['NS-LIVE'].resSub, d['R-FROZEN0'].resSub]).toEqual(['ต่าง -2', 'ต่าง +2', 'ต่าง -5', 'ต่าง +1']);
  expect([d['NS-CAUGHT'].res, d['NS-CAUGHT'].resSub, d['NS-CAUGHT'].net]).toEqual(['ตรง', 'R01 ล่าสุดรวมใบแล้ว', '-4']);   // R01 ล่าสุดเหลือ 0 = ปรับแล้ว
  expect([d['R-FROZEN0'].res, d['R-FROZEN0'].diff]).toEqual(['ไม่ตรง', '0']);   // ค่าแช่ผลต่าง 0 แต่มีใบ = ไม่ตรง (ข้อยกเว้นห้ามใช้)
  expect([d['D-EDIT'].diff, d['D-EDIT'].diffSub, d['D-EDIT'].res, d['D-EDIT'].resSub]).toEqual(['-4', 'ใบ 📦 แก้เป็น 3', 'ไม่ตรง', 'ต่าง -1 | ตรงกับจำนวนที่แก้ในใบ 📦']);   // คนละบรรทัด
  await closeApp(app);
});

test('ไม่มีรายงาน = "—" + แถบบอกให้แนบ · ขาด IRPS = คอลัมน์ IRPS "—" + แจ้งบนแถบ · เห็นเฉพาะเครื่องนี้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { files: [] });
  await app.page.evaluate(() => { _applyStatAuditCardMode(); openStockValidatePopup(); });
  let d = await domRows(app.page);
  expect(d.every((x) => x.ords === '—' && x.irps === '—' && x.net === '—' && x.res === '—')).toBe(true);
  expect(await app.page.evaluate(() => [document.getElementById('svInfo').textContent, document.getElementById('svBar').style.display,
    document.getElementById('stockValidateCount').textContent, document.getElementById('svRowCount').textContent]))
    .toEqual(['ยังไม่แนบ R02.102 — แนบที่ 📦 ปรับปรุงสินค้า → 🧾 ตรวจสอบ รายงาน R02.102', 'none', '—', '14 รายการ · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1']);
  // มีแต่ ORDS (เช่นแนบ R16.104 ไฟล์เดียว)
  await app.page.evaluate(([o]) => { __erp([o]); _applyStatAuditCardMode(); }, [FILE_O]);
  d = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  expect([d['D-IRPS'].irps, d['D-IRPS'].irpsTitle, d['D-IRPS'].net, d['D-IRPS'].res, d['D-ORDS'].res]).toEqual(['—', 'IRPS: ยังไม่มีข้อมูลในรายงานที่แนบ', '0', 'ไม่ตรง', 'ตรง']);
  // แถบช่วงที่รายงานครอบ: "ORDS <ช่วง> · IRPS <ช่วง>" (ไม่มีชื่อรายงาน/เวลาอัปเดต/คำว่า "ถึง") — วันเดียว = วันนั้นวันเดียว
  expect(await app.page.textContent('#svInfo')).toBe('ORDS 24/09/2026 14:43 · IRPS: ยังไม่มีข้อมูล');
  // บรรทัดเดือนอยู่เหนือแถบช่วง (ตามเดือนในเอกสาร) · ข้อความคำอธิบายคอลัมน์เดิมถูกถอดแล้ว
  expect(await app.page.evaluate(() => {
    const m = document.getElementById('svMonth'), i = document.getElementById('svInfo');
    return [m.textContent, m.style.display, !!(m.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING),
      document.getElementById('stockValidateCard').textContent.includes('ไม่ขยับตาม R01 รายวัน · Stock ที่ควรปรับ')];
  })).toEqual(['เอกสารปรับปรุงเดือน กันยายน 2026 (ตามเดือนในเอกสาร)', '', true, false]);
  expect(await app.page.evaluate(() => {
    const mk = (f, t) => ({ cover: { ORDS: { fromDay: f, toAt: t }, IRPS: null } });
    return [
      _svCoverMonthText(mk('2026-09-01', '2026-09-30 20:56')),
      _svCoverMonthText(mk('2026-08-05', '2026-09-30 16:57')),
      _svCoverMonthText(mk('2025-12-20', '2026-01-03 09:00')),
      _svCoverMonthText({ cover: { ORDS: { toAt: '2026-10-02 09:00' }, IRPS: { fromDay: '2026-10-01', toAt: '2026-10-15 10:00' } } }),
      _svCoverMonthText({ cover: { ORDS: null, IRPS: null } }), _svCoverMonthText(null),
    ];
  })).toEqual(['กันยายน 2026', 'สิงหาคม – กันยายน 2026', 'ธันวาคม 2025 – มกราคม 2026', 'ตุลาคม 2026', '', '']);
  expect(await app.page.evaluate(() => [

    _svCoverRange({ fromDay: '2026-09-01', toAt: '2026-09-30 20:56' }),     // เดือนเดียวกัน → 1-30/09/2026 20:56
    _svCoverRange({ fromDay: '2026-09-24', toAt: '2026-09-24 14:43' }),     // วันเดียว
    _svCoverRange({ fromDay: '2026-08-05', toAt: '2026-09-30 16:57' }),     // ข้ามเดือน
    _svCoverRange({ fromDay: '2025-12-20', toAt: '2026-01-03 09:00' }),     // ข้ามปี
    _svCoverRange({ toAt: '2026-09-30 16:57' }),                            // ไม่มีวันเริ่ม = เหลือแค่ปลายช่วง
  ])).toEqual(['1-30/09/2026 20:56', '24/09/2026 14:43', '05/08-30/09/2026 16:57', '20/12/2025-03/01/2026 09:00', '30/09/2026 16:57']);
  await app.page.evaluate(([o, i]) => { __erp([o, i], { localOnly: true }); _applyStatAuditCardMode(); }, [FILE_O, FILE_I]);
  expect(await app.page.textContent('#svInfo')).toContain('⚠️ เห็นเฉพาะเครื่องนี้ (บันทึกขึ้น Cloud ไม่สำเร็จ)');
  await closeApp(app);
});

test('เรียงไม่ตรงก่อน · ชิปตัวกรอง · แบ่งหน้า 20 (ลำดับต่อเนื่อง) · Export Excel ครบทุกแถวของตัวกรอง ไม่ใช่เฉพาะหน้า', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { pages: 25 });   // + PG-01..25 ไม่ตรงทั้งหมด → 39 แถว
  await app.page.evaluate(() => openStockValidatePopup());
  let d = await domRows(app.page);
  expect(d.length).toBe(20);
  expect(d.slice(0, 6).map((x) => x.sku)).toEqual(['D-EDIT', 'D-NONE', 'D-PART', 'NS-LIVE', 'PG-01', 'PG-02']);
  expect(await app.page.evaluate(() => [document.querySelector('#svPager [data-pg="info"]').textContent, document.getElementById('svPager').style.display]))
    .toEqual(['หน้า 1 / 2 (1–20)', 'flex']);
  await app.page.click('#svPager [data-pg="next"]');
  d = await domRows(app.page);
  expect([d.length, d[0].no, d[d.length - 1].sku]).toEqual([19, '21', 'R-OLD']);
  expect(d.filter((x) => x.res === 'ตรง').map((x) => x.sku)).toEqual(MATCH);
  // ชิป ไม่ตรง → กลับหน้า 1 · ยอดรวมของตัวกรอง
  const chips = await app.page.evaluate(() => [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent));
  expect(chips).toEqual(['ทั้งหมด 39', '❌ ไม่ตรง 31', '✅ ตรง 8']);
  await app.page.click('#svBar [data-sv-filter="mismatch"]');
  expect(await app.page.evaluate(() => [_svPage, document.getElementById('svRowCount').textContent, document.querySelector('#svBar .sv-chip.active').dataset.svFilter]))
    .toEqual([1, '31 รายการ (จากทั้งหมด 39) · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1', 'mismatch']);
  await app.page.click('#svPager [data-pg="last"]');
  const xl = await app.page.evaluate(() => {
    let got = null; const orig = XLSX.writeFile;
    XLSX.writeFile = (wb, name) => { got = { name, sheet: wb.SheetNames[0], aoa: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }) }; };
    try { exportStockValidateExcel(); } finally { XLSX.writeFile = orig; }
    return got;
  });
  expect(xl.name).toMatch(/^stock_validate_SRC_\d{2}-\d{2}-\d{4}\.xlsx$/);
  expect(xl.sheet).toBe('Stock Validate');
  expect(xl.aoa[0]).toEqual(['รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'Stock ในระบบ (R01.102)', 'ยอดระบบ ณ', 'Stock นับจริง', 'Stock ที่ควรปรับ', 'ORDS', 'IRPS', 'ผล Diff (ORDS + IRPS)', 'ผลตรวจ', 'เลขที่เอกสาร', 'หมายเหตุ']);
  expect(xl.aoa.length - 1).toBe(31);   // ทุกแถวของตัวกรอง (หน้าที่เห็นมี 11)
  expect(xl.aoa.find((r) => r[0] === 'D-PART')).toEqual(['D-PART', 'สินค้า D-PART', 'กล่อง', 10, 'ตอน Confirm', 5, -5, -3, 0, -3, 'ไม่ตรง',
    'ORDSBY001 24/09/2026 14:43 ORDS 2, ORDSBY002 24/09/2026 14:43 ORDS 1', 'ต่าง -2']);
  expect(xl.aoa.find((r) => r[0] === 'D-EDIT')[12]).toBe('ใบ 📦 แก้เป็น 3 · ต่าง -1 · ตรงกับจำนวนที่แก้ในใบ 📦');
  expect(xl.aoa.find((r) => r[0] === 'NS-LIVE')[12]).toBe('ไม่ได้แช่ยอดระบบตอนตัดสิน — ใช้ R01 ล่าสุด · ต่าง -5');
  // หน่วยใน Excel: ตรงกับจอ (หน่วยตามแอป) · SKU ที่ไม่มีหน่วยเว้นว่าง ไม่ใช่ "—" (ช่องที่ไม่มีข้อมูลของไฟล์นี้เว้นว่างทั้งหมด)
  expect(['D-EDIT', 'D-NONE'].map((s) => xl.aoa.find((r) => r[0] === s)[2])).toEqual(['เม็ด', '']);
  // ปิดแล้วเปิดใหม่ = ตัวกรอง "ทั้งหมด" หน้า 1 (ไม่จำของเดิม)
  await app.page.evaluate(() => { document.getElementById('stockValidateOverlay').style.display = 'none'; openStockValidatePopup(); });
  expect(await app.page.evaluate(() => [_svFilter, _svPage, document.querySelector('#svBar .sv-chip.active').dataset.svFilter, document.querySelectorAll('#svBody tr[data-sku]').length]))
    .toEqual(['all', 1, 'all', 20]);
  await closeApp(app);
});

test('สิทธิ์: เภสัชสาขายาเห็น · ผู้ช่วย / พนักงานคลัง / PDA / สวิตช์ปิด / WH ปิด ADJ_ERP_WH ไม่เห็น · logout ระหว่างเปิด = ปิดป็อปอัพ', async ({ browser }) => {
  const app = await bootBare(browser);
  const vis = () => app.page.evaluate(() => { _applyStatAuditCardMode(); return [document.getElementById('stockValidatePanel').style.display, _stockValidateEnabled()]; });
  await seed(app.page);
  expect(await vis()).toEqual(['', true]);
  expect(await app.page.evaluate(() => [document.getElementById('stockValidateCount').textContent, document.getElementById('stockValidateCount').style.background]))
    .toEqual(['6', 'rgba(217, 48, 37, 0.9)']);
  for (const opt of [{ role: 'assistant' }, { branch: 'WH', role: 'warehouse', files: [] }]) {   // ผู้ช่วยสาขายา · พนักงานคลัง — ไม่เห็น (ไฟล์ของสาขายาแนบที่ WH ไม่ได้ — ไม่แนบ)
    await seed(app.page, opt);
    expect([opt, await vis()]).toEqual([opt, ['none', false]]);
  }
  // หัวหน้าคลัง WH — 11 ธ.ค. 2026 เปิดแล้ว (ADJ_ERP_WH) · ปิดสวิตช์ = เท่าก่อนเปิด (ทางถอย)
  await seed(app.page, { branch: 'WH', role: 'supervisor', files: [] });
  expect(await vis()).toEqual(['', true]);
  await app.page.evaluate(() => { ADJ_ERP_WH = false; });
  expect(await vis()).toEqual(['none', false]);
  await seed(app.page);
  await app.page.evaluate(() => { STOCK_VALIDATE = false; openStockValidatePopup(); });
  expect(await vis()).toEqual(['none', false]);
  expect(await app.page.evaluate(() => document.getElementById('stockValidateOverlay').style.display)).toBe('none');
  // logout ระหว่างเปิด
  await seed(app.page);
  await app.page.evaluate(() => openStockValidatePopup());
  expect(await app.page.evaluate(() => document.getElementById('stockValidateOverlay').style.display)).toBe('flex');
  await app.page.evaluate(() => { currentRole = ''; currentUser = ''; updateAdjustDocPanel(); });
  expect(await app.page.evaluate(() => [document.getElementById('stockValidateOverlay').style.display, document.getElementById('stockValidatePanel').style.display])).toEqual(['none', 'none']);
  // PDA (UA) — แผงซ้ายซ่อนบน PDA อยู่แล้ว ไม่ต้องคำนวณ
  await app.page.evaluate(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 StockCountPDA', configurable: true }));
  await seed(app.page);
  expect(await vis()).toEqual(['none', false]);
  await closeApp(app);
});

test('รีเฟรชเองผ่าน hub (_applyStatAuditCardMode) คงหน้าเดิม · ใบที่มาทีหลังเปลี่ยนผลตรวจ + badge · กัน XSS', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { pages: 25 });
  await app.page.evaluate(() => { _applyStatAuditCardMode(); openStockValidatePopup(); setStockValidatePage(2); });
  expect(await app.page.textContent('#stockValidateCount')).toBe('31');
  await app.page.evaluate(([o, i, i2]) => { __erp([o, i, i2]); _applyStatAuditCardMode(); }, [FILE_O, FILE_I, FILE_I2]);
  expect(await app.page.evaluate(() => [_svPage, document.getElementById('stockValidateCount').textContent])).toEqual([2, '30']);
  const r = (await svRows(app.page)).rows.find((x) => x.sku === 'D-NONE');
  expect([r.state, r.irps, r.net]).toEqual(['match', 2, 2]);
  // XSS: ชื่อสินค้า + เลขที่ใบเป็นข้อความ ไม่ถูกตีความเป็น HTML
  await app.page.evaluate(() => setStockValidateFilter('match'));
  const x = await app.page.evaluate(() => {
    const tr = [...document.querySelectorAll('#svBody tr[data-sku]')];
    const ords = tr.find((t) => t.dataset.sku === 'D-XSS').children[7];   // ช่อง ORDS (index 7 หลังเพิ่มคอลัมน์หน่วย)
    return { xss: [window.__SVXSS, window.__SVXSS2], img: document.querySelectorAll('#svBody img').length, attrs: ords.getAttributeNames(),
      name: tr.find((t) => t.dataset.sku === 'D-IRPS').children[2].textContent, title: ords.title };
  });
  expect(x).toEqual({ xss: [undefined, undefined], img: 0, attrs: ['style', 'title'], name: '<img src=x onerror="window.__SVXSS=1">ยา IRPS',
    title: 'ORDS" ONMOUSEOVER="__SVXSS2=1 · 24/09/2026 14:43 · ORDS 1' });
  await closeApp(app);
});

test('คลิกในป็อปอัพไม่ดึงโฟกัสไปช่องสแกน (_loginModalOpen รู้จัก stockValidateOverlay) · ปิดแล้วกลับช่องสแกน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await app.page.evaluate(() => {
    for (const el of document.querySelectorAll('[id$="Modal"],[id$="Overlay"]')) if (el.style.display === 'flex') el.style.display = 'none';
    document.getElementById('stockValidatePanel').style.display = '';
  });
  // ตัวเทียบ: ไม่มีป็อปอัพเปิด → คลิกพื้นที่ว่างแล้วโฟกัสไปช่องสแกน (ตัวดักคลิกเดิมทำงานจริง)
  await app.page.click('#stockValidatePanel h3');
  expect(await app.page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('scanInput');
  await app.page.evaluate(() => { document.activeElement.blur(); openStockValidatePopup(); });
  await app.page.click('#svBody tr[data-sku] td:nth-child(3)');
  expect(await app.page.evaluate(() => document.activeElement && document.activeElement.id)).not.toBe('scanInput');
  await app.page.evaluate(() => closeStockValidatePopup());
  await app.page.waitForFunction(() => document.getElementById('stockValidateOverlay').style.display === 'none' && document.activeElement?.id === 'scanInput', null, { polling: 100 });
  await closeApp(app);
});

test('การ์ดขนาดเท่ากันทุกหน้า — เปลี่ยนหน้า/ตัวกรอง/จำนวนแถวไม่ทำให้การ์ดยืดหด · ฟุตเตอร์อยู่ที่เดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { pages: 25 });   // 39 แถว = หน้า 1 มี 20 แถว · หน้า 2 มี 19 แถว
  await app.page.evaluate(() => openStockValidatePopup());
  // รออนิเมชันเปิดการ์ด (branchSlideUp: เลื่อน+ย่อ ช่วง 0.35 วิแรก) จบก่อนวัด — ระหว่างนั้น transform ทำให้ทั้งขนาดและ offsetTop เพี้ยน
  const box = async () => {
    // เฉพาะอนิเมชันของการ์ดเอง — ทั้งหน้ามีอนิเมชันวนไม่จบ (document.getAnimations() ไม่เคยว่าง)
    await app.page.waitForFunction(() => document.getElementById('stockValidateCard').getAnimations().length === 0, null, { polling: 50 });
    return app.page.evaluate(() => {
      const c = document.getElementById('stockValidateCard'), cr = c.getBoundingClientRect(), fr = c.querySelector('.stock-popup-footer').getBoundingClientRect();
      return { w: Math.round(cr.width), h: Math.round(cr.height), footerTop: Math.round(fr.top - cr.top), vh: window.innerHeight };
    });
  };
  const p1 = await box();
  expect(p1.h, JSON.stringify(p1)).toBe(p1.vh - 80);
  await app.page.click('#svPager [data-pg="next"]');                         // หน้า 2 (19 แถว)
  expect(await box()).toEqual(p1);                                           // ขนาด + ตำแหน่งฟุตเตอร์เท่าหน้า 1 ทุกค่า
  // ตัวกรองเหลือ 8 แถว (ไม่มี pager → ฟุตเตอร์เหลือบรรทัดเดียว จึงเทียบเฉพาะขนาดการ์ด)
  const size = ({ w, h }) => ({ w, h });
  await app.page.click('#svBar [data-sv-filter="match"]');
  expect(await app.page.evaluate(() => document.querySelectorAll('#svBody tr[data-sku]').length)).toBe(8);
  expect(size(await box())).toEqual(size(p1));
  await app.page.evaluate(() => { _svFilter = 'all'; _svPage = 1; renderStockValidateTable(); });
  await app.page.evaluate(() => { _adjErp = null; _applyStatAuditCardMode(); });   // ไม่มีรายงาน = ไม่มีแถบตัวกรอง/ชิป
  expect(size(await box())).toEqual(size(p1));
  await closeApp(app);
});

test('ตารางไม่ล้นที่หน้าต่าง 960px (แบ่งครึ่งจอคู่ ProMaxx) — หมายเหตุยาวขึ้นบรรทัดใหม่', async ({ browser }) => {
  const app = await bootBare(browser);
  await app.page.setViewportSize({ width: 960, height: 900 });
  // ข้อมูลยาวเท่าของจริง: เลขที่ใบ 18 ตัว (ORDSBY006260900001) · ชื่อสินค้าไทยยาว
  const real = (sheetRows) => sheetRows.map((r, i) => { if (!i) return r; const c = r.slice(); c[2] = c[2] === 'ORDSBY002' ? 'ORDSBY006260900002' : c[2].startsWith('IRPS') ? 'IRPSBY006260900001' : 'ORDSBY006260900001'; return c; });
  await seed(app.page, { files: [] });
  await app.page.evaluate(([o, i]) => {
    for (const si of state.skuMap.values()) si.productName = 'ยาทดสอบชื่อยาวเท่าของจริง พาราเซตามอล 500 มก. ชนิดเม็ด 10 แผง x 10 เม็ด';
    for (const u of state.skuDirectMap.values()) u.unitName = 'แคปซูลนิ่ม';   // คอลัมน์หน่วย (16 ต.ค. 2026) ต้องไม่ดันตารางจนล้น
    state.skuDirectMap.get('D-PART').unitName = 'กล่อง (10 แผง x 10 เม็ด)';   // หน่วยหลายคำต้องขึ้นบรรทัดใหม่ได้ (ห้าม white-space:nowrap — ไม่งั้นช่องหน่วยกว้าง ~160px แล้วตารางล้น)
    __erp([o, i]); openStockValidatePopup();
  }, [real(FILE_O), real(FILE_I)]);
  expect(await app.page.evaluate(() => document.querySelector('#svBody tr[data-sku="D-PART"]').children[7].title)).toContain('ORDSBY006260900002');   // ช่อง ORDS
  const m = await app.page.evaluate(() => { const b = document.querySelector('#stockValidateCard .stock-popup-body'); return { body: b.clientWidth, table: b.querySelector('table').scrollWidth }; });
  expect(m.table, JSON.stringify(m)).toBeLessThanOrEqual(m.body);
  await closeApp(app);
});

// ── คอลัมน์ "หน่วย" (16 ต.ค. 2026 · ผู้ใช้สั่ง "แสดงหน่วยตามแอป") ──
// หน่วยตามแอป = หน่วยเล็กสุดของ SKU (R05.106 บาร์โค้ดตัวคูณ 1 → state.skuDirectMap) — ชุดเดียวกับ 📦 / 📊 ประวัติการนับ / รายงานผลการนับ
test('★ คอลัมน์หน่วย: ถัดจากชื่อสินค้า · หน่วยเล็กสุดตามแอป · ไม่มี = "—" · กัน XSS · colspan เท่าจำนวนคอลัมน์', async ({ browser }) => {
  const app = await bootBare(browser);
  // HTML ตั้งต้น (ก่อนวาดครั้งแรก): colspan ต้องเท่าจำนวนคอลัมน์ ไม่งั้นแถว "ยังไม่มีข้อมูล" ไม่เต็มความกว้าง
  const initialColspan = await app.page.evaluate(() => document.querySelector('#svBody td').colSpan);
  await seed(app.page);
  await app.page.evaluate(() => openStockValidatePopup());
  const head = await app.page.evaluate(() => [...document.querySelectorAll('#svThead th')].map((t) => t.textContent));
  expect(head.length).toBe(11);
  expect(head.slice(0, 5)).toEqual(['ลำดับ', 'รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'Stock ในระบบ(R01.102)']);
  expect(initialColspan).toBe(head.length);
  const all = await domRows(app.page);
  const d = Object.fromEntries(all.map((x) => [x.sku, x]));
  // หน่วยตามที่แอปเก็บไว้ (skuDirectMap) · SKU ที่ไม่มีบาร์โค้ดตัวคูณ 1 = "—" สีจาง
  expect([d['D-ORDS'].unit, d['D-PART'].unit, d['D-IRPS'].unit]).toEqual(['เม็ด', 'กล่อง', 'แผง']);
  expect([d['D-ORDS'].unitColor, d['D-NONE'].unit, d['D-NONE'].unitColor]).toEqual(['var(--text2)', '—', 'var(--text3)']);
  expect(all.every((x) => x.unit && x.unit !== 'undefined' && x.unit !== 'null')).toBe(true);   // ไม่มีแถวไหนหลุดเป็น undefined/null/ว่าง
  // XSS: หน่วยมาจากไฟล์ CSV ต้องเป็นข้อความ ไม่ถูกตีความเป็น HTML (เหมือนชื่อสินค้า)
  expect(d['D-XSS'].unit).toBe(XSS_UNIT);
  expect(await app.page.evaluate(() => [document.querySelectorAll('#svBody b').length, window.__SVXSS3])).toEqual([0, undefined]);
  // ตามแอป: SKU เดียวกันต้องได้หน่วยเดียวกับ 📦 (ใบ ORDS/IRPS) และ 📊 ประวัติการนับ แท็บ Stock Adj — แหล่งเดียว (skuDirectMap)
  // (📦/📊 วาดหน่วยแบบไม่ escape — เทียบด้วยหน่วยธรรมดา จึงแทนหน่วย XSS ก่อน)
  const par = await app.page.evaluate(() => {
    state.skuDirectMap.get('D-XSS').unitName = 'เม็ด';
    const sv = new Map(_stockValidateRows().rows.map((x) => [x.sku, x.unit]));
    const doc = [..._buildAdjustDocRows('ords'), ..._buildAdjustDocRows('irps')].filter((r) => sv.has(r.sku)).map((r) => [r.sku, r.unit, sv.get(r.sku)]);   // รอรีเช็ค (AUD) อยู่ใน 📦 แต่ไม่ใช่ Stock Adj ของตารางนี้
    _hsFilter = 'stockadj'; renderHistoryStatsTable();
    const hs = [...document.querySelectorAll('#historyStatsBody tr')].map((tr) => [tr.children[1].textContent.trim(), tr.children[4].textContent.trim()]);
    return { doc, hs, sv: Object.fromEntries(sv) };
  });
  expect(par.doc.length).toBeGreaterThan(5);
  for (const [sku, unit, svUnit] of par.doc) expect([sku, svUnit]).toEqual([sku, unit]);          // 📦: ไม่มีหน่วย = '' (เท่ากับค่าใน Stock Validate)
  expect(par.hs.length).toBe(14);
  for (const [sku, unit] of par.hs) expect([sku, unit]).toEqual([sku, par.sv[sku] || '—']);        // 📊: ไม่มีหน่วย = '—'
  // ไม่ขึ้นกับ R05.105 (_priceMap — โหลดเมื่อเปิด 📦 เท่านั้น) และไม่ใช่หน่วยของบาร์โค้ดที่สแกน (กล่อง/ลัง) — ตัวเลขในตารางเป็นหน่วยเล็กสุดเสมอ
  await app.page.evaluate(() => {
    _priceMap = new Map([['D-PART', { unit: 'BOX', price: 99 }], ['D-NONE', { unit: 'BOX2', price: 99 }]]);
    state.skuMap.get('D-PART').barcodes = [{ barcode: 'BOX-BC', unitName: 'ลัง', unitMultiplier: 12, unitPrice: 1 }];
    state.skuMap.get('D-NONE').barcodes = [{ barcode: 'BOX-BC2', unitName: 'ลัง', unitMultiplier: 12, unitPrice: 1 }];   // มีแต่บาร์โค้ดตัวคูณ 12 — ไม่มีตัวคูณ 1
    renderStockValidateTable();
  });
  const after = Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x.unit]));
  expect(after['D-PART']).toBe('กล่อง');   // ไม่ใช่ BOX (R05.105) และไม่ใช่ ลัง (บาร์โค้ดที่มี)
  expect(after['D-NONE']).toBe('—');       // ไม่มีบาร์โค้ดตัวคูณ 1 = ไม่มีหน่วย — ไม่ fallback ไปบาร์โค้ดอื่น/R05.105 (เหมือน 📊)
  // แถวว่าง: colspan เท่าจำนวนคอลัมน์
  await app.page.evaluate(() => { state.scanData.clear(); renderStockValidateTable(); });
  expect(await app.page.evaluate(() => [document.querySelector('#svBody td').colSpan, document.querySelector('#svBody td').textContent]))
    .toEqual([11, 'ไม่มีสินค้าที่ Stock Adjustment']);
  await closeApp(app);
});

// ── แถว "นอกแอป" (16 ต.ค. 2026 · ผู้ใช้สั่ง): SKU ที่อยู่ในใบ ORDS/IRPS ของรายงานที่แนบ แต่แอปไม่ได้เป็น Stock Adj ──
// ⚠️ ไฟล์ที่แนบทีหลังเป็น "ความจริงเฉพาะช่วงของมัน" (_mergeAdjErp) — ใบเพิ่มของ SKU นอกแอปต้องอยู่ในไฟล์ชุดเดียวกับใบเดิม ไม่งั้นลบใบเดิมของช่วงเดียวกันทิ้ง
const FILE_OX = sheet([...FILE_O.slice(1), O('ORDSBY009', 'X-LOT', 1), O('ORDSBY009', 'X-MIX', 2)]);
const FILE_IX = sheet([...FILE_I.slice(1), I('IRPSBY009', 'X-PEND', 2), I('IRPSBY009', 'X-NONE', 1), I('IRPSBY009', 'X-LOT', 1), I('IRPSBY009', 'X-MIX', 1), I('IRPSBY009', 'NOSKU', 1)]);
async function seedExtras(page, opts = {}) {
  await seed(page, { extras: true, files: [FILE_OX, FILE_IX], ...opts });
  await page.evaluate(() => {
    const base = { auditor: '', countedQty: 0, timestamp: '2026-08-10 16:00:00', firstScanAt: '2026-08-10 16:00:00', scannedBy: 'Asst' };
    state.skuMap.set('X-PEND', { sku: 'X-PEND', productName: 'ยารอนับ', unitPrice: 20, systemQty: 7, negSys: false, barcodes: [], isDel: false });
    state.scanData.set('X-PEND', { ...base, status: 'pending', auditStatus: 'pending' });
    state.skuMap.set('X-LOT', { sku: 'X-LOT', productName: 'ยาสลับ LOT', unitPrice: 20, systemQty: 3, negSys: false, barcodes: [], isDel: false });
    state.scanData.set('X-LOT', { ...base, status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 3 });
    state.skuMap.set('X-MIX', { sku: 'X-MIX', productName: 'ยาใบสองทิศไม่เท่ากัน', unitPrice: 20, systemQty: 9, negSys: false, barcodes: [], isDel: false });
    state.scanData.set('X-MIX', { ...base, status: 'pass', auditStatus: 'approved', initialStatus: 'pass', countedQty: 9 });
    // หน่วยตามแอป (skuDirectMap): X-PEND/X-LOT มี · X-MIX ไม่มีบาร์โค้ดตัวคูณ 1 · X-NONE ไม่อยู่ในรอบนับ · PASS/AUD ได้ 'เม็ด' จาก seed
    state.skuDirectMap.set('X-PEND', { barcode: 'BC-X-PEND', unitName: 'ขวด' });
    state.skuDirectMap.set('X-LOT', { barcode: 'BC-X-LOT', unitName: 'ซอง' });
    for (const [k, v] of state.skuMap) _r01RawQty.set(k, v.systemQty);   // _rawSystemQty อ่านจาก R01 ดิบ (r01Data) — เทสไม่มี R01 จึงใส่ตรงๆ
    // X-NONE: ไม่มีทั้ง skuMap และ scanData = ไม่อยู่ในรอบนับ · NOSKU = Stock Adj ที่ไม่มีข้อมูลสินค้า (อยู่ใน skipped ไม่ซ้ำเป็นแถวนอกแอป)
  });
}
test('★ แถวนอกแอป: SKU ในใบ IRPS/ORDS แต่ไม่ใช่ Stock Adj ขึ้นตารางตามจำนวนใบจริง · ที่ควรปรับ/ยอดนับ "—" · ป้าย "มีปรับเอกสาร" + นับจริง · ไม่ซ้ำ/ไม่หลุด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seedExtras(app.page);
  const r = await svRows(app.page);
  const ex = r.rows.filter((x) => x.extra);
  expect(ex.map((x) => [x.sku, x.state, x.appSt, x.ords, x.irps, x.net, x.sys, x.cnt, x.diff]).sort((a, b) => (a[0] < b[0] ? -1 : 1))).toEqual([
    ['AUD', 'outside', 'รอรีเช็ค', 1, 0, -1, 4, null, null],
    ['PASS', 'outside', 'Pass', 1, 0, -1, 4, null, null],
    ['X-LOT', 'lot', 'Pass', 1, 1, 0, 3, null, null],            // ORDS 1 + IRPS 1 สุทธิ 0 = ปรับปรุง LOT
    ['X-MIX', 'outside', 'Pass', 2, 1, -1, 9, null, null],       // สองทิศแต่สุทธิ −1 = ยอดเปลี่ยนจริง ไม่ใช่ปรับปรุง LOT
    ['X-NONE', 'outside', 'ไม่อยู่ในรอบนับ', 0, 1, 1, null, null, null],
    ['X-PEND', 'outside', 'ยังไม่ได้นับ', 0, 2, 2, 7, null, null],
  ]);
  expect(r.extra).toBe(6);
  expect(r.counts).toEqual({ mismatch: 6, match: 8 });                    // Stock Adj เท่าเดิมทุกตัว
  expect(r.rows.filter((x) => !x.extra).map((x) => x.sku).sort()).toEqual([...MISMATCH, ...MATCH].sort());
  expect(r.rows.some((x) => x.sku === 'NOSKU')).toBe(false);              // Stock Adj ที่ไม่มีข้อมูลสินค้า = อยู่ใน skipped ไม่ใช่แถวนอกแอป
  expect(r.skipped).toEqual({ noSku: 1, noBasis: 0 });
  // เรียง: ไม่ตรง → ตรง → นอกแอป → ปรับปรุง LOT
  expect(r.rows.map((x) => x.state).filter((v, i, a) => a.indexOf(v) === i)).toEqual(['mismatch', 'match', 'outside', 'lot']);
  await app.page.evaluate(() => { _applyStatAuditCardMode(); openStockValidatePopup(); });
  expect(await app.page.textContent('#svRowCount')).toBe('20 รายการ · ไม่ตรง 6 · ตรง 8 · นอกแอป 6 · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1');
  const view = async () => Object.fromEntries((await domRows(app.page)).map((x) => [x.sku, x]));
  await app.page.evaluate(() => setStockValidateFilter('outside'));
  const d = await view();
  expect(Object.keys(d).sort()).toEqual(['AUD', 'PASS', 'X-LOT', 'X-MIX', 'X-NONE', 'X-PEND']);
  expect(d['X-PEND']).toMatchObject({ name: 'ยารอนับ', unit: 'ขวด', sys: '7', sysSub: '', cnt: '—', diff: '—', ords: '0', irps: '+2', irpsColor: 'var(--green)', net: '+2', res: 'มีปรับเอกสาร', resColor: 'var(--yellow)', resSub: 'นับจริง: ยังไม่ได้นับ' });
  expect(d['PASS']).toMatchObject({ ords: '-1', ordsColor: 'var(--red)', irps: '0', net: '-1', res: 'มีปรับเอกสาร', resSub: 'นับจริง: Pass' });
  expect(d['AUD'].resSub).toBe('นับจริง: รอรีเช็ค');
  expect(d['X-LOT']).toMatchObject({ ords: '-1', irps: '+1', net: '0', res: 'ปรับปรุง LOT', resSub: 'นับจริง: Pass' });
  expect(d['X-MIX']).toMatchObject({ ords: '-2', irps: '+1', net: '-1', res: 'มีปรับเอกสาร' });
  expect(d['X-NONE']).toMatchObject({ name: '', sys: '—', irps: '+1', res: 'มีปรับเอกสาร', resSub: 'นับจริง: ไม่อยู่ในรอบนับ' });
  expect(d['X-PEND'].irpsTitle).toContain('IRPSBY009');                   // เลขที่ใบ/จำนวนยังอยู่ใน tooltip
  // หน่วยของแถวนอกแอป = หน่วยตามแอปเหมือนแถว Stock Adj (skuDirectMap) · ไม่มี = "—"
  expect(['X-PEND', 'X-LOT', 'PASS', 'AUD', 'X-MIX', 'X-NONE'].map((s) => d[s].unit)).toEqual(['ขวด', 'ซอง', 'เม็ด', 'เม็ด', '—', '—']);
  // ชิป: มีเฉพาะเมื่อมีแถวนอกแอป · "ตรง/ไม่ตรง" ไม่มีแถวนอกแอปปน · badge = ไม่ตรงของ Stock Adj เท่าเดิม แต่ tooltip บอกจำนวนนอกแอป
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent))).toEqual(['ทั้งหมด 20', '❌ ไม่ตรง 6', '✅ ตรง 8', '⚠️ นอกแอป 6']);
  await app.page.evaluate(() => setStockValidateFilter('match'));
  expect(Object.keys(await view()).sort()).toEqual([...MATCH].sort());
  await app.page.evaluate(() => setStockValidateFilter('mismatch'));
  expect(Object.keys(await view()).sort()).toEqual([...MISMATCH].sort());
  expect(await app.page.evaluate(() => [document.getElementById('stockValidateCount').textContent, document.getElementById('stockValidateCount').closest('button').title]))
    .toEqual(['6', 'ไม่ตรง 6 · ตรง 8 · Stock Adj ทั้งหมด 14 รายการ · นอกแอป 6']);
  // Export: ทุกแถวนอกแอปมี ORDS/IRPS ตามใบ · ช่องที่ไม่มีค่าเว้นว่าง (ไม่ใช่ 0/null) · หมายเหตุ = "นับจริง: <สถานะ>"
  await app.page.evaluate(() => setStockValidateFilter('outside'));
  const xl = await app.page.evaluate(() => {
    let got = null; const orig = XLSX.writeFile;
    XLSX.writeFile = (wb) => { got = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); };
    try { exportStockValidateExcel(); } finally { XLSX.writeFile = orig; }
    return got;
  });
  expect(xl.length - 1).toBe(6);
  expect(xl.find((x) => x[0] === 'X-PEND')).toEqual(['X-PEND', 'ยารอนับ', 'ขวด', 7, 'R01 ล่าสุด', '', '', 0, 2, 2, 'มีปรับเอกสาร', 'IRPSBY009 24/09/2026 13:33 IRPS 2', 'นับจริง: ยังไม่ได้นับ']);
  expect(xl.find((x) => x[0] === 'X-NONE').slice(0, 10)).toEqual(['X-NONE', '', '', '', 'R01 ล่าสุด', '', '', 0, 1, 1]);
  await closeApp(app);
});

test('แถวนอกแอป: ปิดสวิตช์ = เฉพาะ Stock Adj เหมือนเดิมทุกตัวอักษร · ไม่มีใบนอกแอป = ไม่มีชิป · ตัวกรองนอกแอปค้างแล้วแถวหมด = กลับ "ทั้งหมด" · ไม่มีรายงาน = ไม่มีแถว', async ({ browser }) => {
  const app = await bootBare(browser);
  // สวิตช์ปิด (ค่าที่เทสเดิมใช้) — ใบ PASS/AUD/X-* อยู่ในรายงานแต่ต้องไม่ขึ้น
  await seedExtras(app.page);
  await app.page.evaluate(() => { STOCK_VALIDATE_ERP_EXTRAS = false; _applyStatAuditCardMode(); openStockValidatePopup(); });
  let r = await svRows(app.page);
  expect([r.extra, r.rows.length, r.rows.some((x) => x.extra)]).toEqual([0, 14, false]);
  expect(await app.page.evaluate(() => [document.getElementById('svRowCount').textContent, [...document.querySelectorAll('#svBar .sv-chip')].map((b) => b.textContent),
    document.getElementById('stockValidateCount').closest('button').title]))
    .toEqual(['14 รายการ · ไม่ตรง 6 · ตรง 8 · ไม่แสดง: ไม่มีข้อมูลสินค้า (R05) 1', ['ทั้งหมด 14', '❌ ไม่ตรง 6', '✅ ตรง 8'], 'ไม่ตรง 6 · ตรง 8 · Stock Adj ทั้งหมด 14 รายการ']);
  // เปิดสวิตช์ + ตัวกรองนอกแอปค้าง แล้วใบนอกแอปหมดไป (รายงานใหม่มีแต่ SKU ที่เป็น Stock Adj) → ไม่ค้างตัวกรองที่ไม่มีชิปให้กด
  await app.page.evaluate(() => { STOCK_VALIDATE_ERP_EXTRAS = true; setStockValidateFilter('outside'); });
  expect(await app.page.evaluate(() => [_svFilter, document.querySelectorAll('#svBody tr[data-sku]').length])).toEqual(['outside', 6]);
  await app.page.evaluate(([o]) => { _adjErp = null; __erp([o]); _applyStatAuditCardMode(); }, [sheet([O('ORDSBY001', 'D-ORDS', 2)])]);
  expect(await app.page.evaluate(() => [_svFilter, document.querySelectorAll('#svBody tr[data-sku]').length, document.querySelectorAll('#svBar [data-sv-filter="outside"]').length]))
    .toEqual(['all', 14, 0]);
  // ไม่มีรายงานที่แนบ = ไม่มีแถวนอกแอป (ไม่มีใบให้อ่าน) · ตารางเป็น Stock Adj ล้วนเหมือนเดิม
  await app.page.evaluate(() => { _adjErp = null; _applyStatAuditCardMode(); });
  r = await svRows(app.page);
  expect([r.st, r.extra, r.rows.length]).toEqual([null, 0, 14]);
  await closeApp(app);
});
