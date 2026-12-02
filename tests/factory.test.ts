import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../server.ts';
import {
  assertSafeRelativePath,
  buildSanitizedSubprocessEnv,
  SecurityValidationError,
  validateRepositoryUrl,
} from '../server/security/guards.ts';
import { auditRepositoryDependencies } from '../server/services/dependencyScanner.ts';
import { checkoutRepositoryToSandbox, inspectRepository } from '../server/services/repoAnalyzer.ts';
import {
  SAMPLE_REPOSITORY_PRESETS,
  SEED_LEDGER_TASK_ARTIFACTS,
} from '../server/services/sampleRepos.ts';
import { analyzeFilesForSecurity } from '../server/services/sastAnalyzer.ts';
import { executeIndependentValidation } from '../server/services/validationEngine.ts';

test('Security guards block SSRF URLs, non-HTTPS schemes, credentials, and loopback hosts', () => {
  const valid = validateRepositoryUrl('https://github.com/acme-eng/ledger-api.git');
  assert.equal(valid.normalizedUrl, 'https://github.com/acme-eng/ledger-api');

  const invalidUrls = [
    'http://github.com/acme-eng/ledger-api',
    'https://localhost/acme/repo',
    'https://127.0.0.1/acme/repo',
    'https://169.254.169.254/latest/meta-data',
    'https://user:pass@github.com/acme/repo',
    'https://evil.example.com/acme/repo',
    'file:///etc/passwd',
    'https://github.com/only-owner',
  ];

  for (const url of invalidUrls) {
    assert.throws(() => validateRepositoryUrl(url), SecurityValidationError);
  }
});

test('Path confinement blocks traversal, absolute paths, null bytes, and .git writes', () => {
  const baseDir = path.join(os.tmpdir(), 'ctf-path-test');
  const ok = assertSafeRelativePath(baseDir, 'src/ledger.js');
  assert.equal(ok, path.resolve(baseDir, 'src/ledger.js'));

  const maliciousPaths = [
    '../outside.js',
    'src/../../etc/passwd',
    '/etc/passwd',
    '.git/config',
    'src/.git/hooks/pre-commit',
    'src/file.js\0.txt',
  ];

  for (const bad of maliciousPaths) {
    assert.throws(() => assertSafeRelativePath(baseDir, bad), SecurityValidationError);
  }
});

