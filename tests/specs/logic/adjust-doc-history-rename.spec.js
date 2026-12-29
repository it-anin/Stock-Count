// ✏️ แก้เลขที่เอกสารใน 🗂️ ประวัติปรับปรุง (29 ธ.ค. 2026 · ผู้ใช้สั่ง) — สวิตช์ ADJUST_DOC_HISTORY_RENAME
//   เคสจริง: ยกเลิกใบใน ProMaxx แล้วนำเข้าไฟล์เดิมใหม่ → ได้เลขใหม่ รายการเหมือนเดิม · แก้เลขในประวัติเพื่อเทียบกับ R02.102 ได้
// ที่ตรึง: ★ แก้แค่เลข (รายการ/แถวที่ซ่อน/ป้ายปุ่ม 📦 ไม่เปลี่ยน) · ★ เลขเดิม+คนแก้+เวลาเก็บไว้และไม่หายเมื่อเขียนประวัติครั้งถัดไป
//          ★ เทียบกับ R02.102 สดๆ ไม่บล็อก · บันทึกแบบ atomic (ล้ม = ไม่เปลี่ยน) · สองเครื่อง/รอบเปลี่ยนไม่ทับของกัน · เฉพาะใบ Export จากแอปรอบนี้
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const EPOCH = '2026-09-20T00:00:00.000Z';
const OLD_EPOCH = '2026-08-20T00:00:00.000Z';
const MAIN = 'stock_sessions/SRC_adjhist';
const ARCH = 'stock_sessions/SRC_adjarchive';
const ERP = 'stock_sessions/SRC_adjerp';
const AT = '2026-09-21T03:00:00.000Z';
const A_NO = 'ORDSBY001261200055';   // ใบที่จะถูกแก้เลข
const NEW_NO = 'ORDSBY001261200060';
const B_NO = 'ORDSBY001261200056';

const row = (sku, qty = 2) => [sku, qty, qty, null, '', '', 'B' + sku];
const entry = (no, skus, extra = {}) => ({ no, dir: 'ords', at: AT, by: 'Old', rows: skus.map((s) => row(s)), ...extra });
const ENTRIES = () => [entry(A_NO, ['O001', 'O002', 'O003']), entry(B_NO, ['O004'])];

// 5 แถว ORDS (ระบบ 10 · นับ 8) · fake Firestore เขียนหลายเอกสารต่อ transaction ได้ (ประวัติ + สะสม) และ "อ่านหลังเขียน = error" เหมือนของจริง
async function seed(page, { branch = 'SRC', role = 'pharmacist', entries = ENTRIES() } = {}) {
  await page.evaluate(({ branch, role, entries, epoch }) => {
    ADJUST_DOC_PAGE_SIZE = 20; ADJUST_DOC_HISTORY = true; ADJUST_DOC_HISTORY_ARCHIVE = true; ADJUST_DOC_HISTORY_LINE_CHECK = true; ADJUST_DOC_HISTORY_RENAME = true;
    ADJUST_DOC_ERP_CHECK = true; ADJ_ERP_WH = true; ADJUST_DOC_EXPORT_BARCODE = true;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = epoch;
    _branchScanPaused = false; _adjDocFilter = 'ords'; _adjDocPage = 1; _adjLoading = false;
    _adjHist = null; _adjHistAll = null; _adjHistReadToken++; _adjHistScope = 'round'; _adjHistBusy = false; _adjHistRenameCur = null;
    _adjHistExpanded.clear(); _adjHistResent.clear(); _adjHistUndoArm = ''; _adjHistResendArm = ''; _adjErp = null; _adjErpFilter = 'all';
    _lotMap.clear(); _lotSelected.clear(); _priceMap.clear();
    state.skuMap.clear(); state.scanData.clear(); state.skuDirectMap.clear(); state.barcodeMap.clear(); scanListMap.clear();
    for (const sku of ['O001', 'O002', 'O003', 'O004', 'O005']) {
      state.skuMap.set(sku, { sku, productName: 'สินค้า ' + sku, unitPrice: 20, systemQty: 10, negSys: false, barcodes: [{ barcode: 'B' + sku, unitMultiplier: 1 }], isDel: false });
      state.skuDirectMap.set(sku, { barcode: 'B' + sku, unitName: 'เม็ด' });
      state.barcodeMap.set('B' + sku, sku);
      state.scanData.set(sku, { status: 'stock_adjustment', auditStatus: 'stock_adjustment', initialStatus: 'stock_adjustment', auditor: '', countedQty: 8,
        timestamp: '2026-09-20 09:00:00', firstScanAt: '2026-09-20 09:00:00', scannedBy: 'Asst', directAdj: true, effectiveQty: 8, systemQty: 10 });
    }
    _markSkuDirty = () => {};
    window.__toasts = []; toast = (m, k) => { window.__toasts.push((k || 'info') + '|' + m); };
    _refreshAdjMaster = async () => {};
    window.__downloads = []; URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
    window.__store = {}; window.__fail = null; window.__writes = []; window.__gate = null;
    const read = (p) => { const d = window.__store[p]; return { exists: !!d, data: () => d }; };
    window.__getGate = null;
    const doc = (p) => ({ path: p, get: async () => { const snap = read(p); if (window.__getGate) await window.__getGate; return snap; } });
    _db = {
      collection: (c) => ({ doc: (id) => doc(c + '/' + id) }),
      runTransaction: async (fn) => {
        if (window.__gate) await window.__gate;
        if (window.__fail) throw new Error(window.__fail);
        const pending = [];
        await fn({
          get: async (r) => { if (pending.length) throw new Error('Firestore transactions require all reads to be executed before all writes.'); return read(r.path); },
          set: (r, data) => pending.push([r.path, data]),
        });
        for (const [p, data] of pending) { window.__store[p] = { ...data }; window.__writes.push(p); }
      },
    };
    window.__store['stock_sessions/' + branch + '_adjhist'] = { countResetAt: epoch, updatedBy: 'Old', entries_json: JSON.stringify(entries) };
    window.__store['stock_sessions/' + branch + '_adjarchive'] = { rounds_json: JSON.stringify({ [epoch]: entries }) };
    for (const id of ['branchModal', 'pinModal', 'employeeModal']) document.getElementById(id).style.display = 'none';   // bootBare ค้างหน้าเลือกสาขา (พื้นขาวทึบบังการคลิกจริง)
    document.getElementById('adjustDocPopupOverlay').style.display = 'flex';
    document.getElementById('adjHistPopupOverlay').style.display = 'none';
    document.getElementById('adjHistRenameModal').style.display = 'none';
    document.getElementById('adjDocNoModal').style.display = 'none';
  }, { branch, role, entries, epoch: EPOCH });
  await page.evaluate(async () => { await _loadAdjHistFromCloud(); renderAdjustDocTable(true); updateAdjustDocCount(); });
}
// รายงาน R02.102 ที่แนบ (เก็บบน "cloud" — เปิดป็อปอัพแล้วแอปอ่านกลับมาเอง)
const putReport = (page, docs, cover = { ORDS: { fromDay: '2026-09-20', toAt: '2026-09-25 18:00' } }, epoch = EPOCH) => page.evaluate(({ k, docs, cover, epoch }) => {
  window.__store[k] = { countResetAt: epoch, docs_json: JSON.stringify(docs), cover_json: JSON.stringify(cover), updatedBy: 'Pharm' };
}, { k: ERP, docs, cover, epoch });
const erpDoc = (no, items, extra = {}) => ({ no, type: no.startsWith('IRPS') ? 'IRPS' : 'ORDS', day: '2026-09-21', at: '2026-09-21 14:00', items, ...extra });
const FULL = { O001: 2, O002: 2, O003: 2 };

