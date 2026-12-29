// 🔎 ตัวชี้บรรทัดหายของ 🗂️ ประวัติปรับปรุง (28 ธ.ค. 2026 · ผู้ใช้สั่ง)
//   เคสจริง: ไฟล์ Export Text มี 20 บรรทัด แต่ใบใน ProMaxx มี 19 — แอปซ่อนแถวนั้นไปแล้ว จึงไม่มีใครรู้
//   เทียบเอกสารที่ Export จากแอปกับใบเลขเดียวกันในรายงาน R02.102 ที่แนบ → Status/ผลต่อบรรทัด/⚠️ บนปุ่ม/ดาวน์โหลดเฉพาะที่ขาด
//
// ⛔ สิ่งที่ห้ามเกิด (ตรึงในเทสนี้): ไฟล์ "เฉพาะที่ขาด" มีบรรทัดที่อาจอยู่ใน ProMaxx แล้ว = นำเข้าแล้วปรับสต็อกซ้ำ
//   — เลขที่เอกสารผิด/ไม่พบใบ · สินค้าไปอยู่ใบอื่น · จำนวนไม่ตรง ต้องไม่ลงไฟล์
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const EPOCH = '2026-09-20T00:00:00.000Z';
const AT = '2026-10-10T07:46:00.000Z';   // เวลา Export (14:46 ไทย)

// แถวของประวัติ: [sku, qty, base, price, lot, exp, บาร์โค้ดที่ส่ง?]
const row = (sku, qty, extra = {}) => {
  const r = [sku, qty, qty, 'price' in extra ? extra.price : 10, extra.lot ?? 'L' + sku, extra.exp ?? '01/01/2572'];
  if (extra.bc !== null) r.push(extra.bc ?? '88' + sku);
  return r;
};
const entry = (no, dir, rows, extra = {}) => ({ no, dir, at: AT, by: 'Pharm', rows, ...extra });
// ใบในรายงาน: {no, type, day, at, items}
const erpDoc = (no, items, extra = {}) => ({ no, type: no.startsWith('IRPS') ? 'IRPS' : 'ORDS', day: '2026-10-10', at: '2026-10-10 14:48', items, ...extra });
const COVER = { ORDS: { fromDay: '2026-09-21', toAt: '2026-10-11 15:00' }, IRPS: { fromDay: '2026-09-21', toAt: '2026-10-11 15:00' } };

async function seed(page, { entries, docs, cover = COVER, branch = 'SRC', role = 'pharmacist', skus = [], report = true } = {}) {
  await page.evaluate(({ entries, docs, cover, branch, role, skus, report, epoch }) => {
    ADJUST_DOC_HISTORY = true; ADJUST_DOC_HISTORY_LINE_CHECK = true; ADJUST_DOC_HISTORY_MOVED = true; ADJUST_DOC_EXPORT_BARCODE = true; ADJUST_DOC_ERP_CHECK = true; ADJUST_DOC_HISTORY_ARCHIVE = true; ADJ_ERP_WH = true;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = epoch;
    _adjHistExpanded.clear(); _adjHistUndoArm = ''; _adjHistResendArm = ''; _adjHistResent.clear(); _adjHistCheckSig = ''; _adjHistScope = 'round'; _adjHistAll = null;
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); state.barcodeMap.clear();
    const all = new Set(skus); for (const e of entries) for (const r of e.rows) all.add(r[0]);
    for (const sku of all) {
      const bc = '88' + sku;
      state.skuMap.set(sku, { sku, productName: 'สินค้า ' + sku, unitPrice: 20, systemQty: 10, negSys: false, barcodes: [{ barcode: bc, unitMultiplier: 1 }], isDel: false });
      state.skuDirectMap.set(sku, { barcode: bc, unitName: 'เม็ด' });
      state.barcodeMap.set(bc, sku);
    }
    window.__toasts = []; toast = (m, k) => { window.__toasts.push((k || 'info') + '|' + m); };
    window.__exports = []; window.__downloads = [];
    URL.createObjectURL = (b) => { window.__exports.push(b); return 'blob:captured'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
    _db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }) }) };
    const map = {}; for (const d of docs) map[d.no] = d;
    _adjErp = report ? { branch, epoch, docs: map, cover, updatedBy: 'Pharm', updatedAt: '2026-10-12T06:16:00.000Z' } : null;
    _adjHistApply(branch, epoch, entries, 'Pharm', '');
    document.getElementById('adjustDocPopupOverlay').style.display = 'none';
    document.getElementById('adjHistPopupOverlay').style.display = 'flex';
    renderAdjHistTable(); _refreshAdjHistBtn();
  }, { entries, docs, cover, branch, role, skus, report, epoch: EPOCH });
}

