import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ReferenceImplementation,
  SampleRepositoryPreset,
  TaskSpecification,
  TestSuiteArtifact,
} from '../../src/shared/types.ts';
import { runSafeCommand } from '../security/guards.ts';

export const DATA_ROOT = path.resolve(process.cwd(), '.ctf-data');
export const SAMPLES_ROOT = path.join(DATA_ROOT, 'samples');

export const SAMPLE_REPOSITORY_PRESETS: SampleRepositoryPreset[] = [
  {
    id: 'ledger-api',
    name: 'Acme Ledger API',
    repoUrl: 'https://github.com/acme-eng/ledger-api',
    branch: 'main',
    language: 'JavaScript (Node.js ESM)',
    description:
      'Idempotent double-entry ledger service with bearer auth, role authorization, and HTTP integration tests.',
    suggestedFocus:
      'Add admin-only account freeze/unfreeze controls with immutable audit log entries and transfer blocking.',
  },
  {
    id: 'vault-notes',
    name: 'Acme Vault Notes',
    repoUrl: 'https://github.com/acme-eng/vault-notes',
    branch: 'main',
    language: 'JavaScript (Node.js ESM)',
    description:
      'Access-controlled notes service with HTML XSS escaping, owner-scoped permissions, and sliding-window rate limiting.',
    suggestedFocus:
      'Add expiring read-only share tokens with revocation, scope checks, and brute-force protection.',
  },
];

interface SampleRepoFiles {
  id: string;
  repoUrl: string;
  branch: string;
  files: Record<string, string>;
}