const openHist = async (page) => {
  await page.evaluate(() => openAdjHistPopup());
  await page.waitForFunction(() => document.getElementById('adjHistPopupOverlay').style.display === 'flex' && _adjHistAll !== null, null, { timeout: 5000, polling: 50 });
};
const editBtn = (page, no) => page.locator(`#adjHistBody > tr[data-no="${no}"] button`, { hasText: 'แก้เลข' });
const openRename = async (page, no = A_NO) => { await editBtn(page, no).click(); await page.waitForFunction(() => document.getElementById('adjHistRenameModal').style.display === 'flex', null, { timeout: 5000, polling: 50 }); };
const type = (page, v) => page.evaluate((v) => { const i = document.getElementById('adjHistRenameInput'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const save = (page) => page.evaluate(async () => { await confirmAdjHistRename(); });
const modal = (page) => page.evaluate(() => {
  const m = document.getElementById('adjHistRenameModal'), rep = document.getElementById('adjHistRenameReport'), err = document.getElementById('adjHistRenameErr');
  const ok = document.getElementById('adjHistRenameOk');
  return { open: m.style.display === 'flex', summary: document.getElementById('adjHistRenameSummary').textContent, value: document.getElementById('adjHistRenameInput').value,
    err: err.textContent, errColor: err.style.color, report: rep.textContent, reportColor: rep.style.color, ok: ok.textContent, okDisabled: ok.disabled };
});
const doc = (page, key) => page.evaluate((k) => { const d = window.__store[k]; if (!d) return null; return d.entries_json ? { epoch: d.countResetAt, by: d.updatedBy, entries: JSON.parse(d.entries_json) } : JSON.parse(d.rounds_json); }, key);
const nos = async (page) => (await doc(page, MAIN)).entries.map((e) => e.no);
const writes = (page) => page.evaluate(() => window.__writes.slice());
const toasts = (page) => page.evaluate(() => window.__toasts.slice());
const tableSkus = (page) => page.evaluate(() => [...document.querySelectorAll('#adjustDocBody tr')].filter((tr) => tr.children.length > 1).map((tr) => tr.children[1].textContent.trim()));
const badge = (page) => page.evaluate(() => document.getElementById('adjustDocCount').textContent);
// แถวในป็อปอัพประวัติ: [เลขที่+บรรทัด "เดิม…", status, ปุ่ม]
const rows = (page) => page.evaluate(() => [...document.querySelectorAll('#adjHistBody > tr[data-no]')].map((tr) => ({
  no: tr.dataset.no,
  cell: tr.children[0].innerText.replace(/\n+/g, ' | ').trim(),
  status: tr.children[5].textContent.trim(),
  buttons: [...tr.querySelectorAll('button')].map((b) => b.textContent),
})));

test('ค่าที่ส่งมอบ: ADJUST_DOC_HISTORY_RENAME=true · หน้าต่างแก้เลขมีครบใน DOM · ปุ่มบันทึกเรียก confirmAdjHistRename', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => ADJUST_DOC_HISTORY_RENAME)).toBe(true);
  expect(await app.page.evaluate(() => ['adjHistRenameModal', 'adjHistRenameCard', 'adjHistRenameSummary', 'adjHistRenameInput', 'adjHistRenameErr', 'adjHistRenameReport', 'adjHistRenameOk'].map((id) => !!document.getElementById(id)))).toEqual(Array(7).fill(true));
  expect(await app.page.evaluate(() => document.getElementById('adjHistRenameOk').getAttribute('onclick'))).toBe('confirmAdjHistRename()');
  await closeApp(app);
});

