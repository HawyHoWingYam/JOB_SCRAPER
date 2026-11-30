---
status: rejected
---

# Remove Company Industry from the current product scope

Company Industry normalization, its operator UI, user-facing API/domain paths, and persisted tables are proposed for removal because the current product does not need company-sector filtering or reporting. Skill governance remains in scope; shared infrastructure may remain only where Skills require it. The deletion is intentionally destructive and must be executed through an explicit migration with a documented backup/rollback point.

## Decision Update

Rejected: Company Industry filtering remains an active product requirement across Companies and Jobs. Rather than deleting Company Industry from product scope, the taxonomy shape and classification workflow are being redesigned around `Canonical Employer` so industry filtering stays practical without blocking operator queues.
