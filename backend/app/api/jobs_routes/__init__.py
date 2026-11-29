"""Focused route modules backing the /api/jobs facade."""

from app.api.jobs_routes import detail, export, manual, search

__all__ = ["detail", "export", "manual", "search"]
