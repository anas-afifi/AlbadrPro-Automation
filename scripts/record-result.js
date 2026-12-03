import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureAndOpenDashboard, inferSuiteFromId } from "./open-dashboard.js";
import { ENV_NAME } from "../config/environments.js";

// Usage:
//   node scripts/record-result.js --id <id> --title <title> --status passed|failed
//        [--type testcase|e2e] [--steps "step1|step2"] [--message "..."] [--duration <ms>] [--started <ISO date>]
// Adds a result to results.json, or replaces the existing one with the same id,
// so the dashboard shows the latest outcome after every test run.

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const resultsPath = path.join(directory, "results.json");

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i];
  if (!key?.startsWith("--")) {
    console.error(`Unexpected argument: ${key}`);
    process.exit(1);
  }
  args[key.slice(2)] = process.argv[i + 1];
}

if (!args.id || !args.title || !["passed", "failed"].includes(args.status)) {
  console.error("Required: --id <id> --title <title> --status passed|failed [--type testcase|e2e]");
  process.exit(1);
}

function resolveType(rawType, id) {
  const normalized = String(rawType || "").trim().toLowerCase();
  if (normalized === "e2e" || normalized === "scenario" || normalized === "e2e-scenario") {
    return "e2e";
  }
  if (normalized === "testcase" || normalized === "tc" || normalized === "test-case") {
    return "testcase";
  }
  return /^e2e[-_:\s]/i.test(String(id || "")) ? "e2e" : "testcase";
}

let results = [];
try {
  const parsed = JSON.parse((await readFile(resultsPath, "utf8")).replace(/^\uFEFF/, ""));
  if (Array.isArray(parsed)) results = parsed;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const rawScreenshots = args.screenshots || args.screenshot || "";
const screenshots = rawScreenshots
  ? rawScreenshots
      .split("|")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const sepIndex = item.indexOf("::");
        if (sepIndex > 0) {
          return {
            label: item.slice(0, sepIndex).trim(),
            path: item.slice(sepIndex + 2).trim()
          };
        }
        return { label: "", path: item };
      })
  : [];

let assertions = [];
if (args.assertions) {
  try {
    const parsedAssertions = JSON.parse(args.assertions);
    if (Array.isArray(parsedAssertions)) assertions = parsedAssertions;
  } catch {}
}

const entry = {
  id: args.id,
  title: args.title,
  suite: String(args.suite || inferSuiteFromId(args.id)).trim().toLowerCase(),
  env: String(args.env || ENV_NAME || "test").trim().toLowerCase(),
  type: resolveType(args.type, args.id),
  status: args.status,
  startedAt: args.started || new Date().toISOString(),
  duration: Number(args.duration || 0),
  steps: args.steps ? args.steps.split("|").map((step) => step.trim()).filter(Boolean) : [],
  assertions,
  screenshots,
  message: args.message || ""
};

const index = results.findIndex(
  (result) =>
    result.id === entry.id &&
    String(result.env || "test").toLowerCase() === entry.env &&
    String(result.suite || inferSuiteFromId(result.id)).toLowerCase() === entry.suite
);
if (index >= 0) results[index] = entry;
else results.push(entry);

await writeFile(resultsPath, JSON.stringify(results, null, 2) + "\n", "utf8");
console.log(`${index >= 0 ? "Updated" : "Added"} "${entry.id}" [${entry.suite}/${entry.env}] (${entry.status}) in results.json`);

if (args["no-open"] !== "true") {
  await ensureAndOpenDashboard({ suite: entry.suite });
}
