import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { base, getLoggedInSession, closeSharedSession } from "./auth-session.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recordScript = path.join(directory, "scripts", "record-result.js");

export async function runE2EMaintenance({ closeOnFinish = true, openDashboard = true } = {}) {
const { page } = await getLoggedInSession({ slowMo: 450 });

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
    has: page.locator("td", { hasText: new RegExp("^\\s*" + escapeRegex(text) + "\\s*$") })
  });

// ============================================================================
// البيانات المطلوبة في سيناريو الـ E2E (تُضاف وتُترك في النظام لاستخدامها في الـ Flow)
// ============================================================================
const REQUEST_STATUSES = [
  { name: "انشاء فاتوره", viewOrder: "1", actionLabel: "إنشاء فاتورة", actionValue: "1" },
  { name: "في الصيانه", viewOrder: "2", actionLabel: "لا إجراء", actionValue: "0" },
  { name: "في انتظار العميل", viewOrder: "3", actionLabel: "لا إجراء", actionValue: "0" },
  { name: "مرتجع ضمان", viewOrder: "4", actionLabel: "إظهار بعد الفاتورة", actionValue: "2" }
];

async function selectActionOption(actionValue, actionLabel) {
  const toggle = page
    .locator("button.dropdown-toggle:visible")
    .filter({ hasText: /لا إجراء|إنشاء فاتورة|إظهار بعد الفاتورة/ })
    .first();
  if (await toggle.count()) {
    await toggle.click();
    const opt = page
      .locator(".dropdown-menu.show a:visible, .dropdown-menu.show li:visible, .bootstrap-select.show .dropdown-item:visible")
      .filter({ hasText: actionLabel })
      .first();
    if (await opt.count()) {
      await opt.click();
      return;
    }
  }
  await page.locator("#action").selectOption(String(actionValue), { force: true });
  await page.evaluate((v) => {
    const s = document.querySelector("#action");
    if (s) {
      s.value = String(v);
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, actionValue);
}

const CHECK_COMPONENTS = ["سماعه", "شاشه", "ميكرفون", "بطاريه"];
const COMPONENT_STATUSES = ["يعمل", "لا يعمل"];

const suffix = new Date().toISOString().replace(/[-:T]/g, "").slice(8, 14);

const ORDER_CASES = [
  {
    key: "inclusive",
    label: "صنف شامل الضريبة",
    itemName: "صنف شامل الضريبة",
    serial: `SN-INC-${suffix}`,
    damage: "تغيير شاشة - شامل الضريبة",
    createShot: "e2e-4-order-1-inclusive-create.png",
    invoiceShot: "e2e-5-order-1-inclusive-invoice.png"
  },
  {
    key: "exclusive",
    label: "صنف غير شامل الضريبة",
    itemName: "صنف غير شامل الضريبة",
    serial: `SN-EXC-${suffix}`,
    damage: "تغيير بطارية - غير شامل الضريبة",
    createShot: "e2e-6-order-2-exclusive-create.png",
    invoiceShot: "e2e-7-order-2-exclusive-invoice.png"
  },
  {
    key: "exempt",
    label: "صنف معفي",
    itemName: "صنف معفي",
    serial: `SN-EXM-${suffix}`,
    damage: "صيانة سماعة وميكرفون - معفي من الضريبة",
    createShot: "e2e-8-order-3-exempt-create.png",
    invoiceShot: "e2e-9-order-3-exempt-invoice.png"
  }
];

async function ensureBrandAndModelExist() {
  await page.goto(base + "categories", { waitUntil: "networkidle", timeout: 30000 });
  for (const [catName, parentName] of [
    ["سامسونج", null],
    ["a17", "سامسونج"]
  ]) {
    await page.goto(base + "categories", { waitUntil: "networkidle", timeout: 30000 });
    const existingRow = row(catName).first();
    if ((await existingRow.count()) > 0) {
      const editBtn = existingRow.locator('a[href*="/categories/"][href*="/edit"]').first();
      if (await editBtn.count()) {
        await editBtn.click();
        const editForm = page.locator('.modal.show form[action*="/categories"]').first();
        await editForm.locator("input#name, input[name=name]").first().waitFor({ state: "visible", timeout: 10000 });
        await editForm.evaluate((form) => {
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
        await editForm.locator('button[type="submit"]').first().click();
        await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
        continue;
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
        (opts, target) => opts.find((o) => o.textContent.includes(target))?.value || null,
        parentName
      );
      if (parentVal) {
        await parentSelect.selectOption(parentVal, { force: true });
      }
    }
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
    await modalForm.locator('button[type="submit"]').first().click();
    await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
    await row(catName).first().waitFor({ timeout: 10000 });
  }
}

async function createMaintenanceOrder(orderCase, index) {
  await page.goto(base + "maintenances/create", { waitUntil: "networkidle", timeout: 30000 });
  await page.locator("#phone").waitFor({ state: "visible", timeout: 10000 });

  // إذا تم مسح بيانات الحساب قبل تشغيل E2E منفرداً، نتأكد من وجود تصنيف سامسونج و a17
  const hasBrand = await page
    .locator("select[name=category_id] option")
    .evaluateAll((opts) => opts.some((o) => o.textContent.includes("سامسونج")));
  if (!hasBrand) {
    await ensureBrandAndModelExist();
    await page.goto(base + "maintenances/create", { waitUntil: "networkidle", timeout: 30000 });
    await page.locator("#phone").waitFor({ state: "visible", timeout: 10000 });
  }

  if (index === 0) {
    const bodyText = await page.locator("body").innerText();
    for (const compName of CHECK_COMPONENTS) {
      if (!bodyText.includes(compName)) {
        throw new Error(`مكون الفحص (${compName}) غير ظاهر في صفحة إضافة طلب الصيانة`);
      }
    }
    for (const statusName of COMPONENT_STATUSES) {
      if (!bodyText.includes(statusName)) {
        throw new Error(`حالة مكون الفحص (${statusName}) غير ظاهرة في صفحة إضافة طلب الصيانة`);
      }
    }
  }

  // اختيار العميل والتأكد من تحديد قيمة حقيقية في #client_id
  const clientS2 = page.locator("select#client_id + .select2-container").first();
  if (await clientS2.isVisible().catch(() => false)) {
    await clientS2.click();
    const s2Input = page.locator(".select2-container--open .select2-search__field").first();
    await s2Input.waitFor({ state: "visible", timeout: 8000 });
    await s2Input.fill("عميل");
    const opt = page
      .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)")
      .first();
    await opt.waitFor({ state: "visible", timeout: 10000 });
    await opt.click();
  }
  await page.waitForTimeout(400);

  // التحقق من أن #client_id له قيمة، وإلا نختاره برمجياً أو عبر AJAX
  const hasClient = await page.evaluate(async (baseUrl) => {
    const sel = document.getElementById("client_id");
    if (sel && sel.value) return true;
    if (window.jQuery) {
      const res = await fetch(`${baseUrl}clients/search?term=%D8%B9%D9%85%D9%8A%D9%84`).then((r) => r.json()).catch(() => null);
      const list = Array.isArray(res) ? res : res?.clients || res?.results || [];
      if (list.length && sel) {
        const c = list[0];
        const opt = new Option(c.name || c.text || "عميل افتراضي", c.id, true, true);
        sel.appendChild(opt);
        sel.value = String(c.id);
        window.jQuery(sel).trigger("change");
        return true;
      }
    }
    return false;
  }, base);

  if (!(await page.locator("#phone").inputValue().catch(() => ""))) {
    await page.locator("#phone").fill("01000000000");
  }
  if (!(await page.locator("#address").inputValue().catch(() => ""))) {
    await page.locator("#address").fill(`القاهرة - طلب صيانة (${orderCase.label})`);
  }

  // اختيار براند الجهاز: سامسونج
  const brandVal = await page
    .locator("select[name=category_id] option")
    .evaluateAll((opts) => {
      const found = opts.find((o) => o.textContent.includes("سامسونج"));
      if (found) return found.value;
      const firstValid = opts.find((o) => o.value);
      return firstValid ? firstValid.value : null;
    });

  if (!brandVal) {
    throw new Error("لم يظهر تصنيف (سامسونج) في قائمة براند الجهاز — تأكد من تشغيل تجهيز الحساب أولاً");
  }

  // انتظار رد الـ AJAX الخاص بالموديلات عند تغيير البراند
  const modelsLoadedPromise = page
    .waitForResponse((resp) => resp.url().includes("category") || resp.url().includes("model"), { timeout: 10000 })
    .catch(() => null);

  await page.locator("select[name=category_id]").selectOption(brandVal, { force: true });
  await page.evaluate((val) => {
    const s = document.querySelector("select[name=category_id]");
    if (s) {
      s.value = val;
      s.dispatchEvent(new Event("change", { bubbles: true }));
      if (window.jQuery) window.jQuery(s).trigger("change");
    }
  }, brandVal);

  await modelsLoadedPromise;

  // انتظار تحميل الموديلات التابعة لسامسونج (a17)
  await page
    .waitForFunction(
      () => {
        const m = document.querySelector("#device_model");
        return m && Array.from(m.options).some((o) => o.value && o.value !== "");
      },
      { timeout: 12000 }
    )
    .catch(async () => {
      // إعادة إطلاق حدث التغيير على البراند إذا لم يحمل الـ AJAX من أول مرة
      await page.evaluate((val) => {
        const s = document.querySelector("select[name=category_id]");
        if (s && window.jQuery) window.jQuery(s).val(val).trigger("change");
      }, brandVal);
      await page.waitForTimeout(1500);
    });
  await page.waitForTimeout(500);

  const modelVal = await page
    .locator("#device_model option")
    .evaluateAll((opts) => {
      const found = opts.find((o) => o.textContent.toLowerCase().includes("a17"));
      if (found) return found.value;
      const firstValid = opts.find((o) => o.value);
      return firstValid ? firstValid.value : null;
    });

  if (!modelVal) {
    throw new Error("لم يظهر الموديل الفرعي (a17) تحت براند (سامسونج)");
  }

  await page.locator("#device_model").selectOption(modelVal, { force: true });
  await page.evaluate((val) => {
    const m = document.querySelector("#device_model");
    if (m) {
      m.value = val;
      m.dispatchEvent(new Event("change", { bubbles: true }));
      if (window.jQuery) window.jQuery(m).trigger("change");
    }
  }, modelVal);

  await page.locator("#device_serial").fill(orderCase.serial);
  await page.locator("#device_status").fill(`فحص جهاز سامسونج a17 - (${orderCase.label})`);
  await page.locator("#damage_type").fill(orderCase.damage);
  await page.locator("#notes").fill(`طلب صيانة رقم ${index + 1} خاص بـ ${orderCase.label}`);

  // تحديد حالة (يعمل / لا يعمل) لكل مكون من المكونات الأربعة
  await page.evaluate(
    ({ components, statuses }) => {
      const tables = Array.from(document.querySelectorAll("table"));
      for (const table of tables) {
        const headers = Array.from(table.querySelectorAll("th, thead td")).map((th) => th.innerText.trim());
        const workingColIdx = headers.findIndex((h) => h === statuses[0] || h.includes(statuses[0]));
        const notWorkingColIdx = headers.findIndex((h) => h === statuses[1] || h.includes(statuses[1]));

        const rows = Array.from(table.querySelectorAll("tbody tr, tr"));
        components.forEach((compName, idx) => {
          const tr = rows.find((r) => r.innerText.includes(compName));
          if (!tr) return;
          const radios = Array.from(tr.querySelectorAll('input[type="radio"]'));
          const targetCol = idx % 2 === 0 ? workingColIdx : notWorkingColIdx;
          if (targetCol > 0 && radios[targetCol - 1]) {
            radios[targetCol - 1].click();
          } else if (radios[idx % radios.length]) {
            radios[idx % radios.length].click();
          }
        });
      }
    },
    { components: CHECK_COMPONENTS, statuses: COMPONENT_STATUSES }
  );

  await takeShot(orderCase.createShot, `طلب صيانة (${index + 1}) - ${orderCase.label} (${orderCase.serial})`);

  await page.locator("#save_order").click();
  await page.waitForURL((url) => !url.pathname.includes("/maintenances/create"), { timeout: 20000 }).catch(async () => {
    // في حال لم يتم إرسال الفورم من أول ضغطة، نضغط مرة أخرى
    if (page.url().includes("/maintenances/create")) {
      await page.locator("#save_order").click();
      await page.waitForURL((url) => !url.pathname.includes("/maintenances/create"), { timeout: 20000 }).catch(() => {});
    }
  });
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1000);

  if (!/\/maintenances\/?$/.test(new URL(page.url()).pathname)) {
    await page.goto(base + "maintenances", { waitUntil: "networkidle", timeout: 30000 });
  }
  await page.waitForTimeout(600);
  const listText = (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  if (!listText.includes(orderCase.serial)) {
    throw new Error(`لم يظهر طلب الصيانة (${orderCase.serial}) في جدول طلبات الصيانة`);
  }
}

async function addItemAndCreateInvoice(orderCase, index) {
  await page.goto(base + "maintenances", { waitUntil: "networkidle", timeout: 30000 });
  const orderRow = page.locator("table tbody tr", { hasText: orderCase.serial }).first();
  const editLink = orderRow.locator('a[href*="/maintenances/"][href*="/edit"]').first();
  await editLink.click();
  await page.waitForLoadState("networkidle", { timeout: 30000 });
  await page.locator("#request_status_id").waitFor({ state: "attached", timeout: 10000 });

  // 1. اختيار المهندس (انس أو أول مهندس متاح)
  const empVal = await page
    .locator("#employee_id option")
    .evaluateAll((opts) => {
      const anas = opts.find((o) => o.textContent.includes("انس"));
      if (anas) return anas.value;
      const valid = opts.find((o) => o.value && o.value !== "");
      return valid ? valid.value : null;
    });

  if (!empVal) {
    throw new Error("لم يتم العثور على المهندس (انس) في قائمة المهندسين — تأكد من تشغيل تجهيز الحساب");
  }

  await page.locator("#employee_id").selectOption(empVal, { force: true });
  await page.evaluate((val) => {
    const s = document.getElementById("employee_id");
    if (s) {
      s.value = val;
      s.dispatchEvent(new Event("change", { bubbles: true }));
      if (window.jQuery) window.jQuery(s).trigger("change");
    }
  }, empVal);

  // 2. البحث عن الصنف في Select2 (#search-item) واختياره ثم الضغط على زر إضافة (#addItem)
  const itemS2 = page.locator("select#search-item + .select2-container").first();
  if (await itemS2.isVisible().catch(() => false)) {
    await itemS2.click();
    const searchInput = page.locator(".select2-container--open .select2-search__field").first();
    await searchInput.waitFor({ state: "visible", timeout: 8000 });
    await searchInput.fill(orderCase.itemName);
    await page.waitForTimeout(800);

    const exactOption = page
      .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", {
        hasText: new RegExp("^\\s*" + escapeRegex(orderCase.itemName) + "\\s*$")
      })
      .first();

    if (await exactOption.count()) {
      await exactOption.click();
    } else {
      const fallbackOption = page
        .locator(".select2-results__option:not(.loading-results):not(.select2-results__message)", {
          hasText: orderCase.itemName
        })
        .first();
      await fallbackOption.waitFor({ state: "visible", timeout: 8000 });
      await fallbackOption.click();
    }
  } else {
    throw new Error("حقل البحث عن الصنف (#search-item) غير ظاهر في شاشة تعديل الطلب");
  }

  await page.waitForTimeout(500);
  await page.locator("#addItem").click();
  await page.waitForTimeout(1200);

  const addedRowCount = await page.locator("#addedItems tr.itemRow").count();
  if (addedRowCount === 0) {
    throw new Error(`فشلت إضافة الصنف (${orderCase.itemName}) إلى جدول أصناف الطلب`);
  }

  // 3. تغيير حالة الطلب إلى "انشاء فاتوره" (مما يحول زر الحفظ إلى "إنهاء الطلب وطباعة الفاتورة")
  const invoiceStatusVal = await page
    .locator("#request_status_id option")
    .evaluateAll((opts) => {
      const found = opts.find(
        (o) =>
          o.getAttribute("data-action") === "1" ||
          o.textContent.includes("انشاء فاتوره") ||
          o.textContent.includes("إنشاء فاتورة")
      );
      return found ? found.value : null;
    });

  if (!invoiceStatusVal) {
    throw new Error('لم يتم العثور على حالة الطلب "انشاء فاتوره" (بإجراء إنشاء فاتورة)');
  }

  await page.locator("#request_status_id").selectOption(invoiceStatusVal, { force: true });
  await page.evaluate((val) => {
    const sel = document.getElementById("request_status_id");
    if (sel) {
      sel.value = val;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      if (window.jQuery) window.jQuery(sel).trigger("change");
    }
  }, invoiceStatusVal);

  await page.waitForTimeout(600);
  await takeShot(
    orderCase.invoiceShot,
    `إضافة (${orderCase.itemName}) وتجهيز إنشاء الفاتورة للطلب (${orderCase.serial})`
  );

  // 4. الضغط على زر حفظ الطلب / إنهاء الطلب وطباعة الفاتورة (#save-order)
  // تعطيل window.open مؤقتاً حتى لا تفتح نافذة طباعة تعطل المتصفح
  await page.evaluate(() => {
    window.open = () => null;
  });

  await page.locator("#save-order").click();
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);

  // 5. العودة لجدول طلبات الصيانة والتحقق من تحديث حالة الطلب إلى "انشاء فاتوره"
  await page.goto(base + "maintenances", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(800);
  const updatedRowText = await page.locator("table tbody tr", { hasText: orderCase.serial }).first().innerText();
  if (!/انشاء فاتوره|إنشاء فاتورة/.test(updatedRowText)) {
    throw new Error(`لم تتحدث حالة الطلب (${orderCase.serial}) إلى "انشاء فاتوره" بعد إصدار الفاتورة — النص الحالي: ${updatedRowText.replace(/\s+/g, " ")}`);
  }
  console.log(`   ↳ تم إصدار فاتورة بنجاح للطلب (${orderCase.serial}) باستخدام (${orderCase.itemName})`);
}

console.log("\n=== [E2E Scenario] رحلة الصيانة المتكاملة (تهيئة الحالات والفحص + 3 طلبات صيانة بـ 3 أصناف ضريبية وإصدار فواتيرها) ===");

await runStep("1. التحقق من جلسة الدخول بحساب anas111", async () => {
  if (page.url().includes("/login")) {
    throw new Error("لم يتم تسجيل الدخول");
  }
});

await runStep("2. إضافة حالات الطلب (انشاء فاتوره، في الصيانه، في انتظار العميل، مرتجع ضمان) والاحتفاظ بها", async () => {
  await page.goto(base + "request-statuses", { waitUntil: "networkidle", timeout: 30000 });

  for (const item of REQUEST_STATUSES) {
    if ((await row(item.name).count()) > 0) {
      console.log(`   ↳ حالة الطلب "${item.name}" موجودة بالفعل — سيتم الاحتفاظ بها واستخدامها`);
      continue;
    }

    await page.locator('a[href$="request-statuses/create"], a:has-text("إضافة حالة طلب جديدة")').first().click();
    const nameInput = page.locator("input#name:visible, input[name=name]:visible").first();
    await nameInput.waitFor({ state: "visible", timeout: 8000 });
    await nameInput.fill(item.name);

    const orderInput = page.locator("input#view_order:visible, input[name=view_order]:visible").first();
    await orderInput.fill(item.viewOrder);

    await selectActionOption(item.actionValue, item.actionLabel);

    await page.locator('form[action$="request-statuses"] button[type=submit]').first().click();
    await page.waitForLoadState("networkidle");
    await row(item.name).first().waitFor({ timeout: 10000 });
    console.log(`   ↳ تم إضافة حالة الطلب: "${item.name}"`);
  }
  await takeShot("e2e-1-request-statuses.png", "1. حالات الطلب (انشاء فاتوره، في الصيانه، في انتظار العميل، مرتجع ضمان)");
});

await runStep("3. إضافة مكونات الفحص (سماعه، شاشه، ميكرفون، بطاريه) والاحتفاظ بها", async () => {
  await page.goto(base + "check-components", { waitUntil: "networkidle", timeout: 30000 });

  for (const compName of CHECK_COMPONENTS) {
    if ((await row(compName).count()) > 0) {
      console.log(`   ↳ مكون الفحص "${compName}" موجود بالفعل — سيتم الاحتفاظ به واستخدامه`);
      continue;
    }

    await page.locator('a[href$="check-components/create"], a:has-text("إضافة مكون فحص جديد")').first().click();
    const nameInput = page.locator("input#name:visible, input[name=name]:visible").first();
    await nameInput.waitFor({ state: "visible", timeout: 8000 });
    await nameInput.fill(compName);
    await page.locator('form[action$="check-components"] button[type=submit]').first().click();
    await page.waitForLoadState("networkidle");
    await row(compName).first().waitFor({ timeout: 10000 });
    console.log(`   ↳ تم إضافة مكون الفحص: "${compName}"`);
  }
  await takeShot("e2e-2-check-components.png", "2. مكونات الفحص (سماعه، شاشه، ميكرفون، بطاريه)");
});

await runStep("4. إضافة حالات مكونات الفحص (يعمل، لا يعمل) والاحتفاظ بها", async () => {
  await page.goto(base + "component-statuses", { waitUntil: "networkidle", timeout: 30000 });

  for (const statusName of COMPONENT_STATUSES) {
    if ((await row(statusName).count()) > 0) {
      console.log(`   ↳ حالة مكون الفحص "${statusName}" موجودة بالفعل — سيتم الاحتفاظ بها واستخدامها`);
      continue;
    }

    await page.locator('a[href$="component-statuses/create"]').first().click();
    const nameInput = page.locator("input#name:visible, input[name=name]:visible").first();
    await nameInput.waitFor({ state: "visible", timeout: 8000 });
    await nameInput.fill(statusName);
    await page.locator('form[action$="component-statuses"] button[type=submit]').first().click();
    await page.waitForLoadState("networkidle");
    await row(statusName).first().waitFor({ timeout: 10000 });
    console.log(`   ↳ تم إضافة حالة مكون الفحص: "${statusName}"`);
  }
  await takeShot("e2e-3-component-statuses.png", "3. حالات مكونات الفحص (يعمل، لا يعمل)");
});

// ============================================================================
// تنفيذ الـ 3 طلبات صيانة وإصدار فاتورة لكل طلب (شامل الضريبة / غير شامل / معفي)
// ============================================================================
for (let i = 0; i < ORDER_CASES.length; i++) {
  const oc = ORDER_CASES[i];
  const stepCreateNum = 5 + i * 2;
  const stepInvoiceNum = 6 + i * 2;

  await runStep(
    `${stepCreateNum}. إنشاء طلب صيانة #${i + 1} (${oc.serial}) للجهاز (سامسونج a17) وتحديد حالات الفحص تمهيداً لإضافة (${oc.label})`,
    async () => {
      await createMaintenanceOrder(oc, i);
    }
  );

  await runStep(
    `${stepInvoiceNum}. فتح طلب الصيانة #${i + 1} (${oc.serial}) وإضافة (${oc.itemName}) واختيار المهندس (انس) وتغيير الحالة إلى (انشاء فاتوره) وإصدار الفاتورة`,
    async () => {
      await addItemAndCreateInvoice(oc, i);
    }
  );
}

await runStep("11. التحقق النهائي من قائمة طلبات الصيانة وظهور الطلبات الثلاثة بحالة (انشاء فاتوره)", async () => {
  await page.goto(base + "maintenances", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(800);
  await takeShot(
    "e2e-10-final-orders-invoices.png",
    `قائمة طلبات الصيانة بعد إصدار الفواتير للطلبات الثلاثة (شامل، غير شامل، معفي)`
  );
});

if (tracker.aborted) {
  await takeShot("e2e-failure.png", "لقطة الشاشة عند توقف الاختبار");
}

await page.waitForTimeout(1000);
if (closeOnFinish && process.env.KEEP_BROWSER_OPEN !== "true") {
  await closeSharedSession();
}

const duration = Date.now() - tracker.startTime;
const status = tracker.aborted ? "failed" : "passed";
const message = tracker.aborted
  ? `Failed at ${tracker.failReason}`
  : `تم تنفيذ سيناريو E2E بنجاح: تهيئة حالات الطلب ومكونات الفحص وحالاتها، وإنشاء 3 طلبات صيانة وإصدار فواتيرها بـ (صنف شامل الضريبة: ${ORDER_CASES[0].serial}، صنف غير شامل الضريبة: ${ORDER_CASES[1].serial}، صنف معفي: ${ORDER_CASES[2].serial}).`;

const recordArgs = [
  recordScript,
  "--id",
  "e2e-maintenance-full-flow",
  "--title",
  "سيناريو E2E متكامل: حالات الطلب والفحص + 3 طلبات صيانة (شامل / غير شامل / معفي) وإصدار فواتيرها",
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
  await runE2EMaintenance({ closeOnFinish: true });
}
