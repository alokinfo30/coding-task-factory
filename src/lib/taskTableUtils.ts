import type { TaskPackage, TaskStatus } from '../shared/types.ts';

export type TaskStatusFilter = 'all' | TaskStatus;
export type TaskSortField = 'name' | 'status' | 'createdAt';
export type SortDirection = 'asc' | 'desc';

export interface TaskSortConfig {
  field: TaskSortField;
  direction: SortDirection;
}

const STATUS_SORT_RANK: Record<TaskStatus, number> = {
  'in-progress': 0,
  pending: 1,
  validated: 2,
  failed: 3,
};

const STATUS_SEARCH_LABELS: Record<TaskStatus, string> = {
  pending: 'pending',
  'in-progress': 'in-progress in progress running',
  validated: 'validated passed',
  failed: 'failed error',
};

export function extractRepoShortName(repoUrl: string): string {
  try {
    const parsed = new URL(repoUrl);
    return parsed.pathname.replace(/^\/+/, '').replace(/\.git$/i, '');
  } catch {
    return repoUrl;
  }
}

export function getTaskDisplayName(task: TaskPackage): string {
  return (
    task.specification?.title?.trim() ||
    task.featureFocus?.trim() ||
    `Repository Analysis (${extractRepoShortName(task.repoUrl)})`
  );
}

export function filterTasks(
  tasks: TaskPackage[],
  options: {
    query: string;
    statusFilter: TaskStatusFilter;
  }
): TaskPackage[] {
  const normalizedQuery = options.query.trim().toLowerCase();

  return tasks.filter((task) => {
    if (options.statusFilter !== 'all' && task.status !== options.statusFilter) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const displayName = getTaskDisplayName(task).toLowerCase();
    const repoUrl = task.repoUrl.toLowerCase();
    const statusText = STATUS_SEARCH_LABELS[task.status];
    const branch = task.branch.toLowerCase();
    const taskId = task.id.toLowerCase();

    return (
      displayName.includes(normalizedQuery) ||
      repoUrl.includes(normalizedQuery) ||
      statusText.includes(normalizedQuery) ||
      branch.includes(normalizedQuery) ||
      taskId.includes(normalizedQuery)
    );
  });
}

function parseTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

export function sortTasks(tasks: TaskPackage[], sort: TaskSortConfig): TaskPackage[] {
  const factor = sort.direction === 'asc' ? 1 : -1;

  return [...tasks].sort((a, b) => {
    let comparison = 0;

    if (sort.field === 'name') {
      comparison = getTaskDisplayName(a).localeCompare(getTaskDisplayName(b), undefined, {
        sensitivity: 'base',
      });
    } else if (sort.field === 'status') {
      comparison = STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status];
      if (comparison === 0) {
        // Stable secondary tie-breaker: newest first
        comparison = parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt);
        return comparison;
      }
    } else {
      comparison = parseTimestamp(a.createdAt) - parseTimestamp(b.createdAt);
    }

    if (comparison !== 0) {
      return comparison * factor;
    }

    return a.id.localeCompare(b.id);
  });
}

export function toggleSortConfig(current: TaskSortConfig, field: TaskSortField): TaskSortConfig {
  if (current.field === field) {
    return {
      field,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return {
    field,
    direction: field === 'createdAt' ? 'desc' : 'asc',
  };
}