test('ปุ่ม ✏️ แก้เลข: เฉพาะใบที่ Export จากแอปของรอบนี้ — ใบ 📥 นำเข้า/รอบก่อน/สวิตช์ปิด ไม่มี', async ({ browser }) => {
  const app = await bootBare(browser);
  const old = [{ no: 'ORDSBY001261200001', by: 'Old', at: AT }];
  await seed(app.page, { entries: [...ENTRIES().map((e) => (e.no === B_NO ? { ...e, prev: old } : e)), entry('IRPSBY001261200099', ['O005'], { dir: 'irps', src: 'erp', file: 'a.csv' })] });
  await openHist(app.page);
  expect((await rows(app.page)).find((r) => r.no === B_NO).cell).toContain('เดิม ORDSBY001261200001');
  expect((await rows(app.page)).map((r) => [r.no, r.buttons])).toEqual([
    ['IRPSBY001261200099', ['🗑 ลบ']], [B_NO, ['✏️ แก้เลข', '↩ คืนรายการ']], [A_NO, ['✏️ แก้เลข', '↩ คืนรายการ']]]);
  // ใบนำเข้า: เรียกฟังก์ชันตรงก็ไม่เปิด
  await app.page.evaluate(() => openAdjHistRenameModal('IRPSBY001261200099'));
  expect((await modal(app.page)).open).toBe(false);
  // รอบก่อน (ดูอย่างเดียว)
  await app.page.evaluate(({ k, rounds }) => { window.__store[k] = { rounds_json: JSON.stringify(rounds) }; }, { k: ARCH, rounds: { [EPOCH]: ENTRIES(), [OLD_EPOCH]: [entry('ORDSBY001261100001', ['O001'], { at: '2026-08-21T03:00:00.000Z' })] } });
  await app.page.evaluate(async () => { await _loadAdjHistAll(); setAdjHistScope('all'); });
  expect((await rows(app.page)).find((r) => r.no === 'ORDSBY001261100001').buttons).toEqual([]);
  await app.page.evaluate(() => setAdjHistScope('round'));
  // สวิตช์ปิด = ไม่มีปุ่ม · เปิดตรงก็ไม่ได้
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_RENAME = false; renderAdjHistTable(); });
  expect((await rows(app.page)).map((r) => r.buttons)).toEqual([['🗑 ลบ'], ['↩ คืนรายการ'], ['↩ คืนรายการ']]);
  expect((await rows(app.page)).map((r) => r.cell).join()).not.toContain('เดิม');
  await app.page.evaluate(() => openAdjHistRenameModal('ORDSBY001261200055'));
  expect((await modal(app.page)).open).toBe(false);
  await closeApp(app);
});

test('★ แก้เลข: เปลี่ยนแค่เลข (รายการ/แถวที่ซ่อน/ป้าย 📦 เท่าเดิม) · เก็บเลขเดิม+คนแก้+เวลาทั้งประวัติรอบนี้และสะสม · จอแสดง "เดิม …"', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  expect(await tableSkus(app.page)).toEqual(['O005']);
  expect(await badge(app.page)).toBe('1');
  await openHist(app.page);
  await app.page.evaluate((no) => toggleAdjHistRow(no), A_NO);   // ใบที่กางอยู่ต้องยังกางหลังแก้เลข
  const before = (await doc(app.page, MAIN)).entries.find((e) => e.no === A_NO);
  await openRename(app.page);
  expect(await modal(app.page)).toMatchObject({ summary: `ORDS · 3 รายการ · เลขเดิม ${A_NO}`, value: A_NO, err: '', report: '' });
  await type(app.page, ' ords by001 261200060 ');   // เว้นวรรค/พิมพ์เล็กถูกแปลง
  await save(app.page);
  expect((await modal(app.page)).open).toBe(false);

  const main = await doc(app.page, MAIN);
  expect(main.by).toBe('Pharm');
  expect(main.entries.map((e) => e.no)).toEqual([NEW_NO, B_NO]);   // ตำแหน่งเดิม
  const after = main.entries[0];
  expect(after.rows).toEqual(before.rows);
  expect(after).toMatchObject({ dir: 'ords', at: AT, by: 'Old' });                  // ข้อมูลใบเดิมไม่เปลี่ยน
  expect(after.prev).toHaveLength(1);
  expect(after.prev[0]).toMatchObject({ no: A_NO, by: 'Pharm' });
  expect(Number.isFinite(Date.parse(after.prev[0].at))).toBe(true);
  expect(main.entries[1].prev).toBeUndefined();                                      // ใบอื่นไม่ถูกแตะ
  const arch = await doc(app.page, ARCH);
  expect(arch[EPOCH].map((e) => e.no).sort()).toEqual([B_NO, NEW_NO].sort());       // เลขเดิมไม่ค้างในสะสม
  expect(arch[EPOCH].find((e) => e.no === NEW_NO).prev[0].no).toBe(A_NO);
  expect((await writes(app.page)).sort()).toEqual([ARCH, MAIN].sort());             // เขียนแค่สองเอกสารประวัติ

  expect(await tableSkus(app.page)).toEqual(['O005']);                              // แถวที่ซ่อนยังซ่อน
  expect(await badge(app.page)).toBe('1');
  const list = await rows(app.page);
  expect(list.map((r) => r.no)).toEqual([B_NO, NEW_NO]);
  expect(list[1].cell).toMatch(new RegExp(`^▾ ${NEW_NO} \\| เดิม ${A_NO} \\| Pharm · \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}$`));
  expect(await app.page.evaluate((no) => document.querySelector(`#adjHistBody > tr[data-no="${no}"] .adj-hist-prev`).title, NEW_NO))
    .toMatch(new RegExp(`^เดิม ${A_NO} · แก้โดย Pharm · \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}$`));
  expect(await toasts(app.page)).toEqual([`success|แก้เลขที่เอกสารแล้ว: ${A_NO} → ${NEW_NO}`]);
  expect(await app.page.evaluate(() => _adjHistRenameCur)).toBeNull();
  // ที่มาของบรรทัดใน "เอกสารปรับปรุง LOT สินค้า" ใช้เลขใหม่
  expect(await app.page.evaluate(([n, o]) => [_adjErpAppLineKeys().has(n + '|O001'), _adjErpAppLineKeys().has(o + '|O001')], [NEW_NO, A_NO])).toEqual([true, false]);
  await closeApp(app);
});