const SAMPLE_REPO_DEFINITIONS: SampleRepoFiles[] = [
  {
    id: 'ledger-api',
    repoUrl: 'https://github.com/acme-eng/ledger-api',
    branch: 'main',
    files: {
      'package.json': JSON.stringify(
        {
          name: 'acme-ledger-api',
          version: '1.2.0',
          type: 'module',
          scripts: {
            test: 'node --test test/*.test.js',
          },
          engines: {
            node: '>=20.0.0',
          },
        },
        null,
        2
      ),
      'package-lock.json': JSON.stringify(
        {
          name: 'acme-ledger-api',
          version: '1.2.0',
          lockfileVersion: 3,
          requires: true,
          packages: {
            '': {
              name: 'acme-ledger-api',
              version: '1.2.0',
            },
          },
        },
        null,
        2
      ),
      'src/auth.js': `import crypto from 'node:crypto';

export class AuthError extends Error {
  constructor(message, statusCode = 401) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

export class TokenAuthenticator {
  constructor(tokens = {}) {
    this.tokens = new Map(Object.entries(tokens));
  }

  authenticate(authHeader) {
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new AuthError('Missing or malformed Authorization header.', 401);
    }
    const provided = authHeader.slice('Bearer '.length).trim();
    if (!provided) {
      throw new AuthError('Empty bearer token.', 401);
    }

    for (const [token, principal] of this.tokens.entries()) {
      const a = Buffer.from(provided);
      const b = Buffer.from(token);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return { ...principal };
      }
    }
    throw new AuthError('Invalid credentials.', 401);
  }
}
`,
      'src/ledger.js': `export class LedgerError extends Error {
  constructor(message, code = 'LEDGER_ERROR', statusCode = 400) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class LedgerService {
  constructor() {
    this.accounts = new Map();
    this.transactions = [];
    this.idempotencyKeys = new Map();
  }

  createAccount({ id, ownerId, initialBalanceCents = 0 }) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{3,40}$/.test(id)) {
      throw new LedgerError('Invalid account ID.', 'INVALID_ACCOUNT_ID', 400);
    }
    if (typeof ownerId !== 'string' || ownerId.trim().length < 2) {
      throw new LedgerError('Invalid owner ID.', 'INVALID_OWNER', 400);
    }
    if (!Number.isInteger(initialBalanceCents) || initialBalanceCents < 0) {
      throw new LedgerError('Initial balance must be a non-negative integer.', 'INVALID_BALANCE', 400);
    }
    if (this.accounts.has(id)) {
      throw new LedgerError('Account already exists.', 'ACCOUNT_EXISTS', 409);
    }

    const account = {
      id,
      ownerId: ownerId.trim(),
      balanceCents: initialBalanceCents,
      createdAt: new Date().toISOString(),
    };
    this.accounts.set(id, account);
    return { ...account };
  }

  getAccount(id, principal) {
    const account = this.accounts.get(id);
    if (!account) {
      throw new LedgerError('Account not found.', 'NOT_FOUND', 404);
    }
    if (principal && principal.role !== 'admin' && account.ownerId !== principal.userId) {
      throw new LedgerError('Forbidden account access.', 'FORBIDDEN', 403);
    }
    return { ...account };
  }

  transfer({ fromAccountId, toAccountId, amountCents, idempotencyKey, principal }) {
    if (!principal || !principal.userId) {
      throw new LedgerError('Authentication required.', 'UNAUTHORIZED', 401);
    }
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 6) {
      throw new LedgerError('Valid idempotency key required.', 'INVALID_IDEMPOTENCY_KEY', 400);
    }
    if (this.idempotencyKeys.has(idempotencyKey)) {
      return { ...this.idempotencyKeys.get(idempotencyKey), replayed: true };
    }
    if (fromAccountId === toAccountId) {
      throw new LedgerError('Cannot transfer to the same account.', 'SAME_ACCOUNT', 400);
    }
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new LedgerError('Amount must be a positive integer.', 'INVALID_AMOUNT', 400);
    }

    const source = this.accounts.get(fromAccountId);
    const target = this.accounts.get(toAccountId);
    if (!source || !target) {
      throw new LedgerError('Source or destination account not found.', 'NOT_FOUND', 404);
    }
    if (principal.role !== 'admin' && source.ownerId !== principal.userId) {
      throw new LedgerError('Cannot debit an account you do not own.', 'FORBIDDEN', 403);
    }
    if (source.balanceCents < amountCents) {
      throw new LedgerError('Insufficient funds.', 'INSUFFICIENT_FUNDS', 409);
    }

    source.balanceCents -= amountCents;
    target.balanceCents += amountCents;

    const tx = {
      id: \`tx_\${this.transactions.length + 1}\`,
      fromAccountId,
      toAccountId,
      amountCents,
      actorId: principal.userId,
      idempotencyKey,
      createdAt: new Date().toISOString(),
    };
    this.transactions.push(tx);
    this.idempotencyKeys.set(idempotencyKey, tx);
    return { ...tx, replayed: false };
  }

  listTransactions(accountId, principal) {
    this.getAccount(accountId, principal);
    return this.transactions
      .filter((tx) => tx.fromAccountId === accountId || tx.toAccountId === accountId)
      .map((tx) => ({ ...tx }));
  }
}
`,
      'src/server.js': `import http from 'node:http';
import { AuthError } from './auth.js';
import { LedgerError } from './ledger.js';

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new LedgerError('Payload too large.', 'PAYLOAD_TOO_LARGE', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new LedgerError('Invalid JSON payload.', 'INVALID_JSON', 400));
      }
    });
    req.on('error', reject);
  });
}

export function createLedgerServer({ ledger, authenticator }) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(body));
    };

    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { status: 'ok' });
      }

      const principal = authenticator.authenticate(req.headers.authorization);

      if (req.method === 'GET' && url.pathname.startsWith('/accounts/')) {
        const id = decodeURIComponent(url.pathname.slice('/accounts/'.length));
        const account = ledger.getAccount(id, principal);
        return send(200, { account });
      }

      if (req.method === 'POST' && url.pathname === '/transfers') {
        const body = await readJsonBody(req);
        const tx = ledger.transfer({
          fromAccountId: body.fromAccountId,
          toAccountId: body.toAccountId,
          amountCents: body.amountCents,
          idempotencyKey: body.idempotencyKey,
          principal,
        });
        return send(201, { transaction: tx });
      }

      return send(404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof AuthError || err instanceof LedgerError) {
        return send(err.statusCode, { error: err.message, code: err.code ?? 'AUTH_ERROR' });
      }
      return send(500, { error: 'Internal server error' });
    }
  });
}
`,
      'test/ledger.test.js': `import assert from 'node:assert/strict';
import test from 'node:test';
import { TokenAuthenticator } from '../src/auth.js';
import { LedgerService } from '../src/ledger.js';
import { createLedgerServer } from '../src/server.js';

const ALICE = { userId: 'usr_alice', role: 'member' };
const BOB = { userId: 'usr_bob', role: 'member' };
const ADMIN = { userId: 'usr_admin', role: 'admin' };

test('creates accounts and performs idempotent transfer with persisted balances', () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 10000 });
  ledger.createAccount({ id: 'acc_bob', ownerId: 'usr_bob', initialBalanceCents: 2500 });

  const first = ledger.transfer({
    fromAccountId: 'acc_alice',
    toAccountId: 'acc_bob',
    amountCents: 4000,
    idempotencyKey: 'idem_key_001',
    principal: ALICE,
  });
  assert.equal(first.replayed, false);
  assert.equal(ledger.getAccount('acc_alice', ALICE).balanceCents, 6000);
  assert.equal(ledger.getAccount('acc_bob', BOB).balanceCents, 6500);

  const replay = ledger.transfer({
    fromAccountId: 'acc_alice',
    toAccountId: 'acc_bob',
    amountCents: 4000,
    idempotencyKey: 'idem_key_001',
    principal: ALICE,
  });
  assert.equal(replay.replayed, true);
  assert.equal(ledger.getAccount('acc_alice', ALICE).balanceCents, 6000);
});

test('prevents unauthorized cross-account debit and overdraft', () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 500 });
  ledger.createAccount({ id: 'acc_bob', ownerId: 'usr_bob', initialBalanceCents: 500 });

  assert.throws(
    () =>
      ledger.transfer({
        fromAccountId: 'acc_alice',
        toAccountId: 'acc_bob',
        amountCents: 100,
        idempotencyKey: 'idem_unauth_1',
        principal: BOB,
      }),
    /Cannot debit/
  );

  assert.throws(
    () =>
      ledger.transfer({
        fromAccountId: 'acc_alice',
        toAccountId: 'acc_bob',
        amountCents: 900,
        idempotencyKey: 'idem_overdraft_1',
        principal: ALICE,
      }),
    /Insufficient funds/
  );
});

test('HTTP server authenticates bearer tokens and enforces ownership', async () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 2000 });
  const authenticator = new TokenAuthenticator({
    'tok_alice_test_only': ALICE,
    'tok_admin_test_only': ADMIN,
  });

  const server = createLedgerServer({ ledger, authenticator });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const unauth = await fetch(\`http://127.0.0.1:\${port}/accounts/acc_alice\`);
    assert.equal(unauth.status, 401);

    const auth = await fetch(\`http://127.0.0.1:\${port}/accounts/acc_alice\`, {
      headers: { Authorization: 'Bearer tok_alice_test_only' },
    });
    assert.equal(auth.status, 200);
    const data = await auth.json();
    assert.equal(data.account.balanceCents, 2000);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
`,
    },
  },
  {
    id: 'vault-notes',
    repoUrl: 'https://github.com/acme-eng/vault-notes',
    branch: 'main',
    files: {
      'package.json': JSON.stringify(
        {
          name: 'acme-vault-notes',
          version: '1.0.4',
          type: 'module',
          scripts: {
            test: 'node --test test/*.test.js',
          },
          engines: {
            node: '>=20.0.0',
          },
        },
        null,
        2
      ),
      'package-lock.json': JSON.stringify(
        {
          name: 'acme-vault-notes',
          version: '1.0.4',
          lockfileVersion: 3,
          requires: true,
          packages: {
            '': {
              name: 'acme-vault-notes',
              version: '1.0.4',
            },
          },
        },
        null,
        2
      ),
      'src/sanitizer.js': `const HTML_ESCAPE = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function sanitizeNoteContent(input) {
  if (typeof input !== 'string') {
    throw new TypeError('Note content must be a string.');
  }
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 10000) {
    throw new RangeError('Note content must be between 1 and 10,000 characters.');
  }
  return trimmed.replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch]);
}
`,
      'src/rateLimit.js': `export class SlidingWindowLimiter {
  constructor({ maxRequests = 20, windowMs = 60_000 } = {}) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  consume(key, now = Date.now()) {
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (timestamps.length >= this.maxRequests) {
      this.buckets.set(key, timestamps);
      return { allowed: false, remaining: 0 };
    }
    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, remaining: this.maxRequests - timestamps.length };
  }
}
`,
      'src/notes.js': `import crypto from 'node:crypto';
import { sanitizeNoteContent } from './sanitizer.js';

export class VaultError extends Error {
  constructor(message, code = 'VAULT_ERROR', statusCode = 400) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class VaultNotesService {
  constructor() {
    this.notes = new Map();
  }

  createNote({ title, content, ownerId }) {
    if (typeof title !== 'string' || title.trim().length < 2 || title.trim().length > 120) {
      throw new VaultError('Title must be between 2 and 120 characters.', 'INVALID_TITLE', 400);
    }
    if (typeof ownerId !== 'string' || ownerId.trim().length < 2) {
      throw new VaultError('Valid ownerId required.', 'INVALID_OWNER', 400);
    }

    const safeContent = sanitizeNoteContent(content);
    const id = \`note_\${crypto.randomBytes(6).toString('hex')}\`;
    const note = {
      id,
      title: sanitizeNoteContent(title),
      content: safeContent,
      ownerId: ownerId.trim(),
      createdAt: new Date().toISOString(),
    };
    this.notes.set(id, note);
    return { ...note };
  }

  getNote(id, principal) {
    const note = this.notes.get(id);
    if (!note) {
      throw new VaultError('Note not found.', 'NOT_FOUND', 404);
    }
    if (!principal || (principal.role !== 'admin' && note.ownerId !== principal.userId)) {
      throw new VaultError('Access denied.', 'FORBIDDEN', 403);
    }
    return { ...note };
  }

  deleteNote(id, principal) {
    const note = this.getNote(id, principal);
    this.notes.delete(note.id);
    return true;
  }
}
`,
      'test/notes.test.js': `import assert from 'node:assert/strict';
import test from 'node:test';
import { VaultNotesService } from '../src/notes.js';
import { SlidingWindowLimiter } from '../src/rateLimit.js';

test('sanitizes HTML tags on note creation and enforces owner access control', () => {
  const vault = new VaultNotesService();
  const note = vault.createNote({
    title: 'Incident <b>Brief</b>',
    content: '<script>alert(1)</script> Rotate keys',
    ownerId: 'usr_maya',
  });

  assert.equal(note.content.includes('<script>'), false);
  assert.equal(note.content.includes('&lt;script&gt;'), true);

  const fetched = vault.getNote(note.id, { userId: 'usr_maya', role: 'member' });
  assert.equal(fetched.id, note.id);

  assert.throws(
    () => vault.getNote(note.id, { userId: 'usr_other', role: 'member' }),
    /Access denied/
  );
});

test('sliding window limiter enforces request threshold accurately', () => {
  const limiter = new SlidingWindowLimiter({ maxRequests: 2, windowMs: 1000 });
  assert.equal(limiter.consume('ip:1', 100).allowed, true);
  assert.equal(limiter.consume('ip:1', 200).allowed, true);
  assert.equal(limiter.consume('ip:1', 300).allowed, false);
  assert.equal(limiter.consume('ip:1', 1200).allowed, true);
});
`,
    },
  },
];

