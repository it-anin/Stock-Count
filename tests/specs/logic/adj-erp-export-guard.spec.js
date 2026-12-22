// 🔒 ด่านเอกสารที่ส่งออกก่อนแนบรายงาน R02.102 (21 ธ.ค. 2026 · ผู้ใช้สั่ง "ห้ามอัปโหลดไฟล์ถ้ายังไม่ได้ระบุเลขที่เอกสารที่ Export Text · ตรวจกับ Firestore")
//   การ์ด "รายงาน R02.102 (ใช้ตรวจสอบ StockAdj)" ในป็อปอัพ 📦 แนบไฟล์ได้เมื่อประวัติปรับปรุงของรอบนี้ ({branch}_adjhist — อ่านสดจาก Firestore) มี "เอกสารที่ส่งออก" ≥ 1 ใบ
//   เอกสารที่ส่งออก = Export Text + ระบุเลขที่เอกสารสำเร็จ (ไม่มี src) · ที่ 📥 นำเข้า Report (src:'erp') ไม่ปลดล็อก · ไม่เช็คเนื้อไฟล์ · ไม่มีทางลัด · อ่านประวัติไม่ได้ = ไม่ผ่าน
//
// เทสนี้ตรึง 13 ด้าน (17 ข้อทดสอบ) — ★ = ข้อที่พังแล้วผู้ใช้แนบ R02.102 ได้ทั้งที่ยังไม่ได้ส่งออก หรือแนบไม่ได้ทั้งที่ส่งออกแล้ว
//   1. ค่าที่ส่งมอบ: สวิตช์เปิด · หมดเวลา 8 วิ · หน้าต่าง 📝 มี id หมายเหตุ
//   2. เงื่อนไขเปิดด่าน (_adjErpGuardOn) ทุก role/สาขา + นับเฉพาะเอกสารที่ส่งออก (_adjExportedDocCount)
//   3. ★ ตัดสินสดตอนแนบไฟล์ (handleAdjErpFiles): ไม่มีประวัติ · มีที่ส่งออก · มีแต่ที่นำเข้า · ประวัติรอบเก่า · ข้อมูลเสีย · ไม่มี Cloud · อ่านล้ม
//   4. หมดเวลา → ปฏิเสธ + บอกเหตุผล (ไม่ค้าง "กำลังตรวจ")
//   5. สาขา/รอบเปลี่ยนระหว่างอ่าน → ทิ้งเงียบ ไม่เขียนอะไร · ผู้ใช้หมดสิทธิ์/ปิดประวัติระหว่างอ่าน · ผลอ่านสดที่ถูกแซงไม่ทับของใหม่กว่า · อ่านสดแซงการโหลดทั่วไปที่ค้างมาก่อน (token)
//   6. ★ กดการ์ด (openAdjErpFilePicker): ตรวจสดก่อนเปิดหน้าต่างเลือกไฟล์ · ค่าในเครื่องเก่า (เครื่องอื่นเพิ่ง Export / เพิ่ง ↩) · กดซ้ำ · สิทธิ์คลิกหมด · busy
//   7. ★ การ์ด 3 สถานะ: ปลดล็อก · ล็อก+ยังไม่แนบ · ล็อก+มีข้อมูลเดิม · กำลังตรวจ · ยังไม่รู้ประวัติ (ไม่กะพริบเป็นล็อก) · รอบ/สาขาเปลี่ยน
//   8. ประวัติเปลี่ยน (โหลด/Export/↩/logout) → การ์ดล็อก/ปลดล็อกเอง · _adjHistApply ตั้ง "รู้แล้ว" เอง
//   9. ผลที่แนบไว้แล้วใช้ต่อได้ — Guard บล็อกเฉพาะการแนบครั้งใหม่
//  10. 📥 นำเข้า Report ไม่ปลดล็อกและไม่ถูกด่านกั้น
//  11. หน้าต่าง 📝: หมายเหตุบอกว่าเลขที่เอกสารปลดล็อกการ์ด (ด่านปิด = ข้อความเดิม · ไม่สะสมซ้ำ)
//  12. ★ ทางถอย: สวิตช์ปิด / ADJUST_DOC_HISTORY ปิด = เท่าก่อนมีด่านทุกจุด (ไม่อ่านประวัติ · การ์ดเดิมทุกตัวอักษร · เปิดหน้าต่างเลือกไฟล์ทันที)
//  13. WH/KKL/SSS: อ่านเอกสาร {สาขา}_adjhist ของสาขาตัวเอง
// (ข้อมูลสังเคราะห์ทั้งหมด · Firestore จำลองในหน้า — กฎจริง/สองเครื่องอยู่ที่ specs/e2e/adj-erp-export-guard-sync.spec.js)
const { test, expect, bootBare, closeApp } = require('../../lib/hooks');

const EPOCH = '2026-09-20T01:00:00.000Z';
const OLD_EPOCH = '2026-08-05T01:00:00.000Z';

// ── ไฟล์ R16.104 สังเคราะห์ (หัวคอลัมน์ตามไฟล์จริง) — ใบ ORDS 1 ใบของ SRC (SYSBRANCHID 0 · หน้าร้าน SYSWAREHOUSEID 1)
const HDR = ['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'REFERENCENO1', 'SYSVOUCHERID', 'SYSSALEID', 'TOTAL', 'TOTALVAT', 'GRANDTOTAL', 'FCANCEL',
  'TAXRATE', 'SYSPERSONID', 'SYSBRANCHID', 'FPROCESS', 'SCANCODE', 'ITEMNAME', 'SYSUNITID', 'BASEQUANTITY', 'QUANTITY', 'SYSITEMID', 'PRICE',
  'AMOUNT', 'DETAILNO', 'ITEMID', 'ITEMNAME', 'TOTALTRADDISCHAVEVAT', 'TOTALTRADDISCNONEVAT', 'FSTOCKMAIN', 'FMLDISCOUNTITEM', 'FMLDISCOUNTROW',
  'DISCOUNTPROMOTION', 'NAME'];
function line({ date, no, sku, qty, wh = '1', branch = '0' }) {
  const r = Array(HDR.length).fill('');
  r[0] = wh; r[1] = date; r[2] = no; r[9] = '0'; r[12] = branch; r[14] = sku; r[17] = String(qty); r[18] = String(qty); r[23] = sku; r[31] = 'สาขาทดสอบ';
  return r;
}
const csvText = (rows) => [HDR, ...rows].map((r) => r.join(',')).join('\r\n');
const FILE = csvText([line({ date: '22/9/2026 10:00', no: 'ORDSBY001', sku: 'A01', qty: 2 })]);
// สาขาอื่นในไฟล์เดียวกัน: KKL = SYSBRANCHID 4 · SSS = SYSBRANCHID 5 · WH = คลัง 0 ของสาขา 0
const FILE_FOR = { SRC: FILE, KKL: csvText([line({ date: '22/9/2026 10:00', no: 'ORDSBY001', sku: 'A01', qty: 2, branch: '4' })]),
  SSS: csvText([line({ date: '22/9/2026 10:00', no: 'ORDSBY001', sku: 'A01', qty: 2, branch: '5' })]),
  WH: csvText([line({ date: '22/9/2026 10:00', no: 'ORDSBY001', sku: 'A01', qty: 2, wh: '0' })]) };