test('เลขเดิมไม่หายเมื่อมีการเขียนประวัติครั้งถัดไป: แก้สองรอบ (เก่า→ใหม่) · Export ใบใหม่ · ↩ ใบอื่น · โหลดจาก cloud ซ้ำ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await openRename(app.page); await type(app.page, NEW_NO); await save(app.page);
  await openRename(app.page, NEW_NO); await type(app.page, 'ORDSBY001261200061'); await save(app.page);
  let main = await doc(app.page, MAIN);
  expect(main.entries[0].prev.map((p) => p.no)).toEqual([A_NO, NEW_NO]);
  expect((await rows(app.page)).find((r) => r.no === 'ORDSBY001261200061').cell).toContain(`เดิม ${NEW_NO}`);
  expect(await app.page.evaluate(() => document.querySelector('.adj-hist-prev').title.split('\n').map((l) => l.split(' · ')[0])))
    .toEqual([`เดิม ${NEW_NO}`, `เดิม ${A_NO}`]);   // ใหม่สุดก่อน

  // Export ใบใหม่ (แถว O005) แล้วโหลดจาก cloud ซ้ำ
  await app.page.evaluate(async () => {
    document.getElementById('adjHistPopupOverlay').style.display = 'none';
    document.getElementById('adjExportTextBtn').click();
    const i = document.getElementById('adjDocNoInput'); i.value = 'ORDSBY001261200070'; i.dispatchEvent(new Event('input', { bubbles: true }));
    await confirmAdjDocNo();
    _adjHist = null; _adjHistReadToken++; await _loadAdjHistFromCloud();
  });
  main = await doc(app.page, MAIN);
  expect(main.entries.map((e) => [e.no, (e.prev || []).map((p) => p.no)])).toEqual([['ORDSBY001261200061', [A_NO, NEW_NO]], [B_NO, []], ['ORDSBY001261200070', []]]);
  await app.page.evaluate(async (no) => { await undoAdjHistEntry(no); }, B_NO);
  main = await doc(app.page, MAIN);
  expect(main.entries[0].prev.map((p) => p.no)).toEqual([A_NO, NEW_NO]);
  expect((await doc(app.page, ARCH))[EPOCH].find((e) => e.no === 'ORDSBY001261200061').prev).toHaveLength(2);
  expect(await app.page.evaluate(() => _adjHistEntries()[0].prev.length)).toBe(2);
  await closeApp(app);
});

test('เลขใหม่ที่บันทึกไม่ได้: ว่าง · เท่าเลขปัจจุบัน · ยาวเกิน 40 · ซ้ำกับใบอื่น · ซ้ำกับใบ 📥 นำเข้า — ไม่เขียนอะไร หน้าต่างค้าง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: [...ENTRIES(), entry('ORDSBY001261200090', ['O005'], { src: 'erp', file: 'a.csv' })] });
  await openHist(app.page);
  await openRename(app.page);
  const cases = [
    ['', /^กรุณากรอกเลขที่เอกสารใหม่$/],
    ['   ', /^กรุณากรอกเลขที่เอกสารใหม่$/],
    [A_NO.toLowerCase(), /^เป็นเลขปัจจุบันอยู่แล้ว ยังไม่มีอะไรเปลี่ยน$/],
    ['X'.repeat(41), /^เลขที่เอกสารยาวเกิน 40 ตัวอักษร$/],
    [B_NO, /^เลขที่เอกสารนี้ถูกใช้แล้ว \(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · Old\) — ใช้เลขอื่น$/],
    ['ordsby001261200090', /^เลขนี้อยู่ในประวัติจาก 📥 นำเข้า Report แล้ว — กด 🗑 ลบใบที่นำเข้าก่อน$/],
  ];
  for (const [v, msg] of cases) {
    await type(app.page, v); await save(app.page);
    const m = await modal(app.page);
    expect(m.open, v).toBe(true);
    expect(m.err, v).toMatch(msg);
    expect(m.errColor, v).toBe('var(--red)');
  }
  expect(await writes(app.page)).toEqual([]);
  expect(await nos(app.page)).toEqual([A_NO, B_NO, 'ORDSBY001261200090']);
  await closeApp(app);
});

test('คำเตือนที่ไม่บล็อก: ไม่ขึ้นต้น ORDS · เคยเป็นเลขเดิมของใบอื่น — บันทึกได้ · เลขเดิมของตัวเอง (แก้กลับ) ไม่เตือน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { entries: [entry(A_NO, ['O001'], { prev: [{ no: 'ORDSBY001261200001', by: 'Old', at: AT }] }), entry(B_NO, ['O004'], { prev: [{ no: 'ORDSBY001261200002', by: 'Old', at: AT }] })] });
  await openHist(app.page);
  await openRename(app.page);
  await type(app.page, 'IRPSBY001261200070');
  expect(await modal(app.page)).toMatchObject({ err: 'ℹ️ ไม่ได้ขึ้นต้นด้วย ORDS — ตรวจเลขที่เอกสารอีกครั้ง (ยังบันทึกได้)', errColor: 'var(--yellow)' });
  await type(app.page, 'ORDSBY001261200002');
  expect((await modal(app.page)).err).toBe(`ℹ️ เลขนี้เคยเป็นเลขเดิมของใบ ${B_NO} — ตรวจอีกครั้ง (ยังบันทึกได้)`);
  await type(app.page, 'ORDSBY001261200001');   // เลขเดิมของใบนี้เอง
  expect((await modal(app.page)).err).toBe('');
  await type(app.page, 'ORDSBY001261200002'); await save(app.page);   // เตือนแล้วยังบันทึกได้
  expect(await nos(app.page)).toEqual(['ORDSBY001261200002', B_NO]);
  await closeApp(app);
});

