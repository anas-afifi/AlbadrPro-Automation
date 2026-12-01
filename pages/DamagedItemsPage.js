import { BasePage } from "./BasePage.js";

export class DamagedItemsPage extends BasePage {
  constructor(page) {
    super(page);
    this.destroyRadio = page.locator("#damageDestroyed");
    this.itemsSelect = page.locator("select#items");
    this.destroyBtn = page.locator("#destroyed-button");
  }

  async openCreate() {
    await this.goto("items/damages/create");
    await this.destroyBtn.waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(400);
  }

  async recordDamagedItem({ itemName, qty = 1, storeName = null }) {
    await this.openCreate();

    if (storeName) {
      const storeVal = await this.page.locator("#store_from option").evaluateAll((opts, name) => {
        const found = opts.find((o) => o.textContent.includes(name));
        return found ? found.value : null;
      }, storeName);
      if (storeVal) {
        await this.setSelectValue("store_from", storeVal);
        await this.page.waitForTimeout(400);
      }
    }

    await this.setRadioChecked("#damageDestroyed");
    await this.page.waitForTimeout(300);

    const itemVal = await this.page.locator("select#items option").evaluateAll((opts, name) => {
      const found = opts.find((o) => o.textContent.includes(name));
      return found ? found.value : null;
    }, itemName);
    if (!itemVal) {
      throw new Error(`لم يتم العثور على الصنف (${itemName}) في شاشة إضافة الهالك`);
    }
    await this.setSelectValue("items", itemVal);
    await this.page.waitForTimeout(600);

    // تعبئة كمية الهالك في أول حقل كمية ظاهر بعد اختيار الصنف
    const qtyInput = this.page
      .locator('input[name*="quantity"]:visible, input[id*="quantity"]:visible, table tbody input[type="number"]:visible')
      .first();
    if (await qtyInput.isVisible().catch(() => false)) {
      await qtyInput.fill(String(qty));
      await qtyInput.press("Tab");
      await this.page.waitForTimeout(300);
    }

    const postPromise = this.page
      .waitForResponse((r) => r.url().includes("/items/damages") && r.request().method() === "POST", { timeout: 20000 })
      .catch(() => null);

    await this.destroyBtn.click();
    await this.page.waitForTimeout(500);

    // تأكيد رسالة SweetAlert إن ظهرت
    const swalConfirm = this.page.locator(".swal2-confirm:visible").first();
    if (await swalConfirm.isVisible().catch(() => false)) {
      await swalConfirm.click();
    }

    const resp = await postPromise;
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(700);

    if (resp && resp.status() >= 400) {
      throw new Error(`فشل تسجيل إذن الهالك للصنف (${itemName}) (HTTP ${resp.status()})`);
    }
    return { status: resp ? resp.status() : 200 };
  }
}
