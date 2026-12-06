#!/usr/bin/env node
/**
 * Real-Electron end-to-end smoke test.
 *
 * Launches the built app (out/, `npm run build`) as a genuine Electron process,
 * drives it through the Chrome DevTools Protocol and asserts the main process
 * contracts plus one full UI flow. Unlike a renderer-only harness, this
 * exercises the real preload bridge, IPC handlers, the `peek-media:` protocol
 * and the packaged renderer.
 *
 * Requirements: a Windows desktop session (the app needs a window), `out/`
 * built, and Electron installed in node_modules.
 *
 * ## Windows integrity-label caveat (important)
 *
 * Windows caps a process's integrity at the integrity label of its executable.
 * If this repository lives inside a folder that an agent/sandbox tool marked
 * `Low` (check with `icacls <folder>`), then `electron.exe` inherits that label
 * and Electron starts at low integrity. Low integrity breaks Chromium's
 * sandbox initialisation (silent exit, code 0x80000003), blocks writes to
 * `%APPDATA%` (so the single-instance lock fails) and makes
 * `shell.showItemInFolder` a no-op. The harness therefore checks the label up
 * front and explains the fix instead of failing mysteriously.
 *
 * Usage:
 *   npm run test:e2e            # API + UI smoke (real sandbox)
 *   npm run test:e2e -- --keep  # keep the app running afterwards
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(here, '..', '..')
const electronExe = path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe')
const PORT = 9333
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Fails with an actionable message when the repo folder is marked Low integrity. */
function assertMediumIntegrity() {
  if (process.platform !== 'win32') return
  try {
    const output = execFileSync('icacls', [electronExe], { encoding: 'utf8', windowsHide: true })
    if (/Low Mandatory Level/i.test(output)) {
      console.error('\n[prerequisite] The Electron binary is marked Low integrity, so Electron')
      console.error('would start at low integrity: Chromium sandbox init fails, %APPDATA% writes')
      console.error('are blocked and the app exits silently.\n')
      console.error('Fix (raises the workspace and its files to Medium):')
      console.error(`  icacls "${appRoot}" /setintegritylevel "(OI)(CI)Medium" /T`)
      console.error('  icacls "' + path.join(appRoot, 'release') + '" /setintegritylevel "(OI)(CI)Medium" /T\n')
      process.exit(2)
    }
  } catch {
    // icacls missing or unreadable: continue and let the launch report the real error.
  }
}

const failures = []
let checks = 0

function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`  PASS  ${name}`)
  } else {
    failures.push(name + (detail ? ` -> ${detail}` : ''))
    console.log(`  FAIL  ${name}${detail ? ' -> ' + detail : ''}`)
  }
}

async function findPage() {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page')
      if (page) return page
    } catch {}
    await sleep(250)
  }
  throw new Error('DevTools endpoint did not become ready')
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 1
    this.pending = new Map()
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      const waiter = this.pending.get(msg.id)
      if (!waiter) return
      this.pending.delete(msg.id)
      if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)))
      else waiter.resolve(msg.result)
    })
  }

  send(method, params = {}) {
    const id = this.id++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    })
    if (result.exceptionDetails) {
      throw new Error(
        'page exception: ' + (result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
      )
    }
    return result.result?.value
  }
}

async function connect() {
  const page = await findPage()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  const cdp = new Cdp(ws)
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')
  return cdp
}

function buildFixtures() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-explorer-e2e-'))
  const write = (rel, data) => {
    const target = path.join(root, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data)
    return target
  }
  write('readme.md', '# E2E\n\n真实 Electron 检查。\n')
  write('gbk.txt', Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0x47, 0x42, 0x4b]))
  write('binary.bin', Buffer.from([0, 1, 2, 3, 0, 255]))
  write('nested/level-1/level-2/deep.txt', 'deep\n')
  write('nested/level-1/level-2/level-3/level-4/deeper.txt', 'deeper\n')
  const pixel = write(
    'pixel.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    )
  )
  write('sample.docx', fs.readFileSync(path.join(appRoot, 'test', 'fixtures', 'sample.docx')))
  return { root, pixelSize: fs.statSync(pixel).size }
}

const profileDir = path.join(appRoot, 'test', 'e2e', '.profile')
fs.rmSync(profileDir, { recursive: true, force: true })
assertMediumIntegrity()

const spawnEnv = { ...process.env }
delete spawnEnv.ELECTRON_RUN_AS_NODE
delete spawnEnv.ELECTRON_ENABLE_LOGGING