test('★ เทียบกับ R02.102 สดๆ (ไม่บล็อก): พบครบ/บางส่วน/ตรงน้อย/ไม่พบ/ยังไม่ถึง/ยังไม่แนบ · เปลี่ยนเลขแล้ว Status เป็น "เข้าระบบแล้ว"', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await putReport(app.page, [erpDoc(NEW_NO, FULL), erpDoc('ORDSBY001261200061', { O001: 2, O002: 3, O003: 2 }), erpDoc('ORDSBY001261200062', { O001: 2, O002: 2 }),
    erpDoc('ORDSBY001261200063', { O001: 2 })]);
  await openHist(app.page);
  await app.page.waitForFunction(() => _adjErp && Object.keys(_adjErp.docs).length === 4, null, { timeout: 5000, polling: 50 });
  expect((await rows(app.page)).find((r) => r.no === A_NO).status).toBe('ไม่พบใบใน Report');   // เลขเดิมถูกยกเลิกไปแล้ว
  await openRename(app.page);
  const expectReport = async (v, text, color) => {
    await type(app.page, v);
    const m = await modal(app.page);
    expect(m.report, v).toBe(text);
    if (color) expect(m.reportColor, v).toBe(color);
  };
  await expectReport(NEW_NO, '✅ พบใบใน R02.102 · ตรง 3 จาก 3 บรรทัด', 'var(--green)');
  await expectReport('ORDSBY001261200061', '⚠️ พบใบใน R02.102 · ตรง 2 จาก 3 บรรทัด', 'var(--yellow)');   // จำนวนต่าง
  await expectReport('ORDSBY001261200062', '⚠️ พบใบใน R02.102 · ตรง 2 จาก 3 บรรทัด', 'var(--yellow)');   // บรรทัดขาด
  await expectReport('ORDSBY001261200063', '⚠️ พบใบเลขนี้ แต่รายการตรงกันแค่ 1 จาก 3 — ตรวจเลขอีกครั้ง', 'var(--yellow)');
  await expectReport('ORDSBY001261299999', 'ℹ️ ยังไม่พบเลขนี้ใน R02.102 — อนุมัติใน ProMaxx แล้วแนบรายงานใหม่', 'var(--text3)');
  await expectReport(A_NO, '', null);        // เลขเดิม = ไม่มีอะไรเทียบ
  await expectReport('', '', null);
  // ผลเทียบไม่บล็อก
  await type(app.page, 'ORDSBY001261299999'); await save(app.page);
  expect(await nos(app.page)).toEqual(['ORDSBY001261299999', B_NO]);
  // แก้เป็นเลขที่ถูก → Status ของใบเป็นเข้าระบบแล้ว (เป้าหมายของฟีเจอร์)
  await openRename(app.page, 'ORDSBY001261299999'); await type(app.page, NEW_NO); await save(app.page);
  expect((await rows(app.page)).find((r) => r.no === NEW_NO).status).toBe('เข้าระบบแล้ว');

  // ยังไม่ถึงเวลาส่งออก / ยังไม่แนบ
  await putReport(app.page, [erpDoc('ORDSBY001261200001', { O001: 2 }, { at: '2026-09-20 09:00', day: '2026-09-20' })], { ORDS: { fromDay: '2026-09-20', toAt: '2026-09-20 18:00' } });
  await app.page.evaluate(async () => { await _loadAdjErpFromCloud(); });
  await openRename(app.page, NEW_NO);
  await expectReport('ORDSBY001261200070', 'ℹ️ R02.102 ที่แนบยังไม่ถึงเวลาที่ส่งออกใบนี้ — แนบรายงานใหม่', 'var(--text3)');
  await app.page.evaluate(() => { _adjErp = null; _adjHistRenameReport(); });
  expect((await modal(app.page)).report).toBe('ℹ️ ยังไม่ได้แนบ R02.102 ของรอบนี้');
  // ปิดตัวชี้บรรทัดหาย = ไม่มีบรรทัดเทียบ
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_LINE_CHECK = false; _adjHistRenameReport(); });
  expect((await modal(app.page)).report).toBe('');
  await closeApp(app);
});

test('รายงานมาถึงระหว่างเปิดหน้าต่างแก้เลข → บรรทัดเทียบอัปเดตเอง', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await openRename(app.page);
  await type(app.page, NEW_NO);
  expect((await modal(app.page)).report).toBe('ℹ️ ยังไม่ได้แนบ R02.102 ของรอบนี้');
  await putReport(app.page, [erpDoc(NEW_NO, FULL)]);
  await app.page.evaluate(async () => { await _loadAdjErpFromCloud(); });
  expect((await modal(app.page)).report).toBe('✅ พบใบใน R02.102 · ตรง 3 จาก 3 บรรทัด');
  await closeApp(app);
});

test('★ ใบที่ขึ้น "↪ เลขใหม่" (ใบเดิมยังอยู่ · บรรทัดที่ขาดเข้าใบใหม่) → ✏️ เป็นเลขใบนั้นต้องได้คำเตือน ไม่ใช่ ✅', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  // ใบเดิมยังอยู่ใน ProMaxx 2 จาก 3 บรรทัด · O003 เข้าด้วย "ไฟล์เฉพาะที่ขาด" เป็นใบ NEW_NO — กรณีนี้ไม่ใช่การเปลี่ยนเลขของทั้งใบ
  await putReport(app.page, [erpDoc(A_NO, { O001: 2, O002: 2 }), erpDoc(NEW_NO, { O003: 2 })]);
  await openHist(app.page);
  await app.page.waitForFunction(() => _adjErp && Object.keys(_adjErp.docs).length === 2, null, { timeout: 5000, polling: 50 });
  expect((await rows(app.page)).find((r) => r.no === A_NO).status).toBe('↪ ' + NEW_NO);
  await openRename(app.page);
  await type(app.page, NEW_NO);
  const m = await modal(app.page);
  expect(m.report).toBe('⚠️ พบใบเลขนี้ แต่รายการตรงกันแค่ 1 จาก 3 — ตรวจเลขอีกครั้ง');
  expect(m.reportColor).toBe('var(--yellow)');
  await closeApp(app);
});

test('★ บันทึกแบบ atomic: cloud ล้ม/ไม่มี _db/ใหญ่เกิน = ไม่เปลี่ยนอะไร หน้าต่างค้างให้ลองใหม่ · กลับมาแล้วบันทึกได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await openRename(app.page);
  await type(app.page, NEW_NO);
  const expectFail = async (msg) => {
    await save(app.page);
    const m = await modal(app.page);
    expect(m).toMatchObject({ open: true, ok: 'บันทึกเลขใหม่', okDisabled: false });
    expect(m.err).toMatch(msg);
    expect(await nos(app.page)).toEqual([A_NO, B_NO]);
    expect(await app.page.evaluate(() => [_adjHistEntries().map((e) => e.no), _adjHistBusy])).toEqual([[A_NO, B_NO], false]);
  };
  await app.page.evaluate(() => { window.__fail = 'unavailable'; });
  await expectFail(/^บันทึกขึ้น Cloud ไม่สำเร็จ \(unavailable\) — เลขยังไม่เปลี่ยน ลองใหม่$/);
  // หมดเวลา (ข้อความเดียวกับ _adjErpWithTimeout): Cloud อาจบันทึกสำเร็จทีหลัง — ห้ามบอกว่าเลขยังไม่เปลี่ยน
  await app.page.evaluate(() => { window.__fail = 'หมดเวลา'; });
  await expectFail(/^บันทึกขึ้น Cloud ไม่สำเร็จ \(หมดเวลา\) — ตรวจเลขใน 🗂️ ก่อนลองใหม่$/);
  await app.page.evaluate(() => { window.__fail = null; window.__db = _db; _db = null; });
  await expectFail(/^บันทึกขึ้น Cloud ไม่สำเร็จ \(ไม่ได้เชื่อมต่อ Cloud\)/);
  // ประวัติบน cloud ใกล้เพดาน
  await app.page.evaluate(({ epoch, a }) => {
    _db = window.__db;
    window.__store['stock_sessions/SRC_adjhist'] = { countResetAt: epoch, updatedBy: 'x', entries_json: JSON.stringify([{ no: a, dir: 'ords', at: '', by: 'x'.repeat(850 * 1024), rows: [['O001', 2, 2]] }]) };
  }, { epoch: EPOCH, a: A_NO });
  await save(app.page);
  expect((await modal(app.page)).err).toMatch(/^บันทึกขึ้น Cloud ไม่สำเร็จ \(ประวัติใหญ่ \d+ KB ใกล้เพดาน Firestore\)/);
  expect((await nos(app.page))).toEqual([A_NO]);
  // คืนข้อมูลเดิมแล้วลองใหม่สำเร็จจากหน้าต่างเดิม
  await app.page.evaluate(({ k, epoch, entries }) => { window.__store[k] = { countResetAt: epoch, updatedBy: 'Old', entries_json: JSON.stringify(entries) }; }, { k: MAIN, epoch: EPOCH, entries: ENTRIES() });
  await save(app.page);
  expect((await modal(app.page)).open).toBe(false);
  expect(await nos(app.page)).toEqual([NEW_NO, B_NO]);
  await closeApp(app);
});

