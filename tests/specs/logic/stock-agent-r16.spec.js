// Stock agent เฟส 3 (agent/ · R16 สาขายาจาก MSSQL): pyodbc จำลอง + บอท auto-r16 ตัวจริง + Firestore จำลอง
// หลักสำคัญ: บอทได้ไฟล์จาก agent แล้วต้องได้ผลเหมือนได้ไฟล์ของ BOT16104/BOT16103 · ⛔ ไม่แตะเครือข่ายภายนอก
const { test, expect } = require('@playwright/test');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { findPython } = require('../../lib/python');
const { stripSqlComments } = require('../../lib/sql-comments');
const F = require('../../lib/r16-104-fixture');
const F103 = require('../../lib/r16-103-fixture');

const REPO = path.resolve(__dirname, '..', '..', '..');
// STOCK_AGENT_DIR = สำเนาที่ใส่บั๊กจงใจ (mutation testing) · ปกติไม่ตั้ง
const AGENT_DIR = process.env.STOCK_AGENT_DIR || path.join(REPO, 'agent');
const AGENT = path.join(AGENT_DIR, 'stock_agent.py');
const IMPORTER = path.join(REPO, 'auto-r16', 'auto_r16_import.py');
const WRAPPER = path.join(REPO, 'tests', 'lib', 'auto_r16_fake_cloud.py');
const TOKEN = '123456789:AAFakeTokenForTestsOnly_000000000000';
const PASSWORD = 'Sup3r;Secret}pw';

const bkkDay = (offset) => new Date(Date.now() + 7 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const [TODAY, YESTERDAY] = [bkkDay(0), bkkDay(-1)];
const at = (day, hhmm) => `${day}T${hhmm}:00+07:00`;
const [Y, M, D] = TODAY.split('-');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(M) - 1];

const SALE_COLS = ['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'FCANCEL', 'SYSBRANCHID', 'SCANCODE', 'BASEQUANTITY',
  'ITEMID', 'FSTOCKMAIN', 'NAME'];
const PENDING_COLS = ['SYSBRANCHID', 'TRANNO', 'SYSWAREHOUSEID', 'TRANDATE', 'FCANCEL', 'NAME'];

// ── เอกสารจำลอง (ข้อมูลชุดเดียวใช้สร้างทั้งผล SQL และไฟล์แบบบอท) ─────────────
const line = (b, time, no, sku, qty, o = {}) => ({ b, time, no, sku, qty, wh: o.wh ?? (b === 'SRC' ? 1 : 0),
  barcode: o.barcode ?? sku.replace('S-', 'B-'), stock: o.stock, cancel: o.cancel ?? false });
const sale = (b, time, no, sku, qty, o = {}) => ({ ...line(b, time, no, sku, qty, o), stock: o.stock ?? -1 });
const recv = (b, time, no, sku, qty, o = {}) => ({ ...line(b, time, no, sku, qty, o), stock: o.stock ?? 1 });

const SALES = [
  sale('SRC', '09:00:00', 'ORCMBY001261200001', 'S-01', 2),
  sale('SRC', '14:20:05', 'ORCMBY001261200002', 'S-02', 3),
  sale('SRC', '15:00:00', 'ORCMBY001261200003', 'S-04', 9, { cancel: true }),      // บิลยกเลิก
  sale('SRC', '15:30:00', 'OTFBBY001261200004', 'S-03', 4),                          // โอนออกหน้าร้าน
  sale('SRC', '16:00:00', 'ORCMBY001261200005', 'S-06', 1, { wh: 0 }),               // ขายจากคลัง (กติกาเดิมของแอป)
  sale('SRC', '16:10:00', 'OTFIBY001261200006', 'S-07', 5, { wh: 0 }),               // OTFI คลัง: SRC ข้าม
  sale('KKL', '11:11:11', 'ORCMKK001261200007', 'S-08', 1),
  sale('SSS', '12:12:12', 'ORCMSS001261200008', 'S-09', 2),
];
const RECEIPTS = [
  recv('SRC', '10:00:00', 'IRVCBY001261200001', 'S-10', 10),
  recv('SRC', '10:05:00', 'IRVCBY001261200002', 'S-11', 7, { wh: 0 }),               // ใบรับของคลัง ไม่ใช่หน้าร้าน
  recv('SRC', '10:10:00', 'ITSWBY001261200003', 'S-12', 3, { stock: 0 }),            // รออนุมัติ (อยู่ใน R04.166)
  recv('SRC', '10:15:00', 'IPOSBY001261200004', 'S-13', 50, { stock: 0 }),           // ไม่ตัดสต็อกหลัก
  recv('SRC', '07:00:00', 'IRVCBY001261200005', 'S-14', 1),                          // ก่อนเวลา R01
  recv('SSS', '13:00:00', 'IRVCSS001261200006', 'S-15', 6),
];
const PENDING = [
  { b: 'SRC', wh: 1, time: '10:10:00', no: 'ITSWBY001261200003' },
  { b: 'OTHER', wh: 0, time: '10:20:00', no: 'IRVCXX001261200009' },                 // สาขาที่บอทไม่ดูแล
];
const BRANCH_ID = { ...F.BRANCH_ID, OTHER: '9' };
const BRANCH_NAME = { ...F.BRANCH_NAME, OTHER: 'อนิน สาขาอื่น' };

