import { newUuid } from "../../lib/uuid";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Copy,
  KeyRound,
  LockKeyhole,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { Database } from "../../lib/database.types";
import { clearStoredDevice, getStoredDevice, saveStoredDevice, type StoredDevice } from "../../lib/device";
import { PairingDialog } from "./pairing-dialog";
import { DeleteDialog } from "../master-data/delete-dialog";
import { Modal } from "../../components/ui/modal";

type AppRole = Database["public"]["Enums"]["app_role"];

type DeviceRow = {
  id: string;
  name: string;
  location: string | null;
  is_active: boolean;
  paired_at: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
};

type DevicePayload = {
  success: boolean;
  message: string;
  data: { devices: DeviceRow[]; total: number };
};

type PairResult = {
  device_id: string;
  device_name: string;
  device_secret: string;
  paired_at: string;
};

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function formatDateTime(value: string | null): string {
  return value ? dateTimeFormatter.format(new Date(value)) : "-";
}

export function DevicePage() {
  const queryClient = useQueryClient();
  const [showRevoked, setShowRevoked] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [pairCode, setPairCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<DeviceRow | null>(null);
  const [rotateTarget, setRotateTarget] = useState<DeviceRow | null>(null);
  const [rotatedSecret, setRotatedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [localDevice, setLocalDevice] = useState<StoredDevice | null>(() => getStoredDevice());

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });

  const role = roleQuery.data ?? null;
  const isAllowed = role === "admin" || role === "petugas_tu";
  const isAdmin = role === "admin";

  const devicesQuery = useQuery({
    queryKey: ["devices", showRevoked],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_devices", {
        p_include_revoked: showRevoked,
      });
      if (error) throw error;
      const payload = data as DevicePayload | null;
      if (!payload?.success) throw new Error(payload?.message ?? "Perangkat gagal dimuat.");
      return payload.data;
    },
  });

  const redeemMutation = useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await getSupabase().rpc("rpc_redeem_device_pairing", {
        p_pairing_code: code,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<PairResult>(data);
    },
    onSuccess: async (result) => {
      const stored = {
        id: result.device_id,
        name: result.device_name,
        secret: result.device_secret,
      };
      saveStoredDevice(stored);
      setLocalDevice(stored);
      setPairCode("");
      setNotice(`Browser ini terpasang sebagai ${result.device_name}.`);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Pairing perangkat gagal.");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async ({ device, reason }: { device: DeviceRow; reason: string }) => {
      const { data, error } = await getSupabase().rpc("rpc_revoke_device", {
        p_device_id: device.id,
        p_reason: reason,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      unwrapRpc<{ device_id: string }>(data);
    },
    onSuccess: async (_result, variables) => {
      if (localDevice?.id === variables.device.id) {
        clearStoredDevice();
        setLocalDevice(null);
      }
      setNotice(`Perangkat ${variables.device.name} dicabut.`);
      setActionError(null);
      setRevokeTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Perangkat gagal dicabut.");
    },
  });

  const rotateMutation = useMutation({
    mutationFn: async (device: DeviceRow) => {
      const { data, error } = await getSupabase().rpc("rpc_rotate_device_secret", {
        p_device_id: device.id,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ device_id: string; device_name: string; device_secret: string }>(data);
    },
    onSuccess: async (result) => {
      setRotatedSecret(result.device_secret);
      setCopiedSecret(false);
      if (localDevice?.id === result.device_id) {
        const stored = { id: result.device_id, name: result.device_name, secret: result.device_secret };
        saveStoredDevice(stored);
        setLocalDevice(stored);
      }
      setNotice(`Secret perangkat ${result.device_name} dirotasi.`);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Secret perangkat gagal dirotasi.");
      setRotateTarget(null);
    },
  });

  if (roleQuery.isLoading) {
    return (
      <section className="page-content device-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content device-page">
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
      <section className="page-content device-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">PERANGKAT</p>
            <h1>Perangkat scanner</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses perangkat dibatasi</h2>
          <p className="muted">Halaman ini hanya untuk admin dan petugas TU.</p>
        </div>
      </section>
    );
  }

  const devices = devicesQuery.data?.devices ?? [];

  return (
    <section className="page-content device-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">PERANGKAT</p>
          <h1>Perangkat scanner</h1>
          <p className="muted">
            Perangkat yang dipasangkan dapat memindai QR. Secret disimpan di browser dan tidak ditampilkan ulang oleh server.
          </p>
        </div>
        {isAdmin ? (
          <button type="button" className="button-outline" onClick={() => setPairingOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Buat kode pairing
          </button>
        ) : null}
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}
      {actionError ? <p className="alert-error" role="alert">{actionError}</p> : null}

      {isAdmin ? (
        <section className="panel" aria-labelledby="pair-this-browser-title">
          <div className="panel-head">
            <div>
              <h2 id="pair-this-browser-title">Browser ini</h2>
              <p className="muted">Masukkan kode pairing untuk memakai browser ini sebagai scanner.</p>
            </div>
          </div>

          {localDevice ? (
            <div className="device-current">
              <div>
                <strong>{localDevice.name}</strong>
                <span>Terpasang di browser ini. Secret tersimpan lokal.</span>
              </div>
              <button
                type="button"
                className="button-quiet"
                onClick={() => {
                  clearStoredDevice();
                  setLocalDevice(null);
                }}
              >
                <Unplug size={15} aria-hidden="true" /> Lupakan perangkat
              </button>
            </div>
          ) : (
            <form
              className="pair-browser-form"
              onSubmit={(event) => {
                event.preventDefault();
                setActionError(null);
                redeemMutation.mutate(pairCode.trim().toLowerCase());
              }}
            >
              <div className="form-field">
                <label className="field-label" htmlFor="pairing-code">Kode pairing</label>
                <input
                  id="pairing-code"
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
                disabled={redeemMutation.isPending || pairCode.trim().length !== 16}
              >
                {redeemMutation.isPending ? "Memasangkan..." : "Pasangkan browser"}
              </button>
            </form>
          )}
        </section>
      ) : null}

      <section className="panel" aria-labelledby="device-list-title">
        <div className="panel-head">
          <div>
            <h2 id="device-list-title">Daftar perangkat</h2>
            <p className="muted">{devices.length} perangkat ditampilkan.</p>
          </div>
          <label className="form-check">
            <input
              type="checkbox"
              checked={showRevoked}
              onChange={(event) => setShowRevoked(event.target.checked)}
            />
            <span>Tampilkan dicabut</span>
          </label>
        </div>

        {devicesQuery.isLoading ? (
          <p className="loading-block">Memuat perangkat...</p>
        ) : devicesQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Perangkat gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void devicesQuery.refetch()}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : devices.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <MonitorSmartphone size={24} aria-hidden="true" />
            <h3>Belum ada perangkat</h3>
            <p className="muted">Buat kode pairing, lalu masukkan kode di browser scanner.</p>
          </div>
        ) : (
          <ul className="device-list">
            {devices.map((device) => (
              <li key={device.id}>
                <div className="device-identity">
                  <strong>{device.name}</strong>
                  <span>{device.location ?? "Tanpa lokasi"}</span>
                  <span>Terakhir aktif: {formatDateTime(device.last_seen_at)}</span>
                </div>
                <span className={device.is_active ? "status-pill status-active" : "status-pill status-inactive"}>
                  {device.is_active ? "Aktif" : "Dicabut"}
                </span>
                <span className="device-paired">Dipairstikan {formatDateTime(device.paired_at)}</span>
                <div className="row-actions">
                  {isAdmin && device.is_active ? (
                    <>
                      <button
                        type="button"
                        className="button-quiet button-compact"
                        onClick={() => {
                          setRotateTarget(device);
                          setRotatedSecret(null);
                          rotateMutation.mutate(device);
                        }}
                        disabled={rotateMutation.isPending}
                      >
                        <KeyRound size={14} aria-hidden="true" /> Rotasi
                      </button>
                      <button
                        type="button"
                        className="icon-button danger-icon"
                        aria-label={`Cabut perangkat ${device.name}`}
                        onClick={() => setRevokeTarget(device)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PairingDialog
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        onCreated={(message) => setNotice(message)}
      />
      <DeleteDialog
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        title="Cabut perangkat"
        description={
          revokeTarget
            ? `Perangkat ${revokeTarget.name} tidak dapat memakai secret lamanya setelah dicabut.`
            : ""
        }
        confirmLabel="Cabut perangkat"
        onConfirm={async (reason) => {
          if (!revokeTarget) return;
          await revokeMutation.mutateAsync({ device: revokeTarget, reason });
        }}
      />
      <Modal
        open={rotateTarget !== null}
        onClose={() => {
          setRotateTarget(null);
          setRotatedSecret(null);
        }}
        title="Secret perangkat baru"
        description="Secret lama langsung tidak berlaku. Secret baru hanya tampil sekali."
      >
        {rotatedSecret ? (
          <div className="pairing-result">
            <code className="pairing-code pairing-secret">{rotatedSecret}</code>
            <div className="modal-actions">
              <button
                type="button"
                className="button-quiet"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(rotatedSecret);
                    setCopiedSecret(true);
                  } catch {
                    setCopiedSecret(false);
                  }
                }}
              >
                <Copy size={15} aria-hidden="true" /> {copiedSecret ? "Tersalin" : "Salin secret"}
              </button>
              <button
                type="button"
                className="button-primary"
                onClick={() => {
                  setRotateTarget(null);
                  setRotatedSecret(null);
                }}
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <p className="loading-block">Membuat secret baru...</p>
        )}
      </Modal>
    </section>
  );
}

