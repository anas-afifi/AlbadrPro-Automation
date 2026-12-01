import { test } from "@playwright/test";
import { closeSharedSession, getLoggedInSession } from "../scripts/auth-session.js";
import { runAccountSetup } from "../scripts/run-setup-account.js";
import { runE2EMaintenance } from "../scripts/run-e2e-maintenance.js";

test.describe("Maintenance Suite", () => {
  test("Setup Maintenance Account", async () => {
    await getLoggedInSession({ slowMo: 450 });
    try {
      await runAccountSetup({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });

  test("E2E Maintenance Full Flow", async () => {
    await getLoggedInSession({ slowMo: 450 });
    try {
      await runE2EMaintenance({ closeOnFinish: false });
    } finally {
      await closeSharedSession();
    }
  });
});
