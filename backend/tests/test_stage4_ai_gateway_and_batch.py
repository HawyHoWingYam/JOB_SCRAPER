"""Stage 4 Task 1.4 tests: LiteLLM + PydanticAI gateway, CanonicalEmployer enrichment & Batch API."""

from __future__ import annotations

import json
import sys
from datetime import datetime
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai import gateway, llm_client
from app.ai.batch_adapter import (
    ANTHROPIC_PROMPT_CACHING_BETA,
    AnthropicBatchAdapter,
    BatchRequestItem,
    GeminiBatchAdapter,
    MockBatchAdapter,
    build_batch_adapter,
)
from app.ai.gateway import (
    ZHIPU_OPENAI_BASE_URL,
    GatewayLLMClient,
    LLMCapabilityError,
    MockClient,
    build_gateway_client,
    resolve_gateway_model_config,
    run_structured_output,
)
from app.ai.job_insight_extractor import JobInsightExtractor
from app.ai.schemas import (
    CanonicalEmployerProfileOutput,
    CompaniesProbeOutput,
    JobInsightOutput,
    JobsProbeOutput,
)
from app.api.settings import _run_model_probe
from app.config import settings
from app.data.company_industries import reconcile_company_industry_taxonomy
from app.models.app_runtime_settings import AppRuntimeSettings
from app.models.canonical_employer import CanonicalEmployer, CompanyIndustry
from app.models.company import Company
from app.models.company_enrichment_run import CompanyEnrichmentRun
from app.models.enrichment_run import EnrichmentRun
from app.models.job import Job
from app.schemas.job_intelligence import (
    CompanyEnrichmentRunCreateSchema,
    CompanyEnrichmentRunResponseSchema,
    EnrichmentRunCreateSchema,
    EnrichmentRunResponseSchema,
)
from app.security import ENC_PREFIX
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.services.canonical_employer_service import resolve_or_create_canonical_employer
from app.services.company_enrichment_service import CompanyEnrichmentService


def _sqlite_session_factory(*models):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    for model in models:
        model.__table__.create(engine, checkfirst=True)
    return engine, sessionmaker(bind=engine)


def _litellm_reply(text: str) -> dict:
    return {
        "id": "resp-1",
        "choices": [{"index": 0, "message": {"role": "assistant", "content": text}}],
    }


# ---------------------------------------------------------------------------
# (a) Provider switching using Fernet-decrypted credentials
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("provider", "updates", "expected_litellm_model", "expected_key", "expected_base"),
    [
        (
            "gemini",
            {
                "llm_provider": "gemini",
                "gemini_api_key": "sk-gemini-fernet-secret",
                "gemini_model": "gemini-2.5-flash",
            },
            "gemini/gemini-2.5-flash",
            "sk-gemini-fernet-secret",
            None,
        ),
        (
            "anthropic",
            {
                "llm_provider": "anthropic",
                "anthropic_api_key": "sk-ant-fernet-secret",
                "anthropic_model": "claude-3-5-sonnet-20241022",
            },
            "anthropic/claude-3-5-sonnet-20241022",
            "sk-ant-fernet-secret",
            None,
        ),
        (
            "zhipu",
            {
                "llm_provider": "zhipu",
                "zhipu_api_key": "sk-zhipu-fernet-secret",
            },
            "openai/glm-4-flash",
            "sk-zhipu-fernet-secret",
            ZHIPU_OPENAI_BASE_URL,
        ),
        (
            "custom",
            {
                "llm_provider": "custom",
                "custom_api_key": "sk-custom-fernet-secret",
                "custom_model": "gpt-4.1-mini",
                "custom_base_url": "https://relay.example.test/v1",
                "custom_api_format": "openai_chat_completions",
            },
            "openai/gpt-4.1-mini",
            "sk-custom-fernet-secret",
            "https://relay.example.test/v1",
        ),
    ],
)
async def test_provider_switching_with_fernet_decrypted_credentials(
    monkeypatch,
    provider,
    updates,
    expected_litellm_model,
    expected_key,
    expected_base,
):
    fernet_key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(settings, "app_secret_key", fernet_key)
    monkeypatch.setitem(sys.modules, "zhipuai", None)

    engine, factory = _sqlite_session_factory(AppRuntimeSettings)
    recorded_calls: list[dict] = []

    async def fake_acompletion(**kwargs):
        recorded_calls.append(kwargs)
        return _litellm_reply("OK")

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    try:
        with factory() as db:
            service = AIRuntimeSettingsService(db)
            row = service.update_settings(updates)
            db.commit()
            db.refresh(row)

            secret_col = f"{provider}_api_key"
            stored_secret = getattr(row, secret_col)
            assert stored_secret.startswith(ENC_PREFIX)
            assert expected_key not in stored_secret

            effective = service.get_effective_settings("jobs")
            config = resolve_gateway_model_config(effective)
            assert config.litellm_model == expected_litellm_model
            assert config.api_key == expected_key
            assert config.api_base == expected_base

            client = build_gateway_client(effective)
            assert isinstance(client, GatewayLLMClient)
            assert await client.generate("Ping") == "OK"

        assert len(recorded_calls) == 1
        assert recorded_calls[0]["model"] == expected_litellm_model
        assert recorded_calls[0]["api_key"] == expected_key
        assert recorded_calls[0].get("api_base") == expected_base
    finally:
        engine.dispose()


