import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Eye,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TaskPackage } from '../shared/types.ts';
import {
  formatTasksAsCsv,
  formatTasksAsJson,
  triggerTextDownload,
} from '../lib/taskAnalytics.ts';
import {
  extractRepoShortName,
  filterTasks,
  getTaskDisplayName,
  sortTasks,
  toggleSortConfig,
  type TaskSortConfig,
  type TaskSortField,
  type TaskStatusFilter,
} from '../lib/taskTableUtils.ts';
import { StatusText } from './StatusText.tsx';

interface TaskListTableProps {
  tasks: TaskPackage[];
  loading: boolean;
  selectedTaskId: string | null;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  hideInlineSearch?: boolean;
  onSelectTask: (task: TaskPackage) => void;
  onRunTask: (taskId: string) => void;
  onRevalidateTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}

const FILTER_OPTIONS: Array<{ value: TaskStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'in-progress', label: 'In-Progress' },
  { value: 'validated', label: 'Validated' },
  { value: 'failed', label: 'Failed' },
];

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function SortIndicator({
  field,
  activeSort,
}: {
  field: TaskSortField;
  activeSort: TaskSortConfig;
}) {
  if (activeSort.field !== field) {
    return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />;
  }
  return activeSort.direction === 'asc' ? (
    <ArrowUp className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
  );
}

function getAriaSort(
  field: TaskSortField,
  activeSort: TaskSortConfig
): 'ascending' | 'descending' | 'none' {
  if (activeSort.field !== field) return 'none';
  return activeSort.direction === 'asc' ? 'ascending' : 'descending';
}

