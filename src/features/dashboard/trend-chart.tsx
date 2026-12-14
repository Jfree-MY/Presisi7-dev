import { useId } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipContentProps } from "recharts";
import { formatPercent, type TrendPoint } from "./trend";

const fullDate = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function TrendTooltip({ active, payload }: TooltipContentProps) {
  const point = payload?.[0]?.payload as TrendPoint | undefined;
  if (!active || !point) return null;

  return (
    <div className="trend-tooltip">
      <p className="trend-tooltip-date">
        {fullDate.format(new Date(`${point.date}T00:00:00Z`))}
      </p>
      {point.recorded === 0 ? (
        <p className="trend-tooltip-empty">Belum ada catatan kehadiran pada hari ini.</p>
      ) : (
        <>
          <p className="trend-tooltip-rate">
            Kehadiran <strong>{formatPercent(point.rate)}</strong>
          </p>
          <p>
            Hadir efektif {point.present} dari {point.recorded} catatan
          </p>
          <p>
            Alpa {point.alpa}, bolos {point.bolos}
          </p>
        </>
      )}
    </div>
  );
}

type Props = {
  points: TrendPoint[];
  label: string;
};

export function TrendChart({ points, label }: Props) {
  const gradientId = `trend-fill-${useId().replace(/:/g, "")}`;

  return (
    <div className="trend-chart" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={points}
          margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
          accessibilityLayer
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            minTickGap={24}
            interval="preserveStartEnd"
            tick={{ fill: "var(--muted)", fontSize: 11 }}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(value: number) => `${value}%`}
            axisLine={false}
            tickLine={false}
            width={42}
            tick={{ fill: "var(--muted)", fontSize: 11 }}
          />
          <Tooltip
            content={TrendTooltip}
            cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
          />
          <Area
            type="monotone"
            dataKey="rate"
            name="Kehadiran"
            stroke="var(--primary)"
            strokeWidth={2.5}
            fill={`url(#${gradientId})`}
            connectNulls={false}
            isAnimationActive={false}
            dot={{ r: 3, fill: "var(--primary)", strokeWidth: 0 }}
            activeDot={{ r: 5, stroke: "#ffffff", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
