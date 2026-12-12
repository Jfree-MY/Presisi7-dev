import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { describeSchedulerHealth, type SchedulerHealth } from "./scheduler-health";

type Props = {
  enabled: boolean;
};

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
  const status = describeSchedulerHealth(health);

  return (
    <section className="panel" aria-labelledby="scheduler-title">
      <div className="panel-head">
        <div>
          <h2 id="scheduler-title">Scheduler alpa</h2>
          <p className="muted">Pemicu otomatis pg_cron setiap 15 menit.</p>
        </div>
        {healthQuery.isLoading ? (
          <span className="scheduler-badge scheduler-warn">
            <Clock size={13} aria-hidden="true" /> Memuat
          </span>
        ) : (
          <span className={`scheduler-badge scheduler-${status.tone}`}>
            {status.tone === "ok" ? (
              <CheckCircle2 size={13} aria-hidden="true" />
            ) : (
              <AlertTriangle size={13} aria-hidden="true" />
            )}
            {status.label}
          </span>
        )}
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
        <>
          <p className="scheduler-detail">{status.detail}</p>
          {health?.job ? (
            <p className="field-hint">Jadwal: {health.job.schedule} · {health.job.jobname}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
