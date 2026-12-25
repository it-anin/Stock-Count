#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV แล้วส่งให้บอทนำเข้าเดิม (เฟส 1a: R05.106)

    python stock_agent.py check          ตรวจการตั้งค่า ฐานข้อมูล และสิทธิ์ (ไม่เขียนอะไร)
    python stock_agent.py r05 --compare  ช่วงทดลอง: เทียบกับ CSV ของ ProMaxx ไม่เขียน Firestore
    python stock_agent.py r05 --dry-run  ให้ auto-r05 ตรวจด่านของมัน แต่ไม่เขียน
    python stock_agent.py r05            ใช้จริง: เขียน Firestore ผ่าน auto-r05
    python stock_agent.py notify-test    ส่งข้อความทดสอบเข้า Telegram

exit code: 0 สำเร็จ · 1 ผิดพลาดอื่น หรืออ่าน/เขียน Firestore ไม่ได้ · 2 ตั้งค่าผิด · 3 ฐานข้อมูล · 4 ตกด่านตรวจข้อมูล
"""
import argparse
import csv
import importlib.util
import os
import re
import socket
import subprocess
import sys
import traceback
from collections import Counter
from datetime import datetime
from decimal import Decimal
from pathlib import Path

sys.dont_write_bytecode = True   # ไม่สร้าง __pycache__ ในโฟลเดอร์ของบอทอื่น

import mssql_readonly as db
import notify
from sql_queries import R05106_SORT, R05106_SQL, R05106_TABLES

try:   # กันภาษาไทย/อีโมจิทำให้ล้มบน console ของ Windows (cp874)
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

AGENT_DIR = Path(__file__).resolve().parent
EXIT_OK, EXIT_ERROR, EXIT_CONFIG, EXIT_DB, EXIT_GUARD = 0, 1, 2, 3, 4
R05_CSV_NAME = "R05.106.CSV"
IMPORT_TIMEOUT_SECONDS = 600
FALLBACK = ("สำรอง: ถ้า BOT05106 ยังเปิดอยู่จะอัป R05 จาก CSV ให้เองราว 07:55 · "
            "ไม่งั้น export R05.106 จาก ProMaxx แล้วอัปผ่านเว็บใน Admin Mode")

IDENTITY_SQL = ("SELECT SUSER_SNAME() AS login_name, DB_NAME() AS db_name, "
                "IS_SRVROLEMEMBER('sysadmin') AS is_sysadmin, IS_MEMBER('db_owner') AS is_owner")
_PERM = ("HAS_PERMS_BY_NAME(QUOTENAME(OBJECT_SCHEMA_NAME(OBJECT_ID('{table}'))) + '.{table}', "
         "'OBJECT', '{action}') AS can_{action}")


class AgentError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def log(message):
    print(f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {message}", flush=True)


def host():
    return os.environ.get("COMPUTERNAME") or socket.gethostname()


# ── การตั้งค่า ──────────────────────────────────────────────────────────────

def load_env_file(path):
    """อ่าน KEY=value จาก .env (ใส่คำพูดได้ · ' #' ขึ้นคอมเมนต์ท้ายบรรทัด)"""
    values = {}
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except (OSError, UnicodeDecodeError):
        return values
    for line in lines:
        match = re.match(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", line)
        if not match:
            continue
        key, value = match.groups()
        quote = value[:1]
        if quote in ("'", '"') and value.find(quote, 1) > 0:
            value = value[1:value.find(quote, 1)]
        else:
            value = re.split(r"\s+#", value, maxsplit=1)[0].strip()
        values[key] = value
    return values


def load_config():
    """ตัวแปรระบบชนะค่าใน .env (ไฟล์ .env อยู่ข้างสคริปต์)"""
    env_file = Path(os.environ.get("STOCK_AGENT_ENV") or AGENT_DIR / ".env")
    from_file = load_env_file(env_file)

    def get(key, default=""):
        return os.environ.get(key) or from_file.get(key) or default

    return {
        "env_file": env_file,
        "server": get("MSSQL_SERVER").strip(),
        "database": get("MSSQL_DATABASE", db.DEFAULT_DATABASE).strip(),
        "user": get("MSSQL_USER").strip(),
        "password": get("MSSQL_PASSWORD"),
        "driver": get("MSSQL_DRIVER", db.DEFAULT_DRIVER).strip(),
        "telegram_token": get("TELEGRAM_BOT_TOKEN").strip(),
        "telegram_chat": get("TELEGRAM_CHAT_ID").strip(),
        "importer": Path(get("AUTO_R05_SCRIPT") or AGENT_DIR.parent / "auto-r05" / "auto_r05_import.py"),
        "promaxx_folder": Path(get("PROMAXX_CSV_FOLDER") or Path.home() / "Desktop" / "run-upload-stock"),
        "out_dir": Path(get("STOCK_AGENT_OUT") or AGENT_DIR / "out"),
    }


def require_db_config(cfg):
    keys = (("MSSQL_SERVER", "server"), ("MSSQL_USER", "user"), ("MSSQL_PASSWORD", "password"))
    missing = [name for name, key in keys if not cfg[key] or cfg[key].startswith("<")]
    if missing:
        raise AgentError(EXIT_CONFIG, f"ยังไม่ได้ตั้ง {', '.join(missing)} ใน {cfg['env_file']}")


def send_notice(cfg, text):
    for secret in (cfg["password"], cfg["telegram_token"]):
        if len(secret) >= 4:
            text = text.replace(secret, "***")
    problem = notify.config_problem(cfg["telegram_token"], cfg["telegram_chat"])
    if problem:
        log(f"⚠️ ไม่ได้ส่ง Telegram: {problem}")
        return False
    ok, reason = notify.send(cfg["telegram_token"], cfg["telegram_chat"], text)
    log("📣 ส่ง Telegram แล้ว" if ok else f"⚠️ ส่ง Telegram ไม่สำเร็จ: {reason}")
    return ok


# ── ดึง R05 จาก MSSQL ────────────────────────────────────────────────────────

def _cell(value):
    if value is None:
        return ""
    if isinstance(value, Decimal):
        return format(value, "f")
    return str(value)


def sort_rows(columns, rows, sort_columns):
    """เรียงแบบเดียวกับตัวรายงาน (ค่าว่างมาก่อน)"""
    upper = [c.upper() for c in columns]
    indexes = [upper.index(c) for c in sort_columns]
    return sorted(rows, key=lambda r: tuple((0,) if r[i] is None else (1, r[i]) for i in indexes))


def write_csv(path, columns, rows):
    """เขียนแบบเดียวกับ export ของ ProMaxx · เขียนลงไฟล์ .part ก่อนแล้วค่อยเปลี่ยนชื่อ กันไฟล์ครึ่งเดียว"""
    part = path.with_name(path.stem + ".part.CSV")
    with open(part, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f, lineterminator="\r\n")
        writer.writerow(columns)
        writer.writerows([_cell(v) for v in row] for row in rows)
    os.replace(part, path)


def export_r05(cfg):
    out_dir = cfg["out_dir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / R05_CSV_NAME
    for old in (target, out_dir / "R05.106.part.CSV"):
        if old.exists():
            old.unlink()   # ถ้ารอบนี้ล้ม ต้องไม่เหลือไฟล์รอบก่อนให้ใครหยิบไปใช้
    require_db_config(cfg)
    connection = db.connect(cfg)
    try:
        columns, rows = db.select(connection, R05106_SQL)
    finally:
        connection.close()
    write_csv(target, columns, sort_rows(columns, rows, R05106_SORT))
    log(f"ดึงจาก MSSQL ได้ {len(rows):,} แถว เขียนที่ {target}")
    return target, len(rows)


# ── บอท auto-r05 เดิม ────────────────────────────────────────────────────────

def load_importer(path):
    if not path.is_file():
        raise AgentError(EXIT_CONFIG, f"ไม่พบบอท auto-r05 ที่ {path} "
                         "(ก๊อปโฟลเดอร์ auto-r05 ไว้ข้างโฟลเดอร์ agent หรือตั้ง AUTO_R05_SCRIPT ใน .env)")
    spec = importlib.util.spec_from_file_location("stock_agent_importer", str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    missing = [n for n in ("parse_file", "serialize_r05") if not hasattr(module, n)]
    if missing:
        raise AgentError(EXIT_CONFIG, f"{path.name} ไม่มี {', '.join(missing)} ให้ใช้รุ่นใน repo")
    return module


def highlights(output, limit=4):
    """บรรทัดสำคัญจาก log ของ auto-r05 สำหรับใส่ในข้อความ"""
    lines = [re.sub(r"^\[[^\]]*\]\s*", "", line).strip() for line in output.splitlines()]
    return [x for x in lines if x.startswith(("❌", "✅", "⚠️")) or "เนื้อหา" in x][-limit:]


def run_importer(cfg, dry_run):
    command = [sys.executable, str(cfg["importer"]), "--folder", str(cfg["out_dir"])]
    if dry_run:
        command.append("--dry-run")
    environ = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
    try:
        process = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace",
                                 env=environ, timeout=IMPORT_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        log(f"❌ auto-r05 ไม่จบใน {IMPORT_TIMEOUT_SECONDS} วินาที")
        return EXIT_ERROR, [f"❌ auto-r05 ไม่จบใน {IMPORT_TIMEOUT_SECONDS} วินาที"]
    output = (process.stdout or "") + (process.stderr or "")
    print(output.rstrip("\n"), flush=True)
    notes = highlights(output)
    if process.returncode and not notes:
        notes = output.strip().splitlines()[-1:]
    return process.returncode, notes


# ── เทียบกับ CSV ของ ProMaxx ─────────────────────────────────────────────────

def find_promaxx_csv(folder):
    """ไฟล์ R05.106 ล่าสุดที่ ProMaxx export ไว้ · ต้องมีเลข 106: โฟลเดอร์เดียวกันอาจมี R05.105 ของบอทอื่น"""
    if not folder.is_dir():
        return None
    files = [p for p in folder.iterdir()
             if re.fullmatch(r"R05\.?106.*\.CSV", p.name, re.IGNORECASE) and ".part." not in p.name.lower()]
    return max(files, key=lambda p: p.stat().st_mtime) if files else None


def _record(row):
    return (row["barcode"], row["colE"], row.get("unitName") or "", row["unitMultiplier"], row.get("unitPrice"))


def diff_records(sql_rows, csv_rows):
    """เทียบเป็นรายแถวไม่สนลำดับ คืน (บาร์โค้ดที่มีเฉพาะ SQL, เฉพาะ CSV, ค่าไม่ตรง, รายละเอียด)"""
    from_sql, from_csv = Counter(map(_record, sql_rows)), Counter(map(_record, csv_rows))
    sides = {}
    for side, extra in (("sql", from_sql - from_csv), ("csv", from_csv - from_sql)):
        for record, count in extra.items():
            sides.setdefault(record[0], {"sql": [], "csv": []})[side].extend([record] * count)
    only_sql = sorted(k for k, v in sides.items() if not v["csv"])
    only_csv = sorted(k for k, v in sides.items() if not v["sql"])
    changed = sorted(k for k, v in sides.items() if v["sql"] and v["csv"])
    return only_sql, only_csv, changed, sides


def _describe(records):
    return "; ".join(f"รหัส {sku} หน่วย {unit or '-'} x{mult} ราคา {'-' if price is None else price}"
                     for _, sku, unit, mult, price in records) or "-"


def write_report(path, real_name, only_sql, only_csv, changed, sides):
    lines = [f"เทียบ R05 จาก MSSQL กับ {real_name} · {datetime.now():%d/%m/%Y %H:%M}",
             f"มีเฉพาะ SQL {len(only_sql)} · มีเฉพาะ CSV {len(only_csv)} · ค่าไม่ตรง {len(changed)}", ""]
    for title, barcodes in (("ค่าไม่ตรง", changed), ("มีเฉพาะ SQL", only_sql), ("มีเฉพาะ CSV", only_csv)):
        for barcode in barcodes:
            lines.append(f"[{title}] {barcode}\n    SQL: {_describe(sides[barcode]['sql'])}"
                         f"\n    CSV: {_describe(sides[barcode]['csv'])}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8-sig")


def compare_r05(cfg):
    importer = load_importer(cfg["importer"])
    target, _ = export_r05(cfg)
    real = find_promaxx_csv(cfg["promaxx_folder"])
    if real is None:
        raise AgentError(EXIT_GUARD, f"ไม่พบไฟล์ R05.106*.CSV ของ ProMaxx ใน {cfg['promaxx_folder']}")
    mtime = datetime.fromtimestamp(real.stat().st_mtime)
    if mtime.date() != datetime.now().date():
        raise AgentError(EXIT_GUARD, f"{real.name} ของ ProMaxx ไม่ใช่ของวันนี้ "
                         f"(แก้ล่าสุด {mtime:%d/%m %H:%M}) จึงยังเทียบไม่ได้")
    sql_rows, _ = importer.parse_file(str(target))
    csv_rows, csv_stats = importer.parse_file(str(real))
    if not csv_stats["headers_ok"]:
        raise AgentError(EXIT_GUARD, f"หัวคอลัมน์ของ {real.name} ผิด: " + "; ".join(csv_stats["header_problems"]))
    only_sql, only_csv, changed, sides = diff_records(sql_rows, csv_rows)
    same_order = importer.serialize_r05(sql_rows) == importer.serialize_r05(csv_rows)
    report = cfg["out_dir"] / f"compare-{datetime.now():%Y%m%d-%H%M%S}.txt"
    write_report(report, real.name, only_sql, only_csv, changed, sides)
    code, notes = run_importer(cfg, dry_run=True)
    different = bool(only_sql or only_csv or changed)
    lines = [f"{'⚠️' if different or code else '✅'} Stock agent · เทียบ R05 · {host()}",
             f"SQL {len(sql_rows):,} บาร์โค้ด · CSV ของ ProMaxx {len(csv_rows):,} บาร์โค้ด ({real.name} {mtime:%H:%M})"]
    if different:
        lines += [f"ต่างกัน: มีเฉพาะ SQL {len(only_sql)} · มีเฉพาะ CSV {len(only_csv)} · ค่าไม่ตรง {len(changed)}",
                  "ตัวอย่างบาร์โค้ด: " + ", ".join((changed + only_sql + only_csv)[:10]),
                  f"รายละเอียด: {report}"]
    else:
        lines.append("ตรงกันทุกบาร์โค้ด" + (" · ลำดับแถวตรงกัน" if same_order else " · ลำดับแถวต่างกัน (ค่าตรง)"))
    lines.append("ด่านของ auto-r05 (ซ้อม ไม่เขียน): " + ("ผ่าน" if code == 0 else f"ไม่ผ่าน (exit {code})"))
    send_notice(cfg, "\n".join(lines + notes))
    return code


def job_r05(cfg, dry_run):
    load_importer(cfg["importer"])   # ตรวจว่ามีบอทก่อนดึงข้อมูล
    _, count = export_r05(cfg)
    code, notes = run_importer(cfg, dry_run)
    if dry_run:
        return code
    if code == 0:
        send_notice(cfg, "\n".join([f"✅ Stock agent · R05 จาก MSSQL {count:,} แถว · {host()}", *notes]))
    else:
        send_notice(cfg, "\n".join([f"❌ Stock agent · R05 ล้ม (exit {code}) · {host()}", *notes, FALLBACK]))
    return code


# ── ตรวจการตั้งค่า ───────────────────────────────────────────────────────────

def check(cfg):
    problems = []

    def ok(message):
        log("✅ " + message)

    def fail(code, message):
        log("❌ " + message)
        problems.append(code)

    def done():
        log("ผลตรวจ: ผ่านทั้งหมด" if not problems else f"ผลตรวจ: มี {len(problems)} ข้อที่ต้องแก้")
        return problems[0] if problems else EXIT_OK

    log(f"Python {sys.version.split()[0]} ({sys.executable})")
    log(f".env: {cfg['env_file']}" + ("" if cfg["env_file"].is_file() else " (ไม่พบไฟล์)"))
    try:
        importer = load_importer(cfg["importer"])
        ok(f"บอท auto-r05: {cfg['importer']}")
        if not hasattr(importer, "STATUS_DOC_ID"):
            log("⚠️ auto-r05 ตัวนี้เป็นรุ่นเก่า (การ์ด R05 บนเว็บจะไม่รู้ว่าตรวจแล้ว) ให้ใช้รุ่นใน repo")
    except AgentError as e:
        fail(e.code, str(e))
    telegram_problem = notify.config_problem(cfg["telegram_token"], cfg["telegram_chat"])
    log(f"⚠️ Telegram: {telegram_problem}" if telegram_problem else "✅ ตั้งค่า Telegram แล้ว (ทดสอบด้วย notify-test)")
    try:
        require_db_config(cfg)
    except AgentError as e:
        fail(e.code, str(e))
        return done()
    log(f"ฐานข้อมูล: {cfg['user']} ที่ {cfg['server']} / {cfg['database']} · {cfg['driver']}")
    try:
        pyodbc = db.load_pyodbc()
        if cfg["driver"] not in pyodbc.drivers():
            fail(EXIT_CONFIG, f"ไม่พบ ODBC driver '{cfg['driver']}' (ที่มี: {', '.join(pyodbc.drivers()) or 'ไม่มี'})")
            return done()
        connection = db.connect(cfg)
    except db.DbError as e:
        fail(EXIT_DB, str(e))
        return done()
    try:
        _, rows = db.select(connection, IDENTITY_SQL)
        login, database, is_sysadmin, is_owner = rows[0]
        ok(f"ล็อกอินเป็น {login} ฐานข้อมูล {database}")
        if is_sysadmin == 1 or is_owner == 1:
            fail(EXIT_CONFIG, "บัญชีนี้เป็น sysadmin/db_owner ต้องใช้บัญชีอ่านอย่างเดียว (create_stock_readonly.sql)")
        for table in R05106_TABLES:
            perms_sql = "SELECT " + ", ".join(_PERM.format(table=table, action=a) for a in ("INSERT", "UPDATE", "DELETE"))
            try:
                db.select(connection, f"SELECT TOP (1) 1 AS ok FROM {table}")
                _, perms = db.select(connection, perms_sql)
            except db.DbError as e:
                fail(EXIT_DB, f"อ่านตาราง {table} ไม่ได้: {e}")
                continue
            if any(p == 1 for p in perms[0]):
                fail(EXIT_CONFIG, f"บัญชีนี้เขียนตาราง {table} ได้ ต้องอ่านอย่างเดียว")
            else:
                ok(f"อ่าน {table} ได้ และเขียนไม่ได้")
    except db.DbError as e:
        fail(EXIT_DB, str(e))
    finally:
        connection.close()
    return done()


def notify_test(cfg):
    problem = notify.config_problem(cfg["telegram_token"], cfg["telegram_chat"])
    if problem:
        log(f"❌ {problem}")
        return EXIT_CONFIG
    return EXIT_OK if send_notice(cfg, f"🔔 ทดสอบ Stock agent จาก {host()}") else EXIT_ERROR


def main(argv=None):
    parser = argparse.ArgumentParser(prog="stock_agent.py", description="ดึงข้อมูล Stock Count จาก MSSQL ของ ProMaxx")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check", help="ตรวจการตั้งค่า ฐานข้อมูล และสิทธิ์")
    r05 = commands.add_parser("r05", help="R05.106 (ตารางบาร์โค้ด)")
    mode = r05.add_mutually_exclusive_group()
    mode.add_argument("--compare", action="store_true", help="เทียบกับ CSV ของ ProMaxx ไม่เขียน")
    mode.add_argument("--dry-run", action="store_true", help="ให้ auto-r05 ตรวจด่าน ไม่เขียน")
    commands.add_parser("notify-test", help="ส่งข้อความทดสอบเข้า Telegram")
    args = parser.parse_args(argv)

    cfg = load_config()
    log(f"stock agent: {' '.join(sys.argv[1:] if argv is None else argv)} · {host()}")
    try:
        if args.command == "check":
            return check(cfg)
        if args.command == "notify-test":
            return notify_test(cfg)
        if args.compare:
            return compare_r05(cfg)
        return job_r05(cfg, args.dry_run)
    except AgentError as e:
        code, message = e.code, str(e)
    except db.DbError as e:
        code, message = EXIT_DB, str(e)
    except Exception as e:
        traceback.print_exc()
        code, message = EXIT_ERROR, f"ผิดพลาดที่ไม่คาดคิด: {type(e).__name__} (ดู log)"
    log(f"❌ {message}")
    if args.command == "r05" and args.compare:
        send_notice(cfg, f"❌ Stock agent · เทียบ R05 ไม่ได้ (exit {code}) · {host()}\n{message}")
    elif args.command == "r05" and not args.dry_run:
        send_notice(cfg, f"❌ Stock agent · R05 ล้ม (exit {code}) · {host()}\n{message}\n{FALLBACK}")
    return code


if __name__ == "__main__":
    sys.exit(main())