const view = (page) => page.evaluate(() => {
  const bar = document.getElementById('adjHistCheck'), pill = document.getElementById('adjHistMiss');
  const lines = {};
  for (const tr of document.querySelectorAll('#adjHistBody > tr[data-no]')) lines[tr.dataset.no] = tr.children[5].textContent.trim();
  return { status: lines, bar: bar.style.display === 'none' ? null : bar.textContent, pill: pill.style.display === 'none' ? null : pill.textContent };
});
const open = (page, no) => page.evaluate((no) => document.querySelector(`#adjHistBody > tr[data-no="${no}"]`).click(), no);
// ตารางรายการที่ขยาย: หัว + [รหัส, ช่องสุดท้าย] + ข้อความใต้ตาราง + ปุ่ม
const detail = (page) => page.evaluate(() => {
  const t = document.querySelector('#adjHistBody td[colspan="7"] table');
  if (!t) return null;
  const cell = t.parentElement;
  return {
    head: [...t.querySelectorAll('thead th')].map((th) => th.textContent),
    rows: [...t.querySelectorAll(':scope > tbody > tr')].map((tr) => [tr.children[1].firstChild.textContent, tr.children.length > 8 ? tr.children[8].textContent : null]),
    note: [...cell.children].filter((c) => c !== t).map((c) => c.textContent).join(' '),
    buttons: [...cell.querySelectorAll('button')].map((b) => b.textContent),
  };
});
const press = (page, label) => page.evaluate((label) => [...document.querySelectorAll('#adjHistBody td[colspan="7"] button')].find((b) => b.textContent.startsWith(label)).click(), label);
const files = (page) => page.evaluate(() => window.__downloads.slice());
const lastText = (page) => page.evaluate(() => window.__exports.length ? window.__exports[window.__exports.length - 1].text() : null);
const toasts = (page) => page.evaluate(() => window.__toasts.slice());

// เคสจริง (ย่อ): 4 บรรทัด บรรทัดที่ 3 ไม่มี LOT และไม่อยู่ในใบของ ProMaxx
const CASE = {
  entries: [entry('ORDSBY055', 'ords', [row('101250', 1), row('101318', 1), row('101367', 4, { price: 39, lot: '', exp: '' }), row('200069', 2)])],
  docs: [erpDoc('ORDSBY055', { 101250: 1, 101318: 1, 200069: 2 })],
};

test('ค่าที่ส่งมอบ: ADJUST_DOC_HISTORY_LINE_CHECK=true · ADJUST_DOC_HISTORY_MOVED=true · แถบสรุป/ป้าย ⚠️ มีใน DOM', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => ADJUST_DOC_HISTORY_LINE_CHECK)).toBe(true);
  expect(await app.page.evaluate(() => ADJUST_DOC_HISTORY_MOVED)).toBe(true);
  expect(await app.page.evaluate(() => [!!document.querySelector('#adjHistPopupCard #adjHistCheck'), !!document.querySelector('#adjHistBtn #adjHistMiss')])).toEqual([true, true]);
  await closeApp(app);
});

test('★ บรรทัดหาย: Status "ขาด 1" · แถบสรุป · ⚠️ บนปุ่ม · ผลต่อบรรทัด · ดาวน์โหลด 2 ขั้น ได้เฉพาะบรรทัดนั้นตามค่าที่ส่งเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, CASE);
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'ขาด 1' });
  expect(v.bar).toContain('❌ ไม่อยู่ใน ProMaxx 1 รายการ ใน 1 ใบ');
  expect(v.bar).toContain('เทียบกับ R02.102 ที่แนบ');
  expect(v.pill).toBe('⚠️ ขาด 1');
  await open(app.page, 'ORDSBY055');
  let d = await detail(app.page);
  expect(d.head[d.head.length - 1]).toBe('ใน ProMaxx');
  expect(d.rows).toEqual([['101250', '✅ ตรง'], ['101318', '✅ ตรง'], ['101367', '❌ ไม่อยู่ใน ProMaxx'], ['200069', '✅ ตรง']]);
  expect(d.buttons).toEqual(['⬇️ ดาวน์โหลด SKU นี้ (1)']);
  // กดครั้งแรก = ยังไม่ดาวน์โหลด
  await press(app.page, '⬇️');
  expect((await detail(app.page)).buttons).toEqual(['ยืนยันดาวน์โหลด', 'ไม่']);
  expect(await files(app.page)).toEqual([]);
  await press(app.page, 'ไม่');
  expect((await detail(app.page)).buttons).toEqual(['⬇️ ดาวน์โหลด SKU นี้ (1)']);
  await press(app.page, '⬇️');
  await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await files(app.page))[0]).toMatch(/^stockadj_ords_ORDSBY055_missing_\d{2}-\d{2}-\d{4}\.txt$/);
  expect(await lastText(app.page)).toBe('88101367\t4\t39\t\t\t\t\t\t\t\r\n');   // รูปแบบเดียวกับ Export Text: บาร์โค้ดที่ส่ง · จำนวน · ราคา · 6 TAB · LOT · EXP
  expect(await toasts(app.page)).toEqual(['success|ไฟล์ที่ขาด 1 รายการ ของ ORDSBY055 — นำเข้าครั้งเดียว']);
  d = await detail(app.page);
  expect(d.note).toContain('ดาวน์โหลดไปแล้ว — ถ้านำเข้าแล้วอย่านำเข้าซ้ำ');
  expect(d.note).toContain('เช็กใน ProMaxx ก่อน');
  await closeApp(app);
});

