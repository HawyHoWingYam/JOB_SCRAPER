"""ORM options for the fields needed by one Job Browser result page.

This transform is deliberately query-local. CSV/detail readers need the wide
model, while search cards only need the fields serialized by the card response
and the Description/posted date used by hybrid ranking.
"""

from sqlalchemy.orm import Load

from app.models import Company, Job


def prepare_browser_page_query(query):
    """Limit Job/Company scalar materialization for card and ranked reads.

    ``raiseload`` makes a future card consumer fail in the owning read instead
    of silently creating one deferred SELECT per result. Relationships needed
    by the card response remain owned by the existing source-attribute options.
    """

    # Retrieval unit tests and callers that substitute a scope/query sentinel
    # still exercise ranking ownership without constructing SQLAlchemy. Keep
    # that seam a no-op; production search queries always expose ``options``.
    if not hasattr(query, "options"):
        return query

    return query.options(
        Load(Job).load_only(
            Job.id,
            Job.job_id,
            Job.company_id,
            Job.title,
            Job.description,
            Job.location,
            Job.salary_range,
            Job.salary_min,
            Job.salary_max,
            Job.salary_currency,
            Job.employment_type,
            Job.posted_date,
            Job.experience_level,
            Job.experience_min_years,
            Job.experience_max_years,
            Job._experience_evidence,
            raiseload=True,
        ),
        Load(Company).load_only(
            Company.id,
            Company.name,
            raiseload=True,
        ),
    )


__all__ = ["prepare_browser_page_query"]
