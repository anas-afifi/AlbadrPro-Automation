import { BasePage } from "./BasePage.js";

export class SalesReturnPage extends BasePage {
  constructor(page) {
    super(page);
    this.itemSearchContainer = page.locator("select#search-item + .select2-container").first();
    this.itemQuantityInput = page.locator("#item-quantity");
    this.prependItemBtn = page.locator("#prepend-item");
    this.saveInvoiceBtn = page.locator("#save-invoice");
  }

  async openCreate() {
    await this.goto("invoices/sale-returns/create");
    await this.itemSearchContainer.waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(400);
  }

  async selectClient(clientName) {
    const val = await this.page.locator("#clients option").evaluateAll((opts, name) => {
      const found = opts.find((o) => o.textContent.includes(name));
      return found ? found.value : null;
    }, clientName);
    if (!val) throw new Error(`لم يتم العثور على العميل (${clientName}) في فاتورة مرتجع المبيعات`);
    await this.setSelectValue("clients", val);
    await this.page.waitForTimeout(400);
  }

  async addItem({ name, qty = 1 }) {
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await this.itemSearchContainer.click();
    const s2Input = this.page.locator(".select2-container--open .select2-search__field").first();
    await s2Input.waitFor({ state: "visible", timeout: 8000 });
    await s2Input.fill(name);
    await this.page.waitForTimeout(800);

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

    await this.page
      .waitForFunction(() => parseFloat(document.getElementById("item-total-sale-price")?.value || "0") > 0, { timeout: 6000 })
      .catch(() => {});
    await this.page.waitForTimeout(300);

    if (qty !== 1) {
      await this.itemQuantityInput.click();
      await this.itemQuantityInput.fill(String(qty));
      await this.itemQuantityInput.press("Tab");
      await this.page.evaluate((q) => {
        const el = document.getElementById("item-quantity");
        if (el) {
          el.value = String(q);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(el).val(String(q)).trigger("input").trigger("change");
        }
      }, qty);
      await this.page.waitForTimeout(350);
    }

    await this.prependItemBtn.click();
    await this.page.waitForTimeout(700);
  }

