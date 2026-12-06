# Contributing

Thanks for taking a look. This project has one hard invariant:

> **Strictly read-only.** The app must never create, modify, move, rename, delete
> or change attributes of user files.

Please keep that invariant when proposing changes.

## Development

```powershell
npm ci
npm run dev
```

Requires Node 22+ and a desktop session (the app is an Electron GUI).

## Checks before a pull request

```powershell
npm run typecheck
npm test
npm run build
```

`npm run test:e2e` additionally drives a real Electron window over CDP and needs
an interactive desktop session. It is not run in CI.

## Code guidelines

- Do not add write/rename/delete/attribute APIs, or expose Node/FS to the
  renderer.
- Do not add network calls, telemetry, auto-update, or cloud-storage integration.
- Keep `contextIsolation`, `sandbox`, CSP, and the preload whitelist intact.
- Put new colors, radii, shadows and spacing in
  `src/renderer/src/styles/tokens.css`; avoid hard-coded colors.
- Add or update unit tests for filter/sort/path/format behavior.
- Update `README.md` / `ACCEPTANCE.md` when behavior changes.

## Commit style

Short imperative subjects are fine, for example:

```text
fix: keep root expanded after navigating into a collapsed folder
feat: allow detaching the preview into its own window
```
