import type { TaskPackage } from '../shared/types.ts';
import { getTaskDisplayName } from './taskTableUtils.ts';

export interface DailyValidatedPoint {
  dateKey: string;
  label: string;
  validatedCount: number;
}

const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/;

/**
 * Escapes a CSV cell per RFC 4180 and neutralizes spreadsheet formula injection
 * (OWASP CSV Injection prevention) by prefixing dangerous leading characters.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_INJECTION_PREFIX.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\r\n]/.test(escaped) || safe !== raw ? `"${escaped}"` : escaped;
}

export function formatTasksAsCsv(tasks: TaskPackage[]): string {
  const headers = [
    'Task ID',
    'Task Name',
    'Repository URL',
    'Branch',
    'Status',
    'Starting Commit',
    'Language',
    'Stages Passed',
    'Stages Total',
    'Gates Passed',
    'Gates Total',
    'SAST Findings',
    'Mutation Kill Rate (%)',
    'Created At',
    'Updated At',
  ];

  const rows = tasks.map((task) => {
    const passedStages = task.stages.filter((s) => s.state === 'passed').length;
    const evidence = task.validationEvidence;
    const gatesPassed = evidence ? evidence.gates.filter((g) => g.passed).length : '';
    const gatesTotal = evidence ? evidence.gates.length : '';
    const sastCount = evidence ? evidence.sastFindings.length : '';
    const killRate = evidence ? evidence.mutationReport.killRatePercent : '';

    return [
      task.id,
      getTaskDisplayName(task),
      task.repoUrl,
      task.branch,
      task.status,
      task.repositoryProfile?.commitSha ?? '',
      task.repositoryProfile?.language ?? '',
      passedStages,
      task.stages.length,
      gatesPassed,
      gatesTotal,
      sastCount,
      killRate,
      task.createdAt,
      task.updatedAt,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function formatTasksAsJson(tasks: TaskPackage[]): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    totalTasks: tasks.length,
    tasks: tasks.map((task) => {
      const evidence = task.validationEvidence;
      return {
        id: task.id,
        name: getTaskDisplayName(task),
        repoUrl: task.repoUrl,
        branch: task.branch,
        status: task.status,
        featureFocus: task.featureFocus ?? null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        commitSha: task.repositoryProfile?.commitSha ?? null,
        language: task.repositoryProfile?.language ?? null,
        framework: task.repositoryProfile?.framework ?? null,
        stagesPassed: task.stages.filter((s) => s.state === 'passed').length,
        stagesTotal: task.stages.length,
        validationSummary: evidence
          ? {
              allMandatoryGatesPassed: evidence.allMandatoryGatesPassed,
              gatesPassed: evidence.gates.filter((g) => g.passed).length,
              gatesTotal: evidence.gates.length,
              sastFindingsCount: evidence.sastFindings.length,
              mutationKillRatePercent: evidence.mutationReport.killRatePercent,
              integritySha256: evidence.integritySha256,
            }
          : null,
      };
    }),
  };

  return JSON.stringify(payload, null, 2);
}

export function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function toUtcDayKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatShortUtcDayLabel(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Builds a contiguous 7-day daily time series ending on `referenceDate` (inclusive)
 * counting only tasks whose status is `'validated'`.
 */
export function buildValidatedTasks7DaySeries(
  tasks: TaskPackage[],
  referenceDate: Date = new Date()
): DailyValidatedPoint[] {
  const baseUtcMidnight = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    )
  );

  const buckets = new Map<string, DailyValidatedPoint>();
  const orderedKeys: string[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const dayDate = new Date(baseUtcMidnight.getTime() - offset * 86_400_000);
    const key = toUtcDayKey(dayDate);
    orderedKeys.push(key);
    buckets.set(key, {
      dateKey: key,
      label: formatShortUtcDayLabel(dayDate),
      validatedCount: 0,
    });
  }

  for (const task of tasks) {
    if (task.status !== 'validated') continue;
    const parsedMs = Date.parse(task.createdAt);
    if (Number.isNaN(parsedMs)) continue;
    const key = toUtcDayKey(new Date(parsedMs));
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.validatedCount += 1;
    }
  }

  return orderedKeys.map((key) => buckets.get(key)!);
}