// ── ข้อความที่ผู้ใช้เห็น (ตรงตามที่ผู้ใช้อนุมัติ · แก้ที่นี่ต้องแก้ index.html คู่กัน)
const T = {
  clickLocked: 'warn|ยังแนบ R02.102 ไม่ได้ — ต้อง Export Text และระบุเลขที่เอกสารก่อน',
  fileLocked: 'warn|ไม่มีเอกสารที่ส่งออกในรอบนี้แล้ว (อาจถูก ↩ คืนรายการ) — ไม่ได้แนบไฟล์',
  cloudFail: (e) => `warn|ตรวจประวัติจาก Cloud ไม่ได้ ลองใหม่ (${e})`,
  unlockedAgain: 'info|ปลดล็อกแล้ว — กดการ์ดอีกครั้ง',
  busy: 'warn|กำลังตรวจไฟล์ Report ก่อนหน้า — รอสักครู่',
  saved: (s) => s.startsWith('success|ตรวจกับ Report แล้ว · ORDS 1 ใบ — บันทึกแล้ว'),
};
const OPEN_NO_DATA = 'อัปโหลดหลังจากอัปไฟล์ TEXT เข้า Promaxx แล้ว';                       // ปลดล็อก + ยังไม่แนบ (ข้อความที่ผู้ใช้แก้ใน HTML 11 ธ.ค.)
const OLD_NO_DATA = 'แนบ R02.102 จาก ProMaxx ช่วงวันเริ่มรอบนับ–วันนี้ เพื่อดูว่ารายการไหนทำเข้าระบบแล้ว';   // ข้อความ JS เดิมก่อนมีด่าน (ด่านปิด = กลับเป็นข้อความนี้)
const LOCKED_NO_DATA = '🔒 ต้อง Export Text และระบุเลขที่เอกสารก่อน จึงแนบรายงานได้';
const LOCK_TIP = 'ต้องมีเอกสารที่ส่งออก (Export Text + เลขที่เอกสาร) อย่างน้อย 1 ใบในรอบนี้';
const LOCK_SUFFIX = ' · 🔒 แนบใหม่ได้หลัง Export Text';
const NOTE_SUFFIX = ' · หลังดาวน์โหลดแล้วจึงแนบรายงาน R02.102 ที่การ์ด 🧾 ได้';
// ✅ ด่านผ่าน (22 ธ.ค. 2026 · ผู้ใช้เลือก "เพิ่มข้อความบนการ์ด") — เดิมผ่านเงียบ หน้าตาเหมือนก่อนมีด่านจนแยกไม่ออกว่าด่านทำงานอยู่ · n = เอกสารที่ส่งออก (ไม่นับที่ 📥 นำเข้า)
const OPEN_OK = (n) => `✅ มีเอกสารที่ส่งออกแล้ว ${n} ใบ — แนบรายงานได้`;      // ปลดล็อก + ยังไม่แนบ
const OPEN_TIP = (n) => `มีเอกสารที่ส่งออกในรอบนี้ ${n} ใบ — แนบรายงานได้`;      // tooltip บรรทัดแรก
const OPEN_SUFFIX = (n) => ` · ✅ ส่งออกแล้ว ${n} ใบ`;                            // ต่อท้ายข้อความของข้อมูลที่แนบแล้ว
const BASE_TIP = 'กดเพื่อแนบ R02.102 (หรือ R16.104 / R16.103) · เลือกได้หลายไฟล์ · ไฟล์ใหม่ทับเฉพาะช่วงวันที่ของมัน';

// เอกสารที่ส่งออก (Export Text) / ที่นำเข้า (📥 นำเข้า Report · src:'erp') — รูปเดียวกับที่ _adjHistToDoc เก็บ
const EXPORTED = { no: 'ORDSBY006260900001', dir: 'ords', at: '2026-09-21T03:00:00.000Z', by: 'Pharm', rows: [['A01', 2, 2, null, '', '']] };
const IMPORTED = { no: 'ORDSBY006260900009', dir: 'ords', at: '2026-09-21T03:00:00.000Z', by: '', src: 'erp', file: 'x.csv', impBy: 'Pharm', impAt: '2026-09-22T00:00:00.000Z', rows: [['A02', 1, 1, null, '', '']] };

async function boot(browser) {
  const app = await bootBare(browser);
  await app.page.evaluate(() => {
    window.__toasts = []; toast = (m, type) => { window.__toasts.push(`${type || 'info'}|${m}`); };
    _refreshAdjMaster = async () => {};   // ไม่ดึง LOT/ราคาจาก Supabase (นอก 127.0.0.1)
    // ปุ่มเลือกไฟล์ของการ์ด 🧾 / ปุ่ม 📥: นับการสั่งเปิดจากโค้ด (ไม่เปิดหน้าต่างจริง) — เทสคลิกจริงลบตัวดักนี้เอง
    window.__pickerClicks = 0; window.__importClicks = 0;
    document.getElementById('adjErpFileInput').click = () => { window.__pickerClicks++; };
    const imp = document.getElementById('adjHistImportInput'); if (imp) imp.click = () => { window.__importClicks++; };
    // Firestore จำลอง: get() (บันทึกพารามิเตอร์ · หน่วง/ค้าง/ล้มได้เฉพาะ _adjhist) + runTransaction (get/set) เหมือนสเปกการ์ด 🧾
    window.__store = {}; window.__reads = []; window.__txWrites = []; window.__getFail = null; window.__getGate = null; window.__getHang = false;
    const ref = (p) => ({ path: p, get: async (opts) => {
      window.__reads.push(p + (opts && opts.source ? ':' + opts.source : ''));
      const d = window.__store[p];   // คำตอบของเซิร์ฟเวอร์ตรึงตั้งแต่ตอนส่งคำขอ (อ่านที่ค้างที่ประตู = ได้ข้อมูล ณ ตอนนั้น ไม่ใช่ของที่เปลี่ยนทีหลัง)
      if (p.endsWith('_adjhist')) {
        if (window.__getHang) await new Promise(() => {});
        if (window.__getGate) await window.__getGate;
        if (window.__getFail) throw new Error(window.__getFail);
      }
      return { exists: !!d, data: () => d };
    } });
    window.__fakeDb = {
      collection: (c) => ({ doc: (id) => ref(c + '/' + id) }),
      runTransaction: async (fn) => {
        let pending = null;
        await fn({ get: async (r) => { const d = window.__store[r.path]; return { exists: !!d, data: () => d }; }, set: (r, data) => { pending = [r.path, data]; } });
        if (pending) { window.__store[pending[0]] = { ...pending[1], updatedAt: { toDate: () => new Date('2026-10-06T09:05:00.000Z') } }; window.__txWrites.push(pending[0]); }
      },
    };
    window.__histDoc = (entries, epoch) => ({ countResetAt: epoch, entries_json: typeof entries === 'string' ? entries : JSON.stringify(entries),
      updatedBy: 'X', updatedAt: { toDate: () => new Date('2026-10-06T08:00:00.000Z') } });
    window.__put = (branch, entries, epoch) => { window.__store[`stock_sessions/${branch}_adjhist`] = window.__histDoc(entries, epoch); };
  });
  return app;
}
// ตั้งสถานะ: สาขา/role/รอบ + ด่านเปิด · hist = entries ของประวัติใน "Firestore จำลอง" (undefined = ไม่มีเอกสาร) · mem = ค่าในเครื่อง (_adjHist) ถ้าต้องการให้ต่างจาก Firestore
async function seed(page, { branch = 'SRC', role = 'pharmacist', hist, histEpoch = EPOCH, mem, memLoaded = false, switchOn = true, historyOn = true, db = true } = {}) {
  await page.evaluate(({ branch, role, EPOCH, hist, histEpoch, mem, memLoaded, switchOn, historyOn, db }) => {
    ADJUST_DOC_ERP_CHECK = true; ADJ_ERP_WH = true; ADJUST_DOC_HISTORY = historyOn; ADJ_ERP_REQUIRE_EXPORT_DOC = switchOn;
    ADJ_ERP_GUARD_TIMEOUT_MS = 8000;
    currentBranch = branch; currentRole = role; currentUser = 'Pharm'; _countResetAt = EPOCH;
    _adjErp = null; _adjErpBusy = false; _adjErpGuardChecking = false; _adjErpFilter = 'all'; _adjHist = null; _adjHistLoadedFor = null;
    window.__store = {}; window.__reads = []; window.__txWrites = []; window.__toasts = []; window.__getFail = null; window.__getGate = null; window.__getHang = false;
    window.__pickerClicks = 0; window.__importClicks = 0;
    _db = db ? window.__fakeDb : null;
    if (hist !== undefined) window.__put(branch, hist, histEpoch);
    if (mem !== undefined) { _adjHist = mem === null ? null : { branch, countResetAt: EPOCH, entries: mem, updatedBy: 'X', updatedAt: '' }; }
    if (memLoaded) _adjHistLoadedFor = branch;
    _refreshAdjErpCard();
  }, { branch, role, EPOCH, hist, histEpoch, mem, memLoaded, switchOn, historyOn, db });
}
const upload = (page, text = FILE) => page.evaluate(async (text) => {
  await handleAdjErpFiles({ target: { files: [new File([text], 'r16104.csv', { type: 'text/csv' })] } });
}, text);
const card = (page) => page.evaluate(() => {
  const c = document.getElementById('adjErpCard');
  return { shown: getComputedStyle(c).display !== 'none', text: document.getElementById('adjErpInfo').textContent, badge: document.querySelector('#adjErpBadge span').textContent,
    title: c.title, locked: c.classList.contains('adj-card-locked'), done: c.classList.contains('adj-card-done') };
});
const toasts = (page) => page.evaluate(() => window.__toasts.slice());
const histReads = (page) => page.evaluate(() => window.__reads.filter((r) => r.includes('_adjhist')));
const written = (page) => page.evaluate(() => ({ erp: !!window.__store['stock_sessions/SRC_adjerp'], tx: window.__txWrites.slice(), local: !!_adjErp, busy: _adjErpBusy, checking: _adjErpGuardChecking }));
// สิทธิ์คลิก (user activation) — เบราว์เซอร์เปิดหน้าต่างเลือกไฟล์ได้เฉพาะตอนเพิ่งมีการคลิก · จำลองให้แน่นอน (evaluate ไม่มี gesture จริง)
const activation = (page, active) => page.evaluate((a) => { Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ isActive: a }) }); }, active);

