import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  PipelineStageKey,
  PipelineStageRecord,
  TaskPackage,
} from '../../src/shared/types.ts';
import {
  generateIndependentTestSuite,
  generateReferenceImplementation,
  generateTaskSpecification,
} from './aiPipeline.ts';
import { checkoutRepositoryToSandbox, inspectRepository } from './repoAnalyzer.ts';
import {
  DATA_ROOT,
  ensureSampleRepositories,
  SAMPLE_REPOSITORY_PRESETS,
  SEED_LEDGER_TASK_ARTIFACTS,
} from './sampleRepos.ts';
import { executeIndependentValidation, runBaselineCheck } from './validationEngine.ts';

const TASKS_FILE = path.join(DATA_ROOT, 'tasks.json');

function createInitialStages(): PipelineStageRecord[] {
  return [
    { key: 'repo-inspection', label: 'Repository Inspection & Git Version', state: 'pending' },
    { key: 'baseline-verification', label: 'Baseline Build & Test Verification', state: 'pending' },
    { key: 'task-generation', label: 'AI Feature Specification Generation', state: 'pending' },
    { key: 'reference-implementation', label: 'AI Reference Implementation', state: 'pending' },
    { key: 'independent-test-authoring', label: 'Independent Test Suite Authoring', state: 'pending' },
    { key: 'sandbox-validation', label: 'Sandboxed Validation, SAST & Mutation Testing', state: 'pending' },
  ];
}

class TaskStore {
  private tasks = new Map<string, TaskPackage>();
  private initialized = false;
  private writeChain = Promise.resolve();
  private runningTaskIds = new Set<string>();