export function findSampleRepoByUrl(repoUrl: string): SampleRepositoryPreset | undefined {
  const normalized = repoUrl.trim().replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase();
  return SAMPLE_REPOSITORY_PRESETS.find(
    (preset) => preset.repoUrl.toLowerCase() === normalized
  );
}

export async function ensureSampleRepositories(): Promise<void> {
  await fs.mkdir(SAMPLES_ROOT, { recursive: true });

  for (const def of SAMPLE_REPO_DEFINITIONS) {
    const repoDir = path.join(SAMPLES_ROOT, def.id);
    const gitDir = path.join(repoDir, '.git');
    try {
      await fs.access(gitDir);
      continue;
    } catch {
      // Materialize fresh sample repo with real git history
    }

    await fs.rm(repoDir, { recursive: true, force: true });
    await fs.mkdir(repoDir, { recursive: true });

    for (const [relPath, content] of Object.entries(def.files)) {
      const fullPath = path.join(repoDir, relPath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, 'utf8');
    }

    await runSafeCommand('git', ['init', '-b', def.branch], { cwd: repoDir });
    await runSafeCommand('git', ['config', 'user.name', 'Acme Release Bot'], { cwd: repoDir });
    await runSafeCommand('git', ['config', 'user.email', 'release@acme-eng.local'], { cwd: repoDir });
    await runSafeCommand('git', ['add', '.'], { cwd: repoDir });
    await runSafeCommand('git', ['commit', '-m', `chore: baseline ${def.id} release`], { cwd: repoDir });
  }
}

