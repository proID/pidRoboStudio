# Changelog

## Unreleased

- Fix missing status lamps in real robot tiles by retaining their signal definitions in the published per-device webview state.

- Add compact green status lamps for the 14 supplied PLC input signals to each robot tile, with distinct off/unknown states and two-byte read-only polling.

- Preserve all User Frame definitions in selectors with explicit reasons for unsupported references, and tighten Live-Diagnose cards and spacing.

- Add compact Joint / World / User Frame position readouts to each Live-Diagnose robot tile and move fit/cube-loading controls below the 3D viewer.

- Gespeicherte Joint-Positionen lassen sich bei verbundenem Roboter über YMConnect ohne manuelle Pulszuordnung ins lokale 3D-Modell übernehmen.

- Show sequential I/O numbers above logical Ladder addresses and signal names below them, including names from the robot's .inform-symbols.json and the Yaskawa manual.
- Add a read-only Ladder Online view using the associated Studio robot connection, with live contact/coil bits, register values and green active signal paths through series and parallel branches; clear unknown, interrupted or expired values and pause hidden editors.

- Preserve the last axis values and automatic tool/TCP display when switching to local model mode; label the retained sample as paused and resume tracking only from fresh reads.

- Select named local P variables and job positions for the 3D model, apply their saved frame and tool automatically, and recognize storage-file User Frame codes correctly.
- Toggle **Alle verbinden** with **Alle trennen**, including interrupted connection attempts; keep model feedback in a fixed status line so the plant viewer does not shift.

- Repeat local Joint/Linear steps while plus/minus is held, stop on release or loss of focus, and accept direct joint/Cartesian values with validation and Enter/Escape editing.

- Place compact local jog controls inside the selected robot's diagnosis tile, collapse them while following live data, and keep the plant viewer directly below all robot tiles.

- Preserve the current tab and 3D camera when selecting another robot. Load saved cubes for every project robot with distinct colors, placement offsets and individual visibility.
- Add per-robot local model mode with Joint and Linear steps in robot base, TCP and loaded User Frames. Retain manual poses across selection and tab changes, pause only that model's tracking, and resume from fresh live data on request.
- Apply the PID icon to running Windows app windows and taskbar relaunch metadata, including later windows and pinned shortcuts.

- Monitor user output groups from USRGRPOT.DAT under Engineering → I/Os → OGU, with live values, per-group DInt/DWord display and raw hexadecimal values; share output-byte reads while retaining read-only access and definition validation.

- Select DInt (signed 32-bit) or DWord (unsigned 32-bit) for each user input group's live display; remember the selection per project and robot while preserving raw hexadecimal values.

- Show user input groups from each robot's local USRGRPIN.DAT under Engineering → I/Os → IGU, with names, start addresses, bit lengths and read-only live decimal/hex raw values up to 32 bits; reject invalid definitions and discard stale or interrupted reads.

- Add **Alle verbinden** to connect all project robots, skip existing connections and report individual failures while retaining the selected robot; switch **Verbinden** to **Trennen** for connected devices.
- Show per-robot live diagnosis tiles above the full-width 3D viewer and automatically read axes for connected robots while the viewer is visible.
- Move project robot placement, STEP plant import and model setup into a shared collapsible section below the viewer; keep detailed diagnosis and recording accessible through **Mehr**.

- Suggest the parent directory and `<project-folder>_YYYYMMDD.pidarchive` with today's local date when exporting a project archive.

- Start the portable Windows app through pidRoboStudio.exe with the PIDVISION icon and no console window; preserve project arguments and show actionable startup errors.

- Export and reopen project archives containing large documents or model files without a call-stack overflow; retain archive encoding, checksum and size validation.

- Connect all ladder entrance paths directly to the left power rail, including nested groups and counter inputs, while retaining gated branches after series contacts.

- Draw consecutive parallel ladder paths on shared branch buses while retaining instruction order, selection and original LST bytes.

- Share the RoboStudio palette with the Ladder editor and keep symbols at a uniform zoom across networks and viewport sizes; grow network space around fixed-size blocks.

- Align CIO ladder blocks with Yaskawa 181275-1CD: MLTMR support, combined GRP, terminal pulse/arithmetic blocks, named operands, instruction help and scoped micro signal/register references. Include implicit block/flag references and program-step accounting while preserving robot-compatible LST bytes.

