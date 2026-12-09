import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { ClassRow, StudentRow } from "./queries";

const schema = z.object({
  nis: z.string().trim().min(1, "NIS wajib diisi.").max(40, "Maksimal 40 karakter."),
  nisn: z.string().trim().max(30, "Maksimal 30 karakter."),
  full_name: z.string().trim().min(2, "Minimal 2 karakter.").max(160, "Maksimal 160 karakter."),
  gender: z.string(),
  class_id: z.string(),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  activeYearId: string;
  classes: ClassRow[];
  student?: StudentRow | null;
  currentClassId?: string | null;
};

export function StudentDialog({
  open,
  onClose,
  onSaved,
  activeYearId,
  classes,
  student = null,
  currentClassId = null,
}: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const isEdit = student !== null;
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { nis: "", nisn: "", full_name: "", gender: "", class_id: "" },
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    reset({
      nis: student?.nis ?? "",
      nisn: student?.nisn ?? "",
      full_name: student?.full_name ?? "",
      gender: student?.gender ?? "",
      class_id: student ? currentClassId ?? "" : "",
    });
  }, [open, student, currentClassId, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const shared = {
        p_nis: values.nis,
        p_full_name: values.full_name,
        p_idempotency_key: newUuid(),
        ...(values.nisn ? { p_nisn: values.nisn } : {}),
        ...(values.gender ? { p_gender: values.gender } : {}),
        ...(activeYearId
          ? {
              p_academic_year_id: activeYearId,
              ...(values.class_id ? { p_class_id: values.class_id } : {}),
            }
          : {}),
      };

      if (isEdit && student) {
        const { data, error } = await getSupabase().rpc("rpc_update_student", {
          p_student_id: student.id,
          ...shared,
        });
        if (error) throw error;
        return unwrapRpc<{ id: string; full_name: string; nis: string }>(data);
      }

      const { data, error } = await getSupabase().rpc("rpc_create_student", shared);
      if (error) throw error;
      return unwrapRpc<{ id: string; full_name: string; nis: string }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students"] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments", activeYearId] }),
        queryClient.invalidateQueries({ queryKey: ["classes"] }),
      ]);
      onSaved(
        isEdit
          ? `Data ${result.full_name} (${result.nis}) diperbarui.`
          : `${result.full_name} (${result.nis}) ditambahkan ke data siswa.`,
      );
      onClose();
    },
    onError: (error) => {
      setServerError(
        error instanceof Error
          ? error.message
          : isEdit
            ? "Data siswa gagal diperbarui."
            : "Siswa gagal ditambahkan.",
      );
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit siswa" : "Tambah siswa"}
      description={
        isEdit
          ? "Perubahan kelas berlaku mulai hari ini. Riwayat kehadiran tetap memakai kelas saat kejadian."
          : "Akun portal siswa belum dibuat pada langkah ini. Data kelas dan QR tetap dapat disiapkan."
      }
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field">
          <label className="field-label" htmlFor="student-nis">NIS</label>
          <input id="student-nis" placeholder="Contoh: 2425001" {...register("nis")} aria-invalid={Boolean(errors.nis)} />
          {errors.nis ? <span className="field-error">{errors.nis.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="student-nisn">NISN (opsional)</label>
          <input id="student-nisn" placeholder="Nomor induk siswa nasional" {...register("nisn")} aria-invalid={Boolean(errors.nisn)} />
          {errors.nisn ? <span className="field-error">{errors.nisn.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="student-name">Nama lengkap</label>
          <input id="student-name" placeholder="Nama sesuai dokumen sekolah" {...register("full_name")} aria-invalid={Boolean(errors.full_name)} />
          {errors.full_name ? <span className="field-error">{errors.full_name.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="student-gender">Jenis kelamin</label>
          <select id="student-gender" {...register("gender")}>
            <option value="">Tidak diisi</option>
            <option value="L">Laki-laki</option>
            <option value="P">Perempuan</option>
          </select>
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="student-class">Kelas</label>
          <select id="student-class" {...register("class_id")}>
            <option value="">Tanpa kelas</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          {classes.length === 0 ? (
            <span className="field-hint">Belum ada kelas pada tahun ajaran aktif.</span>
          ) : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : isEdit ? "Simpan perubahan" : "Simpan siswa"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

