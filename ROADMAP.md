# pidRoboStudio implementation roadmap

Current release: **0.5.0**. Bundled HC20/HC20DTP models and a local MCP interface with explicit IDE approvals are implemented; see [MCP](docs/MCP.md). Added URDF/WebGL models, offline FK/IK, calibrated read-only live joints and all 44 documented HSES robot command codes. See [3D](docs/ROBOT-3D.md) and [HSES capabilities and validation](docs/HSES-CAPABILITIES.md). The researched feature roadmap is implemented as an internal engineering release: read-only diagnostics, semantic comparison, position/tool/frame inspection, portable baselines and conflict detection, dependent-job transfer preparation, traces, source/template helpers, archives and restores, static 3D targets, file-based simulation handoff and local/contextual help. See [implementation and explicit limits](docs/ENGINEERING.md), [research](docs/FEATURE-RESEARCH.md), and the original [IDE plan](docs/IDE-PLAN.md). Native vendor simulation, validated live source-line highlighting and signed automatic updates remain follow-up integrations.

The historical phase/version labels below belong to the earlier language-extension roadmap; they do not describe the current package version.

The roadmap is ordered around one shared semantic project index. Controller/JBI files remain read-only unless the user explicitly confirms an export or refactoring preview.

## Foundation - completed through 0.10.0

- TextMate highlighting, structured folding, formatting, snippets and language diagnostics.
- Label/job navigation and safe local-label rename.
- Virtual global/job-local variable names with all supplied Yaskawa name-file imports.
- Project index for jobs, calls, labels, variables, signals/registers, spelling variants and initial read/write classification.
- Template-based export for VARNAME, IONAME, EXIONAME, TMNAME, IOMNAME and FLNAME with preview and overwrite protection.

## Phase 1 - backup workflow - completed in 0.7.0

- Import a complete Storage Card folder with one command.
- Detect supported DAT/JBI files, encodings, duplicate jobs and incomplete backups.
- Show a dry-run summary before updating `.inform-symbols.json`.
- Add export manifest, checksums and a machine-readable operation report.
- Acceptance: importing and exporting the supplied six DAT templates roundtrips every named slot without changing untouched lines.

## Phase 2 - project explorer - completed in 0.8.0

- Tree views for jobs, variables, positions, I/O signals and MREG registers.
- Group by INFORM type, display name, job and access kind.
- Filter unused/read-only/write-only items and navigate to each occurrence.
- Acceptance: counts equal project-index results and refresh incrementally after file edits.

## Phase 3 - references and CodeLens - completed in 0.8.0

- Workspace references for variables, static signals/registers, positions, labels and jobs.
- Read/write/read-write classification with command-specific rules.
- CodeLens for usage counts, callers and navigation.
- Acceptance: reference edits never include comments, strings or indirect runtime addresses.

## Phase 4 - job graph - completed in 0.8.0

- Interactive caller/callee tree and graph.
- Missing, unreachable and recursive job diagnostics.
- Entry-job configuration for intentional roots.
- Acceptance: every static CALL/JUMP JOB edge is represented once and cycles are reported with their path.

## Phase 5 - controller profiles and diagnostics - completed in 0.9.0

- Profiles for YRC1000micro/YRC1000 and configured language level/options.
- Range/type checks for variables, signals, registers and instruction parameters.
- Motion, block and controller-option diagnostics derived from manuals.
- Acceptance: every diagnostic includes controller/profile context and can be individually configured.

## Phase 6 - documentation - completed in 0.10.0

- Generate Markdown and HTML first, followed by PDF.
- Job summaries, call graph, names, I/O, variables, registers, positions and diagnostics.
- Acceptance: deterministic output suitable for source control and printable PDF without clipped tables.
- Readability follow-up completed in 0.10.1: the PDF uses structured tables, wrapping, repeated headers and controlled page breaks instead of rendering Markdown source literally.

## Phase 7 - semantic backup comparison

- Compare jobs independent of irrelevant whitespace/zero padding.
- Compare name files, positions, jobs and controller metadata.
- Acceptance: separate semantic changes from formatting-only changes and export a review report.

## Phase 8 - positions

- Position table, type/frame/tool/configuration display and usage analysis.
- Changed/unused positions and suspicious jump-distance checks.
- Optional 3D point/path visualization after coordinate semantics are validated.
- Acceptance: visualization never implies collision or safety validation.

## Phase 9 - safe refactoring

- Previewed rename/renumber operations for jobs, labels, variables, signals and positions.
- Atomic workspace edits with collision and range checks.
- Acceptance: cancellation writes nothing; successful edits leave no stale static references.

## Phase 10 - validated deployment

- Preflight diagnostics, encoding/EOL checks, semantic diff and mandatory backup step.
- Explicit target confirmation and operation log.
- Acceptance: deployment remains separate from Save and clearly states that lexical validation cannot guarantee safe robot motion.