test('บรรทัดมี LOT/EXP ได้ครบในไฟล์ · ใบ IRPS · หลายบรรทัดที่ขาดตามลำดับเดิมของใบ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, {
    entries: [entry('IRPSBY057', 'irps', [row('900013', 8), row('900024', 8, { price: 6.42, lot: 'AP23N006', exp: '17/09/2568' }), row('900052', 10), row('900057', 1), row('900157', 9, { price: null })])],
    docs: [erpDoc('IRPSBY057', { 900013: 8, 900052: 10, 900057: 1 })],
  });
  await open(app.page, 'IRPSBY057');
  await press(app.page, '⬇️'); await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await files(app.page))[0]).toMatch(/^stockadj_irps_IRPSBY057_missing_/);
  expect(await lastText(app.page)).toBe('88900024\t8\t6.42\t\t\t\t\t\tAP23N006\t17/09/2568\r\n88900157\t9\t\t\t\t\t\t\tL900157\t01/01/2572\r\n');   // ไม่มีราคา = ช่องว่าง
  await closeApp(app);
});

test('★ จำนวนไม่ตรง (เช่น ProMaxx เลือกหน่วยใหญ่ 3→30) = "จำนวนไม่ตรง" · ไม่มีปุ่มดาวน์โหลด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, {
    entries: [entry('IRPSBY006', 'irps', [row('701153', 3), row('701200', 1)])],
    docs: [erpDoc('IRPSBY006', { 701153: 30, 701200: 1 })],
  });
  expect((await view(app.page)).status).toEqual({ IRPSBY006: 'จำนวนไม่ตรง 1' });
  expect((await view(app.page)).pill).toBeNull();
  expect((await view(app.page)).bar).toContain('⚠️ ต้องตรวจอีก 1 ใบ');
  await open(app.page, 'IRPSBY006');
  const d = await detail(app.page);
  expect(d.rows).toEqual([['701153', '⚠️ ใน ProMaxx 30'], ['701200', '✅ ตรง']]);
  expect(d.buttons).toEqual([]);
  await closeApp(app);
});

test('★ สินค้าไปอยู่ใบอื่น (คีย์แทนแล้ว/ใบคีย์เอง) ไม่ลงไฟล์ · ใบอื่นที่แอปส่งสินค้านั้นเอง/ชนิดอื่น/ก่อนวันที่นับ ไม่นับ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, {
    entries: [
      entry('ORDSBY001', 'ords', [row('A', 2), row('B', 1), row('C', 1), row('D', 1), row('E', 1), row('F', 1), row('G', 1), row('H', 1), row('I', 1)]),
      entry('ORDSBY002', 'ords', [row('B', 3)]),                       // ใบที่แอปส่ง B เอง → ใบนี้ใน ProMaxx ไม่ใช่ "ใบแทน" ของบรรทัด B ในใบ 001
    ],
    docs: [
      erpDoc('ORDSBY001', { E: 1, F: 1, G: 1, H: 1, I: 1 }),
      erpDoc('ORDSBY002', { B: 3 }),
      erpDoc('ORDSBY081', { A: 2 }, { day: '2026-10-12', at: '2026-10-12 09:00' }),   // คีย์แทนด้วยมือ
      erpDoc('IRPSBY009', { C: 1 }),                                  // ทิศตรงข้าม — ไม่ใช่ใบแทน
      erpDoc('ORDSBY000', { D: 1 }, { day: '2026-09-25', at: '2026-09-25 10:00' }),    // ก่อนวันที่นับ
    ],
    skus: [],
  });
  await app.page.evaluate(() => { state.scanData.set('D', { status: 'stock_adjustment', firstScanAt: '2026-10-05 10:00:00' }); renderAdjHistTable(); });
  await open(app.page, 'ORDSBY001');
  const d = await detail(app.page);
  expect(d.rows.slice(0, 4)).toEqual([['A', '↪ ย้ายเลขที่เอกสารORDSBY081 (2 · 12/10 09:00)'], ['B', '❌ ไม่อยู่ใน ProMaxx'], ['C', '❌ ไม่อยู่ใน ProMaxx'], ['D', '❌ ไม่อยู่ใน ProMaxx']]);
  expect(d.buttons).toEqual(['⬇️ ดาวน์โหลด SKU นี้ (3)']);
  await press(app.page, '⬇️'); await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await lastText(app.page)).trim().split('\r\n').map((l) => l.split('\t')[0])).toEqual(['88B', '88C', '88D']);   // ⛔ A ต้องไม่อยู่ในไฟล์
  await closeApp(app);
});