@pytest.mark.asyncio
async def test_mock_provider_switching_returns_deterministic_mock_client(monkeypatch):
    monkeypatch.setattr(settings, "app_secret_key", Fernet.generate_key().decode("ascii"))
    engine, factory = _sqlite_session_factory(AppRuntimeSettings)
    try:
        with factory() as db:
            service = AIRuntimeSettingsService(db)
            service.update_settings({"llm_provider": "mock"})
            db.commit()
            effective = service.get_effective_settings("jobs")
            client = build_gateway_client(effective)
            assert isinstance(client, MockClient)
            probe = await _run_model_probe(client, "jobs")
            assert probe["ok"] is True
    finally:
        engine.dispose()


# ---------------------------------------------------------------------------
# (b) PydanticAI automatic validation-retry recovery
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_pydantic_ai_recovers_from_malformed_and_invalid_responses(monkeypatch):
    valid_candidate_id = str(uuid4())
    invalid_candidate_id = str(uuid4())
    attempts: list[list[dict]] = []
    responses = [
        "{not valid json at all",
        json.dumps(
            {
                "summary": "Backend engineer building APIs.",
                "skills": [
                    {
                        "name": "Python",
                        "disposition": "match_existing",
                        "existing_skill": "backend.python",
                        "evidence": "Python 3.12",
                    }
                ],
                "experience": {
                    "experience_level": "mid_level",
                    "experience_min_years": 3,
                    "experience_max_years": 5,
                    "summary": "3-5 years experience.",
                    "evidence": ["3-5 years Python"],
                },
                "related_jobs": [
                    {
                        "job_id": invalid_candidate_id,
                        "reason": "Hallucinated ID should trigger ModelRetry.",
                    }
                ],
                "confidence": 0.9,
            }
        ),
        json.dumps(
            {
                "summary": "Backend engineer building APIs.",
                "skills": [
                    {
                        "name": "Python",
                        "disposition": "match_existing",
                        "existing_skill": "backend.python",
                        "evidence": "Python 3.12",
                    }
                ],
                "experience": {
                    "experience_level": "mid_level",
                    "experience_min_years": 3,
                    "experience_max_years": 5,
                    "summary": "3-5 years experience.",
                    "evidence": ["3-5 years Python"],
                },
                "related_jobs": [
                    {
                        "job_id": valid_candidate_id,
                        "reason": "Same backend API stack.",
                    }
                ],
                "confidence": 0.91,
            }
        ),
    ]

    async def fake_acompletion(**kwargs):
        attempts.append(kwargs["messages"])
        idx = len(attempts) - 1
        return _litellm_reply(responses[idx])

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    extractor = JobInsightExtractor()
    extractor.llm = llm_client.GeminiClient("test-key", "gemini-2.5-flash")

    insight = await extractor.extract(
        title="Backend Engineer",
        description="Build FastAPI services with Python. 3-5 years required.",
        skill_taxonomy_candidates={
            "existing_skills": ["backend.python: Python"],
            "assignable_skill_codes": ["backend.python"],
        },
        related_jobs_candidates=[{"id": valid_candidate_id, "title": "API Engineer"}],
    )

    assert len(attempts) == 3
    assert len(attempts[1]) > len(attempts[0])
    assert len(attempts[2]) > len(attempts[1])
    assert insight["summary"] == "Backend engineer building APIs."
    assert insight["related_jobs"] == [
        {"job_id": valid_candidate_id, "reason": "Same backend API stack."}
    ]
    assert insight["experience"]["experience_min_years"] == 3
    assert insight["experience"]["experience_max_years"] == 5