const child = spawn(
  electronExe,
  [
    appRoot,
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${PORT}`,
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows'
  ],
  { env: spawnEnv, stdio: 'ignore' }
)

function killTree() {
  try {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    child.kill()
  }
}

let exitCode = 0
let cdp
let fixtureRoot = null
try {
  console.log('Folder Explorer real-Electron smoke test\n')
  cdp = await connect()
  const fixtures = buildFixtures()
  fixtureRoot = fixtures.root
  const rootJson = JSON.stringify(fixtures.root)

  const api = await cdp.evaluate(`(async () => {
    const root = ${rootJson}
    const info = await window.desktop.getAppInfo()
    const listing = await window.desktop.listDirectory(root)
    const text = await window.desktop.openPreview({ path: root + '\\\\readme.md', maxTextBytes: 65536 })
    const gbk = await window.desktop.openPreview({ path: root + '\\\\gbk.txt', maxTextBytes: 65536 })
    const binary = await window.desktop.openPreview({ path: root + '\\\\binary.bin', maxTextBytes: 65536 })
    const png = await window.desktop.openPreview({ path: root + '\\\\pixel.png', maxTextBytes: 65536 })
    const docx = await window.desktop.openPreview({ path: root + '\\\\sample.docx', maxTextBytes: 65536 })
    const full = await fetch(png.media.url)
    const range = await fetch(png.media.url, { headers: { Range: 'bytes=0-3' } })
    const bad = await fetch(png.media.url, { headers: { Range: 'bytes=9999-' } })
    const missing = await fetch('peek-media://media/nope')
    await window.desktop.releaseMedia(png.media.token)
    const released = await fetch(png.media.url)
    return {
      info,
      count: listing.entries.length,
      names: listing.entries.map((e) => e.name),
      listingError: listing.error ?? null,
      text: { kind: text.kind, encoding: text.encoding, body: text.text },
      gbk: { kind: gbk.kind, encoding: gbk.encoding },
      binary: binary.kind,
      png: { kind: png.kind, mime: png.media?.mime },
      docx: { kind: docx.kind, sections: docx.sections?.length ?? 0 },
      statuses: { full: full.status, range: range.status, bad: bad.status, missing: missing.status, released: released.status },
      rangeHeader: range.headers.get('content-range'),
      urlLeaksPath: (png.media.url || '').includes('folder-explorer-e2e-')
    }
  })()`)

  ok(
    'app info reports win32 + Electron',
    api.info.isWindows === true && Boolean(api.info.electronVersion),
    JSON.stringify(api.info)
  )
  ok('listDirectory returns fixture entries', api.count >= 6 && api.names.includes('readme.md'), api.names.join(','))
  ok('listing has no error', api.listingError === null)
  ok('UTF-8 text preview', api.text.kind === 'text' && api.text.body.includes('真实 Electron 检查'))
  ok('GBK text preview decodes', api.gbk.kind === 'text' && /GB18030|GBK/.test(api.gbk.encoding), api.gbk.encoding)
  ok('binary file rejected as unsupported', api.binary === 'unsupported')
  ok('PNG preview returns image handle', api.png.kind === 'image' && api.png.mime === 'image/png')
  ok('docx preview extracts sections', api.docx.kind === 'office' && api.docx.sections > 0)
  ok('media protocol full GET', api.statuses.full === 200)
  ok(
    'media protocol range GET',
    api.statuses.range === 206 && api.rangeHeader === `bytes 0-3/${fixtures.pixelSize}`,
    api.rangeHeader
  )
  ok('media protocol invalid range 416', api.statuses.bad === 416)
  ok('media protocol unknown token 404', api.statuses.missing === 404)
  ok('media token release revokes access', api.statuses.released === 404)
  ok('media URL does not leak the path', api.urlLeaksPath === false)

  // ---- UI flow: navigate through the address bar, then open a preview ----
  const ui = await cdp.evaluate(`(async () => {
    const root = ${rootJson}
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const buttons = () => [...document.querySelectorAll('button')]
    const byLabel = (label) => buttons().find((b) => (b.getAttribute('aria-label') ?? '').startsWith(label))
    const setValue = (input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const edit = byLabel('编辑地址')
    if (edit) edit.click()
    await sleep(150)
    setValue(document.querySelector('.address-bar__input'), root)
    await sleep(50)
    byLabel('转到此路径').click()
    const deadline = Date.now() + 10000
    while (Date.now() < deadline && document.querySelectorAll('[role="treeitem"]').length === 0) {
      await sleep(100)
    }
    await sleep(400)
    const rows = document.querySelectorAll('[role="treeitem"]').length
    const levels = [...document.querySelectorAll('[role="treeitem"]')].map((r) => Number(r.getAttribute('aria-level')))
    const previewButton = buttons().find((b) => (b.getAttribute('aria-label') ?? '') === '预览 readme.md')
    previewButton.click()
    const pDeadline = Date.now() + 10000
    while (Date.now() < pDeadline) {
      const panel = document.querySelector('.preview-panel')
      if (panel && !panel.innerText.includes('正在')) break
      await sleep(120)
    }
    await sleep(400)
    const panel = document.querySelector('.preview-panel')
    return {
      rows,
      maxLevel: Math.max(...levels),
      panelTitle: panel?.querySelector('.preview-panel__title')?.innerText ?? null,
      panelHasText: Boolean(panel?.querySelector('.preview-text__content')),
      panelBody: panel?.querySelector('.preview-panel__body')?.innerText?.slice(0, 60) ?? null
    }
  })()`)

  ok('UI renders the real directory tree', ui.rows >= 7, String(ui.rows))
  ok('default auto-expand reaches depth 3', ui.maxLevel >= 3, String(ui.maxLevel))
  ok('preview panel opens for a text file', ui.panelTitle === 'readme.md' && ui.panelHasText, String(ui.panelTitle))
  ok('preview panel shows file content', (ui.panelBody ?? '').includes('E2E'), String(ui.panelBody))
} catch (error) {
  failures.push('harness error: ' + (error instanceof Error ? error.message : String(error)))
  console.error(error)
} finally {
  if (cdp) {
    try {
      cdp.ws.close()
    } catch {}
  }
  if (!process.argv.includes('--keep')) {
    killTree()
    await sleep(1500)
    for (const target of [profileDir, fixtureRoot]) {
      if (!target) continue
      try {
        fs.rmSync(target, { recursive: true, force: true })
      } catch {}
    }
  }
}

console.log(`\n${checks - failures.length}/${checks} checks passed`)
if (failures.length > 0) {
  exitCode = 1
  console.log('\nFailures:')
  for (const failure of failures) console.log('  - ' + failure)
} else {
  console.log('All real-Electron checks passed.')
}
process.exit(exitCode)
