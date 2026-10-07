"""Read-only Company HTTP/query audit; run inside the backend-api container.

This investigation opens only jobsdb in REPEATABLE READ / READ ONLY transactions.
It calls the production router without the application startup lifecycle, then
compares selected responses with the already-running local API. It creates no
schema, fixture, service, cache, or provider request. JSON contains no Company
names/descriptions, query parameter values, connection URLs, or provider settings.
"""

from hashlib import sha256
import json
from statistics import median
from time import perf_counter
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.config import settings


def digest(value):
    return sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def snapshot(connection):
    result = {}
    for name in TABLES:
        count, row_hash = connection.execute(text(
            "SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,"
            "chr(10) ORDER BY row_to_json(t)::text),'')) FROM " + name + " t"
        )).one()
        result[name] = {"rows": count, "digest": row_hash}
    return result


def plan_summary(node):
    fields = (
        "Node Type", "Relation Name", "Index Name", "Actual Rows", "Actual Loops",
        "Rows Removed by Filter", "Sort Method", "Sort Space Used",
        "Shared Hit Blocks", "Shared Read Blocks", "Temp Read Blocks",
        "Temp Written Blocks",
    )
    return {**{key: node[key] for key in fields if key in node},
            "Plans": [plan_summary(child) for child in node.get("Plans", [])]}


TABLES = (
    "companies", "company_enrichment_runs", "company_enrichment_run_items",
    "app_runtime_settings", "event_outbox",
)
url = make_url(settings.database_url)
assert url.database == "jobsdb", "Audit requires the named shared read-only target"
engine = create_engine(url, isolation_level="REPEATABLE READ")
capture = None


@event.listens_for(engine, "before_cursor_execute")
def before_execute(_connection, _cursor, statement, parameters, context, _many):
    assert statement.lstrip().upper().startswith(("SELECT", "SET", "EXPLAIN"))
    if capture is not None and statement.lstrip().upper().startswith("SELECT"):
        context.audit_start = perf_counter()
        context.audit_sql = statement
        context.audit_parameters = parameters


@event.listens_for(engine, "after_cursor_execute")
def after_execute(_connection, _cursor, _statement, _parameters, context, _many):
    if capture is not None and hasattr(context, "audit_start"):
        capture.append({"sql": context.audit_sql, "parameters": context.audit_parameters,
                        "milliseconds": (perf_counter() - context.audit_start) * 1000})


def connection_for_reads():
    connection = engine.connect()
    transaction = connection.begin()
    connection.execute(text("SET TRANSACTION READ ONLY"))
    connection.execute(text("SET LOCAL statement_timeout='10s'"))
    assert connection.execute(text("SELECT current_setting('transaction_read_only')")).scalar_one() == "on"
    return connection, transaction


def dependency():
    connection, transaction = connection_for_reads()
    try:
        with Session(bind=connection, autoflush=False) as db:
            yield db
    finally:
        transaction.rollback()
        connection.close()


