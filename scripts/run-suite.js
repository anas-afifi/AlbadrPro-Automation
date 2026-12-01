import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { runAccountSetup } from "./run-setup-account.js";
import { runE2EMaintenance } from "./run-e2e-maintenance.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// مسح نتائج الـ Dashboard السابقة تلقائياً قبل بدء جولة اختبارات جديدة
await writeFile(path.join(directory, "results.json"), "[]\n", "utf8");
console.log("🧹 تم مسح نتائج لوحة التحكم السابقة تلقائياً قبل بدء Suite الصيانة");

// يشغل تجهيز الحساب + سيناريو E2E في نفس المتصفح بتسجيل دخول واحد فقط
await getLoggedInSession({ slowMo: 450 });

let hasError = false;
try {
  await runAccountSetup({ closeOnFinish: false });
  await runE2EMaintenance({ closeOnFinish: false });
} catch (err) {
  hasError = true;
  console.error("✖ توقف التنفيذ:", err?.message || err);
} finally {
  await closeSharedSession();
}

if (hasError) process.exit(1);