test('ค่าที่ส่งมอบ: ด่านเปิดเป็นค่าเริ่มต้น · หมดเวลา 8 วิ · หน้าต่าง 📝 มีช่องหมายเหตุที่ JS ต่อข้อความได้ · HTML ใต้ชื่อการ์ดเป็นข้อความที่ผู้ใช้แก้', async ({ browser }) => {
  const app = await boot(browser);
  const v = await app.page.evaluate(() => ({
    sw: ADJ_ERP_REQUIRE_EXPORT_DOC, ms: ADJ_ERP_GUARD_TIMEOUT_MS, fns: ['_adjErpGuardOn', '_adjExportedDocCount', '_adjGuardFreshRead', '_adjErpGuardCheck', '_adjErpGuardLocal'].map((f) => typeof window[f]),
    note: !!document.getElementById('adjDocNoNote'), html: document.getElementById('adjErpInfo').textContent,
    name: document.querySelector('#adjErpCard .upload-file-name').textContent, hist: ADJUST_DOC_HISTORY, loadedFor: _adjHistLoadedFor,
  }));
  expect(v).toEqual({ sw: true, ms: 8000, fns: ['function', 'function', 'function', 'function', 'function'], note: true, html: OPEN_NO_DATA,
    name: 'รายงาน R02.102 (ใช้ตรวจสอบ StockAdj)', hist: true, loadedFor: null });
  await closeApp(app);
});

test('เงื่อนไขเปิดด่าน: เภสัช/หัวหน้า SRC·KKL·SSS + หัวหน้าคลัง WH · พนักงานคลัง/ผู้ช่วยไม่เข้าข่าย · สวิตช์/ประวัติ/ERP/WH ปิด = ด่านปิด · นับเฉพาะเอกสารที่ส่งออก', async ({ browser }) => {
  const app = await boot(browser);
  const on = async (opts, patch = '') => { await seed(app.page, opts); return app.page.evaluate((p) => { if (p) (0, eval)(p); return _adjErpGuardOn(); }, patch); };
  expect(await on({ branch: 'SRC', role: 'pharmacist' })).toBe(true);
  expect(await on({ branch: 'KKL', role: 'supervisor' })).toBe(true);
  expect(await on({ branch: 'SSS', role: 'pharmacist' })).toBe(true);
  expect(await on({ branch: 'WH', role: 'supervisor' })).toBe(true);
  expect(await on({ branch: 'WH', role: 'warehouse' })).toBe(false);          // พนักงานคลังไม่เห็นการ์ด
  expect(await on({ branch: 'SRC', role: 'assistant' })).toBe(false);          // ผู้ช่วยไม่เห็นการ์ด
  expect(await on({ switchOn: false })).toBe(false);
  expect(await on({ historyOn: false })).toBe(false);                          // ไม่มีทางระบุเลขที่เอกสาร → ด่านต้องปิดตาม (กันล็อกถาวร)
  expect(await on({}, 'ADJUST_DOC_ERP_CHECK = false')).toBe(false);
  expect(await on({ branch: 'WH', role: 'supervisor' }, 'ADJ_ERP_WH = false')).toBe(false);
  // นับเฉพาะเอกสารที่ส่งออก (ไม่มี src) — เอกสารที่นำเข้าไม่นับ · ข้อมูลผิดรูปไม่ทำให้พัง
  const counts = await app.page.evaluate(({ E, I }) => [_adjExportedDocCount([E, I, E]), _adjExportedDocCount([I]), _adjExportedDocCount([]), _adjExportedDocCount(null), _adjExportedDocCount(undefined), _adjExportedDocCount([null, undefined, I, E])], { E: EXPORTED, I: IMPORTED });
  expect(counts).toEqual([2, 0, 0, 0, 0, 1]);
  await closeApp(app);
});

test('★ ตัดสินสดตอนแนบไฟล์: ผ่านเฉพาะเมื่อรอบนี้มีเอกสารที่ส่งออก · ไม่มี/มีแต่ที่นำเข้า/รอบเก่า/ข้อมูลเสีย/ไม่มี Cloud/อ่านล้ม = ไม่แนบ ไม่เขียน ไม่อ่านไฟล์ และบอกเหตุผล', async ({ browser }) => {
  const app = await boot(browser);
  const cases = [
    { name: 'ไม่มีเอกสารประวัติเลย', opts: {}, ok: false, toast: T.fileLocked },
    { name: 'ประวัติว่าง (entries [])', opts: { hist: [] }, ok: false, toast: T.fileLocked },
    { name: 'มีที่ส่งออก 1 ใบ', opts: { hist: [EXPORTED] }, ok: true },
    { name: 'มีที่ส่งออก + ที่นำเข้า', opts: { hist: [IMPORTED, EXPORTED] }, ok: true },
    { name: 'มีแต่ที่นำเข้า (📥)', opts: { hist: [IMPORTED] }, ok: false, toast: T.fileLocked },
    { name: 'มีที่ส่งออกแต่ของรอบเก่า', opts: { hist: [EXPORTED], histEpoch: OLD_EPOCH }, ok: false, toast: T.fileLocked },
    { name: 'ข้อมูลประวัติเสียรูป (JSON เสีย) ≠ ว่าง', opts: { hist: '{bad json' }, ok: false, toast: T.cloudFail('ข้อมูลประวัติอ่านไม่ได้') },
    { name: 'ไม่มี Cloud', opts: { hist: [EXPORTED], db: false }, ok: false, toast: T.cloudFail('ไม่ได้เชื่อมต่อ Cloud') },
  ];
  for (const c of cases) {
    await seed(app.page, c.opts);
    await upload(app.page);
    const w = await written(app.page);
    const t = await toasts(app.page);
    if (c.ok) {
      expect(w, c.name).toEqual({ erp: true, tx: ['stock_sessions/SRC_adjerp'], local: true, busy: false, checking: false });
      expect(t.some(T.saved), c.name).toBe(true);
      expect(t.filter((x) => x.startsWith('warn')), c.name).toEqual([]);
    } else {
      expect(w, c.name).toEqual({ erp: false, tx: [], local: false, busy: false, checking: false });   // ไม่เขียน cloud · ไม่เก็บในเครื่อง · ไม่ค้าง "กำลังตรวจ"
      expect(t, c.name).toEqual([c.toast]);
    }
    if (c.opts.db !== false) expect(await histReads(app.page), c.name).toEqual(['stock_sessions/SRC_adjhist:server']);   // อ่านจาก server ครั้งเดียว (ไม่ใช้ค่าในเครื่อง)
  }
  // get() ล้ม (เน็ต/สิทธิ์) → บอกเหตุผลย่อ
  await seed(app.page, { hist: [EXPORTED] });
  await app.page.evaluate(() => { window.__getFail = 'unavailable'; });
  await upload(app.page);
  expect(await toasts(app.page)).toEqual([T.cloudFail('unavailable')]);
  expect(await written(app.page)).toEqual({ erp: false, tx: [], local: false, busy: false, checking: false });
  await closeApp(app);
});

