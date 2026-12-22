// 🔒 ด่านเอกสารที่ส่งออกก่อนแนบ R02.102 — "เส้นทางจริงของพนักงาน" (22 ธ.ค. 2026)
//   ที่มา: ผู้ใช้รายงาน "ยังกด R02.102 ได้ตั้งแต่กด Card และไม่ขึ้น Guard" บน Preview ของ SRC/WH
//   → เทสอื่นของด่านนี้ล็อกอินด้วย stash (tests/lib/boot.js) ไม่ใช่ UI จริง · ไฟล์นี้ล็อกอินผ่าน UI จริง (สาขา → PIN → ชื่อ)
//     เปิดป็อปอัพ 📦 ด้วยเมาส์ แล้ว "กดการ์ด" ด้วยเมาส์จริง กับข้อมูลรูปแบบเดียวกับ production ที่อ่านเมื่อ 22 ธ.ค. 2026:
//       SRC  → เอกสารประวัติ {SRC}_adjhist ของรอบนี้มีอยู่แต่ไม่มีรายการ     → ด่านต้องล็อก (🔒 + toast + ไม่เปิดหน้าต่างเลือกไฟล์)
//       WH   → ไม่มีเอกสารประวัติเลย                                           → ด่านต้องล็อก
//       SRC  → มีแต่เอกสารที่ 📥 นำเข้า Report (ไม่นับ)                          → ด่านต้องล็อก
//       KKL/SSS-like → มีเอกสารที่ส่งออกแล้ว → ด่านผ่าน · การ์ดต้องบอก ✅ (ไม่ผ่านเงียบ) · หน้าต่างเลือกไฟล์เปิด · ไม่มี toast
//   ทุกข้อตรวจ typeof ADJ_ERP_REQUIRE_EXPORT_DOC = 'boolean' เป็นตัวบอกว่าหน้าที่ทดสอบเป็นโค้ดรุ่นที่มีด่านจริง
// logic ล้วน (เงื่อนไขเปิดด่าน · หมดเวลา · สาขา/รอบเปลี่ยนระหว่างอ่าน · การ์ด 5 หน้าตา · ทางถอย) อยู่ที่ specs/logic/adj-erp-export-guard.spec.js
// เส้นทางสองเครื่อง + กฎ Firestore จริง (Export → ปลดล็อก → แนบ → ↩ → เริ่มรอบใหม่) อยู่ที่ specs/e2e/adj-erp-export-guard-sync.spec.js
const { test, expect, closeApp, requireEmulator, newAppContext, waitForAppReady } = require('../../lib/hooks');
const { bootFreshCount, PROJECT_ID } = require('../../lib/scenario');
const { emuPort, adminDb } = require('../../lib/emulator');
const { seedExportedDoc } = require('../../lib/seed');

// ชื่อ/ปุ่มตามหน้าล็อกอินจริง (รายชื่ออยู่ใน index.html) — PIN อ่านจากหน้า ไม่ฮาร์ดโค้ดในเทส
const WHO = {
  SRC: { role: 'pharmacist', user: 'เภอ๊อฟ', btns: '#employeePharmacistBtns' },
  WH: { role: 'supervisor', user: 'มายด์', btns: '#employeeSupervisorBtns' },
};

const LOCKED_TEXT = '🔒 ต้อง Export Text และระบุเลขที่เอกสารก่อน จึงแนบรายงานได้';
const LOCKED_TOAST = 'ยังแนบ R02.102 ไม่ได้ — ต้อง Export Text และระบุเลขที่เอกสารก่อน';
const OPEN_TEXT = (n) => `✅ มีเอกสารที่ส่งออกแล้ว ${n} ใบ — แนบรายงานได้`;

// ตั้งต้น: เครื่องหนึ่งกด "เริ่มนับใหม่" จริงเพื่อให้มี session + epoch บน emulator (เหมือนสาขาที่ใช้งานอยู่) แล้วปิดเครื่องนั้น
// จากนั้นเขียนประวัติปรับปรุง {branch}_adjhist ให้เป็นรูปเดียวกับสาขาจริง
async function setupBranch(browser, branch, historyMode) {
  const who = WHO[branch];
  const seedApp = await bootFreshCount(browser, { branch, role: who.role, user: 'Setup' });
  const epoch = seedApp.epoch;
  await closeApp(seedApp);
  if (historyMode === 'empty-doc') {
    await adminDb(PROJECT_ID).doc(`stock_sessions/${branch}_adjhist`).set({ countResetAt: epoch, entries_json: '[]', updatedBy: '', updatedAt: new Date() });
  } else if (historyMode === 'exported') {
    await seedExportedDoc(PROJECT_ID, branch, epoch);
  } else if (historyMode === 'imported-only') {
    await seedExportedDoc(PROJECT_ID, branch, epoch, { src: 'erp' });
  } // 'none' = ไม่มีเอกสารประวัติเลย (เหมือน WH จริง)
}

