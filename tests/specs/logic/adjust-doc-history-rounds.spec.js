// 🗂️ ประวัติปรับปรุงข้ามรอบนับ (27 ธ.ค. 2026 · ผู้ใช้สั่ง) — สวิตช์ ADJUST_DOC_HISTORY_ARCHIVE · สาขายาเท่านั้น
//   {branch}_adjhist    = ของรอบนี้เหมือนเดิม (ตัวตัดสินซ่อนแถว/การ์ด R02.102/↩)
//   {branch}_adjarchive = สำเนาสะสมทุกรอบ เขียนใน transaction เดียวกัน · ปุ่ม "รอบนี้ / ทั้งหมด" ในป็อปอัพประวัติ
// ที่ตรึง: ★ เริ่มรอบใหม่แล้วของเก่ายังดูได้ (อ่านอย่างเดียว) · ★ ของรอบก่อนต้องไม่ซ่อนแถวของรอบใหม่ · ★ เครื่องรุ่นเก่าเขียนทับ _adjhist แล้วของสะสมไม่หาย
//          ↩ เอาออกทั้งสองเอกสาร · เพดานขนาด · อ่านไม่ออก = ไม่ทับ · เขียนล้ม = ไม่เปลี่ยนอะไร · สวิตช์ปิด/WH = ไม่แตะ _adjarchive
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const R1 = '2026-09-20T00:00:00.000Z';   // รอบก่อน
const R2 = '2026-10-20T00:00:00.000Z';   // รอบใหม่ (หลังกด "เริ่มนับใหม่")
const MAIN = 'stock_sessions/SRC_adjhist';
const ARCH = 'stock_sessions/SRC_adjarchive';

// 3 แถว ORDS (ระบบ 10 · นับ 8) + fake Firestore ที่เขียนได้หลายเอกสารต่อ transaction และ "อ่านหลังเขียน = error" เหมือนของจริง
async function seed(page, { branch = 'SRC', role = 'pharmacist' } = {}) {
  await page.evaluate(({ branch, role, epoch }) => {
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = epoch;
    ADJUST_DOC_PAGE_SIZE = 20; _branchScanPaused = false; _adjDocFilter = 'ords'; _adjDocPage = 1; _adjLoading = false;
    _adjHist = null; _adjHistAll = null; _adjHistScope = 'round'; _adjHistExpanded.clear(); _adjHistUndoArm = ''; _adjErp = null; _adjErpFilter = 'all';
    _lotMap.clear(); _lotSelected.clear(); _priceMap.clear();
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); scanListMap.clear();
    for (const sku of ['O001', 'O002', 'O003']) {
      state.skuMap.set(sku, { sku, productName: 'สินค้า ' + sku, unitPrice: 20, systemQty: 10, negSys: false, barcodes: [], isDel: false });
      state.skuDirectMap.set(sku, { barcode: 'B' + sku, unitName: 'เม็ด' });
      state.scanData.set(sku, { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', auditor: '', countedQty: 8,
        timestamp: '2026-09-20 09:00:00', firstScanAt: '2026-09-20 09:00:00', scannedBy: 'Asst', directAdj: true, effectiveQty: 8, systemQty: 10 });
    }
    _markSkuDirty = () => {};
    window.__toasts = []; toast = (m) => { window.__toasts.push(String(m)); };
    _refreshAdjMaster = async () => {};
    window.__downloads = []; URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
    window.__store = {}; window.__fail = null; window.__getFail = ''; window.__reads = [];
    const read = (p) => { window.__reads.push(p); const d = window.__store[p]; return { exists: !!d, data: () => d }; };
    const doc = (p) => ({ path: p, get: async () => { if (window.__getFail && p.endsWith(window.__getFail)) throw new Error('offline'); return read(p); } });
    _db = {
      collection: (c) => ({ doc: (id) => doc(c + '/' + id) }),
      runTransaction: async (fn) => {
        if (window.__fail) throw new Error(window.__fail);
        const pending = [];
        await fn({
          get: async (r) => { if (pending.length) throw new Error('Firestore transactions require all reads to be executed before all writes.'); return read(r.path); },
          set: (r, data) => pending.push([r.path, data]),
        });
        for (const [p, data] of pending) window.__store[p] = { ...data };
      },
    };
    document.getElementById('adjustDocPopupOverlay').style.display = 'flex';
    document.getElementById('adjHistPopupOverlay').style.display = 'none';
    document.getElementById('adjDocNoModal').style.display = 'none';
  }, { branch, role, epoch: R1 });
}

