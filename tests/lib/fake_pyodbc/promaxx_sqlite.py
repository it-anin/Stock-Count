# -*- coding: utf-8 -*-
"""ฐานข้อมูล ProMaxx จำลองด้วย SQLite สำหรับเทสคำสั่ง adj ของ Stock agent (ข้อมูลสมมติทั้งหมด)

รัน SQL จริงสองชุดกับข้อมูลเดียวกัน: ของ agent (ผ่าน pyodbc จำลอง) และรายงานต้นฉบับจาก .REP (promaxx-reports/)
แปลงเฉพาะฟังก์ชันที่ SQLite ไม่มี ส่วน JOIN / WHERE / ยอดคงเหลือ รันตามตัวอักษร

    python promaxx_sqlite.py <job.json>   job = {"db": ไฟล์ฐานข้อมูล, "world": ข้อมูล, "bot": โฟลเดอร์ (ไม่บังคับ), "exp": รูปแบบวันที่}
                                          สร้างฐานข้อมูล และ export ไฟล์แบบที่บอทเดิมทำ
"""
import csv
import json
import os
import random
import re
import sqlite3
import sys
from datetime import date, datetime
from decimal import Decimal

REPORTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "promaxx-reports")

# ตัวกรองที่บอทเลือกในหน้ารายงานก่อนกด export (ProMaxx แทนที่ <filter> ด้วยเงื่อนไขพวกนี้)
BOT_FILTER = {
    "R14.102": " AND TRANS.SYSBRANCHID IN (0, 4, 5) AND TRANS.TRANDATE >= '2023-01-01 00:00:00'"
               " AND TRANS.TRANDATE <= '2099-12-31 23:59:59'",
    "R05.105": "",
}
BOT_FILES = {"R14.102": "ADJ_R14.102.CSV", "R05.105": "ADJ_R05105.CSV"}

# คอลัมน์ข้อความเทียบแบบ SQL Server: ไม่สนตัวพิมพ์เล็กใหญ่และช่องว่างท้าย
TEXT = "TEXT COLLATE MSSQL"
GROUPS = ", ".join(f"SYSITEMGROUPL{n}ID INTEGER" for n in range(1, 6))
SCHEMA = {
    "TRANS": "SYSTRANNO INTEGER, TRANDATE TEXT, SYSVOUCHERID INTEGER, SYSBRANCHID INTEGER, SYSWAREHOUSEID INTEGER, "
             "FCANCEL INTEGER, FAPPROVE INTEGER, FTaxInvoiceReplacement INTEGER, FVoidTaxInvoice INTEGER, DATEAPPROVE TEXT",
    "TRANDETAILITEM": f"SYSTRANNO INTEGER, SYSITEMID INTEGER, BASEQUANTITY NUMERIC, FPROCESS INTEGER, LOTNO {TEXT}, "
                      "EXPIREDATE TEXT, PRICE NUMERIC",
    "VOUCHER": "SYSVOUCHERID INTEGER, FSTOCKMAIN INTEGER",
    "ITEMS": f"SYSITEMID INTEGER, ITEMID {TEXT}, ITEMNAME TEXT, FUSED INTEGER, FShowOnReport INTEGER, "
             f"FONEPRICEALLBRANCH INTEGER, ORDINARY INTEGER, {GROUPS}",
    "BRANCH": "SYSBRANCHID INTEGER, NAME TEXT",
    "WAREHOUSE": "SYSWAREHOUSEID INTEGER, SYSBRANCHID INTEGER, NAME TEXT",
    "ITEMUNIT": "SYSITEMID INTEGER, SYSUNITID INTEGER, MULTIPLE INTEGER, BASEMULTIPLE NUMERIC, BOTTOMPRICE NUMERIC, "
                "TOPPRICE NUMERIC",
    "UNITNAME": "SYSUNITID INTEGER, UNITNAME TEXT",
    "ITEMPRICELEVEL": "SYSITEMID INTEGER, SYSUNITID INTEGER, LEVELNO INTEGER, PRICE NUMERIC, FMLPRICE TEXT, "
                      "FMLDISCOUNT TEXT, FMLDISCOUNTITEM TEXT, COMMENTS TEXT",
    "ITEMPRICELEVELONBRANCH": "SYSBRANCHID INTEGER, SYSITEMID INTEGER, SYSUNITID INTEGER, LEVELNO INTEGER, PRICE NUMERIC, "
                              "FMLPRICE TEXT",
    "COMPANY": "NAME TEXT, WORKSYSBRANCHID INTEGER",
    **{f"ITEMGROUPL{n}": f"{GROUPS}, GROUPNAME TEXT, ORDINARY INTEGER" for n in range(1, 6)},
}
VOUCHER_OF = {1: 1, -1: 2, 0: 3}                                # FSTOCKMAIN → SYSVOUCHERID
WAREHOUSES = ((0, 0), (0, 1), (1, 0), (4, 0), (5, 0))           # (สาขา, คลัง) · สาขา 1 = สาขาที่บอทไม่ได้เลือก


