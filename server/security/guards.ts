import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ALLOWED_GIT_HOSTS = new Set([
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'codeberg.org',
]);

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80/i,
];

export class SecurityValidationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = 'SECURITY_VALIDATION_ERROR', statusCode = 400) {
    super(message);
    this.name = 'SecurityValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function validateRepositoryUrl(rawUrl: string): {
  normalizedUrl: string;
  hostname: string;
  owner: string;
  repo: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 300) {
    throw new SecurityValidationError('Repository URL must be between 1 and 300 characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SecurityValidationError('Repository URL must be a valid HTTPS URL (e.g. https://github.com/org/repo).');
  }

  if (parsed.protocol !== 'https:') {
    throw new SecurityValidationError('Only HTTPS repository URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new SecurityValidationError('Embedded credentials in repository URLs are not permitted.');
  }

  if (parsed.port && parsed.port !== '443') {
    throw new SecurityValidationError('Non-standard ports are not permitted in repository URLs.');
  }

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    throw new SecurityValidationError('Private, loopback, or link-local hosts are blocked.');
  }

  if (!ALLOWED_GIT_HOSTS.has(host)) {
    throw new SecurityValidationError(
      `Unsupported Git host "${host}". Supported hosts: ${Array.from(ALLOWED_GIT_HOSTS).join(', ')}.`
    );
  }

  const segments = parsed.pathname
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);

  if (segments.length !== 2) {
    throw new SecurityValidationError(
      'Repository URL must specify an owner and repository name (e.g. https://github.com/owner/repo).'
    );
  }

  const [owner, repo] = segments;
  const safeSegment = /^[a-zA-Z0-9._-]{1,100}$/;
  if (!safeSegment.test(owner) || !safeSegment.test(repo) || owner === '..' || repo === '..') {
    throw new SecurityValidationError('Repository owner or name contains invalid characters.');
  }

  return {
    normalizedUrl: `https://${host}/${owner}/${repo}`,
    hostname: host,
    owner,
    repo,
  };
}

export function assertSafeRelativePath(baseDir: string, relativePath: string): string {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new SecurityValidationError('File path must be a non-empty string.', 'PATH_INVALID');
  }

  if (relativePath.includes('\0')) {
    throw new SecurityValidationError('File path contains null bytes.', 'PATH_NULL_BYTE');
  }

  if (path.isAbsolute(relativePath)) {
    throw new SecurityValidationError(`Absolute paths are not allowed: ${relativePath}`, 'PATH_ABSOLUTE');
  }

  const normalizedRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalizedRel.split('/');
  if (parts.some((p) => p === '..' || p === '.git')) {
    throw new SecurityValidationError(
      `Path escapes sandbox or targets restricted .git metadata: ${relativePath}`,
      'PATH_TRAVERSAL'
    );
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalizedRel);

  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new SecurityValidationError(
      `Resolved path escapes base directory: ${relativePath}`,
      'PATH_TRAVERSAL'
    );
  }

  return resolvedTarget;
}

export async function assertNoSymlinkEscape(baseDir: string, resolvedTarget: string): Promise<void> {
  const resolvedBase = await fs.realpath(baseDir);
  let cursor = path.dirname(resolvedTarget);

  while (cursor.startsWith(resolvedBase)) {
    try {
      const realCursor = await fs.realpath(cursor);
      if (realCursor !== resolvedBase && !realCursor.startsWith(resolvedBase + path.sep)) {
        throw new SecurityValidationError('Symlink escape detected outside sandbox.', 'SYMLINK_ESCAPE');
      }
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        const parent = path.dirname(cursor);
        if (parent === cursor) break;
        cursor = parent;
        continue;
      }
      throw err;
    }
  }
}

export function buildSanitizedSubprocessEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    NODE_ENV: 'test',
    LANG: 'C.UTF-8',
    GIT_TERMINAL_PROMPT: '0',
  };
}

export interface SafeCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export async function runSafeCommand(
  executable: string,
  args: string[],
  options: {
    cwd: string;
    timeoutMs?: number;
    maxBuffer?: number;
  }
): Promise<SafeCommandResult> {
  const start = Date.now();
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxBuffer = options.maxBuffer ?? 2 * 1024 * 1024;

  try {
    const { stdout, stderr } = await execFileAsync(executable, args, {
      cwd: options.cwd,
      timeout: timeoutMs,
      maxBuffer,
      env: buildSanitizedSubprocessEnv(),
      shell: false,
    });
    return {
      exitCode: 0,
      stdout: stdout.toString().slice(0, 24_000),
      stderr: stderr.toString().slice(0, 12_000),
      durationMs: Date.now() - start,
      timedOut: false,
    };
  } catch (err: unknown) {
    const error = err as {
      code?: number | string;
      killed?: boolean;
      signal?: string;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const timedOut = Boolean(error.killed && error.signal === 'SIGTERM');
    const exitCode = typeof error.code === 'number' ? error.code : timedOut ? 124 : 1;
    return {
      exitCode,
      stdout: (error.stdout?.toString() ?? '').slice(0, 24_000),
      stderr: (error.stderr?.toString() ?? error.message ?? 'Command failed').slice(0, 12_000),
      durationMs: Date.now() - start,
      timedOut,
    };
  }
}
