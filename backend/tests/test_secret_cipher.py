from __future__ import annotations

import json
import logging

import pytest
import sqlalchemy as sa
from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai import llm_client
from app.api import settings as settings_api
from app.config import settings
from app.database import get_db
from app.models.app_runtime_settings import AppRuntimeSettings
from app.security import (
    ENC_PREFIX,
    RUNTIME_SECRET_COLUMNS,
    SecretCipher,
    encrypt_existing_runtime_api_keys,
    is_encrypted,
    reset_plaintext_warning_state,
)
from app.services import ai_runtime_settings_service as runtime_service
from app.services.ai_runtime_settings_service import (
    SECRET_FIELD_NAMES,
    AIRuntimeSettingsService,
    ProfileRuntimeNotReadyError,
)


@pytest.fixture()
def settings_http_env(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    AppRuntimeSettings.__table__.create(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(runtime_service, "SessionLocal", factory)
    monkeypatch.setattr(llm_client, "SessionLocal", factory)
    llm_client.reset_client()

    def override_db():
        with factory() as db:
            yield db

    app = FastAPI()
    app.include_router(settings_api.router)
    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as client:
            yield client, engine, factory
    finally:
        llm_client.reset_client()
        engine.dispose()


def _read_raw_secret_columns(engine) -> dict[str, str | None]:
    cols = ", ".join(RUNTIME_SECRET_COLUMNS)
    with engine.connect() as conn:
        row = conn.execute(
            sa.text(f"SELECT {cols} FROM app_runtime_settings WHERE id = 1")
        ).mappings().one()
        return dict(row)


def test_secret_cipher_fernet_key_round_trip_and_direct_interop():
    raw_key_bytes = Fernet.generate_key()
    raw_key_str = raw_key_bytes.decode("ascii")
    cipher = SecretCipher(raw_key_str)
    assert cipher.is_configured is True

    plaintext = "sk-ant-api03-roundtrip-secret-9876"
    encrypted = cipher.encrypt(plaintext)
    assert encrypted is not None
    assert encrypted.startswith(ENC_PREFIX)
    assert is_encrypted(encrypted) is True
    assert plaintext not in encrypted

    # Interoperable directly with cryptography.fernet.Fernet using the same raw key
    direct_fernet = Fernet(raw_key_bytes)
    assert (
        direct_fernet.decrypt(encrypted[len(ENC_PREFIX) :].encode("ascii")).decode("utf-8")
        == plaintext
    )
    external_wrapped = f"{ENC_PREFIX}{direct_fernet.encrypt(b'sk-external-1234').decode('ascii')}"
    assert cipher.decrypt(external_wrapped) == ("sk-external-1234", False)

    # Also accepts raw bytes directly
    bytes_cipher = SecretCipher(raw_key_bytes)
    assert bytes_cipher.decrypt(encrypted) == (plaintext, False)


def test_secret_cipher_passphrase_derivation_is_deterministic():
    passphrase = "operator-local-passphrase-秘密鑰匙-2026"
    cipher_a = SecretCipher(passphrase)
    cipher_b = SecretCipher(passphrase)
    other_cipher = SecretCipher("different-passphrase")

    encrypted = cipher_a.encrypt("sk-gemini-passphrase-5555")
    assert encrypted is not None
    assert encrypted.startswith(ENC_PREFIX)
    assert cipher_b.decrypt(encrypted) == ("sk-gemini-passphrase-5555", False)
    assert other_cipher.decrypt(encrypted) == (None, True)


def test_secret_cipher_idempotency_and_empty_values():
    cipher = SecretCipher(Fernet.generate_key().decode("ascii"))

    assert cipher.encrypt(None) is None
    assert cipher.encrypt("") is None
    assert cipher.encrypt("   ") is None
    assert cipher.decrypt(None) == (None, False)
    assert cipher.decrypt("") == (None, False)
    assert cipher.decrypt("   ") == (None, False)
    assert is_encrypted(None) is False
    assert is_encrypted("") is False
    assert is_encrypted("sk-plain-value") is False

    once = cipher.encrypt("sk-idempotent-value")
    twice = cipher.encrypt(once)
    assert twice == once
    assert cipher.decrypt(twice) == ("sk-idempotent-value", False)


def test_secret_cipher_unconfigured_preserves_plaintext_and_warns_once(
    monkeypatch, caplog
):
    monkeypatch.setattr(settings, "app_secret_key", None)
    reset_plaintext_warning_state()

    cipher = SecretCipher()
    assert cipher.is_configured is False

    with caplog.at_level(logging.WARNING, logger="app.security.secret_cipher"):
        first = cipher.encrypt("sk-dev-secret-alpha")
        second = cipher.encrypt("sk-dev-secret-beta")

    assert first == "sk-dev-secret-alpha"
    assert second == "sk-dev-secret-beta"
    plaintext_warnings = [
        rec.message
        for rec in caplog.records
        if "APP_SECRET_KEY is not configured" in rec.message
    ]
    assert len(plaintext_warnings) == 1
    assert "sk-dev-secret-alpha" not in caplog.text
    assert "sk-dev-secret-beta" not in caplog.text

    # Legacy plaintext decrypts cleanly when unconfigured
    assert cipher.decrypt("sk-dev-secret-alpha") == ("sk-dev-secret-alpha", False)

    # Encrypted token without APP_SECRET_KEY returns unreadable flag without crashing
    encrypted_elsewhere = SecretCipher("some-key").encrypt("sk-locked-secret")
    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="app.security.secret_cipher"):
        decrypted, unreadable = cipher.decrypt(
            encrypted_elsewhere, field_name="anthropic_api_key"
        )
    assert decrypted is None
    assert unreadable is True
    assert "anthropic_api_key" in caplog.text
    assert encrypted_elsewhere not in caplog.text


def test_secret_cipher_invalid_and_malformed_tokens_do_not_crash(caplog):
    cipher = SecretCipher(Fernet.generate_key().decode("ascii"))
    wrong_cipher = SecretCipher(Fernet.generate_key().decode("ascii"))

    encrypted = cipher.encrypt("sk-secret-value")
    with caplog.at_level(logging.WARNING, logger="app.security.secret_cipher"):
        assert wrong_cipher.decrypt(encrypted, field_name="gemini_api_key") == (None, True)
        assert cipher.decrypt(ENC_PREFIX, field_name="custom_api_key") == (None, True)
        assert cipher.decrypt(f"{ENC_PREFIX}not-valid-fernet", field_name="zhipu_api_key") == (
            None,
            True,
        )

    assert "sk-secret-value" not in caplog.text
    assert "gemini_api_key" in caplog.text


def test_put_and_get_settings_encrypt_all_8_keys_at_rest_and_mask_plaintext(
    settings_http_env, monkeypatch
):
    client, engine, factory = settings_http_env
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(settings, "app_secret_key", key)

    secret_payload = {
        "llm_provider": "anthropic",
        "anthropic_api_key": "sk-ant-jobs-11112222",
        "anthropic_model": "claude-sonnet-4-5",
        "gemini_api_key": "gem-jobs-key-33334444",
        "gemini_model": "gemini-2.5-flash",
        "custom_api_key": "cust-jobs-key-55556666",
        "custom_model": "deepseek-chat",
        "custom_base_url": "https://api.example.test/v1",
        "custom_api_format": "openai_chat_completions",
        "zhipu_api_key": "zhipu-jobs-key-77778888",
        "company_llm_provider": "custom",
        "company_anthropic_api_key": "sk-ant-comp-aaaa1111",
        "company_anthropic_model": "claude-sonnet-4-5",
        "company_gemini_api_key": "gem-comp-key-bbbb2222",
        "company_gemini_model": "gemini-2.5-flash",
        "company_custom_api_key": "cust-comp-key-cccc3333",
        "company_custom_model": "grok-4.5",
        "company_custom_base_url": "https://company.example.test/v1",
        "company_custom_api_format": "openai_chat_completions",
        "company_zhipu_api_key": "zhipu-comp-key-dddd4444",
    }

    put_resp = client.put("/api/settings/ai", json=secret_payload)
    assert put_resp.status_code == 200

    # Raw DB columns must store Fernet ciphertext, never plaintext
    raw_columns = _read_raw_secret_columns(engine)
    assert set(raw_columns.keys()) == SECRET_FIELD_NAMES
    for column_name, raw_value in raw_columns.items():
        plaintext = secret_payload[column_name]
        assert raw_value is not None
        assert raw_value.startswith(ENC_PREFIX), f"{column_name} was not encrypted"
        assert plaintext not in raw_value

    # GET /api/settings/ai returns has_api_key=True + real key masked preview (never enc:v1:...)
    get_resp = client.get("/api/settings/ai")
    assert get_resp.status_code == 200
    body = get_resp.json()
    raw_json = json.dumps(body)
    assert ENC_PREFIX not in raw_json
    for column_name in RUNTIME_SECRET_COLUMNS:
        assert secret_payload[column_name] not in raw_json

    persisted = body["persisted_config"]
    expected_previews = {
        "anthropic": "sk-a...2222",
        "gemini": "gem-...4444",
        "custom": "cust...6666",
        "zhipu": "zhip...8888",
        "company_anthropic": "sk-a...1111",
        "company_gemini": "gem-...2222",
        "company_custom": "cust...3333",
        "company_zhipu": "zhip...4444",
    }
    for provider_key, expected_preview in expected_previews.items():
        assert persisted[provider_key]["has_api_key"] is True
        assert persisted[provider_key]["api_key_preview"] == expected_preview
        assert persisted[provider_key]["api_key_unreadable"] is False

    # Effective settings decrypt transparently for runtime LLM clients
    with factory() as db:
        service = AIRuntimeSettingsService(db)
        jobs_effective = service.get_effective_settings("jobs")
        companies_effective = service.get_effective_settings("companies")
        assert jobs_effective.anthropic_api_key == secret_payload["anthropic_api_key"]
        assert jobs_effective.gemini_api_key == secret_payload["gemini_api_key"]
        assert jobs_effective.custom_api_key == secret_payload["custom_api_key"]
        assert jobs_effective.zhipu_api_key == secret_payload["zhipu_api_key"]
        assert companies_effective.anthropic_api_key == secret_payload["company_anthropic_api_key"]
        assert companies_effective.gemini_api_key == secret_payload["company_gemini_api_key"]
        assert companies_effective.custom_api_key == secret_payload["company_custom_api_key"]
        assert companies_effective.zhipu_api_key == secret_payload["company_zhipu_api_key"]

        # Draft probe with empty API key preserves decrypted saved secret (not ciphertext)
        draft = service.draft_profile_values_from_payload(
            "jobs",
            {
                "llm_provider": "custom",
                "custom_api_key": "",
                "custom_model": "deepseek-chat",
                "custom_base_url": "https://api.example.test/v1",
                "custom_api_format": "openai_chat_completions",
            },
        )
        assert draft["custom_api_key"] == secret_payload["custom_api_key"]


def test_fingerprint_and_readiness_stay_deterministic_across_reencryption(
    settings_http_env, monkeypatch
):
    client, engine, factory = settings_http_env
    monkeypatch.setattr(settings, "app_secret_key", Fernet.generate_key().decode("ascii"))

    payload = {
        "llm_provider": "anthropic",
        "anthropic_api_key": "sk-ant-stable-fingerprint-7890",
        "anthropic_model": "claude-sonnet-4-5",
    }
    assert client.put("/api/settings/ai", json=payload).status_code == 200
    raw_before = _read_raw_secret_columns(engine)["anthropic_api_key"]
    assert raw_before is not None and raw_before.startswith(ENC_PREFIX)

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        values_before = service._row_values(service.get_or_create())
        fp_before = service.build_config_fingerprint("jobs", values_before)
        service.record_profile_test_result(
            "jobs",
            ok=True,
            configured_provider="anthropic",
            model="claude-sonnet-4-5",
            latency_ms=15,
            config_fingerprint=fp_before,
            error_message=None,
        )
        db.commit()
        assert service.get_profile_runtime_metadata("jobs").is_ready is True

    # Re-save the exact same plaintext key -> new Fernet IV/ciphertext, identical fingerprint
    resave = client.put(
        "/api/settings/ai",
        json={"anthropic_api_key": payload["anthropic_api_key"]},
    )
    assert resave.status_code == 200
    raw_after = _read_raw_secret_columns(engine)["anthropic_api_key"]
    assert raw_after is not None and raw_after.startswith(ENC_PREFIX)
    assert raw_after != raw_before

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        values_after = service._row_values(service.get_or_create())
        fp_after = service.build_config_fingerprint("jobs", values_after)
        assert fp_after == fp_before
        metadata = service.get_profile_runtime_metadata("jobs")
        assert metadata.is_ready is True
        assert metadata.requires_test is False


def test_legacy_plaintext_read_and_upgrade_on_update_settings(
    settings_http_env, monkeypatch
):
    client, engine, factory = settings_http_env
    monkeypatch.setattr(settings, "app_secret_key", Fernet.generate_key().decode("ascii"))

    # Seed a legacy plaintext row directly via SQL
    with engine.begin() as conn:
        conn.execute(
            sa.text(
                """
                INSERT INTO app_runtime_settings (
                    id, llm_provider, anthropic_api_key, anthropic_model, updated_at
                ) VALUES (
                    1, 'anthropic', 'sk-legacy-plain-1234', 'claude-sonnet-4-5', CURRENT_TIMESTAMP
                )
                """
            )
        )

    # Reading legacy plaintext works transparently while APP_SECRET_KEY is configured
    get_resp = client.get("/api/settings/ai")
    assert get_resp.status_code == 200
    assert get_resp.json()["persisted_config"]["anthropic"]["has_api_key"] is True
    assert get_resp.json()["persisted_config"]["anthropic"]["api_key_preview"] == "sk-l...1234"
    assert get_resp.json()["persisted_config"]["anthropic"]["api_key_unreadable"] is False

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        fp_legacy = service.build_config_fingerprint(
            "jobs", service._row_values(service.get_or_create())
        )
        assert service.get_effective_settings("jobs").anthropic_api_key == "sk-legacy-plain-1234"

    # Saving an unrelated field upgrades legacy plaintext in DB to encrypted ciphertext
    put_resp = client.put("/api/settings/ai", json={"ai_enrichment_run_concurrency": 6})
    assert put_resp.status_code == 200

    raw_after = _read_raw_secret_columns(engine)["anthropic_api_key"]
    assert raw_after is not None
    assert raw_after.startswith(ENC_PREFIX)
    assert "sk-legacy-plain-1234" not in raw_after

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        fp_encrypted = service.build_config_fingerprint(
            "jobs", service._row_values(service.get_or_create())
        )
        assert fp_encrypted == fp_legacy
        assert service.get_effective_settings("jobs").anthropic_api_key == "sk-legacy-plain-1234"


def test_invalid_token_when_app_secret_key_changes_is_handled_gracefully(
    settings_http_env, monkeypatch, caplog
):
    client, engine, factory = settings_http_env
    key_v1 = Fernet.generate_key().decode("ascii")
    key_v2 = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(settings, "app_secret_key", key_v1)

    assert (
        client.put(
            "/api/settings/ai",
            json={
                "llm_provider": "anthropic",
                "anthropic_api_key": "sk-ant-key-v1-9999",
                "anthropic_model": "claude-sonnet-4-5",
                "zhipu_api_key": "zhipu-inactive-key-8888",
            },
        ).status_code
        == 200
    )

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        fp = service.build_config_fingerprint("jobs", service._row_values(service.get_or_create()))
        service.record_profile_test_result(
            "jobs",
            ok=True,
            configured_provider="anthropic",
            model="claude-sonnet-4-5",
            latency_ms=12,
            config_fingerprint=fp,
            error_message=None,
        )
        db.commit()

    raw_zhipu_v1 = _read_raw_secret_columns(engine)["zhipu_api_key"]

    # Rotate APP_SECRET_KEY -> old ciphertexts now trigger InvalidToken
    monkeypatch.setattr(settings, "app_secret_key", key_v2)
    llm_client.reset_client()

    with caplog.at_level(logging.WARNING, logger="app.security.secret_cipher"):
        resp = client.get("/api/settings/ai")

    assert resp.status_code == 200
    body = resp.json()
    assert body["persisted_config"]["anthropic"]["has_api_key"] is False
    assert body["persisted_config"]["anthropic"]["api_key_preview"] is None
    assert body["persisted_config"]["anthropic"]["api_key_unreadable"] is True
    assert body["effective_config"]["anthropic"]["has_api_key"] is False
    assert body["runtime_status"]["is_ready"] is False
    assert body["runtime_status"]["is_degraded"] is True
    assert "APP_SECRET_KEY" in (body["runtime_status"]["degradation_reason"] or "")
    assert "sk-ant-key-v1-9999" not in caplog.text

    with factory() as db:
        service = AIRuntimeSettingsService(db)
        with pytest.raises(ProfileRuntimeNotReadyError) as exc_info:
            service.ensure_profile_runtime_ready("jobs")
        assert "APP_SECRET_KEY" in str(exc_info.value)

    # Also test clearing APP_SECRET_KEY entirely -> still HTTP 200 with unreadable flag
    monkeypatch.setattr(settings, "app_secret_key", None)
    llm_client.reset_client()
    cleared_resp = client.get("/api/settings/ai")
    assert cleared_resp.status_code == 200
    cleared_body = cleared_resp.json()
    assert cleared_body["persisted_config"]["anthropic"]["has_api_key"] is False
    assert cleared_body["persisted_config"]["anthropic"]["api_key_preview"] is None
    assert cleared_body["persisted_config"]["anthropic"]["api_key_unreadable"] is True
    assert cleared_body["runtime_status"]["is_ready"] is False

    # Re-entering Anthropic under key_v2 recovers it while preserving untouched zhipu ciphertext
    monkeypatch.setattr(settings, "app_secret_key", key_v2)
    llm_client.reset_client()
    recover = client.put(
        "/api/settings/ai",
        json={"anthropic_api_key": "sk-ant-key-v2-7777"},
    )
    assert recover.status_code == 200
    recovered_body = recover.json()
    assert recovered_body["persisted_config"]["anthropic"]["has_api_key"] is True
    assert recovered_body["persisted_config"]["anthropic"]["api_key_preview"] == "sk-a...7777"
    assert recovered_body["persisted_config"]["anthropic"]["api_key_unreadable"] is False
    assert _read_raw_secret_columns(engine)["zhipu_api_key"] == raw_zhipu_v1


def test_encrypt_existing_runtime_api_keys_migration_is_idempotent_and_safe(monkeypatch):
    assert set(RUNTIME_SECRET_COLUMNS) == SECRET_FIELD_NAMES

    engine = create_engine("sqlite:///:memory:")
    try:
        key = Fernet.generate_key().decode("ascii")
        # Safe no-op when table does not exist yet
        with engine.begin() as conn:
            assert encrypt_existing_runtime_api_keys(conn, secret_key=key) == 0

        AppRuntimeSettings.__table__.create(engine)
        cipher = SecretCipher(key)
        pre_encrypted_gemini = cipher.encrypt("gem-already-encrypted-2222")
        pre_encrypted_company_zhipu = cipher.encrypt("zhipu-already-encrypted-8888")

        with engine.begin() as conn:
            conn.execute(
                sa.text(
                    """
                    INSERT INTO app_runtime_settings (
                        id,
                        anthropic_api_key,
                        gemini_api_key,
                        custom_api_key,
                        zhipu_api_key,
                        company_anthropic_api_key,
                        company_gemini_api_key,
                        company_custom_api_key,
                        company_zhipu_api_key,
                        updated_at
                    ) VALUES (
                        1,
                        :anthropic_api_key,
                        :gemini_api_key,
                        :custom_api_key,
                        :zhipu_api_key,
                        :company_anthropic_api_key,
                        :company_gemini_api_key,
                        :company_custom_api_key,
                        :company_zhipu_api_key,
                        CURRENT_TIMESTAMP
                    )
                    """
                ),
                {
                    "anthropic_api_key": "sk-ant-legacy-1111",
                    "gemini_api_key": pre_encrypted_gemini,
                    "custom_api_key": "",
                    "zhipu_api_key": None,
                    "company_anthropic_api_key": "sk-ant-comp-legacy-5555",
                    "company_gemini_api_key": "  gem-comp-legacy-6666  ",
                    "company_custom_api_key": "cust-comp-legacy-7777",
                    "company_zhipu_api_key": pre_encrypted_company_zhipu,
                },
            )

        # Safe no-op when APP_SECRET_KEY / secret_key is unset
        monkeypatch.setattr(settings, "app_secret_key", None)
        with engine.begin() as conn:
            assert encrypt_existing_runtime_api_keys(conn) == 0
            assert encrypt_existing_runtime_api_keys(conn, secret_key="") == 0
        assert _read_raw_secret_columns(engine)["anthropic_api_key"] == "sk-ant-legacy-1111"

        # First migration run encrypts exactly the 4 plaintext non-empty columns
        with engine.begin() as conn:
            encrypted_count = encrypt_existing_runtime_api_keys(conn, secret_key=key)
        assert encrypted_count == 4

        raw_after_first = _read_raw_secret_columns(engine)
        assert raw_after_first["anthropic_api_key"].startswith(ENC_PREFIX)
        assert raw_after_first["gemini_api_key"] == pre_encrypted_gemini
        assert raw_after_first["custom_api_key"] == ""
        assert raw_after_first["zhipu_api_key"] is None
        assert raw_after_first["company_anthropic_api_key"].startswith(ENC_PREFIX)
        assert raw_after_first["company_gemini_api_key"].startswith(ENC_PREFIX)
        assert raw_after_first["company_custom_api_key"].startswith(ENC_PREFIX)
        assert raw_after_first["company_zhipu_api_key"] == pre_encrypted_company_zhipu

        # Second migration run via Session is strictly idempotent (0 updates, identical ciphertexts)
        with sessionmaker(bind=engine)() as db:
            assert encrypt_existing_runtime_api_keys(db, secret_key=key) == 0
        assert _read_raw_secret_columns(engine) == raw_after_first

        # Verify all migrated keys decrypt cleanly through AIRuntimeSettingsService
        monkeypatch.setattr(settings, "app_secret_key", key)
        with sessionmaker(bind=engine)() as db:
            service = AIRuntimeSettingsService(db)
            jobs = service.get_effective_settings("jobs")
            companies = service.get_effective_settings("companies")
            assert jobs.anthropic_api_key == "sk-ant-legacy-1111"
            assert jobs.gemini_api_key == "gem-already-encrypted-2222"
            assert jobs.custom_api_key is None
            assert jobs.zhipu_api_key is None
            assert companies.anthropic_api_key == "sk-ant-comp-legacy-5555"
            assert companies.gemini_api_key == "gem-comp-legacy-6666"
            assert companies.custom_api_key == "cust-comp-legacy-7777"
            assert companies.zhipu_api_key == "zhipu-already-encrypted-8888"
    finally:
        engine.dispose()
