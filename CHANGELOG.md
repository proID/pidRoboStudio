# Changelog

## 0.1.16

- Update the date in an existing `///COMM vMAJOR.MINOR.PATCH DD.MM.YYYY author` line whenever a changed JBI file is saved.
- Increment the patch version automatically when the version still matches the last saved file; preserve a version that was changed manually before saving.
- Preserve the existing COMM prefix spacing and author suffix, leave files without a valid COMM line untouched, and allow the behavior to be disabled with `inform.metadata.updateCommOnSave`.

## 0.1.15

- Replaced the alphabetical job-graph grid with a deterministic hierarchical layout based on CALL/JUMP dependencies and strongly connected components.
- Reduce visual crossings through repeated layer ordering and draw curved, directed edges behind the job nodes without permanent edge labels.
- Added CALL/JUMP/cycle styling, entry and unreachable states, hover path highlighting, job search, zoom controls, panning, keyboard navigation, and richer tooltips.

## 0.1.14

- Added a source-folder picker for the interactive job dependency graph and scope all graph nodes, edges, cycles, and navigation to that folder.
- Show the selected graph source folder in the panel to make the active scope explicit.
- Add every unnamed variable and position to the project documentation diagnostics with its first location, usage count, and affected jobs.

## 0.1.13

- Added an **Unbenannte Variablen und I/Os** project view with separate groups for variables, positions, I/O signals, and MREG registers.
- List every unnamed symbol with its access summary and expandable job/line usage locations.
- Respect global names, project-wide signal names, and job-scoped variable names when identifying unnamed usages.

## 0.1.12

- Added a dedicated source-folder picker before project documentation is generated.
- Build the documentation index, references, diagnostics, and call graph only from JBI files below the selected source folder, excluding backups elsewhere in the workspace.
- Keep the output-folder selection separate and show the selected source and JBI file count in the confirmation.

## 0.1.11

- Standardized direct numeric INFORM variables to three digits, including `D000` instead of the previous four-digit D-variable spelling.
- Normalize excess leading zeros such as `D0090` to `D090` while preserving values above 999 and five-digit `P00001` position records.
- Use the same three-digit default when importing VARNAME entries without an existing project spelling.

## 0.1.10

- Replaced persistent inline reference counts with an on-demand hover entry for variables, positions, signals, and registers.
- Hover now shows the live project-wide reference count and an **anzeigen** link that opens the reference list.
- Reference hover and Find All References both use current unsaved positions while keeping all other project files indexed.

## 0.1.9

- Removed the repeated variable or signal identifier from inline reference hints; hints now show only the clickable reference count.

## 0.1.8

- Calculate inline reference positions from the current unsaved editor text instead of stale line and column offsets from the last project-index refresh.
- Place reference hints at the end of each code line and include the relevant identifier, keeping operators and expressions visually intact.
- Replace saved occurrences from the active document with its live occurrences so counts and clickable locations remain correct without double counting.

## 0.1.7

- Replaced per-occurrence usage CodeLens rows with clickable inline reference hints, preventing VS Code's automatic CodeLens recalculation from changing editor line heights while typing.
- Every indexed variable, position, signal, and register occurrence still displays its project-wide reference count and opens the same reference list when clicked.
- Kept only the stable caller/callee CodeLens at the top of each job.

## 0.1.6

- Stopped rebuilding and invalidating all usage CodeLens entries 200 ms after every keystroke, which caused the editor viewport to jump while typing.
- Project references now refresh after saved/external JBI file changes, file creation/deletion, relevant configuration changes, or an explicit manual refresh.
- Added **INFORM: Projektindex und Verweise aktualisieren** to rebuild every project reference on demand.

## 0.1.5

- Show usage CodeLens entries at every indexed variable, position, signal, and register occurrence instead of only the first occurrence of each symbol per job.
- Added regression coverage ensuring repeated uses of the same symbol remain visible.

## 0.1.4

- Fixed project usage CodeLens entries disappearing and reappearing because their own read request triggered another project refresh.
- Added a shared refresh state so CodeLens and reference queries reuse the initialized index or join an in-flight refresh without firing change events.
- Project index change events are now limited to initial loading and real file or configuration invalidations.

## 0.10.3

- Changed **Format Document** to reproduce the YRC1000micro controller's external JBI representation.
- Added controller-compatible tab-plus-space indentation, top-level CASE/DEFAULT alignment, CRLF output, a final line ending, and preservation of blank controller comment lines.
- Added safe minimum-width formatting for direct INFORM variables (`B090`, `I092`, `D0090`) without changing strings, comments, job names, labels, indirect syntax, or already-correct longer identifiers.
- Verified byte-identical output for the supplied SYS_CNTRL before/controller pair and idempotence across all 33 supplied controller-exported jobs.

## 0.10.2

