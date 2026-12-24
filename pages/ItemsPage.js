import { BasePage } from "./BasePage.js";

export class ItemsPage extends BasePage {
  constructor(page) {
    super(page);
    this.nameInput = page.locator("input#name").first();
    this.qtyInput = page.locator('input[name*="[quantity]"], input[id^="store_"]').first();
    this.buyPriceInput = page.locator("input#main_buy_price");
    this.sellPriceInput = page.locator("input#main_sell_price");
    this.createBtn = page.locator('button[type="submit"]:has-text("انشاء"), form[action*="/items"] button[type="submit"]').first();
  }

  async open() {
    await this.goto("items");
  }

  async ensureItemsExist(itemsList = []) {
    await this.open();
    const existingText = await this.page
      .locator("table")
      .allInnerTexts()
      .then((a) => a.join("\n"))
      .catch(() => "");

    const results = [];
    for (const item of itemsList) {
      if (existingText.includes(item.name)) {
        results.push({ name: item.name, status: "exists" });
        continue;
      }

      await this.goto("items/create");
      await this.nameInput.waitFor({ state: "visible", timeout: 10000 });
      await this.nameInput.fill(item.name);

      // اختيار التصنيف إن تم تحديده في بيانات الصنف
      if (item.categoryName) {
        await this.page.evaluate((catName) => {
          const catSel =
            document.getElementById("category_id") ||
            document.querySelector('select[name="category_id"]') ||
            document.querySelector("select.category-level-select");
          if (!catSel) return;
          const opt = Array.from(catSel.options).find((o) => o.textContent.trim().includes(catName));
          if (opt) {
            catSel.value = opt.value;
            catSel.dispatchEvent(new Event("change", { bubbles: true }));
            if (window.jQuery) {
              window.jQuery(catSel).val(opt.value).trigger("change");
              if (window.jQuery(catSel).selectpicker) {
                try {
                  window.jQuery(catSel).selectpicker("val", opt.value);
                  window.jQuery(catSel).selectpicker("refresh");
                } catch {}
              }
            }
            const hiddenCat = document.querySelector('input[type="hidden"][name="category_id"]');
            if (hiddenCat) {
              hiddenCat.value = opt.value;
              hiddenCat.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        }, item.categoryName);
        await this.page.waitForTimeout(350);
      }

      // اختيار الوحدة الأساسية إذا لم تكن محددة
      await this.page.evaluate(() => {
        const unitSel = document.getElementById("unit_id");
        if (unitSel && !unitSel.value) {
          const validOpt = Array.from(unitSel.options).find((o) => o.value && o.value !== "");
          if (validOpt) {
            unitSel.value = validOpt.value;
            unitSel.dispatchEvent(new Event("change", { bubbles: true }));
            if (window.jQuery) {
              window.jQuery(unitSel).val(validOpt.value).trigger("change");
              if (window.jQuery(unitSel).selectpicker) window.jQuery(unitSel).selectpicker("refresh");
            }
          }
        }
      });

      // اختيار المورد عبر Select2 إذا لم يكن محدداً
      const hasSupplier = await this.page.evaluate(() => {
        const s = document.getElementById("suppliers");
        return !!(s && s.selectedOptions && s.selectedOptions.length > 0);
      });
      if (!hasSupplier) {
        const supS2 = this.page.locator("#suppliers + .select2-container").first();
        if (await supS2.isVisible().catch(() => false)) {
          await supS2.click();
          const s2Input = this.page.locator(".select2-container--open .select2-search__field").first();
          if (await s2Input.isVisible().catch(() => false)) {
            await s2Input.fill("مورد");
          }
          await this.page.waitForTimeout(700);
          const firstOpt = this.page
            .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)")
            .first();
          if (await firstOpt.isVisible().catch(() => false)) {
            await firstOpt.click();
            await this.page.waitForTimeout(300);
          }
        }
      }

      await this.qtyInput.fill(item.qty);

      // ضبط الضريبة على الشراء والبيع ("0" معفي، "1" غير شامل 15%، "2" شامل 15%)
      await this.page.evaluate(
        ({ vatBuyMode, vatSellMode }) => {
          const setSelect = (sel, val) => {
            if (!sel) return;
            sel.value = val;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            if (window.jQuery) {
              window.jQuery(sel).val(val).trigger("change");
              if (window.jQuery(sel).selectpicker) window.jQuery(sel).selectpicker("refresh");
            }
          };
          const pickVatOption = (vatIdSel) => {
            if (!vatIdSel) return;
            const vatOpt =
              Array.from(vatIdSel.options).find((o) => o.value && o.textContent.includes("15")) ||
              Array.from(vatIdSel.options).find((o) => o.value && o.textContent.includes("القيمة المضافة")) ||
              Array.from(vatIdSel.options).find((o) => o.value);
            if (vatOpt) {
              vatOpt.selected = true;
              vatIdSel.value = vatOpt.value;
              vatIdSel.dispatchEvent(new Event("change", { bubbles: true }));
              if (window.jQuery) {
                window.jQuery(vatIdSel).val([vatOpt.value]).trigger("change");
                if (window.jQuery(vatIdSel).selectpicker) window.jQuery(vatIdSel).selectpicker("refresh");
              }
            }
          };

          setSelect(document.getElementById("vat_on_buy"), vatBuyMode);
          if (vatBuyMode !== "0") pickVatOption(document.getElementById("vat_on_buy_id"));

          setSelect(document.getElementById("vat_on_sell"), vatSellMode);
          if (vatSellMode !== "0") pickVatOption(document.getElementById("vat_on_sell_id"));
        },
        { vatBuyMode: item.vatOnBuy || "0", vatSellMode: item.vatOnSell || "0" }
      );

      await this.page.waitForTimeout(300);
      await this.buyPriceInput.fill(item.buyPrice);
      await this.sellPriceInput.fill(item.sellPrice);

      const postPromise = this.page
        .waitForResponse((r) => r.url().includes("/items") && r.request().method() === "POST", { timeout: 25000 })
        .catch(() => null);
      await this.createBtn.click();
      const postResp = await postPromise;
      await this.page.waitForTimeout(900);

      if (postResp && postResp.status() >= 400) {
        const body = await postResp.text().catch(() => "");
        if (postResp.status() === 422 && /مُستخدمة من قبل|مستخدمة من قبل|مستخدم من قبل|already been taken|\\u0645\\u064f\\u0633\\u062a\\u062e\\u062f\\u0645/i.test(body)) {
          results.push({ name: item.name, status: "exists" });
          continue;
        }
        throw new Error(`فشل حفظ الصنف "${item.name}" (HTTP ${postResp.status()}): ${body.slice(0, 200)}`);
      }
      results.push({ name: item.name, status: "created", sellPrice: item.sellPrice });
    }
    return results;
  }

  async getItemStock(itemName) {
    await this.open();
    const searchInput = this.page.locator('form input[name="search"], input[type="search"]').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(itemName);
      const submitBtn = this.page.locator('form button[type="submit"]').first();
      if (await submitBtn.isVisible().catch(() => false)) {
        await submitBtn.click();
        await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      }
      await this.page.waitForTimeout(500);
    }
    return this.page.evaluate((name) => {
      const rows = Array.from(document.querySelectorAll("table tbody tr"));
      const match = rows.find((tr) => tr.innerText.includes(name));
      if (!match) return null;
      const tds = Array.from(match.querySelectorAll("td")).map((td) => td.innerText.replace(/\s+/g, " ").trim());
      // Find numeric stock cell (usually contains quantity)
      const numericCells = tds.map((t) => parseFloat(t.replace(/[^0-9.-]/g, ""))).filter((n) => !Number.isNaN(n));
      return { text: match.innerText.replace(/\s+/g, " ").trim(), cells: tds, numericCells };
    }, itemName);
  }
}