test('หมดเวลา: อ่านประวัติสดค้าง → ปฏิเสธ + "หมดเวลา" ภายในเวลาที่ตั้ง · ไม่ค้าง "กำลังตรวจ" · ไม่เขียนอะไร', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [EXPORTED] });
  await app.page.evaluate(() => { ADJ_ERP_GUARD_TIMEOUT_MS = 150; window.__getHang = true; });
  const ms = await app.page.evaluate(async (text) => {
    const t0 = Date.now();
    await handleAdjErpFiles({ target: { files: [new File([text], 'r16104.csv', { type: 'text/csv' })] } });
    return Date.now() - t0;
  }, FILE);
  expect(ms).toBeGreaterThanOrEqual(140);
  expect(ms).toBeLessThan(3000);
  expect(await toasts(app.page)).toEqual([T.cloudFail('หมดเวลา')]);
  expect(await written(app.page)).toEqual({ erp: false, tx: [], local: false, busy: false, checking: false });
  await closeApp(app);
});

test('สาขา/รอบเปลี่ยนระหว่างอ่านประวัติ → ทิ้งผลเงียบๆ (ไม่ toast · ไม่เขียน · ไม่ทับ state ของสาขา/รอบใหม่)', async ({ browser }) => {
  const app = await boot(browser);
  for (const change of ['_countResetAt = "2026-10-05T01:00:00.000Z"', 'currentBranch = "KKL"']) {
    await seed(app.page, { hist: [EXPORTED] });
    await app.page.evaluate(() => { window.__getGate = new Promise((res) => { window.__openGate = res; }); });
    const p = app.page.evaluate(async (text) => { await handleAdjErpFiles({ target: { files: [new File([text], 'r16104.csv', { type: 'text/csv' })] } }); }, FILE);
    await app.page.waitForFunction(() => window.__reads.some((r) => r.includes('_adjhist')), null, { timeout: 5000, polling: 50 });
    await app.page.evaluate((c) => { (0, eval)(c); window.__getGate = null; window.__openGate(); }, change);
    await p;
    expect(await toasts(app.page), change).toEqual([]);
    expect(await app.page.evaluate(() => ({ erp: !!window.__store['stock_sessions/SRC_adjerp'], busy: _adjErpBusy, checking: _adjErpGuardChecking, hist: _adjHist, loaded: _adjHistLoadedFor })), change)
      .toEqual({ erp: false, busy: false, checking: false, hist: null, loaded: null });
  }
  await closeApp(app);
});

test('ผู้ใช้หมดสิทธิ์/ปิดประวัติระหว่างอ่านสด → ทิ้งผลเงียบๆ (ไม่ทับประวัติในเครื่อง · ไม่ toast)', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [EXPORTED] });
  await app.page.evaluate(() => { window.__getGate = new Promise((res) => { window.__openGate = res; }); });
  const p = app.page.evaluate(() => _adjGuardFreshRead());
  await app.page.waitForFunction(() => window.__reads.some((r) => r.includes('_adjhist')), null, { timeout: 5000, polling: 50 });
  await app.page.evaluate(() => { currentRole = 'assistant'; window.__getGate = null; window.__openGate(); });   // logout/เปลี่ยน role = _adjHistEnabled() เป็นเท็จ
  expect(await p).toEqual({ ok: false, error: 'stale' });
  expect(await app.page.evaluate(() => [_adjHist, _adjHistLoadedFor])).toEqual([null, null]);
  expect(await toasts(app.page)).toEqual([]);
  await closeApp(app);
});

test('ผลอ่านสดที่ถูกแซงด้วยการอ่านใหม่กว่า ไม่ทับประวัติในเครื่อง (คำตัดสินของมันยังใช้ผลที่อ่านได้ ณ ตอนนั้น)', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [EXPORTED] });
  // อ่านสด #1 ค้างที่ประตู (ได้เอกสารที่มีใบส่งออก) → ระหว่างนั้นเครื่องอื่น ↩ จนว่าง แล้วการอ่านที่ใหม่กว่า (เช่นเปิด 📦) จบก่อน
  await app.page.evaluate(() => { window.__getGate = new Promise((res) => { window.__openGate = res; }); });
  const p = app.page.evaluate(() => _adjGuardFreshRead());
  await app.page.waitForFunction(() => window.__reads.some((r) => r.includes('_adjhist')), null, { timeout: 5000, polling: 50 });
  await app.page.evaluate(async () => { window.__getGate = null; window.__put('SRC', [], _countResetAt); await _loadAdjHistFromCloud(); });
  expect(await app.page.evaluate(() => _adjErpGuardLocal())).toBe('locked');
  await app.page.evaluate(() => window.__openGate());
  expect(await p).toEqual({ ok: true, count: 1 });
  expect(await app.page.evaluate(() => [_adjErpGuardLocal(), _adjHistEntries().length])).toEqual(['locked', 0]);   // ผลเก่าที่จบทีหลังไม่ทับกลับ
  await closeApp(app);
});

test('อ่านสดเพิ่ม token: การโหลดประวัติทั่วไปที่ค้างมาก่อนแล้วจบทีหลังถูกทิ้ง (ไม่ทับผลอ่านสดที่ใหม่กว่า)', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [] });                       // ตอนเริ่มโหลด: เอกสารมี แต่ยังไม่มีใบที่ส่งออก
  await app.page.evaluate(() => { window.__getGate = new Promise((res) => { window.__openGate = res; }); });
  const load = app.page.evaluate(() => _loadAdjHistFromCloud());   // เช่น โหลดตอน login ที่ช้า
  await app.page.waitForFunction(() => window.__reads.some((r) => r.includes('_adjhist')), null, { timeout: 5000, polling: 50 });
  await app.page.evaluate(async (E) => { window.__getGate = null; window.__put('SRC', [E], _countResetAt); await _adjGuardFreshRead(); }, EXPORTED);   // เครื่องอื่นเพิ่ง Export → อ่านสดเห็น
  expect(await app.page.evaluate(() => _adjErpGuardLocal())).toBe('open');
  await app.page.evaluate(() => window.__openGate());
  await load;
  expect(await app.page.evaluate(() => [_adjErpGuardLocal(), _adjHistEntries().length])).toEqual(['open', 1]);   // ผลโหลดเก่า (ว่าง) ไม่ทับกลับ
  await closeApp(app);
});

test('_adjHistApply (Export/↩/📥 สำเร็จ) ตั้ง "รู้แล้ว" เอง: โหลดประวัติไม่สำเร็จมาก่อน → Export → ↩ จนว่างแล้วการ์ดต้องล็อก', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, {});                                  // ยังไม่เคยอ่านประวัติ (เช่นออฟไลน์ตอน login)
  expect(await app.page.evaluate(() => _adjErpGuardLocal())).toBe('unknown');
  await app.page.evaluate((E) => { _adjHistApply('SRC', _countResetAt, [E], 'X', ''); _adjHistRefreshUi(true); }, EXPORTED);   // Export สำเร็จ
  expect(await app.page.evaluate(() => [_adjHistLoadedFor, _adjErpGuardLocal()])).toEqual(['SRC', 'open']);
  await app.page.evaluate(() => { _adjHistLoadedFor = null; _adjHistApply('SRC', _countResetAt, [], 'X', ''); _adjHistRefreshUi(true); });   // ↩ จนว่าง (แยกผลของ _adjHistApply เอง)
  expect(await app.page.evaluate(() => [_adjHistLoadedFor, _adjErpGuardLocal()])).toEqual(['SRC', 'locked']);
  expect(await card(app.page)).toMatchObject({ text: LOCKED_NO_DATA, locked: true });
  await closeApp(app);
});

