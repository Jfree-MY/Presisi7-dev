import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import type { CredentialRow } from "../master-data/credentials-dialog";
import {
  masterRoleDescriptions,
  masterRoleLabels,
  type MasterRole,
} from "./queries";

const roleValues = ["admin", "petugas_tu", "wali_kelas"] as const;

const schema = z.object({
  full_name: z.string().trim().min(2, "Minimal 2 karakter.").max(160, "Maksimal 160 karakter."),
  email: z.string().trim().email("Email tidak valid.").max(254, "Maksimal 254 karakter."),
  role: z.enum(roleValues),
});

type Values = z.infer<typeof schema>;

type CreateUserData = {
  user_id: string;
  email: string;
  role: string;
  temporary_password: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (credential: CredentialRow) => void;
};

export function MasterAccountDialog({ open, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { full_name: "", email: "", role: "wali_kelas" },
  });
  const role = watch("role");

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({ full_name: "", email: "", role: "wali_kelas" });
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) =>
      invokeEdgeFunction<CreateUserData>("admin-create-user", {
        full_name: values.full_name,
        email: values.email,
        role: values.role,
      }),
    onSuccess: async (result, values) => {
      await queryClient.invalidateQueries({ queryKey: ["staff", "master-accounts"] });
      onCreated({
        full_name: values.full_name,
        email: result.email,
        password: result.temporary_password,
      });
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Akun master gagal dibuat.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah akun master"
      description="Akun login staf dibuat dengan email dan password sementara yang hanya tampil sekali."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="master-name">Nama lengkap</label>
          <input id="master-name" placeholder="Nama pengguna" {...register("full_name")} aria-invalid={Boolean(errors.full_name)} />
          {errors.full_name ? <span className="field-error">{errors.full_name.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="master-email">Email login</label>
          <input id="master-email" type="email" placeholder="nama@sekolah.sch.id" {...register("email")} aria-invalid={Boolean(errors.email)} />
          {errors.email ? <span className="field-error">{errors.email.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="master-role">Jenis akun master</label>
          <select id="master-role" {...register("role")}>
            {roleValues.map((value: MasterRole) => (
              <option key={value} value={value}>{masterRoleLabels[value]}</option>
            ))}
          </select>
          <span className="field-hint">{masterRoleDescriptions[role]}</span>
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Membuat akun..." : "Buat akun master"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
