import { chromium } from "playwright-core";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core/axe.min.js");

const baseUrl = process.env.P7_BASE_URL ?? "https://presisi7-ejq.pages.dev";
const email = process.env.P7_TEST_EMAIL ?? "";
const password = process.env.P7_TEST_PASSWORD ?? "";

if (!email || !password) {
  console.error("Set P7_TEST_EMAIL dan P7_TEST_PASSWORD.");
  process.exit(2);
}

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

async function audit(label) {
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async () => {
    const response = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
    });
    return response.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")),
    }));
  });
  return { label, url: page.url(), violations: result };
}

const reports = [];
try {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  reports.push(await audit("login"));

  await page.fill("#identity", email);
  await page.fill("#password", password);
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.waitForURL("**/dashboard", { timeout: 20000 });

  for (const [label, path] of [
    ["dashboard", "/dashboard"],
    ["laporan", "/laporan"],
    ["pengaturan", "/pengaturan"],
    ["audit", "/audit"],
    ["akun", "/akun"],
    ["akun-saya", "/akun-saya"],
  ]) {
    await page.goto(`${baseUrl}${path}`, { waitUntil: "networkidle" });
    reports.push(await audit(label));
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify(reports, null, 2));
const counts = {};
for (const report of reports) {
  for (const violation of report.violations) {
    counts[violation.impact ?? "unknown"] =
      (counts[violation.impact ?? "unknown"] ?? 0) + 1;
  }
}
console.error("impact counts:", JSON.stringify(counts));
