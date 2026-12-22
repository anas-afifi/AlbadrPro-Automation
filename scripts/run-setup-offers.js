import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import { SettingsPage, CatalogSetupPage, VatsPage, ItemsPage } from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

const OFFER_CONTACTS = [
  { name: "مورد افتراضي", type: "2", phone: "01000000002" },
  { name: "عميل عروض", type: "1", phone: "01022233344" }
];

const OFFER_ITEMS = [
  { name: "صنف عرض أساسي 100", qty: "200", buyPrice: "50", sellPrice: "100", vatOnSell: "0" },
  { name: "صنف عرض خصم 200", qty: "200", buyPrice: "100", sellPrice: "200", vatOnSell: "0" },
  { name: "صنف هدية مجانية 50", qty: "200", buyPrice: "25", sellPrice: "50", vatOnSell: "0" },
  { name: "صنف باقة أ 150", qty: "200", buyPrice: "75", sellPrice: "150", vatOnSell: "0" },
  { name: "صنف باقة ب 250", qty: "200", buyPrice: "125", sellPrice: "250", vatOnSell: "0" },
  { name: "صنف تخفيض 300", qty: "200", buyPrice: "150", sellPrice: "300", vatOnSell: "0" },
  { name: "صنف عرض إضافي 120", qty: "200", buyPrice: "60", sellPrice: "120", vatOnSell: "0" },
  { name: "صنف عرض إضافي 180", qty: "200", buyPrice: "90", sellPrice: "180", vatOnSell: "0" }
];

// 1x1 transparent PNG bytes for image upload tests
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
// Minimal valid 1x1 JPEG bytes for JPG image upload tests
const TINY_JPG_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

export async function runOffersSetup({ closeOnFinish = true, openDashboard = false, suite = "offers" } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 250 });

  const settingsPage = new SettingsPage(page);
  const catalogPage = new CatalogSetupPage(page);
  const vatsPage = new VatsPage(page);
  const itemsPage = new ItemsPage(page);

  const tracker = {
    startedAt: new Date().toISOString(),
    startTime: Date.now(),
    stepLabels: [],
    assertions: [],
    aborted: false,
    failReason: ""
  };

  async function runStep(name, fn) {
    tracker.stepLabels.push(name);
    if (tracker.aborted) {
      console.log("⏭ SKIP: " + name);
      return;
    }
    try {
      const detail = await fn();
      tracker.assertions.push({
        label: name,
        expected: "تنفيذ الخطوة بنجاح",
        actual: detail || "تم بنجاح",
        passed: true
      });
      console.log("✔ " + name);
    } catch (e) {
      const msg = e.message.split("\n")[0];
      tracker.assertions.push({
        label: name,
        expected: "تنفيذ الخطوة بنجاح",
        actual: msg,
        passed: false
      });
      tracker.failReason = `${name}: ${msg}`;
      tracker.aborted = true;
      console.error("✖ " + name + " -> " + msg);
    }
  }

  console.log("\n=== [Offers Setup - POM] تجهيز الحساب لاختبارات ميزة العروض ===");

  await runStep("1. التحقق من جلسة تسجيل الدخول بحساب anas111", async () => {
    if (page.url().includes("/login")) throw new Error("لم يتم تسجيل الدخول");
    return `تم تسجيل الدخول بنجاح (${page.url()})`;
  });

  await runStep("2. تجهيز إعدادات المبيعات والعروض الافتراضية (الخصومات + عرض اسم العرض)", async () => {
    await settingsPage.enableDiscountAndCouponSettings();
    const offerSettings = await settingsPage.setOfferSettings({
      displayFormat: "offer_name",
      enableMaxQty: "0",
      save: true
    });
    return `إعدادات العروض جاهزة (display_item_name_format=${offerSettings.displayFormat}, enable_maximum_offer_quantity=${offerSettings.enableMaxQty})`;
  });

  await runStep("3. التأكد من وجود الوحدة والتصنيفات والمورد والعميل وضريبة 15%", async () => {
    await catalogPage.ensureUnitExists("قطعة");
    await catalogPage.ensureCategoryExists("تصنيف افتراضي");
    await catalogPage.ensurePriceListExists("قائمة أسعار افتراضية");
    await catalogPage.ensureContactsExist(OFFER_CONTACTS);
    await vatsPage.ensureVatExists({ name: "ضريبة القيمة المضافة 15%", amount: "15" });
    return "الوحدة والتصنيف والمورد والعميل (عميل عروض) وضريبة 15% جاهزون";
  });

  await runStep("4. إضافة أصناف اختبار العروض (6 أصناف برصيد 200 لكل صنف)", async () => {
    const itemResults = await itemsPage.ensureItemsExist(OFFER_ITEMS);
    const createdCount = itemResults.filter((r) => r.status === "created").length;
    return `تم التحقق من ${itemResults.length} أصناف (جديد: ${createdCount}، موجود مسبقاً: ${itemResults.length - createdCount})`;
  });

  await runStep("5. تجهيز ملفات الاختبار المرفقة (صورة PNG و JPG صالحة + ملف PDF غير مدعوم)", async () => {
    const assetsDir = path.join(directory, "test-results", "offers-assets");
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(path.join(assetsDir, "valid-offer.png"), Buffer.from(TINY_PNG_BASE64, "base64"));
    writeFileSync(path.join(assetsDir, "valid-offer.jpg"), Buffer.from(TINY_JPG_BASE64, "base64"));
    writeFileSync(path.join(assetsDir, "invalid-offer.pdf"), "%PDF-1.4\n% Fake PDF for validation test\n");
    return "تم إنشاء valid-offer.png و valid-offer.jpg و invalid-offer.pdf في test-results/offers-assets";
  });

  await page.waitForTimeout(400);
  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  const duration = Date.now() - tracker.startTime;
  const status = tracker.aborted ? "failed" : "passed";
  const message = tracker.aborted
    ? `Failed at ${tracker.failReason}`
    : "تم تجهيز الحساب لاختبارات ميزة العروض (POM): تفعيل الإعدادات، إضافة الوحدة والتصنيف والمورد والعميل و6 أصناف برصيد 200 وملفات رفع الصور.";

  const recordArgs = [
    recordScript,
    "--id",
    "setup-offers-account",
    "--title",
    "تجهيز الحساب لاختبارات ميزة العروض (الإعدادات + الوحدة والتصنيف + 6 أصناف + العميل + ملفات الصور)",
    "--suite",
    suite,
    "--type",
    "testcase",
    "--status",
    status,
    "--started",
    tracker.startedAt,
    "--duration",
    String(duration),
    "--steps",
    tracker.stepLabels.join("|"),
    "--assertions",
    JSON.stringify(tracker.assertions),
    "--message",
    message
  ];
  if (!openDashboard) {
    recordArgs.push("--no-open", "true");
  }

  execFileSync(process.execPath, recordArgs, { stdio: "inherit" });

  if (tracker.aborted) {
    if (closeOnFinish) process.exit(1);
    throw new Error(tracker.failReason);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runOffersSetup({ closeOnFinish: true, openDashboard: true, suite: "offers" });
}
