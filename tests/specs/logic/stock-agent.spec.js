// Stock agent (agent/ · เฟส 1a: R05 จาก MSSQL): pyodbc จำลอง + บอท auto-r05 ตัวจริงกับ cloud จำลอง
// ⛔ ไม่แตะเครือข่ายภายนอก: HTTPS_PROXY ชี้พอร์ตตาย · Telegram ชี้เซิร์ฟเวอร์ในเครื่อง · บอทจำลองล้มถ้าเรียกเครือข่าย
const { test, expect } = require('@playwright/test');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { findPython } = require('../../lib/python');
const { stripSqlComments } = require('../../lib/sql-comments');

const REPO = path.resolve(__dirname, '..', '..', '..');
// STOCK_AGENT_DIR = สำเนาที่ใส่บั๊กจงใจ (mutation testing ตามธรรมเนียม repo) · ปกติไม่ตั้ง
const AGENT_DIR = process.env.STOCK_AGENT_DIR || path.join(REPO, 'agent');
const AGENT = path.join(AGENT_DIR, 'stock_agent.py');
const TOKEN = '123456789:AAFakeTokenForTestsOnly_000000000000';
const PASSWORD = 'Sup3r;Secret}pw';
const TABLES = ['ITEMS', 'ITEMBARCODE', 'ITEMUNIT', 'UNITNAME', 'ITEMPRICELEVEL',
  'ITEMGROUPL1', 'ITEMGROUPL2', 'ITEMGROUPL3', 'ITEMGROUPL4', 'ITEMGROUPL5', 'COMPANY'];
// คอลัมน์ของรายงาน R05.106 ตามลำดับ (ตรงกับ AS ... ใน SQL)
const COLS = ['CF_BARCODE', 'CF_FMLPRICE', 'CF_COMMENTS', 'CF_ITEMS_ORDINARY', 'CF_ITEMID', 'CF_ITEMNAME',
  'CF_UNITNAME', 'CF_BASEMULTIPLE', 'CF_ITEMPRICELEVEL_PRICE', 'CF_BOTTOMPRICE', 'CF_TOPPRICE',
  ...[1, 2, 3, 4, 5].map((n) => `CF_SYSITEMGROUPL${n}ID`),
  ...[1, 2, 3, 4, 5].map((n) => `CF_ITEMGROUPL${n}_GROUPNAME`),
  ...[1, 2, 3, 4, 5].map((n) => `CF_ITEMGROUPL${n}_ORDINARY`), 'CF_COMPANY'];

function sqlRow({ barcode, price = null, itemid, unit = 'เม็ด', mult = '1.0000', group = 1 }) {
  const r = Object.fromEntries(COLS.map((c) => [c, null]));
  Object.assign(r, { CF_BARCODE: barcode, CF_FMLPRICE: price, CF_ITEMID: itemid, CF_ITEMNAME: 'สินค้าทดสอบ',
    CF_UNITNAME: unit, CF_BASEMULTIPLE: mult === null ? null : { $dec: mult }, CF_ITEMGROUPL1_ORDINARY: group,
    CF_COMPANY: 'บริษัททดสอบ' });
  return COLS.map((c) => r[c]);
}

// ส่งมาแบบไม่เรียง (SQL ไม่มี ORDER BY) · มีค่าว่าง · ราคามีคอมมา · หน่วยมี " และ ,
const ROWS = [
  sqlRow({ barcode: '8850000000002', price: '25.00', itemid: 'S-200', unit: 'แผง', mult: '10.0000', group: 2 }),
  sqlRow({ barcode: '8850000000001', price: '1,250', itemid: 'S-100', unit: 'กล่อง', mult: '100.0000' }),
  sqlRow({ barcode: '8850000000003', itemid: 'S-100', unit: null }),
  sqlRow({ barcode: 'S-300', itemid: 'S-300', unit: 'ขวด "ใหญ่", 1', mult: null, group: null }),
];
// ลำดับตามรายงาน: กลุ่มว่าง → กลุ่ม 1 (รหัส S-100 ตัวคูณน้อยก่อน) → กลุ่ม 2
const SORTED = ['S-300', '8850000000003', '8850000000001', '8850000000002'];
// ผลที่บอทต้องเขียนขึ้น cloud: [barcode, sku, unit, mult, price] เหมือน _serializeR05
const EXPECTED = [
  ['S-300', 'S-300', 'ขวด "ใหญ่", 1', 1, ''],
  ['8850000000003', 'S-100', '', 1, ''],
  ['8850000000001', 'S-100', 'กล่อง', 100, 1250],
  ['8850000000002', 'S-200', 'แผง', 10, 25],
];
const cloudDoc = (records) => ({ data_json: JSON.stringify(records), format: 'r05a1', row_count: records.length, updated_at: 'x' });

