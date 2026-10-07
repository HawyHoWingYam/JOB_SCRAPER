# Execution and validation

1. Record loaded baseline and accepted source; root reads exact changed code.
2. Add causal component coverage for dirty exits, clean/reverted drafts, partial
   Company/optional values, pre-dispatch errors and route acceptance/restoration.
3. Implement Manual form guard, detail exits and App registration/navigation.
   Focused new tests initially failed for missing guards; corrected two test
   harness issues (Sidebar label scope and sessionStorage prototype spy).
   First green:67 component tests including existing recovery/detail regressions.
4. Run focused then full frontend tests, lint and production build.
5. Use separate owned contract/browser *_test DBs for official backend tests and
   actual Manual recovery harness. Assert parsed URL guard before engine/DDL.
6. Run real-browser unsent guard tests at desktop/narrow widths and the existing
   committed-response-loss create/edit/duplicate replay flow with actual worker.
7. Independently review changed spec/code; root resolves and verifies findings.
8. Restart only frontend-ui, verify loaded behavior/health and eleven owners.
9. Drain worker/requests; remove only owned DBs, UUID keys, canary/cache copies.
10. Record exact evidence/limitations, local commits, task archive, parent coverage
    and journal. Leave issue open pending explicit manual QA and broad goal active.

Commands: npm test / npm run lint / npm run build in frontend; backend tests via
docker exec backend-api python invoking pytest tests -q with an owned DB URL.
Playwright uses an explicit isolated proxy and the read-only observation API;
live forwarding regex /^https?:\/\/[^/]+\/api\// must not intercept JS modules.
