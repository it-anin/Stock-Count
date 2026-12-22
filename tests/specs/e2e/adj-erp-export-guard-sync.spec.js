// 🔒 ด่านเอกสารที่ส่งออกก่อนแนบ R02.102 — เส้นทางจริงบน emulator สองเครื่อง + กฎ Firestore จริงของ repo (21 ธ.ค. 2026)
//   เภสัช A เปิด 📦 (ประวัติ {SRC}_adjhist ยังไม่มี → การ์ดล็อก) → แนบไฟล์ = ถูกปฏิเสธ ไม่เขียน SRC_adjerp
//   → ประวัติมีแต่เอกสารที่นำเข้า (📥) = ยังล็อก → เภสัช B กด Export Text จริง (กรอกเลขที่เอกสาร · ธุรกรรมจริง) ต่อท้ายประวัติเดิม
//   → A ที่ยังเห็นค่าเก่า (ไม่มี listener) กดการ์ดด้วยเมาส์จริง → ตรวจสดผ่าน → หน้าต่างเลือกไฟล์เปิดจริง (filechooser) → แนบสำเร็จ
//   → B ↩ คืนรายการที่ส่งออกจนเหลือแต่ที่นำเข้า → A เลือกไฟล์ใหม่ = ถูกปฏิเสธหลังเลือกไฟล์ · ผลเดิมบน Cloud ไม่ถูกทับ
//   → เริ่มรอบนับใหม่ → ประวัติรอบเก่าไม่นับ → ล็อกอีก → ส่งออกใบแรกของรอบใหม่ → ผ่าน
// logic ล้วน (เงื่อนไขเปิดด่าน · หมดเวลา · สาขา/รอบเปลี่ยนระหว่างอ่าน · การ์ด 3 สถานะ · ทางถอย) อยู่ที่ specs/logic/adj-erp-export-guard.spec.js
const { test, expect, closeApp, requireEmulator } = require('../../lib/hooks');
const { bootFreshCount, bootJoinCount, PROJECT_ID } = require('../../lib/scenario');
const { waitForDoc, getDoc } = require('../../lib/emulator');
const { seedItems, seedExportedDoc } = require('../../lib/seed');