- Open the selected robot's local CIOPRG.LST using Engineering → Ladder; choose a local file when no ladder program is present yet.
- Edit CIOPRG.LST in a graphical contact-plan editor with stacked, scrollable networks, top-aligned branches, operand editing and signal cross-references.
- Store ladder titles, comments and signal descriptions in a separate JSON sidecar; preserve unchanged controller bytes, local backups, undo and unsaved-edit transfer protection.
- Resolve signal and variable names in online/offline comparisons and Studio upload previews from the owning robot's local name table, retaining the correct names when switching robots.
- Keep single-file comparisons in Project files, show progress and results in the clicked row, and preserve other files, previous results, selection and scroll position.
- Show project robots together in a shared plant scene, with per-robot XYZ/rotation fields and mouse placement handles.
- Import a shared STEP plant model and preserve robot placements, device attachments and STEP originals/meshes in project archives.
- Group placement controls, model setup, controller geometry and offline kinematics into collapsible sections.
- Combine the live diagnostic status and robot scene in the Live & 3D view.
- Read Cube, TCP, tool interference and user-frame geometry from local controller exports or a read-only HSES snapshot.
- Persist independent overlay switches, individual Cube visibility, tool selection and model references per robot; include settings and snapshots in project archives.
- Interpret base-coordinate Cube headers correctly so valid zones are shown; keep pulse-based axis interference out of the Cube display.

## 0.6.3 — 2026-10-01

- Use the PIDVISION logo and a compact layout with project and robot dropdowns, grouped navigation and a larger working area.
- Put the robot selector in the header and Engineering beside the device list; provide compact shared actions and keyboard navigation in variable and I/O catalogs.
- Automatically read only visible variables and I/Os while connected, updating the subscription on scrolling and filtering; pause background reads for foreground actions and discard stale replies after scope changes.
- Display position variables as labeled coordinates in mm and degrees or individual pulse axes, with tool, frame and configuration metadata; preserve raw values and full controller precision.
- Correct packaged Windows host checks for equivalent paths with different letter casing.

## 0.6.2 — 2026-09-28

- Read and edit values directly in variable and IO catalogs, including full position data and network input bytes.
- Preserve read-only device profiles, explicit confirmation, original-value backups, readback verification and no automatic retry after uncertain writes.
- Show timestamped value snapshots and protocol-specific read/write availability; normal IN/OT signals remain read-only.

## 0.6.1 — 2026-09-28

- Show full standard variable ranges and fill gaps through higher project addresses, including variables absent from name files.
- Edit variable and IO names from their catalog views, updating matching local name files with backups or saving a local display name when no slot exists.

## 0.6.0 — 2026-09-28

- Add dedicated variable and IO views with type subtabs and filters for all or named project addresses, including unnamed slots from controller name files.
- Show names, descriptions and job usages from robot-specific local project sources.
- Navigate called jobs with multi-level back history.

## 0.5.20

- Hide archived jobs from the project job list, dependency tree and graphical job graph, including calls to archived jobs. Keep robot-specific archive scope and retain the full analysis index.

- Show JBI jobs as equal when only the header before the first NOP differs, with the note "Unterschiedliche Aktualwerte" in Studio and the HSES comparison. Keep full byte snapshots, hashes and transfer verification.
- Put "Lokal umverdrahten" first in the rewiring preview selection.

## 0.5.19 — 2026-09-28

- Flag empty and whitespace-only lines in the INFORM instruction section as errors, including upload preflight; preserve valid final line endings and apostrophe comments.
- Add per-watch write fields and buttons plus a batch write action, with type checks, read-only enforcement, backups, confirmation and readback verification.
- Decode complete HSES status words and show German error descriptions with filename and transfer direction; retain raw codes and explicitly identify unknown statuses.

## 0.5.18

- Allow an already-used rewiring target after explicit confirmation listing existing job usages and name replacements. Existing target operands remain unchanged; source operands are redirected to the same address.
- Accept a target number and inherit the source variable or I/O family, retaining same-type and range validation.
- Preserve editor focus, automatic saving, byte backups and stale-preview checks.

## 0.5.17

- Ask before replacing existing target names during rewiring, listing controller and display-name conflicts in the preview and retaining byte backups.
- Save the current dirty job before editor rewiring and ask directly for the target address; abort on save failure or changed robot context.
- Continue blocking target addresses already used by jobs and stale file snapshots.

## 0.5.16

