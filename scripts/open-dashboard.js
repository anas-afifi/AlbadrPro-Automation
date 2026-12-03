import { execFileSync, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Ensures THIS project's dashboard server is running on port 4173, then opens it in the default browser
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

export async function clearSuiteResults() {
  // مسح كل النتائج السابقة في results.json حتى تعرض اللوحة نتائج الاختبار الحالي فقط
  await writeFile(resultsPath, "[]\n", "utf8");
}

function getServerState() {
  return new Promise((resolve) => {
    const req = http.get(`${baseUrl}/api/info`, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        if (res.statusCode === 200) {
          try {
            const data = JSON.parse(body);
            const sameDir =
              data?.projectDir &&
              path.resolve(data.projectDir).toLowerCase() === path.resolve(directory).toLowerCase();
            resolve(sameDir ? "own" : "other");
            return;
          } catch {}
        }
        resolve("other");
      });
    });
    req.on("error", () => resolve("stopped"));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve("stopped");
    });
  });
}

function stopOtherDashboardServer() {
  return new Promise((resolve) => {
    const req = http.request(`${baseUrl}/api/shutdown`, { method: "POST" }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  }).then((stoppedGracefully) => {
    if (stoppedGracefully) return;
    if (process.platform === "win32") {
      try {
        execFileSync(
          "powershell",
          [
            "-NoProfile",
            "-Command",
            `Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter "ProcessId = $($_.OwningProcess)" -ErrorAction SilentlyContinue; if ($p -and $p.CommandLine -like '*dashboard-server.js*') { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }`
          ],
          { stdio: "ignore" }
        );
      } catch {}
    }
  });
}

export async function ensureAndOpenDashboard(options = {}) {
  const suite = typeof options === "string" ? options : options?.suite;
  const normalizedSuite = String(suite || "").trim().toLowerCase();
  const targetUrl =
    normalizedSuite && normalizedSuite !== "all"
      ? `${baseUrl}/?suite=${encodeURIComponent(normalizedSuite)}`
      : baseUrl;

  let state = await getServerState();
  if (state === "other") {
    await stopOtherDashboardServer();
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 200));
      state = await getServerState();
      if (state === "stopped") break;
    }
  }

  if (state !== "own") {
    const child = spawn(process.execPath, [serverScript], {
      cwd: directory,
      detached: true,
      stdio: "ignore"
    });
    child.unref();
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if ((await getServerState()) === "own") break;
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