@pytest.mark.asyncio
async def test_settings_model_probe_uses_pydantic_v2_and_retries(monkeypatch):
    calls: list[dict] = []
    replies = [
        "broken json",
        json.dumps({"status": "ok", "items": ["alpha", "beta", "gamma"], "count": 3}),
        "not json",
        json.dumps({"status": "OK"}),
    ]

    async def fake_acompletion(**kwargs):
        calls.append(kwargs)
        return _litellm_reply(replies[len(calls) - 1])

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    client = llm_client.AnthropicClient("ant-key", "claude-3-5-sonnet-20241022")
    jobs_probe = await _run_model_probe(client, "jobs")
    assert jobs_probe["ok"] is True
    assert jobs_probe["response_preview"] == '{"status":"ok","items":[...],"count":3}'

    companies_probe = await _run_model_probe(client, "companies")
    assert companies_probe["ok"] is True
    assert companies_probe["response_preview"] == "OK"
    assert len(calls) == 4


@pytest.mark.asyncio
async def test_pydantic_ai_retries_invalid_industry_code_on_canonical_employer(monkeypatch):
    replies = [
        json.dumps(
            {
                "ai_description": "Acme builds cloud software for APAC enterprises.",
                "employer_kind": "direct",
                "primary_industry_code": "totally_invalid_code",
                "confidence": 0.7,
            }
        ),
        json.dumps(
            {
                "ai_description": "Acme builds cloud software for APAC enterprises.",
                "employer_kind": "direct",
                "primary_industry_code": "tech_enterprise_saas",
                "confidence": 0.9,
            }
        ),
    ]
    call_count = 0

    async def fake_acompletion(**_kwargs):
        nonlocal call_count
        reply = replies[call_count]
        call_count += 1
        return _litellm_reply(reply)

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    client = llm_client.GeminiClient("key", "gemini-2.5-flash")
    output = await run_structured_output(
        CanonicalEmployerProfileOutput,
        "Analyze Acme Cloud.",
        client=client,
        max_retries=2,
    )
    assert call_count == 2
    assert output.primary_industry_code == "tech_enterprise_saas"
    assert output.employer_kind == "direct"