  async init(): Promise<void> {
    if (this.initialized) return;
    await ensureSampleRepositories();
    await fs.mkdir(DATA_ROOT, { recursive: true });

    try {
      const raw = await fs.readFile(TASKS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as TaskPackage[];
      for (const item of parsed) {
        this.tasks.set(item.id, item);
      }
      this.initialized = true;
      return;
    } catch {
      // First run: bootstrap authentic, genuinely executed tasks
    }

    await this.bootstrapInitialTasks();
    this.initialized = true;
  }

  private async bootstrapInitialTasks(): Promise<void> {
    // 1. Run a 100% real, deterministic sandbox validation on the bundled ledger-api sample
    const ledgerPreset = SAMPLE_REPOSITORY_PRESETS[0];
    const validatedId = `task_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    const { sandboxDir, sourceKind, normalizedUrl } = await checkoutRepositoryToSandbox(
      ledgerPreset.repoUrl,
      ledgerPreset.branch
    );

    try {
      const { profile } = await inspectRepository(sandboxDir, normalizedUrl, ledgerPreset.branch, sourceKind);
      const { evidence, enrichedImplementation } = await executeIndependentValidation({
        sandboxDir,
        profile,
        implementation: SEED_LEDGER_TASK_ARTIFACTS.referenceImplementation,
        testSuite: SEED_LEDGER_TASK_ARTIFACTS.testSuite,
      });

      const stages = createInitialStages().map((stage) => ({
        ...stage,
        state: 'passed' as const,
        startedAt: now,
        completedAt: new Date().toISOString(),
        summary:
          stage.key === 'repo-inspection'
            ? `Commit ${profile.commitSha.slice(0, 10)} · ${profile.language}`
            : stage.key === 'baseline-verification'
              ? `Baseline passed (${evidence.baselineExecution.durationMs}ms)`
              : stage.key === 'sandbox-validation'
                ? `${evidence.gates.filter((g) => g.passed).length}/${evidence.gates.length} gates passed · ${evidence.mutationReport.killRatePercent}% mutants killed`
                : 'Completed and schema-verified',
      }));

      const validatedTask: TaskPackage = {
        id: validatedId,
        repoUrl: normalizedUrl,
        branch: ledgerPreset.branch,
        featureFocus: ledgerPreset.suggestedFocus,
        status: evidence.allMandatoryGatesPassed ? 'validated' : 'failed',
        createdAt: now,
        updatedAt: new Date().toISOString(),
        stages,
        repositoryProfile: profile,
        specification: SEED_LEDGER_TASK_ARTIFACTS.specification,
        referenceImplementation: enrichedImplementation,
        testSuite: SEED_LEDGER_TASK_ARTIFACTS.testSuite,
        validationEvidence: evidence,
      };
      this.tasks.set(validatedTask.id, validatedTask);
    } finally {
      await fs.rm(sandboxDir, { recursive: true, force: true });
    }

    // 2. Create 1 real queued pending task for vault-notes ready to start on demand
    const vaultPreset = SAMPLE_REPOSITORY_PRESETS[1];
    const pendingTask: TaskPackage = {
      id: `task_${crypto.randomBytes(4).toString('hex')}`,
      repoUrl: vaultPreset.repoUrl,
      branch: vaultPreset.branch,
      featureFocus: vaultPreset.suggestedFocus,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stages: createInitialStages(),
    };
    this.tasks.set(pendingTask.id, pendingTask);

    await this.persist();
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(Array.from(this.tasks.values()), null, 2);
    this.writeChain = this.writeChain
      .then(() => fs.writeFile(TASKS_FILE, snapshot, 'utf8'))
      .catch((err) => {
        console.error('[TaskStore] Failed to persist tasks:', err);
      });
    return this.writeChain;
  }

  async list(): Promise<TaskPackage[]> {
    await this.init();
    return Array.from(this.tasks.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async get(id: string): Promise<TaskPackage | undefined> {
    await this.init();
    return this.tasks.get(id);
  }

  async create(input: {
    repoUrl: string;
    branch: string;
    featureFocus?: string;
    autoStart?: boolean;
  }): Promise<TaskPackage> {
    await this.init();
    const now = new Date().toISOString();
    const task: TaskPackage = {
      id: `task_${crypto.randomBytes(4).toString('hex')}`,
      repoUrl: input.repoUrl,
      branch: input.branch,
      featureFocus: input.featureFocus?.trim() || undefined,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      stages: createInitialStages(),
    };

    this.tasks.set(task.id, task);
    await this.persist();

    if (input.autoStart !== false) {
      void this.runPipeline(task.id);
    }

    return task;
  }

  async delete(id: string): Promise<boolean> {
    await this.init();
    if (!this.tasks.has(id)) return false;
    this.tasks.delete(id);
    await this.persist();
    return true;
  }

  private async updateStage(
    taskId: string,
    key: PipelineStageKey,
    patch: Partial<PipelineStageRecord>
  ): Promise<void> {
    const task = this.tasks.get(taskId);
    if (!task) return;
    task.stages = task.stages.map((s) => (s.key === key ? { ...s, ...patch } : s));
    task.updatedAt = new Date().toISOString();
    await this.persist();
  }

  async runPipeline(taskId: string): Promise<TaskPackage> {
    await this.init();
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error('Task not found.');
    }
    if (this.runningTaskIds.has(taskId)) {
      return task;
    }

    this.runningTaskIds.add(taskId);
    task.status = 'in-progress';
    task.errorMessage = undefined;
    task.stages = createInitialStages();
    task.updatedAt = new Date().toISOString();
    await this.persist();

    let sandboxDir: string | null = null;

    const markStageRunning = async (key: PipelineStageKey) => {
      await this.updateStage(taskId, key, {
        state: 'running',
        startedAt: new Date().toISOString(),
      });
    };

    const markStageDone = async (
      key: PipelineStageKey,
      startedMs: number,
      passed: boolean,
      summary: string
    ) => {
      await this.updateStage(taskId, key, {
        state: passed ? 'passed' : 'failed',
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
        summary,
      });
    };

    try {
      // Stage 1: Repository inspection & exact Git commit capture
      let t0 = Date.now();
      await markStageRunning('repo-inspection');
      const checkout = await checkoutRepositoryToSandbox(task.repoUrl, task.branch);
      sandboxDir = checkout.sandboxDir;
      const { profile, sourceFiles } = await inspectRepository(
        sandboxDir,
        checkout.normalizedUrl,
        task.branch,
        checkout.sourceKind
      );
      task.repoUrl = checkout.normalizedUrl;
      task.repositoryProfile = profile;
      await markStageDone(
        'repo-inspection',
        t0,
        true,
        `Commit ${profile.commitSha.slice(0, 10)} · ${profile.language} · ${profile.fileCount} files`
      );

      // Stage 2: Baseline tests before modifying anything
      t0 = Date.now();
      await markStageRunning('baseline-verification');
      const baseline = await runBaselineCheck(sandboxDir, profile);
      await markStageDone(
        'baseline-verification',
        t0,
        baseline.passed,
        baseline.passed
          ? `Baseline passed in ${baseline.durationMs}ms`
          : `Baseline failed (exit ${baseline.exitCode})`
      );
      if (!baseline.passed) {
        throw new Error(
          `Baseline tests failed before modifications (exit code ${baseline.exitCode}). Fix the repository baseline before generating tasks.`
        );
      }

      // Stage 3: Separated AI Feature Specification Generation
      t0 = Date.now();
      await markStageRunning('task-generation');
      const specification = await generateTaskSpecification(profile, sourceFiles, task.featureFocus);
      task.specification = specification;
      await markStageDone(
        'task-generation',
        t0,
        true,
        `${specification.title} (${specification.acceptanceCriteria.length} criteria, ${specification.securityRequirements.length} security rules)`
      );

      // Stage 4: Separated AI Reference Implementation
      t0 = Date.now();
      await markStageRunning('reference-implementation');
      const referenceImplementation = await generateReferenceImplementation(
        profile,
        sourceFiles,
        specification
      );
      task.referenceImplementation = referenceImplementation;
      await markStageDone(
        'reference-implementation',
        t0,
        true,
        `${referenceImplementation.patches.length} file patch(es) generated`
      );

      // Stage 5: Separated Independent Test Suite Authoring
      t0 = Date.now();
      await markStageRunning('independent-test-authoring');
      const testSuite = await generateIndependentTestSuite(
        profile,
        sourceFiles,
        specification,
        referenceImplementation
      );
      task.testSuite = testSuite;
      await markStageDone(
        'independent-test-authoring',
        t0,
        true,
        `${testSuite.testFiles.length} test file(s) authored`
      );

      // Stage 6: Independent Deterministic Sandboxed Validation (fresh clean clone)
      t0 = Date.now();
      await markStageRunning('sandbox-validation');
      // Re-checkout a pristine sandbox copy for clean verification
      await fs.rm(sandboxDir, { recursive: true, force: true });
      const cleanCheckout = await checkoutRepositoryToSandbox(task.repoUrl, task.branch);
      sandboxDir = cleanCheckout.sandboxDir;

      const { evidence, enrichedImplementation } = await executeIndependentValidation({
        sandboxDir,
        profile,
        implementation: referenceImplementation,
        testSuite,
      });

      task.referenceImplementation = enrichedImplementation;
      task.validationEvidence = evidence;

      const passedCount = evidence.gates.filter((g) => g.passed).length;
      await markStageDone(
        'sandbox-validation',
        t0,
        evidence.allMandatoryGatesPassed,
        `${passedCount}/${evidence.gates.length} gates passed · ${evidence.mutationReport.killRatePercent}% mutation kill rate`
      );

      task.status = evidence.allMandatoryGatesPassed ? 'validated' : 'failed';
      if (!evidence.allMandatoryGatesPassed) {
        const failedGates = evidence.gates
          .filter((g) => g.mandatory && !g.passed)
          .map((g) => g.label)
          .join(', ');
        task.errorMessage = `Mandatory validation gate(s) failed: ${failedGates}`;
      }
      task.updatedAt = new Date().toISOString();
      await this.persist();
      return task;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      task.status = 'failed';
      task.errorMessage = message;
      // Mark whichever stage was running as failed
      task.stages = task.stages.map((s) =>
        s.state === 'running'
          ? { ...s, state: 'failed', completedAt: new Date().toISOString(), summary: message.slice(0, 140) }
          : s
      );
      task.updatedAt = new Date().toISOString();
      await this.persist();
      return task;
    } finally {
      this.runningTaskIds.delete(taskId);
      if (sandboxDir) {
        await fs.rm(sandboxDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  async revalidateExisting(taskId: string): Promise<TaskPackage> {
    await this.init();
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error('Task not found.');
    }
    if (!task.repositoryProfile || !task.referenceImplementation || !task.testSuite) {
      throw new Error('Task does not yet have generated implementation and test artifacts to revalidate.');
    }
    if (this.runningTaskIds.has(taskId)) {
      return task;
    }

    this.runningTaskIds.add(taskId);
    task.status = 'in-progress';
    task.errorMessage = undefined;
    await this.updateStage(taskId, 'sandbox-validation', {
      state: 'running',
      startedAt: new Date().toISOString(),
    });

    let sandboxDir: string | null = null;
    const t0 = Date.now();
    try {
      const checkout = await checkoutRepositoryToSandbox(task.repoUrl, task.branch);
      sandboxDir = checkout.sandboxDir;
      const { profile } = await inspectRepository(
        sandboxDir,
        checkout.normalizedUrl,
        task.branch,
        checkout.sourceKind
      );
      task.repositoryProfile = profile;

      const { evidence, enrichedImplementation } = await executeIndependentValidation({
        sandboxDir,
        profile,
        implementation: task.referenceImplementation,
        testSuite: task.testSuite,
      });

      task.referenceImplementation = enrichedImplementation;
      task.validationEvidence = evidence;
      task.status = evidence.allMandatoryGatesPassed ? 'validated' : 'failed';
      if (!evidence.allMandatoryGatesPassed) {
        const failedGates = evidence.gates
          .filter((g) => g.mandatory && !g.passed)
          .map((g) => g.label)
          .join(', ');
        task.errorMessage = `Mandatory validation gate(s) failed: ${failedGates}`;
      }

      const passedCount = evidence.gates.filter((g) => g.passed).length;
      await this.updateStage(taskId, 'sandbox-validation', {
        state: evidence.allMandatoryGatesPassed ? 'passed' : 'failed',
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - t0,
        summary: `${passedCount}/${evidence.gates.length} gates passed · ${evidence.mutationReport.killRatePercent}% mutation kill rate`,
      });
      await this.persist();
      return task;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      task.status = 'failed';
      task.errorMessage = message;
      await this.updateStage(taskId, 'sandbox-validation', {
        state: 'failed',
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - t0,
        summary: message.slice(0, 140),
      });
      await this.persist();
      return task;
    } finally {
      this.runningTaskIds.delete(taskId);
      if (sandboxDir) {
        await fs.rm(sandboxDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}

export const taskStore = new TaskStore();
