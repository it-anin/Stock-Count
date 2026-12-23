// ✅ Stock Validate ของหัวหน้าคลัง WH — เส้นทางจริงบน emulator สองเครื่อง (11 ธ.ค. 2026 · ADJ_ERP_WH)
//   หัวหน้าคลัง Desktop A แนบ R02.102 (รายงานเคลื่อนไหวสินค้า · ไฟล์ของคลัง 0 + ใบหน้าร้านปนมา) → stock_sessions/WH_adjerp (ผูก countResetAt)
//   → หัวหน้าคลัง Desktop B (ไม่เปิดป็อปอัพ) ป้ายบนปุ่ม ✅ Stock Validate ขยับเองผ่าน listener → B กด "รับทราบ" → stock_sessions/WH_adjerpack
//   → พนักงานคลัง (warehouse · PDA) ไม่เห็นและไม่ฟัง → เริ่มรอบนับใหม่ → ผลรอบเก่าบน cloud ไม่ถูกใช้
//   พิสูจน์ด้วย firestore.rules ของ repo: เอกสารใหม่ WH_adjerp / WH_adjerpack เขียนผ่านกฎเดิมได้ — ไม่ต้อง Publish Rules ก่อน deploy
// logic ล้วน (parser · ตัวเลข · O3 · ป้ายชื่อ · สิทธิ์ · Export) อยู่ที่ specs/logic/wh-stock-validate.spec.js
const { test, expect, closeApp, requireEmulator } = require('../../lib/hooks');
const { bootFreshCount, bootJoinCount, PROJECT_ID } = require('../../lib/scenario');
const { waitForDoc, getDoc } = require('../../lib/emulator');
const { seedItems, seedExportedDoc } = require('../../lib/seed');
const { msheet } = require('../../lib/movement-report');

