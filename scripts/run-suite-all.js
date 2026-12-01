import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeSharedSession, getLoggedInSession } from "./auth-session.js";
import { runAccountSetup } from "./run-setup-account.js";
import { runE2EMaintenance } from "./run-e2e-maintenance.js";
import { runCouponsSetup } from "./run-setup-coupons.js";
import { runE2ECoupons } from "./run-e2e-coupons.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// مسح نتائج الـ Dashboard السابقة تلقائياً مرة واحدة قبل تشغيل المشروع بالكامل
await writeFile(path.join(directory, "results.json"), "[]\n", "utf8");
console.log("🧹 تم مسح نتائج لوحة التحكم السابقة تلقائياً قبل بدء التشغيل الشامل للمشروع");

await getLoggedInSession({ slowMo: 250 });

const failures = [];
try {
  console.log("\n==================== [1/2] Maintenance Suite ====================");
  try {
    await runAccountSetup({ closeOnFinish: false });
    await runE2EMaintenance({ closeOnFinish: false });
  } catch (err) {
    failures.push(`Maintenance Suite: ${err?.message || err}`);
    console.error("✖ فشل في Maintenance Suite:", err?.message || err);
  }

  console.log("\n==================== [2/2] Coupons Suite (POM) ====================");
  try {
    await runCouponsSetup({ closeOnFinish: false });
    await runE2ECoupons({ closeOnFinish: false });
  } catch (err) {
    failures.push(`Coupons Suite: ${err?.message || err}`);
    console.error("✖ فشل في Coupons Suite:", err?.message || err);
  }
} finally {
  await closeSharedSession();
}

if (failures.length > 0) {
  console.error("\n✖ ملخص الإخفاقات:\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("\n✔ اكتمل تشغيل المشروع بالكامل (Maintenance + Coupons) بنجاح 100%!");
