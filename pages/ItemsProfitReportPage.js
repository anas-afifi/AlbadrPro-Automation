import { BasePage } from "./BasePage.js";

function parseNum(str) {
  if (str === null || str === undefined) return 0;
  const cleaned = String(str).replace(/,/g, "").replace(/[^0-9.-]/g, "");
  const n = parseFloat(cleaned);
  return Number.isNaN(n) ? 0 : n;
}

export class ItemsProfitReportPage extends BasePage {
  constructor(page) {
    super(page);
    this.reportPath = "reports/items/profit";
    this.fromInput = page.locator('input#from, input[name="from"], input#date_from, input[name="date_from"]').first();
    this.toInput = page.locator('input#to, input[name="to"], input#date_to, input[name="date_to"]').first();
    this.showBtn = page.locator('button[type="submit"]:has-text("عرض"), button:has-text("عرض")').first();
    this.printBtn = page.locator('button:has-text("طباعة"), a:has-text("طباعة"), #print-btn, .print-btn').first();
    this.excelBtn = page
      .locator('button:has-text("اكسيل"), a:has-text("اكسيل"), button:has-text("Excel"), a:has-text("Excel"), a[href*="excel"]')
      .first();
    this.pdfBtn = page
      .locator('button:has-text("pdf"), a:has-text("pdf"), button:has-text("PDF"), a:has-text("PDF"), a[href*="pdf"]')
      .first();
  }

  async open() {
    await this.goto(this.reportPath);
    await this.page.waitForTimeout(500);
  }

  async isForbiddenOrBlocked() {
    return this.page.evaluate(() => {
      const text = (document.body?.innerText || "").trim();
      return (
        /403|forbidden|غير مصرح|ليس لديك صلاحية|لا تملك صلاحية|unauthorized/i.test(text) ||
        !location.pathname.includes("/reports/items/profit")
      );
    });
  }

  async isVisibleInReportsMenu() {
    await this.goto("reports");
    await this.page.waitForTimeout(400);
    return this.page.evaluate(() => {
      const links = Array.from(document.querySelectorAll("a[href]"));
      const match = links.find((a) => {
        const href = a.getAttribute("href") || "";
        const text = (a.innerText || a.textContent || "").trim();
        return href.includes("reports/items/profit") || /تقرير\s+[أا]رباح\s+[أا]صناف/i.test(text);
      });
      return match
        ? { visible: true, text: (match.innerText || "").trim(), href: match.getAttribute("href") }
        : { visible: false, text: "", href: "" };
    });
  }

  async readFilterState() {
    return this.page.evaluate(() => {
      const getVal = (selectors) => {
        for (const s of selectors) {
          const el = document.querySelector(s);
          if (el) {
            if (el.tagName === "SELECT") {
              const opt = el.options[el.selectedIndex];
              return { value: el.value, text: opt ? opt.textContent.trim() : "", id: el.id || el.name };
            }
            return { value: el.value || "", text: el.value || "", id: el.id || el.name };
          }
        }
        return { value: "", text: "", id: "" };
      };

      return {
        from: getVal(["#from", 'input[name="from"]', "#date_from", 'input[name="date_from"]']),
        to: getVal(["#to", 'input[name="to"]', "#date_to", 'input[name="date_to"]']),
        store: getVal(["#store", "#store_id", 'select[name="store"]', 'select[name="store_id"]']),
        category: getVal(["#category", "#category_id", 'select[name="category"]', 'select[name="category_id"]']),
        item: getVal(["#item", "#item_id", 'select[name="item"]', 'select[name="item_id"]'])
      };
    });
  }

  async getSelectOptions(field) {
    const map = {
      store: ["#store", "#store_id", 'select[name="store"]', 'select[name="store_id"]'],
      category: ["#category", "#category_id", 'select[name="category"]', 'select[name="category_id"]'],
      item: ["#item", "#item_id", 'select[name="item"]', 'select[name="item_id"]']
    };
    const selectors = map[field] || [];
    return this.page.evaluate((sels) => {
      for (const s of sels) {
        const el = document.querySelector(s);
        if (el && el.tagName === "SELECT") {
          return Array.from(el.options).map((o) => ({ value: o.value, text: o.textContent.trim() }));
        }
      }
      return [];
    }, selectors);
  }

  async setDateRange(fromDate, toDate) {
    await this.page.evaluate(
      ({ fromVal, toVal }) => {
        const setDate = (sels, val) => {
          for (const s of sels) {
            const el = document.querySelector(s);
            if (el) {
              el.removeAttribute("readonly");
              el.value = val;
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
              if (window.jQuery) window.jQuery(el).val(val).trigger("change");
              return;
            }
          }
        };
        if (fromVal) setDate(["#from", 'input[name="from"]', "#date_from", 'input[name="date_from"]'], fromVal);
        if (toVal) setDate(["#to", 'input[name="to"]', "#date_to", 'input[name="date_to"]'], toVal);
      },
      { fromVal: fromDate, toVal: toDate }
    );
    await this.page.waitForTimeout(250);
  }

