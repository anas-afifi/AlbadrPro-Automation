import { BasePage } from "./BasePage.js";

export class SalesInvoicePage extends BasePage {
  constructor(page) {
    super(page);
    this.couponCodeInput = page.locator("#coupon_code");
    this.itemSearchContainer = page.locator("select#search-item + .select2-container").first();
    this.itemQuantityInput = page.locator("#item-quantity");
    this.itemDiscountInput = page.locator("#item_discount");
    this.prependItemBtn = page.locator("#prepend-item");
    this.invoiceDiscountInput = page.locator("#invoice_discount");
    this.saveInvoiceBtn = page.locator("#save-invoice");
  }

  async openCreate() {
    await this.goto("invoices/sales/create");
    await this.couponCodeInput.waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(400);
  }

  async selectClient(clientName) {
    const val = await this.page.locator("#clients option").evaluateAll((opts, name) => {
      const found = opts.find((o) => o.textContent.includes(name));
      return found ? found.value : null;
    }, clientName);
    if (!val) throw new Error(`لم يتم العثور على العميل (${clientName}) في قائمة العملاء`);
    await this.setSelectValue("clients", val);
    await this.page.waitForTimeout(400);
  }

  async addItem({ name, qty = 1, itemDiscount = 0, itemDiscountPercentage = false }) {
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const getTotalQty = () => this.page.evaluate(() => parseFloat(document.getElementById("total_quantity")?.value || "0"));
    const beforeTotalQty = await getTotalQty();

    const pickAndAddOnce = async (targetQty) => {
      const qtyBeforePick = await getTotalQty();
      await this.itemSearchContainer.waitFor({ state: "visible", timeout: 10000 });
      await this.itemSearchContainer.click();
      const s2Input = this.page.locator(".select2-container--open .select2-search__field").first();
      await s2Input.waitFor({ state: "visible", timeout: 8000 });
      await s2Input.fill(name);
      const anyOpt = this.page
        .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)")
        .first();
      await anyOpt.waitFor({ state: "visible", timeout: 10000 });
      await this.page.waitForTimeout(400);

      const autoAddCalcPromise = this.page
        .waitForResponse((r) => r.url().includes("invoice/items/discount"), { timeout: 2000 })
        .catch(() => null);

      const exactOpt = this.page
        .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", {
          hasText: new RegExp("(?<!\\d)" + escapeRegex(name) + "(?!\\d)")
        })
        .first();
      if (await exactOpt.count()) {
        await exactOpt.click();
      } else {
        const opt = this.page
          .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", { hasText: name })
          .first();
        await opt.waitFor({ state: "visible", timeout: 10000 });
        await opt.click();
      }

      // بعض العروض (مثل أصناف العرض / Bundle) تُضاف تلقائياً لجدول الفاتورة بمجرد اختيارها من القائمة دون الضغط على زر الإضافة
      await autoAddCalcPromise;
      await this.page.waitForTimeout(350);
      const qtyAfterPick = await getTotalQty();
      if (qtyAfterPick > qtyBeforePick) {
        return;
      }

      // انتظار اكتمال تحميل سعر الصنف وبيانات الضريبة قبل تعديل الكمية
      await this.page
        .waitForFunction(() => parseFloat(document.getElementById("item-total-sale-price")?.value || "0") > 0, { timeout: 6000 })
        .catch(() => {});
      await this.page.waitForTimeout(300);

      if (targetQty !== 1) {
        await this.itemQuantityInput.click();
        await this.itemQuantityInput.fill(String(targetQty));
        await this.itemQuantityInput.press("Tab");
        await this.page.evaluate((q) => {
          const el = document.getElementById("item-quantity");
          if (el) {
            el.value = String(q);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("keyup", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            if (window.jQuery) window.jQuery(el).val(String(q)).trigger("input").trigger("keyup").trigger("change");
          }
        }, targetQty);
        await this.page.waitForTimeout(350);
      }

      if (itemDiscount > 0) {
        const radioId = itemDiscountPercentage ? "#item_discount_percentage" : "#item_discount_amount";
        await this.setRadioChecked(radioId);
        await this.itemDiscountInput.fill(String(itemDiscount));
        await this.page.waitForTimeout(250);
      }

      const calcPromise = this.page
        .waitForResponse((r) => r.url().includes("invoice/items/discount"), { timeout: 10000 })
        .catch(() => null);
      await this.prependItemBtn.click();
      await calcPromise;
      await this.page.waitForTimeout(500);
    };

    await pickAndAddOnce(qty);

    if (qty > 1) {
      const added = Math.round((await getTotalQty()) - beforeTotalQty);
      for (let rem = qty - added; rem > 0; rem--) {
        await pickAndAddOnce(1);
      }
    }
  }

  async removeFirstItem() {
    const delBtn = this.page
      .locator("#items-table tbody tr .delete-item, #items-table tbody tr button.btn-danger, table tbody tr a.delete-item, table tbody tr .fa-trash")
      .first();
    const calcPromise = this.page
      .waitForResponse((r) => r.url().includes("invoice/items/discount"), { timeout: 10000 })
      .catch(() => null);
    await delBtn.click();
    await calcPromise;
    await this.page.waitForTimeout(600);
  }

  async applyInvoiceDiscount(value, isPercentage = true) {
    const radioId = isPercentage ? "#discount_percentage" : "#discount_amount";
    await this.setRadioChecked(radioId);
    const calcPromise = this.page
      .waitForResponse((r) => r.url().includes("invoice/items/discount"), { timeout: 10000 })
      .catch(() => null);
    await this.invoiceDiscountInput.click();
    await this.invoiceDiscountInput.fill(String(value));
    await this.invoiceDiscountInput.press("Tab");
    await this.page.evaluate(() => {
      if (typeof window.checkDiscount === "function") window.checkDiscount();
      else if (window.jQuery) window.jQuery("#invoice_discount").trigger("keyup").trigger("change");
    });
    await calcPromise;
    await this.page.waitForTimeout(700);
  }

  async readSummary() {
    return this.page.evaluate(() => ({
      couponDiscount: parseFloat(document.getElementById("coupon-discount-display")?.value || "0"),
      invoiceVats: parseFloat(document.getElementById("invoice_vats")?.value || "0"),
      invoiceNet: parseFloat(document.getElementById("invoice_net")?.value || "0"),
      invoiceTotal: parseFloat(document.getElementById("invoice_total")?.value || "0")
    }));
  }

  async applyCoupon(code) {
    const calcPromise = this.page
      .waitForResponse((r) => r.url().includes("invoice/items/discount"), { timeout: 10000 })
      .catch(() => null);
    await this.couponCodeInput.fill(code);
    await this.page.evaluate(() => {
      if (window.jQuery) window.jQuery("#coupon_code").trigger("input").trigger("change");
    });
    await calcPromise;
    await this.page
      .waitForFunction(
        (c) => !c || (window.couponState && String(window.couponState.code || "").toLowerCase() === c.toLowerCase()),
        code,
        { timeout: 8000 }
      )
      .catch(() => {});
    await this.page.waitForTimeout(400);

    return this.page.evaluate(() => {
      const msgEl = document.querySelector(".coupon-message");
      return {
        couponDiscount: parseFloat(document.getElementById("coupon-discount-display")?.value || "0"),
        invoiceVats: parseFloat(document.getElementById("invoice_vats")?.value || "0"),
        invoiceNet: parseFloat(document.getElementById("invoice_net")?.value || "0"),
        invoiceTotal: parseFloat(document.getElementById("invoice_total")?.value || "0"),
        message: msgEl && !msgEl.classList.contains("hidden") ? msgEl.innerText.trim() : "",
        valid: !!(window.couponState && window.couponState.valid),
        serverMessage: window.couponState?.message || ""
      };
    });
  }

  async saveInvoice() {
    await this.page.evaluate(() => {
      window.open = () => null;
    });
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForFunction(() => !window.invoiceCalculationPending, { timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(2000);

    for (let attempt = 0; attempt < 4; attempt++) {
      const savePromise = this.page
        .waitForResponse(
          (r) => /\/invoices\/sales(\/store)?\/?$/i.test(new URL(r.url()).pathname) && r.request().method() === "POST",
          { timeout: 15000 }
        )
        .catch(() => null);

      await this.saveInvoiceBtn.click();
      const resp = await savePromise;
      await this.page.waitForTimeout(1200);

      const toastText = await this.page
        .locator(".toast:visible, .swal2-popup:visible, .alert-success:visible")
        .allInnerTexts()
        .then((a) => a.join(" "))
        .catch(() => "");

      if (toastText.includes("انتظر اكتمال")) {
        await this.page.waitForTimeout(2000);
        continue;
      }
      if ((resp && resp.status() < 400) || toastText.includes("تم حفظ الفاتورة")) {
        return { status: resp ? resp.status() : 200 };
      }
      await this.page.waitForTimeout(1000);
    }
    throw new Error("لم يتم تأكيد حفظ فاتورة المبيعات");
  }

  async getLatestSavedInvoice() {
    await this.goto("invoices/sales");
    await this.page.waitForTimeout(500);
    return this.page.evaluate(() => {
      const tr = document.querySelector("table tbody tr");
      if (!tr) return null;
      const tds = Array.from(tr.querySelectorAll("td")).map((td) => td.innerText.trim().replace(/\s+/g, " "));
      const returnAnchor = Array.from(tr.querySelectorAll("a")).find(
        (a) => (a.getAttribute("href") || "").includes("/invoices/return/sales/") || (a.innerText || "").includes("مرتجع")
      );
      return {
        invoiceNo: tds[1] || "",
        clientName: tds[2] || "",
        date: tds[4] || "",
        savedNetText: tds[7] || "",
        savedNet: parseFloat((tds[7] || "0").replace(/[^0-9.-]/g, "")),
        returnHref: returnAnchor ? returnAnchor.href : ""
      };
    });
  }

  async addByBarcode(barcode) {
    const bcInput = this.page.locator('#search-barcode, input[name*="barcode"], input[placeholder*="باركود"]').first();
    await bcInput.waitFor({ state: "visible", timeout: 8000 });
    await bcInput.fill(String(barcode));
    const calcPromise = this.page
      .waitForResponse((r) => /invoice|item|barcode|offer/i.test(r.url()), { timeout: 6000 })
      .catch(() => null);
    await bcInput.press("Enter");
    await calcPromise;
    await this.page.waitForTimeout(700);
  }

  async getItemsTableInfo() {
    return this.page.evaluate(() => {
      const rows = Array.from(
        document.querySelectorAll("#items-table tbody tr, table.invoice-items tbody tr, table.zui-table.mb-0 tbody tr")
      );
      return {
        rowCount: rows.length,
        rowsText: rows.map((tr) => tr.innerText.replace(/\s+/g, " ").trim()),
        totalQty: parseFloat(document.getElementById("total_quantity")?.value || "0")
      };
    });
  }

  async openPurchaseCreate() {
    await this.goto("invoices/purchases/create");
    await this.itemSearchContainer.waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(400);
  }
}