- Keep the job editor visible when starting Umverdrahten from its context menu, without opening or revealing Studio.
- Open summaries and diffs only on explicit selection, beside the job editor. Keep robot scope, busy-state and cancellation checks.

## 0.5.15

- Add local robot-wide Umverdrahten for direct variables and I/O addresses, including job operands, controller names, display aliases and watches.
- Preview file diffs, reject occupied targets, preserve encodings and variable values, and back up/verify the multi-file change with rollback on failure.
- Report indirect, grouped and range accesses for manual review. Keep normal checked upload as a separate action.

## 0.5.14

- Group robot files by type in a new Explorer view and in the Studio file list, with collapsible groups and unchanged file paths.
- Refresh the Explorer when files are added or deleted, and preserve Studio selections when groups are collapsed.

## 0.5.13

- Make the Studio name-import button automatically list DAT files on the connected robot, select all supported name files, download and import them without file-picking or replacement dialogs.
- Ignore unrelated file selections/type filters, retain original-file backups and dirty-editor/cancellation checks, and report imported file/name counts.
- Keep local-file import as a separate Tools action and command-palette entry; disable online import while disconnected.
- Test automatic selection, six formats, exact read counts, robot isolation, replacement backups, no matches and cancellation.

## 0.5.12

- Add visible name-file import actions to Project Files and Tools, explicitly scoped to the selected device. Keep command-palette import available.
- Synchronize downloaded name files with the receiving robot’s aliases, including removed names in represented sections; preserve unrelated name families and job-local aliases.
- Write robot-wide variable/signal renames directly into the matching existing DAT file; preserve layout, encoding, metadata and other robot folders.
- Add per-device serialization, original-byte backups, dirty-editor/changed-file checks and rollback for paired writes. No automatic upload.
- Bundle lossless Shift-JIS encoding and cover all six name-file types, scope, cancellation and packaged-host behavior.

## 0.5.11

- Show the shared URDF robot and project STEP models in Positions & Paths, including joint controls and optional live pose reads.
- Import STEP/STP locally through an isolated Open CASCADE worker; persist original files, triangle meshes, visibility, scale and placement per device. Attach models to the scene base or robot links.
- Overlay static job targets only after explicit frame-to-URDF alignment; preserve frame/tool separation and the detailed target preview.
- Start diagnostic polling when entering Live Diagnosis for a connected device; stop and invalidate pending results on leaving or hiding Studio. Avoid late actions changing the selected tab.
- Cover real STEP unit conversion, persistence, invalid data, cancellation and recurring diagnostic lifecycle with regressions.

## 0.5.10

- Add reversible, per-robot archived-job and comparison-exclusion lists to the project manifest. Archive labels apply only to JBI files; neither label changes or deletes robot/local files.
- Hide marked files immediately in Online/Offline. “Ausgeblendete anzeigen” reveals labels and reversal actions, including online-only jobs. Local project files remain visible as references.
- Skip marked files before content reads during comparisons, including selected comparisons. Preserve exclusion metadata in reports and baseline coverage; downloads and backups remain available independently.
- Test persistence, robot isolation, invalid rules, offline reversal and exact comparison read counts.

## 0.5.9

- Compare selected files only; explicit selections determine file types and never download unrelated file contents.
- Add per-file compare/download actions to project rows and a searchable online file picker for downloading individual files without a prior full comparison.
- Show selection counts in toolbar actions. Preserve local overwrite confirmation, backups and unsaved-edit protection.
- Cover selected comparisons, online-only files, cancelled selection, invalid names and single-file download backups with host regressions.

## 0.5.8

- Fix adding a robot after editing or cancelling another robot's properties: explicitly clear the hidden device ID instead of relying on form reset.
- Separate create/edit requests. Creation always allocates a fresh ID on the host, ignoring stale form IDs; editing requires an existing target and preserves other robots and non-form settings.
- Cover repeated additions, edit/cancel followed by create, distinct IDs, persisted project contents and invalid edit targets with host and browser regressions.

## 0.5.7

- Update comparison rows from persisted download/upload-readback receipts with no additional robot reads. Keep comparisons available after toolbar transfers as well as row actions.
- Preserve and display differing readback bytes instead of discarding them behind an error popup. Byte differences remain explicit and are never reported as verified equality; users can inspect or accept the online content.
- Refresh only a stale file's row from the transfer check and allow retry without a full comparison. Add explicit single-file recovery for uncertain rows. Keep backups, cancellation, read-only and dirty-document protections.
- Diagnose the reported FC_ALIGN/FC_CALCDROP mismatches using read-only controller downloads: the controller reordered position records. Add regressions for differing/missing readback, stale-file retry, batch transfers and exact read counts.

