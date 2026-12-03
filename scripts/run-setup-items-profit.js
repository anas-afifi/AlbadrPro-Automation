import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import { CatalogSetupPage, VatsPage, ItemsPage } from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

export const PROFIT_CATEGORIES = ["تصنيف أرباح عام", "مشروبات"];

export const PROFIT_CONTACTS = [
  { name: "مورد افتراضي", type: "2", phone: "01000000002" },
  { name: "عميل أرباح", type: "1", phone: "01022233344" }
];

export const PROFIT_ITEMS = [
  { name: "صنف أرباح شامل 15% A", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "80", sellPrice: "115", vatOnSell: "2" },
  { name: "صنف أرباح معفى B", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "70", sellPrice: "100", vatOnSell: "0" },
  { name: "صنف أرباح سالب C", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "50", sellPrice: "70", vatOnSell: "0" },
  { name: "صنف بدون حركة D", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "40", sellPrice: "60", vatOnSell: "0" },
  { name: "صنف هالك فقط E", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "25", sellPrice: "40", vatOnSell: "0" },
  { name: "صنف تقريب 15% F", categoryName: "تصنيف أرباح عام", qty: "100", buyPrice: "5", sellPrice: "10", vatOnSell: "2" },
  { name: "عصير برتقال أرباح", categoryName: "مشروبات", qty: "100", buyPrice: "10", sellPrice: "15", vatOnSell: "0" }
];

export async function runItemsProfitSetup({ closeOnFinish = true, openDashboard = false } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 300 });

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

  console.log("\n=== [Items Profit Setup - POM] تجهيز الحساب لاختبارات تقرير أرباح أصناف خلال فترة (#28259) ===");

  await runStep("1. التحقق من جلسة تسجيل الدخول بحساب anas111", async () => {
    if (page.url().includes("/login")) throw new Error("لم يتم تسجيل الدخول");
  });

  await runStep("2. التأكد من وجود الوحدة الأساسية والتصنيفات والمورد والعميل وضريبة 15%", async () => {
    const unitCreated = await catalogPage.ensureUnitExists("قطعة");
    console.log(unitCreated ? '   ↳ تم إضافة الوحدة الأساسية "قطعة"' : "   ↳ توجد وحدة أساسية بالفعل");

    for (const cat of PROFIT_CATEGORIES) {
      const created = await catalogPage.ensureNamedCategoryExists(cat);
      console.log(created ? `   ↳ تم إضافة التصنيف "${cat}"` : `   ↳ التصنيف "${cat}" موجود بالفعل`);
    }

    const createdContacts = await catalogPage.ensureContactsExist(PROFIT_CONTACTS);
    for (const c of PROFIT_CONTACTS) {
      console.log(createdContacts.includes(c.name) ? `   ↳ تم إضافة "${c.name}"` : `   ↳ "${c.name}" موجود بالفعل`);
    }

    const vatCreated = await vatsPage.ensureVatExists({ name: "ضريبة القيمة المضافة 15%", amount: "15" });
    console.log(vatCreated ? '   ↳ تم إضافة "ضريبة القيمة المضافة 15%"' : '   ↳ "ضريبة القيمة المضافة 15%" موجودة بالفعل');
  });

  await runStep("3. إضافة أصناف اختبار تقرير الأرباح (7 أصناف: شامل 15%، معفى، سالب، بدون حركة، هالك فقط، تقريب، ومشروبات)", async () => {
    const itemResults = await itemsPage.ensureItemsExist(PROFIT_ITEMS);
    for (const r of itemResults) {
      console.log(
        r.status === "created"
          ? `   ↳ تم إضافة الصنف "${r.name}" بسعر بيع ${r.sellPrice}`
          : `   ↳ الصنف "${r.name}" موجود بالفعل`
      );
    }
  });

  await page.waitForTimeout(400);
  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  const duration = Date.now() - tracker.startTime;
  const status = tracker.aborted ? "failed" : "passed";
  const message = tracker.aborted
    ? `Failed at ${tracker.failReason}`
    : "تم تجهيز الحساب لاختبارات تقرير أرباح أصناف خلال فترة (#28259): الوحدة، التصنيفات، ضريبة 15%، والأصناف الـ 7.";

  const recordArgs = [
    recordScript,
    "--id",
    "setup-items-profit-account",
    "--title",
    "تجهيز الحساب لاختبارات تقرير أرباح أصناف خلال فترة (تصنيفات + ضريبة 15% + 7 أصناف اختبار)",
    "--suite",
    "items-profit",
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
  await runItemsProfitSetup({ closeOnFinish: true, openDashboard: true });
}
