// ใบ 📦 ปรับปรุงสินค้า: แถวที่แก้จำนวนเป็น 0 (ไม่ลงไฟล์) อยู่ท้ายตาราง (25 ธ.ค. 2026 · ผู้ใช้เลือก)
//   สวิตช์ ADJUST_DOC_ZERO_LAST (false = ลำดับเดิมทุกจุด = ทางถอย) · _adjTail (ลำดับที่ตรึงไว้) · _adjResortRows (จัดใหม่)
//
// เคสจริง (SRC 25 ธ.ค. 2026): กด Export Text ครั้งแรกได้ 7 SKU ครั้งที่สองได้ 3 — ส่งออกทีละหน้า 20 แถว แต่แถว 0 ไม่ลงไฟล์และไม่ย้ายไป 🗂️
//   จึงค้างหน้า 1 สะสมทุกครั้งที่กด (13 → 17 → 18 → 20 = "ไม่มีรายการให้ Export" ทั้งที่ยังเหลือของจริงอีก 186 รายการ)
//
// เทสนี้ตรึง 11 ด้าน — ข้อ 1–4 สำคัญที่สุด: "กดซ้ำที่หน้า 1 ต้องส่งครบทุกรายการ" และ "แถวต้องไม่ขยับหนีระหว่างที่ผู้ใช้กำลังพิมพ์"
//   1. ★ เคสจริง: ปิดสวิตช์ = 7 แล้ว 3 (บั๊กเดิม) · เปิด = 20 / 20 / … ครบทุกรายการ ไม่ซ้ำไม่ตก เหลือแต่แถว 0
//   2. ★ พิมพ์ 0 / คืนค่า / เลือก LOT / โหลดข้อมูลเสร็จ → ไม่มีแถวไหนขยับ (ขยับ = ผู้ใช้พิมพ์จำนวนลงผิดสินค้า) · ลองด้วยเมาส์+คีย์บอร์ดจริง
//   3. ★ ไล่ตรวจไปหน้าถัดไปหลังพิมพ์ 0 → ไม่ข้ามรายการที่ยังไม่ได้ดู
//   4. จัดลำดับใหม่เฉพาะ: เปิดป็อปอัพ · สลับแท็บ · สลับตัวกรอง Report · ส่งออกสำเร็จ (ส่งออกล้มเหลว/ยกเลิก = ไม่จัด)
//   5. แถวท้ายตาราง: ยังเห็น ยังคืนค่าได้ · คืนค่าแล้วส่งออกจากหน้านั้นได้ · เปิดใหม่แล้วกลับที่เดิมตามรหัส
//   6. ไม่เปลี่ยนอย่างอื่น: Excel · ปุ่มนับ 📦 · จำนวนแถว · ตัวเลข · ORDS/IRPS แยกกัน
//   7. ค่าที่แก้หลุดเอง (ยอดระบบเปลี่ยน — เคส 900550) → กลับไปอยู่กับรายการที่ต้องส่ง ไม่จมอยู่ท้ายตาราง
//   8. ข้อความ: ท้ายตารางบอกจำนวนแถว 0 · tooltip ปุ่ม Export Text บอกให้กดซ้ำที่หน้าเดิม (เปลี่ยนหน้า = ข้ามรายการที่เลื่อนขึ้น) · ไม่มีแถว 0 = ข้อความเดิม
//   9. WH ไม่เปลี่ยน (แก้จำนวนไม่ได้) · ทางถอยสวิตช์ปิด = ลำดับ/ข้อความเดิมทุกตัวอักษร
//  11. ★ ผู้ใช้เผลอกด ถัดไป › หลังส่งออกทุกครั้ง → ไม่มีรายการไหนตกหล่น (ระบบพากลับไปหน้าที่ยังค้างเอง)
//  10. ★ หน้าที่เห็นมีแต่แถว 0 แต่แท็บยังมีรายการต้องส่ง → ห้ามบอกว่า "ไม่มีรายการให้ Export" (เข้าใจผิดว่าส่งครบ) — จัดใหม่ กลับหน้า 1 บอกจำนวนที่เหลือ และไม่ส่งออกให้เอง
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');
const { skuOf } = require('../../lib/export-text');

const EPOCH = '2026-09-20T00:00:00.000Z';
const pad = (n) => String(n).padStart(3, '0');
const ids = (p, a, b) => Array.from({ length: b - a + 1 }, (_, i) => p + pad(a + i));

// 27 แถวแรกของ SRC วันจริง (จำนวนในใบ · 0 = เภสัชแก้เป็น 0) — แถวที่ 28 เป็นต้นไปส่งได้ทุกแถว
const REAL = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 8, 0, 0, 0, 2, 2, 1, /* หน้า 1 */ 0, 1, 1, 1, 0, 0, 0];

