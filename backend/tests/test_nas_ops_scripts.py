"""Automated unit & contract tests for NAS ops scripts and GitHub Actions workflow (#363)."""

from __future__ import annotations

import os
import re
import stat
import subprocess
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
NAS_DIR = REPO_ROOT / "deploy" / "nas"
WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "deploy-nas.yml"
EXECUTABLE_SCRIPTS = ("backup.sh", "smoke.sh", "deploy.sh", "rollback.sh")
ALL_SHELL_FILES = ("_common.sh", *EXECUTABLE_SCRIPTS)


def _write_executable(path: Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")
    path.chmod(0o755)


def _init_git_pair(tmp_path: Path, branch: str = "feat/platform-upgrade-2026") -> tuple[Path, Path]:
    """Create a bare origin repo and a NAS clone containing deploy/nas scripts."""
    origin = tmp_path / "origin.git"
    nas_repo = tmp_path / "nas_repo"
    subprocess.run(["git", "init", "--bare", "-b", branch, str(origin)], check=True, capture_output=True)
    subprocess.run(["git", "clone", str(origin), str(nas_repo)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(nas_repo), "config", "user.email", "test@example.com"], check=True)
    subprocess.run(["git", "-C", str(nas_repo), "config", "user.name", "Test User"], check=True)

    nas_scripts_dir = nas_repo / "deploy" / "nas"
    nas_scripts_dir.mkdir(parents=True, exist_ok=True)
    for name in ALL_SHELL_FILES:
        dst = nas_scripts_dir / name
        dst.write_text((NAS_DIR / name).read_text(encoding="utf-8"), encoding="utf-8")
        dst.chmod(0o755 if name in EXECUTABLE_SCRIPTS else 0o644)
    (nas_repo / "docker-compose.yml").write_text("services: {}\n", encoding="utf-8")
    (nas_repo / "docker-compose.nas.yml").write_text("services: {}\n", encoding="utf-8")
    (nas_repo / "app.txt").write_text("v1\n", encoding="utf-8")

    subprocess.run(["git", "-C", str(nas_repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(nas_repo), "commit", "-m", "initial"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(nas_repo), "push", "-u", "origin", branch], check=True, capture_output=True)

    # Untracked NAS-only runtime files (must not trigger dirty-tracked guard)
    (nas_repo / ".env").write_text("DEBUG=false\n", encoding="utf-8")
    (nas_repo / "deploy" / "nas" / "auth.caddy").write_text("basic_auth {\n\tfamily placeholder\n}\n", encoding="utf-8")
    return origin, nas_repo


def _make_fake_bin(
    tmp_path: Path,
    *,
    restore_ok: bool = True,
    active_crawl: int = 0,
    manual_action: int = 0,
    active_prefect: bool = False,
    bad_port: bool = False,
    call_log: Path | None = None,
) -> Path:
    """Create stubbed docker, curl, and ss executables on PATH."""
    bin_dir = tmp_path / "fake_bin"
    bin_dir.mkdir(parents=True, exist_ok=True)

    restore_rc = "0" if restore_ok else "1"
    log_line = f'printf "%s\\n" "$*" >> "{call_log}"' if call_log is not None else ":"
    docker_stub = f"""#!/usr/bin/env bash
set -e
{log_line}
cmd="$1"
shift || true
case "$cmd" in
  exec)
    while [[ "$1" == -* ]]; do shift; done
    container="$1"; shift
    sub="$1"; shift || true
    case "$sub" in
      pg_isready) exit 0 ;;
      pg_dump) printf 'PGDMP_FAKE_ARCHIVE_%s\\n' "$$" ;;
      pg_restore)
        if [[ "${{1:-}}" == "-l" ]]; then
          cat >/dev/null
          exit {restore_rc}
        fi
        cat >/dev/null
        exit 0
        ;;
      psql)
        query="$*"
        if [[ "$query" == *"alembic_version"* ]]; then
          echo "0012_crawl_perf_indexes"
        elif [[ "$query" == *"crawl_manual_action"* ]]; then
          echo "crawl_jobs:{active_crawl}"
          echo "crawl_manual_action:{manual_action}"
          echo "enrichment_runs:0"
          echo "company_enrichment_runs:0"
        else
          echo "OK"
        fi
        exit 0
        ;;
      wget)
        echo "ok"
        exit 0
        ;;
      caddy) exit 0 ;;
      sh) exit 0 ;;
    esac
    ;;
  inspect)
    fmt=""
    if [[ "$1" == "-f" ]]; then fmt="$2"; shift 2; fi
    if [[ "$fmt" == *"State.Running"* ]]; then
      echo "true"
    elif [[ "$fmt" == *"ExitCode"* ]]; then
      echo "exited:0"
    elif [[ "$fmt" == *"State.Health"* ]]; then
      echo "healthy"
    else
      echo "running"
    fi
    exit 0
    ;;
  compose)
    for arg in "$@"; do
      if [[ "$arg" == "ps" ]]; then
        echo "fake-container-id"
        exit 0
      fi
    done
    exit 0
    ;;
esac
exit 0
"""
    _write_executable(bin_dir / "docker", docker_stub)

    prefect_runs = '[{"id":"run-1","name":"crawl-test","state_type":"RUNNING"}]' if active_prefect else "[]"
    curl_stub = f"""#!/usr/bin/env bash
set -e
args="$*"
url=""
for a in "$@"; do
  case "$a" in http://*|https://*) url="$a" ;; esac
done
if [[ "$args" == *"%{{http_code}}"* ]]; then
  if [[ "$url" == *":8080/"* || "$url" == *":8080/api/"* || "$url" == *":8080/_gateway/"* ]]; then
    if [[ "$args" == *"-K -"* ]]; then
      cat >/dev/null
      if [[ "$url" == *"/docs"* || "$url" == *"/openapi.json"* ]]; then
        printf '404'
      else
        printf '200'
      fi
    else
      printf '401'
    fi
    exit 0
  fi
  printf '200'
  exit 0
fi
if [[ "$url" == *":7700/health"* ]]; then
  printf '{{"status":"available"}}'
elif [[ "$url" == *":4200/api/health"* ]]; then
  printf 'true'
elif [[ "$url" == *":4200/api/work_pools/filter"* ]]; then
  printf '[{{"name":"default","status":"READY"}},{{"name":"crawler","status":"READY"}}]'
elif [[ "$url" == *":4200/api/flow_runs/filter"* ]]; then
  printf '{prefect_runs}'
else
  printf '{{}}'
fi
"""
    _write_executable(bin_dir / "curl", curl_stub)

    bind_host = "0.0.0.0" if bad_port else "127.0.0.1"
    ss_stub = f"""#!/usr/bin/env bash
cat <<'EOF'
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      4096   127.0.0.1:5433     0.0.0.0:*
LISTEN 0      4096   127.0.0.1:7700     0.0.0.0:*
LISTEN 0      4096   127.0.0.1:4200     0.0.0.0:*
LISTEN 0      4096   127.0.0.1:8000     0.0.0.0:*
LISTEN 0      4096   {bind_host}:8080     0.0.0.0:*
EOF
"""
    _write_executable(bin_dir / "ss", ss_stub)
    return bin_dir


def _env_with_bin(bin_dir: Path) -> dict[str, str]:
    env = os.environ.copy()
    env["PATH"] = f"{bin_dir}:{env.get('PATH', '')}"
    return env


def test_scripts_exist_executable_and_valid_bash_syntax() -> None:
    for name in ALL_SHELL_FILES:
        script = NAS_DIR / name
        assert script.is_file(), f"Missing {script}"
        if name in EXECUTABLE_SCRIPTS:
            assert script.stat().st_mode & stat.S_IXUSR, f"{script} must be executable"
        res = subprocess.run(["bash", "-n", str(script)], capture_output=True, text=True)
        assert res.returncode == 0, f"bash -n failed for {name}: {res.stderr}"


def test_public_repo_contains_no_tailscale_ips_domains_or_secrets() -> None:
    """Structural PII/secret scan across all NAS deploy files, workflow, and this test file."""
    detectors = [
        ("tailscale_cgnat_ip", re.compile(r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
        ("tailscale_ts_net_host", re.compile(r"\b[a-z0-9-]+\.tail[a-z0-9]+\.ts\.net\b", re.IGNORECASE)),
        ("bcrypt_hash", re.compile(r"\$2[aby]\$\d{2}\$[A-Za-z0-9./]{20,}")),
        ("tailscale_key", re.compile(r"\btskey-[A-Za-z0-9-]+\b")),
        ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ]
    files_to_scan = [
        *(NAS_DIR / name for name in ALL_SHELL_FILES),
        NAS_DIR / "README.md",
        NAS_DIR / "Caddyfile",
        NAS_DIR / "auth.caddy.example",
        NAS_DIR / ".env.nas.example",
        REPO_ROOT / "docker-compose.nas.yml",
        WORKFLOW_PATH,
        Path(__file__).resolve(),
    ]
    for path in files_to_scan:
        text = path.read_text(encoding="utf-8")
        for label, pattern in detectors:
            assert not pattern.search(text), f"Detector '{label}' matched in {path}"


def test_github_actions_manual_deploy_workflow_structure() -> None:
    data = yaml.safe_load(WORKFLOW_PATH.read_text(encoding="utf-8"))
    triggers = data.get("on", data.get(True))
    assert list(triggers.keys()) == ["workflow_dispatch"], "Must be manual workflow_dispatch only"
    inputs = triggers["workflow_dispatch"]["inputs"]
    for key in ("branch", "force", "skip_backup", "no_build", "dry_run"):
        assert key in inputs
    assert data["permissions"] == {"contents": "read"}
    assert data["concurrency"]["group"] == "deploy-nas"
    assert data["concurrency"]["cancel-in-progress"] is False
    steps = data["jobs"]["deploy"]["steps"]
    ts_steps = [s for s in steps if str(s.get("uses", "")).startswith("tailscale/github-action@")]
    assert len(ts_steps) == 1
    assert ts_steps[0]["uses"] == "tailscale/github-action@v4"
    assert ts_steps[0]["with"]["tags"] == "tag:ci"


def test_backup_rolling_retention_same_second_safety_and_corrupt_archive(tmp_path: Path) -> None:
    bin_dir = _make_fake_bin(tmp_path, restore_ok=True)
    backup_root = tmp_path / "backups"
    env = _env_with_bin(bin_dir)

    # Rapid back-to-back backups within the same second must never prune the just-created file
    for idx in range(5):
        res = subprocess.run(
            [
                "bash",
                str(NAS_DIR / "backup.sh"),
                "--bucket",
                "daily",
                "--keep",
                "3",
                "--backup-root",
                str(backup_root),
            ],
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"backup #{idx} failed: {res.stderr}\n{res.stdout}"
        backup_line = [ln for ln in res.stdout.splitlines() if ln.startswith("BACKUP_FILE=")]
        assert backup_line, f"Missing BACKUP_FILE line in {res.stdout}"
        created = Path(backup_line[-1].split("=", 1)[1])
        assert created.is_file(), f"Newly created backup {created} was unexpectedly pruned!"
        assert stat.S_IMODE(created.stat().st_mode) == 0o600

    daily_dir = backup_root / "daily"
    dumps = sorted(daily_dir.glob("jobsdb-daily-*.dump"))
    assert len(dumps) == 3, f"Expected 3 dumps, got {dumps}"

    # Leading-zero keep value (octal trap) must be rejected cleanly
    res_octal = subprocess.run(
        ["bash", str(NAS_DIR / "backup.sh"), "--keep", "08", "--backup-root", str(backup_root)],
        env=env,
        capture_output=True,
        text=True,
    )
    assert res_octal.returncode == 2

    # Corrupt archive check must fail WITHOUT deleting existing 3 dumps or leaving .tmp files
    bad_bin = _make_fake_bin(tmp_path / "bad", restore_ok=False)
    res_bad = subprocess.run(
        [
            "bash",
            str(NAS_DIR / "backup.sh"),
            "--bucket",
            "daily",
            "--keep",
            "3",
            "--backup-root",
            str(backup_root),
        ],
        env=_env_with_bin(bad_bin),
        capture_output=True,
        text=True,
    )
    assert res_bad.returncode != 0
    assert sorted(daily_dir.glob("jobsdb-daily-*.dump")) == dumps
    assert list(daily_dir.glob(".*.tmp*")) == []


def test_smoke_passes_on_healthy_stack_and_fails_on_non_loopback_port(tmp_path: Path) -> None:
    _, nas_repo = _init_git_pair(tmp_path)
    ok_bin = _make_fake_bin(tmp_path / "ok", bad_port=False)
    env_ok = _env_with_bin(ok_bin)
    env_ok["SMOKE_BASIC_AUTH"] = "family:dummy-pass"
    res_ok = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "smoke.sh"), "--repo-dir", str(nas_repo)],
        env=env_ok,
        capture_output=True,
        text=True,
    )
    assert res_ok.returncode == 0, f"smoke failed:\n{res_ok.stdout}\n{res_ok.stderr}"
    assert "0 failed" in res_ok.stdout
    assert "blocked GET /docs -> HTTP 404" in res_ok.stdout

    bad_bin = _make_fake_bin(tmp_path / "bad_port", bad_port=True)
    res_bad = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "smoke.sh"), "--repo-dir", str(nas_repo)],
        env=_env_with_bin(bad_bin),
        capture_output=True,
        text=True,
    )
    assert res_bad.returncode != 0
    assert "non-loopback" in res_bad.stderr


