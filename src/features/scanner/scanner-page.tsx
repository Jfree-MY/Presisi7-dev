import { newUuid } from "../../lib/uuid";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Html5Qrcode as Html5QrcodeInstance } from "html5-qrcode";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Focus,
  Keyboard,
  LockKeyhole,
  Maximize2,
  Minimize2,
  ScanLine,
  SwitchCamera,
  Unplug,
  XCircle,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { EdgeFunctionError } from "../../lib/functions";
import { unwrapRpc } from "../../lib/rpc";
import {
  clearStoredDevice,
  getStoredDevice,
  saveStoredDevice,
  type StoredDevice,
} from "../../lib/device";
import type { Database } from "../../lib/database.types";
import { pickNextCamera, selectPreferredCamera, type CameraOption } from "./camera";
import { playScanFeedback, unlockScanAudio } from "./beep";
import { submitScan, type ScanData } from "./scan";
import { normalizeScannedToken } from "./token";
import { releaseScreenWakeLock, requestScreenWakeLock } from "./wake-lock";

type AppRole = Database["public"]["Enums"]["app_role"];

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

const CAMERA_STORAGE_KEY = "presisi7:scanner-camera";
const COMPAT_STORAGE_KEY = "presisi7:scanner-compat";
const SOUND_STORAGE_KEY = "presisi7:scanner-sound";
const MODE_STORAGE_KEY = "presisi7:scanner-mode";

