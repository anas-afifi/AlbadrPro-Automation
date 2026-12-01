import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Ensures the dashboard server is running on port 4173, then opens it in the default browser.

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const serverScript = path.join(directory, "scripts", "dashboard-server.js");
const port = Number(process.env.PORT || 4173);
const url = `http://127.0.0.1:${port}`;

function isServerRunning() {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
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

export async function ensureAndOpenDashboard() {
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
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
  console.log(`📊 Dashboard opened at ${url}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await ensureAndOpenDashboard();
}
