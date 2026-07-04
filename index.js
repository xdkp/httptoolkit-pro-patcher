// @ts-check
import { spawn, execFileSync } from 'child_process'
import { extractAll, createPackage } from '@electron/asar'
import prompts from 'prompts'
import yargs from 'yargs'
import chalk from 'chalk'
import path from 'path'
import fs from 'fs'
import os from 'os'

// ── Platform detection & elevation ───────────────────────────────────────────
const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'
const isLinux = !isWin && !isMac
const isElevated = isWin
  ? (() => { try { execFileSync('net', ['session'], { stdio: 'ignore' }); return true } catch { return false } })()
  : (process.getuid || (() => process.env.SUDO_UID ? 0 : null))() === 0

// On Windows, auto-elevate if we don't have admin (needed for C:\Program Files\)
if (isWin && !isElevated && !process.env.HTK_NO_ELEVATE) {
  console.log(chalk.yellowBright('[+] Requesting admin privileges (needed for Program Files access)...'))
  const escapePs = (s) => s.replace(/'/g, "''")
  const args = process.argv.slice(1).map(a => `'${escapePs(a)}'`).join(', ')
  const cwd = escapePs(process.cwd())
  try {
    execFileSync('powershell', [
      '-NoProfile', '-Command',
      `Set-Location '${cwd}'; $env:HTK_NO_ELEVATE='1'; Start-Process -Verb RunAs -Wait -FilePath 'node' -ArgumentList @(${args})`,
    ], { stdio: 'inherit' })
    process.exit(0)
  } catch {
    console.error(chalk.redBright('[-] Failed to elevate. Re-run from an admin terminal or set HTK_NO_ELEVATE=1'))
    process.exit(1)
  }
}

// ── CLI args ──────────────────────────────────────────────────────────────────
const argv = await yargs(process.argv.slice(2))
  .usage(`Usage: ${path.basename(process.argv0, '.exe')} . <command> [options]`)
  .command('patch', 'Patch HTTP Toolkit')
  .option('proxy', {
    alias: 'p',
    describe: 'Specify a global proxy (only http/https supported)',
    type: 'string'
  })
  .option('path', {
    alias: 'P',
    describe: 'Specify the path to the HTTP Toolkit folder (auto-detected by default)',
    type: 'string'
  })
  .command('restore', 'Restore HTTP Toolkit')
  .command('start', 'Start HTTP Toolkit')
  .demandCommand(1, 'You need at least one command before moving on')
  .alias('h', 'help')
  .describe('help', 'Show this help message')
  .parse()

const globalProxy = argv.proxy

// ── Auto-detect HTTP Toolkit install path ─────────────────────────────────────
// No hardcoded single path — try all common install locations per platform.
const getAppPath = () => {
  const suffix = isMac ? '/Contents/Resources' : '/resources'
  if (argv.path) {
    return argv.path.endsWith(isMac ? '/Resources' : '/resources') ? argv.path : path.join(argv.path, suffix)
  }

  const candidates = []

  if (isWin) {
    candidates.push(
      path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'httptoolkit', 'resources'),
      path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'HTTP Toolkit', 'resources'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'HTTP Toolkit', 'resources'),
    )
  } else if (isMac) {
    candidates.push(
      path.join(os.homedir(), 'Applications', 'HTTP Toolkit.app', 'Contents', 'Resources'),
      '/Applications/HTTP Toolkit.app/Contents/Resources',
    )
  } else if (isLinux) {
    // Linux — deb, rpm, Arch (AUR), Snap, Flatpak, manual extract
    candidates.push(
      '/opt/HTTP Toolkit/resources',
      '/opt/httptoolkit/resources',
      path.join('/usr', 'lib', 'httptoolkit', 'resources'),
      path.join(os.homedir(), '.local', 'share', 'httptoolkit', 'resources'),
      path.join(os.homedir(), '.local', 'share', 'HTTP Toolkit', 'resources'),
      // Snap
      '/snap/httptoolkit/current/resources',
      path.join(os.homedir(), 'snap', 'httptoolkit', 'current', 'resources'),
      // Flatpak
      path.join(os.homedir(), '.local', 'share', 'flatpak', 'exports', 'share', 'HTTP Toolkit', 'resources'),
      '/var/lib/flatpak/exports/share/HTTP Toolkit/resources',
    )
    // AppImage mount points: /tmp/.mount_HTTPT_* (runtime, read-only)
    // These can't be patched in-place — user must extract or use --path
    try {
      const tmpMounts = fs.readdirSync('/tmp')
        .filter(d => d.startsWith('.mount_'))
        .map(d => path.join('/tmp', d, 'resources'))
      candidates.push(...tmpMounts)
    } catch { /* /tmp not readable or doesn't exist */ }
  }

  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'app.asar'))) return c
  }

  return candidates[0]
}

