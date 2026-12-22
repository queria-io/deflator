"""テスト用の小さな表を test/fixture/ に作る。

usage (リポジトリの直下で): uv run python worker/test/make-fixture.py

本番と同じ dbt のモデルを、e_stat と cao のデータセットの代わりに手元のカタログ (下の架空の値) に向けて流し、
Parquet とファイルの一覧 test/fixture/manifest.json を置く (Worker は目録から読む。src/source.ts)。
値は架空のもの。表に入れない行 (変化率・地方・季節調整系列) も混ぜて、stg の絞り込みを試す
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = Path(__file__).resolve().parent / "fixture"

# (tab, item_code, area_code, area_name, time_name, value)
CPI = [
    ("1", "0001", "00000", "全国", "1970年", 30.9),
    ("1", "0001", "00000", "全国", "2020年", 100.0),
    ("1", "0001", "00000", "全国", "2025年", 111.9),
    ("1", "0001", "00000", "全国", "2025年度", 112.3),
    ("1", "0001", "00000", "全国", "2020年1月", 100.5),
    ("1", "0001", "00000", "全国", "2026年8月", 114.0),
    ("1", "0001", "00000", "全国", "2026年9月", 114.5),
    ("1", "0001", "13A01", "13100 東京都区部", "2020年", 100.0),
    ("1", "0001", "13A01", "13100 東京都区部", "2025年", 110.0),
    ("1", "0161", "00000", "全国", "2020年", 100.0),
    ("1", "0161", "00000", "全国", "2025年", 110.5),
    # 表に入れない行: 変化率、地方、総合以外の品目
    ("3", "0001", "00000", "全国", "2025年", 3.2),
    ("1", "0001", "00042", "北海道地方", "2025年", 112.0),
    ("1", "0002", "00000", "全国", "2025年", 120.0),
]

# (measure, adjustment, frequency, year, quarter, item, value)
GDP = [
    ("deflator", "original", "calendar_year", 1994, None, "国内総生産(支出側)", 117.0),
    ("deflator", "original", "calendar_year", 2020, None, "国内総生産(支出側)", 100.0),
    ("deflator", "original", "calendar_year", 2025, None, "国内総生産(支出側)", 108.0),
    ("deflator", "original", "fiscal_year", 2025, None, "国内総生産(支出側)", 108.4),
    ("deflator", "original", "quarter", 2025, 3, "国内総生産(支出側)", 109.0),
    ("deflator", "original", "calendar_year", 2025, None, "民間最終消費支出", 109.5),
    # 表に入れない行: 季節調整系列、名目
    ("deflator", "seasonally_adjusted", "quarter", 2025, 3, "国内総生産(支出側)", 108.8),
    ("nominal", "original", "calendar_year", 2025, None, "国内総生産(支出側)", 600000.0),
]


def catalog(work: Path, name: str, ddl: str, table: str, rows: list[tuple]) -> str:
    meta, data = work / f"{name}.sqlite", work / f"{name}_data"
    con = duckdb.connect()
    con.execute("INSTALL ducklake; LOAD ducklake; INSTALL sqlite; LOAD sqlite")
    con.execute(f"ATTACH 'ducklake:sqlite:{meta}' AS c (DATA_PATH '{data}/')")
    schema = table.split(".")[0]
    con.execute(f"CREATE SCHEMA c.{schema}")
    con.execute(f"CREATE TABLE c.{table} ({ddl})")
    placeholders = ", ".join("?" * len(rows[0]))
    con.executemany(f"INSERT INTO c.{table} VALUES ({placeholders})", rows)
    con.close()
    return f"ducklake:sqlite:{meta}"


def main():
    work = Path(tempfile.mkdtemp())
    e_stat = catalog(
        work,
        "e_stat",
        "tab VARCHAR, item_code VARCHAR, area_code VARCHAR, area_name VARCHAR, time_name VARCHAR, value DOUBLE",
        "cpi.price_indexes_by_item",
        CPI,
    )
    cao = catalog(
        work,
        "cao",
        "measure VARCHAR, adjustment VARCHAR, frequency VARCHAR, year INTEGER, quarter INTEGER, item VARCHAR, "
        "value DOUBLE, item_level INTEGER",
        "national_accounts.gdp_expenditure_quarterly",
        [(*r, 1) for r in GDP],
    )
    out = work / "out"
    env = {
        **os.environ,
        "E_STAT": e_stat,
        "CAO": cao,
        "FDL_WORKING": str(work / "work.sqlite"),
        "FDL_DATA_PATH": f"{out}/",
    }
    subprocess.run(
        [sys.executable, "-m", "dbt.cli.main", "run", "--profiles-dir", str(ROOT), "--project-dir", str(ROOT)],
        env=env,
        check=True,
    )
    shutil.rmtree(FIXTURE, ignore_errors=True)
    FIXTURE.mkdir(parents=True)
    tables = {}
    for table in ("price_index", "series"):
        files = sorted(out.glob(f"deflator/{table}*/*.parquet"))
        for i, f in enumerate(files):
            shutil.copy(f, FIXTURE / f"{table}-{i}.parquet")
        tables[f"deflator.{table}"] = [f"{table}-{i}.parquet" for i in range(len(files))]
    (FIXTURE / "manifest.json").write_text(json.dumps({"version": "local", "tables": tables}, indent=2) + "\n")
    shutil.rmtree(work)


if __name__ == "__main__":
    main()
