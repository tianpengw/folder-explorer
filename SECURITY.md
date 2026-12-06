# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | ✅ |

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private reporting flow: **Security → Advisories → Report a vulnerability**.
Include the affected version, reproduction steps, and the impact you observed.

## Design guarantees

Folder Explorer is a strictly read-only local file browser. Security-relevant
properties of the design:

- No write APIs: the renderer never receives Node/FS access; the main process
  only uses read-only filesystem calls (see `READONLY.md`).
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, a
  whitelisted preload bridge, and a restrictive CSP.
- No runtime network access: the application code makes no HTTP requests, and
  Electron's spell-checker dictionary download is disabled and redirected to a
  local dead endpoint.
- No telemetry, analytics, auto-update, or cloud-storage integration.
- No registry writes at runtime; the NSIS installer only writes standard
  per-user uninstall keys and shortcuts.
- Local previews are served through a tokenized custom protocol; tokens are
  released when the preview closes.

## Scope

Reports about the following are especially useful:

- renderer→main IPC escapes, path traversal in the media/preview protocol;
- parsing bugs in the text/image/PDF/Office preview pipeline;
- CSP or sandbox bypasses;
- any operation that modifies user files, even indirectly.

Build tooling and the unsigned status of the binaries are documented in
`README.md`; a SmartScreen "unknown publisher" prompt is expected and is not a
vulnerability.
