import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import { CouponsPage, SalesInvoicePage, SalesReturnPage } from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

function recordCase({ id, title, suite = "coupons-returns", type = "testcase", status, startedAt, duration, steps, assertions = [], message, openDashboard = false }) {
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

export async function runE2ECouponsReturns({ closeOnFinish = true, openDashboard = true, suite = "coupons-returns" } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 250 });

  const couponsPage = new CouponsPage(page);
  const salesPage = new SalesInvoicePage(page);
  const returnPage = new SalesReturnPage(page);

  const suiteStartedAt = new Date().toISOString();
  const suiteStartTime = Date.now();
  const suiteSteps = [];
  const suiteReturnAssertions = [];
  let failedCases = 0;

  async function runTC(id, title, stepsList, fn) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    let status = "passed";
    let message = "تم تنفيذ الاختبار بنجاح";
    const assertions = [];
    const assertCheck = (label, expected, actual, passed, throwOnFail = true) => {
      assertions.push({
        label: String(label),
        expected: String(expected),
        actual: String(actual),
        passed: Boolean(passed)
      });
      if (!passed && throwOnFail) {
        throw new Error(`فشل التحقق (${label}): المتوقع [${expected}]، الفعلي [${actual}]`);
      }
      return Boolean(passed);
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
    recordCase({ id, title, suite, type: "testcase", status, startedAt, duration, steps: stepsList, assertions, message, openDashboard: false });
  }

  async function assertSavedReturn({ assertCheck, tcLabel, couponCode, expectedNet }) {
    const saved = await returnPage.getLatestSavedReturnInvoice();
    const hasRow = Boolean(saved && saved.returnNo && !saved.returnNo.includes("لا يوجد"));
    const netOk = hasRow && Math.abs(saved.savedNet - expectedNet) <= 0.05;

    assertCheck(
      `حفظ فاتورة المرتجع في /invoices/sale-returns (${couponCode})`,
      `مرتجع محفوظ بصافي ${expectedNet.toFixed(2)}`,
      hasRow ? `مرتجع رقم ${saved.returnNo} | العميل: ${saved.clientName} | الصافي: ${saved.savedNet.toFixed(2)}` : "لم يظهر المرتجع",
      hasRow && netOk
    );

    suiteReturnAssertions.push({
      label: `${tcLabel} — مرتجع رقم ${saved?.returnNo || "-"} (كوبون ${couponCode})`,
      expected: `صافي مسترد ${expectedNet.toFixed(2)}`,
      actual: hasRow ? `صافي محفوظ: ${saved.savedNet.toFixed(2)} | العميل: ${saved.clientName}` : "غير محفوظ",
      passed: hasRow && netOk
    });
    return saved;
  }

  console.log("\n=== [Coupons Returns Suite - POM] تشغيل اختبارات مرتجعات الكوبونات وخصومات نقطة البيع (TC_016 - TC_027) ===");

  // تنظيف أي كوبونات قديمة مرتبطة بأصناف المرتجع لضمان عدم تعارض كوبون الصنف
  await couponsPage.cleanupTestCoupons(/صنف مرتجع/);

  // ==========================================================================
  // TC_016: مرتجع كلي لفاتورة مطبق عليها كوبون خصم فاتورة 10% (1000 -> صافي 900)
  // ==========================================================================
  await runTC(
    "coupon-return-tc-016",
    "TC_016 (مرتجعات): مرتجع كلي لفاتورة مطبق عليها كوبون خصم فاتورة 10% (صافي مسترد 900)",
    [
      "إنشاء كوبون فاتورة نسبة 10%",
      "إنشاء وحفظ فاتورة مبيعات بصنف (صنف كوبون 1000) وتطبيق الكوبون (صافي 900)",
      "فتح شاشة مرتجع الفاتورة وعمل مرتجع كلي لكامل الكمية",
      "التحقق من استرداد الصافي المدفوع فقط (900.00) وحفظ المرتجع والتحقق منه في /invoices/sale-returns"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_016: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف كوبون 1000", qty: 1 });
      const app = await salesPage.applyCoupon(cpn.code);
      assertCheck("صافي فاتورة البيع بعد كوبون 10%", "900.00", app.invoiceNet.toFixed(2), app.valid && Math.abs(app.invoiceNet - 900) <= 0.05);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ all: true });
      const retSummary = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المبلغ المسترد في المرتجع الكلي", "900.00", retSummary.invoiceNet.toFixed(2), Math.abs(retSummary.invoiceNet - 900) <= 0.05);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_016", couponCode: cpn.code, expectedNet: 900 });
      return `تم عمل مرتجع كلي لفاتورة بكوبون 10% (${cpn.code}) واسترداد الصافي الفعلي 900.00 فقط`;
    }
  );

  // ==========================================================================
  // TC_017: مرتجع جزئي لصنف واحد (600) من فاتورة متعددة الأصناف (600 + 400 = 1000) بكوبون 10% -> مسترد 540
  // ==========================================================================
  await runTC(
    "coupon-return-tc-017",
    "TC_017 (مرتجعات): مرتجع جزئي لصنف واحد (600) من فاتورة (1000) بكوبون 10% (مسترد 540)",
    [
      "إنشاء كوبون فاتورة نسبة 10%",
      "إنشاء فاتورة مبيعات بصنف مرتجع 600 + صنف مرتجع 400 وتطبيق الكوبون (صافي 900)",
      "فتح مرتجع الفاتورة وتحديد صنف مرتجع 600 فقط (كمية 1)",
      "التحقق من احتساب المرتجع بالصافي (540.00 = 600 - 60) وحفظه والتحقق في /invoices/sale-returns"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_017: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف مرتجع 600", qty: 1 });
      await salesPage.addItem({ name: "صنف مرتجع 400", qty: 1 });
      const app = await salesPage.applyCoupon(cpn.code);
      assertCheck("صافي فاتورة البيع (600+400 - 10%)", "900.00", app.invoiceNet.toFixed(2), app.valid && Math.abs(app.invoiceNet - 900) <= 0.05);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ items: [{ name: "صنف مرتجع 600", qty: 1 }] });
      const retSummary = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المرتجع الجزئي لصنف 600 بعد نصيبه من الكوبون (10%)", "540.00", retSummary.invoiceNet.toFixed(2), Math.abs(retSummary.invoiceNet - 540) <= 0.05);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_017", couponCode: cpn.code, expectedNet: 540 });
      return `تم عمل مرتجع جزئي لصنف 600 من فاتورة بكوبون 10% واسترداد 540.00 بالضبط`;
    }
  );

  // ==========================================================================
  // TC_018: مرتجع صنف واحد مشمول بكوبون صنف (Item Coupon: مبلغ 50 على صنف 200 -> 150) مع صنف Y (300)
  // ==========================================================================
  await runTC(
    "coupon-return-tc-018",
    "TC_018 (مرتجعات): مرتجع صنف مشمول بكوبون صنف (200 - 50 = 150) من فاتورة تحتوي على صنف آخر (300)",
    [
      "إنشاء كوبون صنف مبلغ 50 على «صنف مرتجع أ 200»",
      "إنشاء فاتورة مبيعات بـ «صنف مرتجع أ 200» + «صنف مرتجع 300» وتطبيق كوبون الصنف (صافي 450)",
      "فتح مرتجع الفاتورة وعمل مرتجع لـ «صنف مرتجع أ 200» فقط",
      "التحقق من استرداد صافي الصنف (150.00) دون التأثير على الصنف الآخر وحفظ المرتجع"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "item",
        itemName: "صنف مرتجع أ 200",
        isPercentage: false,
        value: "50",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: null
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون الصنف TC_018: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف مرتجع أ 200", qty: 1 });
      await salesPage.addItem({ name: "صنف مرتجع 300", qty: 1 });
      const app = await salesPage.applyCoupon(cpn.code);
      assertCheck("صافي فاتورة البيع بكوبون الصنف (500 - 50)", "450.00", app.invoiceNet.toFixed(2), app.valid && Math.abs(app.invoiceNet - 450) <= 0.05);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ items: [{ name: "صنف مرتجع أ 200", qty: 1 }] });
      const retSummary = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المرتجع لصنف الكوبون (200 - 50)", "150.00", retSummary.invoiceNet.toFixed(2), Math.abs(retSummary.invoiceNet - 150) <= 0.05);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_018", couponCode: cpn.code, expectedNet: 150 });
      return `تم مرتجع الصنف المشمول بكوبون الصنف (${cpn.code}) واسترداد 150.00 بدقة`;
    }
  );

  // ==========================================================================
  // TC_019: مرتجع جزئي لأكثر من صنف بكميات مختلفة من فاتورة بكوبون مبلغ ثابت 100
  // الفاتورة: 2×A(200)=400 + 3×B(200)=600 = 1000، كوبون 100 (صافي 900)
  // المرتجع: 1×A + 2×B (أصل 600) -> نصيب الخصم 60 -> مسترد 540
  // ==========================================================================
  await runTC(
    "coupon-return-tc-019",
    "TC_019 (مرتجعات): مرتجع جزئي لأكثر من صنف (1×أ + 2×ب = 600) من فاتورة (1000) بكوبون مبلغ 100 (مسترد 540)",
    [
      "إنشاء كوبون فاتورة مبلغ ثابت 100",
      "إنشاء فاتورة بـ 2×«صنف مرتجع أ 200» (400) + 3×«صنف مرتجع ب 200» (600) وتطبيق كوبون 100 (صافي 900)",
      "فتح مرتجع الفاتورة وإرجاع 1×أ + 2×ب (إجمالي أصل 600)",
      "التحقق من توزيع خصم الكوبون نسبياً (60) واسترداد 540.00 وحفظ المرتجع"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: false,
        value: "100",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_019: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف مرتجع أ 200", qty: 2 });
      await salesPage.addItem({ name: "صنف مرتجع ب 200", qty: 3 });
      const app = await salesPage.applyCoupon(cpn.code);
      assertCheck("صافي فاتورة البيع (1000 - 100)", "900.00", app.invoiceNet.toFixed(2), app.valid && Math.abs(app.invoiceNet - 900) <= 0.05);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({
        items: [
          { name: "صنف مرتجع أ 200", qty: 1 },
          { name: "صنف مرتجع ب 200", qty: 2 }
        ]
      });
      const retSummary = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المرتجع الجزئي المتعدد (600 - 60)", "540.00", retSummary.invoiceNet.toFixed(2), Math.abs(retSummary.invoiceNet - 540) <= 0.05);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_019", couponCode: cpn.code, expectedNet: 540 });
      return `تم توزيع خصم كوبون المبلغ الثابت (100) نسبياً على الأصناف المرتجعة واسترداد 540.00`;
    }
  );

  // ==========================================================================
  // TC_020: مرتجع جزئي متتالي على دفعتين (400 -> 340، ثم 600 -> 510، المجموع = 850) لفاتورة 1000 بكوبون 150
  // ==========================================================================
  await runTC(
    "coupon-return-tc-020",
    "TC_020 (مرتجعات): مرتجع جزئي على دفعتين (340 + 510 = 850) لفاتورة 1000 بكوبون مبلغ 150",
    [
      "إنشاء كوبون فاتورة مبلغ ثابت 150",
      "إنشاء فاتورة بـ «صنف مرتجع 400» + «صنف مرتجع 600» (1000) وتطبيق كوبون 150 (صافي 850)",
      "الدفعة الأولى: مرتجع «صنف مرتجع 400» والتحقق من استرداد 340.00 وحفظه",
      "الدفعة الثانية: إعادة فتح مرتجع نفس الفاتورة وإرجاع «صنف مرتجع 600» والتحقق من استرداد 510.00 وتطابق المجموع 850.00"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: false,
        value: "150",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_020: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف مرتجع 400", qty: 1 });
      await salesPage.addItem({ name: "صنف مرتجع 600", qty: 1 });
      const app = await salesPage.applyCoupon(cpn.code);
      assertCheck("صافي فاتورة البيع (1000 - 150)", "850.00", app.invoiceNet.toFixed(2), app.valid && Math.abs(app.invoiceNet - 850) <= 0.05);
      await salesPage.saveInvoice();

      // الدفعة الأولى: 400 -> 340
      const invInfo = await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ items: [{ name: "صنف مرتجع 400", qty: 1 }] });
      const ret1 = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("الدفعة الأولى (أصل 400 -> مسترد 340)", "340.00", ret1.invoiceNet.toFixed(2), Math.abs(ret1.invoiceNet - 340) <= 0.05);
      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_020 (#1)", couponCode: cpn.code, expectedNet: 340 });

      // الدفعة الثانية: 600 -> 510 على نفس الفاتورة
      await returnPage.openReturnByUrl(invInfo.returnUrl);
      await returnPage.setReturnQuantities({ items: [{ name: "صنف مرتجع 600", qty: 1 }] });
      const ret2 = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("الدفعة الثانية (أصل 600 -> مسترد 510)", "510.00", ret2.invoiceNet.toFixed(2), Math.abs(ret2.invoiceNet - 510) <= 0.05);
      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_020 (#2)", couponCode: cpn.code, expectedNet: 510 });

      const sumRefunded = +(ret1.invoiceNet + ret2.invoiceNet).toFixed(2);
      assertCheck("مجموع المرتجعين (340 + 510 = 850)", "850.00", sumRefunded.toFixed(2), Math.abs(sumRefunded - 850) <= 0.05);
      return `تطابق مجموع المرتجعين على دفعتين (${ret1.invoiceNet.toFixed(2)} + ${ret2.invoiceNet.toFixed(2)} = ${sumRefunded.toFixed(2)}) مع صافي الفاتورة 850.00`;
    }
  );

  // ==========================================================================
  // TC_021: أثر المرتجع الكلي على عداد الاستخدام وحالة الكوبون وقيد "مرة واحدة للمستخدم" (GAP_09)
  // ==========================================================================
  await runTC(
    "coupon-return-tc-021",
    "TC_021 (مرتجعات): التحقق من أثر المرتجع الكلي على عداد الاستخدام وحالة الكوبون وقيد (مرة واحدة للعميل أحمد)",
    [
      "إنشاء كوبون بحد أقصى 1 مستخدم + خيار (استخدام مرة واحدة للمستخدم = نعم)",
      "استخدام الكوبون في فاتورة للعميل (أحمد) وحفظها (يصل العداد إلى 1/1)",
      "عمل مرتجع كلي للفاتورة ومراجعة العداد وحالة الكوبون في /sales-coupons",
      "تجربة استخدام نفس الكوبون مجدداً للعميل (أحمد) وتوثيق سلوك النظام الفعلي (GAP_09)"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "1",
        onePerClient: true
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_021: ${cpn.errorText}`);

      await salesPage.openCreate();
      await salesPage.selectClient("أحمد");
      await salesPage.addItem({ name: "صنف كوبون 150", qty: 1 });
      const app1 = await salesPage.applyCoupon(cpn.code);
      assertCheck("استخدام الكوبون لأول مرة للعميل أحمد", "خصم 15.00 | صافي 135.00", `خصم ${app1.couponDiscount.toFixed(2)} | صافي ${app1.invoiceNet.toFixed(2)}`, app1.valid && Math.abs(app1.invoiceNet - 135) <= 0.05);
      await salesPage.saveInvoice();

      // عمل مرتجع كلي للفاتورة
      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ all: true });
      const retSummary = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المرتجع الكلي لفاتورة العميل أحمد", "135.00", retSummary.invoiceNet.toFixed(2), Math.abs(retSummary.invoiceNet - 135) <= 0.05);
      await returnPage.saveReturnFromInvoice();
      await assertSavedReturn({ assertCheck, tcLabel: "TC_021", couponCode: cpn.code, expectedNet: 135 });

      // فحص عداد الاستخدام وحالة الكوبون بعد المرتجع الكلي
      const row = await couponsPage.filterByCode(cpn.code);
      const rowText = (await row.innerText()).replace(/\s+/g, " ");
      const countRestored = /0\s*\/\s*1/.test(rowText);
      const countKept = /1\s*\/\s*1/.test(rowText);

      // تجربة إعادة استخدام الكوبون للعميل أحمد
      await salesPage.openCreate();
      await salesPage.selectClient("أحمد");
      await salesPage.addItem({ name: "صنف كوبون 150", qty: 1 });
      const app2 = await salesPage.applyCoupon(cpn.code);

      // التحقق من اتساق السلوك (إما إعادة الرصيد والسماح بالاستخدام، أو الإبقاء على الاستهلاك ومنع التكرار)
      const consistentBehavior = (countRestored && app2.valid) || (countKept && !app2.valid);
      assertCheck(
        "اتساق عداد الكوبون وقيد (مرة واحدة) بعد المرتجع الكلي (GAP_09)",
        "إما (0/1 + يُسمح بإعادة الاستخدام) أو (1/1 + يُمنع التكرار)",
        `الجدول: [${rowText.slice(0, 80)}] | إعادة التطبيق لأحمد: ${app2.valid ? "مسموح" : `مرفوض (${app2.message || app2.serverMessage})`}`,
        consistentBehavior
      );

      return countRestored
        ? `النظام أعاد رصيد الكوبون (${cpn.code}) إلى 0/1 وأتاح استخدامه مجدداً للعميل أحمد بعد المرتجع الكلي`
        : `النظام أبقى استهلاك الكوبون (${cpn.code}) عند 1/1 ومنع إعادة استخدامه للعميل أحمد بعد المرتجع الكلي`;
    }
  );

  // ==========================================================================
  // خصومات نقطة البيع (نسبة / مبلغ) + الكوبون (فاتورة / صنف) والمرتجعات (TC_022 - TC_027)
  // ==========================================================================
  async function verifyDualBatchDiscountReturn({
    assertCheck,
    tcLabel,
    couponCode,
    items,
    invoiceDiscountValue,
    invoiceDiscountIsPct,
    expectedCouponDiscount,
    expectedPosNet,
    batch1Items,
    batch1Label,
    expectedBatch1Net,
    batch2Items,
    batch2Label,
    expectedBatch2Net
  }) {
    const softErrors = [];

    await salesPage.openCreate();
    for (const it of items) {
      await salesPage.addItem({ name: it.name, qty: it.qty || 1 });
    }
    await salesPage.applyInvoiceDiscount(invoiceDiscountValue, invoiceDiscountIsPct);
    const app = await salesPage.applyCoupon(couponCode);

    const posOk =
      app.valid &&
      Math.abs(app.couponDiscount - expectedCouponDiscount) <= 0.05 &&
      Math.abs(app.invoiceNet - expectedPosNet) <= 0.05;
    assertCheck(
      "حسابات الفاتورة في نقطة البيع POS (خصم الفاتورة + الكوبون)",
      `خصم الكوبون ${expectedCouponDiscount.toFixed(2)} | صافي ${expectedPosNet.toFixed(2)}`,
      `خصم الكوبون ${app.couponDiscount.toFixed(2)} | صافي ${app.invoiceNet.toFixed(2)}`,
      posOk
    );

    await salesPage.saveInvoice();
    const invInfo = await returnPage.openReturnForLatestSalesInvoice();
    const savedNetOk = Math.abs(invInfo.savedNet - expectedPosNet) <= 0.05;
    assertCheck(
      `مطابقة صافي فاتورة البيع المحفوظة في /invoices/sales (#${invInfo.invoiceNo})`,
      expectedPosNet.toFixed(2),
      invInfo.savedNet.toFixed(2),
      savedNetOk,
      false
    );
    if (!savedNetOk) {
      softErrors.push(`صافي الفاتورة المحفوظة في /invoices/sales هو ${invInfo.savedNet.toFixed(2)} بدلاً من ${expectedPosNet.toFixed(2)}`);
    }

    // الدفعة الأولى من المرتجع
    await returnPage.setReturnQuantities({ items: batch1Items });
    const ret1 = await returnPage.readReturnFromInvoiceSummary();
    const b1Ok = Math.abs(ret1.invoiceNet - expectedBatch1Net) <= 0.05;
    assertCheck(
      `المرتجع الدفعة الأولى (${batch1Label})`,
      expectedBatch1Net.toFixed(2),
      `${ret1.invoiceNet.toFixed(2)} (خصم ${ret1.discount.toFixed(2)}%)`,
      b1Ok,
      false
    );
    if (!b1Ok) {
      softErrors.push(`صافي مرتجع الدفعة الأولى (${batch1Label}) = ${ret1.invoiceNet.toFixed(2)} بدلاً من ${expectedBatch1Net.toFixed(2)}`);
    }
    await returnPage.saveReturnFromInvoice();
    await assertSavedReturn({ assertCheck, tcLabel: `${tcLabel} (#1)`, couponCode, expectedNet: expectedBatch1Net });

    // الدفعة الثانية (إرجاع باقي الأصناف في نفس الفاتورة)
    await returnPage.openReturnByUrl(invInfo.returnUrl);
    await returnPage.setReturnQuantities({ items: batch2Items });
    const ret2 = await returnPage.readReturnFromInvoiceSummary();
    const b2Ok = Math.abs(ret2.invoiceNet - expectedBatch2Net) <= 0.05;
    assertCheck(
      `المرتجع الدفعة الثانية (${batch2Label})`,
      expectedBatch2Net.toFixed(2),
      `${ret2.invoiceNet.toFixed(2)} (خصم ${ret2.discount.toFixed(2)}%)`,
      b2Ok,
      false
    );
    if (!b2Ok) {
      softErrors.push(`صافي مرتجع الدفعة الثانية (${batch2Label}) = ${ret2.invoiceNet.toFixed(2)} بدلاً من ${expectedBatch2Net.toFixed(2)}`);
    }
    await returnPage.saveReturnFromInvoice();
    await assertSavedReturn({ assertCheck, tcLabel: `${tcLabel} (#2)`, couponCode, expectedNet: expectedBatch2Net });

    const sumRefunded = +(ret1.invoiceNet + ret2.invoiceNet).toFixed(2);
    const sumOk = Math.abs(sumRefunded - expectedPosNet) <= 0.05;
    assertCheck(
      `مجموع المرتجعين = صافي الفاتورة المدفوع (${expectedBatch1Net} + ${expectedBatch2Net} = ${expectedPosNet})`,
      expectedPosNet.toFixed(2),
      sumRefunded.toFixed(2),
      sumOk,
      false
    );
    if (!sumOk) {
      softErrors.push(`مجموع المرتجعين (${sumRefunded.toFixed(2)}) لا يطابق الصافي (${expectedPosNet.toFixed(2)})`);
    }

    if (softErrors.length > 0) {
      throw new Error(softErrors.join(" | "));
    }
    return `تطابقت الحسابات والمرتجعات على دفعتين (${ret1.invoiceNet.toFixed(2)} + ${ret2.invoiceNet.toFixed(2)} = ${sumRefunded.toFixed(2)}) بنجاح (كوبون ${couponCode})`;
  }

  // TC_022: خصم فاتورة نسبة (10%) + كوبون فاتورة نسبة (10%) + مرتجع جزئي وكلي
  await runTC(
    "coupon-return-tc-022",
    "TC_022 (خصم POS + كوبون + مرتجع): خصم فاتورة نسبة 10% + كوبون فاتورة نسبة 10% (صافي 810 -> مرتجع 486 + 324)",
    [
      "إنشاء كوبون فاتورة نسبة 10%",
      "إنشاء فاتورة بـ «صنف مرتجع 600» + «صنف مرتجع 400» (1000) وتطبيق خصم فاتورة 10% ثم كوبون 10% (صافي 810)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 810.00",
      "عمل مرتجع على دفعتين: صنف 600 (486.00) ثم صنف 400 (324.00) والتحقق من تطابق المجموع (810.00)"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_022: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_022",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع 600", qty: 1 },
          { name: "صنف مرتجع 400", qty: 1 }
        ],
        invoiceDiscountValue: 10,
        invoiceDiscountIsPct: true,
        expectedCouponDiscount: 90,
        expectedPosNet: 810,
        batch1Items: [{ name: "صنف مرتجع 600", qty: 1 }],
        batch1Label: "صنف 600 - خصم مركب 19%",
        expectedBatch1Net: 486,
        batch2Items: [{ name: "صنف مرتجع 400", qty: 1 }],
        batch2Label: "صنف 400 - خصم مركب 19%",
        expectedBatch2Net: 324
      });
    }
  );

  // TC_023: خصم فاتورة مبلغ (100) + كوبون فاتورة مبلغ (50) + مرتجع جزئي وكلي
  await runTC(
    "coupon-return-tc-023",
    "TC_023 (خصم POS + كوبون + مرتجع): خصم فاتورة مبلغ 100 + كوبون فاتورة مبلغ 50 (صافي 850 -> مرتجع 510 + 340)",
    [
      "إنشاء كوبون فاتورة مبلغ ثابت 50",
      "إنشاء فاتورة بـ «صنف مرتجع 600» + «صنف مرتجع 400» (1000) وتطبيق خصم فاتورة مبلغ 100 ثم كوبون مبلغ 50 (صافي 850)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 850.00",
      "عمل مرتجع على دفعتين: صنف 600 (510.00) ثم صنف 400 (340.00) والتحقق من تطابق المجموع (850.00)"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: false,
        value: "50",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_023: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_023",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع 600", qty: 1 },
          { name: "صنف مرتجع 400", qty: 1 }
        ],
        invoiceDiscountValue: 100,
        invoiceDiscountIsPct: false,
        expectedCouponDiscount: 50,
        expectedPosNet: 850,
        batch1Items: [{ name: "صنف مرتجع 600", qty: 1 }],
        batch1Label: "صنف 600 - خصم إجمالي 15%",
        expectedBatch1Net: 510,
        batch2Items: [{ name: "صنف مرتجع 400", qty: 1 }],
        batch2Label: "صنف 400 - خصم إجمالي 15%",
        expectedBatch2Net: 340
      });
    }
  );

  // TC_024: خصم فاتورة مبلغ (100) + كوبون فاتورة نسبة (10%) + مرتجع جزئي وكلي
  await runTC(
    "coupon-return-tc-024",
    "TC_024 (خصم POS + كوبون + مرتجع): خصم فاتورة مبلغ 100 + كوبون فاتورة نسبة 10% (صافي 810 -> مرتجع 486 + 324)",
    [
      "إنشاء كوبون فاتورة نسبة 10%",
      "إنشاء فاتورة بـ «صنف مرتجع 600» + «صنف مرتجع 400» (1000) وتطبيق خصم فاتورة مبلغ 100 ثم كوبون نسبة 10% (صافي 810)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 810.00",
      "عمل مرتجع على دفعتين: صنف 600 (486.00) ثم صنف 400 (324.00) والتحقق من تطابق المجموع (810.00)"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_024: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_024",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع 600", qty: 1 },
          { name: "صنف مرتجع 400", qty: 1 }
        ],
        invoiceDiscountValue: 100,
        invoiceDiscountIsPct: false,
        expectedCouponDiscount: 90,
        expectedPosNet: 810,
        batch1Items: [{ name: "صنف مرتجع 600", qty: 1 }],
        batch1Label: "صنف 600 - خصم مركب 19%",
        expectedBatch1Net: 486,
        batch2Items: [{ name: "صنف مرتجع 400", qty: 1 }],
        batch2Label: "صنف 400 - خصم مركب 19%",
        expectedBatch2Net: 324
      });
    }
  );

  // TC_025: خصم فاتورة نسبة (10%) + كوبون فاتورة مبلغ (50) + مرتجع جزئي وكلي
  await runTC(
    "coupon-return-tc-025",
    "TC_025 (خصم POS + كوبون + مرتجع): خصم فاتورة نسبة 10% + كوبون فاتورة مبلغ 50 (صافي 850 -> مرتجع 510 + 340)",
    [
      "إنشاء كوبون فاتورة مبلغ ثابت 50",
      "إنشاء فاتورة بـ «صنف مرتجع 600» + «صنف مرتجع 400» (1000) وتطبيق خصم فاتورة نسبة 10% ثم كوبون مبلغ 50 (صافي 850)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 850.00",
      "عمل مرتجع على دفعتين: صنف 600 (510.00) ثم صنف 400 (340.00) والتحقق من تطابق المجموع (850.00)"
    ],
    async (assertCheck) => {
      const cpn = await couponsPage.createCoupon({
        appliesTo: "invoice",
        isPercentage: false,
        value: "50",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "20"
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون TC_025: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_025",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع 600", qty: 1 },
          { name: "صنف مرتجع 400", qty: 1 }
        ],
        invoiceDiscountValue: 10,
        invoiceDiscountIsPct: true,
        expectedCouponDiscount: 50,
        expectedPosNet: 850,
        batch1Items: [{ name: "صنف مرتجع 600", qty: 1 }],
        batch1Label: "صنف 600 - خصم إجمالي 15%",
        expectedBatch1Net: 510,
        batch2Items: [{ name: "صنف مرتجع 400", qty: 1 }],
        batch2Label: "صنف 400 - خصم إجمالي 15%",
        expectedBatch2Net: 340
      });
    }
  );

  // TC_026: خصم فاتورة نسبة (10%) + كوبون صنف (مبلغ 50 على صنف مرتجع أ 200) + مرتجع غير المشمول ثم المشمول
  await runTC(
    "coupon-return-tc-026",
    "TC_026 (خصم POS + كوبون صنف + مرتجع): خصم فاتورة نسبة 10% + كوبون صنف 50 (غير مشمول 300 -> 270 | مشمول 200 -> 130)",
    [
      "تنظيف وإنشاء كوبون صنف مبلغ 50 على «صنف مرتجع أ 200»",
      "إنشاء فاتورة بـ «صنف مرتجع أ 200» + «صنف مرتجع 300» (500) وتطبيق خصم فاتورة 10% ثم كوبون الصنف 50 (صافي 400)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 400.00",
      "الدفعة 1: مرتجع «صنف مرتجع 300» (يشمله خصم الفاتورة 10% فقط بدون كوبون -> 270.00)",
      "الدفعة 2: مرتجع «صنف مرتجع أ 200» (يشمله خصم الفاتورة 10% + كوبون الصنف 50 -> 130.00) وتطابق المجموع 400.00"
    ],
    async (assertCheck) => {
      await couponsPage.cleanupTestCoupons(/صنف مرتجع أ 200/);
      const cpn = await couponsPage.createCoupon({
        appliesTo: "item",
        itemName: "صنف مرتجع أ 200",
        isPercentage: false,
        value: "50",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: null
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون الصنف TC_026: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_026",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع أ 200", qty: 1 },
          { name: "صنف مرتجع 300", qty: 1 }
        ],
        invoiceDiscountValue: 10,
        invoiceDiscountIsPct: true,
        expectedCouponDiscount: 50,
        expectedPosNet: 400,
        batch1Items: [{ name: "صنف مرتجع 300", qty: 1 }],
        batch1Label: "صنف 300 غير مشمول بالكوبون (خصم الفاتورة 10% فقط)",
        expectedBatch1Net: 270,
        batch2Items: [{ name: "صنف مرتجع أ 200", qty: 1 }],
        batch2Label: "صنف أ 200 المشمول بالكوبون (10% فاتورة + 50 كوبون)",
        expectedBatch2Net: 130
      });
    }
  );

  // TC_027: خصم فاتورة مبلغ (50) + كوبون صنف (مبلغ 50 على صنف مرتجع أ 200) + مرتجع غير المشمول ثم المشمول
  await runTC(
    "coupon-return-tc-027",
    "TC_027 (خصم POS + كوبون صنف + مرتجع): خصم فاتورة مبلغ 50 + كوبون صنف 50 (غير مشمول 300 -> 270 | مشمول 200 -> 130)",
    [
      "تنظيف وإنشاء كوبون صنف مبلغ 50 على «صنف مرتجع أ 200»",
      "إنشاء فاتورة بـ «صنف مرتجع أ 200» + «صنف مرتجع 300» (500) وتطبيق خصم فاتورة مبلغ 50 ثم كوبون الصنف 50 (صافي 400)",
      "التحقق من حفظ الفاتورة في /invoices/sales بصافي 400.00",
      "الدفعة 1: مرتجع «صنف مرتجع 300» (نصيبه من خصم الفاتورة 30 فقط بدون كوبون -> 270.00)",
      "الدفعة 2: مرتجع «صنف مرتجع أ 200» (نصيبه من خصم الفاتورة 20 + كوبون الصنف 50 -> 130.00) وتطابق المجموع 400.00"
    ],
    async (assertCheck) => {
      await couponsPage.cleanupTestCoupons(/صنف مرتجع أ 200/);
      const cpn = await couponsPage.createCoupon({
        appliesTo: "item",
        itemName: "صنف مرتجع أ 200",
        isPercentage: false,
        value: "50",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: null
      });
      if (!cpn.saved) throw new Error(`فشل إنشاء كوبون الصنف TC_027: ${cpn.errorText}`);

      return verifyDualBatchDiscountReturn({
        assertCheck,
        tcLabel: "TC_027",
        couponCode: cpn.code,
        items: [
          { name: "صنف مرتجع أ 200", qty: 1 },
          { name: "صنف مرتجع 300", qty: 1 }
        ],
        invoiceDiscountValue: 50,
        invoiceDiscountIsPct: false,
        expectedCouponDiscount: 50,
        expectedPosNet: 400,
        batch1Items: [{ name: "صنف مرتجع 300", qty: 1 }],
        batch1Label: "صنف 300 غير مشمول بالكوبون (نصيب خصم الفاتورة 10% فقط)",
        expectedBatch1Net: 270,
        batch2Items: [{ name: "صنف مرتجع أ 200", qty: 1 }],
        batch2Label: "صنف أ 200 المشمول بالكوبون (10% فاتورة + 50 كوبون)",
        expectedBatch2Net: 130
      });
    }
  );

  // ==========================================================================
  // تسجيل نتيجة سيناريو E2E المتكامل لمرتجعات الكوبونات
  // ==========================================================================
  await page.waitForTimeout(500);
  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  const suiteDuration = Date.now() - suiteStartTime;
  const suiteStatus = failedCases > 0 ? "failed" : "passed";
  const suiteMessage =
    failedCases > 0
      ? `فشل ${failedCases} من أصل 12 حالة اختبار في Suite مرتجعات الكوبونات وخصومات POS (TC_016 - TC_027).`
      : `تم تنفيذ جميع حالات مرتجعات الكوبونات وخصومات POS بنجاح (12/12 حالة + التحقق من ${suiteReturnAssertions.length} فواتير مرتجع محفوظة).`;

  recordCase({
    id: "e2e-coupons-returns-flow",
    title: "سيناريو E2E متكامل: مرتجعات فواتير كوبونات الخصم وخصومات نقطة البيع (TC_016 - TC_027)",
    suite,
    type: "e2e",
    status: suiteStatus,
    startedAt: suiteStartedAt,
    duration: suiteDuration,
    steps: suiteSteps,
    assertions: suiteReturnAssertions,
    message: suiteMessage,
    openDashboard
  });

  if (failedCases > 0) {
    if (closeOnFinish) process.exit(1);
    throw new Error(suiteMessage);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runE2ECouponsReturns({ closeOnFinish: true });
}
