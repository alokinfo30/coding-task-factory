import {
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  TestTube2,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { StageState, TaskPackage } from '../shared/types.ts';
import { StatusText } from './StatusText.tsx';

interface TaskPackageInspectorProps {
  task: TaskPackage;
  onClose?: () => void;
  onRunTask: (taskId: string) => void;
  onRevalidateTask: (taskId: string) => void;
  revalidating?: boolean;
}

type InspectorTab = 'overview' | 'requirements' | 'implementation' | 'tests' | 'evidence';

function StageIcon({ state }: { state: StageState }) {
  if (state === 'passed') {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  if (state === 'running') {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  }
  if (state === 'failed') {
    return <XCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />;
  }
  return <Clock className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />;
}

export function TaskPackageInspector({
  task,
  onClose,
  onRunTask,
  onRevalidateTask,
  revalidating = false,
}: TaskPackageInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('overview');
  const [selectedPatchIndex, setSelectedPatchIndex] = useState(0);
  const [selectedTestIndex, setSelectedTestIndex] = useState(0);

  const exportJsonPackage = () => {
    const blob = new Blob([JSON.stringify(task, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${task.id}-package.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'overview', label: 'Overview & Pipeline' },
    { id: 'requirements', label: 'Requirements' },
    { id: 'implementation', label: 'Reference Patch' },
    { id: 'tests', label: 'Test Suite' },
    { id: 'evidence', label: 'Validation Evidence' },
  ];

  const patches = task.referenceImplementation?.patches ?? [];
  const activePatch = patches[selectedPatchIndex] ?? patches[0];
  const testFiles = task.testSuite?.testFiles ?? [];
  const activeTestFile = testFiles[selectedTestIndex] ?? testFiles[0];
  const evidence = task.validationEvidence;

  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-5 lg:flex-row lg:items-start lg:justify-between dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <StatusText status={task.status} />
            <span aria-hidden="true">·</span>
            <span className="font-mono">{task.id}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{task.branch}</span>
            {task.repositoryProfile?.commitSha && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{task.repositoryProfile.commitSha.slice(0, 12)}</span>
              </>
            )}
          </div>
          <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {task.specification?.title ?? task.featureFocus ?? task.repoUrl}
          </h2>
          <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 break-all">
            {task.repoUrl}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(task.status === 'pending' || task.status === 'failed') && (
            <button
              type="button"
              onClick={() => onRunTask(task.id)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{task.status === 'failed' ? 'Retry Pipeline' : 'Start Pipeline'}</span>
            </button>
          )}

          {task.referenceImplementation && task.testSuite && task.status !== 'in-progress' && (
            <button
              type="button"
              disabled={revalidating}
              onClick={() => onRevalidateTask(task.id)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${revalidating ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Revalidate Sandbox</span>
            </button>
          )}

          <button
            type="button"
            onClick={exportJsonPackage}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {task.errorMessage && (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-6 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          {task.errorMessage}
        </div>
      )}

      <div className="border-b border-slate-200 px-6 dark:border-slate-800 overflow-x-auto">
        <nav className="flex items-center gap-6" aria-label="Task package sections">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 py-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="p-6">
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Separated Execution Pipeline
              </h3>
              <ol className="mt-4 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                {task.stages.map((stage, idx) => (
                  <li key={stage.key} className="flex items-start justify-between gap-4 py-3">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">
                        <StageIcon state={stage.state} />
                      </div>
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {String(idx + 1).padStart(2, '0')}. {stage.label}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {stage.summary ?? (stage.state === 'running' ? 'Executing stage...' : 'Queued')}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap dark:text-slate-500">
                      {stage.durationMs !== undefined ? `${stage.durationMs}ms` : '—'}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="lg:col-span-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Starting Repository Metadata
              </h3>
              {task.repositoryProfile ? (
                <dl className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs dark:divide-slate-800 dark:border-slate-800">
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Starting Commit</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.commitSha.slice(0, 16)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Branch</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.branch}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Language & Framework</dt>
                    <dd className="text-right text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.language} · {task.repositoryProfile.framework}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Package Manager</dt>
                    <dd className="font-mono text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.packageManager}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Test Infrastructure</dt>
                    <dd className="text-right text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.testFramework}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Working Tree</dt>
                    <dd className="text-slate-900 dark:text-slate-100">
                      {task.repositoryProfile.isCleanWorkingTree ? 'Clean' : 'Modified'} ·{' '}
                      <span className="font-mono tabular-nums">{task.repositoryProfile.fileCount}</span> files
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                  Repository metadata will populate once Stage 01 inspects the branch and commit history.
                </p>
              )}
            </div>
          </div>
        )}

        {activeTab === 'requirements' && (
          <div>
            {!task.specification ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Feature requirements have not been generated yet. Run the pipeline to inspect requirements and traceability.
              </p>
            ) : (
              <div className="space-y-8">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="lg:col-span-7 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Problem Statement
                    </h3>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {task.specification.problemStatement}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {task.specification.businessContext}
                    </p>
                  </div>
                  <div className="lg:col-span-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Scope & Affected Files
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Difficulty: <span className="font-medium capitalize text-slate-900 dark:text-slate-100">{task.specification.difficulty}</span>
                    </div>
                    <ul className="space-y-1 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {task.specification.affectedFiles.map((file) => (
                        <li key={file}>{file}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-8 border-t border-slate-100 pt-6 lg:grid-cols-2 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Acceptance Criteria
                    </h3>
                    <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                      {task.specification.acceptanceCriteria.map((ac) => (
                        <li key={ac.id} className="py-3">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                              {ac.id}
                            </span>
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {ac.description}
                            </span>
                          </div>
                          <p className="mt-1 pl-9 text-xs text-slate-600 dark:text-slate-400">
                            Observable outcome: {ac.observableOutcome}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Security Requirements (OWASP)
                    </h3>
                    <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                      {task.specification.securityRequirements.map((sec) => (
                        <li key={sec.id} className="py-3">
                          <div className="flex items-baseline gap-2 text-xs">
                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              {sec.id}
                            </span>
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {sec.category}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                            {sec.requirement}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Requirements Traceability Matrix
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-4">ID</th>
                          <th className="py-2 pr-4">Requirement</th>
                          <th className="py-2 pr-4">Affected Files</th>
                          <th className="py-2 pr-4">Test Categories</th>
                          <th className="py-2">Verification Method</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {task.specification.traceabilityMatrix.map((row) => (
                          <tr key={row.requirementId}>
                            <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {row.requirementId}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                              {row.requirementSummary}
                            </td>
                            <td className="py-2.5 pr-4 font-mono text-slate-600 dark:text-slate-400">
                              {row.affectedFiles.join(', ')}
                            </td>
                            <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">
                              {row.testCategories.join(' · ')}
                            </td>
                            <td className="py-2.5 text-slate-600 dark:text-slate-400">
                              {row.verificationMethod}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'implementation' && (
          <div>
            {!task.referenceImplementation || patches.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Reference implementation patches are not available yet.
              </p>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  {task.referenceImplementation.summary}
                </p>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Architectural Decisions
                    </h4>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                      {task.referenceImplementation.architecturalDecisions.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Security Controls Applied
                    </h4>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-400">
                      {task.referenceImplementation.securityControlsApplied.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    {patches.map((patch, idx) => (
                      <button
                        key={patch.path}
                        type="button"
                        onClick={() => setSelectedPatchIndex(idx)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                          idx === selectedPatchIndex
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{patch.path}</span>
                        <span className="text-slate-400">({patch.action})</span>
                      </button>
                    ))}
                  </div>

                  {activePatch && (
                    <div className="mt-4">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Rationale: {activePatch.rationale}
                      </p>
                      <pre className="mt-2 max-h-[420px] overflow-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
                        <code>{activePatch.content}</code>
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'tests' && (
          <div>
            {!task.testSuite || testFiles.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Independent test artifacts have not been authored yet.
              </p>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-slate-700 dark:text-slate-300">{task.testSuite.summary}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {testFiles.map((tf, idx) => (
                    <button
                      key={tf.path}
                      type="button"
                      onClick={() => setSelectedTestIndex(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                        idx === selectedTestIndex
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <TestTube2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tf.path}</span>
                    </button>
                  ))}
                </div>

                {activeTestFile && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>Categories: {activeTestFile.categories.join(' · ')}</span>
                      <span aria-hidden="true">/</span>
                      <span className="font-mono">
                        Covers: {activeTestFile.coveredRequirementIds.join(', ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {activeTestFile.rationale}
                    </p>
                    <pre className="max-h-[420px] overflow-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
                      <code>{activeTestFile.content}</code>
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'evidence' && (
          <div>
            {!evidence ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Validation evidence is generated after the sandbox verification stage completes.
              </p>
            ) : (
              <div className="space-y-8">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 text-xs dark:border-slate-800">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="font-medium">
                      {evidence.allMandatoryGatesPassed
                        ? 'All Mandatory Verification Gates Passed'
                        : 'Validation Blocked — Mandatory Gate Failure'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-500 dark:text-slate-400">
                    SHA-256: {evidence.integritySha256.slice(0, 24)}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Mandatory Validation Gates
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-4">Gate</th>
                          <th className="py-2 pr-4">Result</th>
                          <th className="py-2">Verification Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {evidence.gates.map((gate) => (
                          <tr key={gate.id}>
                            <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                              {gate.label}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  gate.passed
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {gate.passed ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>{gate.passed ? 'Passed' : 'Failed'}</span>
                              </span>
                            </td>
                            <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                              {gate.detail}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Mutation Testing Results
                    </h3>
                    <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                      {evidence.mutationReport.killed} killed · {evidence.mutationReport.survived} survived ·{' '}
                      {evidence.mutationReport.killRatePercent}% kill rate
                    </span>
                  </div>
                  {evidence.mutationReport.mutants.length > 0 ? (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <th className="py-2 pr-3">ID</th>
                            <th className="py-2 pr-3">Location</th>
                            <th className="py-2 pr-3">Operator</th>
                            <th className="py-2 pr-3">Outcome</th>
                            <th className="py-2 text-right">Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {evidence.mutationReport.mutants.map((mut) => (
                            <tr key={mut.id}>
                              <td className="py-2 pr-3 font-mono text-slate-500">{mut.id}</td>
                              <td className="py-2 pr-3 font-mono text-slate-900 dark:text-slate-100">
                                {mut.file}:{mut.line}
                              </td>
                              <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">
                                <div>{mut.operator}</div>
                                <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate max-w-md">
                                  {mut.originalSnippet} → {mut.mutatedSnippet}
                                </div>
                              </td>
                              <td className="py-2 pr-3 font-semibold">
                                <span
                                  className={
                                    mut.status === 'killed' || mut.status === 'timeout'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {mut.status === 'killed'
                                    ? 'Killed'
                                    : mut.status === 'timeout'
                                      ? 'Timed Out'
                                      : 'Survived'}
                                </span>
                              </td>
                              <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                                {mut.durationMs}ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      No mutation runs recorded.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-6 border-t border-slate-100 pt-6 lg:grid-cols-2 dark:border-slate-800">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Regression Suite Output ({evidence.regressionExecution.durationMs}ms)
                    </h4>
                    <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-slate-200 dark:border-slate-800">
                      {evidence.regressionExecution.stdout || evidence.regressionExecution.stderr || 'No output'}
                    </pre>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Feature & Security Suite Output ({evidence.featureTestExecution.durationMs}ms)
                    </h4>
                    <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-slate-200 dark:border-slate-800">
                      {evidence.featureTestExecution.stdout || evidence.featureTestExecution.stderr || 'No output'}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