def connect(path):
    conn = sqlite3.connect(path)

    def compare(a, b):
        a, b = a.rstrip(" ").upper(), b.rstrip(" ").upper()
        return (a > b) - (a < b)
    conn.create_collation("MSSQL", compare)
    conn.create_function("LEN", 1, lambda s: None if s is None else len(str(s).rstrip(" ")))
    return conn


def translate(sql):
    sql = re.sub(r"CAST\(([\w.]+) AS datetime\)", r"\1", sql)
    sql = re.sub(r"CONVERT\(varchar\(10\), ([\w.]+), 120\)", r"substr(\1, 1, 10)", sql)
    return re.sub(r"CONVERT\(datetime, '([\d-]+)T([\d:]+)', 126\)", r"'\1 \2'", sql)


def run(conn, sql):
    cursor = conn.execute(translate(sql))
    return [d[0] for d in cursor.description], cursor.fetchall()


def query(path, sql):
    """ผลแบบเดียวกับที่ pyodbc คืนจาก SQL Server"""
    kinds = {"TRANDATE": datetime.fromisoformat, "CF_QUANTITY": lambda v: Decimal(str(v)).quantize(Decimal("0.0001")),
             "CF_BASEMULTIPLE": lambda v: Decimal(str(v))}
    conn = connect(path)
    try:
        columns, rows = run(conn, sql)
    finally:
        conn.close()
    convert = [kinds.get(c, lambda v: v) for c in columns]
    return columns, [[None if v is None else f(v) for f, v in zip(convert, row)] for row in rows]


# ── สร้างข้อมูล ──────────────────────────────────────────────────────────────

