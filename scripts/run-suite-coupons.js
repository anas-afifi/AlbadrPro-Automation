import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { clearSuiteResults, ensureAndOpenDashboard } from "./open-dashboard.js";
import { runCouponsSetup } from "./run-setup-coupons.js";
import { runE2ECoupons } from "./run-e2e-coupons.js";
import { runE2ECouponsReturns } from "./run-e2e-coupons-returns.js";

// مسح نتائج كوبونات الخصم السابقة فقط قبل بدء جولة جديدة
await clearSuiteResults("coupons");
console.log("🧹 تم مسح نتائج كوبونات الخصم السابقة تلقائياً قبل بدء Suite كوبونات الخصم");

// يشغل تجهيز حساب الكوبونات + Suite كوبونات الخصم في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 250 });

let hasError = false;
try {
  await runCouponsSetup({ closeOnFinish: false, openDashboard: false, suite: "coupons" });
  try {
    await runE2ECoupons({ closeOnFinish: false, openDashboard: false });
  } catch (err) {
    hasError = true;
    console.error("✖ أخطاء في Coupons Suite:", err?.message || err);
  }
  try {
    await runE2ECouponsReturns({ closeOnFinish: false, openDashboard: false, suite: "coupons" });
  } catch (err) {
    hasError = true;
    console.error("✖ أخطاء في Coupons Returns Suite:", err?.message || err);
  }
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
  await ensureAndOpenDashboard({ suite: "coupons" });
}

if (hasError) process.exit(1);
