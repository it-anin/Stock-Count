#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Stock agent: ดึงข้อมูลจาก MSSQL ของ ProMaxx แทนไฟล์ CSV แล้วส่งให้บอทนำเข้าเดิม (R05.106 · R01.102)

    python stock_agent.py check          ตรวจการตั้งค่า ฐานข้อมูล และสิทธิ์ (ไม่เขียนอะไร)
    python stock_agent.py r05 --compare  ช่วงทดลอง: เทียบกับ CSV ของ ProMaxx ไม่เขียน Firestore
    python stock_agent.py r05 --dry-run  ให้ auto-r05 ตรวจด่านของมัน แต่ไม่เขียน
    python stock_agent.py r05            ใช้จริง: เขียน Firestore ผ่าน auto-r05
    python stock_agent.py r01 --compare  ช่วงทดลอง: เทียบกับ R01 ที่บอทเดิมเขียนขึ้น Firestore ไม่เขียน
    python stock_agent.py r01 --dry-run  ให้ auto-r01 ตรวจด่านของมัน แต่ไม่เขียน
    python stock_agent.py r01            ใช้จริง: เขียน R01 ครบ 4 สาขาผ่าน auto-r01
    python stock_agent.py r01 --late     เขียนแม้เลย 08:00 (IT ตัดสินใจเองเท่านั้น ดู README)
    python stock_agent.py notify-test    ส่งข้อความทดสอบเข้า Telegram

