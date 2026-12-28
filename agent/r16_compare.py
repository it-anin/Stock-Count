# -*- coding: utf-8 -*-
"""เทียบไฟล์ R16 ที่ agent ดึงจาก MSSQL กับไฟล์ที่บอท BOT16104 / BOT16103 export (ใช้โดย r16 --compare)

เทียบเฉพาะช่องที่ auto-r16 อ่าน · ความต่างที่เกิดจากเวลาต้องอธิบายได้:
  after      บันทึกหลังบอท export
  approved   อนุมัติหลังบอท export: ProMaxx ลบใบรออนุมัติแล้วออกใบใหม่ (เลขใหม่ · TRANDATE เดิม · บวกสต็อกแล้ว)
  cancelled  บิลถูกยกเลิกหลังบอท export (FCANCEL 0 → 1)
  unknown    อธิบายไม่ได้ ต้องมีคนดู
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta

# บอทใช้เวลา export หลายวินาที ใบที่บันทึกช่วงนั้นอาจไม่อยู่ในไฟล์: นับตั้งแต่ เวลาไฟล์บอท − MARGIN เป็น "หลังบอท export"
MARGIN = timedelta(minutes=3)

LABELS = {"after": "บันทึกหลังบอท export", "approved": "อนุมัติหลังบอท export",
          "cancelled": "ยกเลิกบิลหลังบอท export", "unknown": "อธิบายไม่ได้"}


def _field(row, i):
    return row[i].strip() if 0 <= i < len(row) else ""


def _number(text):
    try:
        return float(text.replace(",", ""))
    except ValueError:
        return text


def _minute(moment):
    """เทียบเวลาระดับนาที (กันกรณีรายงานของบอทไม่แสดงวินาที · เลขที่เอกสารแยกใบอยู่แล้ว)"""
    return moment.replace(second=0, microsecond=0) if moment else None


def _when(importer, text):
    return importer.parse_tran_date(importer.normalize_tran_date(text))


def parse_movements(importer, rows):
    """แถวของ R16.104 / R16.103 (รวมหัวตาราง) → dict ตามช่องที่ auto-r16 อ่าน"""
    if not rows:
        return []
    date_at, stock_at = importer.tran_date_col(rows[0]), importer.stock_main_col(rows[0])
    out = []
    for r in rows[1:]:
        if not r:
            continue
        text = _field(r, date_at)
        out.append({"branch": _field(r, importer.COL_BRANCH), "warehouse": _field(r, importer.COL_WAREHOUSE),
                    "tranno": _field(r, importer.COL_TRANNO).upper(), "time": _when(importer, text), "raw_time": text,
                    "barcode": _field(r, importer.COL_BARCODE), "sku": _field(r, importer.COL_SKU),
                    "qty": _number(_field(r, importer.COL_QTY)), "cancel": _field(r, importer.COL_CANCEL) == "1",
                    "stock": _number(_field(r, stock_at)), "name": _field(r, importer.COL_NAME)})
    return out


def parse_pending(importer, rows):
    """แถวของ R04.166 (รวมหัวตาราง) → ใบรออนุมัติ (ข้ามใบยกเลิกแบบเดียวกับ auto-r16)"""
    if not rows:
        return []
    head = [h.strip().upper() for h in rows[0]]
    at = {name: head.index(name) if name in head else -1 for name in ("SYSBRANCHID", "FCANCEL", "TRANDATE")}
    out = []
    for r in rows[1:]:
        tranno = _field(r, importer.PENDING_COL_TRANNO).upper() if r else ""
        if not tranno or _field(r, at["FCANCEL"]) == "1":
            continue
        text = _field(r, at["TRANDATE"])
        out.append({"branch": _field(r, at["SYSBRANCHID"]), "tranno": tranno,
                    "time": _when(importer, text), "raw_time": text})
    return out


def _same_row(x):
    return (x["branch"], x["warehouse"], x["tranno"], _minute(x["time"]), x["barcode"], x["sku"],
            x["qty"], x["cancel"], x["stock"], x["name"])


def _missing(items, others, key):
    """รายการใน items ที่ไม่มีคู่ใน others (นับจำนวนซ้ำด้วย)"""
    available = Counter(map(key, others))
    left = []
    for x in items:
        k = key(x)
        if available[k]:
            available[k] -= 1
        else:
            left.append(dict(x))
    return left


def _pair(only_bot, only_sql, why, bot_ok, sql_ok, key):
    """จับคู่แถวที่หายจากฝั่ง SQL กับแถวใหม่ฝั่ง SQL ที่เป็นรายการเดียวกัน (หนึ่งต่อหนึ่ง)"""
    candidates = defaultdict(list)
    for x in only_sql:
        if sql_ok(x) and not x.get("paired"):
            candidates[key(x)].append(x)
    for b in only_bot:
        group = candidates.get(key(b)) if "why" not in b and bot_ok(b) else None
        if group:
            x = group.pop(0)
            x["paired"] = b["paired"] = True
            x["why"] = b["why"] = why


def compare_movements(importer, sql_rows, bot_rows, since, approved_at):
    """since = เวลาไฟล์บอท − MARGIN (เวลาไทยแบบไม่มี timezone) · approved_at = {(SYSBRANCHID, เลขที่): เวลาอนุมัติ}"""
    sql, bot = parse_movements(importer, sql_rows), parse_movements(importer, bot_rows)
    only_sql, only_bot = _missing(sql, bot, _same_row), _missing(bot, sql, _same_row)

    def approved_later(x):
        approved = approved_at.get((x["branch"], x["tranno"]))
        return approved is not None and approved >= since

    _pair(only_bot, only_sql, "cancelled", lambda b: not b["cancel"], lambda x: x["cancel"],
          lambda x: (x["branch"], x["warehouse"], x["tranno"], _minute(x["time"]), x["barcode"], x["sku"], x["qty"]))
    # ใบรออนุมัติ (ไม่บวกสต็อก) ที่ถูกอนุมัติ: ใบใหม่เลขใหม่ บวกสต็อกแล้ว TRANDATE และรายการเดิม
    _pair(only_bot, only_sql, "approved", lambda b: b["stock"] == 0, lambda x: approved_later(x) and x["stock"] == 1,
          lambda x: (x["branch"], x["warehouse"], _minute(x["time"]), x["barcode"], x["sku"], x["qty"]))
    for x in only_sql:
        if "why" not in x:   # ใบที่เพิ่งบันทึกก็มีเวลาอนุมัติได้ จึงดูเวลาบันทึกก่อน
            x["why"] = ("after" if x["time"] is not None and x["time"] >= since
                        else "approved" if approved_later(x) else "unknown")
    for b in only_bot:
        b.setdefault("why", "unknown")
    return {"sql": len(sql), "bot": len(bot), "only_sql": only_sql, "only_bot": only_bot}


def compare_pending(importer, sql_rows, bot_rows, since, receipts):
    """receipts = ผล compare_movements ของ R16.103 (ใช้รู้ว่าใบรออนุมัติใบไหนถูกอนุมัติหรือยกเลิกไปแล้ว)"""
    sql, bot = parse_pending(importer, sql_rows), parse_pending(importer, bot_rows)

    def doc(x):
        return (x["branch"], x["tranno"])

    have_sql, have_bot = {doc(x) for x in sql}, {doc(x) for x in bot}
    only_sql = [dict(x) for x in sql if doc(x) not in have_bot]
    only_bot = [dict(x) for x in bot if doc(x) not in have_sql]
    for x in only_sql:
        x["why"] = "after" if x["time"] is not None and x["time"] >= since else "unknown"
    gone = {doc(x): x["why"] for x in receipts["only_bot"] if x["why"] in ("approved", "cancelled")}
    for b in only_bot:
        b["why"] = gone.get(doc(b), "unknown")
    return {"sql": len(sql), "bot": len(bot), "only_sql": only_sql, "only_bot": only_bot}


def needs_attention(result):
    return any(x["why"] == "unknown" for x in result["only_sql"] + result["only_bot"])


def summary_line(label, result, unit):
    # คู่ที่เป็นเรื่องเดียวกัน (ยกเลิกบิล · อนุมัติแล้วออกใบใหม่) นับครั้งเดียวจากฝั่ง MSSQL
    different = result["only_sql"] + [x for x in result["only_bot"] if not x.get("paired")]
    if not different:
        return f"{label}: ตรงกัน {result['sql']:,} {unit}"
    why = Counter(x["why"] for x in different)
    reasons = " · ".join(f"{LABELS[k]} {why[k]}" for k in LABELS if why[k])
    return f"{label}: MSSQL {result['sql']:,} · บอท {result['bot']:,} {unit} · ต่าง: {reasons}"


def _describe(x):
    when = x["time"].strftime("%H:%M:%S") if x["time"] else x["raw_time"] or "-"
    if "barcode" not in x:   # R04.166
        return f"สาขา {x['branch']} {x['tranno']} {when}"
    qty = f"{x['qty']:g}" if isinstance(x["qty"], float) else x["qty"]
    stock = f"{x['stock']:g}" if isinstance(x["stock"], float) else x["stock"] or "-"
    return (f"สาขา {x['branch']} คลัง {x['warehouse']} {x['tranno']} {when} บาร์โค้ด {x['barcode']} "
            f"รหัส {x['sku']} จำนวน {qty} FSTOCKMAIN {stock}" + (" (ยกเลิก)" if x["cancel"] else ""))


def report_text(results, bot_files):
    """results = {ชื่อไฟล์: ผลเทียบ} · bot_files = {ชื่อไฟล์: (path, เวลาแก้ไข)}"""
    lines = [f"เทียบ R16 จาก MSSQL กับไฟล์ของบอท · {datetime.now():%d/%m/%Y %H:%M}"]
    for label, result in results.items():
        path, mtime = bot_files[label]
        lines += ["", f"{label}: MSSQL {result['sql']:,} · บอท {result['bot']:,} ({path.name} {mtime:%d/%m %H:%M}) · "
                      f"มีเฉพาะ MSSQL {len(result['only_sql'])} · มีเฉพาะบอท {len(result['only_bot'])}"]
        for side, key in (("มีเฉพาะ MSSQL", "only_sql"), ("มีเฉพาะบอท", "only_bot")):
            lines += [f"  [{side} · {LABELS[x['why']]}] {_describe(x)}" for x in result[key]]
    return "\n".join(lines)