def test_deploy_guards_relative_paths_dry_run_and_full_success(tmp_path: Path) -> None:
    origin, nas_repo = _init_git_pair(tmp_path)
    caller_cwd = tmp_path / "caller_home"
    caller_cwd.mkdir()

    dev_clone = tmp_path / "dev_clone"
    subprocess.run(["git", "clone", str(origin), str(dev_clone)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(dev_clone), "config", "user.email", "dev@example.com"], check=True)
    subprocess.run(["git", "-C", str(dev_clone), "config", "user.name", "Dev"], check=True)
    (dev_clone / "app.txt").write_text("v2\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(dev_clone), "add", "app.txt"], check=True)
    subprocess.run(["git", "-C", str(dev_clone), "commit", "-m", "bump to v2"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(dev_clone), "push", "origin", "feat/platform-upgrade-2026"], check=True, capture_output=True)

    # 1. Dirty tracked file must abort
    (nas_repo / "app.txt").write_text("dirty\n", encoding="utf-8")
    idle_bin = _make_fake_bin(tmp_path / "idle")
    res_dirty = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "deploy.sh"), "--backup-root", "rel_backups"],
        cwd=caller_cwd,
        env=_env_with_bin(idle_bin),
        capture_output=True,
        text=True,
    )
    assert res_dirty.returncode == 1
    assert "uncommitted tracked changes" in res_dirty.stderr
    subprocess.run(["git", "-C", str(nas_repo), "checkout", "--", "app.txt"], check=True)

    # 2. Active crawl task must abort with exit 2 unless --force
    busy_bin = _make_fake_bin(tmp_path / "busy", active_crawl=2)
    res_busy = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "deploy.sh"), "--backup-root", "rel_backups"],
        cwd=caller_cwd,
        env=_env_with_bin(busy_bin),
        capture_output=True,
        text=True,
    )
    assert res_busy.returncode == 2
    assert "crawl_jobs=2" in res_busy.stderr

    # 3. Active Prefect flow must also abort with exit 2
    prefect_busy_bin = _make_fake_bin(tmp_path / "pbusy", active_prefect=True)
    res_pbusy = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "deploy.sh"), "--backup-root", "rel_backups"],
        cwd=caller_cwd,
        env=_env_with_bin(prefect_busy_bin),
        capture_output=True,
        text=True,
    )
    assert res_pbusy.returncode == 2
    assert "Prefect active flow runs: 1" in res_pbusy.stderr

    # 4. manual_action_required alone is non-blocking; --dry-run does not pull or backup
    manual_bin = _make_fake_bin(tmp_path / "manual", manual_action=3)
    res_dry = subprocess.run(
        [
            "bash",
            str(nas_repo / "deploy" / "nas" / "deploy.sh"),
            "--dry-run",
            "--backup-root",
            "rel_backups",
        ],
        cwd=caller_cwd,
        env=_env_with_bin(manual_bin),
        capture_output=True,
        text=True,
    )
    assert res_dry.returncode == 0, res_dry.stderr
    assert "manual_action_required (non-blocking)" in res_dry.stderr
    assert (nas_repo / "app.txt").read_text(encoding="utf-8") == "v1\n"
    assert not (caller_cwd / "rel_backups" / "pre-deploy").exists()

    # 5. Full deploy with relative --backup-root resolves cleanly to caller_cwd/rel_backups
    res_deploy = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "deploy.sh"), "--backup-root", "rel_backups"],
        cwd=caller_cwd,
        env=_env_with_bin(idle_bin),
        capture_output=True,
        text=True,
    )
    assert res_deploy.returncode == 0, f"deploy failed:\n{res_deploy.stdout}\n{res_deploy.stderr}"
    assert "[deploy] SUCCESS" in res_deploy.stdout
    assert (nas_repo / "app.txt").read_text(encoding="utf-8") == "v2\n"
    assert (caller_cwd / "rel_backups" / ".deploy-state").is_file()
    assert not (nas_repo / "rel_backups").exists(), "Relative --backup-root leaked into REPO_DIR!"
    assert len(list((caller_cwd / "rel_backups" / "pre-deploy").glob("jobsdb-pre-deploy-*.dump"))) == 1


