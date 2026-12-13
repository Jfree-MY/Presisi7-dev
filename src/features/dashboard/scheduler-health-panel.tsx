import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import {
  describeCleanupHealth,
  describeSchedulerHealth,
  type SchedulerHealth,
  type SchedulerTone,
} from "./scheduler-health";

type Props = {
  enabled: boolean;
};

const toneIcon = (tone: SchedulerTone) =>
  tone === "ok" ? (
    <CheckCircle2 size={13} aria-hidden="true" />
  ) : (
    <AlertTriangle size={13} aria-hidden="true" />
  );

export function SchedulerHealthPanel({ enabled }: Props) {
  const healthQuery = useQuery({
    queryKey: ["dashboard-scheduler-health"],
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_scheduler_health");
      if (error) throw error;
      return unwrapRpc<SchedulerHealth>(data);
    },
  });

  const health = healthQuery.data ?? null;
  const alpa = describeSchedulerHealth(health);
  const cleanup = describeCleanupHealth(health);

  return (
    <section className="panel" aria-labelledby="scheduler-title">
      <div className="panel-head">
        <div>
          <h2 id="scheduler-title">Scheduler otomatis</h2>
          <p className="muted">Alpa tiap jam setelah batas pulang dan pembersihan mingguan via pg_cron.</p>
        </div>
      </div>

      {healthQuery.isLoading ? (
        <p className="loading-block">Memuat status scheduler...</p>
      ) : healthQuery.isError ? (
        <div className="inline-error" role="alert">
          <p>Status scheduler gagal dimuat.</p>
          <button
            type="button"
            className="button-quiet"
            onClick={() => void healthQuery.refetch()}
          >
            Coba lagi
          </button>
        </div>
      ) : (
        <div className="scheduler-list">
          <div className="scheduler-item">
            <div className="scheduler-item-head">
              <span className="scheduler-item-label">Alpa harian</span>
              <span className={`scheduler-badge scheduler-${alpa.tone}`}>
                {toneIcon(alpa.tone)}
                {alpa.label}
              </span>
            </div>
            <p className="scheduler-detail">{alpa.detail}</p>
            {health?.job ? (
              <p className="field-hint">
                Jadwal: {health.job.schedule} · {health.job.jobname}
              </p>
            ) : null}
          </div>

          <div className="scheduler-item">
            <div className="scheduler-item-head">
              <span className="scheduler-item-label">Pembersihan mingguan</span>
              <span className={`scheduler-badge scheduler-${cleanup.tone}`}>
                {toneIcon(cleanup.tone)}
                {cleanup.label}
              </span>
            </div>
            <p className="scheduler-detail">{cleanup.detail}</p>
            {health?.cleanup?.job ? (
              <p className="field-hint">
                Jadwal: {health.cleanup.job.schedule} · {health.cleanup.job.jobname}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
