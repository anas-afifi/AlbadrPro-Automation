import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import { CouponsPage, SalesInvoicePage, SalesReturnPage } from "../pages/index.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

function recordCase({ id, title, suite = "coupons", type = "testcase", status, startedAt, duration, steps, assertions = [], message, openDashboard = false }) {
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

export async function runE2ECoupons({ closeOnFinish = true, openDashboard = true } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 250 });

  const suiteStartedAt = new Date().toISOString();
  const suiteStartTime = Date.now();
  const suiteSteps = [];
  const suiteInvoiceAssertions = [];
  let failedCases = 0;

  // حالة مشتركة بين السيناريوهات
  const state = {
    invoiceCouponCode: null,     // TC_001: كوبون 15% على الفاتورة (limit 50)
    itemCouponCode: null,        // TC_002: كوبون مبلغ 50 على قميص قطن
    unlimitedCouponCode: null,   // TC_006: كوبون غير محدود الاستخدام
    calc10CouponCode: null,      // TC_009: كوبون 10% على الفاتورة
    replace20CouponCode: null,   // TC_010: كوبون 20% على الفاتورة
    bigAmountCouponCode: null,   // TC_012: كوبون مبلغ 200 على الفاتورة
    inactiveCouponCode: null,    // TC_013: كوبون غير مفعل
    expiredCouponCode: null,     // TC_013: كوبون منتهي الصلاحية
    exhaustedCouponCode: null,   // TC_013 & TC_015: كوبون حد استخدامه 2
    onePerClientCode: null,      // TC_014: كوبون مرة واحدة لكل عميل
    editDeleteCouponCode: null   // TC_016 & TC_017: كوبون للتعديل والحذف
  };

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
    recordCase({ id, title, type: "testcase", status, startedAt, duration, steps: stepsList, assertions, message, openDashboard: false });
  }

  // ==========================================================================
  // Page Object Model (POM) Instances
  // ==========================================================================
  const couponsPage = new CouponsPage(page);
  const salesPage = new SalesInvoicePage(page);
  const salesReturnPage = new SalesReturnPage(page);

  const gotoCoupons = () => couponsPage.open();
  const openCreateCouponModal = () => couponsPage.openCreateModal();
  const fillCouponModal = (modal, opts) => couponsPage.fillModal(modal, opts);
  const submitCouponModal = (modal) => couponsPage.submitModal(modal);
  const filterCouponInTable = (code) => couponsPage.filterByCode(code);

  const openSalesCreate = () => salesPage.openCreate();
  const selectSalesClient = (name) => salesPage.selectClient(name);
  const addSalesItem = (opts) => salesPage.addItem(opts);
  const removeFirstSalesItem = () => salesPage.removeFirstItem();
  const applyInvoiceDiscount = (val, isPct) => salesPage.applyInvoiceDiscount(val, isPct);
  const readSalesSummary = () => salesPage.readSummary();
  const applyCouponCode = (code) => salesPage.applyCoupon(code);
  const saveSalesInvoice = () => salesPage.saveInvoice();

  async function assertSavedSalesInvoice({ assertCheck, tcLabel, couponCode, expectedTotal, expectedDiscount, expectedVat, expectedNet, expectedClient }) {
    const topRow = await salesPage.getLatestSavedInvoice();
    const hasInvoice = Boolean(topRow && topRow.invoiceNo && !topRow.invoiceNo.includes("لا يوجد"));
    const netMatches = hasInvoice && Math.abs(topRow.savedNet - expectedNet) <= 0.05;
    const clientMatches = !expectedClient || (hasInvoice && topRow.clientName.includes(expectedClient));

    assertCheck(
      `حفظ فاتورة المبيعات في جدول /invoices/sales (${couponCode})`,
      `فاتورة محفوظة بصافي ${expectedNet.toFixed(2)}`,
      hasInvoice ? `فاتورة رقم ${topRow.invoiceNo} | العميل: ${topRow.clientName} | الصافي: ${topRow.savedNet.toFixed(2)}` : "لم تظهر الفاتورة",
      hasInvoice && netMatches
    );

    if (expectedClient) {
      assertCheck(
        `اسم العميل في فاتورة المبيعات (${topRow?.invoiceNo || "-"})`,
        expectedClient,
        topRow?.clientName || "-",
        clientMatches
      );
    }

    const vatPart = expectedVat !== undefined ? ` + ضريبة ${expectedVat.toFixed(2)}` : "";
    suiteInvoiceAssertions.push({
      label: `${tcLabel} — فاتورة رقم ${topRow?.invoiceNo || "-"} (كوبون ${couponCode})`,
      expected: `الأصل ${expectedTotal.toFixed(2)} - خصم ${expectedDiscount.toFixed(2)}${vatPart} = صافي ${expectedNet.toFixed(2)}${expectedClient ? ` | العميل: ${expectedClient}` : ""}`,
      actual: hasInvoice ? `صافي محفوظ: ${topRow.savedNet.toFixed(2)} | العميل: ${topRow.clientName}` : "غير محفوظة",
      passed: hasInvoice && netMatches && clientMatches
    });

    return topRow;
  }

  console.log("\n=== [Coupons Suite - POM] تشغيل اختبارات كوبونات الخصم (26 حالة + E2E) ===");

  // تنظيف أي كوبونات قديمة مرتبطة بأصناف الاختبار لضمان قابلية إعادة التشغيل (Idempotency)
  await couponsPage.cleanupTestCoupons();

  // TC_001: إضافة كوبون خصم نسبة على مستوى الفاتورة بنجاح
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-001",
    "TC_001: إضافة كوبون خصم نسبة (15%) على مستوى الفاتورة بنجاح",
    ["فتح شاشة الكوبونات والضغط على إضافة", "التحقق من الافتراضي (الفاتورة / نسبة)", "إدخال 15% وتاريخ 2026-12-31 وعدد 50", "حفظ والتحقق في الجدول (مفعل و 0/50)"],
    async () => {
      const modal = await openCreateCouponModal();
      const defaultApplies = await modal.locator("select#applies_to").inputValue();
      if (defaultApplies !== "invoice") {
        throw new Error(`القيمة الافتراضية لـ يطبق على هي (${defaultApplies}) وليست invoice`);
      }
      const code = await fillCouponModal(modal, {
        value: 15,
        expireIn: "2026-12-31",
        usageLimit: 50
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل حفظ الكوبون: ${res.errorText || res.html5Invalid}`);
      state.invoiceCouponCode = code;

      const row = await filterCouponInTable(code);
      const rowText = (await row.innerText()).replace(/\s+/g, " ");
      if (!rowText.includes("مفعل") || !rowText.includes("50")) {
        throw new Error(`بيانات الكوبون في الجدول غير متوقعة: ${rowText}`);
      }
      return `تم إنشاء الكوبون ${code} (15% فاتورة، حد 50) وظهوره في الجدول`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_002: إضافة كوبون خصم مبلغ على مستوى صنف محدد بنجاح
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-002",
    "TC_002: إضافة كوبون خصم مبلغ (50) على مستوى صنف محدد (قميص قطن)",
    ["تغيير يطبق على إلى صنف", "اختيار قميص قطن", "تغيير نوع الخصم إلى مبلغ وإدخال 50", "حفظ والتحقق في الجدول"],
    async () => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, {
        appliesTo: "item",
        itemName: "قميص قطن",
        isPercentage: false,
        value: 50,
        expireIn: "2026-12-31"
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل حفظ كوبون الصنف: ${res.errorText || res.html5Invalid}`);
      state.itemCouponCode = code;

      const row = await filterCouponInTable(code);
      const rowText = (await row.innerText()).replace(/\s+/g, " ");
      if (!rowText.includes(code)) throw new Error(`لم يظهر الكوبون ${code} في الجدول`);
      return `تم إنشاء كوبون الصنف ${code} (مبلغ 50 على قميص قطن)`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_003: منع إضافة كوبون لصنف مرتبط بكوبون آخر مفعل
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-003",
    "TC_003: منع إضافة كوبون لصنف مرتبط بكوبون آخر مفعل وساري",
    ["فتح إضافة كوبون", "اختيار يطبق على صنف وتحديد قميص قطن", "إدخال خصم 10% ومحاولة الحفظ", "التحقق من رفض الحفظ وظهور رسالة التنبيه"],
    async () => {
      const modal = await openCreateCouponModal();
      await fillCouponModal(modal, {
        appliesTo: "item",
        itemName: "قميص قطن",
        isPercentage: true,
        value: 10,
        expireIn: "2026-12-31"
      });
      const res = await submitCouponModal(modal);
      if (res.saved) throw new Error("قبل النظام حفظ كوبون ثانٍ لصنف عليه كوبون مفعل بالفعل!");
      return `تم منع الحفظ بنجاح (${res.errorText || res.respStatus || "رفض من السيرفر"})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_004: منع إدخال خصم مبلغ على الصنف أكبر من سعر الصنف
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-004",
    "TC_004: منع إدخال خصم مبلغ (101) أكبر من سعر الصنف (صنف كوبون 100)",
    ["فتح إضافة كوبون", "اختيار صنف كوبون 100 (سعره 100)", "اختيار نوع الخصم مبلغ وإدخال 101", "التحقق من رفض الحفظ"],
    async () => {
      const modal = await openCreateCouponModal();
      await fillCouponModal(modal, {
        appliesTo: "item",
        itemName: "صنف كوبون 100",
        isPercentage: false,
        value: 101,
        expireIn: "2026-12-31"
      });
      const res = await submitCouponModal(modal);
      if (res.saved) throw new Error("قبل النظام حفظ خصم مبلغ 101 لصنف سعره 100!");
      return `تم منع الحفظ بنجاح (${res.errorText || res.html5Invalid || res.respStatus})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_005: اختبار القيم الحدية لحقل الخصم (0، -5، 101% مرفوضة و100% مقبولة)
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-005",
    "TC_005: اختبار القيم الحدية لحقل الخصم (0، -5، 101% مرفوضة و 100% مقبولة)",
    ["تجربة 0 ثم -5 ثم 101% والتحقق من الرفض", "تجربة 100% والتحقق من القبول ثم حذف الكوبون"],
    async () => {
      for (const badVal of [0, -5, 101]) {
        const modal = await openCreateCouponModal();
        await fillCouponModal(modal, { value: badVal, isPercentage: true, expireIn: "2026-12-31" });
        const res = await submitCouponModal(modal);
        if (res.saved) throw new Error(`قبل النظام القيمة المرفوضة (${badVal}) في حقل الخصم!`);
      }
      const modalOk = await openCreateCouponModal();
      const okCode = await fillCouponModal(modalOk, { value: 100, isPercentage: true, expireIn: "2026-12-31" });
      const resOk = await submitCouponModal(modalOk);
      if (!resOk.saved) throw new Error(`رفض النظام قيمة 100% المقبولة: ${resOk.errorText || resOk.html5Invalid}`);
      return `تم رفض (0، -5، 101%) وقبول 100% بنجاح (${okCode})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_006: ترك حقل عدد المستخدمين المسموح لهم فارغاً (غير محدود)
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-006",
    "TC_006: ترك حقل عدد المستخدمين فارغاً (عدد غير محدود)",
    ["إدخال بيانات الكوبون وترك عدد المستخدمين فارغاً", "حفظ والتحقق من ظهور غير محدود في الجدول"],
    async () => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, { value: 10, usageLimit: null, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل الحفظ بدون حد استخدام: ${res.errorText}`);
      state.unlimitedCouponCode = code;
      const row = await filterCouponInTable(code);
      const txt = (await row.innerText()).replace(/\s+/g, " ");
      if (!/غير محدود|∞|0\s*\//.test(txt)) {
        throw new Error(`لم يظهر الاستخدام غير المحدود في الجدول: ${txt}`);
      }
      return `تم حفظ الكوبون ${code} بعدد استخدام غير محدود`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_008: التحقق من القيم الافتراضية وتوليد الكود التلقائي
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-008",
    "TC_008: التحقق من القيم الافتراضية وتوليد الكود التلقائي في شاشة الإضافة",
    ["فتح شاشة إضافة كوبون", "التحقق من توليد كود CPN- ومنعه من التعديل", "التحقق من القيم الافتراضية"],
    async () => {
      const modal = await openCreateCouponModal();
      const ui = await modal.evaluate(() => {
        const codeEl = document.querySelector('.modal.show input[name="coupon"]');
        return {
          code: codeEl?.value || "",
          readOnlyOrDisabled: !!(codeEl?.readOnly || codeEl?.disabled),
          appliesTo: document.querySelector(".modal.show select#applies_to")?.value,
          isPct: document.querySelector('.modal.show input[name="is_percentage"]:checked')?.value,
          onePerClient: document.querySelector('.modal.show input[name="one_per_client"]:checked')?.value,
          isActive: document.querySelector('.modal.show input[name="is_active"]:checked')?.value
        };
      });
      if (!/^CPN-/i.test(ui.code)) throw new Error(`الكود المولد لا يبدأ بـ CPN-: ${ui.code}`);
      if (!ui.readOnlyOrDisabled) throw new Error("حقل كود الكوبون قابل للتعديل وليس Read-only/Disabled");
      if (ui.appliesTo !== "invoice" || ui.isPct !== "1" || ui.onePerClient !== "0" || ui.isActive !== "1") {
        throw new Error(`القيم الافتراضية غير مطابقة: ${JSON.stringify(ui)}`);
      }
      return `الكود (${ui.code}) غير قابل للتعديل والقيم الافتراضية مطابقة`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_010: استبدال كوبون مطبق بكوبون آخر جديد في نفس الفاتورة
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-010",
    "TC_010: استبدال كوبون مطبق (10%) بكوبون آخر جديد (20%) في نفس الفاتورة",
    ["إنشاء كوبون 10% وكوبون 20%", "إضافة صنف 1000 للفاتورة وتطبيق كوبون 10%", "استبداله بكوبون 20% والتحقق من تغير الخصم إلى 200 والصافي إلى 800"],
    async (assertCheck) => {
      const modal10 = await openCreateCouponModal();
      const code10 = await fillCouponModal(modal10, { value: 10, isPercentage: true, expireIn: "2026-12-31" });
      const res10 = await submitCouponModal(modal10);
      if (!res10.saved) throw new Error("فشل إنشاء كوبون 10%");
      state.calc10CouponCode = code10;

      const modal = await openCreateCouponModal();
      const code20 = await fillCouponModal(modal, { value: 20, isPercentage: true, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error("فشل إنشاء كوبون 20%");
      state.replace20CouponCode = code20;

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 1000", qty: 1 });
      const c1 = await applyCouponCode(code10);
      assertCheck("خصم الكوبون الأول (10% على 1000)", "100.00", c1.couponDiscount.toFixed(2), Math.abs(c1.couponDiscount - 100) <= 0.05);
      const c2 = await applyCouponCode(code20);
      assertCheck("خصم الكوبون الثاني بعد الاستبدال (20% على 1000)", "200.00", c2.couponDiscount.toFixed(2), Math.abs(c2.couponDiscount - 200) <= 0.05);
      assertCheck("صافي فاتورة المبيعات بعد الاستبدال", "800.00", c2.invoiceNet.toFixed(2), Math.abs(c2.invoiceNet - 800) <= 0.05);
      return `تم استبدال ${code10} بـ ${code20} بنجاح (الخصم 200.00، الصافي 800.00)`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_012: تطبيق كوبون خصم مبلغ أكبر من صافي الفاتورة في نقطة البيع
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-012",
    "TC_012: تطبيق كوبون خصم مبلغ (200) أكبر من صافي الفاتورة (150)",
    ["إنشاء كوبون مبلغ 200", "إضافة صنف كوبون 150 للفاتورة", "تطبيق الكوبون والتحقق من عدم تجاوز الخصم 150 أو رفضه"],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, { isPercentage: false, value: 200, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error("فشل إنشاء كوبون مبلغ 200");
      state.bigAmountCouponCode = code;

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const calc = await applyCouponCode(code);
      assertCheck("عدم تحول صافي الفاتورة لقيمة سالبة", ">= 0.00", calc.invoiceNet.toFixed(2), calc.invoiceNet >= 0);
      assertCheck("عدم تجاوز خصم الكوبون صافي الفاتورة (150)", "<= 150.00", calc.couponDiscount.toFixed(2), !calc.valid || calc.couponDiscount <= 150);
      return calc.valid
        ? `تم قصر الخصم على صافي الفاتورة (${calc.couponDiscount.toFixed(2)}) والصافي ${calc.invoiceNet.toFixed(2)}`
        : `تم رفض الكوبون الأكبر من الصافي (${calc.message || calc.serverMessage})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_013: محاولة استخدام كوبون منتهي الصلاحية أو مستنفد العدد أو غير مفعل
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-013",
    "TC_013: رفض كوبون غير مفعل / منتهي الصلاحية / مستنفد العدد",
    ["إنشاء كوبون غير مفعل وآخر بحد استخدام 1 واستهلاكه", "محاولة تطبيقها في الفاتورة والتحقق من الرفض"],
    async (assertCheck) => {
      // 1) كوبون غير مفعل
      const mInactive = await openCreateCouponModal();
      const inactiveCode = await fillCouponModal(mInactive, { value: 10, isActive: false, expireIn: "2026-12-31" });
      const rInactive = await submitCouponModal(mInactive);
      if (!rInactive.saved) throw new Error("فشل إنشاء كوبون غير مفعل");
      state.inactiveCouponCode = inactiveCode;

      // 2) كوبون مستنفد (حد 1 ونستخدمه في فاتورة)
      const mExh = await openCreateCouponModal();
      const exhCode = await fillCouponModal(mExh, { value: 10, usageLimit: 1, expireIn: "2026-12-31" });
      const rExh = await submitCouponModal(mExh);
      if (!rExh.saved) throw new Error("فشل إنشاء كوبون بحد استخدام 1");
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const exhFirst = await applyCouponCode(exhCode);
      assertCheck("تطبيق الكوبون قبل استنفاده (10% على 150)", "خصم 15.00 | صافي 135.00", `خصم ${exhFirst.couponDiscount.toFixed(2)} | صافي ${exhFirst.invoiceNet.toFixed(2)}`, exhFirst.valid && Math.abs(exhFirst.invoiceNet - 135) <= 0.05);
      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_013",
        couponCode: exhCode,
        expectedTotal: exhFirst.invoiceTotal,
        expectedDiscount: exhFirst.couponDiscount,
        expectedNet: exhFirst.invoiceNet
      });

      // 3) كوبون منتهي الصلاحية (تاريخ الأمس)
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const mExp = await openCreateCouponModal();
      const expCode = await fillCouponModal(mExp, { value: 10, expireIn: yesterday });
      const rExp = await submitCouponModal(mExp);

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 100", qty: 1 });

      const resInactive = await applyCouponCode(inactiveCode);
      assertCheck(`رفض الكوبون غير المفعل (${inactiveCode})`, "مرفوض (خصم 0.00)", `صالح=${resInactive.valid} | خصم=${resInactive.couponDiscount.toFixed(2)}`, !resInactive.valid && resInactive.couponDiscount === 0);

      const resExh = await applyCouponCode(exhCode);
      assertCheck(`رفض الكوبون المستنفد (${exhCode})`, "مرفوض (خصم 0.00)", `صالح=${resExh.valid} | خصم=${resExh.couponDiscount.toFixed(2)}`, !resExh.valid && resExh.couponDiscount === 0);

      let expMsg = "رفض النظام إنشاءه بتاريخ الأمس";
      if (rExp.saved) {
        const resExp = await applyCouponCode(expCode);
        assertCheck(`رفض الكوبون المنتهي الصلاحية (${expCode})`, "مرفوض (خصم 0.00)", `صالح=${resExp.valid} | خصم=${resExp.couponDiscount.toFixed(2)}`, !resExp.valid && resExp.couponDiscount === 0);
        expMsg = `رُفض في الفاتورة (${resExp.message || resExp.serverMessage})`;
      }

      return `تم حفظ فاتورة الاستهلاك والتحقق منها في /invoices/sales ورفض غير المفعل والمستنفد والمنتهي (${expMsg})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_014: التحقق من قيد "استخدام مرة واحدة للمستخدم" للعميل أحمد
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-014",
    "TC_014: التحقق من قيد (استخدام مرة واحدة للمستخدم) للعميل أحمد",
    ["إنشاء كوبون بخيار استخدام مرة واحدة للمستخدم = نعم", "تطبيقه وحفظ فاتورة للعميل أحمد", "محاولة استخدامه مرة ثانية للعميل أحمد والتحقق من الرفض"],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, { value: 10, onePerClient: true, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error("فشل إنشاء كوبون الاستخدام الواحد للمستخدم");
      state.onePerClientCode = code;

      await openSalesCreate();
      await selectSalesClient("أحمد");
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const firstApply = await applyCouponCode(code);
      assertCheck("الاستخدام الأول للعميل أحمد (10% على 150)", "خصم 15.00 | صافي 135.00", `خصم ${firstApply.couponDiscount.toFixed(2)} | صافي ${firstApply.invoiceNet.toFixed(2)}`, firstApply.valid && Math.abs(firstApply.invoiceNet - 135) <= 0.05);
      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_014",
        couponCode: code,
        expectedTotal: firstApply.invoiceTotal,
        expectedDiscount: firstApply.couponDiscount,
        expectedNet: firstApply.invoiceNet,
        expectedClient: "أحمد"
      });

      await openSalesCreate();
      await selectSalesClient("أحمد");
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const secondApply = await applyCouponCode(code);
      assertCheck("رفض الاستخدام الثاني لنفس العميل (أحمد)", "مرفوض (خصم 0.00)", `صالح=${secondApply.valid} | خصم=${secondApply.couponDiscount.toFixed(2)}`, !secondApply.valid && secondApply.couponDiscount === 0);
      return `تم حفظ فاتورة العميل أحمد والتحقق منها في /invoices/sales ورفض الاستخدام الثاني (${secondApply.message || secondApply.serverMessage})`;
    }
  );

  // --------------------------------------------------------------------------
  // TC_015: التحول التلقائي لحالة الكوبون عند بلوغ الحد الأقصى للاستخدام
  // --------------------------------------------------------------------------
  await runTC(
    "coupon-tc-015",
    "TC_015: التحول التلقائي لحالة الكوبون إلى منتهي عند بلوغ الحد الأقصى للاستخدام (2/2)",
    ["إنشاء كوبون بحد أقصى 2", "استخدامه في فاتورتين متتاليتين", "مراجعة جدول الكوبونات والتحقق من العداد 2/2 وتغير الحالة"],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, { value: 10, usageLimit: 2, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error("فشل إنشاء كوبون بحد 2");
      state.exhaustedCouponCode = code;

      for (let i = 0; i < 2; i++) {
        await openSalesCreate();
        await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
        const app = await applyCouponCode(code);
        assertCheck(`تطبيق الكوبون #${i + 1} (10% على 150)`, "خصم 15.00 | صافي 135.00", `خصم ${app.couponDiscount.toFixed(2)} | صافي ${app.invoiceNet.toFixed(2)}`, app.valid && Math.abs(app.invoiceNet - 135) <= 0.05);
        await saveSalesInvoice();
        await assertSavedSalesInvoice({
          assertCheck,
          tcLabel: `TC_015 (#${i + 1})`,
          couponCode: code,
          expectedTotal: app.invoiceTotal,
          expectedDiscount: app.couponDiscount,
          expectedNet: app.invoiceNet
        });
      }

      const row = await filterCouponInTable(code);
      const rowText = (await row.innerText()).replace(/\s+/g, " ");
      const exhaustedOk = rowText.includes("2") && /منتهي|غير مفعل|مكتمل/.test(rowText);
      assertCheck("تحول حالة الكوبون بعد استنفاد 2/2", "2 / 2 + منتهي/غير مفعل", rowText, exhaustedOk);
      return `تم حفظ الفاتورتين والتحقق منهما في /invoices/sales وتحول الكوبون ${code} إلى منتهي`;
    }
  );

  // ==========================================================================
  // حالات الاختبار الإضافية (TC_016 - TC_020)
  // ==========================================================================

  // TC_016: تعديل قيمة كوبون مفعل والتحقق من انعكاس التعديل في الفاتورة
  await runTC(
    "coupon-tc-016",
    "TC_016 (إضافي): تعديل قيمة كوبون مفعل من الجدول والتحقق من انعكاسها في الفاتورة",
    ["إنشاء كوبون 10% وتعديله إلى 25%", "تطبيقه على صنف كوبون 150 في الفاتورة والتحقق من خصم 37.50"],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, { value: 10, isPercentage: true, expireIn: "2026-12-31" });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error("فشل إنشاء الكوبون للتعديل");
      state.editDeleteCouponCode = code;

      const row = await filterCouponInTable(code);
      const editBtn = row.locator('a[href*="/edit"], a.show-modal').first();
      await editBtn.click();
      const editModal = page.locator(".modal.show").first();
      await editModal.locator('input[name="value"], #value').first().waitFor({ state: "visible", timeout: 10000 });
      await editModal.locator('input[name="value"], #value').first().fill("25");
      const editRes = await submitCouponModal(editModal);
      if (!editRes.saved) throw new Error(`فشل تعديل الكوبون: ${editRes.errorText}`);

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const app = await applyCouponCode(code);
      assertCheck("انعكاس تعديل الكوبون (25% على 150)", "خصم 37.50 | صافي 112.50", `خصم ${app.couponDiscount.toFixed(2)} | صافي ${app.invoiceNet.toFixed(2)}`, app.valid && Math.abs(app.couponDiscount - 37.5) <= 0.05 && Math.abs(app.invoiceNet - 112.5) <= 0.05);
      return `تم تعديل ${code} من 10% إلى 25% وانعكس الخصم (37.50) والصافي (112.50) في الفاتورة`;
    }
  );

  // TC_017: حذف كوبون من جدول الكوبونات والتحقق من رفضه في الفاتورة
  await runTC(
    "coupon-tc-017",
    "TC_017 (إضافي): حذف كوبون من جدول الكوبونات والتحقق من اختفائه ورفضه في الفاتورة",
    ["حذف الكوبون من الجدول وتأكيد الحذف", "التحقق من اختفائه من الجدول", "محاولة تطبيقه في الفاتورة والتحقق من رفضه"],
    async () => {
      const code = state.editDeleteCouponCode;
      if (!code) throw new Error("لا يوجد كوبون متاح للحذف");

      const row = await filterCouponInTable(code);
      page.once("dialog", (d) => d.accept().catch(() => {}));
      const delBtn = row.locator('a.delete, button.delete, a[href*="destroy"], form[action*="coupons"] button, .fa-trash').first();
      await delBtn.click();
      await page.waitForTimeout(700);

      // تأكيد SweetAlert إذا ظهر
      const swalConfirm = page.locator(".swal2-confirm:visible").first();
      if (await swalConfirm.count()) {
        await swalConfirm.click();
        await page.waitForTimeout(800);
      }

      const rowAfter = await filterCouponInTable(code);
      if ((await rowAfter.count()) > 0) {
        const txt = await rowAfter.innerText();
        if (txt.includes(code)) throw new Error(`ما زال الكوبون ${code} ظاهراً في الجدول بعد الحذف`);
      }

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 100", qty: 1 });
      const app = await applyCouponCode(code);
      if (app.valid || app.couponDiscount > 0) {
        throw new Error(`قبلت الفاتورة الكوبون المحذوف ${code}!`);
      }
      return `تم حذف الكوبون ${code} بنجاح ورُفض عند تجربته في الفاتورة`;
    }
  );

  // TC_018: البحث والفلترة في جدول الكوبونات بالكود وبحالة التفعيل
  await runTC(
    "coupon-tc-018",
    "TC_018 (إضافي): البحث والفلترة في جدول الكوبونات بالكود وبحالة التفعيل",
    ["الفلترة بكود كوبون مفعل", "الفلترة بحالة غير مفعل والتحقق من النتائج"],
    async () => {
      if (!state.invoiceCouponCode) throw new Error("لم يتم إنشاء كوبون الفاتورة في TC_001");
      const rowActive = await filterCouponInTable(state.invoiceCouponCode);
      if ((await rowActive.count()) === 0) throw new Error("فشلت الفلترة بكود الكوبون المفعل");

      await gotoCoupons();
      await page.locator('select#is_active, select[auto_test="coupons_index_form_select_is_active"]').first().selectOption("0", { force: true });
      await page.evaluate(() => {
        const s = document.getElementById("is_active");
        if (s && window.jQuery) window.jQuery(s).val("0").trigger("change");
      });
      await page.locator('button[auto_test="coupons_index_button_submit"], #filter-form button[type="submit"]').first().click();
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(500);

      const tableText = await page.locator("table tbody").allInnerTexts().then((a) => a.join("\n"));
      if (!tableText.includes(state.inactiveCouponCode)) {
        throw new Error(`لم يظهر الكوبون غير المفعل (${state.inactiveCouponCode}) عند الفلترة بـ غير مفعل`);
      }
      return `نجحت الفلترة بالكود (${state.invoiceCouponCode}) وبحالة غير مفعل (${state.inactiveCouponCode})`;
    }
  );

  // TC_019: إدخال كود كوبون غير موجود في الفاتورة ثم مسحه
  await runTC(
    "coupon-tc-019",
    "TC_019 (إضافي): إدخال كود كوبون غير موجود (CPN-INVALID999) ثم مسح الحقل",
    ["إدخال كود غير موجود والتحقق من رسالة الخطأ", "مسح الحقل والتحقق من اختفاء الرسالة وبقاء الخصم 0.00"],
    async () => {
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون 100", qty: 1 });
      const bad = await applyCouponCode("CPN-INVALID999");
      if (bad.valid || bad.couponDiscount > 0) {
        throw new Error("قبل النظام كود كوبون غير موجود!");
      }
      const cleared = await applyCouponCode("");
      if (cleared.message !== "" || cleared.couponDiscount !== 0) {
        throw new Error(`لم تختفِ رسالة الكوبون بعد مسح الحقل: ${JSON.stringify(cleared)}`);
      }
      return `تم رفض الكود الوهمي (${bad.message || bad.serverMessage}) ومسح الحالة عند إفراغ الحقل`;
    }
  );

  // TC_020: تطبيق كوبون الصنف على كمية أكبر من 1 وحفظ الفاتورة
  await runTC(
    "coupon-tc-020",
    "TC_020 (إضافي): تطبيق كوبون الصنف على كمية أكبر من 1 (2 × قميص قطن = 400) وحفظ الفاتورة",
    ["إضافة قميص قطن بكمية 2 (إجمالي 400)", "تطبيق كوبون الصنف (مبلغ 50)", "حفظ الفاتورة والتحقق من زيادة عداد الاستخدام في الجدول"],
    async (assertCheck) => {
      if (!state.itemCouponCode) throw new Error("لم يتم إنشاء كوبون الصنف في TC_002");
      await openSalesCreate();
      await addSalesItem({ name: "قميص قطن", qty: 2 });
      const app = await applyCouponCode(state.itemCouponCode);
      const mathOk = app.valid && app.couponDiscount > 0 && Math.abs((app.invoiceTotal - app.couponDiscount) - app.invoiceNet) <= 0.05;
      assertCheck("تطبيق كوبون الصنف على كمية 2 (إجمالي 400)", "الإجمالي 400.00 - خصم الكوبون = الصافي", `إجمالي ${app.invoiceTotal.toFixed(2)} - خصم ${app.couponDiscount.toFixed(2)} = صافي ${app.invoiceNet.toFixed(2)}`, mathOk);
      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_020",
        couponCode: state.itemCouponCode,
        expectedTotal: app.invoiceTotal,
        expectedDiscount: app.couponDiscount,
        expectedNet: app.invoiceNet
      });

      const row = await filterCouponInTable(state.itemCouponCode);
      const rowText = (await row.innerText()).replace(/\s+/g, " ");
      assertCheck("تحديث عداد استخدام كوبون الصنف", "1 / غير محدود", rowText, /1\s*\//.test(rowText));
      return `تم تطبيق الكوبون ${state.itemCouponCode} على كمية 2 (الخصم=${app.couponDiscount.toFixed(2)}، الصافي=${app.invoiceNet.toFixed(2)}) والتحقق من الفاتورة في /invoices/sales`;
    }
  );

  // ==========================================================================
  // رابعاً: حالات اختبار كوبونات الخصم مع ضريبة 15% (شاملة وغير شاملة) TC_021 - TC_028
  // قاعدة الحساب: الكوبون يخصم من أصل الصنف (قبل الضريبة)، ثم تُحسب ضريبة 15% على الصافي بعد الخصم
  // ==========================================================================

  // TC_021: صنف غير شامل ضريبة 15% + كوبون نسبة 10% على الفاتورة
  await runTC(
    "coupon-tc-021",
    "TC_021 (ضريبة 15%): صنف غير شامل ضريبة 15% (100) + كوبون نسبة 10% على الفاتورة",
    [
      "إنشاء كوبون نسبة 10% على مستوى الفاتورة",
      "إضافة «صنف كوبون غير شامل 15% (100)» والتحقق من الضريبة قبل الكوبون (15.00)",
      "تطبيق الكوبون والتحقق من الخصم (10.00) والضريبة بعد الخصم (13.50) والصافي (103.50)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, {
        appliesTo: "invoice",
        isPercentage: true,
        value: "10",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "10"
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل إنشاء كوبون TC_021: ${res.errorText}`);
      state.vatInvoicePct10 = code;

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون غير شامل 15% (100)", qty: 1 });
      const before = await readSalesSummary();
      assertCheck(
        "حسابات الفاتورة قبل الكوبون (غير شامل 15%)",
        "الأصل 100.00 | ضريبة 15.00 | الصافي 115.00",
        `الأصل ${before.invoiceTotal.toFixed(2)} | ضريبة ${before.invoiceVats.toFixed(2)} | الصافي ${before.invoiceNet.toFixed(2)}`,
        Math.abs(before.invoiceTotal - 100) <= 0.05 && Math.abs(before.invoiceVats - 15) <= 0.05 && Math.abs(before.invoiceNet - 115) <= 0.05
      );

      const app = await applyCouponCode(code);
      assertCheck("خصم الكوبون (10% من أصل الصنف 100)", "10.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 10) <= 0.05);
      assertCheck("الضريبة 15% بعد الخصم (15% × 90)", "13.50", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 13.5) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (90 + 13.50)", "103.50", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 103.5) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_021",
        couponCode: code,
        expectedTotal: 100,
        expectedDiscount: 10,
        expectedVat: 13.5,
        expectedNet: 103.5
      });
      return `نجح خصم 10% على غير شامل الضريبة: خصم=10.00، ضريبة=13.50، صافي=103.50 (كوبون ${code})`;
    }
  );

  // TC_022: صنف غير شامل ضريبة 15% + كوبون مبلغ ثابت 20 على الفاتورة
  await runTC(
    "coupon-tc-022",
    "TC_022 (ضريبة 15%): صنف غير شامل ضريبة 15% (100) + كوبون مبلغ ثابت 20 على الفاتورة",
    [
      "إنشاء كوبون مبلغ ثابت 20 على مستوى الفاتورة",
      "إضافة «صنف كوبون غير شامل 15% (100)» وتطبيق الكوبون",
      "التحقق من الخصم (20.00) وإعادة حساب الضريبة (12.00) والصافي (92.00)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, {
        appliesTo: "invoice",
        isPercentage: false,
        value: "20",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: "10"
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل إنشاء كوبون TC_022: ${res.errorText}`);
      state.vatInvoiceAmt20 = code;

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون غير شامل 15% (100)", qty: 1 });
      const app = await applyCouponCode(code);
      assertCheck("خصم الكوبون (مبلغ ثابت 20 من الأصل 100)", "20.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 20) <= 0.05);
      assertCheck("الضريبة 15% بعد الخصم (15% × 80)", "12.00", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 12) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (80 + 12)", "92.00", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 92) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_022",
        couponCode: code,
        expectedTotal: 100,
        expectedDiscount: 20,
        expectedVat: 12,
        expectedNet: 92
      });
      return `نجح خصم 20 مبلغ ثابت على غير شامل الضريبة: خصم=20.00، ضريبة=12.00، صافي=92.00 (كوبون ${code})`;
    }
  );

  // TC_023: صنف شامل ضريبة 15% + كوبون نسبة 10% على الفاتورة
  await runTC(
    "coupon-tc-023",
    "TC_023 (ضريبة 15%): صنف شامل ضريبة 15% (115) + كوبون نسبة 10% على الفاتورة",
    [
      "فتح فاتورة مبيعات وإضافة «صنف كوبون شامل 15% (115)» والتحقق من الضريبة قبل الكوبون (15.00)",
      "تطبيق كوبون النسبة 10% على الفاتورة",
      "التحقق من الخصم من أصل الصنف (10.00) والضريبة (13.50) والصافي (103.50)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      if (!state.vatInvoicePct10) throw new Error("لم يتم إنشاء كوبون TC_021");
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون شامل 15% (115)", qty: 1 });
      const before = await readSalesSummary();
      assertCheck(
        "حسابات الفاتورة قبل الكوبون (شامل 15%)",
        "الأصل 100.00 | ضريبة 15.00 | الصافي 115.00",
        `الأصل ${before.invoiceTotal.toFixed(2)} | ضريبة ${before.invoiceVats.toFixed(2)} | الصافي ${before.invoiceNet.toFixed(2)}`,
        Math.abs(before.invoiceTotal - 100) <= 0.05 && Math.abs(before.invoiceVats - 15) <= 0.05 && Math.abs(before.invoiceNet - 115) <= 0.05
      );

      const app = await applyCouponCode(state.vatInvoicePct10);
      assertCheck("خصم الكوبون (10% من أصل الصنف 100)", "10.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 10) <= 0.05);
      assertCheck("الضريبة 15% بعد الخصم (15% × 90)", "13.50", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 13.5) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (90 + 13.50)", "103.50", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 103.5) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_023",
        couponCode: state.vatInvoicePct10,
        expectedTotal: 100,
        expectedDiscount: 10,
        expectedVat: 13.5,
        expectedNet: 103.5
      });
      return `نجح خصم 10% على شامل الضريبة (115): خصم=10.00، ضريبة=13.50، صافي=103.50`;
    }
  );

  // TC_024: صنف شامل ضريبة 15% + كوبون مبلغ ثابت 20 على الفاتورة (يخصم من أصل الصنف 100 -> 80 + ضريبة 12 = 92)
  await runTC(
    "coupon-tc-024",
    "TC_024 (ضريبة 15%): صنف شامل ضريبة 15% (115) + كوبون مبلغ ثابت 20 (خصم من أصل الصنف)",
    [
      "فتح فاتورة مبيعات وإضافة «صنف كوبون شامل 15% (115)» (الأصل 100 + ضريبة 15)",
      "تطبيق كوبون مبلغ ثابت 20 على الفاتورة",
      "التحقق من الخصم من أصل الصنف (100 - 20 = 80) ثم الضريبة (12.00) والصافي (92.00)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      if (!state.vatInvoiceAmt20) throw new Error("لم يتم إنشاء كوبون TC_022");
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون شامل 15% (115)", qty: 1 });
      const app = await applyCouponCode(state.vatInvoiceAmt20);
      assertCheck("خصم الكوبون (مبلغ ثابت 20 من أصل الصنف 100)", "20.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 20) <= 0.05);
      assertCheck("الضريبة 15% بعد الخصم (15% × 80)", "12.00", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 12) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (80 + 12)", "92.00", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 92) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_024",
        couponCode: state.vatInvoiceAmt20,
        expectedTotal: 100,
        expectedDiscount: 20,
        expectedVat: 12,
        expectedNet: 92
      });
      return `نجح خصم 20 من أصل الصنف شامل الضريبة (115): خصم=20.00، ضريبة=12.00، صافي=92.00`;
    }
  );

  // TC_025: صنف غير شامل ضريبة 15% بكمية 2 + كوبون مبلغ ثابت 20 على مستوى الصنف
  await runTC(
    "coupon-tc-025",
    "TC_025 (ضريبة 15%): صنف غير شامل ضريبة 15% بكمية 2 + كوبون مبلغ 20 على مستوى الصنف",
    [
      "إنشاء كوبون مبلغ ثابت 20 مرتبط بـ «صنف كوبون غير شامل 15% (100)»",
      "إضافة الصنف بكمية 2 (الأصل 200 + ضريبة 30 = 230)",
      "تطبيق الكوبون والتحقق من خصم أصل الصنف وإعادة حساب الضريبة 15% والصافي",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, {
        appliesTo: "item",
        itemName: "صنف كوبون غير شامل 15% (100)",
        isPercentage: false,
        value: "20",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: null
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل إنشاء كوبون الصنف TC_025: ${res.errorText}`);

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون غير شامل 15% (100)", qty: 2 });
      const before = await readSalesSummary();
      assertCheck(
        "حسابات الفاتورة قبل الكوبون (كمية 2 غير شامل 15%)",
        "الأصل 200.00 | ضريبة 30.00 | الصافي 230.00",
        `الأصل ${before.invoiceTotal.toFixed(2)} | ضريبة ${before.invoiceVats.toFixed(2)} | الصافي ${before.invoiceNet.toFixed(2)}`,
        Math.abs(before.invoiceTotal - 200) <= 0.05 && Math.abs(before.invoiceVats - 30) <= 0.05 && Math.abs(before.invoiceNet - 230) <= 0.05
      );

      const app = await applyCouponCode(code);
      const expectedAfterDisc = app.invoiceTotal - app.couponDiscount;
      const expectedVat = +(expectedAfterDisc * 0.15).toFixed(2);
      const expectedNet = +(expectedAfterDisc + expectedVat).toFixed(2);

      assertCheck("تطبيق كوبون الصنف (مبلغ 20) على كمية 2", "خصم > 0 من الأصل (20.00 أو 40.00)", app.couponDiscount.toFixed(2), app.valid && (Math.abs(app.couponDiscount - 20) <= 0.05 || Math.abs(app.couponDiscount - 40) <= 0.05));
      assertCheck("الضريبة 15% بعد خصم الصنف", expectedVat.toFixed(2), app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - expectedVat) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS", expectedNet.toFixed(2), app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - expectedNet) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_025",
        couponCode: code,
        expectedTotal: app.invoiceTotal,
        expectedDiscount: app.couponDiscount,
        expectedVat: expectedVat,
        expectedNet: expectedNet
      });
      return `نجح كوبون الصنف (${code}) على كمية 2 غير شامل ضريبة: خصم=${app.couponDiscount.toFixed(2)}، ضريبة=${app.invoiceVats.toFixed(2)}، صافي=${app.invoiceNet.toFixed(2)}`;
    }
  );

  // TC_026: صنف شامل ضريبة 15% بكمية 2 + كوبون نسبة 20% على مستوى الصنف
  await runTC(
    "coupon-tc-026",
    "TC_026 (ضريبة 15%): صنف شامل ضريبة 15% بكمية 2 (230) + كوبون نسبة 20% على مستوى الصنف",
    [
      "إنشاء كوبون نسبة 20% مرتبط بـ «صنف كوبون شامل 15% (115)»",
      "إضافة الصنف بكمية 2 (الأصل 200 + ضريبة 30 = 230)",
      "تطبيق الكوبون والتحقق من الخصم (40.00) والضريبة (24.00) والصافي (184.00)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      const modal = await openCreateCouponModal();
      const code = await fillCouponModal(modal, {
        appliesTo: "item",
        itemName: "صنف كوبون شامل 15% (115)",
        isPercentage: true,
        value: "20",
        isActive: true,
        expireIn: "2026-12-31",
        usageLimit: null
      });
      const res = await submitCouponModal(modal);
      if (!res.saved) throw new Error(`فشل إنشاء كوبون الصنف TC_026: ${res.errorText}`);

      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون شامل 15% (115)", qty: 2 });
      const app = await applyCouponCode(code);
      assertCheck("خصم الكوبون (20% من أصل 200)", "40.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 40) <= 0.05);
      assertCheck("الضريبة 15% بعد الخصم (15% × 160)", "24.00", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 24) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (160 + 24)", "184.00", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 184) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_026",
        couponCode: code,
        expectedTotal: 200,
        expectedDiscount: 40,
        expectedVat: 24,
        expectedNet: 184
      });
      return `نجح كوبون الصنف 20% (${code}) على كمية 2 شامل ضريبة: خصم=40.00، ضريبة=24.00، صافي=184.00`;
    }
  );

  // TC_027: فاتورة مختلطة (صنف شامل 15% + صنف غير شامل 15%) + كوبون نسبة 10% على الفاتورة
  await runTC(
    "coupon-tc-027",
    "TC_027 (ضريبة 15%): فاتورة مختلطة (شامل 115 + غير شامل 100) + كوبون نسبة 10% على الفاتورة",
    [
      "إضافة «صنف كوبون شامل 15% (115)» + «صنف كوبون غير شامل 15% (100)» (الأصل 200 + ضريبة 30 = 230)",
      "تطبيق كوبون نسبة 10% على الفاتورة",
      "التحقق من الخصم المجمع (20.00) والضريبة (27.00) والصافي (207.00)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      if (!state.vatInvoicePct10) throw new Error("لم يتم إنشاء كوبون TC_021");
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون شامل 15% (115)", qty: 1 });
      await addSalesItem({ name: "صنف كوبون غير شامل 15% (100)", qty: 1 });
      const before = await readSalesSummary();
      assertCheck(
        "حسابات الفاتورة المختلطة قبل الكوبون",
        "الأصل 200.00 | ضريبة 30.00 | الصافي 230.00",
        `الأصل ${before.invoiceTotal.toFixed(2)} | ضريبة ${before.invoiceVats.toFixed(2)} | الصافي ${before.invoiceNet.toFixed(2)}`,
        Math.abs(before.invoiceTotal - 200) <= 0.05 && Math.abs(before.invoiceVats - 30) <= 0.05 && Math.abs(before.invoiceNet - 230) <= 0.05
      );

      const app = await applyCouponCode(state.vatInvoicePct10);
      assertCheck("خصم الكوبون (10% من الأصل 200)", "20.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 20) <= 0.05);
      assertCheck("الضريبة 15% المجمعة بعد الخصم (15% × 180)", "27.00", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 27) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (180 + 27)", "207.00", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 207) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_027",
        couponCode: state.vatInvoicePct10,
        expectedTotal: 200,
        expectedDiscount: 20,
        expectedVat: 27,
        expectedNet: 207
      });
      return `نجحت الفاتورة المختلطة (شامل + غير شامل) بخصم 10%: خصم=20.00، ضريبة=27.00، صافي=207.00`;
    }
  );

  // TC_028: فاتورة مختلطة (صنف خاضع لضريبة 15% + صنف معفى من الضريبة) + كوبون نسبة 10% على الفاتورة
  await runTC(
    "coupon-tc-028",
    "TC_028 (ضريبة 15%): فاتورة مختلطة (غير شامل ضريبة 100 + معفى 150) + كوبون نسبة 10% على الفاتورة",
    [
      "إضافة «صنف كوبون غير شامل 15% (100)» + «صنف كوبون 150» معفى (الأصل 250 + ضريبة 15 = 265)",
      "تطبيق كوبون نسبة 10% على الفاتورة",
      "التحقق من خصم 25.00 وأن الضريبة تُحسب على الصنف الخاضع فقط (13.50) والصافي (238.50)",
      "حفظ الفاتورة والتحقق من مطابقتها في /invoices/sales"
    ],
    async (assertCheck) => {
      if (!state.vatInvoicePct10) throw new Error("لم يتم إنشاء كوبون TC_021");
      await openSalesCreate();
      await addSalesItem({ name: "صنف كوبون غير شامل 15% (100)", qty: 1 });
      await addSalesItem({ name: "صنف كوبون 150", qty: 1 });
      const before = await readSalesSummary();
      assertCheck(
        "حسابات الفاتورة المختلطة (خاضع + معفى) قبل الكوبون",
        "الأصل 250.00 | ضريبة 15.00 | الصافي 265.00",
        `الأصل ${before.invoiceTotal.toFixed(2)} | ضريبة ${before.invoiceVats.toFixed(2)} | الصافي ${before.invoiceNet.toFixed(2)}`,
        Math.abs(before.invoiceTotal - 250) <= 0.05 && Math.abs(before.invoiceVats - 15) <= 0.05 && Math.abs(before.invoiceNet - 265) <= 0.05
      );

      const app = await applyCouponCode(state.vatInvoicePct10);
      assertCheck("خصم الكوبون (10% من الأصل 250)", "25.00", app.couponDiscount.toFixed(2), app.valid && Math.abs(app.couponDiscount - 25) <= 0.05);
      assertCheck("الضريبة 15% على الصنف الخاضع فقط (15% × 90)", "13.50", app.invoiceVats.toFixed(2), Math.abs(app.invoiceVats - 13.5) <= 0.05);
      assertCheck("صافي الفاتورة النهائي في POS (225 + 13.50)", "238.50", app.invoiceNet.toFixed(2), Math.abs(app.invoiceNet - 238.5) <= 0.05);

      await saveSalesInvoice();
      await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_028",
        couponCode: state.vatInvoicePct10,
        expectedTotal: 250,
        expectedDiscount: 25,
        expectedVat: 13.5,
        expectedNet: 238.5
      });
      return `نجحت الفاتورة المختلطة (خاضع + معفى) بخصم 10%: خصم=25.00، ضريبة=13.50، صافي=238.50`;
    }
  );

  // ==========================================================================
  // خامساً: حالات اختبار المرتجع مع كوبونات الخصم على مستوى الصنف (TC_029)
  // القاعدة: عند عمل مرتجع من فاتورة بها كوبون مطبق على صنف محدد فقط، لا يُوزع خصم الكوبون
  // على الأصناف الأخرى غير المشمولة بالخصم؛ بل يُحسب خصم الكوبون على الصنف المشمول فقط.
  // ==========================================================================

  // TC_029: مرتجع صنف غير مشمول بكوبون الصنف (صنف كوبون 100) من فاتورة تحتوي قميص قطن (عليه كوبون 50) + صنف كوبون 100
  await runTC(
    "coupon-tc-029",
    "TC_029 (مرتجع كوبون الصنف): عدم توزيع خصم كوبون الصنف (قميص قطن - 50) على الصنف غير المشمول (صنف كوبون 100) عند المرتجع",
    [
      "فتح فاتورة مبيعات وإضافة «قميص قطن» (200) + «صنف كوبون 100» (100)",
      "تطبيق كوبون الصنف (مبلغ 50 على قميص قطن فقط) والتحقق من الخصم (50.00) والصافي (250.00) وحفظ الفاتورة",
      "فتح شاشة «إنشاء مرتجع» من الفاتورة المحفوظة وإرجاع «صنف كوبون 100» فقط (كمية 1)",
      "التحقق من عدم تطبيق أي خصم كوبون على «صنف كوبون 100»: الإجمالي=100.00، الخصم=0.00، الصافي=100.00",
      "التحقق عند التبديل لإرجاع «قميص قطن» فقط (كمية 1): تطبيق كامل خصم الكوبون (50.00) عليه فقط ليكون الصافي=150.00"
    ],
    async (assertCheck) => {
      if (!state.itemCouponCode) throw new Error("لم يتم إنشاء كوبون الصنف (قميص قطن - 50) في TC_002");

      await openSalesCreate();
      await addSalesItem({ name: "قميص قطن", qty: 1 });
      await addSalesItem({ name: "صنف كوبون 100", qty: 1 });

      const app = await applyCouponCode(state.itemCouponCode);
      assertCheck(
        "الفاتورة الأصلية قبل الحفظ (قميص قطن 200 + صنف كوبون 100 = 300، خصم كوبون الصنف 50)",
        "إجمالي 300.00 | خصم 50.00 | صافي 250.00",
        `إجمالي ${app.invoiceTotal.toFixed(2)} | خصم ${app.couponDiscount.toFixed(2)} | صافي ${app.invoiceNet.toFixed(2)}`,
        app.valid &&
          Math.abs(app.invoiceTotal - 300) <= 0.05 &&
          Math.abs(app.couponDiscount - 50) <= 0.05 &&
          Math.abs(app.invoiceNet - 250) <= 0.05
      );

      await saveSalesInvoice();
      const savedInvoice = await assertSavedSalesInvoice({
        assertCheck,
        tcLabel: "TC_029",
        couponCode: state.itemCouponCode,
        expectedTotal: 300,
        expectedDiscount: 50,
        expectedNet: 250
      });

      await salesReturnPage.openReturnFromSalesInvoice(savedInvoice.returnHref);

      // 1) إرجاع الصنف غير المشمول بالكوبون فقط: «صنف كوبون 100»
      await salesReturnPage.setInvoiceReturnItemQty("صنف كوبون 100", 1);
      const retNonCoupon = await salesReturnPage.readInvoiceReturnSummary();
      const nonCouponDiscountLabel = retNonCoupon.discountIsPercentage
        ? `${retNonCoupon.discount.toFixed(2)}%`
        : retNonCoupon.discount.toFixed(2);
      const nonCouponOk =
        Math.abs(retNonCoupon.invoiceTotal - 100) <= 0.05 &&
        Math.abs(retNonCoupon.discount - 0) <= 0.05 &&
        Math.abs(retNonCoupon.invoiceNet - 100) <= 0.05;

      assertCheck(
        "مرتجع «صنف كوبون 100» (غير مشمول بكوبون الصنف) — يجب ألا يُوزّع عليه خصم الكوبون",
        "إجمالي 100.00 | خصم 0.00 | صافي 100.00",
        `إجمالي ${retNonCoupon.invoiceTotal.toFixed(2)} | خصم ${nonCouponDiscountLabel} | صافي ${retNonCoupon.invoiceNet.toFixed(2)}`,
        nonCouponOk,
        false
      );

      // 2) تصفير «صنف كوبون 100» والتبديل لإرجاع «قميص قطن» (الصنف المشمول بكوبون 50)
      await salesReturnPage.setInvoiceReturnItemQty("صنف كوبون 100", 0);
      await salesReturnPage.setInvoiceReturnItemQty("قميص قطن", 1);
      const retCouponItem = await salesReturnPage.readInvoiceReturnSummary();
      const couponItemDiscountLabel = retCouponItem.discountIsPercentage
        ? `${retCouponItem.discount.toFixed(2)}%`
        : retCouponItem.discount.toFixed(2);
      const couponItemOk =
        Math.abs(retCouponItem.invoiceTotal - 200) <= 0.05 &&
        Math.abs(retCouponItem.invoiceNet - 150) <= 0.05;

      assertCheck(
        "مرتجع «قميص قطن» (الصنف المشمول بكوبون 50) — يجب خصم الـ 50 بالكامل عليه فقط",
        "إجمالي 200.00 | خصم 50.00 | صافي 150.00",
        `إجمالي ${retCouponItem.invoiceTotal.toFixed(2)} | خصم ${couponItemDiscountLabel} | صافي ${retCouponItem.invoiceNet.toFixed(2)}`,
        couponItemOk,
        false
      );

      if (!nonCouponOk || !couponItemOk) {
        const errs = [];
        if (!nonCouponOk) {
          errs.push(
            `توزيع خاطئ لخصم الكوبون على «صنف كوبون 100» غير المشمول (خصم=${nonCouponDiscountLabel}، صافي=${retNonCoupon.invoiceNet.toFixed(2)} بدلاً من 100.00)`
          );
        }
        if (!couponItemOk) {
          errs.push(
            `عدم تطبيق كامل خصم الكوبون (50) على «قميص قطن» عند المرتجع (خصم=${couponItemDiscountLabel}، صافي=${retCouponItem.invoiceNet.toFixed(2)} بدلاً من 150.00)`
          );
        }
        throw new Error(errs.join(" | "));
      }

      return `نجح التحقق من المرتجع مع كوبون الصنف (${state.itemCouponCode}): مرتجع «صنف كوبون 100» بدون خصم (صافي=100.00)، ومرتجع «قميص قطن» بخصم 50.00 كامل (صافي=150.00)`;
    }
  );

  // ==========================================================================
  // تسجيل نتيجة سيناريو E2E المتكامل للـ Suite
  // ==========================================================================
  await page.waitForTimeout(500);
  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  const suiteDuration = Date.now() - suiteStartTime;
  const suiteStatus = failedCases > 0 ? "failed" : "passed";
  const suiteMessage =
    failedCases > 0
      ? `فشل ${failedCases} من أصل 26 حالة اختبار في Suite كوبونات الخصم.`
      : `تم تنفيذ Suite كوبونات الخصم بالكامل بنجاح (26/26 حالة اختبار + التحقق من ${suiteInvoiceAssertions.length} فواتير مبيعات محفوظة بكوبون خصم).`;

  recordCase({
    id: "e2e-coupons-full-flow",
    title: "سيناريو E2E متكامل: كوبونات الخصم (الإنشاء + القواعد + الحدود + نقطة البيع + التحقق من الفواتير)",
    type: "e2e",
    status: suiteStatus,
    startedAt: suiteStartedAt,
    duration: suiteDuration,
    steps: suiteSteps,
    assertions: suiteInvoiceAssertions,
    message: suiteMessage,
    openDashboard
  });

  if (failedCases > 0) {
    if (closeOnFinish) process.exit(1);
    throw new Error(suiteMessage);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runE2ECoupons({ closeOnFinish: true });
}