// ผล query แบบ pyodbc (ชนิดข้อมูลตามฐานข้อมูล: int · bit · datetime · decimal)
const sqlRow = (x) => [x.wh, { $dt: `${x.day ?? TODAY}T${x.time}` }, x.no, x.cancel, Number(BRANCH_ID[x.b]), x.barcode,
  { $dec: x.qty.toFixed(4) }, x.sku, { $dec: x.stock.toFixed(2) }, BRANCH_NAME[x.b]];
const pendingRow = (x) => [Number(BRANCH_ID[x.b]), x.no, x.wh, { $dt: `${TODAY}T${x.time}` }, x.cancel ?? false,
  BRANCH_NAME[x.b]];
const scenario = ({ sales = SALES, receipts = RECEIPTS, pending = PENDING, approvals = [] } = {}) => ({
  sales: { columns: SALE_COLS, rows: sales.map(sqlRow) },
  receipts: { columns: SALE_COLS, rows: receipts.map(sqlRow) },
  pending: { columns: PENDING_COLS, rows: pending.map(pendingRow) },
  approvals: { columns: ['SYSBRANCHID', 'TRANNO', 'DATEAPPROVE'], rows: approvals },
});

// ไฟล์แบบที่บอท BOT16104/BOT16103 export บน BIGYAMAINPC (วันที่แบบ 14-Oct-26 · มีคอลัมน์ที่ agent ไม่ดึง)
function botRow(x) {
  const r = F.row({ colA: String(x.wh), at: `${D}-${MON}-${Y.slice(2)} ${x.time}`, tranNo: x.no,
    cancel: x.cancel ? '1' : '0', branchId: BRANCH_ID[x.b], barcode: x.barcode, qty: x.qty.toFixed(2), sku: x.sku,
    stockMain: String(x.stock), name: BRANCH_NAME[x.b] });
  r[20] = '12.50'; r[32] = 'E1'; r[35] = 'ลูกค้าสมมติ';
  return r;
}
const botFiles = ({ sales = SALES, receipts = RECEIPTS, pending = PENDING } = {}) => ({
  'R16104.CSV': F.csvText(sales.map(botRow), { bom: true }),
  'R16103.CSV': F.csvText(receipts.map(botRow), { bom: true }),
  'R04.166.CSV': '\uFEFF' + F.csvText(pending.map((x) => {
    const r = F103.pendingRow(x.no, x.b === 'OTHER' ? 'SRC' : x.b, { at: `${D}-${MON}-${Y.slice(2)} ${x.time}` });
    r[1] = BRANCH_ID[x.b];
    return r;
  }), { head: F103.HEAD_4166 }),
});

// เอกสาร Firestore ที่บอทต้องมี (R01 อัปเช้านี้ 07:31)
function cloudDocs({ r01Day = TODAY } = {}) {
  const cat = F.catalog();
  const r05 = cat.r05.filter((r) => r.barcode && r.colE).map((r) => [r.barcode, r.colE, r.unitName, r.unitMultiplier, r.unitPrice]);
  const [y, m, d] = r01Day.split('-');
  const docs = { global_r05: { data_json: JSON.stringify(r05), format: 'r05a1' } };
  for (const b of ['SRC', 'KKL', 'SSS']) {
    docs[`${b}_r01`] = { data_json: JSON.stringify(cat.r01), r01Version: `${r01Day}T00:31:00.000Z`,
      r01UploadedAt: `07:31 น. ${d}/${m}/${y}`, r16Loaded: false, r16DetailVersion: '' };
    docs[`${b}_pm`] = { data_json: JSON.stringify(cat.pm) };
    docs[b] = { session_data_json: JSON.stringify({ countResetAt: '2026-10-01T03:00:00.000Z', scanData: {} }) };
  }
  return docs;
}

let telegram;
test.beforeAll(async () => { telegram = await startTelegram(); });
test.afterAll(() => { telegram.server.close(); });
test.beforeEach(() => { telegram.messages.length = 0; });

function startTelegram() {
  const t = { messages: [] };
  t.server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      t.messages.push(JSON.parse(body));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  return new Promise((resolve) => t.server.listen(0, '127.0.0.1', () => {
    t.base = `http://127.0.0.1:${t.server.address().port}`;
    resolve(t);
  }));
}

const onlyMessage = () => { expect(telegram.messages).toHaveLength(1); return telegram.messages[0].text; };

function setup({ db = {}, r16 = scenario(), bot = null, botMtime = at(TODAY, '21:00'), now = at(TODAY, '21:05'),
  docs = cloudDocs(), env = {}, stable = '0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-agent-r16-'));
  const p = (...parts) => path.join(dir, ...parts);
  fs.writeFileSync(p('db.json'), JSON.stringify({ columns: [], rows: [], r16, calls_file: p('calls.jsonl'), ...db }));
  fs.writeFileSync(p('docs.json'), JSON.stringify(docs));
  fs.writeFileSync(p('.env'), ['MSSQL_SERVER=BIGYAMAINPC\\SQLSERVER', 'MSSQL_USER=stock_readonly',
    `MSSQL_PASSWORD='${PASSWORD}'`, `TELEGRAM_BOT_TOKEN=${TOKEN}`, 'TELEGRAM_CHAT_ID=-100200300'].join('\n'));
  fs.mkdirSync(p('promaxx'));
  if (bot) {
    const when = Date.parse(botMtime) / 1000;
    for (const [name, text] of Object.entries(bot)) {
      fs.writeFileSync(p('promaxx', name), text);
      fs.utimesSync(p('promaxx', name), when, when);
    }
  }
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([k]) => !/^(MSSQL_|TELEGRAM_|STOCK_AGENT|AUTO_R0|AUTO_R1|PROMAXX_|REAL_|FAKE_)|_proxy$/i.test(k)));
  return {
    p,
    env: {
      ...inherited,
      PYTHONPATH: path.join(REPO, 'tests', 'lib', 'fake_pyodbc'),
      FAKE_PYODBC: p('db.json'),
      FAKE_R16_DOCS: p('docs.json'),
      FAKE_R16_OUT: p('after.json'),
      FAKE_R16_STABLE: stable,
      REAL_AUTO_R16: IMPORTER,
      AUTO_R16_SCRIPT: WRAPPER,
      AUTO_R16_STATE_DIR: p('state'),
      STOCK_AGENT_ENV: p('.env'),
      STOCK_AGENT_OUT: p('out'),
      PROMAXX_CSV_FOLDER: p('promaxx'),
      STOCK_AGENT_TELEGRAM_BASE: telegram.base,
      STOCK_AGENT_NOW: now,
      HTTPS_PROXY: 'http://127.0.0.1:9',
      HTTP_PROXY: 'http://127.0.0.1:9',
      NO_PROXY: '127.0.0.1,localhost',
      ...env,
    },
  };
}