test('★ สองเครื่อง: อีกเครื่องแก้/คืนใบเดียวกันไปก่อน = ไม่เขียนทับ · อีกเครื่องใช้เลขใหม่นั้นไปก่อน = บล็อกใน transaction', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  // (1) อีกเครื่องแก้เลขใบ A ไปก่อน (เครื่องนี้ยังเห็นเลขเดิม)
  await openRename(app.page);
  await type(app.page, NEW_NO);
  await app.page.evaluate(({ k, epoch, entries }) => { window.__store[k] = { countResetAt: epoch, updatedBy: 'Other', entries_json: JSON.stringify(entries) }; },
    { k: MAIN, epoch: EPOCH, entries: [entry('ORDSBY001261200077', ['O001', 'O002', 'O003']), entry(B_NO, ['O004'])] });
  await save(app.page);
  expect((await modal(app.page)).open).toBe(false);
  expect((await toasts(app.page)).at(-1)).toBe('warn|ใบนี้ไม่อยู่ในประวัติแล้ว (ถูกคืนหรือแก้จากเครื่องอื่น)');
  expect(await nos(app.page)).toEqual(['ORDSBY001261200077', B_NO]);
  expect((await rows(app.page)).map((r) => r.no).sort()).toEqual([B_NO, 'ORDSBY001261200077'].sort());   // จอตาม cloud
  expect(await writes(app.page)).toEqual([]);
  // (2) อีกเครื่องส่งออกใบใหม่ด้วยเลขที่กำลังจะใช้
  await openRename(app.page, 'ORDSBY001261200077');
  await type(app.page, NEW_NO);
  await app.page.evaluate(({ k, epoch, entries }) => { window.__store[k] = { countResetAt: epoch, updatedBy: 'Other', entries_json: JSON.stringify(entries) }; },
    { k: MAIN, epoch: EPOCH, entries: [entry('ORDSBY001261200077', ['O001', 'O002', 'O003']), entry(NEW_NO, ['O005'], { by: 'Other' })] });
  await save(app.page);
  expect(await modal(app.page)).toMatchObject({ open: true });
  expect((await modal(app.page)).err).toMatch(/^เลขที่เอกสารนี้ถูกใช้แล้ว \(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · Other\) — ใช้เลขอื่น$/);
  expect(await nos(app.page)).toEqual(['ORDSBY001261200077', NEW_NO]);
  expect(await writes(app.page)).toEqual([]);
  await app.page.evaluate(() => closeAdjHistRenameModal());
  // (3) บน cloud ใบเลขนี้เหลือแต่ฉบับ 📥 นำเข้า (อีกเครื่อง ↩ แล้วนำเข้า Report) — ห้ามแก้ใบนำเข้า
  await openRename(app.page, 'ORDSBY001261200077');
  await type(app.page, 'ORDSBY001261200088');
  const imported = [entry('ORDSBY001261200077', ['O001'], { src: 'erp', file: 'r.csv' }), entry(NEW_NO, ['O005'], { by: 'Other' })];
  await app.page.evaluate(({ k, epoch, entries }) => { window.__store[k] = { countResetAt: epoch, updatedBy: 'Other', entries_json: JSON.stringify(entries) }; },
    { k: MAIN, epoch: EPOCH, entries: imported });
  await save(app.page);
  expect((await toasts(app.page)).at(-1)).toBe('warn|ใบนี้ไม่อยู่ในประวัติแล้ว (ถูกคืนหรือแก้จากเครื่องอื่น)');
  expect((await doc(app.page, MAIN)).entries).toEqual(imported);
  expect(await writes(app.page)).toEqual([]);
  // (4) บน cloud เป็นประวัติของรอบอื่น (เครื่องอื่นเริ่มนับใหม่แล้วส่งออก) — ห้ามเอาของรอบอื่นมาเขียนเป็นของรอบนี้
  await openRename(app.page, NEW_NO);
  await type(app.page, 'ORDSBY001261200089');
  const otherRound = [entry(NEW_NO, ['O005'], { by: 'Other' })];
  await app.page.evaluate(({ k, epoch, entries }) => { window.__store[k] = { countResetAt: epoch, updatedBy: 'Other', entries_json: JSON.stringify(entries) }; },
    { k: MAIN, epoch: OLD_EPOCH, entries: otherRound });
  await save(app.page);
  expect((await toasts(app.page)).at(-1)).toBe('warn|ใบนี้ไม่อยู่ในประวัติแล้ว (ถูกคืนหรือแก้จากเครื่องอื่น)');
  expect(await doc(app.page, MAIN)).toEqual({ epoch: OLD_EPOCH, by: 'Other', entries: otherRound });
  expect(await writes(app.page)).toEqual([]);
  expect((await rows(app.page)).map((r) => r.no)).toEqual([]);
  await closeApp(app);
});