# ---------------------------------------------------------------------------
# (c) CanonicalEmployer single enrichment across HK + SG Source companies
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_canonical_employer_enrichment_groups_hk_and_sg_and_preserves_overrides(
    monkeypatch,
):
    engine, factory = _sqlite_session_factory(
        CompanyIndustry, CanonicalEmployer, Company, Job
    )
    synced_company_ids: list[str] = []

    def fake_sync(_db, company_id):
        synced_company_ids.append(str(company_id))
        return {"indexed": 1, "deleted": 0}

    monkeypatch.setattr(
        "app.search.meilisearch_service.sync_company_jobs_best_effort", fake_sync
    )

    prompts_seen: list[str] = []
    queued_replies = [
        json.dumps(
            {
                "ai_description": "Acme Cloud provides enterprise SaaS and cloud analytics across Hong Kong and Singapore.",
                "employer_kind": "direct",
                "primary_industry_code": "tech_enterprise_saas",
                "confidence": 0.92,
            }
        ),
        json.dumps(
            {
                "ai_description": "Updated description after operator override.",
                "employer_kind": "agency",
                "primary_industry_code": "recruitment_staffing",
                "confidence": 0.88,
            }
        ),
    ]

    async def fake_acompletion(**kwargs):
        user_msg = next(
            m["content"] for m in reversed(kwargs["messages"]) if m["role"] == "user"
        )
        prompts_seen.append(user_msg)
        return _litellm_reply(queued_replies[len(prompts_seen) - 1])

    monkeypatch.setattr(
        gateway, "_import_litellm", lambda: SimpleNamespace(acompletion=fake_acompletion)
    )

    try:
        with factory() as db:
            reconcile_company_industry_taxonomy(db)
            db.commit()

            hk_company = Company(
                company_id="jobsdb:hk-acme-1",
                source_site="jobsdb",
                source_company_id="hk-acme-1",
                name="Acme Cloud (Hong Kong) Ltd",
                industry="Information Technology",
                location="Hong Kong",
            )
            sg_company = Company(
                company_id="jobstreet_sg:sg-acme-2",
                source_site="jobstreet_sg",
                source_company_id="sg-acme-2",
                name="Acme Cloud Singapore Pte Ltd",
                industry="Enterprise SaaS",
                location="Singapore",
            )
            db.add_all([hk_company, sg_company])
            db.flush()

            ce_hk = resolve_or_create_canonical_employer(db, hk_company)
            ce_sg = resolve_or_create_canonical_employer(db, sg_company)
            assert ce_hk is not None and ce_sg is not None
            assert ce_hk.id == ce_sg.id

            db.add_all(
                [
                    Job(
                        job_id="jobsdb:101",
                        source_site="jobsdb",
                        source_job_id="101",
                        company_id=hk_company.id,
                        title="HK Platform Engineer",
                        description="Operate cloud Kubernetes clusters in Hong Kong.",
                        posted_date=datetime(2026, 11, 20),
                    ),
                    Job(
                        job_id="jobstreet_sg:202",
                        source_site="jobstreet_sg",
                        source_job_id="202",
                        company_id=sg_company.id,
                        title="SG Solutions Architect",
                        description="Design enterprise SaaS rollouts in Singapore.",
                        posted_date=datetime(2026, 11, 21),
                    ),
                ]
            )
            db.commit()

            svc = CompanyEnrichmentService(
                llm=llm_client.GeminiClient("test-key", "gemini-2.5-flash")
            )
            res_hk = await svc.enrich_company_description(hk_company, db)
            assert res_hk["company_id"] == str(hk_company.id)

            # Prompt aggregated both HK + SG Source Industry Labels, jobs, and 2-level taxonomy.
            assert len(prompts_seen) == 1
            assert "Information Technology" in prompts_seen[0]
            assert "Enterprise SaaS" in prompts_seen[0]
            assert "HK Platform Engineer" in prompts_seen[0]
            assert "SG Solutions Architect" in prompts_seen[0]
            assert "tech_enterprise_saas" in prompts_seen[0]

            db.refresh(ce_hk)
            db.refresh(hk_company)
            db.refresh(sg_company)

            assert ce_hk.ai_description == hk_company.ai_description == sg_company.ai_description
            assert ce_hk.employer_kind == "direct"
            assert ce_hk.primary_industry_code == "tech_enterprise_saas"
            assert set(synced_company_ids) == {str(hk_company.id), str(sg_company.id)}

            # Enriching sibling SG company reuses CanonicalEmployer with ZERO extra LLM calls!
            res_sg = await svc.enrich_company_description(sg_company, db, force=False)
            assert res_sg["ai_description"] == ce_hk.ai_description
            assert len(prompts_seen) == 1

            # Set operator overrides and force re-enrichment: overrides MUST be preserved!
            ce_hk.primary_industry_code = "banking_investment_ib"
            ce_hk.industry_override_by_operator = True
            ce_hk.employer_kind = "direct"
            ce_hk.employer_kind_override_by_operator = True
            db.commit()

            await svc.enrich_canonical_employer(ce_hk.id, db, force=True)
            db.refresh(ce_hk)
            db.refresh(hk_company)
            db.refresh(sg_company)

            assert len(prompts_seen) == 2
            assert ce_hk.ai_description == "Updated description after operator override."
            assert hk_company.ai_description == ce_hk.ai_description
            assert sg_company.ai_description == ce_hk.ai_description
            # Both operator overrides strictly preserved despite LLM returning agency / recruitment_staffing!
            assert ce_hk.primary_industry_code == "banking_investment_ib"
            assert ce_hk.employer_kind == "direct"
    finally:
        engine.dispose()


