import { GoogleGenAI, Type } from '@google/genai';
import type {
  ReferenceImplementation,
  RepositoryProfile,
  TaskSpecification,
  TestSuiteArtifact,
} from '../../src/shared/types.ts';
import {
  ReferenceImplementationSchema,
  TaskSpecificationSchema,
  TestSuiteArtifactSchema,
} from '../../src/shared/schemas.ts';

const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Configure it in Settings > Secrets to run AI task generation.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateStructuredJson<T>(options: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Record<string, unknown>;
  validate: (parsed: unknown) => T;
}): Promise<T> {
  const ai = getGeminiClient();
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: options.prompt,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: options.responseSchema,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Model returned an empty response.');
      }

      const parsed = JSON.parse(rawText);
      return options.validate(parsed);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }

  throw new Error(`Structured AI generation failed after retries: ${lastError?.message ?? 'Unknown error'}`);
}

function formatRepoContext(
  profile: RepositoryProfile,
  sourceFiles: Array<{ path: string; content: string }>
): string {
  const header = [
    `Repository: ${profile.repoUrl} (branch: ${profile.branch}, commit: ${profile.commitSha})`,
    `Stack: ${profile.language} / ${profile.framework} / Test Runner: ${profile.testFramework}`,
    `Files (${profile.fileCount}): ${profile.files.join(', ')}`,
  ].join('\n');

  const fileBlocks = sourceFiles
    .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
    .join('\n\n');

  return `${header}\n\n${fileBlocks}`;
}

/**
 * STAGE 1 (Separated): Feature Task Specification Generation
 */
export async function generateTaskSpecification(
  profile: RepositoryProfile,
  sourceFiles: Array<{ path: string; content: string }>,
  featureFocus?: string
): Promise<TaskSpecification> {
  const context = formatRepoContext(profile, sourceFiles);
  const focusLine = featureFocus?.trim()
    ? `Requested feature focus: ${featureFocus.trim()}`
    : 'Choose one realistic, self-contained, high-value backend/domain feature that fits naturally into this repository without adding external dependencies.';

  const prompt = [
    'Analyze the following software repository and design a realistic, unambiguous feature-development evaluation task.',
    focusLine,
    'Requirements:',
    '- Preserve the existing language, framework, and zero-external-dependency compatibility.',
    '- Include clear observable acceptance criteria (AC-1, AC-2, ...) and concrete OWASP security requirements (SEC-1, ...).',
    '- Map every requirement to affected files and test categories in traceabilityMatrix.',
    '',
    context,
  ].join('\n');

  return generateStructuredJson({
    systemInstruction:
      'You are a Principal Software Architect designing realistic engineering evaluation tasks. Output strictly valid JSON matching the schema.',
    prompt,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        difficulty: { type: Type.STRING, enum: ['standard', 'advanced', 'architectural'] },
        problemStatement: { type: Type.STRING },
        businessContext: { type: Type.STRING },
        acceptanceCriteria: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              description: { type: Type.STRING },
              observableOutcome: { type: Type.STRING },
            },
            required: ['id', 'description', 'observableOutcome'],
          },
        },
        securityRequirements: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              category: { type: Type.STRING },
              requirement: { type: Type.STRING },
            },
            required: ['id', 'category', 'requirement'],
          },
        },
        nonFunctionalRequirements: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        affectedFiles: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        traceabilityMatrix: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              requirementId: { type: Type.STRING },
              requirementSummary: { type: Type.STRING },
              affectedFiles: { type: Type.ARRAY, items: { type: Type.STRING } },
              testCategories: { type: Type.ARRAY, items: { type: Type.STRING } },
              verificationMethod: { type: Type.STRING },
            },
            required: [
              'requirementId',
              'requirementSummary',
              'affectedFiles',
              'testCategories',
              'verificationMethod',
            ],
          },
        },
      },
      required: [
        'title',
        'difficulty',
        'problemStatement',
        'businessContext',
        'acceptanceCriteria',
        'securityRequirements',
        'nonFunctionalRequirements',
        'affectedFiles',
        'traceabilityMatrix',
      ],
    },
    validate: (data) => TaskSpecificationSchema.parse(data),
  });
}

/**
 * STAGE 2 (Separated): Reference Implementation Generation
 */
