"""Company description status and run contracts through HTTP and PostgreSQL."""

from datetime import datetime, timedelta
import os

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.api import companies as companies_api
from app.database import Base, get_db
from app.models import Company
from app.services import company_enrichment_service


@pytest.fixture
def company_database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Company lifecycle requires a dedicated *_test database")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    try:
        yield factory
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def company_client(company_database, monkeypatch):
    app = FastAPI()
    app.include_router(companies_api.router, prefix="/api")

    def session():
        with company_database() as db:
            yield db

    app.dependency_overrides[get_db] = session
    monkeypatch.setattr(companies_api, "SessionLocal", company_database)
    monkeypatch.setattr(company_enrichment_service, "SessionLocal", company_database)
    monkeypatch.setattr(
        companies_api, "ensure_profile_runtime_ready", lambda _scope: None
    )
    with TestClient(app) as client:
        yield client


def store_company(factory, name, description, *, deleted=False, day=0):
    with factory() as db:
        company = Company(
            company_id=name,
            source_site="manual",
            source_company_id=name,
            name=name,
            ai_description=description,
            created_at=datetime(2026, 10, 1) + timedelta(days=day),
            is_deleted=deleted,
        )
        db.add(company)
        db.commit()
        return str(company.id)


@pytest.mark.parametrize(
    "description",
    [None, "", " ", "\t\r\n\v\f", "\u00a0", "\u2003\u202f\u3000", "\ufeff"],
)
def test_whitespace_description_is_pending_and_not_ready(
    company_client, company_database, description
):
    identity = store_company(company_database, "Whitespace Company", description)
    pending = company_client.get("/api/companies", params={"status": "pending"})
    assert pending.status_code == 200
    assert pending.json()["total"] == 1
    assert pending.json()["items"][0]["id"] == identity
    ready = company_client.get("/api/companies", params={"status": "ready"})
    assert ready.status_code == 200
    assert ready.json()["total"] == 0


class RecordingLLM:
    def __init__(self, output="A generated factual company description."):
        self.output = output
        self.calls = []

    async def generate(self, prompt, **options):
        self.calls.append(options)
        return self.output


@pytest.mark.parametrize("output", ["\u0085", "\u001c", "\u200b"])
def test_non_trim_characters_remain_content_during_generation(
    company_client, company_database, monkeypatch, output
):
    identity = store_company(company_database, "Non-trim target", None)
    llm = RecordingLLM(output)
    monkeypatch.setattr(
        company_enrichment_service, "get_llm_client", lambda _scope: llm
    )
    response = company_client.post(f"/api/companies/{identity}/enrich-description")
    assert response.status_code == 200
    assert response.json()["ai_description"] == output
    ready = company_client.get("/api/companies", params={"status": "ready"}).json()
    assert ready["total"] == 1
    assert ready["items"][0]["id"] == identity


