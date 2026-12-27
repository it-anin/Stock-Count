# -*- coding: utf-8 -*-
"""pyodbc จำลองสำหรับเทส Stock agent (ใส่โฟลเดอร์นี้ใน PYTHONPATH) ไม่ต่อฐานข้อมูลจริง

สถานการณ์อ่านจากไฟล์ JSON ที่ env FAKE_PYODBC ชี้ และจดทุกการเรียกลง calls_file
"""
import json
import os
import re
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
    return Decimal(v["$dec"]) if isinstance(v, dict) and "$dec" in v else v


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
        top = re.search(r"SELECT TOP \(1\) 1 AS ok FROM (\w+)", sql)
        if top:
            if top.group(1) in s.get("missing_tables", []):
                raise Error(f"[42S02] Invalid object name '{top.group(1)}'. (208)")
            return self._set(["ok"], [[1]])
        if "SUSER_SNAME" in sql:
            return self._set(["login_name", "db_name", "is_sysadmin", "is_owner"],
                             [["stock_readonly", "MSMAXX", s.get("sysadmin", 0), 0]])
        if "HAS_PERMS_BY_NAME" in sql:
            table = re.search(r"OBJECT_ID\('(\w+)'\)", sql).group(1)
            can = 1 if table in s.get("writable_tables", []) else 0
            return self._set(["can_INSERT", "can_UPDATE", "can_DELETE"], [[can, can, can]])
        return self._set(s["columns"], [[_value(v) for v in row] for row in s["rows"]])

    def _set(self, columns, rows):
        self.description = [(name,) for name in columns]
        self.rows = rows
        return self

    def fetchall(self):
        return [tuple(r) for r in self.rows]

    def close(self):
        pass