test('★ กดการ์ด: ตรวจสดก่อนเปิดหน้าต่างเลือกไฟล์ · ไม่ผ่านไม่เปิด · ค่าในเครื่องเก่าทั้งสองทิศ · สิทธิ์คลิกหมด · กดซ้ำ · busy', async ({ browser }) => {
  const app = await boot(browser);
  const click = (page) => page.evaluate(() => openAdjErpFilePicker());
  const clicks = (page) => page.evaluate(() => window.__pickerClicks);

  // ล็อก (ไม่มีประวัติ) → toast + ไม่เปิดหน้าต่าง + อ่านสด 1 ครั้ง + การ์ดล็อก
  await seed(app.page, { memLoaded: true, mem: null }); await activation(app.page, true);
  await click(app.page);
  expect(await toasts(app.page)).toEqual([T.clickLocked]);
  expect(await clicks(app.page)).toBe(0);
  expect(await histReads(app.page)).toEqual(['stock_sessions/SRC_adjhist:server']);
  expect(await app.page.evaluate(() => _adjErpGuardChecking)).toBe(false);
  expect((await card(app.page)).locked).toBe(true);

  // ผ่าน (มีที่ส่งออก + สิทธิ์คลิกยังอยู่) → เปิดหน้าต่าง 1 ครั้ง · ไม่มี toast
  await seed(app.page, { hist: [EXPORTED] }); await activation(app.page, true);
  await click(app.page);
  expect(await clicks(app.page)).toBe(1);
  expect(await toasts(app.page)).toEqual([]);
  expect((await card(app.page)).locked).toBe(false);

  // ผ่านแต่สิทธิ์คลิกหมด (ตรวจสดช้า) → ไม่เปิด (เบราว์เซอร์จะไม่ยอม) + บอกให้กดอีกครั้ง
  await seed(app.page, { hist: [EXPORTED] }); await activation(app.page, false);
  await click(app.page);
  expect(await clicks(app.page)).toBe(0);
  expect(await toasts(app.page)).toEqual([T.unlockedAgain]);

  // ค่าในเครื่องเก่า (1): เครื่องอื่นเพิ่ง Export — เครื่องนี้ยังเห็นล็อก → กดแล้วตรวจสด ปลดล็อกให้เลยโดยไม่ต้องเปิดป็อปอัพใหม่
  await seed(app.page, { hist: [EXPORTED], mem: [], memLoaded: true }); await activation(app.page, true);
  expect((await card(app.page)).locked).toBe(true);
  await click(app.page);
  expect(await clicks(app.page)).toBe(1);
  expect(await app.page.evaluate(() => [_adjHist.entries.length, _adjHistLoadedFor])).toEqual([1, 'SRC']);   // ผลอ่านสดถูกเก็บ
  expect((await card(app.page)).locked).toBe(false);

  // ค่าในเครื่องเก่า (2): เครื่องนี้เห็นว่าส่งออกแล้ว แต่เครื่องอื่นเพิ่ง ↩ คืนรายการจนว่าง → กดแล้วต้องไม่ผ่าน + การ์ดกลับล็อก
  await seed(app.page, { mem: [EXPORTED], memLoaded: true }); await activation(app.page, true);
  expect((await card(app.page)).locked).toBe(false);
  await click(app.page);
  expect(await clicks(app.page)).toBe(0);
  expect(await toasts(app.page)).toEqual([T.clickLocked]);
  expect((await card(app.page)).locked).toBe(true);

  // อ่านสดล้ม → บอกเหตุผล ไม่เปิดหน้าต่าง
  await seed(app.page, { hist: [EXPORTED] }); await activation(app.page, true);
  await app.page.evaluate(() => { window.__getFail = 'permission-denied'; });
  await click(app.page);
  expect(await clicks(app.page)).toBe(0);
  expect(await toasts(app.page)).toEqual([T.cloudFail('permission-denied')]);

  // กดซ้ำระหว่างตรวจ → อ่านครั้งเดียว · การ์ดโชว์ "กำลังตรวจ" ระหว่างรอ · ปล่อยแล้วเปิดหน้าต่าง 1 ครั้ง
  await seed(app.page, { hist: [EXPORTED] }); await activation(app.page, true);
  await app.page.evaluate(() => { window.__getGate = new Promise((res) => { window.__openGate = res; }); });
  const p1 = app.page.evaluate(() => openAdjErpFilePicker());
  await app.page.waitForFunction(() => _adjErpGuardChecking === true, null, { timeout: 5000, polling: 50 });
  await click(app.page);                                                     // กดซ้ำ — ต้องถูกเมิน
  expect(await card(app.page)).toMatchObject({ text: 'กำลังตรวจประวัติเอกสารที่ส่งออก…', badge: 'กำลังตรวจ' });
  await app.page.evaluate(() => { window.__getGate = null; window.__openGate(); });
  await p1;
  expect(await histReads(app.page)).toHaveLength(1);
  expect(await clicks(app.page)).toBe(1);
  expect(await app.page.evaluate(() => _adjErpGuardChecking)).toBe(false);

  // กำลังตรวจไฟล์ก่อนหน้า (busy) → toast เดิม · ไม่อ่านประวัติ
  await seed(app.page, { hist: [EXPORTED] }); await activation(app.page, true);
  await app.page.evaluate(() => { _adjErpBusy = true; });
  await click(app.page);
  expect(await toasts(app.page)).toEqual([T.busy]);
  expect(await histReads(app.page)).toEqual([]);
  expect(await clicks(app.page)).toBe(0);
  await closeApp(app);
});

