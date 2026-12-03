import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { runCouponsSetup } from "./run-setup-coupons.js";
import { runE2ECoupons } from "./run-e2e-coupons.js";
import { runE2ECouponsReturns } from "./run-e2e-coupons-returns.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// مسح نتائج الـ Dashboard السابقة تلقائياً قبل بدء جولة اختبارات جديدة
await writeFile(path.join(directory, "results.json"), "[]\n", "utf8");
console.log("🧹 تم مسح نتائج لوحة التحكم السابقة تلقائياً قبل بدء Suite كوبونات الخصم");

// يشغل تجهيز حساب الكوبونات + Suite كوبونات الخصم في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 250 });

let hasError = false;
try {
  await runCouponsSetup({ closeOnFinish: false });
  try {
    await runE2ECoupons({ closeOnFinish: false });
  } catch (err) {
    hasError = true;
    console.error("✖ أخطاء في Coupons Suite:", err?.message || err);
  }
  try {
    await runE2ECouponsReturns({ closeOnFinish: false });
  } catch (err) {
    hasError = true;
    console.error("✖ أخطاء في Coupons Returns Suite:", err?.message || err);
  }
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
