import { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TaskPackage } from '../shared/types.ts';
import { buildValidatedTasks7DaySeries } from '../lib/taskAnalytics.ts';

interface ValidatedTrendChartProps {
  tasks: TaskPackage[];
}

export function ValidatedTrendChart({ tasks }: ValidatedTrendChartProps) {
  const series = useMemo(() => buildValidatedTasks7DaySeries(tasks), [tasks]);
  const totalLast7Days = useMemo(
    () => series.reduce((sum, point) => sum + point.validatedCount, 0),
    [series]
  );

  return (
    <section
      aria-labelledby="validated-trend-heading"
      className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <h2
            id="validated-trend-heading"
            className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Validated Tasks Created (Last 7 Days)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Daily count of task packages passing all mandatory security, regression, and mutation gates.
          </p>
        </div>
        <div className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
          7-day total:{' '}
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
            {totalLast7Days}
          </span>
        </div>
      </div>

      <div className="mt-4 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={series} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
            />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#64748b' }}
              dy={6}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#64748b' }}
              width={36}
            />
            <Tooltip
              cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const point = payload[0].payload as {
                  dateKey: string;
                  label: string;
                  validatedCount: number;
                };
                return (
                  <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm dark:border-slate-700 dark:bg-slate-950">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {point.label} ({point.dateKey})
                    </div>
                    <div className="mt-1 font-mono text-emerald-700 tabular-nums dark:text-emerald-400">
                      {point.validatedCount} validated {point.validatedCount === 1 ? 'task' : 'tasks'}
                    </div>
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="validatedCount"
              name="Validated Tasks"
              stroke="#16a34a"
              strokeWidth={2}
              dot={{ r: 3.5, fill: '#16a34a', strokeWidth: 0 }}
              activeDot={{ r: 5, fill: '#15803d', stroke: '#ffffff', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