const now = new Date();
const TODAY = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;   // วันเดียวกับวันที่นับ (startNewCount = ตอนนี้) — ใบก่อนวันเริ่มรอบถูกตัด
const L = (no, sku, qty, extra = {}) => ({ wh: '0', date: `${TODAY} 10:00`, no, sku, qty, name: 'คลังทดสอบ', ...extra });
// S-F05 ขาด 2 (ใบ ORDS 2 = ตรง) · S-MULTI ขาด 5 (ใบ 3 = ไม่ตรง) · S-NORM เกิน 2 (ไม่มีใบ = ไม่ตรง) · S-NOT-IN-ROUND ไม่อยู่ในรอบ (ใบทิศเดียว = นอกใบ ต้องรับทราบ)
const FILE = msheet([
  L('ORDS261200001', 'S-F05', 2), L('ORDS261200002', 'S-MULTI', 3), L('ORDS261200003', 'S-NOT-IN-ROUND', 2),
  L('ORDS261299001', 'S-NORM', 9, { wh: '1', name: 'หน้าร้านทดสอบ' }), L('IRPS261299002', 'S-NORM', 9, { wh: '1', name: 'หน้าร้านทดสอบ' }),   // หน้าร้าน — ห้ามนับ
]);
const csvText = (rows) => rows.map((r) => r.map((v) => (/[",\r\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
const upload = (page, name, rows) => page.evaluate(async ({ name, text }) => {
  await handleAdjErpFiles({ target: { files: [new File([text], name, { type: 'text/csv' })] } });
}, { name, text: csvText(rows) });
const docOf = async (id = 'WH_adjerp') => {
  const d = await getDoc(PROJECT_ID, `stock_sessions/${id}`);
  return d && { epoch: d.countResetAt, by: d.updatedBy, docs: d.docs_json ? JSON.parse(d.docs_json).map((x) => x.no).sort() : null,
    cover: d.cover_json ? Object.keys(JSON.parse(d.cover_json)).sort() : null, acks: d.acks_json ? Object.keys(JSON.parse(d.acks_json)).sort() : null };
};
const badge = (page) => page.evaluate(() => [document.getElementById('stockValidateCount').textContent, document.getElementById('stockValidatePanel').style.display]);

test.describe('✅ Stock Validate ของ WH — ซิงก์ข้ามเครื่อง', () => {
  test.beforeEach(() => requireEmulator());
  test.setTimeout(150_000);

  test('A แนบ → cloud → B ป้ายขยับเอง (listener) · รับทราบ → WH_adjerpack · พนักงานคลังไม่เห็น · รอบใหม่ไม่ใช้ผลเก่า', async ({ browser }) => {
    const A = await bootFreshCount(browser, { branch: 'WH', role: 'supervisor', user: 'SupA', mode: 'desktop' });
    await seedExportedDoc(PROJECT_ID, 'WH', A.epoch);   // ด่านเอกสารที่ส่งออก: หัวหน้าคลังต้องมีเอกสารที่ส่งออก ≥ 1 ใบในรอบนี้ ก่อนแนบ R02.102 — ด่านเปิดอยู่จริงตลอดสเปกนี้
    // Stock Adj ของคลัง: ยอดวัน Recheck แช่ไว้ที่ systemQty · recheckQty = ยอดที่หัวหน้าคลังยืนยัน (ไม่ผูก op = รูปแบบข้อมูลเดิม ใช้ได้เหมือนกัน)
    const ADJ = { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'audit', auditor: 'SupA', scannedBy: 'W-A' };
    await seedItems(PROJECT_ID, 'WH', A.epoch, [
      { sku: 'S-F05', ...ADJ, countedQty: 3, recheckQty: 3, systemQty: 5 },
      { sku: 'S-MULTI', ...ADJ, countedQty: 55, recheckQty: 55, systemQty: 60 },
      { sku: 'S-NORM', ...ADJ, countedQty: 12, recheckQty: 12, systemQty: 10 },
    ]);
    const B = await bootJoinCount(browser, { branch: 'WH', role: 'supervisor', user: 'SupB', mode: 'desktop', expectEpoch: A.epoch });
    for (const m of [A, B]) {
      // ป็อปอัพ 📦 ดึง LOT/ราคาจาก Supabase จริง (นอก 127.0.0.1 → isolation tripwire) — ไม่ใช่สิ่งที่เทสนี้ตรวจ จึงปิดไว้
      await m.page.evaluate(() => { _refreshAdjMaster = async () => {}; });
      await m.page.waitForFunction(() => ['S-F05', 'S-MULTI', 'S-NORM'].every((s) => state.scanData.get(s)?.status === 'stock_adjustment'), null, { timeout: 20000, polling: 100 });
      // หัวหน้าคลัง Desktop เห็นการ์ด · ยังไม่มีรายงาน = "—" · ฟัง WH_adjerp
      await m.page.evaluate(() => { _applyStatAuditCardMode(); });
      expect(await badge(m.page)).toEqual(['—', '']);
      expect(await m.page.evaluate(() => [_stockValidateEnabled(), !!_adjErpUnsubscribe])).toEqual([true, true]);
    }

    // A แนบ → doc บน cloud ผูกรอบนี้ · ใบหน้าร้านไม่ถูกเก็บ
    await upload(A.page, '02102wh.CSV', FILE);
    await waitForDoc(PROJECT_ID, 'stock_sessions/WH_adjerp', (d) => d && d.countResetAt === A.epoch);
    expect(await docOf()).toEqual({ epoch: A.epoch, by: 'SupA', docs: ['ORDS261200001', 'ORDS261200002', 'ORDS261200003'], cover: ['IRPS', 'ORDS'], acks: null });
    expect(await A.page.evaluate(() => [_adjErp.localOnly, _adjErp.note])).toEqual([false, 'ข้ามใบของหน้าร้าน 2 บรรทัด']);
    expect(await badge(A.page)).toEqual(['2', '']);                                   // ไม่ตรง 2: S-MULTI (ใบ 3 ≠ 5) · S-NORM (ใบหน้าร้านไม่นับ → ไม่มีใบ)

    // B ไม่ได้เปิดป็อปอัพ — listener ทำให้ป้ายขยับเอง + ตารางตรงกับ A
    await B.page.waitForFunction(() => document.getElementById('stockValidateCount').textContent === '2', null, { timeout: 20000, polling: 100 });
    for (const m of [A, B]) {
      const rows = await m.page.evaluate(() => Object.fromEntries(_stockValidateRows().rows.map((r) => [r.sku, [r.sys, r.cnt, r.diff, r.ords, r.irps, r.state]])));
      expect(rows).toEqual({ 'S-F05': [5, 3, -2, 2, 0, 'match'], 'S-MULTI': [60, 55, -5, 3, 0, 'mismatch'], 'S-NORM': [10, 12, 2, 0, 0, 'mismatch'] });
    }

    // B เปิดรายการนอกใบ → S-NOT-IN-ROUND (ใบ ORDS ทิศเดียว · ไม่อยู่ในรอบ) → รับทราบ → เขียน WH_adjerpack ผ่านกฎเดิม
    await B.page.evaluate(() => { renderAdjustDocTable(true); openAdjErpOutsidePopup(); });
    expect(await B.page.evaluate(() => _adjErpOutsideList().map((x) => [x.sku, x.kind]))).toEqual([['S-NOT-IN-ROUND', 'outside']]);
    await B.page.evaluate(async () => { armAdjErpAck('S-NOT-IN-ROUND'); await confirmAdjErpAck('S-NOT-IN-ROUND'); });
    await waitForDoc(PROJECT_ID, 'stock_sessions/WH_adjerpack', (d) => d && d.countResetAt === A.epoch);
    expect(await docOf('WH_adjerpack')).toMatchObject({ epoch: A.epoch, by: 'SupB', acks: ['S-NOT-IN-ROUND'] });
    // A เปิดแล้วอ่านรับทราบจาก cloud (ไม่มี listener ของรับทราบ — อ่านตอนเปิด)
    await A.page.evaluate(() => { renderAdjustDocTable(true); openAdjErpOutsidePopup(); });
    await A.page.waitForFunction(() => { const a = _adjErpAckCurrent(); return !!(a && a.acks['S-NOT-IN-ROUND']); }, null, { timeout: 20000, polling: 100 });

    // พนักงานคลัง (warehouse · PDA): ไม่เห็นการ์ด ไม่ฟัง doc นี้ (ไม่อ่านโดยไม่จำเป็น)
    const P = await bootJoinCount(browser, { branch: 'WH', role: 'warehouse', user: 'W-A', mode: 'pda', expectEpoch: A.epoch });
    expect(await P.page.evaluate(() => [_adjErpEnabled(), _stockValidateEnabled(), _adjErpListenOn(), _adjErpUnsubscribe, _adjErpCurrent()])).toEqual([false, false, false, null, null]);

    // เริ่มรอบนับใหม่ที่ A → ผลรอบเก่าบน cloud ไม่ถูกใช้ (doc ยังอยู่แต่คนละรอบ)
    await A.page.evaluate(async () => { const orig = window.prompt; window.prompt = () => CLEAR_PIN; try { await startNewCount(); } finally { window.prompt = orig; } });
    const newEpoch = await A.page.evaluate(() => _countResetAt);
    expect(newEpoch).not.toBe(A.epoch);
    await A.page.evaluate(() => _loadAdjErpFromCloud());
    expect(await A.page.evaluate(() => _adjErpCurrent())).toBeNull();
    expect((await docOf()).epoch).toBe(A.epoch);

    await closeApp(P);
    await closeApp(B);
    await closeApp(A);
  });
});
