# -*- coding: utf-8 -*-
"""บอท auto-r16 ตัวจริง แต่ Firestore เป็นตัวจำลองในหน่วยความจำ (fake_firestore.py) ใช้กับเทส Stock agent

ใช้สองแบบ: เป็น AUTO_R16_SCRIPT ของ agent (ซ้อม --dry-run) หรือรันตรงให้บอทเผยแพร่จากไฟล์ของ agent
⛔ ไม่ออกเครือข่าย: ทุกคำขอของบอทผ่าน _request ซึ่งถูกแทนที่ · Telegram ปิด
   env: REAL_AUTO_R16 = ไฟล์บอทจริง · FAKE_R16_DOCS = JSON {id เอกสาร: ข้อมูล} ของ stock_sessions
        FAKE_R16_OUT = เขียนเอกสารหลังรัน · FAKE_R16_STABLE = วินาทีของด่าน "ไฟล์นิ่ง" (บอทจริง 60)
        FAKE_R16_NEW_HEADER = จำลองบอทรุ่นใหม่ที่ต้องการคอลัมน์เพิ่มในไฟล์ของ agent
"""
import importlib.util
import json
import os
import sys
from datetime import datetime, timezone

sys.dont_write_bytecode = True
os.environ["AUTO_R16_NOTIFY"] = "0"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fake_firestore import FakeFirestore  # noqa: E402

_spec = importlib.util.spec_from_file_location("real_auto_r16", os.environ["REAL_AUTO_R16"])
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)
if os.environ.get("FAKE_R16_STABLE"):
    m.STABLE_SECONDS = float(os.environ["FAKE_R16_STABLE"])

# agent โหลดไฟล์นี้แทนบอทจริง จึงต้องมีชื่อเดียวกันครบ
globals().update({name: value for name, value in vars(m).items() if not name.startswith("_")})
if os.environ.get("FAKE_R16_NEW_HEADER"):
    def header_problems(rows):  # noqa: F811
        return [f"ต้องมีคอลัมน์ {os.environ['FAKE_R16_NEW_HEADER']}"]


def _run():
    fake = FakeFirestore(m, datetime.now(timezone.utc))
    with open(os.environ["FAKE_R16_DOCS"], encoding="utf-8") as f:
        for doc_id, data in json.load(f).items():
            fake.put(f"stock_sessions/{doc_id}", data)
    m._request = fake.request
    try:
        m.main()
    finally:
        out = os.environ.get("FAKE_R16_OUT")
        if out:
            with open(out, "w", encoding="utf-8") as f:
                json.dump({"docs": {rel.split("/", 1)[1]: fake.plain(rel) for rel in fake.docs},
                           "writes": fake.writes}, f, ensure_ascii=False, default=str)


if __name__ == "__main__":
    _run()