try:
    # Import the actual production router only after checking the target name.
    from app.api.companies import router
    from app.database import get_db

    connection, transaction = connection_for_reads()
    try:
        original = snapshot(connection)
        sample = connection.execute(text(
            "SELECT id,name FROM companies WHERE is_deleted=false ORDER BY id LIMIT 1"
        )).one()
        retained = connection.execute(text(
            "SELECT count(*) FROM companies WHERE is_deleted=false"
        )).scalar_one()
        indexes = [dict(row._mapping) for row in connection.execute(text(
            "SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' "
            "AND tablename IN ('companies','company_enrichment_runs',"
            "'company_enrichment_run_items') ORDER BY tablename,indexname"
        ))]
        version = connection.execute(text("SELECT version()")).scalar_one()
    finally:
        transaction.rollback()
        connection.close()

    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_db] = dependency
    cases = []
    for status in ("all", "pending", "ready"):
        for size in (25, 100):
            cases.append((f"{status}_{size}", "/api/companies", {"status": status, "page_size": size}, 200))
    last = max(1, (retained + 24) // 25)
    cases.extend([
        ("all_page2", "/api/companies", {"status": "all", "page_size": 25, "page": 2}, 200),
        ("all_last", "/api/companies", {"status": "all", "page_size": 25, "page": last}, 200),
        ("all_past_last", "/api/companies", {"status": "all", "page_size": 25, "page": last + 1}, 200),
        ("name_search", "/api/companies", {"status": "all", "q": sample.name[:4]}, 200),
        ("empty_search", "/api/companies", {"status": "all", "q": "AUDIT-NO-MATCH-e63632e3"}, 200),
        ("detail", f"/api/companies/{sample.id}", {}, 200),
        ("current_run_empty", "/api/companies/enrichment-runs/current", {}, 200),
        ("missing_run", "/api/companies/enrichment-runs/AUDIT-NO-SUCH-RUN", {}, 404),
        ("missing_items", "/api/companies/enrichment-runs/AUDIT-NO-SUCH-RUN/items", {}, 404),
    ])
    records = []
    with TestClient(app) as client:
        for label, path, parameters, status_code in cases:
            rounds = []
            payload = None
            response_digest = None
            sql = []
            for iteration in range(7):
                capture = []
                start = perf_counter()
                response = client.get(path, params=parameters)
                duration = (perf_counter() - start) * 1000
                sql = capture
                capture = None
                assert response.status_code == status_code, label
                payload = response.json()
                current_digest = digest(payload)
                if response_digest is not None:
                    assert current_digest == response_digest, label + " changed during audit"
                response_digest = current_digest
                # Session setup's read-only verification is the first SELECT.
                assert sql[0]["sql"].startswith("SELECT current_setting")
                sql = sql[1:]
                if iteration:
                    rounds.append({"sql_count": len(sql), "http_ms": duration,
                                   "sql_ms": sum(row["milliseconds"] for row in sql)})
            assert len({row["sql_count"] for row in rounds}) == 1, label
            plans = []
            connection, transaction = connection_for_reads()
            try:
                for row in sql:
                    raw = connection.exec_driver_sql(
                        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + row["sql"],
                        row["parameters"],
                    ).scalar_one()[0]
                    plans.append({"planning_ms": raw["Planning Time"],
                                  "execution_ms": raw["Execution Time"],
                                  "plan": plan_summary(raw["Plan"])})
            finally:
                transaction.rollback()
                connection.close()
            record = {"case": label, "status": status_code, "measured_rounds": 6,
                      "query_count": rounds[0]["sql_count"],
                      "http_ms_median": median(row["http_ms"] for row in rounds),
                      "http_ms_max": max(row["http_ms"] for row in rounds),
                      "sql_ms_median": median(row["sql_ms"] for row in rounds),
                      "response_digest": response_digest, "plans": plans}
            if isinstance(payload, dict) and "total" in payload:
                record.update({key: payload[key] for key in ("total", "page", "page_size", "total_pages")})
                record["item_count"] = len(payload["items"])
                assert record["total_pages"] == (record["total"] + record["page_size"] - 1) // record["page_size"]
                assert record["item_count"] <= record["page_size"]
                if label.startswith("all_"):
                    assert record["total"] == retained
            if label == "empty_search":
                assert record["total"] == record["item_count"] == 0
            if label == "all_past_last":
                assert record["item_count"] == 0 and record["total"] > 0
            # Real network/ASGI/production dependency reads, independently of instrumentation.
            if label in {"all_25", "all_100", "all_last", "all_past_last", "name_search", "detail", "current_run_empty"}:
                network = []
                for _ in range(3):
                    start = perf_counter()
                    with urlopen("http://127.0.0.1:8000" + path + "?" + urlencode(parameters), timeout=10) as live:
                        assert live.status == status_code
                        assert digest(json.load(live)) == response_digest, label + " live route differs"
                    network.append((perf_counter() - start) * 1000)
                record["live_http_ms_median"] = median(network)
                record["live_http_ms_max"] = max(network)
            records.append(record)

    connection, transaction = connection_for_reads()
    try:
        final = snapshot(connection)
        assert final == original, "Shared rows changed; do not attribute audit preservation"
    finally:
        transaction.rollback()
        connection.close()
    print(json.dumps({"postgresql": version, "retained_companies": retained,
                      "before": original, "after": final, "exact_rows_unchanged": True,
                      "indexes": indexes, "cases": records}, indent=2))
finally:
    capture = None
    engine.dispose()