function python(s, script, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(findPython(), ['-B', '-X', 'utf8', script, ...args], { env: s.env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out }));
  });
}
const run = (s, ...args) => python(s, AGENT, args);
const calls = (s) => (fs.existsSync(s.p('calls.jsonl'))
  ? fs.readFileSync(s.p('calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const executed = (s) => calls(s).filter(([k]) => k === 'execute').map(([, sql]) => sql);
const csv = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\r\n').filter(Boolean).map((l) => l.split(','));
const reportOf = (s) => {
  const dir = s.p('out', 'r16-compare');
  return fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('compare-r16-'))), 'utf8');
};

// บอทจริงเผยแพร่จากโฟลเดอร์ (เหมือน Task AutoR16Import ที่ใส่ --folder) คืน timeline ต่อสาขา
async function publish(s, folder) {
  const just = Math.floor(Date.now() / 1000) - 1;   // บอทเทียบกับนาฬิกาจริง: เวลาไฟล์ต้องไม่อยู่ในอนาคต
  for (const f of fs.readdirSync(folder).filter((n) => n.endsWith('.CSV'))) fs.utimesSync(path.join(folder, f), just, just);
  s.env.FAKE_R16_OUT = s.p('published.json');
  const r = await python(s, WRAPPER, ['--folder', folder, '--r103', '--r103-branch', 'SRC,KKL,SSS']);
  expect(r.code, r.out).toBe(0);
  const { docs } = JSON.parse(fs.readFileSync(s.p('published.json'), 'utf8'));
  return Object.fromEntries(['SRC', 'KKL', 'SSS'].map((b) => {
    const meta = docs[`${b}_r16_104_meta`];
    const chunks = Object.entries(docs).filter(([id]) => id.startsWith(`${b}_r16_104_`) && !id.endsWith('_meta'));
    expect(chunks.length, b).toBe(meta.chunkCount);
    return [b, chunks.sort().flatMap(([, c]) => JSON.parse(c.data_json))];
  }));
}

