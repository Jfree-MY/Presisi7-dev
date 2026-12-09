import { chromium } from "playwright-core";
import * as XLSX from "xlsx";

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
    await page.screenshot({ path: "p7-dashboard.png", fullPage: true });
  });

  await step("data master link navigates", async () => {
    await page.getByRole("link", { name: "Kelola data master" }).click();
    await page.waitForURL("**/data-master");
    await page.getByRole("heading", { name: "Struktur sekolah" }).waitFor();
  });

  await step("academic year dialog validates and closes", async () => {
    await page.getByRole("button", { name: "Tambah tahun ajaran" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.getByRole("button", { name: "Simpan tahun ajaran" }).click();
    await page.getByText("Minimal 4 karakter.").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  await step("student dialog validates and closes", async () => {
    await page.getByRole("button", { name: "Siswa", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error("Dialog or viewport size unavailable.");
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    if (Math.abs(centerX - viewport.width / 2) > 2 || Math.abs(centerY - viewport.height / 2) > 2) {
      throw new Error("Dialog is not centered in the viewport.");
    }
    await page.getByRole("button", { name: "Simpan siswa" }).click();
    await page.getByText("NIS wajib diisi.").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  await step("student search shows empty state", async () => {
    await page.fill("#student-search", "tidak-ada-siswa");
    await page.getByText("Tidak ada siswa yang cocok").waitFor({ timeout: 8_000 });
    await page.getByRole("button", { name: "Reset filter" }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: "p7-master-desktop.png", fullPage: true });
  });

  await step("mobile navigation opens and closes with Escape", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Buka menu navigasi" }).click();
    await page.waitForFunction(() =>
      document.querySelector("#primary-navigation")?.classList.contains("open"),
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(() =>
      !document.querySelector("#primary-navigation")?.classList.contains("open"),
    );
  });

  await page.waitForTimeout(350);
  await page.screenshot({ path: "p7-master-mobile.png", fullPage: true });

  await step("default schedule can be created and disabled", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("link", { name: "Jadwal" }).click();
    await page.getByRole("heading", { name: "Jadwal kehadiran" }).waitFor();
    const sunday = page.locator(".schedule-list li").filter({ hasText: "Minggu" });
    await sunday.getByRole("button", { name: "Atur" }).click();
    await page.getByRole("heading", { name: "Jadwal Minggu" }).waitFor();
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

  if (process.env.P7_E2E_MUTATIONS === "1") {
    await page.setViewportSize({ width: 1280, height: 900 });

    await step("custom holiday can be added and removed", async () => {
      await page.getByRole("link", { name: "Kalender" }).click();
      await page.getByRole("heading", { name: "Kalender sekolah" }).waitFor();
      await page.getByRole("button", { name: "Tambah libur" }).click();
      await page.fill("#holiday-start", "2026-12-25");
      await page.fill("#holiday-end", "2026-12-25");
      await page.fill("#holiday-description", "Uji libur custom");
      await page.getByRole("button", { name: "Simpan hari libur" }).click();
      await page.getByText("1 hari libur ditambahkan.").waitFor();
      const entry = page.locator(".calendar-list li").filter({ hasText: "Uji libur custom" });
      await entry.waitFor();
      await entry.getByRole("button", { name: /Hapus entri/ }).click();
      await page.locator('dialog[open] textarea[name="reason"]').fill("Uji hapus libur custom");
      await page.getByRole("button", { name: "Hapus entri", exact: true }).click();
      await page.getByText(/Entri .* dihapus\./).waitFor();
    });

    await step("weekend holidays can be generated and removed", async () => {
      await page.getByRole("button", { name: "Libur akhir pekan" }).click();
      await page.getByRole("button", { name: "Terapkan", exact: true }).click();
      await page.getByText(/\d+ hari libur akhir pekan ditambahkan\./).waitFor({ timeout: 20_000 });
      await page.getByRole("button", { name: "Libur akhir pekan" }).click();
      await page.getByRole("button", { name: "Hapus libur akhir pekan" }).click();
      await page.getByText(/\d+ libur akhir pekan dihapus\./).waitFor({ timeout: 20_000 });
    });

    await step("qr page loads", async () => {
      await page.getByRole("link", { name: "QR siswa" }).click();
      await page.getByRole("heading", { name: "Kartu QR" }).waitFor();
      await page.getByRole("heading", { name: "Status QR siswa" }).waitFor();
      await page.locator(".qr-list li").first().waitFor();
    });

    await step("device pairing lifecycle", async () => {
      await page.getByRole("link", { name: "Perangkat" }).click();
      await page.getByRole("heading", { name: "Perangkat scanner" }).waitFor();
      await page.getByRole("button", { name: "Buat kode pairing" }).click();
      await page.fill("#device-name", "Scanner Uji UI E2E");
      await page.fill("#device-location", "Gerbang Uji");
      await page.getByRole("button", { name: "Buat kode", exact: true }).click();
      const codeLocator = page.locator(".pairing-code");
      await codeLocator.waitFor();
      const pairingCode = (await codeLocator.innerText()).trim();
      await page.getByRole("button", { name: "Selesai" }).click();
      await page.fill("#pairing-code", pairingCode);
      await page.getByRole("button", { name: "Pasangkan browser" }).click();
      await page.getByText(/Browser ini terpasang sebagai Scanner Uji UI E2E\./).waitFor({ timeout: 20_000 });
      await page.locator(".device-list").getByText("Scanner Uji UI E2E", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Cabut perangkat Scanner Uji UI E2E" }).click();
      await page.locator('dialog[open] textarea[name="reason"]').fill("Uji cabut perangkat E2E");
      await page.getByRole("button", { name: "Cabut perangkat", exact: true }).click();
      await page.getByText("Perangkat Scanner Uji UI E2E dicabut.").waitFor();
    });

    await page.getByRole("link", { name: "Data master" }).click();
    await page.getByRole("heading", { name: "Struktur sekolah" }).waitFor();
    const waliName = "Wali Uji UI";
    const waliEmail = `wali.ui.${Date.now()}@presisi7.invalid`;

    await step("wali kelas account is created", async () => {
      await page.getByRole("button", { name: "Wali", exact: true }).click();
      await page.fill("#wali-name", waliName);
      await page.fill("#wali-email", waliEmail);
      await page.getByRole("button", { name: "Buat akun wali kelas" }).click();
      await page.getByRole("heading", { name: "Kredensial akun baru" }).waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Selesai" }).click();
      await page.locator(".wali-list").getByText(waliName, { exact: true }).waitFor();
    });

    const importedWaliName = "Wali Impor UI";
    const importedWaliEmail = `wali.import.${Date.now()}@presisi7.invalid`;

    await step("wali kelas is imported from xlsx", async () => {
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([
        ["full_name", "email"],
        [importedWaliName, importedWaliEmail],
      ]);
      XLSX.utils.book_append_sheet(workbook, sheet, "Wali Kelas");
      XLSX.writeFile(workbook, "p7-import-wali.xlsx");

      await page.getByRole("button", { name: "Impor .xlsx", exact: true }).click();
      await page.setInputFiles("#wali-file", "p7-import-wali.xlsx");
      await page.getByText("1 baris siap diimpor").waitFor();
      await page.getByRole("button", { name: "Impor 1 wali kelas" }).click();
      await page.getByRole("heading", { name: "Kredensial akun baru" }).waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Selesai" }).click();
      await page.locator(".wali-list").getByText(importedWaliName, { exact: true }).waitFor();
    });

    const hasActiveYear =
      (await page.getByText("TAHUN AJARAN AKTIF", { exact: true }).count()) > 0;

    if (!hasActiveYear) {
      await step("academic year is created and activated", async () => {
        await page.getByRole("button", { name: "Tambah tahun ajaran" }).first().click();
        await page.fill("#year-name", "2099/2100 Uji UI");
        await page.fill("#year-start", "2099-07-01");
        await page.fill("#year-end", "2100-06-30");
        await page.getByRole("button", { name: "Simpan tahun ajaran" }).click();
        await page.getByText("Tahun ajaran 2099/2100 Uji UI dibuat dan diaktifkan.").waitFor();
        await page.getByRole("heading", { name: "2099/2100 Uji UI" }).waitFor();
      });
    } else {
      steps.push("existing active academic year reused");
    }

    const activeYearName = (await page.locator(".year-card h2").innerText()).trim();

    await step("class is created with a homeroom teacher", async () => {
      await page.getByRole("button", { name: "Kelas", exact: true }).click();
      await page.fill("#class-name", "X Uji UI");
      await page.fill("#class-grade", "10");
      await page.selectOption("#class-homeroom", { label: waliName });
      await page.getByRole("button", { name: "Simpan kelas" }).click();
      await page.getByText(`Kelas X Uji UI ditambahkan ke ${activeYearName}.`).waitFor();
      await page.locator(".class-list").getByText("X Uji UI", { exact: true }).waitFor();
      await page.locator(".class-list").getByText(`Wali: ${waliName}`, { exact: true }).waitFor();
    });

    await step("students are imported from xlsx", async () => {
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([
        ["nis", "full_name", "nisn", "gender", "class_name"],
        ["SIS-001", "Siswa Impor Satu", "", "L", "X Uji UI"],
        ["SIS-002", "Siswa Impor Dua", "", "P", "X Uji UI"],
      ]);
      XLSX.utils.book_append_sheet(workbook, sheet, "Siswa");
      XLSX.writeFile(workbook, "p7-import-siswa.xlsx");

      await page.getByRole("button", { name: "Impor", exact: true }).click();
      await page.setInputFiles("#student-file", "p7-import-siswa.xlsx");
      await page.getByText("2 baris siap diimpor").waitFor();
      await page.getByRole("button", { name: "Impor 2 siswa" }).click();
      await page.getByText("2 siswa dibuat, 0 gagal").waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Tutup", exact: true }).click();
      await page.locator(".student-list").getByText("Siswa Impor Satu", { exact: true }).waitFor();
      await page.locator(".student-list").getByText("Siswa Impor Dua", { exact: true }).waitFor();
    });

    await step("student is edited", async () => {
      await page.getByRole("button", { name: "Edit siswa Siswa Impor Satu" }).click();
      await page.getByRole("heading", { name: "Edit siswa" }).waitFor();
      await page.fill("#student-name", "Siswa Impor Satu Edit");
      await page.getByRole("button", { name: "Simpan perubahan" }).click();
      await page.getByText("Data Siswa Impor Satu Edit (SIS-001) diperbarui.").waitFor();
      await page.locator(".student-list").getByText("Siswa Impor Satu Edit", { exact: true }).waitFor();
    });

    await step("students can be filtered by class and page size", async () => {
      await page.selectOption("#class-filter", { label: "X Uji UI" });
      await page.selectOption("#page-size", "50");
      await page.locator(".student-list").getByText("Siswa Impor Satu Edit", { exact: true }).waitFor();
      await page.getByText("Menampilkan 1-2 dari 2").waitFor();
    });

    await step("bulk delete removes selected students", async () => {
      await page.getByLabel("Pilih semua di halaman ini").check();
      await page.getByRole("button", { name: "Hapus terpilih" }).click();
      await page.locator('dialog[open] textarea[name="reason"]').fill("Uji hapus siswa massal lewat UI");
      await page.getByRole("button", { name: "Hapus siswa", exact: true }).click();
      await page.getByText("2 siswa dihapus.").waitFor();
    });

    await step("class is deleted", async () => {
      await page.getByRole("button", { name: "Hapus kelas X Uji UI" }).click();
      await page.locator('dialog[open] textarea[name="reason"]').fill("Uji hapus kelas lewat UI");
      await page.getByRole("button", { name: "Hapus kelas", exact: true }).click();
      await page.getByText("Kelas X Uji UI dihapus.").waitFor();
    });

    for (const name of [waliName, importedWaliName]) {
      await step(`wali kelas ${name} is removed`, async () => {
        await page.getByRole("button", { name: `Hapus wali kelas ${name}` }).click();
        await page.locator('dialog[open] textarea[name="reason"]').fill("Uji hapus wali kelas lewat UI");
        await page.getByRole("button", { name: "Hapus wali kelas", exact: true }).click();
        await page.getByText(new RegExp(`Wali kelas ${name} dihapus dari daftar aktif`)).waitFor();
      });
    }

    await page.screenshot({ path: "p7-master-success.png", fullPage: true });
  }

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