exit code: 0 สำเร็จ · 1 ผิดพลาดอื่น หรืออ่าน/เขียน Firestore ไม่ได้ · 2 ตั้งค่าผิด · 3 ฐานข้อมูล · 4 ตกด่านตรวจข้อมูล
"""
import argparse
import csv
import hashlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import traceback
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path

sys.dont_write_bytecode = True   # ไม่สร้าง __pycache__ ในโฟลเดอร์ของบอทอื่น

import mssql_readonly as db
import notify
import r01_compare
from sql_queries import (R01102_COLUMNS, R01102_SORT, R01102_SQL, R01102_TABLES, R05106_SORT, R05106_SQL,
                         R05106_TABLES, r01_moves_sql)

try:   # กันภาษาไทย/อีโมจิทำให้ล้มบน console ของ Windows (cp874)
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

AGENT_DIR = Path(__file__).resolve().parent
EXIT_OK, EXIT_ERROR, EXIT_CONFIG, EXIT_DB, EXIT_GUARD = 0, 1, 2, 3, 4
R05_CSV_NAME = "R05.106.CSV"
R05_COPY_STATE = "r05_copy.json"   # จดว่าไฟล์ไหนเป็นของที่ agent ก๊อปไปเอง (กัน --compare เทียบกับตัวเอง)
IMPORT_TIMEOUT_SECONDS = 600
FALLBACK = ("สำรอง: ถ้า BOT05106 ยังเปิดอยู่จะอัป R05 จาก CSV ให้เองราว 07:55 · "
            "ไม่งั้น export R05.106 จาก ProMaxx แล้วอัปผ่านเว็บใน Admin Mode")

R01_CSV_NAME = "Allstock.csv"      # auto-r01 มองหา Allstock*.csv (บน Linux ตัวพิมพ์ต้องตรง)
R01_QUERY_TIMEOUT_SECONDS = 600    # ยอดคงเหลือคิดจากเอกสารทุกใบต่อสินค้าต่อคลัง ช้ากว่ารายงานอื่น
R01_WRITE_DEADLINE = time(8, 0)    # เลยเวลานี้แล้วยังไม่มี R01 ของวันนี้ agent ห้ามเขียนเอง
BANGKOK = timezone(timedelta(hours=7))
R01_REQUIRED = ("parse_file", "norm", "_rest_doc_url", "AUTO_BRANCHES", "BRANCH_MAP", "FLAGS_BOOL",
                "COL_BRANCH", "COL_SKU", "COL_NAME", "COL_QTY", "COL_CAT")
# ⛔ ห้ามแนะนำให้อัปไฟล์รวมหลายคลังผ่านหน้าเว็บ: หน้าเว็บไม่แยกคลัง ยอดของคลังท้ายไฟล์จะทับทุกสาขา
R01_FALLBACK = ("สำรอง: รันบอทเดิม auto-r01\\run_auto_r01.bat ด้วยมือ หรือ export R01.102 จาก ProMaxx "
                "ทีละคลังแล้วอัปผ่านเว็บใน Admin Mode (ห้ามอัปไฟล์รวมหลายคลังผ่านเว็บ)")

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
        "r01_importer": Path(get("AUTO_R01_SCRIPT") or AGENT_DIR.parent / "auto-r01" / "auto_r01_import.py"),
        "promaxx_folder": Path(get("PROMAXX_CSV_FOLDER") or Path.home() / "Desktop" / "run-upload-stock"),
        "out_dir": Path(get("STOCK_AGENT_OUT") or AGENT_DIR / "out"),
        "r05_copy_folder": get("R05_COPY_FOLDER").strip(),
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


# ── บอทนำเข้าเดิม (auto-r05 · auto-r01) ──────────────────────────────────────

def load_importer(path, name="auto-r05", required=("parse_file", "serialize_r05"), setting="AUTO_R05_SCRIPT"):
    if not path.is_file():
        raise AgentError(EXIT_CONFIG, f"ไม่พบบอท {name} ที่ {path} "
                         f"(ก๊อปโฟลเดอร์ {name} ไว้ข้างโฟลเดอร์ agent หรือตั้ง {setting} ใน .env)")
    spec = importlib.util.spec_from_file_location("stock_agent_importer", str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    missing = [n for n in required if not hasattr(module, n)]
    if missing:
        raise AgentError(EXIT_CONFIG, f"{path.name} ไม่มี {', '.join(missing)} ให้ใช้รุ่นใน repo")
    return module


def highlights(output, limit=4):
    """บรรทัดสำคัญจาก log ของบอทนำเข้า สำหรับใส่ในข้อความ"""
    lines = [re.sub(r"^\[[^\]]*\]\s*", "", line).strip() for line in output.splitlines()]
    return [x for x in lines if x.startswith(("❌", "✅", "⚠️")) or "เนื้อหา" in x][-limit:]


def run_importer(cfg, dry_run, script=None, name="auto-r05", extra=()):
    command = [sys.executable, str(script or cfg["importer"]), "--folder", str(cfg["out_dir"]), *extra]
    if dry_run:
        command.append("--dry-run")
    environ = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
    try:
        process = subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace",
                                 env=environ, timeout=IMPORT_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        log(f"❌ {name} ไม่จบใน {IMPORT_TIMEOUT_SECONDS} วินาที")
        return EXIT_ERROR, [f"❌ {name} ไม่จบใน {IMPORT_TIMEOUT_SECONDS} วินาที"]
    output = (process.stdout or "") + (process.stderr or "")
    print(output.rstrip("\n"), flush=True)
    notes = highlights(output)
    if process.returncode and not notes:
        notes = output.strip().splitlines()[-1:]
    return process.returncode, notes


# ── ส่งไฟล์ R05 ให้ระบบอื่น (เช่น AninMasterLocation) ─────────────────────────

def _file_stamp(path):
    return {"mtime_ns": path.stat().st_mtime_ns, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def publish_r05(cfg, source):
    """ก๊อปไฟล์ R05.106 ที่ผ่านด่านแล้วไปวางที่ R05_COPY_FOLDER (ไม่ตั้ง = ไม่ทำ) คืนข้อความสรุป"""
    if not cfg["r05_copy_folder"]:
        return None
    folder = Path(cfg["r05_copy_folder"])
    target = folder / R05_CSV_NAME
    part = folder / "R05.106.part.CSV"
    try:
        if not folder.is_dir():
            raise OSError(f"ไม่พบโฟลเดอร์ {folder}")
        shutil.copyfile(source, part)
        os.replace(part, target)   # ผู้อ่านเห็นไฟล์เก่าหรือไฟล์ใหม่เต็มใบ ไม่เห็นครึ่งไฟล์
    except OSError as e:
        try:
            part.unlink()
        except OSError:
            pass
        reason = f"{type(e).__name__}: {e}" if e.errno else str(e)
        raise AgentError(EXIT_ERROR, f"ก๊อปไฟล์ R05 ไป {target} ไม่สำเร็จ ({reason}) · "
                         "ระบบที่อ่านไฟล์นี้จะได้ของเก่า") from e
    state = {"path": str(target.resolve()), **_file_stamp(target)}
    (cfg["out_dir"] / R05_COPY_STATE).write_text(json.dumps(state), encoding="utf-8")
    return f"📄 ก๊อปไฟล์ไป {target}"


def is_own_copy(cfg, path):
    """ไฟล์นี้คือไฟล์ที่ agent ก๊อปไปเองและยังไม่มีใครเขียนทับใช่ไหม"""
    try:
        state = json.loads((cfg["out_dir"] / R05_COPY_STATE).read_text(encoding="utf-8"))
        return state == {"path": str(path.resolve()), **_file_stamp(path)}
    except (OSError, ValueError):
        return False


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
    if is_own_copy(cfg, real):
        raise AgentError(EXIT_GUARD, f"{real.name} ใน {cfg['promaxx_folder']} คือไฟล์ที่ agent ก๊อปไปเอง "
                         "เทียบกับตัวเองไม่ได้ ให้ export R05.106 จาก ProMaxx ทับก่อนแล้วรันใหม่")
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
    target, count = export_r05(cfg)
    code, notes = run_importer(cfg, dry_run)
    if dry_run:
        return code
    if code == 0:
        mark = "✅"
        try:
            copied = publish_r05(cfg, target)
        except AgentError as e:
            log(f"❌ {e}")
            mark, code, copied = "⚠️", e.code, f"❌ {e}"
        else:
            if copied:
                log(copied)
        notes = notes + ([copied] if copied else [])
        send_notice(cfg, "\n".join([f"{mark} Stock agent · R05 จาก MSSQL {count:,} แถว · {host()}", *notes]))
    else:
        send_notice(cfg, "\n".join([f"❌ Stock agent · R05 ล้ม (exit {code}) · {host()}", *notes, FALLBACK]))
    return code


# ── R01.102 (ยอดคงเหลือ) ───────────────────────────────────────────────────

def now_bkk():
    """เวลาไทย · STOCK_AGENT_NOW = เวลาจำลอง ใช้ในเทสเท่านั้น"""
    fake = os.environ.get("STOCK_AGENT_NOW", "").strip()
    if fake:
        return datetime.fromisoformat(fake).astimezone(BANGKOK)
    return datetime.now(BANGKOK)


def version_time(version):
    """r01Version เช่น 2026-12-27T00:31:31.565Z → เวลาไทย · อ่านไม่ออก = None"""
    try:
        moment = datetime.fromisoformat(version.replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment.astimezone(BANGKOK) if moment.tzinfo else None


def load_r01_importer(cfg):
    importer = load_importer(cfg["r01_importer"], "auto-r01", R01_REQUIRED, "AUTO_R01_SCRIPT")
    if not {"--no-export", "--dry-run"} <= set(importer.FLAGS_BOOL):
        raise AgentError(EXIT_CONFIG, "auto-r01 ตัวนี้เก่าเกินไป (ไม่รู้จัก --no-export) ให้ใช้รุ่นใน repo")
    return importer


def read_r01_doc(importer, branch, fields):
    """field แบบข้อความของ {branch}_r01 (อ่านอย่างเดียว) · ยังไม่มี doc = {}"""
    url = importer._rest_doc_url(f"{branch}_r01", "".join(f"mask.fieldPaths={f}&" for f in fields))
    try:
        with urllib.request.urlopen(url, timeout=120) as response:
            document = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {}
        raise AgentError(EXIT_ERROR, f"อ่าน {branch}_r01 จาก Firestore ไม่ได้ (HTTP {e.code})")
    except (OSError, ValueError) as e:
        raise AgentError(EXIT_ERROR, f"อ่าน {branch}_r01 จาก Firestore ไม่ได้ ({type(e).__name__})")
    return {k: v.get("stringValue", "") for k, v in (document.get("fields") or {}).items()}


def r01_gate(importer, late):
    """ตรวจก่อนเขียนจริง คืน None = เขียนได้ · (exit code, เหตุผล) = ไม่เขียน

    กติกา: มี R01 ของวันนี้แล้วห้ามเขียนทับ · เลย 08:00 แล้วยังไม่มี ห้ามเขียนเอง ให้ IT ตัดสินใจ
    """
    now = now_bkk()
    done, todo = [], []
    for branch in sorted(importer.AUTO_BRANCHES):
        version = read_r01_doc(importer, branch, ("r01Version",)).get("r01Version", "")
        moment = version_time(version) if version else None
        if version and moment is None:
            return EXIT_GUARD, f"อ่านเวลา r01Version ของ {branch} ไม่ออก ('{version[:40]}') จึงไม่เขียนทับ ให้ IT ตรวจ"
        if moment and moment.date() >= now.date():
            done.append(f"{branch} {moment:%H:%M}")
        else:
            todo.append(branch)
    if not todo:
        return EXIT_OK, f"R01 ของวันนี้มีครบแล้ว ({', '.join(done)}) ไม่เขียนทับ"
    if done:
        return EXIT_GUARD, (f"บางสาขามี R01 ของวันนี้แล้ว ({', '.join(done)}) ยังขาด {', '.join(todo)} · agent ไม่เขียนทับ · "
                            "ให้ IT export R01.102 จาก ProMaxx เฉพาะคลังของสาขาที่ขาด แล้วอัปผ่านเว็บใน Admin Mode")
    if now.time() >= R01_WRITE_DEADLINE and not late:
        return EXIT_GUARD, (f"เลย {R01_WRITE_DEADLINE:%H:%M} แล้วและยังไม่มี R01 ของวันนี้ agent ไม่เขียนเอง · "
                            "ให้ IT ตัดสินใจ (ก่อนใช้ r01 --late อ่าน agent/README.md)")
    return None


def r01_stop(cfg, code, reason):
    """ไม่เขียนเพราะกติกา: บอกเหตุผลทาง Telegram เสมอ (เงียบ = ดูเหมือนบอทไม่รัน)"""
    mark = "⏭️" if code == EXIT_OK else "❌"
    log(f"{mark} {reason}")
    send_notice(cfg, f"{mark} Stock agent · ไม่เขียน R01 · {host()}\n{reason}")
    return code


def check_r01_columns(importer, columns):
    """auto-r01 อ่านตามตำแหน่งคอลัมน์ ไม่ได้อ่านชื่อ จึงตรวจให้แน่ใจก่อนส่งให้"""
    expected = {importer.COL_BRANCH: "CF_WNAME", importer.COL_SKU: "CF_ITEMID", importer.COL_NAME: "CF_ITEMNAME",
                importer.COL_QTY: "CF_QUANTITY", importer.COL_CAT: "CF_ITEMGROUPL1_GROUPNAME"}
    upper = [c.upper() for c in columns]
    wrong = [f"คอลัมน์ที่ {i + 1} ต้องเป็น {name}" for i, name in sorted(expected.items())
             if i >= len(upper) or upper[i] != name]
    if wrong:
        raise AgentError(EXIT_GUARD, "คอลัมน์ของ R01 ไม่ตรงกับที่ auto-r01 อ่าน: " + " · ".join(wrong))


def export_r01(cfg, importer, moves_since=None):
    """ดึง R01 เขียนเป็น CSV · moves_since = ดึงรายการเคลื่อนไหวตั้งแต่เวลานั้นด้วย (ใช้ตอน --compare)"""
    out_dir = cfg["out_dir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / R01_CSV_NAME
    for old in (target, out_dir / "Allstock.part.CSV"):
        if old.exists():
            old.unlink()   # ถ้ารอบนี้ล้ม ต้องไม่เหลือไฟล์รอบก่อนให้ auto-r01 หยิบไปใช้
    require_db_config(cfg)
    connection = db.connect(cfg)
    try:
        connection.timeout = R01_QUERY_TIMEOUT_SECONDS
        columns, rows = db.select(connection, R01102_SQL)
        finished = now_bkk()
        moves = db.select(connection, r01_moves_sql(moves_since))[1] if moves_since else []
    finally:
        connection.close()
    check_r01_columns(importer, columns)
    quantity = [c.upper() for c in columns].index("CF_QUANTITY")
    kept = [r for r in rows if r[quantity] is not None]   # ตัวกรองของรายงาน: not isnull(cf_quantity)
    write_csv(target, columns, sort_rows(columns, kept, R01102_SORT))
    log(f"ดึง R01 จาก MSSQL ได้ {len(kept):,} แถว (ตัด {len(rows) - len(kept):,} แถวที่ไม่เคยเคลื่อนไหว) "
        f"เขียนที่ {target}")
    return target, len(kept), moves, finished


def job_r01(cfg, dry_run, late):
    importer = load_r01_importer(cfg)
    if not dry_run:
        stop = r01_gate(importer, late)
        if stop:
            return r01_stop(cfg, *stop)
        if late:
            log("⚠️ --late: ถ้ามีการขายหลัง 07:30 ยอดขายช่วงนั้นจะถูกบวกกลับซ้ำตอน Confirm")
    count = export_r01(cfg, importer)[1]
    if not dry_run:
        stop = r01_gate(importer, late)   # ตรวจซ้ำ: การดึงอาจกินเวลาจนเลยเวลา หรือมีคนอัประหว่างนั้น
        if stop:
            return r01_stop(cfg, *stop)
    code, notes = run_importer(cfg, dry_run, cfg["r01_importer"], "auto-r01", extra=("--no-export",))
    if dry_run:
        return code
    if code == 0:
        send_notice(cfg, "\n".join([f"✅ Stock agent · R01 จาก MSSQL {count:,} แถว · {host()}", *notes]))
    else:
        send_notice(cfg, "\n".join([f"❌ Stock agent · R01 ล้ม (exit {code}) · {host()}", *notes, R01_FALLBACK]))
    return code


def group_moves(importer, rows):
    """แถวของ R01102_MOVES_SQL → {สาขา: {SKU: [(เวลาที่มีผล, จำนวน, เลขเอกสาร, วันที่เอกสาร)] เรียงตามเวลาที่มีผล}}"""
    grouped = {}
    for wname, sku, dated, number, quantity, effective in rows:
        branch = importer.BRANCH_MAP.get(importer.norm(wname or ""))
        if branch is None or effective is None or quantity is None:
            continue
        grouped.setdefault(branch, {}).setdefault(str(sku).strip(), []).append(
            (effective, float(quantity), str(number or ""), dated or effective))
    for skus in grouped.values():
        for moves in skus.values():
            moves.sort(key=lambda m: m[0])
    return grouped


def compare_r01(cfg):
    """เทียบกับ R01 ที่บอทเดิมเขียนขึ้น Firestore เช้านี้ (ไม่เทียบกับ Allstock.CSV เพราะบอทอื่นอาจเขียนทับ)"""
    importer = load_r01_importer(cfg)
    today = now_bkk().date()
    cloud, skipped = {}, []
    for branch in sorted(importer.AUTO_BRANCHES):
        doc = read_r01_doc(importer, branch, ("data_json", "r01Version"))
        moment = version_time(doc.get("r01Version", ""))
        if not doc.get("data_json") or moment is None or moment.date() != today:
            skipped.append(branch)
            continue
        try:
            items = json.loads(doc["data_json"])
        except ValueError:
            raise AgentError(EXIT_GUARD, f"data_json ของ {branch}_r01 อ่านไม่ออก")
        cloud[branch] = (items, moment.replace(tzinfo=None))
    if not cloud:
        raise AgentError(EXIT_GUARD, "ยังไม่มี R01 ของวันนี้บน Firestore ให้เทียบ (บอทเดิมยังไม่รันหรือล้ม)")
    since = min(moment for _, moment in cloud.values()) - timedelta(hours=24)
    target, count, move_rows, finished = export_r01(cfg, importer, moves_since=since)
    branches, _ = importer.parse_file(str(target))
    moves = group_moves(importer, move_rows)
    until = finished.replace(tzinfo=None) + timedelta(minutes=1)
    results = {branch: r01_compare.compare_branch(items, branches.get(branch, []), moves.get(branch, {}), moment, until)
               for branch, (items, moment) in cloud.items()}
    cloud_times = {branch: moment for branch, (_, moment) in cloud.items()}
    report = cfg["out_dir"] / f"compare-r01-{datetime.now():%Y%m%d-%H%M%S}.txt"
    report.write_text(r01_compare.report_text(results, cloud_times) + "\n", encoding="utf-8-sig")
    code, notes = run_importer(cfg, True, cfg["r01_importer"], "auto-r01", extra=("--no-export",))
    attention = bool(skipped or code or any(r01_compare.needs_attention(r) for r in results.values()))
    lines = [f"{'⚠️' if attention else '✅'} Stock agent · เทียบ R01 · {host()}",
             f"MSSQL {count:,} แถว เทียบกับ R01 ของบอทเดิม ({min(cloud_times.values()):%H:%M})",
             *(r01_compare.branch_line(branch, result) for branch, result in results.items())]
    if skipped:
        lines.append(f"ข้าม (ยังไม่มี R01 ของวันนี้): {', '.join(skipped)}")
    lines.append(f"รายละเอียด: {report}")
    lines.append("ด่านของ auto-r01 (ซ้อม ไม่เขียน): " + ("ผ่าน" if code == 0 else f"ไม่ผ่าน (exit {code})"))
    send_notice(cfg, "\n".join(lines + (notes if code else [])))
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
    try:
        load_r01_importer(cfg)
        ok(f"บอท auto-r01: {cfg['r01_importer']}")
    except AgentError as e:
        fail(e.code, str(e))
    telegram_problem = notify.config_problem(cfg["telegram_token"], cfg["telegram_chat"])
    log(f"⚠️ Telegram: {telegram_problem}" if telegram_problem else "✅ ตั้งค่า Telegram แล้ว (ทดสอบด้วย notify-test)")
    if cfg["r05_copy_folder"]:
        if Path(cfg["r05_copy_folder"]).is_dir():
            ok(f"R05_COPY_FOLDER: {cfg['r05_copy_folder']} (r05 สำเร็จแล้วจะก๊อป {R05_CSV_NAME} ไปวางทับ)")
        else:
            fail(EXIT_CONFIG, f"R05_COPY_FOLDER ไม่พบโฟลเดอร์ {cfg['r05_copy_folder']}")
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
        probes = [(t, "1 AS ok") for t in dict.fromkeys(R05106_TABLES + R01102_TABLES)]
        probes += [(t, ", ".join(columns)) for t, columns in R01102_COLUMNS.items()]
        for table, columns in probes:
            perms_sql = "SELECT " + ", ".join(_PERM.format(table=table, action=a) for a in ("INSERT", "UPDATE", "DELETE"))
            try:
                db.select(connection, f"SELECT TOP (1) {columns} FROM {table}")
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
    r01 = commands.add_parser("r01", help="R01.102 (ยอดคงเหลือ)")
    mode = r01.add_mutually_exclusive_group()
    mode.add_argument("--compare", action="store_true", help="เทียบกับ R01 ที่บอทเดิมเขียนขึ้น Firestore ไม่เขียน")
    mode.add_argument("--dry-run", action="store_true", help="ให้ auto-r01 ตรวจด่าน ไม่เขียน")
    mode.add_argument("--late", action="store_true", help="เขียนแม้เลย 08:00 (IT ตัดสินใจเองเท่านั้น)")
    commands.add_parser("notify-test", help="ส่งข้อความทดสอบเข้า Telegram")
    args = parser.parse_args(argv)

    cfg = load_config()
    log(f"stock agent: {' '.join(sys.argv[1:] if argv is None else argv)} · {host()}")
    try:
        if args.command == "check":
            return check(cfg)
        if args.command == "notify-test":
            return notify_test(cfg)
        if args.command == "r01":
            return compare_r01(cfg) if args.compare else job_r01(cfg, args.dry_run, args.late)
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
    if args.command in ("r05", "r01"):
        report = args.command.upper()
        if args.compare:
            send_notice(cfg, f"❌ Stock agent · เทียบ {report} ไม่ได้ (exit {code}) · {host()}\n{message}")
        elif not args.dry_run:
            fallback = R01_FALLBACK if args.command == "r01" else FALLBACK
            send_notice(cfg, f"❌ Stock agent · {report} ล้ม (exit {code}) · {host()}\n{message}\n{fallback}")
    return code


if __name__ == "__main__":
    sys.exit(main())