function readStoredCameraId(): string {
  try {
    return window.localStorage.getItem(CAMERA_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function readStoredCompatMode(): boolean {
  try {
    return window.localStorage.getItem(COMPAT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readStoredSoundMode(): boolean {
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

function readStoredMode(): string {
  try {
    const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
    return stored === "check_in" || stored === "check_out" || stored === "auto"
      ? stored
      : "auto";
  } catch {
    return "auto";
  }
}

function describeCameraError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError":
        return "Izin kamera ditolak. Klik ikon kamera di address bar, izinkan akses, lalu coba lagi.";
      case "NotFoundError":
        return "Tidak ada kamera yang terdeteksi di perangkat ini.";
      case "NotReadableError":
        return "Kamera sedang dipakai aplikasi lain (Zoom, Teams, OBS, dan sejenisnya). Tutup aplikasi tersebut lalu coba lagi.";
      case "OverconstrainedError":
        return "Kamera tidak mendukung resolusi yang diminta. Coba pilih kamera lain.";
      default:
        return `Kamera gagal diaktifkan: ${error.message}`;
    }
  }
  return error instanceof Error
    ? `Kamera gagal diaktifkan: ${error.message}`
    : "Kamera gagal diaktifkan. Periksa izin kamera browser.";
}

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
  CHECKIN_REQUIRED: "Belum ada catatan masuk, jadi pulang tidak dapat dicatat.",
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
  const [mode, setMode] = useState(() => readStoredMode());
  const [manualToken, setManualToken] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(() => readStoredCameraId());
  const [compatMode, setCompatMode] = useState<boolean>(() => readStoredCompatMode());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => readStoredSoundMode());
  const [cameraInfo, setCameraInfo] = useState<string | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);

  const scannerRef = useRef<Html5QrcodeInstance | null>(null);
  const cameraActiveRef = useRef(false);
  const processingRef = useRef(false);
  const mountedRef = useRef(true);
  const scanHintTimerRef = useRef<number | null>(null);
  const processTokenRef = useRef<(token: string, source: "camera" | "manual") => void>(() => {});
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const scannerBufferRef = useRef("");
  const scannerBufferTimerRef = useRef<number | null>(null);
  const compatModeRef = useRef(compatMode);
  const soundEnabledRef = useRef(soundEnabled);
  const facingModeRef = useRef<"user" | "environment" | null>(null);
  const pageRef = useRef<HTMLElement | null>(null);
  const [isFullscreenCss, setIsFullscreenCss] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const isFullscreen = isFullscreenCss || isNativeFullscreen;
  const isMobileDevice =
    typeof navigator !== "undefined" &&
    (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1);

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

  const startCamera = async (
    cameraOverride?: CameraOption | null,
    facingModeOverride?: "user" | "environment",
  ) => {
    if (scannerRef.current || !device) return;
    unlockScanAudio();

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Kamera hanya dapat dipakai melalui HTTPS atau localhost. Jika aplikasi dibuka lewat alamat IP, gunakan token manual atau pasang HTTPS.",
      );
      return;
    }

    const requestedFacing =
      facingModeOverride ?? (cameraOverride ? null : facingModeRef.current);
    if (facingModeOverride) facingModeRef.current = facingModeOverride;
    if (cameraOverride) facingModeRef.current = null;

    setCameraError(null);
    setScanHint(null);
    setCameraInfo(null);
    clearScanHintTimer();
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mountedRef.current) return;
      let available = await Html5Qrcode.getCameras();
      if (available.length === 0 && !requestedFacing) {
        throw new Error("Tidak ada kamera yang terdeteksi.");
      }
      // Labels are often empty until camera permission has been granted.
      if (
        available.length > 0 &&
        (available.length <= 1 || available.every((camera) => !camera.label))
      ) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((track) => track.stop());
        available = await Html5Qrcode.getCameras();
      }
      if (!mountedRef.current) return;
      if (available.length > 0) setCameras(available);

      const preferredCamera = requestedFacing
        ? null
        : cameraOverride ??
          selectPreferredCamera(available, selectedCameraId || readStoredCameraId());
      if (!requestedFacing && !preferredCamera) {
        throw new Error("Kamera tidak tersedia.");
      }
      if (preferredCamera && preferredCamera.id !== selectedCameraId) {
        setSelectedCameraId(preferredCamera.id);
        try {
          window.localStorage.setItem(CAMERA_STORAGE_KEY, preferredCamera.id);
        } catch {
          // Storage can be unavailable in private mode.
        }
      }

      const scanner = new Html5Qrcode("qr-reader", {
        verbose: false,
        useBarCodeDetectorIfSupported: !compatModeRef.current,
      });
      scannerRef.current = scanner;
      const cameraInput = requestedFacing
        ? { facingMode: { ideal: requestedFacing } }
        : preferredCamera!.id;
      const videoConstraints: MediaTrackConstraints = requestedFacing
        ? {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
        : {
            deviceId: { exact: preferredCamera!.id },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          };
      await scanner.start(
        cameraInput,
        {
          fps: 12,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const min = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(180, Math.round(min * 0.7));
            return { width: size, height: size };
          },
          videoConstraints,
        },
        (decodedText) => {
          if (processingRef.current) return;
          const token = normalizeScannedToken(decodedText);
          if (!token) {
            setResult({
              kind: "error",
              code: "INVALID_QR_TOKEN",
              message: "Kode QR bukan kartu Presisi7 yang dikenali.",
            });
            return;
          }
          clearScanHintTimer();
          setScanHint(null);
          try {
            scanner.pause(true);
          } catch {
            // Pause is best-effort; the scanner keeps running if unsupported.
          }
          processTokenRef.current(token, "camera");
        },
        () => {
          // Per-frame decode misses are expected and need no UI feedback.
        },
      );
      if (!mountedRef.current) {
        await stopCameraInstance();
        return;
      }

      try {
        const capabilities = scanner.getRunningTrackCapabilities() as MediaTrackCapabilities & {
          focusMode?: string[];
        };
        if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes("continuous")) {
          await scanner.applyVideoConstraints({
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          });
        }
      } catch {
        // Focus control is optional and not supported by every webcam.
      }

      const settings = scanner.getRunningTrackSettings();
      const resolution =
        settings.width && settings.height
          ? `${settings.width}×${settings.height}`
          : "resolusi tidak diketahui";
      const settingsWithFacing = settings as MediaTrackSettings & {
        facingMode?: string;
      };
      if (
        !requestedFacing &&
        (settingsWithFacing.facingMode === "environment" ||
          settingsWithFacing.facingMode === "user")
      ) {
        facingModeRef.current = settingsWithFacing.facingMode;
      }
      const cameraLabel = requestedFacing
        ? requestedFacing === "environment"
          ? "Kamera belakang"
          : "Kamera depan"
        : preferredCamera?.label || "Kamera";
      setCameraInfo(`${cameraLabel} · ${resolution}`);

      // Some mobile browsers only reveal all cameras after the first stream.
      try {
        const refreshed = await Html5Qrcode.getCameras();
        if (refreshed.length > available.length) setCameras(refreshed);
      } catch {
        // Camera enumeration can fail while a stream is active; keep the list.
      }

      cameraActiveRef.current = true;
      setCameraActive(true);
      void requestScreenWakeLock();
      setScanHint("Kamera aktif. Arahkan kartu QR ke dalam bingkai sampai terdeteksi.");
      scanHintTimerRef.current = window.setTimeout(() => {
        if (cameraActiveRef.current && !processingRef.current) {
          setScanHint(
            "Belum ada QR terbaca. Pilih kamera lain, dekatkan kartu, atau aktifkan mode kompatibilitas.",
          );
        }
      }, 8_000);
    } catch (error) {
      scannerRef.current = null;
      cameraActiveRef.current = false;
      setCameraActive(false);
      releaseScreenWakeLock();
      setScanHint(null);
      setCameraInfo(null);
      setCameraError(describeCameraError(error));
    }
  };

  const stopCamera = async () => {
    cameraActiveRef.current = false;
    setCameraActive(false);
    setScanHint(null);
    setCameraInfo(null);
    releaseScreenWakeLock();
    clearScanHintTimer();
    await stopCameraInstance();
  };

  const switchCamera = async () => {
    if (isProcessing) return;

    // Some mobile browsers report only one camera. Fall back to facingMode.
    if (cameras.length < 2) {
      if (!isMobileDevice) return;
      const nextFacing = facingModeRef.current === "environment" ? "user" : "environment";
      facingModeRef.current = nextFacing;
      if (cameraActive) {
        await stopCamera();
        await startCamera(null, nextFacing);
      }
      return;
    }

    const next = pickNextCamera(cameras, selectedCameraId);
    if (!next) return;

    setSelectedCameraId(next.id);
    try {
      window.localStorage.setItem(CAMERA_STORAGE_KEY, next.id);
    } catch {
      // Storage can be unavailable in private mode.
    }

    if (cameraActive) {
      await stopCamera();
      await startCamera(next);
    }
  };

  const toggleFullscreen = async () => {
    if (isNativeFullscreen) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (isFullscreenCss) {
      setIsFullscreenCss(false);
      return;
    }
    const element = pageRef.current;
    if (!element) return;
    if (typeof element.requestFullscreen === "function") {
      try {
        await element.requestFullscreen();
        return;
      } catch {
        // Fall back to CSS fullscreen when the Fullscreen API is blocked.
      }
    }
    setIsFullscreenCss(true);
  };

  const processToken = async (rawToken: string, source: "camera" | "manual") => {
    if (!device || processingRef.current) return;
    unlockScanAudio();
    const startedAt = performance.now();
    const token = normalizeScannedToken(rawToken);
    if (!token) {
      setResult({
        kind: "error",
        code: "INVALID_QR_TOKEN",
        message: "Kode QR bukan kartu Presisi7 yang dikenali.",
      });
      return;
    }

    processingRef.current = true;
    setIsProcessing(true);

    try {
      const data = await submitScan({
        rawToken: token,
        deviceId: device.id,
        deviceSecret: device.secret,
        mode,
        idempotencyKey: newUuid(),
      });

      if (!mountedRef.current) return;
      const durationMs = Math.round(performance.now() - startedAt);
      setLastDurationMs(durationMs);
      setResult({ kind: "success", data });
      setHistory((current) =>
        [
          {
            id: data.attendance_id,
            name: data.student_name,
            detail: `${statusLabels[data.status] ?? data.status} · ${data.event_type === "check_out" ? "Pulang" : "Masuk"} · ${durationMs} ms`,
            ok: true,
            time: timeFormatter.format(new Date(data.recorded_at)),
          },
          ...current,
        ].slice(0, 6),
      );
      if (soundEnabledRef.current) playScanFeedback(true);
    } catch (error) {
      if (!mountedRef.current) return;
      const durationMs = Math.round(performance.now() - startedAt);
      const code = error instanceof EdgeFunctionError ? error.code : "NETWORK_ERROR";
      const message =
        error instanceof Error
          ? error.message
          : "Scan gagal diproses. Periksa koneksi lalu coba lagi.";
      setLastDurationMs(null);
      setResult({ kind: "error", code, message });
      setHistory((current) =>
        [
          {
            id: newUuid(),
            name: errorHints[code] ?? "Scan gagal",
            detail: `${message} · ${durationMs} ms`,
            ok: false,
            time: timeFormatter.format(new Date()),
          },
          ...current,
        ].slice(0, 6),
      );
      if (soundEnabledRef.current) playScanFeedback(false);
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
      if (source === "manual") {
        window.setTimeout(() => {
          if (mountedRef.current) manualInputRef.current?.focus();
        }, 50);
      }
      if (source === "camera" && cameraActiveRef.current && mountedRef.current) {
        window.setTimeout(() => {
          if (!cameraActiveRef.current || !mountedRef.current) return;
          const scanner = scannerRef.current;
          if (!scanner) return;
          try {
            scanner.resume();
          } catch {
            // If pause failed, the scanner is already running.
          }
        }, 1_200);
      }
    }
  };

  useEffect(() => {
    processTokenRef.current = (token, source) => {
      void processToken(token, source);
    };
  });

  useEffect(() => {
    compatModeRef.current = compatMode;
  }, [compatMode]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const onChange = () => setIsNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!isFullscreenCss) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFullscreenCss(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreenCss]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && cameraActiveRef.current) {
        void requestScreenWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (!device || !isAllowed) return;
    const focusInput = () => {
      if (document.activeElement === document.body) {
        manualInputRef.current?.focus();
      }
    };
    const timer = window.setTimeout(() => manualInputRef.current?.focus(), 150);
    window.addEventListener("focus", focusInput);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", focusInput);
    };
  }, [device, isAllowed]);

  useEffect(() => {
    if (!device) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        const token = normalizeScannedToken(scannerBufferRef.current);
        scannerBufferRef.current = "";
        if (token) {
          event.preventDefault();
          processTokenRef.current(token, "manual");
        }
        return;
      }

      if (event.key.length === 1 && event.key.trim().length > 0) {
        scannerBufferRef.current += event.key;
        if (scannerBufferRef.current.length > 128) scannerBufferRef.current = "";
        if (scannerBufferTimerRef.current !== null) {
          window.clearTimeout(scannerBufferTimerRef.current);
        }
        scannerBufferTimerRef.current = window.setTimeout(() => {
          scannerBufferRef.current = "";
        }, 1_000);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [device]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cameraActiveRef.current = false;
      if (scanHintTimerRef.current !== null) {
        window.clearTimeout(scanHintTimerRef.current);
        scanHintTimerRef.current = null;
      }
      if (scannerBufferTimerRef.current !== null) {
        window.clearTimeout(scannerBufferTimerRef.current);
        scannerBufferTimerRef.current = null;
      }
      scannerBufferRef.current = "";
      releaseScreenWakeLock();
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
          <p className="muted">Scanner hanya untuk Admin dan Staff TU.</p>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={pageRef}
      className={`page-content scanner-page${isFullscreen ? " is-fullscreen" : ""}`}
    >
      <header className="page-heading">
        <div>
          <p className="eyebrow">SCANNER</p>
          <h1>Scan kehadiran</h1>
          <p className="muted">Pindai kartu QR siswa atau masukkan token secara manual.</p>
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className="button-quiet button-compact"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "Keluar dari layar penuh" : "Tampilkan layar penuh"}
          >
            {isFullscreen ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
            {isFullscreen ? "Keluar" : "Layar penuh"}
          </button>
          {device ? (
            <>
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
            </>
          ) : null}
        </div>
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
                  onChange={(event) => {
                    const next = event.target.value;
                    setMode(next);
                    try {
                      window.localStorage.setItem(MODE_STORAGE_KEY, next);
                    } catch {
                      // Storage can be unavailable in private mode.
                    }
                  }}
                  disabled={isProcessing}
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

            <div className="scanner-settings">
              <div className="scanner-setting">
                <label className="field-label" htmlFor="scanner-camera">Kamera</label>
                <select
                  id="scanner-camera"
                  value={selectedCameraId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    const next = cameras.find((camera) => camera.id === nextId) ?? null;
                    setSelectedCameraId(nextId);
                    try {
                      if (nextId) window.localStorage.setItem(CAMERA_STORAGE_KEY, nextId);
                      else window.localStorage.removeItem(CAMERA_STORAGE_KEY);
                    } catch {
                      // Storage can be unavailable in private mode.
                    }
                    if (cameraActive) {
                      void (async () => {
                        await stopCamera();
                        await startCamera(next);
                      })();
                    }
                  }}
                  disabled={isProcessing}
                >
                  <option value="">Otomatis</option>
                  {cameras.map((camera) => (
                    <option key={camera.id} value={camera.id}>
                      {camera.label || "Kamera tanpa nama"}
                    </option>
                  ))}
                </select>
              </div>

              <label className="checkbox-label scanner-compat">
                <input
                  type="checkbox"
                  checked={compatMode}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setCompatMode(next);
                    try {
                      window.localStorage.setItem(COMPAT_STORAGE_KEY, next ? "1" : "0");
                    } catch {
                      // Storage can be unavailable in private mode.
                    }
                  }}
                  disabled={cameraActive || isProcessing}
                />
                Mode kompatibilitas (nonaktifkan deteksi native)
              </label>

              <label className="checkbox-label scanner-compat">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setSoundEnabled(next);
                    soundEnabledRef.current = next;
                    try {
                      window.localStorage.setItem(SOUND_STORAGE_KEY, next ? "1" : "0");
                    } catch {
                      // Storage can be unavailable in private mode.
                    }
                  }}
                />
                Bunyi
              </label>

              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => void switchCamera()}
                disabled={isProcessing || (!isMobileDevice && cameras.length < 2)}
              >
                <SwitchCamera size={14} aria-hidden="true" /> Ganti kamera
              </button>

              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => manualInputRef.current?.focus()}
              >
                <Focus size={14} aria-hidden="true" /> Fokuskan scanner
              </button>
            </div>

            {cameraInfo ? <p className="field-hint">Kamera aktif: {cameraInfo}</p> : null}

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
                const token = normalizeScannedToken(manualToken);
                if (!token) {
                  setManualError("Masukkan kode QR kartu siswa atau token 64 karakter.");
                  return;
                }
                processTokenRef.current(token, "manual");
                setManualToken("");
              }}
            >
              <div className="form-field">
                <label className="field-label" htmlFor="manual-token">Token / scanner perangkat</label>
                <div className="search-input">
                  <Keyboard size={16} aria-hidden="true" />
                  <input
                    id="manual-token"
                    ref={manualInputRef}
                    placeholder="Scan kartu QR atau tempel token"
                    value={manualToken}
                    onChange={(event) => setManualToken(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Tab" && manualToken.trim()) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                {manualError ? <span className="field-error">{manualError}</span> : null}
                <span className="field-hint">
                  Scanner USB HID mengirim token lalu Enter/Tab. Input ini otomatis fokus setelah scan.
                </span>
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
                    <span>{result.data.class_name ?? "Tanpa kelas"} · NIS {result.data.nis}</span>
                    <span className="scan-status">{statusLabels[result.data.status] ?? result.data.status}</span>
                    <span>{result.data.event_type === "check_out" ? "Pulang" : "Masuk"} pukul {timeFormatter.format(new Date(result.data.recorded_at))} WIB</span>
                    {result.data.replayed ? <span>Permintaan yang sama, hasil sebelumnya.</span> : null}
                    {lastDurationMs !== null ? (
                      <span className="field-hint">Diproses dalam {lastDurationMs} ms</span>
                    ) : null}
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