def test_generate_and_regenerate_partition_the_visible_companies(
    company_client, company_database, monkeypatch
):
    missing = [
        store_company(company_database, f"Pending {index}", description, day=index)
        for index, description in enumerate(
            [None, "", " ", "\t\n", "\u00a0\u3000", "\ufeff"]
        )
    ]
    present = store_company(
        company_database, "Ready", "\ufeff Useful description \u00a0", day=7
    )
    zero_width = store_company(company_database, "Zero width", "\u200b", day=8)
    store_company(company_database, "Deleted", "\t", deleted=True)
    llm = RecordingLLM()
    monkeypatch.setattr(
        company_enrichment_service, "get_llm_client", lambda _scope: llm
    )
    all_companies = company_client.get(
        "/api/companies", params={"status": "all"}
    ).json()
    assert all_companies["total"] == 8
    assert {item["id"] for item in all_companies["items"][:6]} == set(missing)
    ready = company_client.get("/api/companies", params={"status": "ready"}).json()
    assert {item["id"] for item in ready["items"]} == {present, zero_width}

    response = company_client.post(
        "/api/companies/enrichment-runs",
        json={"mode": "generate_missing", "requested_limit": 100},
    )
    assert response.status_code == 200
    run = response.json()
    assert run["total_items"] == 6
    items = company_client.get(
        f"/api/companies/enrichment-runs/{run['id']}/items"
    ).json()["items"]
    assert [item["company_id"] for item in items] == missing
    assert all(item["status"] == "completed" for item in items)
    finished = company_client.get(f"/api/companies/enrichment-runs/{run['id']}").json()
    assert finished["status"] == "completed"
    assert finished["completed_items"] == 6
    assert llm.calls == [{"web_search": False}] * 6
    for identity in missing:
        detail = company_client.get(f"/api/companies/{identity}").json()
        assert detail["ai_description"] == "A generated factual company description."
        assert detail["ai_description_updated_at"] is not None
    assert (
        company_client.get(f"/api/companies/{present}").json()["ai_description"]
        == "\ufeff Useful description \u00a0"
    )
    assert (
        company_client.get("/api/companies", params={"status": "pending"}).json()[
            "total"
        ]
        == 0
    )
    assert company_client.post(
        "/api/companies/enrichment-runs",
        json={"mode": "generate_missing", "requested_limit": 100},
    ).json() == {"status": "empty", "run": None}

    regenerated = company_client.post(
        "/api/companies/enrichment-runs",
        json={
            "mode": "regenerate_existing",
            "requested_limit": 100,
            "regenerate_confirmed": True,
        },
    )
    assert regenerated.status_code == 200
    regeneration_items = company_client.get(
        f"/api/companies/enrichment-runs/{regenerated.json()['id']}/items"
    ).json()["items"]
    assert {item["company_id"] for item in regeneration_items} == set(
        missing + [present, zero_width]
    )
    assert llm.calls == [{"web_search": False}] * 14


@pytest.mark.parametrize("output", ["\ufeff \t\n\u00a0", "[ ](https://example.test)"])
def test_empty_generated_description_fails_without_overwriting_previous_value(
    company_client, company_database, monkeypatch, output
):
    identity = store_company(
        company_database, "Regenerate target", "Existing description"
    )
    llm = RecordingLLM(output)
    monkeypatch.setattr(
        company_enrichment_service, "get_llm_client", lambda _scope: llm
    )
    response = company_client.post(
        "/api/companies/enrichment-runs",
        json={
            "mode": "regenerate_existing",
            "requested_limit": 1,
            "regenerate_confirmed": True,
        },
    )
    assert response.status_code == 200
    current = company_client.get(
        f"/api/companies/enrichment-runs/{response.json()['id']}"
    ).json()
    assert current["failed_items"] == 1
    detail = company_client.get(f"/api/companies/{identity}").json()
    assert detail["ai_description"] == "Existing description"
    assert detail["ai_description_updated_at"] is None


def test_regenerate_excludes_blank_descriptions_and_legacy_generate_skips_ready(
    company_client, company_database, monkeypatch
):
    missing = store_company(company_database, "Pending BOM", "\ufeff \t\n\u00a0")
    ready = store_company(company_database, "Ready Company", "Existing description")
    llm = RecordingLLM()
    monkeypatch.setattr(
        company_enrichment_service, "get_llm_client", lambda _scope: llm
    )
    response = company_client.post(
        "/api/companies/enrichment-runs",
        json={
            "mode": "regenerate_existing",
            "requested_limit": 100,
            "regenerate_confirmed": True,
        },
    )
    assert response.status_code == 200
    items = company_client.get(
        f"/api/companies/enrichment-runs/{response.json()['id']}/items"
    ).json()["items"]
    assert [item["company_id"] for item in items] == [ready]
    assert (
        company_client.get("/api/companies", params={"status": "pending"}).json()[
            "total"
        ]
        == 1
    )
    legacy = company_client.post(
        "/api/companies/enrich-descriptions", json={"company_ids": [missing, ready]}
    )
    assert legacy.status_code == 200
    assert legacy.json()["processed_count"] == 1
    assert legacy.json()["companies"][0]["company_id"] == missing
    assert len(llm.calls) == 2