// ORDS O001… (นับ 8 · ระบบ 10 = ขาด 2) + IRPS I001… (นับ 13 = เกิน 3) · zeros = SKU ที่เภสัชแก้จำนวนเป็น 0 ไว้แล้ว (ก่อนเปิดป็อปอัพ)
async function seed(page, { nO = 45, nI = 5, zeros = [], role = 'pharmacist', branch = 'SRC', on = true } = {}) {
  await page.evaluate(({ nO, nI, zeros, role, branch, on, epoch }) => {
    ADJUST_DOC_ZERO_LAST = on;
    ADJUST_DOC_PAGE_SIZE = 20; ADJUST_DOC_QTY_EDIT = true; ADJUST_DOC_EXPORT_TEXT_BY_PAGE = true; ADJUST_DOC_HISTORY = true;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = epoch;
    _branchScanPaused = false; _adjLoading = false; _adjHist = null; _adjHistBusy = false; _adjErp = null; _adjErpFilter = 'all';
    _lotMap.clear(); _lotSelected.clear(); _priceMap.clear();
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); scanListMap.clear();
    for (const id of ['branchModal', 'pinModal', 'employeeModal', 'bootCover', 'loginLoader', 'adjDocNoModal', 'adjHistPopupOverlay']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
    window.__marked = []; _markSkuDirty = (s) => { window.__marked.push(String(s)); };   // ไม่แตะ Firestore
    window.__toasts = []; toast = (m) => { window.__toasts.push(String(m)); };
    _refreshAdjMaster = async () => {};                                                  // openAdjustDocPopup ต้องไม่ยิง Supabase
    window.__exports = []; window.__downloads = [];
    URL.createObjectURL = (b) => { window.__exports.push(b); return 'blob:captured'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
    // Firestore จำลองเฉพาะที่ใช้ (ประวัติปรับปรุง): doc().get() + runTransaction(get/set)
    window.__store = {}; window.__fail = null;
    const doc = (p) => ({ path: p, get: async () => { const d = window.__store[p]; return { exists: !!d, data: () => d }; } });
    _db = {
      collection: (c) => ({ doc: (id) => doc(c + '/' + id) }),
      runTransaction: async (fn) => {
        if (window.__fail) throw new Error(window.__fail);
        let pending = null;
        await fn({ get: async (r) => { const d = window.__store[r.path]; return { exists: !!d, data: () => d }; }, set: (r, data) => { pending = [r.path, data]; } });
        if (pending) window.__store[pending[0]] = { ...pending[1], updatedAt: { toDate: () => new Date() } };
      },
    };
    const p3 = (n) => String(n).padStart(3, '0');
    const add = (sku, eff) => {
      state.skuMap.set(sku, { sku, productName: 'สินค้า ' + sku, unitPrice: 20, systemQty: 10, negSys: false, barcodes: [], isDel: false });
      state.skuDirectMap.set(sku, { barcode: 'B' + sku, unitName: 'เม็ด' });
      const sd = branch === 'WH'
        ? { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'audit', auditor: 'Sup', countedQty: 9, recheckQty: eff, systemQty: 10, timestamp: '2026-09-20 09:00:00', firstScanAt: '2026-09-20 09:00:00' }
        : { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', auditor: '', countedQty: 8, directAdj: true, effectiveQty: eff, systemQty: 10, timestamp: '2026-09-20 09:00:00', firstScanAt: '2026-09-20 09:00:00', scannedBy: 'Asst' };
      if (zeros.includes(sku)) { sd.adjQty = 0; sd.adjBase = eff - 10; sd.adjBy = 'Pharm'; sd.adjAt = '2026-12-11T10:00:00.000Z'; }
      state.scanData.set(sku, sd);
    };
    for (let i = 1; i <= nO; i++) add('O' + p3(i), 8);
    for (let i = 1; i <= nI; i++) add('I' + p3(i), 13);
  }, { nO, nI, zeros, role, branch, on, epoch: EPOCH });
}
const open = (page) => page.evaluate(() => openAdjustDocPopup());                          // เส้นทางจริงของปุ่ม 📦
const tab = (page, t) => page.evaluate((t) => setAdjDocFilter(t, document.getElementById(t === 'ords' ? 'adjBtnOrds' : 'adjBtnIrps')), t);
const click = (page, id) => page.evaluate((id) => document.getElementById(id).click(), id);
const setQty = (page, sku, v) => page.evaluate(([sku, v]) => setAdjDocQty(sku, v), [sku, v]);
// สิ่งที่ผู้ใช้เห็นบนจอ ณ ตอนนี้
const read = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('#adjustDocBody tr')].filter((tr) => tr.children.length > 1);
  return {
    skus: rows.map((tr) => tr.children[1].textContent.trim()),
    nums: rows.map((tr) => Number(tr.children[0].textContent.trim())),
    zero: rows.filter((tr) => { const i = tr.querySelector('input.adj-qty-input'); return i && i.value === '0'; }).map((tr) => tr.children[1].textContent.trim()),
    count: document.getElementById('adjustDocRowCount').textContent,
    page: _adjDocPage, pages: _paginate(_adjustDocViewRows(_adjDocFilter).rows.length, ADJUST_DOC_PAGE_SIZE, 1).pages,
  };
});
// กดปุ่ม ⬇️ Export Text จริง → กรอกเลขที่เอกสาร → ดาวน์โหลด · คืนรายการ SKU ในไฟล์ (null = ไม่มีไฟล์ออก)
const exportDoc = async (page, no) => {
  const codes = await page.evaluate(async (no) => {
    const n = window.__exports.length;
    document.getElementById('adjExportTextBtn').click();
    if (document.getElementById('adjDocNoModal').style.display !== 'flex') return null;
    document.getElementById('adjDocNoInput').value = no;
    await confirmAdjDocNo();
    if (window.__exports.length === n) return null;
    return (await window.__exports[window.__exports.length - 1].text()).trim().split('\r\n').map((l) => l.split('\t')[0]);
  }, no);
  return codes && codes.map(skuOf);                                                        // ในไฟล์เป็นบาร์โค้ด
};
const lastToast = (page) => page.evaluate(() => window.__toasts[window.__toasts.length - 1] || '');