## 0.5.6

- Refresh only the transferred file after a comparison row action instead of clearing the report and downloading every file again. Preserve other rows, the current tab, selections and scroll position; keep full comparison as an explicit action.
- Retain original snapshots, update the transferred row's byte/semantic/baseline comparison and persist the result. Failed or cancelled refreshes keep the table visible and mark only the affected row for review.
- Verify both directions, unrelated-file isolation, error/cancellation handling and persistent browser rows with selection/scroll regression checks.

## 0.5.5

- Transfer individual comparison rows directly when clicking Online übernehmen or Zum Roboter senden, without automatically opening a diff or showing a confirmation popup. Keep Unterschied available as a manual action.
- Preserve original backups, preflight, readback verification, comparison hash checks, cancellation and read-only protection. MCP/AI requests retain their IDE confirmations.

## 0.5.4

- Add per-file Online übernehmen and Zum Roboter senden buttons to changed comparison rows; one-sided files expose their available direction. Keep upload disabled for read-only devices and all transfers disabled while offline or busy.
- Preview and confirm exactly the clicked file, preserving backups, byte identity, upload preflight and readback verification. Bind each action to the current comparison and reject files changed since that comparison or during confirmation. Refresh the comparison after a successful transfer.

## 0.5.3

- Open the project directory as a VS Code workspace when selecting or creating a Studio project. Restore the Studio view after the window switches, preserve the previous workspace's remembered project, and ignore stale project roots belonging to another workspace.

## 0.5.2

- Read live joint angles through the official YMConnect 1.1.10 SDK using a bundled, self-contained Windows x64 helper. The private protocol exposes only reads and runs under the existing robot session lock.
- Display degrees alongside raw HSES pulses. Map known matching HC20/HC20DTP kinematics to URDF joints after checking robot identity, axis order, limits and freshness; preserve all stored pulse calibrations.
- Show precise failures and fall back to raw HSES with bounded SDK retry intervals. Kill cancelled/timed-out helpers before releasing the session; provide `inform.hses.poseSource = hses` to disable direct angles.
- Include .NET and app-local Visual C++ runtime files, licenses and a hash manifest in VSIX and portable packages; no robot-side installation.
- Verify 25 angle samples and 12 diagnostic samples on the authorized HC20DTP/YRC1000micro using reads only, all valid. Cover protocol errors, model mismatches, cancellation, fallback and stable browser rendering with regression checks.

## 0.5.1

- Read live controller pulses even when no URDF or confirmed pulse-to-joint mapping exists. Show raw axes, freshness, polling timing and the exact reason that a 3D pose is unavailable; never infer missing calibration.
- Preserve the WebGL canvas, diagnostic cards, watch drafts and input focus across live updates. Avoid rebuilding unchanged device lists, file tables and other panels.
- Serialize background polling with fair request-start deadlines: axes default to 500 ms, diagnosis to 1,000 ms, both configurable from 250 to 5,000 ms. Display actual intervals and query durations; slow responses cannot build a request backlog.
- Keep heartbeat checks in the background, refresh connection freshness on successful reads, retry transient live-read failures and wait for an active background read before handling foreground clicks.
- Verify both streams together on the authorized YRC1000micro using reads only: 24 pulse samples and 12 diagnostic samples without errors. Regression tests and browser checks cover the previous calibration blocker, connection flashing, stable canvas, focus and stale values.

## 0.5.0

- Bundle pinned ROS-Industrial HC20/HC20DT/HC20XP and HC20DTP models with original Xacro, DAE/STL meshes, material sources, attribution and hashes. Generate plain URDF without ROS; select presets in the 3D view and default to `tool0`.
- Add a local standard MCP stdio server with 17 project, analysis, model and HSES tools plus two resources. Generate client configuration using the bundled IDE runtime.
- Route MCP actions through the running trusted IDE, authenticated loopback IPC and existing robot sessions. Show local edits/uploads as diffs and require IDE confirmation for changes. Preserve read-only enforcement, audit/backup records, stale-hash rejection and single-attempt controls.
- Invalidate pending approvals on cancellation, stop or project changes. Verify the official MCP client over stdio, loopback controller behavior, HC20 meshes in WebGL and the native extension host.

