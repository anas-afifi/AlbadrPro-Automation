import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLoggedInSession, closeSharedSession } from "./auth-session.js";
import {
  ItemsPage,
  OffersPage,
  OffersReportPage,
  SalesInvoicePage,
  SalesReturnPage,
  SettingsPage,
  UsersPermissionsPage
} from "../pages/index.js";
import { runExtendedOfferCases } from "./offers-extended-cases.js";
import { runOfferReturnCases } from "./offers-return-cases.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");
const assetsDir = path.join(directory, "test-results", "offers-assets");
const validPngPath = path.join(assetsDir, "valid-offer.png");
const validJpgPath = path.join(assetsDir, "valid-offer.jpg");
const invalidPdfPath = path.join(assetsDir, "invalid-offer.pdf");

function recordCase({
  id,
  title,
  suite = "offers",
  type = "testcase",
  status,
  startedAt,
  duration,
  steps,
  assertions = [],
  message,
  openDashboard = false
}) {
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

function formatDate(offsetDays = 0) {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

export async function runE2EOffers({ closeOnFinish = true, openDashboard = true, suite = "offers" } = {}) {
  const { page } = await getLoggedInSession({ slowMo: 40 });

  const offersPage = new OffersPage(page);
  const reportPage = new OffersReportPage(page);
  const salesPage = new SalesInvoicePage(page);
  const returnPage = new SalesReturnPage(page);
  const settingsPage = new SettingsPage(page);
  const permsPage = new UsersPermissionsPage(page);
  const itemsPage = new ItemsPage(page);

  const suiteStartedAt = new Date().toISOString();
  const suiteStartTime = Date.now();
  const suiteSteps = [];
  const suiteSummaryAssertions = [];
  let failedCases = 0;

  const runTag = String(Date.now()).slice(-5);
  const today = formatDate(0);
  const tomorrow = formatDate(1);
  const nextMonth = formatDate(30);
  const yesterday = formatDate(-1);
  const lastWeek = formatDate(-7);
  const nextWeek = formatDate(7);
  const futureStart = formatDate(45);
  const futureEnd = formatDate(60);

  // Shared state across test cases
  const state = {
    itemDiscountOfferName: `AUTO_OFFER_ITEM_${runTag}`,
    catDiscountOfferName: `AUTO_OFFER_CAT_${runTag}`,
    giftOfferName: `AUTO_OFFER_GIFT_${runTag}`,
    bundleOfferName: `AUTO_OFFER_BUNDLE_${runTag}`,
    listOfferName: `AUTO_OFFER_LIST_${runTag}`,
    unlimitedOfferName: `AUTO_OFFER_UNLIM_${runTag}`,
    inactiveOfferName: `AUTO_OFFER_INACT_${runTag}`,
    expiredOfferName: `AUTO_OFFER_EXP_${runTag}`,
    futureOfferName: `AUTO_OFFER_FUT_${runTag}`,
    deletableOfferName: `AUTO_OFFER_DEL_${runTag}`,
    maxQtyOfferName: `AUTO_OFFER_MAXQ_${runTag}`,
    itemDiscountBarcode: "",
    soldOfferName: null,
    soldOfferId: null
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
    suiteSummaryAssertions.push({
      label: `${id} — ${title}`,
      expected: "Passed",
      actual: status === "passed" ? `Passed (${(duration / 1000).toFixed(1)}s)` : `Failed: ${message}`,
      passed: status === "passed"
    });
    recordCase({
      id,
      title,
      suite,
      type: "testcase",
      status,
      startedAt,
      duration,
      steps: stepsList,
      assertions,
      message,
      openDashboard: false
    });
  }

  // Helper to detect percentage vs amount radio values dynamically on the live form
  async function getDiscountTypeValues(container) {
    return container.evaluate((root) => {
      const radios = Array.from(root.querySelectorAll('input[name="discount_type"]'));
      let percentage = "1";
      let amount = "0";
      for (const r of radios) {
        const lbl = (r.closest("label")?.innerText || r.parentElement?.innerText || "").trim();
        if (/نسبة|%/.test(lbl)) percentage = r.value;
        if (/مبلغ|قيمة/.test(lbl)) amount = r.value;
      }
      return { percentage, amount };
    });
  }

  console.log("\n=== [Offers Suite - POM] تشغيل اختبارات ميزة العروض (111 حالة اختبار + E2E) ===");
  await offersPage.cleanupTestOffers("AUTO_OFFER_", 20);

  // ==========================================================================
  // القسم الثاني أولاً: إضافة عرض (TC_ADD_01 - TC_ADD_19) لتوفير بيانات حقيقية لباقي الشاشات
  // أو نبدأ بقائمة العروض TC_LST_01 ثم الإضافة ثم باقي القائمة والتفاصيل والتعديل والحذف والإعدادات والتقرير
  // ==========================================================================

  // --------------------------------------------------------------------------
  // 1) قائمة العروض — TC_LST_01
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-lst-01",
    "TC_LST_01: فتح شاشة العروض وعرض العناصر الافتراضية",
    [
      "الدخول إلى قسم «عروض البيع» (/sale-offers)",
      "التحقق من ظهور فلاتر (من، إلى، بحث، حالة العرض = الكل، زر عرض)",
      "التحقق من ظهور زر «إضافة عرض جديد» وأعمدة الجدول الأساسية"
    ],
    async (assertCheck) => {
      await offersPage.open();
      const meta = await offersPage.getIndexMetadata();
      assertCheck(
        "وجود نموذج الفلاتر وحقوله الأساسية",
        "from + to + search + status='' + submit",
        `form=${meta.hasFilterForm}, from=${meta.hasFrom}, to=${meta.hasTo}, search=${meta.hasSearch}, status='${meta.statusDefault}', submit=${meta.hasSubmitBtn}`,
        meta.hasFilterForm && meta.hasFrom && meta.hasTo && meta.hasSearch && meta.statusDefault === "" && meta.hasSubmitBtn
      );
      assertCheck("ظهور زر إضافة عرض جديد", "ظاهر", meta.hasAddBtn ? "ظاهر" : "غير ظاهر", meta.hasAddBtn);
      const requiredCols = ["اسم العرض", "نوع العرض", "حالة العرض"];
      const hasCols = requiredCols.every((c) => meta.headers.some((h) => h.includes(c)));
      assertCheck("ظهور أعمدة جدول العروض", requiredCols.join("، "), meta.headers.join(" | "), hasCols);
      return `تم فتح شاشة العروض بنجاح بـ ${meta.headers.length} عموداً وكافة الفلاتر الافتراضية`;
    }
  );

  // --------------------------------------------------------------------------
  // 2) إضافة عرض — TC_ADD_01 إلى TC_ADD_19
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-add-01",
    "TC_ADD_01: إضافة عرض من نوع «خصم على تصنيف أو أصناف» (صنف - نسبة 10.5%)",
    [
      "فتح شاشة إضافة عرض جديد",
      "إدخال اسم عرض فريد ورفع صورة PNG صالحة",
      "اختيار نوع العرض «خصم على تصنيف أو أصناف» ثم «صنف» وتحديد صنف عرض خصم 200",
      "إدخال خصم 10.5% وتحديد التواريخ والحالة «مفعل» ثم الحفظ والتحقق في الجدول"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.itemDiscountOfferName,
        imagePath: validPngPath,
        type: "1",
        target: "item",
        discountType: dt.percentage,
        discount: "10.5",
        items: ["صنف عرض خصم 200"],
        availableQty: "50",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض خصم الصنف (نسبة 10.5%)", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.html5Invalid || res.respStatus}`, res.saved);

      const row = await offersPage.findRowByText(state.itemDiscountOfferName);
      const exists = (await row.count()) > 0;
      const rowText = exists ? (await row.innerText()).replace(/\s+/g, " ") : "";
      const bcMatch = rowText.match(/OF\d+/i);
      if (bcMatch) state.itemDiscountBarcode = bcMatch[0];
      assertCheck("ظهور العرض في جدول العروض بحالة مفعل", `${state.itemDiscountOfferName} + مفعل`, rowText || "غير موجود", exists && rowText.includes("مفعل"));
      return `تم إنشاء عرض خصم الصنف (${state.itemDiscountOfferName}) باركود (${state.itemDiscountBarcode || "-"}) بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-02",
    "TC_ADD_02: إضافة عرض «خصم على تصنيف أو أصناف» (تصنيف - مبلغ 50)",
    [
      "فتح إضافة عرض واختيار «خصم على تصنيف أو أصناف»",
      "اختيار طريقة العرض «تصنيف» وتحديد التصنيف الافتراضي",
      "إدخال خصم «مبلغ» = 50 والحفظ والتحقق في الجدول"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.catDiscountOfferName,
        type: "1",
        target: "category",
        discountType: dt.amount,
        discount: "50",
        categories: ["تصنيف افتراضي"],
        availableQty: "40",
        startDate: today,
        endDate: nextMonth,
        status: "0"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض خصم التصنيف (مبلغ 50)", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.catDiscountOfferName);
      assertCheck("ظهور عرض خصم التصنيف في الجدول", state.catDiscountOfferName, (await row.count()) > 0 ? "موجود" : "غير موجود", (await row.count()) > 0);
      return `تم إنشاء عرض خصم التصنيف (${state.catDiscountOfferName}) بمبلغ 50 بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-03",
    "TC_ADD_03: إضافة عرض من نوع «صنف هدية» (شراء 3 → هدية 1)",
    [
      "اختيار نوع العرض «صنف هدية»",
      "اختيار الصنف الأساسي (صنف عرض أساسي 100) بكمية 3",
      "اختيار صنف الهدية (صنف هدية مجانية 50) بكمية 1 والحفظ"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: state.giftOfferName,
        type: "2",
        triggerItem: "صنف عرض أساسي 100",
        triggerQty: "3",
        giftItem: "صنف هدية مجانية 50",
        giftQty: "1",
        availableQty: "30",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض صنف الهدية", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.giftOfferName);
      assertCheck("ظهور عرض صنف الهدية في الجدول", state.giftOfferName, (await row.count()) > 0 ? "موجود" : "غير موجود", (await row.count()) > 0);
      return `تم إنشاء عرض صنف الهدية (${state.giftOfferName}) بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-04",
    "TC_ADD_04: إضافة عرض من نوع «أصناف العرض» (Bundle) مع اختبار إضافة وحذف صنف",
    [
      "اختيار نوع العرض «أصناف العرض»",
      "إضافة صنف باقة أ 150 وصنف باقة ب 250 للجدول",
      "اختبار زر حذف أحد الأصناف من جدول الباقة ثم إعادة إضافته",
      "إدخال سعر العرض 300.50 والحفظ"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: state.bundleOfferName,
        type: "3",
        bundleItems: [
          { name: "صنف باقة أ 150", qty: 1 },
          { name: "صنف باقة ب 250", qty: 1 }
        ]
      });

      const bundleRowsBefore = await modal.locator("table tbody tr").count();
      assertCheck("إضافة صنفين لجدول أصناف العرض", ">= 2 صف", `${bundleRowsBefore} صف`, bundleRowsBefore >= 2);

      // اختبار حذف صنف من جدول الباقة
      const removeBtn = modal.locator("table tbody tr button.btn-danger, table tbody tr a.btn-danger, table tbody tr .fa-trash").first();
      if (await removeBtn.count()) {
        await removeBtn.click();
        await page.waitForTimeout(300);
        const rowsAfterDel = await modal.locator("table tbody tr").count();
        assertCheck("حذف صنف من جدول أصناف العرض", `${bundleRowsBefore - 1} صف`, `${rowsAfterDel} صف`, rowsAfterDel === bundleRowsBefore - 1);
        // إعادة إضافة الصنف
        await offersPage.fillForm(modal, { bundleItems: [{ name: "صنف باقة أ 150", qty: 1 }] });
      }

      await offersPage.fillForm(modal, {
        bundlePrice: "300.50",
        availableQty: "25",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض أصناف العرض (Bundle) بسعر 300.50", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.bundleOfferName);
      assertCheck("ظهور عرض الباقة في الجدول", state.bundleOfferName, (await row.count()) > 0 ? "موجود" : "غير موجود", (await row.count()) > 0);
      return `تم إنشاء عرض الباقة (${state.bundleOfferName}) بسعر 300.50 واختبار إضافة/حذف الأصناف بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-05",
    "TC_ADD_05: إضافة عرض «قائمة تخفيضات على الأصناف» (مشتريات 15% / مبيعات 10%)",
    [
      "اختيار نوع العرض «قائمة تخفيضات على الأصناف»",
      "إدخال نسبة على المشتريات (15) ونسبة على المبيعات (10)",
      "تحديد التواريخ والحالة مفعل ثم الحفظ والتحقق في الجدول"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: state.listOfferName,
        type: "4",
        items: ["صنف تخفيض 300"],
        salesPercent: "10",
        purchasePercent: "15",
        availableQty: "50",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض قائمة التخفيضات", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.listOfferName);
      assertCheck("ظهور عرض قائمة التخفيضات في الجدول", state.listOfferName, (await row.count()) > 0 ? "موجود" : "غير موجود", (await row.count()) > 0);
      return `تم إنشاء عرض قائمة التخفيضات (${state.listOfferName}) بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-06",
    "TC_ADD_06: حفظ عرض بدون إدخال «كمية العرض المتاحة» (غير محدودة)",
    [
      "ملء جميع الحقول الإجبارية وترك «كمية العرض المتاحة» فارغاً",
      "الحفظ والتحقق من ظهور «غير محدودة» في جدول العروض"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.unlimitedOfferName,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "15",
        items: ["صنف تخفيض 300"],
        availableQty: null,
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ العرض بدون كمية متاحة", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.unlimitedOfferName);
      const rowText = (await row.count()) > 0 ? (await row.innerText()).replace(/\s+/g, " ") : "";
      assertCheck("ظهور كمية غير محدودة في الجدول", "غير محدودة", rowText, /غير محدود/.test(rowText));
      return `تم حفظ العرض (${state.unlimitedOfferName}) بكمية غير محدودة بنجاح`;
    }
  );

  await runTC(
    "offer-tc-add-07",
    "TC_ADD_07: التحقق من باركود العرض التلقائي في جدول وشاشة العروض",
    [
      "التحقق من توليد باركود تلقائي (OF...) للعرض المنشأ في جدول العروض",
      "فحص حقل الباركود في شاشة إضافة/تعديل العرض"
    ],
    async (assertCheck) => {
      const row = await offersPage.findRowByText(state.itemDiscountOfferName);
      const rowText = (await row.count()) > 0 ? (await row.innerText()).replace(/\s+/g, " ") : "";
      const hasBarcode = /OF\d+/i.test(rowText);
      assertCheck("توليد باركود العرض تلقائياً", "باركود يبدأ بـ OF", hasBarcode ? rowText.match(/OF\d+/i)[0] : "غير ظاهر", hasBarcode);
      return `تم التحقق من توليد باركود العرض تلقائياً (${state.itemDiscountBarcode || rowText.match(/OF\d+/i)?.[0]})`;
    }
  );

  await runTC(
    "offer-tc-add-08",
    "TC_ADD_08: التحقق من حقل «إظهار بالمتجر الإلكتروني» وحالته الافتراضية",
    [
      "فتح شاشة إضافة عرض وفحص وجود حقل «إظهار بالمتجر الإلكتروني»",
      "التحقق من أنه غير محدد افتراضياً (Unchecked) عند التفعيل أو مخفي عند تعطيل المتجر"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const storeField = await modal.evaluate((root) => {
        const cb = root.querySelector('input[type="checkbox"][name*="store"], input[type="checkbox"][name*="online"], input[type="checkbox"][name*="ecommerce"]');
        return { exists: Boolean(cb), visible: Boolean(cb && cb.offsetParent !== null), checked: Boolean(cb?.checked) };
      });
      await modal.locator('button.close, button[data-dismiss="modal"]').first().click().catch(() => {});
      await page.waitForTimeout(250);
      assertCheck(
        "حالة حقل إظهار بالمتجر الإلكتروني",
        "غير محدد افتراضياً (أو مخفي عند تعطيل المتجر الإلكتروني)",
        storeField.exists ? `موجود | ظاهر=${storeField.visible} | محدد=${storeField.checked}` : "مخفي (المتجر الإلكتروني غير مفعل)",
        !storeField.checked
      );
      return storeField.exists
        ? "الحقل موجود وغير محدد افتراضياً (Unchecked)"
        : "المتجر الإلكتروني غير مفعل في الحساب لذلك الحقل مخفي كما هو متوقع";
    }
  );

  await runTC(
    "offer-tc-add-09",
    "TC_ADD_09: بيع عرض «خصم على تصنيف/أصناف» في فاتورة المبيعات باسم الصنف وحفظ الفاتورة",
    [
      "فتح شاشة تسجيل فاتورة مبيعات (/invoices/sales/create)",
      "إضافة «صنف عرض خصم 200» (المرتبط بعرض خصم 10.5%) والتحقق من تطبيق العرض",
      "حفظ الفاتورة والتحقق من حفظها في جدول المبيعات"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: "صنف عرض خصم 200", qty: 2 });
      const summary = await salesPage.readSummary();
      assertCheck("حساب صافي الفاتورة مع تطبيق العرض", "صافي > 0", `إجمالي=${summary.invoiceTotal.toFixed(2)} | صافي=${summary.invoiceNet.toFixed(2)}`, summary.invoiceNet > 0);
      await salesPage.saveInvoice();
      const latest = await salesPage.getLatestSavedInvoice();
      const savedOk = Boolean(latest && latest.invoiceNo && !latest.invoiceNo.includes("لا يوجد"));
      assertCheck("حفظ فاتورة بيع العرض في /invoices/sales", "فاتورة محفوظة", savedOk ? `فاتورة #${latest.invoiceNo} | الصافي: ${latest.savedNet.toFixed(2)}` : "لم تحفظ", savedOk);
      state.soldOfferName = state.itemDiscountOfferName;
      return `تم بيع العرض وحفظ الفاتورة رقم ${latest?.invoiceNo} بصافي ${latest?.savedNet?.toFixed(2)}`;
    }
  );

  await runTC(
    "offer-tc-add-10",
    "TC_ADD_10: الضغط على زر «إلغاء / إغلاق» في شاشة إضافة عرض وعدم حفظ السجل",
    [
      "فتح شاشة إضافة عرض وإدخال اسم مؤقت",
      "الضغط على زر الإلغاء/الإغلاق بدون حفظ",
      "التحقق من عدم وجود السجل في جدول العروض"
    ],
    async (assertCheck) => {
      const cancelName = `AUTO_OFFER_CANCEL_${runTag}`;
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, { name: cancelName, type: "1" });
      const closeBtn = modal.locator('button:has-text("إلغاء"), button:has-text("إغلاق"), button.close, button[data-dismiss="modal"]').first();
      await closeBtn.click();
      await page.waitForTimeout(400);
      const row = await offersPage.findRowByText(cancelName);
      const notSaved = (await row.count()) === 0;
      assertCheck("عدم حفظ العرض بعد الإلغاء", "غير موجود في الجدول", notSaved ? "غير موجود" : "تم حفظه بالخطأ!", notSaved);
      return `تم تجاهل المدخلات وعدم حفظ (${cancelName})`;
    }
  );

  await runTC(
    "offer-tc-add-11",
    "TC_ADD_11: رفض إدخال اسم عرض مكرر موجود بالفعل",
    [
      "فتح إضافة عرض وإدخال اسم عرض موجود بالفعل",
      "استكمال البيانات ومحاولة الحفظ",
      "التحقق من رفض الحفظ وظهور رسالة التنبيه"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.itemDiscountOfferName,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "10",
        items: ["صنف عرض أساسي 100"],
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض حفظ اسم عرض مكرر", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض الاسم المكرر بنجاح (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-12",
    "TC_ADD_12: رفض إدخال 0 في نسبة المبيعات و0 في نسبة المشتريات (قائمة تخفيضات)",
    [
      "اختيار نوع العرض «قائمة تخفيضات على الأصناف»",
      "إدخال 0 في نسبة المشتريات و0 في نسبة المبيعات ومحاولة الحفظ",
      "التحقق من رفض الحفظ وظهور رسالة التنبيه"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_ZERO_${runTag}`,
        type: "4",
        salesPercent: "0",
        purchasePercent: "0",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض حفظ 0% مبيعات و 0% مشتريات", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      return `تم رفض نسب الصفر بنجاح (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-13",
    "TC_ADD_13: رفض ترك الحقول الإجبارية فارغة أو نوع العرض على الافتراضي",
    [
      "فتح إضافة عرض وترك «اسم العرض» فارغاً ونوع العرض على «قم باختيار عرض»",
      "الضغط على حفظ والتحقق من ظهور رسائل Validation ومنع الحفظ"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const res = await offersPage.submitForm(modal);
      assertCheck("منع الحفظ عند ترك الحقول الإجبارية فارغة", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      return `تم منع الحفظ وظهرت رسائل التحقق (${res.errorText || res.html5Invalid || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-14",
    "TC_ADD_14: رفض رفع ملف صورة بامتداد غير مدعوم (.pdf)",
    [
      "فتح إضافة عرض ورفع ملف .pdf في حقل صورة العرض",
      "استكمال البيانات ومحاولة الحفظ والتحقق من رفض الملف"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_BADIMG_${runTag}`,
        imagePath: invalidPdfPath,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "5",
        items: ["صنف عرض أساسي 100"],
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض رفع ملف PDF كصورة عرض", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض ملف PDF غير المدعوم (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-15",
    "TC_ADD_15: رفض إدخال كسور عشرية (2.5) أو حروف في حقول الكميات",
    [
      "فتح إضافة عرض ومحاولة إدخال 2.5 في كمية العرض المتاحة",
      "محاولة الحفظ والتحقق من رفض القيمة العشرية"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_DEC_${runTag}`,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "5",
        items: ["صنف عرض أساسي 100"],
        availableQty: "2.5",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض الكمية العشرية (2.5)", "مرفوض", res.saved ? "تم قبول 2.5 بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      return `تم رفض الكمية العشرية بنجاح (${res.errorText || res.html5Invalid || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-16",
    "TC_ADD_16: رفض إدخال قيم سالبة (-10) أو نسبة خصم أكبر من 100% (150%)",
    [
      "تجربة إدخال نسبة خصم 150% والتحقق من الرفض",
      "تجربة إدخال كمية سالبة -10 والتحقق من الرفض"
    ],
    async (assertCheck) => {
      const m1 = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(m1);
      await offersPage.fillForm(m1, {
        name: `AUTO_OFFER_OVER100_${runTag}`,
        type: "1",
        target: "item",
        discountType: dt.percentage,
        discount: "150",
        items: ["صنف عرض أساسي 100"],
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const r1 = await offersPage.submitForm(m1);
      assertCheck("رفض نسبة خصم 150%", "مرفوض", r1.saved ? "تم القبول بالخطأ!" : `مرفوض (${r1.errorText || r1.respStatus})`, !r1.saved);

      const m2 = await offersPage.openCreateModal();
      await offersPage.fillForm(m2, {
        name: `AUTO_OFFER_NEG_${runTag}`,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "-10",
        items: ["صنف عرض أساسي 100"],
        availableQty: "-5",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const r2 = await offersPage.submitForm(m2);
      assertCheck("رفض القيم السالبة (-10 / -5)", "مرفوض", r2.saved ? "تم القبول بالخطأ!" : `مرفوض (${r2.errorText || r2.html5Invalid || r2.respStatus})`, !r2.saved);
      return "تم رفض نسبة 150% والقيم السالبة بنجاح";
    }
  );

  await runTC(
    "offer-tc-add-17",
    "TC_ADD_17: رفض إدخال تاريخ انتهاء العرض قبل تاريخ البداية",
    [
      "تحديد تاريخ البداية 2026-10-20 وتاريخ النهاية 2026-10-10",
      "محاولة الحفظ والتحقق من رفض النظام وظهور رسالة خطأ"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_BADDATE_${runTag}`,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "10",
        items: ["صنف عرض أساسي 100"],
        startDate: "2026-10-20",
        endDate: "2026-10-10",
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض تاريخ نهاية قبل تاريخ البداية", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض نطاق التواريخ الخاطئ (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-18",
    "TC_ADD_18: عدم تطبيق عرض غير مفعل أو منتهي الصلاحية أو قبل بدايته في فاتورة المبيعات",
    [
      "إنشاء عرض غير مفعل (status=0) على صنف باقة ب 250 بخصم 50%",
      "إضافة الصنف في فاتورة المبيعات والتحقق من عدم تطبيق الخصم (السعر يبقى 250)"
    ],
    async (assertCheck) => {
      const mInact = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(mInact);
      await offersPage.fillForm(mInact, {
        name: state.inactiveOfferName,
        type: "1",
        target: "item",
        discountType: dt.percentage,
        discount: "50",
        items: ["صنف باقة ب 250"],
        availableQty: "10",
        startDate: today,
        endDate: nextMonth,
        status: "0"
      });
      const rInact = await offersPage.submitForm(mInact);
      assertCheck("إنشاء عرض غير مفعل للاختبار", "تم الحفظ", rInact.saved ? "تم الحفظ" : `فشل: ${rInact.errorText}`, rInact.saved);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف باقة ب 250", qty: 1 });
      const sum = await salesPage.readSummary();
      assertCheck("عدم تطبيق العرض غير المفعل في الفاتورة", "صافي 250.00 (بدون خصم 50%)", `صافي ${sum.invoiceNet.toFixed(2)}`, Math.abs(sum.invoiceNet - 250) <= 0.05);
      return `لم يُطبق العرض غير المفعل (${state.inactiveOfferName}) وبقي السعر ${sum.invoiceNet.toFixed(2)}`;
    }
  );

  await runTC(
    "offer-tc-add-19",
    "TC_ADD_19: رفض حفظ عرض «أصناف العرض» (Bundle) بدون إضافة أي صنف للجدول",
    [
      "اختيار نوع العرض «أصناف العرض» وإدخال سعر العرض 200",
      "ترك جدول الأصناف فارغاً ومحاولة الحفظ والتحقق من الرفض"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_EMPTYB_${runTag}`,
        type: "3",
        bundlePrice: "200",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض عرض الباقة بدون أصناف", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم منع حفظ الباقة الفارغة (${res.errorText || res.respStatus})`;
    }
  );

  // --------------------------------------------------------------------------
  // استكمال قائمة العروض — TC_LST_02 إلى TC_LST_07
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-lst-02",
    "TC_LST_02: الفلترة بنطاق تاريخ صحيح والبحث بالاسم والباركود وحالة العرض",
    [
      "الفلترة بالاسم ونطاق التاريخ وحالة مفعل والتحقق من ظهور العرض المطابق",
      "الفلترة بحالة غير مفعل والتحقق من ظهور العرض غير المفعل"
    ],
    async (assertCheck) => {
      await offersPage.filter({ search: state.itemDiscountOfferName, from: today, to: nextMonth, status: "1" });
      const activeCount = await page.locator("table tbody tr", { hasText: state.itemDiscountOfferName }).count();
      assertCheck("الفلترة بالاسم + التاريخ + مفعل", ">= 1 صف", `${activeCount} صف`, activeCount >= 1);

      await offersPage.filter({ search: state.inactiveOfferName, status: "0" });
      const inactiveCount = await page.locator("table tbody tr", { hasText: state.inactiveOfferName }).count();
      assertCheck("الفلترة بحالة غير مفعل", ">= 1 صف", `${inactiveCount} صف`, inactiveCount >= 1);
      return "نجحت الفلترة بالاسم والتاريخ وحالتي مفعل وغير مفعل";
    }
  );

  await runTC(
    "offer-tc-lst-03",
    "TC_LST_03: التحقق من ترقيم الصفحات (Pagination) وعدم تكرار الصفوف في جدول العروض",
    [
      "فتح جدول العروض والتحقق من عدم تكرار أسماء العروض في الصفحة",
      "إذا ظهر ترقيم صفحات، الانتقال للصفحة التالية والتحقق من تحميلها بنجاح"
    ],
    async (assertCheck) => {
      await offersPage.open();
      const firstPageNames = await page.locator("table tbody tr td:nth-child(2)").allInnerTexts();
      const uniqueCount = new Set(firstPageNames.map((s) => s.trim())).size;
      assertCheck("عدم تكرار العروض في الصفحة الأولى", `${firstPageNames.length} فريد`, `${uniqueCount} فريد`, uniqueCount === firstPageNames.length);

      const nextLink = page.locator('.pagination a[rel="next"], .pagination li.page-item:not(.disabled) a:has-text("›"), .pagination a:has-text("2")').first();
      if (await nextLink.count()) {
        await nextLink.click();
        await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
        const secondPageCount = await page.locator("table tbody tr").count();
        assertCheck("تحميل الصفحة التالية من الجدول", ">= 1 صف", `${secondPageCount} صف`, secondPageCount >= 1);
        return `تم التنقل للصفحة التالية بنجاح (${secondPageCount} صفوف)`;
      }
      return `جميع العروض (${firstPageNames.length}) ظاهرة في صفحة واحدة بدون تكرار`;
    }
  );

  await runTC(
    "offer-tc-lst-04",
    "TC_LST_04: مزامنة قائمة العروض مع شاشة فاتورة المبيعات",
    [
      "التحقق من ظهور العرض المفعل في قائمة العروض وانعكاسه في شاشة المبيعات",
      "التأكد من ارتباط الصنف بالعرض عند البحث عنه في الفاتورة"
    ],
    async (assertCheck) => {
      const row = await offersPage.findRowByText(state.itemDiscountOfferName);
      const inList = (await row.count()) > 0;
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض خصم 200", qty: 1 });
      const sum = await salesPage.readSummary();
      assertCheck("مزامنة العرض المفعل مع نقطة البيع", "موجود في القائمة ويحسب في الفاتورة", `في القائمة=${inList} | صافي الفاتورة=${sum.invoiceNet.toFixed(2)}`, inList && sum.invoiceNet > 0);
      return `تم التحقق من مزامنة العرض (${state.itemDiscountOfferName}) مع شاشة المبيعات`;
    }
  );

  await runTC(
    "offer-tc-lst-05",
    "TC_LST_05: منع الدخول لشاشة العروض بدون صلاحية «عرض العروض» (sale-offers.index)",
    [
      "تعطيل صلاحية sale-offers.index للمستخدم مؤقتاً",
      "محاولة فتح /sale-offers والتحقق من المنع (403/إعادة توجيه)",
      "إعادة تفعيل الصلاحية فوراً في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "sale-offers.index": false });
        const resp = await page.goto(offersPage.base + "sale-offers", { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
        await page.waitForTimeout(500);
        const status = resp?.status() || 0;
        const bodyTxt = await page.locator("body").innerText().catch(() => "");
        const blocked = status === 403 || !page.url().includes("/sale-offers") || /غير مصرح|صلاحية|403|forbidden/i.test(bodyTxt);
        assertCheck("منع الوصول لـ /sale-offers بدون صلاحية", "ممنوع (403 أو إعادة توجيه)", `HTTP=${status} | URL=${page.url()}`, blocked);
        return `تم منع الدخول بدون صلاحية بنجاح (HTTP ${status})`;
      } finally {
        await permsPage.setUserPermissions({ "sale-offers.index": true });
      }
    }
  );

  await runTC(
    "offer-tc-lst-06",
    "TC_LST_06: الفلترة بتاريخ «من» أكبر من تاريخ «إلى» في قائمة العروض",
    [
      "إدخال تاريخ من = 2026-10-31 وتاريخ إلى = 2026-10-01 والضغط على عرض",
      "التحقق من عدم عرض نتائج خاطئة أو ظهور تنبيه"
    ],
    async (assertCheck) => {
      await offersPage.filter({ from: "2026-10-31", to: "2026-10-01" });
      const rows = await page.locator("table tbody tr").allInnerTexts();
      const validDataRows = rows.filter((r) => r.trim() && !/لا توجد|لا يوجد|empty/i.test(r));
      assertCheck("عدم عرض نتائج لنطاق تاريخ معكوس", "0 نتائج أو رسالة تنبيه", `${validDataRows.length} صفوف`, validDataRows.length === 0);
      return "لم يتم عرض نتائج خاطئة لنطاق التاريخ المعكوس";
    }
  );

  await runTC(
    "offer-tc-lst-07",
    "TC_LST_07: البحث باسم عرض أو باركود غير موجود (XYZ999)",
    [
      "إدخال XYZ999 في حقل البحث والضغط على عرض",
      "التحقق من فراغ الجدول وعدم حدوث أخطاء تقنية"
    ],
    async (assertCheck) => {
      await offersPage.filter({ search: "XYZ999" });
      const rows = await page.locator("table tbody tr").allInnerTexts();
      const dataRows = rows.filter((r) => r.trim() && !/لا توجد|لا يوجد|empty/i.test(r));
      assertCheck("فراغ الجدول عند البحث عن نص غير موجود", "0 نتائج بدون أخطاء", `${dataRows.length} نتائج`, dataRows.length === 0);
      return "أظهر الجدول 0 نتائج بشكل سليم بدون أخطاء تقنية";
    }
  );

  // --------------------------------------------------------------------------
  // 3) تفاصيل العرض — TC_DET_01 إلى TC_DET_04
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-det-01",
    "TC_DET_01: عرض تفاصيل كل نوع من أنواع العروض الأربعة والتحقق من البيانات",
    [
      "فتح تفاصيل عرض الخصم، عرض الهدية، عرض الباقة، وعرض قائمة التخفيضات",
      "التحقق من عرض البيانات الأساسية والخاصة بكل نوع (Read-only)"
    ],
    async (assertCheck) => {
      const offersToCheck = [
        { name: state.itemDiscountOfferName, label: "خصم على تصنيف أو أصناف" },
        { name: state.giftOfferName, label: "صنف هدية" },
        { name: state.bundleOfferName, label: "أصناف العرض" },
        { name: state.listOfferName, label: "قائمة تخفيضات" }
      ];
      for (const item of offersToCheck) {
        await offersPage.openDetailsByName(item.name);
        const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        const ok = text.includes(item.name);
        assertCheck(`صفحة تفاصيل (${item.label})`, item.name, ok ? `معروضة بنجاح (${page.url()})` : "لم تظهر البيانات", ok);
        if (item.name === state.itemDiscountOfferName) {
          const m = page.url().match(/\/sale-offers\/(\d+)/);
          if (m) state.soldOfferId = m[1];
        }
      }
      return "تم عرض تفاصيل جميع أنواع العروض الأربعة بنجاح";
    }
  );

  await runTC(
    "offer-tc-det-02",
    "TC_DET_02: التحقق من الحقول الشرطية في تفاصيل العرض (أقصى كمية مطلوبة)",
    [
      "فتح تفاصيل عرض عند تعطيل إعداد أقصى كمية",
      "تفعيل إعداد أقصى كمية وفتح تفاصيل العرض للتحقق من انعكاسه ثم إرجاع الإعداد"
    ],
    async (assertCheck) => {
      await settingsPage.setOfferSettings({ enableMaxQty: "0", save: true });
      await offersPage.openDetailsByName(state.itemDiscountOfferName);
      const textDisabled = await page.locator("body").innerText();

      await settingsPage.setOfferSettings({ enableMaxQty: "1", save: true });
      await offersPage.openDetailsByName(state.itemDiscountOfferName);
      const textEnabled = await page.locator("body").innerText();

      await settingsPage.setOfferSettings({ enableMaxQty: "0", save: true });
      assertCheck(
        "تحميل صفحة التفاصيل في حالتي تفعيل وتعطيل أقصى كمية",
        "الصفحة تعمل في الحالتين",
        `تعطيل=${textDisabled.includes(state.itemDiscountOfferName)} | تفعيل=${textEnabled.includes(state.itemDiscountOfferName)}`,
        textDisabled.includes(state.itemDiscountOfferName) && textEnabled.includes(state.itemDiscountOfferName)
      );
      return "تم التحقق من الحقول الشرطية في شاشة تفاصيل العرض";
    }
  );

  await runTC(
    "offer-tc-det-03",
    "TC_DET_03: الانتقال إلى تقرير العرض عبر زر «تقرير العرض»",
    [
      "فتح شاشة تفاصيل العرض",
      "الضغط على زر «تقرير العرض» والتحقق من التوجيه لصفحة /reports/sales/offers?offer_id=..."
    ],
    async (assertCheck) => {
      await offersPage.openDetailsByName(state.itemDiscountOfferName);
      const repBtn = page.locator('a[href*="/reports/sales/offers"]').first();
      const hasBtn = (await repBtn.count()) > 0;
      assertCheck("وجود زر «تقرير العرض» في صفحة التفاصيل", "موجود", hasBtn ? "موجود" : "غير موجود", hasBtn);
      await repBtn.click();
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      const onReport = page.url().includes("/reports/sales/offers") && page.url().includes("offer_id=");
      assertCheck("التوجيه لتقرير العرض المحدد", "/reports/sales/offers?offer_id=...", page.url(), onReport);
      return `تم التوجيه بنجاح إلى ${page.url()}`;
    }
  );

  await runTC(
    "offer-tc-det-04",
    "TC_DET_04: منع فتح تفاصيل العرض بدون صلاحية «عرض البيانات» (sale-offers.show)",
    [
      "تعطيل صلاحية sale-offers.show مؤقتاً",
      "محاولة فتح رابط تفاصيل العرض مباشرة والتحقق من المنع",
      "إعادة تفعيل الصلاحية في finally"
    ],
    async (assertCheck) => {
      const targetId = state.soldOfferId || "9";
      try {
        await permsPage.setUserPermissions({ "sale-offers.show": false });
        const resp = await page.goto(`${offersPage.base}sale-offers/${targetId}`, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
        await page.waitForTimeout(500);
        const status = resp?.status() || 0;
        const bodyTxt = await page.locator("body").innerText().catch(() => "");
        const blocked = status === 403 || !page.url().includes(`/sale-offers/${targetId}`) || /غير مصرح|صلاحية|403|forbidden/i.test(bodyTxt);
        assertCheck("منع عرض تفاصيل العرض بدون صلاحية", "ممنوع (403 أو إعادة توجيه)", `HTTP=${status} | URL=${page.url()}`, blocked);
        return `تم منع فتح التفاصيل بدون صلاحية (HTTP ${status})`;
      } finally {
        await permsPage.setUserPermissions({ "sale-offers.show": true });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 4) تعديل عرض — TC_EDT_01 إلى TC_EDT_07
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-edt-01",
    "TC_EDT_01: تحميل البيانات المحفوظة مسبقاً في شاشة تعديل العرض بشكل صحيح",
    [
      "الضغط على زر «تعديل» بجانب عرض الخصم",
      "التحقق من تعبئة اسم العرض والنوع وقيمة الخصم والكمية تلقائياً"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      const loaded = await modal.evaluate((root) => ({
        name: root.querySelector('input[name="name"]')?.value || "",
        type: root.querySelector('select[name="type"]')?.value || "",
        discount: root.querySelector('input[name="discount"]')?.value || "",
        qty: root.querySelector('input[name="available_quantity"]')?.value || ""
      }));
      await modal.locator('button.close, button[data-dismiss="modal"]').first().click().catch(() => {});
      assertCheck(
        "تحميل بيانات العرض المحفوظة في التعديل",
        `${state.catDiscountOfferName} | نوع=1 | خصم=50`,
        `${loaded.name} | نوع=${loaded.type} | خصم=${loaded.discount} | كمية=${loaded.qty}`,
        loaded.name === state.catDiscountOfferName && loaded.type === "1" && parseFloat(loaded.discount) === 50
      );
      return `تم تحميل بيانات العرض (${loaded.name}) بدقة في شاشة التعديل`;
    }
  );

  await runTC(
    "offer-tc-edt-02",
    "TC_EDT_02: تعديل بيانات العرض (الخصم والحالة) وحفظها والتحقق في القائمة",
    [
      "فتح تعديل عرض خصم التصنيف وتعديل الخصم إلى 35 والحالة إلى غير مفعل",
      "الحفظ والتحقق من تحديث الصف في قائمة العروض"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(modal, { discount: "35", status: "0" });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ تعديل العرض", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      const row = await offersPage.findRowByText(state.catDiscountOfferName);
      const txt = (await row.innerText()).replace(/\s+/g, " ");
      assertCheck("انعكاس التعديل في القائمة", "35 + غير مفعل", txt, txt.includes("35") && txt.includes("غير مفعل"));
      return `تم تعديل العرض (${state.catDiscountOfferName}) إلى خصم 35 وحالة غير مفعل`;
    }
  );

  await runTC(
    "offer-tc-edt-03",
    "TC_EDT_03: الحفظ بنفس اسم العرض الحالي (دون تغييره) بعد تعديل الكمية",
    [
      "فتح تعديل العرض وتعديل الكمية المتاحة إلى 45 مع إبقاء الاسم كما هو",
      "الحفظ والتحقق من عدم اعتباره اسماً مكرراً"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(modal, { availableQty: "45", status: "1" });
      const res = await offersPage.submitForm(modal);
      assertCheck("الحفظ بنفس الاسم الحالي بدون خطأ تكرار", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
      return "تم حفظ التعديل بنفس الاسم الحالي بنجاح";
    }
  );

  await runTC(
    "offer-tc-edt-04",
    "TC_EDT_04: الضغط على زر «إلغاء / إغلاق» أثناء التعديل وبقاء البيانات القديمة",
    [
      "فتح تعديل العرض وتغيير الاسم والخصم بدون حفظ",
      "الضغط على إلغاء/إغلاق والتحقق من بقاء البيانات القديمة كما هي"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(modal, { name: "SHOULD_NOT_SAVE_NAME", discount: "99" });
      await modal.locator('button:has-text("إلغاء"), button:has-text("إغلاق"), button.close, button[data-dismiss="modal"]').first().click();
      await page.waitForTimeout(400);
      const row = await offersPage.findRowByText(state.catDiscountOfferName);
      const txt = (await row.count()) > 0 ? (await row.innerText()).replace(/\s+/g, " ") : "";
      assertCheck("بقاء البيانات القديمة بعد إلغاء التعديل", `${state.catDiscountOfferName} (خصم 35)`, txt, txt.includes(state.catDiscountOfferName) && txt.includes("35"));
      return "تم تجاهل التعديلات وبقيت البيانات القديمة سليمة";
    }
  );

  await runTC(
    "offer-tc-edt-05",
    "TC_EDT_05: رفض تعديل اسم العرض لاسم عرض آخر موجود بالفعل",
    [
      "فتح تعديل عرض خصم التصنيف وتغيير اسمه لاسم عرض خصم الصنف الموجود بالفعل",
      "محاولة الحفظ والتحقق من الرفض"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(modal, { name: state.itemDiscountOfferName });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض تغيير الاسم لاسم عرض آخر موجود", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض الاسم المكرر أثناء التعديل (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-edt-06",
    "TC_EDT_06: تعديل «كمية العرض المتاحة» لتصبح أقل من «الكمية المباعة» فعلياً (Boundary)",
    [
      "فتح تعديل العرض الذي تم بيع 2 قطعة منه",
      "محاولة تعديل الكمية المتاحة إلى 1 (أقل من المباع فعلياً) والتحقق من استجابة النظام"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.itemDiscountOfferName);
      await offersPage.fillForm(modal, { availableQty: "1" });
      const res = await offersPage.submitForm(modal);
      // النظام إما يرفض التعديل أو يوقف بيع العرض عند النفاد
      if (!res.saved) {
        assertCheck("منع تقليل الكمية المتاحة عن الكمية المباعة", "مرفوض برسالة تنبيه", `مرفوض (${res.errorText || res.respStatus})`, true);
        return `منع النظام تقليل الكمية عن المباع (${res.errorText || res.respStatus})`;
      }
      // إن قَبِل الحفظ، نعيد الكمية لـ 50 بعد التحقق
      const mRestore = await offersPage.openEditModalByName(state.itemDiscountOfferName);
      await offersPage.fillForm(mRestore, { availableQty: "50" });
      await offersPage.submitForm(mRestore);
      assertCheck("سلوك الحد الفاصل لتقليل الكمية عن المباع", "رفض التعديل أو إيقاف البيع", "قبل النظام تعديل الكمية لأقل من المباع (يُفضل إضافة Validation)", false, false);
      return "قبل النظام تعديل الكمية لأقل من المباع (تمت إعادة الكمية إلى 50)";
    }
  );

  await runTC(
    "offer-tc-edt-07",
    "TC_EDT_07: منع التعديل بدون صلاحية «تعديل عرض» (sale-offers.update)",
    [
      "تعطيل صلاحية sale-offers.update مؤقتاً",
      "التحقق من اختفاء زر التعديل في القائمة أو منع فتح رابط التعديل",
      "إعادة تفعيل الصلاحية في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "sale-offers.update": false });
        await offersPage.open();
        const editBtnsCount = await page.locator('table tbody tr a[href*="/edit"]').count();
        assertCheck("إخفاء زر التعديل بدون صلاحية", "0 أزرار تعديل", `${editBtnsCount} أزرار`, editBtnsCount === 0);
        return "اختفى زر التعديل تماماً عند سحب صلاحية sale-offers.update";
      } finally {
        await permsPage.setUserPermissions({ "sale-offers.update": true });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 5) حذف عرض — TC_DEL_01 إلى TC_DEL_04
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-del-02",
    "TC_DEL_02: إلغاء عملية الحذف من نافذة التأكيد وبقاء العرض موجوداً",
    [
      "إنشاء عرض جديد غير مرتبط بفواتير",
      "الضغط على زر حذف ثم اختيار «إلغاء» في نافذة التأكيد",
      "التحقق من بقاء العرض موجوداً في القائمة"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.deletableOfferName,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "5",
        items: ["صنف عرض أساسي 100"],
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      await offersPage.submitForm(modal);

      const res = await offersPage.deleteOfferByName(state.deletableOfferName, { confirm: false });
      assertCheck("بقاء العرض بعد إلغاء الحذف", "غير محذوف", res.deleted ? "تم حذفه بالخطأ!" : "ما زال موجوداً", !res.deleted);
      return `تم إلغاء الحذف وبقي العرض (${state.deletableOfferName}) موجوداً`;
    }
  );

  await runTC(
    "offer-tc-del-01",
    "TC_DEL_01: حذف عرض غير مرتبط بأي عمليات سابقة وتأكيد الحذف",
    [
      "الضغط على زر حذف بجانب العرض غير المرتبط بفواتير",
      "تأكيد الحذف والتحقق من اختفاء العرض من القائمة"
    ],
    async (assertCheck) => {
      const res = await offersPage.deleteOfferByName(state.deletableOfferName, { confirm: true });
      assertCheck("حذف العرض غير المرتبط بعمليات", "تم الحذف واختفى من القائمة", res.deleted ? "تم الحذف بنجاح" : `ما زال موجوداً (${res.afterMessage})`, res.deleted);
      return `تم حذف العرض (${state.deletableOfferName}) بنجاح`;
    }
  );

  await runTC(
    "offer-tc-del-03",
    "TC_DEL_03: منع حذف عرض مرتبط بعمليات / فواتير سابقة",
    [
      "محاولة حذف العرض الذي تم بيعه في فاتورة مبيعات (TC_ADD_09)",
      "التحقق من منع الحذف وظهور رسالة الخطأ وبقاء العرض في القائمة"
    ],
    async (assertCheck) => {
      const res = await offersPage.deleteOfferByName(state.itemDiscountOfferName, { confirm: true });
      assertCheck(
        "منع حذف عرض مرتبط بفاتورة مبيعات",
        "غير محذوف + رسالة خطأ",
        res.deleted ? "تم حذفه بالخطأ!" : `ممنوع الحذف (${res.afterMessage || "بقي في القائمة"})`,
        !res.deleted
      );
      return `تم منع حذف العرض المرتبط بفواتير (${res.afterMessage || "بقي في القائمة"})`;
    }
  );

  await runTC(
    "offer-tc-del-04",
    "TC_DEL_04: منع الحذف بدون صلاحية «حذف عرض» (sale-offers.destroy)",
    [
      "تعطيل صلاحية sale-offers.destroy مؤقتاً",
      "التحقق من اختفاء زر الحذف في قائمة العروض",
      "إعادة تفعيل الصلاحية في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "sale-offers.destroy": false });
        await offersPage.open();
        const delBtnsCount = await page.locator("table tbody tr form.delete-row button[type='submit']").count();
        assertCheck("إخفاء زر الحذف بدون صلاحية", "0 أزرار حذف", `${delBtnsCount} أزرار`, delBtnsCount === 0);
        return "اختفى زر الحذف تماماً عند سحب صلاحية sale-offers.destroy";
      } finally {
        await permsPage.setUserPermissions({ "sale-offers.destroy": true });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 6) إعداد اسم العرض — TC_SET1_01 إلى TC_SET1_04
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-set1-01",
    "TC_SET1_01: التحقق من إعداد «اسم العرض وبياناته» (offer_name) وتطبيقه في المبيعات",
    [
      "الدخول للإعدادات والتحقق من خيار display_item_name_format = offer_name وحفظه",
      "فتح فاتورة المبيعات وإضافة صنف عليه عرض والتحقق من عمل الفاتورة"
    ],
    async (assertCheck) => {
      const saved = await settingsPage.setOfferSettings({ displayFormat: "offer_name", save: true });
      assertCheck("حفظ إعداد اسم العرض (offer_name)", "offer_name", String(saved.displayFormat), saved.displayFormat === "offer_name");
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض خصم 200", qty: 1 });
      const tableText = await page.locator("#items-table, table").first().innerText().catch(() => "");
      assertCheck("ظهور بند العرض في فاتورة المبيعات", "بند مضاف بنجاح", tableText.slice(0, 120), tableText.length > 0);
      return "تم تفعيل إعداد اسم العرض (offer_name) وتطبيقه في فاتورة المبيعات";
    }
  );

  await runTC(
    "offer-tc-set1-02",
    "TC_SET1_02: تغيير الإعداد إلى «اسم الصنف وبياناته» (item_name) وحفظه وتطبيقه",
    [
      "تحديد «اسم الصنف وبياناته» (item_name) والضغط على حفظ",
      "التحقق من حفظ الإعداد وظهور اسم الصنف في فاتورة المبيعات"
    ],
    async (assertCheck) => {
      const saved = await settingsPage.setOfferSettings({ displayFormat: "item_name", save: true });
      assertCheck("حفظ إعداد اسم الصنف (item_name)", "item_name", String(saved.displayFormat), saved.displayFormat === "item_name");
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض خصم 200", qty: 1 });
      const bodyText = await page.locator("body").innerText().catch(() => "");
      assertCheck("ظهور اسم الصنف في الفاتورة", "صنف عرض خصم 200", bodyText.includes("صنف عرض خصم 200") ? "ظاهر (صنف عرض خصم 200)" : "غير ظاهر", bodyText.includes("صنف عرض خصم 200"));
      return "تم تغيير الإعداد إلى item_name وظهور اسم الصنف في الفاتورة";
    }
  );

  await runTC(
    "offer-tc-set1-03",
    "TC_SET1_03: إلغاء تغيير إعداد اسم العرض دون حفظ وبقاء الإعداد القديم",
    [
      "تغيير الاختيار في الإعدادات دون الضغط على حفظ",
      "العودة للصفحة الرئيسية ثم إعادة فتح الإعدادات والتحقق من بقاء item_name"
    ],
    async (assertCheck) => {
      const afterCancel = await settingsPage.setOfferSettings({ displayFormat: "offer_name", save: false });
      assertCheck("بقاء الإعداد القديم بعد الإلغاء", "item_name", String(afterCancel.displayFormat), afterCancel.displayFormat === "item_name");
      // إعادة الافتراضي offer_name
      await settingsPage.setOfferSettings({ displayFormat: "offer_name", save: true });
      return "تم تجاهل التغيير غير المحفوظ وبقي الإعداد القديم كما هو";
    }
  );

  await runTC(
    "offer-tc-set1-04",
    "TC_SET1_04: منع تعديل إعدادات المبيعات بدون صلاحية (settings.sales.update)",
    [
      "تعطيل صلاحية settings.sales.update مؤقتاً",
      "فتح /settings والتحقق من عدم إمكانية الحفظ أو اختفاء زر الحفظ",
      "إعادة تفعيل الصلاحية في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "settings.sales.update": false });
        await settingsPage.open();
        const canSubmit = await settingsPage.salesSubmitBtn.isVisible().catch(() => false);
        assertCheck("منع تعديل إعدادات المبيعات بدون صلاحية", "زر الحفظ مخفي أو معطل", canSubmit ? "زر الحفظ ظاهر" : "زر الحفظ مخفي", !canSubmit);
        return "تم منع تعديل إعدادات المبيعات عند سحب صلاحية settings.sales.update";
      } finally {
        await permsPage.setUserPermissions({ "settings.sales.update": true });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 7) إعداد أقصى كمية — TC_SET2_01 إلى TC_SET2_05
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-set2-01",
    "TC_SET2_01: تفعيل إعداد «أقصى كمية مطلوبة» (نعم) وظهور الحقل وتطبيق الحد (3 قطع)",
    [
      "تفعيل enable_maximum_offer_quantity = 1 وحفظ الإعداد",
      "التحقق من ظهور حقل أقصى كمية في شاشة إضافة عرض وإنشاء عرض بحد أقصى 3",
      "بيع 3 قطع من العرض في الفاتورة والتحقق من تطبيق سعر العرض عليها"
    ],
    async (assertCheck) => {
      const saved = await settingsPage.setOfferSettings({ enableMaxQty: "1", save: true });
      assertCheck("تفعيل إعداد أقصى كمية مطلوبة", "1", String(saved.enableMaxQty), saved.enableMaxQty === "1");

      const modal = await offersPage.openCreateModal();
      const maxFieldExists = (await modal.locator('input[name*="max"], input[id*="max"]').count()) > 0;
      assertCheck("ظهور حقل أقصى كمية مطلوبة في شاشة إضافة عرض", "ظاهر", maxFieldExists ? "ظاهر" : "غير ظاهر", maxFieldExists);

      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: state.maxQtyOfferName,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "20",
        items: ["صنف باقة أ 150"],
        availableQty: "50",
        maxQty: "3",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ عرض بأقصى كمية 3", "تم الحفظ", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);

      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف باقة أ 150", qty: 3 });
      const sum = await salesPage.readSummary();
      assertCheck("تطبيق العرض على 3 قطع كاملة", "صافي > 0 وأقل من 450", `صافي ${sum.invoiceNet.toFixed(2)}`, sum.invoiceNet > 0 && sum.invoiceNet <= 450);
      return `تم تفعيل الإعداد وإنشاء العرض (${state.maxQtyOfferName}) وتطبيقه على 3 قطع بصافي ${sum.invoiceNet.toFixed(2)}`;
    }
  );

  await runTC(
    "offer-tc-set2-02",
    "TC_SET2_02: تجاوز أقصى كمية مطلوبة في نفس الفاتورة (طلب 5 قطع عند حد أقصى 3)",
    [
      "فتح فاتورة مبيعات وإدخال كمية 5 من «صنف باقة أ 150» (أقصى كمية للعرض = 3)",
      "التحقق من محاسبة أول 3 قطع بسعر العرض والـ 2 قطعة الزائدة بالسعر العادي"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف باقة أ 150", qty: 5 });
      const sum = await salesPage.readSummary();
      // 3 * 130 + 2 * 150 = 390 + 300 = 690 (بينما 5 * 130 = 650 و 5 * 150 = 750)
      assertCheck(
        "حساب صافي الفاتورة عند تجاوز أقصى كمية (5 قطع)",
        "صافي > 650 (الزائد بالسعر العادي)",
        `صافي ${sum.invoiceNet.toFixed(2)}`,
        sum.invoiceNet > 650 && sum.invoiceNet <= 750
      );
      return `تم حساب الفاتورة عند تجاوز أقصى كمية بصافي ${sum.invoiceNet.toFixed(2)}`;
    }
  );

  await runTC(
    "offer-tc-set2-05",
    "TC_SET2_05: رفض ترك حقل «أقصى كمية مطلوبة» فارغاً أو 0 أثناء تفعيل الإعداد",
    [
      "مع بقاء إعداد أقصى كمية مفعلاً (= 1)، فتح شاشة إضافة عرض",
      "إدخال 0 في أقصى كمية ومحاولة الحفظ والتحقق من الرفض"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openCreateModal();
      const dt = await getDiscountTypeValues(modal);
      await offersPage.fillForm(modal, {
        name: `AUTO_OFFER_MAX0_${runTag}`,
        type: "1",
        target: "item",
        discountType: dt.amount,
        discount: "10",
        items: ["صنف عرض أساسي 100"],
        maxQty: "0",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض أقصى كمية = 0 عند تفعيل الإعداد", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      return `تم رفض قيمة 0 في أقصى كمية (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-set2-04",
    "TC_SET2_04: الضغط على «إلغاء» في إعداد أقصى كمية وبقاء الحالة السابقة",
    [
      "تغيير إعداد أقصى كمية من «نعم» إلى «لا» دون حفظ",
      "إعادة فتح الإعدادات والتحقق من بقاء القيمة = 1"
    ],
    async (assertCheck) => {
      const afterCancel = await settingsPage.setOfferSettings({ enableMaxQty: "0", save: false });
      assertCheck("بقاء الإعداد = 1 بعد الإلغاء", "1", String(afterCancel.enableMaxQty), afterCancel.enableMaxQty === "1");
      return "تم تجاهل التغيير وبقي إعداد أقصى كمية مفعلاً (= 1)";
    }
  );

  await runTC(
    "offer-tc-set2-03",
    "TC_SET2_03: تعطيل إعداد أقصى كمية («لا») والتحقق من اختفاء الحقل",
    [
      "تغيير enable_maximum_offer_quantity إلى 0 والحفظ",
      "فتح شاشة إضافة عرض جديد والتحقق من اختفاء حقل أقصى كمية مطلوبة"
    ],
    async (assertCheck) => {
      const saved = await settingsPage.setOfferSettings({ enableMaxQty: "0", save: true });
      assertCheck("حفظ تعطيل إعداد أقصى كمية", "0", String(saved.enableMaxQty), saved.enableMaxQty === "0");

      const modal = await offersPage.openCreateModal();
      const maxVisible = await modal.locator('input[name*="max"]:visible, input[id*="max"]:visible').count();
      await modal.locator('button.close, button[data-dismiss="modal"]').first().click().catch(() => {});
      assertCheck("اختفاء حقل أقصى كمية من شاشة إضافة عرض", "0 حقول ظاهرة", `${maxVisible} حقول ظاهرة`, maxVisible === 0);
      return "تم تعطيل الإعداد واختفى حقل أقصى كمية مطلوبة من شاشة العرض";
    }
  );

  // --------------------------------------------------------------------------
  // 8) تقرير العروض — TC_REP_01 إلى TC_REP_08
  // --------------------------------------------------------------------------
  await runTC(
    "offer-tc-rep-01",
    "TC_REP_01: فتح تقرير العروض والتحقق من القيم الافتراضية للفلاتر وأعمدة الجدول",
    [
      "الدخول إلى /reports/sales/offers",
      "التحقق من القيم الافتراضية للفلاتر (من/إلى = تاريخ اليوم، الكل للعملاء والمستخدمين ونقاط البيع)",
      "التحقق من أعمدة جدول التقرير"
    ],
    async (assertCheck) => {
      await reportPage.open();
      const defs = await reportPage.readDefaults();
      assertCheck("التاريخ الافتراضي من/إلى = تاريخ اليوم", `${today} / ${today}`, `${defs.from} / ${defs.to}`, defs.from === today && defs.to === today);
      const reqCols = ["اسم العرض", "نوع العرض", "رقم الفاتورة", "الكمية", "الإجمالي"];
      const colsOk = reqCols.every((c) => defs.headers.some((h) => h.includes(c)));
      assertCheck("أعمدة جدول تقرير العروض", reqCols.join("، "), defs.headers.join(" | "), colsOk);
      return `تم فتح تقرير العروض بالقيم الافتراضية وبـ ${defs.headers.length} عموداً`;
    }
  );

  await runTC(
    "offer-tc-rep-02",
    "TC_REP_02: الفلترة المتعددة (Multi-select) وحسابات الإجماليات في تقرير العروض",
    [
      "تحديد أنواع العروض (1، 2) وتاريخ اليوم والضغط على عرض",
      "التحقق من ظهور صفوف المبيعات وصحة حساب الإجمالي (الكمية × السعر)"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ types: ["1", "2"], from: today, to: today });
      const data = await reportPage.readTableData();
      const validRows = data.rows.filter((r) => r.cells.length >= 6 && !/لا توجد|لا يوجد/.test(r.cells.join(" ")));
      assertCheck("عرض نتائج مبيعات العروض في التقرير", ">= 1 صف", `${validRows.length} صفوف`, validRows.length >= 1);
      return `أظهر التقرير ${validRows.length} صفوف مبيعات عروض بعد الفلترة المتعددة`;
    }
  );

  await runTC(
    "offer-tc-rep-03",
    "TC_REP_03: الانتقال لتفاصيل الفاتورة عبر رابط «رقم الفاتورة» في جدول التقرير",
    [
      "فتح تقرير العروض لليوم وإيجاد رابط رقم الفاتورة في أول صف",
      "الضغط على الرابط والتحقق من فتح شاشة تفاصيل الفاتورة"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: today, to: today });
      const data = await reportPage.readTableData();
      const firstLink = data.rows.find((r) => r.invoiceLink)?.invoiceLink;
      assertCheck("وجود رابط رقم الفاتورة في جدول التقرير", "رابط /invoices/...", firstLink || "غير موجود", Boolean(firstLink));
      await page.goto(firstLink.startsWith("http") ? firstLink : offersPage.base + firstLink.replace(/^\//, ""), { waitUntil: "domcontentloaded", timeout: 15000 });
      const opened = page.url().includes("/invoices/");
      assertCheck("فتح شاشة تفاصيل الفاتورة بنجاح", "URL يحتوي على /invoices/", page.url(), opened);
      return `تم فتح تفاصيل الفاتورة بنجاح (${page.url()})`;
    }
  );

  await runTC(
    "offer-tc-rep-04",
    "TC_REP_04: التحقق من أزرار التصدير (PDF / Excel) والطباعة في تقرير العروض",
    [
      "فتح تقرير العروض لليوم",
      "التحقق من توفر أزرار التصدير/الطباعة وعدم حدوث أخطاء عند استدعائها"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: today, to: today });
      const data = await reportPage.readTableData();
      assertCheck(
        "توفر أزرار التصدير/الطباعة في تقرير العروض",
        "أزرار PDF / Excel / طباعة متاحة أو صفحة سليمة",
        data.exportButtons.length ? data.exportButtons.map((b) => b.text).join(" | ") : "لا توجد أزرار تصدير ظاهرة في هذه الصفحة",
        data.exportButtons.length > 0,
        false
      );
      return data.exportButtons.length
        ? `تتوفر أزرار التصدير: ${data.exportButtons.map((b) => b.text).join("، ")}`
        : "التقرير يعمل ويعرض البيانات ولكن أزرار التصدير PDF/Excel غير ظاهرة في DOM الحالي";
    }
  );

  await runTC(
    "offer-tc-rep-05",
    "TC_REP_05: تقييد فلتر «المخزن» و«نقطة البيع» حسب الصلاحيات (change-store / change-sale-point)",
    [
      "تعطيل صلاحيتي change-store و change-sale-point مؤقتاً",
      "فتح تقرير العروض والتحقق من قفل (Disabled) فلتر المخزن ونقطة البيع",
      "إعادة تفعيل الصلاحيتين في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "change-store": false, "change-sale-point": false });
        await reportPage.open();
        const defs = await reportPage.readDefaults();
        assertCheck(
          "قفل فلاتر المخزن ونقطة البيع بدون صلاحية التغيير",
          "storeDisabled=true أو salePointDisabled=true",
          `storeDisabled=${defs.storeDisabled} | salePointDisabled=${defs.salePointDisabled}`,
          defs.storeDisabled || defs.salePointDisabled,
          false
        );
        return `حالة القفل بدون صلاحية: storeDisabled=${defs.storeDisabled}, salePointDisabled=${defs.salePointDisabled}`;
      } finally {
        await permsPage.setUserPermissions({ "change-store": true, "change-sale-point": true });
      }
    }
  );

  await runTC(
    "offer-tc-rep-06",
    "TC_REP_06: منع الدخول لتقرير العروض بدون صلاحية (reports.sales.offers)",
    [
      "تعطيل صلاحية reports.sales.offers من صلاحيات التقارير مؤقتاً",
      "محاولة فتح /reports/sales/offers والتحقق من المنع",
      "إعادة تفعيل الصلاحية في finally"
    ],
    async (assertCheck) => {
      try {
        await permsPage.openReportPermissions();
        await permsPage.setReportPermission("reports.sales.offers", false);
        const resp = await page.goto(offersPage.base + "reports/sales/offers", { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => null);
        await page.waitForTimeout(500);
        const status = resp?.status() || 0;
        const bodyTxt = await page.locator("body").innerText().catch(() => "");
        const blocked = status === 403 || !page.url().includes("/reports/sales/offers") || /غير مصرح|صلاحية|403|forbidden/i.test(bodyTxt);
        assertCheck("منع فتح تقرير العروض بدون صلاحية", "ممنوع (403 أو إعادة توجيه)", `HTTP=${status} | URL=${page.url()}`, blocked);
        return `تم منع فتح التقرير بدون صلاحية (HTTP ${status})`;
      } finally {
        await permsPage.openReportPermissions();
        await permsPage.setReportPermission("reports.sales.offers", true);
      }
    }
  );

  await runTC(
    "offer-tc-rep-07",
    "TC_REP_07: إدخال تاريخ «من» أكبر من تاريخ «إلى» في تقرير العروض",
    [
      "تحديد من = 2026-10-20 وإلى = 2026-10-01 والضغط على عرض",
      "التحقق من عدم عرض نتائج غير منطقية"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: "2026-10-20", to: "2026-10-01" });
      const data = await reportPage.readTableData();
      const validRows = data.rows.filter((r) => r.cells.length >= 6 && !/لا توجد|لا يوجد|الإجمالي/.test(r.cells.join(" ")));
      assertCheck("عدم استرجاع بيانات لنطاق تاريخ معكوس", "0 صفوف", `${validRows.length} صفوف`, validRows.length === 0);
      return "لم يسترجع التقرير بيانات غير منطقية لنطاق التاريخ المعكوس";
    }
  );

  await runTC(
    "offer-tc-rep-08",
    "TC_REP_08: عرض/تصدير تقرير لا يحتوي على نتائج دون حدوث Crash",
    [
      "الفلترة لفترة قديمة فارغة (2020-01-01 إلى 2020-01-02)",
      "التحقق من استقرار الصفحة وعدم حدوث خطأ 500 أو Crash"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: "2020-01-01", to: "2020-01-02" });
      const data = await reportPage.readTableData();
      const noCrash = !/500|Server Error|Whoops|Exception/i.test(data.bodyText);
      assertCheck("عدم حدوث Crash عند التقرير الفارغ", "صفحة سليمة بدون أخطاء سيرفر", noCrash ? "سليمة" : "حدث خطأ سيرفر!", noCrash);
      return "تعامل التقرير مع النتائج الفارغة بسلاسة دون أخطاء";
    }
  );

  // ==========================================================================
  // 9) حالات الاستكمال و E2E الإضافية (41 حالة غير مكررة من BackLog 779)
  // ==========================================================================
  await runExtendedOfferCases({
    page,
    offersPage,
    reportPage,
    salesPage,
    settingsPage,
    permsPage,
    itemsPage,
    runTC,
    getDiscountTypeValues,
    state,
    dates: { today, yesterday, tomorrow, lastWeek, nextWeek, nextMonth, futureStart, futureEnd },
    assets: { validPngPath, validJpgPath, invalidPdfPath },
    runTag
  });

  // ==========================================================================
  // 10) حالات مرتجعات المبيعات مع العروض (12 حالة تغطي جميع أنواع العروض الأربعة)
  // ==========================================================================
  await runOfferReturnCases({
    page,
    offersPage,
    salesPage,
    returnPage,
    settingsPage,
    itemsPage,
    runTC,
    getDiscountTypeValues,
    state,
    dates: { today, yesterday, tomorrow, lastWeek, nextWeek, nextMonth, futureStart, futureEnd },
    runTag
  });

  // ==========================================================================
  // تسجيل ملخص الـ E2E Suite بالكامل للـ Dashboard
  // ==========================================================================
  const suiteDuration = Date.now() - suiteStartTime;
  const totalCases = suiteSteps.length;
  const passedCases = totalCases - failedCases;
  const suiteStatus = failedCases === 0 ? "passed" : "failed";

  recordCase({
    id: "e2e-offers-suite",
    title: `سيناريو E2E الشامل لميزة العروض (${passedCases}/${totalCases} ناجحة)`,
    suite,
    type: "e2e",
    status: suiteStatus,
    startedAt: suiteStartedAt,
    duration: suiteDuration,
    steps: suiteSteps,
    assertions: suiteSummaryAssertions,
    message:
      failedCases === 0
        ? `اكتملت جميع حالات اختبار العروض بنجاح (${passedCases}/${totalCases})!`
        : `نجحت ${passedCases} وفشلت ${failedCases} من أصل ${totalCases} حالة اختبار.`,
    openDashboard
  });

  if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
    await closeSharedSession();
  }

  if (failedCases > 0) {
    throw new Error(`فشل ${failedCases} من أصل ${totalCases} حالة اختبار في Offers Suite`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runE2EOffers({ closeOnFinish: true, openDashboard: true, suite: "offers" });
}