  async selectFilterByText(field, textOrAll) {
    const map = {
      store: ["#store", "#store_id", 'select[name="store"]', 'select[name="store_id"]'],
      category: ["#category", "#category_id", 'select[name="category"]', 'select[name="category_id"]'],
      item: ["#item", "#item_id", 'select[name="item"]', 'select[name="item_id"]']
    };
    const selectors = map[field] || [];
    const selected = await this.page.evaluate(
      ({ sels, target }) => {
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el || el.tagName !== "SELECT") continue;
          const opts = Array.from(el.options);
          const match =
            target === "" || target === "الكل"
              ? opts.find((o) => o.value === "" || o.textContent.trim().includes("الكل")) || opts[0]
              : opts.find((o) => o.textContent.trim().includes(target));
          if (!match) return null;
          el.value = match.value;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) {
            window.jQuery(el).val(match.value).trigger("change");
            if (window.jQuery(el).selectpicker) window.jQuery(el).selectpicker("refresh");
          }
          return { value: match.value, text: match.textContent.trim() };
        }
        return null;
      },
      { sels: selectors, target: textOrAll }
    );
    await this.page.waitForTimeout(600);
    return selected;
  }

  async clickShow() {
    await this.showBtn.waitFor({ state: "visible", timeout: 10000 });
    await Promise.all([
      this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {}),
      this.showBtn.click()
    ]);
    await this.page.waitForTimeout(700);
  }

  async readReportData() {
    const raw = await this.page.evaluate(() => {
      const tables = Array.from(document.querySelectorAll("table"));
      const reportTable =
        tables.find((t) => /صافي الربح|تراجع الربح|إجمالي بسعر البيع|اجمالي بسعر البيع/.test(t.innerText)) || tables[0];
      if (!reportTable) return { rows: [], totals: {} };

      const allTrs = Array.from(reportTable.querySelectorAll("tbody tr, tfoot tr"));
      const dataRows = [];
      const totals = { pageTotal: null, allPagesTotal: null };

      for (const tr of allTrs) {
        const cells = Array.from(tr.querySelectorAll("td, th")).map((c) => c.innerText.trim().replace(/\s+/g, " "));
        const rowText = cells.join(" ");
        if (!rowText || /لا يوجد بيانات|لا توجد بيانات/.test(rowText)) continue;

        if (/إجمالي جميع الصفحات|اجمالي جميع الصفحات|إجمالي الصفحات|اجمالي الصفحات/.test(rowText)) {
          totals.allPagesTotal = cells;
          continue;
        }
        if (/إجمالي الصفحة|اجمالي الصفحة/.test(rowText)) {
          totals.pageTotal = cells;
          continue;
        }
        if (cells.length >= 11) {
          dataRows.push(cells);
        }
      }
      return { rows: dataRows, totals };
    });

    const mapNumericTail = (cells) => {
      // آخر 8 أعمدة رقمية دائماً: [إجمالي بيع، إجمالي شراء، الربح، إجمالي مرتجع، شراء مرتجع، تراجع الربح، إجمالي الهالك، صافي الربح]
      const tail = cells.slice(-8).map(parseNum);
      return {
        salesPriceTotal: tail[0] ?? 0,
        salesBuyTotal: tail[1] ?? 0,
        salesProfit: tail[2] ?? 0,
        returnsPriceTotal: tail[3] ?? 0,
        returnsBuyTotal: tail[4] ?? 0,
        profitDecline: tail[5] ?? 0,
        damagedTotal: tail[6] ?? 0,
        netProfit: tail[7] ?? 0
      };
    };

    const rows = raw.rows.map((cells) => ({
      index: cells[0],
      itemName: cells[1],
      category: cells[2],
      ...mapNumericTail(cells)
    }));

    return {
      rows,
      pageTotal: raw.totals.pageTotal ? mapNumericTail(raw.totals.pageTotal) : null,
      allPagesTotal: raw.totals.allPagesTotal ? mapNumericTail(raw.totals.allPagesTotal) : null
    };
  }

  async findItemRow(itemName) {
    const data = await this.readReportData();
    return data.rows.find((r) => r.itemName.includes(itemName)) || null;
  }

  async hasNextPage() {
    const nextLink = this.page.locator('.pagination a[rel="next"], .pagination li.page-item:not(.disabled) a:has-text("›"), .pagination a:has-text("2")').first();
    return (await nextLink.count()) > 0 && (await nextLink.isVisible().catch(() => false));
  }

  async goToPage(pageNumber = 2) {
    const link = this.page.locator(`.pagination a:has-text("${pageNumber}")`).first();
    await link.waitFor({ state: "visible", timeout: 8000 });
    await Promise.all([
      this.page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {}),
      link.click()
    ]);
    await this.page.waitForTimeout(500);
  }

  async downloadExcel() {
    await this.excelBtn.waitFor({ state: "visible", timeout: 10000 });
    const downloadPromise = this.page.waitForEvent("download", { timeout: 20000 }).catch(() => null);
    await this.excelBtn.click();
    const download = await downloadPromise;
    return download ? { filename: download.suggestedFilename(), download } : null;
  }

  async downloadPdf() {
    await this.pdfBtn.waitFor({ state: "visible", timeout: 10000 });
    const downloadPromise = this.page.waitForEvent("download", { timeout: 20000 }).catch(() => null);
    await this.pdfBtn.click();
    const download = await downloadPromise;
    return download ? { filename: download.suggestedFilename(), download } : null;
  }
}
