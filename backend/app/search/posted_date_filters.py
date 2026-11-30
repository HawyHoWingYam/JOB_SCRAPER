"""Inclusive calendar-day filters for the stored timezone-free posting time."""

from datetime import date, datetime, time, timedelta

from app.models.job import Job


def apply_posted_date_filters(
    query, *, posted_date_from: date | None, posted_date_to: date | None
):
    # Compare the stored calendar value without reinterpreting Source timezones
    # or wrapping the column in date(), which hides its timestamp statistics.
    if posted_date_from is not None:
        query = query.filter(
            Job.posted_date >= datetime.combine(posted_date_from, time.min)
        )
    if posted_date_to is not None:
        if posted_date_to == date.max:
            # The accepted final Python date has no representable next midnight.
            query = query.filter(Job.posted_date <= datetime.max)
        else:
            query = query.filter(
                Job.posted_date
                < datetime.combine(posted_date_to + timedelta(days=1), time.min)
            )
    return query