test('ค่าที่ส่งมอบ: แถว 0 อยู่ท้ายตาราง = เปิด (ปิดโดยไม่ตั้งใจ = เคส SRC กลับมาเงียบๆ)', async ({ browser }) => {
  const app = await bootBare(browser);                                                     // ไม่เรียก seed — ค่าตามที่ index.html ส่งมอบ
  expect(await app.page.evaluate(() => ADJUST_DOC_ZERO_LAST)).toBe(true);
  await closeApp(app);
});

test('★ เคสจริง SRC: ปิดสวิตช์ = ครั้งแรก 7 ครั้งที่สอง 3 (บั๊กเดิม) · เปิด = เต็มหน้า 20 ทุกครั้ง กดซ้ำที่หน้า 1 จนครบทุกรายการ เหลือแต่แถว 0', async ({ browser }) => {
  const app = await bootBare(browser);
  const N = 100;
  const zeros = REAL.flatMap((q, i) => (q === 0 ? ['O' + pad(i + 1)] : []));
  const real = ids('O', 1, N).filter((s) => !zeros.includes(s));                           // รายการที่ต้องส่งจริง

  // ── ปิดสวิตช์: ต้องเห็นอาการที่ผู้ใช้แจ้งเป๊ะ (พิสูจน์ว่าเทสนี้วัดเรื่องเดียวกับของจริง) ──
  await seed(app.page, { nO: N, zeros, on: false });
  await open(app.page);
  expect((await read(app.page)).zero).toHaveLength(13);
  expect(await exportDoc(app.page, 'ORDSOLD1')).toHaveLength(7);
  expect((await read(app.page)).zero).toHaveLength(17);
  expect(await exportDoc(app.page, 'ORDSOLD2')).toHaveLength(3);

  // ── เปิด: กดที่หน้า 1 อย่างเดียว ไม่เปลี่ยนหน้า ──
  await seed(app.page, { nO: N, zeros });
  await open(app.page);
  let v = await read(app.page);
  expect(v.zero).toEqual([]);                                                              // หน้า 1 ไม่มีแถว 0 กินที่
  expect(v.skus).toEqual(real.slice(0, 20));                                               // เรียงตามรหัสเหมือนเดิม แค่ข้ามแถว 0
  expect(v.nums).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  const sent = [], sizes = [];
  for (let i = 1; i <= 30; i++) {
    const f = await exportDoc(app.page, 'ORDSNEW' + i);
    if (!f) break;
    expect((await read(app.page)).page, `หลังส่งครั้งที่ ${i} ยังอยู่หน้า 1`).toBe(1);
    sizes.push(f.length); sent.push(...f);
  }
  expect(sizes).toEqual([20, 20, 20, 20, 3]);                                              // 83 รายการ = 5 เอกสาร (เดิม 7, 3, …)
  expect(sent).toEqual(real);                                                              // ครบ ไม่ซ้ำ ไม่ตก เรียงตามรหัส
  // ส่งครบแล้ว: ในตารางเหลือแต่แถว 0 ทั้ง 17 แถว · กดอีก = ไม่ออกไฟล์ และบอกว่าข้ามเพราะแก้เป็น 0
  v = await read(app.page);
  expect(v.skus).toEqual(zeros);
  expect(v.zero).toEqual(zeros);
  expect(await lastToast(app.page)).toBe('ไม่มีรายการให้ Export ตามแท็บที่เลือก · ข้าม 17 (แก้เป็น 0)');
  await closeApp(app);
});

