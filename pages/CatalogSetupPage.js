import { BasePage } from "./BasePage.js";

export class CatalogSetupPage extends BasePage {
  async ensureUnitExists(name = "قطعة") {
    await this.goto("units");
    const text = await this.readTablesText();
    if (text.trim() && !text.includes("لا يوجد بيانات")) return false;

    await this.page.locator('a[href*="units/create"]').first().click();
    const modal = this.page.locator(".modal.show form").first();
    const input = modal.locator("input#name, input[name='name']").first();
    await input.waitFor({ state: "visible", timeout: 10000 });
    await input.fill(name);
    await modal.locator('button[type="submit"]').first().click();
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(700);
    return true;
  }

  async ensureCategoryExists(name = "تصنيف افتراضي") {
    await this.goto("categories");
    const text = await this.readTablesText();
    if (text.trim() && !text.includes("لا يوجد بيانات")) return false;

    await this.page.locator('a[href$="categories/create"]').first().click();
    const form = this.page.locator(".modal.show form").first();
    const input = form.locator("input#name, input[name=name]").first();
    await input.waitFor({ state: "visible", timeout: 10000 });
    await input.fill(name);
    await form.locator('button[type="submit"]').first().click();
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(700);
    return true;
  }

  async ensureNamedCategoryExists(name) {
    await this.goto("categories");
    const text = await this.readTablesText();
    if (text.includes(name)) return false;

    await this.page.locator('a[href$="categories/create"]').first().click();
    const form = this.page.locator(".modal.show form").first();
    const input = form.locator("input#name, input[name=name]").first();
    await input.waitFor({ state: "visible", timeout: 10000 });
    await input.fill(name);
    await form.locator('button[type="submit"]').first().click();
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(700);
    return true;
  }

  async ensurePriceListExists(name = "قائمة أسعار افتراضية") {
    await this.goto("price-lists");
    const text = await this.readTablesText();
    if (text.trim() && !text.includes("لا يوجد بيانات")) return "exists";

    await this.goto("price-lists/create");
    const form = this.page.locator('form[action*="price-lists"]').first();
    if (!(await form.count())) return "skipped";

    const nameInput = form.locator("input#name, input[name='name']").first();
    await nameInput.waitFor({ state: "visible", timeout: 10000 });
    await nameInput.fill(name);
    await form.locator('button[type="submit"]').first().click();
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(700);
    return "created";
  }

  async ensureContactsExist(contacts = []) {
    await this.goto("clients");
    const existingText = await this.readTablesText();
    const created = [];

    for (const contact of contacts) {
      if (existingText.includes(contact.name)) continue;

      await this.goto("clients/create");
      const nameInput = this.page.locator('input[auto_test="clients_create_form_input_name"], input#name').first();
      await nameInput.waitFor({ state: "visible", timeout: 10000 });
      await nameInput.fill(contact.name);
      await this.setSelectValue("type", contact.type);
      await this.page.locator('input[auto_test="clients_create_form_input_phone"], input#phone').first().fill(contact.phone);

      const submitBtn = this.page
        .locator('form[action*="/clients"] button[type="submit"], button[type="submit"]:has-text("انشاء"), button[type="submit"]:has-text("حفظ")')
        .first();
      await Promise.all([
        this.page.waitForURL((u) => !u.pathname.includes("/clients/create"), { timeout: 25000 }).catch(() => {}),
        submitBtn.click()
      ]);
      await this.page.waitForTimeout(800);
      if (this.page.url().includes("/clients/create")) {
        const errText = await this.page
          .locator(".invalid-feedback:visible, .alert-danger:visible, .text-danger:visible")
          .allInnerTexts()
          .then((a) => a.join(" | ").trim())
          .catch(() => "");
        throw new Error(`فشل حفظ العميل/المورد "${contact.name}": ${errText || "بقي في صفحة /clients/create"}`);
      }
      created.push(contact.name);
    }
    return created;
  }
}
