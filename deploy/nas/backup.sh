#!/usr/bin/env bash
# Atomic, integrity-verified PostgreSQL backup with rolling retention for NAS.
#
# Usage:
#   deploy/nas/backup.sh [--bucket daily|pre-deploy|pre-rollback|manual] [--keep 3] [--backup-root ~/backups]

set -Eeuo pipefail
export PATH="${PATH:+${PATH}:}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/nas/_common.sh
source "${SCRIPT_DIR}/_common.sh"

BUCKET="daily"
KEEP=3
BACKUP_ROOT="${NAS_BACKUP_ROOT:-$HOME/backups}"
PG_CONTAINER="${NAS_PG_CONTAINER:-postgres-db}"
PG_USER="${NAS_PG_USER:-admin}"
PG_DB="${NAS_PG_DB:-jobsdb}"

usage() {
  cat <<'EOF'
Usage: deploy/nas/backup.sh [options]

Options:
  --bucket <name>       Backup subdirectory bucket (default: daily; e.g. daily, pre-deploy, pre-rollback, manual)
  --keep <N>            Maximum number of dumps to retain in this bucket (default: 3)
  --backup-root <dir>   Root directory for backups (default: $NAS_BACKUP_ROOT or ~/backups)
  --container <name>    PostgreSQL container name (default: postgres-db)
  --db-user <user>      PostgreSQL user (default: admin)
  --db-name <db>        PostgreSQL database name (default: jobsdb)
  -h, --help            Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bucket)
      [[ $# -ge 2 ]] || { echo "ERROR: --bucket requires a value" >&2; exit 2; }
      BUCKET="$2"
      shift 2
      ;;
    --keep)
      [[ $# -ge 2 ]] || { echo "ERROR: --keep requires a value" >&2; exit 2; }
      KEEP="$2"
      shift 2
      ;;
    --backup-root)
      [[ $# -ge 2 ]] || { echo "ERROR: --backup-root requires a value" >&2; exit 2; }
      BACKUP_ROOT="$2"
      shift 2
      ;;
    --container)
      [[ $# -ge 2 ]] || { echo "ERROR: --container requires a value" >&2; exit 2; }
      PG_CONTAINER="$2"
      shift 2
      ;;
    --db-user)
      [[ $# -ge 2 ]] || { echo "ERROR: --db-user requires a value" >&2; exit 2; }
      PG_USER="$2"
      shift 2
      ;;
    --db-name)
      [[ $# -ge 2 ]] || { echo "ERROR: --db-name requires a value" >&2; exit 2; }
      PG_DB="$2"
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

if [[ ! "$BUCKET" =~ ^[a-zA-Z0-9_-]+$ ]]; then
  echo "ERROR: Invalid bucket name '$BUCKET' (allowed: letters, digits, _, -)" >&2
  exit 2
fi

if [[ ! "$KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "ERROR: --keep must be a positive integer without leading zeros (got '$KEEP')" >&2
  exit 2
fi

BACKUP_ROOT="$(nas_canonical_path "$BACKUP_ROOT")"
BUCKET_DIR="${BACKUP_ROOT}/${BUCKET}"
mkdir -p "$BUCKET_DIR"
chmod 700 "$BACKUP_ROOT" "$BUCKET_DIR"

TMP_FILE=""
cleanup() {
  if [[ -n "$TMP_FILE" && -f "$TMP_FILE" ]]; then
    rm -f "$TMP_FILE"
  fi
  nas_release_lock
}
trap cleanup EXIT
nas_setup_signal_traps

nas_acquire_lock "${BACKUP_ROOT}/.backup"

if ! docker exec "$PG_CONTAINER" pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; then
  echo "ERROR: PostgreSQL container '$PG_CONTAINER' is not ready" >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%d-%H%M%SZ)"
FINAL_NAME="${PG_DB}-${BUCKET}-${STAMP}.dump"
FINAL_FILE="${BUCKET_DIR}/${FINAL_NAME}"
if [[ -e "$FINAL_FILE" ]]; then
  seq_num=1
  while [[ -e "${BUCKET_DIR}/${PG_DB}-${BUCKET}-${STAMP}-${seq_num}-$$.dump" ]]; do
    seq_num=$((seq_num + 1))
  done
  FINAL_NAME="${PG_DB}-${BUCKET}-${STAMP}-${seq_num}-$$.dump"
  FINAL_FILE="${BUCKET_DIR}/${FINAL_NAME}"
fi
TMP_FILE="${BUCKET_DIR}/.${FINAL_NAME}.tmp.$$"

echo "[backup] Starting compressed dump of '${PG_DB}' (bucket=${BUCKET}, keep=${KEEP})..."
docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc -Z 6 > "$TMP_FILE"

if [[ ! -s "$TMP_FILE" ]]; then
  echo "ERROR: Dump file is empty; keeping previous backups untouched" >&2
  exit 1
fi

echo "[backup] Verifying archive integrity via pg_restore -l..."
if ! docker exec -i "$PG_CONTAINER" pg_restore -l < "$TMP_FILE" >/dev/null 2>&1; then
  echo "ERROR: Dump integrity check failed; keeping previous backups untouched" >&2
  exit 1
fi

chmod 600 "$TMP_FILE"
mv -f "$TMP_FILE" "$FINAL_FILE"
TMP_FILE=""

SIZE_HUMAN="$(ls -lh "$FINAL_FILE" | awk '{print $5}')"
echo "[backup] Verified backup saved: ${FINAL_FILE} (${SIZE_HUMAN})"

# Prune old backups ONLY after the new backup is verified and committed,
# explicitly exempting FINAL_FILE so same-second mtime ties can never delete the new dump.
others=()
while IFS= read -r f; do
  [[ -n "$f" && "$f" != "$FINAL_FILE" ]] && others+=("$f")
done < <(ls -1t "${BUCKET_DIR}/${PG_DB}-${BUCKET}-"*.dump 2>/dev/null || true)

MAX_OTHERS=$((KEEP - 1))
TOTAL_OTHERS="${#others[@]}"
PRUNED=0
if [[ "$TOTAL_OTHERS" -gt "$MAX_OTHERS" ]]; then
  for ((i = MAX_OTHERS; i < TOTAL_OTHERS; i++)); do
    rm -f "${others[$i]}"
    PRUNED=$((PRUNED + 1))
  done
fi

RETAINED=$((1 + TOTAL_OTHERS - PRUNED))
echo "[backup] Retention check (${BUCKET}): kept ${RETAINED}/${KEEP}, pruned ${PRUNED}"
echo "BACKUP_FILE=${FINAL_FILE}"
