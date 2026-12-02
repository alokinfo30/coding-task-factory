import { z } from 'zod';

const BRANCH_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,99}$/;

export const CreateTaskRequestSchema = z.object({
  repoUrl: z
    .string()
    .trim()
    .min(1, 'Repository URL is required')
    .max(300, 'Repository URL is too long'),
  branch: z
    .string()
    .trim()
    .min(1, 'Branch name is required')
    .max(100, 'Branch name is too long')
    .refine((val) => BRANCH_REGEX.test(val) && !val.includes('..') && !val.startsWith('-'), {
      message: 'Branch name contains invalid characters',
    }),
  featureFocus: z
    .string()
    .trim()
    .max(240, 'Feature focus must be 240 characters or fewer')
    .optional()
    .default(''),
  autoStart: z.boolean().optional().default(true),
});

export type CreateTaskRequest = z.infer<typeof CreateTaskRequestSchema>;

export const TaskSpecificationSchema = z.object({
  title: z.string().min(5).max(140),
  difficulty: z.enum(['standard', 'advanced', 'architectural']),
  problemStatement: z.string().min(20),
  businessContext: z.string().min(10),
  acceptanceCriteria: z
    .array(
      z.object({
        id: z.string().min(2),
        description: z.string().min(5),
        observableOutcome: z.string().min(5),
      })
    )
    .min(2),
  securityRequirements: z
    .array(
      z.object({
        id: z.string().min(2),
        category: z.string().min(2),
        requirement: z.string().min(5),
      })
    )
    .min(1),
  nonFunctionalRequirements: z.array(z.string().min(3)).min(1),
  affectedFiles: z.array(z.string().min(1)).min(1),
  traceabilityMatrix: z
    .array(
      z.object({
        requirementId: z.string().min(2),
        requirementSummary: z.string().min(4),
        affectedFiles: z.array(z.string().min(1)).min(1),
        testCategories: z.array(z.string().min(2)).min(1),
        verificationMethod: z.string().min(4),
      })
    )
    .min(1),
});

export const ReferenceImplementationSchema = z.object({
  summary: z.string().min(10),
  architecturalDecisions: z.array(z.string().min(5)).min(1),
  securityControlsApplied: z.array(z.string().min(5)).min(1),
  patches: z
    .array(
      z.object({
        path: z.string().min(1),
        action: z.enum(['create', 'modify', 'delete']),
        rationale: z.string().min(4),
        content: z.string(),
      })
    )
    .min(1),
});

export const TestCategoryEnum = z.enum([
  'unit',
  'integration',
  'e2e',
  'negative',
  'boundary',
  'regression',
  'security',
  'performance',
]);

export const TestSuiteArtifactSchema = z.object({
  summary: z.string().min(10),
  regressionGuarantees: z.array(z.string().min(4)).min(1),
  testFiles: z
    .array(
      z.object({
        path: z.string().min(1),
        categories: z.array(TestCategoryEnum).min(1),
        coveredRequirementIds: z.array(z.string().min(2)).min(1),
        rationale: z.string().min(4),
        content: z.string().min(20),
      })
    )
    .min(1),
});

export const StandaloneScanRequestSchema = z.object({
  taskId: z.string().min(1),
});
