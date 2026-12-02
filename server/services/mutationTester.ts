import fs from 'node:fs/promises';
import type { MutantResult, MutationReport } from '../../src/shared/types.ts';
import { assertSafeRelativePath, runSafeCommand } from '../security/guards.ts';

interface CandidateMutant {
  file: string;
  line: number;
  operator: string;
  originalLine: string;
  mutatedLine: string;
}

interface MutationRule {
  operator: string;
  match: RegExp;
  replace: (line: string) => string | null;
}

const MUTATION_RULES: MutationRule[] = [
  {
    operator: 'EqualityFlip (=== -> !==)',
    match: /(?<![!=])===(?!=)/,
    replace: (line) => line.replace(/(?<![!=])===(?!=)/, '!=='),
  },
  {
    operator: 'EqualityFlip (!== -> ===)',
    match: /!==/,
    replace: (line) => line.replace(/!==/, '==='),
  },
  {
    operator: 'LogicalFlip (&& -> ||)',
    match: /&&/,
    replace: (line) => line.replace(/&&/, '||'),
  },
  {
    operator: 'LogicalFlip (|| -> &&)',
    match: /\|\|/,
    replace: (line) => (line.includes('??') ? null : line.replace(/\|\|/, '&&')),
  },
  {
    operator: 'BoundaryFlip (< -> <=)',
    match: /\s<\s/,
    replace: (line) => line.replace(/\s<\s/, ' <= '),
  },
  {
    operator: 'BoundaryFlip (> -> >=)',
    match: /\s>\s/,
    replace: (line) => line.replace(/\s>\s/, ' >= '),
  },
  {
    operator: 'BoundaryFlip (>= -> >)',
    match: /\s>=\s/,
    replace: (line) => line.replace(/\s>=\s/, ' > '),
  },
  {
    operator: 'BoundaryFlip (<= -> <)',
    match: /\s<=\s/,
    replace: (line) => line.replace(/\s<=\s/, ' < '),
  },
  {
    operator: 'BooleanFlip (true -> false)',
    match: /\btrue\b/,
    replace: (line) => line.replace(/\btrue\b/, 'false'),
  },
  {
    operator: 'GuardNegation (if (!x) -> if (x))',
    match: /if\s*\(\s*!(?!=)/,
    replace: (line) => line.replace(/if\s*\(\s*!(?!=)/, 'if ('),
  },
];

function collectCandidateMutants(
  files: Array<{ path: string; content: string }>,
  maxMutants: number
): CandidateMutant[] {
  const candidates: CandidateMutant[] = [];

  for (const file of files) {
    if (!/\.(js|mjs|cjs|ts)$/i.test(file.path)) continue;
    if (/(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[jt]s$/i.test(file.path)) continue;

    const lines = file.content.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith('//') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('import ') ||
        trimmed.startsWith('export class ') ||
        trimmed.startsWith('console.')
      ) {
        continue;
      }

      // Focus on lines containing meaningful control flow or state transitions
      const isInteresting =
        trimmed.startsWith('if ') ||
        trimmed.startsWith('if(') ||
        trimmed.includes('frozen') ||
        trimmed.includes('role') ||
        trimmed.includes('return ') ||
        trimmed.includes('balance') ||
        trimmed.includes('length') ||
        trimmed.includes('status');

      if (!isInteresting) continue;

      for (const rule of MUTATION_RULES) {
        if (rule.match.test(line)) {
          const mutatedLine = rule.replace(line);
          if (mutatedLine && mutatedLine !== line) {
            candidates.push({
              file: file.path,
              line: idx + 1,
              operator: rule.operator,
              originalLine: trimmed.slice(0, 120),
              mutatedLine: mutatedLine.trim().slice(0, 120),
            });
            break; // 1 mutation per line for clean spread
          }
        }
      }
    }
  }

  // Spread selections evenly across all candidate lines up to maxMutants
  if (candidates.length <= maxMutants) return candidates;
  const selected: CandidateMutant[] = [];
  const step = candidates.length / maxMutants;
  for (let i = 0; i < maxMutants; i++) {
    selected.push(candidates[Math.floor(i * step)]);
  }
  return selected;
}

export async function runMutationTesting(options: {
  sandboxDir: string;
  targetFiles: Array<{ path: string; content: string }>;
  testCommand: string[];
  maxMutants?: number;
  thresholdPercent?: number;
}): Promise<MutationReport> {
  const maxMutants = options.maxMutants ?? 10;
  const thresholdPercent = options.thresholdPercent ?? 70;
  const candidates = collectCandidateMutants(options.targetFiles, maxMutants);

  if (candidates.length === 0) {
    return {
      totalMutants: 0,
      killed: 0,
      survived: 0,
      timedOut: 0,
      killRatePercent: 0,
      thresholdPercent,
      passed: false,
      mutants: [],
    };
  }

  const results: MutantResult[] = [];
  const [execBin, ...execArgs] = options.testCommand;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const absPath = assertSafeRelativePath(options.sandboxDir, candidate.file);
    const originalContent = await fs.readFile(absPath, 'utf8');
    const lines = originalContent.split(/\r?\n/);

    const mutatedLines = [...lines];
    const lineIndex = candidate.line - 1;
    const indent = lines[lineIndex].match(/^\s*/)?.[0] ?? '';
    mutatedLines[lineIndex] = indent + candidate.mutatedLine;

    const start = Date.now();
    try {
      await fs.writeFile(absPath, mutatedLines.join('\n'), 'utf8');
      const run = await runSafeCommand(execBin, execArgs, {
        cwd: options.sandboxDir,
        timeoutMs: 10_000,
      });

      const status: MutantResult['status'] = run.timedOut
        ? 'timeout'
        : run.exitCode !== 0
          ? 'killed'
          : 'survived';

      results.push({
        id: `MUT-${String(i + 1).padStart(2, '0')}`,
        file: candidate.file,
        line: candidate.line,
        operator: candidate.operator,
        originalSnippet: candidate.originalLine,
        mutatedSnippet: candidate.mutatedLine,
        status,
        durationMs: Date.now() - start,
      });
    } finally {
      // Always restore original file content
      await fs.writeFile(absPath, originalContent, 'utf8');
    }
  }

  const killed = results.filter((r) => r.status === 'killed').length;
  const timedOut = results.filter((r) => r.status === 'timeout').length;
  const survived = results.filter((r) => r.status === 'survived').length;
  const effectiveKilled = killed + timedOut;
  const killRatePercent = Math.round((effectiveKilled / results.length) * 100);

  return {
    totalMutants: results.length,
    killed,
    survived,
    timedOut,
    killRatePercent,
    thresholdPercent,
    passed: killRatePercent >= thresholdPercent,
    mutants: results,
  };
}
