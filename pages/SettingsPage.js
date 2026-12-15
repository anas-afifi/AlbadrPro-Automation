import { BasePage } from "./BasePage.js";

export class SettingsPage extends BasePage {
  constructor(page) {
    super(page);
    this.salesSubmitBtn = page
      .locator('button[auto_test="settings_sales_index_submit_button"], form[action*="settings/sales"] button[type="submit"]')
      .first();
  }

  async open() {
    await this.goto("settings");
  }

  async openSalesSettings() {
    await this.open();
    await this.page.locator('input[name="display_item_name_format"], input[name="enable_maximum_offer_quantity"]').first().waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(300);
  }

  async enableDiscountAndCouponSettings() {
    await this.open();
    const needSave = await this.page.evaluate(() => {
      const names = ["enable_item_discount", "enable_bill_discount", "enable_coupon"];
      let changed = false;
      for (const name of names) {
        const yesRadio = document.querySelector(`input[name="${name}"][value="1"]`);
        if (yesRadio && !yesRadio.checked) {
          yesRadio.checked = true;
          yesRadio.click();
          yesRadio.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(yesRadio).trigger("change");
          changed = true;
        }
      }
      return changed;
    });

    if (needSave) {
      await this.page.waitForTimeout(300);
      await this.salesSubmitBtn.click();
      await this.page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
      await this.page.waitForTimeout(800);
    }
    return needSave;
  }

  async getOfferSettings() {
    await this.openSalesSettings();
    return this.page.evaluate(() => {
      const maxQtyEl = document.querySelector('input[name="enable_maximum_offer_quantity"]:checked');
      const formatEl = document.querySelector('input[name="display_item_name_format"]:checked');
      return {
        enableMaxQtyExists: Boolean(document.querySelector('input[name="enable_maximum_offer_quantity"]')),
        enableMaxQty: maxQtyEl ? maxQtyEl.value : null,
        displayFormatExists: Boolean(document.querySelector('input[name="display_item_name_format"]')),
        displayFormat: formatEl ? formatEl.value : null
      };
    });
  }

  async setOfferSettings({ enableMaxQty, displayFormat, save = true } = {}) {
    await this.openSalesSettings();
    await this.page.evaluate(({ maxQty, fmt }) => {
      const setRadio = (name, val) => {
        if (val === undefined || val === null) return;
        const radio = document.querySelector(`input[name="${name}"][value="${val}"]`);
        if (radio) {
          radio.checked = true;
          radio.click();
          radio.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(radio).prop("checked", true).trigger("change");
        }
      };
      setRadio("enable_maximum_offer_quantity", maxQty !== undefined ? String(maxQty) : undefined);
      setRadio("display_item_name_format", fmt !== undefined ? String(fmt) : undefined);
    }, { maxQty: enableMaxQty, fmt: displayFormat });

    await this.page.waitForTimeout(300);
    if (save) {
      const respPromise = this.page
        .waitForResponse((r) => r.url().includes("settings/sales") && ["POST", "PUT", "PATCH"].includes(r.request().method()), { timeout: 15000 })
        .catch(() => null);
      const btn = this.page
        .locator('button[auto_test="settings_sales_index_submit_button"], form[action*="settings/sales"] button[type="submit"]')
        .first();
      await btn.scrollIntoViewIfNeeded().catch(() => {});
      await btn.click({ force: true }).catch(async () => {
        await this.page.evaluate(() => {
          const f = document.querySelector('form[action*="settings/sales"]');
          const b = f?.querySelector('button[type="submit"], input[type="submit"]');
          if (b) b.click();
          else if (f) f.submit();
        });
      });
      await respPromise;
      await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      await this.page.waitForTimeout(600);
    } else {
      const cancelBtn = this.page.locator('form[action*="settings/sales"] a:has-text("إلغاء"), form[action*="settings/sales"] button:has-text("إلغاء")').first();
      if (await cancelBtn.isVisible().catch(() => false)) {
        await cancelBtn.click().catch(() => {});
        await this.page.waitForTimeout(400);
      } else {
        await this.goto("home");
      }
    }
    return this.getOfferSettings();
  }
}
