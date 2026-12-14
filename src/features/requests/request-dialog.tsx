import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Paperclip } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { useAuth } from "../../app/auth-provider";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import { useLeaveStudents } from "./queries";

const schema = z
  .object({
    student_id: z.string().min(1, "Siswa wajib dipilih."),
    request_type: z.enum(["izin", "sakit"]),
    start_date: z.string().min(1, "Tanggal mulai wajib diisi."),
    end_date: z.string().min(1, "Tanggal selesai wajib diisi."),
    reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500, "Maksimal 500 karakter."),
  })
  .refine((values) => !values.start_date || !values.end_date || values.end_date >= values.start_date, {
    path: ["end_date"],
    message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
  })
  .refine((values) => values.request_type !== "izin" || values.start_date === values.end_date, {
    path: ["end_date"],
    message: "Izin hanya dapat diajukan untuk 1 hari.",
  });

type Values = z.infer<typeof schema>;

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "application/pdf"]);

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  studentMode?: boolean;
  fixedStudent?: {
    studentId: string;
    studentName: string;
    className: string;
  };
};

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function RequestDialog({ open, onClose, onSaved, studentMode, fixedStudent }: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isStudent = Boolean(studentMode) || Boolean(fixedStudent);
  const studentsQuery = useLeaveStudents(open && !fixedStudent);
  const [serverError, setServerError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      student_id: "",
      request_type: "izin",
      start_date: "",
      end_date: "",
      reason: "",
    },
  });

  const selectedStudentId = watch("student_id");
  const requestType = watch("request_type");
  const startDate = watch("start_date");
  const students = studentsQuery.data ?? [];

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    setFile(null);
    setFileError(null);
    reset({
      student_id: fixedStudent?.studentId ?? "",
      request_type: "izin",
      start_date: todayJakarta(),
      end_date: todayJakarta(),
      reason: "",
    });
  }, [open, reset, fixedStudent?.studentId]);

  useEffect(() => {
    if (!open || fixedStudent || selectedStudentId || students.length === 0) return;
    if (students.length === 1) {
      setValue("student_id", students[0]?.studentId ?? "");
    }
  }, [open, fixedStudent, selectedStudentId, students, setValue]);

  useEffect(() => {
    if (!open || requestType !== "izin" || !startDate) return;
    setValue("end_date", startDate, { shouldValidate: false });
  }, [open, requestType, startDate, setValue]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      let attachmentPath: string | null = null;
      if (file) {
        if (!user) throw new Error("Sesi tidak valid. Silakan login ulang.");
        const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
        attachmentPath = `${user.id}/${newUuid()}.${extension}`;
        const { error: uploadError } = await getSupabase()
          .storage.from("leave-attachments")
          .upload(attachmentPath, file, { contentType: file.type, upsert: false });
        if (uploadError) {
          throw new Error(`Lampiran gagal diunggah: ${uploadError.message}`);
        }
      }

      const { data, error } = await getSupabase().rpc("rpc_submit_attendance_request", {
        p_student_id: values.student_id,
        p_request_type: values.request_type,
        p_start_date: values.start_date,
        p_end_date: values.end_date,
        p_reason: values.reason,
        ...(attachmentPath ? { p_attachment_path: attachmentPath } : {}),
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ request_id: string }>(data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["leave-requests"] });
      onSaved("Pengajuan izin/sakit dibuat dan menunggu review.");
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Pengajuan gagal disimpan.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ajukan izin atau sakit"
      description={
        isStudent
          ? "Izin maksimal 1 hari, bisa untuk hari ini sampai 7 hari ke depan. Sakit mengikuti rentang surat atau rekomendasi dokter. Lampiran opsional."
          : "Izin maksimal 1 hari. Sakit dapat diajukan sesuai rentang surat/rekomendasi dokter. Pengajuan menunggu verifikasi wali kelas lalu keputusan TU/Admin."
      }
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(
            values.request_type === "izin"
              ? { ...values, end_date: values.start_date }
              : values,
          );
        })}
      >
        <div className="form-field form-field-full">
          <span className="field-label">Siswa</span>
          {fixedStudent ? (
            <p className="fixed-value">
              {fixedStudent.studentName} · {fixedStudent.className}
            </p>
          ) : (
            <>
              <select
                id="request-student"
                {...register("student_id")}
                disabled={studentsQuery.isLoading}
                aria-invalid={Boolean(errors.student_id)}
              >
                <option value="">{studentsQuery.isLoading ? "Memuat siswa..." : "Pilih siswa"}</option>
                {students.map((student) => (
                  <option key={student.studentId} value={student.studentId}>
                    {student.studentName} — {student.className}
                  </option>
                ))}
              </select>
              {errors.student_id ? <span className="field-error">{errors.student_id.message}</span> : null}
              {studentsQuery.isError ? (
                <span className="field-error">Daftar siswa gagal dimuat.</span>
              ) : null}
            </>
          )}
        </div>

        <div className="form-field">
          <label className="field-label" htmlFor="request-type">Jenis</label>
          <select id="request-type" {...register("request_type")}>
            <option value="izin">Izin</option>
            <option value="sakit">Sakit</option>
          </select>
        </div>

        {requestType === "izin" ? (
          <div className="form-field form-field-full">
            <label className="field-label" htmlFor="request-start">Tanggal izin</label>
            <input
              id="request-start"
              type="date"
              min={isStudent ? todayJakarta() : undefined}
              max={isStudent ? addDays(todayJakarta(), 7) : undefined}
              {...register("start_date")}
              aria-invalid={Boolean(errors.start_date)}
            />
            {errors.start_date ? <span className="field-error">{errors.start_date.message}</span> : null}
            <span className="field-hint">
              Izin hanya untuk 1 hari. {isStudent ? "Pilih hari ini sampai 7 hari ke depan." : ""}
            </span>
          </div>
        ) : (
          <>
            <div className="form-field">
              <label className="field-label" htmlFor="request-start">Tanggal mulai</label>
              <input
                id="request-start"
                type="date"
                max={isStudent ? todayJakarta() : undefined}
                {...register("start_date")}
                aria-invalid={Boolean(errors.start_date)}
              />
              {errors.start_date ? <span className="field-error">{errors.start_date.message}</span> : null}
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="request-end">Tanggal selesai</label>
              <input
                id="request-end"
                type="date"
                min={startDate || undefined}
                {...register("end_date")}
                aria-invalid={Boolean(errors.end_date)}
              />
              {errors.end_date ? <span className="field-error">{errors.end_date.message}</span> : null}
            </div>
            <p className="field-hint form-field-full">
              Sakit dapat diajukan sesuai rentang surat atau rekomendasi dokter. Lampiran tidak wajib.
            </p>
          </>
        )}

        <div className="form-field">
          <label className="field-label" htmlFor="request-attachment">Lampiran (opsional)</label>
          <label className="file-input" htmlFor="request-attachment">
            <Paperclip size={15} aria-hidden="true" />
            <span>{file ? file.name : "JPG, PNG, atau PDF maksimal 2 MB"}</span>
          </label>
          <input
            id="request-attachment"
            className="file-input-native"
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            onChange={(event) => {
              const next = event.target.files?.[0] ?? null;
              setFileError(null);
              if (!next) {
                setFile(null);
                return;
              }
              if (!ALLOWED_TYPES.has(next.type)) {
                setFile(null);
                setFileError("Format lampiran harus JPG, PNG, atau PDF.");
                return;
              }
              if (next.size > MAX_ATTACHMENT_BYTES) {
                setFile(null);
                setFileError("Ukuran lampiran maksimal 2 MB.");
                return;
              }
              setFile(next);
            }}
          />
          {fileError ? <span className="field-error">{fileError}</span> : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="request-reason">Alasan</label>
          <textarea
            id="request-reason"
            placeholder="Contoh: kontrol dokter atau demam sejak pagi"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>

        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}

        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={mutation.isPending}>
            Batal
          </button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Mengirim..." : "Kirim pengajuan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
