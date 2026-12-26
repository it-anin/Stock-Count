// ใบ 📦 ปรับปรุงสินค้า: ⬇️ Export Text ใช้ "บาร์โค้ดหน่วยเล็กสุด" แทนรหัสสินค้า (26 ธ.ค. 2026 · ผู้ใช้สั่ง)
//   สวิตช์ ADJUST_DOC_EXPORT_BARCODE (false = คอลัมน์แรกเป็น SKU เหมือนเดิมทุกไบต์ = ทางถอย) · _adjBaseBarcode · _adjRowSendable
//
// ที่มา: ไฟล์ที่ส่งด้วย SKU ไม่ได้บอกหน่วย — ProMaxx เลือกหน่วยเอง (KKL 701153: ส่งออก 3 ซอง · ProMaxx บันทึก 30 = แพค 10)
//   จำนวนบนใบเป็นหน่วยเล็กสุดเสมอ ⇒ บาร์โค้ดในไฟล์ต้องเป็นตัวคูณ 1 เสมอ ไม่ว่าพนักงานจะยิงบาร์โค้ดหน่วยไหน
//
// เทสนี้ตรึง 10 ด้าน — ข้อ 2–4 สำคัญที่สุด: "บาร์โค้ดทุกบรรทัดต้องเป็นหน่วยเล็กสุดของสินค้านั้นจริง" และ "ไม่มีบาร์โค้ด = ไม่ส่ง แต่ต้องไม่หายเงียบ"
//   1. ★ รูปแบบไฟล์: คอลัมน์แรกเปลี่ยนอย่างเดียว อีก 9 คอลัมน์/CRLF เท่าเดิมทุกไบต์ · 0 นำหน้าและจุดท้ายบาร์โค้ดไม่หาย
//   2. ★ เลือกบาร์โค้ด: ยิงกล่อง/โหล = ใช้หน่วยเล็กสุด · มีหน่วยเล็กสุดหลายตัว = ตัวที่ยิงจริง · รหัสสินค้าที่เป็นบาร์โค้ดของ "โหล" ต้องไม่หลุดเข้าไฟล์
//   3. ★ สุ่ม R05.106 300 สินค้า: ทุกบรรทัดในไฟล์แปลกลับได้สินค้าเดิม · ตัวคูณ 1 · จำนวน = ผลต่าง
//   4. ★ ไม่มีบาร์โค้ดหน่วยเล็กสุด: ไม่ลงไฟล์ · มีป้าย · อยู่ท้ายตาราง (กดซ้ำหน้า 1 ได้จนหมด) · toast/ท้ายตารางบอกจำนวน · ปุ่ม 📦 และ Excel ยังมีครบ
//   5. หน้าที่เห็นไม่มีแถวที่ลงไฟล์ได้ แต่แท็บยังมีของต้องส่ง → พากลับหน้า 1 ไม่บอกว่า "ไม่มีรายการ"
//   6. 🗂️ ประวัติ: เก็บบาร์โค้ดที่ส่งจริง (ช่องที่ 7) · เอกสารเก่าที่ส่งด้วย SKU ยังแสดง/ซ่อนแถว/คืนรายการได้
//   7. จอ: tooltip ที่รหัสสินค้าบอกบาร์โค้ด+หน่วย · ค่าจากไฟล์ CSV ถูก escape
//   8. WH ใช้กติกาเดียวกัน · เส้นทางที่ไม่มีเลขที่เอกสาร (exportAdjustDocText) ได้บาร์โค้ดเหมือนกัน
//   9. ★ ทางถอย: สวิตช์ปิด = ไฟล์/ประวัติ/จอ/ลำดับ เท่าเดิม
//  10. ★ ช่อง "หน่วย" ใน 🗂️ ประวัติ (ผู้ใช้สั่ง — ไว้เทียบกับใบใน ProMaxx): หน่วยเล็กสุดทุกใบ รวมใบเก่าที่ส่งด้วย SKU และใบที่นำเข้า · ไม่ผูกกับสวิตช์
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const EPOCH = '2026-09-20T00:00:00.000Z';
const pad = (n) => String(n).padStart(3, '0');

