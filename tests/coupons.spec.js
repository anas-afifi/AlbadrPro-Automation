import { test } from "@playwright/test";
import { closeSharedSession, getLoggedInSession } from "../scripts/auth-session.js";
import { runCouponsSetup } from "../scripts/run-setup-coupons.js";
import { runE2ECoupons } from "../scripts/run-e2e-coupons.js";

test.describe("Coupons Suite", () => {
  test("Setup Coupons Account", async () => {
    await getLoggedInSession({ slowMo: 250 });
    try {
      await runCouponsSetup({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });

  test("E2E Coupons Full Flow", async () => {
    await getLoggedInSession({ slowMo: 250 });
    try {
      await runE2ECoupons({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });
});