export function TaskListTable({
  tasks,
  loading,
  selectedTaskId,
  searchQuery,
  onSearchQueryChange,
  hideInlineSearch = false,
  onSelectTask,
  onRunTask,
  onRevalidateTask,
  onDeleteTask,
}: TaskListTableProps) {
  const [filter, setFilter] = useState<TaskStatusFilter>('all');
  const [internalQuery, setInternalQuery] = useState('');
  const [sortConfig, setSortConfig] = useState<TaskSortConfig>({
    field: 'createdAt',
    direction: 'desc',
  });

  const activeQuery = searchQuery !== undefined ? searchQuery : internalQuery;
  const setActiveQuery = (value: string) => {
    if (onSearchQueryChange) {
      onSearchQueryChange(value);
    } else {
      setInternalQuery(value);
    }
  };

  const handleSort = (field: TaskSortField) => {
    setSortConfig((current) => toggleSortConfig(current, field));
  };

  const counts = useMemo(() => {
    return {
      all: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      'in-progress': tasks.filter((t) => t.status === 'in-progress').length,
      validated: tasks.filter((t) => t.status === 'validated').length,
      failed: tasks.filter((t) => t.status === 'failed').length,
    };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    const filtered = filterTasks(tasks, {
      query: activeQuery,
      statusFilter: filter,
    });
    return sortTasks(filtered, sortConfig);
  }, [tasks, activeQuery, filter, sortConfig]);

  return (
    <section
      aria-labelledby="task-list-heading"
      className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
        <div>
          <h2
            id="task-list-heading"
            className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Generated Task Packages
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Track pending queues, active pipeline runs, validated evidence packages, and gate failures.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {!hideInlineSearch && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={activeQuery}
                onChange={(e) => setActiveQuery(e.target.value)}
                placeholder="Search task name, repo URL, or status..."
                aria-label="Filter generated tasks"
                className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:w-64 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          <div
            role="tablist"
            aria-label="Filter tasks by status"
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={filter === opt.value}
                onClick={() => setFilter(opt.value)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  filter === opt.value
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label} ({counts[opt.value]})
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={visibleTasks.length === 0}
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 10);
                triggerTextDownload(
                  formatTasksAsCsv(visibleTasks),
                  `coding-tasks-${stamp}.csv`,
                  'text/csv;charset=utf-8'
                );
              }}
              aria-label="Export current task list as CSV"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={visibleTasks.length === 0}
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 10);
                triggerTextDownload(
                  formatTasksAsJson(visibleTasks),
                  `coding-tasks-${stamp}.json`,
                  'application/json;charset=utf-8'
                );
              }}
              aria-label="Export current task list as JSON"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="divide-y divide-slate-100 px-6 py-2 dark:divide-slate-800">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex h-16 items-center justify-between gap-4 py-3 animate-pulse">
              <div className="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-20 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No task packages match the current filter.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Adjust your search query or status filter, or use the Task Generator to analyze a repository.
          </p>
          {(activeQuery.trim() !== '' || filter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setActiveQuery('');
                setFilter('all');
              }}
              className="mt-4 inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                <th scope="col" aria-sort={getAriaSort('name', sortConfig)} className="px-6 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort('name')}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded whitespace-nowrap dark:text-slate-300 dark:hover:text-slate-100"
                  >
                    <span>Task & Repository</span>
                    <SortIndicator field="name" activeSort={sortConfig} />
                  </button>
                </th>
                <th scope="col" aria-sort={getAriaSort('status', sortConfig)} className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort('status')}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded whitespace-nowrap dark:text-slate-300 dark:hover:text-slate-100"
                  >
                    <span>Status</span>
                    <SortIndicator field="status" activeSort={sortConfig} />
                  </button>
                </th>
                <th scope="col" className="px-4 py-3 whitespace-nowrap">Version</th>
                <th scope="col" className="px-4 py-3 whitespace-nowrap">Pipeline</th>
                <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">Gates / Mutation</th>
                <th
                  scope="col"
                  aria-sort={getAriaSort('createdAt', sortConfig)}
                  className="px-4 py-3 text-right"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('createdAt')}
                    className="inline-flex items-center justify-end gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded whitespace-nowrap dark:text-slate-300 dark:hover:text-slate-100"
                  >
                    <span>Created</span>
                    <SortIndicator field="createdAt" activeSort={sortConfig} />
                  </button>
                </th>
                <th scope="col" className="px-6 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {visibleTasks.map((task) => {
                const passedStages = task.stages.filter((s) => s.state === 'passed').length;
                const activeStage = task.stages.find((s) => s.state === 'running');
                const evidence = task.validationEvidence;
                const gatesPassed = evidence ? evidence.gates.filter((g) => g.passed).length : null;
                const gatesTotal = evidence ? evidence.gates.length : null;
                const isSelected = selectedTaskId === task.id;

                return (
                  <tr
                    key={task.id}
                    onClick={() => onSelectTask(task)}
                    className={`cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                    }`}
                  >
                    <td className="px-6 py-3.5 align-top">
                      <div className="max-w-md">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {getTaskDisplayName(task)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{extractRepoShortName(task.repoUrl)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{task.id}</span>
                          {task.repositoryProfile?.language && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{task.repositoryProfile.language}</span>
                            </>
                          )}
                        </div>
                        {task.errorMessage && (
                          <p className="mt-1 text-xs text-red-700 dark:text-red-400 line-clamp-1">
                            {task.errorMessage}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <StatusText status={task.status} />
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="font-mono text-xs text-slate-700 dark:text-slate-300">
                        <div>{task.branch}</div>
                        <div className="mt-0.5 text-slate-400 dark:text-slate-500">
                          {task.repositoryProfile?.commitSha
                            ? task.repositoryProfile.commitSha.slice(0, 10)
                            : 'uninspected'}
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                        <span className="font-mono font-medium">
                          {passedStages}/{task.stages.length}
                        </span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">stages</span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                        {activeStage
                          ? activeStage.label
                          : task.status === 'pending'
                            ? 'Awaiting execution'
                            : task.status === 'validated'
                              ? 'Evidence verified'
                              : 'Inspect diagnostics'}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                      {evidence ? (
                        <div>
                          <div className="text-slate-900 dark:text-slate-100">
                            {gatesPassed}/{gatesTotal} gates
                          </div>
                          <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                            {evidence.mutationReport.killRatePercent}% mutants killed
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">—</span>
                      )}
                    </td>

                    <td
                      title={`Created ${task.createdAt}`}
                      className="px-4 py-3.5 text-right align-top font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400"
                    >
                      {formatRelativeTime(task.createdAt)}
                    </td>

                    <td
                      className="px-6 py-3.5 text-right align-top"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(task.status === 'pending' || task.status === 'failed') && (
                          <button
                            type="button"
                            onClick={() => onRunTask(task.id)}
                            title="Run full pipeline"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>{task.status === 'failed' ? 'Retry' : 'Run'}</span>
                          </button>
                        )}

                        {task.referenceImplementation && task.testSuite && task.status !== 'in-progress' && (
                          <button
                            type="button"
                            onClick={() => onRevalidateTask(task.id)}
                            title="Re-run deterministic sandbox validation"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            <span>Revalidate</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onSelectTask(task)}
                          title="Inspect task package"
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 whitespace-nowrap shrink-0 dark:text-blue-400 dark:hover:bg-blue-950/40"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteTask(task.id)}
                          aria-label={`Delete task ${task.id}`}
                          title="Delete task package"
                          className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
