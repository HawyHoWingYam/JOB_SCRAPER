import uuid
from datetime import datetime

from app.database import Base
from app.models import Company, CompanyEnrichmentRun, CompanyEnrichmentRunItem
from app.services.company_enrichment_run_service import CompanyEnrichmentRunService
from app.services.startup_recovery_service import (
    COMPANY_RESTART_MESSAGE,
    StartupRecoveryService,
)
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


@compiles(UUID, "sqlite")
def compile_uuid_for_sqlite(_type, _compiler, **_kwargs):
    return "CHAR(32)"


def _session_factory():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(
        engine,
        tables=[
            Company.__table__,
            CompanyEnrichmentRun.__table__,
            CompanyEnrichmentRunItem.__table__,
        ],
    )
    return engine, sessionmaker(bind=engine, expire_on_commit=False)


def _seed_run(factory, *, status="pending", item_status="pending"):
    company_id = uuid.uuid4()
    with factory() as db:
        company = Company(
            id=company_id,
            company_id=f"company-{company_id}",
            source_site="manual",
            source_company_id=f"company-{company_id}",
            name="Recovery company",
            created_at=datetime(2026, 10, 1),
        )
        run = CompanyEnrichmentRun(
            status=status,
            total_items=1,
            pending_items=1 if item_status == "pending" else 0,
            completed_items=0,
            failed_items=0,
            mode="generate_missing",
            requested_limit=1,
        )
        db.add_all([company, run])
        db.flush()
        db.add(
            CompanyEnrichmentRunItem(
                run_id=run.id,
                company_id=company_id,
                position=0,
                status=item_status,
            )
        )
        db.commit()
        return run.id


def test_startup_recovery_preserves_a_committed_queued_run():
    engine, factory = _session_factory()
    try:
        run_id = _seed_run(factory)
        with factory() as db:
            recovered = StartupRecoveryService(db).recover_interrupted_operations(
                recover_ai_runs=False,
                recover_company_runs=True,
                recover_crawl_jobs=False,
                recover_schedule_executions=False,
            )
            run = db.get(CompanyEnrichmentRun, run_id)
            item = db.query(CompanyEnrichmentRunItem).filter_by(run_id=run_id).one()

        assert recovered["company_runs_recovered"] == 0
        assert run.status == "pending"
        assert item.status == "pending"
        assert item.error_message is None
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_started_company_run_is_recovered_and_claim_is_single_owner():
    engine, factory = _session_factory()
    try:
        run_id = _seed_run(factory, status="running", item_status="running")
        with factory() as db:
            recovered = StartupRecoveryService(db).recover_interrupted_operations(
                recover_ai_runs=False,
                recover_company_runs=True,
                recover_crawl_jobs=False,
                recover_schedule_executions=False,
            )
            run = db.get(CompanyEnrichmentRun, run_id)
            item = db.query(CompanyEnrichmentRunItem).filter_by(run_id=run_id).one()

        assert recovered["company_runs_recovered"] == 1
        assert run.status == "failed"
        assert run.error_message == COMPANY_RESTART_MESSAGE
        assert item.status == "failed"
        assert item.error_message == COMPANY_RESTART_MESSAGE

        queued_id = _seed_run(factory)
        with factory() as db:
            service = CompanyEnrichmentRunService(db)
            first = service.claim_run(queued_id)
            second = service.claim_run(queued_id)

        assert first is not None
        assert first.status == "running"
        assert second is None
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_pending_run_with_started_item_is_recovered_instead_of_rescheduled():
    engine, factory = _session_factory()
    try:
        run_id = _seed_run(factory, item_status="running")
        with factory() as db:
            run = db.get(CompanyEnrichmentRun, run_id)
            run.status = "pending"
            run.pending_items = 1
            run.completed_items = 0
            db.commit()

            recovered = StartupRecoveryService(db).recover_interrupted_operations(
                recover_ai_runs=False,
                recover_company_runs=True,
                recover_crawl_jobs=False,
                recover_schedule_executions=False,
            )
            service = CompanyEnrichmentRunService(db)
            assert service.list_resumable_run_ids() == []
            run = db.get(CompanyEnrichmentRun, run_id)

        assert recovered["company_runs_recovered"] == 1
        assert run.status == "failed"
        assert run.completed_items == 0
        assert run.failed_items == 1
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_empty_pending_run_is_not_resumable_or_claimable():
    engine, factory = _session_factory()
    try:
        with factory() as db:
            run = CompanyEnrichmentRun(
                status="pending",
                total_items=0,
                pending_items=0,
                completed_items=0,
                failed_items=0,
                mode="generate_missing",
                requested_limit=1,
            )
            db.add(run)
            db.commit()
            run_id = run.id

            service = CompanyEnrichmentRunService(db)
            assert service.list_resumable_run_ids() == []
            assert service.claim_run(run_id) is None
            assert db.get(CompanyEnrichmentRun, run_id).status == "pending"
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_pending_run_with_started_timestamp_is_recovered():
    engine, factory = _session_factory()
    try:
        run_id = _seed_run(factory)
        with factory() as db:
            run = db.get(CompanyEnrichmentRun, run_id)
            run.started_at = datetime(2026, 10, 9)
            db.commit()

            recovered = StartupRecoveryService(db).recover_interrupted_operations(
                recover_ai_runs=False,
                recover_company_runs=True,
                recover_crawl_jobs=False,
                recover_schedule_executions=False,
            )
            service = CompanyEnrichmentRunService(db)
            assert service.list_resumable_run_ids() == []
            assert service.claim_run(run_id) is None
            run = db.get(CompanyEnrichmentRun, run_id)

        assert recovered["company_runs_recovered"] == 1
        assert run.status == "failed"
        assert run.error_message == COMPANY_RESTART_MESSAGE
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def test_api_startup_recovery_reschedules_queued_runs(monkeypatch):
    from app import main

    class FakeDatabase:
        def __init__(self):
            self.commits = 0
            self.closed = False

        def commit(self):
            self.commits += 1

        def close(self):
            self.closed = True

    class FakeLauncher:
        def recover_stale_executions(self):
            return 2

        def recover_pending_cancellations(self):
            return 1

    class FakeRecovery:
        def __init__(self, _db):
            pass

        def recover_interrupted_operations(self, **_kwargs):
            return {"company_runs_recovered": 0}

    class FakeRunService:
        def __init__(self, _db):
            pass

        def list_resumable_run_ids(self):
            return ["queued-a", "queued-b"]

    database = FakeDatabase()
    scheduled = []

    def record_task(coroutine):
        coroutine.close()
        scheduled.append(True)

    monkeypatch.setattr(main, "SessionLocal", lambda: database)
    monkeypatch.setattr(main, "CrawlJobExecutionLauncher", FakeLauncher)
    monkeypatch.setattr(main, "StartupRecoveryService", FakeRecovery)
    monkeypatch.setattr(main, "CompanyEnrichmentRunService", FakeRunService)
    monkeypatch.setattr(main.asyncio, "create_task", record_task)

    summary = main.run_api_startup_recovery()

    assert summary["company_runs_rescheduled"] == 2
    assert summary["stale_crawl_executions_recovered"] == 2
    assert summary["crawl_cancellations_supervised"] == 1
    assert len(scheduled) == 2
    assert database.commits == 1
    assert database.closed is True
