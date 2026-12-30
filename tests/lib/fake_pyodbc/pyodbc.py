# -*- coding: utf-8 -*-
"""pyodbc จำลองสำหรับเทส Stock agent (ใส่โฟลเดอร์นี้ใน PYTHONPATH) ไม่ต่อฐานข้อมูลจริง

สถานการณ์อ่านจากไฟล์ JSON ที่ env FAKE_PYODBC ชี้ และจดทุกการเรียกลง calls_file
"""
import json
import os
import re
from datetime import datetime
from decimal import Decimal


class Error(Exception):
    pass


class OperationalError(Error):
    pass


def _scenario():
    with open(os.environ["FAKE_PYODBC"], encoding="utf-8") as f:
        return json.load(f)


def _record(kind, value):
    path = _scenario().get("calls_file")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps([kind, value], ensure_ascii=False) + "\n")


def drivers():
    return _scenario().get("drivers", ["ODBC Driver 17 for SQL Server"])


def connect(connection_string, autocommit=False, timeout=0):
    _record("connect", connection_string)
    scenario = _scenario()
    if scenario.get("connect_error"):
        raise OperationalError(scenario["connect_error"])
    return _Connection(scenario)


def _value(v):
    if isinstance(v, dict) and "$dec" in v:
        return Decimal(v["$dec"])
    if isinstance(v, dict) and "$dt" in v:
        return datetime.fromisoformat(v["$dt"])
    return v


class _Connection:
    def __init__(self, scenario):
        self.scenario = scenario
        self.timeout = 0

    def cursor(self):
        return _Cursor(self.scenario)

    def close(self):
        pass


class _Cursor:
    def __init__(self, scenario):
        self.scenario = scenario
        self.description = None
        self.rows = []

    def execute(self, sql):
        _record("execute", sql)
        s = self.scenario
        if s.get("query_error"):
            raise Error(s["query_error"])
        top = re.fullmatch(r"SELECT TOP \(1\) ([\w ,]+) FROM (\w+)", sql.strip())
        if top:   # ตรวจสิทธิ์อ่าน: ทั้งตาราง (1 AS ok) หรือเฉพาะคอลัมน์
            columns, table = [c.strip() for c in top.group(1).split(",")], top.group(2)
            if table in s.get("missing_tables", []):
                raise Error(f"[42S02] Invalid object name '{table}'. (208)")
            denied = s.get("denied_columns", {}).get(table)
            if denied in columns:
                raise Error(f"[42000] The SELECT permission was denied on the column '{denied}' "
                            f"of the object '{table}'. (230)")
            return self._set(["ok"], [[1]])
        if "SUSER_SNAME" in sql:
            return self._set(["login_name", "db_name", "is_sysadmin", "is_owner"],
                             [["stock_readonly", "MSMAXX", s.get("sysadmin", 0), 0]])
        if "HAS_PERMS_BY_NAME" in sql:
            table = re.search(r"OBJECT_ID\('(\w+)'\)", sql).group(1)
            can = 1 if table in s.get("writable_tables", []) else 0
            return self._set(["can_INSERT", "can_UPDATE", "can_DELETE"], [[can, can, can]])
        if "sqlite" in s:   # รัน SQL ของ agent จริงกับฐานข้อมูลจำลอง (คำสั่ง adj)
            import promaxx_sqlite
            columns, rows = promaxx_sqlite.query(s["sqlite"], sql)
            return self._set([s.get("rename", {}).get(c, c) for c in columns], rows)
        if "r16" in s:   # query ของ r16 (เอกสารจ่าย/รับ/รออนุมัติ/อนุมัติ) — ข้อมูลแยกตามชนิดใน scenario["r16"]
            part = ("approvals" if sql.startswith("SELECT H.SYSBRANCHID AS SYSBRANCHID")
                    else "pending" if "FROM TRANS, VOUCHER, BRANCH, PERSON, EMPLOYEE" in sql
                    else "sales" if "VOUCHERINOUT = 'O'" in sql
                    else "receipts" if "VOUCHERINOUT = 'I'" in sql else None)
            if part:
                data = s["r16"].get(part, {"columns": [], "rows": []})
                return self._set(data["columns"], [[_value(v) for v in row] for row in data["rows"]])
        if "CF_TRANDATE" in sql:   # รายการเคลื่อนไหวของ R01 (ตอน --compare)
            # แถว 5 ค่า = ไม่ได้อนุมัติทีหลัง CF_EFFECTIVE จึงเท่าวันที่เอกสาร · ค่าที่ 6 = เวลาที่มีผล
            moves = [row if len(row) == 6 else [*row, row[2]] for row in s.get("moves", [])]
            return self._set(["CF_WNAME", "CF_ITEMID", "CF_TRANDATE", "CF_TRANNO", "CF_QUANTITY", "CF_EFFECTIVE"],
                             [[_value(v) for v in row] for row in moves])
        return self._set(s["columns"], [[_value(v) for v in row] for row in s["rows"]])

    def _set(self, columns, rows):
        self.description = [(name,) for name in columns]
        self.rows = rows
        return self

    def fetchall(self):
        return [tuple(r) for r in self.rows]

    def close(self):
        pass