  async saveReturnInvoice() {
    await this.page.evaluate(() => {
      window.open = () => null;
    });
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForFunction(() => !window.invoiceCalculationPending, { timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(1000);

    const savePromise = this.page
      .waitForResponse(
        (r) => /\/invoices\/sale-returns/i.test(new URL(r.url()).pathname) && r.request().method() === "POST",
        { timeout: 20000 }
      )
      .catch(() => null);

    await this.saveInvoiceBtn.click();
    const resp = await savePromise;
    await this.page.waitForTimeout(1200);

    if (resp && resp.status() >= 400) {
      throw new Error(`فشل حفظ فاتورة مرتجع المبيعات (HTTP ${resp.status()})`);
    }
    return { status: resp ? resp.status() : 200 };
  }

  // ==========================================================================
  // مرتجع من فاتورة مبيعات محفوظة (/invoices/return/sales/:id/create)
  // ==========================================================================
  async openReturnForLatestSalesInvoice() {
    await this.goto("invoices/sales");
    await this.page.waitForTimeout(500);
    const info = await this.page.evaluate(() => {
      const tr = document.querySelector("table tbody tr");
      if (!tr) return null;
      const tds = Array.from(tr.querySelectorAll("td")).map((td) => td.innerText.trim().replace(/\s+/g, " "));
      const retLink = tr.querySelector('a[href*="/invoices/return/sales/"]');
      return {
        invoiceNo: tds[1] || "",
        clientName: tds[2] || "",
        savedNet: parseFloat((tds[7] || "0").replace(/[^0-9.-]/g, "")),
        returnUrl: retLink ? retLink.href : ""
      };
    });
    if (!info || !info.returnUrl) {
      throw new Error("لم يتم العثور على زر «انشاء مرتجع» لأحدث فاتورة مبيعات في /invoices/sales");
    }
    await this.openReturnByUrl(info.returnUrl);
    return info;
  }

  async openReturnByUrl(returnUrl) {
    await this.goto(returnUrl);
    await this.page.locator("input.quantity_to_be_returned").first().waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(400);
  }

  /**
   * تحديد الكميات المراد إرجاعها في شاشة مرتجع الفاتورة:
   * - إذا مررت `{ all: true }` يتم إرجاع كامل الكمية المتبقية لكل الأصناف.
   * - أو تمرير `{ items: [{ name: "اسم الصنف", qty: 1 }, ...] }`.
   */
  async setReturnQuantities({ all = false, items = [] } = {}) {
    const applied = await this.page.evaluate(
      ({ returnAll, targetItems }) => {
        const rows = Array.from(document.querySelectorAll("table tbody tr"));
        const results = [];
        for (const tr of rows) {
          const tds = Array.from(tr.querySelectorAll("td"));
          const itemName = (tds[1]?.innerText || "").trim();
          const qtyInput = tr.querySelector("input.quantity_to_be_returned");
          if (!qtyInput) continue;

          const soldQty = parseFloat((tds[3]?.innerText || "0").replace(/[^0-9.]/g, "")) || 0;
          const alreadyReturned = parseFloat((tds[5]?.innerText || "0").replace(/[^0-9.]/g, "")) || 0;
          const remaining = Math.max(0, soldQty - alreadyReturned);

          let desired = 0;
          if (returnAll) {
            desired = remaining;
          } else {
            const match = targetItems.find((t) => itemName.includes(t.name));
            if (match) desired = match.qty === "all" ? remaining : Number(match.qty);
          }

          qtyInput.value = String(desired);
          qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
          qtyInput.dispatchEvent(new Event("keyup", { bubbles: true }));
          qtyInput.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) {
            window.jQuery(qtyInput).val(String(desired)).trigger("input").trigger("keyup").trigger("change");
          }
          results.push({ itemName, soldQty, alreadyReturned, remaining, desired });
        }
        return results;
      },
      { returnAll: all, targetItems: items }
    );
    await this.page.waitForTimeout(700);
    return applied;
  }

  async readReturnFromInvoiceSummary() {
    return this.page.evaluate(() => ({
      couponDiscount: parseFloat(document.getElementById("coupon_discount")?.value || "0"),
      remainingInvoiceNet: parseFloat(document.getElementById("remaining_invoice_net")?.value || "0"),
      invoiceTotal: parseFloat(document.getElementById("invoice_total")?.value || "0"),
      discount: parseFloat(document.getElementById("discount")?.value || "0"),
      totalAddedTax: parseFloat(document.getElementById("total_added_tax")?.value || "0"),
      invoiceNet: parseFloat(document.getElementById("invoice_net")?.value || "0")
    }));
  }

  async saveReturnFromInvoice() {
    await this.page.evaluate(() => {
      window.open = () => null;
    });
    const submitBtn = this.page.locator("button.returned-record-btn, form button[type='submit']:has-text('حفظ')").first();
    const respPromise = this.page
      .waitForResponse(
        (r) => /\/invoices\/(return|sale-returns)/i.test(new URL(r.url()).pathname) && r.request().method() === "POST",
        { timeout: 20000 }
      )
      .catch(() => null);

    await submitBtn.click();
    const resp = await respPromise;
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(1000);

    if (resp && resp.status() >= 400) {
      const bodyText = await resp.text().catch(() => "");
      const detail = bodyText ? ` — ${bodyText.replace(/\s+/g, " ").slice(0, 220)}` : "";
      throw new Error(`فشل حفظ المرتجع من الفاتورة (HTTP ${resp.status()})${detail}`);
    }
    return { status: resp ? resp.status() : 200, url: this.page.url() };
  }

  async getLatestSavedReturnInvoice() {
    await this.goto("invoices/sale-returns");
    await this.page.waitForTimeout(500);
    return this.page.evaluate(() => {
      const tr = document.querySelector("table tbody tr");
      if (!tr) return null;
      const tds = Array.from(tr.querySelectorAll("td")).map((td) => td.innerText.trim().replace(/\s+/g, " "));
      return {
        returnNo: tds[1] || "",
        clientName: tds[2] || "",
        date: tds[4] || "",
        savedNetText: tds[7] || "",
        savedNet: parseFloat((tds[7] || "0").replace(/[^0-9.-]/g, ""))
      };
    });
  }

  /**
   * فتح شاشة «إنشاء مرتجع» الخاصة بفاتورة مبيعات محفوظة (/invoices/return/sales/{id}/create)
   */
  async openReturnFromSalesInvoice(returnHref) {
    if (!returnHref) throw new Error("رابط إنشاء المرتجع للفاتورة غير متوفر");
    await this.page.goto(returnHref, { waitUntil: "domcontentloaded", timeout: 30000 });
    await this.page.locator("table tbody tr input.quantity_to_be_returned").first().waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(500);
  }

  /**
   * ضبط كمية المرتجع لصنف محدد داخل شاشة مرتجع فاتورة المبيعات عبر أزرار +/-
   */
  async setInvoiceReturnItemQty(itemName, targetQty) {
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const row = this.page
      .locator("table tbody tr", {
        hasText: new RegExp("(?<!\\d)" + escapeRegex(itemName) + "(?!\\d)")
      })
      .first();
    await row.waitFor({ state: "visible", timeout: 10000 });

    const qtyInput = row.locator("input.quantity_to_be_returned").first();
    const plusBtn = row.locator("button.plus.btn_quantity_to_be_returned").first();
    const minusBtn = row.locator("button.btn_quantity_to_be_returned:not(.plus)").first();

    let currentQty = Math.round(parseFloat((await qtyInput.inputValue()) || "0"));
    const desired = Math.round(Number(targetQty));

    while (currentQty < desired) {
      await plusBtn.click();
      await this.page.waitForTimeout(300);
      const nextQty = Math.round(parseFloat((await qtyInput.inputValue()) || "0"));
      if (nextQty === currentQty) break;
      currentQty = nextQty;
    }
    while (currentQty > desired) {
      await minusBtn.click();
      await this.page.waitForTimeout(300);
      const nextQty = Math.round(parseFloat((await qtyInput.inputValue()) || "0"));
      if (nextQty === currentQty) break;
      currentQty = nextQty;
    }
    await this.page.waitForTimeout(500);
    return currentQty;
  }

  /**
   * قراءة ملخص حسابات شاشة مرتجع فاتورة المبيعات (الإجمالي، الخصم ونوعه، الضريبة، الصافي)
   */
  async readInvoiceReturnSummary() {
    return this.page.evaluate(() => ({
      invoiceTotal: parseFloat(document.getElementById("invoice_total")?.value || "0"),
      discount: parseFloat(document.getElementById("discount")?.value || "0"),
      discountIsPercentage: Boolean(document.getElementById("percent3")?.checked),
      couponDiscountOriginal: parseFloat(document.getElementById("coupon_discount")?.value || "0"),
      invoiceVats: parseFloat(document.getElementById("total_added_tax")?.value || "0"),
      invoiceNet: parseFloat(document.getElementById("invoice_net")?.value || "0"),
      payment: parseFloat(document.getElementById("payment")?.value || "0")
    }));
  }

  /**
   * قراءة صفوف جدول الأصناف في شاشة مرتجع فاتورة المبيعات
   */
  async readReturnTableRows() {
    return this.page.evaluate(() => {
      return Array.from(document.querySelectorAll("table tbody tr"))
        .map((tr) => {
          const tds = Array.from(tr.querySelectorAll("td"));
          const qtyInput = tr.querySelector("input.quantity_to_be_returned");
          if (!qtyInput) return null;
          const soldQty = parseFloat((tds[3]?.innerText || "0").replace(/[^0-9.]/g, "")) || 0;
          const alreadyReturned = parseFloat((tds[5]?.innerText || "0").replace(/[^0-9.]/g, "")) || 0;
          return {
            itemName: (tds[1]?.innerText || "").replace(/\s+/g, " ").trim(),
            soldQty,
            alreadyReturned,
            remaining: Math.max(0, soldQty - alreadyReturned),
            currentReturnQty: parseFloat(qtyInput.value || "0") || 0,
            maxAttr: qtyInput.getAttribute("max"),
            disabled: Boolean(qtyInput.disabled),
            readOnly: Boolean(qtyInput.readOnly)
          };
        })
        .filter(Boolean);
    });
  }
}
