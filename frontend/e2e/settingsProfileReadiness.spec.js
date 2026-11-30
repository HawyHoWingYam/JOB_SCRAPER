import { test } from "@playwright/test";
import { runSettingsReadinessJourney } from "./settingsReadinessJourney.js";

test.use({ timezoneId: "Asia/Hong_Kong" });
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Settings actual draft/test/save/failure/read recovery at ${width}/${scale * 100}%`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET?.includes(":8013"), "Requires isolated Settings readiness API");
    await runSettingsReadinessJourney({ page, width, scale });
  });
}
