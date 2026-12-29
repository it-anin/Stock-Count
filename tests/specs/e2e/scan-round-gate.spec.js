// ด่านรอบนับ (SCAN_ROUND_GATE · ธ.ค. 2026): เครื่องที่ยังอ่านรอบนับจาก Cloud ไม่สำเร็จ ห้ามเขียนทับ
// ต้นเหตุ: _syncSessionMetaToFirestore ส่ง items ก่อนอ่าน countResetAt และเขียน session doc ต่อแม้อ่านไม่ได้
// → เครื่องที่ถือข้อมูลรอบเก่า (เปิดตอนออฟไลน์ / เน็ตหลุดระหว่างมีคนเริ่มนับใหม่) เขียนทับผลของรอบปัจจุบัน
const { test, expect, closeApp, requireEmulator } = require('../../lib/hooks');
const { bootFreshCount, PROJECT_ID } = require('../../lib/scenario');
const { seedItems } = require('../../lib/seed');
const { adminDb, getDoc, waitForDoc } = require('../../lib/emulator');
const { waitForLoginDone } = require('../../lib/boot');

const ITEM = (sku) => `stock_sessions/SRC/items/${sku}`;
const sessionMeta = async () => JSON.parse((await getDoc(PROJECT_ID, 'stock_sessions/SRC')).session_data_json);

async function bootWithConfirmedItem(browser) {
  const a = await bootFreshCount(browser, { role: 'pharmacist', user: 'Desk' });
  await seedItems(PROJECT_ID, 'SRC', a.epoch, [{ sku: 'S-F05', status: 'pass', countedQty: 2, initialStatus: 'pass' }]);
  await a.page.waitForFunction(() => state.scanData.get('S-F05')?.status === 'pass', null, { polling: 100 });
  return a;
}

// "เครื่องอื่น" กดเริ่มนับใหม่ แล้วนับ SKU เดิมได้ 9 และ Confirm แล้ว
async function startNewRoundElsewhere(oldEpoch) {
  const db = adminDb(PROJECT_ID);
  const epoch = new Date(Date.parse(oldEpoch) + 3600e3).toISOString();
  const meta = await sessionMeta();
  await db.doc('stock_sessions/SRC').set({ session_data_json: JSON.stringify({ ...meta, countResetAt: epoch }), schemaVersion: 2 }, { merge: true });
  for (const d of (await db.collection('stock_sessions/SRC/items').get()).docs) await d.ref.delete();
  await seedItems(PROJECT_ID, 'SRC', epoch, [{ sku: 'S-F05', status: 'pass', countedQty: 9, scannedBy: 'RoundTwo', initialStatus: 'pass' }]);
  return epoch;
}

async function expectCurrentRoundIntact(epoch) {
  const doc = await getDoc(PROJECT_ID, ITEM('S-F05'));
  // รวมเลขรอบในเอกสารสาขาด้วย — เครื่องเก่าเขียน session doc ทับ = เลขรอบถอยหลังทั้งสาขา
  expect({ round: (await sessionMeta()).countResetAt, itemRound: doc.countResetAt, qty: doc.countedQty, by: doc.scannedBy })
    .toEqual({ round: epoch, itemRound: epoch, qty: 9, by: 'RoundTwo' });
}

async function reopenOffline(a, { gate }) {
  await a.context.addInitScript((on) => {
    document.addEventListener('DOMContentLoaded', () => {
      const init = window.initFirebase;
      window.initFirebase = () => { init(); if (!on) SCAN_ROUND_GATE = false; _db.disableNetwork(); };
    });
  }, gate);
  const page = await a.context.newPage();
  await page.goto('/index.html');
  await waitForLoginDone(page, { timeout: 60_000 });
  return page;
}

test.describe('ด่านรอบนับ — เครื่องที่ถือข้อมูลรอบเก่าห้ามเขียนทับรอบปัจจุบัน', () => {
  test.beforeEach(() => requireEmulator());
  test.setTimeout(150_000);

  test('★ เปิดแอปตอนออฟไลน์ด้วยข้อมูลรอบก่อน → เน็ตกลับ ผลรอบใหม่ต้องไม่ถูกทับ', async ({ browser }) => {
    const a = await bootWithConfirmedItem(browser);
    await a.page.evaluate(() => saveSession());
    await a.page.waitForTimeout(4000);
    await a.page.close();
    const epoch = await startNewRoundElsewhere(a.epoch);

    const page = await reopenOffline(a, { gate: true });
    expect(await page.evaluate(() => _countResetAt)).toBe(a.epoch); // ยังถือรอบเก่าจริง ไม่งั้นเทสนี้ไม่ได้วัดอะไร
    await page.evaluate(() => saveSession());
    await page.waitForTimeout(5000);
    await page.evaluate(() => _db.enableNetwork());
    await page.waitForFunction((e) => _countResetAt === e, epoch, { timeout: 60_000, polling: 200 });
    await page.waitForTimeout(6000);
    await expectCurrentRoundIntact(epoch);
    await closeApp(a);
  });

  test('★ เน็ตหลุดระหว่างใช้งาน มีคนเริ่มนับใหม่ แล้วเครื่องนี้แก้รายการเก่า → เน็ตกลับ ต้องไม่ถูกทับ', async ({ browser }) => {
    const a = await bootWithConfirmedItem(browser);
    await a.page.evaluate(() => _db.disableNetwork());
    const epoch = await startNewRoundElsewhere(a.epoch);
    await a.page.evaluate(() => { state.scanData.get('S-F05').adjQty = 1; _markSkuDirty('S-F05'); saveSession(); });
    await a.page.waitForTimeout(6000);
    await a.page.evaluate(() => _db.enableNetwork());
    await a.page.waitForTimeout(12_000);
    await expectCurrentRoundIntact(epoch);
    await a.page.waitForFunction((e) => _countResetAt === e, epoch, { timeout: 60_000, polling: 200 });
    await closeApp(a);
  });

  test('เน็ตหลุดในรอบเดิม: สแกน · แก้รายการ · บาร์โค้ดไม่รู้จัก → ขึ้น Cloud ครบเมื่อเน็ตกลับ โดยไม่ต้องกดอะไร', async ({ browser }) => {
    const a = await bootWithConfirmedItem(browser);
    await a.page.evaluate(() => _db.disableNetwork());
    await a.page.evaluate(() => {
      scanQueue.push(parseScanLine('B-F07')); scanQueue.push(parseScanLine('NOT-A-BARCODE')); drainQueue();
      state.scanData.get('S-F05').adjQty = 1; _markSkuDirty('S-F05'); saveSession();
    });
    await a.page.waitForTimeout(6000);
    await a.page.evaluate(() => _db.enableNetwork());
    await waitForDoc(PROJECT_ID, ITEM('S-F07'), (d) => d && d.status === 'scanning' && d.countedQty === 1, { timeout: 90_000 });
    await waitForDoc(PROJECT_ID, ITEM('S-F05'), (d) => d && d.adjQty === 1 && d.countResetAt === a.epoch, { timeout: 90_000 });
    await waitForDoc(PROJECT_ID, 'stock_sessions/SRC', (d) => d && d.session_data_json.includes('NOT-A-BARCODE'), { timeout: 90_000 });
    await closeApp(a);
  });
});
