#!/usr/bin/env bash
# Fast, guarded rollback script for the Ubuntu NAS production stack.
#
# Usage:
#   deploy/nas/rollback.sh [--commit <sha>] [--restore-db <dump>] [--yes] [--force] [--no-build]

set -Eeuo pipefail
export PATH="${PATH:+${PATH}:}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/nas/_common.sh
source "${SCRIPT_DIR}/_common.sh"

REPO_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
BACKUP_ROOT="${NAS_BACKUP_ROOT:-$HOME/backups}"
TARGET_COMMIT=""
RESTORE_DB=""
ASSUME_YES=0
FORCE=0
NO_BUILD=0
SKIP_SAFETY_BACKUP=0
HEALTH_WAIT_SECONDS="${NAS_DEPLOY_HEALTH_WAIT_SECONDS:-180}"

usage() {
  cat <<'EOF'
Usage: deploy/nas/rollback.sh [options]

Options:
  --commit <sha>        Git commit to roll back to (default: PREV_COMMIT from ~/backups/.deploy-state)
  --restore-db <dump>   Optional PostgreSQL .dump file to restore into jobsdb (destructive; requires --yes or prompt)
  --yes                 Confirm destructive --restore-db non-interactively
  --force               Proceed even if active crawl/AI/Prefect tasks are detected
  --no-build            Skip Docker image rebuild and recreate containers (--force-recreate)
  --skip-safety-backup  Skip taking a pre-rollback safety backup before --restore-db
  --backup-root <dir>   Root directory for backups and deploy state (default: ~/backups)
  -h, --help            Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --commit)
      [[ $# -ge 2 ]] || { echo "ERROR: --commit requires a value" >&2; exit 2; }
      TARGET_COMMIT="$2"
      shift 2
      ;;
    --restore-db)
      [[ $# -ge 2 ]] || { echo "ERROR: --restore-db requires a value" >&2; exit 2; }
      RESTORE_DB="$2"
      shift 2
      ;;
    --yes)
      ASSUME_YES=1
      shift
      ;;
    --force)
      FORCE=1
      shift
      ;;
    --no-build)
      NO_BUILD=1
      shift
      ;;
    --skip-safety-backup)
      SKIP_SAFETY_BACKUP=1
      shift
      ;;
    --backup-root)
      [[ $# -ge 2 ]] || { echo "ERROR: --backup-root requires a value" >&2; exit 2; }
      BACKUP_ROOT="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

# Canonicalize caller paths BEFORE changing directory to REPO_DIR
BACKUP_ROOT="$(nas_canonical_path "$BACKUP_ROOT")"
if [[ -n "$RESTORE_DB" ]]; then
  RESTORE_DB="$(nas_canonical_path "$RESTORE_DB")"
fi

mkdir -p "$BACKUP_ROOT"
chmod 700 "$BACKUP_ROOT"

trap nas_release_lock EXIT
nas_setup_signal_traps
nas_acquire_lock "${BACKUP_ROOT}/.deploy"

STATE_FILE="${BACKUP_ROOT}/.deploy-state"
SAVED_BRANCH=""
if [[ -f "$STATE_FILE" ]]; then
  if [[ -z "$TARGET_COMMIT" ]]; then
    TARGET_COMMIT="$(nas_read_state_var "$STATE_FILE" "PREV_COMMIT")"
  fi
  SAVED_BRANCH="$(nas_read_state_var "$STATE_FILE" "TARGET_BRANCH")"
fi

if [[ -z "$TARGET_COMMIT" ]]; then
  echo "ERROR: No --commit specified and no PREV_COMMIT found in ${STATE_FILE}." >&2
  exit 2
fi

cd "$REPO_DIR"

dirty_tracked="$(git status --porcelain --untracked-files=no)"
if [[ -n "$dirty_tracked" ]]; then
  echo "ERROR: Refusing to roll back with uncommitted tracked changes on NAS:" >&2
  echo "$dirty_tracked" >&2
  exit 1
fi

if ! git rev-parse --verify --quiet "${TARGET_COMMIT}^{commit}" >/dev/null; then
  echo "ERROR: Commit '${TARGET_COMMIT}' not found in local repository." >&2
  exit 1
fi
RESOLVED_COMMIT="$(git rev-parse "${TARGET_COMMIT}^{commit}")"

if [[ -n "$RESTORE_DB" ]]; then
  if [[ ! -f "$RESTORE_DB" || ! -s "$RESTORE_DB" ]]; then
    echo "ERROR: Dump file '${RESTORE_DB}' does not exist or is empty." >&2
    exit 1
  fi
  echo "[rollback] Validating dump archive integrity before touching live database..."
  if ! docker exec -i postgres-db pg_restore -l < "$RESTORE_DB" >/dev/null 2>&1; then
    echo "ERROR: Dump archive '${RESTORE_DB}' failed pg_restore -l integrity check." >&2
    exit 1
  fi
  if [[ "$ASSUME_YES" -ne 1 ]]; then
    if [[ -t 0 ]]; then
      read -r -p "WARNING: This will overwrite live 'jobsdb' with '${RESTORE_DB}'. Continue? [y/N] " reply
      if [[ ! "$reply" =~ ^[Yy]$ ]]; then
        echo "[rollback] Aborted by user."
        exit 1
      fi
    else
      echo "ERROR: --restore-db in non-interactive mode requires explicit --yes confirmation." >&2
      exit 2
    fi
  fi
fi

# Shared active task guard (Prefect + Postgres) unless --force
if [[ "$FORCE" -ne 1 ]]; then
  if ! nas_check_active_tasks; then
    echo "ERROR: Active tasks detected. Pass --force to roll back anyway." >&2
    exit 2
  fi
fi

COMPOSE_CMD=(docker compose -f "${REPO_DIR}/docker-compose.yml" -f "${REPO_DIR}/docker-compose.nas.yml")

if [[ -n "$RESTORE_DB" ]]; then
  # Use a dedicated 'pre-rollback' bucket so safety backup can NEVER prune a dump inside 'pre-deploy' or 'daily'
  if [[ "$SKIP_SAFETY_BACKUP" -eq 0 ]]; then
    echo "[rollback] Taking safety backup into dedicated 'pre-rollback' bucket before restore..."
    "${SCRIPT_DIR}/backup.sh" --bucket pre-rollback --keep 3 --backup-root "$BACKUP_ROOT"
  fi
  if [[ ! -s "$RESTORE_DB" ]]; then
    echo "ERROR: Target dump '${RESTORE_DB}' disappeared before restore; aborting without stopping stack." >&2
    exit 1
  fi

  echo "[rollback] Stopping application containers before clean database restore..."
  "${COMPOSE_CMD[@]}" stop web-gateway backend-api prefect-worker-default prefect-worker-crawler prefect-server || true
  docker exec postgres-db psql -U admin -d postgres -v ON_ERROR_STOP=1 -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'jobsdb' AND pid <> pg_backend_pid();" >/dev/null
  echo "[rollback] Resetting 'jobsdb' database cleanly (prefect database remains untouched)..."
  docker exec postgres-db psql -U admin -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS jobsdb;" >/dev/null
  docker exec postgres-db psql -U admin -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE jobsdb OWNER admin;" >/dev/null
  echo "[rollback] Restoring '${RESTORE_DB}' into clean jobsdb..."
  docker exec -i postgres-db pg_restore --exit-on-error --no-owner --no-privileges -U admin -d jobsdb < "$RESTORE_DB"
  docker exec postgres-db psql -U admin -d jobsdb -v ON_ERROR_STOP=1 -c "ANALYZE;" >/dev/null
fi

echo "[rollback] Checking out commit ${RESOLVED_COMMIT:0:8} (detached HEAD)..."
git checkout --detach "$RESOLVED_COMMIT"

UP_ARGS=(up -d)
if [[ "$NO_BUILD" -eq 0 ]]; then
  UP_ARGS+=(--build)
else
  UP_ARGS+=(--force-recreate)
fi
echo "[rollback] Running: ${COMPOSE_CMD[*]} ${UP_ARGS[*]}"
"${COMPOSE_CMD[@]}" "${UP_ARGS[@]}"

echo "[rollback] Waiting for core containers healthy and Prefect work pools READY (timeout ${HEALTH_WAIT_SECONDS}s)..."
if ! nas_wait_for_stack_ready "$HEALTH_WAIT_SECONDS"; then
  echo "WARNING: Timed out waiting for stack/work pools readiness; proceeding to smoke diagnostics." >&2
  "${COMPOSE_CMD[@]}" ps -a >&2 || true
fi

echo "[rollback] Running post-rollback smoke verification..."
"${SCRIPT_DIR}/smoke.sh" --repo-dir "$REPO_DIR"

echo ""
echo "[rollback] SUCCESS: Running commit ${RESOLVED_COMMIT:0:8} (detached HEAD)."
echo "[rollback] After pushing a hotfix from your dev machine, return to branch tracking with:"
echo "  ${SCRIPT_DIR}/deploy.sh --branch ${SAVED_BRANCH:-feat/platform-upgrade-2026}"
