import { chromium } from "playwright-core";

const baseUrl = process.env.P7_BASE_URL ?? "http://127.0.0.1:5173";
const email = process.env.P7_TEST_EMAIL ?? "jefri@presisi7.com";
const password = process.env.P7_TEST_PASSWORD;

if (!password) {
  throw new Error("P7_TEST_PASSWORD is required.");
}

const chromePath =
  process.env.P7_CHROME_PATH ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
const failedResponses = [];
const steps = [];

page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("response", (response) => {
  if (response.status() >= 400) {
    failedResponses.push({ status: response.status(), url: response.url() });
  }
});
page.on("pageerror", (error) => consoleErrors.push(error.message));

async function step(name, action) {
  await action();
  steps.push(name);
}

try {
  await step("login page loads", async () => {
    await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Masuk ke akun Anda" }).waitFor();
  });

  await step("admin signs in", async () => {
    await page.fill("#identity", email);
    await page.fill("#password", password);
    await page.getByRole("button", { name: "Masuk" }).click();
    await page.waitForURL("**/dashboard", { timeout: 20_000 });
    await page.getByRole("heading", { name: "Kehadiran hari ini" }).waitFor();
  });

  await step("dashboard shows readiness", async () => {
    await page.getByRole("heading", { name: "Kesiapan data" }).waitFor();
    await page.getByRole("heading", { name: "Scheduler otomatis" }).waitFor();
    await page.getByText("Alpa harian", { exact: true }).waitFor();
    await page.getByText("Pembersihan mingguan", { exact: true }).waitFor();
    await page.locator(".scheduler-badge").nth(1).waitFor();
  });

  await step("classes page opens from dashboard", async () => {
    await page.getByRole("link", { name: "Kelola kelas dan siswa" }).click();
    await page.waitForURL("**/kelas");
    await page.getByRole("heading", { name: "Kelas dan siswa" }).waitFor();
  });

  await step("class dialog validates and closes", async () => {
    await page.getByRole("button", { name: /^(Kelas|Tambah kelas)$/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.getByRole("button", { name: "Simpan kelas" }).click();
    await page.getByText("Nama kelas wajib diisi.").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  await step("student accounts search shows empty state", async () => {
    await page.getByRole("link", { name: "Akun", exact: true }).click();
    await page.waitForURL("**/akun");
    await page.getByRole("heading", { name: "Akun master dan akun siswa" }).waitFor();
    await page.getByRole("tab", { name: "Akun siswa" }).click();
    await page.fill("#account-search", "tidak-ada-siswa");
    await page.getByText("Tidak ada siswa yang cocok").waitFor({ timeout: 8_000 });
    await page.fill("#account-search", "");
  });

  await step("schedule dialog opens and closes", async () => {
    await page.getByRole("link", { name: "Jadwal" }).click();
    await page.getByRole("heading", { name: "Jadwal kehadiran" }).waitFor();
    const sunday = page.locator(".schedule-list li").filter({ hasText: "Minggu" });
    await sunday.getByRole("button", { name: /^(Atur|Ubah)$/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.locator("#check-in-start").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  await step("daily report opens manual attendance dialog", async () => {
    await page.getByRole("link", { name: "Laporan" }).click();
    await page.getByRole("heading", { name: "Rekap kehadiran" }).waitFor();
    const firstRow = page.locator(".daily-table tbody tr").first();
    await firstRow.waitFor({ timeout: 15_000 });
    await firstRow.getByRole("button").click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.fill("#manual-reason", "abc");
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await page.getByText("Alasan minimal 5 karakter.").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  await step("settings page loads for admin", async () => {
    await page.getByRole("link", { name: "Pengaturan" }).click();
    await page.waitForURL("**/pengaturan");
    await page.getByRole("heading", { name: "Pengaturan sekolah" }).waitFor();
    await page.getByText(/Kebijakan versi \d+/).waitFor();
  });

  await step("audit page loads", async () => {
    await page.getByRole("link", { name: "Audit" }).click();
    await page.waitForURL("**/audit");
    await page.getByRole("heading", { name: "Riwayat aktivitas" }).waitFor();
  });

  await step("notification panel opens and closes", async () => {
    await page.getByRole("button", { name: /^Notifikasi/ }).click();
    const panel = page.getByRole("dialog", { name: "Daftar notifikasi" });
    await panel.waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
  });

  await step("scanner page and fullscreen toggle", async () => {
    await page.getByRole("link", { name: "Scanner" }).click();
    await page.waitForURL("**/scan");
    await page.getByRole("heading", { name: "Scan kehadiran" }).waitFor();
    await page.getByRole("heading", { name: "Pasangkan perangkat" }).waitFor();

    await page.getByRole("button", { name: "Tampilkan layar penuh" }).click();
    await page.waitForFunction(
      () =>
        Boolean(document.fullscreenElement) ||
        document.querySelector(".scanner-page")?.classList.contains("is-fullscreen"),
    );
    await page.getByRole("button", { name: "Keluar dari layar penuh" }).click();
    await page.waitForFunction(
      () =>
        !document.fullscreenElement &&
        !document.querySelector(".scanner-page")?.classList.contains("is-fullscreen"),
    );
  });

  if (process.env.P7_E2E_MUTATIONS === "1") {
    await step("default Sunday schedule can be set and disabled", async () => {
      await page.getByRole("link", { name: "Jadwal" }).click();
      await page.getByRole("heading", { name: "Jadwal kehadiran" }).waitFor();
      const sunday = page.locator(".schedule-list li").filter({ hasText: "Minggu" });
      await sunday.getByRole("button", { name: /^(Atur|Ubah)$/ }).click();
      await page.fill("#check-in-start", "07:00");
      await page.fill("#on-time-until", "07:15");
      await page.fill("#late-grace", "10");
      await page.fill("#check-in-end", "08:00");
      await page.fill("#check-out-start", "13:00");
      await page.fill("#check-out-end", "16:00");
      await page.getByRole("button", { name: "Simpan jadwal" }).click();
      await page.getByText("Jadwal Default sekolah hari Minggu disimpan.").waitFor();
      await sunday.getByText("Masuk 07:00-08:00").waitFor();
      await sunday.getByText("Pulang 13:00-16:00").waitFor();
      await sunday.getByRole("button", { name: "Ubah" }).click();
      await page.getByRole("button", { name: "Nonaktifkan jadwal" }).click();
      await page.getByText("Jadwal Default sekolah hari Minggu dinonaktifkan.").waitFor();
      await sunday.getByText("Belum diatur.").waitFor();
    });
  }

  await step("skip link focuses main content", async () => {
    await page.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle" });
    await page.keyboard.press("Tab");
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === "Lewati ke konten utama",
    );
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.location.hash === "#main-content");
    await page.evaluate(() => history.replaceState(null, "", "/dashboard"));
  });

  await step("mobile navigation opens and closes with Escape", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    await page.waitForFunction(() =>
      document.querySelector("#primary-navigation")?.classList.contains("open"),
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(() =>
      !document.querySelector("#primary-navigation")?.classList.contains("open"),
    );
    await page.screenshot({ path: "p7-dashboard-mobile.png", fullPage: true });
  });

  const result = {
    steps,
    consoleErrors,
    failedResponses,
    finalUrl: page.url(),
  };
  console.log(JSON.stringify(result, null, 2));
  if (consoleErrors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
