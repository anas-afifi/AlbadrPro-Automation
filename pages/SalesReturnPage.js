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
}
