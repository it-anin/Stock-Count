# -*- coding: utf-8 -*-
"""บอท auto-adj ตัวจริง แต่ Supabase เป็นไฟล์ JSON: ใช้เป็น AUTO_ADJ_SCRIPT ในเทส Stock agent

⛔ ไม่ออกเครือข่าย: ทุกคำขอของบอทผ่าน sb_request ซึ่งถูกแทนที่ และ urlopen จะล้มทันที
   env: REAL_AUTO_ADJ = ไฟล์บอทจริง · FAKE_SUPABASE = JSON สถานะ (meta · tables · requests · fail)
        FAKE_ADJ_KEY = key ที่เซิร์ฟเวอร์จำลองยอมรับ · FAKE_ADJ_HOME = โฟลเดอร์ของสคริปต์ (ที่หา .env)
        FAKE_ADJ_WINDOW = วินาทีของด่าน "ไฟล์เพิ่งถูกแก้" ฝั่ง agent (บอทจริง 60)
"""
import importlib.util
import json
import os
import re
import sys
import urllib.request
from urllib.parse import parse_qs, urlsplit

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("real_auto_adj", os.environ["REAL_AUTO_ADJ"])
m = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(m)
m.SCRIPT_DIR = os.environ["FAKE_ADJ_HOME"]   # ห้ามอ่าน .env จริงข้างสคริปต์ของเครื่องที่รันเทส
m.STABILITY_WINDOW_S = float(os.environ.get("FAKE_ADJ_WINDOW", "0"))
for _kind in m.KINDS.values():
    _kind["min_rows"] = 1

# agent โหลดไฟล์นี้แทนบอทจริง จึงต้องมีชื่อเดียวกันครบ
globals().update({name: value for name, value in vars(m).items() if not name.startswith("_")})


def _no_network(*args, **kwargs):
    raise AssertionError("เทสห้ามออกเครือข่าย")


def sb_request(key, method, path, body=None, headers=None, timeout=120):  # noqa: F811
    with open(os.environ["FAKE_SUPABASE"], encoding="utf-8") as f:
        state = json.load(f)
    url = urlsplit(path)
    table = url.path.rsplit("/", 1)[-1]
    query = {k: v[0] for k, v in parse_qs(url.query).items()}
    state.setdefault("requests", []).append([method, table])
    status, reply_headers, payload = 200, {}, None
    try:
        if key != os.environ["FAKE_ADJ_KEY"]:
            raise m.SbError(f"HTTP 401 {method} {url.path}: Invalid API key")
        if [method, table] == state.get("fail"):
            raise m.SbError(f"HTTP 500 {method} {url.path}: statement timeout")
        if table == "adj_meta":
            meta = state.setdefault("meta", {})
            if method == "GET":
                kind = query["kind"].split("eq.", 1)[1]
                payload = [meta[kind]] if kind in meta else []
            elif method == "POST":
                meta[body["kind"]] = {**meta.get(body["kind"], {}), **body}
            elif method == "PATCH":
                meta[query["kind"].split("eq.", 1)[1]].update(body)
            else:
                raise AssertionError(f"{method} {path}")
        else:
            rows = state.setdefault("tables", {}).setdefault(table, [])
            gens = [int(g) for g in re.findall(r"\d+", query.get("gen", ""))]
            if method == "GET":
                reply_headers["Content-Range"] = f"0-0/{sum(1 for r in rows if r['gen'] in gens)}"
            elif method == "POST":
                rows.extend(body)
            elif method == "DELETE":
                keep = query["gen"].startswith("not.in.")
                state["tables"][table] = [r for r in rows if (r["gen"] in gens) == keep]
            else:
                raise AssertionError(f"{method} {path}")
    finally:
        with open(os.environ["FAKE_SUPABASE"], "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False)
    return status, reply_headers, payload


if __name__ == "__main__":
    urllib.request.urlopen = _no_network
    m.sb_request = sb_request
    m.STABILITY_WINDOW_S = 0   # ไฟล์ของ agent เพิ่งเขียนเสร็จเสมอ บอทจริงรอ 20 วินาที
    m.main()