# ---------------------------------------------------------------------------
# (d) BatchEnrichmentAdapter (Gemini Batch + Anthropic Batches + Prompt Caching)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_gemini_batch_adapter_submit_poll_and_settle_pydantic():
    seen_requests: list[tuple[str, str, bytes]] = []
    poll_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal poll_count
        seen_requests.append((request.method, str(request.url), request.content))
        path = request.url.path
        if path.endswith("/upload/v1beta/files"):
            return httpx.Response(200, json={"file": {"name": "files/batch-in-1"}})
        if path.endswith(":batchGenerateContent"):
            body = json.loads(request.content)
            assert body["batch"]["input_config"]["file_name"] == "files/batch-in-1"
            return httpx.Response(200, json={"name": "batches/gem-batch-42"})
        if path.endswith("/v1beta/batches/gem-batch-42"):
            poll_count += 1
            if poll_count == 1:
                return httpx.Response(
                    200,
                    json={
                        "name": "batches/gem-batch-42",
                        "metadata": {
                            "state": "JOB_STATE_RUNNING",
                            "batchStats": {"requestCount": 2},
                        },
                    },
                )
            return httpx.Response(
                200,
                json={
                    "name": "batches/gem-batch-42",
                    "done": True,
                    "metadata": {
                        "state": "JOB_STATE_SUCCEEDED",
                        "batchStats": {
                            "requestCount": 2,
                            "successfulRequestCount": 1,
                            "failedRequestCount": 1,
                        },
                    },
                    "response": {"responsesFile": "files/batch-out-42"},
                },
            )
        if path.endswith("/download/v1beta/files/batch-out-42:download"):
            valid_insight = {
                "summary": "Cloud engineer role.",
                "skills": [],
                "experience": {
                    "experience_level": "senior_level",
                    "experience_min_years": 5,
                    "experience_max_years": None,
                    "summary": "5+ years",
                    "evidence": ["5+ years AWS"],
                },
                "related_jobs": [],
                "confidence": 0.9,
            }
            lines = [
                json.dumps(
                    {
                        "key": "job-1",
                        "response": {
                            "candidates": [
                                {
                                    "content": {
                                        "parts": [{"text": json.dumps(valid_insight)}]
                                    }
                                }
                            ]
                        },
                    }
                ),
                json.dumps(
                    {
                        "key": "job-2",
                        "response": {
                            "candidates": [
                                {"content": {"parts": [{"text": "not valid json"}]}}
                            ]
                        },
                    }
                ),
            ]
            return httpx.Response(200, text="\n".join(lines))
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    adapter = GeminiBatchAdapter(
        api_key="gem-key",
        model="gemini-2.5-flash",
        http_client_factory=lambda: httpx.AsyncClient(transport=transport),
    )
    items = [
        BatchRequestItem(custom_id="job-1", user_prompt="Analyze job 1"),
        BatchRequestItem(custom_id="job-2", user_prompt="Analyze job 2"),
    ]
    jsonl = adapter.build_payload(items, shared_system_prompt="Governed skill taxonomy")
    parsed_lines = [json.loads(line) for line in jsonl.splitlines()]
    assert len(parsed_lines) == 2
    assert parsed_lines[0]["key"] == "job-1"
    assert (
        parsed_lines[0]["request"]["system_instruction"]["parts"][0]["text"]
        == "Governed skill taxonomy"
    )
    assert parsed_lines[0]["request"]["generationConfig"]["responseMimeType"] == "application/json"

    submission = await adapter.submit_batch(
        items, shared_system_prompt="Governed skill taxonomy"
    )
    assert submission.provider_batch_id == "batches/gem-batch-42"
    assert submission.request_count == 2

    first_poll = await adapter.poll_batch(submission.provider_batch_id)
    assert first_poll.status == "in_progress"
    assert not first_poll.is_terminal

    second_poll = await adapter.poll_batch(submission.provider_batch_id)
    assert second_poll.status == "completed"
    assert second_poll.is_terminal
    assert second_poll.results_uri == "files/batch-out-42"

    results = await adapter.fetch_results(
        submission.provider_batch_id,
        output_type=JobInsightOutput,
        results_uri=second_poll.results_uri,
    )
    assert len(results) == 2
    assert results[0].custom_id == "job-1"
    assert results[0].ok is True
    assert isinstance(results[0].parsed_output, JobInsightOutput)
    assert results[0].parsed_output.experience_min_years == 5
    assert results[1].custom_id == "job-2"
    assert results[1].ok is False
    assert results[1].error_message is not None


