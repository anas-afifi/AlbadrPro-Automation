import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { runItemsProfitSetup } from "./run-setup-items-profit.js";
import { runE2EItemsProfit } from "./run-e2e-items-profit.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// مسح نتائج الـ Dashboard السابقة تلقائياً قبل بدء جولة اختبارات جديدة
await writeFile(path.join(directory, "results.json"), "[]\n", "utf8");
console.log("🧹 تم مسح نتائج لوحة التحكم السابقة تلقائياً قبل بدء Suite تقرير أرباح الأصناف (#28259)");

// تشغيل تجهيز الحساب + كامل Suite تقرير أرباح الأصناف في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 250 });

let hasError = false;
try {
  await runItemsProfitSetup({ closeOnFinish: false });
  await runE2EItemsProfit({ closeOnFinish: false });
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
