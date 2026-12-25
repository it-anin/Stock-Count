# -*- coding: utf-8 -*-
"""ส่งข้อความเข้า Telegram (ตัด/ลองซ้ำแบบเดียวกับ auto-r16)

⛔ token ห้ามหลุดลง log หรือข้อความ: เหตุผลที่ส่งไม่สำเร็จเป็นแค่ 'HTTP nnn' หรือชื่อชนิด error
   (ข้อความของ exception อาจมี URL ซึ่งมี token อยู่)
ส่งไม่ได้ = คืน (False, เหตุผล) ห้ามโยน exception เพราะต้องไม่ทำให้งานหลักล้ม
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request

TIMEOUT_SECONDS = 10       # ต่อคำขอ
TOTAL_SECONDS = 30         # เพดานรวม (กัน DNS/เครือข่ายค้าง)
RETRY_WAIT_SECONDS = 1.5
MAX_CHARS = 3500


def config_problem(token, chat_id):
    """ปัญหาของค่าที่ตั้งไว้ (ว่าง = ใช้ได้) ห้ามใส่ค่าจริงลงข้อความ"""
    if not token or not chat_id:
        return "ยังไม่ได้ตั้ง TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID ใน .env"
    if not re.fullmatch(r"[0-9]{5,}:[A-Za-z0-9_-]{30,}", token):
        return "TELEGRAM_BOT_TOKEN รูปแบบไม่ถูก"
    if not re.fullmatch(r"-?[0-9]{3,}|@[A-Za-z0-9_]{4,}", chat_id):
        return "TELEGRAM_CHAT_ID รูปแบบไม่ถูก"
    return ""


def _post(token, chat_id, text):
    base = (os.environ.get("STOCK_AGENT_TELEGRAM_BASE") or "https://api.telegram.org").rstrip("/")   # เปลี่ยนเฉพาะในเทส
    body = json.dumps({"chat_id": chat_id, "text": text, "disable_web_page_preview": True}).encode("utf-8")
    request = urllib.request.Request(f"{base}/bot{token}/sendMessage", data=body, method="POST",
                                     headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            payload = json.loads(response.read().decode("utf-8", "replace") or "{}")
        return (True, "") if payload.get("ok") is True else (False, "Telegram ตอบ ok=false")
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code}"
    except Exception as e:
        return False, type(e).__name__


def send(token, chat_id, text):
    """ส่งข้อความ คืน (ok, เหตุผลสั้น) · ลองซ้ำ 1 ครั้งเฉพาะกรณีที่ลองใหม่แล้วอาจผ่าน (เครือข่าย, 5xx, 429)"""
    result = {}

    def work():
        ok, reason = _post(token, chat_id, text[:MAX_CHARS])
        if not ok and not (reason.startswith("HTTP 4") and reason != "HTTP 429"):
            time.sleep(RETRY_WAIT_SECONDS)
            ok, reason = _post(token, chat_id, text[:MAX_CHARS])
        result["value"] = (ok, reason)

    worker = threading.Thread(target=work, daemon=True)
    worker.start()
    worker.join(TOTAL_SECONDS)
    if worker.is_alive():
        return False, f"เกิน {TOTAL_SECONDS} วินาที"
    return result.get("value", (False, "ไม่ทราบสาเหตุ"))