## 0.4.0

- Add a bundled Three.js/WebGL URDF viewer with STL/DAE and texture import, validated local assets, joint limits/mimic joints, FK and a numerical offline pose IK solver.
- Persist robot models and verified pulse-to-joint coupling mappings in projects and portable archives; add read-only live pose sampling with explicit freshness and unknown states.
- Implement all 44 documented YRC1000micro robot command codes, including scalar/block variables, positions, alarms, temperatures, job/servo/hold/cycle controls and Cartesian/pulse movement requests.
- Add the HSES command center with typed forms, backend read-only enforcement, target/parameter confirmation, control audit files and no automatic write retries. Add backed-up job deletion and existing RAMDISK CMOS backup download.
- Verify new read-only queries on the authorized YRC1000micro and support its shortened six-axis position/torque responses. Control and movement writes are tested only on loopback fixtures.
- Keep actual robot calibration, collision checking and vendor-controller trajectory simulation outside the generic URDF viewer; document exact capabilities and limits.

## 0.3.0

- Implement read-only HSES status, active job, alarm, system information, scalar variable/register and I/O monitoring with freshness, names, shared session locking and bounded watch lists.
- Add timestamped signal traces, change events, gap detection, offline replay and static WAIT operand assistance.
- Add semantic comparison, position deltas, tool/frame inspection, named byte-preserving baselines and three-way conflict classification.
- Offer recursive static job dependencies during transfer preparation; retain unresolved/missing dependency evidence.
- Add checksummed project archives including baseline blobs, compatible project defaults, bounded comparison cleanup and checked local download-backup restoration.
- Add source import, previewed job/handshake templates, offline demo, loopback-only read-only simulator, local/contextual help and previewed formatting.
- Add rotatable static 3D target preview and checksummed file handoff for manual vendor-simulator setup. Native simulation, live source-line highlighting and signed updates remain outside this release.
- Verify read-only status/job/system/B/I/IN/OT sampling on the authorized YRC1000micro; support its final reply-block bit and cover it with a UDP regression test. No physical uploads or control commands.

## 0.2.2

- Rename the application, extension display name, window titles and portable launcher to pidRoboStudio.
- Retain extension identity, command/settings identifiers and project format for compatibility with existing installations.
- Document a comparison of robot engineering environments and a prioritized feature roadmap in `docs/FEATURE-RESEARCH.md`; proposed features are not yet implemented.

## 0.2.1

- Add proInform Studio with graphical project/device management, read-only profiles, connection freshness, filtered comparison, download-all, transfer preparation and backup history.
- Introduce a versioned multi-device project file; isolate completion, definitions, references, aliases and job graphs by source folder and exclude backup directories.
- Separate project, session and transfer services from VS Code; coordinate HSES operations across windows with endpoint locks.
- Preserve byte snapshots and hashes; recheck local/remote changes before upload, stop on uncertain outcomes, verify readback and prepare restores as new transfers.
- Add a pinned, checksum-verified Code-OSS/VSCodium portable Windows build with integrated extension and isolated settings.
- Validate unit/simulator cases, real VS Code extension-host integration and browser UI. Read-only YRC1000micro verification at the authorized controller: 38 jobs listed, two files downloaded and confirmed identical on comparison; zero uploads. Physical upload/restore validation remains outstanding.

## 0.1.19

- Add an HSES Online/Offline comparison command with multiple file-type selection and an offline-folder picker.
- Classify byte-identical, changed, online-only, offline-only and failed files; open snapshot diffs without changing originals or controller files.
- Store comparison reports and hashes, flag unsaved edits and reject ambiguous local filenames.

## 0.1.18

- Add “Alles laden” to the HSES download picker to download all listed JBI, DAT, CND, PRM, SYS and LST files into one selected folder, retaining overwrite and unsaved-editor protection.

## 0.1.17

- Add HSES file listing, multi-file download and single-file upload commands with configurable IPv4 address, UDP port, timeouts and retries.
- Preserve raw file bytes and handle multi-block transfers, duplicates, cancellation and controller error statuses.
- Add upload backup, diff preview, JBI preflight, explicit target confirmation, remote-change checks and byte-for-byte readback verification with a persistent transfer report.
- Test the protocol against a local UDP controller simulator; physical-controller validation remains outstanding.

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
