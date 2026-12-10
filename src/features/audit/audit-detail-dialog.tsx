import { Modal } from "../../components/ui/modal";
import { auditActionLabel, auditTableLabel } from "./actions";
import type { AuditLogRow } from "./queries";

type Props = {
  log: AuditLogRow | null;
  onClose: () => void;
};

const timestampFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Jakarta",
});

function formatTimestamp(value: string): string {
  return `${timestampFormatter.format(new Date(value))} WIB`;
}

function formatData(value: Record<string, unknown> | null): string {
  if (!value || Object.keys(value).length === 0) return "-";
  return JSON.stringify(value, null, 2);
}

export function AuditDetailDialog({ log, onClose }: Props) {
  if (!log) return null;

  return (
    <Modal
      open
      onClose={onClose}
      title="Detail audit"
      description="Catatan ini hanya dapat dibaca. Perubahan data tidak dilakukan dari layar audit."
    >
      <div className="audit-detail">
        <dl className="review-summary">
          <div>
            <dt>Waktu</dt>
            <dd>{formatTimestamp(log.created_at)}</dd>
          </div>
          <div>
            <dt>Aktor</dt>
            <dd>{log.actor_name ?? "Sistem"}{log.actor_role_snapshot ? ` · ${log.actor_role_snapshot}` : ""}</dd>
          </div>
          <div>
            <dt>Aksi</dt>
            <dd>{auditActionLabel(log.action)}</dd>
          </div>
          <div>
            <dt>Objek</dt>
            <dd>{auditTableLabel(log.table_name)}{log.record_id ? ` · ${log.record_id.slice(0, 8)}` : ""}</dd>
          </div>
        </dl>

        {log.reason ? (
          <div className="audit-detail-reason">
            <span className="field-label">Alasan</span>
            <p>{log.reason}</p>
          </div>
        ) : null}

        <div className="audit-data-grid">
          <div>
            <span className="field-label">Data lama</span>
            <pre className="audit-json">{formatData(log.old_data)}</pre>
          </div>
          <div>
            <span className="field-label">Data baru</span>
            <pre className="audit-json">{formatData(log.new_data)}</pre>
          </div>
        </div>

        <p className="field-hint">
          Kode aksi: <code>{log.action}</code>
          {log.correlation_id ? ` · Korelasi: ${log.correlation_id}` : ""}
        </p>

        <div className="modal-actions">
          <button type="button" className="button-primary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </Modal>
  );
}