export function getSampleRepoPath(id: string): string {
  return path.join(SAMPLES_ROOT, id);
}

/**
 * Authentic reference package for the bundled ledger-api repo used during first-run
 * real sandbox validation (executed through the real validationEngine, never mocked).
 */
export const SEED_LEDGER_TASK_ARTIFACTS: {
  specification: TaskSpecification;
  referenceImplementation: ReferenceImplementation;
  testSuite: TestSuiteArtifact;
} = {
  specification: {
    title: 'Admin Account Freeze Controls with Immutable Audit Log',
    difficulty: 'standard',
    problemStatement:
      'Add compliance freeze and unfreeze controls to Acme Ledger API so administrators can immediately halt outbound and inbound transfers on compromised accounts while preserving an immutable audit trail.',
    businessContext:
      'Risk operations teams must isolate suspected compromised accounts without deleting ledger balances or altering historical transactions.',
    acceptanceCriteria: [
      {
        id: 'AC-1',
        description: 'Administrators can freeze an active account with a mandatory reason of at least 5 characters.',
        observableOutcome: 'Account state persists frozen=true, frozenReason, and frozenAt, and an immutable audit entry is appended.',
      },
      {
        id: 'AC-2',
        description: 'Frozen accounts cannot participate as either source or destination in any transfer.',
        observableOutcome: 'Transfer attempts involving a frozen account fail with status 423 and error code ACCOUNT_FROZEN without modifying balances.',
      },
      {
        id: 'AC-3',
        description: 'Administrators can unfreeze a frozen account and query the immutable audit log.',
        observableOutcome: 'Unfreezing restores transfer capability and appends an unfreeze audit entry; returned audit logs are defensive copies.',
      },
    ],
    securityRequirements: [
      {
        id: 'SEC-1',
        category: 'Access Control',
        requirement: 'Only principals with role === "admin" may freeze, unfreeze, or inspect account freeze audit trails; member accounts must receive 403.',
      },
      {
        id: 'SEC-2',
        category: 'Input Validation',
        requirement: 'Freeze and unfreeze reasons must be trimmed strings between 5 and 200 characters; invalid inputs must be rejected with 400.',
      },
    ],
    nonFunctionalRequirements: [
      'Preserve 100% compatibility with existing account creation, balance retrieval, and idempotent transfer endpoints.',
      'Audit records must remain tamper-evident to callers via defensive copying.',
    ],
    affectedFiles: ['src/ledger.js', 'src/server.js'],
    traceabilityMatrix: [
      {
        requirementId: 'AC-1',
        requirementSummary: 'Admin account freeze with persisted state and audit log',
        affectedFiles: ['src/ledger.js', 'src/server.js'],
        testCategories: ['unit', 'integration', 'boundary'],
        verificationMethod: 'Verify persisted frozen flag, reason, and audit entry count after freezeAccount and POST /accounts/:id/freeze',
      },
      {
        requirementId: 'AC-2',
        requirementSummary: 'Block transfers when source or destination account is frozen',
        affectedFiles: ['src/ledger.js'],
        testCategories: ['unit', 'negative', 'regression'],
        verificationMethod: 'Assert transfer throws ACCOUNT_FROZEN (423) and balances remain unchanged',
      },
      {
        requirementId: 'SEC-1',
        requirementSummary: 'Enforce admin-only RBAC on freeze, unfreeze, and audit log endpoints',
        affectedFiles: ['src/ledger.js', 'src/server.js'],
        testCategories: ['security', 'negative', 'integration'],
        verificationMethod: 'Assert member tokens receive 403 Forbidden and account state stays unmodified',
      },
    ],
  },
  referenceImplementation: {
    summary:
      'Implemented freezeAccount, unfreezeAccount, and getAuditLog on LedgerService with admin RBAC checks, reason validation, transfer blocking on frozen accounts, and corresponding HTTP endpoints in src/server.js.',
    architecturalDecisions: [
      'Stored freeze status directly on the account record alongside an append-only auditLog array to guarantee atomic in-memory consistency.',
      'Returned shallow clones from getAuditLog to prevent external callers from mutating stored audit history.',
    ],
    securityControlsApplied: [
      'Explicit admin role authorization guard before mutating freeze state or exposing audit history.',
      'Strict string length and type validation on freeze/unfreeze reasons.',
      'Transfer gate checks both source and destination accounts prior to mutating balances or recording idempotency keys.',
    ],
    patches: [
      {
        path: 'src/ledger.js',
        action: 'modify',
        rationale: 'Add freezeAccount, unfreezeAccount, getAuditLog, and frozen transfer guards.',
        content: `export class LedgerError extends Error {
  constructor(message, code = 'LEDGER_ERROR', statusCode = 400) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class LedgerService {
  constructor() {
    this.accounts = new Map();
    this.transactions = [];
    this.idempotencyKeys = new Map();
    this.auditLog = [];
  }

  createAccount({ id, ownerId, initialBalanceCents = 0 }) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{3,40}$/.test(id)) {
      throw new LedgerError('Invalid account ID.', 'INVALID_ACCOUNT_ID', 400);
    }
    if (typeof ownerId !== 'string' || ownerId.trim().length < 2) {
      throw new LedgerError('Invalid owner ID.', 'INVALID_OWNER', 400);
    }
    if (!Number.isInteger(initialBalanceCents) || initialBalanceCents < 0) {
      throw new LedgerError('Initial balance must be a non-negative integer.', 'INVALID_BALANCE', 400);
    }
    if (this.accounts.has(id)) {
      throw new LedgerError('Account already exists.', 'ACCOUNT_EXISTS', 409);
    }

    const account = {
      id,
      ownerId: ownerId.trim(),
      balanceCents: initialBalanceCents,
      frozen: false,
      frozenReason: null,
      frozenAt: null,
      createdAt: new Date().toISOString(),
    };
    this.accounts.set(id, account);
    return { ...account };
  }

  getAccount(id, principal) {
    const account = this.accounts.get(id);
    if (!account) {
      throw new LedgerError('Account not found.', 'NOT_FOUND', 404);
    }
    if (principal && principal.role !== 'admin' && account.ownerId !== principal.userId) {
      throw new LedgerError('Forbidden account access.', 'FORBIDDEN', 403);
    }
    return { ...account };
  }

  #assertAdmin(principal) {
    if (!principal || !principal.userId) {
      throw new LedgerError('Authentication required.', 'UNAUTHORIZED', 401);
    }
    if (principal.role !== 'admin') {
      throw new LedgerError('Admin privileges required.', 'FORBIDDEN', 403);
    }
  }

  #validateReason(reason) {
    if (typeof reason !== 'string') {
      throw new LedgerError('Reason must be a string.', 'INVALID_REASON', 400);
    }
    const trimmed = reason.trim();
    if (trimmed.length < 5 || trimmed.length > 200) {
      throw new LedgerError('Reason must be between 5 and 200 characters.', 'INVALID_REASON', 400);
    }
    return trimmed;
  }

  freezeAccount(accountId, { reason, principal }) {
    this.#assertAdmin(principal);
    const cleanReason = this.#validateReason(reason);
    const account = this.accounts.get(accountId);
    if (!account) {
      throw new LedgerError('Account not found.', 'NOT_FOUND', 404);
    }
    if (account.frozen) {
      throw new LedgerError('Account is already frozen.', 'ALREADY_FROZEN', 409);
    }

    const timestamp = new Date().toISOString();
    account.frozen = true;
    account.frozenReason = cleanReason;
    account.frozenAt = timestamp;

    this.auditLog.push({
      id: \`aud_\${this.auditLog.length + 1}\`,
      action: 'FREEZE',
      accountId,
      actorId: principal.userId,
      reason: cleanReason,
      timestamp,
    });

    return { ...account };
  }

  unfreezeAccount(accountId, { reason, principal }) {
    this.#assertAdmin(principal);
    const cleanReason = this.#validateReason(reason);
    const account = this.accounts.get(accountId);
    if (!account) {
      throw new LedgerError('Account not found.', 'NOT_FOUND', 404);
    }
    if (!account.frozen) {
      throw new LedgerError('Account is not frozen.', 'NOT_FROZEN', 409);
    }

    const timestamp = new Date().toISOString();
    account.frozen = false;
    account.frozenReason = null;
    account.frozenAt = null;

    this.auditLog.push({
      id: \`aud_\${this.auditLog.length + 1}\`,
      action: 'UNFREEZE',
      accountId,
      actorId: principal.userId,
      reason: cleanReason,
      timestamp,
    });

    return { ...account };
  }

  getAuditLog(accountId, principal) {
    this.#assertAdmin(principal);
    const account = this.accounts.get(accountId);
    if (!account) {
      throw new LedgerError('Account not found.', 'NOT_FOUND', 404);
    }
    return this.auditLog
      .filter((entry) => entry.accountId === accountId)
      .map((entry) => ({ ...entry }));
  }

  transfer({ fromAccountId, toAccountId, amountCents, idempotencyKey, principal }) {
    if (!principal || !principal.userId) {
      throw new LedgerError('Authentication required.', 'UNAUTHORIZED', 401);
    }
    if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 6) {
      throw new LedgerError('Valid idempotency key required.', 'INVALID_IDEMPOTENCY_KEY', 400);
    }
    if (this.idempotencyKeys.has(idempotencyKey)) {
      return { ...this.idempotencyKeys.get(idempotencyKey), replayed: true };
    }
    if (fromAccountId === toAccountId) {
      throw new LedgerError('Cannot transfer to the same account.', 'SAME_ACCOUNT', 400);
    }
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new LedgerError('Amount must be a positive integer.', 'INVALID_AMOUNT', 400);
    }

    const source = this.accounts.get(fromAccountId);
    const target = this.accounts.get(toAccountId);
    if (!source || !target) {
      throw new LedgerError('Source or destination account not found.', 'NOT_FOUND', 404);
    }
    if (principal.role !== 'admin' && source.ownerId !== principal.userId) {
      throw new LedgerError('Cannot debit an account you do not own.', 'FORBIDDEN', 403);
    }
    if (source.frozen || target.frozen) {
      throw new LedgerError('Transfer blocked because an account is frozen.', 'ACCOUNT_FROZEN', 423);
    }
    if (source.balanceCents < amountCents) {
      throw new LedgerError('Insufficient funds.', 'INSUFFICIENT_FUNDS', 409);
    }

    source.balanceCents -= amountCents;
    target.balanceCents += amountCents;

    const tx = {
      id: \`tx_\${this.transactions.length + 1}\`,
      fromAccountId,
      toAccountId,
      amountCents,
      actorId: principal.userId,
      idempotencyKey,
      createdAt: new Date().toISOString(),
    };
    this.transactions.push(tx);
    this.idempotencyKeys.set(idempotencyKey, tx);
    return { ...tx, replayed: false };
  }

  listTransactions(accountId, principal) {
    this.getAccount(accountId, principal);
    return this.transactions
      .filter((tx) => tx.fromAccountId === accountId || tx.toAccountId === accountId)
      .map((tx) => ({ ...tx }));
  }
}
`,
      },
      {
        path: 'src/server.js',
        action: 'modify',
        rationale: 'Expose admin freeze, unfreeze, and audit-log endpoints with error mapping.',
        content: `import http from 'node:http';
import { AuthError } from './auth.js';
import { LedgerError } from './ledger.js';

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new LedgerError('Payload too large.', 'PAYLOAD_TOO_LARGE', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new LedgerError('Invalid JSON payload.', 'INVALID_JSON', 400));
      }
    });
    req.on('error', reject);
  });
}

export function createLedgerServer({ ledger, authenticator }) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(body));
    };

    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { status: 'ok' });
      }

      const principal = authenticator.authenticate(req.headers.authorization);

      const freezeMatch = url.pathname.match(/^\\/accounts\\/([^/]+)\\/(freeze|unfreeze)$/);
      if (req.method === 'POST' && freezeMatch) {
        const accountId = decodeURIComponent(freezeMatch[1]);
        const action = freezeMatch[2];
        const body = await readJsonBody(req);
        const account =
          action === 'freeze'
            ? ledger.freezeAccount(accountId, { reason: body.reason, principal })
            : ledger.unfreezeAccount(accountId, { reason: body.reason, principal });
        return send(200, { account });
      }

      const auditMatch = url.pathname.match(/^\\/accounts\\/([^/]+)\\/audit-log$/);
      if (req.method === 'GET' && auditMatch) {
        const accountId = decodeURIComponent(auditMatch[1]);
        const auditLog = ledger.getAuditLog(accountId, principal);
        return send(200, { auditLog });
      }

      if (req.method === 'GET' && url.pathname.startsWith('/accounts/')) {
        const id = decodeURIComponent(url.pathname.slice('/accounts/'.length));
        const account = ledger.getAccount(id, principal);
        return send(200, { account });
      }

      if (req.method === 'POST' && url.pathname === '/transfers') {
        const body = await readJsonBody(req);
        const tx = ledger.transfer({
          fromAccountId: body.fromAccountId,
          toAccountId: body.toAccountId,
          amountCents: body.amountCents,
          idempotencyKey: body.idempotencyKey,
          principal,
        });
        return send(201, { transaction: tx });
      }

      return send(404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof AuthError || err instanceof LedgerError) {
        return send(err.statusCode, { error: err.message, code: err.code ?? 'AUTH_ERROR' });
      }
      return send(500, { error: 'Internal server error' });
    }
  });
}
`,
      },
    ],
  },
  testSuite: {
    summary:
      'Independent unit, integration, negative, boundary, and security test suite verifying account freeze persistence, transfer blocking, RBAC enforcement, reason length boundaries, and audit trail immutability.',
    regressionGuarantees: [
      'Existing account lookup, bearer authentication, overdraft guard, and idempotent transfers remain intact.',
    ],
    testFiles: [
      {
        path: 'test/freeze-controls.test.js',
        categories: ['unit', 'integration', 'negative', 'boundary', 'security'],
        coveredRequirementIds: ['AC-1', 'AC-2', 'AC-3', 'SEC-1', 'SEC-2'],
        rationale:
          'Independently verifies persisted freeze state, transfer blocking on both source and destination accounts, RBAC denial for non-admins, boundary reason validation, and HTTP endpoint integration.',
        content: `import assert from 'node:assert/strict';
import test from 'node:test';
import { TokenAuthenticator } from '../src/auth.js';
import { LedgerService } from '../src/ledger.js';
import { createLedgerServer } from '../src/server.js';

const ALICE = { userId: 'usr_alice', role: 'member' };
const BOB = { userId: 'usr_bob', role: 'member' };
const ADMIN = { userId: 'usr_admin', role: 'admin' };

test('admin freezes and unfreezes account with immutable audit trail', () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 5000 });
  ledger.createAccount({ id: 'acc_bob', ownerId: 'usr_bob', initialBalanceCents: 1000 });

  const frozen = ledger.freezeAccount('acc_alice', {
    reason: 'Suspected credential compromise',
    principal: ADMIN,
  });
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.frozenReason, 'Suspected credential compromise');
  assert.ok(frozen.frozenAt);

  // Duplicate freeze must fail with 409
  assert.throws(
    () =>
      ledger.freezeAccount('acc_alice', {
        reason: 'Second attempt',
        principal: ADMIN,
      }),
    (err) => err.code === 'ALREADY_FROZEN' && err.statusCode === 409
  );

  // Outbound transfer blocked without altering balances
  assert.throws(
    () =>
      ledger.transfer({
        fromAccountId: 'acc_alice',
        toAccountId: 'acc_bob',
        amountCents: 500,
        idempotencyKey: 'idem_frozen_out_1',
        principal: ALICE,
      }),
    (err) => err.code === 'ACCOUNT_FROZEN' && err.statusCode === 423
  );

  // Inbound transfer to frozen account blocked without altering balances
  assert.throws(
    () =>
      ledger.transfer({
        fromAccountId: 'acc_bob',
        toAccountId: 'acc_alice',
        amountCents: 500,
        idempotencyKey: 'idem_frozen_in_1',
        principal: BOB,
      }),
    (err) => err.code === 'ACCOUNT_FROZEN' && err.statusCode === 423
  );

  assert.equal(ledger.getAccount('acc_alice', ADMIN).balanceCents, 5000);
  assert.equal(ledger.getAccount('acc_bob', ADMIN).balanceCents, 1000);

  // Unfreeze restores transfers
  const unfrozen = ledger.unfreezeAccount('acc_alice', {
    reason: 'Verified owner identity',
    principal: ADMIN,
  });
  assert.equal(unfrozen.frozen, false);
  assert.equal(unfrozen.frozenReason, null);

  // Unfreezing an active account must fail with 409
  assert.throws(
    () =>
      ledger.unfreezeAccount('acc_alice', {
        reason: 'Already active',
        principal: ADMIN,
      }),
    (err) => err.code === 'NOT_FROZEN' && err.statusCode === 409
  );

  const tx = ledger.transfer({
    fromAccountId: 'acc_alice',
    toAccountId: 'acc_bob',
    amountCents: 500,
    idempotencyKey: 'idem_after_unfreeze',
    principal: ALICE,
  });
  assert.equal(tx.amountCents, 500);
  assert.equal(ledger.getAccount('acc_alice', ALICE).balanceCents, 4500);

  // Audit log returns defensive copies
  const log = ledger.getAuditLog('acc_alice', ADMIN);
  assert.equal(log.length, 2);
  assert.equal(log[0].action, 'FREEZE');
  assert.equal(log[1].action, 'UNFREEZE');
  log[0].reason = 'TAMPERED';
  assert.equal(ledger.getAuditLog('acc_alice', ADMIN)[0].reason, 'Suspected credential compromise');
});

test('enforces admin RBAC and reason length boundaries (security & negative)', () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 3000 });

  assert.throws(
    () => ledger.freezeAccount('acc_alice', { reason: 'Valid reason', principal: ALICE }),
    (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => ledger.getAuditLog('acc_alice', ALICE),
    (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
  );
  assert.throws(
    () => ledger.freezeAccount('acc_alice', { reason: '1234', principal: ADMIN }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_REASON'
  );
  assert.throws(
    () => ledger.freezeAccount('acc_alice', { reason: 'x'.repeat(201), principal: ADMIN }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_REASON'
  );
  assert.throws(
    () => ledger.freezeAccount('acc_missing', { reason: 'Valid reason', principal: ADMIN }),
    (err) => err.statusCode === 404 && err.code === 'NOT_FOUND'
  );

  // Exact 5-char boundary succeeds
  const edge = ledger.freezeAccount('acc_alice', { reason: '12345', principal: ADMIN });
  assert.equal(edge.frozen, true);
});

test('HTTP endpoints enforce admin auth and return 423 on frozen transfers', async () => {
  const ledger = new LedgerService();
  ledger.createAccount({ id: 'acc_alice', ownerId: 'usr_alice', initialBalanceCents: 4000 });
  ledger.createAccount({ id: 'acc_bob', ownerId: 'usr_bob', initialBalanceCents: 1000 });

  const authenticator = new TokenAuthenticator({
    'tok_alice_http_test': ALICE,
    'tok_admin_http_test': ADMIN,
  });

  const server = createLedgerServer({ ledger, authenticator });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const memberFreeze = await fetch(\`http://127.0.0.1:\${port}/accounts/acc_alice/freeze\`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_alice_http_test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Unauthorized freeze attempt' }),
    });
    assert.equal(memberFreeze.status, 403);

    const adminFreeze = await fetch(\`http://127.0.0.1:\${port}/accounts/acc_alice/freeze\`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_admin_http_test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Compliance hold initiated' }),
    });
    assert.equal(adminFreeze.status, 200);

    const blockedTransfer = await fetch(\`http://127.0.0.1:\${port}/transfers\`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok_alice_http_test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fromAccountId: 'acc_alice',
        toAccountId: 'acc_bob',
        amountCents: 100,
        idempotencyKey: 'idem_http_blocked_1',
      }),
    });
    assert.equal(blockedTransfer.status, 423);

    const auditResp = await fetch(\`http://127.0.0.1:\${port}/accounts/acc_alice/audit-log\`, {
      headers: { Authorization: 'Bearer tok_admin_http_test' },
    });
    assert.equal(auditResp.status, 200);
    const auditBody = await auditResp.json();
    assert.equal(auditBody.auditLog.length, 1);
    assert.equal(auditBody.auditLog[0].action, 'FREEZE');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
`,
      },
    ],
  },
};
