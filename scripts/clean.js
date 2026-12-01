import { readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Removes all screenshots (*.png in the project root) and clears the dashboard data (results.json).

const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const entries = await readdir(directory, { withFileTypes: true });
const screenshots = entries.filter((entry) => entry.isFile() && /\.png$/i.test(entry.name));
for (const file of screenshots) await unlink(path.join(directory, file.name));

await writeFile(path.join(directory, "results.json"), "[]\n", "utf8");
await unlink(path.join(directory, "test-results", ".auth-state.json")).catch(() => {});

console.log(`Deleted ${screenshots.length} screenshot(s) and cleared results.json`);