// items: [{ sku, r05: [[บาร์โค้ด, หน่วย, ตัวคูณ], …], scanned?, eff?, sys?, zero? }] — ผ่าน rebuildMaps() จริงของแอป (R05.106 → skuMap/barcodeMap/skuDirectMap)
//   ค่าเริ่มต้น: นับ 8 · ระบบ 10 = ขาด 2 (ORDS)
async function seed(page, items, { role = 'pharmacist', branch = 'SRC', on = true, extraR05 = [] } = {}) {
  await page.evaluate(({ items, role, branch, on, epoch, extraR05 }) => {
    ADJUST_DOC_EXPORT_BARCODE = on;
    ADJUST_DOC_PAGE_SIZE = 20; ADJUST_DOC_QTY_EDIT = true; ADJUST_DOC_EXPORT_TEXT_BY_PAGE = true; ADJUST_DOC_HISTORY = true; ADJUST_DOC_ZERO_LAST = true;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = epoch;
    _branchScanPaused = false; _adjLoading = false; _adjHist = null; _adjHistBusy = false; _adjHistExpanded.clear(); _adjErp = null; _adjErpFilter = 'all'; _adjTail = new Set();
    _lotMap.clear(); _lotSelected.clear(); _priceMap.clear();
    for (const id of ['branchModal', 'pinModal', 'employeeModal', 'bootCover', 'loginLoader', 'adjDocNoModal', 'adjHistPopupOverlay']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
    window.__marked = []; _markSkuDirty = (s) => { window.__marked.push(String(s)); };   // ไม่แตะ Firestore
    window.__toasts = []; window.__kinds = {}; toast = (m, kind) => { window.__toasts.push(String(m)); window.__kinds[String(m)] = kind; };
    _refreshAdjMaster = async () => {};                                                  // openAdjustDocPopup ต้องไม่ยิง Supabase
    window.__exports = []; window.__downloads = [];
    URL.createObjectURL = (b) => { window.__exports.push(b); return 'blob:captured'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function () { window.__downloads.push(this.download); };
    window.__store = {};
    const doc = (p) => ({ path: p, get: async () => { const d = window.__store[p]; return { exists: !!d, data: () => d }; } });
    _db = {
      collection: (c) => ({ doc: (id) => doc(c + '/' + id) }),
      runTransaction: async (fn) => {
        let pending = null;
        await fn({ get: async (r) => { const d = window.__store[r.path]; return { exists: !!d, data: () => d }; }, set: (r, data) => { pending = [r.path, data]; } });
        if (pending) window.__store[pending[0]] = { ...pending[1], updatedAt: { toDate: () => new Date() } };
      },
    };
    state.scanData.clear(); scanListMap.clear(); state.productMasterData = [];
    state.r01Data = items.map((it) => ({ colE: it.sku, productName: 'สินค้า ' + it.sku, systemQty: it.sys ?? 10 }));
    state.r05Data = [...items.flatMap((it) => (it.r05 || []).map(([barcode, unitName, unitMultiplier]) => ({ barcode, colE: it.sku, unitName, unitMultiplier, unitPrice: 20 }))),
      ...extraR05.map(([barcode, colE, unitName, unitMultiplier]) => ({ barcode, colE, unitName, unitMultiplier, unitPrice: 20 }))];
    rebuildMaps();                                                                       // ตัวจริง — ไม่ตั้ง skuDirectMap เอง
    for (const it of items) {
      const sys = it.sys ?? 10, eff = it.eff ?? 8;
      const base = { status: 'stock_adjustment', auditStatus: 'stock_adjustment', countedQty: eff, barcode: it.scanned || '', timestamp: '2026-09-20 09:00:00', firstScanAt: '2026-09-20 09:00:00' };
      const sd = branch === 'WH' ? { ...base, initialStatus: 'audit', auditor: 'Sup', recheckQty: eff, systemQty: sys }
        : { ...base, initialStatus: 'stock_adjustment', auditor: '', directAdj: true, effectiveQty: eff, systemQty: sys, scannedBy: 'Asst' };
      if (it.zero) { sd.adjQty = 0; sd.adjBase = eff - sys; }
      state.scanData.set(it.sku, sd);
    }
  }, { items, role, branch, on, epoch: EPOCH, extraR05 });
}
const open = (page) => page.evaluate(() => openAdjustDocPopup());
const tab = (page, t) => page.evaluate((t) => setAdjDocFilter(t, document.getElementById(t === 'ords' ? 'adjBtnOrds' : 'adjBtnIrps')), t);
// กดปุ่ม ⬇️ Export Text จริง → กรอกเลขที่เอกสาร → ดาวน์โหลด · คืนข้อความทั้งไฟล์ (null = ไม่มีไฟล์ออก)
const exportDoc = (page, no) => page.evaluate(async (no) => {
  const n = window.__exports.length;
  document.getElementById('adjExportTextBtn').click();
  if (document.getElementById('adjDocNoModal').style.display !== 'flex') return null;
  document.getElementById('adjDocNoInput').value = no;
  await confirmAdjDocNo();
  return window.__exports.length === n ? null : window.__exports[window.__exports.length - 1].text();
}, no);
const cells = (text) => { expect(text.endsWith('\r\n')).toBe(true); return text.slice(0, -2).split('\r\n').map((l) => l.split('\t')); };
const codes = (text) => cells(text).map((c) => c[0]);
// toast ที่ขึ้นตั้งแต่เรียกครั้งก่อน (อ่านแล้วล้าง) — คำเตือน "ไม่ลงไฟล์" เป็น toast แยก จึงต้องดูทั้งชุด ไม่ใช่แค่อันสุดท้าย
const newToasts = (page) => page.evaluate(() => window.__toasts.splice(0));
const NO_BC = (n) => `⚠️ ${n} รายการไม่ลงไฟล์ — ไม่มีบาร์โค้ดหน่วยเล็กสุดใน R05.106 (ยังอยู่ในตาราง)`;
const store = (page, key = 'stock_sessions/SRC_adjhist') => page.evaluate((k) => JSON.parse(window.__store[k].entries_json), key);
const table = (page) => page.evaluate(() => ({
  rows: [...document.querySelectorAll('#adjustDocBody tr')].filter((tr) => tr.children.length > 1).map((tr) => ({
    sku: tr.children[1].textContent.trim(), title: tr.children[1].getAttribute('title'), noBc: /ไม่มีบาร์โค้ด/.test(tr.children[2].textContent) })),
  count: document.getElementById('adjustDocRowCount').textContent, page: _adjDocPage }));

// รูปแบบที่พบใน R05.106 จริง (บาร์โค้ด/รหัสในเทสเป็นค่าสมมติ)
const REAL_PATTERNS = [
  { sku: 'EAN', r05: [['8850000000017', 'ขวด', 1], ['8850000000024', 'โหล', 12]], scanned: '8850000000017', want: '8850000000017' },                              // ยิงหน่วยเล็กสุด
  { sku: 'BOX', r05: [['8850000000116', 'กล่อง', 50], ['8850000000123', '10แผง', 10], ['8850000000130', 'แผง', 1]], scanned: '8850000000116', want: '8850000000130' }, // ยิงกล่อง — จำนวนเป็นแผง จึงต้องส่งบาร์โค้ดแผง
  { sku: 'TWO', r05: [['8850000000215', 'ขวด', 1], ['8850000000222', 'ขวด', 1], ['8850000000239', 'ลัง', 24]], scanned: '8850000000222', want: '8850000000222' },    // หน่วยเล็กสุดมี 2 บาร์โค้ด — ใช้ตัวที่ยิงจริง
  { sku: 'TWO-BOX', r05: [['8850000000314', 'ขวด', 1], ['8850000000321', 'ขวด', 1], ['8850000000338', 'ลัง', 24]], scanned: '8850000000338', want: '8850000000314' }, // มี 2 ตัวแต่ยิงลัง — ตัวแรกของ R05.106
  { sku: 'GONE', r05: [['8850000000413', 'ชิ้น', 1]], scanned: '8850000009999', want: '8850000000413' },                                                          // บาร์โค้ดที่ยิงถูกลบจาก R05.106 แล้ว
  { sku: 'MOVED', r05: [['8850000000512', 'ชิ้น', 1]], scanned: '8850000000017', want: '8850000000512' },                                                         // บาร์โค้ดที่ยิงถูกย้ายไปเป็นของสินค้าอื่น (EAN) แล้ว
  { sku: '900305X', r05: [['900305X', 'แผง', 1], ['90030510', '10แผง', 10]], scanned: '90030510', want: '900305X' },                                             // บาร์โค้ดหน่วยเล็กสุด = รหัสสินค้า (มีจริง ~1,600 รายการ)
  { sku: '400118X', r05: [['8856570180015', 'กระปุก', 1], ['400118X', 'โหล', 12]], scanned: '400118X', want: '8856570180015' },                                  // รหัสสินค้าเป็นบาร์โค้ดของ "โหล" — ส่งรหัสสินค้า = ผิดหน่วยแน่นอน
  { sku: 'ZERO', r05: [['081364361693', 'หลอด', 1]], scanned: '081364361693', want: '081364361693' },                                                            // 0 นำหน้า
  { sku: 'DOT', r05: [['4975479495250.', 'ชิ้น', 1], ['4975479495267', 'กล่อง', 6]], scanned: '', want: '4975479495250.' },                                       // จุดท้าย + 🚫 ไม่มีของ (ไม่เคยยิง)
];
const pattern = (sku) => REAL_PATTERNS.find((p) => p.sku === sku);

test('ค่าที่ส่งมอบ: Export Text ใช้บาร์โค้ดหน่วยเล็กสุด = เปิด (ปิดโดยไม่ตั้งใจ = ProMaxx กลับไปเลือกหน่วยเอง)', async ({ browser }) => {
  const app = await bootBare(browser);
  expect(await app.page.evaluate(() => ADJUST_DOC_EXPORT_BARCODE)).toBe(true);
  await closeApp(app);
});

test('★ รูปแบบไฟล์: เปลี่ยนเฉพาะคอลัมน์แรก — อีก 9 คอลัมน์ · CRLF · ชื่อไฟล์ เท่ากับตอนส่งด้วย SKU ทุกไบต์', async ({ browser }) => {
  const app = await bootBare(browser);
  const run = async (on) => {
    await seed(app.page, REAL_PATTERNS, { on });
    await app.page.evaluate(() => {
      _priceMap.set('EAN', { unit: 'ขวด', price: 12.5 }); _priceMap.set('BOX', { unit: 'แผง', price: 1250 });
      _lotMap.set('EAN', [{ lot: 'A2501', exp: '30/06/2028' }]); _lotSelected.set('EAN', 'A2501');
    });
    await open(app.page);
    const text = await exportDoc(app.page, 'ORDSBY001');
    return { rows: cells(text), text, file: (await app.page.evaluate(() => window.__downloads)).at(-1) };
  };
  const old = await run(false), now = await run(true);
  expect(now.rows.map((c) => c[0])).toEqual(REAL_PATTERNS.map((p) => p.want));
  expect(old.rows.map((c) => c[0])).toEqual(REAL_PATTERNS.map((p) => p.sku));
  expect(now.rows.map((c) => c.length)).toEqual(REAL_PATTERNS.map(() => 10));
  expect(now.rows.map((c) => c.slice(1))).toEqual(old.rows.map((c) => c.slice(1)));
  expect(now.rows[0]).toEqual(['8850000000017', '2', '12.5', '', '', '', '', '', 'A2501', '30/06/2571']);
  expect(now.rows[1]).toEqual(['8850000000130', '2', '1250', '', '', '', '', '', '', '']);
  expect(now.text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  expect(now.file).toBe(old.file);
  await closeApp(app);
});

test('★ เลือกบาร์โค้ด: ต้องเป็นหน่วยเล็กสุดเสมอ ไม่ว่าพนักงานยิงหน่วยไหน · ตัวที่ยิงจริงใช้เมื่อเป็นหน่วยเล็กสุดเท่านั้น', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, REAL_PATTERNS);
  for (const p of REAL_PATTERNS) {
    expect(await app.page.evaluate((s) => _adjBaseBarcode(s), p.sku), p.sku).toBe(p.want);
  }
  // บาร์โค้ดเดียวกันถูก R05.106 ผูกกับสินค้าอื่นด้วย → ส่งไป = ปรับผิดสินค้า จึงถือว่าไม่มี · สินค้าที่เป็นเจ้าของตาม barcodeMap ยังส่งได้
  await seed(app.page, [{ sku: 'DUP-A', r05: [['8851111111111', 'ขวด', 1]] }, { sku: 'DUP-B', r05: [['8851111111111', 'ขวด', 1]] }]);
  expect(await app.page.evaluate(() => [_adjBaseBarcode('DUP-A'), _adjBaseBarcode('DUP-B'), _adjBaseBarcode('NOT-IN-R05')])).toEqual(['', '8851111111111', '']);
  await closeApp(app);
});

test('★ สุ่ม R05.106 300 สินค้า: ทุกบรรทัดแปลกลับได้สินค้าเดิม ตัวคูณ 1 จำนวนตรง · ที่ไม่มีหน่วยเล็กสุดไม่ลงไฟล์สักบรรทัด', async ({ browser }) => {
  test.setTimeout(90_000);
  const app = await bootBare(browser);
  let x = 20261226; const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };   // seed คงที่ — ล้มแล้วทำซ้ำได้
  const items = []; const r05 = [];
  for (let i = 1; i <= 300; i++) {
    const sku = String(100000 + i);
    const units = [['แผง', 1], ['แผง', 1], ['10แผง', 10], ['โหล', 12], ['กล่อง', 50]].filter(() => rnd(100) < 60);
    const rows = units.map(([u, m], k) => [rnd(6) === 0 && !r05.some((r) => r[0] === sku) && k === 0 ? sku : `885${pad(i)}${k}${rnd(1000)}`, u, m]).sort(() => rnd(3) - 1);
    if (!rows.length) rows.push([`886${pad(i)}`, 'ลัง', 24]);
    rows.forEach((r) => r05.push([r[0], sku, r[2]]));
    const sys = 5 + rnd(40); let eff = rnd(45); if (eff === sys) eff++;
    items.push({ sku, r05: rows, scanned: rnd(4) ? rows[rnd(rows.length)][0] : '', sys, eff });
  }
  await seed(app.page, items);
  await open(app.page);
  const bySku = new Map(items.map((it) => [it.sku, it])); const sent = new Map();
  for (const [t, dir] of [['ords', -1], ['irps', 1]]) {
    await tab(app.page, t);
    for (let n = 1; ; n++) {
      const text = await exportDoc(app.page, `${t.toUpperCase()}${pad(n)}`);
      if (text === null) break;
      for (const [bc, qty] of cells(text)) {
        const hit = r05.filter((r) => r[0] === bc);
        expect(hit.length, `บาร์โค้ด ${bc} ต้องมีเจ้าของเดียว`).toBe(1);
        const [, sku, mult] = hit[0]; const it = bySku.get(sku);
        expect(mult, `${sku} → ${bc}`).toBe(1);
        expect(Number(qty), sku).toBe(dir * (it.eff - it.sys));
        expect(sent.has(sku), `${sku} ส่งซ้ำ`).toBe(false);
        sent.set(sku, bc);
      }
      expect(n).toBeLessThan(40);
    }
  }
  const noBase = items.filter((it) => !it.r05.some((r) => r[2] === 1)).map((it) => it.sku);
  expect(noBase.length).toBeGreaterThan(10);                                                   // ข้อมูลสุ่มต้องมีเคสนี้จริง ไม่งั้นข้อถัดไปผ่านเปล่า
  expect([...sent.keys()].sort()).toEqual(items.map((it) => it.sku).filter((s) => !noBase.includes(s)).sort());   // ที่เหลือส่งครบ ไม่ตกสักตัว
  // ยิงบาร์โค้ดหน่วยเล็กสุดจริง → ไฟล์ใช้ตัวนั้น
  for (const it of items) { const s = it.r05.find((r) => r[0] === it.scanned); if (s && s[2] === 1) expect(sent.get(it.sku), it.sku).toBe(it.scanned); }
  await closeApp(app);
});

