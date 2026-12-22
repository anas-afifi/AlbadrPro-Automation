import { BasePage } from "./BasePage.js";

export class OffersPage extends BasePage {
  constructor(page) {
    super(page);
    this.createBtn = page.locator('a[href*="/sale-offers/create"]').first();
    this.modal = page.locator(".modal.show").first();
    this.filterForm = page.locator("#page-filter, #offers-filter").first();
    this.filterSearchInput = page.locator('form#page-filter input[name="search"], form#offers-filter input[name="search"]').first();
    this.filterFromInput = page.locator('form#page-filter input[name="from"], form#offers-filter input[name="from"]').first();
    this.filterToInput = page.locator('form#page-filter input[name="to"], form#offers-filter input[name="to"]').first();
    this.filterStatusSelect = page.locator('form#page-filter select[name="status"], form#offers-filter select[name="status"]').first();
    this.filterSubmitBtn = page.locator('form#page-filter button[type="submit"], form#offers-filter button[type="submit"]').first();
  }

  async open() {
    await this.goto("sale-offers");
    await this.page.waitForTimeout(400);
  }

  async getIndexMetadata() {
    return this.page.evaluate(() => {
      const headers = Array.from(document.querySelectorAll("table thead th")).map((th) => th.innerText.trim());
      const filter = document.querySelector("#page-filter, #offers-filter");
      const statusSel = filter?.querySelector('select[name="status"]');
      const addBtn = document.querySelector('a[href*="/sale-offers/create"]');
      return {
        url: location.href,
        hasFilterForm: Boolean(filter),
        hasFrom: Boolean(filter?.querySelector('input[name="from"]')),
        hasTo: Boolean(filter?.querySelector('input[name="to"]')),
        hasSearch: Boolean(filter?.querySelector('input[name="search"]')),
        statusDefault: statusSel ? statusSel.value : null,
        hasSubmitBtn: Boolean(filter?.querySelector('button[type="submit"]')),
        hasAddBtn: Boolean(addBtn && addBtn.offsetParent !== null),
        headers,
        rowsCount: document.querySelectorAll("table tbody tr").length
      };
    });
  }

