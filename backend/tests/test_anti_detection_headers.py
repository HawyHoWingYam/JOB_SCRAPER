from __future__ import annotations

import re

import pytest

from app.config import settings
from app.scraper.category_scraper import CategoryListScraper
from app.scraper.job_detail_scraper import JobDetailScraper
from app.utils.anti_detection import (
    BROWSER_PROFILES,
    USER_AGENTS,
    get_document_headers,
    get_stealth_headers,
    resolve_browser_profile,
)

_CLIENT_HINT_KEYS = {"sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform"}


def _lowercase_keys(headers: dict[str, str]) -> set[str]:
    return {key.lower() for key in headers}


def test_user_agent_pool_uses_current_complete_browser_strings() -> None:
    assert len(USER_AGENTS) == len(BROWSER_PROFILES)
    assert any("Chrome/13" in ua and "Edg/" not in ua for ua in USER_AGENTS)
    assert any("Edg/13" in ua for ua in USER_AGENTS)
    assert any("Firefox/13" in ua for ua in USER_AGENTS)
    assert any("Version/18" in ua and "Safari/" in ua for ua in USER_AGENTS)

    for ua in USER_AGENTS:
        assert "Chrome/119" not in ua
        assert "Chrome/120" not in ua
        assert "Firefox/121" not in ua
        assert "Version/17.2" not in ua
        assert not ua.endswith("AppleWebKit/537.36")


@pytest.mark.parametrize(
    "profile",
    [p for p in BROWSER_PROFILES if not p.is_chromium],
    ids=lambda p: p.user_agent,
)
def test_safari_and_firefox_profiles_never_emit_sec_ch_ua_headers(profile) -> None:
    assert profile.sec_ch_ua is None
    assert profile.sec_ch_ua_mobile is None
    assert profile.sec_ch_ua_platform is None

    xhr_headers = get_stealth_headers(profile.user_agent)
    doc_headers = get_document_headers(profile.user_agent)

    assert _lowercase_keys(xhr_headers).isdisjoint(_CLIENT_HINT_KEYS)
    assert _lowercase_keys(doc_headers).isdisjoint(_CLIENT_HINT_KEYS)
    assert xhr_headers["User-Agent"] == profile.user_agent
    assert doc_headers["User-Agent"] == profile.user_agent


@pytest.mark.parametrize(
    "user_agent",
    [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
        "Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0",
        "CustomJobClient/2.0",
    ],
)
def test_custom_non_chromium_user_agents_never_emit_sec_ch_ua_headers(
    user_agent: str,
) -> None:
    profile = resolve_browser_profile(user_agent)
    assert profile.is_chromium is False

    xhr_headers = get_stealth_headers(user_agent)
    doc_headers = get_document_headers(user_agent)

    assert _lowercase_keys(xhr_headers).isdisjoint(_CLIENT_HINT_KEYS)
    assert _lowercase_keys(doc_headers).isdisjoint(_CLIENT_HINT_KEYS)


@pytest.mark.parametrize(
    "profile",
    [p for p in BROWSER_PROFILES if p.is_chromium],
    ids=lambda p: p.user_agent,
)
def test_chromium_profiles_emit_matching_sec_ch_ua_headers(profile) -> None:
    xhr_headers = get_stealth_headers(profile.user_agent)
    doc_headers = get_document_headers(profile.user_agent)

    expected_platform = '"macOS"' if "Macintosh" in profile.user_agent else '"Windows"'
    expected_brand = "Microsoft Edge" if "Edg/" in profile.user_agent else "Google Chrome"
    major_match = re.search(r"(?:Edg|Chrome)/(\d+)", profile.user_agent)
    assert major_match is not None
    major = major_match.group(1)

    for headers in (xhr_headers, doc_headers):
        assert headers["User-Agent"] == profile.user_agent
        assert headers["sec-ch-ua-mobile"] == "?0"
        assert headers["sec-ch-ua-platform"] == expected_platform
        assert expected_brand in headers["sec-ch-ua"]
        assert f'v="{major}"' in headers["sec-ch-ua"]


def test_custom_chromium_user_agent_derives_consistent_client_hints() -> None:
    linux_chrome = (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36"
    )
    headers = get_stealth_headers(linux_chrome)
    assert headers["sec-ch-ua-platform"] == '"Linux"'
    assert headers["sec-ch-ua-mobile"] == "?0"
    assert '"Google Chrome";v="136"' in headers["sec-ch-ua"]


def test_get_stealth_headers_supports_parameterized_origin_and_referer() -> None:
    default_headers = get_stealth_headers(USER_AGENTS[0])
    assert default_headers["Origin"] == "https://hk.jobsdb.com"
    assert default_headers["Referer"] == "https://hk.jobsdb.com/"
    assert default_headers["Content-Type"] == "application/json"

    custom_headers = get_stealth_headers(
        USER_AGENTS[0],
        origin="https://jobs.example.test",
        referer="https://jobs.example.test/search",
        accept="application/json",
        content_type=None,
    )
    assert custom_headers["Origin"] == "https://jobs.example.test"
    assert custom_headers["Referer"] == "https://jobs.example.test/search"
    assert custom_headers["Accept"] == "application/json"
    assert "Content-Type" not in custom_headers

    omitted_headers = get_stealth_headers(USER_AGENTS[0], origin=None, referer=None)
    assert "Origin" not in omitted_headers
    assert "Referer" not in omitted_headers


def test_category_and_detail_scrapers_use_standard_headers_and_delay_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "scraper_min_delay", 1.25)
    monkeypatch.setattr(settings, "scraper_max_delay", 3.75)

    category_scraper = CategoryListScraper()
    assert category_scraper.min_delay == 1.25
    assert category_scraper.max_delay == 3.75
    assert category_scraper.headers["User-Agent"] in USER_AGENTS
    assert not category_scraper.headers["User-Agent"].endswith("AppleWebKit/537.36")
    assert "Content-Type" not in category_scraper.headers

    safari_ua = next(ua for ua in USER_AGENTS if "Safari/605.1.15" in ua)
    monkeypatch.setattr(
        "app.scraper.job_detail_scraper.random.choice",
        lambda _items: safari_ua,
    )
    detail_scraper = JobDetailScraper()
    assert detail_scraper.min_delay == 1.25
    assert detail_scraper.max_delay == 3.75
    detail_headers = detail_scraper._get_headers("https://hk.jobsdb.com/jobs")
    assert detail_headers["User-Agent"] == safari_ua
    assert detail_headers["Referer"] == "https://hk.jobsdb.com/jobs"
    assert _lowercase_keys(detail_headers).isdisjoint(_CLIENT_HINT_KEYS)