test('★ ไม่มีบาร์โค้ดหน่วยเล็กสุด: ไม่ลงไฟล์ แต่ไม่หายเงียบ — ป้าย · ท้ายตาราง · ยอดท้ายตาราง · toast · ปุ่ม 📦/Excel ยังมีครบ', async ({ browser }) => {
  const app = await bootBare(browser);
  const items = [
    ...['N1', 'N2', 'N3'].map((sku) => ({ sku, r05: [['BX-' + sku, 'โหล', 12]], scanned: 'BX-' + sku })),   // อยู่บนสุดของข้อมูล — ถ้าไม่ย้ายไปท้ายจะกินที่ในหน้า 1
    { sku: 'Z1', r05: [['8850000001110', 'ขวด', 1]], zero: true },
    ...Array.from({ length: 22 }, (_, i) => ({ sku: 'A' + pad(i + 1), r05: [['8852000000' + pad(i + 1), 'ขวด', 1]] })),
  ];
  await seed(app.page, items);
  await open(app.page);
  let t = await table(app.page);
  expect(t.rows.map((r) => r.sku)).toEqual(Array.from({ length: 20 }, (_, i) => 'A' + pad(i + 1)));
  expect(t.count).toContain('26 รายการ');
  expect(t.count).toContain('ไม่ปรับสต็อก 1 (ท้ายตาราง)');
  expect(t.count).toContain('ไม่มีบาร์โค้ด 3 (ไม่ลงไฟล์)');
  const badge0 = await app.page.evaluate(() => _countAdjustDocItems());
  expect(badge0).toBe(26);

  await newToasts(app.page);
  expect(codes(await exportDoc(app.page, 'ORDS1'))).toHaveLength(20);
  expect(await newToasts(app.page)).toEqual(['Export ORDS 20 รายการ → 🗂️ ORDS1']);              // หน้านี้ไม่มีแถวแบบนั้น — ยังไม่เตือน
  expect(codes(await exportDoc(app.page, 'ORDS2'))).toEqual(['8852000000021', '8852000000022']);   // กดซ้ำที่หน้าเดิมจนหมด
  expect(await newToasts(app.page)).toEqual(['Export ORDS 2 รายการ → 🗂️ ORDS2 · ข้าม 1 (แก้เป็น 0)', NO_BC(3)]);
  expect(await app.page.evaluate((m) => window.__kinds[m], NO_BC(3))).toBe('warn');              // success/info ถูกเพดาน toast ดันทิ้งได้ — คำเตือนนี้ต้องไม่ถูกดัน
  expect(await exportDoc(app.page, 'ORDS3')).toBeNull();
  expect(await newToasts(app.page)).toEqual(['ไม่มีรายการให้ Export ตามแท็บที่เลือก · ข้าม 1 (แก้เป็น 0)', NO_BC(3)]);   // เหลือค้างเพราะส่งไม่ได้ ไม่ใช่ส่งครบ

  t = await table(app.page);
  expect(t.rows.map((r) => [r.sku, r.noBc])).toEqual([['N1', true], ['N2', true], ['N3', true], ['Z1', false]]);
  expect(t.rows.map((r) => r.title === null)).toEqual([true, true, true, false]);               // ไม่มีบาร์โค้ด = ไม่มี tooltip บาร์โค้ด
  expect(await app.page.evaluate(() => _countAdjustDocItems())).toBe(4);                        // ยังนับเป็นงานค้างของใบ (คีย์เอง)

  // Excel = ทุกแถวที่จำนวน > 0 (รวมที่ไม่มีบาร์โค้ด — ไว้ให้คนคีย์เอง) และไม่เตือนว่า "ไม่ลงไฟล์" (อยู่ในไฟล์ Excel ครบ)
  const xls = await app.page.evaluate(() => { let aoa = null; const w = XLSX.writeFile; XLSX.writeFile = (wb) => { aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }); }; exportAdjustDocExcel(); XLSX.writeFile = w; return aoa; });
  expect(xls.slice(1).map((r) => r[1])).toEqual(['N1', 'N2', 'N3']);
  expect(await newToasts(app.page)).toEqual(['Export ORDS 3 รายการ (Excel) สำเร็จ · ข้าม 1 (แก้เป็น 0)']);

  // เส้นทางที่ไม่มีเลขที่เอกสาร (ปิดประวัติ): เตือนเหมือนกัน ทั้งตอนมีไฟล์ออกและตอนไม่เหลืออะไรให้ส่ง
  const direct = async (list) => { await seed(app.page, list); return app.page.evaluate(async () => { ADJUST_DOC_HISTORY = false; exportAdjustDocText(); return window.__exports.length ? window.__exports[0].text() : null; }); };
  expect(codes(await direct([items[0], items[4]]))).toEqual(['8852000000001']);
  expect(await newToasts(app.page)).toEqual(['Export ORDS 1 รายการ (Text) สำเร็จ', NO_BC(1)]);
  expect(await direct([items[0]])).toBeNull();
  expect(await newToasts(app.page)).toEqual(['ไม่มีรายการให้ Export ตามแท็บที่เลือก', NO_BC(1)]);

  // เหลือแต่แถวที่ส่งไม่ได้เกินหนึ่งหน้า → บอกจำนวนทั้งแท็บ ไม่ใช่เฉพาะหน้าที่เห็น
  await seed(app.page, Array.from({ length: 25 }, (_, i) => ({ sku: 'N' + pad(i + 1), r05: [['BX' + i, 'โหล', 12]] })));
  await open(app.page); await newToasts(app.page);
  expect(await exportDoc(app.page, 'ORDS4')).toBeNull();
  expect(await newToasts(app.page)).toEqual(['ไม่มีรายการให้ Export ตามแท็บที่เลือก', NO_BC(25)]);
  await closeApp(app);
});

