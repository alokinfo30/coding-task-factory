import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RepositoryProfile } from '../../src/shared/types.ts';
import {
  assertSafeRelativePath,
  runSafeCommand,
  SecurityValidationError,
  validateRepositoryUrl,
} from '../security/guards.ts';
import { ensureSampleRepositories, findSampleRepoByUrl, getSampleRepoPath } from './sampleRepos.ts';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'coverage',
  '.venv',
  '__pycache__',
]);

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.json',
  '.md',
  '.py',
  '.go',
  '.rs',
  '.yaml',
  '.yml',
]);

async function walkFiles(rootDir: string, currentDir = rootDir, acc: string[] = []): Promise<string[]> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      await walkFiles(rootDir, full, acc);
    } else if (entry.isFile()) {
      acc.push(rel);
      if (acc.length >= 250) return acc;
    }
  }
  return acc.sort();
}

function detectTestCommand(pkg: {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): { testFramework: string; testCommand: string[] } {
  const testScript = pkg.scripts?.test ?? '';
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

  if (testScript.includes('node --test')) {
    return { testFramework: 'Node.js Built-in Test Runner (node:test)', testCommand: ['node', '--test'] };
  }
  if (allDeps.vitest || testScript.includes('vitest')) {
    return { testFramework: 'Vitest', testCommand: ['npx', '--no-install', 'vitest', 'run'] };
  }
  if (allDeps.jest || testScript.includes('jest')) {
    return { testFramework: 'Jest', testCommand: ['npx', '--no-install', 'jest'] };
  }
  if (testScript && !testScript.includes('no test specified')) {
    return { testFramework: 'npm test script', testCommand: ['npm', 'test'] };
  }
  return { testFramework: 'Node.js Built-in Test Runner (node:test)', testCommand: ['node', '--test'] };
}

function detectFramework(
  deps: Record<string, string>,
  files: string[]
): { language: string; framework: string; architectureSummary: string } {
  const hasTs = files.some((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
  const hasPy = files.some((f) => f.endsWith('.py'));
  const hasGo = files.some((f) => f.endsWith('.go'));

  const language = hasTs
    ? 'TypeScript'
    : hasPy
      ? 'Python'
      : hasGo
        ? 'Go'
        : 'JavaScript (Node.js ESM)';

  let framework = 'Node.js Standard Library';
  if (deps.next) framework = 'Next.js';
  else if (deps.react) framework = 'React';
  else if (deps.express) framework = 'Express';
  else if (deps.fastify) framework = 'Fastify';
  else if (deps.hono) framework = 'Hono';

  const dirs = new Set(files.map((f) => f.split('/')[0]).filter(Boolean));
  const architectureSummary = `${language} repository using ${framework} organized across ${Array.from(dirs).slice(0, 6).join(', ')} (${files.length} files).`;

  return { language, framework, architectureSummary };
}

export async function checkoutRepositoryToSandbox(
  repoUrl: string,
  branch: string
): Promise<{
  sandboxDir: string;
  sourceKind: 'bundled-sample' | 'remote-git';
  normalizedUrl: string;
}> {
  await ensureSampleRepositories();
  const validated = validateRepositoryUrl(repoUrl);
  const sample = findSampleRepoByUrl(validated.normalizedUrl);

  const sandboxId = crypto.randomBytes(8).toString('hex');
  const sandboxDir = path.join(os.tmpdir(), `ctf-sandbox-${sandboxId}`);
  await fs.mkdir(sandboxDir, { recursive: true });

  if (sample) {
    if (branch !== sample.branch) {
      throw new SecurityValidationError(
        `Branch "${branch}" does not exist on ${sample.name}. Available branch: "${sample.branch}".`
      );
    }
    const sourcePath = getSampleRepoPath(sample.id);
    await fs.cp(sourcePath, sandboxDir, { recursive: true });
    return {
      sandboxDir,
      sourceKind: 'bundled-sample',
      normalizedUrl: sample.repoUrl,
    };
  }

  // Clone public remote repository safely (no shell, strict timeout, explicit -- separator)
  const cloneResult = await runSafeCommand(
    'git',
    ['clone', '--depth', '1', '--single-branch', '--branch', branch, '--', validated.normalizedUrl, sandboxDir],
    {
      cwd: os.tmpdir(),
      timeoutMs: 30_000,
    }
  );

  if (cloneResult.exitCode !== 0) {
    await fs.rm(sandboxDir, { recursive: true, force: true });
    const detail = (cloneResult.stderr || cloneResult.stdout || 'Git clone failed').trim();
    throw new SecurityValidationError(
      `Unable to clone "${validated.normalizedUrl}" on branch "${branch}": ${detail.slice(0, 260)}`,
      'GIT_CLONE_FAILED',
      422
    );
  }

  return {
    sandboxDir,
    sourceKind: 'remote-git',
    normalizedUrl: validated.normalizedUrl,
  };
}

export async function inspectRepository(
  sandboxDir: string,
  repoUrl: string,
  branch: string,
  sourceKind: 'bundled-sample' | 'remote-git'
): Promise<{
  profile: RepositoryProfile;
  sourceFiles: Array<{ path: string; content: string }>;
}> {
  const shaRun = await runSafeCommand('git', ['rev-parse', 'HEAD'], { cwd: sandboxDir });
  const dateRun = await runSafeCommand('git', ['show', '-s', '--format=%cI', 'HEAD'], { cwd: sandboxDir });
  const msgRun = await runSafeCommand('git', ['show', '-s', '--format=%s', 'HEAD'], { cwd: sandboxDir });
  const statusRun = await runSafeCommand('git', ['status', '--porcelain'], { cwd: sandboxDir });

  const commitSha = shaRun.exitCode === 0 ? shaRun.stdout.trim() : 'unknown';
  const commitDate = dateRun.exitCode === 0 ? dateRun.stdout.trim() : new Date().toISOString();
  const commitMessage = msgRun.exitCode === 0 ? msgRun.stdout.trim() : 'Initial commit';
  const isCleanWorkingTree = statusRun.exitCode === 0 && statusRun.stdout.trim().length === 0;

  const files = await walkFiles(sandboxDir);

  let pkg: {
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  } = {};

  try {
    const rawPkg = await fs.readFile(path.join(sandboxDir, 'package.json'), 'utf8');
    pkg = JSON.parse(rawPkg);
  } catch {
    // Non-Node repo or no package.json
  }

  let packageManager = 'npm';
  if (files.includes('bun.lock') || files.includes('bun.lockb')) packageManager = 'bun';
  else if (files.includes('pnpm-lock.yaml')) packageManager = 'pnpm';
  else if (files.includes('yarn.lock')) packageManager = 'yarn';
  else if (files.includes('requirements.txt') || files.includes('pyproject.toml')) packageManager = 'pip / uv';
  else if (files.includes('go.mod')) packageManager = 'go modules';

  const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const { language, framework, architectureSummary } = detectFramework(allDeps, files);
  const { testFramework, testCommand } = detectTestCommand(pkg);
  const buildCommand = pkg.scripts?.build ? ['npm', 'run', 'build'] : null;

  // Read up to 24 key source/test/config files (capped at 64KB total) for AI context
  const sourceFiles: Array<{ path: string; content: string }> = [];
  let totalBytes = 0;

  for (const relPath of files) {
    const ext = path.extname(relPath).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) || relPath.endsWith('-lock.json') || relPath.endsWith('.lock')) {
      continue;
    }
    const safeAbs = assertSafeRelativePath(sandboxDir, relPath);
    try {
      const content = await fs.readFile(safeAbs, 'utf8');
      if (content.length > 16_000) continue;
      if (totalBytes + content.length > 64_000) break;
      sourceFiles.push({ path: relPath, content });
      totalBytes += content.length;
      if (sourceFiles.length >= 24) break;
    } catch {
      // skip unreadable file
    }
  }

  return {
    profile: {
      repoUrl,
      branch,
      commitSha,
      commitDate,
      commitMessage,
      isCleanWorkingTree,
      sourceKind,
      language,
      framework,
      packageManager,
      testFramework,
      testCommand,
      buildCommand,
      architectureSummary,
      dependencies: pkg.dependencies ?? {},
      devDependencies: pkg.devDependencies ?? {},
      fileCount: files.length,
      files,
    },
    sourceFiles,
  };
}
