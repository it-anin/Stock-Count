// Stock agent เฟส 2 (agent/ · R01.102 จาก MSSQL): pyodbc จำลอง + บอท auto-r01 ตัวจริง + Firestore จำลองในเครื่อง
// ⛔ ไม่แตะเครือข่ายภายนอก: HTTPS_PROXY ชี้พอร์ตตาย · บอทจำลองล้มถ้าเรียกที่อื่นหรือจะคลิก ProMaxx
const { test, expect } = require('@playwright/test');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { findPython } = require('../../lib/python');
const { stripSqlComments } = require('../../lib/sql-comments');

const REPO = path.resolve(__dirname, '..', '..', '..');
// STOCK_AGENT_DIR = สำเนาที่ใส่บั๊กจงใจ (mutation testing) · ปกติไม่ตั้ง
const AGENT_DIR = process.env.STOCK_AGENT_DIR || path.join(REPO, 'agent');
const AGENT = path.join(AGENT_DIR, 'stock_agent.py');
const IMPORTER = path.join(REPO, 'auto-r01', 'auto_r01_import.py');
const TOKEN = '123456789:AAFakeTokenForTestsOnly_000000000000';
const PASSWORD = 'Sup3r;Secret}pw';

const R05_TABLES = ['ITEMS', 'ITEMBARCODE', 'ITEMUNIT', 'UNITNAME', 'ITEMPRICELEVEL',
  'ITEMGROUPL1', 'ITEMGROUPL2', 'ITEMGROUPL3', 'ITEMGROUPL4', 'ITEMGROUPL5', 'COMPANY'];
// คอลัมน์ของรายงาน R01.102 ตามลำดับ
const COLS = ['SYSBRANCHID', 'SYSWAREHOUSEID', 'CF_BRANCHNAME', 'CF_WNAME', 'CF_ITEMID', 'CF_ITEMNAME',
  'CF_QUANTITY', 'CF_UNITNAME', 'CF_PRICE', 'CF_ITEMPRICELEVEL_PRICE',
  ...[1, 2, 3, 4, 5].map((n) => `CF_SYSITEMGROUPL${n}ID`),
  ...[1, 2, 3, 4, 5].map((n) => `CF_ITEMGROUPL${n}_GROUPNAME`),
  ...[1, 2, 3, 4, 5].map((n) => `CF_ITEMGROUPL${n}_ORDINARY`), 'CF_COMPANY'];

const bkkDay = (offset) => new Date(Date.now() + 7 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const [YESTERDAY, TODAY, TOMORROW] = [bkkDay(-1), bkkDay(0), bkkDay(1)];
const at = (day, hhmm) => `${day}T${hhmm}:00+07:00`;                    // เวลาจำลองของ agent
const iso = (day, hhmm) => new Date(at(day, hhmm)).toISOString();       // r01Version แบบที่บอท/เว็บเขียน
const dt = (day, hhmm) => ({ $dt: `${day}T${hhmm}:00` });               // TRANDATE ในฐานข้อมูล (เวลาไทย)

const WH = { sb: 0, sw: 0, name: 'Warehouse' };
const SRC = { sb: 0, sw: 1, name: 'Front Store' };
const KKL = { sb: 4, sw: 0, name: 'Main KKL' };
const SSS = { sb: 5, sw: 0, name: 'Main SSS' };

function row(wh, sku, qty, { category = 'ยา', ordinary = 1 } = {}) {
  const r = Object.fromEntries(COLS.map((c) => [c, null]));
  Object.assign(r, { SYSBRANCHID: wh.sb, SYSWAREHOUSEID: wh.sw, CF_WNAME: wh.name, CF_ITEMID: sku,
    CF_ITEMNAME: `สินค้า ${sku}`, CF_QUANTITY: qty === null ? null : { $dec: qty.toFixed(4) }, CF_UNITNAME: 'เม็ด',
    CF_ITEMGROUPL1_GROUPNAME: category, CF_ITEMGROUPL1_ORDINARY: ordinary, CF_COMPANY: 'บริษัททดสอบ' });
  return COLS.map((c) => r[c]);
}

// ส่งมาแบบไม่เรียง (SQL ไม่มี ORDER BY)
const ROWS = [
  row(SSS, 'S-1', 3),
  row(KKL, 'K-2', -2, { ordinary: 2 }),
  row(KKL, 'K-1', 4),
  row(WH, 'W-3', null),                                    // ไม่เคยเคลื่อนไหว: ตัวรายงานตัดออก
  row(WH, 'W-2', 0, { category: 'DELETE (เลิกขาย)' }),      // ธง nc 2
  row(WH, 'W-1', 10, { category: '11. ค่าใช้จ่าย' }),        // ธง nc 1
  row(SRC, 'C-1', 5.5),
];
const item = (sku, qty, nc) => ({ colE: sku, productName: `สินค้า ${sku}`, systemQty: qty, ...(nc ? { nc } : {}) });
const ITEMS = {   // ผลที่บอทต้องเขียน (เรียงตามรายงาน)
  WH: [item('W-1', 10, 1), item('W-2', 0, 2)], SRC: [item('C-1', 5.5)],
  KKL: [item('K-1', 4), item('K-2', -2)], SSS: [item('S-1', 3)],
};
const BRANCHES = ['KKL', 'SRC', 'SSS', 'WH'];

function docs(day, hhmm = '07:31', { items = {}, versions = {} } = {}) {
  return Object.fromEntries(BRANCHES.map((b) => [`${b}_r01`, {
    data_json: JSON.stringify(items[b] || ITEMS[b]), r01Version: versions[b] ?? iso(day, hhmm), r01UploadedAt: 'x',
  }]));
}

let telegram;
let firestore;
test.beforeAll(async () => { telegram = await startTelegram(); firestore = await startFirestore(); });
test.afterAll(() => { telegram.server.close(); firestore.server.close(); });
test.beforeEach(() => {
  telegram.messages.length = 0;
  Object.assign(firestore, { docs: {}, gets: [], writes: [], failPatch: [], onGet: null });
});

function listen(server, t) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    t.base = `http://127.0.0.1:${server.address().port}`;
    resolve(t);
  }));
}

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
  return listen(t.server, t);
}

