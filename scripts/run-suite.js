import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { clearSuiteResults } from "./open-dashboard.js";
import { runAccountSetup } from "./run-setup-account.js";
import { runE2EMaintenance } from "./run-e2e-maintenance.js";

// مسح نتائج موديول الصيانة السابقة فقط قبل بدء جولة جديدة
await clearSuiteResults("maintenance");
console.log("🧹 تم مسح نتائج موديول الصيانة السابقة تلقائياً قبل بدء Suite الصيانة");

// يشغل تجهيز الحساب + سيناريو E2E في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 450 });

let hasError = false;
try {
  await runAccountSetup({ closeOnFinish: false, openDashboard: false });
  await runE2EMaintenance({ closeOnFinish: false, openDashboard: true });
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