const csvCell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
function promaxxCsv(records) {
  const line = ([barcode, sku, unit, mult, price]) => {
    const cells = COLS.map(() => '');
    [cells[0], cells[1], cells[4], cells[6], cells[7]] = [barcode, String(price), sku, unit, String(mult)];
    return cells.map(csvCell).join(',');
  };
  return '\uFEFF' + [COLS.join(','), ...records.map(line)].join('\r\n') + '\r\n';
}

let telegram;
test.beforeAll(async () => { telegram = await startTelegram(); });
test.afterAll(() => telegram.server.close());
test.beforeEach(() => { telegram.status = 200; telegram.messages.length = 0; });

function startTelegram() {
  const t = { status: 200, messages: [] };
  t.server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      t.messages.push({ url: req.url, ...JSON.parse(body) });
      res.writeHead(t.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: t.status === 200 }));
    });
  });
  return new Promise((resolve) => t.server.listen(0, '127.0.0.1', () => {
    t.base = `http://127.0.0.1:${t.server.address().port}`;
    resolve(t);
  }));
}

function setup({ db = {}, cloud = null, promaxx = EXPECTED } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-agent-'));
  const p = (...parts) => path.join(dir, ...parts);
  fs.writeFileSync(p('db.json'), JSON.stringify({ columns: COLS, rows: ROWS, calls_file: p('calls.jsonl'), ...db }));
  fs.writeFileSync(p('cloud.json'), JSON.stringify({ doc: cloud }));
  fs.mkdirSync(p('promaxx'));
  if (promaxx) fs.writeFileSync(p('promaxx', 'R05.106.CSV'), promaxxCsv(promaxx));
  fs.writeFileSync(p('.env'), ['MSSQL_SERVER=BIGYAMAINPC\\SQLSERVER', 'MSSQL_USER=stock_readonly',
    `MSSQL_PASSWORD='${PASSWORD}'`, `TELEGRAM_BOT_TOKEN=${TOKEN}`, 'TELEGRAM_CHAT_ID=-100200300'].join('\n'));
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([k]) => !/^(MSSQL_|TELEGRAM_|STOCK_AGENT|AUTO_R05|PROMAXX_|R05_)|_proxy$/i.test(k)));
  const env = {
    ...inherited,
    PYTHONPATH: path.join(REPO, 'tests', 'lib', 'fake_pyodbc'),
    FAKE_PYODBC: p('db.json'),
    FAKE_CLOUD: p('cloud.json'),
    REAL_AUTO_R05: path.join(REPO, 'auto-r05', 'auto_r05_import.py'),
    AUTO_R05_SCRIPT: path.join(REPO, 'tests', 'lib', 'auto_r05_fake_cloud.py'),
    STOCK_AGENT_ENV: p('.env'),
    STOCK_AGENT_OUT: p('out'),
    STOCK_AGENT_TELEGRAM_BASE: telegram.base,
    PROMAXX_CSV_FOLDER: p('promaxx'),
    HTTPS_PROXY: 'http://127.0.0.1:9',
    HTTP_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: '127.0.0.1,localhost',
  };
  return { p, env };
}

