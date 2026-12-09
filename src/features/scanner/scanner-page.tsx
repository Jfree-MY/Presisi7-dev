import { newUuid } from "../../lib/uuid";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Html5Qrcode as Html5QrcodeInstance } from "html5-qrcode";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  LockKeyhole,
  ScanLine,
  Unplug,
  XCircle,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { EdgeFunctionError, invokeEdgeFunction } from "../../lib/functions";
import { unwrapRpc } from "../../lib/rpc";
import {
  clearStoredDevice,
  getStoredDevice,
  saveStoredDevice,
  type StoredDevice,
} from "../../lib/device";
import type { Database } from "../../lib/database.types";

type AppRole = Database["public"]["Enums"]["app_role"];

type ScanData = {
  attendance_id: string;
  student_name: string;
  nis: string;
  class_name: string | null;
  status: string;
  event_type: string;
  attendance_date: string;
  recorded_at: string;
  check_in_at: string | null;
  check_out_at: string | null;
  replayed: boolean;
};

type ScanResult =
  | { kind: "success"; data: ScanData }
  | { kind: "error"; code: string; message: string };

type HistoryItem = {
  id: string;
  name: string;
  detail: string;
  ok: boolean;
  time: string;
};

type PairResult = {
  device_id: string;
  device_name: string;
  device_secret: string;
};

const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

const statusLabels: Record<string, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  izin: "Izin",
  sakit: "Sakit",
  alpa: "Alpa",
  bolos: "Bolos",
};

const errorHints: Record<string, string> = {
  ERR_HOLIDAY: "Hari ini ditandai libur pada kalender sekolah.",
  OUTSIDE_CHECKIN_WINDOW: "Waktu scan masuk berada di luar jadwal kelas.",
  OUTSIDE_CHECKOUT_WINDOW: "Waktu scan pulang berada di luar jadwal kelas.",
  ALREADY_RECORDED: "Siswa sudah memiliki catatan kehadiran untuk hari ini.",
  CHECKIN_REQUIRED: "Belum ada check-in, jadi check-out tidak dapat dicatat.",
  ERR_UNAUTHORIZED_DEVICE: "Perangkat tidak dikenali. Pasangkan ulang perangkat ini.",
  INVALID_QR_TOKEN: "Token QR tidak valid atau bukan token Presisi7.",
  TOKEN_REVOKED: "Token QR sudah dicabut. Cetak ulang kartu siswa.",
  STUDENT_INACTIVE: "Siswa tidak aktif atau belum memiliki enrollment efektif.",
  CONFIG_ERROR: "Jadwal efektif untuk kelas ini belum diatur.",
  RATE_LIMITED: "Terlalu banyak percobaan scan. Tunggu sebentar.",
  UNAUTHENTICATED: "Sesi berakhir. Silakan login ulang.",
  FORBIDDEN: "Akun ini tidak berwenang melakukan scan.",
};

const timeFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function ScannerPage() {
  const [device, setDevice] = useState<StoredDevice | null>(() => getStoredDevice());
  const [pairCode, setPairCode] = useState("");
  const [mode, setMode] = useState("auto");
  const [manualToken, setManualToken] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const scannerRef = useRef<Html5QrcodeInstance | null>(null);
  const cameraActiveRef = useRef(false);
  const processingRef = useRef(false);
  const mountedRef = useRef(true);
  const scanHintTimerRef = useRef<number | null>(null);
  const processTokenRef = useRef<(token: string, source: "camera" | "manual") => void>(() => {});

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });

  const isAllowed =
    roleQuery.data === "admin" || roleQuery.data === "petugas_tu" || roleQuery.data === "petugas_piket";

  const pairMutation = useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await getSupabase().rpc("rpc_redeem_device_pairing", {
        p_pairing_code: code,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<PairResult>(data);
    },
    onSuccess: (data) => {
      const stored = { id: data.device_id, name: data.device_name, secret: data.device_secret };
      saveStoredDevice(stored);
      setDevice(stored);
      setPairCode("");
      setNotice(`Perangkat ${data.device_name} terpasang di browser ini.`);
      setCameraError(null);
    },
    onError: (error) => {
      setCameraError(error instanceof Error ? error.message : "Pairing perangkat gagal.");
    },
  });

  const stopCameraInstance = async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      await scanner.stop();
    } catch {
      // The scanner may already be stopped by the library.
    }
    try {
      scanner.clear();
    } catch {
      // Clearing an already removed element is harmless.
    }
  };

  const clearScanHintTimer = () => {
    if (scanHintTimerRef.current !== null) {
      window.clearTimeout(scanHintTimerRef.current);
      scanHintTimerRef.current = null;
    }
  };

  const startCamera = async () => {
    if (scannerRef.current || !device) return;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Kamera hanya dapat dipakai melalui HTTPS atau localhost. Jika aplikasi dibuka lewat alamat IP, gunakan token manual atau pasang HTTPS.",
      );
      return;
    }

    setCameraError(null);
    setScanHint(null);
    clearScanHintTimer();
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mountedRef.current) return;
      const cameras = await Html5Qrcode.getCameras();
      if (cameras.length === 0) {
        throw new Error("Tidak ada kamera yang terdeteksi.");
      }
      const preferredCamera =
        cameras.find((camera) => /back|rear|environment|belakang/i.test(camera.label)) ??
        cameras[cameras.length - 1] ??
        cameras[0];
      if (!preferredCamera) {
        throw new Error("Kamera tidak tersedia.");
      }

      const scanner = new Html5Qrcode("qr-reader", {
        verbose: false,
        useBarCodeDetectorIfSupported: true,
      });
      scannerRef.current = scanner;
      await scanner.start(
        preferredCamera.id,
        { fps: 10, qrbox: { width: 260, height: 260 }, aspectRatio: 1 },
        (decodedText) => {
          if (processingRef.current) return;
          clearScanHintTimer();
          setScanHint(null);
          void (async () => {
            await stopCameraInstance();
            processTokenRef.current(decodedText, "camera");
          })();
        },
        () => {
          // Per-frame decode misses are expected and need no UI feedback.
        },
      );
      if (!mountedRef.current) {
        await stopCameraInstance();
        return;
      }
      cameraActiveRef.current = true;
      setCameraActive(true);
      setScanHint("Kamera aktif. Arahkan kartu QR ke dalam bingkai sampai terdeteksi.");
      scanHintTimerRef.current = window.setTimeout(() => {
        if (cameraActiveRef.current && !processingRef.current) {
          setScanHint(
            "Belum ada QR terbaca. Dekatkan kartu, pastikan cahaya cukup, atau gunakan token manual di bawah.",
          );
        }
      }, 8_000);
    } catch (error) {
      scannerRef.current = null;
      cameraActiveRef.current = false;
      setCameraActive(false);
      setScanHint(null);
      setCameraError(
        error instanceof Error
          ? `Kamera gagal diaktifkan: ${error.message}`
          : `Kamera gagal diaktifkan: ${String(error)}. Periksa izin kamera browser.`,
      );
    }
  };

  const stopCamera = async () => {
    cameraActiveRef.current = false;
    setCameraActive(false);
    setScanHint(null);
    clearScanHintTimer();
    await stopCameraInstance();
  };

  const processToken = async (rawToken: string, source: "camera" | "manual") => {
    if (!device || processingRef.current) return;
    const token = rawToken.trim().toLowerCase();
    if (!TOKEN_PATTERN.test(token)) {
      setResult({
        kind: "error",
        code: "INVALID_QR_TOKEN",
        message: "Token QR harus berupa 64 karakter hex.",
      });
      return;
    }

    processingRef.current = true;
    setIsProcessing(true);

    try {
      const data = await invokeEdgeFunction<ScanData>("scan-qr", {
        raw_token: token,
        device_id: device.id,
        device_secret: device.secret,
        mode,
        idempotency_key: newUuid(),
      });

      if (!mountedRef.current) return;
      setResult({ kind: "success", data });
      setHistory((current) =>
        [
          {
            id: data.attendance_id,
            name: data.student_name,
            detail: `${statusLabels[data.status] ?? data.status} Â· ${data.event_type === "check_out" ? "Pulang" : "Masuk"}`,
            ok: true,
            time: timeFormatter.format(new Date(data.recorded_at)),
          },
          ...current,
        ].slice(0, 6),
      );
    } catch (error) {
      if (!mountedRef.current) return;
      const code = error instanceof EdgeFunctionError ? error.code : "NETWORK_ERROR";
      const message =
        error instanceof Error
          ? error.message
          : "Scan gagal diproses. Periksa koneksi lalu coba lagi.";
      setResult({ kind: "error", code, message });
      setHistory((current) =>
        [
          {
            id: newUuid(),
            name: errorHints[code] ?? "Scan gagal",
            detail: message,
            ok: false,
            time: timeFormatter.format(new Date()),
          },
          ...current,
        ].slice(0, 6),
      );
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
      if (source === "camera" && cameraActiveRef.current && mountedRef.current) {
        window.setTimeout(() => {
          if (cameraActiveRef.current && mountedRef.current) void startCamera();
        }, 1_300);
      }
    }
  };

  useEffect(() => {
    processTokenRef.current = (token, source) => {
      void processToken(token, source);
    };
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cameraActiveRef.current = false;
      if (scanHintTimerRef.current !== null) {
        window.clearTimeout(scanHintTimerRef.current);
        scanHintTimerRef.current = null;
      }
      void stopCameraInstance();
    };
    // The scanner must be torn down exactly once on unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (roleQuery.isLoading) {
    return (
      <section className="page-content scanner-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content scanner-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isAllowed) {
    return (
      <section className="page-content scanner-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">SCANNER</p>
            <h1>Scan kehadiran</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses scanner dibatasi</h2>
          <p className="muted">Scanner hanya untuk admin, TU, dan petugas piket.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-content scanner-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">SCANNER</p>
          <h1>Scan kehadiran</h1>
          <p className="muted">Pindai kartu QR siswa atau masukkan token secara manual.</p>
        </div>
        {device ? (
          <div className="panel-actions">
            <span className="environment-pill"><i aria-hidden="true" /> {device.name}</span>
            <button
              type="button"
              className="button-quiet button-compact"
              onClick={() => {
                void stopCamera();
                clearStoredDevice();
                setDevice(null);
                setResult(null);
                setNotice(null);
              }}
            >
              <Unplug size={14} aria-hidden="true" /> Lupakan perangkat
            </button>
          </div>
        ) : null}
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}

      {!device ? (
        <section className="panel" aria-labelledby="scanner-pair-title">
          <div className="panel-head">
            <div>
              <h2 id="scanner-pair-title">Pasangkan perangkat</h2>
              <p className="muted">Minta admin membuat kode pairing, lalu masukkan kode di bawah.</p>
            </div>
          </div>
          <form
            className="pair-browser-form"
            onSubmit={(event) => {
              event.preventDefault();
              setCameraError(null);
              pairMutation.mutate(pairCode.trim().toLowerCase());
            }}
          >
            <div className="form-field">
              <label className="field-label" htmlFor="scan-pair-code">Kode pairing</label>
              <input
                id="scan-pair-code"
                placeholder="16 karakter hex"
                value={pairCode}
                onChange={(event) => setPairCode(event.target.value)}
                maxLength={16}
                autoComplete="off"
              />
            </div>
            <button
              type="submit"
              className="button-primary"
              disabled={pairMutation.isPending || pairCode.trim().length !== 16}
            >
              {pairMutation.isPending ? "Memasangkan..." : "Pasangkan perangkat"}
            </button>
          </form>
          {cameraError ? <p className="alert-error" role="alert">{cameraError}</p> : null}
        </section>
      ) : (
        <div className="scanner-layout">
          <section className="panel scanner-camera-panel" aria-labelledby="scanner-camera-title">
            <div className="panel-head">
              <div>
                <h2 id="scanner-camera-title">Kamera scanner</h2>
                <p className="muted">Arahkan kamera ke QR pada kartu siswa.</p>
              </div>
              <div className="panel-actions">
                <select
                  aria-label="Mode scan"
                  value={mode}
                  onChange={(event) => setMode(event.target.value)}
                  disabled={cameraActive || isProcessing}
                >
                  <option value="auto">Otomatis</option>
                  <option value="check_in">Masuk</option>
                  <option value="check_out">Pulang</option>
                </select>
                <button
                  type="button"
                  className={cameraActive ? "button-quiet" : "button-outline"}
                  onClick={() => {
                    if (cameraActive) void stopCamera();
                    else void startCamera();
                  }}
                  disabled={isProcessing}
                >
                  {cameraActive ? <CameraOff size={15} aria-hidden="true" /> : <Camera size={15} aria-hidden="true" />}
                  {cameraActive ? "Hentikan" : "Aktifkan kamera"}
                </button>
              </div>
            </div>

            <div className="scanner-viewport">
              <div id="qr-reader" className="scanner-reader" />
              {!cameraActive ? (
                <div className="scanner-placeholder">
                  <ScanLine size={34} aria-hidden="true" />
                  <strong>Kamera belum aktif</strong>
                  <span>Tekan Aktifkan kamera untuk mulai memindai.</span>
                </div>
              ) : null}
              {isProcessing ? <div className="scanner-processing">Memproses token...</div> : null}
            </div>

            {scanHint ? <p className="scanner-hint" role="status">{scanHint}</p> : null}
            {cameraError ? <p className="alert-error" role="alert">{cameraError}</p> : null}

            <form
              className="manual-scan"
              onSubmit={(event) => {
                event.preventDefault();
                setManualError(null);
                if (!TOKEN_PATTERN.test(manualToken.trim())) {
                  setManualError("Token harus 64 karakter hex.");
                  return;
                }
                processTokenRef.current(manualToken, "manual");
                setManualToken("");
              }}
            >
              <div className="form-field">
                <label className="field-label" htmlFor="manual-token">Token manual</label>
                <div className="search-input">
                  <Keyboard size={16} aria-hidden="true" />
                  <input
                    id="manual-token"
                    placeholder="Tempel token 64 karakter"
                    value={manualToken}
                    onChange={(event) => setManualToken(event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                {manualError ? <span className="field-error">{manualError}</span> : null}
              </div>
              <button type="submit" className="button-primary" disabled={isProcessing}>
                Proses token
              </button>
            </form>
          </section>

          <section className="panel" aria-labelledby="scanner-result-title">
            <div className="panel-head">
              <div>
                <h2 id="scanner-result-title">Hasil scan</h2>
                <p className="muted">Umpan balik terakhir dari server.</p>
              </div>
            </div>

            <div className={`scan-feedback ${result?.kind === "success" ? "scan-success" : result?.kind === "error" ? "scan-failure" : "scan-idle"}`} aria-live="polite">
              {result?.kind === "success" ? (
                <>
                  <CheckCircle2 size={26} aria-hidden="true" />
                  <div>
                    <strong>{result.data.student_name}</strong>
                    <span>{result.data.class_name ?? "Tanpa kelas"} Â· NIS {result.data.nis}</span>
                    <span className="scan-status">{statusLabels[result.data.status] ?? result.data.status}</span>
                    <span>{result.data.event_type === "check_out" ? "Check-out" : "Check-in"} pukul {timeFormatter.format(new Date(result.data.recorded_at))} WIB</span>
                    {result.data.replayed ? <span>Permintaan yang sama, hasil sebelumnya.</span> : null}
                  </div>
                </>
              ) : result?.kind === "error" ? (
                <>
                  <XCircle size={26} aria-hidden="true" />
                  <div>
                    <strong>Scan ditolak</strong>
                    <span>{result.message}</span>
                    {errorHints[result.code] ? <span>{errorHints[result.code]}</span> : null}
                    <span className="field-hint">Kode: {result.code}</span>
                  </div>
                </>
              ) : (
                <>
                  <ScanLine size={26} aria-hidden="true" />
                  <div>
                    <strong>Siap memindai</strong>
                    <span>Hasil scan akan muncul di sini.</span>
                  </div>
                </>
              )}
            </div>

            <h3 className="scanner-history-title">Riwayat sesi ini</h3>
            {history.length === 0 ? (
              <p className="muted">Belum ada scan pada sesi ini.</p>
            ) : (
              <ul className="scan-history">
                {history.map((item) => (
                  <li key={item.id}>
                    <span className={item.ok ? "history-dot history-ok" : "history-dot history-fail"} aria-hidden="true" />
                    <div>
                      <strong>{item.name}</strong>
                      <span>{item.detail}</span>
                    </div>
                    <time>{item.time}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