test('★ แถวไม่ขยับระหว่างใช้งาน: พิมพ์ 0 · คืนค่า · เลือก LOT · โหลดข้อมูลเสร็จ · ประวัติโหลดมา · เปลี่ยนหน้าไปกลับ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { zeros: ['O044', 'O045'] });
  await open(app.page);
  const page1 = ids('O', 1, 20);
  const same = async (label) => expect((await read(app.page)).skus, label).toEqual(page1);
  await same('ตอนเปิด');

  await setQty(app.page, 'O003', '0'); await same('พิมพ์ 0');
  expect((await read(app.page)).zero).toEqual(['O003']);                                    // ขีดฆ่าอยู่ที่เดิมให้เห็น กดคืนค่าได้ทันที
  await setQty(app.page, 'O001', '0'); await same('พิมพ์ 0 อีกแถว');
  await app.page.evaluate(() => resetAdjDocQty('O001')); await same('↺ คืนค่า');
  await setQty(app.page, 'O002', '1'); await same('แก้เป็นเลขอื่น');
  await app.page.evaluate(() => { _lotMap.set('O005', [{ lot: 'L1', exp: '' }]); onAdjLotSelect('O005', 'L1'); }); await same('เลือก LOT');
  await app.page.evaluate(() => renderAdjustDocTable()); await same('LOT/ราคาโหลดเสร็จกลางคัน');
  await app.page.evaluate(() => _loadAdjHistFromCloud()); await same('ประวัติโหลดจาก Cloud');
  // เครื่องอื่นแก้ O004 เป็น 0 แล้วซิงก์มา → เครื่องนี้ก็ต้องไม่ขยับ (ผู้ใช้อาจกำลังเล็งช่องถัดไป)
  await app.page.evaluate(() => { const d = state.scanData.get('O004'); d.adjQty = 0; d.adjBase = -2; renderAdjustDocTable(true); }); await same('เครื่องอื่นแก้เป็น 0');
  await click(app.page, 'adjPgNext'); await click(app.page, 'adjPgPrev'); await same('เปลี่ยนหน้าไปกลับ');
  await closeApp(app);
});

test('★ เมาส์+คีย์บอร์ดจริง: พิมพ์ 0 ที่แถวแรก แล้วพิมพ์ 5 ที่แถวที่สอง → ลงถูกสินค้า (ย้ายแถวทันที = เลขไปลง O003)', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await open(app.page);
  const box = (n) => app.page.locator('#adjustDocBody tr').nth(n).locator('input.adj-qty-input');
  await box(0).click(); await app.page.keyboard.press('Control+A'); await app.page.keyboard.type('0'); await app.page.keyboard.press('Enter');
  await box(1).click(); await app.page.keyboard.press('Control+A'); await app.page.keyboard.type('5'); await app.page.keyboard.press('Enter');
  expect(await app.page.evaluate(() => [...state.scanData].filter(([, d]) => d.adjQty !== undefined).map(([s, d]) => [s, d.adjQty]))).toEqual([['O001', 0], ['O002', 5]]);
  await closeApp(app);
});

test('★ ไล่ตรวจไปหน้าถัดไปหลังพิมพ์ 0 → เห็นครบทุกรายการ ไม่มีรายการไหนถูกข้าม', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await open(app.page);
  const seen = [];
  for (let p = 1; p <= 3; p++) {
    const v = await read(app.page);
    expect(v.page).toBe(p);
    seen.push(...v.skus);
    for (const s of v.skus.slice(0, 5)) await setQty(app.page, s, '0');                     // เภสัชตัดสินว่าไม่ปรับ 5 แถวแรกของแต่ละหน้า
    if (p < 3) await click(app.page, 'adjPgNext');
  }
  expect(seen).toEqual(ids('O', 1, 45));                                                   // ย้ายแถวตอนเปลี่ยนหน้า = 5 รายการของหน้าถัดไปเลื่อนไปหน้า 1 โดยไม่มีใครเห็น
  await closeApp(app);
});