def build(path, world):
    """world = {"items": [{sku, units: [[หน่วย, ตัวคูณ, {ระดับราคา: สูตรราคา}]], used, show, group}],
                "docs": [{at, io: 1|-1|0, b: สาขา, wh: คลัง, lines: [[sku, lot, exp, จำนวน, fprocess]], approved, approvedAt,
                          cancel, void, replaced}]}"""
    if path != ":memory:" and os.path.exists(path):
        os.remove(path)
    conn = connect(path)
    for table, columns in SCHEMA.items():
        conn.execute(f"CREATE TABLE {table} ({columns})")

    def insert(table, values):
        conn.execute(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", list(values.values()))

    insert("COMPANY", {"NAME": "บริษัทสมมติ", "WORKSYSBRANCHID": 0})
    for stock, voucher in VOUCHER_OF.items():
        insert("VOUCHER", {"SYSVOUCHERID": voucher, "FSTOCKMAIN": stock})
    for branch in sorted({b for b, _ in WAREHOUSES}):
        insert("BRANCH", {"SYSBRANCHID": branch, "NAME": f"สาขาสมมติ {branch}"})
    for branch, warehouse in WAREHOUSES:
        insert("WAREHOUSE", {"SYSWAREHOUSEID": warehouse, "SYSBRANCHID": branch, "NAME": f"คลังสมมติ {branch}/{warehouse}"})
    items, units = {}, {}
    for item in world["items"]:
        items[item["sku"]] = sys_id = len(items) + 1
        group = item.get("group", 1)
        groups = {f"SYSITEMGROUPL{n}ID": group if n == 1 else 1 for n in range(1, 6)}
        insert("ITEMS", {"SYSITEMID": sys_id, "ITEMID": item["sku"], "ITEMNAME": f"สินค้าสมมติ {item['sku']}",
                         "FUSED": item.get("used", 1), "FShowOnReport": item.get("show", 1), "FONEPRICEALLBRANCH": 1,
                         "ORDINARY": sys_id, **groups})
        for name, multiple, levels in item.get("units", []):
            if name not in units:
                units[name] = len(units) + 1
                insert("UNITNAME", {"SYSUNITID": units[name], "UNITNAME": name})
            insert("ITEMUNIT", {"SYSITEMID": sys_id, "SYSUNITID": units[name], "MULTIPLE": multiple, "BASEMULTIPLE": multiple})
            for level, formula in levels.items():
                insert("ITEMPRICELEVEL", {"SYSITEMID": sys_id, "SYSUNITID": units[name], "LEVELNO": int(level), "PRICE": 1,
                                          "FMLPRICE": formula})
    for group in sorted({item.get("group", 1) for item in world["items"]}):
        insert("ITEMGROUPL1", {"SYSITEMGROUPL1ID": group, "GROUPNAME": f"หมวด {group}", "ORDINARY": 100 - group})
    for number, doc in enumerate(world["docs"], 1):
        insert("TRANS", {"SYSTRANNO": number, "TRANDATE": doc["at"], "SYSVOUCHERID": VOUCHER_OF[doc["io"]],
                         "SYSBRANCHID": doc["b"], "SYSWAREHOUSEID": doc["wh"], "FCANCEL": doc.get("cancel", 0),
                         "FAPPROVE": doc.get("approved", 1), "FTaxInvoiceReplacement": doc.get("replaced", 0),
                         "FVoidTaxInvoice": doc.get("void", 0), "DATEAPPROVE": doc.get("approvedAt")})
        for sku, lot, exp, qty, *process in doc["lines"]:
            insert("TRANDETAILITEM", {"SYSTRANNO": number, "SYSITEMID": items[sku], "BASEQUANTITY": qty,
                                      "FPROCESS": process[0] if process else 1, "LOTNO": lot,
                                      "EXPIREDATE": f"{exp} 00:00:00" if exp else None, "PRICE": 1})
    conn.commit()
    return conn


def random_world(seed):
    """ข้อมูลสุ่มที่ครอบทุกเงื่อนไขของรายงาน: LOT ขายหมด · ใบยกเลิก · ยังไม่อนุมัติ · ใบกำกับถูกแทน · LOT ว่าง · ไม่มีวันหมดอายุ"""
    r = random.Random(seed)

    def often(value, other, odds=8):
        return other if r.randrange(odds) == 0 else value

    items = [{"sku": sku, "group": r.randint(1, 3), "used": used, "show": show,
              "units": [["กล่อง", 100, {str(n): r.choice(["1,250.50", "950", ""]) for n in range(6) if r.random() < .8}],
                        ["เม็ด", 1, {str(n): r.choice(["12.5", "9", "0,10%", " 7.25 "]) for n in range(6) if r.random() < .8}],
                        ["แผง", 10, {"4": "99"}]][:r.randint(1, 3)]}
             for sku, used, show in [("S-03", 1, 1), ("S-01", 1, 1), ("s-02", 1, 1), ("S-04", 0, 1), ("S-05", 1, 0),
                                     ("DEPOSIT", 1, 1), ("S-06", 1, 1)]]
    lots = ["L1", "L2", "l1", "L1 ", "ก1", "", "9A"]
    exps = ["2027-12-31", "2026-02-05", "2030-11-01", None, "1999-01-01"]
    docs = []
    for _ in range(140):
        branch, warehouse = r.choice(WAREHOUSES + ((4, 1),))    # (4, 1) ไม่มีในตาราง WAREHOUSE
        docs.append({"at": f"{r.choice([2021, 2022, 2023, 2025, 2026])}-{r.randint(1, 12):02d}-{r.randint(1, 28):02d} "
                           f"{r.randint(0, 23):02d}:{r.randint(0, 59):02d}:00",
                     "io": r.choice([1, 1, -1, -1, 0]), "b": branch, "wh": warehouse, "approved": often(1, 0),
                     "cancel": often(0, 1), "void": often(0, 1), "replaced": often(0, 1),
                     "lines": [[r.choice(items[:4] + items[6:])["sku"], r.choice(lots), r.choice(exps), r.choice([1, 1, 2]),
                                often(1, 0)] for _ in range(r.randint(1, 3))]})
    return {"items": items, "docs": docs}


# ── รายงานต้นฉบับ แบบที่บอทเดิม export ─────────────────────────────────────────

def report(conn, name):
    """(หัวคอลัมน์, แถวตามลำดับในไฟล์, จำนวนแถวที่ตัวรายงานซ่อนเพราะยอดเป็น 0)"""
    with open(os.path.join(REPORTS, f"{name}.sql"), encoding="utf-8") as f:
        sql = re.sub(r"<filter>.*?</filter>", lambda _: BOT_FILTER[name], f.read())
    columns, rows = run(conn, sql)
    at = {c: i for i, c in enumerate(columns)}

    def key(names):
        return lambda row: tuple((0,) if row[at[n]] is None else (1, row[at[n]]) for n in names)
    levels = [f"CF_SYSITEMGROUPL{n}ID" for n in range(1, 6)]
    if name == "R05.105":
        return columns, sorted(rows, key=key([f"CF_ITEMGROUPL{n}_ORDINARY" for n in range(1, 6)]
                                             + ["CF_ITEMID", "CF_BASEMULTIPLE", "CF_LEVELNO"])), 0
    # datawindow: sort=สาขา คลัง วันหมดอายุ LOT หมวด รหัส · filter="compute_12 <> 0" (ยอดคงเหลือของกลุ่ม)
    rows.sort(key=key(["CF_SYSBRANCHID", "CF_SYSWAREHOUSEID", "EXPIREDATE", "CF_LOTNO", *levels, "CF_ITEMID"]))
    shown = [row for row in rows if row[at["CF_QUANTITY"]]]
    return columns, shown, len(rows) - len(shown)


def _bot_date(value, style):
    day = date.fromisoformat(value[:10])
    text = f"{day:%d-%b-%y}" if style == "mon" else f"{day.day}/{day.month}/{day.year}"
    return text + (value[10:] if len(value) > 10 and value[11:] != "00:00:00" else "")


def bot_export(conn, folder, exp="mon"):
    """เขียนไฟล์แบบ BOT14102/BOT05105 · exp: mon = 31-Dec-27 (BIGYAMAINPC) · dmy = 31/12/2027 (เครื่องอื่น)"""
    for name, filename in BOT_FILES.items():
        columns, rows, _ = report(conn, name)
        dates = [i for i, c in enumerate(columns) if c in ("TRANDATE", "EXPIREDATE")]
        with open(os.path.join(folder, filename), "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f, lineterminator="\r\n")
            writer.writerow(columns)
            for row in rows:
                writer.writerow(["" if v is None else _bot_date(v, exp) if i in dates else v for i, v in enumerate(row)])


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8") as job_file:
        job = json.load(job_file)
    connection = build(job["db"], job["world"])
    if job.get("bot"):
        bot_export(connection, job["bot"], job.get("exp", "mon"))
    connection.close()