test('★ การ์ด: ปลดล็อก(✅) · ล็อก+ยังไม่แนบ · ล็อก+มีข้อมูลเดิม · ยังไม่รู้ประวัติไม่กะพริบเป็นล็อก · รอบ/สาขาเปลี่ยนล็อกเอง · ที่นำเข้าไม่ปลดล็อก', async ({ browser }) => {
  const app = await boot(browser);
  const attach = (page) => page.evaluate(({ EPOCH }) => {
    _adjErp = { docs: {}, cover: { ORDS: { fromDay: '2026-09-18', toAt: '2026-09-26 18:30', rpt: 'R02.102', at: '', by: '', file: 'x.csv' }, IRPS: { fromDay: '2026-09-18', toAt: '2026-09-23 10:00', rpt: 'R02.102', at: '', by: '', file: 'x.csv' } },
      branchName: 'สาขาทดสอบ', note: '', branch: 'SRC', epoch: EPOCH, updatedBy: 'Pharm', updatedAt: '2026-10-07T15:37:00', localOnly: false };
    _refreshAdjErpCard();
  }, { EPOCH });
  const paint = (page) => page.evaluate(() => _refreshAdjErpCard());

  // ยังไม่รู้ประวัติของสาขานี้ (ยังไม่เคยอ่าน) → หน้าตาปกติ ไม่ล็อก (กันกะพริบตอนเปิด 📦)
  await seed(app.page, {});
  expect(await card(app.page)).toEqual({ shown: true, text: OPEN_NO_DATA, badge: 'ยังไม่ได้ตรวจ', title: 'กดเพื่อแนบ R02.102 (หรือ R16.104 / R16.103) · เลือกได้หลายไฟล์ · ไฟล์ใหม่ทับเฉพาะช่วงวันที่ของมัน', locked: false, done: false });

  // อ่านแล้วว่าง → ล็อก + ยังไม่แนบ
  await seed(app.page, { mem: null, memLoaded: true });
  expect(await card(app.page)).toEqual({ shown: true, text: LOCKED_NO_DATA, badge: 'รอ Export Text',
    title: `${LOCK_TIP}\nกดเพื่อแนบ R02.102 (หรือ R16.104 / R16.103) · เลือกได้หลายไฟล์ · ไฟล์ใหม่ทับเฉพาะช่วงวันที่ของมัน`, locked: true, done: false });

  // มีที่ส่งออก → ปลดล็อก + บอกชัดว่าด่านผ่าน (เดิมหน้าตาเหมือนก่อนมีด่านเป๊ะ)
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  expect(await card(app.page)).toEqual({ shown: true, text: OPEN_OK(1), badge: 'ยังไม่ได้ตรวจ', title: `${OPEN_TIP(1)}\n${BASE_TIP}`, locked: false, done: false });

  // มีแต่ที่นำเข้า → ยังล็อก (📥 ไม่ปลดล็อก)
  await seed(app.page, { mem: [IMPORTED], memLoaded: true });
  expect(await card(app.page)).toMatchObject({ text: LOCKED_NO_DATA, locked: true });

  // ล็อก + มีข้อมูลเดิมแนบอยู่ → ข้อความเดิม + คำต่อท้าย · ยังเขียวตามเดิม (done) แต่กดไม่ได้ (locked) · tooltip บรรทัดแรกบอกเหตุผล
  await seed(app.page, { mem: [], memLoaded: true });
  await attach(app.page);
  const c = await card(app.page);
  expect(c.text).toMatch(/^R02\.102 อัปเดต วันที่ 07\/10\/2026 เวลา 15:37 · 🔒 แนบใหม่ได้หลัง Export Text$/);
  expect(c).toMatchObject({ badge: 'ตรวจแล้ว', locked: true, done: true });
  expect(c.title.split('\n')[0]).toBe(LOCK_TIP);
  expect(c.title).toContain('ไฟล์ของ: สาขาทดสอบ');
  // ปลดล็อกแล้วข้อมูลเดิม = ข้อความเดิม + คำต่อท้ายว่าด่านผ่าน (ไม่มี 🔒) · tooltip บรรทัดแรกบอกจำนวน ตามด้วยข้อมูลไฟล์เดิม
  await app.page.evaluate((E) => { _adjHistApply('SRC', _countResetAt, [E], 'X', ''); _refreshAdjErpCard(); }, EXPORTED);
  const c2 = await card(app.page);
  expect(c2.text).toBe(`R02.102 อัปเดต วันที่ 07/10/2026 เวลา 15:37${OPEN_SUFFIX(1)}`);
  expect(c2).toMatchObject({ badge: 'ตรวจแล้ว', locked: false, done: true });
  expect(c2.title.split('\n')[0]).toBe(OPEN_TIP(1));
  expect(c2.title).toContain('ไฟล์ของ: สาขาทดสอบ');

  // รอบนับเปลี่ยน (เริ่มนับใหม่) → ประวัติรอบเก่าไม่นับ → ล็อกเอง
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  expect((await card(app.page)).locked).toBe(false);
  await app.page.evaluate(() => { _countResetAt = '2026-10-05T01:00:00.000Z'; });
  await paint(app.page);
  expect(await card(app.page)).toMatchObject({ text: LOCKED_NO_DATA, locked: true });
  // สลับสาขา (ประวัติที่อ่านไว้เป็นของสาขาอื่น) → ยังไม่รู้ → ไม่ล็อก
  await seed(app.page, { mem: [], memLoaded: true });
  expect((await card(app.page)).locked).toBe(true);
  await app.page.evaluate(() => { currentBranch = 'KKL'; });
  await paint(app.page);
  expect(await card(app.page)).toMatchObject({ text: OPEN_NO_DATA, locked: false });   // ยังไม่รู้ ≠ ผ่าน: ไม่อ้าง ✅ ทั้งที่ยังไม่ได้อ่านประวัติของสาขานี้
  // ระหว่างตรวจสด (อยู่หลังการกดการ์ด) → "กำลังตรวจ" ไม่ล็อก
  await seed(app.page, { mem: [], memLoaded: true });
  await app.page.evaluate(() => { _adjErpGuardChecking = true; _refreshAdjErpCard(); });
  expect(await card(app.page)).toMatchObject({ text: 'กำลังตรวจประวัติเอกสารที่ส่งออก…', badge: 'กำลังตรวจ', locked: false });
  // กำลังอ่านไฟล์/บันทึก (busy) = ข้อความเดิมของการ์ด ไม่ใช่ของด่าน
  await app.page.evaluate(() => { _adjErpGuardChecking = false; _adjErpBusy = true; _refreshAdjErpCard(); });
  expect(await card(app.page)).toMatchObject({ text: 'กำลังอ่านไฟล์และบันทึกผล…', badge: 'กำลังตรวจ', locked: false });
  await closeApp(app);
});