test('จัดลำดับใหม่เฉพาะ: เปิดป็อปอัพ · สลับแท็บ · สลับตัวกรอง Report · ส่งออกสำเร็จ — ยกเลิก/ส่งออกล้มเหลว = ไม่จัด', async ({ browser }) => {
  const app = await bootBare(browser);
  const moved = [...ids('O', 2, 21)];                                                       // O001 ถูกแก้เป็น 0 แล้วย้ายไปท้าย → O021 เลื่อนขึ้นมา
  const start = async () => { await seed(app.page); await open(app.page); await setQty(app.page, 'O001', '0'); expect((await read(app.page)).skus).toEqual(ids('O', 1, 20)); };

  await start(); await open(app.page);
  expect((await read(app.page)).skus, 'เปิดใหม่').toEqual(moved);
  // การวาดครั้งแรกตอนเปิดต้องเป็นลำดับใหม่แล้ว — ไม่ใช่วาดลำดับเก่าก่อนแล้วกระโดดเมื่อประวัติ/LOT โหลดเสร็จ (ผู้ใช้อาจเริ่มพิมพ์ไปแล้ว)
  await start();
  expect(await app.page.evaluate(() => { openAdjustDocPopup(); return [...document.querySelectorAll('#adjustDocBody tr')].map((tr) => tr.children[1].textContent.trim()); }), 'วาดครั้งแรก').toEqual(moved);
  await start(); await tab(app.page, 'irps'); await tab(app.page, 'ords');
  expect((await read(app.page)).skus, 'สลับแท็บ').toEqual(moved);
  await start(); await app.page.evaluate(() => setAdjErpFilter('all'));
  expect((await read(app.page)).skus, 'สลับตัวกรอง Report').toEqual(moved);

  // ยกเลิกช่องเลขที่เอกสาร / Cloud ล้ม → ตารางต้องเหมือนเดิมทุกแถว (ไม่มีอะไรถูกส่งออก)
  await start(); await click(app.page, 'adjExportTextBtn'); await app.page.evaluate(() => closeAdjDocNoModal());
  expect((await read(app.page)).skus, 'ยกเลิก').toEqual(ids('O', 1, 20));
  await app.page.evaluate(() => { window.__fail = 'offline'; });
  expect(await exportDoc(app.page, 'ORDSFAIL')).toBeNull();
  await app.page.evaluate(() => { window.__fail = null; closeAdjDocNoModal(); });
  expect((await read(app.page)).skus, 'Cloud ล้ม').toEqual(ids('O', 1, 20));

  // ส่งออกสำเร็จ: ไฟล์ = 19 แถวที่เห็นและไม่ใช่ 0 · แล้วแถว 0 ไปอยู่ท้ายตาราง หน้า 1 เต็มด้วยรายการถัดไป
  expect(await exportDoc(app.page, 'ORDSOK')).toEqual(ids('O', 2, 20));
  let v = await read(app.page);
  expect(v.skus, 'ส่งออกสำเร็จ').toEqual(ids('O', 21, 40));
  await click(app.page, 'adjPgLast');
  v = await read(app.page);
  expect(v.skus).toEqual([...ids('O', 41, 45), 'O001']);
  expect(v.nums).toEqual([21, 22, 23, 24, 25, 26]);                                         // ลำดับต่อเนื่องข้ามหน้า
  await closeApp(app);
});