@pytest.mark.asyncio
async def test_anthropic_batch_adapter_system_prompt_caching_and_settlement():
    submitted_payload: dict = {}
    submitted_headers: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if request.method == "POST" and path == "/v1/messages/batches":
            submitted_payload.update(json.loads(request.content))
            submitted_headers.update(dict(request.headers))
            return httpx.Response(
                200,
                json={"id": "msgbatch_01abc", "processing_status": "in_progress"},
            )
        if request.method == "GET" and path == "/v1/messages/batches/msgbatch_01abc":
            return httpx.Response(
                200,
                json={
                    "id": "msgbatch_01abc",
                    "processing_status": "ended",
                    "request_counts": {
                        "processing": 0,
                        "succeeded": 1,
                        "errored": 1,
                        "canceled": 0,
                        "expired": 0,
                    },
                    "results_url": "https://api.anthropic.com/v1/messages/batches/msgbatch_01abc/results",
                },
            )
        if request.method == "GET" and path.endswith("/results"):
            profile_json = json.dumps(
                {
                    "ai_description": "Michael Page is a specialist recruitment consultancy.",
                    "employer_kind": "agency",
                    "primary_industry_code": "recruitment_staffing",
                    "confidence": 0.95,
                }
            )
            lines = [
                json.dumps(
                    {
                        "custom_id": "ce-1",
                        "result": {
                            "type": "succeeded",
                            "message": {
                                "content": [{"type": "text", "text": profile_json}],
                                "usage": {
                                    "cache_creation_input_tokens": 0,
                                    "cache_read_input_tokens": 1450,
                                },
                            },
                        },
                    }
                ),
                json.dumps(
                    {
                        "custom_id": "ce-2",
                        "result": {
                            "type": "errored",
                            "error": {"message": "overloaded"},
                        },
                    }
                ),
            ]
            return httpx.Response(200, text="\n".join(lines))
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    adapter = AnthropicBatchAdapter(
        api_key="ant-secret",
        model="claude-3-5-sonnet-20241022",
        http_client_factory=lambda: httpx.AsyncClient(transport=transport),
    )
    items = [
        BatchRequestItem(custom_id="ce-1", user_prompt="Profile Michael Page"),
        BatchRequestItem(custom_id="ce-2", user_prompt="Profile Unknown Co"),
    ]
    shared_taxonomy = "Curated 2-level Company Industry Taxonomy: ..."

    submission = await adapter.submit_batch(items, shared_system_prompt=shared_taxonomy)
    assert submission.provider_batch_id == "msgbatch_01abc"
    assert submitted_headers["anthropic-beta"] == ANTHROPIC_PROMPT_CACHING_BETA
    assert submitted_payload["requests"][0]["params"]["system"] == [
        {
            "type": "text",
            "text": shared_taxonomy,
            "cache_control": {"type": "ephemeral"},
        }
    ]

    poll = await adapter.poll_batch(submission.provider_batch_id)
    assert poll.status == "completed"
    assert poll.completed_count == 1
    assert poll.failed_count == 1

    results = await adapter.fetch_results(
        submission.provider_batch_id,
        output_type=CanonicalEmployerProfileOutput,
        results_uri=poll.results_uri,
    )
    assert len(results) == 2
    assert results[0].ok is True
    assert results[0].cache_read_input_tokens == 1450
    assert isinstance(results[0].parsed_output, CanonicalEmployerProfileOutput)
    assert results[0].parsed_output.employer_kind == "agency"
    assert results[0].parsed_output.primary_industry_code == "recruitment_staffing"
    assert results[1].ok is False
    assert results[1].error_message == "overloaded"


