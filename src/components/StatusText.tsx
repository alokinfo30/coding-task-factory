import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import type { TaskStatus } from '../shared/types.ts';

interface StatusTextProps {
  status: TaskStatus;
}

const STATUS_META: Record<
  TaskStatus,
  { label: string; colorClass: string; Icon: typeof Clock; spin?: boolean }
> = {
  pending: {
    label: 'Pending',
    colorClass: 'text-slate-600 dark:text-slate-400',
    Icon: Clock,
  },
  'in-progress': {
    label: 'In-Progress',
    colorClass: 'text-amber-700 dark:text-amber-400',
    Icon: Loader2,
    spin: true,
  },
  validated: {
    label: 'Validated',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    colorClass: 'text-red-700 dark:text-red-400',
    Icon: XCircle,
  },
};

export function StatusText({ status }: StatusTextProps) {
  const meta = STATUS_META[status];
  const Icon = meta.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.colorClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}
