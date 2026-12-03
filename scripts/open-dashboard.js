import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Ensures the dashboard server is running on port 4173, then opens it in the default browser
// scoped to the specific test suite (?suite=<name>) when provided.

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const serverScript = path.join(directory, "scripts", "dashboard-server.js");
const resultsPath = path.join(directory, "results.json");
const port = Number(process.env.PORT || 4173);
const baseUrl = `http://127.0.0.1:${port}`;

export function inferSuiteFromId(id) {
  const s = String(id || "").toLowerCase();
  if (s === "e2e-00-account-setup" || s.includes("maintenance")) return "maintenance";
  if (s.includes("coupon-return") || s.includes("coupons-returns")) return "coupons-returns";
  if (s.includes("coupon")) return "coupons";
  if (s.includes("items-profit")) return "items-profit";
  return "general";
}

export async function clearSuiteResults(suite) {
  const normalized = String(suite || "").trim().toLowerCase();
  if (!normalized || normalized === "all") {
    await writeFile(resultsPath, "[]\n", "utf8");
    return;
  }
  let results = [];
  try {
    const parsed = JSON.parse((await readFile(resultsPath, "utf8")).replace(/^\uFEFF/, ""));
    if (Array.isArray(parsed)) results = parsed;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const remaining = results.filter(
    (item) => String(item.suite || inferSuiteFromId(item.id)).toLowerCase() !== normalized
  );
  await writeFile(resultsPath, JSON.stringify(remaining, null, 2) + "\n", "utf8");
}

function isServerRunning() {
  return new Promise((resolve) => {
    const req = http.get(baseUrl, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

export async function ensureAndOpenDashboard(options = {}) {
  const suite = typeof options === "string" ? options : options?.suite;
  const normalizedSuite = String(suite || "").trim().toLowerCase();
  const targetUrl =
    normalizedSuite && normalizedSuite !== "all"
      ? `${baseUrl}/?suite=${encodeURIComponent(normalizedSuite)}`
      : baseUrl;

  const running = await isServerRunning();
  if (!running) {
    const child = spawn(process.execPath, [serverScript], {
      cwd: directory,
      detached: true,
      stdio: "ignore"
    });
    child.unref();
    // Wait briefly for server to listen
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (await isServerRunning()) break;
    }
  }

  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", targetUrl], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [targetUrl], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [targetUrl], { detached: true, stdio: "ignore" }).unref();
  }
  console.log(`📊 Dashboard opened at ${targetUrl}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const suiteIndex = process.argv.indexOf("--suite");
  const suite = suiteIndex >= 0 ? process.argv[suiteIndex + 1] : undefined;
  await ensureAndOpenDashboard({ suite });
}