@pytest.mark.asyncio
async def test_mock_batch_adapter_and_factory():
    mock_adapter = MockBatchAdapter(
        responses={"p-1": {"status": "ok", "items": ["alpha"], "count": 1}},
        polls_until_complete=1,
    )
    sub = await mock_adapter.submit_batch(
        [BatchRequestItem(custom_id="p-1", user_prompt="Probe")]
    )
    assert (await mock_adapter.poll_batch(sub.provider_batch_id)).status == "in_progress"
    assert (await mock_adapter.poll_batch(sub.provider_batch_id)).status == "completed"
    settled = await mock_adapter.fetch_results(
        sub.provider_batch_id, output_type=JobsProbeOutput
    )
    assert settled[0].ok is True
    assert settled[0].parsed_output == JobsProbeOutput(
        status="ok", items=["alpha"], count=1
    )

    assert isinstance(build_batch_adapter("mock"), MockBatchAdapter)
    assert isinstance(
        build_batch_adapter("gemini", api_key="k", model="gemini-2.5-flash"),
        GeminiBatchAdapter,
    )
    assert isinstance(
        build_batch_adapter("anthropic", api_key="k", model="claude-3-5-sonnet-20241022"),
        AnthropicBatchAdapter,
    )
    with pytest.raises(LLMCapabilityError):
        build_batch_adapter("zhipu", api_key="k")


def test_run_models_and_schemas_expose_execution_mode_batch_and_prefect_columns():
    engine, factory = _sqlite_session_factory(EnrichmentRun, CompanyEnrichmentRun)
    try:
        with factory() as db:
            job_run = EnrichmentRun(
                source_type="manual_selection",
                status="pending",
                execution_mode="batch",
                provider_batch_id="batches/gem-1",
                prefect_flow_run_id="flow-run-123",
                job_ids=[],
                total_items=0,
                pending_items=0,
            )
            company_run = CompanyEnrichmentRun(
                status="pending",
                execution_mode="interactive",
                provider_batch_id=None,
                prefect_flow_run_id="flow-run-456",
                total_items=0,
                pending_items=0,
                requested_limit=10,
            )
            db.add_all([job_run, company_run])
            db.commit()
            db.refresh(job_run)
            db.refresh(company_run)

            job_dto = EnrichmentRunResponseSchema.model_validate(job_run)
            assert job_dto.execution_mode == "batch"
            assert job_dto.provider_batch_id == "batches/gem-1"
            assert job_dto.prefect_flow_run_id == "flow-run-123"

            company_dto = CompanyEnrichmentRunResponseSchema.model_validate(company_run)
            assert company_dto.execution_mode == "interactive"
            assert company_dto.prefect_flow_run_id == "flow-run-456"

            # CheckConstraint rejects unknown execution_mode
            bad_run = EnrichmentRun(
                source_type="manual_selection",
                status="pending",
                execution_mode="invalid_mode",
                job_ids=[],
                total_items=0,
                pending_items=0,
            )
            db.add(bad_run)
            with pytest.raises(IntegrityError):
                db.commit()
            db.rollback()

        create_req = EnrichmentRunCreateSchema(all_pending_acknowledged=True)
        assert create_req.execution_mode == "interactive"
        batch_req = CompanyEnrichmentRunCreateSchema(
            requested_limit=50, execution_mode="batch"
        )
        assert batch_req.execution_mode == "batch"
        assert CompaniesProbeOutput(status="OK").status == "OK"
    finally:
        engine.dispose()