test('★ หน้านี้มีแต่แถว 0 แต่แท็บยังมีของต้องส่ง: พิมพ์ 0 ครบทั้งหน้า / อยู่หน้าท้ายตาราง → จัดใหม่ กลับหน้า 1 บอกจำนวนที่เหลือ ไม่ส่งออกเอง · กดอีกครั้งจึงส่ง · หมดจริงค่อยบอกว่าไม่มี', async ({ browser }) => {
  const app = await bootBare(browser);
  const modalOpen = () => app.page.evaluate(() => document.getElementById('adjDocNoModal').style.display === 'flex');
  const press = () => click(app.page, 'adjExportTextBtn');
  const again = (n) => `หน้านี้มีแต่แถวที่แก้เป็น 0 — ยังเหลือที่ต้องส่ง ${n} รายการ กด Export Text อีกครั้ง`;

  // (ก) พิมพ์ 0 ครบทั้งหน้า 1 ในรวดเดียว (แถวยังไม่ย้าย) แล้วกด Export Text
  await seed(app.page); await open(app.page);
  for (const s of ids('O', 1, 20)) await setQty(app.page, s, '0');
  await press();
  expect(await modalOpen()).toBe(false);                                                    // ผู้ใช้ยังไม่เห็นแถวใหม่ → ห้ามเปิดช่องส่งออกให้เลย
  expect(await lastToast(app.page)).toBe(again(25));
  expect(await read(app.page)).toMatchObject({ page: 1, skus: ids('O', 21, 40), zero: [] });
  expect(await app.page.evaluate(() => window.__exports.length)).toBe(0);
  expect(await exportDoc(app.page, 'ORDSG1')).toEqual(ids('O', 21, 40));
  expect(await exportDoc(app.page, 'ORDSG2')).toEqual(ids('O', 41, 45));
  await press();                                                                            // หมดจริง
  expect(await lastToast(app.page)).toBe('ไม่มีรายการให้ Export ตามแท็บที่เลือก · ข้าม 20 (แก้เป็น 0)');

  // (ข) อยู่หน้าสุดท้ายที่มีแต่แถว 0 ขณะที่หน้าแรกๆ ยังไม่ได้ส่ง
  await seed(app.page, { zeros: ids('O', 1, 25) }); await open(app.page); await click(app.page, 'adjPgLast');
  expect((await read(app.page)).skus).toEqual(ids('O', 21, 25));
  await press();
  expect(await modalOpen()).toBe(false);
  expect(await lastToast(app.page)).toBe(again(20));
  expect(await read(app.page)).toMatchObject({ page: 1, skus: ids('O', 26, 45) });

  // (ค) ปิดสวิตช์ = ข้อความ/ตารางเดิม (ไม่กระโดดหน้า ไม่จัดใหม่)
  await seed(app.page, { on: false }); await open(app.page);
  for (const s of ids('O', 1, 20)) await setQty(app.page, s, '0');
  await press();
  expect(await lastToast(app.page)).toBe('ไม่มีรายการให้ Export ตามแท็บที่เลือก · หน้า 1/3 · ข้าม 20 (แก้เป็น 0)');
  expect((await read(app.page)).skus).toEqual(ids('O', 1, 20));
  await closeApp(app);
});

test('★ ผู้ใช้เผลอกด ถัดไป › หลังส่งออกทุกครั้ง → ไม่มีรายการไหนตกหล่น: ไม่บอกว่า "ไม่มีรายการ" จนกว่าจะครบจริง และพากลับไปหน้าที่ยังค้าง (มี/ไม่มีแถว 0)', async ({ browser }) => {
  const app = await bootBare(browser);
  const run = async (tag) => {
    const sent = [], said = [];
    for (let i = 1; i <= 40; i++) {
      const f = await exportDoc(app.page, `ORDS${tag}${i}`);
      if (f) { sent.push(...f); await click(app.page, 'adjPgNext'); continue; }              // ส่งแล้วไปหน้าถัดไปทันที = ข้าม 20 รายการที่เพิ่งเลื่อนขึ้นมา
      const t = await lastToast(app.page); said.push(t);
      if (t.startsWith('ไม่มีรายการให้ Export')) break;
    }
    return { sent, said };
  };
  // ต้องส่ง 85 + แถว 0 อีก 45 (กินเต็มหน้าได้เอง — หน้าที่ผู้ใช้เดินไปถึงมีแต่แถว 0 ขณะหน้าแรกๆ ยังค้าง)
  await seed(app.page, { nO: 130, zeros: ids('O', 1, 45) }); await open(app.page);
  let r = await run('A');
  expect([...r.sent].sort()).toEqual(ids('O', 46, 130));                                     // ครบ ไม่ซ้ำ ไม่ตก
  expect(r.said).toEqual([
    'หน้านี้มีแต่แถวที่แก้เป็น 0 — ยังเหลือที่ต้องส่ง 40 รายการ กด Export Text อีกครั้ง',
    'หน้านี้มีแต่แถวที่แก้เป็น 0 — ยังเหลือที่ต้องส่ง 20 รายการ กด Export Text อีกครั้ง',
    'ไม่มีรายการให้ Export ตามแท็บที่เลือก · ข้าม 20 (แก้เป็น 0)',
  ]);
  await seed(app.page); await open(app.page);                                                // ไม่มีแถว 0: หน้าหมดแล้วถอยกลับมาหน้าที่ยังมีเอง
  r = await run('B');
  expect([...r.sent].sort()).toEqual(ids('O', 1, 45));
  expect(r.said).toEqual(['ไม่มีรายการให้ Export ตามแท็บที่เลือก']);
  await closeApp(app);
});

