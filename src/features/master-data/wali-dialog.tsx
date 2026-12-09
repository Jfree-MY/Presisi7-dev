import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import type { CredentialRow } from "./credentials-dialog";

const schema = z.object({
  full_name: z.string().trim().min(2, "Minimal 2 karakter.").max(160, "Maksimal 160 karakter."),
  email: z.string().trim().email("Email tidak valid.").max(254, "Maksimal 254 karakter."),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (credential: CredentialRow) => void;
};

type CreateUserData = {
  user_id: string;
  email: string;
  role: string;
  temporary_password: string;
};

export function WaliDialog({ open, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { full_name: "", email: "" },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({ full_name: "", email: "" });
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) =>
      invokeEdgeFunction<CreateUserData>("admin-create-user", {
        full_name: values.full_name,
        email: values.email,
        role: "wali_kelas",
      }),
    onSuccess: async (result, values) => {
      await queryClient.invalidateQueries({ queryKey: ["staff", "wali_kelas"] });
      onCreated({
        full_name: values.full_name,
        email: result.email,
        password: result.temporary_password,
      });
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Akun wali kelas gagal dibuat.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah wali kelas"
      description="Akun login wali kelas dibuat dengan password sementara yang hanya tampil sekali."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="wali-name">Nama lengkap</label>
          <input id="wali-name" placeholder="Nama wali kelas" {...register("full_name")} aria-invalid={Boolean(errors.full_name)} />
          {errors.full_name ? <span className="field-error">{errors.full_name.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="wali-email">Email login</label>
          <input id="wali-email" type="email" placeholder="nama@sekolah.sch.id" {...register("email")} aria-invalid={Boolean(errors.email)} />
          {errors.email ? <span className="field-error">{errors.email.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Membuat akun..." : "Buat akun wali kelas"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