export async function generateReferenceImplementation(
  profile: RepositoryProfile,
  sourceFiles: Array<{ path: string; content: string }>,
  specification: TaskSpecification
): Promise<ReferenceImplementation> {
  const context = formatRepoContext(profile, sourceFiles);
  const prompt = [
    'Implement the following approved feature specification in the repository below.',
    'Strict engineering rules:',
    '- Return complete updated file contents for every modified or created file in patches[].',
    '- Do NOT modify existing test files (leave regression tests untouched).',
    '- Do NOT add external npm dependencies.',
    '- Follow OWASP secure coding: strict input validation, explicit authorization checks, timing-safe token comparison where relevant, no eval/exec/shell/innerHTML, defensive copying of returned internal records.',
    '- Preserve 100% backward compatibility with existing exported functions, classes, and routes.',
    '',
    'APPROVED SPECIFICATION:',
    JSON.stringify(specification, null, 2),
    '',
    'REPOSITORY CONTEXT:',
    context,
  ].join('\n');

  return generateStructuredJson({
    systemInstruction:
      'You are a Senior Full-Stack & Application Security Engineer writing clean, idiomatic, production-ready reference implementations. Output strictly valid JSON matching the schema.',
    prompt,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        architecturalDecisions: { type: Type.ARRAY, items: { type: Type.STRING } },
        securityControlsApplied: { type: Type.ARRAY, items: { type: Type.STRING } },
        patches: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING },
              action: { type: Type.STRING, enum: ['create', 'modify', 'delete'] },
              rationale: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ['path', 'action', 'rationale', 'content'],
          },
        },
      },
      required: ['summary', 'architecturalDecisions', 'securityControlsApplied', 'patches'],
    },
    validate: (data) => ReferenceImplementationSchema.parse(data),
  });
}

/**
 * STAGE 3 (Separated): Independent Test Authoring
 * Intentionally separated from the implementer role to independently verify outcomes,
 * state transitions, authorization denials, boundaries, and negative paths.
 */
export async function generateIndependentTestSuite(
  profile: RepositoryProfile,
  sourceFiles: Array<{ path: string; content: string }>,
  specification: TaskSpecification,
  implementation: ReferenceImplementation
): Promise<TestSuiteArtifact> {
  const context = formatRepoContext(profile, sourceFiles);
  const publicExportsSummary = implementation.patches
    .map((p) => `--- UPDATED FILE: ${p.path} (${p.action}) ---\n${p.content}`)
    .join('\n\n');

  const prompt = [
    'You are an Independent QA Automation & AppSec Engineer.',
    'Author a thorough automated test file (or files) using the repository exact test runner.',
    `Detected test runner: ${profile.testFramework} (command: ${profile.testCommand.join(' ')}).`,
    'Rules:',
    '- Place new test file(s) under `test/` (e.g. `test/feature-verification.test.js`) matching the repo test glob (`test/*.test.js`).',
    '- Do NOT overwrite existing baseline test files.',
    '- Independently verify actual persisted state, error codes/status codes, authorization denials, boundary inputs, and negative cases.',
    '- Ensure tests will FAIL if security checks, boundary checks, or core logic are mutated or removed (strong mutation killing power).',
    '- Use only built-in Node modules (`node:test`, `node:assert/strict`) and relative imports from `../src/...` matching the repo module syntax.',
    '',
    'SPECIFICATION:',
    JSON.stringify(specification, null, 2),
    '',
    'UPDATED SOURCE INTERFACE TO VERIFY:',
    publicExportsSummary,
    '',
    'BASELINE REPOSITORY CONTEXT:',
    context,
  ].join('\n');

  return generateStructuredJson({
    systemInstruction:
      'You are an Independent QA Automation Architect and Security Tester. Write deterministic, self-contained tests that rigorously assert state, boundaries, and access control. Output strictly valid JSON matching the schema.',
    prompt,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        regressionGuarantees: { type: Type.ARRAY, items: { type: Type.STRING } },
        testFiles: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING },
              categories: {
                type: Type.ARRAY,
                items: {
                  type: Type.STRING,
                  enum: [
                    'unit',
                    'integration',
                    'e2e',
                    'negative',
                    'boundary',
                    'regression',
                    'security',
                    'performance',
                  ],
                },
              },
              coveredRequirementIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              rationale: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ['path', 'categories', 'coveredRequirementIds', 'rationale', 'content'],
          },
        },
      },
      required: ['summary', 'regressionGuarantees', 'testFiles'],
    },
    validate: (data) => TestSuiteArtifactSchema.parse(data),
  });
}
