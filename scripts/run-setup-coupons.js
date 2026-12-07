import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import { SettingsPage, CatalogSetupPage, VatsPage, ItemsPage } from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

const COUPON_CONTACTS = [
  { name: "مورد افتراضي", type: "2", phone: "01000000002" },
  { name: "أحمد", type: "1", phone: "01011122233" }
];

const COUPON_ITEMS = [
  { name: "صنف كوبون 1000", qty: "100", buyPrice: "500", sellPrice: "1000", vatOnSell: "0" },
  { name: "قميص قطن", qty: "100", buyPrice: "100", sellPrice: "200", vatOnSell: "0" },
  { name: "صنف كوبون 100", qty: "100", buyPrice: "50", sellPrice: "100", vatOnSell: "0" },
  { name: "صنف كوبون 150", qty: "100", buyPrice: "75", sellPrice: "150", vatOnSell: "0" },
  { name: "صنف كوبون غير شامل 15% (100)", qty: "100", buyPrice: "50", sellPrice: "100", vatOnSell: "1" },
  { name: "صنف كوبون شامل 15% (115)", qty: "100", buyPrice: "50", sellPrice: "115", vatOnSell: "2" },
  // أصناف اختبارات مرتجعات الكوبونات (TC_016 - TC_021)
  { name: "صنف مرتجع 600", qty: "100", buyPrice: "300", sellPrice: "600", vatOnSell: "0" },
  { name: "صنف مرتجع 400", qty: "100", buyPrice: "200", sellPrice: "400", vatOnSell: "0" },
  { name: "صنف مرتجع 300", qty: "100", buyPrice: "150", sellPrice: "300", vatOnSell: "0" },
  { name: "صنف مرتجع أ 200", qty: "100", buyPrice: "100", sellPrice: "200", vatOnSell: "0" },
  { name: "صنف مرتجع ب 200", qty: "100", buyPrice: "100", sellPrice: "200", vatOnSell: "0" },
  // أصناف مرتجعات ضريبة 15% على البيع والشراء (شامل وغير شامل)
  { name: "صنف مرتجع ضريبة بيع وشراء غير شامل (100)", qty: "100", buyPrice: "50", sellPrice: "100", vatOnBuy: "1", vatOnSell: "1" },
  { name: "صنف مرتجع ضريبة بيع وشراء شامل (115)", qty: "100", buyPrice: "57.5", sellPrice: "115", vatOnBuy: "2", vatOnSell: "2" }
];

export async function runCouponsSetup({ closeOnFinish = true, openDashboard = false, suite = "coupons" } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 350 });

  const settingsPage = new SettingsPage(page);
  const catalogPage = new CatalogSetupPage(page);
  const vatsPage = new VatsPage(page);
  const itemsPage = new ItemsPage(page);

  const tracker = {
    startedAt: new Date().toISOString(),
    startTime: Date.now(),
    stepLabels: [],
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
      await fn();
      console.log("✔ " + name);
    } catch (e) {
      const msg = e.message.split("\n")[0];
      tracker.failReason = `${name}: ${msg}`;
      tracker.aborted = true;
      console.error("✖ " + name + " -> " + msg);
    }
  }

  console.log("\n=== [Coupons Setup - POM] تجهيز الحساب لاختبارات كوبونات الخصم (#27978) ===");

  await runStep("1. التحقق من جلسة تسجيل الدخول بحساب anas111", async () => {
    if (page.url().includes("/login")) throw new Error("لم يتم تسجيل الدخول");
  });

  await runStep("2. تفعيل إعدادات خصم الأصناف وخصم الفاتورة وكوبون الخصم من الإعدادات", async () => {
    const changed = await settingsPage.enableDiscountAndCouponSettings();
    console.log(changed ? "   ↳ تم تفعيل الإعدادات وحفظها" : "   ↳ إعدادات الخصومات والكوبون مفعلة بالفعل");
  });

  await runStep("3. التأكد من وجود الوحدة والتصنيف والمورد والعميل (أحمد) وضريبة القيمة المضافة 15%", async () => {
    const unitCreated = await catalogPage.ensureUnitExists("قطعة");
    console.log(unitCreated ? '   ↳ تم إضافة الوحدة الأساسية "قطعة"' : "   ↳ توجد وحدة أساسية بالفعل");

    const catCreated = await catalogPage.ensureCategoryExists("تصنيف افتراضي");
    console.log(catCreated ? '   ↳ تم إضافة التصنيف "تصنيف افتراضي"' : "   ↳ يوجد تصنيف بالفعل");

    const plStatus = await catalogPage.ensurePriceListExists("قائمة أسعار افتراضية");
    if (plStatus === "created") console.log('   ↳ تم إضافة "قائمة أسعار افتراضية"');
    else if (plStatus === "exists") console.log("   ↳ توجد قائمة أسعار بالفعل");
    else console.log("   ↳ تم تخطي إضافة قائمة الأسعار (غير متاحة في الصلاحيات الحالية)");

    const createdContacts = await catalogPage.ensureContactsExist(COUPON_CONTACTS);
    for (const c of COUPON_CONTACTS) {
      console.log(createdContacts.includes(c.name) ? `   ↳ تم إضافة "${c.name}"` : `   ↳ "${c.name}" موجود بالفعل`);
    }

    const vatCreated = await vatsPage.ensureVatExists({ name: "ضريبة القيمة المضافة 15%", amount: "15" });
    console.log(vatCreated ? '   ↳ تم إضافة "ضريبة القيمة المضافة 15%"' : '   ↳ "ضريبة القيمة المضافة 15%" موجودة بالفعل');
  });

  await runStep("4. إضافة أصناف اختبار الكوبونات (4 معفاة + غير شامل ضريبة 15% + شامل ضريبة 15%)", async () => {
    const itemResults = await itemsPage.ensureItemsExist(COUPON_ITEMS);
    for (const r of itemResults) {
      console.log(
        r.status === "created"
          ? `   ↳ تم إضافة الصنف "${r.name}" بسعر بيع ${r.sellPrice}`
          : `   ↳ الصنف "${r.name}" موجود بالفعل`
      );
    }
  });

  await page.waitForTimeout(500);
  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  const duration = Date.now() - tracker.startTime;
  const status = tracker.aborted ? "failed" : "passed";
  const message = tracker.aborted
    ? `Failed at ${tracker.failReason}`
    : "تم تجهيز الحساب لاختبارات كوبونات الخصم (POM): تفعيل الإعدادات، وإضافة الوحدة والمورد وضريبة 15% والأصناف الـ 6 والعميل أحمد.";

  const recordArgs = [
    recordScript,
    "--id",
    "setup-coupons-account",
    "--title",
    "تجهيز الحساب لاختبارات كوبونات الخصم (الإعدادات + الوحدة والمورد + ضريبة 15% + 6 أصناف + العميل أحمد)",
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
  await runCouponsSetup({ closeOnFinish: true, openDashboard: true, suite: "coupons" });
}
