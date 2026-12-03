import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { clearSuiteResults } from "./open-dashboard.js";
import { runItemsProfitSetup } from "./run-setup-items-profit.js";
import { runE2EItemsProfit } from "./run-e2e-items-profit.js";

// مسح نتائج تقرير أرباح الأصناف السابقة فقط قبل بدء جولة جديدة
await clearSuiteResults("items-profit");
console.log("🧹 تم مسح نتائج تقرير أرباح الأصناف السابقة تلقائياً قبل بدء Suite تقرير أرباح الأصناف (#28259)");

// تشغيل تجهيز الحساب + كامل Suite تقرير أرباح الأصناف في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 250 });

let hasError = false;
try {
  await runItemsProfitSetup({ closeOnFinish: false, openDashboard: false });
  await runE2EItemsProfit({ closeOnFinish: false, openDashboard: true });
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
