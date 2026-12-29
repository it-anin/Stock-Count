// ข้อความตอนบันทึก Cloud ไม่ได้ต้องบอกสาเหตุจริง (ธ.ค. 2026)
// เคสจริง: เครื่องอ่าน session doc ไม่สำเร็จ → ยังเป็น schema v1 → ส่งก้อนเดียวทั้งสาขา (≈1.5 MB) แล้วถูกปฏิเสธ
// เดิมขึ้น "ข้อมูลเกินขีดจำกัด" ทั้งที่ข้อมูลบน Cloud ปกติ
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const STUCK = 'error|บันทึก Cloud ไม่ได้ — เครื่องนี้ยังโหลดข้อมูลสาขาไม่ครบ · เช็กเน็ตแล้วเปิดหน้าใหม่ · ห้ามล้างข้อมูล';
const size = (kb) => `error|บันทึก Cloud ไม่ได้ — ข้อมูลเกินขีดจำกัด (${kb} KB) · ห้ามล้างข้อมูล แจ้งผู้ดูแลทันที`;

// เรียก syncToFirestore() จริง โดยฐานข้อมูลปลอมปฏิเสธการเขียนด้วย err ที่กำหนด
async function syncAndCapture(page, { schema, skus, code, message }) {
  return page.evaluate(async ({ schema, skus, code, message }) => {
    const toasts = [];
    window.toast = (m, type) => { toasts.push(`${type}|${m}`); };
    window.runStaleGuard = () => 0;
    window._reconcileScanItems = () => {};
    currentBranch = 'SRC'; currentUser = 'Tester'; _adminMode = false; _schemaVersion = schema;
    state.scanData.clear(); scanListMap.clear();
    state.unknownScans = [];
    for (let i = 0; i < skus; i++) {
      state.scanData.set(String(100000 + i), { countedQty: 1, status: 'pass', timestamp: '2026-12-29 10:00:00', scannedBy: 'Tester', auditor: '', auditStatus: 'pending', barcode: '8850000000000' });
    }
    // schema v2 ส่งแค่ metadata — ทำให้ใหญ่ด้วย unknownScans เพื่อทดสอบ "ใหญ่เกินจริง"
    if (schema === 2) state.unknownScans = Array.from({ length: skus }, () => ({ barcode: 'x'.repeat(300) }));
    const ref = {
      // v1: อ่านไม่ได้ (สภาพของเครื่องที่ติด) · v2: ต้องอ่านรอบได้ก่อนจึงจะเขียน (SCAN_ROUND_GATE)
      get: async () => { if (schema === 1) throw new Error('Failed to get document because the client is offline.'); return { exists: false }; },
      set: async () => { throw Object.assign(new Error(message), { code }); },
    };
    _db = { collection: () => ({ doc: () => ref }) };
    const ok = await syncToFirestore();
    return { ok, toasts: toasts.filter((t) => t.startsWith('error|')), status: document.getElementById('dbStatus').textContent };
  }, { schema, skus, code, message });
}

const DENIED = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };

test('เครื่องที่ยังเป็น v1 ก้อนใหญ่เกิน 1 MiB แล้วถูกปฏิเสธ → บอกว่ายังโหลดไม่ครบ ไม่ใช่ข้อมูลเกินขีดจำกัด', async ({ browser }) => {
  const app = await bootBare(browser);
  const r = await syncAndCapture(app.page, { schema: 1, skus: 8000, ...DENIED });
  expect(r).toEqual({ ok: false, toasts: [STUCK], status: 'Sync Error' });
  await closeApp(app);
});

test('เครื่องที่ยังเป็น v1 ก้อนเล็ก (ต้นรอบ) แล้วถูกปฏิเสธสิทธิ์ → เตือนด้วย ไม่เงียบ', async ({ browser }) => {
  const app = await bootBare(browser);
  const r = await syncAndCapture(app.page, { schema: 1, skus: 5, ...DENIED });
  expect(r.toasts).toEqual([STUCK]);
  await closeApp(app);
});

test('เครื่องที่ยังเป็น v1 เจอ error ชั่วคราว (unavailable) → ไม่ขึ้น toast เหมือนเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  const r = await syncAndCapture(app.page, { schema: 1, skus: 5, code: 'unavailable', message: 'The service is currently unavailable.' });
  expect(r).toEqual({ ok: false, toasts: [], status: 'Sync Error' });
  await closeApp(app);
});

test('เครื่อง v2 ที่เอกสารใหญ่เกินจริง → ข้อความขีดจำกัดเดิม · ถูกปฏิเสธสิทธิ์เฉยๆ ไม่ขึ้น toast เหมือนเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  const big = await syncAndCapture(app.page, { schema: 2, skus: 4000, code: 'invalid-argument', message: 'Document exceeds the maximum allowed size' });
  expect(big.toasts).toHaveLength(1);
  const kb = Number(/\((\d+) KB\)/.exec(big.toasts[0])[1]);
  expect(kb).toBeGreaterThan(1024);
  expect(big.toasts[0]).toBe(size(kb));
  const denied = await syncAndCapture(app.page, { schema: 2, skus: 5, ...DENIED });
  expect(denied.toasts).toEqual([]);
  await closeApp(app);
});

test('INVALID_ARGUMENT ที่ก้อนเล็ก ไม่ถูกเรียกว่าเกินขีดจำกัด', async ({ browser }) => {
  const app = await bootBare(browser);
  const r = await syncAndCapture(app.page, { schema: 2, skus: 5, code: 'invalid-argument', message: '3 INVALID_ARGUMENT: bad request' });
  expect(r.toasts).toEqual(['error|บันทึก Cloud ไม่ได้ — Cloud ไม่รับข้อมูล (invalid-argument) · ห้ามล้างข้อมูล แจ้งผู้ดูแล']);
  await closeApp(app);
});
