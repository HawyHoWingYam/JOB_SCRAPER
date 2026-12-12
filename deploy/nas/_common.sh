#!/usr/bin/env bash
# Shared shell helpers for NAS production operations scripts.
# Sourced by backup.sh, deploy.sh, rollback.sh, and smoke.sh.

nas_canonical_path() {
  local raw="$1"
  python3 -c 'import os, sys; print(os.path.abspath(os.path.expanduser(sys.argv[1])))' "$raw"
}

nas_read_state_var() {
  local file="$1"
  local key="$2"
  [[ -f "$file" ]] || return 0
  awk -v k="${key}=" 'index($0, k) == 1 { print substr($0, length(k) + 1) }' "$file" | tail -n 1
}

nas_setup_signal_traps() {
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

nas_acquire_lock() {
  local lock_base="$1"
  local lock_file="${lock_base}.lock"
  local lock_dir="${lock_base}.lockdir"
  NAS_LOCK_DIR=""
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$lock_file"
    if ! flock -n 9; then
      echo "ERROR: Another operation holds lock ${lock_file}" >&2
      return 1
    fi
  else
    if ! mkdir "$lock_dir" 2>/dev/null; then
      echo "ERROR: Another operation holds lock ${lock_dir}" >&2
      return 1
    fi
    NAS_LOCK_DIR="$lock_dir"
  fi
}

nas_release_lock() {
  if [[ -n "${NAS_LOCK_DIR:-}" && -d "$NAS_LOCK_DIR" ]]; then
    rmdir "$NAS_LOCK_DIR" 2>/dev/null || true
  fi
}

nas_check_active_tasks() {
  local pg_container="${NAS_PG_CONTAINER:-postgres-db}"
  local pg_user="${NAS_PG_USER:-admin}"
  local pg_db="${NAS_PG_DB:-jobsdb}"
  local has_active=0

  # 1. Prefect active flow runs (RUNNING, PENDING, CANCELLING)
  local prefect_resp
  prefect_resp="$(curl -sS --max-time 5 -X POST http://127.0.0.1:4200/api/flow_runs/filter \
    -H 'Content-Type: application/json' \
    -d '{"flow_runs":{"state":{"type":{"any_":["RUNNING","PENDING","CANCELLING"]}}},"limit":20}' 2>/dev/null || true)"
  if [[ -n "$prefect_resp" ]]; then
    local prefect_summary
    prefect_summary="$(python3 - "$prefect_resp" <<'PY' 2>/dev/null || true
import json, sys
try:
    data = json.loads(sys.argv[1])
except Exception:
    sys.exit(0)
if isinstance(data, list) and data:
    lines = [f"  - Prefect {r.get('state_type')}: {r.get('name')} ({r.get('id')})" for r in data[:10] if isinstance(r, dict)]
    print(f"Prefect active flow runs: {len(data)}")
    if lines:
        print("\n".join(lines))
PY
)"
    if [[ -n "$prefect_summary" ]]; then
      echo "$prefect_summary" >&2
      has_active=1
    fi
  fi

  # 2. PostgreSQL active crawl_jobs / enrichment_runs / company_enrichment_runs
  if docker inspect -f '{{.State.Running}}' "$pg_container" 2>/dev/null | grep -qx "true"; then
    local sql_active
    sql_active="$(docker exec "$pg_container" psql -U "$pg_user" -d "$pg_db" -tAc "
      SELECT 'crawl_jobs:' || count(*) FROM crawl_jobs WHERE lower(status) IN ('queued','dispatching','running','cancelling')
      UNION ALL
      SELECT 'crawl_manual_action:' || count(*) FROM crawl_jobs WHERE lower(status) = 'manual_action_required'
      UNION ALL
      SELECT 'enrichment_runs:' || count(*) FROM enrichment_runs WHERE lower(status) IN ('pending','running','stopping')
      UNION ALL
      SELECT 'company_enrichment_runs:' || count(*) FROM company_enrichment_runs WHERE lower(status) IN ('pending','running');
    " 2>/dev/null || true)"

    if [[ -n "$sql_active" ]]; then
      local c_active c_manual e_active ce_active
      c_active="$(echo "$sql_active" | awk -F: '$1=="crawl_jobs"{print $2}')"
      c_manual="$(echo "$sql_active" | awk -F: '$1=="crawl_manual_action"{print $2}')"
      e_active="$(echo "$sql_active" | awk -F: '$1=="enrichment_runs"{print $2}')"
      ce_active="$(echo "$sql_active" | awk -F: '$1=="company_enrichment_runs"{print $2}')"

      if [[ "${c_manual:-0}" -gt 0 ]]; then
        echo "[nas-ops] Note: ${c_manual} crawl_jobs waiting in manual_action_required (non-blocking)." >&2
      fi
      if [[ "${c_active:-0}" -gt 0 || "${e_active:-0}" -gt 0 || "${ce_active:-0}" -gt 0 ]]; then
        echo "Postgres active tasks: crawl_jobs=${c_active:-0}, enrichment_runs=${e_active:-0}, company_enrichment_runs=${ce_active:-0}" >&2
        has_active=1
      fi
    fi
  fi

  return "$has_active"
}

nas_wait_for_stack_ready() {
  local timeout_secs="${1:-180}"
  local deadline=$(( $(date +%s) + timeout_secs ))

  while true; do
    local all_ok=1
    for cname in postgres-db meilisearch prefect-server backend-api web-gateway; do
      local st
      st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cname" 2>/dev/null || echo "missing")"
      if [[ "$st" != "healthy" ]]; then
        all_ok=0
        break
      fi
    done

    if [[ "$all_ok" -eq 1 ]]; then
      local pools_json
      pools_json="$(curl -sS --max-time 5 -X POST http://127.0.0.1:4200/api/work_pools/filter \
        -H 'Content-Type: application/json' -d '{}' 2>/dev/null || true)"
      if [[ -n "$pools_json" ]] && python3 - "$pools_json" <<'PY' 2>/dev/null
import json, sys
try:
    data = json.loads(sys.argv[1])
except Exception:
    sys.exit(1)
if not isinstance(data, list):
    sys.exit(1)
pools = {p.get("name"): p.get("status") for p in data if isinstance(p, dict)}
sys.exit(0 if pools.get("default") == "READY" and pools.get("crawler") == "READY" else 1)
PY
      then
        return 0
      fi
    fi

    if [[ "$(date +%s)" -ge "$deadline" ]]; then
      return 1
    fi
    sleep 2
  done
}
