from sqlalchemy.orm import undefer

from app.models import Job


def prepare_csv_export_query(query):
    """Load source identity with export rows before resolving original URLs."""
    return query.options(undefer(Job.source_site))
