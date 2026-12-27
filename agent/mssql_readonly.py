# -*- coding: utf-8 -*-
"""ต่อ MSSQL ของ ProMaxx แบบอ่านอย่างเดียว

กันการเขียน 2 ชั้น
  1. บัญชี SQL stock_readonly (create_stock_readonly.sql) ได้สิทธิ์ SELECT เฉพาะตารางที่ใช้
     และอยู่ใน db_denydatawriter: ตัวป้องกันจริง
  2. assert_select_only() ในไฟล์นี้: กันโค้ดของเราส่งคำสั่งอื่นโดยพลาด (ไม่ใช่ความปลอดภัยหลัก)
"""
import re

DEFAULT_DRIVER = "ODBC Driver 17 for SQL Server"
DEFAULT_DATABASE = "MSMAXX"
LOGIN_TIMEOUT_SECONDS = 15
QUERY_TIMEOUT_SECONDS = 120


class DbError(Exception):
    """ต่อฐานข้อมูลหรือ query ไม่สำเร็จ"""


def split_sql(sql):
    """แยก SQL เป็นชิ้น (ชนิด, ข้อความ): code · string · name · comment · slash_comment

    ต้องแยกก่อนตัดคอมเมนต์หรือตรวจคำสั่ง ไม่งั้น '//' หรือคำว่า DELETE ที่อยู่ในข้อความ '...' จะถูกอ่านผิด
    """
    parts = []
    start = i = 0
    n = len(sql)
    while i < n:
        c, two = sql[i], sql[i:i + 2]
        if c in "'\"[":
            kind, close = ("string" if c == "'" else "name"), ("]" if c == "[" else c)
            j = i + 1
            while True:
                j = sql.find(close, j)
                if j < 0:
                    raise ValueError("เครื่องหมายคำพูดหรือวงเล็บเหลี่ยมใน SQL ปิดไม่ครบ")
                if sql[j + 1:j + 2] != close:   # '' หรือ ]] หมายถึงตัวอักษรนั้นเอง
                    break
                j += 2
            end = j + 1
        elif two in ("--", "//"):
            kind = "comment" if two == "--" else "slash_comment"
            end = sql.find("\n", i)
            end = n if end < 0 else end
        elif two == "/*":
            kind, depth, end = "comment", 1, i + 2
            while end < n and depth:
                if sql[end:end + 2] == "/*":
                    depth, end = depth + 1, end + 2
                elif sql[end:end + 2] == "*/":
                    depth, end = depth - 1, end + 2
                else:
                    end += 1
            if depth:
                raise ValueError("คอมเมนต์ /* */ ใน SQL ปิดไม่ครบ")
        else:
            i += 1
            continue
        if i > start:
            parts.append(("code", sql[start:i]))
        parts.append((kind, sql[i:end]))
        start = i = end
    if n > start:
        parts.append(("code", sql[start:n]))
    return parts


def prepare_report_sql(sql):
    """ทำให้ SQL ที่คัดจาก .REP รันบน SQL Server ได้

    ตัด <filter>...</filter> (ตัวกรองของโปรแกรมรายงาน) และคอมเมนต์แบบ // ของ PowerBuilder
    เพราะ SQL Server รู้จักแค่ -- กับ /* */
    """
    sql = re.sub(r"<filter>.*?</filter>", "", sql, flags=re.S)
    text = "".join(t for kind, t in split_sql(sql) if kind != "slash_comment")
    lines = [line.rstrip() for line in text.split("\n")]
    return "\n".join(line for line in lines if line).strip().rstrip(";").strip()


_FORBIDDEN = re.compile(
    r"\b(insert|update|delete|merge|drop|alter|create|truncate|exec|execute|grant|revoke|deny|backup|"
    r"restore|shutdown|dbcc|bulk|into|openrowset|openquery|opendatasource|declare|set|use|kill|"
    r"waitfor|reconfigure|xp_\w+|sp_\w+)\b",
    re.IGNORECASE)


def assert_select_only(sql):
    """ยอมเฉพาะคำสั่ง SELECT เดียว ผิดเงื่อนไข = ValueError"""
    parts = split_sql(sql)
    if any(kind == "slash_comment" for kind, _ in parts):
        raise ValueError("SQL มีคอมเมนต์ // ซึ่ง SQL Server ไม่รู้จัก ให้ผ่าน prepare_report_sql() ก่อน")
    replace = {"string": "''", "name": " x ", "comment": " "}
    code = "".join(replace.get(kind, text) for kind, text in parts).strip().rstrip(";").strip()
    if not re.match(r"select\b", code, re.IGNORECASE):
        raise ValueError("agent อนุญาตเฉพาะคำสั่งที่ขึ้นต้นด้วย SELECT")
    if ";" in code:
        raise ValueError("ห้ามมีหลายคำสั่ง (;)")
    found = _FORBIDDEN.search(code)
    if found:
        raise ValueError(f"ห้ามใช้คำว่า {found.group(0).upper()} ใน SQL ของ agent")


def _braced(value):
    """ค่าใน connection string ที่อาจมี ; หรือ } (เช่นรหัสผ่าน) ต้องครอบ {} และเขียน } ซ้อนสองตัว"""
    return "{" + str(value).replace("}", "}}") + "}"


def connection_string(cfg):
    for key in ("server", "database", "driver"):
        if any(ch in cfg[key] for ch in ";{}"):
            raise ValueError(f"ค่า MSSQL_{key.upper()} ห้ามมี ; {{ }}")
    return (f"DRIVER={{{cfg['driver']}}};SERVER={cfg['server']};DATABASE={cfg['database']};"
            f"UID={_braced(cfg['user'])};PWD={_braced(cfg['password'])};"
            "TrustServerCertificate=yes;APP=StockAgent;")


def _short(error, secret=""):
    text = " ".join(str(error).split())
    if secret:
        text = text.replace(secret, "***")
    return text[:300]


def load_pyodbc():
    try:
        import pyodbc
    except ImportError as e:
        raise DbError("ยังไม่ได้ติดตั้ง pyodbc ให้ Python ตัวนี้ (ดู agent/README.md)") from e
    return pyodbc


def connect(cfg):
    pyodbc = load_pyodbc()
    try:
        conn = pyodbc.connect(connection_string(cfg), autocommit=True, timeout=LOGIN_TIMEOUT_SECONDS)
    except pyodbc.Error as e:
        raise DbError("เชื่อมต่อฐานข้อมูลไม่ได้: " + _short(e, cfg["password"])) from e
    conn.timeout = QUERY_TIMEOUT_SECONDS
    return conn


def select(conn, sql):
    """รัน SELECT แล้วคืน (ชื่อคอลัมน์, แถว)"""
    assert_select_only(sql)
    pyodbc = load_pyodbc()
    try:
        cursor = conn.cursor()
        try:
            cursor.execute(sql)
            columns = [d[0] for d in cursor.description]
            rows = [tuple(r) for r in cursor.fetchall()]
        finally:
            cursor.close()
    except pyodbc.Error as e:
        raise DbError("query ไม่สำเร็จ: " + _short(e)) from e
    return columns, rows