test('หน้าที่เห็นไม่มีแถวที่ลงไฟล์ได้ แต่แท็บยังมีของต้องส่ง → พากลับหน้า 1 + บอกจำนวน (ห้ามบอกว่า "ไม่มีรายการ")', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, [
    ...Array.from({ length: 22 }, (_, i) => ({ sku: 'A' + pad(i + 1), r05: [['8852000000' + pad(i + 1), 'ขวด', 1]] })),
    ...Array.from({ length: 5 }, (_, i) => ({ sku: 'N' + (i + 1), r05: [['BX' + i, 'โหล', 12]] })),
    ...Array.from({ length: 13 }, (_, i) => ({ sku: 'M' + pad(i + 1), r05: [['CX' + i, 'โหล', 12]] })),
  ]);
  await open(app.page);
  await app.page.evaluate(() => { for (const s of ['A021', 'A022']) setAdjDocQty(s, '0'); setAdjDocPage(2); });   // หน้า 2 = 2 แถวที่เพิ่งแก้เป็น 0 + 18 แถวไม่มีบาร์โค้ด
  await newToasts(app.page);
  expect(await exportDoc(app.page, 'ORDS1')).toBeNull();
  expect(await newToasts(app.page)).toEqual(['หน้านี้ไม่มีแถวที่ลงไฟล์ได้ — ยังเหลือที่ต้องส่ง 20 รายการ กด Export Text อีกครั้ง']);
  expect((await table(app.page)).page).toBe(1);
  expect(codes(await exportDoc(app.page, 'ORDS1'))).toHaveLength(20);
  await closeApp(app);
});

