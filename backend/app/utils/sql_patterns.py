"""Escape literal text for a SQL LIKE pattern with a backslash escape."""


def escape_like_literal(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
