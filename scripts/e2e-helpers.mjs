/** Shared plumbing for the browser tests: a throwaway server, phone-sized browser users, error capture. */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

export function harness(defaultPort) {
  const PORT = Number(process.env.PORT ?? defaultPort);
  const BASE = `http://localhost:${PORT}`;
  const SHOTS = process.env.SHOTS ?? "screenshots";
  const problems = [];
  let step = "start";
  // E2E_DEV=1 runs against `next dev`, where React also reports hydration and key mistakes.
  const dev = process.env.E2E_DEV === "1";

  const note = (text) => {
    step = text;
    console.log(`- ${text}`);
  };
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  // By default a screenshot restyles inputs to hide the cursor, which React reports as a hydration mismatch.
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true, caret: "initial" });
  const toast = (page, text) => page.getByRole("status").filter({ hasText: text }).first().waitFor();

  async function signup(page, name, login) {
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Phone number or email").fill(login);
    await page.getByLabel("Password").fill("secret123");
    await page.getByRole("button", { name: "Create account" }).click();
  }

  /** Buttons for destructive actions need a second tap. */
  async function confirm(scope, name) {
    await scope.getByRole("button", { name, exact: true }).first().click();
    await scope.getByRole("button", { name: /Tap again|\?$|Old code|count it|not cooking/ }).first().click();
  }

  async function run(flow) {
    const dataDir = mkdtempSync(path.join(tmpdir(), "messmate-e2e-"));
    mkdirSync(SHOTS, { recursive: true });
    const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", dev ? "dev" : "start", "-p", String(PORT)], {
      // E2E_DATABASE_URL (an empty, migrated Postgres) tests the production driver instead.
      env: {
        ...process.env,
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        POSTGRES_URL: "",
        CRON_SECRET: "",
        PGLITE_DIR: dataDir,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let serverLog = "";
    server.stdout.on("data", (d) => (serverLog += d));
    server.stderr.on("data", (d) => (serverLog += d));

    let browser;
    const person = async (name) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        timezoneId: "Asia/Dhaka",
        locale: "en-GB",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(dev ? 30_000 : 7_000);
      page.on("pageerror", (e) => problems.push(`${name} [${step}] page error: ${e.message}`));
      page.on("console", (m) => m.type() === "error" && problems.push(`${name} [${step}] console: ${m.text()}`));
      page.on("response", (r) => r.status() >= 500 && problems.push(`${name} [${step}] HTTP ${r.status()} ${r.url()}`));
      return page;
    };

    try {
      let up = false;
      for (let i = 0; i < 60 && !up; i++) {
        up = await fetch(BASE).then((r) => r.ok, () => false);
        if (!up) await new Promise((r) => setTimeout(r, 500));
      }
      assert(up, "Server did not start (did you run `npm run build`?)");
      // Opens the database first, so that creating it is not mistaken for a slow first screen.
      await fetch(`${BASE}/api/cron`, { signal: AbortSignal.timeout(60_000) });
      browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "msedge" });
      await flow(person);
      assert(problems.length === 0, `browser problems:\n${problems.join("\n")}`);
      console.log("\nAll browser checks passed.");
    } catch (error) {
      console.error(`\nFAILED during "${step}": ${error.message}`);
      if (problems.length) console.error(problems.join("\n"));
      console.error(serverLog.slice(-3000));
      for (const context of browser?.contexts() ?? []) {
        for (const page of context.pages()) await shot(page, `failure-${Date.now()}`).catch(() => {});
      }
      process.exitCode = 1;
    } finally {
      await browser?.close();
      if (server.exitCode === null) {
        const exited = new Promise((r) => server.once("exit", r));
        // `next dev` has child processes, which Windows leaves running unless the whole tree is stopped.
        if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
        else server.kill();
        await exited;
      }
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }

  return { BASE, note, assert, shot, toast, signup, confirm, run };
}
