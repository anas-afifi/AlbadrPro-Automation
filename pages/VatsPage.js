import { BasePage } from "./BasePage.js";

export class VatsPage extends BasePage {
  constructor(page) {
    super(page);
    this.nameInput = page.locator("input#name");
    this.amountInput = page.locator("input#amount");
    this.submitBtn = page.locator('form[action*="vats"] button[type="submit"]').first();
  }

  async open() {
    await this.goto("vats");
  }

  async ensureVatExists({ name = "ضريبة القيمة المضافة 15%", amount = "15" } = {}) {
    await this.open();
    const vatsText = await this.readTablesText();
    if (vatsText.includes(name)) return false;

    await this.goto("vats/create");
    await this.nameInput.fill(name);
    await this.amountInput.fill(String(amount));
    await this.page.evaluate(() => {
      for (const r of document.querySelectorAll('input[name="type"]')) {
        const lbl = (r.closest("label")?.innerText || r.parentElement?.innerText || "").trim();
        if (lbl.includes("نسبة") || lbl.includes("%")) {
          r.checked = true;
          r.click();
        }
      }
      const act = document.querySelector('input[name="active"][value="1"]');
      if (act) {
        act.checked = true;
        act.click();
      }
    });
    await Promise.all([
      this.page.waitForURL((u) => !u.pathname.includes("/vats/create"), { timeout: 20000 }).catch(() => {}),
      this.submitBtn.click()
    ]);
    await this.page.waitForTimeout(700);
    return true;
  }
}
