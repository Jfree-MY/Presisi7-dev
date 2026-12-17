import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  Check,
  Clock3,
  ImagePlus,
  LockKeyhole,
  Palette,
  PenLine,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import {
  LEVEL_LABELS,
  THEME_PRESETS,
  normalizeHex,
  readableOn,
  FALLBACK_BRANDING,
} from "../../lib/branding";
import { SchoolLogo } from "../../components/branding/school-logo";
import { useSchoolSettings, type SchoolSettings } from "./queries";

const SCHOOL_LEVELS = ["SD", "SMP", "SMA", "SMK", "MI", "MTS", "MA"];

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

const updatedFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

function fileExtension(file: File): string {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/webp") return "webp";
  return "png";
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as string | null;
    },
  });
  const isAdmin = roleQuery.data === "admin";
  const settingsQuery = useSchoolSettings(isAdmin);

  const [schoolName, setSchoolName] = useState("");
  const [schoolLevel, setSchoolLevel] = useState("SMA");
  const [schoolAddress, setSchoolAddress] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [themeColor, setThemeColor] = useState(FALLBACK_BRANDING.theme_color);
  const [cutoff, setCutoff] = useState("08:30");
  const [lateCutoff, setLateCutoff] = useState("09:00");
  const [formula, setFormula] = useState("hadir_plus_terlambat");
  const [requireCheckout, setRequireCheckout] = useState(true);
  const [allowStudentRequest, setAllowStudentRequest] = useState(true);
  const [reportPlace, setReportPlace] = useState("");
  const [tuName, setTuName] = useState("");
  const [tuNip, setTuNip] = useState("");
  const [affairsName, setAffairsName] = useState("");
  const [affairsNip, setAffairsNip] = useState("");
  const [principalName, setPrincipalName] = useState("");
  const [principalNip, setPrincipalNip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) return;
    const settings = settingsQuery.data;
    setSchoolName(settings.school_name);
    setSchoolLevel(settings.school_level);
    setSchoolAddress(settings.school_address ?? "");
    setLogoUrl(settings.logo_url);
    setThemeColor(normalizeHex(settings.theme_color) ?? FALLBACK_BRANDING.theme_color);
    setCutoff(settings.default_alpa_cutoff_time.slice(0, 5));
    setLateCutoff(settings.late_arrival_request_cutoff.slice(0, 5));
    setFormula(settings.attendance_formula);
    setRequireCheckout(settings.require_checkout_scan);
    setAllowStudentRequest(settings.allow_student_leave_request);
    setReportPlace(settings.report_place ?? "");
    setTuName(settings.tu_officer_name ?? "");
    setTuNip(settings.tu_officer_nip ?? "");
    setAffairsName(settings.student_affairs_name ?? "");
    setAffairsNip(settings.student_affairs_nip ?? "");
    setPrincipalName(settings.principal_name ?? "");
    setPrincipalNip(settings.principal_nip ?? "");
  }, [settingsQuery.data]);

  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null);
      return;
    }
    const objectUrl = URL.createObjectURL(logoFile);
    setLogoPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [logoFile]);

  const effectiveTheme = normalizeHex(themeColor) ?? FALLBACK_BRANDING.theme_color;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const normalizedTheme = normalizeHex(themeColor);
      if (!normalizedTheme) throw new Error("Warna tema harus berupa kode hex, misalnya #0F766E.");

      let nextLogoUrl = logoUrl;

      if (logoFile) {
        const path = `logos/${newUuid()}.${fileExtension(logoFile)}`;
        const { error: uploadError } = await getSupabase()
          .storage.from("school-assets")
          .upload(path, logoFile, {
            cacheControl: "31536000",
            contentType: logoFile.type,
            upsert: false,
          });
        if (uploadError) {
          throw new Error("Logo gagal diunggah. Periksa koneksi lalu coba lagi.");
        }
        nextLogoUrl = getSupabase().storage.from("school-assets").getPublicUrl(path).data.publicUrl;
      }

      const { data, error: rpcError } = await getSupabase().rpc("rpc_save_school_settings", {
        p_school_name: schoolName.trim(),
        p_school_level: schoolLevel,
        p_school_address: schoolAddress.trim(),
        p_logo_url: nextLogoUrl ?? "",
        p_theme_color: normalizedTheme,
        p_default_alpa_cutoff_time: cutoff,
        p_require_checkout_scan: requireCheckout,
        p_allow_student_leave_request: allowStudentRequest,
        p_attendance_formula: formula,
        p_late_arrival_request_cutoff: lateCutoff,
        p_report_place: reportPlace.trim(),
        p_tu_officer_name: tuName.trim(),
        p_tu_officer_nip: tuNip.trim(),
        p_student_affairs_name: affairsName.trim(),
        p_student_affairs_nip: affairsNip.trim(),
        p_principal_name: principalName.trim(),
        p_principal_nip: principalNip.trim(),
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;
      return unwrapRpc<SchoolSettings>(data);
    },
    onSuccess: async (result) => {
      setError(null);
      setNotice(`Pengaturan sekolah disimpan. Kebijakan aktif versi ${result.policy_version}.`);
      setLogoFile(null);
      setLogoUrl(result.logo_url ?? null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["school-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["school-settings-formula"] }),
        queryClient.invalidateQueries({ queryKey: ["school-branding"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trend"] }),
      ]);
    },
    onError: (saveError) => {
      setNotice(null);
      setError(saveError instanceof Error ? saveError.message : "Pengaturan gagal disimpan.");
    },
  });

  const handleLogoSelect = (file: File | null) => {
    setLogoError(null);
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      setLogoError("Pilih berkas PNG, JPG, atau WebP.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError("Ukuran logo maksimal 5 MB.");
      return;
    }
    setLogoFile(file);
  };

  const handleRemoveLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    setLogoUrl(null);
    setLogoError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (schoolName.trim().length < 2 || schoolName.trim().length > 120) {
      setError("Nama sekolah harus 2-120 karakter.");
      return;
    }
    if (schoolAddress.trim().length > 240) {
      setError("Alamat sekolah maksimal 240 karakter.");
      return;
    }
    if (!normalizeHex(themeColor)) {
      setError("Warna tema harus berupa kode hex, misalnya #0F766E.");
      return;
    }
    if (!cutoff) {
      setError("Jam cutoff alpa wajib diisi.");
      return;
    }
    if (!lateCutoff) {
      setError("Batas pengajuan datang terlambat wajib diisi.");
      return;
    }
    const signatureChecks: Array<[string, string, number]> = [
      ["Tempat penerbitan laporan", reportPlace, 120],
      ["Nama Staf TU/Petugas Kesiswaan", tuName, 120],
      ["NIP Staf TU/Petugas Kesiswaan", tuNip, 40],
      ["Nama Wakil Kepala Bidang Kesiswaan", affairsName, 120],
      ["NIP Wakil Kepala Bidang Kesiswaan", affairsNip, 40],
      ["Nama Kepala Sekolah", principalName, 120],
      ["NIP Kepala Sekolah", principalNip, 40],
    ];
    for (const [label, value, max] of signatureChecks) {
      if (value.trim().length > max) {
        setError(`${label} maksimal ${max} karakter.`);
        return;
      }
    }
    saveMutation.mutate();
  };

  if (roleQuery.isLoading) {
    return (
      <section className="page-content settings-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses pengaturan...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content settings-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses pengaturan gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="page-content settings-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Pengaturan</p>
            <h1>Pengaturan sekolah</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Halaman ini hanya untuk Admin</h2>
          <p className="muted">
            Pengaturan sekolah memengaruhi dashboard, laporan, portal siswa, dan job alpa. Hubungi Admin sekolah
            bila ada perubahan yang diperlukan.
          </p>
        </div>
      </section>
    );
  }

  if (settingsQuery.isLoading) {
    return (
      <section className="page-content settings-page" aria-busy="true">
        <div className="loading-block">Memuat pengaturan sekolah...</div>
      </section>
    );
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <section className="page-content settings-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Pengaturan gagal dimuat</h1>
            <p>Baris pengaturan sekolah belum tersedia atau tidak dapat dibaca.</p>
            <button type="button" className="button-quiet" onClick={() => void settingsQuery.refetch()}>
              Coba lagi
            </button>
          </div>
        </div>
      </section>
    );
  }

  const settings = settingsQuery.data;
  const previewBranding = {
    school_name: schoolName.trim() || FALLBACK_BRANDING.school_name,
    logo_url: logoPreview ?? logoUrl,
  };

  return (
    <section className="page-content settings-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Pengaturan</p>
          <h1>Identitas dan kebijakan sekolah</h1>
          <p className="muted">
            Identitas sekolah tampil di halaman login dan dashboard. Warna tema dipakai sebagai aksen tombol,
            menu aktif, dan elemen fokus di seluruh aplikasi.
          </p>
        </div>
      </header>

      {notice ? (
        <p className="alert-success" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {notice}
        </p>
      ) : null}
      {error ? <p className="alert-error" role="alert">{error}</p> : null}

      <form className="settings-form" onSubmit={handleSubmit}>
        <section className="panel" aria-labelledby="settings-identity-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-identity-title">
                <Building2 size={17} aria-hidden="true" /> Identitas sekolah
              </h2>
              <p className="muted">Nama, jenjang, alamat, dan logo dipakai pada halaman login serta dashboard.</p>
            </div>
          </div>

          <div className="branding-logo-field">
            <div className="branding-logo-preview">
              <SchoolLogo branding={previewBranding} size="lg" />
            </div>
            <div className="branding-logo-copy">
              <span className="field-label">Logo sekolah</span>
              <p className="field-hint">
                Tampil di halaman login dan dashboard. Gunakan PNG, JPG, atau WebP maksimal 5 MB dengan latar
                transparan atau putih.
              </p>
              <div className="branding-logo-actions">
                <label className="button-outline" htmlFor="settings-logo">
                  <ImagePlus size={16} aria-hidden="true" />
                  {logoPreview || logoUrl ? "Ganti logo" : "Pilih logo"}
                </label>
                <input
                  id="settings-logo"
                  className="file-input-native"
                  type="file"
                  accept={LOGO_TYPES.join(",")}
                  onChange={(event) => handleLogoSelect(event.target.files?.[0] ?? null)}
                  disabled={saveMutation.isPending}
                />
                {logoPreview || logoUrl ? (
                  <button
                    type="button"
                    className="button-quiet"
                    onClick={handleRemoveLogo}
                    disabled={saveMutation.isPending}
                  >
                    <Trash2 size={15} aria-hidden="true" /> Hapus
                  </button>
                ) : null}
              </div>
              {logoError ? <p className="field-error" role="alert">{logoError}</p> : null}
              {logoFile ? <p className="field-hint">Logo baru disimpan saat pengaturan disimpan.</p> : null}
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-school-name">Nama sekolah</label>
              <input
                id="settings-school-name"
                value={schoolName}
                onChange={(event) => setSchoolName(event.target.value)}
                maxLength={120}
                disabled={saveMutation.isPending}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="settings-school-level">Jenjang</label>
              <select
                id="settings-school-level"
                value={schoolLevel}
                onChange={(event) => setSchoolLevel(event.target.value)}
                disabled={saveMutation.isPending}
              >
                {SCHOOL_LEVELS.map((level) => (
                  <option key={level} value={level}>{LEVEL_LABELS[level] ?? level}</option>
                ))}
              </select>
            </div>
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-school-address">Alamat sekolah</label>
              <textarea
                id="settings-school-address"
                value={schoolAddress}
                onChange={(event) => setSchoolAddress(event.target.value)}
                maxLength={240}
                rows={2}
                placeholder="Jalan, nomor, kelurahan, kecamatan, kabupaten/kota"
                disabled={saveMutation.isPending}
              />
              <span className="field-hint">{schoolAddress.trim().length}/240 karakter. Boleh dikosongkan.</span>
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="settings-theme-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-theme-title">
                <Palette size={17} aria-hidden="true" /> Warna tema
              </h2>
              <p className="muted">
                Warna dipakai untuk tombol utama, menu aktif, dan penanda fokus. Teks di atas warna dipilih
                otomatis agar tetap terbaca.
              </p>
            </div>
          </div>

          <fieldset className="theme-fieldset">
            <legend className="field-label">Pilihan warna</legend>
            <div className="theme-swatches">
              {THEME_PRESETS.map((preset) => {
                const selected = effectiveTheme === preset.value;
                return (
                  <label
                    key={preset.value}
                    className={selected ? "theme-swatch-option selected" : "theme-swatch-option"}
                  >
                    <input
                      className="file-input-native"
                      type="radio"
                      name="theme-color"
                      value={preset.value}
                      checked={selected}
                      onChange={() => setThemeColor(preset.value)}
                      disabled={saveMutation.isPending}
                    />
                    <span
                      className="theme-swatch"
                      style={{ background: preset.value }}
                      aria-hidden="true"
                    >
                      {selected ? <Check size={15} /> : null}
                    </span>
                    <span>{preset.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="theme-custom">
              <input
                type="color"
                id="settings-theme-color"
                value={effectiveTheme}
                onChange={(event) => setThemeColor(event.target.value.toUpperCase())}
                disabled={saveMutation.isPending}
                aria-label="Pilih warna tema khusus"
              />
              <div className="form-field">
                <label className="field-label" htmlFor="settings-theme-hex">Kode warna</label>
                <input
                  id="settings-theme-hex"
                  value={themeColor}
                  onChange={(event) => setThemeColor(event.target.value)}
                  onBlur={() => setThemeColor((current) => normalizeHex(current) ?? current)}
                  maxLength={7}
                  spellCheck={false}
                  disabled={saveMutation.isPending}
                  aria-invalid={!normalizeHex(themeColor)}
                />
                {!normalizeHex(themeColor) ? (
                  <span className="field-error">Gunakan format #RRGGBB.</span>
                ) : null}
              </div>
            </div>
            <div
              className="theme-preview"
              style={{
                background: effectiveTheme,
                color: readableOn(effectiveTheme),
              }}
            >
              <strong>{previewBranding.school_name}</strong>
              <span>Pratinjau warna tema di tombol dan menu</span>
              <span className="theme-preview-button" style={{ color: effectiveTheme, background: readableOn(effectiveTheme) }}>
                Tombol utama
              </span>
            </div>
          </fieldset>
        </section>

        <section className="panel" aria-labelledby="settings-attendance-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-attendance-title">
                <Clock3 size={17} aria-hidden="true" /> Kebijakan kehadiran
              </h2>
              <p className="muted">Nilai ini dipakai scanner, laporan, portal siswa, dan perhitungan alpa.</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-formula">Formula tingkat kehadiran</label>
              <select
                id="settings-formula"
                value={formula}
                onChange={(event) => setFormula(event.target.value)}
                disabled={saveMutation.isPending}
              >
                <option value="hadir_plus_terlambat">Hadir + terlambat dihitung hadir</option>
                <option value="hadir_only">Hanya hadir yang dihitung hadir</option>
              </select>
              <span className="field-hint">
                Formula menentukan persentase kehadiran di dashboard, laporan, dan portal siswa.
              </span>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-cutoff">Cutoff alpa cadangan</label>
              <input
                id="settings-cutoff"
                type="time"
                value={cutoff}
                onChange={(event) => setCutoff(event.target.value)}
                disabled={saveMutation.isPending}
              />
              <span className="field-hint">
                Dipakai hanya jika scan pulang tidak diwajibkan atau jadwal tidak punya jam pulang.
                Jika scan pulang aktif, job alpa mengikuti batas pulang jadwal.
              </span>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-late-cutoff">Batas pengajuan datang terlambat</label>
              <input
                id="settings-late-cutoff"
                type="time"
                value={lateCutoff}
                onChange={(event) => setLateCutoff(event.target.value)}
                disabled={saveMutation.isPending}
              />
              <span className="field-hint">
                Siswa hanya dapat mengajukan datang terlambat sampai jam ini pada tanggal yang
                diajukan. Setelah lewat, tombol pengajuan ditutup.
              </span>
            </div>

            <div className="form-field form-field-full settings-checks">
              <label className="form-check" htmlFor="settings-require-checkout">
                <input
                  id="settings-require-checkout"
                  type="checkbox"
                  checked={requireCheckout}
                  onChange={(event) => setRequireCheckout(event.target.checked)}
                  disabled={saveMutation.isPending}
                />
                Wajib scan pulang
              </label>
              <label className="form-check" htmlFor="settings-student-request">
                <input
                  id="settings-student-request"
                  type="checkbox"
                  checked={allowStudentRequest}
                  onChange={(event) => setAllowStudentRequest(event.target.checked)}
                  disabled={saveMutation.isPending}
                />
                Izinkan siswa mengajukan izin/sakit mandiri
              </label>
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="settings-signature-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-signature-title">
                <PenLine size={17} aria-hidden="true" /> Tanda tangan laporan
              </h2>
              <p className="muted">
                Nama dan NIP tampil pada blok tanda tangan di bagian bawah unduhan Excel dan PDF
                laporan: Wakil Kepala Bidang Kesiswaan di kiri atas, tempat/tanggal dan Staf
                TU/Petugas Kesiswaan di kanan atas, serta Mengetahui Kepala Sekolah di tengah bawah.
                Kolom boleh dikosongkan bila belum ditetapkan.
              </p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-report-place">
                Tempat penerbitan laporan
              </label>
              <input
                id="settings-report-place"
                value={reportPlace}
                onChange={(event) => setReportPlace(event.target.value)}
                maxLength={120}
                placeholder="Contoh: Pandeglang"
                disabled={saveMutation.isPending}
              />
              <span className="field-hint">
                Digabung dengan tanggal unduhan, misalnya "Pandeglang, 16 Desember 2026".
              </span>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-tu-name">
                Nama Staf TU/Petugas Kesiswaan
              </label>
              <input
                id="settings-tu-name"
                value={tuName}
                onChange={(event) => setTuName(event.target.value)}
                maxLength={120}
                placeholder="Nama lengkap dan gelar"
                disabled={saveMutation.isPending}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="settings-tu-nip">
                NIP Staf TU/Petugas Kesiswaan
              </label>
              <input
                id="settings-tu-nip"
                value={tuNip}
                onChange={(event) => setTuNip(event.target.value)}
                maxLength={40}
                placeholder="NIP atau NIPPPK"
                disabled={saveMutation.isPending}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-affairs-name">
                Nama Wakil Kepala Bidang Kesiswaan
              </label>
              <input
                id="settings-affairs-name"
                value={affairsName}
                onChange={(event) => setAffairsName(event.target.value)}
                maxLength={120}
                placeholder="Nama lengkap dan gelar"
                disabled={saveMutation.isPending}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="settings-affairs-nip">
                NIP Wakil Kepala Bidang Kesiswaan
              </label>
              <input
                id="settings-affairs-nip"
                value={affairsNip}
                onChange={(event) => setAffairsNip(event.target.value)}
                maxLength={40}
                placeholder="NIP atau NIPPPK"
                disabled={saveMutation.isPending}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-principal-name">Nama Kepala Sekolah</label>
              <input
                id="settings-principal-name"
                value={principalName}
                onChange={(event) => setPrincipalName(event.target.value)}
                maxLength={120}
                placeholder="Nama lengkap dan gelar"
                disabled={saveMutation.isPending}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="settings-principal-nip">NIP Kepala Sekolah</label>
              <input
                id="settings-principal-nip"
                value={principalNip}
                onChange={(event) => setPrincipalNip(event.target.value)}
                maxLength={40}
                placeholder="NIP atau NIPPPK"
                disabled={saveMutation.isPending}
              />
            </div>
          </div>
        </section>

        <div className="panel settings-actions">
          <div>
            <strong>Kebijakan versi {settings.policy_version}</strong>
            <span className="muted">
              Terakhir diperbarui {updatedFormatter.format(new Date(settings.updated_at))} WIB
            </span>
          </div>
          <button type="submit" className="button-primary" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Menyimpan..." : "Simpan pengaturan"}
          </button>
        </div>
      </form>
    </section>
  );
}