const exportAs = (page, no) => page.evaluate(async (no) => {
  document.getElementById('adjExportTextBtn').click();
  const i = document.getElementById('adjDocNoInput'); i.value = no; i.dispatchEvent(new Event('input', { bubbles: true }));
  await confirmAdjDocNo();
}, no);
const newRound = (page, epoch = R2) => page.evaluate((e) => { _countResetAt = e; renderAdjustDocTable(true); updateAdjustDocCount(); }, epoch);
const openHist = async (page) => {
  await page.evaluate(() => openAdjHistPopup());
  await page.waitForFunction(() => _adjHistAll !== null, null, { timeout: 5000, polling: 50 });
};
const scope = (page, s) => page.evaluate((s) => document.querySelector(`#adjHistScope button[data-scope="${s}"]`).click(), s);
const tableSkus = (page) => page.evaluate(() => [...document.querySelectorAll('#adjustDocBody tr')].filter((tr) => tr.children.length > 1).map((tr) => tr.children[1].textContent.trim()));
// สิ่งที่เห็นในป็อปอัพประวัติ: หัวรอบ = '## …' · เอกสาร = 'เลขที่|status|จำนวนปุ่ม' · แถวอื่น = ข้อความ
const view = (page) => page.evaluate(() => {
  const box = document.getElementById('adjHistScope');
  return {
    chips: box.style.display === 'none' ? null : [...box.querySelectorAll('button')].map((b) => b.textContent + (b.classList.contains('active') ? ' *' : '')),
    count: document.getElementById('adjHistRowCount').textContent,
    lines: [...document.querySelectorAll('#adjHistBody > tr')].map((tr) => (tr.classList.contains('adj-hist-round') ? '## ' + tr.textContent.trim()
      : tr.dataset.no ? `${tr.dataset.no}|${tr.children[5].textContent.trim()}|${tr.querySelectorAll('button').length}`
        : tr.textContent.trim())),
  };
});
// {epoch: [เลขที่เอกสาร]} ของเอกสารสะสม · ประวัติหลัก = {epoch, nos}
const archive = (page, key = ARCH) => page.evaluate((k) => {
  const d = window.__store[k]; if (!d) return null;
  return Object.fromEntries(Object.entries(JSON.parse(d.rounds_json)).map(([r, es]) => [r, es.map((e) => e.no)]));
}, key);
const main = (page, key = MAIN) => page.evaluate((k) => {
  const d = window.__store[k]; return d && { epoch: d.countResetAt, nos: JSON.parse(d.entries_json).map((e) => e.no) };
}, key);
const entry = (no, sku = 'O001', extra = {}) => ({ no, dir: 'ords', at: '2026-09-21T03:00:00.000Z', by: 'Old', rows: [[sku, 2, 2, null, '', '']], ...extra });
const putMain = (page, epoch, entries, key = MAIN) => page.evaluate(({ key, epoch, entries }) => {
  window.__store[key] = { countResetAt: epoch, entries_json: JSON.stringify(entries), updatedBy: 'Old' };
}, { key, epoch, entries });
const putArchive = (page, rounds) => page.evaluate(({ k, rounds }) => { window.__store[k] = { rounds_json: JSON.stringify(rounds) }; }, { k: ARCH, rounds });

test('ค่าที่ส่งมอบ: ADJUST_DOC_HISTORY_ARCHIVE=true · ปุ่ม รอบนี้/ทั้งหมด อยู่ในป็อปอัพประวัติ และไม่ใช้คลาสชิปของใบ 📦', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => ADJUST_DOC_HISTORY_ARCHIVE)).toBe(true);
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#adjHistPopupCard #adjHistScope button')].map((b) => [b.dataset.scope, b.className]))).toEqual([['round', 'adj-hist-chip active'], ['all', 'adj-hist-chip']]);
  await closeApp(app);
});

