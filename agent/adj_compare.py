# -*- coding: utf-8 -*-
"""เทียบ LOT (R14.102) และราคา (R05.105) จาก MSSQL กับไฟล์ที่บอท BOT14102 / BOT05105 export (ใช้โดย adj --compare)

เทียบสิ่งที่ auto-adj อ่านได้จากแต่ละไฟล์ ไม่ได้เทียบทีละแถว: LOT + วันหมดอายุ และหน่วย + ราคาของแต่ละสินค้า
  moved    LOT นั้นมีเอกสารหลังบอท export (รับเข้าใหม่ หรือขายจนหมด)
  zero     ไฟล์ของบอทมี LOT นี้แต่ยอดเป็น 0 (agent ตัดยอด 0 ออก) = ตัวรายงานไม่ได้ซ่อนยอด 0 ต้องแก้ SQL
  unknown  อธิบายไม่ได้ ต้องมีคนดู
  price    หน่วยหรือราคาไม่ตรง (ฐานข้อมูลไม่บอกว่าใครแก้ราคาเมื่อไร จึงแยกให้ไม่ได้)
"""
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta

# กว่าบอทจะได้ไฟล์ R14.102 ใช้เวลาหลายนาที: นับเอกสารตั้งแต่ เวลาไฟล์บอท − MARGIN เป็น "หลังบอท export"
MARGIN = timedelta(minutes=10)

LABELS = {"unknown": "อธิบายไม่ได้", "zero": "LOT ยอดศูนย์ในไฟล์บอท", "price": "หน่วยหรือราคาไม่ตรง",
          "moved": "มีเอกสารหลังบอท export"}
MONTHS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")


def exp_key(text):
    """วันหมดอายุเป็น (ปี 2 หลัก, เดือน, วัน) · บอทบนบางเครื่อง export เป็น 31-Dec-27 แทน 31/12/2027"""
    match = re.fullmatch(r"(\d{1,2})[/-](\d{1,2}|[A-Za-z]{3})[/-](\d{4}|\d{2})", text)
    if not match:
        return text
    day, month, year = match.groups()
    if not month.isdigit():
        if month.upper() not in MONTHS:
            return text
        month = MONTHS.index(month.upper()) + 1
    return int(year) % 100, int(month), int(day)


def lot_key(sku, lot):
    """SQL Server เทียบ LOT โดยไม่สนตัวพิมพ์เล็กใหญ่และช่องว่างท้าย ใบขายกับใบรับจึงอาจเขียน LOT เดียวกันต่างกัน"""
    return str(sku).strip().upper(), str(lot).strip().upper()


def zero_lots(importer, rows):
    """LOT ในไฟล์ของบอทที่ทุกแถวมียอดเป็น 0 (rows รวมหัวตาราง)"""
    head = [importer.js_trim(h).upper() for h in rows[0]]
    if "CF_QUANTITY" not in head:
        return set()
    at = head.index("CF_QUANTITY")
    zero, stocked = set(), set()
    for r in rows[1:]:
        lot = lot_key(importer.col(r, importer.R14_COL_SKU), importer.col(r, importer.R14_COL_LOT))
        (stocked if importer.js_number(importer.js_strip_ws_commas(importer.col(r, at))) else zero).add(lot)
    return zero - stocked


def compare_lots(sql, bot, moved, zero):
    """sql/bot = ผลของ parse_lot_rows · moved/zero = ชุดของ lot_key"""
    a, b = ({(r["sku"], r["lot"]): r["exp"] for r in rows} for rows in (sql, bot))
    diffs = []
    for sku, lot in sorted(set(a) | set(b)):
        ours, theirs = a.get((sku, lot)), b.get((sku, lot))
        if ours is not None and theirs is not None and exp_key(ours) == exp_key(theirs):
            continue
        key = lot_key(sku, lot)
        why = "moved" if key in moved else "zero" if key in zero else "unknown"
        diffs.append({"sku": sku, "what": f"LOT {lot}", "sql": ours, "bot": theirs, "why": why})
    order_a, order_b = _lots_in_order(sql), _lots_in_order(bot)
    return {"sql": len(a), "bot": len(b), "unit": "LOT", "diffs": diffs,
            "reordered": sorted(s for s in set(order_a) & set(order_b) if order_a[s] != order_b[s]
                                and set(order_a[s]) == set(order_b[s]))}


def _lots_in_order(rows):
    lots = defaultdict(list)
    for r in rows:
        lots[r["sku"]].append(r["lot"])
    return lots


def compare_prices(sql, bot):
    """sql/bot = ผลของ parse_price_rows"""
    a, b = ({r["sku"]: f"{r['unit'] or '-'} ราคา {'-' if r['price'] is None else r['price']}" for r in rows}
            for rows in (sql, bot))
    return {"sql": len(a), "bot": len(b), "unit": "สินค้า", "reordered": [],
            "diffs": [{"sku": sku, "what": "ราคา", "sql": a.get(sku), "bot": b.get(sku), "why": "price"}
                      for sku in sorted(set(a) | set(b)) if a.get(sku) != b.get(sku)]}


def needs_attention(result):
    return any(d["why"] != "moved" for d in result["diffs"])


def summary_line(label, result):
    if not result["diffs"]:
        return f"{label}: ตรงกัน {result['sql']:,} {result['unit']}"
    why = Counter(d["why"] for d in result["diffs"])
    reasons = " · ".join(f"{LABELS[k]} {why[k]:,}" for k in LABELS if why[k])
    examples = list(dict.fromkeys(d["sku"] for d in result["diffs"] if d["why"] != "moved"))[:5]
    return (f"{label}: MSSQL {result['sql']:,} · บอท {result['bot']:,} {result['unit']} · ต่าง: {reasons}"
            + (f" · ดู {', '.join(examples)}" if examples else ""))


def report_text(results, bot_files):
    """ไฟล์รายละเอียด · results = {ชื่อ: ผลเทียบ} · bot_files = {ชื่อ: (path, เวลาแก้ไข)}"""
    lines = [f"เทียบ LOT และราคาจาก MSSQL กับไฟล์ของบอท · {datetime.now():%d/%m/%Y %H:%M}"]
    for label, result in results.items():
        path, mtime = bot_files[label]
        lines += ["", f"{summary_line(label, result)} ({path.name} {mtime:%d/%m %H:%M})"]
        if result["reordered"]:
            lines.append(f"  ลำดับ LOT ต่างแต่ LOT ครบเท่ากัน {len(result['reordered'])} สินค้า (มีผลแค่ลำดับในช่องเลือก LOT): "
                         + ", ".join(result["reordered"][:20]))
        for d in sorted(result["diffs"], key=lambda d: list(LABELS).index(d["why"])):
            lines.append(f"  [{LABELS[d['why']]}] {d['sku']} {d['what']} · MSSQL {d['sql'] or 'ไม่มี'} "
                         f"· บอท {d['bot'] or 'ไม่มี'}")
    return "\n".join(lines)