test('ผลอ่าน cloud ที่ค้างอยู่ (ถามไว้ก่อนแก้เลข ตอบทีหลัง) ไม่ทับเลขใหม่บนจอ', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await app.page.evaluate(() => { let release; window.__getGate = new Promise((r) => { release = r; }); window.__releaseGet = release; window.__load = _loadAdjHistFromCloud(); window.__getGate = null; });
  await openRename(app.page);
  await type(app.page, NEW_NO);
  await save(app.page);
  await app.page.evaluate(async () => { window.__releaseGet(); await window.__load; });
  expect(await app.page.evaluate(() => _adjHistEntries().map((e) => e.no))).toEqual([NEW_NO, B_NO]);
  expect((await rows(app.page)).map((r) => r.no)).toContain(NEW_NO);
  await closeApp(app);
});

test('รอบนับเปลี่ยน: ก่อนกดบันทึก = ปิดเฉยๆ ไม่เขียน · ระหว่างบันทึก = แจ้งให้ตรวจ ไม่อัปเดตจอด้วยของรอบเก่า', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await openRename(app.page);
  await type(app.page, NEW_NO);
  await app.page.evaluate(() => { _countResetAt = '2026-09-28T00:00:00.000Z'; });
  await save(app.page);
  expect((await modal(app.page)).open).toBe(false);
  expect(await writes(app.page)).toEqual([]);
  expect(await toasts(app.page)).toEqual([]);

  await app.page.evaluate((e) => { _countResetAt = e; _adjHist = null; }, EPOCH);
  await app.page.evaluate(async () => { await _loadAdjHistFromCloud(); renderAdjHistTable(); });
  // สวิตช์ปิดระหว่างที่หน้าต่างเปิดอยู่ = ปิดเฉยๆ ไม่เขียน
  await openRename(app.page);
  await type(app.page, NEW_NO);
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_RENAME = false; });
  await save(app.page);
  expect((await modal(app.page)).open).toBe(false);
  expect(await writes(app.page)).toEqual([]);
  await app.page.evaluate(() => { ADJUST_DOC_HISTORY_RENAME = true; renderAdjHistTable(); });
  await openRename(app.page);
  await type(app.page, NEW_NO);
  const pending = app.page.evaluate(async () => {
    let release; window.__gate = new Promise((r) => { release = r; }); window.__release = release;
    const p = confirmAdjHistRename();
    _countResetAt = '2026-09-28T00:00:00.000Z';   // เครื่องนี้รับรอบใหม่ระหว่างบันทึก
    window.__release(); window.__gate = null;
    await p;
  });
  await pending;
  expect((await modal(app.page)).open).toBe(false);
  expect((await toasts(app.page)).at(-1)).toBe('warn|สาขา/รอบนับเปลี่ยนระหว่างบันทึก — ตรวจ 🗂️ ประวัติปรับปรุงอีกครั้ง');
  expect(await app.page.evaluate(() => _adjHist && _adjHist.entries.map((e) => e.no))).toEqual([A_NO, B_NO]);   // ของรอบเก่าไม่ถูกเอามาใส่จอ
  await closeApp(app);
});

test('คีย์บอร์ด/เมาส์: Enter บันทึก · Esc/คลิกฉากหลังยกเลิก · คลิกในกล่องไม่ปิด · กำลังบันทึกปิดไม่ได้และกดซ้ำเขียนครั้งเดียว · ปิด 📦 ปิดด้วย · คลิกในกล่องไม่ดึงโฟกัสไปช่องสแกน', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  const key = (k) => app.page.evaluate((k) => document.getElementById('adjHistRenameInput').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), k);
  await openRename(app.page);
  await app.page.waitForFunction(() => document.activeElement === document.getElementById('adjHistRenameInput'), null, { timeout: 5000, polling: 50 });
  expect(await app.page.evaluate(() => { const i = document.getElementById('adjHistRenameInput'); return [i.selectionStart, i.selectionEnd, i.value.length]; })).toEqual([0, 18, 18]);   // เลือกทั้งเลข พิมพ์ทับได้เลย
  await type(app.page, NEW_NO);
  // Esc ต้องจบที่ช่องนี้ ไม่เด้งถึง document — ตัวดัก Esc ของทั้งหน้าจะดึงโฟกัสไปช่องสแกนใน 220ms (เคยทำให้ข้อนี้แกว่ง และยิงบาร์โค้ดหลังป็อปอัพได้จริง)
  await app.page.evaluate(() => { window.__escAtDocument = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__escAtDocument++; }); });
  await key('Escape');
  expect((await modal(app.page)).open).toBe(false);
  expect(await app.page.evaluate(() => window.__escAtDocument)).toBe(0);
  expect(await writes(app.page)).toEqual([]);
  await openRename(app.page);
  expect((await modal(app.page)).value).toBe(A_NO);   // ไม่จำค่าที่พิมพ์ค้าง
  await app.page.evaluate(() => document.getElementById('adjHistRenameCard').click());
  expect((await modal(app.page)).open).toBe(true);
  // คลิกพื้นที่ในกล่องขณะหน้าต่างเปิด ต้องไม่ดึงโฟกัสไปช่องสแกน (handler กลางของหน้า)
  await app.page.evaluate(() => { document.getElementById('adjHistRenameInput').focus(); document.getElementById('adjHistRenameSummary').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  expect(await app.page.evaluate(() => document.activeElement.id)).toBe('adjHistRenameInput');
  const behind = (d) => app.page.evaluate((d) => { for (const id of ['adjHistPopupOverlay', 'adjustDocPopupOverlay']) document.getElementById(id).style.display = d; }, d);
  await behind('none');
  expect(await app.page.evaluate(() => { document.getElementById('adjHistRenameInput').focus(); document.getElementById('adjHistRenameSummary').dispatchEvent(new MouseEvent('click', { bubbles: true })); return document.activeElement.id; })).toBe('adjHistRenameInput');
  await app.page.evaluate(() => document.getElementById('adjHistRenameModal').click());
  expect((await modal(app.page)).open).toBe(false);
  // ตัวควบคุม: ไม่มีหน้าต่างเปิดเลย คลิกที่ว่างต้องดึงโฟกัสไปช่องสแกน (handler ทำงานจริง — ข้อบนไม่ได้ผ่านเปล่า)
  expect(await app.page.evaluate(() => { document.activeElement.blur(); document.body.click(); return document.activeElement.id; })).toBe('scanInput');
  await behind('flex');

  await openRename(app.page);
  await type(app.page, NEW_NO);
  await app.page.evaluate(() => { let release; window.__gate = new Promise((r) => { release = r; }); window.__release = release; window.__p1 = confirmAdjHistRename(); window.__p2 = confirmAdjHistRename(); });
  expect((await modal(app.page))).toMatchObject({ open: true, ok: 'กำลังบันทึก…', okDisabled: true });
  await key('Escape');
  await app.page.evaluate(() => { document.getElementById('adjHistRenameModal').click(); closeAdjHistRenameModal(); });
  expect((await modal(app.page)).open).toBe(true);
  await app.page.evaluate(async () => { window.__gate = null; window.__release(); await window.__p1; await window.__p2; });
  expect((await modal(app.page)).open).toBe(false);
  expect((await writes(app.page)).filter((p) => p.endsWith('_adjhist'))).toHaveLength(1);

  await openRename(app.page, NEW_NO);
  await key('Enter');   // ยังเป็นเลขเดิม → ข้อความ ไม่บันทึก
  expect((await modal(app.page)).err).toBe('เป็นเลขปัจจุบันอยู่แล้ว ยังไม่มีอะไรเปลี่ยน');
  await type(app.page, 'ORDSBY001261200088');
  await key('Enter');
  await app.page.waitForFunction(() => !_adjHistBusy && document.getElementById('adjHistRenameModal').style.display === 'none', null, { timeout: 5000, polling: 50 });
  expect(await nos(app.page)).toEqual(['ORDSBY001261200088', B_NO]);

  await openRename(app.page, B_NO);
  await app.page.evaluate(() => closeAdjustDocPopup());
  expect((await modal(app.page)).open).toBe(false);
  expect(await app.page.evaluate(() => _adjHistRenameCur)).toBeNull();
  await closeApp(app);
});

