import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { ClassRow, StaffRow } from "./queries";

const schema = z.object({
  name: z.string().trim().min(1, "Nama kelas wajib diisi.").max(80, "Maksimal 80 karakter."),
  grade_level: z
    .string()
    .min(1, "Tingkat wajib diisi.")
    .refine((value) => {
      const grade = Number(value);
      return Number.isInteger(grade) && grade >= 1 && grade <= 12;
    }, "Tingkat harus 1-12."),
  homeroom_teacher_id: z.string(),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  activeYearId: string;
  activeYearName: string;
  staff: StaffRow[];
  classes: ClassRow[];
};

export function ClassDialog({ open, onClose, onSaved, activeYearId, activeYearName, staff, classes }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", grade_level: "10", homeroom_teacher_id: "" },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({ name: "", grade_level: "10", homeroom_teacher_id: "" });
    }
  }, [open, reset]);

  const assignedTeacherIds = new Set(
    classes
      .map((item) => item.homeroom_teacher_id)
      .filter((id): id is string => Boolean(id)),
  );
  const availableStaff = staff.filter((person) => !assignedTeacherIds.has(person.id));

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const { data, error } = await getSupabase().rpc("rpc_create_class", {
        p_academic_year_id: activeYearId,
        p_name: values.name,
        p_grade_level: Number(values.grade_level),
        p_idempotency_key: newUuid(),
        ...(values.homeroom_teacher_id
          ? { p_homeroom_teacher_id: values.homeroom_teacher_id }
          : {}),
      });
      if (error) throw error;
      return unwrapRpc<{ id: string; name: string }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["classes", activeYearId] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments", activeYearId] }),
      ]);
      onSaved(`Kelas ${result.name} ditambahkan ke ${activeYearName}.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Kelas gagal dibuat.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah kelas"
      description={`Kelas akan masuk ke tahun ajaran ${activeYearName}.`}
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="class-name">Nama kelas</label>
          <input id="class-name" placeholder="Contoh: X IPA 1" {...register("name")} aria-invalid={Boolean(errors.name)} />
          {errors.name ? <span className="field-error">{errors.name.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="class-grade">Tingkat</label>
          <input id="class-grade" type="number" min={1} max={12} {...register("grade_level")} aria-invalid={Boolean(errors.grade_level)} />
          {errors.grade_level ? <span className="field-error">{errors.grade_level.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="class-homeroom">Wali kelas</label>
          <select id="class-homeroom" {...register("homeroom_teacher_id")}>
            <option value="">Belum ditentukan</option>
            {availableStaff.map((person) => (
              <option key={person.id} value={person.id}>{person.full_name}</option>
            ))}
          </select>
          {staff.length === 0 ? (
            <span className="field-hint">Belum ada profil aktif dengan role wali kelas.</span>
          ) : availableStaff.length === 0 ? (
            <span className="field-hint">
              Semua wali kelas sudah terdata pada kelas lain di tahun ajaran ini.
            </span>
          ) : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : "Simpan kelas"}
          </button>
        </div>
      </form>
    </Modal>
  );
}


