import { chromium } from "playwright";
import { existsSync } from "node:fs";
import {
  AUTH_PASSWORD,
  AUTH_STATE_FILE,
  AUTH_USERNAME,
  BASE_URL,
  ENV_NAME
} from "../config/environments.js";

const authFile = AUTH_STATE_FILE;
export const base = BASE_URL;
export const envName = ENV_NAME;
export const authUsername = AUTH_USERNAME;
export const authPassword = AUTH_PASSWORD;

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
    await page.locator("input[name=user_name]").fill(authUsername);
    await page.locator("input[type=password]").fill(authPassword);
    await page.locator("button[type=submit], input[type=submit]").first().click();
    await page.waitForURL(/\/home/, { timeout: 20000 });
    await context.storageState({ path: authFile }).catch(() => {});
    console.log(`✔ [${envName}] تم تسجيل الدخول بحساب ${authUsername} (مرة واحدة) وحفظ الجلسة (${base})`);
  } else {
    console.log(`✔ [${envName}] تم استخدام جلسة الدخول الحالية لحساب ${authUsername} بدون إعادة تسجيل دخول (${base})`);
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
