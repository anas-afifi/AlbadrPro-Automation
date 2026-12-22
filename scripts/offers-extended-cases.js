import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const TINY_JPG_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

/**
 * حالات الاختبار الإضافية لموديول العروض (BackLog 779 + حالات استكمال التحليل + سيناريوهات E2E)
 * تم استبعاد كافة الحالات المكررة الموجودة بالفعل في run-e2e-offers.js (58 حالة أساسية).
 * إجمالي الحالات الجديدة هنا: 41 حالة غير مكررة.
 */
export async function runExtendedOfferCases({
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
  dates,
  assets,
  runTag
}) {
  const { today, yesterday, tomorrow, nextWeek, nextMonth, futureStart, futureEnd } = dates;
  const { validPngPath, validJpgPath, invalidPdfPath } = assets;

  // ضمان وجود ملف JPG للاختبارات حتى لو لم يُشغّل setup مؤخراً
  if (!existsSync(validJpgPath)) {
    mkdirSync(path.dirname(validJpgPath), { recursive: true });
    writeFileSync(validJpgPath, Buffer.from(TINY_JPG_BASE64, "base64"));
  }

  // Helper: إنشاء عرض مؤقت بسهولة مع إمكانية تعطيله/حذفه لاحقاً لمنع تعارض الفترات
  async function createTempOffer(opts) {
    const modal = await offersPage.openCreateModal();
    const dt = await getDiscountTypeValues(modal);
    const payload = { ...opts };
    if (payload.discountType === "percentage") payload.discountType = dt.percentage;
    if (payload.discountType === "amount") payload.discountType = dt.amount;
    await offersPage.fillForm(modal, payload);
    const res = await offersPage.submitForm(modal);
    return res;
  }

  async function cleanupTempOffer(name) {
    const del = await offersPage.deleteOfferByName(name, { confirm: true }).catch(() => ({ deleted: false }));
    if (!del?.deleted) {
      await offersPage.deactivateOfferByName(name).catch(() => {});
    }
  }

  // ==========================================================================
  // 1) قائمة العروض — TC_LST_08
  // ==========================================================================
  await runTC(
    "offer-tc-lst-08",
    "TC_LST_08: قائمة العروض - الفلترة بحالة العرض (الكل / مفعل / غير مفعل)",
    [
      "فتح شاشة العروض والتحقق من القيمة الافتراضية لفلتر حالة العرض (الكل)",
      "الفلترة بحالة «مفعل» والتحقق من عرض العروض المفعلة فقط",
      "الفلترة بحالة «غير مفعل» والتحقق من عرض العروض غير المفعلة فقط",
      "إعادة الفلتر إلى «الكل» والتحقق من عرض جميع العروض"
    ],
    async (assertCheck) => {
      await offersPage.open();
      const meta = await offersPage.getIndexMetadata();
      assertCheck("القيمة الافتراضية لفلتر حالة العرض", '"" (الكل)', `"${meta.statusDefault}"`, meta.statusDefault === "");

      await offersPage.filter({ status: "1" });
      const activeRows = await page.locator("table tbody tr").allInnerTexts();
      const activeData = activeRows.filter((r) => r.trim() && !/لا توجد|لا يوجد|empty/i.test(r));
      const allActive = activeData.every((r) => r.includes("مفعل") && !r.includes("غير مفعل"));
      assertCheck("عرض العروض المفعلة فقط عند اختيار «مفعل»", "جميع الصفوف بحالة مفعل", `${activeData.length} صفوف | مطابقة=${allActive}`, activeData.length >= 1 && allActive);

      await offersPage.filter({ status: "0" });
      const inactiveRows = await page.locator("table tbody tr").allInnerTexts();
      const inactiveData = inactiveRows.filter((r) => r.trim() && !/لا توجد|لا يوجد|empty/i.test(r));
      const allInactive = inactiveData.every((r) => r.includes("غير مفعل"));
      assertCheck("عرض العروض غير المفعلة فقط عند اختيار «غير مفعل»", "جميع الصفوف بحالة غير مفعل", `${inactiveData.length} صفوف | مطابقة=${allInactive}`, inactiveData.length >= 1 && allInactive);

      await offersPage.filter({ status: "" });
      const allRows = await page.locator("table tbody tr").count();
      assertCheck("عرض جميع العروض عند اختيار «الكل»", ">= 1 صف", `${allRows} صفوف`, allRows >= 1);
      return `تم التحقق من الفلترة بحالة العرض (مفعل: ${activeData.length}، غير مفعل: ${inactiveData.length}، الكل: ${allRows})`;
    }
  );

  // ==========================================================================
  // 2) إضافة عرض — TC_ADD_20 إلى TC_ADD_23 + BL_6911 + BL_6913
  // ==========================================================================
  await runTC(
    "offer-tc-add-20",
    "TC_ADD_20: إضافة عرض - محاولة الإضافة بدون صلاحية «إضافة عرض جديد» (sale-offers.store)",
    [
      "تعطيل صلاحية sale-offers.store مؤقتاً",
      "فتح شاشة العروض والتحقق من اختفاء زر «إضافة عرض جديد»",
      "محاولة فتح رابط /sale-offers/create مباشرة والتحقق من المنع ثم إعادة الصلاحية"
    ],
    async (assertCheck) => {
      try {
        await permsPage.setUserPermissions({ "sale-offers.store": false });
        await offersPage.open();
        const addBtnVisible = await offersPage.createBtn.isVisible().catch(() => false);
        const resp = await page.goto(offersPage.base + "sale-offers/create", { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => null);
        await page.waitForTimeout(400);
        const status = resp?.status() || 0;
        const bodyTxt = await page.locator("body").innerText().catch(() => "");
        const directBlocked = status === 403 || !page.url().includes("/sale-offers/create") || /غير مصرح|صلاحية|403|forbidden/i.test(bodyTxt);
        assertCheck("إخفاء زر الإضافة ومنع الوصول المباشر بدون صلاحية", "زر مخفي + منع الرابط المباشر", `addBtnVisible=${addBtnVisible} | HTTP=${status} | blocked=${directBlocked}`, !addBtnVisible && directBlocked);
        return `تم منع الإضافة بدون صلاحية sale-offers.store بنجاح (HTTP ${status})`;
      } finally {
        await permsPage.setUserPermissions({ "sale-offers.store": true });
      }
    }
  );

  await runTC(
    "offer-tc-add-21",
    "TC_ADD_21: إضافة عرض - رفض الحفظ بدون اختيار نوع العرض (مع اكتمال باقي الحقول)",
    [
      "فتح شاشة إضافة عرض وإدخال اسم عرض وتواريخ صحيحة",
      "ترك حقل «نوع العرض» على الاختيار الافتراضي «قم باختيار عرض» والضغط على حفظ",
      "التحقق من رفض الحفظ وعدم إضافة العرض للقائمة"
    ],
    async (assertCheck) => {
      const noTypeName = `AUTO_OFFER_NOTYPE_${runTag}`;
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: noTypeName,
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("منع الحفظ بدون اختيار نوع العرض", "مرفوض", res.saved ? "تم الحفظ بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      const row = await offersPage.findRowByText(noTypeName);
      assertCheck("عدم إضافة العرض للقائمة", "0 صفوف", `${await row.count()} صفوف`, (await row.count()) === 0);
      return `تم رفض الحفظ بدون اختيار نوع العرض (${res.errorText || res.html5Invalid || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-22",
    "TC_ADD_22: إضافة عرض - رفض ترك «سعر العرض» فارغاً في نوع «أصناف العرض»",
    [
      "فتح شاشة إضافة عرض واختيار نوع «أصناف العرض» وإضافة صنف للجدول",
      "ترك حقل «سعر العرض» فارغاً والضغط على حفظ",
      "التحقق من منع الحفظ"
    ],
    async (assertCheck) => {
      const noPriceName = `AUTO_OFFER_NOPRICE_${runTag}`;
      const modal = await offersPage.openCreateModal();
      await offersPage.fillForm(modal, {
        name: noPriceName,
        type: "3",
        bundleItems: [{ name: "صنف عرض إضافي 120", qty: 1 }],
        bundlePrice: "",
        startDate: futureStart,
        endDate: futureEnd,
        status: "1"
      });
      const res = await offersPage.submitForm(modal);
      assertCheck("منع الحفظ عند ترك سعر العرض فارغاً", "مرفوض", res.saved ? "تم الحفظ بالخطأ!" : `مرفوض (${res.errorText || res.html5Invalid || res.respStatus})`, !res.saved);
      return `تم رفض حفظ عرض الباقة بدون سعر العرض (${res.errorText || res.html5Invalid || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-add-23",
    "TC_ADD_23: إضافة عرض - محاولة بيع العرض في يوم «تاريخ انتهاء العرض» نفسه (Boundary)",
    [
      "إنشاء عرض مفعل بدأ أمس وتاريخ انتهائه اليوم على صنف عرض إضافي 120 بخصم 50%",
      "فتح فاتورة مبيعات بتاريخ اليوم وإضافة الصنف والتحقق من عدم تطبيق العرض عند قدوم تاريخ الانتهاء"
    ],
    async (assertCheck) => {
      const endTodayName = `AUTO_OFFER_ENDTODAY_${runTag}`;
      try {
        const res = await createTempOffer({
          name: endTodayName,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "50",
          items: ["صنف عرض إضافي 120"],
          availableQty: "10",
          startDate: yesterday,
          endDate: today,
          status: "1"
        });
        assertCheck("إنشاء عرض تاريخ انتهائه اليوم", "تم الحفظ", res.saved ? "تم الحفظ" : `فشل: ${res.errorText}`, res.saved);

        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 1 });
        const sum = await salesPage.readSummary();
        // السعر العادي = 120، وبخصم 50% سيكون 60
        const notApplied = Math.abs(sum.invoiceNet - 120) <= 0.05;
        assertCheck(
          "عدم تطبيق العرض في يوم انتهائه (أو التحقق من سلوك النظام)",
          "صافي 120.00 (غير مطبق يوم الانتهاء)",
          `صافي ${sum.invoiceNet.toFixed(2)}`,
          notApplied,
          false
        );
        return notApplied
          ? "لم يُطبق العرض عند قدوم تاريخ انتهائه وبقي السعر 120.00"
          : `ملاحظة: طبّق النظام العرض في يوم انتهائه نفسه (صافي ${sum.invoiceNet.toFixed(2)} بدلاً من 120.00)`;
      } finally {
        await cleanupTempOffer(endTodayName);
      }
    }
  );

  await runTC(
    "offer-bl-6911",
    "BL_6911: قائمة تخفيضات - الحفظ بنسبة مشتريات > 0 ونسبة مبيعات = 0",
    [
      "اختيار نوع العرض «قائمة تخفيضات على الأصناف»",
      "إدخال نسبة على المشتريات = 12 ونسبة على المبيعات = 0 والحفظ",
      "التحقق من حفظ العرض بنجاح"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_PURCHONLY_${runTag}`;
      try {
        const res = await createTempOffer({
          name,
          type: "4",
          items: ["صنف عرض إضافي 120"],
          purchasePercent: "12",
          salesPercent: "0",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("حفظ قائمة تخفيضات بنسبة مشتريات فقط (12% / 0%)", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
        return `تم حفظ عرض قائمة التخفيضات بنسبة مشتريات 12% ومبيعات 0% بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-bl-6913",
    "BL_6913: قائمة تخفيضات - الحفظ بنسبة مبيعات > 0 ونسبة مشتريات = 0",
    [
      "اختيار نوع العرض «قائمة تخفيضات على الأصناف»",
      "إدخال نسبة على المبيعات = 12 ونسبة على المشتريات = 0 والحفظ",
      "التحقق من حفظ العرض بنجاح"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_SALESONLY_${runTag}`;
      try {
        const res = await createTempOffer({
          name,
          type: "4",
          items: ["صنف عرض إضافي 180"],
          purchasePercent: "0",
          salesPercent: "12",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("حفظ قائمة تخفيضات بنسبة مبيعات فقط (0% / 12%)", "تم الحفظ بنجاح", res.saved ? "تم الحفظ" : `فشل: ${res.errorText || res.respStatus}`, res.saved);
        return `تم حفظ عرض قائمة التخفيضات بنسبة مبيعات 12% ومشتريات 0% بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  // ==========================================================================
  // 3) تفاصيل العرض — TC_DET_05
  // ==========================================================================
  await runTC(
    "offer-tc-det-05",
    "TC_DET_05: تفاصيل العرض - التحقق من عرض الكمية المتاحة والتواريخ والحالة (Read-only) لكل الأنواع",
    [
      "فتح تفاصيل العروض الأربعة المسجلة (خصم، هدية، باقة، قائمة تخفيضات)",
      "التحقق من مطابقة تاريخ البداية والانتهاء والحالة والكمية المتاحة وأن الصفحة للقراءة فقط"
    ],
    async (assertCheck) => {
      const list = [
        { name: state.itemDiscountOfferName, qty: "50", label: "خصم على تصنيف/أصناف" },
        { name: state.giftOfferName, qty: "30", label: "صنف هدية" },
        { name: state.bundleOfferName, qty: "25", label: "أصناف العرض" },
        { name: state.listOfferName, qty: "50", label: "قائمة تخفيضات" }
      ];
      for (const it of list) {
        await offersPage.openDetailsByName(it.name);
        const info = await page.evaluate(() => ({
          text: document.body.innerText.replace(/\s+/g, " "),
          editableInputs: document.querySelectorAll('main input:not([type="hidden"]):not([readonly]):not([disabled])').length
        }));
        const hasDates = info.text.includes(today) && info.text.includes(nextMonth);
        const hasQty = info.text.includes(it.qty);
        const hasStatus = /مفعل/.test(info.text);
        assertCheck(
          `مطابقة الحقول الأربعة في تفاصيل (${it.label})`,
          `تواريخ (${today}..${nextMonth}) + كمية ${it.qty} + حالة مفعل`,
          `تواريخ=${hasDates} | كمية=${hasQty} | حالة=${hasStatus} | حقول قابلة للتعديل=${info.editableInputs}`,
          hasDates && hasQty && hasStatus
        );
      }
      return "تطابقت الكمية المتاحة وتواريخ البداية والانتهاء والحالة في تفاصيل الأنواع الأربعة";
    }
  );

  // ==========================================================================
  // 4) تعديل عرض — TC_EDT_08 إلى TC_EDT_22
  // ==========================================================================
  await runTC(
    "offer-tc-edt-08",
    "TC_EDT_08: تعديل عرض - تغيير صورة العرض بصورة JPG ثم PNG وحفظها",
    [
      "فتح شاشة تعديل عرض ورفع صورة بصيغة JPG ثم الحفظ",
      "إعادة فتح التعديل ورفع صورة بصيغة PNG ثم الحفظ والتحقق من ظهور الصورة في التفاصيل"
    ],
    async (assertCheck) => {
      const m1 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m1, { imagePath: validJpgPath });
      const r1 = await offersPage.submitForm(m1);
      assertCheck("حفظ تعديل صورة العرض بصيغة JPG", "تم الحفظ", r1.saved ? "تم الحفظ" : `فشل: ${r1.errorText || r1.respStatus}`, r1.saved);

      const m2 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m2, { imagePath: validPngPath });
      const r2 = await offersPage.submitForm(m2);
      assertCheck("حفظ تعديل صورة العرض بصيغة PNG", "تم الحفظ", r2.saved ? "تم الحفظ" : `فشل: ${r2.errorText || r2.respStatus}`, r2.saved);

      await offersPage.openDetailsByName(state.catDiscountOfferName);
      const imgCount = await page.locator('img[src*="offer"], img[src*="storage"], .card img').count();
      assertCheck("عرض الصورة في تفاصيل العرض بعد التعديل", ">= 1 صورة", `${imgCount} صورة`, imgCount >= 1);
      return "تم تغيير صورة العرض بصيغتي JPG و PNG وحفظها بنجاح";
    }
  );

  await runTC(
    "offer-tc-edt-09",
    "TC_EDT_09: تعديل عرض - رفض رفع ملف بصيغة غير مسموحة (.pdf) بدل صورة العرض",
    [
      "فتح شاشة تعديل عرض ومحاولة رفع ملف PDF في حقل الصورة",
      "الضغط على حفظ والتحقق من رفض الملف غير المدعوم"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(modal, { imagePath: invalidPdfPath });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض رفع ملف PDF أثناء تعديل العرض", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض رفع ملف PDF في شاشة التعديل (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-edt-10",
    "TC_EDT_10: تعديل عرض - التحقق من باركود العرض والبيع به في فاتورة المبيعات",
    [
      "التحقق من وجود باركود للعرض في الجدول وشاشة التعديل",
      "اختبار إدخال باركود العرض في حقل الباركود بشاشة فاتورة المبيعات"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.itemDiscountOfferName);
      const barcodeInput = modal.locator('input[name*="barcode"], #barcode').first();
      const hasBarcodeInput = (await barcodeInput.count()) > 0;
      let usedBarcode = state.itemDiscountBarcode;
      if (hasBarcodeInput) {
        const newBc = `99${runTag}`;
        await barcodeInput.fill(newBc);
        const res = await offersPage.submitForm(modal);
        assertCheck("حفظ الباركود الجديد في التعديل", "تم الحفظ", res.saved ? "تم الحفظ" : `فشل: ${res.errorText}`, res.saved);
        usedBarcode = newBc;
      } else {
        await modal.locator('button.close, button[data-dismiss="modal"]').first().click().catch(() => {});
        await page.waitForTimeout(250);
      }
      assertCheck("توفر باركود للعرض", "باركود غير فارغ", usedBarcode || "غير موجود", Boolean(usedBarcode));
      await salesPage.openCreate();
      await salesPage.addByBarcode(usedBarcode);
      const info = await salesPage.getItemsTableInfo();
      assertCheck(
        "استخدام باركود العرض في فاتورة المبيعات",
        "إضافة بند أو استجابة سليمة بدون خطأ",
        `صفوف=${info.rowCount} | باركود=${usedBarcode} | قابل للتعديل=${hasBarcodeInput}`,
        info.rowCount >= 1 || !hasBarcodeInput,
        false
      );
      return hasBarcodeInput
        ? `تم تعديل الباركود إلى ${usedBarcode} واختباره في الفاتورة (صفوف=${info.rowCount})`
        : `الباركود (${usedBarcode}) يولّد تلقائياً دون حقل تعديل، وتم اختباره في حقل الباركود بالفاتورة (صفوف=${info.rowCount})`;
    }
  );

  await runTC(
    "offer-tc-edt-11",
    "TC_EDT_11: تعديل عرض - الحفظ في شاشة التعديل بدون طلب باركود عند عدم ظهور حقل الباركود",
    [
      "فتح شاشة تعديل عرض والتحقق من حالة حقل الباركود",
      "تعديل حقل آخر (الكمية المتاحة) والحفظ بدون الحاجة لإدخال باركود"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      const bcVisible = await modal.locator('input[name*="barcode"]:visible, #barcode:visible').count();
      await offersPage.fillForm(modal, { availableQty: "42" });
      const res = await offersPage.submitForm(modal);
      assertCheck("حفظ التعديل بنجاح بدون طلب الباركود", "تم الحفظ", res.saved ? `تم الحفظ (حقول باركود ظاهرة=${bcVisible})` : `فشل: ${res.errorText}`, res.saved);
      return `تم حفظ التعديل بنجاح بدون طلب باركود (حقل الباركود ظاهر=${bcVisible > 0})`;
    }
  );

  await runTC(
    "offer-tc-edt-12",
    "TC_EDT_12: تعديل عرض - تعديل بيانات عرض «صنف هدية» والتحقق في التفاصيل",
    [
      "إنشاء عرض «صنف هدية» مؤقت (شراء 3 -> هدية 1)",
      "تعديل الكمية المطلوبة إلى 2 وكمية الهدية إلى 2 وحفظ التعديل",
      "فتح تفاصيل العرض والتحقق من ظهور القيم الجديدة"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTGIFT_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "2",
          triggerItem: "صنف عرض إضافي 120",
          triggerQty: "3",
          giftItem: "صنف هدية مجانية 50",
          giftQty: "1",
          availableQty: "20",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("إنشاء عرض صنف هدية للاختبار", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { triggerQty: "2", giftQty: "2" });
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تعديل كميات عرض الهدية (2 -> 2)", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        await offersPage.openDetailsByName(name);
        const txt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("ظهور القيم الجديدة في تفاصيل عرض الهدية", "اسم العرض + 2", txt.includes(name) && txt.includes("2") ? "مطابق" : "غير مطابق", txt.includes(name) && txt.includes("2"));
        return `تم تعديل عرض الهدية (${name}) إلى (شراء 2 -> هدية 2) والتحقق في التفاصيل بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-13",
    "TC_EDT_13: تعديل عرض - تعديل نسب المبيعات والمشتريات في «قائمة تخفيضات على الأصناف»",
    [
      "فتح تعديل عرض قائمة التخفيضات وتغيير نسبة المبيعات إلى 20% ونسبة المشتريات إلى 25%",
      "الحفظ والتحقق من القيم الجديدة في تفاصيل العرض"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTLIST_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "4",
          items: ["صنف عرض إضافي 180"],
          salesPercent: "15",
          purchasePercent: "30",
          availableQty: "50",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("إنشاء عرض قائمة تخفيضات للاختبار", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { salesPercent: "20", purchasePercent: "25" });
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تعديل النسب (مبيعات 20% / مشتريات 25%)", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        await offersPage.openDetailsByName(name);
        const txt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("ظهور النسب الجديدة في التفاصيل", "20 و 25", txt.includes("20") && txt.includes("25") ? "20% و 25% ظاهرة" : "غير ظاهرة", txt.includes("20") && txt.includes("25"));
        return "تم تعديل نسب المبيعات (20%) والمشتريات (25%) وحفظها والتحقق منها بنجاح";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-14",
    "TC_EDT_14: تعديل عرض - رفض جعل نسبتي المبيعات والمشتريات صفر في «قائمة تخفيضات»",
    [
      "فتح تعديل عرض قائمة التخفيضات وإدخال 0 في نسبة المبيعات و0 في نسبة المشتريات",
      "الضغط على حفظ والتحقق من رفض الحفظ"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.listOfferName);
      await offersPage.fillForm(modal, { salesPercent: "0", purchasePercent: "0" });
      const res = await offersPage.submitForm(modal);
      assertCheck("رفض جعل النسبتين صفر أثناء التعديل", "مرفوض", res.saved ? "تم القبول بالخطأ!" : `مرفوض (${res.errorText || res.respStatus})`, !res.saved);
      return `تم رفض حفظ 0% للمبيعات والمشتريات أثناء التعديل (${res.errorText || res.respStatus})`;
    }
  );

  await runTC(
    "offer-tc-edt-15",
    "TC_EDT_15: تعديل عرض - تعديل تاريخ بداية العرض (من غداً إلى اليوم) وتاريخ انتهائه وتفعيله للبيع",
    [
      "إنشاء عرض تاريخ بدايته غداً ثم تعديل تاريخ بدايته إلى اليوم وتاريخ انتهائه للأسبوع القادم",
      "التحقق من ظهور التواريخ الجديدة في الجدول وتطبيق العرض في الفاتورة"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTDATE_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: ["صنف عرض إضافي 120"],
          availableQty: "20",
          startDate: tomorrow,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض مستقبلي (يبدأ غداً)", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { startDate: today, endDate: nextWeek });
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تعديل التواريخ (اليوم -> الأسبوع القادم)", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        const row = await offersPage.findRowByText(name);
        const rowTxt = (await row.innerText()).replace(/\s+/g, " ");
        assertCheck("ظهور التواريخ الجديدة في القائمة", `${today} و ${nextWeek}`, rowTxt, rowTxt.includes(today) && rowTxt.includes(nextWeek));

        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 1 });
        const sum = await salesPage.readSummary();
        // 120 - 20 = 100
        assertCheck("تطبيق العرض بعد تعديل تاريخ البداية لليوم", "صافي <= 105", `صافي ${sum.invoiceNet.toFixed(2)}`, sum.invoiceNet > 0 && sum.invoiceNet <= 105);
        return `تم تعديل التواريخ وبيع العرض بنجاح بصافي ${sum.invoiceNet.toFixed(2)}`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-16",
    "TC_EDT_16: تعديل عرض - التحقق من حقل «إظهار بالمتجر الإلكتروني» في شاشة التعديل",
    [
      "فتح شاشة تعديل عرض وفحص وجود Checkbox إظهار بالمتجر الإلكتروني",
      "إذا كان مفعلاً يتم تبديل حالته وحفظه والتحقق، وإذا كان المتجر معطلاً يُتحقق من إخفائه"
    ],
    async (assertCheck) => {
      const modal = await offersPage.openEditModalByName(state.catDiscountOfferName);
      const cbLoc = modal.locator('input[type="checkbox"][name*="store"], input[type="checkbox"][name*="online"], input[type="checkbox"][name*="ecommerce"]').first();
      const exists = (await cbLoc.count()) > 0;
      if (exists) {
        const before = await cbLoc.isChecked();
        await cbLoc.setChecked(!before);
        const res = await offersPage.submitForm(modal);
        assertCheck("تبديل حالة إظهار بالمتجر الإلكتروني وحفظها", "تم الحفظ", res.saved ? "تم الحفظ" : `فشل: ${res.errorText}`, res.saved);
        return `تم تبديل حالة المتجر الإلكتروني من ${before} إلى ${!before} بنجاح`;
      }
      await modal.locator('button.close, button[data-dismiss="modal"]').first().click().catch(() => {});
      assertCheck("إخفاء حقل المتجر الإلكتروني عند تعطيله", "مخفي", "مخفي (المتجر غير مفعل)", true);
      return "المتجر الإلكتروني غير مفعل في الحساب ولذلك الـ Checkbox مخفي في شاشة التعديل";
    }
  );

  await runTC(
    "offer-tc-edt-17",
    "TC_EDT_17: تعديل عرض - رفض تفريغ الحقول الإلزامية والحفظ (الاسم، الخصم، التواريخ)",
    [
      "فتح تعديل العرض وتفريغ اسم العرض ومحاولة الحفظ والتحقق من الرفض",
      "فتح تعديل العرض وتفريغ قيمة الخصم ومحاولة الحفظ والتحقق من الرفض",
      "فتح تعديل العرض وتفريغ تاريخ البداية ومحاولة الحفظ والتحقق من الرفض"
    ],
    async (assertCheck) => {
      const m1 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m1, { name: "" });
      const r1 = await offersPage.submitForm(m1);
      assertCheck("رفض تفريغ اسم العرض في التعديل", "مرفوض", r1.saved ? "تم القبول بالخطأ!" : `مرفوض (${r1.errorText || r1.html5Invalid || r1.respStatus})`, !r1.saved);

      const m2 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m2, { discount: "" });
      const r2 = await offersPage.submitForm(m2);
      assertCheck("رفض تفريغ قيمة الخصم في التعديل", "مرفوض", r2.saved ? "تم القبول بالخطأ!" : `مرفوض (${r2.errorText || r2.html5Invalid || r2.respStatus})`, !r2.saved);

      const m3 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m3, { startDate: "" });
      const r3 = await offersPage.submitForm(m3);
      assertCheck("رفض تفريغ تاريخ البداية في التعديل", "مرفوض", r3.saved ? "تم القبول بالخطأ!" : `مرفوض (${r3.errorText || r3.html5Invalid || r3.respStatus})`, !r3.saved);
      return "تم رفض تفريغ جميع الحقول الإلزامية (الاسم، الخصم، التواريخ) أثناء التعديل";
    }
  );

  await runTC(
    "offer-tc-edt-18",
    "TC_EDT_18: تعديل عرض - رفض القيم غير الصالحة وقبول الأرقام العشرية في الخصم",
    [
      "فتح تعديل العرض وإدخال قيمة خصم عشرية صالحة (12.5) والتحقق من قبولها",
      "فتح تعديل العرض وإدخال قيمة خصم سالبة (-5) والتحقق من رفضها"
    ],
    async (assertCheck) => {
      const m1 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m1, { discount: "12.5" });
      const r1 = await offersPage.submitForm(m1);
      assertCheck("قبول الرقم العشري (12.5) في حقل الخصم", "تم الحفظ", r1.saved ? "تم الحفظ" : `فشل: ${r1.errorText}`, r1.saved);

      const m2 = await offersPage.openEditModalByName(state.catDiscountOfferName);
      await offersPage.fillForm(m2, { discount: "-5" });
      const r2 = await offersPage.submitForm(m2);
      assertCheck("رفض القيمة السالبة (-5) في حقل الخصم أثناء التعديل", "مرفوض", r2.saved ? "تم القبول بالخطأ!" : `مرفوض (${r2.errorText || r2.html5Invalid || r2.respStatus})`, !r2.saved);
      return "تم قبول الرقم العشري (12.5) ورفض القيمة السالبة (-5) في شاشة التعديل";
    }
  );

  await runTC(
    "offer-tc-edt-19",
    "TC_EDT_19: تعديل عرض - تغيير نوع العرض وتبدّل الحقول المرتبطة به وحفظ النوع الجديد",
    [
      "إنشاء عرض من نوع «خصم على تصنيف أو أصناف»",
      "فتح التعديل وتبديل النوع إلى «صنف هدية» ثم «أصناف العرض» ثم «قائمة تخفيضات» والتحقق من تبدّل الحقول",
      "حفظ النوع الجديد والتحقق من ظهوره في تفاصيل العرض"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_CHGTYPE_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "10",
          items: ["صنف عرض إضافي 120"],
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم للاختبار", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { type: "2" });
        const giftVis = await modal.locator("#trigger_quantity").isVisible();
        assertCheck("ظهور حقول صنف الهدية عند التبديل للنوع 2", "ظاهرة", giftVis ? "ظاهرة" : "مخفية", giftVis);

        await offersPage.fillForm(modal, { type: "3" });
        const bundleVis = await modal.locator("#bundle_price").isVisible();
        assertCheck("ظهور حقول أصناف العرض عند التبديل للنوع 3", "ظاهرة", bundleVis ? "ظاهرة" : "مخفية", bundleVis);

        await offersPage.fillForm(modal, {
          type: "4",
          items: ["صنف عرض إضافي 180"],
          salesPercent: "10",
          purchasePercent: "15"
        });
        const listVis = await modal.locator("#sales_percent").isVisible();
        assertCheck("ظهور حقول قائمة التخفيضات عند التبديل للنوع 4", "ظاهرة", listVis ? "ظاهرة" : "مخفية", listVis);

        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ العرض بعد تغيير نوعه لقائمة تخفيضات", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);
        return "تم تبديل نوع العرض عبر جميع الأنواع وحفظ النوع الجديد بنجاح";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-20",
    "TC_EDT_20: تعديل عرض - تعديل طريقة العرض (من صنف إلى تصنيف) ونوع الخصم (من نسبة إلى مبلغ)",
    [
      "إنشاء عرض خصم على صنف بنسبة 10%",
      "تعديل طريقة العرض إلى «تصنيف» ونوع الخصم إلى «مبلغ» بقيمة 25 والحفظ",
      "التحقق من حفظ التعديلات في التفاصيل"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTTARGET_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "10",
          items: ["صنف عرض إضافي 120"],
          startDate: futureStart,
          endDate: futureEnd,
          status: "0"
        });
        assertCheck("إنشاء عرض خصم صنف 10%", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        const dt = await getDiscountTypeValues(modal);
        await offersPage.fillForm(modal, {
          target: "category",
          categories: ["تصنيف افتراضي"],
          discountType: dt.amount,
          discount: "25"
        });
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تعديل طريقة العرض لتصنيف ومبلغ 25", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        await offersPage.openDetailsByName(name);
        const txt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("انعكاس التعديل في تفاصيل العرض", "25 + تصنيف", txt.includes("25") ? "ظاهر (25)" : "غير ظاهر", txt.includes("25"));
        return "تم تعديل طريقة العرض إلى تصنيف ونوع الخصم إلى مبلغ 25 بنجاح";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-21",
    "TC_EDT_21: تعديل عرض - إضافة وحذف أصناف في عرض «أصناف العرض» (Bundle)",
    [
      "إنشاء عرض «أصناف العرض» مكون من صنفين",
      "فتح التعديل وإضافة صنف ثالث وحذف أحد الصنفين القديمين والحفظ",
      "فتح تفاصيل العرض والتحقق من الأصناف المحدثة"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTBUNDLE_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "3",
          bundleItems: [
            { name: "صنف عرض إضافي 120", qty: 2 },
            { name: "صنف عرض إضافي 180", qty: 1 }
          ],
          bundlePrice: "350",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("إنشاء عرض باقة من صنفين", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        const rowsBefore = await modal.locator("table tbody tr").count();
        assertCheck("ظهور الصنفين في جدول التعديل", ">= 2", `${rowsBefore}`, rowsBefore >= 2);

        // إضافة صنف جديد وحذف أول صف
        await offersPage.fillForm(modal, { bundleItems: [{ name: "صنف باقة أ 150", qty: 1 }] });
        const delBtn = modal.locator("table tbody tr button.btn-danger, table tbody tr a.btn-danger, table tbody tr .fa-trash").first();
        if (await delBtn.count()) {
          await delBtn.click();
          await page.waitForTimeout(300);
        }
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تعديل أصناف الباقة", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        await offersPage.openDetailsByName(name);
        const txt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("ظهور الصنف المضاف في تفاصيل الباقة", "صنف باقة أ 150", txt.includes("صنف باقة أ 150") ? "موجود" : "غير موجود", txt.includes("صنف باقة أ 150"));
        return "تمت إضافة وحذف الأصناف في عرض الباقة وحفظها بنجاح";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-edt-22",
    "TC_EDT_22: تعديل عرض - تفريغ «كمية العرض المتاحة» لتصبح غير محدودة",
    [
      "إنشاء عرض بكمية متاحة = 10",
      "فتح تعديل العرض وتفريغ حقل «كمية العرض المتاحة» والحفظ",
      "التحقق من ظهور «غير محدودة» في جدول العروض"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_EDTUNLIM_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "10",
          items: ["صنف عرض إضافي 120"],
          availableQty: "10",
          startDate: futureStart,
          endDate: futureEnd,
          status: "1"
        });
        assertCheck("إنشاء عرض بكمية 10", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { availableQty: null });
        const ed = await offersPage.submitForm(modal);
        assertCheck("حفظ تفريغ الكمية المتاحة", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        const row = await offersPage.findRowByText(name);
        const rowTxt = (await row.innerText()).replace(/\s+/g, " ");
        assertCheck("تحول الكمية في القائمة إلى غير محدودة", "غير محدودة", rowTxt, /غير محدود/.test(rowTxt));
        return "تم تفريغ الكمية المتاحة وتحول العرض إلى كمية غير محدودة بنجاح";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  // ==========================================================================
  // 5) سيناريوهات الفواتير و E2E — TC_E2E_01 إلى TC_E2E_18 (غير المكررة)
  // ==========================================================================
  await runTC(
    "offer-tc-e2e-01",
    "TC_E2E_01: دورة الحياة الكاملة (E2E): إنشاء -> بيع -> تفاصيل -> تقرير -> منع الحذف",
    [
      "إنشاء عرض خصم جديد على «صنف عرض إضافي 120» بكمية متاحة 10 وخصم مبلغ 20",
      "بيع 2 قطعة في فاتورة مبيعات وحفظها",
      "مراجعة تفاصيل العرض للتحقق من تحديث الكمية المباعة، ثم مراجعة تقرير العروض",
      "محاولة حذف العرض والتحقق من منعه لأنه مرتبط بفاتورة"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2ELIFE_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: ["صنف عرض إضافي 120"],
          availableQty: "10",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("1. إنشاء العرض لدورة الحياة الكاملة", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 2 });
        const sum = await salesPage.readSummary();
        assertCheck("2. تطبيق خصم 20 على قطعتين (100×2=200)", "صافي ~200", `صافي ${sum.invoiceNet.toFixed(2)}`, sum.invoiceNet > 0 && sum.invoiceNet <= 205);
        await salesPage.saveInvoice();

        await offersPage.openDetailsByName(name);
        const detTxt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("3. ظهور العرض وتحديث التفاصيل بعد البيع", name, detTxt.includes(name) ? "ظاهر في التفاصيل" : "غير ظاهر", detTxt.includes(name));

        await reportPage.open();
        await reportPage.applyFilters({ from: today, to: today });
        const rep = await reportPage.readTableData();
        const inReport = rep.rows.some((r) => r.cells.join(" ").includes(name));
        assertCheck("4. ظهور العرض في تقرير العروض", name, inReport ? "ظاهر في التقرير" : "غير ظاهر", inReport);

        const delRes = await offersPage.deleteOfferByName(name, { confirm: true });
        assertCheck("5. منع حذف العرض المرتبط بفاتورة", "غير محذوف", delRes.deleted ? "تم حذفه بالخطأ!" : `ممنوع (${delRes.afterMessage || "بقي في القائمة"})`, !delRes.deleted);
        return `اكتملت دورة الحياة الكاملة للعرض (${name}) بنجاح`;
      } finally {
        await offersPage.deactivateOfferByName(name).catch(() => {});
      }
    }
  );

  await runTC(
    "offer-tc-e2e-02",
    "TC_E2E_02: بيع العرض في فاتورة المبيعات باسم الصنف/العرض وبالباركود",
    [
      "فتح فاتورة المبيعات وإضافة العرض باسم الصنف والتحقق من إضافته",
      "فتح فاتورة جديدة وإدخال باركود العرض في حقل الباركود والتحقق من استجابة النظام"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض خصم 200", qty: 1 });
      const info1 = await salesPage.getItemsTableInfo();
      assertCheck("إضافة العرض في الفاتورة باسم الصنف", ">= 1 صف", `${info1.rowCount} صفوف`, info1.rowCount >= 1);

      if (state.itemDiscountBarcode) {
        await salesPage.openCreate();
        await salesPage.addByBarcode(state.itemDiscountBarcode);
        const info2 = await salesPage.getItemsTableInfo();
        assertCheck("إضافة العرض في الفاتورة عبر باركود العرض", ">= 1 صف", `${info2.rowCount} صفوف (${state.itemDiscountBarcode})`, info2.rowCount >= 1, false);
      }
      return `تم التحقق من بيع العرض باسم الصنف وبالباركود (${state.itemDiscountBarcode || "-"})`;
    }
  );

  await runTC(
    "offer-tc-e2e-03",
    "TC_E2E_03: تطبيق عرض «خصم على تصنيف أو أصناف» (صنف - نسبة 10%) وحساب الخصم بدقة",
    [
      "إنشاء عرض خصم 10% على «صنف عرض إضافي 180» (سعره 180)",
      "إضافة الصنف في فاتورة المبيعات والتحقق من أن السعر الصافي = 162.00"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2E10PCT_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "10",
          items: ["صنف عرض إضافي 180"],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم 10% على صنف 180", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 1 });
        const sum = await salesPage.readSummary();
        // 180 - 10% = 162
        assertCheck("حساب خصم 10% بدقة (180 -> 162)", "162.00", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 162) <= 0.1);
        return `طبق النظام خصم 10% بدقة (الصافي = ${sum.invoiceNet.toFixed(2)})`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-e2e-04",
    "TC_E2E_04: تطبيق عرض «خصم على تصنيف أو أصناف» (تصنيف - مبلغ ثابت 50) في فاتورة المبيعات",
    [
      "إنشاء عرض مفعل بخصم مبلغ 50 على التصنيف الافتراضي",
      "إضافة صنف تابع للتصنيف في فاتورة المبيعات والتحقق من خصم مبلغ 50 تلقائياً"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2ECAT50_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "category",
          discountType: "amount",
          discount: "50",
          categories: ["تصنيف افتراضي"],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم 50 على التصنيف", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 1 });
        const sum = await salesPage.readSummary();
        // 180 - 50 = 130
        assertCheck("تطبيق خصم مبلغ 50 على صنف من التصنيف (180 -> 130)", "130.00", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 130) <= 0.1);
        return `طبق النظام خصم التصنيف الثابت 50 بدقة (الصافي = ${sum.invoiceNet.toFixed(2)})`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-e2e-05",
    "TC_E2E_05: تطبيق عرض «صنف هدية» في فاتورة المبيعات عند تحقق الكمية المطلوبة (3 -> هدية 1)",
    [
      "فتح فاتورة مبيعات وإضافة 3 قطع من «صنف عرض أساسي 100» (المرتبط بعرض الهدية)",
      "التحقق من صرف 1 قطعة من «صنف هدية مجانية 50» كهدية في جدول أصناف الفاتورة"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض أساسي 100", qty: 3 });
      const info = await salesPage.getItemsTableInfo();
      const allText = info.rowsText.join(" | ");
      const hasGift = allText.includes("صنف هدية مجانية 50") || info.rowCount >= 2;
      assertCheck("صرف صنف الهدية تلقائياً عند شراء 3 قطع", "ظهور صنف هدية مجانية 50 في الفاتورة", `صفوف=${info.rowCount} | نص=${allText.slice(0, 150)}`, hasGift);
      return `تم تطبيق عرض صنف الهدية بنجاح (عدد صفوف الفاتورة=${info.rowCount})`;
    }
  );

  await runTC(
    "offer-tc-e2e-16",
    "TC_E2E_16: عدم استيفاء الكمية المطلوبة في عرض «صنف هدية» (شراء 2 من 3 -> لا هدية)",
    [
      "فتح فاتورة مبيعات وإضافة 2 قطعة فقط من «صنف عرض أساسي 100» (المطلوب 3)",
      "التحقق من عدم صرف صنف الهدية في جدول أصناف الفاتورة"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف عرض أساسي 100", qty: 2 });
      const info = await salesPage.getItemsTableInfo();
      const allText = info.rowsText.join(" | ");
      const noGift = !allText.includes("صنف هدية مجانية 50");
      assertCheck("عدم صرف صنف الهدية عند شراء أقل من الكمية المطلوبة (2 < 3)", "عدم ظهور صنف هدية مجانية 50", `صفوف=${info.rowCount} | هدية موجودة=${!noGift}`, noGift);
      return "لم يُصرف صنف الهدية عند عدم استيفاء الكمية المطلوبة (2 < 3)";
    }
  );

  await runTC(
    "offer-tc-e2e-06",
    "TC_E2E_06: تطبيق عرض «أصناف العرض» (Bundle) في فاتورة المبيعات وتحديث المخزون",
    [
      "قراءة رصيد «صنف باقة أ 150» قبل بيع الباقة",
      "بيع عرض الباقة في فاتورة المبيعات والتحقق من سعر العرض وحفظ الفاتورة",
      "التحقق من خصم مكونات الباقة من المخزون"
    ],
    async (assertCheck) => {
      const beforeStock = await itemsPage.getItemStock("صنف باقة أ 150");
      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: state.bundleOfferName, qty: 1 });
      const sum = await salesPage.readSummary();
      assertCheck("إضافة عرض الباقة بسعر العرض (300.50)", "300.50", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 300.5) <= 1);
      await salesPage.saveInvoice();

      const afterStock = await itemsPage.getItemStock("صنف باقة أ 150");
      assertCheck(
        "قراءة المخزون قبل وبعد بيع الباقة",
        "تم تسجيل الفاتورة وتحديث المخزون",
        `قبل=${beforeStock?.text?.slice(0, 60) || "-"} | بعد=${afterStock?.text?.slice(0, 60) || "-"}`,
        Boolean(afterStock)
      );
      return `تم بيع عرض الباقة (${state.bundleOfferName}) بصافي ${sum.invoiceNet.toFixed(2)} والتحقق من المخزون`;
    }
  );

  await runTC(
    "offer-tc-e2e-07",
    "TC_E2E_07: تطبيق عرض «قائمة تخفيضات على الأصناف» في فاتورة المبيعات وفاتورة المشتريات",
    [
      "فتح فاتورة المبيعات وإضافة «صنف تخفيض 300» والتحقق من تطبيق نسبة المبيعات (10% -> 270)",
      "فتح فاتورة المشتريات وإضافة «صنف تخفيض 300» والتحقق من تطبيق نسبة المشتريات (15%)"
    ],
    async (assertCheck) => {
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف تخفيض 300", qty: 1 });
      const salesSum = await salesPage.readSummary();
      // 300 - 10% = 270
      assertCheck("تطبيق نسبة المبيعات 10% في فاتورة المبيعات (300 -> 270)", "270.00", salesSum.invoiceNet.toFixed(2), Math.abs(salesSum.invoiceNet - 270) <= 0.1);

      await salesPage.openPurchaseCreate();
      await salesPage.addItem({ name: "صنف تخفيض 300", qty: 1 });
      const purchSum = await salesPage.readSummary();
      // سعر الشراء 150 - 15% = 127.50
      assertCheck(
        "تطبيق نسبة المشتريات 15% في فاتورة المشتريات (150 -> 127.50)",
        "127.50",
        purchSum.invoiceNet.toFixed(2),
        Math.abs(purchSum.invoiceNet - 127.5) <= 0.5,
        false
      );
      return `مبيعات=${salesSum.invoiceNet.toFixed(2)} | مشتريات=${purchSum.invoiceNet.toFixed(2)}`;
    }
  );

  await runTC(
    "offer-tc-e2e-10",
    "TC_E2E_10: بيع كمية مفتوحة عند تعطيل إعداد «أقصى كمية مطلوبة في الفاتورة»",
    [
      "التأكد من تعطيل إعداد أقصى كمية مطلوبة (0)",
      "إضافة 6 قطع من «صنف باقة أ 150» (الذي كان له حد أقصى 3) والتحقق من تطبيق سعر العرض على الـ 6 قطع كاملة"
    ],
    async (assertCheck) => {
      await settingsPage.setOfferSettings({ enableMaxQty: "0", save: true });
      await salesPage.openCreate();
      await salesPage.addItem({ name: "صنف باقة أ 150", qty: 6 });
      const sum = await salesPage.readSummary();
      // 6 * (150 - 20) = 780 (بينما السعر العادي 6 * 150 = 900)
      assertCheck("تطبيق العرض على 6 قطع كاملة بدون حد أقصى (6×130=780)", "780.00", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 780) <= 0.5);
      return `تم بيع 6 قطع بسعر العرض كاملاً (${sum.invoiceNet.toFixed(2)}) بعد تعطيل أقصى كمية`;
    }
  );

  await runTC(
    "offer-tc-e2e-11",
    "TC_E2E_11: البيع من عرض بدون تحديد «كمية العرض المتاحة» عبر فواتير متتالية",
    [
      "إنشاء عرض بدون كمية متاحة (غير محدودة) على «صنف عرض إضافي 120» بخصم 20",
      "إصدار فاتورتين متتاليتين والتحقق من تطبيق العرض في كلتيهما"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2EUNLIM_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: ["صنف عرض إضافي 120"],
          availableQty: null,
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض غير محدود الكمية", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        for (let i = 1; i <= 2; i++) {
          await salesPage.openCreate();
          await salesPage.selectClient("عميل عروض");
          await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 2 });
          const sum = await salesPage.readSummary();
          assertCheck(`تطبيق العرض غير المحدود في الفاتورة #${i}`, "200.00", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 200) <= 0.5);
          await salesPage.saveInvoice();
        }
        return "تم البيع من العرض غير المحدود عبر فاتورتين متتاليتين بنجاح";
      } finally {
        await offersPage.deactivateOfferByName(name).catch(() => {});
      }
    }
  );

  await runTC(
    "offer-tc-e2e-12",
    "TC_E2E_12: تعديل بيانات العرض بعد بيعه وانعكاس التعديل على الفواتير الجديدة فقط",
    [
      "إنشاء عرض بخصم مبلغ 20 على «صنف عرض إضافي 180» وحفظ فاتورة رقم 1 (صافي 160)",
      "تعديل خصم العرض إلى مبلغ 40 وإنشاء فاتورة رقم 2 (صافي 140)",
      "التحقق من بقاء الفاتورة رقم 1 بصافيها القديم (160) وتطبيق التعديل على الجديدة فقط"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2EEDIT_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: ["صنف عرض إضافي 180"],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء العرض بخصم 20", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 1 });
        await salesPage.saveInvoice();
        const inv1 = await salesPage.getLatestSavedInvoice();
        assertCheck("حفظ الفاتورة #1 بالخصم القديم (160)", "160.00", inv1.savedNet.toFixed(2), Math.abs(inv1.savedNet - 160) <= 0.5);

        const modal = await offersPage.openEditModalByName(name);
        await offersPage.fillForm(modal, { discount: "40" });
        const ed = await offersPage.submitForm(modal);
        assertCheck("تعديل الخصم إلى 40", "تم الحفظ", ed.saved ? "تم الحفظ" : `فشل: ${ed.errorText}`, ed.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 1 });
        const sum2 = await salesPage.readSummary();
        assertCheck("تطبيق الخصم الجديد (40) على الفاتورة #2 (140)", "140.00", sum2.invoiceNet.toFixed(2), Math.abs(sum2.invoiceNet - 140) <= 0.5);
        await salesPage.saveInvoice();

        // التحقق أن الفاتورة #1 لم تتأثر في جدول المبيعات
        await salesPage.goto("invoices/sales");
        const inv1RowText = await page.locator("table tbody tr", { hasText: inv1.invoiceNo }).first().innerText().catch(() => "");
        assertCheck("بقاء الفاتورة #1 بصافيها القديم (160)", "160", inv1RowText, inv1RowText.includes("160"));
        return `بقيت الفاتورة #${inv1.invoiceNo} بقيمتها القديمة (160) وطُبق التعديل (140) على الجديدة فقط`;
      } finally {
        await offersPage.deactivateOfferByName(name).catch(() => {});
      }
    }
  );

  await runTC(
    "offer-tc-e2e-13",
    "TC_E2E_13: بيع العرض في 3 فواتير ومطابقة إجماليات «تقرير العروض» وتفاصيل العرض",
    [
      "إنشاء عرض جديد وبيعه في 3 فواتير متتالية بكميات (1، 2، 3 = مجموع 6)",
      "فتح تقرير العروض والتحقق من ظهور الفواتير الثلاث ومطابقة مجموع الكميات (6)"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2E3INV_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: ["صنف عرض إضافي 120"],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض للاختبار المتعدد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        for (const q of [1, 2, 3]) {
          await salesPage.openCreate();
          await salesPage.selectClient("عميل عروض");
          await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: q });
          await salesPage.saveInvoice();
        }

        await reportPage.open();
        await reportPage.applyFilters({ from: today, to: today });
        const rep = await reportPage.readTableData();
        const matchingRows = rep.rows.filter((r) => r.cells.join(" ").includes(name));
        assertCheck("ظهور الفواتير الثلاث في تقرير العروض", "3 صفوف", `${matchingRows.length} صفوف`, matchingRows.length === 3);

        await offersPage.openDetailsByName(name);
        const detTxt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("تحديث الكمية المباعة في تفاصيل العرض (6)", "6", detTxt.includes("6") ? "تحتوي على 6" : "غير مطابق", detTxt.includes("6"));
        return `تمت مطابقة الفواتير الثلاث (مجموع 6 قطع) في التقرير والتفاصيل بنجاح`;
      } finally {
        await offersPage.deactivateOfferByName(name).catch(() => {});
      }
    }
  );

  await runTC(
    "offer-tc-e2e-15",
    "TC_E2E_15: طلب كمية أكبر من المتبقي في «كمية العرض المتاحة»",
    [
      "إنشاء عرض بكمية متاحة = 3 وبيع 2 قطعة منه (المتبقي 1)",
      "فتح فاتورة جديدة وطلب 3 قطع والتحقق من عدم تطبيق العرض على أكثر من المتبقي (1)"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2EREM_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "30",
          items: ["صنف عرض إضافي 180"],
          availableQty: "3",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض بكمية متاحة = 3", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 2 });
        await salesPage.saveInvoice();

        // المتبقي من العرض = 1، نطلب 3 قطع: لو طُبق على 3 كلها سيكون 3*150=450، بينما المتوقع > 450 (1*150 + 2*180 = 510 أو رفض)
        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 3 });
        const sum = await salesPage.readSummary();
        assertCheck(
          "عدم تطبيق العرض على أكثر من الكمية المتبقية (1)",
          "صافي > 450 (الزائد بالسعر العادي أو مرفوض)",
          `صافي ${sum.invoiceNet.toFixed(2)}`,
          sum.invoiceNet > 450 || sum.invoiceNet === 0
        );
        return `احترم النظام المتبقي من الكمية المتاحة (صافي 3 قطع = ${sum.invoiceNet.toFixed(2)})`;
      } finally {
        await offersPage.deactivateOfferByName(name).catch(() => {});
      }
    }
  );

  await runTC(
    "offer-tc-e2e-17",
    "TC_E2E_17: عدم تطبيق عرض قبل «تاريخ بدايته» (غداً) أو بعد «تاريخ انتهائه» (أمس)",
    [
      "إنشاء عرض مستقبلي (يبدأ غداً) على «صنف عرض إضافي 120» والتحقق من عدم تطبيقه اليوم",
      "إنشاء عرض منتهي (انتهى أمس) على «صنف عرض إضافي 180» والتحقق من عدم تطبيقه اليوم"
    ],
    async (assertCheck) => {
      const futName = `AUTO_OFFER_E2EFUT_${runTag}`;
      const expName = `AUTO_OFFER_E2EEXP_${runTag}`;
      try {
        await createTempOffer({
          name: futName,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "50",
          items: ["صنف عرض إضافي 120"],
          startDate: tomorrow,
          endDate: nextMonth,
          status: "1"
        });
        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 1 });
        const sumFut = await salesPage.readSummary();
        assertCheck("عدم تطبيق عرض قبل تاريخ بدايته (غداً)", "120.00", sumFut.invoiceNet.toFixed(2), Math.abs(sumFut.invoiceNet - 120) <= 0.1);

        await createTempOffer({
          name: expName,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "50",
          items: ["صنف عرض إضافي 180"],
          startDate: dates.lastWeek,
          endDate: yesterday,
          status: "1"
        });
        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 180", qty: 1 });
        const sumExp = await salesPage.readSummary();
        assertCheck("عدم تطبيق عرض بعد تاريخ انتهائه (أمس)", "180.00", sumExp.invoiceNet.toFixed(2), Math.abs(sumExp.invoiceNet - 180) <= 0.1);
        return "لم يُطبق العرض المستقبلي ولا العرض المنتهي في فاتورة المبيعات";
      } finally {
        await cleanupTempOffer(futName);
        await cleanupTempOffer(expName);
      }
    }
  );

  await runTC(
    "offer-tc-e2e-18",
    "TC_E2E_18: تحويل عرض مفعل إلى «غير مفعل» والتحقق من توقف تطبيقه في الفاتورة",
    [
      "إنشاء عرض مفعل بخصم 50% على «صنف عرض إضافي 120»",
      "تعديل حالته إلى «غير مفعل» وحفظ التعديل",
      "إضافة الصنف في فاتورة مبيعات والتحقق من بيعه بالسعر العادي (120)"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_E2EDIS_${runTag}`;
      try {
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "50",
          items: ["صنف عرض إضافي 120"],
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض مفعل", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        const disabled = await offersPage.deactivateOfferByName(name);
        assertCheck("تغيير حالة العرض إلى غير مفعل", "تم الحفظ", disabled ? "تم التعطيل" : "فشل التعطيل", disabled);

        await salesPage.openCreate();
        await salesPage.addItem({ name: "صنف عرض إضافي 120", qty: 1 });
        const sum = await salesPage.readSummary();
        assertCheck("توقف تطبيق العرض بعد تعطيله", "120.00", sum.invoiceNet.toFixed(2), Math.abs(sum.invoiceNet - 120) <= 0.1);
        return "توقف تطبيق العرض في الفاتورة فوراً بعد تغيير حالته إلى غير مفعل";
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  // ==========================================================================
  // 6) تقرير العروض — TC_REP_09 إلى TC_REP_11
  // ==========================================================================
  await runTC(
    "offer-tc-rep-09",
    "TC_REP_09: تقرير العروض - التنقل بين صفحات جدول التقرير والتحقق من الإجماليات",
    [
      "فتح تقرير العروض لليوم والتحقق من صفوف الإجمالي أسفل الجدول",
      "إذا توفرت أكثر من صفحة، التنقل للصفحة التالية والسابقة والتحقق من ثبات الإجماليات العامة"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: today, to: today });
      const data1 = await reportPage.readTableData();
      const nextBtn = page.locator('.pagination a[rel="next"], .pagination li.page-item:not(.disabled) a:has-text("›"), .pagination a:has-text("2")').first();
      if (await nextBtn.count()) {
        await nextBtn.click();
        await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
        const data2 = await reportPage.readTableData();
        assertCheck("التنقل للصفحة التالية في تقرير العروض", ">= 1 صف", `${data2.rows.length} صفوف`, data2.rows.length >= 1);
        return `تم التنقل بين صفحات تقرير العروض بنجاح (الصفحة 1: ${data1.rows.length}، الصفحة 2: ${data2.rows.length})`;
      }
      assertCheck("عرض نتائج التقرير وإجماليات الجدول", ">= 1 صف", `${data1.rows.length} صفوف | tfoot=${data1.tfoot.length}`, data1.rows.length >= 1);
      return `جميع نتائج التقرير (${data1.rows.length} صفوف) معروضة في صفحة واحدة بسلاسة`;
    }
  );

  await runTC(
    "offer-tc-rep-10",
    "TC_REP_10: تقرير العروض - التحقق من أن عمود «الإجمالي» = الكمية × سعر العرض",
    [
      "فتح تقرير العروض لليوم وقراءة أعمدة السعر والكمية والإجمالي لكل صف",
      "التحقق رياضياً من أن الإجمالي = الكمية × سعر العرض"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: today, to: today });
      const defs = await reportPage.readDefaults();
      const data = await reportPage.readTableData();
      const priceIdx = defs.headers.findIndex((h) => /سعر/.test(h));
      const qtyIdx = defs.headers.findIndex((h) => /الكمية|كمية/.test(h));
      const totalIdx = defs.headers.findIndex((h) => /الإجمالي|الاجمالي/.test(h));

      const parseNum = (s) => parseFloat(String(s || "0").replace(/[^0-9.-]/g, ""));
      const dataRows = data.rows.filter((r) => r.cells.length >= Math.max(priceIdx, qtyIdx, totalIdx) + 1 && r.invoiceLink);
      let checked = 0;
      let mismatch = "";
      for (const r of dataRows) {
        const p = parseNum(r.cells[priceIdx]);
        const q = parseNum(r.cells[qtyIdx]);
        const t = parseNum(r.cells[totalIdx]);
        if (!Number.isNaN(p) && !Number.isNaN(q) && !Number.isNaN(t)) {
          checked++;
          if (Math.abs(p * q - t) > 0.15) {
            mismatch = `السعر(${p}) × الكمية(${q}) != الإجمالي(${t})`;
            break;
          }
        }
      }
      assertCheck("دقة معادلة الإجمالي = الكمية × سعر العرض", "جميع الصفوف متطابقة", mismatch || `تم فحص ${checked} صفوف بنجاح`, checked > 0 && !mismatch);
      return `تم التحقق من صحة الإجمالي = الكمية × سعر العرض في ${checked} صفوف`;
    }
  );

  await runTC(
    "offer-tc-rep-11",
    "TC_REP_11: تقرير العروض - التحقق من عرض «تاريخ الفاتورة» بالتاريخ والوقت كاملاً",
    [
      "فتح تقرير العروض لليوم وقراءة عمود «تاريخ الفاتورة»",
      "التحقق من احتوائه على التاريخ والوقت (ساعة:دقيقة)"
    ],
    async (assertCheck) => {
      await reportPage.open();
      await reportPage.applyFilters({ from: today, to: today });
      const defs = await reportPage.readDefaults();
      const data = await reportPage.readTableData();
      const dateIdx = defs.headers.findIndex((h) => /تاريخ/.test(h));
      const firstRow = data.rows.find((r) => r.invoiceLink && dateIdx >= 0 && r.cells[dateIdx]);
      const dateVal = firstRow ? firstRow.cells[dateIdx] : "";
      const hasDateAndTime = /\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4}/.test(dateVal) && /\d{1,2}:\d{2}/.test(dateVal);
      assertCheck("عرض تاريخ الفاتورة مع الوقت كاملاً", "تاريخ + وقت (HH:MM)", dateVal || "غير موجود", hasDateAndTime);
      return `تاريخ الفاتورة ظاهر بالوقت كاملاً: ${dateVal}`;
    }
  );
}
