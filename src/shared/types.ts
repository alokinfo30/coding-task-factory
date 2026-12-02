export type TaskStatus = 'pending' | 'in-progress' | 'validated' | 'failed';

export type PipelineStageKey =
  | 'repo-inspection'
  | 'baseline-verification'
  | 'task-generation'
  | 'reference-implementation'
  | 'independent-test-authoring'
  | 'sandbox-validation';

export type StageState = 'pending' | 'running' | 'passed' | 'failed' | 'skipped';

export interface PipelineStageRecord {
  key: PipelineStageKey;
  label: string;
  state: StageState;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  summary?: string;
}

export interface RepositoryProfile {
  repoUrl: string;
  branch: string;
  commitSha: string;
  commitDate: string;
  commitMessage: string;
  isCleanWorkingTree: boolean;
  sourceKind: 'bundled-sample' | 'remote-git';
  language: string;
  framework: string;
  packageManager: string;
  testFramework: string;
  testCommand: string[];
  buildCommand: string[] | null;
  architectureSummary: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  fileCount: number;
  files: string[];
}

export interface TraceabilityEntry {
  requirementId: string;
  requirementSummary: string;
  affectedFiles: string[];
  testCategories: string[];
  verificationMethod: string;
}

export interface TaskSpecification {
  title: string;
  difficulty: 'standard' | 'advanced' | 'architectural';
  problemStatement: string;
  businessContext: string;
  acceptanceCriteria: Array<{
    id: string;
    description: string;
    observableOutcome: string;
  }>;
  securityRequirements: Array<{
    id: string;
    category: string;
    requirement: string;
  }>;
  nonFunctionalRequirements: string[];
  affectedFiles: string[];
  traceabilityMatrix: TraceabilityEntry[];
}

export interface FilePatch {
  path: string;
  action: 'create' | 'modify' | 'delete';
  rationale: string;
  content: string;
  previousContent?: string;
}

export interface ReferenceImplementation {
  summary: string;
  architecturalDecisions: string[];
  securityControlsApplied: string[];
  patches: FilePatch[];
}

export type TestCategory =
  | 'unit'
  | 'integration'
  | 'e2e'
  | 'negative'
  | 'boundary'
  | 'regression'
  | 'security'
  | 'performance';

export interface GeneratedTestFile {
  path: string;
  categories: TestCategory[];
  coveredRequirementIds: string[];
  rationale: string;
  content: string;
}

export interface TestSuiteArtifact {
  summary: string;
  testFiles: GeneratedTestFile[];
  regressionGuarantees: string[];
}

export interface CommandExecutionEvidence {
  command: string;
  exitCode: number;
  passed: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  testsPassedCount?: number;
  testsFailedCount?: number;
}

export interface SecurityFinding {
  ruleId: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  file: string;
  line: number;
  message: string;
  snippet: string;
  remediation: string;
}

export interface DependencyAuditItem {
  name: string;
  versionSpec: string;
  section: 'dependencies' | 'devDependencies';
  risk: 'none' | 'low' | 'medium' | 'high';
  note: string;
}

export interface DependencyAuditReport {
  lockfilePresent: boolean;
  totalDependencies: number;
  flaggedCount: number;
  passed: boolean;
  items: DependencyAuditItem[];
}

export interface MutantResult {
  id: string;
  file: string;
  line: number;
  operator: string;
  originalSnippet: string;
  mutatedSnippet: string;
  status: 'killed' | 'survived' | 'timeout';
  durationMs: number;
}

export interface MutationReport {
  totalMutants: number;
  killed: number;
  survived: number;
  timedOut: number;
  killRatePercent: number;
  thresholdPercent: number;
  passed: boolean;
  mutants: MutantResult[];
}

export interface ValidationGateResult {
  id: string;
  label: string;
  mandatory: boolean;
  passed: boolean;
  detail: string;
}

export interface ValidationEvidence {
  evidenceVersion: string;
  validatedAt: string;
  sandboxDirHash: string;
  startingCommitSha: string;
  startingBranch: string;
  baselineExecution: CommandExecutionEvidence;
  patchApplyPassed: boolean;
  patchApplyError?: string;
  regressionExecution: CommandExecutionEvidence;
  featureTestExecution: CommandExecutionEvidence;
  sastFindings: SecurityFinding[];
  sastPassed: boolean;
  dependencyAudit: DependencyAuditReport;
  mutationReport: MutationReport;
  gates: ValidationGateResult[];
  allMandatoryGatesPassed: boolean;
  integritySha256: string;
}

export interface TaskPackage {
  id: string;
  repoUrl: string;
  branch: string;
  featureFocus?: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
  stages: PipelineStageRecord[];
  repositoryProfile?: RepositoryProfile;
  specification?: TaskSpecification;
  referenceImplementation?: ReferenceImplementation;
  testSuite?: TestSuiteArtifact;
  validationEvidence?: ValidationEvidence;
}

export interface SampleRepositoryPreset {
  id: string;
  name: string;
  repoUrl: string;
  branch: string;
  language: string;
  description: string;
  suggestedFocus: string;
}
