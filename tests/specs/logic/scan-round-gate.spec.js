// ด่านรอบนับ (SCAN_ROUND_GATE · ธ.ค. 2026) ระดับฟังก์ชัน — เส้นทางจริงบน emulator อยู่ที่ e2e/scan-round-gate.spec.js
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const E1 = '2026-12-01T00:00:00.000Z';
const E2 = '2026-12-02T00:00:00.000Z';

// ฐานข้อมูลปลอม: round = เลขรอบบน "server" (null = อ่านไม่ได้) · จดทุกการเขียนไว้ใน window.__writes
async function seed(page, { round, gate = true }) {
  await page.evaluate(({ round, gate, E1 }) => {
    window.__writes = []; window.__reads = []; window.__round = round;
    window.startScanItemsListener = () => {}; window.startWhConfirmOpsListener = () => {};
    window.toast = () => {}; window.saveSession = () => {};
    SCAN_ROUND_GATE = gate;
    currentBranch = 'SRC'; currentUser = 'Tester'; currentRole = 'pharmacist'; _adminMode = false;
    _schemaVersion = SCAN_SCHEMA_V2; _countResetAt = E1; _scanItemFlushing = false; _scanItemBackoffUntil = 0; _scanItemFailStreak = 0;
    state.scanData.clear(); scanListMap.clear(); _dirtySkus.clear(); _scanItemSynced.clear(); _scanItemRev.clear();
    const snap = async (opts) => {
      window.__reads.push(opts?.source || 'default');
      if (window.__round === null) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      return { exists: true, data: () => ({ schemaVersion: 2, session_data_json: JSON.stringify({ countResetAt: window.__round }) }) };
    };
    const sessionRef = { get: snap, set: async (d) => window.__writes.push('session:' + JSON.parse(d.session_data_json).countResetAt) };
    _db = {
      collection: () => ({ doc: () => sessionRef }),
      batch: () => {
        const ops = [];
        return { set: (ref, data) => ops.push(`set:${ref.id}:${data.countResetAt}`), delete: (ref) => ops.push('delete:' + ref.id), commit: async () => window.__writes.push(...ops) };
      },
    };
    window.getScanItemsRef = () => ({ doc: (id) => ({ id }) });
    state.scanData.set('S-1', { countedQty: 2, status: 'pass', timestamp: '2026-12-01 10:00:00', scannedBy: 'Tester' });
  }, { round, gate, E1 });
}
const flush = (page) => page.evaluate(async () => {
  _dirtySkus.add('S-1'); await _flushDirtySkus();
  return { writes: window.__writes, dirty: [..._dirtySkus], epoch: _countResetAt, status: state.scanData.get('S-1').status, reads: window.__reads };
});

test('ค่าที่ส่งมอบ: ด่านเปิด', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => [SCAN_ROUND_GATE, ROUND_GATE_RETRY_MS])).toEqual([true, 15000]);
  await closeApp(app);
});

test('เขียนตรง: อ่านรอบไม่ได้ = ไม่เขียน เก็บไว้ส่งใหม่ · รอบเดียวกัน = เขียน (อ่านจาก server เท่านั้น)', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { round: null });
  expect(await flush(app.page)).toMatchObject({ writes: [], dirty: ['S-1'], epoch: E1, status: 'pass', reads: ['server'] });
  await app.page.evaluate((e) => { window.__round = e; window.__reads = []; _scanItemBackoffUntil = 0; }, E1);
  expect(await flush(app.page)).toMatchObject({ writes: [`set:S-1:${E1}`], dirty: [], reads: ['server'] });
  await closeApp(app);
});

test('เขียนตรง: server เป็นรอบใหม่กว่า = ไม่เขียน รับรอบใหม่ ไม่เก็บของรอบเก่าไว้ส่งซ้ำ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { round: E2 });
  expect(await flush(app.page)).toMatchObject({ writes: [], dirty: [], epoch: E2, status: 'pending' });
  await closeApp(app);
});

test('ลบ (WH: local เป็น pending) ก็ผ่านด่านเดียวกัน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { round: null });
  await app.page.evaluate(() => { currentBranch = 'WH'; state.scanData.get('S-1').status = 'pending'; });
  expect((await flush(app.page)).writes).toEqual([]);
  await app.page.evaluate((e) => { window.__round = e; _scanItemBackoffUntil = 0; }, E1);
  expect((await flush(app.page)).writes).toEqual(['delete:S-1']);
  await closeApp(app);
});

test('เอกสารรอบ: อ่านไม่ได้ = ไม่เขียนอะไร ตั้งลองใหม่ · รอบใหม่กว่า = ไม่เขียน · รอบเดิม = เขียน items ก่อน session', async ({ browser }) => {
  const app = await bootBare(browser);
  const sync = () => app.page.evaluate(async () => {
    const ok = await syncToFirestore();
    return { ok, writes: window.__writes.splice(0), epoch: _countResetAt, retry: !!_roundRetryTimer };
  });
  await seed(app.page, { round: null });
  expect(await sync()).toMatchObject({ ok: false, writes: [], epoch: E1, retry: true });
  await seed(app.page, { round: E2 });
  expect(await sync()).toMatchObject({ ok: true, writes: [], epoch: E2 });
  await seed(app.page, { round: E1 });
  expect(await sync()).toMatchObject({ ok: true, writes: [`set:S-1:${E1}`, `session:${E1}`], epoch: E1 });
  await closeApp(app);
});

test('marker ของสาขายา: บน Cloud เป็นรอบใหม่กว่า = ไม่ทับ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { round: E1 });
  const r = await app.page.evaluate(async (E2) => {
    const sets = [];
    _db.runTransaction = async (fn) => fn({ get: async () => ({ exists: true, data: () => ({ countResetAt: E2, items: { 'S-9': { status: 'pass' } } }) }), set: (ref, d) => sets.push(d) });
    window.getPharmacyAuditMarkerRef = () => ({});
    let error = '';
    try { await _writePharmacyAuditMarkers([{ sku: 'S-1', status: 'audit' }]); } catch (e) { error = e.message; }
    return { error, sets: sets.length };
  }, E2);
  expect(r).toEqual({ error: 'มีการเริ่มนับใหม่จากเครื่องอื่น — เปิดหน้าใหม่ก่อน', sets: 0 });
  await closeApp(app);
});

test('ปิดสวิตช์ = พฤติกรรมเดิม (เขียนโดยไม่อ่านรอบ) — ใช้ยืนยันว่าเทสข้างบนวัดตัวด่านจริง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { round: null, gate: false });
  expect(await flush(app.page)).toMatchObject({ writes: [`set:S-1:${E1}`], reads: [] });
  const r = await app.page.evaluate(async () => { window.__writes.length = 0; const ok = await syncToFirestore(); return { ok, writes: window.__writes }; });
  expect(r).toEqual({ ok: true, writes: [`session:${E1}`] });
  await closeApp(app);
});
