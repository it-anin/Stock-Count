// Seed the emulator with the master-data doc set the app restores from.
// Doc shapes mirror the app's own writers:
//   {branch}_pm  (syncProductMasterToFirestore): { branch, data_json, row_count, cat_coded, updated_at_text }
//                 ← Product Branch Master: 1 doc ต่อสาขา (ส.ค. 2026 แทน global_pm เดิม)
//                   cat_coded is a console-only marker; the countable rule reads `cat` on the rows.
//                   pmCatCoded:false seeds pmRowsNoCat = a pre-ส.ค.-2026 file (no Col D anywhere).
//   global_r05   (syncMasterToFirestore):        { data_json, format, row_count, updated_at }
//                 ← ยัง global อยู่ (ใช้ร่วมทุกสาขา) · บอท auto-r05 เขียน 4 field ชุดเดียวกันเป๊ะ
//   {branch}_r01 (+ syncR16MetaToFirestore):     { data_json, r01UploadedAt, r01Version, r16* meta }
const { adminDb } = require('./emulator');
const F = require('./fixtures');

async function seedMasters(projectId, { branch = 'SRC', r01Version = 'R01-TEST-1', pmCatCoded = true } = {}) {
  const db = adminDb(projectId);
  const pm = pmCatCoded ? F.pmRows : F.pmRowsNoCat;
  await Promise.all([
    db.doc(`stock_sessions/${branch}_pm`).set({
      branch,
      data_json: JSON.stringify(pm),
      row_count: pm.length,
      ...(pmCatCoded ? { cat_coded: true } : {}),
      updated_at_text: 'test-fixture',
    }),
    // format/row_count/updated_at ให้ครบเหมือน doc จริง — การ์ด R05 อ่าน updated_at ไปโชว์ "อัปโหลดล่าสุด"
    db.doc('stock_sessions/global_r05').set({
      data_json: JSON.stringify(F.r05Rows),
      format: 'r05a1',
      row_count: F.r05Rows.length,
      updated_at: new Date('2026-09-09T02:30:00Z'),
    }),
    db.doc(`stock_sessions/${branch}_r01`).set({
      // r01CloudRows = shape loadR01 writes (col P already collapsed to `nc`) — not the raw CSV shape
      data_json: JSON.stringify(F.r01CloudRows),
      r01UploadedAt: 'test-fixture',
      r01Version,
      r16UploadedAt: '',
      r16Loaded: false,
      r16DetailVersion: '',
      r16_103UploadedAt: '',
      r16_103Loaded: false,
      r16_103DetailVersion: '',
    }, { merge: true }),
  ]);
}

// Pre-seed scan item docs for a given epoch (schema v2 subcollection).
// Field shape mirrors _scanItemPayload (index.html:1223): {sku, countResetAt, ...sd, rev, updatedBy}.
async function seedItems(projectId, branch, epoch, items) {
  const db = adminDb(projectId);
  const batch = db.batch();
  const now = new Date();
  const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  for (const it of items) {
    batch.set(db.doc(`stock_sessions/${branch}/items/${it.sku}`), {
      countResetAt: epoch,
      rev: 1,
      updatedBy: 'seed',
      timestamp: ts,
      scannedBy: it.scannedBy || 'Seeder',
      ...it,
    });
  }
  await batch.commit();
}

// ประวัติปรับปรุง ({branch}_adjhist) ที่มี "เอกสารที่ส่งออก" (Export Text + เลขที่เอกสาร — ไม่มี src) อย่างน้อย 1 ใบ → ปลดล็อกด่านการ์ด R02.102
// รูปเดียวกับที่ _adjHistToDoc เขียน: {countResetAt, entries_json, updatedBy, updatedAt} · entry = {no,dir,at,by,rows:[[sku,qty,base,price,lot,exp,บาร์โค้ดที่ส่ง?]]}
// ใช้กับ e2e ที่แนบ R02.102 ผ่าน handleAdjErpFiles จริง — ด่านอ่านสดจาก emulator ทุกครั้ง จึงไม่ต้องรีโหลดหน้า · src:'erp' = เอกสารที่นำเข้า (ไม่ปลดล็อก) · extra = entry เพิ่ม
// SKU ในแถวใช้ชื่อที่ไม่มีใน fixture (S-SEED-GUARD) กัน entry นี้ไปซ่อนแถวบนใบ 📦 ของเทส
async function seedExportedDoc(projectId, branch, epoch, { no = 'ORDSBYSEED000001', dir = 'ords', by = 'SeedExport', src, extra = [] } = {}) {
  const entry = {
    no, dir, at: new Date().toISOString(), by, rows: [['S-SEED-GUARD', 1, 1, null, '', '']],
    ...(src ? { src, file: 'seed.csv', impBy: '', impAt: '' } : {}),
  };
  await adminDb(projectId).doc(`stock_sessions/${branch}_adjhist`).set({
    countResetAt: epoch, entries_json: JSON.stringify([entry, ...extra]), updatedBy: by, updatedAt: new Date(),
  });
}

module.exports = { seedMasters, seedItems, seedExportedDoc };
