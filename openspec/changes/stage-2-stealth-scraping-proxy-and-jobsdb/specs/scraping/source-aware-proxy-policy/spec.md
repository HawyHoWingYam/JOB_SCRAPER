# Source-Aware Proxy Policy

## Purpose

Generalize proxy rotation and health tracking from a CTGoodJobs-only module into a unified, source-aware policy engine that matches sticky residential sessions, rotating residential IPs, or direct/static connections to each job platform's anti-bot and session security model.

## ADDED Requirements

### Requirement: Per-Source Proxy Routing Modes
The proxy layer (`backend/app/scraper/proxy_rotation.py`) MUST support explicit per-source routing modes configured via environment/runtime settings: `sticky_session` (retaining a single residential exit IP for 10–30 minutes per session bundle), `rotating_request` (acquiring a fresh healthy lease per request or retry), and `direct_or_static_only` (prohibiting dynamic IP rotation).

#### Scenario: Binding JobsDB `cf_clearance` cookie to a sticky residential IP
- **WHEN** JobsDB scraping runs with residential proxy enabled in `sticky_session` mode and solves a Cloudflare challenge
- **THEN** both the `AsyncStealthySession` solver and subsequent `curl_cffi` requests using that `cf_clearance` cookie share the exact same sticky proxy lease until rotation or expiry
- **AND** changing the proxy IP automatically invalidates the cached `cf_clearance` bundle

#### Scenario: Protecting authenticated OfferToday sessions from IP-rotation bans
- **WHEN** an OfferToday crawl starts and a global rotating residential proxy pool is configured
- **THEN** the Source-Aware Proxy Policy enforces `direct_or_static_only` for `offertoday` and refuses to apply a rotating proxy pool
- **AND** allows only direct connection or an explicitly configured single static HK ISP proxy

### Requirement: Unified Health Scoring and Quarantine Across HTTP and Browser Transports
Proxy lease health tracking MUST quarantine proxies after consecutive `429`, `403`, `waf_challenge`, or network failures across both `curl_cffi` and Scrapling/Patchright browser contexts, invoking upstream eviction when backed by a pool API and failing fast with structured diagnostics when no healthy lease is available.

#### Scenario: Quarantining a burned residential exit IP on HTTP 429 or challenge
- **WHEN** a proxy lease encounters 2 consecutive `429` or `waf_challenge` outcomes in `rotating_request` mode
- **THEN** the proxy health service quarantines that identity for the configured cooldown window and selects a different lease on the next retry without leaking credentials into logs