test('ธง "ดาวน์โหลดไฟล์ที่ขาดไปแล้ว" ตามไปกับเลขใหม่ · ปุ่ม ↩ ที่ค้างยืนยันถูกยกเลิกเมื่อเปิดแก้เลข', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page);
  await openHist(app.page);
  await app.page.evaluate((no) => { _adjHistResent.add(no); armAdjHistUndo(no); }, A_NO);
  await app.page.evaluate((no) => openAdjHistRenameModal(no), A_NO);
  expect(await app.page.evaluate(() => _adjHistUndoArm)).toBe('');
  await type(app.page, NEW_NO); await save(app.page);
  expect(await app.page.evaluate(([a, n]) => [_adjHistResent.has(a), _adjHistResent.has(n)], [A_NO, NEW_NO])).toEqual([false, true]);
  await closeApp(app);
});

test('WH (หัวหน้าคลัง): แก้เลขได้เหมือนกัน — เขียนเฉพาะ WH_adjhist ไม่แตะ _adjarchive · ผู้ช่วย = เปิดไม่ได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, { branch: 'WH', role: 'supervisor' });
  await app.page.evaluate(async () => { openAdjHistPopup(); await _loadAdjHistFromCloud(); });
  await openRename(app.page);
  await type(app.page, NEW_NO); await save(app.page);
  expect(await writes(app.page)).toEqual(['stock_sessions/WH_adjhist']);
  expect((await doc(app.page, 'stock_sessions/WH_adjhist')).entries[0].prev[0].no).toBe(A_NO);
  await app.page.evaluate(() => { currentRole = 'warehouse'; openAdjHistRenameModal('ORDSBY001261200056'); });
  expect((await modal(app.page)).open).toBe(false);
  await closeApp(app);
});

test('ค่าจากประวัติถูก escape: เลขเดิม/เลขใหม่ที่มีอักขระ HTML ไม่ถูกตีความ', async ({ browser }) => {
  const app = await bootBare(browser);
  const bad = 'ORDS<IMG/SRC=X/ONERROR=WINDOW.__XSS=1>';
  await seed(app.page, { entries: [entry(A_NO, ['O001'], { prev: [{ no: '"><b>p</b>', by: '<i>n</i>', at: AT }] })] });
  await openHist(app.page);
  expect(await app.page.evaluate(() => [document.querySelectorAll('#adjHistBody b, #adjHistBody i').length, document.querySelector('.adj-hist-prev').textContent.includes('<i>n</i>')])).toEqual([0, true]);
  await openRename(app.page);
  await type(app.page, bad); await save(app.page);
  expect(await nos(app.page)).toEqual([bad]);
  expect(await app.page.evaluate(() => [document.querySelectorAll('#adjHistBody img').length, window.__XSS || 0])).toEqual([0, 0]);
  await closeApp(app);
});

test('จอ 960px: ป็อปอัพประวัติที่มี "เดิม …" + ปุ่มแก้เลข ไม่ล้นแนวนอน', async ({ browser }) => {
  const app = await bootBare(browser);
  await app.page.setViewportSize({ width: 960, height: 800 });
  await seed(app.page, { entries: [entry(A_NO, ['O001', 'O002'], { by: 'สมชาย ใจดีมาก', prev: [{ no: 'ORDSBY001261200001', by: 'สมหญิง รักงาน', at: AT }] }),
    entry(B_NO, ['O004'], { by: 'สมชาย ใจดีมาก' })] });
  await openHist(app.page);
  const fit = () => app.page.evaluate(() => {
    const body = document.querySelector('#adjHistPopupCard .stock-popup-body'), table = body.querySelector('table');
    const card = document.getElementById('adjHistPopupCard').getBoundingClientRect();
    const btns = [...table.querySelectorAll('tbody > tr[data-no] button')].map((b) => b.getBoundingClientRect());
    return { over: table.scrollWidth - body.clientWidth, outside: btns.filter((r) => r.right > card.right + 0.5 || r.left < card.left - 0.5).length };
  });
  await app.page.waitForFunction(() => document.getElementById('adjHistPopupCard').getAnimations().length === 0, null, { timeout: 5000, polling: 50 });
  expect(await fit()).toEqual({ over: expect.any(Number), outside: 0 });
  expect((await fit()).over).toBeLessThanOrEqual(0);
  await closeApp(app);
});
