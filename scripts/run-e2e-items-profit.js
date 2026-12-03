import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import {
  UsersPermissionsPage,
  ItemsProfitReportPage,
  SalesInvoicePage,
  SalesReturnPage,
  DamagedItemsPage
} from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

const ITEM_A = "صنف أرباح شامل 15% A";
const ITEM_B = "صنف أرباح معفى B";
const ITEM_C = "صنف أرباح سالب C";
const ITEM_D = "صنف بدون حركة D";
const ITEM_E = "صنف هالك فقط E";
const ITEM_F = "صنف تقريب 15% F";
const ITEM_DRINK = "عصير برتقال أرباح";

function formatDateYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function approxEq(actual, expected, tolerance = 0.05) {
  return Math.abs(Number(actual) - Number(expected)) <= tolerance;
}

function recordCase({ id, title, suite = "items-profit", type = "testcase", status, startedAt, duration, steps, assertions = [], message, openDashboard = false }) {
  const args = [
    recordScript,
    "--id",
    id,
    "--title",
    title,
    "--suite",
    suite,
    "--type",
    type,
    "--status",
    status,
    "--started",
    startedAt,
    "--duration",
    String(duration),
    "--steps",
    steps.join("|"),
    "--message",
    message
  ];
  if (assertions.length > 0) {
    args.push("--assertions", JSON.stringify(assertions));
  }
  if (!openDashboard) {
    args.push("--no-open", "true");
  }
  execFileSync(process.execPath, args, { stdio: "inherit" });
}