// ── ↪ ย้ายเลขที่เอกสาร (29 ธ.ค. 2026 · ผู้ใช้สั่ง) ──
const AFTER = { day: '2026-10-12', at: '2026-10-12 09:00' };   // ใบที่สร้างหลังวันส่งออก
const chip = (page, no) => page.evaluate((no) => document.querySelector(`#adjHistBody > tr[data-no="${no}"]`).children[5].querySelector('span').title, no);

test('★ ย้ายเลขที่เอกสาร: บรรทัดที่ขาดเข้า ProMaxx ด้วยเลขใหม่ → "↪ ย้ายเลขที่เอกสาร" · Status = เลขที่เอกสารใหม่ · ไม่นับเป็นต้องตรวจ · ไม่ลงไฟล์ซ้ำ · ↩ นับครบทุกบรรทัด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: CASE.entries, docs: [...CASE.docs, erpDoc('ORDSBY099', { 101367: 4 }, AFTER)] });
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: '↪ ORDSBY099' });
  expect(v.pill).toBeNull();
  expect(v.bar).toContain('✅ ทุกบรรทัดของใบที่ส่งออกตรงกับ Report');
  expect(await chip(app.page, 'ORDSBY055')).toBe('ย้ายเลขที่เอกสารไป ORDSBY099');
  await open(app.page, 'ORDSBY055');
  const d = await detail(app.page);
  expect(d.rows).toEqual([['101250', '✅ ตรง'], ['101318', '✅ ตรง'], ['101367', '↪ ย้ายเลขที่เอกสารORDSBY099 (4 · 12/10 09:00)'], ['200069', '✅ ตรง']]);
  expect(d.buttons).toEqual([]);
  await app.page.evaluate(() => { downloadAdjHistMissing('ORDSBY055'); });
  expect(await files(app.page)).toEqual([]);
  await app.page.evaluate(() => armAdjHistUndo('ORDSBY055'));
  expect(await app.page.evaluate(() => document.querySelector('#adjHistBody > tr[data-no="ORDSBY055"]').children[6].textContent)).toContain('ใบนี้อยู่ใน ProMaxx แล้ว 4 จาก 4 บรรทัด');
  // เลขที่เอกสารมาจากไฟล์รายงานที่ผู้ใช้อัป — ต้องแสดงเป็นข้อความ ไม่ใช่ HTML (ทั้งใน Status และ tooltip)
  const odd = 'ORDS"><b>X</b>';
  await seed(app.page, { entries: CASE.entries, docs: [...CASE.docs, erpDoc(odd, { 101367: 4 }, AFTER)] });
  expect((await view(app.page)).status.ORDSBY055).toBe('↪ ' + odd);
  expect(await chip(app.page, 'ORDSBY055')).toBe('ย้ายเลขที่เอกสารไป ' + odd);
  expect(await app.page.evaluate(() => document.querySelectorAll('#adjHistBody b').length)).toBe(0);
  await closeApp(app);
});

test('★ ไม่ถือว่าย้าย (คงสีเหลือง "อยู่ในใบ"): จำนวนไม่เท่า · ใบก่อนวันที่ส่งออก · มีสองใบจำนวนเท่ากัน (อาจนำเข้าซ้ำ) · ใบวันเดียวกับที่ส่งออกยังนับว่าย้าย', async ({ browser }) => {
  const app = await bootBare(browser);
  const run = async (others) => {
    await seed(app.page, { entries: CASE.entries, docs: [...CASE.docs, ...others] });
    const status = (await view(app.page)).status.ORDSBY055;
    await open(app.page, 'ORDSBY055');
    const d = await detail(app.page);
    return [status, d.rows[2][1], d.buttons];
  };
  expect(await run([erpDoc('ORDSBY099', { 101367: 40 }, AFTER)])).toEqual(['อยู่ใบอื่น 1', '↪ อยู่ในใบORDSBY099 (40 · 12/10 09:00)', []]);
  expect(await run([erpDoc('ORDSBY099', { 101367: 4 }, { day: '2026-10-09', at: '2026-10-09 09:00' })])).toEqual(['อยู่ใบอื่น 1', '↪ อยู่ในใบORDSBY099 (4 · 09/10 09:00)', []]);
  expect(await run([erpDoc('ORDSBY099', { 101367: 4 }, AFTER), erpDoc('ORDSBY100', { 101367: 4 }, AFTER)])).toEqual(['อยู่ใบอื่น 1', '↪ อยู่ในใบORDSBY099 (4 · 12/10 09:00)ORDSBY100 (4 · 12/10 09:00)', []]);
  expect((await run([erpDoc('ORDSBY099', { 101367: 4 }, { day: '2026-10-10', at: '2026-10-10 15:00' })]))[0]).toBe('↪ ORDSBY099');
  // มีใบอื่นของสินค้าเดียวกันแต่จำนวนต่าง (เช่นใบปรับ LOT) ปนอยู่ ใบที่จำนวนตรงยังนับว่าย้าย
  expect((await run([erpDoc('ORDSBY099', { 101367: 4 }, AFTER), erpDoc('ORDSBY100', { 101367: 1 }, AFTER)])).slice(0, 2)).toEqual(['↪ ORDSBY099', '↪ ย้ายเลขที่เอกสารORDSBY099 (4 · 12/10 09:00)']);
  await closeApp(app);
});