test('SQL r16: SELECT อย่างเดียว · เงื่อนไขครบเท่ารายงาน · หัวไฟล์ตรงของจริง · ไม่ดึงข้อมูลลูกค้า · สิทธิ์พอดี', () => {
  const code = `
import sys, json, re, datetime
sys.path.insert(0, ${JSON.stringify(AGENT_DIR)})
import mssql_readonly as db
import sql_queries as q
day = datetime.date(2026, 12, 31)
queries = {'104': q.r16_rows_sql('O', day, [0, 4, 5]), '103': q.r16_rows_sql('I', day, ['0', '4', '5']),
           '4166': q.r04166_sql(day), 'approvals': q.r16_approvals_sql(datetime.datetime(2026, 12, 31, 20, 57, 9))}
for sql in queries.values():
    db.assert_select_only(sql)

def norm(c):   # เทียบโดยไม่สนช่องว่างและวงเล็บครอบ
    return re.sub(r'\\s+', '', c.strip().strip('()')).upper()

def where(sql):   # WHERE ชั้นนอกสุด (ไม่ใช่ของ subquery ในรายการคอลัมน์)
    text = db.prepare_report_sql(sql)
    start = next(m.end() for m in reversed(list(re.finditer(r'\\bWHERE\\b', text, re.I)))
                 if text[:m.start()].count('(') == text[:m.start()].count(')'))
    return [norm(c) for c in re.split(r'\\bAND\\b', text[start:], flags=re.I)]

def joins(sql):
    return sorted(norm(j) for j in re.findall(r'LEFT OUTER JOIN\\s+(\\w+\\s+ON\\s+[\\w.]+\\s*=\\s*[\\w.]+)', db.prepare_report_sql(sql), re.I))

def selected(sql):
    return sql[len('SELECT'):re.search(r'\\bFROM\\b', sql).start()]

used = {}
for sql in queries.values():
    aliases = {'H': 'TRANS'}
    for t in ('TRANS', 'TRANDETAILITEM', 'VOUCHER', 'PERSON', 'EMPLOYEE', 'ITEMS', 'BRANCH'):
        aliases[t] = t
    for a, c in re.findall(r'\\b(TRANS|TRANDETAILITEM|VOUCHER|PERSON|EMPLOYEE|ITEMS|BRANCH|H)\\.(\\w+)', sql):
        used.setdefault(aliases[a], set()).add(c.upper())
print(json.dumps({
    'sql': queries, 'where': {k: where(queries[k]) for k in ('104', '4166')},
    'report_where': {'104': where(q.R16104_REPORT_SQL), '4166': where(q.R04166_REPORT_SQL)},
    'joins': joins(queries['104']), 'report_joins': joins(q.R16104_REPORT_SQL),
    'selected': {k: selected(v) for k, v in queries.items()},
    'headers': [list(q.R16_ROW_HEADERS), list(q.R04166_HEADERS)],
    'used': {t: sorted(v) for t, v in used.items()}, 'grants': q.column_grants(), 'tables': list(q.R16_TABLES),
}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  // เงื่อนไขของรายงานต้องอยู่ใน query ครบ (ยกเว้น query เติมวันและสาขาเอง)
  for (const k of ['104', '4166']) {
    expect(out.report_where[k].filter((c) => !out.where[k].includes(c)), k).toEqual([]);
  }
  expect(out.report_where['104']).toHaveLength(4);
  expect(out.report_where['4166']).toHaveLength(7);
  // และห้ามมีเงื่อนไขอื่นเกินจากวันและสาขา (เช่น FCANCEL = 0 จะทำให้บิลยกเลิกหายจากไฟล์)
  const extra = (k) => out.where[k].filter((c) => !out.report_where[k].includes(c));
  expect(extra('104').map((c) => c.split(/>=|<|IN/)[0])).toEqual(['TRANS.SYSBRANCHID', 'TRANS.TRANDATE', 'TRANS.TRANDATE']);
  expect(extra('4166').map((c) => c.split(/>=|<|IN/)[0])).toEqual(['TRANS.TRANDATE', 'TRANS.TRANDATE']);
  // LEFT JOIN ที่ใช้เป็นชุดย่อยของรายงาน (ตัดแค่ EMPLOYEE/PERSON ที่ใช้แสดงชื่อ)
  expect(out.joins.filter((j) => !out.report_joins.includes(j))).toEqual([]);
  expect(out.report_joins.filter((j) => !out.joins.includes(j)).map((j) => j.match(/^(\w+)ON\1\./)[1])).toEqual(['EMPLOYEE', 'PERSON']);

  expect(out.sql['103']).toBe(out.sql['104'].replace("VOUCHERINOUT = 'O'", "VOUCHERINOUT = 'I'"));
  expect(out.sql['104']).toContain('TRANS.SYSBRANCHID IN (0, 4, 5)');
  for (const k of ['104', '4166']) {
    expect(out.sql[k]).toContain("TRANS.TRANDATE >= CONVERT(datetime, '2026-12-31T00:00:00', 126)");
    expect(out.sql[k]).toContain("TRANS.TRANDATE < CONVERT(datetime, '2027-01-01T00:00:00', 126)");
  }
  expect(out.sql.approvals).toContain("H.DATEAPPROVE >= CONVERT(datetime, '2026-12-31T20:57:09', 126)");

  expect(out.headers[0]).toEqual(F.HEAD);
  expect(out.headers[1]).toEqual(F103.HEAD_4166);
  // ไม่ดึงชื่อคน รหัสลูกค้า/พนักงาน ยอดเงิน ราคา หรือหมายเหตุ
  for (const [k, text] of Object.entries(out.selected)) {
    expect(text, k).not.toMatch(/\b(FNAME|LNAME|PERSON\w*|SYSPERSONID|SYSSALEID|EMP\w*|TOTAL\w*|GRANDTOTAL|PRICE|AMOUNT|COMMENTS|PRENAME)\b/i);
  }
  expect(out.used.PERSON).toEqual(['SYSPERSONID']);
  expect(out.used.EMPLOYEE).toEqual(['SYSEMPID']);
  for (const [table, columns] of Object.entries(out.used)) {
    if (out.tables.includes(table)) continue;
    const granted = out.grants[table].map((c) => c.toUpperCase());
    expect(columns.filter((c) => !granted.includes(c)), table).toEqual([]);
  }
  const script = stripSqlComments(fs.readFileSync(path.join(AGENT_DIR, 'create_stock_readonly.sql'), 'utf8'));
  const columnGrants = Object.fromEntries([...script.matchAll(/GRANT SELECT ON OBJECT::dbo\.(\w+)\s*\(([^)]+)\)\s+TO \[stock_readonly\]/g)]
    .map((x) => [x[1], x[2].split(',').map((c) => c.trim())]));
  expect(columnGrants).toEqual(out.grants);
});

test('r16 ใช้จริง: เขียน 3 ไฟล์หัวครบตามของจริง · แปลงชนิดข้อมูลถูก · แจ้ง Telegram · บอทรับไฟล์ได้', async () => {
  const s = setup({ env: { AUTO_R16_SCRIPT: IMPORTER } });
  fs.mkdirSync(s.p('out', 'r16'), { recursive: true });
  fs.writeFileSync(s.p('out', 'r16', 'R16104.CSV'), 'ของเมื่อวาน');
  const r = await run(s, 'r16');
  expect(r.code, r.out).toBe(0);
  expect(fs.readdirSync(s.p('out', 'r16')).sort()).toEqual(['R04.166.CSV', 'R16103.CSV', 'R16104.CSV']);
  const sales = csv(s.p('out', 'r16', 'R16104.CSV'));
  expect(sales[0]).toEqual(F.HEAD);
  expect(sales).toHaveLength(SALES.length + 1);
  const cell = (row, name) => row[F.HEAD.indexOf(name)];
  const cancelled = sales.find((row) => cell(row, 'ITEMID') === 'S-04');
  expect(cell(cancelled, 'FCANCEL')).toBe('1');                       // bit True ต้องเป็น "1" ไม่ใช่ "True"
  expect(cell(sales[1], 'FCANCEL')).toBe('0');
  expect(cell(sales[1], 'TRANDATE')).toBe(`${D}/${M}/${Y} 09:00:00`);
  expect([cell(sales[1], 'SYSBRANCHID'), cell(sales[1], 'SYSWAREHOUSEID'), cell(sales[1], 'FSTOCKMAIN')]).toEqual(['0', '1', '-1']);
  expect(cell(sales[1], 'BASEQUANTITY')).toBe('2.0000');
  expect(cell(sales[1], 'NAME')).toBe(F.BRANCH_NAME.SRC);
  const filled = new Set(['SYSWAREHOUSEID', 'TRANDATE', 'TRANNO', 'FCANCEL', 'SYSBRANCHID', 'SCANCODE', 'BASEQUANTITY', 'ITEMID', 'FSTOCKMAIN', 'NAME']);
  expect(sales[1].filter((v, i) => v !== '' && !filled.has(F.HEAD[i]))).toEqual([]);
  const pending = csv(s.p('out', 'r16', 'R04.166.CSV'));
  expect(pending[0]).toEqual(F103.HEAD_4166);
  expect(pending.slice(1).map((row) => [row[1], row[2]])).toEqual([['0', 'ITSWBY001261200003'], ['9', 'IRVCXX001261200009']]);
  expect(csv(s.p('out', 'r16', 'R16103.CSV'))).toHaveLength(RECEIPTS.length + 1);

  // ดึงรายการรออนุมัติก่อนเอกสารรับเสมอ
  const order = executed(s).map((sql) => (sql.includes('PERSON, EMPLOYEE') ? 'pending' : sql.includes("= 'I'") ? 'receipts' : 'sales'));
  expect(order).toEqual(['pending', 'receipts', 'sales']);
  for (const sql of executed(s)) {   // ดึงเฉพาะวันนี้ และ 3 สาขาที่บอทดูแล (R04.166 ทุกสาขาแบบบอท)
    expect(sql).toContain(`TRANS.TRANDATE >= CONVERT(datetime, '${TODAY}T00:00:00', 126)`);
    expect(sql).toContain(`TRANS.TRANDATE < CONVERT(datetime, '${bkkDay(1)}T00:00:00', 126)`);
    expect(sql.includes('TRANS.SYSBRANCHID IN (0, 4, 5)')).toBe(!sql.includes('PERSON, EMPLOYEE'));
  }
  const text = onlyMessage();
  expect(text).toContain('✅ Stock agent · R16 จาก MSSQL');
  expect(text).toContain('R16.104 (จ่าย) 8 แถว: SRC 6 · KKL 1 · SSS 1');
  expect(text).toContain('R16.103 (รับ) 6 แถว · บวกสต็อกแล้ว: SRC 3 · KKL 0 · SSS 1');
  expect(text).toContain('R04.166 (รออนุมัติ) 2 ใบ: SRC 1 · KKL 0 · SSS 0 · สาขาอื่น 1');
  expect(text).toContain(s.p('out', 'r16'));
  expect(r.out + text).not.toContain(PASSWORD);
});

test('บอทจริงได้ timeline จากไฟล์ agent เท่ากับจากไฟล์ของบอท export (ทุกตัวอักษร)', async () => {
  const s = setup({ bot: botFiles() });
  const r = await run(s, 'r16');
  expect(r.code, r.out).toBe(0);
  const fromAgent = await publish(s, s.p('out', 'r16'));
  const fromBot = await publish(s, s.p('promaxx'));
  expect(fromAgent).toEqual(fromBot);
  // ตรวจค่าสำคัญด้วย กันสองฝั่งผิดเหมือนกัน
  const rows = Object.fromEntries(fromAgent.SRC.map((row) => [row[0], row]));
  expect(rows['S-04']).toBeUndefined();                              // บิลยกเลิก
  expect(rows['S-07']).toBeUndefined();                              // OTFI คลัง
  expect(rows['S-01'][1]).toBe(2);                                   // ขาย
  expect(rows['S-03'][1]).toBe(4);                                   // OTFB หน้าร้าน = ออก
  expect(rows['S-10'][2]).toBe(10);                                  // ใบรับ
  expect(rows['S-12'][2]).toBe(3);                                   // ใบรออนุมัติ (ITSW)
  for (const sku of ['S-11', 'S-13', 'S-14']) expect(rows[sku], sku).toBeUndefined();   // คลัง · ไม่ตัดสต็อก · ก่อน R01
  expect(fromAgent.SSS.find((row) => row[0] === 'S-15')[2]).toBe(6);
});

test('ล้ม → ไม่เหลือไฟล์ให้บอทหยิบ บอกทางสำรอง: ฐานข้อมูล · ไม่มีเอกสารจ่าย · คอลัมน์หาย · ไม่มีบอท', async () => {
  const stale = (s) => {
    fs.mkdirSync(s.p('out', 'r16'), { recursive: true });
    for (const n of ['R16104.CSV', 'R16103.CSV', 'R04.166.CSV']) fs.writeFileSync(s.p('out', 'r16', n), 'ของเมื่อวาน');
  };
  let s = setup({ db: { connect_error: "[28000] Login failed for user 'stock_readonly'. (18456)" } });
  stale(s);
  let r = await run(s, 'r16');
  expect(r.code, r.out).toBe(3);
  expect(fs.readdirSync(s.p('out', 'r16'))).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('❌ Stock agent · R16 ล้ม (exit 3)');
  expect(text).toContain('สำรอง: ก่อนเที่ยงคืนรัน auto-r16 ด้วยมือโดยไม่ใส่ --folder');
  expect(r.out + text).not.toContain(PASSWORD);

  telegram.messages.length = 0;
  s = setup({ r16: scenario({ sales: [] }) });
  r = await run(s, 'r16');
  expect(r.code, r.out).toBe(4);
  expect(fs.readdirSync(s.p('out', 'r16'))).toEqual([]);
  expect(onlyMessage()).toContain('ไม่มีเอกสารจ่ายของวันนี้');

  telegram.messages.length = 0;
  const bad = scenario();
  bad.receipts.columns = SALE_COLS.map((c) => (c === 'SCANCODE' ? 'BARCODE' : c));
  s = setup({ r16: bad });
  r = await run(s, 'r16');
  expect(r.code, r.out).toBe(4);
  expect(fs.readdirSync(s.p('out', 'r16'))).toEqual([]);
  expect(onlyMessage()).toContain('query ไม่ได้คืนคอลัมน์ SCANCODE');

  telegram.messages.length = 0;
  s = setup({ env: { FAKE_R16_NEW_HEADER: 'CF_NEW' } });   // บอทรุ่นใหม่ต้องการคอลัมน์ที่ agent ไม่เขียน
  r = await run(s, 'r16');
  expect(r.code, r.out).toBe(4);
  expect(fs.readdirSync(s.p('out', 'r16'))).toEqual([]);
  expect(onlyMessage()).toContain('ไม่ผ่านด่านหัวคอลัมน์ของ auto-r16 (ลบทิ้งแล้ว): ต้องมีคอลัมน์ CF_NEW');

  telegram.messages.length = 0;
  s = setup({ env: { AUTO_R16_SCRIPT: path.join(os.tmpdir(), 'no-such-auto-r16.py') } });
  r = await run(s, 'r16');
  expect(r.code, r.out).toBe(2);
  expect(calls(s)).toEqual([]);
  expect(onlyMessage()).toContain('AUTO_R16_SCRIPT');
});

test('compare: ข้อมูลเดียวกัน → ✅ ตรงกัน · ซ้อมบอทผ่าน · ไม่เขียน Firestore · รอให้ไฟล์นิ่งก่อน', async () => {
  const s = setup({ bot: botFiles(), stable: '3' });
  const started = Date.now();
  const r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(0);
  expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
  expect(r.out).toContain('วินาทีให้ไฟล์นิ่งก่อนให้ auto-r16 ตรวจ');
  const text = onlyMessage();
  expect(text.startsWith('✅ Stock agent · เทียบ R16')).toBe(true);
  expect(text).toContain('R16.104 (จ่าย): ตรงกัน 8 แถว');
  expect(text).toContain('R16.103 (รับ): ตรงกัน 6 แถว');
  expect(text).toContain('R04.166 (รออนุมัติ): ตรงกัน 2 ใบ');
  expect(text).toContain('บวกสต็อกแล้ว: SRC 3 · KKL 0 · SSS 1');
  expect(text).toContain('ด่านของ auto-r16 (ซ้อม ไม่เขียน): ผ่าน');
  const after = JSON.parse(fs.readFileSync(s.p('after.json'), 'utf8'));
  expect(after.writes).toEqual([]);
  expect(r.out).toContain('[DRY] SRC');
  expect(r.out).toContain('รวมใบรับ R16.103 แล้ว');   // ซ้อมแบบเดียวกับ Task (--r103 ทุกสาขา)
  // ไฟล์จริงของ r16 ไม่ถูกแตะ: compare เขียนคนละโฟลเดอร์
  expect(fs.existsSync(s.p('out', 'r16'))).toBe(false);
  expect(fs.existsSync(s.p('out', 'r16-compare', 'R16104.CSV'))).toBe(true);
  expect(executed(s).some((sql) => sql.includes(`H.DATEAPPROVE >= CONVERT(datetime, '${TODAY}T20:57:00', 126)`))).toBe(true);
});

test('compare: ต่างเพราะเวลา (บันทึกหลัง export · ยกเลิกบิล/ใบรับ · อนุมัติใบรออนุมัติ) → ✅ พร้อมเหตุผล', async () => {
  const waiting = recv('SSS', '14:00:00', 'ITFSSS001261200050', 'S-16', 1, { stock: 0 });   // รออนุมัติตอนบอท export
  const bot = botFiles({ receipts: [...RECEIPTS, waiting],
    pending: [...PENDING, { b: 'SSS', wh: 0, time: '14:00:00', no: waiting.no }] });
  const sales = [...SALES.map((x) => (x.no === 'ORCMKK001261200007' ? { ...x, cancel: true } : x)),
    sale('SSS', '20:58:00', 'ORCMSS001261200019', 'S-17', 1),               // ช่วงที่บอทกำลัง export
    sale('SSS', '21:02:00', 'ORCMSS001261200020', 'S-16', 1)];
  const receipts = [...RECEIPTS.filter((x) => !x.no.startsWith('ITSW')),
    recv('SRC', '10:10:00', 'ITFWBY001261200030', 'S-12', 3),                // อนุมัติแล้ว: เลขใหม่ TRANDATE เดิม
    { ...waiting, cancel: true }];                                            // ใบรอถูกยกเลิกหลัง export
  const approvals = [[0, 'ITFWBY001261200030', { $dt: `${TODAY}T21:03:00` }],
    [5, 'ORCMSS001261200020', { $dt: `${TODAY}T21:02:00` }]];                // ใบใหม่ที่มีเวลาอนุมัติด้วย
  const s = setup({ bot, r16: scenario({ sales, receipts, pending: PENDING.filter((x) => x.b !== 'SRC'), approvals }) });
  const r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('✅'), text).toBe(true);
  expect(text).toContain('R16.104 (จ่าย): MSSQL 10 · บอท 8 แถว · ต่าง: บันทึกหลังบอท export 2 · ยกเลิกบิลหลังบอท export 1');
  expect(text).toContain('R16.103 (รับ): MSSQL 7 · บอท 7 แถว · ต่าง: อนุมัติหลังบอท export 1 · ยกเลิกบิลหลังบอท export 1');
  expect(text).toContain('R04.166 (รออนุมัติ): MSSQL 1 · บอท 3 ใบ · ต่าง: อนุมัติหลังบอท export 1 · ยกเลิกบิลหลังบอท export 1');
  const report = reportOf(s);
  expect(report).toContain('[มีเฉพาะ MSSQL · บันทึกหลังบอท export] สาขา 5 คลัง 0 ORCMSS001261200020 21:02:00');
  expect(report).toContain('[มีเฉพาะบอท · อนุมัติหลังบอท export] สาขา 0 คลัง 1 ITSWBY001261200003');
  expect(report).toContain(`[มีเฉพาะบอท · ยกเลิกบิลหลังบอท export] สาขา 5 ${waiting.no} 14:00:00`);
});

test('compare: อธิบายไม่ได้ → ⚠️ · ใบเก่าที่หาย/จำนวนต่าง/อนุมัติก่อน export', async () => {
  const bot = botFiles();
  const sales = SALES.filter((x) => x.no !== 'ORCMBY001261200001')                        // หายจาก MSSQL
    .map((x) => (x.no === 'ORCMBY001261200002' ? { ...x, qty: 4 } : x));                  // จำนวนต่าง
  const receipts = [...RECEIPTS, recv('SSS', '12:00:00', 'IRVCSS001261200040', 'S-17', 2)];  // ใบเก่าที่บอทไม่มี
  const approvals = [[5, 'IRVCSS001261200040', { $dt: `${TODAY}T20:00:00` }]];            // อนุมัติก่อน export
  const pending = [...PENDING.filter((x) => x.b !== 'SRC'), { b: 'KKL', wh: 0, time: '12:30:00', no: 'ITFSKK001261200060' }];
  let s = setup({ bot, r16: scenario({ sales, receipts, approvals, pending }) });
  let r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(0);
  let text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('R04.166 (รออนุมัติ): MSSQL 2 · บอท 2 ใบ · ต่าง: อธิบายไม่ได้ 2');
  expect(text).toContain('R16.104 (จ่าย): MSSQL 7 · บอท 8 แถว · ต่าง: อธิบายไม่ได้ 3');
  expect(text).toContain('R16.103 (รับ): MSSQL 7 · บอท 6 แถว · ต่าง: อธิบายไม่ได้ 1');
  const report = reportOf(s);
  expect(report).toContain('[มีเฉพาะบอท · อธิบายไม่ได้] สาขา 0 คลัง 1 ORCMBY001261200001');
  expect(report).toContain('[มีเฉพาะบอท · อธิบายไม่ได้] สาขา 0 ITSWBY001261200003');
  expect(report).toMatch(/ORCMBY001261200002 14:20:05 บาร์โค้ด B-02 รหัส S-02 จำนวน 4 FSTOCKMAIN -1/);

  telegram.messages.length = 0;   // มีแค่แถวที่หายจาก MSSQL ก็ต้อง ⚠️
  s = setup({ bot, r16: scenario({ sales: SALES.slice(1) }) });
  r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(0);
  text = onlyMessage();
  expect(text.startsWith('⚠️'), text).toBe(true);
  expect(text).toContain('R16.104 (จ่าย): MSSQL 7 · บอท 8 แถว · ต่าง: อธิบายไม่ได้ 1');
});

test('compare: ไฟล์บอทไม่พร้อม → exit 4 ไม่ต่อฐานข้อมูล · ด่านของบอทไม่ผ่าน → บอก', async () => {
  let s = setup({ bot: botFiles(), botMtime: at(YESTERDAY, '21:00') });
  let r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(calls(s)).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('เทียบ R16 ไม่ได้');
  expect(text).toContain('ไม่ใช่ของวันนี้');
  expect(text).not.toContain('สำรอง:');

  telegram.messages.length = 0;
  s = setup({ bot: botFiles(), stable: '3', now: at(TODAY, '21:00') });   // บอทเพิ่งเขียนไฟล์
  r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(onlyMessage()).toContain('R16104.CSV เพิ่งถูกแก้ อาจกำลังเขียน');

  telegram.messages.length = 0;
  const partial = botFiles();
  delete partial['R04.166.CSV'];
  s = setup({ bot: partial });
  r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(onlyMessage()).toContain('ไม่พบ R04.166');

  telegram.messages.length = 0;
  const swapped = botFiles();
  swapped['R16104.CSV'] = swapped['R16104.CSV'].replace('SCANCODE', 'BARCODE');
  s = setup({ bot: swapped });
  r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(onlyMessage()).toContain('หัวคอลัมน์ของ R16104.CSV ผิด');

  telegram.messages.length = 0;
  s = setup({ bot: botFiles(), docs: cloudDocs({ r01Day: YESTERDAY }) });
  r = await run(s, 'r16', '--compare');
  expect(r.code, r.out).toBe(4);
  text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('ด่านของ auto-r16 (ซ้อม ไม่เขียน): ไม่ผ่าน (exit 4)');
  expect(text).toContain('R01 ของสาขาไม่ได้อัปวันนี้');
});

test('จับคู่ความต่าง: นับซ้ำได้ถูก · ยกเลิกต้องเป็นใบเดิมจำนวนเดิม · อนุมัติจับคู่เฉพาะใบรออนุมัติ หนึ่งต่อหนึ่ง', () => {
  const row = (no, qty, o = {}) => F.row({ tranNo: no, qty, colA: '1', branchId: '0', barcode: 'B-01', sku: 'S-01',
    at: o.at ?? '01/12/2026 10:00:45', cancel: o.cancel ?? '0', stockMain: o.stock ?? '-1' });
  const files = (rows) => [F.HEAD, ...rows];
  const cases = {
    dup: [files([row('A', '1')]), files([row('A', '1'), row('A', '1')])],          // สองบรรทัดเหมือนกัน หายหนึ่ง
    minute: [files([row('A', '1')]), files([row('A', '1', { at: '01/12/2026 10:00' })])],   // บอทไม่แสดงวินาที
    cancel_other_doc: [files([row('B', '1', { cancel: '1' })]), files([row('A', '1')])],
    cancel_other_qty: [files([row('A', '2', { cancel: '1' })]), files([row('A', '1')])],
    stocked_not_replaced: [files([row('B', '1', { stock: '1' })]), files([row('A', '1', { stock: '1' })])],
    one_to_one: [files([row('B', '1', { stock: '1' })]),
      files([row('A', '1', { stock: '0' }), row('A', '1', { stock: '0' })])],
    new_and_approved: [files([row('B', '1', { at: '01/12/2026 20:58:00', stock: '1' })]), files([])],
    new_after_margin: [files([row('C', '1', { at: '01/12/2026 20:57:00' }), row('C', '1', { at: '01/12/2026 20:56:00' })]),
      files([])],
  };
  const code = `
import sys, json, importlib.util
from datetime import datetime as d
p = json.load(sys.stdin)
sys.path.insert(0, p['agent'])
import r16_compare as c
spec = importlib.util.spec_from_file_location('r16', p['importer'])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
since = d(2026, 12, 1, 20, 57)
approved = {('0', 'B'): d(2026, 12, 1, 21, 0)}
out = {}
for name, (sql, bot) in p['cases'].items():
    r = c.compare_movements(m, sql, bot, since, approved)
    out[name] = {k: sorted(x['why'] for x in r[k]) for k in ('only_sql', 'only_bot')}
pend = c.parse_pending(m, p['pending'])
out['pending'] = [x['tranno'] for x in pend]
print(json.dumps(out))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], {
    encoding: 'utf8',
    input: JSON.stringify({ agent: AGENT_DIR, importer: IMPORTER, cases,
      pending: [F103.HEAD_4166, F103.pendingRow('x1'), F103.pendingRow('x2', 'SSS', { cancel: '1' })] }),
  }));
  expect(out).toEqual({
    dup: { only_sql: [], only_bot: ['unknown'] },
    minute: { only_sql: [], only_bot: [] },
    cancel_other_doc: { only_sql: ['approved'], only_bot: ['unknown'] },   // ใบ B อนุมัติทีหลัง แต่ A ไม่ใช่ใบรออนุมัติ
    cancel_other_qty: { only_sql: ['unknown'], only_bot: ['unknown'] },
    stocked_not_replaced: { only_sql: ['approved'], only_bot: ['unknown'] },
    one_to_one: { only_sql: ['approved'], only_bot: ['approved', 'unknown'] },
    new_and_approved: { only_sql: ['after'], only_bot: [] },               // ใบใหม่ไม่ใช่ "อนุมัติหลัง export"
    new_after_margin: { only_sql: ['after', 'unknown'], only_bot: [] },    // ขอบ: เวลาไฟล์บอท − 3 นาที
    pending: ['X1'],
  });
});

