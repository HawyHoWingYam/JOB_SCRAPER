# NAS Production Operations Guide

Develop, test, and run E2E suites on your local development machine and GitHub Actions CI. Treat the NAS strictly as a production runtime — never edit tracked source code directly on the NAS.

## Day-to-Day Workflow

1. **Develop & test locally** (unit tests, Ruff, `tsc`, Vitest, local Docker integration/E2E).
2. **Push & merge PR** on GitHub after CI passes.
3. **Deploy to NAS** from anywhere (same LAN or remote over Tailscale):
   ```bash
   ssh -o IdentitiesOnly=yes nas '~/apps/JOB_SCRAPER/deploy/nas/deploy.sh'
   ```
   Or trigger the manual **Deploy to NAS** GitHub Actions workflow when on a restricted network where Tailscale is unavailable.

## Scripts Reference

| Script | Purpose | Common Usage |
| :--- | :--- | :--- |
| `deploy/nas/deploy.sh` | Safe pull, pre-deploy snapshot (keep 3), rebuild/restart, and smoke check | `./deploy/nas/deploy.sh` / `--dry-run` / `--branch main` / `--force` |
| `deploy/nas/backup.sh` | Atomic compressed `pg_dump`, `pg_restore -l` integrity verification, rolling retention | `./deploy/nas/backup.sh --bucket daily --keep 3` |
| `deploy/nas/smoke.sh` | 10-second read-only health, auth (`401`), API, Prefect, and loopback port audit | `./deploy/nas/smoke.sh` |
| `deploy/nas/rollback.sh` | Detached rollback to previous good commit (optional clean DB restore with `pre-rollback` safety snapshot) | `./deploy/nas/rollback.sh` / `--restore-db <dump> --yes` |

> Note: `--no-build` recreates containers (`--force-recreate`) to reload bind-mounted backend Python changes quickly, but rebuilding `web-gateway` (default behavior without `--no-build`) is required whenever `frontend/` changes.

### Active Task Guard

`deploy.sh` and `rollback.sh` share a concurrency lock (`.deploy.lock`) and check both Prefect (`RUNNING`/`PENDING`/`CANCELLING` flow runs) and PostgreSQL (`crawl_jobs`, `enrichment_runs`, `company_enrichment_runs`) before restarting containers. If active work is found, they abort with exit code `2` so running crawls or AI batches are never interrupted mid-flight. Pass `--force` only when you intentionally want to override.

### Hotfix Playbook

1. **Inspect logs on NAS** (read-only): `docker compose -f docker-compose.yml -f docker-compose.nas.yml logs --tail 100 backend-api`.
2. **Stop bleeding first (if needed)**: roll back on NAS with `./deploy/nas/rollback.sh --force` (add `--restore-db <pre-deploy-dump> --yes` only if a migration broke data; a safety backup is stored under `~/backups/pre-rollback/` so `pre-deploy/` dumps are never pruned).
3. **Fix properly on your dev machine**: patch code, add a regression test, commit & push, then run `./deploy/nas/deploy.sh --branch <branch>` on NAS.

## Scheduled Backups & Anti-Sleep Hardening

- **Daily `03:30` backup cron** (keeps latest 3 dumps in `~/backups/daily/`, separate from `~/backups/pre-deploy/` and `~/backups/pre-rollback/`). Ensure `mkdir -p ~/backups && chmod 700 ~/backups` first:
  ```cron
  30 3 * * * $HOME/apps/JOB_SCRAPER/deploy/nas/backup.sh --bucket daily --keep 3 >> $HOME/backups/cron-backup.log 2>&1
  ```
- **Prevent Ubuntu Desktop auto-suspend** (one-time `sudo` command on NAS):
  ```bash
  sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
  ```

## Enabling the Manual GitHub Actions "Deploy to NAS" Button

The `.github/workflows/deploy-nas.yml` workflow (`workflow_dispatch` only) lets repository maintainers deploy to the NAS without local Tailscale access. Configure once:

1. **Tailscale ACL**: Define `tagOwners` for `tag:ci` and allow `tag:ci` to reach your NAS on TCP port `22`.
2. **Tailscale OAuth Client**: In Tailscale Admin Console → **Settings → OAuth clients**, create a client with **`auth_keys` (write)** scope and tag `tag:ci`.
3. **Dedicated Deploy SSH Key**: Generate an Ed25519 keypair (`ssh-keygen -t ed25519 -f nas_ci_deploy -N ""`) and append `nas_ci_deploy.pub` to `~/.ssh/authorized_keys` on the NAS.
4. **GitHub Repository Secrets** (Settings → Secrets and variables → Actions):
   - `TS_OAUTH_CLIENT_ID`: Tailscale OAuth client ID
   - `TS_OAUTH_SECRET`: Tailscale OAuth client secret
   - `NAS_SSH_PRIVATE_KEY`: Contents of `nas_ci_deploy`
   - `NAS_SSH_HOST`: NAS Tailscale IP or MagicDNS hostname
   - `NAS_SSH_USER`: NAS SSH username
   - `NAS_SSH_HOST_KEY` *(optional, recommended)*: Output of `ssh-keyscan -t ed25519 <NAS_SSH_HOST>` for pinned host-key verification
5. **Optional Repository Variable**: `NAS_APP_DIR` (defaults to `~/apps/JOB_SCRAPER`).
