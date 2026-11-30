# Git Hygiene, Branch Divergence & Opt-In `.git` Shrink Runbook

## Pre-Stage-0 Safety Snapshot

- **Safety Backup Branch**: `backup/pre-stage-0` created at commit `4746c202` before Stage 0 cleanup began.
- **Dirty Worktree Backup**: Saved locally under gitignored `.backups/pre-stage-0/` (`dirty-worktree.patch` + untracked WIP files).
- **Branch Divergence**: `codex/offertoday-it-coverage-20260702` was **850 commits ahead, 0 commits behind** `origin/codex/offertoday-it-coverage-20260702` at Stage 0 kickoff. Do not force-push without first reviewing remote history and syncing with any other clone.

## Archived `.trellis/tasks/archive/` Index Cleanup

Stage 0 reconciled 4,661 Windows `MAX_PATH`-deleted entries and tracked binary Playwright/research artifacts (`*.trace.zip`, `*.tar.gz`, `*.png`, `*.webm`, `*.har`) out of the Git index so `git status` completes in under 3 seconds. Historical commits remain intact on `backup/pre-stage-0` and Git history.

## Opt-In `.git` Pack Size Reduction (`git filter-repo`)

Because historical commits still reference ~570 MiB of old Playwright traces and compressed research dumps under `.trellis/tasks/archive/`, you may optionally shrink `.git/` later on a fresh backup clone:

```bash
# 1. Make an offline mirror backup first
git clone --mirror . ../JOB_SCRAPER-backup.git

# 2. Install git-filter-repo (e.g. uv tool install git-filter-repo)
# 3. Strip binary archive artifacts from history (rewrites commit hashes!)
git filter-repo --path-glob '.trellis/tasks/archive/**/*.trace.zip' \
  --path-glob '.trellis/tasks/archive/**/*.tar.gz' \
  --path-glob '.trellis/tasks/archive/**/*.json.gz' \
  --path-glob '.trellis/tasks/archive/**/*.png' \
  --invert-paths

# 4. Repack & prune unreachable objects
git gc --prune=now --aggressive
```

> Never run `git filter-repo` automatically in CI or during an active branch unless you intentionally coordinate a force-push across all clones.
