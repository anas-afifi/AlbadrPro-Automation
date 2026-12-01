import { base } from "../scripts/auth-session.js";

export class BasePage {
  constructor(page) {
    this.page = page;
    this.base = base;
  }

  async goto(relativePath = "") {
    const url = relativePath.startsWith("http") ? relativePath : this.base + relativePath;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
        await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
        return;
      } catch (err) {
        if (attempt === 2) throw err;
        await this.page.waitForTimeout(2000);
      }
    }
  }

  async readTablesText() {
    return this.page
      .locator("table tbody")
      .allInnerTexts()
      .then((arr) => arr.join("\n"))
      .catch(() => "");
  }

  async setSelectValue(elementId, value) {
    await this.page.evaluate(
      ({ id, val }) => {
        const sel = document.getElementById(id);
        if (!sel) return;
        sel.value = val;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) {
          window.jQuery(sel).val(val).trigger("change");
          if (window.jQuery(sel).selectpicker) {
            window.jQuery(sel).selectpicker("refresh");
          }
        }
      },
      { id: elementId, val: value }
    );
  }

  async setRadioChecked(selector) {
    await this.page.evaluate((sel) => {
      const r = document.querySelector(sel);
      if (r) {
        r.checked = true;
        r.click();
        r.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) window.jQuery(r).trigger("change");
      }
    }, selector);
  }
}
