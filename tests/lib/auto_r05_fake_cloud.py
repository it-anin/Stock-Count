# -*- coding: utf-8 -*-
"""บอท auto-r05 ตัวจริง แต่ Firestore เป็นของจำลอง: ใช้เป็น AUTO_R05_SCRIPT ในเทส Stock agent

⛔ ตอนรันเป็นบอท ทุกจุดที่ออกเครือข่ายถูกแทนที่ และ urlopen จะล้มทันที (กันเทสเขียน Firestore จริง)
   env: REAL_AUTO_R05 = ไฟล์บอทจริง · FAKE_CLOUD = JSON สถานะ cloud จำลอง
"""
import importlib.util
import json
import os
import sys
import urllib.request

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("real_auto_r05", os.environ["REAL_AUTO_R05"])
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)

# agent โหลดไฟล์นี้เพื่อใช้ฟังก์ชันอ่านไฟล์ของบอทจริง (ไม่ใช้ส่วนที่แตะ cloud)
parse_file, serialize_r05, header_problems = m.parse_file, m.serialize_r05, m.header_problems
STATUS_DOC_ID = m.STATUS_DOC_ID


def _state():
    with open(os.environ["FAKE_CLOUD"], encoding="utf-8") as f:
        return json.load(f)


def _save(state):
    with open(os.environ["FAKE_CLOUD"], "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False)


def read_cloud():
    return _state().get("doc")


def write_cloud(data_json, row_count):
    state = _state()
    state.setdefault("writes", []).append({"row_count": row_count})
    state["doc"] = {"data_json": data_json, "format": m.R05_CLOUD_FORMAT,
                    "row_count": row_count, "updated_at": "fake"}
    _save(state)


def write_status(result, row_count, src_path):
    state = _state()
    state.setdefault("status", []).append(result)
    _save(state)


def _no_network(*args, **kwargs):
    raise AssertionError("เทสห้ามออกเครือข่าย")


if __name__ == "__main__":
    m.read_cloud, m.write_cloud, m.write_status = read_cloud, write_cloud, write_status
    urllib.request.urlopen = _no_network
    m.PROJECT_ID = "demo-never-used"
    m.MIN_ROWS = 1
    m.BACKUP_DIR = os.path.join(os.path.dirname(os.environ["FAKE_CLOUD"]), "backup")
    m.main()
