import { BasePage } from "./BasePage.js";

export class CouponsPage extends BasePage {
  constructor(page) {
    super(page);
    this.createBtn = page.locator('a[href$="sales-coupons/create"], a[href$="coupons/create"]').first();
    this.modal = page.locator(".modal.show").first();
    this.filterCouponInput = page.locator('input[auto_test="coupons_index_form_input_coupon"], #filter-form input[name="coupon"]').first();
    this.filterActiveSelect = page.locator('select#is_active, select[auto_test="coupons_index_form_select_is_active"]').first();
    this.filterSubmitBtn = page.locator('button[auto_test="coupons_index_button_submit"], #filter-form button[type="submit"]').first();
  }

  async open() {
    await this.goto("sales-coupons");
    await this.page.waitForTimeout(400);
  }

  async cleanupTestCoupons(pattern = /قميص قطن|صنف كوبون/, maxRounds = 12) {
    await this.open();
    for (let round = 0; round < maxRounds; round++) {
      await this.page.waitForFunction(() => !document.querySelector("tbody.load"), { timeout: 10000 }).catch(() => {});
      const targetRow = this.page.locator("table tbody tr", { hasText: pattern }).first();
      if ((await targetRow.count()) === 0) break;
      this.page.once("dialog", (d) => d.accept().catch(() => {}));
      const delBtn = targetRow.locator('a.delete, button.delete, a[href*="destroy"], form[action*="coupons"] button, .fa-trash').first();
      if ((await delBtn.count()) === 0) break;
      await delBtn.click({ force: true });
      await this.page.waitForTimeout(500);
      const swalConfirm = this.page.locator(".swal2-confirm:visible").first();
      if (await swalConfirm.count()) {
        await swalConfirm.click({ force: true });
        await this.page.waitForTimeout(600);
      }
      await this.open();
    }
  }

  async openCreateModal() {
    await this.open();
    await this.createBtn.click();
    await this.modal.locator("form").first().waitFor({ state: "visible", timeout: 10000 });
    await this.page.waitForTimeout(350);
    return this.modal;
  }

  async selectCouponItem(modal, itemName) {
    const s2 = modal.locator("#coupon_item_id + .select2-container").first();
    await s2.waitFor({ state: "visible", timeout: 8000 });
    await s2.click();
    const searchInput = this.page.locator(".select2-container--open .select2-search__field").first();
    await searchInput.waitFor({ state: "visible", timeout: 8000 });
    await searchInput.fill(itemName);
    await this.page.waitForTimeout(800);
    const opt = this.page
      .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", { hasText: itemName })
      .first();
    await opt.waitFor({ state: "visible", timeout: 10000 });
    await opt.click();
    await this.page.waitForTimeout(300);
  }

  async fillModal(modal, opts = {}) {
    if (opts.appliesTo) {
      await modal.locator("select#applies_to").selectOption(opts.appliesTo, { force: true });
      await this.page.evaluate((val) => {
        const s = document.querySelector(".modal.show select#applies_to");
        if (s && window.jQuery) window.jQuery(s).val(val).trigger("change");
      }, opts.appliesTo);
      await this.page.waitForTimeout(350);
    }

    if (opts.appliesTo === "item" && opts.itemName) {
      await this.selectCouponItem(modal, opts.itemName);
    }

    if (opts.value !== undefined) {
      const valInput = modal.locator('input[name="value"], #value').first();
      await valInput.fill(String(opts.value));
    }

    if (opts.isPercentage !== undefined) {
      const pctVal = opts.isPercentage ? "1" : "0";
      await this.setRadioChecked(`.modal.show input[name="is_percentage"][value="${pctVal}"]`);
    }

    if (opts.isActive !== undefined) {
      const actVal = opts.isActive ? "1" : "0";
      await this.setRadioChecked(`.modal.show input[name="is_active"][value="${actVal}"]`);
    }

    if (opts.expireIn !== undefined) {
      await this.page.evaluate((dt) => {
        const el = document.querySelector('.modal.show input[name="expire_in"], .modal.show #expire_in');
        if (el) {
          el.removeAttribute("readonly");
          el.value = dt;
        }
      }, opts.expireIn);
    }

    if (opts.usageLimit !== undefined) {
      const limInput = modal.locator('input[name="usage_limit"], #usage_limit').first();
      await limInput.fill(opts.usageLimit === null ? "" : String(opts.usageLimit));
    }

    if (opts.onePerClient !== undefined) {
      const opcVal = opts.onePerClient ? "1" : "0";
      await this.setRadioChecked(`.modal.show input[name="one_per_client"][value="${opcVal}"]`);
    }

    return (await modal.locator('input[name="coupon"], #coupon').first().inputValue()).trim();
  }

