import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { clearSuiteResults, ensureAndOpenDashboard } from "./open-dashboard.js";
import { runOffersSetup } from "./run-setup-offers.js";
import { runE2EOffers } from "./run-e2e-offers.js";

// مسح نتائج ميزة العروض السابقة فقط قبل بدء جولة جديدة
await clearSuiteResults("offers");
console.log("🧹 تم مسح نتائج العروض السابقة تلقائياً قبل بدء Suite العروض");

// تشغيل وفتح الداش بورد في البداية لمتابعة النتائج مباشرة أثناء التشغيل
await ensureAndOpenDashboard({ suite: "offers" });

// تشغيل تجهيز الحساب + Suite العروض في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 40 });

let hasError = false;
try {
  await runOffersSetup({ closeOnFinish: false, openDashboard: false, suite: "offers" });
  try {
    await runE2EOffers({ closeOnFinish: false, openDashboard: false, suite: "offers" });
  } catch (err) {
    hasError = true;
    console.error("✖ أخطاء في Offers Suite:", err?.message || err);
  }
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