test('ย้ายไปสองใบ = "↪ ใบแรก +1" (ครบทุกใบใน tooltip) · ยังมีบรรทัดขาด = "ขาด N" ตามเดิม ไฟล์ได้เฉพาะที่ยังขาด', async ({ browser }) => {
  const app = await bootBare(browser);
  const entries = [entry('ORDSBY055', 'ords', [row('A', 1), row('B', 2), row('C', 1), row('D', 1), row('E', 1), row('F', 1)])];
  const main = erpDoc('ORDSBY055', { D: 1, E: 1, F: 1 }), first = erpDoc('ORDSBY099', { A: 1, B: 2 }, AFTER), second = erpDoc('ORDSBY100', { C: 1 }, AFTER);
  await seed(app.page, { entries, docs: [main, first, second] });
  expect((await view(app.page)).status).toEqual({ ORDSBY055: '↪ ORDSBY099 +1' });
  expect(await chip(app.page, 'ORDSBY055')).toBe('ย้ายเลขที่เอกสารไป ORDSBY099, ORDSBY100');
  await seed(app.page, { entries, docs: [main, first] });
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'ขาด 1' });
  expect(v.pill).toBe('⚠️ ขาด 1');
  await open(app.page, 'ORDSBY055');
  await press(app.page, '⬇️'); await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await lastText(app.page)).trim().split('\r\n').map((l) => l.split('\t')[0])).toEqual(['88C']);
  await closeApp(app);
});

test('ทางถอย: ADJUST_DOC_HISTORY_MOVED=false = "อยู่ใบอื่น N" / "อยู่ในใบ" และแถบสรุปเหมือนเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: CASE.entries, docs: [...CASE.docs, erpDoc('ORDSBY099', { 101367: 4 }, AFTER)] });
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_MOVED = false; renderAdjHistTable(); });
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'อยู่ใบอื่น 1' });
  expect(v.bar).toContain('⚠️ ต้องตรวจอีก 1 ใบ');
  await open(app.page, 'ORDSBY055');
  expect((await detail(app.page)).rows[2]).toEqual(['101367', '↪ อยู่ในใบORDSBY099 (4 · 12/10 09:00)']);
  await closeApp(app);
});

test('★ เลขที่เอกสารผิด (ตรงกันไม่ถึงครึ่ง) = "ตรวจเลขที่ใบ" — ไม่ตัดสินรายบรรทัด ไม่มีปุ่มดาวน์โหลด (กันปรับซ้ำทั้งใบ)', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, {
    entries: [entry('ORDSBY055', 'ords', [row('A', 1), row('B', 1), row('C', 1)]), entry('ORDSBY070', 'ords', [row('Z', 1)])],
    docs: [erpDoc('ORDSBY055', { A: 1, X: 1, Y: 1 }), erpDoc('ORDSBY070', { Q: 1 })],
  });
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'ตรวจเลขที่ใบ', ORDSBY070: 'ตรวจเลขที่ใบ' });
  expect(v.pill).toBeNull();
  await open(app.page, 'ORDSBY055');
  const d = await detail(app.page);
  expect(d.head).not.toContain('ใน ProMaxx');
  expect(d.buttons).toEqual([]);
  expect(d.note).toContain('ตรงกันแค่ 1 จาก 3');
  await closeApp(app);
});

test('ครึ่งพอดี (1 จาก 2) ยังตัดสินรายบรรทัด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: [entry('ORDSBY055', 'ords', [row('A', 1), row('B', 1)])], docs: [erpDoc('ORDSBY055', { A: 1 })] });
  expect((await view(app.page)).status).toEqual({ ORDSBY055: 'ขาด 1' });
  await closeApp(app);
});

