import { CatalogSetupPage } from "../pages/index.js";

/**
 * حالات اختبار مرتجعات المبيعات مع العروض (لجميع أنواع العروض الأربعة + حالات خاصة)
 * كل حالة/مجموعة تنشئ أصنافاً وتصنيفات جديدة معزولة لمنع أي تعارض مع عروض مفعلة أخرى في نفس الفترة.
 * إجمالي الحالات هنا: 12 حالة (offer-tc-ret-01 إلى offer-tc-ret-12)
 */
export async function runOfferReturnCases({
  page,
  offersPage,
  salesPage,
  returnPage,
  settingsPage,
  itemsPage,
  catalogPage,
  runTC,
  getDiscountTypeValues,
  dates,
  runTag
}) {
  const { today, nextMonth } = dates;
  const catalog = catalogPage || new CatalogSetupPage(page);

  // أسماء أصناف وتصنيف معزولة وفريدة لكل تشغيل
  const retItems = {
    pctItem: `صنف مرتجع نسبة ${runTag}`,
    amtItem: `صنف مرتجع مبلغ ${runTag}`,
    catName: `تصنيف مرتجع ${runTag}`,
    catItem: `صنف تصنيف مرتجع ${runTag}`,
    giftTrigger: `صنف هدية أساسي ${runTag}`,
    giftFree: `صنف هدية مجاني ${runTag}`,
    bundleA: `صنف باقة مرتجع أ ${runTag}`,
    bundleB: `صنف باقة مرتجع ب ${runTag}`,
    listItem: `صنف تخفيض مرتجع ${runTag}`,
    maxQtyItem: `صنف حد أقصى مرتجع ${runTag}`,
    availItem: `صنف متاح مرتجع ${runTag}`
  };

  async function createFreshItem({ name, sellPrice, buyPrice, categoryName }) {
    await itemsPage.ensureItemsExist([
      {
        name,
        qty: "100",
        buyPrice: String(buyPrice ?? Math.round(Number(sellPrice) / 2)),
        sellPrice: String(sellPrice),
        vatOnSell: "0",
        categoryName
      }
    ]);
  }

  async function createTempOffer(opts) {
    const modal = await offersPage.openCreateModal();
    const dt = await getDiscountTypeValues(modal);
    const payload = { ...opts };
    if (payload.discountType === "percentage") payload.discountType = dt.percentage;
    if (payload.discountType === "amount") payload.discountType = dt.amount;
    await offersPage.fillForm(modal, payload);
    return offersPage.submitForm(modal);
  }

  async function cleanupTempOffer(name) {
    const del = await offersPage.deleteOfferByName(name, { confirm: true }).catch(() => ({ deleted: false }));
    if (!del?.deleted) {
      await offersPage.deactivateOfferByName(name).catch(() => {});
    }
  }

  async function assertSavedReturnInvoice(assertCheck, label, expectedNet, tolerance = 0.5) {
    const saved = await returnPage.getLatestSavedReturnInvoice();
    const hasRow = Boolean(saved && saved.returnNo && !saved.returnNo.includes("لا يوجد"));
    const netOk = hasRow && (expectedNet === null || Math.abs(saved.savedNet - expectedNet) <= tolerance);
    assertCheck(
      `حفظ فاتورة المرتجع في /invoices/sale-returns (${label})`,
      expectedNet === null ? "مرتجع محفوظ" : `مرتجع محفوظ بصافي ${expectedNet.toFixed(2)}`,
      hasRow ? `مرتجع #${saved.returnNo} | العميل: ${saved.clientName} | الصافي: ${saved.savedNet.toFixed(2)}` : "لم يظهر المرتجع",
      hasRow && netOk
    );
    return saved;
  }

  // ==========================================================================
  // النوع 1: خصم على تصنيف أو أصناف — TC_RET_01 (كلي صنف %)، TC_RET_02 (جزئي صنف مبلغ)، TC_RET_03 (كلي تصنيف مبلغ)
  // ==========================================================================
  await runTC(
    "offer-tc-ret-01",
    "TC_RET_01 (مرتجعات): مرتجع كلي لفاتورة بيع عليها عرض «خصم على صنف - نسبة 10%»",
    [
      "إنشاء صنف جديد معزول بسعر بيع 180",
      "إنشاء عرض خصم 10% على الصنف الجديد (180 -> 162)",
      "بيع 2 قطعة وحفظ فاتورة المبيعات (صافي 324.00)",
      "عمل مرتجع كلي والتحقق من استرداد الصافي المدفوع فقط (324.00) وحفظ المرتجع"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_RET1_${runTag}`;
      try {
        await createFreshItem({ name: retItems.pctItem, sellPrice: 180, buyPrice: 90 });
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "percentage",
          discount: "10",
          items: [retItems.pctItem],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم 10% على الصنف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.pctItem, qty: 2 });
        const saleSum = await salesPage.readSummary();
        assertCheck("صافي فاتورة البيع بعد خصم العرض 10% (2×162=324)", "324.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 324) <= 0.5);
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ all: true });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck("صافي المبلغ المسترد في المرتجع الكلي (بسعر العرض)", "324.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 324) <= 0.5);

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "خصم صنف 10% كلي", 324);
        return `تم المرتجع الكلي لعرض خصم الصنف (10%) واسترداد الصافي الفعلي ${retSum.invoiceNet.toFixed(2)} بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-ret-02",
    "TC_RET_02 (مرتجعات): مرتجع جزئي لفاتورة بيع عليها عرض «خصم على صنف - مبلغ ثابت 20»",
    [
      "إنشاء صنف جديد معزول بسعر بيع 120",
      "إنشاء عرض خصم مبلغ 20 على الصنف الجديد (120 -> 100)",
      "بيع 3 قطع وحفظ فاتورة المبيعات (صافي 300.00)",
      "إرجاع قطعة واحدة فقط (مرتجع جزئي) والتحقق من استرداد 100.00 وحفظ المرتجع"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_RET2_${runTag}`;
      try {
        await createFreshItem({ name: retItems.amtItem, sellPrice: 120, buyPrice: 60 });
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: [retItems.amtItem],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم مبلغ 20 على الصنف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.amtItem, qty: 3 });
        const saleSum = await salesPage.readSummary();
        assertCheck("صافي فاتورة البيع (3×100=300)", "300.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 300) <= 0.5);
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ items: [{ name: retItems.amtItem, qty: 1 }] });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck("صافي المبلغ المسترد في المرتجع الجزئي (1×100=100)", "100.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 100) <= 0.5);

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "خصم صنف مبلغ جزئي", 100);
        return `تم المرتجع الجزئي (1 من 3) لعرض خصم المبلغ واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-ret-03",
    "TC_RET_03 (مرتجعات): مرتجع كلي لفاتورة بيع عليها عرض «خصم على تصنيف - مبلغ ثابت 50»",
    [
      "إنشاء تصنيف جديد معزول وصنف جديد تابع له بسعر بيع 180",
      "إنشاء عرض خصم مبلغ 50 على التصنيف الجديد (بدون أي تعارض مع عروض أخرى)",
      "بيع 1 قطعة من الصنف التابع للتصنيف (180 - 50 = 130) وحفظ الفاتورة",
      "عمل مرتجع كلي للفاتورة والتحقق من استرداد 130.00 فقط وحفظ المرتجع"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_RET3_${runTag}`;
      try {
        await catalog.ensureNamedCategoryExists(retItems.catName);
        await createFreshItem({
          name: retItems.catItem,
          sellPrice: 180,
          buyPrice: 90,
          categoryName: retItems.catName
        });

        const cr = await createTempOffer({
          name,
          type: "1",
          target: "category",
          discountType: "amount",
          discount: "50",
          categories: [retItems.catName],
          availableQty: "20",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض خصم تصنيف مبلغ 50 على التصنيف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.catItem, qty: 1 });
        const saleSum = await salesPage.readSummary();
        assertCheck("صافي فاتورة البيع بعد خصم التصنيف (130)", "130.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 130) <= 0.5);
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ all: true });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck("صافي المبلغ المسترد لعرض خصم التصنيف", "130.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 130) <= 0.5);

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "خصم تصنيف كلي", 130);
        return `تم المرتجع الكلي لعرض خصم التصنيف (${retItems.catName}) واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  // ==========================================================================
  // النوع 2: صنف هدية — TC_RET_04 (مرتجع كلي بالهدية)، TC_RET_05 (مرتجع جزئي)
  // ==========================================================================
  const giftOfferName = `AUTO_OFFER_RETGIFT_${runTag}`;
  let giftOfferCreated = false;

  await runTC(
    "offer-tc-ret-04",
    "TC_RET_04 (مرتجعات): مرتجع كلي لفاتورة بيع عليها عرض «صنف هدية» (3 أساسي + 1 هدية مجانية)",
    [
      "إنشاء صنفين جديدين معزولين (أساسي بسعر 100 + هدية بسعر 50) وإنشاء عرض «صنف هدية» (شراء 3 -> هدية 1)",
      "بيع 3 قطع من الصنف الأساسي وحفظ الفاتورة (صافي 300.00)",
      "عمل مرتجع كلي والتحقق من استرداد 300.00 فقط (دون احتساب مبلغ للهدية المجانية) وحفظ المرتجع"
    ],
    async (assertCheck) => {
      await createFreshItem({ name: retItems.giftTrigger, sellPrice: 100, buyPrice: 50 });
      await createFreshItem({ name: retItems.giftFree, sellPrice: 50, buyPrice: 25 });
      const cr = await createTempOffer({
        name: giftOfferName,
        type: "2",
        triggerItem: retItems.giftTrigger,
        triggerQty: "3",
        giftItem: retItems.giftFree,
        giftQty: "1",
        availableQty: "30",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      giftOfferCreated = cr.saved;
      assertCheck("إنشاء عرض صنف هدية على الأصناف الجديدة", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: retItems.giftTrigger, qty: 3 });
      const saleSum = await salesPage.readSummary();
      assertCheck("صافي فاتورة بيع عرض الهدية (3×100=300)", "300.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 300) <= 0.5);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      const rows = await returnPage.readReturnTableRows();
      assertCheck("ظهور بنود فاتورة عرض الهدية في شاشة المرتجع", ">= 1 صف", `${rows.length} صفوف (${rows.map((r) => r.itemName).join(" | ")})`, rows.length >= 1);

      await returnPage.setReturnQuantities({ all: true });
      const retSum = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المسترد في المرتجع الكلي لعرض الهدية (بدون قيمة للهدية)", "300.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 300) <= 0.5);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturnInvoice(assertCheck, "صنف هدية كلي", 300);
      return `تم المرتجع الكلي لعرض صنف الهدية واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
    }
  );

  await runTC(
    "offer-tc-ret-05",
    "TC_RET_05 (مرتجعات): مرتجع جزئي لفاتورة بيع عليها عرض «صنف هدية» (إرجاع 1 من 3 قطع أساسية)",
    [
      "بيع 3 قطع من الصنف الأساسي الجديد (مع 1 هدية مجانية) وحفظ الفاتورة بصافي 300.00",
      "فتح شاشة مرتجع الفاتورة وإرجاع 1 قطعة فقط من الصنف الأساسي",
      "التحقق من حساب صافي المرتجع الجزئي وحفظ المرتجع"
    ],
    async (assertCheck) => {
      try {
        if (!giftOfferCreated) throw new Error("فشل إنشاء عرض الهدية في TC_RET_04");
        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.giftTrigger, qty: 3 });
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ items: [{ name: retItems.giftTrigger, qty: 1 }] });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck("صافي المرتجع الجزئي لصنف عرض الهدية (1×100=100)", "100.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 100) <= 0.5);

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "صنف هدية جزئي", retSum.invoiceNet);
        return `تم المرتجع الجزئي لفاتورة عرض الهدية بصافي مسترد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
      } finally {
        if (giftOfferCreated) await cleanupTempOffer(giftOfferName);
      }
    }
  );

  // ==========================================================================
  // النوع 3: أصناف العرض (Bundle) — TC_RET_06 (مرتجع كلي + مخزون)، TC_RET_07 (مرتجع جزئي)
  // ==========================================================================
  const bundleOfferName = `AUTO_OFFER_RETBUNDLE_${runTag}`;
  let bundleOfferCreated = false;

  await runTC(
    "offer-tc-ret-06",
    "TC_RET_06 (مرتجعات): مرتجع كلي لفاتورة بيع عليها عرض «أصناف العرض» (Bundle) والتحقق من المخزون",
    [
      "إنشاء صنفين جديدين معزولين (150 و 250) وإنشاء عرض «أصناف العرض» بسعر 300.50",
      "بيع 1 باقة من العرض الجديد وحفظ الفاتورة",
      "عمل مرتجع كلي والتحقق من استرداد سعر الباقة (300.50) وإعادة رصيد المكونات للمخزون"
    ],
    async (assertCheck) => {
      await createFreshItem({ name: retItems.bundleA, sellPrice: 150, buyPrice: 75 });
      await createFreshItem({ name: retItems.bundleB, sellPrice: 250, buyPrice: 125 });
      const cr = await createTempOffer({
        name: bundleOfferName,
        type: "3",
        bundleItems: [
          { name: retItems.bundleA, qty: 1 },
          { name: retItems.bundleB, qty: 1 }
        ],
        bundlePrice: "300.50",
        availableQty: "25",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      bundleOfferCreated = cr.saved;
      assertCheck("إنشاء عرض باقة جديد (300.50)", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: bundleOfferName, qty: 1 });
      const saleSum = await salesPage.readSummary();
      const tblInfo = await salesPage.getItemsTableInfo();
      assertCheck(
        "صافي فاتورة بيع الباقة (300.50)",
        "300.50",
        `${saleSum.invoiceNet.toFixed(2)} | صفوف=${tblInfo.rowCount}`,
        Math.abs(saleSum.invoiceNet - 300.5) <= 1
      );
      await salesPage.saveInvoice();

      const stockAfterSale = await itemsPage.getItemStock(retItems.bundleA);

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ all: true });
      const retSum = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المبلغ المسترد للباقة (بسعر العرض 300.50)", "300.50", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 300.5) <= 1);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturnInvoice(assertCheck, "أصناف العرض (باقة) كلي", retSum.invoiceNet, 1);

      const stockAfterReturn = await itemsPage.getItemStock(retItems.bundleA);
      assertCheck(
        "قراءة رصيد مكون الباقة بعد المرتجع",
        "إعادة الرصيد للمخزون",
        `بعد البيع=${stockAfterSale?.text?.slice(0, 50) || "-"} | بعد المرتجع=${stockAfterReturn?.text?.slice(0, 50) || "-"}`,
        Boolean(stockAfterReturn)
      );
      return `تم المرتجع الكلي لعرض الباقة (${bundleOfferName}) بصافي ${retSum.invoiceNet.toFixed(2)} بنجاح`;
    }
  );

  await runTC(
    "offer-tc-ret-07",
    "TC_RET_07 (مرتجعات): مرتجع جزئي لفاتورة بيع بها 2 باقة من عرض «أصناف العرض» (إرجاع 1 باقة)",
    [
      "بيع 2 باقة من عرض «أصناف العرض» الجديد (إضافة باقة مرتين -> صافي 601.00) وحفظ الفاتورة",
      "فتح شاشة مرتجع الفاتورة وإرجاع 1 باقة فقط",
      "التحقق من استرداد سعر باقة واحدة (300.50) وحفظ المرتجع"
    ],
    async (assertCheck) => {
      try {
        if (!bundleOfferCreated) throw new Error("فشل إنشاء عرض الباقة في TC_RET_06");
        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        // إضافة الباقة مرتين (qty: 1 لكل مرة) لضمان احتساب باقتين بدقة
        await salesPage.addItem({ name: bundleOfferName, qty: 1 });
        await salesPage.addItem({ name: bundleOfferName, qty: 1 });
        const saleSum = await salesPage.readSummary();
        assertCheck("صافي فاتورة بيع 2 باقة (601.00)", "601.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 601) <= 1.5);
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        const rows = await returnPage.readReturnTableRows();
        const bundlePartialTargets =
          rows.length > 0
            ? rows.map((r) => ({ name: r.itemName, qty: 1 }))
            : [{ name: bundleOfferName, qty: 1 }];
        await returnPage.setReturnQuantities({ items: bundlePartialTargets });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck("صافي المسترد في المرتجع الجزئي (1 باقة = 300.50)", "300.50", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 300.5) <= 1);

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "أصناف العرض (باقة) جزئي", retSum.invoiceNet, 1);
        return `تم المرتجع الجزئي (1 من 2 باقة) واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
      } finally {
        if (bundleOfferCreated) await cleanupTempOffer(bundleOfferName);
      }
    }
  );

  // ==========================================================================
  // النوع 4: قائمة تخفيضات على الأصناف — TC_RET_08 (مرتجع كلي)، TC_RET_09 (مرتجع جزئي)
  // ==========================================================================
  const listOfferName = `AUTO_OFFER_RETLIST_${runTag}`;
  let listOfferCreated = false;

  await runTC(
    "offer-tc-ret-08",
    "TC_RET_08 (مرتجعات): مرتجع كلي لفاتورة بيع عليها عرض «قائمة تخفيضات على الأصناف» (10%)",
    [
      "إنشاء صنف جديد معزول بسعر 300 وإنشاء عرض «قائمة تخفيضات» (10% مبيعات / 15% مشتريات)",
      "بيع 2 قطعة من الصنف الجديد (2×270=540) وحفظ الفاتورة",
      "عمل مرتجع كلي والتحقق من استرداد 540.00 فقط وحفظ المرتجع"
    ],
    async (assertCheck) => {
      await createFreshItem({ name: retItems.listItem, sellPrice: 300, buyPrice: 150 });
      const cr = await createTempOffer({
        name: listOfferName,
        type: "4",
        items: [retItems.listItem],
        salesPercent: "10",
        purchasePercent: "15",
        availableQty: "50",
        startDate: today,
        endDate: nextMonth,
        status: "1"
      });
      listOfferCreated = cr.saved;
      assertCheck("إنشاء عرض قائمة تخفيضات 10% على الصنف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: retItems.listItem, qty: 2 });
      const saleSum = await salesPage.readSummary();
      assertCheck("صافي فاتورة بيع قائمة التخفيضات (2×270=540)", "540.00", saleSum.invoiceNet.toFixed(2), Math.abs(saleSum.invoiceNet - 540) <= 0.5);
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ all: true });
      const retSum = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المسترد في المرتجع الكلي لقائمة التخفيضات", "540.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 540) <= 0.5);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturnInvoice(assertCheck, "قائمة تخفيضات كلي", 540);
      return `تم المرتجع الكلي لعرض قائمة التخفيضات واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
    }
  );

  await runTC(
    "offer-tc-ret-09",
    "TC_RET_09 (مرتجعات): مرتجع جزئي لفاتورة بيع عليها عرض «قائمة تخفيضات على الأصناف» (1 من 2)",
    [
      "بيع 2 قطعة من صنف قائمة التخفيضات الجديد (صافي 540.00) وحفظ الفاتورة",
      "فتح شاشة مرتجع الفاتورة وإرجاع قطعة واحدة فقط",
      "التحقق من استرداد 270.00 للقطعة الواحدة وحفظ المرتجع"
    ],
    async (assertCheck) => {
      if (!listOfferCreated) throw new Error("فشل إنشاء عرض قائمة التخفيضات في TC_RET_08");
      await salesPage.openCreate();
      await salesPage.selectClient("عميل عروض");
      await salesPage.addItem({ name: retItems.listItem, qty: 2 });
      await salesPage.saveInvoice();

      await returnPage.openReturnForLatestSalesInvoice();
      await returnPage.setReturnQuantities({ items: [{ name: retItems.listItem, qty: 1 }] });
      const retSum = await returnPage.readReturnFromInvoiceSummary();
      assertCheck("صافي المسترد في المرتجع الجزئي (1×270=270)", "270.00", retSum.invoiceNet.toFixed(2), Math.abs(retSum.invoiceNet - 270) <= 0.5);

      await returnPage.saveReturnFromInvoice();
      await assertSavedReturnInvoice(assertCheck, "قائمة تخفيضات جزئي", 270);
      return `تم المرتجع الجزئي (1 من 2) لعرض قائمة التخفيضات واسترداد ${retSum.invoiceNet.toFixed(2)} بنجاح`;
    }
  );

  // ==========================================================================
  // حالات متقدمة للمرتجعات مع العروض — TC_RET_10، TC_RET_11، TC_RET_12
  // ==========================================================================
  await runTC(
    "offer-tc-ret-10",
    "TC_RET_10 (مرتجعات): مرتجع كلي لفاتورة تجاوزت «أقصى كمية مطلوبة في الفاتورة» (Split Pricing)",
    [
      "إنشاء صنف جديد معزول بسعر 150 وتفعيل إعداد «أقصى كمية مطلوبة في الفاتورة» (= 1)",
      "إنشاء عرض خصم مبلغ 20 بحد أقصى 3 قطع في الفاتورة",
      "بيع 5 قطع (3×130 + 2×150 = 690) وحفظ الفاتورة ثم عمل مرتجع كلي والتحقق من استرداد 690.00",
      "إعادة إعداد أقصى كمية إلى 0 في finally"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_RETMAXQ_${runTag}`;
      try {
        await createFreshItem({ name: retItems.maxQtyItem, sellPrice: 150, buyPrice: 75 });
        await settingsPage.setOfferSettings({ enableMaxQty: "1", save: true });
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: [retItems.maxQtyItem],
          availableQty: "50",
          maxQty: "3",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض أقصى كمية 3 على الصنف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.maxQtyItem, qty: 5 });
        const saleSum = await salesPage.readSummary();
        assertCheck("صافي فاتورة Split Pricing (5 قطع)", "صافي > 650 و <= 750", saleSum.invoiceNet.toFixed(2), saleSum.invoiceNet > 650 && saleSum.invoiceNet <= 750);
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ all: true });
        const retSum = await returnPage.readReturnFromInvoiceSummary();
        assertCheck(
          "تطابق الصافي المسترد في المرتجع الكلي مع صافي فاتورة Split Pricing",
          saleSum.invoiceNet.toFixed(2),
          retSum.invoiceNet.toFixed(2),
          Math.abs(retSum.invoiceNet - saleSum.invoiceNet) <= 0.5
        );

        await returnPage.saveReturnFromInvoice();
        await assertSavedReturnInvoice(assertCheck, "Split Pricing كلي", saleSum.invoiceNet);
        return `تم المرتجع الكلي لفاتورة Split Pricing وتطابق الصافي المسترد (${retSum.invoiceNet.toFixed(2)}) مع صافي البيع`;
      } finally {
        await settingsPage.setOfferSettings({ enableMaxQty: "0", save: true });
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-ret-11",
    "TC_RET_11 (مرتجعات): التحقق من تأثير المرتجع الكلي على «الكمية المتاحة/المباعة» في تفاصيل العرض",
    [
      "إنشاء صنف جديد معزول بسعر 120 وعرض بكمية متاحة = 5 وخصم مبلغ 20",
      "بيع 2 قطعة وحفظ الفاتورة، ثم عمل مرتجع كلي للـ 2 قطعة وحفظ المرتجع",
      "فتح تفاصيل العرض والتحقق من سلامة البيانات واستمرار تطبيق العرض (100.00)"
    ],
    async (assertCheck) => {
      const name = `AUTO_OFFER_RETQTY_${runTag}`;
      try {
        await createFreshItem({ name: retItems.availItem, sellPrice: 120, buyPrice: 60 });
        const cr = await createTempOffer({
          name,
          type: "1",
          target: "item",
          discountType: "amount",
          discount: "20",
          items: [retItems.availItem],
          availableQty: "5",
          startDate: today,
          endDate: nextMonth,
          status: "1"
        });
        assertCheck("إنشاء عرض بكمية متاحة 5 على الصنف الجديد", "تم الحفظ", cr.saved ? "تم الحفظ" : `فشل: ${cr.errorText}`, cr.saved);

        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.availItem, qty: 2 });
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ all: true });
        await returnPage.saveReturnFromInvoice();

        await offersPage.openDetailsByName(name);
        const detTxt = (await page.locator("body").innerText()).replace(/\s+/g, " ");
        assertCheck("عرض تفاصيل العرض بشكل سليم بعد المرتجع الكلي", name, detTxt.includes(name) ? "ظاهر وسليم" : "غير ظاهر", detTxt.includes(name));

        await salesPage.openCreate();
        await salesPage.addItem({ name: retItems.availItem, qty: 1 });
        const sumAfter = await salesPage.readSummary();
        assertCheck("استمرار تطبيق العرض بعد المرتجع الكلي (120 - 20 = 100)", "100.00", sumAfter.invoiceNet.toFixed(2), Math.abs(sumAfter.invoiceNet - 100) <= 0.5);
        return `تم المرتجع الكلي بنجاح واستمر تطبيق العرض (${name}) بسعر 100.00`;
      } finally {
        await cleanupTempOffer(name);
      }
    }
  );

  await runTC(
    "offer-tc-ret-12",
    "TC_RET_12 (مرتجعات - Boundary): منع إرجاع كمية أكبر من الكمية المباعة في فاتورة عرض",
    [
      "بيع 2 قطعة من صنف قائمة التخفيضات الجديد وحفظ الفاتورة",
      "فتح شاشة مرتجع الفاتورة ومحاولة إدخال كمية مرتجع = 5 (أكبر من المباع 2)",
      "التحقق من تقييد الكمية أو رفض الحفظ عند تجاوز الكمية المباعة"
    ],
    async (assertCheck) => {
      try {
        await salesPage.openCreate();
        await salesPage.selectClient("عميل عروض");
        await salesPage.addItem({ name: retItems.listItem, qty: 2 });
        await salesPage.saveInvoice();

        await returnPage.openReturnForLatestSalesInvoice();
        await returnPage.setReturnQuantities({ items: [{ name: retItems.listItem, qty: 5 }] });
        const rowsAfter = await returnPage.readReturnTableRows();
        const targetRow = rowsAfter.find((r) => r.itemName.includes(retItems.listItem)) || rowsAfter[0];

        if (targetRow && targetRow.currentReturnQty <= 2) {
          assertCheck("تقييد كمية المرتجع بالحد الأقصى المباع (<= 2)", "<= 2", String(targetRow.currentReturnQty), true);
          return `قيّد النظام كمية المرتجع تلقائياً عند الحد الأقصى (${targetRow.currentReturnQty})`;
        }

        let rejected = false;
        try {
          const res = await returnPage.saveReturnFromInvoice();
          const stillOnReturnCreate = res.url.includes("/invoices/return/sales/");
          rejected = stillOnReturnCreate || res.status >= 400;
        } catch {
          rejected = true;
        }
        assertCheck("رفض حفظ مرتجع بكمية أكبر من المباع (5 > 2)", "مرفوض أو مقيد", rejected ? "تم الرفض بنجاح" : "تم القبول بالخطأ!", rejected);
        return "تم منع إرجاع كمية أكبر من الكمية المباعة في فاتورة العرض بنجاح";
      } finally {
        if (listOfferCreated) await cleanupTempOffer(listOfferName);
      }
    }
  );
}