// Firestore REST เท่าที่ agent และ auto-r01 ใช้: GET (กรองตาม mask) กับ PATCH ของ stock_sessions/{doc}
function startFirestore() {
  const f = {};
  f.server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const match = url.pathname.match(/\/documents\/stock_sessions\/([^/]+)$/);
      const id = match && match[1];
      const send = (status, obj) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (!id) return send(400, {});
      if (req.method === 'GET') {
        f.gets.push(id);
        if (f.onGet) f.onGet(id);
        const doc = f.docs[id];
        if (!doc) return send(404, { error: 'NOT_FOUND' });
        const mask = url.searchParams.getAll('mask.fieldPaths');
        const fields = Object.entries(doc).filter(([k]) => !mask.length || mask.includes(k));
        return send(200, { fields: Object.fromEntries(fields.map(([k, v]) => [k, { stringValue: v }])) });
      }
      const fields = JSON.parse(body).fields;
      f.writes.push({ id, mask: url.searchParams.getAll('updateMask.fieldPaths'), fields });
      if (f.failPatch.includes(id)) return send(500, { error: 'boom' });
      const strings = Object.entries(fields).filter(([, v]) => 'stringValue' in v).map(([k, v]) => [k, v.stringValue]);
      f.docs[id] = { ...f.docs[id], ...Object.fromEntries(strings) };
      return send(200, {});
    });
  });
  return listen(f.server, f);
}

function setup({ db = {}, cloud = docs(YESTERDAY), now = at(TODAY, '07:40'), env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-agent-r01-'));
  const p = (...parts) => path.join(dir, ...parts);
  fs.writeFileSync(p('db.json'), JSON.stringify({ columns: COLS, rows: ROWS, calls_file: p('calls.jsonl'), ...db }));
  fs.writeFileSync(p('.env'), ['MSSQL_SERVER=BIGYAMAINPC\\SQLSERVER', 'MSSQL_USER=stock_readonly',
    `MSSQL_PASSWORD='${PASSWORD}'`, `TELEGRAM_BOT_TOKEN=${TOKEN}`, 'TELEGRAM_CHAT_ID=-100200300'].join('\n'));
  firestore.docs = cloud;
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([k]) => !/^(MSSQL_|TELEGRAM_|STOCK_AGENT|AUTO_R0|PROMAXX_|REAL_|FAKE_)|_proxy$/i.test(k)));
  return {
    p,
    env: {
      ...inherited,
      PYTHONPATH: path.join(REPO, 'tests', 'lib', 'fake_pyodbc'),
      FAKE_PYODBC: p('db.json'),
      FAKE_FIRESTORE: firestore.base,
      REAL_AUTO_R01: IMPORTER,
      AUTO_R01_SCRIPT: path.join(REPO, 'tests', 'lib', 'auto_r01_fake_cloud.py'),
      AUTO_R05_SCRIPT: path.join(REPO, 'auto-r05', 'auto_r05_import.py'),
      STOCK_AGENT_ENV: p('.env'),
      STOCK_AGENT_OUT: p('out'),
      STOCK_AGENT_TELEGRAM_BASE: telegram.base,
      STOCK_AGENT_NOW: now,
      HTTPS_PROXY: 'http://127.0.0.1:9',
      HTTP_PROXY: 'http://127.0.0.1:9',
      NO_PROXY: '127.0.0.1,localhost',
      ...env,
    },
  };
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

