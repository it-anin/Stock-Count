# -*- coding: utf-8 -*-
"""บอท auto-r01 ตัวจริง แต่ Firestore เป็นเซิร์ฟเวอร์ในเครื่อง: ใช้เป็น AUTO_R01_SCRIPT ในเทส Stock agent

⛔ คำขอไป firestore.googleapis.com ถูกส่งต่อไป FAKE_FIRESTORE · ที่อื่น (นอก 127.0.0.1) ล้มทันที
⛔ ขั้นคลิก ProMaxx ของบอทถูกปิด: ถ้า agent ลืมส่ง --no-export เทสจะล้ม
   env: REAL_AUTO_R01 = ไฟล์บอทจริง · FAKE_FIRESTORE = http://127.0.0.1:พอร์ต · FAKE_R01_MIN_ROWS
"""
import importlib.util
import os
import sys
import urllib.request

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("real_auto_r01", os.environ["REAL_AUTO_R01"])
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)

# agent โหลดไฟล์นี้แทนบอทจริง จึงต้องมีของที่ agent ใช้ครบ
parse_file, norm, _rest_doc_url = m.parse_file, m.norm, m._rest_doc_url
AUTO_BRANCHES, BRANCH_MAP, FLAGS_BOOL = m.AUTO_BRANCHES, m.BRANCH_MAP, m.FLAGS_BOOL
COL_BRANCH, COL_SKU, COL_NAME, COL_QTY, COL_CAT = m.COL_BRANCH, m.COL_SKU, m.COL_NAME, m.COL_QTY, m.COL_CAT

_real_urlopen = urllib.request.urlopen
_FIRESTORE = "https://firestore.googleapis.com/"


def _redirect(request, *args, **kwargs):
    is_request = isinstance(request, urllib.request.Request)
    url = request.full_url if is_request else request
    if url.startswith(_FIRESTORE):
        url = os.environ["FAKE_FIRESTORE"] + "/" + url[len(_FIRESTORE):]
        request = (urllib.request.Request(url, data=request.data, headers=dict(request.header_items()),
                                          method=request.get_method()) if is_request else url)
    elif not url.startswith("http://127.0.0.1:"):   # Telegram จำลองในเครื่อง
        raise AssertionError("เทสห้ามออกเครือข่าย: " + url.split("?")[0])
    return _real_urlopen(request, *args, **kwargs)


urllib.request.urlopen = _redirect


def _no_export(argv):
    raise AssertionError("เทสห้ามคลิก ProMaxx (ต้องส่ง --no-export)")


if __name__ == "__main__":
    m.run_export_step = _no_export
    m.MIN_ROWS_PER_BRANCH = int(os.environ.get("FAKE_R01_MIN_ROWS", "1"))
    m.main()