test('✅ ด่านผ่านบอกบนการ์ด: นับเฉพาะเอกสารที่ส่งออก · เพิ่ม/ลดตามประวัติ · ต่อท้ายข้อมูลที่แนบ · อ่านสดแล้ววาดใหม่ · ★ ห้ามขึ้นเมื่อยังไม่รู้/ล็อก/กำลังตรวจ/ด่านปิด', async ({ browser }) => {
  const app = await boot(browser);
  const EXPORTED2 = { ...EXPORTED, no: 'IRPSBY006260900002', dir: 'irps' };
  const EXPORTED3 = { ...EXPORTED, no: 'ORDSBY006260900003' };
  // ข้อความ ✅ หรือวลีใน tooltip ของสถานะผ่าน (tooltip ไม่มีอีโมจิ จึงต้องดักวลีด้วย) — LOCK_TIP ขึ้นต้น "ต้องมีเอกสารที่ส่งออก (" จึงไม่ชน
  const leaks = async () => { const c = await card(app.page); return /✅|มีเอกสารที่ส่งออก(ในรอบนี้|แล้ว)/.test(`${c.text}\n${c.title}`); };
  const attach = () => app.page.evaluate(({ EPOCH }) => {
    _adjErp = { docs: {}, cover: { ORDS: { fromDay: '2026-09-18', toAt: '2026-09-26 18:30', rpt: 'R02.102', at: '', by: '', file: 'x.csv' }, IRPS: { fromDay: '2026-09-18', toAt: '2026-09-23 10:00', rpt: 'R02.102', at: '', by: '', file: 'x.csv' } },
      branchName: 'สาขาทดสอบ', note: '', branch: 'SRC', epoch: EPOCH, updatedBy: 'Pharm', updatedAt: '2026-10-07T15:37:00', localOnly: false };
    _refreshAdjErpCard();
  }, { EPOCH });

  // นับเฉพาะที่ Export Text — ที่ 📥 นำเข้า (src:'erp') ไม่นับ · tooltip บรรทัดแรกบอกจำนวนเดียวกัน
  await seed(app.page, { mem: [EXPORTED, IMPORTED, EXPORTED2], memLoaded: true });
  expect(await card(app.page)).toMatchObject({ text: OPEN_OK(2), locked: false });
  expect((await card(app.page)).title.split('\n')[0]).toBe(OPEN_TIP(2));
  // เพิ่ม/ลดตามประวัติ (จุดเดียวกับที่ Export/↩ ใช้: _adjHistApply + _adjHistRefreshUi)
  await app.page.evaluate((E) => { _adjHistApply('SRC', _countResetAt, [..._adjHistEntries(), E], 'X', ''); _adjHistRefreshUi(true); }, EXPORTED3);
  expect((await card(app.page)).text).toBe(OPEN_OK(3));
  await app.page.evaluate(() => { _adjHistApply('SRC', _countResetAt, _adjHistEntries().filter((e) => e.src === 'erp'), 'X', ''); _adjHistRefreshUi(true); });   // ↩ จนเหลือแต่ที่นำเข้า
  expect(await card(app.page)).toMatchObject({ text: LOCKED_NO_DATA, locked: true });
  expect(await leaks()).toBe(false);

  // ต่อท้ายข้อมูลที่แนบแล้ว (ปลดล็อก) · ล็อก = 🔒 ไม่ใช่ ✅
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  await attach();
  expect((await card(app.page)).text).toBe(`R02.102 อัปเดต วันที่ 07/10/2026 เวลา 15:37${OPEN_SUFFIX(1)}`);
  await seed(app.page, { mem: [], memLoaded: true });
  await attach();
  expect(await leaks()).toBe(false);

  // WH หัวหน้าคลัง (ด่านเปิดเช่นกัน) → บอกด้วย
  await seed(app.page, { branch: 'WH', role: 'supervisor', mem: [EXPORTED], memLoaded: true });
  expect(await card(app.page)).toMatchObject({ text: OPEN_OK(1), locked: false });

  // ★ ต้องไม่ขึ้น ✅: (1) ยังไม่รู้ประวัติของสาขานี้ — ข้อความกลางเดิม ไม่อ้างว่าผ่าน
  await seed(app.page, {});
  expect((await card(app.page)).text).toBe(OPEN_NO_DATA);
  expect(await leaks()).toBe(false);
  // (1b) มีประวัติของสาขา/รอบนี้ในเครื่องแต่ยังไม่ถูกตั้งว่า "อ่านแล้ว" (_adjHistLoadedFor ว่าง) = unknown ตามนิยาม → ไม่ขึ้น
  await seed(app.page, { mem: [EXPORTED] });
  expect(await app.page.evaluate(() => _adjErpGuardLocal())).toBe('unknown');
  expect((await card(app.page)).text).toBe(OPEN_NO_DATA);
  expect(await leaks()).toBe(false);
  // (2) ประวัติที่อ่านไว้เป็นของสาขาอื่น/รอบอื่น = ไม่ใช่ประวัติของที่นี่
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  await app.page.evaluate(() => { currentBranch = 'KKL'; _refreshAdjErpCard(); });
  expect(await leaks()).toBe(false);
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  await app.page.evaluate(() => { _countResetAt = '2026-10-05T01:00:00.000Z'; _refreshAdjErpCard(); });
  expect(await leaks()).toBe(false);
  // (3) กำลังตรวจสด / กำลังอ่านไฟล์ = ข้อความของสถานะนั้น
  await seed(app.page, { mem: [EXPORTED], memLoaded: true });
  await app.page.evaluate(() => { _adjErpGuardChecking = true; _refreshAdjErpCard(); });
  expect(await card(app.page)).toMatchObject({ text: 'กำลังตรวจประวัติเอกสารที่ส่งออก…' });
  expect(await leaks()).toBe(false);
  await app.page.evaluate(() => { _adjErpGuardChecking = false; _adjErpBusy = true; _refreshAdjErpCard(); });
  expect(await card(app.page)).toMatchObject({ text: 'กำลังอ่านไฟล์และบันทึกผล…' });
  expect(await leaks()).toBe(false);
  // (4) ด่านปิด (สวิตช์ปิด / ประวัติปรับปรุงปิด) = ข้อความ+tooltip เดิมก่อนมีด่านเป๊ะ แม้ประวัติมีเอกสารที่ส่งออก
  for (const opt of [{ switchOn: false }, { historyOn: false }]) {
    await seed(app.page, { mem: [EXPORTED], memLoaded: true, ...opt });
    expect(await card(app.page)).toEqual({ shown: true, text: OLD_NO_DATA, badge: 'ยังไม่ได้ตรวจ', title: BASE_TIP, locked: false, done: false });
    await attach();
    expect((await card(app.page)).text).toBe('R02.102 อัปเดต วันที่ 07/10/2026 เวลา 15:37');   // ไม่มีคำต่อท้ายใดๆ
  }

  // อ่านสดตอนกดการ์ดแล้ววาดการ์ดใหม่เอง: ค่าในเครื่องยังไม่รู้ แต่ Cloud มีที่ส่งออก 2 ใบ → ผ่าน → การ์ดบอก ✅ 2 โดยไม่ต้องเปิดป็อปอัพใหม่
  await activation(app.page, true);
  await seed(app.page, { hist: [EXPORTED, EXPORTED2, IMPORTED] });
  expect((await card(app.page)).text).toBe(OPEN_NO_DATA);
  await app.page.evaluate(() => openAdjErpFilePicker());
  expect(await app.page.evaluate(() => window.__pickerClicks)).toBe(1);
  expect(await card(app.page)).toMatchObject({ text: OPEN_OK(2), locked: false });
  await closeApp(app);
});

test('ประวัติเปลี่ยน → การ์ดล็อก/ปลดล็อกเอง: โหลดจาก Cloud · Export สำเร็จ (_adjHistApply) · ↩ จนว่าง · logout ล้างสถานะ "รู้แล้ว"', async ({ browser }) => {
  const app = await boot(browser);
  // โหลดจาก Cloud (ตอน login/เปิด 📦): ว่างจริง → ล็อก · มีเอกสารที่ส่งออก → ปลดล็อก (ไม่ต้องเรียก _refreshAdjErpCard เอง)
  await seed(app.page, {});
  expect((await card(app.page)).locked).toBe(false);                           // ยังไม่เคยอ่าน
  await app.page.evaluate(() => _loadAdjHistFromCloud());
  expect(await card(app.page)).toMatchObject({ text: LOCKED_NO_DATA, locked: true });
  expect(await app.page.evaluate(() => _adjHistLoadedFor)).toBe('SRC');
  await app.page.evaluate((E) => { window.__put('SRC', [E], _countResetAt); return _loadAdjHistFromCloud(); }, EXPORTED);
  expect(await card(app.page)).toMatchObject({ text: OPEN_OK(1), locked: false });
  // ↩ คืนรายการจนว่าง (ผ่านจุดเดียวกับที่ Export/↩/📥 ใช้: _adjHistApply + _adjHistRefreshUi)
  await app.page.evaluate(() => { _adjHistApply('SRC', _countResetAt, [], 'X', ''); _adjHistRefreshUi(true); });
  expect((await card(app.page)).locked).toBe(true);
  await app.page.evaluate((E) => { _adjHistApply('SRC', _countResetAt, [E], 'X', ''); _adjHistRefreshUi(true); }, EXPORTED);
  expect((await card(app.page)).locked).toBe(false);
  // logout (role หาย) → ล้างประวัติในเครื่อง + "รู้แล้ว" · ล็อกอินกลับมายังไม่ได้อ่านใหม่ = ไม่ล็อก (ไม่ใช้ค่าเก่าที่ล้างแล้ว)
  await app.page.evaluate(() => { currentRole = ''; updateAdjustDocPanel(); });
  expect(await app.page.evaluate(() => [_adjHist, _adjHistLoadedFor])).toEqual([null, null]);
  await app.page.evaluate(() => { currentRole = 'pharmacist'; _refreshAdjErpCard(); });
  expect(await app.page.evaluate(() => _adjErpGuardLocal())).toBe('unknown');
  await closeApp(app);
});