let appPath = getAppPath()

if (+(process.versions.node.split('.')[0]) < 20) {
  console.error(chalk.redBright(`[!] Node.js version 20 or higher is required, you are currently using version ${chalk.bold(process.versions.node)}`))
}

if (!fs.existsSync(path.join(appPath, 'app.asar'))) {
  console.error(chalk.redBright(`[-] HTTP Toolkit not found${!argv.path ? ', try specifying the path with --path' : ''}`))
  process.exit(1)
}

console.log(chalk.blueBright(`[+] HTTP Toolkit found at ${chalk.bold(path.dirname(appPath))}`))

// ── Helpers ──────────────────────────────────────────────────────────────────
const rm = (/** @type {string} */ dirPath) => {
  if (!fs.existsSync(dirPath)) return
  if (!fs.lstatSync(dirPath).isDirectory()) return fs.rmSync(dirPath, { force: true })
  for (const entry of fs.readdirSync(dirPath)) {
    const entryPath = path.join(dirPath, entry)
    if (fs.lstatSync(entryPath).isDirectory()) rm(entryPath)
    else fs.rmSync(entryPath, { force: true })
  }
}

const canWrite = (/** @type {string} */ dirPath) => {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

const macCopyToUserApps = () => {
  const srcBundle = path.dirname(path.dirname(appPath))
  const destDir = path.join(os.homedir(), 'Applications')
  const destBundle = path.join(destDir, path.basename(srcBundle))
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true })
  if (fs.existsSync(destBundle)) fs.rmSync(destBundle, { recursive: true, force: true })
  console.log(chalk.yellowBright(`[+] Copying app to ${chalk.bold(destBundle)} (user writable location)...`))
  execFileSync('ditto', ['--norsrc', srcBundle, destBundle])
  return path.join(destBundle, 'Contents', 'Resources')
}

// ── Electron fuse patching ───────────────────────────────────────────────────
// Fuse wire format (after 32-byte sentinel):
//   [0] version (1 byte)
//   [1] count   (1 byte — how many fuses follow)
//   [2..2+count] fuse values (0x30='0'=off, 0x31='1'=on)
// Fuse index 4 = EmbeddedAsarIntegrityValidation
const FUSE_SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX')
const ASAR_INTEGRITY_FUSE_INDEX = 4

const patchElectronFuse = (paths, enable) => {
  for (const p of paths) {
    if (!p || !fs.existsSync(p)) continue
    const buf = fs.readFileSync(p)
    const idx = buf.indexOf(FUSE_SENTINEL)
    if (idx === -1) continue

    const fuseCount = buf[idx + 33]
    const fuseValuesStart = idx + 34

    if (fuseCount < ASAR_INTEGRITY_FUSE_INDEX + 1) {
      console.log(chalk.yellowBright(`[!] Fuse array too small (${fuseCount} fuses), skipping`))
      return
    }

    const fuseOffset = fuseValuesStart + ASAR_INTEGRITY_FUSE_INDEX
    const target = enable ? 0x31 : 0x30
    if (buf[fuseOffset] === target) {
      console.log(chalk.yellowBright(`[!] ASAR integrity check already ${enable ? 'enabled' : 'disabled'}`))
    } else {
      console.log(chalk.yellowBright(`[+] ${enable ? 'Enabling' : 'Disabling'} ASAR integrity check (fuse[${ASAR_INTEGRITY_FUSE_INDEX}] @ 0x${fuseOffset.toString(16)})...`))
      buf[fuseOffset] = target
      fs.writeFileSync(p, buf)
      console.log(chalk.greenBright(`[+] ASAR integrity check ${enable ? 'enabled' : 'disabled'}`))
    }
    return
  }
  console.log(chalk.yellowBright('[!] Electron fuse sentinel not found, skipping'))
}

const macResign = (appBundle) => {
  if (!isMac) return
  console.log(chalk.yellowBright('[+] Re-signing app for macOS...'))
  const sign = (target) => {
    try { execFileSync('codesign', ['--force', '--sign', '-', target]) } catch { /* skip */ }
  }
  const signDylibs = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry)
      if (fs.lstatSync(full).isDirectory()) signDylibs(full)
      else if (entry.endsWith('.dylib') || entry.endsWith('.so')) sign(full)
    }
  }
  signDylibs(appBundle)
  const fw = path.join(appBundle, 'Contents', 'Frameworks', 'Electron Framework.framework')
  sign(path.join(fw, 'Versions', 'A', 'Electron Framework'))
  sign(fw)
  const fwDir = path.join(appBundle, 'Contents', 'Frameworks')
  if (fs.existsSync(fwDir)) {
    for (const entry of fs.readdirSync(fwDir)) {
      if (entry.endsWith('.app')) sign(path.join(fwDir, entry))
    }
  }
  const macosDir = path.join(appBundle, 'Contents', 'MacOS')
  if (fs.existsSync(macosDir)) {
    for (const entry of fs.readdirSync(macosDir)) sign(path.join(macosDir, entry))
  }
  sign(appBundle)
  console.log(chalk.greenBright('[+] App re-signed'))
}

