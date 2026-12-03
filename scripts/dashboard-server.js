import http from "node:http";
import { readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { inferSuiteFromId } from "./open-dashboard.js";

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = Number(process.env.PORT || 4173);

async function clearDashboardData(suite) {
  const normalizedSuite = String(suite || "").trim().toLowerCase();
  const resultsPath = path.join(directory, "results.json");

  if (normalizedSuite && normalizedSuite !== "all") {
    let results = [];
    try {
      const parsed = JSON.parse((await readFile(resultsPath, "utf8")).replace(/^\uFEFF/, ""));
      if (Array.isArray(parsed)) results = parsed;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const remaining = results.filter(
      (item) => String(item.suite || inferSuiteFromId(item.id)).toLowerCase() !== normalizedSuite
    );
    await writeFile(resultsPath, JSON.stringify(remaining, null, 2) + "\n", "utf8");
    return { ok: true, suite: normalizedSuite, deletedScreenshots: 0 };
  }

  const entries = await readdir(directory, { withFileTypes: true });
  const screenshots = entries.filter((entry) => entry.isFile() && /\.png$/i.test(entry.name));
  for (const file of screenshots) {
    await unlink(path.join(directory, file.name)).catch(() => {});
  }
  await writeFile(resultsPath, "[]\n", "utf8");
  return { ok: true, suite: "all", deletedScreenshots: screenshots.length };
}

const server = http.createServer(async (request, response) => {
  try {
    const parsedUrl = new URL(request.url || "/", `http://${request.headers.host}`);
    const pathname = parsedUrl.pathname;

    if (request.method === "GET" && pathname === "/api/info") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true, projectDir: directory }));
      return;
    }

    if (request.method === "POST" && pathname === "/api/shutdown") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: true }));
      setTimeout(() => process.exit(0), 50);
      return;
    }

    if (request.method === "POST" && pathname === "/api/clear") {
      const suite = parsedUrl.searchParams.get("suite") || "all";
      const summary = await clearDashboardData(suite);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(summary));
      return;
    }

    let filePath;
    let contentType = "application/json; charset=utf-8";

    if (pathname === "/" || pathname === "/index.html") {
      filePath = path.join(directory, "dashboard", "index.html");
      contentType = "text/html; charset=utf-8";
    } else if (pathname === "/results.json") {
      filePath = path.join(directory, "results.json");
    } else if (/\.(png|jpe?g|webp)$/i.test(pathname)) {
      const safeName = path.basename(decodeURIComponent(pathname));
      filePath = path.join(directory, safeName);
      contentType = pathname.toLowerCase().endsWith(".png")
        ? "image/png"
        : pathname.toLowerCase().endsWith(".webp")
          ? "image/webp"
          : "image/jpeg";
    } else {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    const content = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });
    response.end(content);
  } catch (error) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end(error instanceof Error ? error.message : "Dashboard error");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Test dashboard running at http://127.0.0.1:${port}`);
});