test('🗂️ ประวัติ: เก็บบาร์โค้ดที่ส่งจริง · แสดงใต้รหัสสินค้า · เอกสารเก่าที่ส่งด้วย SKU ยังซ่อนแถว/คืนรายการได้', async ({ browser }) => {
  const app = await bootBare(browser);
  await seed(app.page, REAL_PATTERNS);
  // เอกสารรุ่นก่อน (6 ช่อง ไม่มีบาร์โค้ด) ของ GONE อยู่ในประวัติแล้ว
  await app.page.evaluate(() => { window.__store['stock_sessions/SRC_adjhist'] = { countResetAt: _countResetAt, updatedBy: 'Old', entries_json: JSON.stringify([{ no: 'ORDSOLD', dir: 'ords', at: '2026-12-25T06:00:00.000Z', by: 'Old', rows: [['GONE', 2, 2, null, '', '']] }]) }; });
  await open(app.page);
  await app.page.waitForFunction(() => _adjHist && _adjHist.entries.length === 1);
  expect((await table(app.page)).rows.map((r) => r.sku)).not.toContain('GONE');
  const text = await exportDoc(app.page, 'ORDSNEW');
  const want = REAL_PATTERNS.filter((p) => p.sku !== 'GONE');
  expect(codes(text)).toEqual(want.map((p) => p.want));
  const ent = await store(app.page);
  expect(ent.find((e) => e.no === 'ORDSNEW').rows).toEqual(want.map((p) => [p.sku, 2, 2, null, '', '', p.want]));   // ไฟล์กับประวัติเป็นค่าชุดเดียวกัน
  expect(ent.find((e) => e.no === 'ORDSOLD').rows).toEqual([['GONE', 2, 2, null, '', '']]);                        // เอกสารเก่าไม่ถูกแก้
  const shown = await app.page.evaluate(() => {
    document.getElementById('adjHistPopupOverlay').style.display = 'flex'; _adjHistExpanded.add('ORDSNEW'); _adjHistExpanded.add('ORDSOLD'); renderAdjHistTable();
    return [...document.querySelectorAll('#adjHistBody table')].map((tb) => [...tb.tBodies[0].rows].map((tr) => [...tr.children[1].childNodes].map((n) => n.textContent)));
  });
  expect(shown).toEqual([want.map((p) => [p.sku, p.want]), [['GONE']]]);
  // ↩ คืนรายการของเอกสารเก่า → แถวกลับมา และส่งใหม่ได้ด้วยบาร์โค้ด (ขั้นตอนแก้ไฟล์แบบเดิมที่ยังไม่ได้นำเข้า)
  await app.page.evaluate(() => undoAdjHistEntry('ORDSOLD'));
  expect((await table(app.page)).rows.map((r) => r.sku)).toEqual(['GONE']);
  expect(codes(await exportDoc(app.page, 'ORDSRE'))).toEqual(['8850000000413']);
  await closeApp(app);
});