// ── Patch process ────────────────────────────────────────────────────────────
/** @type {Array<import('child_process').ChildProcess>} */
const activeProcesses = []
let isCancelled = false

const cleanUp = async () => {
  isCancelled = true
  console.log(chalk.redBright('[-] Operation cancelled, cleaning up...'))
  if (activeProcesses.length) {
    console.log(chalk.yellowBright('[+] Killing active processes...'))
    for (const proc of activeProcesses) {
      proc.kill('SIGINT')
      console.log(chalk.yellowBright(`[+] Process ${chalk.bold(proc.pid ? process.pid + ' ' : '')}killed`))
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  const paths = [
    path.join(os.tmpdir(), 'httptoolkit-patch'),
    path.join(os.tmpdir(), 'httptoolkit-patcher-temp')
  ]
  try {
    for (const p of paths) {
      if (fs.existsSync(p)) {
        console.log(chalk.yellowBright(`[+] Removing ${chalk.bold(p)}`))
        rm(p)
      }
    }
  } catch (e) {
    console.error(chalk.redBright('[-] An error occurred while cleaning up'), e)
  }
  process.exit(1)
}

const patchApp = async () => {
  let filePath = path.join(appPath, 'app.asar')
  const tempPath = path.join(os.tmpdir(), 'httptoolkit-patcher-temp')

  if (fs.readFileSync(filePath).includes('Injected by HTTP Toolkit Patcher')) {
    console.log(chalk.yellowBright('[!] HTTP Toolkit already patched'))
    return
  }

  console.log(chalk.blueBright('[+] Started patching app...'))

  if (!canWrite(filePath)) {
    if (isMac) {
      appPath = macCopyToUserApps()
      filePath = path.join(appPath, 'app.asar')
    } else {
      console.error(chalk.redBright(`[-] Insufficient permissions to write to ${chalk.bold(filePath)}, try running ${!isWin ? 'with sudo' : 'node as administrator'}`))
      process.exit(1)
    }
  }

  if (globalProxy) {
    if (!globalProxy.match(/^https?:/)) {
      console.error(chalk.redBright('[-] Global proxy must start with http:// or https://'))
      process.exit(1)
    }
    console.log(chalk.yellowBright(`[+] Adding a custom global proxy: ${chalk.bold(globalProxy)}`))
  }

  console.log(chalk.yellowBright('[+] Extracting app...'))

  ;['SIGINT', 'SIGTERM'].forEach(signal => process.on(signal, cleanUp))

  try {
    rm(tempPath)
    extractAll(filePath, tempPath)
  } catch (e) {
    if (e.errno === -13) {
      console.error(chalk.redBright(`[-] Permission denied, try running ${!isWin ? 'with sudo' : 'node as administrator'}`))
      process.exit(1)
    }
    console.error(chalk.redBright('[-] An error occurred while extracting app'), e)
    process.exit(1)
  }

  const indexPath = path.join(tempPath, 'build', 'index.js')
  if (!fs.existsSync(indexPath)) {
    console.error(chalk.redBright('[-] Index file not found'))
    await cleanUp()
  }
  const data = fs.readFileSync(indexPath, 'utf-8')
  ;['SIGINT', 'SIGTERM'].forEach(signal => process.off(signal, cleanUp))
  let email = process.env.HTK_EMAIL
  if (!email) {
    const result = await prompts({
      type: 'text',
      name: 'email',
      message: 'Enter a email for the pro plan',
      validate: value => value.includes('@') || 'Invalid email'
    })
    email = result.email
  }
  if (!email || typeof email !== 'string') {
    console.error(chalk.redBright('[-] Email not provided'))
    await cleanUp()
  }
  ;['SIGINT', 'SIGTERM'].forEach(signal => process.on(signal, cleanUp))
  const patch = fs.readFileSync('patch.js', 'utf-8')
  const patchedData = data
    .replace('const APP_URL =', `// ------- Injected by HTTP Toolkit Patcher -------\nconst email = \`${email.replace(/`/g, '\\`')}\`\nconst globalProxy = process.env.PROXY ?? \`${globalProxy ? globalProxy.replace(/`/g, '\\`') : ''}\`\n${patch}\n// ------- End patched content -------\nconst APP_URL =`)

  if (data === patchedData || !patchedData) {
    console.error(chalk.redBright('[-] Patch failed'))
    await cleanUp()
  }

  fs.writeFileSync(indexPath, patchedData, 'utf-8')
  console.log(chalk.greenBright('[+] Patched index.js'))
  console.log(chalk.yellowBright('[+] Installing dependencies...'))
  try {
    const proc = spawn('npm install express axios https-proxy-agent@5', { cwd: tempPath, stdio: 'inherit', shell: true })
    activeProcesses.push(proc)
    await new Promise(resolve => proc.on('close', resolve))
    activeProcesses.splice(activeProcesses.indexOf(proc), 1)
    if (isCancelled) return
  } catch (e) {
    console.error(chalk.redBright('[-] An error occurred while installing dependencies'), e)
    await cleanUp()
  }
  rm(path.join(tempPath, 'package-lock.json'))
  fs.copyFileSync(filePath, `${filePath}.bak`)
  console.log(chalk.greenBright(`[+] Backup created at ${chalk.bold(filePath + '.bak')}`))
  console.log(chalk.yellowBright('[+] Building app...'))
  await createPackage(tempPath, filePath)
  rm(tempPath)

  // Disable Electron ASAR integrity validation fuse
  const exeName = isWin ? 'HTTP Toolkit.exe' : isMac ? 'HTTP Toolkit' : 'httptoolkit'
  const exePath = path.join(appPath, '..', isMac ? 'MacOS' : '', exeName)
  const electronFwPath = isMac ? path.join(appPath, '..', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework') : null
  patchElectronFuse([electronFwPath, exePath], false)

  if (isMac) macResign(path.dirname(path.dirname(appPath)))
  console.log(chalk.greenBright('[+] HTTP Toolkit patched successfully'))
}

