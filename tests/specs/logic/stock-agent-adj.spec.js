// Stock agent เฟส 4 (agent/ · LOT และราคาของใบ 📦 จาก MSSQL): SQL จริงรันบน SQLite + บอท auto-adj ตัวจริง + Supabase จำลอง
// หลักสำคัญ: ข้อมูลที่ขึ้น Supabase จาก agent ต้องเท่ากับที่ขึ้นจากไฟล์ของ BOT14102/BOT05105 · ⛔ ไม่แตะเครือข่ายภายนอก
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
const IMPORTER = path.join(REPO, 'auto-adj', 'auto_adj_import.py');
const WRAPPER = path.join(REPO, 'tests', 'lib', 'auto_adj_fake_cloud.py');
const FAKE_DB = path.join(REPO, 'tests', 'lib', 'fake_pyodbc');
const TOKEN = '123456789:AAFakeTokenForTestsOnly_000000000000';
const PASSWORD = 'Sup3r;Secret}pw';
const KEY = `fake-service-role-key-${'x'.repeat(40)}`;
const [LOT_FILE, PRICE_FILE] = ['ADJ_R14.102.CSV', 'ADJ_R05105.CSV'];

const bkkDay = (offset) => new Date(Date.now() + 7 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
const [TODAY, YESTERDAY] = [bkkDay(0), bkkDay(-1)];
const at = (day, hhmm) => `${day}T${hhmm}:00+07:00`;

// ── ข้อมูลสมมติ (สาขา 0 = ชากค้อ คลัง 0 คลังกลาง / คลัง 1 หน้าร้าน · 4 = เก้ากิโล · 5 = ศรีราชา) ──────
const doc = (when, io, b, wh, lines, o = {}) => ({ at: when, io, b, wh, lines, ...o });
const receive = (when, b, wh, lines, o) => doc(when, 1, b, wh, lines, o);
const sell = (when, b, wh, lines, o) => doc(when, -1, b, wh, lines, o);
const ITEMS = [
  { sku: 'S-03', group: 1, units: [['ขวด', 1, { 4: '45', 0: '50' }]] },
  { sku: 'S-01', group: 2, units: [['กล่อง', 100, { 4: '1,000' }], ['เม็ด', 1, { 1: '13'.padEnd(400), 4: '12.50'.padEnd(400) }]] },
  { sku: 'S-02', group: 1, units: [['แผง', 1, { 4: '' }]] },
  { sku: 'S-04', group: 3, units: [['ชิ้น', 1, { 0: '9' }]] },                      // ไม่มีราคา Level 4
];
const DOCS = [
  receive('2026-10-01 09:00:00', 0, 1, [['S-01', 'L1', '2027-12-31', 10], ['S-01', 'L2', '2026-06-30', 5]]),
  receive('2026-10-02 09:00:00', 0, 0, [['S-01', 'L3', '2028-01-31', 100]]),
  sell('2026-11-01 10:00:00', 0, 1, [['S-01', 'L2', '2026-06-30', 5], ['S-01', 'L1', '2027-12-31', 2]]),  // L2 หมด
  receive('2026-10-03 09:00:00', 4, 0, [['S-02', 'A-9', '2027-03-01', 3]]),
  receive('2026-10-04 09:00:00', 5, 0, [['S-03', 'L7', '2027-01-05', 7]]),
  receive('2026-10-05 09:00:00', 5, 0, [['S-03', 'L7', '2026-11-30', 1]]),            // LOT เดียวกันคีย์วันหมดอายุสองแบบ
  receive('2022-12-31 09:00:00', 0, 1, [['S-04', 'OLD', '2030-01-01', 4]]),           // รับก่อนปี 2023
  receive('2026-10-06 09:00:00', 1, 0, [['S-04', 'B1', '2030-01-01', 4]]),            // สาขาที่บอทไม่ได้เลือก
];
const world = ({ docs = [], items = ITEMS } = {}) => ({ items, docs: [...DOCS, ...docs] });
// สิ่งที่ใบ 📦 ต้องได้ (เรียง สาขา → คลัง → วันหมดอายุ)
const LOTS = [['S-01', 'L3', '31/1/2028'], ['S-01', 'L1', '31/12/2027'], ['S-02', 'A-9', '1/3/2027'], ['S-03', 'L7', '30/11/2026']];
const PRICES = [['S-01', 'เม็ด', 12.5], ['S-02', 'แผง', null], ['S-03', 'ขวด', 45]];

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

// bot = ข้อมูลตอนที่บอท export (null = ไม่มีไฟล์) · now = ข้อมูลตอนที่ agent ดึง
function setup({ bot = null, now = world(), db = {}, exp = 'mon', botMtime = at(TODAY, '08:00'), clock = at(TODAY, '08:20'),
  key = 'script', cloud = {}, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stock-agent-adj-'));
  const p = (...parts) => path.join(dir, ...parts);
  for (const d of ['promaxx', 'auto-adj']) fs.mkdirSync(p(d));
  const buildDb = (file, data, folder) => {
    fs.writeFileSync(p('job.json'), JSON.stringify({ db: p(file), world: data, bot: folder, exp }));
    execFileSync(findPython(), ['-B', '-X', 'utf8', path.join(FAKE_DB, 'promaxx_sqlite.py'), p('job.json')]);
  };
  if (bot) {
    buildDb('bot.sqlite', bot, p('promaxx'));
    const when = Date.parse(botMtime) / 1000;
    for (const f of [LOT_FILE, PRICE_FILE]) fs.utimesSync(p('promaxx', f), when, when);
  }
  if (now) buildDb('now.sqlite', now, null);
  fs.writeFileSync(p('db.json'), JSON.stringify({ sqlite: p('now.sqlite'), calls_file: p('calls.jsonl'), ...db }));
  fs.writeFileSync(p('supabase.json'), JSON.stringify(cloud));
  fs.writeFileSync(p('.env'), ['MSSQL_SERVER=BIGYAMAINPC\\SQLSERVER', 'MSSQL_USER=stock_readonly',
    `MSSQL_PASSWORD='${PASSWORD}'`, `TELEGRAM_BOT_TOKEN=${TOKEN}`, 'TELEGRAM_CHAT_ID=-100200300'].join('\n'));
  if (key) fs.writeFileSync(p({ script: 'auto-adj', csv: 'promaxx' }[key], '.env'), `SUPABASE_SERVICE_KEY=${KEY}\n`);
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([k]) => !/^(MSSQL_|TELEGRAM_|STOCK_AGENT|AUTO_|PROMAXX_|REAL_|FAKE_|SUPABASE_)|_proxy$/i.test(k)));
  return {
    p,
    env: {
      ...inherited,
      PYTHONPATH: FAKE_DB,
      FAKE_PYODBC: p('db.json'),
      FAKE_SUPABASE: p('supabase.json'),
      FAKE_ADJ_KEY: KEY,
      FAKE_ADJ_HOME: p('auto-adj'),
      REAL_AUTO_ADJ: IMPORTER,
      AUTO_ADJ_SCRIPT: WRAPPER,
      STOCK_AGENT_ENV: p('.env'),
      STOCK_AGENT_OUT: p('out'),
      PROMAXX_CSV_FOLDER: p('promaxx'),
      STOCK_AGENT_TELEGRAM_BASE: telegram.base,
      STOCK_AGENT_NOW: clock,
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
    child.on('close', (code) => {
      for (const secret of [KEY, PASSWORD, TOKEN]) expect(out).not.toContain(secret);
      for (const message of telegram.messages) for (const secret of [KEY, PASSWORD, TOKEN]) expect(message.text).not.toContain(secret);
      resolve({ code, out });
    });
  });
}
const run = (s, ...args) => python(s, AGENT, args);
const calls = (s) => (fs.existsSync(s.p('calls.jsonl'))
  ? fs.readFileSync(s.p('calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const executed = (s) => calls(s).filter(([k]) => k === 'execute').map(([, sql]) => sql);
const supabase = (s) => JSON.parse(fs.readFileSync(s.p('supabase.json'), 'utf8'));
const table = (state, name, kind) => state.tables[name].filter((r) => r.gen === state.meta[kind].active_gen);
const csv = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\r\n').filter(Boolean)
  .map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((x) => x[1].replace(/^"|"$/g, '')));
const reportOf = (s) => {
  const dir = s.p('out', 'adj-compare');
  return fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('compare-adj-'))), 'utf8');
};
// แก้ไฟล์ของบอทหลัง export (จำลองความต่างที่เวลาอธิบายไม่ได้) โดยเวลาแก้ไขของไฟล์คงเดิม
function editBotFile(s, name, change) {
  const file = s.p('promaxx', name);
  const { mtime } = fs.statSync(file);
  const rows = csv(file);
  const next = change(rows.slice(1), (column) => rows[0].indexOf(column));
  fs.writeFileSync(file, '\uFEFF' + [rows[0], ...next].map((r) => r.map((c) => (/[",]/.test(c) ? `"${c}"` : c)).join(',')).join('\r\n') + '\r\n');
  fs.utimesSync(file, mtime, mtime);
}

test('SQL adj: SELECT อย่างเดียว · หัวไฟล์ตรงรายงานต้นฉบับ · ขอสิทธิ์พอดีกับที่ใช้ · ไม่ดึงราคาทุนหรือชื่อคน', () => {
  const code = `
import sys, json, re, datetime
sys.path[:0] = [${JSON.stringify(AGENT_DIR)}, ${JSON.stringify(FAKE_DB)}]
import mssql_readonly as db, promaxx_sqlite, sql_queries as q, stock_agent
queries = [q.r14102_sql(), q.R05105_ROWS_SQL, q.r14102_moved_sql(datetime.datetime(2026, 12, 31, 7, 49, 9))]
for sql in queries:
    db.assert_select_only(sql)
alias, used = {'H': 'TRANS', 'D': 'TRANDETAILITEM', 'V': 'VOUCHER'}, {}
names = '|'.join([*q.ADJ_TABLES, *q.ADJ_COLUMNS, *alias])
for sql in queries:
    for t, c in re.findall(r'\\b(' + names + r')\\.(\\w+)', sql):
        used.setdefault(alias.get(t, t), set()).add(c.upper())
conn = promaxx_sqlite.build(':memory:', promaxx_sqlite.random_world(1))
print(json.dumps({'queries': queries, 'used': {t: sorted(v) for t, v in used.items()},
    'columns': {t: sorted(c.upper() for c in v) for t, v in q.ADJ_COLUMNS.items()}, 'tables': sorted(q.ADJ_TABLES),
    'headers': [q.R14102_HEADERS, q.R05105_HEADERS],
    'required': [stock_agent.R14102_COLUMNS, stock_agent.R05105_COLUMNS],
    'returned': [promaxx_sqlite.run(conn, sql)[0] for sql in queries],
    'report': [promaxx_sqlite.report(conn, name)[0] for name in ('R14.102', 'R05.105')]}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  expect(out.headers).toEqual(out.report);
  expect(out.returned.slice(0, 2)).toEqual(out.required);
  expect(out.headers[0].slice(0, 2).concat(out.headers[0][9], out.headers[0][11])).toEqual(['TRANDATE', 'EXPIREDATE', 'CF_ITEMID', 'CF_LOTNO']);
  // คอลัมน์ที่ใช้จากตารางเอกสาร = ที่ขอสิทธิ์พอดี (ขาด = ดึงไม่ได้บนเครื่องจริง · เกิน = เห็นข้อมูลที่ไม่จำเป็น)
  for (const [t, columns] of Object.entries(out.columns)) expect(out.used[t], t).toEqual(columns);
  expect(Object.keys(out.used).filter((t) => !out.columns[t]).sort()).toEqual(out.tables);
  expect(out.used.TRANDETAILITEM).not.toContain('PRICE');
  const script = stripSqlComments(fs.readFileSync(path.join(AGENT_DIR, 'create_stock_readonly.sql'), 'utf8'));
  for (const t of out.tables) expect(script).toMatch(new RegExp(`GRANT SELECT ON OBJECT::dbo\\.${t}\\s+TO \\[stock_readonly\\]`));
  expect(out.queries[2]).toContain("H.DATEAPPROVE >= CONVERT(datetime, '2026-12-31T07:49:09', 126)");
});

test('★ ข้อมูลสุ่ม 60 ชุด: แถวจาก SQL ของ agent และสิ่งที่ auto-adj อ่านได้ เท่ากับรายงานต้นฉบับที่บอท export', () => {
  const code = `
import sys, json, importlib.util, pathlib, tempfile
sys.path[:0] = [${JSON.stringify(AGENT_DIR)}, ${JSON.stringify(FAKE_DB)}]
import adj_compare, promaxx_sqlite as w, sql_queries as q, stock_agent as a
spec = importlib.util.spec_from_file_location('adj', ${JSON.stringify(IMPORTER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
folder = pathlib.Path(tempfile.mkdtemp())
total, wrong = {'rows': 0, 'hidden': 0, 'prices': 0, 'reexpired': 0}, []

def per_sku(rows):   # ลำดับ LOT ภายในสินค้าเดียวกันมีผล (ช่องเลือก LOT ในใบ) ลำดับระหว่างสินค้าไม่มีผล
    out = {}
    for r in rows:
        out.setdefault(r['sku'], []).append((r['lot'], adj_compare.exp_key(r['exp'])))
    return out

for seed in range(60):
    conn = w.build(':memory:', w.random_world(seed))
    w.bot_export(conn, folder, 'mon' if seed % 2 else 'dmy')
    for name, sql, headers, required, order in (
            ('R14.102', q.r14102_sql(), q.R14102_HEADERS, a.R14102_COLUMNS, q.R14102_SORT),
            ('R05.105', q.R05105_ROWS_SQL, q.R05105_HEADERS, a.R05105_COLUMNS, q.R05105_SORT)):
        columns, rows = w.run(conn, sql)
        report_columns, report_rows, hidden = w.report(conn, name)
        at = [report_columns.index(c) for c in columns]
        key = lambda row: [str(v)[:10] if c == 'EXPIREDATE' else str(v).rstrip() for c, v in zip(columns, row)]
        if sorted(map(key, rows)) != sorted(key([r[i] for i in at]) for r in report_rows):
            wrong.append([seed, name, 'rows', len(rows), len(report_rows)])
        a.write_csv(folder / 'agent.CSV', headers, a.sorted_report(headers, required, order, columns, rows))
        ours, bots = m.read_rows(folder / 'agent.CSV'), m.read_rows(folder / w.BOT_FILES[name])
        if name == 'R14.102':
            ours, bots = per_sku(m.parse_lot_rows(ours)), per_sku(m.parse_lot_rows(bots))
            total['rows'] += len(rows); total['hidden'] += hidden
            total['reexpired'] += len({(r[4], r[5].strip().upper()) for r in rows}) < len({(r[4], r[5].strip().upper(), r[1]) for r in rows})
        else:
            ours, bots = ({r['sku']: (r['unit'], r['price']) for r in m.parse_price_rows(x)} for x in (ours, bots))
            total['prices'] += len(ours)
        if ours != bots:
            wrong.append([seed, name, 'parsed'])
print(json.dumps({'total': total, 'wrong': wrong}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  expect(out.wrong).toEqual([]);
  // ข้อมูลสุ่มต้องมีของที่รายงานซ่อน และ LOT ที่มีวันหมดอายุหลายแบบ ไม่งั้นเทสนี้ไม่ได้พิสูจน์อะไร
  expect(out.total.rows).toBeGreaterThan(500);
  expect(out.total.hidden).toBeGreaterThan(100);
  expect(out.total.prices).toBeGreaterThan(150);
  expect(out.total.reexpired).toBeGreaterThan(20);
});

test('adj ใช้จริง: ข้อมูลบน Supabase เท่ากับที่ได้จากไฟล์ของบอท · แจ้ง Telegram · รอบสองข้อมูลเดิมไม่เขียนซ้ำ', async () => {
  const s = setup({ bot: world() });
  let r = await run(s, 'adj');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text).toContain('✅ Stock agent · LOT และราคาจาก MSSQL');
  expect(text).toMatch(/LOT: ✅ สลับ active_gen → \d+ แล้ว \(4 แถว · 3 SKU\)/);
  expect(text).toMatch(/ราคา: ✅ สลับ active_gen → \d+ แล้ว \(3 แถว · 3 SKU\)/);
  const state = supabase(s);
  expect(table(state, 'adj_r14_lots', 'r14').map((x) => [x.sku, x.lot, x.exp])).toEqual(LOTS);
  expect(table(state, 'adj_r05_prices', 'r05_105').map((x) => [x.sku, x.unit, x.price])).toEqual(PRICES);

  // ไฟล์ที่เขียน: หัวครบ และเติมเฉพาะคอลัมน์ที่ดึงมา
  const lots = csv(s.p('out', 'adj', LOT_FILE));
  expect(lots[0]).toHaveLength(27);
  expect(lots[1].filter((v) => v !== '')).toEqual(['02/10/2026 09:00:00', '31/1/2028', '0', '0', 'S-01', 'L3', '100.0000']);
  const prices = csv(s.p('out', 'adj', PRICE_FILE));
  expect(prices[0]).toHaveLength(34);
  expect(prices[1].filter((v) => v !== '')).toEqual(['S-01', '1', 'เม็ด', '1', '13']);

  // บอทตัวจริงอ่านไฟล์ที่บอทเดิม export ต้องได้ชุดเดียวกัน (ต่างแค่รูปแบบวันหมดอายุ 31-Dec-27)
  const viaBot = setup({ bot: world(), now: null, botMtime: new Date(Date.now() - 1000).toISOString() });
  r = await python(viaBot, WRAPPER, ['--folder', viaBot.p('promaxx')]);
  expect(r.code, r.out).toBe(0);
  const bot = supabase(viaBot);
  expect(table(bot, 'adj_r14_lots', 'r14').map((x) => [x.sku, x.lot])).toEqual(LOTS.map((x) => x.slice(0, 2)));
  expect(table(bot, 'adj_r14_lots', 'r14')[1].exp).toBe('31-Dec-27');
  const priceOf = (st) => Object.fromEntries(table(st, 'adj_r05_prices', 'r05_105').map((x) => [x.sku, [x.unit, x.price]]));
  expect(priceOf(state)).toEqual(priceOf(bot));

  telegram.messages.length = 0;
  const before = supabase(s);
  r = await run(s, 'adj');
  expect(r.code, r.out).toBe(0);
  expect(onlyMessage()).toContain('LOT: ✅ เนื้อหาเหมือนเดิม (4 แถว) — ไม่เขียนข้อมูล');
  const after = supabase(s);
  expect(after.requests.slice(before.requests.length).map(([method]) => method)).toEqual(['GET', 'PATCH', 'GET', 'PATCH']);
  expect(after.tables).toEqual(before.tables);
});

test('adj ใช้ key จาก .env ในโฟลเดอร์ CSV ของบอทได้ · ไม่มี key → exit 2 ก่อนต่อฐานข้อมูล · --dry-run ไม่เขียนไม่แจ้ง', async () => {
  let s = setup({ key: 'csv' });
  let r = await run(s, 'adj');
  expect(r.code, r.out).toBe(0);
  expect(supabase(s).meta.r14.row_count).toBe(4);
  onlyMessage();

  telegram.messages.length = 0;
  s = setup({ key: null });
  r = await run(s, 'adj');
  expect(r.code, r.out).toBe(2);
  expect(calls(s)).toEqual([]);
  expect(supabase(s)).toEqual({});
  const text = onlyMessage();
  expect(text).toContain('❌ Stock agent · LOT และราคา ล้ม (exit 2)');
  expect(text).toContain('เขียน Supabase ไม่ได้: ไม่พบ SUPABASE_SERVICE_KEY');
  expect(text).toContain('Start-ScheduledTask -TaskName StockAgentADJ');

  telegram.messages.length = 0;
  s = setup({ key: null, env: { SUPABASE_SERVICE_KEY: '<วางคีย์ตรงนี้>' } });
  r = await run(s, 'adj');
  expect(r.code, r.out).toBe(2);
  expect(onlyMessage()).toContain('SUPABASE_SERVICE_KEY ยังเป็นข้อความตัวอย่างในวงเล็บมุม');

  telegram.messages.length = 0;
  s = setup();
  r = await run(s, 'adj', '--dry-run');
  expect(r.code, r.out).toBe(0);
  expect(supabase(s).requests).toEqual([['GET', 'adj_meta'], ['GET', 'adj_meta']]);
  expect(supabase(s).tables).toBeUndefined();
  expect(telegram.messages).toEqual([]);
  s = setup({ key: null });
  r = await run(s, 'adj', '--dry-run');   // ไม่มี key ก็ซ้อมด่านของไฟล์ได้
  expect(r.code, r.out).toBe(0);
});

test('adj ล้ม → ไม่เหลือไฟล์รอบก่อน บอกว่าใบ 📦 ใช้ชุดเดิม: ฐานข้อมูล · คอลัมน์หาย · ไม่มีบอท', async () => {
  const stale = (s) => {
    fs.mkdirSync(s.p('out', 'adj'), { recursive: true });
    for (const n of [LOT_FILE, PRICE_FILE]) fs.writeFileSync(s.p('out', 'adj', n), 'ของเมื่อวาน');
  };
  let s = setup({ db: { connect_error: "[28000] Login failed for user 'stock_readonly'. (18456)" } });
  stale(s);
  let r = await run(s, 'adj');
  expect(r.code, r.out).toBe(3);
  expect(fs.readdirSync(s.p('out', 'adj'))).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('❌ Stock agent · LOT และราคา ล้ม (exit 3)');
  expect(text).toContain('ใบ 📦 ยังใช้ LOT และราคาชุดล่าสุดที่อัปสำเร็จ');

  for (const column of ['CF_LOTNO', 'EXPIREDATE', 'CF_FMLPRICE']) {   // ไฟล์ LOT ดีแต่ราคาเสีย ก็ต้องไม่เขียนทั้งคู่
    telegram.messages.length = 0;
    s = setup({ db: { rename: { [column]: 'CF_NEW' } } });
    stale(s);
    r = await run(s, 'adj');
    expect(r.code, r.out).toBe(4);
    expect(fs.readdirSync(s.p('out', 'adj'))).toEqual([]);
    expect(onlyMessage()).toContain(`query ไม่ได้คืนคอลัมน์ ${column}`);
    expect(supabase(s)).toEqual({});
  }

  telegram.messages.length = 0;
  s = setup({ env: { AUTO_ADJ_SCRIPT: path.join(os.tmpdir(), 'no-such-auto-adj.py') } });
  r = await run(s, 'adj');
  expect(r.code, r.out).toBe(2);
  expect(calls(s)).toEqual([]);
  expect(onlyMessage()).toContain('AUTO_ADJ_SCRIPT');
});

test('adj: Supabase ล้มที่ LOT → ราคายังขึ้นได้ · ❌ บอกว่าไฟล์ไหนล้ม · ชุดเดิมไม่ถูกแตะ', async () => {
  const old = { meta: { r14: { kind: 'r14', active_gen: 5, row_count: 4, content_hash: 'x' } },
    tables: { adj_r14_lots: [{ gen: 5, seq: 0, sku: 'S-01', lot: 'เดิม', exp: '1/1/2027' }] }, fail: ['POST', 'adj_r14_lots'] };
  const s = setup({ cloud: old });
  const r = await run(s, 'adj');
  expect(r.code, r.out).toBe(1);
  const text = onlyMessage();
  expect(text).toContain('❌ Stock agent · LOT และราคา ล้ม (exit 1)');
  expect(text).toMatch(/LOT: ❌ เขียนชุดใหม่ไม่สำเร็จ: HTTP 500/);
  expect(text).toMatch(/ราคา: ✅ สลับ active_gen/);
  expect(text).toContain('ใบ 📦 ยังใช้ LOT และราคาชุดล่าสุด');
  const state = supabase(s);
  expect(table(state, 'adj_r14_lots', 'r14').map((x) => x.lot)).toEqual(['เดิม']);
  expect(table(state, 'adj_r05_prices', 'r05_105')).toHaveLength(3);
});

test('compare: ข้อมูลเดียวกัน → ✅ ตรงกันทั้งคู่ · ซ้อม auto-adj ผ่าน · ไม่เขียน Supabase ไม่แตะไฟล์ใช้จริง', async () => {
  for (const exp of ['mon', 'dmy']) {   // วันหมดอายุในไฟล์บอทเป็น 31-Dec-27 หรือ 31/12/2027 แล้วแต่เครื่องที่ export
    telegram.messages.length = 0;
    const s = setup({ bot: world(), exp });
    const r = await run(s, 'adj', '--compare');
    expect(r.code, r.out).toBe(0);
    const text = onlyMessage();
    expect(text.startsWith('✅ Stock agent · เทียบ LOT และราคา'), text).toBe(true);
    expect(text).toContain('LOT: ตรงกัน 4 LOT');
    expect(text).toContain('ราคา: ตรงกัน 3 สินค้า');
    expect(text).toContain('ด่านของ auto-adj (ซ้อม ไม่เขียน): ผ่าน');
    expect(supabase(s).requests).toEqual([['GET', 'adj_meta'], ['GET', 'adj_meta']]);
    expect(fs.existsSync(s.p('out', 'adj'))).toBe(false);
    expect(fs.readdirSync(s.p('out', 'adj-compare')).filter((f) => f.endsWith('.CSV')).sort()).toEqual([PRICE_FILE, LOT_FILE]);
    expect(executed(s).at(-1)).toContain(`H.TRANDATE >= CONVERT(datetime, '${TODAY}T07:50:00', 126)`);   // เวลาไฟล์บอท − 10 นาที
    expect(reportOf(s)).toContain(`LOT: ตรงกัน 4 LOT (${LOT_FILE} `);
  }
});

test('compare: ต่างเพราะมีเอกสารหลังบอท export (ขายหมด · รับ LOT ใหม่ · ยกเลิกใบรับ) → ✅ พร้อมเหตุผล', async () => {
  const cancelled = receive('2026-12-01 09:00:00', 4, 0, [['S-02', 'C-1', '2027-05-01', 2]]);
  const s = setup({
    bot: world({ docs: [cancelled] }),
    now: world({ docs: [
      { ...cancelled, cancel: 1, approvedAt: `${TODAY} 08:10:00` },
      sell(`${TODAY} 07:55:00`, 4, 0, [['S-02', 'a-9 ', '2027-03-01', 3]]),        // ช่วงที่บอทกำลัง export · คีย์ LOT คนละแบบ
      receive('2026-12-20 09:00:00', 5, 0, [['S-03', 'NEW', '2029-01-01', 6]], { approvedAt: `${TODAY} 08:05:00` }),   // ใบย้อนหลังเพิ่งอนุมัติ
      sell(`${TODAY} 08:01:00`, 5, 0, [['S-03', 'L7', '2026-11-30', 1]]),            // วันหมดอายุแถวแรกหมด เหลือ 05/01/2027
    ] }),
  });
  const r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('✅'), text).toBe(true);
  expect(text).toContain('LOT: MSSQL 4 · บอท 5 LOT · ต่าง: มีเอกสารหลังบอท export 4');
  expect(text).not.toContain('ดู S-');
  const report = reportOf(s);
  expect(report).toContain('[มีเอกสารหลังบอท export] S-02 LOT A-9 · MSSQL ไม่มี · บอท 01-Mar-27');
  expect(report).toContain('[มีเอกสารหลังบอท export] S-02 LOT C-1 · MSSQL ไม่มี · บอท 01-May-27');
  expect(report).toContain('[มีเอกสารหลังบอท export] S-03 LOT L7 · MSSQL 5/1/2027 · บอท 30-Nov-26');
  expect(report).toContain('[มีเอกสารหลังบอท export] S-03 LOT NEW · MSSQL 1/1/2029 · บอท ไม่มี');
});

test('compare: อธิบายไม่ได้ → ⚠️ บอกรหัสสินค้า · LOT หาย/เกิน/วันหมดอายุต่าง · ราคาหรือหน่วยต่าง', async () => {
  const unrelated = [   // เอกสารหลังบอท export ที่ไม่มีผลกับยอดของ 3 สาขา ห้ามเอามาอธิบายความต่าง
    receive(`${TODAY} 08:05:00`, 1, 0, [['S-02', 'A-9', '2027-03-01', 1]]),
    receive(`${TODAY} 08:06:00`, 4, 0, [['S-02', 'A-9', '2027-03-01', 1]], { approved: 0 })];
  const s = setup({ bot: world(), now: world({ docs: unrelated }) });
  editBotFile(s, LOT_FILE, (rows, col) => rows
    .filter((r) => r[col('CF_LOTNO')] !== 'A-9')                                                       // บอทไม่มี LOT นี้
    .map((r) => r.map((v, i) => (i === col('EXPIREDATE') && r[col('CF_LOTNO')] === 'L1' ? '30-Dec-27' : v)))
    .concat([rows[0].map((v, i) => (i === col('CF_LOTNO') ? 'GHOST' : v))]));                           // บอทมี MSSQL ไม่มี
  editBotFile(s, PRICE_FILE, (rows, col) => rows.map((r) => r.map((v, i) => (
    i === col('CF_FMLPRICE') && r[col('CF_ITEMID')] === 'S-03' && v === '45' ? '46' : v))));
  const r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('⚠️'), text).toBe(true);
  expect(text).toContain('LOT: MSSQL 4 · บอท 4 LOT · ต่าง: อธิบายไม่ได้ 3 · ดู S-01, S-02');
  expect(text).toContain('ราคา: MSSQL 3 · บอท 3 สินค้า · ต่าง: หน่วยหรือราคาไม่ตรง 1 · ดู S-03');
  const report = reportOf(s);
  expect(report).toContain('[อธิบายไม่ได้] S-01 LOT L1 · MSSQL 31/12/2027 · บอท 30-Dec-27');
  expect(report).toContain('[หน่วยหรือราคาไม่ตรง] S-03 ราคา · MSSQL ขวด ราคา 45.0 · บอท ขวด ราคา 46.0');
});

test('compare: ไฟล์ของบอทมี LOT ที่ยอดเป็น 0 (ตัวรายงานไม่ได้ซ่อน) → ⚠️ แยกสาเหตุให้เห็น', async () => {
  const s = setup({ bot: world() });
  editBotFile(s, LOT_FILE, (rows, col) => rows.concat([rows[0].map((v, i) => (
    { [col('CF_LOTNO')]: 'L2', [col('EXPIREDATE')]: '30-Jun-26', [col('CF_QUANTITY')]: '0.0000' }[i] ?? v))]));
  const r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(0);
  const text = onlyMessage();
  expect(text.startsWith('⚠️'), text).toBe(true);
  expect(text).toContain('LOT: MSSQL 4 · บอท 5 LOT · ต่าง: LOT ยอดศูนย์ในไฟล์บอท 1 · ดู S-01');
});

test('compare: ไฟล์บอทไม่พร้อม → เทียบเท่าที่มี ⚠️ exit 4 · ไม่พร้อมทั้งคู่ → ไม่ต่อฐานข้อมูล · ไม่มี key → ⚠️', async () => {
  let s = setup({ bot: world(), botMtime: at(YESTERDAY, '08:00') });
  let r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(calls(s)).toEqual([]);
  let text = onlyMessage();
  expect(text).toContain('เทียบ LOT และราคา ไม่ได้ (exit 4)');
  expect(text).toContain(`${LOT_FILE} ไม่ใช่ของวันนี้`);
  expect(text).toContain(`${PRICE_FILE} ไม่ใช่ของวันนี้`);
  expect(text).not.toContain('Start-ScheduledTask');

  for (const [name, change, reason, compared] of [
    [PRICE_FILE, (file) => fs.unlinkSync(file), `ไม่พบ ${PRICE_FILE} ของบอท`, 'LOT: ตรงกัน 4 LOT'],
    [LOT_FILE, (file) => fs.unlinkSync(file), `ไม่พบ ${LOT_FILE} ของบอท`, 'ราคา: ตรงกัน 3 สินค้า'],
    [LOT_FILE, (file) => fs.utimesSync(file, Date.parse(at(YESTERDAY, '08:00')) / 1000, Date.parse(at(YESTERDAY, '08:00')) / 1000),
      'ไม่ใช่ของวันนี้', 'ราคา: ตรงกัน 3 สินค้า'],
    [PRICE_FILE, (file) => {
      const { mtime } = fs.statSync(file);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('CF_LEVELNO', 'LEVEL'));
      fs.utimesSync(file, mtime, mtime);
    }, `หัวคอลัมน์ของ ${PRICE_FILE} ผิด`, 'LOT: ตรงกัน 4 LOT'],
  ]) {
    telegram.messages.length = 0;
    s = setup({ bot: world() });
    change(s.p('promaxx', name));
    r = await run(s, 'adj', '--compare');
    expect(r.code, r.out).toBe(4);
    text = onlyMessage();
    expect(text.startsWith('⚠️'), text).toBe(true);
    expect(text).toContain(`เทียบไม่ได้: ${reason === 'ไม่ใช่ของวันนี้' ? `${name} ${reason}` : reason}`);
    expect(text).toContain(compared);
    expect(executed(s).some((sql) => sql.includes('H.DATEAPPROVE >='))).toBe(name === PRICE_FILE);   // ไม่มีไฟล์ LOT ก็ไม่ต้องถามเอกสารใหม่
  }

  telegram.messages.length = 0;
  s = setup({ bot: world(), clock: at(TODAY, '08:00'), env: { FAKE_ADJ_WINDOW: '60' } });   // บอทเพิ่งเขียนไฟล์
  r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(4);
  expect(onlyMessage()).toContain(`${LOT_FILE} เพิ่งถูกแก้ อาจกำลังเขียน`);

  telegram.messages.length = 0;
  s = setup({ bot: world(), key: null });
  r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(0);
  text = onlyMessage();
  expect(text.startsWith('⚠️'), text).toBe(true);
  expect(text).toContain('ใช้จริงจะเขียน Supabase ไม่ได้: ไม่พบ SUPABASE_SERVICE_KEY');
});

test('compare: ด่านของ auto-adj ไม่ผ่าน (แถวหดจากชุดที่ใช้อยู่) → ⚠️ exit 4 พร้อมเหตุผล', async () => {
  const s = setup({ bot: world(), cloud: { meta: { r14: { kind: 'r14', active_gen: 5, row_count: 100, content_hash: 'x' } } } });
  const r = await run(s, 'adj', '--compare');
  expect(r.code, r.out).toBe(4);
  const text = onlyMessage();
  expect(text.startsWith('⚠️'), text).toBe(true);
  expect(text).toContain('LOT: ตรงกัน 4 LOT');
  expect(text).toContain('ด่านของ auto-adj (ซ้อม ไม่เขียน): ไม่ผ่าน (exit 4)');
  expect(text).toContain('LOT: ❌ แถวหดจาก 100 เหลือ 4');
  expect(supabase(s).requests.every(([method]) => method === 'GET')).toBe(true);
});

test('จับคู่ความต่าง: รูปแบบวันหมดอายุ · LOT ที่บางแถวยอดไม่ใช่ 0 · ลำดับ LOT ต่างอย่างเดียวไม่เตือน', () => {
  const code = `
import sys, json, importlib.util
sys.path.insert(0, ${JSON.stringify(AGENT_DIR)})
import adj_compare as c
spec = importlib.util.spec_from_file_location('adj', ${JSON.stringify(IMPORTER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
def row(lot, qty, exp='1/1/2027'):
    r = [''] * 15
    r[1], r[9], r[11], r[14] = exp, 'S-01', lot, qty
    return r
head = [''] * 15
head[1], head[9], head[11], head[14] = 'EXPIREDATE', 'CF_ITEMID', 'CF_LOTNO', 'CF_QUANTITY'
lots = lambda *names: [{'sku': 'S-01', 'lot': n, 'exp': '1/1/2027'} for n in names]
reordered = c.compare_lots(lots('A', 'B'), lots('B', 'A'), set(), set())
print(json.dumps({
    'exp': [c.exp_key(t) for t in ('31/12/2027', '31-Dec-27', '1/1/1999', '01-JAN-99', '01-Jan-1999', '', '31-Foo-27', '2027-12-31')],
    'zero': sorted(c.zero_lots(m, [head, row('A', '0.0000'), row('B', '0'), row('B ', '1,200.00'), row('c', ''), row('D', '-2')])),
    'zero_without_column': sorted(c.zero_lots(m, [head[:14], row('A', '0')[:14]])),
    'reordered': [reordered['reordered'], reordered['diffs'], c.needs_attention(reordered)],
    'report': c.report_text({'LOT': reordered}, {'LOT': (__import__('pathlib').Path('x.CSV'), __import__('datetime').datetime(2026, 12, 30, 8, 0))}),
}))
`;
  const out = JSON.parse(execFileSync(findPython(), ['-B', '-X', 'utf8', '-c', code], { encoding: 'utf8' }));
  expect(out.exp).toEqual([[27, 12, 31], [27, 12, 31], [99, 1, 1], [99, 1, 1], [99, 1, 1], '', '31-Foo-27', '2027-12-31']);
  expect(out.zero).toEqual([['S-01', 'A'], ['S-01', 'C']]);
  expect(out.zero_without_column).toEqual([]);
  expect(out.reordered).toEqual([['S-01'], [], false]);
  expect(out.report).toContain('ลำดับ LOT ต่างแต่ LOT ครบเท่ากัน 1 สินค้า');
});

test('check: ตรวจสิทธิ์คอลัมน์ LOT ด้วย · บอกว่าเจอ key จากไหน · ไม่มี auto-adj หรือ key เป็นแค่คำเตือน', async () => {
  const others = { AUTO_R05_SCRIPT: path.join(REPO, 'auto-r05', 'auto_r05_import.py'),
    AUTO_R01_SCRIPT: path.join(REPO, 'auto-r01', 'auto_r01_import.py') };
  let s = setup({ env: others });
  let r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('บอท auto-adj: ' + WRAPPER);
  expect(r.out).toContain('✅ พบ SUPABASE_SERVICE_KEY จาก .env ข้างสคริปต์');
  expect(executed(s)).toContain('SELECT TOP (1) SYSTRANNO, SYSITEMID, BASEQUANTITY, FPROCESS, SCANCODE, LOTNO, EXPIREDATE FROM TRANDETAILITEM');

  s = setup({ key: null, env: others, db: { denied_columns: { TRANDETAILITEM: 'LOTNO' } } });   // ยังไม่ได้รันสคริปต์สิทธิ์ใหม่
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(3);
  expect(r.out).toContain('อ่านตาราง TRANDETAILITEM ไม่ได้');
  expect(r.out).toContain('⚠️ Supabase (ใช้เฉพาะคำสั่ง adj): ไม่พบ SUPABASE_SERVICE_KEY');

  s = setup({ env: { ...others, AUTO_ADJ_SCRIPT: path.join(os.tmpdir(), 'no-such-auto-adj.py') } });
  r = await run(s, 'check');
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('⚠️ auto-adj (ใช้เฉพาะคำสั่ง adj)');
});

test('run_stock_agent.bat: ASCII ล้วน · งานที่อาจรันพร้อมกันใช้ log คนละไฟล์', () => {
  const bat = fs.readFileSync(path.join(AGENT_DIR, 'run_stock_agent.bat'), 'latin1');
  expect(bat).toMatch(/^[\x00-\x7F]*$/);
  for (const command of ['r01', 'r16', 'adj']) {
    expect(bat).toContain(`if /i "%~1"=="${command}" set "LOG=%~dp0stock_agent_${command}.log"`);
  }
});
