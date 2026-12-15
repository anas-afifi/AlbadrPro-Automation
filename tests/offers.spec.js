import { test } from "@playwright/test";
import { runOffersSetup } from "../scripts/run-setup-offers.js";
import { runE2EOffers } from "../scripts/run-e2e-offers.js";
import { closeSharedSession } from "../scripts/auth-session.js";

test.describe("AlbadrPro Offers Suite (العروض)", () => {
  test.afterAll(async () => {
    await closeSharedSession();
  });

  test("Setup & E2E Offers Test Cases", async () => {
    await runOffersSetup({ closeOnFinish: false, openDashboard: false, suite: "offers" });
    await runE2EOffers({ closeOnFinish: false, openDashboard: false, suite: "offers" });
  });
});
