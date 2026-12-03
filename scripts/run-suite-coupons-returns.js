import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { clearSuiteResults } from "./open-dashboard.js";
import { runCouponsSetup } from "./run-setup-coupons.js";
import { runE2ECouponsReturns } from "./run-e2e-coupons-returns.js";

await clearSuiteResults("coupons-returns");
console.log("🧹 تم مسح نتائج مرتجعات الكوبونات السابقة تلقائياً قبل بدء Suite مرتجعات الكوبونات");

await getLoggedInSession({ slowMo: 250 });

let hasError = false;
try {
  await runCouponsSetup({ closeOnFinish: false, openDashboard: false, suite: "coupons-returns" });
  await runE2ECouponsReturns({ closeOnFinish: false, openDashboard: true, suite: "coupons-returns" });
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
