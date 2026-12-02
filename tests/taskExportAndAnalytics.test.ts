import assert from 'node:assert/strict';
import test from 'node:test';
import type { TaskPackage } from '../src/shared/types.ts';
import {
  buildValidatedTasks7DaySeries,
  escapeCsvCell,
  formatTasksAsCsv,
  formatTasksAsJson,
} from '../src/lib/taskAnalytics.ts';

function makeTask(overrides: Partial<TaskPackage>): TaskPackage {
  return {
    id: 'task_1',
    repoUrl: 'https://github.com/acme-eng/ledger-api',
    branch: 'main',
    status: 'validated',
    createdAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-02T10:05:00.000Z',
    stages: [
      { key: 'repo-inspection', label: 'Inspection', state: 'passed' },
      { key: 'baseline-verification', label: 'Baseline', state: 'passed' },
    ],
    ...overrides,
  };
}

test('escapeCsvCell handles commas, quotes, newlines, and neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('plain text'), 'plain text');
  assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');

  // OWASP CSV Formula Injection neutralization
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), `"'` + `+SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('-1+1'), `"'-1+1"`);
  assert.equal(escapeCsvCell('@SUM(1,2)'), `"'@SUM(1,2)"`);
});

test('formatTasksAsCsv serializes headers, rows, and escapes untrusted titles safely', () => {
  const tasks: TaskPackage[] = [
    makeTask({
      id: 'task_csv_1',
      featureFocus: '=HYPERLINK("https://evil.test","Click"), urgent',
      status: 'pending',
    }),
  ];

  const csv = formatTasksAsCsv(tasks);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('Task ID,Task Name,Repository URL,Branch,Status'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(""https://evil.test"",""Click""), urgent"`));
  assert.ok(lines[1].includes(',pending,'));
});

test('formatTasksAsJson returns valid JSON containing metadata and normalized task fields', () => {
  const tasks: TaskPackage[] = [
    makeTask({
      id: 'task_json_1',
      status: 'validated',
      featureFocus: 'Audit logging',
    }),
  ];

  const parsed = JSON.parse(formatTasksAsJson(tasks)) as {
    exportedAt: string;
    totalTasks: number;
    tasks: Array<{ id: string; name: string; status: string; stagesPassed: number }>;
  };

  assert.equal(parsed.totalTasks, 1);
  assert.ok(Date.parse(parsed.exportedAt) > 0);
  assert.equal(parsed.tasks[0].id, 'task_json_1');
  assert.equal(parsed.tasks[0].name, 'Audit logging');
  assert.equal(parsed.tasks[0].status, 'validated');
  assert.equal(parsed.tasks[0].stagesPassed, 2);
});

test('buildValidatedTasks7DaySeries produces 7 daily buckets and counts only validated tasks in window', () => {
  const refDate = new Date('2026-12-02T15:00:00.000Z');
  const tasks: TaskPackage[] = [
    // Included: today (2026-12-02)
    makeTask({ id: 't1', status: 'validated', createdAt: '2026-12-02T01:00:00.000Z' }),
    makeTask({ id: 't2', status: 'validated', createdAt: '2026-12-02T14:30:00.000Z' }),
    // Excluded: non-validated statuses on today
    makeTask({ id: 't3', status: 'pending', createdAt: '2026-12-02T09:00:00.000Z' }),
    makeTask({ id: 't4', status: 'in-progress', createdAt: '2026-12-02T10:00:00.000Z' }),
    makeTask({ id: 't5', status: 'failed', createdAt: '2026-12-02T11:00:00.000Z' }),
    // Included: oldest day in 7-day window (2026-11-26)
    makeTask({ id: 't6', status: 'validated', createdAt: '2026-11-26T23:59:59.000Z' }),
    // Excluded: 8 days ago (2026-11-25)
    makeTask({ id: 't7', status: 'validated', createdAt: '2026-11-25T23:59:59.000Z' }),
    // Excluded: invalid timestamp
    makeTask({ id: 't8', status: 'validated', createdAt: 'invalid-date' }),
  ];

  const series = buildValidatedTasks7DaySeries(tasks, refDate);
  assert.equal(series.length, 7);
  assert.equal(series[0].dateKey, '2026-11-26');
  assert.equal(series[0].validatedCount, 1);
  assert.equal(series[6].dateKey, '2026-12-02');
  assert.equal(series[6].validatedCount, 2);

  const total = series.reduce((acc, p) => acc + p.validatedCount, 0);
  assert.equal(total, 3);

  // Empty array still produces 7 zeroed daily buckets
  const emptySeries = buildValidatedTasks7DaySeries([], refDate);
  assert.equal(emptySeries.length, 7);
  assert.equal(emptySeries.every((p) => p.validatedCount === 0), true);
});
