import type { SecurityFinding } from '../../src/shared/types.ts';

interface SastRule {
  ruleId: string;
  severity: SecurityFinding['severity'];
  category: string;
  pattern: RegExp;
  message: string;
  remediation: string;
  skipInTests?: boolean;
}

const SAST_RULES: SastRule[] = [
  {
    ruleId: 'SEC-INJ-001',
    severity: 'critical',
    category: 'Code Injection',
    pattern: /\b(eval|new\s+Function)\s*\(/,
    message: 'Dynamic code execution detected via eval() or new Function().',
    remediation: 'Replace dynamic evaluation with structured parsing or explicit dispatch maps.',
  },
  {
    ruleId: 'SEC-INJ-002',
    severity: 'critical',
    category: 'Command Injection',
    pattern: /\b(exec|execSync)\s*\(|\bshell\s*:\s*true\b/,
    message: 'Shell-based command execution detected.',
    remediation: 'Use execFile/spawn with shell: false and explicit argument arrays.',
  },
  {
    ruleId: 'SEC-SQL-001',
    severity: 'critical',
    category: 'SQL Injection',
    pattern: /(SELECT|INSERT|UPDATE|DELETE)\s+[^`"']*\$\{/i,
    message: 'String interpolation inside SQL query detected.',
    remediation: 'Use parameterized queries or prepared statements.',
  },
  {
    ruleId: 'SEC-XSS-001',
    severity: 'high',
    category: 'Cross-Site Scripting',
    pattern: /\b(dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/,
    message: 'Unsafe HTML sink detected.',
    remediation: 'Render untrusted data via safe framework text bindings or an HTML sanitizer.',
  },
  {
    ruleId: 'SEC-SECRET-001',
    severity: 'critical',
    category: 'Hardcoded Secret',
    pattern: /(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/,
    message: 'Hardcoded API key or cloud credential detected in source code.',
    remediation: 'Move secrets into environment variables or a dedicated secrets manager.',
  },
  {
    ruleId: 'SEC-PATH-001',
    severity: 'high',
    category: 'Path Traversal',
    pattern: /path\.(join|resolve)\([^)]*req\.(params|query|body)/,
    message: 'Unvalidated request input passed directly into path resolution.',
    remediation: 'Normalize path and enforce startsWith(baseDir + path.sep) confinement.',
  },
  {
    ruleId: 'SEC-PROTO-001',
    severity: 'high',
    category: 'Prototype Pollution',
    pattern: /__proto__|constructor\s*\[\s*['"]prototype['"]\s*\]/,
    message: 'Potential prototype pollution access pattern detected.',
    remediation: 'Validate object keys against an allowlist or use Map / Object.create(null).',
  },
  {
    ruleId: 'SEC-CRYPTO-001',
    severity: 'medium',
    category: 'Weak Cryptography',
    pattern: /createHash\s*\(\s*['"](md5|sha1)['"]\s*\)/i,
    message: 'Weak cryptographic hash algorithm (MD5/SHA-1) detected.',
    remediation: 'Use SHA-256 for digests or scrypt/argon2 for password hashing.',
  },
  {
    ruleId: 'SEC-CORS-001',
    severity: 'medium',
    category: 'CORS Misconfiguration',
    pattern: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*['"]/,
    message: 'Wildcard Access-Control-Allow-Origin header detected.',
    remediation: 'Restrict CORS origins to an explicit allowlist.',
  },
];

export function analyzeFilesForSecurity(
  files: Array<{ path: string; content: string }>
): { findings: SecurityFinding[]; passed: boolean } {
  const findings: SecurityFinding[] = [];

  for (const file of files) {
    const isTestFile = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[jt]sx?$/i.test(file.path);
    const lines = file.content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
        continue;
      }

      for (const rule of SAST_RULES) {
        if (isTestFile && rule.skipInTests) continue;
        // Skip false positives on test assertions checking sanitized strings like '<script>'
        if (isTestFile && rule.ruleId === 'SEC-XSS-001') continue;

        if (rule.pattern.test(line)) {
          findings.push({
            ruleId: rule.ruleId,
            severity: rule.severity,
            category: rule.category,
            file: file.path,
            line: i + 1,
            message: rule.message,
            snippet: trimmed.slice(0, 140),
            remediation: rule.remediation,
          });
        }
      }
    }
  }

  const hasBlockingFinding = findings.some(
    (f) => f.severity === 'critical' || f.severity === 'high'
  );

  return {
    findings,
    passed: !hasBlockingFinding,
  };
}
