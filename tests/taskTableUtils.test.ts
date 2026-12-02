import assert from 'node:assert/strict';
import test from 'node:test';
import type { TaskPackage } from '../src/shared/types.ts';
import {
  filterTasks,
  getTaskDisplayName,
  sortTasks,
  toggleSortConfig,
} from '../src/lib/taskTableUtils.ts';

function makeTask(overrides: Partial<TaskPackage>): TaskPackage {
  return {
    id: 'task_default',
    repoUrl: 'https://github.com/acme-eng/ledger-api',
    branch: 'main',
    status: 'pending',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    stages: [],
    ...overrides,
  };
}

const SAMPLE_TASKS: TaskPackage[] = [
  makeTask({
    id: 'task_1',
    repoUrl: 'https://github.com/acme-eng/ledger-api',
    status: 'validated',
    createdAt: '2026-12-01T08:00:00.000Z',
    specification: {
      title: 'Admin Account Freeze Controls',
      difficulty: 'standard',
      problemStatement: 'Freeze compromised accounts.',
      businessContext: 'Compliance.',
      acceptanceCriteria: [],
      securityRequirements: [],
      nonFunctionalRequirements: [],
      affectedFiles: [],
      traceabilityMatrix: [],
    },
  }),
  makeTask({
    id: 'task_2',
    repoUrl: 'https://github.com/acme-eng/vault-notes',
    status: 'pending',
    featureFocus: 'Expiring Read-Only Share Tokens',
    createdAt: '2026-12-02T02:00:00.000Z',
  }),
  makeTask({
    id: 'task_3',
    repoUrl: 'https://github.com/org-beta/billing-worker',
    status: 'in-progress',
    featureFocus: 'Webhook Signature Rotation',
    createdAt: '2026-12-01T18:30:00.000Z',
  }),
  makeTask({
    id: 'task_4',
    repoUrl: 'https://github.com/org-gamma/search-index',
    status: 'failed',
    createdAt: '2026-11-30T12:00:00.000Z',
  }),
];

test('filterTasks matches by task name, repository URL, and status (including space-separated in progress)', () => {
  const byName = filterTasks(SAMPLE_TASKS, { query: 'freeze controls', statusFilter: 'all' });
  assert.deepEqual(byName.map((t) => t.id), ['task_1']);

  const byRepoUrl = filterTasks(SAMPLE_TASKS, { query: 'org-beta/billing-worker', statusFilter: 'all' });
  assert.deepEqual(byRepoUrl.map((t) => t.id), ['task_3']);

  const byStatusHyphen = filterTasks(SAMPLE_TASKS, { query: 'in-progress', statusFilter: 'all' });
  assert.deepEqual(byStatusHyphen.map((t) => t.id), ['task_3']);

  const byStatusSpace = filterTasks(SAMPLE_TASKS, { query: '  IN PROGRESS  ', statusFilter: 'all' });
  assert.deepEqual(byStatusSpace.map((t) => t.id), ['task_3']);

  const byValidatedStatus = filterTasks(SAMPLE_TASKS, { query: 'validated', statusFilter: 'all' });
  assert.deepEqual(byValidatedStatus.map((t) => t.id), ['task_1']);
});

test('filterTasks handles combined status tab filter, fallback task names, and special characters safely', () => {
  const combined = filterTasks(SAMPLE_TASKS, { query: 'acme-eng', statusFilter: 'pending' });
  assert.deepEqual(combined.map((t) => t.id), ['task_2']);

  assert.equal(
    getTaskDisplayName(SAMPLE_TASKS[3]),
    'Repository Analysis (org-gamma/search-index)'
  );

  // Special regex characters must not throw and should simply return no matches
  const specialChars = filterTasks(SAMPLE_TASKS, { query: '.*[a-z]+(?', statusFilter: 'all' });
  assert.deepEqual(specialChars, []);
});

test('sortTasks sorts by name, status, and createdAt in both directions without mutating input', () => {
  const originalOrder = SAMPLE_TASKS.map((t) => t.id);

  const byNameAsc = sortTasks(SAMPLE_TASKS, { field: 'name', direction: 'asc' });
  assert.deepEqual(byNameAsc.map((t) => t.id), ['task_1', 'task_2', 'task_4', 'task_3']);

  const byNameDesc = sortTasks(SAMPLE_TASKS, { field: 'name', direction: 'desc' });
  assert.deepEqual(byNameDesc.map((t) => t.id), ['task_3', 'task_4', 'task_2', 'task_1']);

  const byStatusAsc = sortTasks(SAMPLE_TASKS, { field: 'status', direction: 'asc' });
  assert.deepEqual(byStatusAsc.map((t) => t.status), ['in-progress', 'pending', 'validated', 'failed']);

  const byStatusDesc = sortTasks(SAMPLE_TASKS, { field: 'status', direction: 'desc' });
  assert.deepEqual(byStatusDesc.map((t) => t.status), ['failed', 'validated', 'pending', 'in-progress']);

  const byDateDesc = sortTasks(SAMPLE_TASKS, { field: 'createdAt', direction: 'desc' });
  assert.deepEqual(byDateDesc.map((t) => t.id), ['task_2', 'task_3', 'task_1', 'task_4']);

  const byDateAsc = sortTasks(SAMPLE_TASKS, { field: 'createdAt', direction: 'asc' });
  assert.deepEqual(byDateAsc.map((t) => t.id), ['task_4', 'task_1', 'task_3', 'task_2']);

  // Original array must remain unmutated
  assert.deepEqual(SAMPLE_TASKS.map((t) => t.id), originalOrder);
});

test('sortTasks handles invalid creation timestamps safely and toggleSortConfig flips direction', () => {
  const withInvalidDate = [
    makeTask({ id: 'task_valid', createdAt: '2026-12-01T10:00:00.000Z' }),
    makeTask({ id: 'task_bad_date', createdAt: 'not-a-date' }),
  ];

  const sortedDesc = sortTasks(withInvalidDate, { field: 'createdAt', direction: 'desc' });
  assert.deepEqual(sortedDesc.map((t) => t.id), ['task_valid', 'task_bad_date']);

  assert.deepEqual(toggleSortConfig({ field: 'createdAt', direction: 'desc' }, 'createdAt'), {
    field: 'createdAt',
    direction: 'asc',
  });
  assert.deepEqual(toggleSortConfig({ field: 'createdAt', direction: 'desc' }, 'name'), {
    field: 'name',
    direction: 'asc',
  });
  assert.deepEqual(toggleSortConfig({ field: 'name', direction: 'asc' }, 'createdAt'), {
    field: 'createdAt',
    direction: 'desc',
  });
});