test('★ เริ่มรอบใหม่: "รอบนี้" ว่าง · "ทั้งหมด" ยังเห็นของรอบก่อน (อ่านอย่างเดียว) · แถวบนใบ 📦 ของรอบใหม่ไม่ถูกของเก่าซ่อน · ส่งออกรอบใหม่แล้วของเก่าไม่หาย', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await app.page.evaluate(() => renderAdjustDocTable(true));
  await exportAs(app.page, 'ORDSOLD1');
  expect(await main(app.page)).toEqual({ epoch: R1, nos: ['ORDSOLD1'] });
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDSOLD1'] });
  expect(await tableSkus(app.page)).toEqual([]);

  await newRound(app.page);
  expect(await tableSkus(app.page)).toEqual(['O001', 'O002', 'O003']);       // ประวัติรอบก่อนไม่ซ่อนแถว
  expect(await app.page.evaluate(() => _adjHistEntries())).toEqual([]);       // ตรรกะเดิมเห็นเฉพาะรอบนี้
  await openHist(app.page);
  expect(await view(app.page)).toEqual({ chips: ['รอบนี้ (0) *', 'ทั้งหมด (1)'], count: '0 เอกสาร',
    lines: ['ยังไม่มีประวัติ — Export Text แล้วกรอกเลขที่เอกสาร รายการจะย้ายมาที่นี่ประวัติรอบก่อนอยู่ที่ปุ่ม "ทั้งหมด"'] });

  await scope(app.page, 'all');
  expect(await view(app.page)).toEqual({ chips: ['รอบนี้ (0)', 'ทั้งหมด (1) *'], count: '1 เอกสาร · 1 รอบ',
    lines: [expect.stringMatching(/^## เริ่มนับ \d{2}\/09\/2026 \d{2}:\d{2} · 1 เอกสาร$/), 'ORDSOLD1|—|0'] });   // ไม่มีปุ่ม ↩ · ไม่อ้างว่า "ยังไม่เข้า"
  // กดดูรายการของรอบก่อนได้
  await app.page.evaluate(() => document.querySelector('#adjHistBody tr[data-no="ORDSOLD1"]').click());
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#adjHistBody table tbody tr')].map((tr) => [tr.children[1].childNodes[0].textContent, tr.children[4].textContent]))).toEqual([['O001', '2'], ['O002', '2'], ['O003', '2']]);

  await app.page.evaluate(() => document.querySelector('#adjHistBody tr[data-no="ORDSOLD1"]').click());   // พับกลับ
  // ส่งออกในรอบใหม่ → ประวัติหลักเหลือเฉพาะรอบใหม่ · สะสมมีครบสองรอบ
  await app.page.evaluate(() => { document.getElementById('adjHistPopupOverlay').style.display = 'none'; });
  await exportAs(app.page, 'ORDSNEW1');
  expect(await main(app.page)).toEqual({ epoch: R2, nos: ['ORDSNEW1'] });
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDSOLD1'], [R2]: ['ORDSNEW1'] });
  await openHist(app.page);
  expect((await view(app.page)).chips).toEqual(['รอบนี้ (1) *', 'ทั้งหมด (2)']);   // เปิดใหม่ = กลับมาที่ "รอบนี้"
  expect((await view(app.page)).lines).toEqual(['ORDSNEW1|ยังไม่ตรวจ|2']);   // รอบนี้มีปุ่ม ✏️ แก้เลข + ↩ คืนรายการ
  await scope(app.page, 'all');
  expect(await view(app.page)).toMatchObject({ count: '2 เอกสาร · 2 รอบ',
    lines: [expect.stringMatching(/^## รอบนี้ · เริ่มนับ \d{2}\/10\/2026/), 'ORDSNEW1|ยังไม่ตรวจ|2', expect.stringMatching(/^## เริ่มนับ \d{2}\/09\/2026/), 'ORDSOLD1|—|0'] });
  await closeApp(app);
});

test('★ ประวัติรอบก่อนที่ยังไม่เคยเข้าสะสม (เขียนก่อนมีฟีเจอร์ / เครื่องรุ่นเก่า): เห็นใน "ทั้งหมด" ทันที และถูกเก็บก่อนโดนเขียนทับ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await putMain(app.page, R1, [entry('ORDSPRE1'), entry('ORDSPRE2', 'O002', { src: 'erp', file: 'a.csv' })]);
  await newRound(app.page);
  await app.page.evaluate(() => _loadAdjHistFromCloud());
  await openHist(app.page);
  await scope(app.page, 'all');
  expect((await view(app.page)).lines.slice(1)).toEqual(['ORDSPRE2|เข้าระบบแล้ว|0', 'ORDSPRE1|—|0']);
  expect(await archive(app.page)).toBeNull();                                 // แค่ดู ไม่เขียน
  await app.page.evaluate(() => { document.getElementById('adjHistPopupOverlay').style.display = 'none'; });
  await exportAs(app.page, 'ORDSNEW1');
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDSPRE1', 'ORDSPRE2'], [R2]: ['ORDSNEW1'] });
  expect(await app.page.evaluate((k) => JSON.parse(window.__store[k].rounds_json)['2026-09-20T00:00:00.000Z'][1].src, ARCH)).toBe('erp');   // ธงใบนำเข้าไม่หาย
  await closeApp(app);
});

test('★ เครื่องรุ่นเก่าเขียนทับประวัติหลัก (ไม่รู้จัก _adjarchive) → ของสะสมยังอยู่ และไม่ซ่อนแถวของรอบใหม่', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await exportAs(app.page, 'ORDSOLD1');
  await putMain(app.page, R2, [entry('ORDSLEGACY', 'O003')]);                  // รุ่นเก่า Export ในรอบใหม่ = set() ทั้งใบ
  await newRound(app.page);
  await app.page.evaluate(() => _loadAdjHistFromCloud());
  expect(await tableSkus(app.page)).toEqual(['O001', 'O002']);                 // ซ่อนเฉพาะ O003 ของรอบใหม่
  await exportAs(app.page, 'ORDSNEW1');
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDSOLD1'], [R2]: ['ORDSLEGACY', 'ORDSNEW1'] });

  // รุ่นเก่าเขียนทับ "ในรอบเดียวกัน" จนเอกสารหายจากประวัติหลัก: สะสมไม่ทิ้ง · แต่ "รอบนี้" ยังยึดประวัติหลัก (ตัวตัดสินแถวบนใบ)
  await putMain(app.page, R2, [entry('ORDSLEGACY2', 'O002')]);
  await app.page.evaluate(() => _loadAdjHistFromCloud());
  await exportAs(app.page, 'ORDSNEW2');
  expect((await archive(app.page))[R2]).toEqual(['ORDSLEGACY', 'ORDSNEW1', 'ORDSLEGACY2', 'ORDSNEW2']);
  await openHist(app.page);
  await scope(app.page, 'all');
  expect((await view(app.page)).lines.filter((l) => !l.startsWith('##')).map((l) => l.split('|')[0]).sort()).toEqual(['ORDSLEGACY2', 'ORDSNEW2', 'ORDSOLD1']);
  await closeApp(app);
});

test('↩ คืนรายการของรอบนี้ = เอาออกจากทั้งสองเอกสาร · นำเข้า Report ก็เข้าสะสม · เลขที่เดียวกันคนละรอบแยกกันได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await putArchive(app.page, { [R1]: [entry('ORDS77', 'O003')] });             // เลขเดียวกันเคยใช้ในรอบก่อน
  await newRound(app.page);
  await exportAs(app.page, 'ORDS77');                                          // ไม่บล็อก (ตรวจเลขซ้ำเฉพาะรอบนี้เหมือนเดิม)
  expect(await main(app.page)).toEqual({ epoch: R2, nos: ['ORDS77'] });
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDS77'], [R2]: ['ORDS77'] });
  await openHist(app.page);
  await scope(app.page, 'all');
  expect((await view(app.page)).lines.filter((l) => !l.startsWith('##'))).toEqual(['ORDS77|ยังไม่ตรวจ|2', 'ORDS77|—|0']);
  await app.page.evaluate(() => document.querySelectorAll('#adjHistBody tr[data-no="ORDS77"]')[1].click());   // ขยายของรอบก่อน → ของรอบนี้ต้องไม่ขยายตาม
  expect(await app.page.evaluate(() => [...document.querySelectorAll('#adjHistBody > tr[data-no]')].map((tr) => tr.children[0].textContent.trim()[0]))).toEqual(['▸', '▾']);

  // นำเข้าจาก Report → เข้าสะสมด้วย
  await app.page.evaluate(async (e) => { await _adjHistImportSave([e], 'SRC', _countResetAt, 'Pharm'); }, entry('ORDSIMP', 'O001', { src: 'erp' }));
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDS77'], [R2]: ['ORDS77', 'ORDSIMP'] });

  // ↩ ของรอบนี้: หายจากทั้งคู่ · ของรอบก่อนเลขเดียวกันไม่ถูกแตะ
  await app.page.evaluate(async () => { await undoAdjHistEntry('ORDS77'); });
  expect(await main(app.page)).toEqual({ epoch: R2, nos: ['ORDSIMP'] });
  expect(await archive(app.page)).toEqual({ [R1]: ['ORDS77'], [R2]: ['ORDSIMP'] });
  await closeApp(app);
});

test('สะสมใกล้เพดาน → ตัดรอบเก่าสุดก่อนและแจ้ง · ไม่ตัดรอบที่กำลังเขียน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  // 3 รอบเก่า รอบละ ~300 KB (รวมเกิน 800 KB)
  await app.page.evaluate((k) => {
    const rows = Array.from({ length: 5000 }, (_, i) => ['SKU' + String(100000 + i), 1, 1, 100, 'LOT-ABCDE', '01/01/2570', '8850000000000']);
    const rounds = {};
    for (const m of ['06', '07', '08']) rounds[`2026-${m}-01T00:00:00.000Z`] = [{ no: 'ORDS' + m, dir: 'ords', at: `2026-${m}-02T00:00:00.000Z`, by: 'x', rows }];
    window.__store[k] = { rounds_json: JSON.stringify(rounds) };
  }, ARCH);
  await exportAs(app.page, 'ORDSNEW1');
  expect(Object.keys(await archive(app.page)).map((k) => k.slice(0, 7))).toEqual(['2026-07', '2026-08', '2026-09']);
  expect(await app.page.evaluate((k) => _sessionBlobBytes(window.__store[k].rounds_json), ARCH)).toBeLessThan(800 * 1024);
  expect((await app.page.evaluate(() => window.__toasts)).filter((t) => t.includes('ตัดรอบเก่าสุด'))).toEqual(['⚠️ ประวัติใกล้เต็ม — ตัดรอบเก่าสุด 1 รอบออก']);
  await closeApp(app);
});

test('อ่านของสะสมเดิมไม่ออก = ไม่เขียนทับ (Export ยังทำได้) · โหลดไม่ได้ = บอกในป็อปอัพ · เขียนล้ม = ไม่เปลี่ยนทั้งสองเอกสาร', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await app.page.evaluate((k) => { window.__store[k] = { rounds_json: '{เสีย' }; }, ARCH);
  await exportAs(app.page, 'ORDSA');
  expect(await main(app.page)).toEqual({ epoch: R1, nos: ['ORDSA'] });
  expect(await app.page.evaluate((k) => window.__store[k].rounds_json, ARCH)).toBe('{เสีย');
  await openHist(app.page);
  await scope(app.page, 'all');
  expect((await view(app.page)).lines[0]).toBe('⚠️ โหลดประวัติรอบก่อนไม่ได้ — ปิดหน้าต่างแล้วเปิดใหม่');
  expect((await view(app.page)).chips[1]).toBe('ทั้งหมด *');                    // ไม่โชว์จำนวนที่ไม่ครบ

  // เน็ตล้มตอนอ่าน
  await seed(app.page);
  await app.page.evaluate(() => { window.__getFail = '_adjarchive'; });
  await openHist(app.page);
  await scope(app.page, 'all');
  expect((await view(app.page)).lines[0]).toBe('⚠️ โหลดประวัติรอบก่อนไม่ได้ — ปิดหน้าต่างแล้วเปิดใหม่');

  // transaction ล้ม
  await seed(app.page);
  await app.page.evaluate(() => { window.__fail = 'unavailable'; });
  await exportAs(app.page, 'ORDSB');
  expect(await app.page.evaluate(() => [Object.keys(window.__store), window.__downloads.length])).toEqual([[], 0]);
  await closeApp(app);
});

test('★ ทางถอย/ขอบเขต: สวิตช์ปิด และ WH = ไม่มีปุ่ม ไม่อ่าน/เขียน _adjarchive (เส้นทางเดิม)', async ({ browser }) => {
  const app = await bootBare(browser);
  for (const c of [{ branch: 'SRC', on: false }, { branch: 'WH', role: 'supervisor', on: true }]) {
    await seed(app.page, c);
    await app.page.evaluate(({ on, wh }) => {
      ADJUST_DOC_HISTORY_ARCHIVE = on;
      if (wh) for (const sd of state.scanData.values()) { sd.directAdj = false; sd.recheckQty = 8; }   // WH คิดผลต่างจากยอดรีเช็ค
      renderAdjustDocTable(true);
    }, { on: c.on, wh: c.branch === 'WH' });
    await exportAs(app.page, 'ORDSX');
    await app.page.evaluate(() => openAdjHistPopup());
    const v = await view(app.page);
    expect(v.chips, c.branch).toBeNull();
    expect(v.lines, c.branch).toEqual(['ORDSX|ยังไม่ตรวจ|2']);
    expect(await app.page.evaluate(() => [Object.keys(window.__store), window.__reads.filter((r) => r.includes('_adjarchive'))]), c.branch).toEqual([[`stock_sessions/${c.branch}_adjhist`], []]);
    await app.page.evaluate(() => { ADJUST_DOC_HISTORY_ARCHIVE = true; });
  }
  await closeApp(app);
});