test('ไม่พบใบ: รายงานครอบเวลาส่งออกแล้ว = "ไม่พบใบใน Report" · ยังไม่ครอบ/ครอบไม่ถึงต้น/ไม่มีชนิดนั้น = "Report ยังไม่ถึง" · ใบชนิดไม่ตรงกับเลข = ไม่พบ · ไม่มีปุ่ม', async ({ browser }) => {
  const app = await bootBare(browser);
  const e = [entry('ORDSBY123', 'ords', [row('A', 1)])];
  const status = async (opt) => { await seed(app.page, { entries: e, docs: [], ...opt }); return (await view(app.page)).status.ORDSBY123; };
  expect(await status({})).toBe('ไม่พบใบใน Report');
  expect(await view(app.page)).toMatchObject({ pill: '⚠️ ไม่พบ 1 ใบ', bar: expect.stringContaining('❌ ไม่พบทั้งใบ 1 ใบ') });
  expect(await status({ cover: { ORDS: { fromDay: '2026-09-21', toAt: '2026-10-09 18:00' } } })).toBe('Report ยังไม่ถึง');
  expect(await status({ cover: { ORDS: { fromDay: '2026-10-11', toAt: '2026-10-12 18:00' } } })).toBe('Report ยังไม่ถึง');
  expect(await status({ cover: { IRPS: COVER.IRPS } })).toBe('Report ยังไม่ถึง');
  expect(await status({ docs: [{ ...erpDoc('ORDSBY123', { A: 1 }), type: 'IRPS' }] })).toBe('ไม่พบใบใน Report');
  await open(app.page, 'ORDSBY123');
  const d = await detail(app.page);
  expect(d.note).toBe('ไม่พบเลขที่เอกสารนี้ เกิดจากยังไม่ได้สร้างเอกสารใน PROMAXX หรือ ยังไม่ได้กดอนุมัติ • โปรดตรวจสอบหน้าเอกสารรับ/จ่ายตามประเภทเอกสาร');   // ถ้อยคำที่ผู้ใช้กำหนด (29 ธ.ค. 2026)
  expect(d.buttons).toEqual([]);
  expect(d.head).not.toContain('ใน ProMaxx');
  await closeApp(app);
});

test('★ มีทั้งบรรทัดขาดและใบที่ไม่พบทั้งใบ: แถบสรุปและป้ายบนปุ่มบอกทั้งสองอย่าง (ใบที่ไม่เคยนำเข้าต้องไม่ถูกบังด้วยบรรทัดขาด)', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: [...CASE.entries, entry('ORDSBY051', 'ords', [row('A', 1), row('B', 1)])], docs: CASE.docs });
  const v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'ขาด 1', ORDSBY051: 'ไม่พบใบใน Report' });
  expect(v.pill).toBe('⚠️ ขาด 1 · ไม่พบ 1 ใบ');
  expect(v.bar).toContain('❌ ไม่อยู่ใน ProMaxx 1 รายการ ใน 1 ใบ');
  expect(v.bar).toContain('❌ ไม่พบทั้งใบ 1 ใบ');
  await open(app.page, 'ORDSBY051');
  const note = (await detail(app.page)).note;
  expect(note).toContain('ยังไม่ได้กดอนุมัติ');   // ใบรออนุมัติไม่ขึ้นใน R02.102 — ข้อความต้องพูดถึงการอนุมัติ
  expect(note).toContain('โปรดตรวจสอบหน้าเอกสารรับ/จ่ายตามประเภทเอกสาร');
  await open(app.page, 'ORDSBY051');   // ปิดใบแรกก่อน — detail() อ่านใบที่เปิดใบแรก
  await open(app.page, 'ORDSBY055');
  expect((await detail(app.page)).note).toContain('กดอนุมัติใน ProMaxx');
  await closeApp(app);
});

test('ยังไม่แนบรายงาน = "ยังไม่ตรวจ" + บอกให้แนบ · รายงานของรอบอื่น/สาขาอื่นไม่ถูกใช้ · ครบทุกบรรทัด = "เข้าระบบแล้ว" + ✅', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { ...CASE, report: false });
  let v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'ยังไม่ตรวจ' });
  expect(v.bar).toContain('ยังไม่ได้แนบรายงาน R02.102');
  expect(v.pill).toBeNull();
  await seed(app.page, CASE);
  await app.page.evaluate(() => { _adjErp.epoch = '2026-01-01T00:00:00.000Z'; renderAdjHistTable(); });
  expect((await view(app.page)).status).toEqual({ ORDSBY055: 'ยังไม่ตรวจ' });
  await seed(app.page, { entries: CASE.entries, docs: [erpDoc('ORDSBY055', { 101250: 1, 101318: 1, 101367: 4, 200069: 2 })] });
  v = await view(app.page);
  expect(v.status).toEqual({ ORDSBY055: 'เข้าระบบแล้ว' });
  expect(v.bar).toContain('✅ ทุกบรรทัดของใบที่ส่งออกตรงกับ Report');
  expect(v.pill).toBeNull();
  await closeApp(app);
});