  async submitModal(modal) {
    const respPromise = this.page
      .waitForResponse((r) => r.url().includes("coupons") && r.request().method() === "POST", { timeout: 15000 })
      .catch(() => null);

    await modal.locator('button[type="submit"]').first().click();
    const resp = await respPromise;
    if (resp && resp.status() < 400) {
      await this.page.locator(".modal.show").first().waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      await this.page.waitForTimeout(300);
    } else {
      await this.page.waitForTimeout(900);
    }

    const modalStillOpen = await this.page.locator(".modal.show").count();
    const html5Invalid = await this.page.evaluate(() => {
      const form = document.querySelector(".modal.show form");
      if (!form) return "";
      const bad = Array.from(form.querySelectorAll("input, select")).find((el) => !el.checkValidity());
      return bad ? bad.validationMessage : "";
    });
    const errorText = await this.page.evaluate(() => {
      const selectors = [
        ".modal.show .alert-danger",
        ".modal.show .invalid-feedback",
        ".toast-error",
        ".swal2-popup.swal2-show .swal2-icon-error ~ .swal2-html-container",
        ".swal2-popup.swal2-show .swal2-icon-warning ~ .swal2-html-container"
      ];
      const msgs = [];
      for (const sel of selectors) {
        for (const el of document.querySelectorAll(sel)) {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || el.offsetParent === null) continue;
          const clone = el.cloneNode(true);
          clone.querySelectorAll("button, .close, [data-dismiss]").forEach((b) => b.remove());
          const txt = (clone.innerText || clone.textContent || "").replace(/[×✕]/g, "").trim();
          if (txt) msgs.push(txt);
        }
      }
      return msgs.join(" | ").trim();
    });

    const respStatus = resp ? resp.status() : null;
    return {
      saved: modalStillOpen === 0 && !errorText && (!respStatus || respStatus < 400),
      modalStillOpen: modalStillOpen > 0,
      html5Invalid,
      errorText,
      respStatus
    };
  }

  async createCoupon(opts = {}) {
    const modal = await this.openCreateModal();
    const code = await this.fillModal(modal, opts);
    const res = await this.submitModal(modal);
    return { code, ...res };
  }

  async filterByCode(code) {
    await this.open();
    if (await this.filterCouponInput.isVisible().catch(() => false)) {
      await this.filterCouponInput.fill(code);
      const filterResp = this.page
        .waitForResponse((r) => r.url().includes("coupons") && r.status() === 200, { timeout: 10000 })
        .catch(() => null);
      await this.filterSubmitBtn.click();
      await filterResp;
      await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await this.page.waitForTimeout(700);
    }
    return this.page.locator("table tbody tr", { hasText: code }).first();
  }

  async filterByActiveStatus(statusValue) {
    await this.open();
    await this.filterActiveSelect.selectOption(String(statusValue), { force: true });
    await this.page.evaluate((val) => {
      const s = document.getElementById("is_active");
      if (s && window.jQuery) window.jQuery(s).val(String(val)).trigger("change");
    }, statusValue);
    await this.filterSubmitBtn.click();
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(500);
    return this.readTablesText();
  }
}
