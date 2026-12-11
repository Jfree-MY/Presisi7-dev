import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import { evaluatePassword, MIN_PASSWORD_LENGTH } from "../../lib/password-policy";

const schema = z.object({
  nis: z.string().trim().min(1, "NIS wajib diisi.").max(40, "Maksimal 40 karakter."),
  full_name: z.string().trim().min(2, "Minimal 2 karakter.").max(160, "Maksimal 160 karakter."),
  gender: z.enum(["", "L", "P"]),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Minimal ${MIN_PASSWORD_LENGTH} karakter.`)
    .max(72, "Maksimal 72 karakter."),
});

type Values = z.infer<typeof schema>;

type CreateAccountsData = {
  created_count: number;
  failed_count: number;
  failed: Array<{ row: number; nis: string; reason: string }>;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (message: string, failed: Array<{ nis: string; reason: string }>) => void;
};

export function StudentAccountDialog({ open, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { nis: "", full_name: "", gender: "", password: "" },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      setIsChecking(false);
      reset({ nis: "", full_name: "", gender: "", password: "" });
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) =>
      invokeEdgeFunction<CreateAccountsData>("admin-create-student-accounts", {
        rows: [{
          nis: values.nis,
          full_name: values.full_name,
          gender: values.gender,
          password: values.password,
        }],
      }),
    onSuccess: async (result, values) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student-accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
      if (result.created_count === 0) {
        setServerError(result.failed[0]?.reason ?? "Akun siswa gagal dibuat.");
        return;
      }
      onCreated(
        `Akun siswa ${values.nis} dibuat. Siswa dapat login memakai NIS dan password tersebut.`,
        [],
      );
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Akun siswa gagal dibuat.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah akun siswa"
      description="Siswa login memakai NIS dan password yang Anda tentukan. Simpan password sebelum menutup dialog."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit(async (values) => {
          setServerError(null);
          setIsChecking(true);
          try {
            const evaluation = await evaluatePassword(values.password, {
              nis: values.nis,
              fullName: values.full_name,
            });
            if (!evaluation.ok) {
              setServerError(evaluation.message);
              return;
            }
            mutation.mutate(values);
          } finally {
            setIsChecking(false);
          }
        })}
      >
        <div className="form-field">
          <label className="field-label" htmlFor="student-account-nis">NIS</label>
          <input id="student-account-nis" placeholder="Nomor induk siswa" {...register("nis")} aria-invalid={Boolean(errors.nis)} />
          {errors.nis ? <span className="field-error">{errors.nis.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="student-account-gender">Jenis kelamin</label>
          <select id="student-account-gender" {...register("gender")}>
            <option value="">Tidak diisi</option>
            <option value="L">Laki-laki</option>
            <option value="P">Perempuan</option>
          </select>
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="student-account-name">Nama lengkap</label>
          <input id="student-account-name" placeholder="Nama siswa" {...register("full_name")} aria-invalid={Boolean(errors.full_name)} />
          {errors.full_name ? <span className="field-error">{errors.full_name.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="student-account-password">Password awal</label>
          <input id="student-account-password" type="text" autoComplete="new-password" placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`} {...register("password")} aria-invalid={Boolean(errors.password)} />
          {errors.password ? <span className="field-error">{errors.password.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending || isChecking}>
            {mutation.isPending ? "Membuat akun..." : isChecking ? "Memeriksa password..." : "Buat akun siswa"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
