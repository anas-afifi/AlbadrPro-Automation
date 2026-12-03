import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export const ENVIRONMENTS = {
  test: {
    name: "test",
    label: "Test",
    baseUrl: "https://albadr2024.albadrsales.com/test/erp/public/",
    username: "anas111",
    password: "1234"
  },
  staging: {
    name: "staging",
    label: "Staging",
    baseUrl: "https://albadr2024.albadrsales.com/staging/erp/public/",
    username: "anas111",
    password: "1234"
  }
};

function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  const result = {};
  const content = readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function readEnvFromArgv(argv = process.argv) {
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--env" && argv[i + 1]) {
      return argv[i + 1];
    }
    if (arg.startsWith("--env=")) {
      return arg.slice("--env=".length);
    }
  }
  return null;
}

function normalizeBaseUrl(url) {
  const trimmed = String(url || "").trim();
  if (!trimmed) return "";
  return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
}

export function getEnvironmentConfig(requestedEnv) {
  const rawName = requestedEnv || readEnvFromArgv() || process.env.TEST_ENV || process.env.APP_ENV || "test";
  const envName = String(rawName).trim().toLowerCase();

  if (!ENVIRONMENTS[envName]) {
    const valid = Object.keys(ENVIRONMENTS).join(", ");
    throw new Error(`بيئة غير معروفة: "${rawName}". البيئات المدعومة هي: ${valid}`);
  }

  // Ensure child processes (such as record-result.js) inherit the resolved environment
  if (!process.env.TEST_ENV) {
    process.env.TEST_ENV = envName;
  }

  const defaults = ENVIRONMENTS[envName];
  const fileVars = parseEnvFile(path.join(rootDir, `.env.${envName}`));

  const baseUrl = normalizeBaseUrl(process.env.BASE_URL || fileVars.BASE_URL || defaults.baseUrl);
  const username = process.env.AUTH_USERNAME || fileVars.AUTH_USERNAME || defaults.username;
  const password = process.env.AUTH_PASSWORD || fileVars.AUTH_PASSWORD || defaults.password;
  const authStateFile = path.join(rootDir, "test-results", `.auth-state-${envName}.json`);

  return {
    name: envName,
    label: defaults.label,
    baseUrl,
    username,
    password,
    authStateFile
  };
}

export const envConfig = getEnvironmentConfig();
export const ENV_NAME = envConfig.name;
export const ENV_LABEL = envConfig.label;
export const BASE_URL = envConfig.baseUrl;
export const AUTH_USERNAME = envConfig.username;
export const AUTH_PASSWORD = envConfig.password;
export const AUTH_STATE_FILE = envConfig.authStateFile;
