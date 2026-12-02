import {
  FileCode2,
  FolderGit2,
  LayoutDashboard,
  Menu,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SampleRepositoryPreset, TaskPackage } from './shared/types.ts';
import { StatusText } from './components/StatusText.tsx';
import { TaskGenerator } from './components/TaskGenerator.tsx';
import { TaskListTable } from './components/TaskListTable.tsx';
import { TaskPackageInspector } from './components/TaskPackageInspector.tsx';
import { ValidatedTrendChart } from './components/ValidatedTrendChart.tsx';
import {
  deleteTaskPackage,
  fetchPresets,
  fetchTasks,
  revalidateTaskPackage,
  startTaskPipeline,
} from './lib/api.ts';

type WorkspaceView = 'dashboard' | 'generator' | 'packages' | 'security';

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string; Icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'generator', label: 'Task Generator', Icon: FolderGit2 },
  { id: 'packages', label: 'Packages', Icon: FileCode2 },
  { id: 'security', label: 'Security & Mutation', Icon: ShieldCheck },
];

export default function App() {
  const [view, setView] = useState<WorkspaceView>('dashboard');
  const [tasks, setTasks] = useState<TaskPackage[]>([]);
  const [presets, setPresets] = useState<SampleRepositoryPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [revalidatingId, setRevalidatingId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [dashboardSearchQuery, setDashboardSearchQuery] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [taskList, presetList] = await Promise.all([fetchTasks(), fetchPresets()]);
      setTasks(taskList);
      setPresets(presetList);
      setError(null);
      setSelectedTaskId((current) => current ?? taskList[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load task packages.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Poll automatically whenever any task is actively in-progress
  const hasActiveRun = useMemo(() => tasks.some((t) => t.status === 'in-progress'), [tasks]);

  useEffect(() => {
    if (!hasActiveRun) return;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasActiveRun, loadData]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? tasks[0] ?? null,
    [tasks, selectedTaskId]
  );

  const summary = useMemo(() => {
    const validated = tasks.filter((t) => t.status === 'validated');
    const avgMutation =
      validated.length > 0
        ? Math.round(
            validated.reduce((acc, t) => acc + (t.validationEvidence?.mutationReport.killRatePercent ?? 0), 0) /
              validated.length
          )
        : 0;
    return {
      total: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      inProgress: tasks.filter((t) => t.status === 'in-progress').length,
      validated: validated.length,
      failed: tasks.filter((t) => t.status === 'failed').length,
      avgMutation,
    };
  }, [tasks]);

  const handleTaskCreated = (task: TaskPackage) => {
    setTasks((prev) => [task, ...prev.filter((t) => t.id !== task.id)]);
    setSelectedTaskId(task.id);
    if (view === 'generator') {
      setView('dashboard');
    }
    window.setTimeout(() => {
      void loadData(true);
    }, 600);
  };

  const handleRunTask = async (taskId: string) => {
    try {
      setError(null);
      await startTaskPipeline(taskId);
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: 'in-progress', errorMessage: undefined } : t))
      );
      setSelectedTaskId(taskId);
      window.setTimeout(() => {
        void loadData(true);
      }, 600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start pipeline run.');
    }
  };

  const handleRevalidateTask = async (taskId: string) => {
    setRevalidatingId(taskId);
    setError(null);
    try {
      const updated = await revalidateTaskPackage(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      setSelectedTaskId(taskId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revalidate task package.');
    } finally {
      setRevalidatingId(null);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await deleteTaskPackage(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      if (selectedTaskId === taskId) {
        setSelectedTaskId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete task package.');
    }
  };

  const viewTitle: Record<WorkspaceView, string> = {
    dashboard: 'Dashboard',
    generator: 'Task Generator',
    packages: 'Task Packages',
    security: 'Security & Mutation Evidence',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-16 items-center border-b border-slate-200 px-6 dark:border-slate-800">
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100">
              Coding Task Factory
            </span>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Workspace navigation">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
              {darkMode ? (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/40"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 flex w-64 flex-col bg-white dark:bg-slate-900">
              <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
                <span className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Coding Task Factory
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 p-3">
                {NAV_ITEMS.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setView(id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${
                      view === id
                        ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-6 border-b border-slate-200 bg-white/95 px-6 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-4 w-4" />
              </button>
              <nav
                aria-label="Breadcrumb"
                className="flex items-center gap-2 text-sm whitespace-nowrap truncate"
              >
                <span className="text-slate-500 dark:text-slate-400">Workspace</span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {viewTitle[view]}
                </span>
              </nav>
            </div>

            <button
              type="button"
              onClick={() => setView('generator')}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Analysis</span>
            </button>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-6 py-6">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                {error}
              </div>
            )}

            {view === 'dashboard' && (
              <>
                {/* Summary Strip */}
                <div className="grid grid-cols-2 divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Pending Queue
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {summary.pending}
                    </div>
                  </div>
                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      In-Progress Runs
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold text-amber-700 tabular-nums dark:text-amber-400">
                      {summary.inProgress}
                    </div>
                  </div>
                  <div className="p-5 border-t border-slate-200 sm:border-t-0 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Validated Packages
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {summary.validated}
                    </div>
                  </div>
                  <div className="p-5 border-t border-slate-200 sm:border-t-0 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Avg Mutation Kill Rate
                    </div>
                    <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                      {summary.validated > 0 ? `${summary.avgMutation}%` : '—'}
                    </div>
                  </div>
                </div>

                <ValidatedTrendChart tasks={tasks} />

                <TaskGenerator
                  presets={presets}
                  onTaskCreated={handleTaskCreated}
                  compact
                />

                {/* Dashboard Search Bar */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 max-w-xl">
                    <Search
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="dashboard-task-search"
                      type="search"
                      value={dashboardSearchQuery}
                      onChange={(e) => setDashboardSearchQuery(e.target.value)}
                      placeholder="Search tasks by name, repository URL, or status (pending, in-progress, validated)..."
                      aria-label="Search tasks by name, repository URL, or status"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-20 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    {dashboardSearchQuery.trim() !== '' && (
                      <button
                        type="button"
                        onClick={() => setDashboardSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click column headers in the table below to sort by name, status, or creation date.
                  </p>
                </div>

                <TaskListTable
                  tasks={tasks}
                  loading={loading}
                  selectedTaskId={selectedTask?.id ?? null}
                  searchQuery={dashboardSearchQuery}
                  onSearchQueryChange={setDashboardSearchQuery}
                  hideInlineSearch
                  onSelectTask={(task) => setSelectedTaskId(task.id)}
                  onRunTask={handleRunTask}
                  onRevalidateTask={handleRevalidateTask}
                  onDeleteTask={handleDeleteTask}
                />

                {selectedTask && (
                  <TaskPackageInspector
                    task={selectedTask}
                    onRunTask={handleRunTask}
                    onRevalidateTask={handleRevalidateTask}
                    revalidating={revalidatingId === selectedTask.id}
                  />
                )}
              </>
            )}

            {view === 'generator' && (
              <div className="space-y-6">
                <TaskGenerator presets={presets} onTaskCreated={handleTaskCreated} />

                <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Bundled Reference Repositories
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Each bundled repository is initialized with an authentic Git commit history and executable Node.js test suite for deterministic end-to-end verification.
                  </p>
                  <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                    {presets.map((preset) => (
                      <div
                        key={preset.id}
                        className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {preset.name}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {preset.repoUrl} · branch {preset.branch} · {preset.language}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            {preset.description}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {view === 'packages' && (
              <div className="space-y-6">
                <TaskListTable
                  tasks={tasks}
                  loading={loading}
                  selectedTaskId={selectedTask?.id ?? null}
                  onSelectTask={(task) => setSelectedTaskId(task.id)}
                  onRunTask={handleRunTask}
                  onRevalidateTask={handleRevalidateTask}
                  onDeleteTask={handleDeleteTask}
                />
                {selectedTask && (
                  <TaskPackageInspector
                    task={selectedTask}
                    onRunTask={handleRunTask}
                    onRevalidateTask={handleRevalidateTask}
                    revalidating={revalidatingId === selectedTask.id}
                  />
                )}
              </div>
            )}

            {view === 'security' && (
              <div className="space-y-6">
                <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Security & Mutation Verification Summary
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Every task package must pass starting-commit verification, baseline execution, patch confinement, regression safety, SAST static analysis, dependency audit, and mutation kill-rate enforcement before being marked Validated.
                  </p>

                  <div className="mt-5 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2.5 pr-4">Task Package</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5 pr-4 text-right">SAST Findings</th>
                          <th className="py-2.5 pr-4 text-right">Deps Flagged</th>
                          <th className="py-2.5 pr-4 text-right">Mutants Killed</th>
                          <th className="py-2.5 text-right">Integrity Digest</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {tasks.map((task) => {
                          const ev = task.validationEvidence;
                          return (
                            <tr
                              key={task.id}
                              onClick={() => {
                                setSelectedTaskId(task.id);
                                setView('packages');
                              }}
                              className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                                {task.specification?.title ?? task.repoUrl}
                              </td>
                              <td className="py-3 pr-4">
                                <StatusText status={task.status} />
                              </td>
                              <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {ev ? ev.sastFindings.length : '—'}
                              </td>
                              <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {ev ? ev.dependencyAudit.flaggedCount : '—'}
                              </td>
                              <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {ev
                                  ? `${ev.mutationReport.killed + ev.mutationReport.timedOut}/${ev.mutationReport.totalMutants} (${ev.mutationReport.killRatePercent}%)`
                                  : '—'}
                              </td>
                              <td className="py-3 text-right font-mono text-slate-500 dark:text-slate-400">
                                {ev ? ev.integritySha256.slice(0, 14) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
