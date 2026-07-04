// @ts-check
import { spawn, execFileSync } from 'child_process'
import { extractAll, createPackage } from '@electron/asar'
import prompts from 'prompts'
import yargs from 'yargs'
import chalk from 'chalk'
import path from 'path'
import fs from 'fs'
import os from 'os'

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

const isWin = process.platform === 'win32'
const isMac = process.platform === 'darwin'

//* why is there so many different paths, god damn
const getAppPath = () => {
  if (argv.path) return argv.path.endsWith(isMac ? '/Resources' : '/resources') ? argv.path : path.join(argv.path, isMac ? '/Resources' : '/resources')
  if (isWin) return path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'httptoolkit', 'resources')
  if (isMac) {
    const userPath = path.join(os.homedir(), 'Applications', 'HTTP Toolkit.app', 'Contents', 'Resources')
    if (fs.existsSync(path.join(userPath, 'app.asar'))) return userPath
    return '/Applications/HTTP Toolkit.app/Contents/Resources'
  }
  if (fs.existsSync('/opt/HTTP Toolkit/resources')) return '/opt/HTTP Toolkit/resources'
  return '/opt/httptoolkit/resources'
}

let appPath = getAppPath()

const isSudo = !isWin && (process.getuid || (() => process.env.SUDO_UID ? 0 : null))() === 0

if (+(process.versions.node.split('.')[0]) < 20) {
  console.error(chalk.redBright(`[!] Node.js version 20 or higher is required, you are currently using version ${chalk.bold(process.versions.node)}`))
}

if (!fs.existsSync(path.join(appPath, 'app.asar'))) {
  console.error(chalk.redBright(`[-] HTTP Toolkit not found${!argv.path ? ', try specifying the path with --path' : ''}`))
  process.exit(1)
}

console.log(chalk.blueBright(`[+] HTTP Toolkit found at ${chalk.bold(path.dirname(appPath))}`))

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

const patchElectronFuse = (paths, enable) => {
  const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX')
  for (const p of paths) {
    if (!p || !fs.existsSync(p)) continue
    const buf = fs.readFileSync(p)
    const idx = buf.indexOf(sentinel)
    if (idx === -1) continue
    const fuseOffset = idx + 32 + 2 + 3
    const target = enable ? 0x31 : 0x30
    if (buf[fuseOffset] === target) {
      console.log(chalk.yellowBright(`[!] ASAR integrity check already ${enable ? 'enabled' : 'disabled'}`))
    } else {
      console.log(chalk.yellowBright(`[+] ${enable ? 'Enabling' : 'Disabling'} ASAR integrity check...`))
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
    if (!isSudo && e.errno === -13) { //? Permission denied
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
    await new Promise(resolve =>
      proc.on('close', resolve)
    )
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
  // On macOS the fuse lives in Electron Framework, not the main stub
  const exeName = isWin ? 'HTTP Toolkit.exe' : isMac ? 'HTTP Toolkit' : 'httptoolkit'
  const exePath = path.join(appPath, '..', isMac ? 'MacOS' : '', exeName)
  const electronFwPath = isMac ? path.join(appPath, '..', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework') : null
  patchElectronFuse([electronFwPath, exePath], false)

  if (isMac) macResign(path.dirname(path.dirname(appPath)))
  console.log(chalk.greenBright('[+] HTTP Toolkit patched successfully'))
}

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

        // Re-enable Electron ASAR integrity validation fuse
        const exeName = isWin ? 'HTTP Toolkit.exe' : isMac ? 'HTTP Toolkit' : 'httptoolkit'
        const exePath = path.join(appPath, '..', isMac ? 'MacOS' : '', exeName)
        const electronFwPath = isMac ? path.join(appPath, '..', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Electron Framework') : null
        patchElectronFuse([electronFwPath, exePath], true)
        if (isMac) macResign(path.dirname(path.dirname(appPath)))
      }
      rm(path.join(os.tmpdir(), 'httptoolkit-patch'))
    } catch (e) {
      if (!isSudo && e.errno === -13) { //? Permission denied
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
      const command =
        isWin ? `"${path.resolve(appPath, '..', 'HTTP Toolkit.exe')}"`
        : isMac ? `open "${path.dirname(path.dirname(appPath))}"`
        : 'httptoolkit'
      const proc = spawn(command, { stdio: 'inherit', shell: true })
      proc.on('close', code => process.exit(code))
    } catch (e) {
      console.error(chalk.redBright('[-] An error occurred'), e)
      if (isSudo) console.error(chalk.redBright('[-] Try running without sudo'))
      process.exit(1)
    }
    break
  default:
    console.error(chalk.redBright('[-] Unknown command'))
    process.exit(1)
}

if (!isCancelled) console.log(chalk.greenBright('[+] Done'))