test('แถวท้ายตาราง: ยังเห็นและคืนค่าได้ · คืนค่าแล้วอยู่ที่เดิม ส่งออกจากหน้านั้นได้ · เปิดใหม่แล้วกลับไปเรียงตามรหัส', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { zeros: ['O002', 'O010'] });
  await open(app.page);
  expect((await read(app.page)).skus).toEqual([...ids('O', 1, 1), ...ids('O', 3, 9), ...ids('O', 11, 22)]);
  await click(app.page, 'adjPgLast');
  const last = [...ids('O', 43, 45), 'O002', 'O010'];
  let v = await read(app.page);
  expect(v.skus).toEqual(last);
  expect(v.zero).toEqual(['O002', 'O010']);
  const links = () => app.page.locator('#adjustDocBody a', { hasText: 'คืนค่าที่นับ' });
  expect(await links().count()).toBe(2);

  await links().first().click();                                                            // คืนค่า O002 ด้วยปุ่มจริง
  v = await read(app.page);
  expect(v.skus).toEqual(last);                                                             // ไม่ขยับ — แถวถัดไป (O010) ไม่เลื่อนมาใต้เมาส์ให้กดพลาด
  expect(v.zero).toEqual(['O010']);
  expect(v.count).toBe('45 รายการ · แก้จำนวน 1 · ไม่ปรับสต็อก 1 (ท้ายตาราง)');                // คืนค่าแล้วไม่นับเป็น "ไม่ปรับสต็อก" แม้ยังอยู่ท้ายตาราง
  expect(await exportDoc(app.page, 'ORDSLAST')).toEqual([...ids('O', 43, 45), 'O002']);     // เห็นอะไรส่งออกอย่างนั้น (ยกเว้นแถว 0)

  await seed(app.page, { zeros: ['O002', 'O010'] });
  await open(app.page); await click(app.page, 'adjPgLast'); await links().first().click();
  await open(app.page);
  expect((await read(app.page)).skus).toEqual([...ids('O', 1, 9), ...ids('O', 11, 21)]);     // O002 กลับที่เดิม · O010 ยังอยู่ท้ายตาราง
  await closeApp(app);
});

test('ไม่เปลี่ยนอย่างอื่น: Excel · ปุ่มนับ 📦 · จำนวนแถว/ตัวเลข เท่าตอนปิดสวิตช์ · ORDS กับ IRPS แยกท้ายตารางของตัวเอง', async ({ browser }) => {
  const app = await bootBare(browser);
  const zeros = ['O001', 'O020', 'O045', 'I001', 'I004'];
  const all = async (on) => {
    await seed(app.page, { zeros, on });
    await app.page.evaluate(() => { const d = state.scanData.get('O007'); d.adjQty = 1; d.adjBase = -2; });
    await open(app.page);
    return app.page.evaluate(() => {
      const sheets = {}; const orig = XLSX.writeFile;
      XLSX.writeFile = (wb) => { const n = wb.SheetNames[0]; sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }); };
      try { for (const d of ['ords', 'irps']) { _adjDocFilter = d; exportAdjustDocExcel(); } } finally { XLSX.writeFile = orig; _adjDocFilter = 'ords'; }
      const rows = (d) => _adjustDocViewRows(d).rows;
      const key = (r) => [r.sku, r.qty, r.baseQty, r.edited];
      return { sheets, badge: _countAdjustDocItems(), set: Object.fromEntries(['ords', 'irps'].map((d) => [d, rows(d).map(key).sort()])), order: { ords: rows('ords').map((r) => r.sku), irps: rows('irps').map((r) => r.sku) } };
    });
  };
  const off = await all(false), on = await all(true);
  expect(on.sheets).toEqual(off.sheets);                                                    // ไฟล์ Excel เท่าเดิมทุกเซลล์ (แถว 0 ไม่เคยลงไฟล์)
  expect(on.sheets.ORDS.slice(1).map((r) => r[1])).toEqual(ids('O', 1, 45).filter((s) => !zeros.includes(s)));
  expect(on.badge).toBe(off.badge);
  expect(on.set).toEqual(off.set);                                                          // ชุดแถว/จำนวน/ฐาน/ธงแก้ เท่าเดิม — เปลี่ยนแค่ลำดับ
  expect(off.order).toEqual({ ords: ids('O', 1, 45), irps: ids('I', 1, 5) });
  expect(on.order.ords).toEqual([...ids('O', 2, 19), ...ids('O', 21, 44), 'O001', 'O020', 'O045']);
  expect(on.order.irps).toEqual(['I002', 'I003', 'I005', 'I001', 'I004']);
  await closeApp(app);
});

