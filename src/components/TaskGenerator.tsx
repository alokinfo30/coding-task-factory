import { ArrowRight, GitBranch, Globe, Loader2, Play, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { SampleRepositoryPreset, TaskPackage } from '../shared/types.ts';
import { createTaskAnalysis } from '../lib/api.ts';

interface TaskGeneratorProps {
  presets: SampleRepositoryPreset[];
  onTaskCreated: (task: TaskPackage) => void;
  compact?: boolean;
}

export function TaskGenerator({ presets, onTaskCreated, compact = false }: TaskGeneratorProps) {
  const [repoUrl, setRepoUrl] = useState(presets[0]?.repoUrl ?? 'https://github.com/acme-eng/ledger-api');
  const [branch, setBranch] = useState(presets[0]?.branch ?? 'main');
  const [featureFocus, setFeatureFocus] = useState('');
  const [autoStart, setAutoStart] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyPreset = (preset: SampleRepositoryPreset) => {
    setRepoUrl(preset.repoUrl);
    setBranch(preset.branch);
    setFeatureFocus(preset.suggestedFocus);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedUrl = repoUrl.trim();
    const trimmedBranch = branch.trim();

    if (!trimmedUrl) {
      setError('Enter an HTTPS repository URL (for example, https://github.com/owner/repo).');
      return;
    }
    if (!trimmedBranch) {
      setError('Enter a target branch name (for example, main).');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createTaskAnalysis({
        repoUrl: trimmedUrl,
        branch: trimmedBranch,
        featureFocus: featureFocus.trim() || undefined,
        autoStart,
      });
      onTaskCreated(created);
      setNotice(
        autoStart
          ? `Analysis pipeline initiated for ${created.repoUrl} (${created.branch}).`
          : `Queued pending analysis task for ${created.repoUrl} (${created.branch}).`
      );
      setFeatureFocus('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate repository analysis.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="task-generator-heading"
      className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <h2
            id="task-generator-heading"
            className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Generate Feature Task Package
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Inspect a repository at its exact Git commit, verify baseline tests, and run the separated generation and validation pipeline.
          </p>
        </div>
      </div>

      {presets.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-slate-100 py-3 text-xs dark:border-slate-800/80">
          <span className="font-medium text-slate-500 dark:text-slate-400">Sample repositories:</span>
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className="inline-flex items-center gap-1 font-medium text-blue-600 transition-colors hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap shrink-0"
            >
              <span>{preset.name}</span>
              <span className="text-slate-400 dark:text-slate-500">({preset.branch})</span>
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className={`grid gap-4 ${compact ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1 md:grid-cols-12'}`}>
          <div className="md:col-span-8 lg:col-span-8">
            <label
              htmlFor="repo-url-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Repository URL
            </label>
            <div className="relative mt-1.5">
              <Globe
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="repo-url-input"
                name="repoUrl"
                type="url"
                required
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/owner/repository"
                className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-9 pr-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="md:col-span-4 lg:col-span-4">
            <label
              htmlFor="branch-name-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Branch Name
            </label>
            <div className="relative mt-1.5">
              <GitBranch
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="branch-name-input"
                name="branch"
                type="text"
                required
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-9 pr-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="feature-focus-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Feature Focus <span className="font-normal text-slate-400">(optional — leave blank for automatic discovery)</span>
          </label>
          <input
            id="feature-focus-input"
            name="featureFocus"
            type="text"
            value={featureFocus}
            onChange={(e) => setFeatureFocus(e.target.value)}
            placeholder="e.g., Add expiring read-only share tokens with revocation and audit tracking"
            className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setAutoStart(true)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoStart
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Start Immediately
            </button>
            <button
              type="button"
              onClick={() => setAutoStart(false)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                !autoStart
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Queue as Pending
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 dark:focus-visible:ring-offset-slate-900"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Initiating...</span>
              </>
            ) : autoStart ? (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Start Analysis</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Queue Task</span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        )}

        {notice && !error && (
          <div
            role="status"
            className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            {notice}
          </div>
        )}
      </form>
    </section>
  );
}
