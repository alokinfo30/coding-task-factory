import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CommandExecutionEvidence,
  ReferenceImplementation,
  RepositoryProfile,
  TestSuiteArtifact,
  ValidationEvidence,
  ValidationGateResult,
} from '../../src/shared/types.ts';
import {
  assertNoSymlinkEscape,
  assertSafeRelativePath,
  runSafeCommand,
} from '../security/guards.ts';
import { auditRepositoryDependencies } from './dependencyScanner.ts';
import { runMutationTesting } from './mutationTester.ts';
import { analyzeFilesForSecurity } from './sastAnalyzer.ts';

function parseNodeTestCounts(output: string): { passed?: number; failed?: number } {
  const passMatch = output.match(/# pass\s+(\d+)/);
  const failMatch = output.match(/# fail\s+(\d+)/);
  if (passMatch || failMatch) {
    return {
      passed: passMatch ? Number(passMatch[1]) : undefined,
      failed: failMatch ? Number(failMatch[1]) : undefined,
    };
  }
  return {};
}

async function executeTestRun(
  sandboxDir: string,
  command: string[]
): Promise<CommandExecutionEvidence> {
  const [bin, ...args] = command;
  const run = await runSafeCommand(bin, args, {
    cwd: sandboxDir,
    timeoutMs: 25_000,
  });
  const combined = `${run.stdout}\n${run.stderr}`;
  const counts = parseNodeTestCounts(combined);
  return {
    command: command.join(' '),
    exitCode: run.exitCode,
    passed: run.exitCode === 0,
    durationMs: run.durationMs,
    stdout: run.stdout,
    stderr: run.stderr,
    testsPassedCount: counts.passed,
    testsFailedCount: counts.failed,
  };
}

export async function runBaselineCheck(
  sandboxDir: string,
  profile: RepositoryProfile
): Promise<CommandExecutionEvidence> {
  return executeTestRun(sandboxDir, profile.testCommand);
}

/**
 * Independent, deterministic validation engine.
 * Executes in a clean sandbox copy of the exact starting Git commit and enforces
 * every mandatory gate before allowing a task package to be marked validated.
 */
export async function executeIndependentValidation(options: {
  sandboxDir: string;
  profile: RepositoryProfile;
  implementation: ReferenceImplementation;
  testSuite: TestSuiteArtifact;
  mutationThresholdPercent?: number;
}): Promise<{
  evidence: ValidationEvidence;
  enrichedImplementation: ReferenceImplementation;
}> {
  const { sandboxDir, profile, implementation, testSuite } = options;
  const mutationThresholdPercent = options.mutationThresholdPercent ?? 70;

  // 1. Verify exact starting Git commit SHA
  const shaCheck = await runSafeCommand('git', ['rev-parse', 'HEAD'], { cwd: sandboxDir });
  const actualSha = shaCheck.exitCode === 0 ? shaCheck.stdout.trim() : 'unknown';
  const commitMatches = actualSha === profile.commitSha && actualSha !== 'unknown';

  // Identify baseline test files before applying changes
  const originalTestFiles = profile.files.filter((f) =>
    /(^|\/)(test|tests)\/.*\.(test|spec)\.[jt]s$/i.test(f)
  );

  // 2. Baseline verification BEFORE any modifications
  const baselineExecution = await executeTestRun(sandboxDir, profile.testCommand);

  // 3. Apply reference implementation patches safely (strict path & symlink confinement)
  let patchApplyPassed = true;
  let patchApplyError: string | undefined;
  const enrichedPatches = [];

  for (const patch of implementation.patches) {
    try {
      const targetAbs = assertSafeRelativePath(sandboxDir, patch.path);
      await assertNoSymlinkEscape(sandboxDir, targetAbs);

      let previousContent: string | undefined;
      try {
        previousContent = await fs.readFile(targetAbs, 'utf8');
      } catch {
        previousContent = undefined;
      }

      if (patch.action === 'delete') {
        await fs.rm(targetAbs, { force: true });
      } else {
        await fs.mkdir(path.dirname(targetAbs), { recursive: true });
        await fs.writeFile(targetAbs, patch.content, 'utf8');
      }

      enrichedPatches.push({
        ...patch,
        previousContent,
      });
    } catch (err) {
      patchApplyPassed = false;
      patchApplyError = err instanceof Error ? err.message : String(err);
      enrichedPatches.push(patch);
      break;
    }
  }

  const enrichedImplementation: ReferenceImplementation = {
    ...implementation,
    patches: enrichedPatches,
  };

  // 4. Re-run original regression suite BEFORE writing new feature tests
  const regressionCommand =
    profile.testCommand[0] === 'node' && originalTestFiles.length > 0
      ? ['node', '--test', ...originalTestFiles]
      : profile.testCommand;

  const regressionExecution = patchApplyPassed
    ? await executeTestRun(sandboxDir, regressionCommand)
    : {
        command: regressionCommand.join(' '),
        exitCode: 1,
        passed: false,
        durationMs: 0,
        stdout: '',
        stderr: 'Skipped because reference patch failed to apply.',
      };

  // 5. Write generated test files safely & execute them
  const writtenTestPaths: string[] = [];
  let testWriteError: string | undefined;

  if (patchApplyPassed) {
    for (const tf of testSuite.testFiles) {
      try {
        const targetAbs = assertSafeRelativePath(sandboxDir, tf.path);
        await assertNoSymlinkEscape(sandboxDir, targetAbs);
        await fs.mkdir(path.dirname(targetAbs), { recursive: true });
        await fs.writeFile(targetAbs, tf.content, 'utf8');
        writtenTestPaths.push(tf.path);
      } catch (err) {
        testWriteError = err instanceof Error ? err.message : String(err);
        break;
      }
    }
  }

  const featureTestCommand =
    profile.testCommand[0] === 'node' && writtenTestPaths.length > 0
      ? ['node', '--test', ...writtenTestPaths]
      : profile.testCommand;

  const featureTestExecution =
    patchApplyPassed && !testWriteError
      ? await executeTestRun(sandboxDir, featureTestCommand)
      : {
          command: featureTestCommand.join(' '),
          exitCode: 1,
          passed: false,
          durationMs: 0,
          stdout: '',
          stderr: testWriteError ?? 'Skipped because patch failed to apply.',
        };

  // 6. Static Security Analysis (SAST) on all added/modified source + test files
  const filesToScan = [
    ...enrichedPatches
      .filter((p) => p.action !== 'delete')
      .map((p) => ({ path: p.path, content: p.content })),
    ...testSuite.testFiles.map((t) => ({ path: t.path, content: t.content })),
  ];
  const sastResult = analyzeFilesForSecurity(filesToScan);

  // 7. Dependency Security Audit
  const dependencyAudit = await auditRepositoryDependencies(sandboxDir);

  // 8. Real Mutation Testing against modified implementation files
  const combinedTestCommand =
    profile.testCommand[0] === 'node'
      ? ['node', '--test', ...originalTestFiles, ...writtenTestPaths]
      : profile.testCommand;

  const mutationReport =
    patchApplyPassed && regressionExecution.passed && featureTestExecution.passed
      ? await runMutationTesting({
          sandboxDir,
          targetFiles: enrichedPatches
            .filter((p) => p.action !== 'delete')
            .map((p) => ({ path: p.path, content: p.content })),
          testCommand: combinedTestCommand,
          maxMutants: 10,
          thresholdPercent: mutationThresholdPercent,
        })
      : {
          totalMutants: 0,
          killed: 0,
          survived: 0,
          timedOut: 0,
          killRatePercent: 0,
          thresholdPercent: mutationThresholdPercent,
          passed: false,
          mutants: [],
        };

  // 9. Mandatory Gate Evaluation
  const gates: ValidationGateResult[] = [
    {
      id: 'starting_commit',
      label: 'Starting Git Commit Verified',
      mandatory: true,
      passed: commitMatches,
      detail: commitMatches
        ? `Verified commit ${actualSha.slice(0, 12)} on ${profile.branch}`
        : `Expected ${profile.commitSha.slice(0, 12)}, got ${actualSha.slice(0, 12)}`,
    },
    {
      id: 'baseline_tests',
      label: 'Baseline Repository Tests',
      mandatory: true,
      passed: baselineExecution.passed,
      detail: baselineExecution.passed
        ? `Passed in ${baselineExecution.durationMs}ms (${baselineExecution.testsPassedCount ?? 'ok'} tests)`
        : `Failed with exit code ${baselineExecution.exitCode}`,
    },
    {
      id: 'patch_apply',
      label: 'Reference Patch Confinement & Application',
      mandatory: true,
      passed: patchApplyPassed,
      detail: patchApplyPassed
        ? `Applied ${enrichedPatches.length} file patch(es) cleanly inside sandbox`
        : patchApplyError ?? 'Failed to apply reference patches',
    },
    {
      id: 'regression_tests',
      label: 'Original Regression Test Suite',
      mandatory: true,
      passed: regressionExecution.passed,
      detail: regressionExecution.passed
        ? `Passed in ${regressionExecution.durationMs}ms (${regressionExecution.testsPassedCount ?? 'ok'} tests)`
        : `Regression failure (exit code ${regressionExecution.exitCode})`,
    },
    {
      id: 'feature_tests',
      label: 'New Feature, Negative & Security Tests',
      mandatory: true,
      passed: featureTestExecution.passed,
      detail: featureTestExecution.passed
        ? `Passed in ${featureTestExecution.durationMs}ms (${featureTestExecution.testsPassedCount ?? 'ok'} tests)`
        : `Feature suite failed (exit code ${featureTestExecution.exitCode})`,
    },
    {
      id: 'sast_security',
      label: 'Static Security Analysis (SAST)',
      mandatory: true,
      passed: sastResult.passed,
      detail: sastResult.passed
        ? `0 critical/high findings (${sastResult.findings.length} total)`
        : `${sastResult.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length} blocking security finding(s)`,
    },
    {
      id: 'dependency_audit',
      label: 'Dependency Security Audit',
      mandatory: true,
      passed: dependencyAudit.passed,
      detail: dependencyAudit.passed
        ? `${dependencyAudit.totalDependencies} dependencies audited · lockfile ${dependencyAudit.lockfilePresent ? 'present' : 'absent'}`
        : `${dependencyAudit.flaggedCount} risky dependency specifier(s) detected`,
    },
    {
      id: 'mutation_testing',
      label: 'Mutation Testing Kill Rate',
      mandatory: true,
      passed: mutationReport.passed,
      detail:
        mutationReport.totalMutants > 0
          ? `${mutationReport.killed + mutationReport.timedOut}/${mutationReport.totalMutants} mutants killed (${mutationReport.killRatePercent}% vs ${mutationReport.thresholdPercent}% threshold)`
          : 'No executable mutants generated or test suite skipped',
    },
  ];

  const allMandatoryGatesPassed = gates.filter((g) => g.mandatory).every((g) => g.passed);

  const evidencePayload = {
    evidenceVersion: '1.0.0',
    validatedAt: new Date().toISOString(),
    sandboxDirHash: crypto.createHash('sha256').update(sandboxDir).digest('hex').slice(0, 16),
    startingCommitSha: actualSha,
    startingBranch: profile.branch,
    baselineExecution,
    patchApplyPassed,
    patchApplyError,
    regressionExecution,
    featureTestExecution,
    sastFindings: sastResult.findings,
    sastPassed: sastResult.passed,
    dependencyAudit,
    mutationReport,
    gates,
    allMandatoryGatesPassed,
  };

  const integritySha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(evidencePayload))
    .digest('hex');

  return {
    evidence: {
      ...evidencePayload,
      integritySha256,
    },
    enrichedImplementation,
  };
}