test('ค่าที่แก้หลุดเอง (ยอดระบบเปลี่ยน — เคส 900550) → เปิดใหม่แล้วกลับไปอยู่กับรายการที่ต้องส่ง ไม่จมอยู่ท้ายตาราง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { zeros: ['O003'] });
  // 🚫 ไม่มีของ: ผลต่างคิดจากยอดระบบสด — แก้เป็น 0 ไว้ตอนระบบ 3 (ขาด 3)
  await app.page.evaluate(() => {
    state.skuMap.get('O003').systemQty = 3;
    state.scanData.set('O003', { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', auditor: '', noStock: true, countedQty: 0, adjQty: 0, adjBase: -3, timestamp: '2026-09-20 09:00:00' });
  });
  await open(app.page);
  expect((await read(app.page)).skus).not.toContain('O003');                                // ยังเป็น 0 → ท้ายตาราง
  await app.page.evaluate(() => { state.skuMap.get('O003').systemQty = 2; });               // R01 เช้าถัดไป: ระบบเหลือ 2 → ขาด 2 → ค่าที่แก้ใช้ไม่ได้แล้ว
  await open(app.page);
  const v = await read(app.page);
  expect(v.skus.slice(0, 4)).toEqual(ids('O', 1, 4));                                       // กลับมาให้เห็นในหน้า 1 ก่อนถูกส่งออก
  expect(v.zero).toEqual([]);
  await closeApp(app);
});

test('ข้อความ: ท้ายตารางบอกจำนวนแถว 0 · tooltip Export Text บอกให้กดซ้ำที่หน้าเดิม · ไม่มีแถว 0/ปิดประวัติ = ข้อความเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  const title = () => app.page.evaluate(() => document.getElementById('adjExportTextBtn').title);
  await seed(app.page, { zeros: ['O002', 'O010'] });
  await open(app.page);
  expect((await read(app.page)).count).toBe('45 รายการ · แก้จำนวน 2 · ไม่ปรับสต็อก 2 (ท้ายตาราง)');
  await setQty(app.page, 'O001', '0');                                                      // เพิ่งพิมพ์ ยังไม่ย้าย → ยังไม่นับว่า "ท้ายตาราง"
  expect((await read(app.page)).count).toBe('45 รายการ · แก้จำนวน 3 · ไม่ปรับสต็อก 2 (ท้ายตาราง)');
  await open(app.page);
  expect((await read(app.page)).count).toBe('45 รายการ · แก้จำนวน 3 · ไม่ปรับสต็อก 3 (ท้ายตาราง)');
  await tab(app.page, 'irps');
  expect((await read(app.page)).count).toBe('5 รายการ');                                     // แท็บที่ไม่มีแถว 0 = เดิม

  await seed(app.page); await open(app.page);
  expect((await read(app.page)).count).toBe('45 รายการ');
  expect(await title()).toContain('แถวที่ 1–20 จาก 45');
  expect(await title()).toContain('กดซ้ำได้เลย ไม่ต้องเปลี่ยนหน้า');                                 // ส่งแล้วแถวหาย → เปลี่ยนหน้า = ข้ามรายการที่เลื่อนขึ้นมา
  expect(await title()).not.toContain('เปลี่ยนหน้าแล้วกดอีกครั้ง');
  // ปิดประวัติ: แถวไม่หายหลังส่งออก → ต้องเปลี่ยนหน้าเองเหมือนเดิม
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY = false; renderAdjustDocTable(true); });
  expect(await title()).toContain('เปลี่ยนหน้าแล้วกดอีกครั้งเพื่อ Export หน้าถัดไป');
  await closeApp(app);
});

test('WH ไม่เปลี่ยน (ค่า adjQty ที่หลุดมาไม่ถูกใช้) · ★ ทางถอย: ปิดสวิตช์ = ลำดับ/ข้อความเดิมทุกจุด แม้สลับระหว่างเปิดอยู่', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { branch: 'WH', role: 'supervisor', zeros: ['O002'] });
  await open(app.page);
  let v = await read(app.page);
  expect(v.skus).toEqual(ids('O', 1, 20));
  expect(v.count).toBe('45 รายการ');

  await seed(app.page, { zeros: ['O002', 'O010'], on: false });
  await open(app.page);
  v = await read(app.page);
  expect(v.skus).toEqual(ids('O', 1, 20));
  expect(v.count).toBe('45 รายการ · แก้จำนวน 2');
  // เปิด → ปิดกลางทาง: กลับลำดับเดิมทันทีที่วาดใหม่ (ไม่ค้างของที่จัดไว้)
  await app.page.evaluate(() => { ADJUST_DOC_ZERO_LAST = true; }); await open(app.page);
  expect((await read(app.page)).skus).not.toContain('O002');
  await app.page.evaluate(() => { ADJUST_DOC_ZERO_LAST = false; renderAdjustDocTable(true); });
  v = await read(app.page);
  expect(v.skus).toEqual(ids('O', 1, 20));
  expect(v.count).toBe('45 รายการ · แก้จำนวน 2');
  await closeApp(app);
});
