import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Copy } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

const schema = z.object({
  name: z.string().trim().min(2, "Minimal 2 karakter.").max(100, "Maksimal 100 karakter."),
  location: z.string().trim().max(160, "Maksimal 160 karakter."),
  ttl: z.enum(["5", "10", "15", "30", "60"]),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
};

type PairingResult = {
  pairing_id: string;
  device_name: string;
  pairing_code: string;
  expires_at: string;
};

export function PairingDialog({ open, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<PairingResult | null>(null);
  const [copied, setCopied] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", location: "", ttl: "15" },
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    setPairing(null);
    setCopied(false);
    reset({ name: "", location: "", ttl: "15" });
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const { data, error } = await getSupabase().rpc("rpc_create_device_pairing", {
        p_name: values.name,
        p_ttl_minutes: Number(values.ttl),
        p_idempotency_key: newUuid(),
        ...(values.location ? { p_location: values.location } : {}),
      });
      if (error) throw error;
      return unwrapRpc<PairingResult>(data);
    },
    onSuccess: async (result) => {
      setPairing(result);
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
      onCreated(`Kode pairing untuk ${result.device_name} dibuat.`);
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Kode pairing gagal dibuat.");
    },
  });

  const copyCode = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.pairing_code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={pairing ? "Kode pairing perangkat" : "Buat kode pairing"}
      description={
        pairing
          ? "Masukkan kode ini di halaman pairing pada perangkat scanner. Kode hanya tampil sekali."
          : "Kode berlaku singkat dan hanya dapat dipakai sekali."
      }
    >
      {pairing ? (
        <div className="pairing-result">
          <p className="eyebrow">KODE PAIRING</p>
          <code className="pairing-code">{pairing.pairing_code}</code>
          <p className="muted">Berlaku sampai {new Date(pairing.expires_at).toLocaleString("id-ID")}.</p>
          <div className="modal-actions">
            <button type="button" className="button-quiet" onClick={() => void copyCode()}>
              <Copy size={15} aria-hidden="true" /> {copied ? "Tersalin" : "Salin kode"}
            </button>
            <button type="button" className="button-primary" onClick={onClose}>Selesai</button>
          </div>
        </div>
      ) : (
        <form
          className="form-grid"
          onSubmit={handleSubmit((values) => {
            setServerError(null);
            mutation.mutate(values);
          })}
        >
          <div className="form-field form-field-full">
            <label className="field-label" htmlFor="device-name">Nama perangkat</label>
            <input id="device-name" placeholder="Contoh: Scanner Gerbang Depan" {...register("name")} aria-invalid={Boolean(errors.name)} />
            {errors.name ? <span className="field-error">{errors.name.message}</span> : null}
          </div>
          <div className="form-field form-field-full">
            <label className="field-label" htmlFor="device-location">Lokasi (opsional)</label>
            <input id="device-location" placeholder="Contoh: Gerbang utama" {...register("location")} aria-invalid={Boolean(errors.location)} />
            {errors.location ? <span className="field-error">{errors.location.message}</span> : null}
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="device-ttl">Berlaku</label>
            <select id="device-ttl" {...register("ttl")}>
              <option value="5">5 menit</option>
              <option value="10">10 menit</option>
              <option value="15">15 menit</option>
              <option value="30">30 menit</option>
              <option value="60">60 menit</option>
            </select>
          </div>
          {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
          <div className="modal-actions form-field-full">
            <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
            <button type="submit" className="button-primary" disabled={mutation.isPending}>
              {mutation.isPending ? "Membuat..." : "Buat kode"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

