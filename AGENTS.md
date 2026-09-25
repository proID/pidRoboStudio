# pidRoboStudio

Robot engineering desktop application and VS Code extension for Yaskawa/Motoman INFORM.

## Worktree workflow

- Repository: https://github.com/proID/pidRoboStudio; integration branch: `devel`.
- Start independent tasks in a Codex worktree from the current committed `devel`.
- Use separate `codex/<topic>` branches when a named branch is needed. Do not check out `devel` simultaneously in another worktree.
- Run `npm run setup:worktree` in a fresh checkout. It installs the lockfile dependencies, builds web assets, and builds the Windows native helper if no copied runtime exists.
- Each worktree owns its `node_modules`, `tmp`, `dist` and generated build outputs. Do not share them using junctions or symlinks.
- Run `npm test` for changes to application behavior. `npm run build:assets` rebuilds bundled frontend code. Windows native changes also require `npm run build:native`.
- Keep release archives, caches, logs, credentials and robot backups out of Git. Preserve upstream model bytes and license notices.

## Application boundaries

- Keep the extension identifier `local.yaskawa-inform`, command IDs and `proinform.project.json` compatible with existing installations; repository branding does not require changing these IDs.
- Use mocks, the loopback simulator and the synthetic UI preview for routine checks. Real robot access requires task-specific authorization.
- Preserve read-only profiles, transfer preflight, local backups, unsaved-edit protection and verification.
- After editing `frontend/`, rebuild bundled assets before packaging. Keep project schema and persistence validation aligned.