// ── Build the start command per platform ──────────────────────────────────────
const getStartCommand = () => {
  if (isWin) {
    return `"${path.resolve(appPath, '..', 'HTTP Toolkit.exe')}"`
  } else if (isMac) {
    return `open "${path.dirname(path.dirname(appPath))}"`
  } else {
    // Linux: resolve the binary from the detected install path
    let exePath = path.join(appPath, '..', 'httptoolkit')
    if (!fs.existsSync(exePath)) exePath = path.join(appPath, '..', 'HTTP Toolkit')
    let cmd = fs.existsSync(exePath) ? `"${exePath}"` : 'httptoolkit'
    // Wayland: pass ozone platform flag automatically when running under Wayland
    if (process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland') {
      cmd += ' --ozone-platform=wayland'
    }
    return cmd
  }
}

// ── Main switch ───────────────────────────────────────────────────────────────
switch (argv._[0]) {
  case 'patch':
    await patchApp()
    break
  case 'restore':
    try {
      console.log(chalk.blueBright('[+] Restoring HTTP Toolkit...'))
      if (!fs.existsSync(path.join(appPath, 'app.asar.bak')))
        console.error(chalk.redBright('[-] HTTP Toolkit not patched or backup file not found'))
      else {
        fs.copyFileSync(path.join(appPath, 'app.asar.bak'), path.join(appPath, 'app.asar'))
        console.log(chalk.greenBright('[+] HTTP Toolkit restored'))

        const exeName = isWin ? 'HTTP Toolkit.exe' : isMac ? 'HTTP Toolkit' : 'httptoolkit'
        const exePath = path.join(appPath, '..', isMac ? 'MacOS' : '', exeName)
        const electronFwPath = isMac ? path.join(appPath, '..', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework') : null
        patchElectronFuse([electronFwPath, exePath], true)
        if (isMac) macResign(path.dirname(path.dirname(appPath)))
      }
      rm(path.join(os.tmpdir(), 'httptoolkit-patch'))
    } catch (e) {
      if (e.errno === -13) {
        console.error(chalk.redBright(`[-] Permission denied, try running ${!isWin ? 'with sudo' : 'node as administrator'}`))
        process.exit(1)
      }
      console.error(chalk.redBright('[-] An error occurred'), e)
      process.exit(1)
    }
    break
  case 'start':
    console.log(chalk.blueBright('[+] Starting HTTP Toolkit...'))
    try {
      const command = getStartCommand()
      const proc = spawn(command, { stdio: 'inherit', shell: true })
      proc.on('close', code => process.exit(code))
    } catch (e) {
      console.error(chalk.redBright('[-] An error occurred'), e)
      if (!isWin && isElevated) console.error(chalk.redBright('[-] Try running without sudo'))
      process.exit(1)
    }
    break
  default:
    console.error(chalk.redBright('[-] Unknown command'))
    process.exit(1)
}

if (!isCancelled) console.log(chalk.greenBright('[+] Done'))