def test_rollback_oldest_of_three_pre_deploy_dumps_and_relative_paths(tmp_path: Path) -> None:
    origin, nas_repo = _init_git_pair(tmp_path)
    caller_cwd = tmp_path / "caller_home"
    caller_cwd.mkdir()
    backup_root = caller_cwd / "rel_backups"
    call_log = tmp_path / "docker_calls.log"
    idle_bin = _make_fake_bin(tmp_path / "idle", call_log=call_log)

    dev_clone = tmp_path / "dev_clone"
    subprocess.run(["git", "clone", str(origin), str(dev_clone)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(dev_clone), "config", "user.email", "dev@example.com"], check=True)
    subprocess.run(["git", "-C", str(dev_clone), "config", "user.name", "Dev"], check=True)
    (dev_clone / "app.txt").write_text("v2\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(dev_clone), "add", "app.txt"], check=True)
    subprocess.run(["git", "-C", str(dev_clone), "commit", "-m", "v2"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(dev_clone), "push", "origin", "feat/platform-upgrade-2026"], check=True, capture_output=True)

    # Seed 2 older pre-deploy dumps so after deploy there are 3 (steady state)
    pre_dir = backup_root / "pre-deploy"
    pre_dir.mkdir(parents=True)
    oldest_dump = pre_dir / "jobsdb-pre-deploy-20260101-000001Z.dump"
    middle_dump = pre_dir / "jobsdb-pre-deploy-20260101-000002Z.dump"
    oldest_dump.write_text("OLDEST_VALID_DUMP\n", encoding="utf-8")
    middle_dump.write_text("MIDDLE_VALID_DUMP\n", encoding="utf-8")
    os.utime(oldest_dump, (1700000001, 1700000001))
    os.utime(middle_dump, (1700000002, 1700000002))

    res_deploy = subprocess.run(
        ["bash", str(nas_repo / "deploy" / "nas" / "deploy.sh"), "--backup-root", "rel_backups"],
        cwd=caller_cwd,
        env=_env_with_bin(idle_bin),
        capture_output=True,
        text=True,
    )
    assert res_deploy.returncode == 0, res_deploy.stderr
    assert len(list(pre_dir.glob("jobsdb-pre-deploy-*.dump"))) == 3
    assert oldest_dump.is_file()

    rel_oldest = "rel_backups/pre-deploy/jobsdb-pre-deploy-20260101-000001Z.dump"

    # Non-interactive --restore-db without --yes must refuse with exit 2
    res_refuse = subprocess.run(
        [
            "bash",
            str(nas_repo / "deploy" / "nas" / "rollback.sh"),
            "--restore-db",
            rel_oldest,
            "--backup-root",
            "rel_backups",
        ],
        cwd=caller_cwd,
        env=_env_with_bin(idle_bin),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
    )
    assert res_refuse.returncode == 2
    assert "requires explicit --yes" in res_refuse.stderr

    # Rollback with active Prefect task must refuse with exit 2 unless --force
    pbusy_bin = _make_fake_bin(tmp_path / "pbusy", active_prefect=True)
    res_pbusy = subprocess.run(
        [
            "bash",
            str(nas_repo / "deploy" / "nas" / "rollback.sh"),
            "--restore-db",
            rel_oldest,
            "--yes",
            "--backup-root",
            "rel_backups",
        ],
        cwd=caller_cwd,
        env=_env_with_bin(pbusy_bin),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
    )
    assert res_pbusy.returncode == 2
    assert "Prefect active flow runs: 1" in res_pbusy.stderr

    # Rollback restoring the OLDEST of 3 pre-deploy dumps using relative paths must succeed,
    # store safety snapshot in dedicated 'pre-rollback' bucket, and NOT prune oldest_dump!
    call_log.unlink(missing_ok=True)
    res_rb = subprocess.run(
        [
            "bash",
            str(nas_repo / "deploy" / "nas" / "rollback.sh"),
            "--restore-db",
            rel_oldest,
            "--yes",
            "--backup-root",
            "rel_backups",
        ],
        cwd=caller_cwd,
        env=_env_with_bin(idle_bin),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
    )
    assert res_rb.returncode == 0, f"rollback failed:\n{res_rb.stdout}\n{res_rb.stderr}"
    assert "[rollback] SUCCESS" in res_rb.stdout
    assert (nas_repo / "app.txt").read_text(encoding="utf-8") == "v1\n"
    assert oldest_dump.is_file(), "Safety backup must never prune the target pre-deploy dump!"
    assert len(list((backup_root / "pre-rollback").glob("jobsdb-pre-rollback-*.dump"))) == 1
    docker_calls = call_log.read_text(encoding="utf-8")
    assert "DROP DATABASE IF EXISTS jobsdb;" in docker_calls
    assert "CREATE DATABASE jobsdb OWNER admin;" in docker_calls
    assert "pg_restore --exit-on-error" in docker_calls
