import { BasePage } from "./BasePage.js";

export class OffersReportPage extends BasePage {
  constructor(page) {
    super(page);
    this.filterForm = page.locator("#page-filters");
    this.fromInput = page.locator("#from");
    this.toInput = page.locator("#to");
    this.typeSelect = page.locator("#type");
    this.offerSelect = page.locator("#offer_id");
    this.storeSelect = page.locator("#store_id");
    this.userSelect = page.locator("#user_id");
    this.clientSelect = page.locator("#client_id");
    this.salePointSelect = page.locator("#sale_point_id");
    this.submitBtn = page.locator('#page-filters button[type="submit"]').first();
  }

  async open(query = "") {
    await this.goto(`reports/sales/offers${query}`);
    await this.page.waitForTimeout(500);
  }

  async readDefaults() {
    return this.page.evaluate(() => {
      const valOf = (id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        if (el.tagName === "SELECT" && el.multiple) {
          return Array.from(el.selectedOptions).map((o) => o.value);
        }
        return el.value;
      };
      const isDisabled = (id) => {
        const el = document.getElementById(id);
        return Boolean(el && el.disabled);
      };
      return {
        url: location.href,
        hasForm: Boolean(document.getElementById("page-filters")),
        type: valOf("type"),
        offerId: valOf("offer_id"),
        from: valOf("from"),
        to: valOf("to"),
        storeId: valOf("store_id"),
        storeDisabled: isDisabled("store_id"),
        userId: valOf("user_id"),
        clientId: valOf("client_id"),
        salePointId: valOf("sale_point_id"),
        salePointDisabled: isDisabled("sale_point_id"),
        headers: Array.from(document.querySelectorAll("table thead th")).map((th) => th.innerText.trim())
      };
    });
  }

  async applyFilters({ types, offerIds, from, to, storeIds, userId, salePointId } = {}) {
    await this.page.evaluate(({ types, offerIds, from, to, storeIds, userId, salePointId }) => {
      const setMulti = (id, vals) => {
        if (!vals) return;
        const sel = document.getElementById(id);
        if (!sel) return;
        for (const opt of sel.options) opt.selected = vals.includes(String(opt.value));
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) {
          window.jQuery(sel).val(vals).trigger("change");
          try { window.jQuery(sel).selectpicker("val", vals).selectpicker("refresh"); } catch {}
        }
      };
      const setSingle = (id, val) => {
        if (val === undefined) return;
        const el = document.getElementById(id);
        if (!el) return;
        el.removeAttribute("readonly");
        el.value = String(val);
        el.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) {
          window.jQuery(el).val(String(val)).trigger("change");
          try { window.jQuery(el).selectpicker("refresh"); } catch {}
        }
      };
      setMulti("type", types);
      setMulti("offer_id", offerIds);
      setSingle("from", from);
      setSingle("to", to);
      setMulti("store_id", storeIds);
      setSingle("user_id", userId);
      setSingle("sale_point_id", salePointId);
    }, { types, offerIds, from, to, storeIds, userId, salePointId });

    await this.submitBtn.click();
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(500);
  }

  async readTableData() {
    return this.page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("table tbody tr")).map((tr) => ({
        cells: Array.from(tr.querySelectorAll("td, th")).map((td) => td.innerText.replace(/\s+/g, " ").trim()),
        invoiceLink: tr.querySelector('a[href*="/invoices/"]')?.getAttribute("href") || null
      }));
      const tfoot = Array.from(document.querySelectorAll("table tfoot tr")).map((tr) =>
        Array.from(tr.querySelectorAll("td, th")).map((td) => td.innerText.replace(/\s+/g, " ").trim())
      );
      const exportButtons = Array.from(document.querySelectorAll("a, button"))
        .map((el) => ({
          tag: el.tagName,
          text: el.innerText.replace(/\s+/g, " ").trim(),
          href: el.getAttribute("href"),
          disabled: Boolean(el.disabled || el.classList.contains("disabled"))
        }))
        .filter((b) => /pdf|excel|اكس|أكس|طباع/i.test(b.text));
      return { rows, tfoot, exportButtons, bodyText: document.body.innerText.slice(0, 1500) };
    });
  }
}