test('Sanitized subprocess environment strips GEMINI_API_KEY and sensitive secrets', () => {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'secret_test_value_do_not_leak';
  try {
    const childEnv = buildSanitizedSubprocessEnv();
    assert.equal(childEnv.GEMINI_API_KEY, undefined);
    assert.equal(childEnv.GIT_TERMINAL_PROMPT, '0');
  } finally {
    if (prev === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prev;
  }
});

test('SAST analyzer flags injection, XSS, SQL interpolation, and hardcoded credentials while passing clean code', () => {
  const vulnerable = analyzeFilesForSecurity([
    {
      path: 'src/bad.js',
      content: [
        'const out = eval(userInput);',
        'const q = `SELECT * FROM users WHERE id = ${req.params.id}`;',
        'el.innerHTML = payload;',
        'const key = "AIzaSyD1234567890123456789012345678";',
      ].join('\n'),
    },
  ]);

  assert.equal(vulnerable.passed, false);
  const ruleIds = new Set(vulnerable.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has('SEC-INJ-001'));
  assert.ok(ruleIds.has('SEC-SQL-001'));
  assert.ok(ruleIds.has('SEC-XSS-001'));
  assert.ok(ruleIds.has('SEC-SECRET-001'));

  const clean = analyzeFilesForSecurity([
    {
      path: 'src/clean.js',
      content: 'export function add(a, b) { return a + b; }\n',
    },
  ]);
  assert.equal(clean.passed, true);
  assert.equal(clean.findings.length, 0);
});

test('Dependency scanner flags risky packages and wildcard specs', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ctf-dep-test-'));
  try {
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'risky-pkg',
        dependencies: {
          vm2: '^3.9.0',
          express: '*',
          zod: '^3.24.0',
        },
      }),
      'utf8'
    );
    const report = await auditRepositoryDependencies(dir);
    assert.equal(report.passed, false);
    assert.equal(report.flaggedCount, 2);
    assert.equal(report.lockfilePresent, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Validation engine passes valid ledger-api package with real mutation kills and blocks insecure patches', async () => {
  const preset = SAMPLE_REPOSITORY_PRESETS[0];

  // Positive full validation
  const checkout1 = await checkoutRepositoryToSandbox(preset.repoUrl, preset.branch);
  try {
    const { profile } = await inspectRepository(
      checkout1.sandboxDir,
      checkout1.normalizedUrl,
      preset.branch,
      checkout1.sourceKind
    );
    assert.match(profile.commitSha, /^[0-9a-f]{40}$/);

    const { evidence } = await executeIndependentValidation({
      sandboxDir: checkout1.sandboxDir,
      profile,
      implementation: SEED_LEDGER_TASK_ARTIFACTS.referenceImplementation,
      testSuite: SEED_LEDGER_TASK_ARTIFACTS.testSuite,
    });

    assert.equal(evidence.allMandatoryGatesPassed, true);
    assert.equal(evidence.baselineExecution.passed, true);
    assert.equal(evidence.regressionExecution.passed, true);
    assert.equal(evidence.featureTestExecution.passed, true);
    assert.equal(evidence.sastPassed, true);
    assert.ok(evidence.mutationReport.totalMutants >= 5);
    assert.ok(evidence.mutationReport.killRatePercent >= 70);
    assert.match(evidence.integritySha256, /^[0-9a-f]{64}$/);
  } finally {
    await fs.rm(checkout1.sandboxDir, { recursive: true, force: true });
  }

  // Negative validation: patch containing eval() must fail SAST gate and block overall pass
  const checkout2 = await checkoutRepositoryToSandbox(preset.repoUrl, preset.branch);
  try {
    const { profile } = await inspectRepository(
      checkout2.sandboxDir,
      checkout2.normalizedUrl,
      preset.branch,
      checkout2.sourceKind
    );
    const tamperedImpl = {
      ...SEED_LEDGER_TASK_ARTIFACTS.referenceImplementation,
      patches: SEED_LEDGER_TASK_ARTIFACTS.referenceImplementation.patches.map((p, idx) =>
        idx === 0
          ? { ...p, content: `${p.content}\nexport function unsafeDebug(expr) { return eval(expr); }\n` }
          : p
      ),
    };

    const { evidence } = await executeIndependentValidation({
      sandboxDir: checkout2.sandboxDir,
      profile,
      implementation: tamperedImpl,
      testSuite: SEED_LEDGER_TASK_ARTIFACTS.testSuite,
    });

    assert.equal(evidence.sastPassed, false);
    assert.equal(evidence.allMandatoryGatesPassed, false);
  } finally {
    await fs.rm(checkout2.sandboxDir, { recursive: true, force: true });
  }
});

test('Express API enforces input validation and persists created pending tasks', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Reject unsafe SSRF URL
    const badResp = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoUrl: 'http://127.0.0.1:8080/internal/repo',
        branch: 'main',
        autoStart: false,
      }),
    });
    assert.equal(badResp.status, 400);

    // Reject malicious branch flag injection
    const badBranch = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoUrl: 'https://github.com/acme-eng/ledger-api',
        branch: '--upload-pack=evil',
        autoStart: false,
      }),
    });
    assert.equal(badBranch.status, 400);

    // Create a valid pending task and verify persistence + cleanup
    const createResp = await fetch(`${baseUrl}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoUrl: 'https://github.com/acme-eng/vault-notes',
        branch: 'main',
        featureFocus: 'Test queued task creation',
        autoStart: false,
      }),
    });
    assert.equal(createResp.status, 201);
    const created = (await createResp.json()) as { task: { id: string; status: string } };
    assert.equal(created.task.status, 'pending');

    const getResp = await fetch(`${baseUrl}/api/tasks/${created.task.id}`);
    assert.equal(getResp.status, 200);

    const delResp = await fetch(`${baseUrl}/api/tasks/${created.task.id}`, {
      method: 'DELETE',
    });
    assert.equal(delResp.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
