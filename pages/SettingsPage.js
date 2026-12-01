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
}
