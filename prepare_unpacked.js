import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = process.argv[2] || path.join(process.env.TEMP || '/tmp', 'htk-unpacked');

// Fetch remote main.js
console.log('Fetching remote main.js...');
const res = await fetch('https://app.httptoolkit.tech/main.js', {
  headers: { 'User-Agent': 'Mozilla/5.0' }
});
const remoteMain = await res.text();

const accStoreName = remoteMain.match(/class ([0-9A-Za-z_$]+)\{constructor\(e\)\{this\.goToSettings=e/)?.[1];
const modName = remoteMain.match(/([0-9A-Za-z_$]+)\.(getLatestUserData|getLastUserData)/)?.[1];
console.log('Pre-computed: class=' + accStoreName + ', module=' + modName);

// Patch build/index.js
const indexPath = path.join(tmp, 'build', 'index.js');
let data = fs.readFileSync(indexPath, 'utf-8');
const patch = fs.readFileSync(path.join(__dirname, 'patch.js'), 'utf-8');
const email = 'pro@patch.local';

const injection = 
  '// ------- Injected by HTTP Toolkit Patcher -------\n' +
  'const email = `' + email + '`\n' +
  'const globalProxy = ``\n' +
  'const PATCHER_ACC_STORE = ' + (accStoreName ? JSON.stringify(accStoreName) : 'null') + '\n' +
  'const PATCHER_MOD = ' + (modName ? JSON.stringify(modName) : 'null') + '\n' +
  patch + '\n' +
  '// ------- End patched content -------\n' +
  'const APP_URL =';

const patchedData = data.replace('const APP_URL =', injection);

if (data !== patchedData) {
  fs.writeFileSync(indexPath, patchedData, 'utf-8');
  console.log('Patched build/index.js');
} else {
  console.log('Patch FAILED - no change');
  process.exit(1);
}

// Install deps
console.log('Installing dependencies...');
await new Promise((resolve, reject) => {
  const proc = spawn('npm', ['install', 'express', 'axios', 'https-proxy-agent@5'], {
    cwd: tmp,
    stdio: 'inherit',
    shell: true
  });
  proc.on('close', code => code === 0 ? resolve() : reject(new Error('npm exit ' + code)));
});
console.log('DONE - ready for copy to app.asar.unpacked');