const DIRECT = { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', auditor: '', directAdj: true, scannedBy: 'PDA-A', countedQty: 8, effectiveQty: 8, systemQty: 10 };
const SKUS = ['S-F01', 'S-F02', 'S-F03'];
const NO = 'ORDSBY006261200001';

// R16.104 สังเคราะห์ (หัว 32 คอลัมน์ตามไฟล์จริง) — SRC = SYSBRANCHID 0 + SYSWAREHOUSEID 1 (หน้าร้าน) · วันที่ = วันนี้ (ไม่ถูกตัดว่า "ก่อนรอบ")
const HDR = ['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'REFERENCENO1', 'SYSVOUCHERID', 'SYSSALEID', 'TOTAL', 'TOTALVAT', 'GRANDTOTAL', 'FCANCEL',
  'TAXRATE', 'SYSPERSONID', 'SYSBRANCHID', 'FPROCESS', 'SCANCODE', 'ITEMNAME', 'SYSUNITID', 'BASEQUANTITY', 'QUANTITY', 'SYSITEMID', 'PRICE',
  'AMOUNT', 'DETAILNO', 'ITEMID', 'ITEMNAME', 'TOTALTRADDISCHAVEVAT', 'TOTALTRADDISCNONEVAT', 'FSTOCKMAIN', 'FMLDISCOUNTITEM', 'FMLDISCOUNTROW',
  'DISCOUNTPROMOTION', 'NAME'];
const now = new Date();
const TODAY = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
function line({ time, no, sku, qty }) {
  const r = Array(HDR.length).fill('');
  r[0] = '1'; r[1] = `${TODAY} ${time}`; r[2] = no; r[9] = '0'; r[12] = '0'; r[17] = String(qty); r[23] = sku; r[31] = 'สาขาทดสอบ SRC';
  return r;
}
const csv = (lines) => [HDR, ...lines].map((r) => r.join(',')).join('\r\n');
const R16_1 = csv([line({ time: '10:00', no: 'ORDSBY901', sku: 'S-F01', qty: 2 })]);
const R16_2 = csv([line({ time: '10:00', no: 'ORDSBY901', sku: 'S-F01', qty: 2 }), line({ time: '11:00', no: 'ORDSBY902', sku: 'S-F02', qty: 2 })]);

const T = {
  clickLocked: 'warn|ยังแนบ R02.102 ไม่ได้ — ต้อง Export Text และระบุเลขที่เอกสารก่อน',
  fileLocked: 'warn|ไม่มีเอกสารที่ส่งออกในรอบนี้แล้ว (อาจถูก ↩ คืนรายการ) — ไม่ได้แนบไฟล์',
};
const LOCKED_TEXT = '🔒 ต้อง Export Text และระบุเลขที่เอกสารก่อน จึงแนบรายงานได้';
// ✅ ด่านผ่าน (22 ธ.ค. 2026): การ์ดบอกจำนวนเอกสารที่ส่งออก (ไม่นับที่ 📥 นำเข้า) — เดิมผ่านเงียบจนแยกไม่ออกว่าด่านทำงานอยู่
const OPEN_TEXT = (n) => `✅ มีเอกสารที่ส่งออกแล้ว ${n} ใบ — แนบรายงานได้`;

const prep = async (m) => {
  // เปิดป็อปอัพ = ดึง LOT/ราคาจาก Supabase จริง (นอก 127.0.0.1 → isolation tripwire) — ไม่ใช่สิ่งที่เทสนี้ตรวจ จึงปิดไว้
  // ตัวอ่านประวัติ/ตัวตรวจสดของด่าน (→ emulator) ไม่ถูกปิด = เส้นทางที่ตรวจจริง
  await m.page.evaluate(() => {
    _refreshAdjMaster = async () => {};
    window.__toasts = []; toast = (msg, type) => { window.__toasts.push(`${type || 'info'}|${msg}`); };
    window.__exports = []; window.__downloads = [];
    URL.createObjectURL = (b) => { window.__exports.push(b); return 'blob:captured'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
  });
  await m.page.waitForFunction((skus) => skus.every((s) => state.scanData.get(s)?.status === 'stock_adjustment' && state.skuMap.has(s)), SKUS, { timeout: 20000, polling: 100 });
};
const openPopup = async (page) => {
  await page.evaluate(() => openAdjustDocPopup());
  await page.waitForFunction(() => document.getElementById('adjustDocPopupOverlay').style.display === 'flex' && _adjHistLoadedFor === currentBranch, null, { timeout: 8000, polling: 50 });
};
const card = (page) => page.evaluate(() => {
  const c = document.getElementById('adjErpCard');
  return { shown: getComputedStyle(c).display !== 'none', text: document.getElementById('adjErpInfo').textContent, badge: document.querySelector('#adjErpBadge span').textContent,
    locked: c.classList.contains('adj-card-locked') };
});
const upload = (page, text) => page.evaluate(async (text) => {
  await handleAdjErpFiles({ target: { files: [new File([text], 'R16.104.CSV', { type: 'text/csv' })] } });
}, text);
const toasts = (page) => page.evaluate(() => window.__toasts.slice());
const clearToasts = (page) => page.evaluate(() => { window.__toasts = []; });
const doExport = async (page, no) => {
  await page.evaluate(() => document.getElementById('adjExportTextBtn').click());
  await page.evaluate((no) => { const i = document.getElementById('adjDocNoInput'); i.value = no; i.dispatchEvent(new Event('input', { bubbles: true })); }, no);
  await page.evaluate(async () => { await confirmAdjDocNo(); });
};
const histEntries = async () => { const d = await getDoc(PROJECT_ID, 'stock_sessions/SRC_adjhist'); return d && { epoch: d.countResetAt, entries: JSON.parse(d.entries_json).map((e) => [e.no, e.src || 'app']) }; };
const erpDoc = async () => { const d = await getDoc(PROJECT_ID, 'stock_sessions/SRC_adjerp'); return d && { epoch: d.countResetAt, docs: JSON.parse(d.docs_json).map((x) => x.no).sort() }; };

test.describe('ด่านเอกสารที่ส่งออกก่อนแนบ R02.102 — สองเครื่องบน emulator', () => {
  test.beforeEach(() => requireEmulator());
  test.setTimeout(180_000);

  test('ไม่มีประวัติ=ล็อก · ที่นำเข้าไม่ปลดล็อก · B ส่งออกจริง → A (ค่าเก่า) กดการ์ดจริง ตรวจสดผ่านแล้วแนบได้ · ↩ จนเหลือแต่ที่นำเข้า=ถูกปฏิเสธหลังเลือกไฟล์ · รอบใหม่ล็อกอีก', async ({ browser }) => {
    const A = await bootFreshCount(browser, { role: 'pharmacist', user: 'PharmA', mode: 'desktop' });
    await seedItems(PROJECT_ID, 'SRC', A.epoch, SKUS.map((sku) => ({ sku, ...DIRECT })));
    const B = await bootJoinCount(browser, { role: 'pharmacist', user: 'PharmB', mode: 'desktop', expectEpoch: A.epoch });
    for (const m of [A, B]) await prep(m);

    // 1) ยังไม่มีเอกสารประวัติบน cloud → A เปิด 📦 การ์ดล็อก · แนบไฟล์ = ถูกปฏิเสธ · ไม่เขียน SRC_adjerp
    expect(await histEntries()).toBeNull();
    await openPopup(A.page);
    expect(await card(A.page)).toEqual({ shown: true, text: LOCKED_TEXT, badge: 'รอ Export Text', locked: true });
    await upload(A.page, R16_1);
    expect(await toasts(A.page)).toEqual([T.fileLocked]);
    expect(await erpDoc()).toBeNull();
    expect(await A.page.evaluate(() => [_adjErp, _adjErpBusy, _adjErpGuardChecking])).toEqual([null, false, false]);

    // 2) ประวัติมีแต่เอกสารที่นำเข้า (📥 · src:'erp') → ยังล็อก (ไม่งั้นนำเข้าไฟล์เดียวกันแล้วข้ามด่านได้)
    await seedExportedDoc(PROJECT_ID, 'SRC', A.epoch, { no: 'ORDSBY006261100009', src: 'erp' });
    await clearToasts(A.page);
    await upload(A.page, R16_1);
    expect(await toasts(A.page)).toEqual([T.fileLocked]);
    expect(await erpDoc()).toBeNull();
    expect((await card(A.page)).locked).toBe(true);

    // 3) B กด Export Text จริง + กรอกเลขที่เอกสาร (ธุรกรรมต่อท้ายประวัติเดิม) → SRC_adjhist มีทั้งที่นำเข้าและที่ส่งออก
    await openPopup(B.page);
    await doExport(B.page, NO);
    await waitForDoc(PROJECT_ID, 'stock_sessions/SRC_adjhist', (d) => d && JSON.parse(d.entries_json).some((e) => e.no === NO));
    expect(await histEntries()).toEqual({ epoch: A.epoch, entries: [['ORDSBY006261100009', 'erp'], [NO, 'app']] });
    expect((await B.page.evaluate(() => window.__downloads)).some((n) => n.includes(NO))).toBe(true);   // ได้ไฟล์ .txt ที่ชื่อมีเลขที่เอกสาร

    // 4) A ยังเห็นค่าเก่า (ไม่มี listener ของประวัติ) → การ์ดยังล็อกอยู่ · กดการ์ดด้วยเมาส์จริง → ตรวจสดผ่าน → หน้าต่างเลือกไฟล์เปิดจริง
    expect((await card(A.page)).locked).toBe(true);
    const [chooser] = await Promise.all([A.page.waitForEvent('filechooser', { timeout: 15000 }), A.page.click('#adjErpCard')]);
    expect(await toasts(A.page)).toEqual([T.fileLocked]);                       // ไม่มี toast ใหม่ระหว่างกดผ่าน
    expect(await card(A.page)).toEqual({ shown: true, text: OPEN_TEXT(1), badge: 'ยังไม่ได้ตรวจ', locked: false });   // ผลอ่านสดวาดการ์ดใหม่เอง: ปลดล็อก + บอกว่านับเฉพาะที่ส่งออก (ที่นำเข้าไม่นับ)
    await chooser.setFiles({ name: 'R16.104.CSV', mimeType: 'text/csv', buffer: Buffer.from(R16_1) });
    await waitForDoc(PROJECT_ID, 'stock_sessions/SRC_adjerp', (d) => d && d.countResetAt === A.epoch);
    expect(await erpDoc()).toEqual({ epoch: A.epoch, docs: ['ORDSBY901'] });
    expect(await A.page.evaluate(() => _adjErp && _adjErp.localOnly)).toBe(false);
    expect(await card(A.page)).toMatchObject({ locked: false, badge: 'ตรวจแล้ว' });   // ปลดล็อกจากผลอ่านสดโดยไม่ต้องเปิดป็อปอัพใหม่
    const before = await getDoc(PROJECT_ID, 'stock_sessions/SRC_adjerp');

    // 5) B ↩ คืนรายการที่ส่งออกจนเหลือแต่ที่นำเข้า → A (ค่าในเครื่องยังเห็นว่าส่งออกแล้ว) เลือกไฟล์ใหม่ = ถูกปฏิเสธหลังเลือกไฟล์ · ผลเดิมบน Cloud ไม่ถูกทับ
    await B.page.evaluate(async (no) => { await undoAdjHistEntry(no); }, NO);
    await waitForDoc(PROJECT_ID, 'stock_sessions/SRC_adjhist', (d) => d && !JSON.parse(d.entries_json).some((e) => e.no === NO));
    expect((await card(A.page)).locked).toBe(false);                            // เครื่อง A ยังไม่รู้
    await clearToasts(A.page);
    await upload(A.page, R16_2);
    expect(await toasts(A.page)).toEqual([T.fileLocked]);
    const after = await getDoc(PROJECT_ID, 'stock_sessions/SRC_adjerp');
    expect(after.docs_json).toBe(before.docs_json);                              // ไม่มีใบ ORDSBY902 เพิ่ม — ทั้งก้อนเหมือนเดิม
    expect((await card(A.page)).locked).toBe(true);                              // ผลอ่านสดทำให้การ์ดกลับล็อก
    expect(await card(A.page)).toMatchObject({ badge: 'ตรวจแล้ว' });            // ผลเดิมยังใช้ได้ (Q5)

    // 6) เริ่มรอบนับใหม่ → ประวัติรอบเก่าบน cloud ไม่นับ (doc ยังอยู่คนละรอบ) → ล็อกอีก · ส่งออกใบแรกของรอบใหม่ → ผ่าน
    await A.page.evaluate(async () => { const orig = window.prompt; window.prompt = () => CLEAR_PIN; try { await startNewCount(); } finally { window.prompt = orig; } });
    const newEpoch = await A.page.evaluate(() => _countResetAt);
    expect(newEpoch).not.toBe(A.epoch);
    await seedExportedDoc(PROJECT_ID, 'SRC', A.epoch, { no: 'ORDSBY006261100010' });   // ประวัติ "รอบเก่า" ที่ยังค้างอยู่บน cloud (startNewCount ไม่ลบ)
    await openPopup(A.page);
    await clearToasts(A.page);
    await A.page.evaluate(() => openAdjErpFilePicker());
    expect(await toasts(A.page)).toEqual([T.clickLocked]);
    expect((await histEntries()).epoch).toBe(A.epoch);
    await seedExportedDoc(PROJECT_ID, 'SRC', newEpoch, { no: 'ORDSBY006261200050' });  // ส่งออกใบแรกของรอบใหม่
    await clearToasts(A.page);
    const [chooser2] = await Promise.all([A.page.waitForEvent('filechooser', { timeout: 15000 }), A.page.click('#adjErpCard')]);
    expect(chooser2).toBeTruthy();
    expect(await card(A.page)).toMatchObject({ text: OPEN_TEXT(1), locked: false });   // รอบใหม่: ผลที่แนบของรอบเก่าไม่ใช้ → ข้อความกรณียังไม่แนบ
    expect(await toasts(A.page)).toEqual([]);

    await closeApp(B);
    await closeApp(A);
  });
});
