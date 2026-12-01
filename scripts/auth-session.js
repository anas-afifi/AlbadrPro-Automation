import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const authFile = path.join(directory, "test-results", ".auth-state.json");
export const base = "https://albadr2024.albadrsales.com/test/erp/public/";

let sharedSession = null;

/**
 * ينشئ أو يعيد استخدام جلسة متصفح مسجّل الدخول فيها بحساب anas111 مرة واحدة فقط.
 * - إذا كانت الجلسة مفتوحة بالفعل في نفس العملية (مثل suite:e2e أو suite:maintenance)، يعيد نفس الـ page بدون فتح متصفح جديد أو تسجيل دخول جديد.
 * - إذا كانت عملية جديدة، يحمّل حالة الجلسة المحفوظة (.auth-state.json) إن كانت صالحة، أو يسجل الدخول مرة واحدة فقط ويحفظ الجلسة.
 */
export async function getLoggedInSession({ slowMo = 450 } = {}) {
  if (sharedSession) {
    return sharedSession;
  }

  const browser = await chromium
    .launch({
      channel: "chrome",
      headless: false,
      slowMo,
      args: ["--start-maximized"]
    })
    .catch(() =>
      chromium.launch({
        headless: false,
        slowMo,
        args: ["--start-maximized"]
      })
    );

  const contextOptions = { viewport: null };
  if (existsSync(authFile)) {
    contextOptions.storageState = authFile;
  }

  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();

  // إغلاق أي نافذة طباعة منبثقة تلقائياً حتى لا تعطل مسار الاختبار
  context.on("page", async (newPage) => {
    if (newPage !== page) {
      try {
        await newPage.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
        await newPage.close().catch(() => {});
      } catch {}
    }
  });

  // التحقق مما إذا كانت الجلسة المحفوظة مسجلة الدخول بالفعل، وإلا نسجل الدخول مرة واحدة فقط
  await page.goto(base + "home", { waitUntil: "domcontentloaded", timeout: 30000 });
  if (page.url().includes("/login")) {
    await page.locator("input[name=user_name]").fill("anas111");
    await page.locator("input[type=password]").fill("1234");
    await page.locator("button[type=submit], input[type=submit]").first().click();
    await page.waitForURL(/\/home/, { timeout: 20000 });
    await context.storageState({ path: authFile }).catch(() => {});
    console.log("✔ تم تسجيل الدخول بحساب anas111 (مرة واحدة) وحفظ الجلسة");
  } else {
    console.log("✔ تم استخدام جلسة الدخول الحالية لحساب anas111 بدون إعادة تسجيل دخول");
  }

  sharedSession = { browser, context, page };
  return sharedSession;
}

export async function closeSharedSession() {
  if (sharedSession) {
    try {
      await sharedSession.context.storageState({ path: authFile }).catch(() => {});
      await sharedSession.browser.close();
    } catch {}
    sharedSession = null;
  }
}
