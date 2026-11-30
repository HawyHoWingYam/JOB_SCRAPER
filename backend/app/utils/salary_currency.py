"""Supported product currency codes and explicit salary-label evidence."""

import re

SUPPORTED_SALARY_CURRENCIES = frozenset(
    {"AUD", "CAD", "CNY", "EUR", "GBP", "HKD", "JPY", "SGD", "USD"}
)
_CURRENCY_EVIDENCE = re.compile(
    r"(?<![A-Za-z])(?:" + "|".join(sorted(SUPPORTED_SALARY_CURRENCIES))
    + r")(?![A-Za-z])|(?<![A-Za-z])(?:HK|US)\s*\$|(?<![A-Za-z])[A-Za-z]{1,4}\$"
    + r"|(?<![A-Za-z])(?-i:[A-Z]{3})\s*\$",
    re.IGNORECASE,
)


def salary_currency_evidence(label: str) -> frozenset[str | None]:
    aliases = {"HK$": "HKD", "US$": "USD"}
    return frozenset(
        aliases.get(value, value) if value in aliases or value in SUPPORTED_SALARY_CURRENCIES else None
        for match in _CURRENCY_EVIDENCE.finditer(label)
        for value in [re.sub(r"\s+", "", match.group()).upper()]
    )
