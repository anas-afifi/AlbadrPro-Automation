import { spawn } from "node:child_process";
import { ENVIRONMENTS, getEnvironmentConfig } from "../config/environments.js";

const [, , rawEnv, targetScript, ...extraArgs] = process.argv;

if (!rawEnv || !ENVIRONMENTS[String(rawEnv).trim().toLowerCase()]) {
  console.error(
    `الاستخدام: node scripts/run-env.js <${Object.keys(ENVIRONMENTS).join("|")}> [npm-script] [args...]`
  );
  process.exit(1);
}

const config = getEnvironmentConfig(rawEnv);
console.log(`🌐 البيئة النشطة: [${config.name}] -> ${config.baseUrl} (user: ${config.username})`);

if (!targetScript) {
  process.exit(0);
}

const isWin = process.platform === "win32";
const isPlaywright = targetScript === "playwright";
const command = isPlaywright ? (isWin ? "npx.cmd" : "npx") : isWin ? "npm.cmd" : "npm";
const args = isPlaywright
  ? ["playwright", ...extraArgs]
  : ["run", targetScript, ...(extraArgs.length ? ["--", ...extraArgs] : [])];

const child = spawn(command, args, {
  stdio: "inherit",
  shell: isWin,
  env: {
    ...process.env,
    TEST_ENV: config.name
  }
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