test('ผลที่แนบไว้แล้วใช้ต่อได้ (Q5): ประวัติว่างทีหลังแล้วข้อมูลเดิมยังอยู่/ยังถูกอ่าน · ด่านบล็อกเฉพาะการแนบครั้งใหม่ · ไฟล์ที่ถูกปฏิเสธไม่ทับของเดิม', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [EXPORTED] });
  await upload(app.page);                                                       // แนบสำเร็จ (มีที่ส่งออก)
  const before = await app.page.evaluate(() => ({ cur: JSON.stringify(_adjErpCurrent()), doc: JSON.stringify(window.__store['stock_sessions/SRC_adjerp']), covered: _adjErpCovered('ORDS') }));
  expect(before.covered).toBe(true);
  // ↩ คืนรายการจนประวัติว่าง (เครื่องอื่น) → แนบไฟล์ใหม่ไม่ได้ แต่ผลเดิมใช้ต่อ
  await app.page.evaluate(() => { window.__put('SRC', [], _countResetAt); window.__toasts = []; window.__txWrites = []; });
  await upload(app.page, FILE.replace('ORDSBY001', 'ORDSBY777'));
  expect(await toasts(app.page)).toEqual([T.fileLocked]);
  const after = await app.page.evaluate(() => ({ cur: JSON.stringify(_adjErpCurrent()), doc: JSON.stringify(window.__store['stock_sessions/SRC_adjerp']), covered: _adjErpCovered('ORDS'), tx: window.__txWrites.length }));
  expect(after).toEqual({ ...before, tx: 0 });                                   // ทั้งในเครื่องและบน Cloud ไม่ถูกแตะแม้ตัวอักษรเดียว
  expect((await card(app.page)).locked).toBe(true);
  expect(await card(app.page)).toMatchObject({ badge: 'ตรวจแล้ว', done: true });  // ยังเขียวตามเดิม แค่กดแนบใหม่ไม่ได้
  await closeApp(app);
});

test('📥 นำเข้า Report: ไม่ปลดล็อกการ์ด และไม่ถูกด่านกั้น (ยังเปิดหน้าต่างเลือกไฟล์ได้ · ไม่อ่านประวัติสดเพราะอีกเรื่อง)', async ({ browser }) => {
  const app = await boot(browser);
  await seed(app.page, { hist: [IMPORTED], mem: [IMPORTED], memLoaded: true });
  expect((await card(app.page)).locked).toBe(true);                              // ที่นำเข้าไม่ปลดล็อก
  const r = await app.page.evaluate(() => { const on = _adjHistImportEnabled(); openAdjHistImportPicker(); return { on, imp: window.__importClicks, reads: window.__reads.filter((x) => x.includes('_adjhist')).length }; });
  expect(r).toEqual({ on: true, imp: 1, reads: 0 });                             // 📥 เปิดได้ตามเดิม ไม่ผ่านด่านของการ์ด 🧾
  // แนบที่การ์ดยังถูกปฏิเสธ แม้เพิ่งนำเข้า
  await upload(app.page);
  expect(await toasts(app.page)).toEqual([T.fileLocked]);
  await closeApp(app);
});

test('หน้าต่าง 📝 ระบุเลขที่เอกสาร: หมายเหตุบอกว่าเลขที่เอกสารปลดล็อกการ์ด R02.102 · ด่านปิด = ข้อความเดิม · เปิดซ้ำไม่สะสมคำต่อท้าย', async ({ browser }) => {
  const app = await boot(browser);
  const plan = { dir: 'ords', rows: [{ sku: 'A01', qty: 2 }], pageNote: '' };
  const note = (page) => page.evaluate((plan) => { openAdjDocNoModal(plan); return document.getElementById('adjDocNoNote').textContent; }, plan);
  const BASE = 'ต้องกรอกก่อนจึงดาวน์โหลดได้ · หลังดาวน์โหลด รายการชุดนี้จะย้ายไป 🗂️ ประวัติปรับปรุงและหายจากตาราง';
  await seed(app.page, {});
  expect(await note(app.page)).toBe(BASE + NOTE_SUFFIX);
  expect(await note(app.page)).toBe(BASE + NOTE_SUFFIX);                         // เปิดซ้ำ = ไม่สะสม
  await seed(app.page, { switchOn: false });
  expect(await note(app.page)).toBe(BASE);                                       // ด่านปิด = เดิมทุกตัวอักษร
  await seed(app.page, {});
  expect(await note(app.page)).toBe(BASE + NOTE_SUFFIX);                         // เปิดกลับ = กลับมา
  await seed(app.page, { historyOn: false });
  expect(await note(app.page)).toBe(BASE);
  await closeApp(app);
});

test('★ ทางถอย: สวิตช์ปิด / ADJUST_DOC_HISTORY ปิด = เท่าก่อนมีด่านทุกจุด — แนบได้ทั้งที่ไม่มีประวัติ · ไม่อ่านประวัติเลย · การ์ดข้อความเดิมไม่ล็อก · เปิดหน้าต่างเลือกไฟล์ทันที', async ({ browser }) => {
  const app = await boot(browser);
  for (const off of [{ switchOn: false }, { historyOn: false }]) {
    await seed(app.page, { ...off, mem: [], memLoaded: true, db: true });
    // การ์ด: ข้อความ JS เดิม (ไม่ใช่ข้อความของด่าน) · ไม่ล็อกแม้ประวัติที่อ่านไว้ว่าง
    expect(await card(app.page)).toEqual({ shown: true, text: OLD_NO_DATA, badge: 'ยังไม่ได้ตรวจ',
      title: 'กดเพื่อแนบ R02.102 (หรือ R16.104 / R16.103) · เลือกได้หลายไฟล์ · ไฟล์ใหม่ทับเฉพาะช่วงวันที่ของมัน', locked: false, done: false });
    // กดการ์ด: เปิดหน้าต่างทันที (ไม่ await) · ไม่อ่านประวัติ · ไม่ต้องมีสิทธิ์คลิกสด
    await activation(app.page, false);
    const syncClicks = await app.page.evaluate(() => { openAdjErpFilePicker(); return window.__pickerClicks; });
    expect(syncClicks).toBe(1);
    // แนบ: ผ่านโดยไม่มีประวัติ · ไม่อ่านประวัติ
    await upload(app.page);
    expect(await histReads(app.page)).toEqual([]);
    expect((await written(app.page)).erp).toBe(true);
    expect((await toasts(app.page)).filter((t) => t.startsWith('warn'))).toEqual([]);
  }
  // ไม่มี Cloud ก็ใช้ในเครื่องได้เหมือนเดิม (ไม่ถูกด่านกั้นด้วยเหตุ "ตรวจไม่ได้")
  await seed(app.page, { switchOn: false, db: false });
  await upload(app.page);
  expect(await app.page.evaluate(() => [!!_adjErp, _adjErp && _adjErp.localOnly])).toEqual([true, true]);
  await closeApp(app);
});

test('WH · KKL · SSS: อ่านเอกสาร {สาขา}_adjhist ของสาขาตัวเอง · ไม่ผ่านถ้าสาขาอื่นเท่านั้นที่มีประวัติ', async ({ browser }) => {
  const app = await boot(browser);
  for (const [branch, role] of [['WH', 'supervisor'], ['KKL', 'pharmacist'], ['SSS', 'pharmacist'], ['SRC', 'pharmacist']]) {
    const other = branch === 'SRC' ? 'KKL' : 'SRC';
    // มีประวัติเฉพาะสาขาอื่น → ไม่ผ่าน
    await seed(app.page, { branch, role });
    await app.page.evaluate(({ other, E }) => window.__put(other, [E], _countResetAt), { other, E: EXPORTED });
    await upload(app.page, FILE_FOR[branch]);
    expect(await toasts(app.page), branch + ' ไม่มีประวัติของตัวเอง').toEqual([T.fileLocked]);
    expect(await app.page.evaluate(() => window.__reads.filter((r) => r.includes('_adjhist')))).toEqual([`stock_sessions/${branch}_adjhist:server`]);
    // มีประวัติของสาขาตัวเอง → ผ่าน · เขียน {สาขา}_adjerp
    await app.page.evaluate(({ branch, E }) => { window.__put(branch, [E], _countResetAt); window.__toasts = []; window.__txWrites = []; }, { branch, E: EXPORTED });
    await upload(app.page, FILE_FOR[branch]);
    expect(await app.page.evaluate(() => window.__txWrites), branch).toEqual([`stock_sessions/${branch}_adjerp`]);
    expect((await toasts(app.page)).filter((t) => t.startsWith('warn')), branch).toEqual([]);
  }
  await closeApp(app);
});