  async filter({ search, from, to, status } = {}) {
    await this.open();
    if (search !== undefined) {
      await this.filterSearchInput.fill(String(search));
    }
    if (from !== undefined) {
      await this.page.evaluate((val) => {
        const el = document.querySelector('form#page-filter input[name="from"], form#offers-filter input[name="from"]');
        if (el) {
          el.removeAttribute("readonly");
          el.value = val;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, String(from));
    }
    if (to !== undefined) {
      await this.page.evaluate((val) => {
        const el = document.querySelector('form#page-filter input[name="to"], form#offers-filter input[name="to"]');
        if (el) {
          el.removeAttribute("readonly");
          el.value = val;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, String(to));
    }
    if (status !== undefined) {
      await this.filterStatusSelect.selectOption(String(status), { force: true });
      await this.page.evaluate((val) => {
        const s = document.querySelector('form#page-filter select[name="status"], form#offers-filter select[name="status"]');
        if (s && window.jQuery) window.jQuery(s).val(val).trigger("change");
      }, String(status));
    }
    await this.filterSubmitBtn.click();
    await this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(500);
  }

  async findRowByText(text) {
    await this.filter({ search: text });
    return this.page.locator("table tbody tr", { hasText: text }).first();
  }

  async openCreateModal() {
    await this.open();
    await this.createBtn.click();
    await this.modal.locator("form").first().waitFor({ state: "visible", timeout: 10000 });
    await this.page.waitForTimeout(400);
    return this.modal;
  }

  async openCreatePage() {
    await this.goto("sale-offers/create");
    const form = this.page.locator("form[action*='sale-offers']").first();
    await form.waitFor({ state: "visible", timeout: 10000 });
    await this.page.waitForTimeout(400);
    return form;
  }

  async openEditModalByName(offerName) {
    const row = await this.findRowByText(offerName);
    if ((await row.count()) === 0) {
      throw new Error(`لم يتم العثور على العرض (${offerName}) لفتحه للتعديل`);
    }
    const editBtn = row.locator('a[href*="/edit"]').first();
    await editBtn.click();
    await this.modal.locator("form").first().waitFor({ state: "visible", timeout: 10000 });
    await this.page.waitForTimeout(500);
    return this.modal;
  }

  async openDetailsByName(offerName) {
    const row = await this.findRowByText(offerName);
    if ((await row.count()) === 0) {
      throw new Error(`لم يتم العثور على العرض (${offerName}) لفتح تفاصيله`);
    }
    const detailLink = row.locator('a[href*="/sale-offers/"]:not([href*="/edit"])').first();
    await detailLink.click();
    await this.page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
    await this.page.waitForTimeout(500);
  }

  async selectLiveItem(container, selectId, itemName) {
    const s2 = container.locator(`#${selectId} + .select2-container`).first();
    if ((await s2.count()) === 0) {
      // Fallback: maybe Select2 is initialized on parent wrapper
      await this.page.locator(`#${selectId} + .select2-container`).first().click();
    } else {
      await s2.waitFor({ state: "visible", timeout: 8000 });
      await s2.click();
    }
    const searchInput = this.page.locator(".select2-container--open .select2-search__field").first();
    await searchInput.waitFor({ state: "visible", timeout: 8000 });
    await searchInput.fill(itemName);
    await this.page.waitForTimeout(700);
    const opt = this.page
      .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", { hasText: itemName })
      .first();
    await opt.waitFor({ state: "visible", timeout: 10000 });
    await opt.click();
    await this.page.waitForTimeout(300);
  }

  async selectCategories(container, categoryNames = []) {
    if (!categoryNames.length) return;
    const vals = await container.locator("select#category_ids option").evaluateAll((opts, names) => {
      return opts
        .filter((o) => names.some((n) => o.textContent.trim().includes(n)))
        .map((o) => o.value);
    }, categoryNames);
    if (!vals.length) return;
    await this.page.evaluate((values) => {
      const sel = document.querySelector(".modal.show select#category_ids") || document.querySelector("select#category_ids");
      if (!sel) return;
      for (const opt of sel.options) {
        opt.selected = values.includes(opt.value);
      }
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      if (window.jQuery) {
        window.jQuery(sel).val(values).trigger("change");
        if (window.jQuery.fn.selectpicker) {
          try {
            window.jQuery(sel).selectpicker("val", values);
            window.jQuery(sel).selectpicker("refresh");
          } catch {}
        }
      }
    }, vals);
    await this.page.waitForTimeout(300);
  }

  async fillForm(container, opts = {}) {
    const scopeSel = (await this.modal.isVisible().catch(() => false)) ? ".modal.show " : "";

    if (opts.name !== undefined) {
      await container.locator('input[name="name"], #name').first().fill(String(opts.name));
    }

    if (opts.imagePath) {
      await container.locator('input[name="image"], #image').first().setInputFiles(opts.imagePath);
      await this.page.waitForTimeout(250);
    }

    if (opts.type !== undefined) {
      const typeSel = container.locator('select[name="type"], #offer_type').first();
      await typeSel.selectOption(String(opts.type), { force: true });
      await this.page.evaluate(({ scope, val }) => {
        const s = document.querySelector(`${scope}select#offer_type, ${scope}select[name="type"]`);
        if (s) {
          s.value = val;
          s.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(s).val(val).trigger("change");
        }
      }, { scope: scopeSel, val: String(opts.type) });
      await this.page.waitForTimeout(450);
    }

    // Type 1: خصم على تصنيف أو أصناف
    if (opts.target !== undefined) {
      await this.page.evaluate(({ scope, val }) => {
        const r = document.querySelector(`${scope}input[name="target"][value="${val}"]`);
        if (r) {
          r.checked = true;
          r.click();
          r.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(r).prop("checked", true).trigger("change");
        }
      }, { scope: scopeSel, val: String(opts.target) });
      await this.page.waitForTimeout(350);
    }

    if (opts.discountType !== undefined) {
      // "0" or "1" (percentage vs amount — verify against label if string passed)
      await this.page.evaluate(({ scope, val }) => {
        const r = document.querySelector(`${scope}input[name="discount_type"][value="${val}"]`);
        if (r) {
          r.checked = true;
          r.click();
          r.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(r).prop("checked", true).trigger("change");
        }
      }, { scope: scopeSel, val: String(opts.discountType) });
      await this.page.waitForTimeout(200);
    }

    if (opts.discount !== undefined) {
      await container.locator('input[name="discount"], #discount').first().fill(String(opts.discount));
    }

    if (opts.categories && opts.categories.length) {
      await this.selectCategories(container, opts.categories);
    }

    if (opts.items && opts.items.length) {
      for (const itemName of opts.items) {
        await this.selectLiveItem(container, "item_ids", itemName);
      }
    }

    // Type 2: صنف هدية
    if (opts.triggerItem) {
      await this.selectLiveItem(container, "trigger_item_id", opts.triggerItem);
    }
    if (opts.triggerQty !== undefined) {
      await container.locator('input[name="trigger_quantity"], #trigger_quantity').first().fill(String(opts.triggerQty));
    }
    if (opts.giftItem) {
      await this.selectLiveItem(container, "gift_item_id", opts.giftItem);
    }
    if (opts.giftQty !== undefined) {
      await container.locator('input[name="gift_quantity"], #gift_quantity').first().fill(String(opts.giftQty));
    }

    // Type 3: أصناف العرض (Bundle)
    if (opts.bundleItems && opts.bundleItems.length) {
      for (const bi of opts.bundleItems) {
        await this.selectLiveItem(container, "bundle_item", bi.name);
        await container.locator("#bundle_quantity").fill(String(bi.qty ?? 1));
        await container.locator("#bundle_add").click();
        await this.page.waitForTimeout(300);
      }
    }
    if (opts.bundlePrice !== undefined) {
      await container.locator('input[name="bundle_price"], #bundle_price').first().fill(String(opts.bundlePrice));
    }

    // Type 4: قائمة تخفيضات على الأصناف
    if (opts.salesPercent !== undefined) {
      await container.locator('input[name="sales_percent"], #sales_percent').first().fill(String(opts.salesPercent));
    }
    if (opts.purchasePercent !== undefined) {
      await container.locator('input[name="purchase_percent"], #purchase_percent').first().fill(String(opts.purchasePercent));
    }

    // Common fields
    if (opts.availableQty !== undefined) {
      await container
        .locator('input[name="available_quantity"], #available_quantity')
        .first()
        .fill(opts.availableQty === null ? "" : String(opts.availableQty));
    }

    if (opts.maxQty !== undefined) {
      const maxQtyInput = container.locator('input[name*="max"], input[id*="max"]').first();
      if (await maxQtyInput.count()) {
        await maxQtyInput.fill(opts.maxQty === null ? "" : String(opts.maxQty));
      }
    }

    if (opts.startDate !== undefined) {
      await container.locator('input[name="start_date"], #start_date').first().fill(String(opts.startDate));
    }

    if (opts.endDate !== undefined) {
      await container.locator('input[name="end_date"], #end_date').first().fill(String(opts.endDate));
    }

    if (opts.status !== undefined) {
      await this.page.evaluate(({ scope, val }) => {
        const r = document.querySelector(`${scope}input[name="status"][value="${val}"]`);
        if (r) {
          r.checked = true;
          r.click();
          r.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(r).prop("checked", true).trigger("change");
        }
      }, { scope: scopeSel, val: String(opts.status) });
    }
  }

  async submitForm(container) {
    const submitBtn = container.locator('button[type="submit"], .save-or-edit-btn').first();
    let respStatus = null;
    let respBody = "";
    const respPromise = this.page
      .waitForResponse(
        (r) => r.url().includes("sale-offers") && ["POST", "PUT", "PATCH"].includes(r.request().method()),
        { timeout: 12000 }
      )
      .then(async (r) => {
        respStatus = r.status();
        try {
          respBody = await r.text();
        } catch {}
        return r;
      })
      .catch(() => null);

    await submitBtn.click();
    await respPromise;
    await this.page.waitForTimeout(800);

    const modalStillOpen = await this.modal.isVisible().catch(() => false);
    const errorText = await this.page
      .evaluate(() => {
        const errs = Array.from(
          document.querySelectorAll(
            ".invalid-feedback:not(:empty), .alert-danger, .text-danger, .swal2-html-container, .toast-error .toast-message, .help-block"
          )
        )
          .filter((el) => el.offsetParent !== null)
          .map((el) => el.innerText.trim())
          .filter((t) => t && !/بنجاح/.test(t));
        return [...new Set(errs)].join(" | ");
      })
      .catch(() => "");

    const html5Invalid = await container
      .evaluate((root) => {
        const inv = root.querySelector(":invalid");
        return inv ? `${inv.name || inv.id}: ${inv.validationMessage}` : "";
      })
      .catch(() => "");

    let serverMessage = "";
    let hasServerErrors = false;
    if (respBody && respBody.trim().startsWith("{")) {
      try {
        const j = JSON.parse(respBody);
        const errList = j.errors ? Object.values(j.errors).flat().join(" | ") : "";
        serverMessage = errList || j.message || "";
        hasServerErrors = Boolean(errList) || j.status === false || j.success === false;
      } catch {}
    }

    const isHttpOk = respStatus !== null && respStatus >= 200 && respStatus < 400;
    const saved = !html5Invalid && isHttpOk && !hasServerErrors && !modalStillOpen;

    if (modalStillOpen) {
      const closeBtn = this.modal.locator('button.close, button[data-dismiss="modal"], button:has-text("إغلاق"), button:has-text("إلغاء")').first();
      if (await closeBtn.count()) {
        await closeBtn.click().catch(() => {});
        await this.page.waitForTimeout(300);
      }
    }

    return {
      saved,
      respStatus,
      errorText: saved ? "" : (errorText || serverMessage),
      successMessage: saved ? serverMessage : "",
      html5Invalid
    };
  }

  async deleteOfferByName(offerName, { confirm = true } = {}) {
    const row = await this.findRowByText(offerName);
    if ((await row.count()) === 0) {
      return { found: false, deleted: false, message: "العرض غير موجود" };
    }

    const delBtn = row.locator('form.delete-row button[type="submit"], button.btn-danger[title*="حذف"], .fa-trash').first();
    let dialogMessage = "";
    this.page.once("dialog", (d) => {
      dialogMessage = d.message();
      if (confirm) d.accept().catch(() => {});
      else d.dismiss().catch(() => {});
    });

    await delBtn.click();
    await this.page.waitForTimeout(600);

    // SweetAlert2 confirmation modal
    const swalPopup = this.page.locator(".swal2-popup:visible").first();
    if (await swalPopup.count()) {
      dialogMessage = (await swalPopup.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      if (confirm) {
        await this.page.locator(".swal2-confirm:visible").first().click().catch(() => {});
      } else {
        await this.page.locator(".swal2-cancel:visible").first().click().catch(() => {});
      }
      await this.page.waitForTimeout(800);
    }

    // Check for any post-delete error modal/toast (e.g. linked to sales invoice)
    const afterPopup = this.page.locator(".swal2-popup:visible, .alert-danger:visible, .toast-message:visible").first();
    let afterMessage = "";
    if (await afterPopup.count()) {
      afterMessage = (await afterPopup.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      const okBtn = this.page.locator(".swal2-confirm:visible").first();
      if (await okBtn.count()) {
        await okBtn.click().catch(() => {});
        await this.page.waitForTimeout(400);
      }
    }

    await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    const rowAfter = await this.findRowByText(offerName);
    const stillExists = (await rowAfter.count()) > 0;

    return {
      found: true,
      deleted: !stillExists,
      dialogMessage,
      afterMessage
    };
  }

  async deactivateOfferByName(offerName) {
    try {
      const row = await this.findRowByText(offerName);
      if ((await row.count()) === 0) return false;
      const editBtn = row.locator('a[href*="/edit"]').first();
      if ((await editBtn.count()) === 0) return false;
      await editBtn.click();
      await this.modal.locator("form").first().waitFor({ state: "visible", timeout: 10000 });
      await this.page.waitForTimeout(350);
      await this.fillForm(this.modal, { status: "0" });
      const res = await this.submitForm(this.modal);
      return res.saved;
    } catch {
      return false;
    }
  }

  async cleanupTestOffers(prefix = "AUTO_OFFER_", maxRounds = 30) {
    await this.open();
    for (let i = 0; i < maxRounds; i++) {
      const row = await this.findRowByText(prefix);
      if ((await row.count()) === 0) break;
      const firstCellText = await row.locator("td").nth(1).innerText().catch(() => "");
      const res = await this.deleteOfferByName(firstCellText.trim() || prefix, { confirm: true });
      if (!res.deleted) break; // linked to invoices, cannot delete
    }
  }
}
