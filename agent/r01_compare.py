# -*- coding: utf-8 -*-
"""เทียบยอด R01 ที่ดึงจาก MSSQL กับยอดที่บอทเดิมเขียนขึ้น Firestore (ช่วงทดลอง ไม่เขียนอะไร)

สองฝั่งดึงคนละเวลา ยอดต่างกันได้ตามปกติ จึงแยกด้วยรายการเคลื่อนไหวของ SKU นั้นว่า
  moved    ต่างเพราะมีใบที่เริ่มมีผลหลังบอทเดิมอัป (ผลรวมช่วงท้ายของรายการที่เรียงตามเวลาที่มีผล)
  future   ลงตัวเมื่อรวมเอกสารลงวันที่ล่วงหน้า = รายงานของ ProMaxx น่าจะกรอง "ถึงวันนี้"
  unknown  อธิบายไม่ได้ ต้องไล่ดู

เวลาที่มีผล = เวลาอนุมัติเมื่อหลังวันที่เอกสาร (CF_EFFECTIVE ของ R01102_MOVES_SQL): รายงานนับเฉพาะใบอนุมัติแล้ว
ใบลงวันที่ย้อนหลังแต่อนุมัติหลังบอทเดิมจึงเป็น moved (SRC 27/12/2026: ใบปรับปรุงลงวันที่ 26/12 อนุมัติ 08:53)
"""
from datetime import datetime, time, timedelta

MARGIN = timedelta(minutes=10)   # บอทเดิมรันรายงานก่อนเวลาที่อัปเล็กน้อย
KIND_TH = {"moved": "เคลื่อนไหวหลังบอทเดิม", "future": "เอกสารลงวันที่ล่วงหน้า", "unknown": "อธิบายไม่ได้"}


def same(a, b):
    return abs(a - b) < 1e-6


def _qty(item):
    return 0.0 if item is None else float(item["systemQty"])


def _num(value):
    return "-" if value is None else f"{value:g}"


def explain(diff, moves, t0, until):
    """diff = SQL − Firestore · moves = [(เวลาที่มีผล, จำนวน, เลขเอกสาร, วันที่เอกสาร)] เรียงตามเวลาที่มีผล
    t0 = เวลาที่บอทเดิมอัป · until = เวลาที่ดึงรายงานเสร็จ"""
    tomorrow = datetime.combine(t0.date() + timedelta(days=1), time())
    recent = [q for when, q, *_ in moves if t0 - MARGIN <= when <= until]
    sums = [0.0]
    for q in reversed(recent):
        sums.append(sums[-1] + q)
    if any(same(diff, s) for s in sums):
        return "moved"
    future = sum(q for when, q, *_ in moves if when >= tomorrow)
    if future and any(same(diff, s + future) for s in sums):
        return "future"
    return "unknown"


def compare_branch(cloud_items, sql_items, moves_by_sku, t0, until):
    """cloud_items/sql_items = รายการแบบ {colE, productName, systemQty, nc?} ที่ auto-r01 สร้าง"""
    old = {str(item.get("colE")): item for item in cloud_items}
    new = {str(item.get("colE")): item for item in sql_items}
    diffs = []
    for sku in sorted(set(old) | set(new)):
        a, b = old.get(sku), new.get(sku)
        diff = _qty(b) - _qty(a)
        if a is not None and b is not None and same(diff, 0):
            continue
        moves = moves_by_sku.get(sku, [])
        kind = explain(diff, moves, t0, until)
        if b is None:
            kind = "unknown"      # มีบน Firestore แต่รายงานไม่มีแล้ว เวลาที่ต่างกันอธิบายไม่ได้
        elif a is None and not any(t0 - MARGIN <= when <= until for when, *_ in moves):
            kind = "unknown"      # แถวใหม่ที่ไม่มีความเคลื่อนไหวรองรับ
        diffs.append({"sku": sku, "name": (b or a).get("productName", ""),
                      "cloud": None if a is None else _qty(a), "sql": None if b is None else _qty(b),
                      "diff": diff, "kind": kind, "moves": moves})
    both = sorted(set(old) & set(new))
    return {
        "cloud_rows": len(cloud_items),
        "sql_rows": len(sql_items),
        "diffs": diffs,
        "nc": [(s, old[s].get("nc"), new[s].get("nc")) for s in both if old[s].get("nc") != new[s].get("nc")],
        "names": [s for s in both if old[s].get("productName") != new[s].get("productName")],
        "same_order": [str(i.get("colE")) for i in cloud_items] == [str(i.get("colE")) for i in sql_items],
    }


def needs_attention(result):
    return bool(result["nc"] or any(d["kind"] != "moved" for d in result["diffs"]))


def branch_line(branch, result):
    """สรุปหนึ่งบรรทัดต่อสาขา (ลง Telegram)"""
    parts = [f"{branch} {result['sql_rows']:,}"]
    if not result["diffs"]:
        parts.append("ยอดตรง")
    else:
        counts = [f"{KIND_TH[k]} {n}" for k in KIND_TH
                  for n in [sum(1 for d in result["diffs"] if d["kind"] == k)] if n]
        parts.append(f"ยอดต่าง {len(result['diffs'])} ({' · '.join(counts)})")
        examples = [d["sku"] for d in result["diffs"] if d["kind"] != "moved"][:5]
        if examples:
            parts.append("ดู " + ", ".join(examples))
    if result["nc"]:
        parts.append(f"ธง nc ต่าง {len(result['nc'])}")
    return " · ".join(parts)


def report_text(results, cloud_times):
    """ไฟล์รายละเอียด · results = {สาขา: ผล compare_branch} · cloud_times = {สาขา: เวลาที่บอทเดิมอัป}"""
    lines = [f"เทียบ R01 จาก MSSQL กับ R01 บน Firestore · {datetime.now():%d/%m/%Y %H:%M}", ""]
    for branch, result in results.items():
        lines.append(f"[{branch}] บอทเดิมอัป {cloud_times[branch]:%H:%M %d/%m} · แถว SQL {result['sql_rows']:,} "
                     f"/ Firestore {result['cloud_rows']:,} · ยอดต่าง {len(result['diffs'])} · "
                     f"ธง nc ต่าง {len(result['nc'])} · ชื่อต่าง {len(result['names'])} · "
                     + ("ลำดับแถวตรงกัน" if result["same_order"] else "ลำดับแถวต่างกัน"))
        for d in sorted(result["diffs"], key=lambda d: (d["kind"] == "moved", d["sku"])):
            lines.append(f"  {KIND_TH[d['kind']]} · {d['sku']} {d['name']} · Firestore {_num(d['cloud'])} "
                         f"→ SQL {_num(d['sql'])} (ต่าง {d['diff']:+g})")
            for when, qty, number, dated in d["moves"][-10:]:
                note = "" if dated.date() == when.date() else f" (ลงวันที่ {dated:%d/%m})"
                lines.append(f"      {when:%d/%m %H:%M} {qty:+g} {number}{note}")
        for sku, before, after in result["nc"]:
            lines.append(f"  ธง nc ต่าง · {sku} · Firestore {before} → SQL {after}")
        if result["names"]:
            lines.append("  ชื่อสินค้าต่าง: " + ", ".join(result["names"][:20]))
        lines.append("")
    return "\n".join(lines)