test('บาร์โค้ดของไฟล์ที่ขาด: ใบเก่าส่งด้วย SKU (6 ช่อง) = บาร์โค้ดหน่วยเล็กสุดปัจจุบัน · บาร์โค้ดเดิมถูกผูกกับสินค้าอื่นแล้ว = ใช้ตัวปัจจุบัน · ไม่มีบาร์โค้ด = ไม่ลงไฟล์และบอก · ปิดสวิตช์บาร์โค้ด = รหัสสินค้า', async ({ browser }) => {
  const app = await bootBare(browser);
  const opt = {
    entries: [entry('ORDSBY001', 'ords', [row('OLD', 1, { bc: null }), row('MOVED', 1, { bc: '999' }), row('NONE', 1, { bc: null }), row('K1', 1), row('K2', 1), row('K3', 1)])],
    docs: [erpDoc('ORDSBY001', { K1: 1, K2: 1, K3: 1 })],
  };
  await seed(app.page, opt);
  await app.page.evaluate(() => {
    state.barcodeMap.set('999', 'K1');                        // บาร์โค้ดที่เคยส่งของ MOVED ตอนนี้เป็นของสินค้าอื่น
    state.skuDirectMap.delete('NONE'); state.skuMap.get('NONE').barcodes = [];
    renderAdjHistTable();
  });
  await open(app.page, 'ORDSBY001');
  await press(app.page, '⬇️'); await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await lastText(app.page)).trim().split('\r\n').map((l) => l.split('\t')[0])).toEqual(['88OLD', '88MOVED']);
  expect((await toasts(app.page)).filter((t) => t.startsWith('warn|'))).toEqual(['warn|⚠️ 1 รายการไม่ลงไฟล์ — ไม่มีบาร์โค้ดหน่วยเล็กสุด (NONE)']);
  await app.page.evaluate(() => { ADJUST_DOC_EXPORT_BARCODE = false; });
  await press(app.page, '⬇️'); await press(app.page, 'ยืนยันดาวน์โหลด');
  expect((await lastText(app.page)).trim().split('\r\n').map((l) => l.split('\t')[0])).toEqual(['OLD', 'MOVED', 'NONE']);
  await closeApp(app);
});

test('★ รายงานใหม่เข้ามา (ทางเดียวกับ realtime) → ตารางที่เปิดอยู่เปลี่ยนเอง · ตัดสินใหม่ตอนกดยืนยัน: ไม่ขาดแล้ว = ไม่ดาวน์โหลด', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, CASE);
  await open(app.page, 'ORDSBY055');
  await press(app.page, '⬇️');
  // รายงานชุดใหม่มี 101367 ในใบที่คีย์เอง
  await app.page.evaluate((d) => { _adjErp = { ..._adjErp, docs: { ..._adjErp.docs, [d.no]: d }, updatedAt: '2026-10-13T01:00:00.000Z' }; delete _adjErp._idx; }, erpDoc('ORDSBY099', { 101367: 4 }, { day: '2026-10-12', at: '2026-10-12 09:00' }));
  await app.page.evaluate(() => { downloadAdjHistMissing('ORDSBY055'); });          // ปุ่มยืนยันที่ยังค้างบนจอ
  expect(await files(app.page)).toEqual([]);
  expect(await toasts(app.page)).toEqual(['warn|รายการที่ขาดเปลี่ยนไปแล้ว — ตรวจอีกครั้ง']);
  expect((await view(app.page)).status).toEqual({ ORDSBY055: '↪ ORDSBY099' });
  // hub ของผล ERP (ที่ listener/การแนบไฟล์เรียก) วาดตารางใหม่เอง
  await app.page.evaluate(() => { const docs = { ..._adjErp.docs }; delete docs.ORDSBY099; _adjErp = { ..._adjErp, docs, updatedAt: '2026-10-14T01:00:00.000Z' }; _applyStatAuditCardMode(); });
  expect((await view(app.page)).status).toEqual({ ORDSBY055: 'ขาด 1' });
  expect((await view(app.page)).pill).toBe('⚠️ ขาด 1');
  await closeApp(app);
});

test('↩ คืนรายการของใบที่พบใน ProMaxx = เตือนว่าส่งซ้ำจะปรับซ้ำ · ใบที่ไม่พบ = ข้อความเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: [...CASE.entries, entry('ORDSBY777', 'ords', [row('Z', 1)])], docs: CASE.docs });
  const armed = async (no) => {
    await app.page.evaluate((no) => armAdjHistUndo(no), no);
    return app.page.evaluate((no) => document.querySelector(`#adjHistBody > tr[data-no="${no}"]`).children[6].textContent, no);
  };
  expect(await armed('ORDSBY055')).toContain('ใบนี้อยู่ใน ProMaxx แล้ว 3 จาก 4 บรรทัด');
  expect(await armed('ORDSBY777')).toContain('นำเข้าแล้ว การส่งซ้ำจะปรับสต็อกซ้ำ');
  await closeApp(app);
});