test('check: ตรวจสิทธิ์คอลัมน์ของ r16 ด้วย · ไม่มี auto-r16 เป็นแค่คำเตือน', async () => {
  let s = setup({ env: { AUTO_R05_SCRIPT: path.join(REPO, 'auto-r05', 'auto_r05_import.py'),
    AUTO_R01_SCRIPT: path.join(REPO, 'auto-r01', 'auto_r01_import.py'),
    AUTO_R16_SCRIPT: path.join(os.tmpdir(), 'no-such-auto-r16.py') } });
  let r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('⚠️ auto-r16 (ใช้เฉพาะคำสั่ง r16)');
  for (const t of ['PERSON', 'EMPLOYEE', 'TRANS', 'VOUCHER']) expect(r.out).toContain(`อ่าน ${t} ได้ และเขียนไม่ได้`);
  expect(executed(s)).toContain('SELECT TOP (1) SYSPERSONID FROM PERSON');
  expect(executed(s)).toContain('SELECT TOP (1) SYSVOUCHERID, FSTOCKMAIN, VOUCHERINOUT FROM VOUCHER');

  s = setup({ db: { denied_columns: { TRANDETAILITEM: 'SCANCODE' } },
    env: { AUTO_R05_SCRIPT: path.join(REPO, 'auto-r05', 'auto_r05_import.py'),
      AUTO_R01_SCRIPT: path.join(REPO, 'auto-r01', 'auto_r01_import.py') } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(3);
  expect(r.out).toContain('อ่านตาราง TRANDETAILITEM ไม่ได้');
  expect(r.out).toContain('บอท auto-r16: ' + WRAPPER);
});