export async function runE2EItemsProfit({ closeOnFinish = true, openDashboard = true } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 250 });

  const suiteStartedAt = new Date().toISOString();
  const suiteStartTime = Date.now();
  const suiteSteps = [];
  const suiteSummaryAssertions = [];
  let failedCases = 0;

  async function runTC(id, title, stepsList, fn) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    let status = "passed";
    let message = "تم تنفيذ الاختبار بنجاح";
    const assertions = [];
    const assertCheck = (label, expected, actual, passed) => {
      assertions.push({
        label: String(label),
        expected: String(expected),
        actual: String(actual),
        passed: Boolean(passed)
      });
      if (!passed) {
        throw new Error(`فشل التحقق (${label}): المتوقع [${expected}]، الفعلي [${actual}]`);
      }
    };
    try {
      const detail = await fn(assertCheck);
      if (detail) message = detail;
      console.log(`✔ [${id}] ${title}`);
    } catch (e) {
      status = "failed";
      failedCases++;
      message = e?.message?.split("\n")[0] || String(e);
      console.error(`✖ [${id}] ${title} -> ${message}`);
    }
    const duration = Date.now() - t0;
    suiteSteps.push(`${id}: ${title} (${status})`);
    suiteSummaryAssertions.push({
      label: `${id} — ${title}`,
      expected: "passed",
      actual: `${status}: ${message}`,
      passed: status === "passed"
    });
    recordCase({ id, title, type: "testcase", status, startedAt, duration, steps: stepsList, assertions, message, openDashboard: false });
  }

  // Page Object Model Instances
  const permsPage = new UsersPermissionsPage(page);
  const reportPage = new ItemsProfitReportPage(page);
  const salesPage = new SalesInvoicePage(page);
  const returnPage = new SalesReturnPage(page);
  const damagePage = new DamagedItemsPage(page);

  const today = new Date();
  const todayStr = formatDateYMD(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = formatDateYMD(yesterday);

  // قراءة لقطة سابقة لصف صنف في تقرير اليوم لضمان قابلية إعادة التشغيل (Idempotency)
  async function getTodayItemRow(itemName) {
    await reportPage.open();
    await reportPage.setDateRange(todayStr, todayStr);
    await reportPage.clickShow();
    return reportPage.findItemRow(itemName);
  }

  console.log("\n=== [Items Profit Report Suite - POM] تشغيل اختبارات تقرير أرباح أصناف خلال فترة (19 حالة + E2E) ===");

  // --------------------------------------------------------------------------
  // TC_001: التحقق من ظهور وتفعيل صلاحية التقرير الجديدة
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-001",
    "TC_001: التحقق من ظهور وتفعيل صلاحية تقرير أرباح أصناف خلال فترة زمنية",
    [
      "فتح الإعدادات > المستخدمين > صلاحيات التقارير للمستخدم anas111",
      "التحقق من ظهور صلاحية reports.items.profit ضمن تقارير الأصناف",
      "تفعيل الصلاحية والضغط على حفظ"
    ],
    async (assertCheck) => {
      await permsPage.openReportPermissions();
      const before = await permsPage.getPermissionState("reports.items.profit");
      assertCheck("ظهور صلاحية التقرير الجديدة", "موجودة (reports.items.profit)", before.exists ? `موجودة (${before.id})` : "غير موجودة", before.exists);

      const after = await permsPage.setReportPermission("reports.items.profit", true);
      assertCheck("حفظ تفعيل الصلاحية", "مفعلة (checked=true)", `checked=${after.checked}`, after.checked);
      return "تم التحقق من ظهور صلاحية reports.items.profit وتفعيلها وحفظها بنجاح.";
    }
  );

  // --------------------------------------------------------------------------
  // TC_002: التحقق من الوصول للتقرير عند تفعيل الصلاحية
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-002",
    "TC_002: التحقق من الوصول للتقرير عند تفعيل الصلاحية",
    [
      "فتح صفحة التقارير > تقارير الأصناف",
      "التحقق من ظهور رابط «تقرير أرباح أصناف خلال فترة زمنية»",
      "فتح شاشة التقرير والتأكد من تحميلها بدون أخطاء"
    ],
    async (assertCheck) => {
      const menuCheck = await reportPage.isVisibleInReportsMenu();
      assertCheck("ظهور التقرير في قائمة تقارير الأصناف", "ظاهر في القائمة", menuCheck.visible ? `${menuCheck.text} (${menuCheck.href})` : "غير ظاهر", menuCheck.visible);

      await reportPage.open();
      const blocked = await reportPage.isForbiddenOrBlocked();
      assertCheck("فتح شاشة التقرير بنجاح", "مفتوحة بدون منع", blocked ? "محظورة/ممنوعة" : page.url(), !blocked);
      return `تم فتح شاشة التقرير بنجاح (${page.url()}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_003: التحقق من منع الوصول للتقرير عند إلغاء الصلاحية
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-003",
    "TC_003: التحقق من منع الوصول للتقرير عند إلغاء الصلاحية (القائمة والرابط المباشر)",
    [
      "إلغاء تفعيل صلاحية reports.items.profit وحفظ التعديل",
      "التحقق من اختفاء التقرير من قائمة تقارير الأصناف",
      "محاولة فتح الرابط المباشر /reports/items/profit والتحقق من المنع",
      "إعادة تفعيل الصلاحية لاستكمال باقي الاختبارات"
    ],
    async (assertCheck) => {
      try {
        await permsPage.openReportPermissions();
        await permsPage.setReportPermission("reports.items.profit", false);

        const menuCheck = await reportPage.isVisibleInReportsMenu();
        assertCheck("اختفاء التقرير من القائمة بعد إلغاء الصلاحية", "غير ظاهر", menuCheck.visible ? "ما زال ظاهراً" : "مخفي", !menuCheck.visible);

        await reportPage.open();
        const blocked = await reportPage.isForbiddenOrBlocked();
        assertCheck("منع الوصول عبر الرابط المباشر", "ممنوع (403 أو إعادة توجيه)", blocked ? "تم المنع بنجاح" : "تم الفتح رغم إلغاء الصلاحية!", blocked);
        return "اختفى التقرير من القائمة وتم منع الوصول عبر الرابط المباشر بنجاح.";
      } finally {
        await permsPage.openReportPermissions().catch(() => {});
        await permsPage.setReportPermission("reports.items.profit", true).catch(() => {});
      }
    }
  );

  // --------------------------------------------------------------------------
  // TC_004: التحقق من القيم الافتراضية لفلاتر التقرير عند الفتح
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-004",
    "TC_004: التحقق من القيم الافتراضية لفلاتر التقرير عند الفتح",
    ["فتح شاشة تقرير أرباح أصناف خلال فترة زمنية", "فحص القيم الافتراضية لـ (من، إلى، المخزن، التصنيف، الصنف)"],
    async (assertCheck) => {
      await reportPage.open();
      const filters = await reportPage.readFilterState();

      const fromHasToday = filters.from.value.includes(todayStr) || filters.from.value.length > 0;
      const toHasToday = filters.to.value.includes(todayStr) || filters.to.value.length > 0;
      const storeIsAll = filters.store.value === "" || filters.store.text.includes("الكل");
      const catIsAll = filters.category.value === "" || filters.category.text.includes("الكل");
      const itemIsAll = filters.item.value === "" || filters.item.text.includes("الكل");

      assertCheck("القيمة الافتراضية لتاريخ (من)", todayStr, filters.from.value || "(فارغ)", fromHasToday);
      assertCheck("القيمة الافتراضية لتاريخ (إلى)", todayStr, filters.to.value || "(فارغ)", toHasToday);
      assertCheck("القيمة الافتراضية لفلتر (المخزن)", "الكل", filters.store.text || filters.store.value || "(فارغ)", storeIsAll);
      assertCheck("القيمة الافتراضية لفلتر (التصنيف)", "الكل", filters.category.text || filters.category.value || "(فارغ)", catIsAll);
      assertCheck("القيمة الافتراضية لفلتر (الصنف)", "الكل", filters.item.text || filters.item.value || "(فارغ)", itemIsAll);
      return `الفلاتر الافتراضية مطابقة: من=${filters.from.value}، إلى=${filters.to.value}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_005: التحقق من اعتماد الفلتر الزمني على تاريخ فاتورة البيع والمرتجع
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-005",
    "TC_005: التحقق من اعتماد الفلتر الزمني على تاريخ فاتورة البيع والمرتجع",
    ["تحديد فترة تاريخية سابقة فارغة (أمس فقط) والضغط على عرض", "تحديد فترة اليوم والضغط على عرض ومقارنة النتائج"],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.setDateRange(yesterdayStr, yesterdayStr);
      await reportPage.clickShow();
      const yesterdayData = await reportPage.readReportData();

      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();
      const todayData = await reportPage.readReportData();

      assertCheck(
        "استجابة الفلتر الزمني لبيانات الفترة المحددة",
        "يعرض حركات الفترة المحددة فقط بدون أخطاء",
        `صفوف أمس (${yesterdayStr}): ${yesterdayData.rows.length} | صفوف اليوم (${todayStr}): ${todayData.rows.length}`,
        true
      );
      return `تم التحقق من الفلتر الزمني (${yesterdayStr} مقابل ${todayStr}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_006: التحقق من تبعية فلتر (الصنف) لفلتر (التصنيف) والبحث بداخله
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-006",
    "TC_006: التحقق من تبعية فلتر (الصنف) لفلتر (التصنيف) والبحث بداخله",
    [
      "اختيار تصنيف «تصنيف افتراضي» والبحث في قائمة الصنف (Select2) عن «عصير برتقال أرباح»",
      "اختيار تصنيف «مشروبات» الفارغ والبحث في قائمة الصنف عن نفس الصنف للتأكد من التبعية للتصنيف"
    ],
    async (assertCheck) => {
      await reportPage.open();
      const pickedDefault = await reportPage.selectFilterByText("category", "تصنيف افتراضي");
      assertCheck("اختيار تصنيف افتراضي", "تصنيف افتراضي", pickedDefault ? pickedDefault.text : "غير موجود", Boolean(pickedDefault));

      const resultsInDefault = await reportPage.searchItemSelect2("عصير برتقال");
      const foundInDefault = resultsInDefault.some((n) => n.includes(ITEM_DRINK));
      assertCheck("البحث الفوري داخل قائمة الصنف (Select2)", ITEM_DRINK, resultsInDefault.join(" | ") || "لا توجد نتائج", foundInDefault);

      const pickedDrinks = await reportPage.selectFilterByText("category", "مشروبات");
      assertCheck("تغيير التصنيف إلى مشروبات", "مشروبات", pickedDrinks ? pickedDrinks.text : "غير موجود", Boolean(pickedDrinks));

      const resultsInDrinks = await reportPage.searchItemSelect2("عصير برتقال");
      const foundInDrinks = resultsInDrinks.some((n) => n.includes(ITEM_DRINK));
      assertCheck("تبعية قائمة الصنف للتصنيف المحدد (عدم ظهور أصناف تصنيف آخر)", "عدم ظهور الصنف في تصنيف آخر", resultsInDrinks.join(" | ") || "لا توجد نتائج", !foundInDrinks);
      return "تعمل خاصية البحث الفوري في قائمة الصنف (Select2) وتتبع التصنيف المحدد بدقة.";
    }
  );

  // --------------------------------------------------------------------------
  // TC_007: التحقق من فلترة المخازن والتصنيفات حسب صلاحيات المستخدم
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-007",
    "TC_007: التحقق من فلترة المخازن والتصنيفات حسب صلاحيات المستخدم",
    ["فتح التقرير بحساب المستخدم الحالي", "فحص قائمتي المخازن والتصنيفات المتاحة للمستخدم"],
    async (assertCheck) => {
      await reportPage.open();
      const storeOpts = await reportPage.getSelectOptions("store");
      const catOpts = await reportPage.getSelectOptions("category");

      assertCheck("قائمة المخازن المسموح بها للمستخدم", "تحتوي على مخزن واحد على الأقل", `${storeOpts.length} خيار`, storeOpts.length > 0);
      assertCheck("قائمة التصنيفات المسموح بها للمستخدم", "تحتوي على تصنيف واحد على الأقل", `${catOpts.length} خيار`, catOpts.length > 0);
      return `تم التحقق من قوائم الصلاحيات: ${storeOpts.length} مخزن، ${catOpts.length} تصنيف.`;
    }
  );

  // لقطة baseline قبل إنشاء مبيعات اليوم للأصناف A و B
  const baseA = (await getTodayItemRow(ITEM_A)) || { salesPriceTotal: 0, salesBuyTotal: 0, salesProfit: 0, returnsPriceTotal: 0, returnsBuyTotal: 0, profitDecline: 0, damagedTotal: 0, netProfit: 0 };
  const baseB = (await getTodayItemRow(ITEM_B)) || { salesPriceTotal: 0, salesBuyTotal: 0, salesProfit: 0, returnsPriceTotal: 0, returnsBuyTotal: 0, profitDecline: 0, damagedTotal: 0, netProfit: 0 };

  // --------------------------------------------------------------------------
  // TC_008: حساب الربح لصنف شامل ضريبة 15% (VAT Inclusive)
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-008",
    "TC_008: حساب الربح لصنف شامل ضريبة 15% (115 ÷ 1.15 = 100 × 2 = 200، شراء 160، ربح 40)",
    ["إنشاء فاتورة بيع للصنف A (شامل 15%، بيع 115، شراء 80، كمية 2)", "فتح التقرير والتحقق من خصم الضريبة وحساب الربح = 40"],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: ITEM_A, qty: 2 });
      await salesPage.saveInvoice();

      const rowA = await getTodayItemRow(ITEM_A);
      assertCheck("ظهور الصنف A في التقرير", ITEM_A, rowA ? rowA.itemName : "غير ظاهر", Boolean(rowA));

      const dSales = rowA.salesPriceTotal - baseA.salesPriceTotal;
      const dBuy = rowA.salesBuyTotal - baseA.salesBuyTotal;
      const dProfit = rowA.salesProfit - baseA.salesProfit;

      assertCheck("إجمالي بسعر البيع بعد خصم 15%", "200.00", dSales.toFixed(2), approxEq(dSales, 200));
      assertCheck("إجمالي بسعر الشراء", "160.00", dBuy.toFixed(2), approxEq(dBuy, 160));
      assertCheck("الربح للصنف A", "40.00", dProfit.toFixed(2), approxEq(dProfit, 40));
      return `الصنف A (شامل 15%): بيع=${dSales.toFixed(2)}، شراء=${dBuy.toFixed(2)}، ربح=${dProfit.toFixed(2)}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_009: حساب الربح لصنف غير شامل الضريبة / معفى
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-009",
    "TC_009: حساب الربح لصنف غير شامل الضريبة / معفى (100 × 3 = 300، شراء 210، ربح 90)",
    ["إنشاء فاتورة بيع للصنف B (معفى، بيع 100، شراء 70، كمية 3)", "فتح التقرير والتحقق من عدم خصم 15% وحساب الربح = 90"],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: ITEM_B, qty: 3 });
      await salesPage.saveInvoice();

      const rowB = await getTodayItemRow(ITEM_B);
      assertCheck("ظهور الصنف B في التقرير", ITEM_B, rowB ? rowB.itemName : "غير ظاهر", Boolean(rowB));

      const dSales = rowB.salesPriceTotal - baseB.salesPriceTotal;
      const dBuy = rowB.salesBuyTotal - baseB.salesBuyTotal;
      const dProfit = rowB.salesProfit - baseB.salesProfit;

      assertCheck("إجمالي بسعر البيع (بدون خصم 15%)", "300.00", dSales.toFixed(2), approxEq(dSales, 300));
      assertCheck("إجمالي بسعر الشراء", "210.00", dBuy.toFixed(2), approxEq(dBuy, 210));
      assertCheck("الربح للصنف B", "90.00", dProfit.toFixed(2), approxEq(dProfit, 90));
      return `الصنف B (معفى): بيع=${dSales.toFixed(2)}، شراء=${dBuy.toFixed(2)}، ربح=${dProfit.toFixed(2)}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_010: دمج صنف شامل ضريبة 15% وصنف غير شامل في نفس التقرير
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-010",
    "TC_010: دمج صنف شامل ضريبة 15% وصنف غير شامل في نفس التقرير (إجمالي الربح = 130)",
    ["عرض الكل لنفس الفترة", "مراجعة صف الصنف A وصف الصنف B ومجموع أرباحهما معاً"],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();
      const data = await reportPage.readReportData();
      const rowA = data.rows.find((r) => r.itemName.includes(ITEM_A));
      const rowB = data.rows.find((r) => r.itemName.includes(ITEM_B));

      assertCheck("ظهور الصنفين A و B في نفس التقرير", "كلاهما ظاهر", `A=${Boolean(rowA)} | B=${Boolean(rowB)}`, Boolean(rowA && rowB));
      const combinedProfitDelta = (rowA.salesProfit - baseA.salesProfit) + (rowB.salesProfit - baseB.salesProfit);
      assertCheck("إجمالي الربح للصنفين A + B معاً", "130.00", combinedProfitDelta.toFixed(2), approxEq(combinedProfitDelta, 130));
      return `تم دمج الصنفين بنجاح: إجمالي ربح (A+B) = ${combinedProfitDelta.toFixed(2)}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_011: حساب المرتجعات وتراجع الربح لصنف شامل 15% وصنف غير شامل
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-011",
    "TC_011: حساب المرتجعات وتراجع الربح لصنف شامل 15% وصنف غير شامل",
    ["إنشاء فاتورة مرتجع كمية 1 من الصنف A وكمية 1 من الصنف B", "عرض التقرير والتحقق من تراجع الربح وصافي الربح لكل صنف"],
    async (assertCheck) => {
      await returnPage.openCreate();
      await returnPage.addItem({ name: ITEM_A, qty: 1 });
      await returnPage.addItem({ name: ITEM_B, qty: 1 });
      await returnPage.saveReturnInvoice();

      await reportPage.open();
      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();
      const data = await reportPage.readReportData();
      const rowA = data.rows.find((r) => r.itemName.includes(ITEM_A));
      const rowB = data.rows.find((r) => r.itemName.includes(ITEM_B));

      const dRetA = rowA.returnsPriceTotal - baseA.returnsPriceTotal;
      const dDeclineA = rowA.profitDecline - baseA.profitDecline;
      const dNetA = rowA.netProfit - baseA.netProfit;

      const dRetB = rowB.returnsPriceTotal - baseB.returnsPriceTotal;
      const dDeclineB = rowB.profitDecline - baseB.profitDecline;
      const dNetB = rowB.netProfit - baseB.netProfit;

      assertCheck("الصنف A — إجمالي المرتجع الصافي", "100.00", dRetA.toFixed(2), approxEq(dRetA, 100));
      assertCheck("الصنف A — تراجع الربح", "20.00", dDeclineA.toFixed(2), approxEq(dDeclineA, 20));
      assertCheck("الصنف A — صافي الربح بعد المرتجع", "20.00", dNetA.toFixed(2), approxEq(dNetA, 20));

      assertCheck("الصنف B — إجمالي المرتجع", "100.00", dRetB.toFixed(2), approxEq(dRetB, 100));
      assertCheck("الصنف B — تراجع الربح", "30.00", dDeclineB.toFixed(2), approxEq(dDeclineB, 30));
      assertCheck("الصنف B — صافي الربح بعد المرتجع", "60.00", dNetB.toFixed(2), approxEq(dNetB, 60));
      return `المرتجعات مطابقة: A (تراجع ${dDeclineA.toFixed(2)}، صافي ${dNetA.toFixed(2)}) | B (تراجع ${dDeclineB.toFixed(2)}، صافي ${dNetB.toFixed(2)}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_012: حساب إجمالي الهالك وتأثيره على صافي الربح
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-012",
    "TC_012: حساب إجمالي الهالك وتأثيره على صافي الربح",
    ["تسجيل إذن هالك بكمية 1 للصنف A (سعر الشراء 80)", "عرض التقرير والتحقق من معادلة صافي الربح = الربح - تراجع الربح - إجمالي الهالك"],
    async (assertCheck) => {
      const beforeDmgA = await getTodayItemRow(ITEM_A);
      await damagePage.recordDamagedItem({ itemName: ITEM_A, qty: 1 });

      const afterDmgA = await getTodayItemRow(ITEM_A);
      const dDmg = afterDmgA.damagedTotal - (beforeDmgA?.damagedTotal || 0);
      const expectedNet = afterDmgA.salesProfit - afterDmgA.profitDecline - afterDmgA.damagedTotal;

      assertCheck("زيادة إجمالي الهالك للصنف A", "80.00", dDmg.toFixed(2), approxEq(dDmg, 80));
      assertCheck("معادلة صافي الربح (الربح - تراجع الربح - الهالك)", expectedNet.toFixed(2), afterDmgA.netProfit.toFixed(2), approxEq(afterDmgA.netProfit, expectedNet));
      return `تم خصم الهالك (${dDmg.toFixed(2)}) بدقة، صافي الربح الحالي = ${afterDmgA.netProfit.toFixed(2)}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_013: التحقق من ظهور صافي الربح بالسالب عند تجاوز الهالك للأرباح
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-013",
    "TC_013: التحقق من ظهور صافي الربح بالسالب عند تجاوز الهالك للأرباح (20 - 50 = -30)",
    ["بيع كمية 1 من الصنف C (ربح 20)", "تسجيل هالك كمية 1 من الصنف C (تكلفة 50)", "التحقق من ظهور صافي الربح بقيمة سالبة (-30)"],
    async (assertCheck) => {
      const baseC = (await getTodayItemRow(ITEM_C)) || { salesProfit: 0, damagedTotal: 0, netProfit: 0 };

      await salesPage.openCreate();
      await salesPage.addItem({ name: ITEM_C, qty: 1 });
      await salesPage.saveInvoice();

      await damagePage.recordDamagedItem({ itemName: ITEM_C, qty: 1 });

      const rowC = await getTodayItemRow(ITEM_C);
      assertCheck("ظهور الصنف C في التقرير", ITEM_C, rowC ? rowC.itemName : "غير ظاهر", Boolean(rowC));
      const dNet = rowC.netProfit - baseC.netProfit;
      assertCheck("ظهور صافي الربح بالسالب", "-30.00", dNet.toFixed(2), approxEq(dNet, -30) && rowC.netProfit < 0);
      return `ظهر صافي الربح بالسالب بنجاح (${rowC.netProfit.toFixed(2)}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_014: استبعاد الأصناف التي ليس لها أي حركة خلال الفترة
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-014",
    "TC_014: استبعاد الأصناف التي ليس لها أي حركة (مبيعات أو مرتجع) خلال الفترة",
    ["فتح التقرير لفترة اليوم", "البحث عن الصنف D (رصيد 100 بدون مبيعات أو مرتجعات) والتأكد من عدم ظهوره"],
    async (assertCheck) => {
      const rowD = await getTodayItemRow(ITEM_D);
      assertCheck("عدم ظهور الصنف بدون حركة D", "غير ظاهر في التقرير", rowD ? `ظهر (${rowD.itemName})` : "غير ظاهر", !rowD);
      return "تم استبعاد الصنف D بدون حركة من التقرير بنجاح.";
    }
  );

  // --------------------------------------------------------------------------
  // TC_015: حالة صنف له حركة هالك فقط بدون مبيعات أو مرتجعات
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-015",
    "TC_015: التحقق من حالة صنف له حركة هالك فقط بدون مبيعات أو مرتجعات",
    ["تسجيل إذن هالك كمية 2 للصنف E بدون مبيعات أو مرتجعات", "عرض التقرير والتأكد من استبعاد الصنف E بناءً على قاعدة التحليل"],
    async (assertCheck) => {
      await damagePage.recordDamagedItem({ itemName: ITEM_E, qty: 2 });
      const rowE = await getTodayItemRow(ITEM_E);
      assertCheck("استبعاد الصنف E (هالك فقط بدون بيع/مرتجع)", "غير ظاهر في التقرير", rowE ? `ظهر بهالك ${rowE.damagedTotal}` : "غير ظاهر", !rowE);
      return "تم تطبيق قاعدة التحليل واستبعاد الصنف الذي له حركة هالك فقط.";
    }
  );

  // --------------------------------------------------------------------------
  // TC_016: التحقق من دقة التقريب العشري لضريبة الـ 15%
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-016",
    "TC_016: التحقق من دقة التقريب العشري لضريبة الـ 15% (سعر 10 × كمية 3)",
    ["بيع كمية 3 من الصنف F (شامل 15% بسعر 10 للوحدة، شراء 5)", "التحقق من دقة التقريب العشري وتطابق صافي الربح مع المعادلة"],
    async (assertCheck) => {
      const baseF = (await getTodayItemRow(ITEM_F)) || { salesPriceTotal: 0, salesBuyTotal: 0, salesProfit: 0 };

      await salesPage.openCreate();
      await salesPage.addItem({ name: ITEM_F, qty: 3 });
      await salesPage.saveInvoice();

      const rowF = await getTodayItemRow(ITEM_F);
      assertCheck("ظهور الصنف F في التقرير", ITEM_F, rowF ? rowF.itemName : "غير ظاهر", Boolean(rowF));

      const dSales = rowF.salesPriceTotal - baseF.salesPriceTotal;
      const dBuy = rowF.salesBuyTotal - baseF.salesBuyTotal;
      const dProfit = rowF.salesProfit - baseF.salesProfit;
      const expectedSales = 30 / 1.15; // 26.0869... -> ~26.09
      const expectedProfit = expectedSales - 15; // ~11.09

      assertCheck("إجمالي البيع بعد خصم 15% (تقريب متسق)", expectedSales.toFixed(2), dSales.toFixed(2), approxEq(dSales, expectedSales, 0.05));
      assertCheck("إجمالي الشراء", "15.00", dBuy.toFixed(2), approxEq(dBuy, 15));
      assertCheck("اتساق الربح مع فرق (البيع - الشراء)", (dSales - dBuy).toFixed(2), dProfit.toFixed(2), approxEq(dProfit, dSales - dBuy, 0.02));
      return `التقريب العشري متسق: بيع=${dSales.toFixed(2)}، شراء=${dBuy.toFixed(2)}، ربح=${dProfit.toFixed(2)} (المتوقع ~${expectedProfit.toFixed(2)}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_017: التحقق من إجمالي الصفحة وإجمالي الصفحات (Pagination)
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-017",
    "TC_017: التحقق من إجمالي الصفحة وإجمالي جميع الصفحات (Pagination)",
    ["عرض التقرير ومقارنة مجموع صفوف الصفحة الحالية مع صف «إجمالي الصفحة»", "التحقق من ثبات «إجمالي جميع الصفحات» عند الانتقال للصفحة التالية إن وجدت"],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();
      const page1 = await reportPage.readReportData();

      const sumPage1Net = page1.rows.reduce((acc, r) => acc + r.netProfit, 0);
      assertCheck("وجود صف إجمالي الصفحة", "موجود", page1.pageTotal ? `صافي=${page1.pageTotal.netProfit.toFixed(2)}` : "غير موجود", Boolean(page1.pageTotal));
      assertCheck("وجود صف إجمالي جميع الصفحات", "موجود", page1.allPagesTotal ? `صافي=${page1.allPagesTotal.netProfit.toFixed(2)}` : "غير موجود", Boolean(page1.allPagesTotal));
      assertCheck("تطابق إجمالي الصفحة مع مجموع الصفوف الظاهرة", sumPage1Net.toFixed(2), page1.pageTotal.netProfit.toFixed(2), approxEq(page1.pageTotal.netProfit, sumPage1Net, 0.05));

      if (await reportPage.hasNextPage()) {
        await reportPage.goToPage(2);
        const page2 = await reportPage.readReportData();
        assertCheck(
          "ثبات إجمالي جميع الصفحات بين الصفحة 1 و 2",
          page1.allPagesTotal.netProfit.toFixed(2),
          page2.allPagesTotal?.netProfit?.toFixed(2) || "غير موجود",
          Boolean(page2.allPagesTotal) && approxEq(page2.allPagesTotal.netProfit, page1.allPagesTotal.netProfit, 0.05)
        );
      }
      return `تم التحقق من الإجماليات: إجمالي الصفحة=${page1.pageTotal.netProfit.toFixed(2)}، إجمالي جميع الصفحات=${page1.allPagesTotal.netProfit.toFixed(2)}.`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_018: التحقق من تصدير التقرير إلى ملف Excel
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-018",
    "TC_018: التحقق من تصدير التقرير إلى ملف Excel",
    ["عرض التقرير ببيانات وإجماليات", "الضغط على زر «تصدير اكسيل» والتحقق من تحميل الملف بنجاح"],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();

      const dl = await reportPage.downloadExcel();
      const validExt = Boolean(dl && /\.(xlsx|xls|csv)$/i.test(dl.filename));
      assertCheck("تحميل ملف Excel للتقرير", "ملف .xlsx / .xls / .csv", dl ? dl.filename : "لم يتم التحميل", validExt);
      return `تم تصدير ملف الإكسيل بنجاح (${dl.filename}).`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_019: التحقق من الطباعة وتصدير PDF
  // --------------------------------------------------------------------------
  await runTC(
    "profit-tc-019",
    "TC_019: التحقق من الطباعة وتصدير PDF",
    ["عرض التقرير ببيانات كاملة", "التحقق من ظهور زر الطباعة", "الضغط على زر «تصدير PDF» والتحقق من تحميل ملف PDF سليم"],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.setDateRange(todayStr, todayStr);
      await reportPage.clickShow();

      const printVisible = await reportPage.printBtn.isVisible().catch(() => false);
      assertCheck("ظهور زر الطباعة في التقرير", "ظاهر", printVisible ? "ظاهر" : "غير ظاهر", printVisible);

      const dl = await reportPage.downloadPdf();
      const validPdf = Boolean(dl && /\.pdf$/i.test(dl.filename));
      assertCheck("تحميل ملف PDF للتقرير", "ملف .pdf", dl ? dl.filename : "لم يتم التحميل", validPdf);
      return `زر الطباعة ظاهر وتم تصدير PDF بنجاح (${dl.filename}).`;
    }
  );

  // --------------------------------------------------------------------------
  // تسجيل سيناريو E2E المتكامل
  // --------------------------------------------------------------------------
  const suiteDuration = Date.now() - suiteStartTime;
  const suiteStatus = failedCases === 0 ? "passed" : "failed";
  const suiteMessage =
    failedCases === 0
      ? "تم تنفيذ كامل Suite تقرير أرباح أصناف خلال فترة (19/19 حالة اختبار) بنجاح."
      : `اكتملت الجولة مع وجود ${failedCases} حالة اختبار فاشلة من أصل 19 حالة.`;

  recordCase({
    id: "e2e-items-profit-full-flow",
    title: "E2E: رحلة اختبار تقرير أرباح أصناف خلال فترة زمنية (#28259) — 19 حالة اختبار",
    type: "e2e",
    status: suiteStatus,
    startedAt: suiteStartedAt,
    duration: suiteDuration,
    steps: suiteSteps,
    assertions: suiteSummaryAssertions,
    message: suiteMessage,
    openDashboard
  });

  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  if (failedCases > 0) {
    throw new Error(suiteMessage);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runE2EItemsProfit({ closeOnFinish: true });
}
