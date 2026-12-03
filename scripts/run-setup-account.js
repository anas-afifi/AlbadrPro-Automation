import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { base, getLoggedInSession, closeSharedSession } from "./auth-session.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

export async function runAccountSetup({ closeOnFinish = true, openDashboard = false } = {}) {
const { page } = await getLoggedInSession({ slowMo: 400 });

const tracker = {
  startedAt: new Date().toISOString(),
  startTime: Date.now(),
  stepLabels: [],
  screenshots: [],
  aborted: false,
  failReason: ""
};

async function takeShot() {}

async function runStep(name, fn) {
  tracker.stepLabels.push(name);
  if (tracker.aborted) {
    console.log("⏭ SKIP: " + name);
    return;
  }
  try {
    await fn();
    console.log("✔ " + name);
  } catch (e) {
    const msg = e.message.split("\n")[0];
    tracker.failReason = `${name}: ${msg}`;
    tracker.aborted = true;
    console.error("✖ " + name + " -> " + msg);
  }
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const row = (text) =>
  page.locator("table tbody tr", {
    has: page.locator("td", { hasText: new RegExp(escapeRegex(text)) })
  });

console.log("\n=== [Account Setup] تجهيز الحساب لأداء الاختبارات (الضريبة 15% + الأصناف 3 + الموظف انس + التصنيفات سامسونج/a17) ===");

await runStep("1. التحقق من جلسة تسجيل الدخول بحساب anas111 (مرة واحدة)", async () => {
  if (page.url().includes("/login")) {
    throw new Error("لم يتم تسجيل الدخول");
  }
});

await runStep("2. إضافة وتفعيل القيمة المضافة (ضريبة القيمة المضافة 15%)", async () => {
  await page.goto(base + "vats", { waitUntil: "networkidle", timeout: 30000 });
  const vatName = "ضريبة القيمة المضافة 15%";
  const bodyText = await page.locator("table").innerText().catch(() => "");

  if (bodyText.includes("15.00") || bodyText.includes(vatName)) {
    console.log(`   ↳ الضريبة "${vatName}" موجودة بالفعل`);
  } else {
    await page.locator('a[href$="vats/create"]').first().click();
    const nameInput = page.locator('input[auto_test="vats_create_form_input_name"], form[action$="/vats"] input[name="name"]').first();
    await nameInput.waitFor({ state: "visible", timeout: 10000 });
    await nameInput.fill(vatName);

    const amountInput = page.locator('input[auto_test="vats_create_form_input_amount"], form[action$="/vats"] input[name="amount"]').first();
    await amountInput.fill("15");

    // نوع الضريبة: نسبة (value="0") + مفعلة: مفعلة (value="1")
    await page.evaluate(() => {
      const typeRadio = document.querySelector('form[action$="/vats"] input[name="type"][value="0"]');
      if (typeRadio) {
        typeRadio.checked = true;
        typeRadio.click();
        typeRadio.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const activeRadio = document.querySelector('form[action$="/vats"] input[name="active"][value="1"]');
      if (activeRadio) {
        activeRadio.checked = true;
        activeRadio.click();
        activeRadio.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) window.jQuery(activeRadio).trigger("change");
      }
      if (typeof window.checkActivity === "function") window.checkActivity();
    });

    await page.waitForTimeout(400);
    await page.locator('button[auto_test="vats_create_submit_button"], form[action$="/vats"] button[type="submit"]').first().click();
    await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1000);
    console.log(`   ↳ تم إضافة وتفعيل "${vatName}"`);
  }
  await takeShot("setup-1-vat-15.png", "1. القيمة المضافة (ضريبة القيمة المضافة 15%)");
});

// vat_on_buy / vat_on_sell values:
// "0" -> معفي من الضريبة
// "1" -> السعر غير شامل الضريبة
// "2" -> السعر شامل الضريبة
const ITEMS = [
  { name: "صنف معفي", qty: "100", vatMode: "0", buyPrice: "100", sellPrice: "200" },
  { name: "صنف شامل الضريبة", qty: "100", vatMode: "2", buyPrice: "115", sellPrice: "230" },
  { name: "صنف غير شامل الضريبة", qty: "100", vatMode: "1", buyPrice: "100", sellPrice: "200" }
];

await runStep("3. إضافة الأصناف الـ 3 (صنف معفي، صنف شامل الضريبة، صنف غير شامل الضريبة)", async () => {
  await page.goto(base + "items", { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1000);
  const existingItemsText = await page.locator("body").innerText().catch(() => "");

  for (const item of ITEMS) {
    if (existingItemsText.includes(item.name)) {
      if (item.name === "صنف شامل الضريبة") {
        // تحديث سعر البيع للصنف الشامل للضريبة ليصبح 230 إذا كان موجوداً بالفعل
        const itemRow = row(item.name).first();
        const editHref = await itemRow.locator('a[href*="/items/"][href*="/edit"]').first().getAttribute("href").catch(() => null);
        if (editHref) {
          await page.goto(editHref, { waitUntil: "domcontentloaded", timeout: 30000 });
          const sellInput = page.locator("input#main_sell_price").first();
          await sellInput.waitFor({ state: "visible", timeout: 10000 });
          await sellInput.fill(item.sellPrice);
          const submitBtn = page.locator('button[type="submit"], form[action*="/items"] button[type="submit"]').first();
          await Promise.all([
            page.waitForURL((u) => !u.pathname.includes("/edit"), { timeout: 25000 }).catch(() => {}),
            submitBtn.click()
          ]);
          await page.waitForTimeout(1000);
          console.log(`   ↳ تم تحديث سعر بيع الصنف "${item.name}" إلى ${item.sellPrice}`);
          continue;
        }
      }
      console.log(`   ↳ الصنف "${item.name}" موجود بالفعل`);
      continue;
    }

    await page.goto(base + "items/create", { waitUntil: "domcontentloaded", timeout: 30000 });
    const nameInput = page.locator("input#name").first();
    await nameInput.waitFor({ state: "visible", timeout: 10000 });
    await nameInput.fill(item.name);

    // الكمية في مخزن افتراضي
    const qtyInput = page.locator('input[name*="[quantity]"], input[id^="store_"]').first();
    await qtyInput.fill(item.qty);

    // تحديد نوع الضريبة على الشراء والبيع واختيار ضريبة 15%
    await page.evaluate((it) => {
      const setSelect = (sel, val) => {
        if (!sel) return;
        sel.value = val;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) {
          window.jQuery(sel).val(val).trigger("change");
          if (window.jQuery(sel).selectpicker) {
            window.jQuery(sel).selectpicker("refresh");
          }
        }
      };

      const vatBuy = document.getElementById("vat_on_buy");
      const vatSell = document.getElementById("vat_on_sell");
      setSelect(vatBuy, it.vatMode);
      setSelect(vatSell, it.vatMode);

      if (it.vatMode !== "0") {
        const pickVat15 = (sel) => {
          if (!sel) return;
          const opts = Array.from(sel.options);
          const opt15 = opts.find((o) => o.textContent.includes("15")) || opts[opts.length - 1];
          if (opt15) {
            opt15.selected = true;
            sel.value = opt15.value;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            if (window.jQuery) {
              window.jQuery(sel).val([opt15.value]).trigger("change");
              if (window.jQuery(sel).selectpicker) {
                window.jQuery(sel).selectpicker("refresh");
              }
            }
          }
        };
        pickVat15(document.getElementById("vat_on_buy_id"));
        pickVat15(document.getElementById("vat_on_sell_id"));
      }
    }, item);

    await page.waitForTimeout(400);

    // إدخال سعر الشراء وسعر البيع
    await page.locator("input#main_buy_price").fill(item.buyPrice);
    await page.locator("input#main_sell_price").fill(item.sellPrice);

    const createBtn = page.locator('button[type="submit"]:has-text("انشاء"), form[action*="/items"] button[type="submit"]').first();
    await Promise.all([
      page.waitForURL((u) => !u.pathname.includes("/items/create"), { timeout: 25000 }).catch(() => {}),
      createBtn.click()
    ]);
    await page.waitForTimeout(1000);
    console.log(`   ↳ تم إضافة الصنف: "${item.name}"`);
  }
});

await runStep("4. إضافة الموظف (انس) وتفعيله للظهور في الصيانة", async () => {
  await page.goto(base + "employees", { waitUntil: "networkidle", timeout: 30000 });
  if ((await row("انس").count()) > 0) {
    console.log(`   ↳ الموظف "انس" موجود بالفعل`);
  } else {
    await page.goto(base + "employees/create", { waitUntil: "networkidle", timeout: 30000 });
    await page.locator("input#name").fill("انس");
    await page.locator("input#phone").fill("01030947210");
    await page.locator("input#salary").fill("7000");

    // الحالة: يعمل (is_working = 1) + ظهور ف الصيانه: نعم (is_engineer = 1)
    await page.evaluate(() => {
      const workRadio = document.querySelector('input[name="is_working"][value="1"]');
      if (workRadio) {
        workRadio.checked = true;
        workRadio.click();
      }
      const engRadio = document.querySelector('input[name="is_engineer"][value="1"]');
      if (engRadio) {
        engRadio.checked = true;
        engRadio.click();
        engRadio.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });

    await page.locator('button[type="submit"]:has-text("حفظ"), form[action*="/employees"] button[type="submit"]').first().click();
    await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(800);
    console.log(`   ↳ تم إضافة الموظف: "انس"`);
  }
  await page.goto(base + "employees", { waitUntil: "networkidle", timeout: 30000 }).catch(() => {});
  await takeShot("setup-3-employee.png", "3. الموظف (انس) مفعل للظهور في الصيانة");
});

await runStep("5. إضافة التصنيفات (براند الجهاز: سامسونج، ونوعه الفرعي: a17 مع إظهار في الصيانة)", async () => {
  await page.goto(base + "categories", { waitUntil: "networkidle", timeout: 30000 });

  // دالة تضمن تفعيل حقل show_in_maintenance=1 حتى لو كان مخفياً في الـ DOM
  async function ensureShowInMaintenanceField(modalForm) {
    await modalForm.evaluate((form) => {
      let cb = form.querySelector('input[name="show_in_maintenance"]');
      if (cb) {
        cb.checked = true;
        cb.value = "1";
      } else {
        const hidden = document.createElement("input");
        hidden.type = "hidden";
        hidden.name = "show_in_maintenance";
        hidden.value = "1";
        form.appendChild(hidden);
      }
    });
  }

  async function ensureCategoryInSetup(catName, parentName = null) {
    await page.goto(base + "categories", { waitUntil: "networkidle", timeout: 30000 });
    const existingRow = row(catName).first();

    if ((await existingRow.count()) > 0) {
      // تحديث التصنيف الموجود لضمان تفعيل show_in_maintenance=1
      const editBtn = existingRow.locator('a[href*="/categories/"][href*="/edit"]').first();
      if (await editBtn.count()) {
        await editBtn.click();
        const editForm = page.locator('.modal.show form[action*="/categories"]').first();
        await editForm.locator("input#name, input[name=name]").first().waitFor({ state: "visible", timeout: 10000 });
        await ensureShowInMaintenanceField(editForm);
        await editForm.locator('button[type="submit"]').first().click();
        await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
        console.log(`   ↳ التصنيف "${catName}" موجود بالفعل وتم تأكيد تفعيل ظهوره في الصيانة`);
        return;
      }
    }

    await page.locator('a[href$="categories/create"]').first().click();
    const modalForm = page.locator('form[action$="categories"][method="post"], .modal.show form[action$="categories"]').first();
    const nameInput = modalForm.locator("input#name, input[name=name]").first();
    await nameInput.waitFor({ state: "visible", timeout: 10000 });
    await nameInput.fill(catName);

    if (parentName) {
      const parentSelect = modalForm.locator("select#category, select[name=category_id]").first();
      const parentVal = await parentSelect.locator("option").evaluateAll(
        (opts, target) => {
          const found = opts.find((o) => o.textContent.trim() === target || o.textContent.includes(target));
          return found ? found.value : null;
        },
        parentName
      );
      if (!parentVal) {
        throw new Error(`لم يتم العثور على التصنيف الرئيسي (${parentName}) في القائمة المنسدلة`);
      }
      await parentSelect.selectOption(parentVal, { force: true });
      await page.evaluate((val) => {
        const s = document.querySelector(".modal.show select#category, select#category");
        if (s) {
          s.value = val;
          s.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(s).val(val).trigger("change");
        }
      }, parentVal);
    }

    await ensureShowInMaintenanceField(modalForm);

    await modalForm.locator('button[type="submit"]').first().click();
    await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
    await row(catName).first().waitFor({ timeout: 10000 });
    console.log(`   ↳ تم إضافة التصنيف: "${catName}"${parentName ? ` تابع لـ "${parentName}"` : " (رئيسي)"} مع تفعيل الظهور في الصيانة`);
  }

  await ensureCategoryInSetup("سامسونج", null);
  await ensureCategoryInSetup("a17", "سامسونج");
});

if (closeOnFinish) {
  await page.waitForTimeout(1000);
  await closeSharedSession();
}

const duration = Date.now() - tracker.startTime;
const status = tracker.aborted ? "failed" : "passed";
const message = tracker.aborted
  ? `Failed at ${tracker.failReason}`
  : "تم تجهيز الحساب بنجاح: إضافة وتفعيل ضريبة 15%، إضافة الـ 3 أصناف (معفي، شامل، غير شامل)، إضافة الموظف (انس) مع الظهور في الصيانة، وإضافة التصنيف (سامسونج / a17).";

const recordArgs = [
  recordScript,
  "--id",
  "e2e-00-account-setup",
  "--title",
  "تجهيز الحساب: القيمة المضافة 15% + 3 أصناف + الموظف (انس) + التصنيفات (سامسونج / a17)",
  "--suite",
  "maintenance",
  "--type",
  "e2e",
  "--status",
  status,
  "--started",
  tracker.startedAt,
  "--duration",
  String(duration),
  "--steps",
  tracker.stepLabels.join("|"),
  "--screenshots",
  tracker.screenshots.join("|"),
  "--message",
  message
];
if (!openDashboard) {
  recordArgs.push("--no-open", "true");
}

execFileSync(process.execPath, recordArgs, { stdio: "inherit" });

if (tracker.aborted) {
  if (closeOnFinish) process.exit(1);
  throw new Error(tracker.failReason);
}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runAccountSetup({ closeOnFinish: true, openDashboard: true });
}
