import { BasePage } from "./BasePage.js";
import { AUTH_PASSWORD, AUTH_USERNAME } from "../config/environments.js";

export class UsersPermissionsPage extends BasePage {
  constructor(page) {
    super(page);
    this.saveBtn = page
      .locator('button.auth-submit, button[type="submit"]:has-text("حفظ"), input[type="submit"][value*="حفظ"]')
      .first();
  }

  async openUsers() {
    await this.goto("users");
    await this.page.locator("table tbody").first().waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  }

  async findUserPermissionsUrl(username = AUTH_USERNAME) {
    await this.openUsers();
    const href = await this.page.evaluate((user) => {
      const rows = Array.from(document.querySelectorAll("table tbody tr"));
      const match = rows.find((tr) => tr.innerText.includes(user));
      if (!match) return null;
      const permLink = Array.from(match.querySelectorAll("a[href]")).find((a) =>
        (a.getAttribute("href") || "").includes("/permissions/reports")
      );
      return permLink ? permLink.getAttribute("href") : null;
    }, username);
    if (!href) {
      throw new Error(`لم يتم العثور على رابط صلاحيات التقارير للمستخدم (${username}) في /users`);
    }
    return href;
  }

  async openReportPermissions(username = AUTH_USERNAME) {
    const href = await this.findUserPermissionsUrl(username);
    await this.goto(href);
    await this.page.locator('input[type="checkbox"][name="permissions[]"]').first().waitFor({ state: "attached", timeout: 15000 });
    await this.page.waitForTimeout(300);
    return href;
  }

  async getPermissionState(permissionValue = "reports.items.profit") {
    return this.page.evaluate((val) => {
      const cb = document.querySelector(`input[type="checkbox"][value="${val}"]`);
      if (!cb) return { exists: false, checked: false, id: "" };
      return { exists: true, checked: Boolean(cb.checked), id: cb.id || "" };
    }, permissionValue);
  }

  async setReportPermission(permissionValue = "reports.items.profit", enabled = true, { confirmPassword = AUTH_PASSWORD } = {}) {
    const cb = this.page.locator(`input[type="checkbox"][value="${permissionValue}"]`).first();
    const count = await cb.count();
    if (!count) {
      throw new Error(`لم يتم العثور على صلاحية (${permissionValue}) في صفحة صلاحيات التقارير`);
    }

    await this.page.evaluate(
      ({ val, state }) => {
        const el = document.querySelector(`input[type="checkbox"][value="${val}"]`);
        if (!el) return;
        el.checked = state;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        if (window.jQuery) window.jQuery(el).prop("checked", state).trigger("change");
      },
      { val: permissionValue, state: enabled }
    );
    await this.page.waitForTimeout(250);

    const postPromise = this.page
      .waitForResponse((r) => r.url().includes("/permissions/reports") && r.request().method() === "POST", { timeout: 20000 })
      .catch(() => null);

    await this.saveBtn.click();
    await this.page.waitForTimeout(600);

    // في بعض الحسابات يظهر مودال التحقق بكلمة المرور بعد الضغط على auth-submit
    const pwdInput = this.page.locator('.modal.show input[name="password"], input[name="password"]:visible').first();
    if (await pwdInput.isVisible().catch(() => false)) {
      await pwdInput.fill(confirmPassword);
      const verifyBtn = this.page
        .locator('.modal.show button[type="submit"]:has-text("التحقق"), button[type="submit"]:has-text("التحقق")')
        .first();
      await verifyBtn.click();
    }

    await postPromise;
    await this.page.waitForLoadState("domcontentloaded", { timeout: 20000 }).catch(() => {});
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(1200);

    // إعادة التحقق بأمان حتى لو أعاد السيرفر توجيه الصفحة بعد الحفظ
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (!this.page.url().includes("/permissions/reports")) {
          await this.openReportPermissions();
        }
        return await this.getPermissionState(permissionValue);
      } catch {
        await this.page.waitForLoadState("domcontentloaded", { timeout: 10000 }).catch(() => {});
        await this.page.waitForTimeout(800);
      }
    }
    return this.getPermissionState(permissionValue);
  }

  async findUserEditUrl(username = AUTH_USERNAME) {
    await this.openUsers();
    const href = await this.page.evaluate((user) => {
      const rows = Array.from(document.querySelectorAll("table tbody tr"));
      const match = rows.find((tr) => tr.innerText.includes(user));
      if (!match) return null;
      const editLink = Array.from(match.querySelectorAll("a[href]")).find((a) =>
        /\/users\/\d+\/edit/.test(a.getAttribute("href") || "")
      );
      return editLink ? editLink.getAttribute("href") : null;
    }, username);
    if (!href) throw new Error(`لم يتم العثور على رابط تعديل المستخدم (${username})`);
    return href;
  }

  async setUserPermissions(permMap = {}, { username = AUTH_USERNAME, confirmPassword = AUTH_PASSWORD } = {}) {
    const editUrl = await this.findUserEditUrl(username);
    await this.goto(editUrl);
    await this.page.locator('input[type="checkbox"][name="permissions[]"]').first().waitFor({ state: "attached", timeout: 15000 });
    await this.page.waitForTimeout(300);

    const before = await this.page.evaluate((map) => {
      const states = {};
      for (const [val, enabled] of Object.entries(map)) {
        const cb = document.querySelector(`input[type="checkbox"][name="permissions[]"][value="${val}"]`);
        states[val] = cb ? { exists: true, prev: Boolean(cb.checked) } : { exists: false, prev: false };
        if (cb) {
          cb.checked = Boolean(enabled);
          cb.dispatchEvent(new Event("change", { bubbles: true }));
          if (window.jQuery) window.jQuery(cb).prop("checked", Boolean(enabled)).trigger("change");
        }
      }
      return states;
    }, permMap);

    const postPromise = this.page
      .waitForResponse((r) => /\/users\/\d+/.test(r.url()) && ["POST", "PUT", "PATCH"].includes(r.request().method()), { timeout: 20000 })
      .catch(() => null);

    await this.page.evaluate(() => {
      const btn =
        document.querySelector('button[type="submit"].auth-submit') ||
        document.querySelector('form[action*="/users/"] button[type="submit"]');
      if (btn) btn.click();
    });
    await this.page.waitForTimeout(800);

    const pwdInput = this.page.locator('.modal.show input[name="password"], #check-user-login-form input[name="password"]:visible').first();
    if (await pwdInput.isVisible().catch(() => false)) {
      await pwdInput.fill(confirmPassword);
      await this.page.evaluate(() => {
        const btn =
          document.querySelector('#check-user-login-form button[type="submit"]') ||
          document.querySelector('.modal.show button[type="submit"]');
        if (btn) btn.click();
      });
    }

    await postPromise;
    await this.page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await this.page.waitForTimeout(800);
    return before;
  }
}