function run(s, ...args) {
  return new Promise((resolve, reject) => {
    const child = spawn(findPython(), ['-B', '-X', 'utf8', AGENT, ...args], { env: s.env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
  });
}

const cloudState = (s) => JSON.parse(fs.readFileSync(s.p('cloud.json'), 'utf8'));
const dbCalls = (s) => (fs.existsSync(s.p('calls.jsonl'))
  ? fs.readFileSync(s.p('calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

test('SQL จาก .REP: ตัด // และ <filter> แล้ว · คอลัมน์ 27 ตัวตามลำดับ · ด่านยอมเฉพาะ SELECT', () => {
  const code = `
import sys, json
sys.path.insert(0, ${JSON.stringify(AGENT_DIR)})
import mssql_readonly as db
from sql_queries import R05106_SQL, R05106_REPORT_SQL, R05106_TABLES
def check(sql):
    try:
        db.assert_select_only(sql)
        return 'ok'
    except ValueError:
        return 'no'
print(json.dumps({'tables': list(R05106_TABLES), 'sql': R05106_SQL, 'report': check(R05106_REPORT_SQL), 'prepared': check(R05106_SQL),
    'writes': [check(s) for s in ["UPDATE ITEMS SET ITEMNAME='x'", "DELETE FROM ITEMS", "SELECT * INTO T2 FROM ITEMS",
        "SELECT 1; DROP TABLE ITEMS", "EXEC sp_who", "SELECT 1 /* x */ ; TRUNCATE TABLE ITEMS",
        "SELECT 1\\n-- ok\\nINSERT INTO ITEMS VALUES (1)", "WITH a AS (SELECT 1 x) DELETE FROM a",
        "SELECT 1; SELECT 2", "BEGIN TRANSACTION",
        "SELECT 1 DELETE FROM ITEMS", "SELECT 1 INSERT ITEMS (ITEMID) VALUES ('x')"]],   # T-SQL ต่อคำสั่งได้โดยไม่มี ;
    'literal': check("SELECT 'delete; drop' AS note FROM ITEMS"),
    'keep': db.prepare_report_sql("SELECT 'http://x' AS u, 1 // ปิดไว้\\nFROM ITEMS <filter>AND!<item></filter>;")}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  // ตารางที่ check ตรวจ = ตารางที่สคริปต์ให้สิทธิ์ (ไม่ตรง = check ผ่านแต่ query ใช้จริงล้ม หรือกลับกัน)
  // สคริปต์มีตารางของ R01 ต่อท้าย (ส่วน R01 ตรวจใน stock-agent-r01.spec.js)
  const grants = stripSqlComments(fs.readFileSync(path.join(AGENT_DIR, 'create_stock_readonly.sql'), 'utf8'));
  expect([...grants.matchAll(/GRANT SELECT ON OBJECT::dbo\.(\w+)\s+TO/g)].map((m) => m[1]).slice(0, TABLES.length))
    .toEqual(TABLES);
  expect(out.tables).toEqual(TABLES);
  expect(out.sql).not.toContain('//');
  expect(out.sql).not.toContain('<filter');
  expect([...out.sql.matchAll(/\bAS\s+(CF_\w+)/g)].map((m) => m[1])).toEqual(COLS);
  expect(out.report).toBe('no');       // SQL ดิบจาก .REP ยังมี // ส่งตรงๆ ไม่ได้
  expect(out.prepared).toBe('ok');
  expect(out.writes).toEqual(Array(12).fill('no'));
  expect(out.literal).toBe('ok');
  expect(out.keep).toBe("SELECT 'http://x' AS u, 1\nFROM ITEMS");
});

test('compare: SQL ตรงกับ CSV ของ ProMaxx → ✅ · CSV เรียงตามรายงาน · ไม่เขียน cloud', async () => {
  const s = setup({ cloud: cloudDoc(EXPECTED) });
  const r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(0);
  const bytes = fs.readFileSync(s.p('out', 'R05.106.CSV'));
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const lines = bytes.toString('utf8').slice(1).trimEnd().split('\r\n');
  expect(lines[0]).toBe(COLS.join(','));
  expect(lines.slice(1).map((l) => l.split(',')[0])).toEqual(SORTED);
  expect(fs.readdirSync(s.p('out')).filter((f) => f.includes('.part.'))).toEqual([]);
  expect(cloudState(s).writes).toBeUndefined();
  expect(r.out).toContain('เนื้อหาเหมือนเดิม');   // auto-r05 (ซ้อม) เทียบกับ cloud แล้วเท่ากันทุกไบต์
  expect(telegram.messages).toHaveLength(1);
  expect(telegram.messages[0].url).toBe(`/bot${TOKEN}/sendMessage`);
  expect(telegram.messages[0].text.startsWith('✅')).toBe(true);
  expect(telegram.messages[0].text).toContain('ตรงกันทุกบาร์โค้ด · ลำดับแถวตรงกัน');
  expect(r.out).not.toContain(TOKEN);
  expect(r.out).not.toContain(PASSWORD);
});

test('compare: ลำดับต่างแต่ค่าตรง → ✅ บอกว่าลำดับต่าง · ไม่หยิบไฟล์ .part หรือ R05.105', async () => {
  const s = setup({ promaxx: [...EXPECTED].reverse() });
  const part = s.p('promaxx', 'R05.106.part.CSV');   // ไฟล์ที่ ProMaxx ยังเขียนไม่เสร็จ (ใหม่กว่า)
  fs.writeFileSync(part, 'ครึ่งไฟล์');
  const later = new Date(Date.now() + 60e3);
  fs.utimesSync(part, later, later);
  const price = s.p('promaxx', 'R05.105.CSV');       // รายงานราคาของบอทอื่น (ใหม่กว่า) อาจอยู่โฟลเดอร์เดียวกัน
  fs.writeFileSync(price, 'ITEMID,PRICE\r\n');
  fs.utimesSync(price, later, later);
  const r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(0);
  expect(telegram.messages[0].text.startsWith('✅')).toBe(true);
  expect(telegram.messages[0].text).toContain('ลำดับแถวต่างกัน (ค่าตรง)');
});

test('compare: ต่างกัน → ⚠️ บอกจำนวนและบาร์โค้ด · ไฟล์รายละเอียด · ไม่เขียน cloud', async () => {
  const promaxx = [
    ['S-300', 'S-300', 'ขวด "ใหญ่", 1', 1, ''],
    ['8850000000001', 'S-100', 'กล่อง', 100, 1300],   // ราคาเปลี่ยน
    ['8850000000002', 'S-200', 'แผง', 10, 25],
    ['8859999999999', 'S-900', 'ซอง', 1, 5],          // มีเฉพาะใน ProMaxx (8850000000003 มีเฉพาะ SQL)
  ];
  const s = setup({ promaxx });
  const r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(0);
  const { text } = telegram.messages[0];
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('มีเฉพาะ SQL 1 · มีเฉพาะ CSV 1 · ค่าไม่ตรง 1');
  const report = fs.readFileSync(s.p('out', fs.readdirSync(s.p('out')).find((f) => f.startsWith('compare-'))), 'utf8');
  expect(report).toContain('[ค่าไม่ตรง] 8850000000001');
  expect(report).toContain('ราคา 1300');
  expect(report).toContain('[มีเฉพาะ SQL] 8850000000003');
  expect(report).toContain('[มีเฉพาะ CSV] 8859999999999');
  expect(cloudState(s).writes).toBeUndefined();
});

test('compare: CSV ของ ProMaxx ไม่ใช่ของวันนี้ → exit 4 (ไม่เทียบกับของเก่า)', async () => {
  const s = setup();
  const old = new Date(Date.now() - 2 * 86400e3);
  fs.utimesSync(s.p('promaxx', 'R05.106.CSV'), old, old);
  const r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(telegram.messages[0].text).toContain('เทียบ R05 ไม่ได้');
  expect(telegram.messages[0].text).toContain('ไม่ใช่ของวันนี้');
  expect(telegram.messages[0].text).not.toContain('สำรอง:');   // ช่วงเทียบไม่มีอะไรต้องสำรอง
});

test('ใช้จริง: เขียนผ่าน auto-r05 ได้ผลเดียวกับอัปผ่านเว็บ · รอบสองข้อมูลเดิมไม่เขียนซ้ำ', async () => {
  const s = setup({ promaxx: null });
  let r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(cloudState(s).doc.data_json).toBe(JSON.stringify(EXPECTED));
  expect(cloudState(s).status).toEqual(['written']);
  // ไฟล์ที่ agent สร้าง ถ้าอัปผ่านหน้าเว็บ (ทางสำรอง) ต้องได้ผลเดียวกับบอททุกไบต์
  execFileSync(process.execPath, [path.join(REPO, 'tools', 'check-r05-parity.js'), s.p('out', 'R05.106.CSV')],
    { stdio: 'pipe', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(cloudState(s).writes).toHaveLength(1);
  expect(cloudState(s).status).toEqual(['written', 'unchanged']);
  expect(telegram.messages.map((m) => m.text.startsWith('✅'))).toEqual([true, true]);
});

test('--dry-run: ให้บอทตรวจด่านอย่างเดียว ไม่เขียน ไม่แจ้ง Telegram', async () => {
  const s = setup();
  const r = await run(s, 'r05', '--dry-run');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('[DRY]');
  expect(cloudState(s)).toEqual({ doc: null });
  expect(telegram.messages).toHaveLength(0);
});

test('ฐานข้อมูลล้ม → exit 3 · ไม่เรียกบอท · ไม่เหลือไฟล์รอบก่อน · รหัสไม่หลุด', async () => {
  const s = setup({ cloud: cloudDoc(EXPECTED), db: { connect_error: `[28000] Login failed (18456) PWD=${PASSWORD}` } });
  fs.mkdirSync(s.p('out'));
  fs.writeFileSync(s.p('out', 'R05.106.CSV'), 'ของรอบก่อน');
  const r = await run(s, 'r05');
  expect(r.code, r.out).toBe(3);
  expect(fs.existsSync(s.p('out', 'R05.106.CSV'))).toBe(false);
  expect(cloudState(s)).toEqual({ doc: cloudDoc(EXPECTED) });
  const { text } = telegram.messages[0];
  expect(text.startsWith('❌')).toBe(true);
  expect(text).toContain('18456');
  expect(text).toContain('สำรอง:');
  expect(r.out + text).not.toContain(PASSWORD);
  // รหัสที่มี ; และ } ถูกครอบ {} ให้ถูกใน connection string
  const [, connectionString] = dbCalls(s)[0];
  expect(connectionString).toContain('DRIVER={ODBC Driver 17 for SQL Server};SERVER=BIGYAMAINPC\\SQLSERVER;DATABASE=MSMAXX;');
  expect(connectionString).toContain('PWD={Sup3r;Secret}}pw};');
});

test('ด่านของ auto-r05 (ข้อมูลหดผิดปกติ) → exit 4 · ไม่เขียน · บอกเหตุผลใน Telegram', async () => {
  const s = setup({ cloud: { ...cloudDoc(EXPECTED), row_count: 100 } });
  const r = await run(s, 'r05');
  expect(r.code, r.out).toBe(4);
  expect(cloudState(s).writes).toBeUndefined();
  expect(telegram.messages[0].text).toContain('แถวหด');
});

test('ตั้งค่าไม่ครบ → exit 2 ก่อนต่อฐานข้อมูล', async () => {
  const s = setup();
  fs.writeFileSync(s.p('.env'), 'MSSQL_SERVER=x\nMSSQL_USER=stock_readonly\nMSSQL_PASSWORD=<รหัส>\n');
  const r = await run(s, 'r05');
  expect(r.code, r.out).toBe(2);
  expect(r.out).toContain('MSSQL_PASSWORD');
  expect(dbCalls(s)).toEqual([]);
});

test('check: อ่านครบและเขียนไม่ได้ = ผ่าน · บัญชีที่เขียนได้/sysadmin/ตารางหาย = ไม่ผ่าน', async () => {
  let s = setup();
  let r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  for (const t of TABLES) expect(r.out).toContain(`อ่าน ${t} ได้ และเขียนไม่ได้`);
  const executed = dbCalls(s).filter(([kind]) => kind === 'execute');
  expect(executed.length).toBeGreaterThan(TABLES.length);
  expect(executed.every(([, sql]) => sql.startsWith('SELECT'))).toBe(true);
  expect(telegram.messages).toHaveLength(0);

  s = setup({ db: { writable_tables: ['ITEMBARCODE'], missing_tables: ['COMPANY'] } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(2);
  expect(r.out).toContain('บัญชีนี้เขียนตาราง ITEMBARCODE ได้');
  expect(r.out).toContain('อ่านตาราง COMPANY ไม่ได้');

  s = setup({ db: { sysadmin: 1 } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(2);

  // ไม่ตั้ง AUTO_R05_SCRIPT = ใช้บอทในโฟลเดอร์ auto-r05 ข้างๆ โฟลเดอร์ agent
  s = setup();
  delete s.env.AUTO_R05_SCRIPT;
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain(path.join(path.dirname(AGENT_DIR), 'auto-r05', 'auto_r05_import.py'));
});

test('Telegram: notify-test ส่งได้ · ส่งล้มไม่เปลี่ยนผลของงาน และ token ไม่หลุดลง log', async () => {
  const s = setup({ promaxx: null });
  let r = await run(s, 'notify-test');
  expect(r.code, r.out).toBe(0);
  expect(telegram.messages[0].text).toContain('ทดสอบ');

  telegram.status = 500;
  telegram.messages.length = 0;
  r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('ส่ง Telegram ไม่สำเร็จ: HTTP 500');
  expect(telegram.messages).toHaveLength(2);   // ลองซ้ำ 1 ครั้ง
  expect(r.out).not.toContain(TOKEN);
});

// ── ส่งไฟล์ R05 ให้ระบบอื่น (R05_COPY_FOLDER · AninMasterLocation) ────────────────
const useCopyFolder = (s, folder) => fs.appendFileSync(s.p('.env'), `\nR05_COPY_FOLDER=${folder}\n`);
const daysAgo = (n) => new Date(Date.now() - n * 86400e3);

test('ไม่ตั้ง R05_COPY_FOLDER (ค่าเริ่มต้น) → ไม่วางไฟล์ให้ใคร ข้อความเดิม', async () => {
  const s = setup({ promaxx: null });
  const r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(fs.readdirSync(s.p('promaxx'))).toEqual([]);
  expect(fs.existsSync(s.p('out', 'r05_copy.json'))).toBe(false);
  expect(telegram.messages[0].text).not.toContain('ก๊อป');
});

test('ตั้งแล้ว → หลังผ่านด่านวางไฟล์เดียวกับ out\\ ทับของเก่าทั้งใบ · ข้อมูลเดิมก็ยังวาง · --dry-run ไม่วาง', async () => {
  const s = setup({ promaxx: null });
  const share = s.p('share');
  fs.mkdirSync(share);
  useCopyFolder(s, share);
  const target = path.join(share, 'R05.106.CSV');
  fs.writeFileSync(target, 'ไฟล์เก่าของบอท');
  fs.utimesSync(target, daysAgo(3), daysAgo(3));

  let r = await run(s, 'r05', '--dry-run');
  expect(r.code, r.out).toBe(0);
  expect(fs.readFileSync(target, 'utf8')).toBe('ไฟล์เก่าของบอท');

  r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(fs.readFileSync(target)).toEqual(fs.readFileSync(s.p('out', 'R05.106.CSV')));
  expect(fs.readdirSync(share)).toEqual(['R05.106.CSV']);
  expect(telegram.messages[0].text.startsWith('✅')).toBe(true);
  expect(telegram.messages[0].text).toContain(`📄 ก๊อปไฟล์ไป ${target}`);

  fs.utimesSync(target, daysAgo(1), daysAgo(1));   // วันถัดไป ข้อมูลไม่เปลี่ยน (auto-r05 ไม่เขียน cloud)
  r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  expect(cloudState(s).status).toEqual(['written', 'unchanged']);
  expect(Date.now() - fs.statSync(target).mtimeMs).toBeLessThan(60e3);
});

test('R05 ตกด่าน → ไม่วางไฟล์ ของเก่าคงอยู่', async () => {
  const s = setup({ cloud: { ...cloudDoc(EXPECTED), row_count: 100 } });
  useCopyFolder(s, s.p('promaxx'));
  const before = fs.readFileSync(s.p('promaxx', 'R05.106.CSV'));
  const r = await run(s, 'r05');
  expect(r.code, r.out).toBe(4);
  expect(fs.readFileSync(s.p('promaxx', 'R05.106.CSV'))).toEqual(before);
  expect(telegram.messages[0].text).not.toContain('ก๊อป');
});

test('วางไฟล์ไม่สำเร็จ → cloud เขียนแล้ว แต่ exit 1 และ Telegram ⚠️ บอกว่าระบบอื่นจะได้ของเก่า', async () => {
  let s = setup({ promaxx: null });
  useCopyFolder(s, s.p('no-such-folder'));
  let r = await run(s, 'r05');
  expect(r.code, r.out).toBe(1);
  expect(cloudState(s).status).toEqual(['written']);
  let { text } = telegram.messages[0];
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('ไม่พบโฟลเดอร์');
  expect(text).toContain('จะได้ของเก่า');

  // ปลายทางเขียนทับไม่ได้ (บน Windows = ไฟล์ถูกเปิดค้าง) → ไม่เหลือไฟล์ .part
  s = setup({ promaxx: null });
  telegram.messages.length = 0;
  const share = s.p('share');
  fs.mkdirSync(path.join(share, 'R05.106.CSV'), { recursive: true });
  useCopyFolder(s, share);
  r = await run(s, 'r05');
  expect(r.code, r.out).toBe(1);
  expect(fs.readdirSync(share)).toEqual(['R05.106.CSV']);
  ({ text } = telegram.messages[0]);
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('ก๊อปไฟล์ R05 ไป');
  expect(text).not.toContain('Traceback');
});

test('check: โฟลเดอร์ R05_COPY_FOLDER มีจริง = ผ่าน · ไม่มี = exit 2', async () => {
  const s = setup();
  useCopyFolder(s, s.p('promaxx'));
  let r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain(`R05_COPY_FOLDER: ${s.p('promaxx')}`);

  useCopyFolder(s, s.p('no-such-folder'));   // บรรทัดหลังชนะ
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(2);
  expect(r.out).toContain('R05_COPY_FOLDER ไม่พบโฟลเดอร์');
});

test('compare: ไม่เทียบกับไฟล์ที่ agent วางเอง · export จาก ProMaxx ทับแล้วเทียบได้', async () => {
  const s = setup({ promaxx: null });
  useCopyFolder(s, s.p('promaxx'));
  let r = await run(s, 'r05');
  expect(r.code, r.out).toBe(0);
  const target = s.p('promaxx', 'R05.106.CSV');
  telegram.messages.length = 0;

  r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(telegram.messages[0].text).toContain('ไฟล์ที่ agent ก๊อปไปเอง');

  const copied = fs.readFileSync(target);
  // เนื้อหาเปลี่ยนแต่เวลาเท่าเดิมถึงระดับ ns ก็ไม่ใช่ไฟล์ของ agent แล้ว (Node ตั้งเวลาได้แค่ระดับ ms จึงใช้ Python)
  execFileSync(findPython(), ['-X', 'utf8', '-c',
    'import os,sys; t=sys.argv[1]; st=os.stat(t); open(t,"w",newline="",encoding="utf-8").write(sys.argv[2]); '
    + 'os.utime(t, ns=(st.st_atime_ns, st.st_mtime_ns))', target, promaxxCsv(EXPECTED)]);
  expect(fs.readFileSync(target)).not.toEqual(copied);
  r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(0);

  // ProMaxx export ทับด้วยเนื้อหาเดียวกันแต่เวลาใหม่ ก็ถือว่าเป็นของ ProMaxx
  fs.writeFileSync(target, copied);
  const later = new Date(Date.now() + 5e3);
  fs.utimesSync(target, later, later);
  r = await run(s, 'r05', '--compare');
  expect(r.code, r.out).toBe(0);
});