- Fixed usage CodeLens clicks searching for the instruction under the editor cursor instead of the indexed variable or signal.
- Usage CodeLens now opens the precomputed project-wide reference locations at the exact symbol position.

## 0.10.1

- Replaced the raw Markdown-to-PDF dump with a structured, human-readable A4 layout.
- Added wrapped table cells, repeated table headers, alternating row colors, section page breaks, and consistent headers and page numbers.
- Kept large occurrence lists inside their table cells with an explicit continuation count instead of clipping content.

## 0.10.0

- Added deterministic Markdown, print-ready HTML, and paginated A4 PDF project documentation.
- Added indexed job summaries, call edges, virtual names, variables, positions, I/O, MREG registers, occurrence locations, and diagnostics to every format.
- Added explicit preview/overwrite confirmation through **INFORM: Projektdokumentation erzeugen**.

## 0.9.0

- Added YRC1000micro and YRC1000 controller profiles with SUBSET, STANDARD, and EXPANDED language-level context on every visible diagnostic.
- Added manual-derived checks for TM, MREG, tool and position ranges; SETTM/SETREG/GETREG operand types; and VJ, PL, ACC, and DEC motion parameters.
- Added diagnostics for documented optional motion tags and configurable installed controller options.
- Added per-code `off`/`info`/`warning`/`error` severity overrides through `inform.diagnostics.rules`.

## 0.8.0

- Added an incrementally refreshed INFORM activity-bar explorer for jobs, variables, positions, I/O signals, and MREG registers, including virtual names and access filters.
- Added workspace references for static variables, signals/registers, and job callers plus CodeLens usage/caller counts.
- Added caller/callee navigation, an interactive SVG job graph, configurable entry jobs, and diagnostics for missing, unreachable, and recursive jobs.

## 0.7.0

- Added one-command recursive Storage-Card folder import with encoding detection, JBI inventory, duplicate-job and incomplete-backup diagnostics.
- Added a modal dry-run summary before `.inform-symbols.json` is changed and machine-readable import reports under `.inform-reports`.
- Added mandatory in-memory roundtrip validation before name-file export, SHA-256 source/output checksums, an export manifest, and an operation report.
- Verified the supplied Storage Card end to end: all six supported DAT files roundtrip byte-identically when mappings are unchanged.

## 0.6.0

- Added template-based export of VARNAME, IONAME, EXIONAME, TMNAME, IOMNAME and FLNAME files with preview counts and overwrite protection.
- Added free-slot insertion, line-ending/encoding preservation, and loss-preventing Shift-JIS checks.
- Added the tested project-index foundation for jobs, calls, labels, variables, signals/registers and initial read/write classification.

## 0.5.3

- Added individual folding ranges for ELSEIF, ELSEIFEXP, ELSE, CASE and DEFAULT branches.
- Added regression tests for repeated IF and SWITCH branches with nested content.

## 0.5.2

- Added FLNAME.DAT import for zero-based FL flag-variable names.
- Empty controller slots are preserved for numbering and skipped during import.

## 0.5.1

- Corrected IOMNAME.DAT semantics: entries are zero-based `MREG#(n)` register names, not `IOM#(n)` signals.
- Added transparent reading and import-time migration of legacy `IOM#(n)` mappings from version 0.5.0.

## 0.5.0

- Added multi-file import for IONAME.DAT, EXIONAME.DAT, TMNAME.DAT and IOMNAME.DAT alongside VARNAME.DAT.
- Added named signal mappings, inlay hints, hover and completion for statically numbered I/O signals.
- Added separate metadata import for I/O-monitor names and safe multi-file conflict handling.

## 0.4.0

- Added safe import of controller `VARNAME.DAT` files for B/I/D/R/S/P/BP/EX variable names.
- Added UTF-8, UTF-16 and Shift-JIS decoding, conflict strategies, import summaries and preservation of existing descriptions.
- Added zero-padding-independent matching and workspace-aware preferred JBI spelling.

## 0.3.0

- Added non-destructive virtual variable names stored in `.inform-symbols.json`.
- Added inlay hints and variable hover information without modifying JBI text.
- Added alias completion that inserts the real controller variable.
- Added project-global and job-local scopes, JSON schema validation, file watching, an example map and commands to open or edit mappings.

## 0.2.0

- Added completion for all UDL keywords, local labels and workspace jobs.
- Added hover documentation for structured language and common instructions.
- Added live diagnostics for malformed blocks, invalid branches, duplicate/unknown/overlong labels, mismatched NEXT variables and long comments.
- Added go-to-definition for labels and job files, label references and safe label rename.
- Added document symbols and an INFORM-aware document formatter.

## 0.1.0

- Initial Yaskawa/Motoman INFORM syntax grammar generated from the supplied Notepad++ UDL.
- Added nested folding, language configuration, snippets and example `.JBI` program.
- Cross-checked structured syntax, comments, labels and variable families against Yaskawa document 181276-1CD.
