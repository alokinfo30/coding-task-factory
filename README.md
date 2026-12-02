# Coding Task Factory

A full-stack engineering workbench that inspects Git repositories, generates structured feature-development task packages with separated AI stages, and deterministically validates every package inside isolated sandboxes with regression suites, static security analysis (SAST), dependency auditing, and mutation testing.

## Architecture & Key Capabilities

### Separated 6-Stage Pipeline
1. **Repository Inspection & Starting Commit Capture** (`server/services/repoAnalyzer.ts`): Checks out the target repository and branch into an isolated temporary directory, detects language, framework, package manager, and test runner, and records the exact starting Git commit SHA.
2. **Baseline Verification**: Runs the repository's existing test suite before any edits are made.
3. **Feature Specification Generation** (`server/services/aiPipeline.ts`): Generates schema-validated requirements, observable acceptance criteria, OWASP security requirements, and a requirements traceability matrix.
4. **Reference Implementation Generation**: Produces idiomatic file patches with explicit architectural decisions and security controls while leaving existing regression tests intact.
5. **Independent Test Suite Authoring**: Independently generates unit, integration, negative, boundary, regression, and security tests tailored to the repository's test runner.
6. **Deterministic Sandboxed Validation** (`server/services/validationEngine.ts`): Re-verifies the starting commit, runs baseline tests, applies patches with strict path confinement, executes original regression tests and new feature tests, runs static security analysis (`sastAnalyzer.ts`), audits dependencies (`dependencyScanner.ts`), runs real operator mutation testing (`mutationTester.ts`), and emits a SHA-256 integrity-hashed validation report. Any failed mandatory gate blocks the package from reaching `validated` status.

### Developer Workbench UI
- **Dashboard Summary & 7-Day Trend Chart**: Live counts for pending, in-progress, and validated task packages, average mutation kill rate, and a Recharts line chart visualizing validated tasks created over the last 7 days.
- **Task Generator**: Submit any supported HTTPS repository URL and branch name (or pick a bundled Git reference repository such as `ledger-api` or `vault-notes`) to start analysis immediately or queue as pending.
- **Search, Sort & Export**: Filter tasks by name, repository URL, or status; sort by task name, status, or creation date; and export the active task list as CSV (with spreadsheet formula-injection escaping) or JSON.
- **Task Package Inspector**: Inspect pipeline stages, requirements traceability, reference patches, generated test files, SAST findings, dependency audit results, and per-mutant kill outcomes.

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide React, Vite
- **Backend**: Node.js 22+, Express 4, Zod, `@google/genai` (server-side only)
- **Testing**: Node.js built-in test runner (`tsx --test`)

## Getting Started

### Environment Variables
Copy `.env.example` to `.env` and set the server-side secrets:

```bash
cp .env.example .env
```

- `GEMINI_API_KEY`: Required on the server to run the AI specification, reference implementation, and independent test authoring stages.
- `APP_URL`: Optional deployment URL.

### Commands

```bash
# Start full-stack dev server (Express API + Vite middleware on port 3000)
npm run dev

# Build frontend bundle for production
npm run build

# Start production server
npm run start

# Run TypeScript type checking
npm run lint

# Run automated unit, security, negative, and integration tests
npm test
```

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check |
| `GET` | `/api/presets` | List bundled Git sample repositories |
| `GET` | `/api/tasks` | List all generated task packages |
| `GET` | `/api/tasks/:id` | Retrieve full details for a single task package |
| `POST` | `/api/tasks` | Validate input and create a new task package (`repoUrl`, `branch`, optional `featureFocus`, `autoStart`) |
| `POST` | `/api/tasks/:id/run` | Start or retry the full 6-stage pipeline |
| `POST` | `/api/tasks/:id/revalidate` | Re-run deterministic sandbox validation without AI generation |
| `DELETE` | `/api/tasks/:id` | Delete a stored task package |

## Security Controls

- **Server-Only Secrets**: `GEMINI_API_KEY` stays strictly on the server and is stripped from every sandboxed Git and test subprocess environment.
- **URL & Branch Validation**: Repository URLs are restricted to HTTPS on allowlisted public Git hosts with loopback, private, and link-local addresses blocked; branch names are validated against a strict allowlist pattern to prevent argument injection.
- **Sandbox Path Confinement**: Patch and test file writes normalize paths, verify containment within the temporary sandbox directory, block `.git/` mutations, and check against symlink escapes.
- **Safe CSV Export**: CSV exports quote special characters per RFC 4180 and neutralize leading formula characters (`=`, `+`, `-`, `@`) to prevent spreadsheet formula injection.
- **API Hardening**: Express routes enforce Zod request validation, security headers, sliding-window rate limiting, and centralized error handling.