// ล็อกอินทาง UI จริง แล้วเปิดป็อปอัพ 📦 ด้วยเมาส์จริง
async function loginViaUiAndOpenPopup(browser, branch) {
  const who = WHO[branch];
  const app = await newAppContext(browser, { mode: 'desktop', projectId: PROJECT_ID, firestorePort: emuPort(), branch, login: false });
  const { page } = app;
  await page.goto('/index.html');
  await waitForAppReady(page, { login: false });
  await page.locator('#branchModal button', { hasText: branch }).click();
  await page.locator('#pinInput').fill(await page.evaluate((b) => BRANCH_PINS[b], branch));
  await page.locator('#pinInput').press('Enter');
  await page.locator(`${who.btns} button`, { hasText: who.user }).click();
  await page.waitForFunction((u) => currentUser === u && typeof _loginLoaderActive !== 'undefined' && !_loginLoaderActive, who.user, { timeout: 30000, polling: 100 });
  // ปิดเฉพาะการดึง LOT/ราคาจาก Supabase (นอก 127.0.0.1 → isolation tripwire) — ไม่เกี่ยวกับด่าน · ตัวอ่านประวัติ/ตัวตรวจสดของด่านยังทำงานจริงกับ emulator
  await page.evaluate(() => { _refreshAdjMaster = async () => {}; });
  await expect(page.locator('#adjustDocPanel .stock-list-btn')).toBeVisible({ timeout: 15000 });
  await page.locator('#adjustDocPanel .stock-list-btn').click();
  await page.waitForFunction(() => document.getElementById('adjustDocPopupOverlay').style.display === 'flex' && _adjHistLoadedFor === currentBranch, null, { timeout: 15000, polling: 100 });
  return app;
}

const readCard = (page) => page.evaluate(() => {
  const c = document.getElementById('adjErpCard');
  return {
    shown: getComputedStyle(c).display !== 'none',
    text: document.getElementById('adjErpInfo').textContent,
    badge: document.querySelector('#adjErpBadge span').textContent,
    title: c.title,
    locked: c.classList.contains('adj-card-locked'),
    version: typeof ADJ_ERP_REQUIRE_EXPORT_DOC,
  };
});

const toastsNow = (page) => page.evaluate(() => [...document.querySelectorAll('#toastContainer .toast')].map((t) => t.textContent.trim()));

const CASES = [
  { name: 'SRC — เอกสารประวัติของรอบนี้มีแต่ไม่มีรายการ (รูปเดียวกับ SRC จริง)', branch: 'SRC', mode: 'empty-doc', locked: true },
  { name: 'WH — ไม่มีเอกสารประวัติเลย (รูปเดียวกับ WH จริง)', branch: 'WH', mode: 'none', locked: true },
  { name: 'SRC — มีแต่เอกสารที่ 📥 นำเข้า Report (ไม่นับ)', branch: 'SRC', mode: 'imported-only', locked: true },
  { name: 'SRC — มีเอกสารที่ส่งออกแล้ว 1 ใบ (เหมือน KKL/SSS จริง) → ผ่าน และการ์ดต้องบอก ✅', branch: 'SRC', mode: 'exported', locked: false },
];

test.describe('ด่าน R02.102 ผ่านการล็อกอินและการกดการ์ดจริงของพนักงาน (ไม่ใช้ stash)', () => {
  test.setTimeout(150_000);

  for (const c of CASES) {
    test(c.name, async ({ browser }) => {
      requireEmulator();
      await setupBranch(browser, c.branch, c.mode);
      const app = await loginViaUiAndOpenPopup(browser, c.branch);
      const { page } = app;

      const before = await readCard(page);
      expect(before.version, 'หน้าที่ทดสอบต้องเป็นโค้ดรุ่นที่มีด่าน').toBe('boolean');
      expect(before.shown).toBe(true);

      let chooserOpened = false;
      page.on('filechooser', () => { chooserOpened = true; });

      if (c.locked) {
        // ก่อนกด: การ์ดบอกว่าล็อก (ข้อความ · ป้าย · tooltip · คลาส)
        expect(before.text).toBe(LOCKED_TEXT);
        expect(before.badge).toBe('รอ Export Text');
        expect(before.title).toContain('ต้องมีเอกสารที่ส่งออก (Export Text + เลขที่เอกสาร) อย่างน้อย 1 ใบในรอบนี้');
        expect(before.locked).toBe(true);
        // กดการ์ดด้วยเมาส์จริง → ผู้ใช้เห็น toast เตือนใน DOM จริง · ไม่เปิดหน้าต่างเลือกไฟล์
        await page.locator('#adjErpCard').click();
        await expect.poll(() => toastsNow(page), { timeout: 15000, message: 'ต้องเห็น toast เตือนของด่าน' }).toContain(LOCKED_TOAST);
        expect(chooserOpened, 'ห้ามเปิดหน้าต่างเลือกไฟล์').toBe(false);
      } else {
        // ก่อนกด: ด่านผ่านแต่ "ไม่ผ่านเงียบ" — การ์ดบอกจำนวนเอกสารที่ส่งออก
        expect(before.text).toBe(OPEN_TEXT(1));
        expect(before.badge).toBe('ยังไม่ได้ตรวจ');
        expect(before.title).toContain('มีเอกสารที่ส่งออกในรอบนี้ 1 ใบ — แนบรายงานได้');
        expect(before.locked).toBe(false);
        // กดการ์ดด้วยเมาส์จริง → หน้าต่างเลือกไฟล์เปิด · ไม่มี toast
        const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.locator('#adjErpCard').click()]);
        expect(chooser).toBeTruthy();
        expect(await toastsNow(page), 'ผ่านด่านแล้วต้องไม่มี toast').toEqual([]);
      }
      await closeApp(app);
    });
  }
});
