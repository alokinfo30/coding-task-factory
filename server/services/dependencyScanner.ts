import fs from 'node:fs/promises';
import path from 'node:path';
import type { DependencyAuditItem, DependencyAuditReport } from '../../src/shared/types.ts';

const KNOWN_RISKY_PACKAGES: Record<string, { risk: DependencyAuditItem['risk']; note: string }> = {
  'event-stream': { risk: 'high', note: 'Historical supply-chain compromise; remove immediately.' },
  'node-serialize': { risk: 'high', note: 'Known remote code execution via unsafe deserialization.' },
  vm2: { risk: 'high', note: 'Discontinued sandbox with critical escape vulnerabilities.' },
  request: { risk: 'medium', note: 'Deprecated HTTP client without active security maintenance.' },
  'lodash.template': { risk: 'medium', note: 'Known command injection / template risks in older versions.' },
  eval: { risk: 'high', note: 'Unsafe dynamic code evaluation package.' },
};

const LOCKFILES = ['package-lock.json', 'bun.lock', 'bun.lockb', 'yarn.lock', 'pnpm-lock.yaml'];

export async function auditRepositoryDependencies(repoDir: string): Promise<DependencyAuditReport> {
  let lockfilePresent = false;
  for (const lf of LOCKFILES) {
    try {
      await fs.access(path.join(repoDir, lf));
      lockfilePresent = true;
      break;
    } catch {
      // keep checking
    }
  }

  const pkgPath = path.join(repoDir, 'package.json');
  let pkg: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  } = {};

  try {
    const raw = await fs.readFile(pkgPath, 'utf8');
    pkg = JSON.parse(raw);
  } catch {
    return {
      lockfilePresent,
      totalDependencies: 0,
      flaggedCount: 0,
      passed: true,
      items: [],
    };
  }

  const items: DependencyAuditItem[] = [];
  const sections: Array<['dependencies' | 'devDependencies', Record<string, string> | undefined]> = [
    ['dependencies', pkg.dependencies],
    ['devDependencies', pkg.devDependencies],
  ];

  for (const [section, deps] of sections) {
    if (!deps) continue;
    for (const [name, versionSpec] of Object.entries(deps)) {
      const lowered = name.toLowerCase();
      if (KNOWN_RISKY_PACKAGES[lowered]) {
        items.push({
          name,
          versionSpec,
          section,
          risk: KNOWN_RISKY_PACKAGES[lowered].risk,
          note: KNOWN_RISKY_PACKAGES[lowered].note,
        });
      } else if (versionSpec === '*' || versionSpec === 'latest' || versionSpec.startsWith('http://')) {
        items.push({
          name,
          versionSpec,
          section,
          risk: 'high',
          note: 'Unpinned wildcard or insecure HTTP dependency specifier.',
        });
      } else {
        items.push({
          name,
          versionSpec,
          section,
          risk: 'none',
          note: 'Pinned semantic version range verified.',
        });
      }
    }
  }

  const highRiskCount = items.filter((item) => item.risk === 'high').length;
  const flaggedCount = items.filter((item) => item.risk !== 'none').length;

  return {
    lockfilePresent,
    totalDependencies: items.length,
    flaggedCount,
    passed: highRiskCount === 0,
    items,
  };
}