test('ใบที่ 📥 นำเข้าจาก Report = "เข้าระบบแล้ว" เหมือนเดิม ไม่ถูกตรวจ และไม่ทำให้ใบของมันเป็น "ที่แอปส่งเอง" · รอบก่อน = "—"', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, {
    entries: [...CASE.entries, entry('ORDSBY099', 'ords', [['101367', 4, 4, null, '', '']], { src: 'erp' })],
    docs: [...CASE.docs, erpDoc('ORDSBY099', { 101367: 4 })],
  });
  expect((await view(app.page)).status).toEqual({ ORDSBY055: '↪ ORDSBY099', ORDSBY099: 'เข้าระบบแล้ว' });   // 📥 นำเข้าใบใหม่เข้าประวัติแล้ว ใบเดิมยังชี้ว่าย้ายเหมือนเดิม
  await open(app.page, 'ORDSBY099');
  expect((await detail(app.page)).head).not.toContain('ใน ProMaxx');
  // รอบก่อน (ปุ่ม "ทั้งหมด")
  await app.page.evaluate((old) => { _adjHistAll = { branch: 'SRC', rounds: { '2026-08-01T00:00:00.000Z': [old] }, error: '' }; _adjHistExpanded.clear(); setAdjHistScope('all'); },
    entry('ORDSOLD', 'ords', [row('A', 1)]));
  expect((await view(app.page)).status).toMatchObject({ ORDSOLD: '—', ORDSBY055: '↪ ORDSBY099' });
  await closeApp(app);
});

test('ทางถอย/ขอบเขต: สวิตช์ปิด = "ยังไม่เข้า" ไม่มีแถบ/ป้าย/คอลัมน์/ปุ่ม · ผู้ช่วยไม่ตรวจ · WH หัวหน้าตรวจได้ · KKL ตรวจได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, CASE);
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_LINE_CHECK = false; renderAdjHistTable(); _refreshAdjHistBtn(); });
  const v = await view(app.page);
  expect(v).toEqual({ status: { ORDSBY055: 'ยังไม่เข้า' }, bar: null, pill: null });
  await open(app.page, 'ORDSBY055');
  const d = await detail(app.page);
  expect(d.head).not.toContain('ใน ProMaxx');
  expect(d.buttons).toEqual([]);
  expect(await app.page.evaluate(() => { ADJUST_DOC_HISTORY_LINE_CHECK = true; currentRole = 'assistant'; return _adjHistCheck(); })).toBeNull();
  for (const [branch, role] of [['WH', 'supervisor'], ['KKL', 'pharmacist']]) {
    await seed(app.page, { ...CASE, branch, role });
    expect((await view(app.page)).status, branch).toEqual({ ORDSBY055: 'ขาด 1' });
  }
  await closeApp(app);
});

test('เลย์เอาต์: ใบที่ขยาย (ชื่อยาว · เลขที่เอกสารใหม่ยาวใน Status · ปุ่ม) ไม่ล้นแนวนอนที่หน้าต่าง 960px', async ({ browser }) => {
  const app = await bootBare(browser);
  await app.page.setViewportSize({ width: 960, height: 800 });
  await seed(app.page, {
    entries: [entry('ORDSBY001261200055', 'ords', [row('101250', 1), row('101367', 4), row('200069', 2), row('300268', 6, { lot: 'MF00626116' })])],
    docs: [erpDoc('ORDSBY001261200055', { 101250: 1, 200069: 2 }), erpDoc('ORDSBY001261200081', { 101367: 4 })],
  });
  await app.page.evaluate(() => { for (const si of state.skuMap.values()) si.productName = 'อภัยภูเบศร ยาน้ำมะขามป้อม 6x120 ml (ใหญ่) Cadramine-V DEL 07-25'; renderAdjHistTable(); });
  await open(app.page, 'ORDSBY001261200055');
  await app.page.waitForFunction(() => document.getElementById('adjHistPopupCard').getAnimations().every((a) => a.playState === 'finished'), null, { polling: 100 });
  const size = await app.page.evaluate(() => { const b = document.querySelector('#adjHistPopupCard .stock-popup-body'); return [b.scrollWidth, b.clientWidth, b.querySelector('td[colspan="7"] table').querySelectorAll(':scope > tbody > tr').length]; });
  expect(size[2]).toBe(4);
  expect(size[0]).toBeLessThanOrEqual(size[1]);
  expect((await view(app.page)).status.ORDSBY001261200055).toBe('ขาด 1');
  // ครบทุกบรรทัดที่ขาด → Status เป็นเลขที่เอกสารใหม่ยาว 18 ตัว ก็ต้องไม่ล้น
  await seed(app.page, {
    entries: [entry('ORDSBY001261200055', 'ords', [row('101250', 1), row('101367', 4), row('200069', 2), row('300268', 6, { lot: 'MF00626116' })])],
    docs: [erpDoc('ORDSBY001261200055', { 101250: 1, 200069: 2 }), erpDoc('ORDSBY001261200081', { 101367: 4 }, AFTER), erpDoc('ORDSBY001261200082', { 300268: 6 }, AFTER)],
  });
  await open(app.page, 'ORDSBY001261200055');
  expect((await view(app.page)).status.ORDSBY001261200055).toBe('↪ ORDSBY001261200081 +1');
  const wide = await app.page.evaluate(() => { const b = document.querySelector('#adjHistPopupCard .stock-popup-body'); return [b.scrollWidth, b.clientWidth]; });
  expect(wide[0]).toBeLessThanOrEqual(wide[1]);
  await closeApp(app);
});