const calls = (s) => (fs.existsSync(s.p('calls.jsonl'))
  ? fs.readFileSync(s.p('calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const onlyMessage = () => { expect(telegram.messages).toHaveLength(1); return telegram.messages[0].text; };
const reportText = (s) => fs.readFileSync(s.p('out', fs.readdirSync(s.p('out')).find((f) => f.startsWith('compare-r01-'))), 'utf8');
const written = (branch) => JSON.parse(firestore.writes.find((w) => w.id === `${branch}_r01`).fields.data_json.stringValue);

test('SQL R01: SELECT อย่างเดียว · คอลัมน์ตรงตำแหน่งที่ auto-r01 อ่าน · query เคลื่อนไหวเงื่อนไขเดียวกัน · สิทธิ์ครบพอดี', () => {
  const code = `
import sys, json, re, datetime, importlib.util
sys.path.insert(0, ${JSON.stringify(AGENT_DIR)})
import mssql_readonly as db
import sql_queries as q
spec = importlib.util.spec_from_file_location('r01', ${JSON.stringify(IMPORTER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
moves = q.r01_moves_sql(datetime.datetime(2026, 1, 2, 3, 4, 5))
for sql in (q.R01102_SQL, moves):
    db.assert_select_only(sql)

def top_level_aliases(sql):   # ชื่อคอลัมน์ของ SELECT ชั้นนอกสุด
    body = sql[len('SELECT'):sql.upper().rindex('FROM   ITEMS,WAREHOUSE')]
    parts, depth, start = [], 0, 0
    for i, c in enumerate(body):
        depth += c == '('
        depth -= c == ')'
        if c == ',' and depth == 0:
            parts.append(body[start:i]); start = i + 1
    parts.append(body[start:])
    return [re.findall(r'(\\w+)\\s*$', p)[0].upper() for p in parts]

def conditions(text):
    return sorted(re.sub(r'\\s+', '', c).upper()
                  for c in re.findall(r'\\(\\s*((?:H|D|V)\\.\\w+\\s*(?:=|<>)\\s*[\\w.]+)\\s*\\)', text))

subquery = q.R01102_SQL[q.R01102_SQL.index('SUM (D.BASEQUANTITY * V.FSTOCKMAIN)'):q.R01102_SQL.index('AS CF_QUANTITY')]
tables = set()
for chunk in re.findall(r'\\bFROM\\s+((?:\\w+(?:\\s+(?!WHERE\\b)\\w+)?\\s*,\\s*)*\\w+)', q.R01102_SQL, re.I):
    tables.update(part.split()[0].upper() for part in chunk.split(','))
used = {t: sorted({c.upper() for c in re.findall(rf'\\b{a}\\.(\\w+)', q.R01102_SQL + moves)})
        for a, t in (('H', 'TRANS'), ('D', 'TRANDETAILITEM'), ('V', 'VOUCHER'))}
print(json.dumps({'columns': top_level_aliases(q.R01102_SQL), 'subquery': conditions(subquery),
    'moves': conditions(moves), 'moves_sql': moves, 'tables': sorted(tables), 'full': list(q.R01102_TABLES),
    'granted': q.R01102_COLUMNS, 'all_granted': q.column_grants(), 'used': used, 'comment': '//' in q.R01102_SQL or '<filter' in q.R01102_SQL,
    'index': [m.COL_BRANCH, m.COL_SKU, m.COL_NAME, m.COL_QTY, m.COL_CAT]}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  expect(out.comment).toBe(false);
  expect(out.columns).toEqual(COLS);
  expect(out.index.map((i) => out.columns[i])).toEqual(['CF_WNAME', 'CF_ITEMID', 'CF_ITEMNAME', 'CF_QUANTITY', 'CF_ITEMGROUPL1_GROUPNAME']);
  expect(out.subquery).toHaveLength(11);
  expect(out.moves).toEqual(out.subquery);
  expect(out.moves_sql).toContain("H.TRANDATE >= CONVERT(datetime, '2026-01-02T03:04:05', 126)");
  // เวลาที่ใบมีผล = เวลาอนุมัติเมื่อหลังวันที่เอกสาร · ดึงใบเก่าที่เพิ่งอนุมัติด้วย
  expect(out.moves_sql).toContain('CASE WHEN H.DATEAPPROVE > H.TRANDATE THEN H.DATEAPPROVE ELSE H.TRANDATE END AS datetime) AS CF_EFFECTIVE');
  expect(out.moves_sql).toContain("OR H.DATEAPPROVE >= CONVERT(datetime, '2026-01-02T03:04:05', 126)");

  // ตารางทุกตัวที่รายงานอ่านต้องได้สิทธิ์ และคอลัมน์ของตารางเอกสารต้องอยู่ในรายการที่ GRANT
  expect(out.tables.filter((t) => !out.full.includes(t) && !(t in out.granted))).toEqual([]);
  for (const [table, columns] of Object.entries(out.used)) {
    expect(columns.filter((c) => !out.granted[table].map((x) => x.toUpperCase()).includes(c)), table).toEqual([]);
  }
  const script = stripSqlComments(fs.readFileSync(path.join(AGENT_DIR, 'create_stock_readonly.sql'), 'utf8'));
  const full = [...script.matchAll(/GRANT SELECT ON OBJECT::dbo\.(\w+)\s+TO \[stock_readonly\]/g)].map((x) => x[1]);
  expect(full.slice().sort()).toEqual([...new Set([...R05_TABLES, ...out.full])].sort());
  const columns = Object.fromEntries([...script.matchAll(/GRANT SELECT ON OBJECT::dbo\.(\w+)\s*\(([^)]+)\)\s+TO \[stock_readonly\]/g)]
    .map((x) => [x[1], x[2].split(',').map((c) => c.trim())]));
  expect(columns).toEqual(out.all_granted);                      // สคริปต์รวมสิทธิ์ของทุกรายงาน (R01 + R16)
  const listed = script.slice(script.indexOf('WHERE o.name IN'), script.indexOf('ORDER BY o.name'));
  expect([...listed.matchAll(/'(\w+)'/g)].map((x) => x[1]).sort()).toEqual([...full, ...Object.keys(columns)].sort());
});

test('compare: ตรงกันทุกสาขา → ✅ · เรียงตามรายงาน · ด่านของ auto-r01 ผ่าน · ไม่เขียน', async () => {
  const s = setup({ cloud: docs(TODAY) });
  const r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  expect(firestore.writes).toEqual([]);
  const text = onlyMessage();
  expect(text.startsWith('✅')).toBe(true);
  expect(text).toContain('MSSQL 6 แถว เทียบกับ R01 ของบอทเดิม (07:31)');
  for (const line of ['KKL 2 · ยอดตรง', 'SRC 1 · ยอดตรง', 'SSS 1 · ยอดตรง', 'WH 2 · ยอดตรง']) expect(text).toContain(line);
  expect(text).toContain('ด่านของ auto-r01 (ซ้อม ไม่เขียน): ผ่าน');
  const csv = fs.readFileSync(s.p('out', 'Allstock.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
  expect(csv[0]).toBe(COLS.join(','));
  expect(csv.slice(1).map((l) => l.split(',')[4])).toEqual(['W-1', 'W-2', 'C-1', 'K-1', 'K-2', 'S-1']);
  expect(reportText(s).match(/ลำดับแถวตรงกัน/g)).toHaveLength(4);
  // รายการเคลื่อนไหวดึงย้อนหลัง 24 ชั่วโมงจากเวลาที่บอทเดิมอัป
  expect(calls(s).some(([kind, sql]) => kind === 'execute' && sql.includes(`'${YESTERDAY}T07:31:00', 126`))).toBe(true);
  expect(r.out).not.toContain(PASSWORD);
});

test('compare: ยอดต่าง → แยกเคลื่อนไหวหลังบอทเดิม / ลงวันที่ล่วงหน้า / อธิบายไม่ได้ / ธง nc', async () => {
  const cloud = docs(TODAY, '07:31', { items: {
    WH: [item('W-1', 12, 1), item('W-2', 0)],                  // W-1 ขายออก 2 หลังบอทเดิม · W-2 ธง nc หาย
    SRC: [item('C-1', 4.5)],                                    // ต่าง +1 ที่อธิบายไม่ได้
    KKL: [item('K-1', -1), item('K-2', -2)],                    // ต่าง +5 = ใบรับลงวันพรุ่งนี้
    SSS: [item('S-1', 3), item('S-9', 1)],                      // S-9 หายจากรายงาน
  } });
  const moves = [
    ['Warehouse', 'W-1', dt(TODAY, '07:35'), 'ORCM1', { $dec: '-2' }],
    ['Warehouse', 'W-1', dt(TODAY, '07:25'), 'IRVC0', { $dec: '3' }],   // ส่งมาไม่เรียง (query ไม่มี ORDER BY)
    ['Front Store', 'C-1', dt(TODAY, '07:00'), 'IRVC1', { $dec: '1' }],   // ก่อนบอทเดิม: บอทเดิมนับไปแล้ว
    ['Front Store', 'C-1', dt(TODAY, '08:05'), 'IRVC2', { $dec: '1' }],   // หลังดึงรายงาน: ไม่อยู่ในยอด SQL
    ['Main KKL', 'K-1', dt(TOMORROW, '09:00'), 'IRVC3', { $dec: '5' }],
    ['Main SSS', 'S-9', dt(TODAY, '07:35'), 'ORCM2', { $dec: '-1' }],
  ];
  const s = setup({ cloud, db: { moves } });
  const r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('WH 2 · ยอดต่าง 1 (เคลื่อนไหวหลังบอทเดิม 1) · ธง nc ต่าง 1');
  expect(text).toContain('SRC 1 · ยอดต่าง 1 (อธิบายไม่ได้ 1) · ดู C-1');
  expect(text).toContain('KKL 2 · ยอดต่าง 1 (เอกสารลงวันที่ล่วงหน้า 1) · ดู K-1');
  expect(text).toContain('SSS 1 · ยอดต่าง 1 (อธิบายไม่ได้ 1) · ดู S-9');
  const report = reportText(s);
  expect(report).toContain('เคลื่อนไหวหลังบอทเดิม · W-1 สินค้า W-1 · Firestore 12 → SQL 10 (ต่าง -2)');
  expect(report).toContain('07:35 -2 ORCM1');
  expect(report).toContain('อธิบายไม่ได้ · S-9 สินค้า S-9 · Firestore 1 → SQL - (ต่าง -1)');
  expect(report).toContain('ธง nc ต่าง · W-2 · Firestore None → SQL 2');
  expect(firestore.writes).toEqual([]);
});

test('compare: ต่างแค่เคลื่อนไหวหลังบอทเดิม → ✅', async () => {
  const cloud = docs(TODAY, '07:31', { items: { SRC: [item('C-1', 6.5)] } });
  const s = setup({ cloud, db: { moves: [['front store', 'C-1', dt(TODAY, '07:32'), 'ORCM9', { $dec: '-1' }]] } });
  const r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('✅')).toBe(true);
  expect(text).toContain('SRC 1 · ยอดต่าง 1 (เคลื่อนไหวหลังบอทเดิม 1)');
});

test('compare: ใบลงวันที่ย้อนหลังอนุมัติหลังบอทเดิม → เคลื่อนไหวหลังบอทเดิม · อนุมัติก่อน → อธิบายไม่ได้', async () => {
  // SRC 27/12/2026: ใบปรับปรุงลงวันที่ 26/12 อนุมัติ 08:53 หลังบอทเดิม (07:31) เทียบตอน 21:43
  const cloud = docs(TODAY, '07:31', { items: {
    SRC: [item('C-1', 9.5)],                  // SQL 5.5 = ใบปรับลด 4 อนุมัติเช้านี้
    KKL: [item('K-1', 2), item('K-2', -2)],   // SQL 4 = ใบ +2 อนุมัติเมื่อวาน บอทเดิมควรนับไปแล้ว
    SSS: [item('S-1', 1)],                    // SQL 3 = ขาย -1 เช้านี้ กับใบเก่า +3 ที่อนุมัติ 08:00
  } });
  const moves = [
    ['Front Store', 'C-1', dt(YESTERDAY, '14:45'), 'ORDS54', { $dec: '-4' }, dt(TODAY, '08:53')],
    ['Main KKL', 'K-1', dt(YESTERDAY, '14:45'), 'IRPS54', { $dec: '2' }, dt(YESTERDAY, '16:54')],
    ['Main SSS', 'S-1', dt(TODAY, '07:45'), 'ORCM7', { $dec: '-1' }],
    ['Main SSS', 'S-1', dt(YESTERDAY, '10:00'), 'IRPS55', { $dec: '3' }, dt(TODAY, '08:00')],
  ];
  const s = setup({ cloud, db: { moves }, now: at(TODAY, '21:43') });
  const r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text).toContain('SRC 1 · ยอดต่าง 1 (เคลื่อนไหวหลังบอทเดิม 1)');
  expect(text).toContain('SSS 1 · ยอดต่าง 1 (เคลื่อนไหวหลังบอทเดิม 1)');
  expect(text).toContain('KKL 2 · ยอดต่าง 1 (อธิบายไม่ได้ 1) · ดู K-1');
  const report = reportText(s);
  expect(report).toContain(`08:53 -4 ORDS54 (ลงวันที่ ${YESTERDAY.slice(8)}/${YESTERDAY.slice(5, 7)})`);
  expect(report).toMatch(/07:45 -1 ORCM7\r?\n/);   // ใบที่ไม่ได้อนุมัติทีหลังไม่ต้องบอกวันที่ซ้ำ
});

test('compare: ต่างแค่ธง nc หรือแค่เอกสารล่วงหน้า → ยังต้องเตือน ⚠️', async () => {
  let s = setup({ cloud: docs(TODAY, '07:31', { items: { WH: [item('W-1', 10, 1), item('W-2', 0, 1)] } }) });
  let r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  let text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('WH 2 · ยอดตรง · ธง nc ต่าง 1');

  telegram.messages.length = 0;
  s = setup({ cloud: docs(TODAY, '07:31', { items: { KKL: [item('K-1', -1), item('K-2', -2)] } }),
    db: { moves: [['Main KKL', 'K-1', dt(TOMORROW, '09:00'), 'IRVC3', { $dec: '5' }]] } });
  r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('KKL 2 · ยอดต่าง 1 (เอกสารลงวันที่ล่วงหน้า 1) · ดู K-1');
});

test('compare: ยังไม่มี R01 ของวันนี้ → exit 4 · ขาดบางสาขา → เทียบที่มีและเตือน', async () => {
  let s = setup({ cloud: docs(YESTERDAY) });
  let r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(4);
  let text = onlyMessage();
  expect(text).toContain('เทียบ R01 ไม่ได้');
  expect(text).toContain('ยังไม่มี R01 ของวันนี้');
  expect(text).not.toContain('สำรอง:');
  expect(calls(s).filter(([kind]) => kind === 'connect')).toEqual([]);

  telegram.messages.length = 0;
  s = setup({ cloud: docs(TODAY, '07:31', { versions: { KKL: iso(YESTERDAY, '07:31') } }) });
  r = await run(s, 'r01', '--compare');
  expect(r.code, r.out).toBe(0);
  text = onlyMessage();
  expect(text.startsWith('⚠️')).toBe(true);
  expect(text).toContain('ข้าม (ยังไม่มี R01 ของวันนี้): KKL');
  expect(text).not.toContain('KKL 2');
});

test('ใช้จริง ก่อน 08:00 มีแต่ R01 เมื่อวาน → เขียนครบ 4 สาขา เหมือนที่บอทเดิมเขียน', async () => {
  const s = setup({ now: at(TODAY, '07:59') });
  const r = await run(s, 'r01');
  expect(r.code, r.out).toBe(0);
  expect(firestore.writes.map((w) => w.id)).toEqual(['KKL_r01', 'SRC_r01', 'SSS_r01', 'WH_r01']);
  for (const b of BRANCHES) expect(written(b)).toEqual(ITEMS[b]);
  expect(new Set(firestore.writes.map((w) => w.fields.r01Version.stringValue)).size).toBe(1);
  expect(firestore.writes[0].mask).toContain('r01BaselineAt');
  const text = onlyMessage();
  expect(text).toContain('✅ Stock agent · R01 จาก MSSQL 6 แถว');
  expect(text).toContain('✅ WH_r01: 2 รายการ');
  expect(firestore.gets.filter((id) => id === 'WH_r01')).toHaveLength(2);   // ตรวจก่อนดึงและก่อนเขียน
});

test('มี R01 ของวันนี้ครบแล้ว → ⏭️ exit 0 · ไม่ต่อฐานข้อมูล ไม่เขียน', async () => {
  // WH อัป 06:30 เวลาไทย (ยังเป็นเมื่อวานตาม UTC) ต้องนับว่าเป็นของวันนี้
  const s = setup({ cloud: docs(TODAY, '07:31', { versions: { WH: iso(TODAY, '06:30') } }) });
  const r = await run(s, 'r01');
  expect(r.code, r.out).toBe(0);
  expect(firestore.writes).toEqual([]);
  expect(calls(s)).toEqual([]);
  const text = onlyMessage();
  expect(text.startsWith('⏭️')).toBe(true);
  expect(text).toContain('R01 ของวันนี้มีครบแล้ว (KKL 07:31, SRC 07:31, SSS 07:31, WH 06:30) ไม่เขียนทับ');
});

test('มีบางสาขา → exit 4 ไม่เขียนเลย · มีคนอัประหว่างดึง → ตรวจรอบสองกันไว้', async () => {
  let s = setup({ cloud: docs(TODAY, '07:31', { versions: { KKL: iso(YESTERDAY, '07:31'), SSS: '', SRC: iso(YESTERDAY, '07:31') } }) });
  let r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('บางสาขามี R01 ของวันนี้แล้ว (WH 07:31) ยังขาด KKL, SRC, SSS');
  expect(text).not.toContain('run_auto_r01');   // บอทเดิมจะเขียนทับ WH จึงไม่แนะนำในกรณีนี้

  telegram.messages.length = 0;
  Object.assign(firestore, { gets: [] });
  s = setup();
  firestore.onGet = () => {   // IT อัป SRC ผ่านเว็บหลังรอบตรวจแรก
    if (firestore.gets.length === 5) firestore.docs.SRC_r01.r01Version = iso(TODAY, '07:41');
  };
  r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  expect(calls(s).some(([kind]) => kind === 'execute')).toBe(true);
  expect(onlyMessage()).toContain('บางสาขามี R01 ของวันนี้แล้ว (SRC 07:41)');
});

test('เลย 08:00 ไม่เขียนเอง ให้ IT ตัดสินใจ · --late เขียน', async () => {
  let s = setup({ now: at(TODAY, '08:00') });
  let r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  expect(calls(s)).toEqual([]);
  expect(onlyMessage()).toContain('เลย 08:00 แล้วและยังไม่มี R01 ของวันนี้ agent ไม่เขียนเอง');

  telegram.messages.length = 0;
  s = setup({ now: at(TODAY, '09:15') });
  r = await run(s, 'r01', '--late');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('บวกกลับซ้ำ');
  expect(firestore.writes).toHaveLength(4);
  expect(onlyMessage()).toContain('✅');
});

test('r01Version อ่านไม่ออก → ไม่เขียน · ยังไม่มี doc เลย → เขียน (ก่อน 08:00)', async () => {
  let s = setup({ cloud: docs(YESTERDAY, '07:31', { versions: { SSS: '27/12/2026 07:31' } }) });
  let r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  expect(onlyMessage()).toContain('อ่านเวลา r01Version ของ SSS ไม่ออก');

  telegram.messages.length = 0;
  s = setup({ cloud: {} });
  r = await run(s, 'r01');
  expect(r.code, r.out).toBe(0);
  expect(firestore.writes).toHaveLength(4);
});

test('ฐานข้อมูลล้ม หรือคอลัมน์ไม่ตรง → ไม่เขียน บอกทางสำรอง · ไม่เหลือไฟล์รอบก่อน', async () => {
  let s = setup({ db: { connect_error: "[28000] Login failed for user 'stock_readonly'. (18456)" } });
  fs.mkdirSync(s.p('out'));
  fs.writeFileSync(s.p('out', 'Allstock.csv'), 'ของเมื่อวาน');
  let r = await run(s, 'r01');
  expect(r.code, r.out).toBe(3);
  expect(fs.existsSync(s.p('out', 'Allstock.csv'))).toBe(false);
  expect(firestore.writes).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('R01 ล้ม (exit 3)');
  expect(text).toContain('สำรอง: รันบอทเดิม auto-r01');
  expect(text).toContain('ห้ามอัปไฟล์รวมหลายคลังผ่านเว็บ');
  expect(r.out + text).not.toContain(PASSWORD);

  telegram.messages.length = 0;
  const swapped = COLS.slice();
  [swapped[4], swapped[5]] = [swapped[5], swapped[4]];
  s = setup({ db: { columns: swapped } });
  r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  text = onlyMessage();
  expect(text).toContain('คอลัมน์ของ R01 ไม่ตรง');
  expect(text).toContain('คอลัมน์ที่ 5 ต้องเป็น CF_ITEMID');
});

test('ด่านของ auto-r01 → exit 4 · เขียนไม่ครบ → exit 1 บอกสาขาที่ล้ม', async () => {
  let s = setup({ env: { FAKE_R01_MIN_ROWS: '2' } });
  let r = await run(s, 'r01');
  expect(r.code, r.out).toBe(4);
  expect(firestore.writes).toEqual([]);
  expect(onlyMessage()).toContain('แถวน้อยกว่า 2: SRC=1, SSS=1');

  telegram.messages.length = 0;
  s = setup();
  firestore.failPatch = ['KKL_r01'];
  r = await run(s, 'r01');
  expect(r.code, r.out).toBe(1);
  const text = onlyMessage();
  expect(text).toContain('R01 ล้ม (exit 1)');
  expect(text).toContain('❌ KKL_r01');
  expect(text).toContain('สำรอง:');
});

test('--dry-run: ให้บอทตรวจด่านอย่างเดียว ไม่อ่าน/เขียน Firestore ไม่แจ้ง Telegram', async () => {
  const s = setup({ cloud: docs(TODAY) });
  const r = await run(s, 'r01', '--dry-run');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('[DRY] WH_r01: 2 รายการ');
  expect(firestore.gets).toEqual([]);
  expect(firestore.writes).toEqual([]);
  expect(telegram.messages).toEqual([]);
});

test('check: คอลัมน์ที่ยังไม่ GRANT หรือเขียนตารางเอกสารได้ → ไม่ผ่าน · auto-r01 รุ่นเก่า → ไม่ผ่าน', async () => {
  let s = setup();
  let r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  for (const t of ['ITEMPRICELEVELONBRANCH', 'WAREHOUSE', 'BRANCH', 'TRANS', 'TRANDETAILITEM', 'VOUCHER']) {
    expect(r.out).toContain(`อ่าน ${t} ได้ และเขียนไม่ได้`);
  }
  expect(calls(s).filter(([k]) => k === 'execute').every(([, sql]) => sql.startsWith('SELECT'))).toBe(true);
  expect(calls(s).some(([, sql]) => sql === 'SELECT TOP (1) SYSVOUCHERID, FSTOCKMAIN, VOUCHERINOUT FROM VOUCHER')).toBe(true);

  s = setup({ db: { denied_columns: { TRANS: 'TRANNO' } } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(3);
  expect(r.out).toContain('อ่านตาราง TRANS ไม่ได้');
  expect(r.out).toContain("column 'TRANNO'");

  s = setup({ db: { writable_tables: ['VOUCHER'] } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(2);
  expect(r.out).toContain('บัญชีนี้เขียนตาราง VOUCHER ได้');

  const old = setup().p('old_auto_r01.py');
  fs.writeFileSync(old, fs.readFileSync(path.join(REPO, 'tests', 'lib', 'auto_r01_fake_cloud.py'), 'utf8')
    .replace('AUTO_BRANCHES, BRANCH_MAP, FLAGS_BOOL = m.AUTO_BRANCHES, m.BRANCH_MAP, m.FLAGS_BOOL',
      "AUTO_BRANCHES, BRANCH_MAP, FLAGS_BOOL = m.AUTO_BRANCHES, m.BRANCH_MAP, ('--dry-run', '--force')"));
  s = setup({ env: { AUTO_R01_SCRIPT: old } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(2);
  expect(r.out).toContain('เก่าเกินไป');
  r = await run(s, 'r01');
  expect(r.code, r.out).toBe(2);
  expect(firestore.writes).toEqual([]);
});

test('แยกสาเหตุความต่าง: ขอบเวลา ลำดับรายการ และเอกสารล่วงหน้า', () => {
  const code = `
import sys, json
from datetime import datetime as d
sys.path.insert(0, ${JSON.stringify(AGENT_DIR)})
import r01_compare as c
t0 = d(2026, 1, 5, 7, 31); until = d(2026, 1, 5, 7, 41)
m = lambda h, mi, q, day=5: (d(2026, 1, day, h, mi), q, '', d(2026, 1, day, h, mi))
cases = {
  'suffix': c.explain(3.0, [m(7, 25, 9), m(7, 32, 1), m(7, 35, 2)], t0, until),
  'not_suffix': c.explain(1.0, [m(7, 32, 1), m(7, 35, 2)], t0, until),
  'margin_in': c.explain(4.0, [m(7, 21, 4)], t0, until),
  'margin_out': c.explain(4.0, [m(7, 20, 4)], t0, until),
  'after_report': c.explain(4.0, [m(7, 42, 4)], t0, until),
  'future': c.explain(7.0, [m(7, 35, 2), m(0, 0, 5, day=6)], t0, until),
  'future_only': c.explain(5.0, [m(0, 0, 5, day=6)], t0, until),
  'nothing': c.explain(1.0, [], t0, until),
  'fraction': c.explain(0.3, [m(7, 35, 0.1), m(7, 36, 0.2)], t0, until),
}
old = [{'colE': 'A', 'productName': 'a', 'systemQty': 1}]
new = [{'colE': 'A', 'productName': 'b', 'systemQty': 1}, {'colE': 'N', 'productName': 'n', 'systemQty': 0}]
res = c.compare_branch(old, new, {}, t0, until)
cases['new_row_no_moves'] = res['diffs'][0]['kind']
cases['names'] = res['names']
res = c.compare_branch(old, new, {'N': [m(7, 35, 2), m(7, 36, -2)]}, t0, until)
cases['new_row_moved'] = res['diffs'][0]['kind']
res = c.compare_branch(old, [], {'A': [m(7, 35, -1)]}, t0, until)
cases['gone'] = res['diffs'][0]['kind']
print(json.dumps(cases))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  expect(out).toEqual({
    suffix: 'moved', not_suffix: 'unknown', margin_in: 'moved', margin_out: 'unknown', after_report: 'unknown',
    future: 'future', future_only: 'future', nothing: 'unknown', fraction: 'moved',
    new_row_no_moves: 'unknown', names: ['A'], new_row_moved: 'moved', gone: 'unknown',
  });
});
