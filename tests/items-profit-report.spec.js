import { test } from "@playwright/test";
import { closeSharedSession, getLoggedInSession } from "../scripts/auth-session.js";
import { runItemsProfitSetup } from "../scripts/run-setup-items-profit.js";
import { runE2EItemsProfit } from "../scripts/run-e2e-items-profit.js";

test.describe("Items Profit Report Suite (#28259)", () => {
  test("Setup Items Profit Report Account", async () => {
    await getLoggedInSession({ slowMo: 250 });
    try {
      await runItemsProfitSetup({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });

  test("E2E Items Profit Report Full Flow (TC_001 - TC_019)", async () => {
    await getLoggedInSession({ slowMo: 250 });
    try {
      await runE2EItemsProfit({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });
});