test('★ 🗂️ ช่อง "หน่วย" ในประวัติ (ไว้เทียบกับใบใน ProMaxx): หน่วยเล็กสุดเสมอแม้ยิงกล่อง/โหล · ใบเก่าที่ส่งด้วย SKU และใบนำเข้าก็มี · ไม่มีหน่วยเล็กสุด = "—" ห้ามโชว์หน่วยใหญ่', async ({ browser }) => {
  const app = await bootBare(browser);
  const baseUnit = (p) => p.r05.find((r) => r[2] === 1)[1];
  const evil = '<img src=x onerror="window.__xss=1">';
  await seed(app.page, [...REAL_PATTERNS, { sku: 'BIGONLY', r05: [['8853000000017', 'ลัง', 24]] }, { sku: 'NOR05', r05: [] }]);
  await open(app.page);
  const sheet = await app.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#adjustDocBody tr')].map((tr) => [tr.children[1].textContent.trim(), tr.children[3].textContent.trim()])));
  await exportDoc(app.page, 'ORDSNEW');
  const skus = [...REAL_PATTERNS.map((p) => p.sku), 'BIGONLY', 'NOR05', 'ไม่มีในระบบ'];
  const docs = await app.page.evaluate(({ skus, evil }) => {
    // R05.105 (ราคา) บอกหน่วยอื่น → ต้องไม่มีผล: โหลดเฉพาะตอนเปิด 📦 หน่วยในประวัติจะแกว่งตามจังหวะโหลด
    for (const s of skus) _priceMap.set(s, { unit: 'หน่วยจาก R05.105', price: 1 });
    state.skuDirectMap.set('EVIL', { barcode: 'X', unitName: evil });
    _adjHist.entries.push(
      { no: 'ORDSOLD', dir: 'ords', at: '2026-12-25T06:00:00.000Z', by: 'Old', rows: skus.map((s) => [s, 3, 5, 45, 'L1', '']) },                          // ส่งก่อนมีบาร์โค้ด (6 ช่อง) · เภสัชแก้ 5 → 3 ก่อนส่ง
      { no: 'IRPSERP', dir: 'irps', at: '2026-12-24T06:00:00.000Z', by: '', src: 'erp', file: 'f.CSV', impBy: 'P', impAt: '', rows: [['BOX', 30, 30, null, '', ''], ['EVIL', 1, 1, null, '', '']] });
    document.getElementById('adjHistPopupOverlay').style.display = 'flex';
    for (const e of _adjHist.entries) _adjHistExpanded.add(e.no);
    renderAdjHistTable();
    return [...document.querySelectorAll('#adjHistBody table')].map((tb) => ({
      head: [...tb.tHead.rows[0].cells].map((c) => c.textContent),
      rows: [...tb.tBodies[0].rows].map((tr) => [...tr.cells].map((c) => c.textContent)) }));
  }, { skus, evil });
  expect(docs).toHaveLength(3);
  for (const d of docs) {
    expect(d.head).toEqual(['ลำดับ', 'รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'จำนวน', 'LOT', 'EXP', 'ราคา']);   // ลำดับ ชื่อ→หน่วย→จำนวน เหมือนตาราง 📦
    for (const r of d.rows) expect(r).toHaveLength(d.head.length);                                            // หัวกับช่องไม่เหลื่อมกัน
  }
  const [now, old, erp] = docs.map((d) => d.rows.map((r) => r.slice(3, 5)));                                  // [หน่วย, จำนวน]
  const units = REAL_PATTERNS.map(baseUnit);
  expect(now).toEqual(units.map((u) => [u, '2']));
  expect(old).toEqual([...units, '—', '—', '—'].map((u) => [u, '3']));                                        // จำนวนที่ส่งจริง (3 ไม่ใช่ 5) · BIGONLY มีแต่ "ลัง" → "—" (3 ลัง ไม่ใช่สิ่งที่สั่งปรับ)
  expect(erp).toEqual([['แผง', '30'], [evil, '1']]);
  expect(REAL_PATTERNS.map((p) => sheet[p.sku])).toEqual(units);                                              // หน่วยเดียวกับที่เห็นบนตาราง 📦 ตอนส่ง
  expect(await app.page.evaluate(() => [document.querySelectorAll('#adjHistBody img').length, window.__xss])).toEqual([0, undefined]);
  await closeApp(app);
});

test('จอ: ชี้ที่รหัสสินค้าเห็นบาร์โค้ด+หน่วยที่จะลงไฟล์ · ค่าจากไฟล์ CSV ถูก escape ทั้งตารางและประวัติ', async ({ browser }) => {
  const app = await bootBare(browser);
  const evil = '"><img src=x onerror="window.__xss=1">';
  await seed(app.page, [pattern('BOX'), { sku: 'EVIL', r05: [[evil, 'ขวด', 1]] }]);
  await open(app.page);
  const t = await table(app.page);
  expect(t.rows.map((r) => r.title)).toEqual(['บาร์โค้ดในไฟล์ Export Text: 8850000000130 (แผง)', `บาร์โค้ดในไฟล์ Export Text: ${evil} (ขวด)`]);
  await exportDoc(app.page, 'ORDS1');
  await app.page.evaluate(() => { document.getElementById('adjHistPopupOverlay').style.display = 'flex'; _adjHistExpanded.add('ORDS1'); renderAdjHistTable(); });
  expect(await app.page.evaluate(() => [document.querySelectorAll('#adjHistBody img, #adjustDocBody img').length, window.__xss])).toEqual([0, undefined]);
  await closeApp(app);
});

test('WH และเส้นทางที่ไม่มีเลขที่เอกสาร ใช้บาร์โค้ดหน่วยเล็กสุดเหมือนกัน · แท็บ IRPS ด้วย', async ({ browser }) => {
  const app = await bootBare(browser);
  const items = [pattern('BOX'), { ...pattern('400118X'), eff: 15 }];                         // BOX = ขาด 2 · 400118X = เกิน 5
  await seed(app.page, items, { branch: 'WH', role: 'supervisor' });
  await open(app.page);
  expect(cells(await exportDoc(app.page, 'ORDSWH')).map((c) => c.slice(0, 2))).toEqual([['8850000000130', '2']]);
  await tab(app.page, 'irps');
  expect(cells(await exportDoc(app.page, 'IRPSWH')).map((c) => c.slice(0, 2))).toEqual([['8856570180015', '5']]);
  await seed(app.page, items);
  const direct = await app.page.evaluate(async () => { ADJUST_DOC_HISTORY = false; _adjDocFilter = 'ords'; exportAdjustDocText(); return window.__exports[0].text(); });
  expect(codes(direct)).toEqual(['8850000000130']);
  await closeApp(app);
});

test('★ ทางถอย: สวิตช์ปิด = คอลัมน์แรกเป็น SKU · ประวัติ 6 ช่อง · ไม่มีป้าย/tooltip/ข้อความใหม่ · แถวที่ไม่มีบาร์โค้ดส่งได้เหมือนเดิม', async ({ browser }) => {
  const app = await bootBare(browser);
  const items = [{ sku: 'N1', r05: [['BX-N1', 'โหล', 12]] }, ...REAL_PATTERNS];
  await seed(app.page, items, { on: false });
  await open(app.page);
  const t = await table(app.page);
  expect(t.rows.map((r) => [r.sku, r.title, r.noBc])).toEqual(items.map((it) => [it.sku, null, false]));   // ลำดับเดิมตามข้อมูล (N1 ไม่ถูกย้ายไปท้าย)
  expect(t.count).toBe(`${items.length} รายการ`);
  expect(codes(await exportDoc(app.page, 'ORDS1'))).toEqual(items.map((it) => it.sku));
  expect((await store(app.page))[0].rows).toEqual(items.map((it) => [it.sku, 2, 2, null, '', '']));
  expect(await newToasts(app.page)).toEqual([`Export ORDS ${items.length} รายการ → 🗂️ ORDS1`]);
  await closeApp(app);
});
