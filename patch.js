const { createRequire: _createRequire } = await import('module')
const _require = _createRequire(import.meta.url)
const { HttpsProxyAgent } = _require('https-proxy-agent')
const axios = _require('axios').default
const _electron = _require('electron')
const express = _require('express')
const _fs = _require('fs')
// path, os are already available from the host module

function showPatchError(message) {
  console.error(message)
  _electron.dialog.showErrorBox('Patch Error', message + '\n\nPlease report this issue on the GitHub repository (github.com/XielQs/httptoolkit-pro-patcher)')
}

const axiosInstance = axios.create({
  baseURL: 'https://app.httptoolkit.tech',
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Referer': 'https://app.httptoolkit.tech/',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    'Accept-Encoding': 'gzip, deflate, br',
  },
  httpsAgent:
    globalProxy
      ? new HttpsProxyAgent(
          globalProxy.startsWith('http')
            ? globalProxy.replace(/^http:/, 'https:')
            : 'https://' + globalProxy
        )
      : undefined //? Use proxy if set (globalProxy is injected by the patcher)
})

const hasInternet = () => axiosInstance.head('/', { validateStatus: () => true }).then(() => true).catch(() => false)

const port = process.env.PORT || 5067
const tempPath = path.join(os.tmpdir(), 'httptoolkit-patch')

process.env.APP_URL = `http://localhost:${port}`

const _app = express()

_app.disable('x-powered-by')

_app.all('/{*path}', async (req, res) => {
  let filePath = path.join(tempPath, new URL(req.url, process.env.APP_URL).pathname === '/' ? 'index.html' : new URL(req.url, process.env.APP_URL).pathname)
  if (['/view', '/intercept', '/settings', '/mock'].includes(new URL(req.url, process.env.APP_URL).pathname)) {
    filePath += '.html'
  }

  //? Prevent loading service worker to avoid caching issues
  if (new URL(req.url, process.env.APP_URL).pathname === '/ui-update-worker.js') return res.status(404).send('Not found')

  if (!_fs.existsSync(tempPath)) _fs.mkdirSync(tempPath)

  const _inet = await hasInternet()
  if (!_inet) {
    if (_fs.existsSync(filePath)) res.sendFile(filePath)
    else res.status(404).send('No internet connection and file is not cached')
    return
  }

  try {
    if (_fs.existsSync(filePath)) { //? Check if file exists in temp path
      try {
        const remoteDate = await axiosInstance.head(req.url).then(res => new Date(res.headers['last-modified']))
        if (remoteDate < new Date(_fs.statSync(filePath).mtime)) {
          res.sendFile(filePath)
          return
        }
      } catch (e) {
        console.error(`[Patcher] [ERR] Failed to fetch remote file date`, e)
      }
    }

    const remoteFile = await axiosInstance.get(req.url, { responseType: 'arraybuffer' })

    for (const [key, value] of Object.entries(remoteFile.headers)) res.setHeader(key, value)

    const recursiveMkdir = dir => {
      if (!_fs.existsSync(dir)) {
        recursiveMkdir(path.dirname(dir))
        _fs.mkdirSync(dir)
      }
    }

    recursiveMkdir(path.dirname(filePath))
    let data = remoteFile.data
    if (new URL(req.url, process.env.APP_URL).pathname === '/main.js') { //? Patch main.js
      res.setHeader('Cache-Control', 'no-store') //? Prevent caching

      data = data.toString()

      const accStoreName = data.match(/class ([0-9A-Za-z_$]+){constructor\(e\){this\.goToSettings=e/)?.[1]
      const modName = data.match(/([0-9A-Za-z_$]+).(getLatestUserData|getLastUserData)/)?.[1]

      if (!accStoreName) showPatchError(`[Patcher] [ERR] Account store name not found in main.js`)
      else if (!modName) showPatchError(`[Patcher] [ERR] Module name not found in main.js`)
      else {
        let patched = data
          .replace(`class ${accStoreName}{`, `["getLatestUserData","getLastUserData"].forEach(p=>Object.defineProperty(${modName},p,{value:()=>user}));class ${accStoreName}{`)
        if (patched === data) showPatchError(`[Patcher] [ERR] Patch failed`)
        else {
          patched = `const user=${JSON.stringify({
            email, //? Injected by the patcher
            banned: false,
            featureFlags: ['raw-tunnels', 'arc-browser'],
            subscription: {
              status: 'active',
              quanity: 1,
              expiry: new Date('9999-12-31').toISOString(),
              sku: 'pro-annual',
              plan: 'pro-annual',
              tierCode: 'pro',
              interval: 'annual',
              canManageSubscription: true,
              updateBillingDetailsUrl: 'https://github.com/IPTVmanreal/httptoolkit-pro-patcher',
            }
          })};user.subscription.expiry=new Date(user.subscription.expiry);user.isPaidUser=()=>true;user.userHasSubscription=()=>true;` + patched
          data = patched
        }
      }
    }
    _fs.writeFileSync(filePath, data)
    res.sendFile(filePath)
  } catch (e) {
    console.error(`[Patcher] [ERR] Failed to fetch remote file: ${filePath}`, e)
    res.status(500).send('Internal server error')
  }
})

_app.listen(port)

//? Disable auto-updater — intercept electron-updater npm package before it loads
try {
  const _Module = _require('module')
  const _origLoad = _Module._load
  const _noopUpdater = {
    autoUpdater: {
      setFeedURL: () => {},
      checkForUpdates: () => Promise.resolve(null),
      checkForUpdatesAndNotify: () => Promise.resolve(null),
      downloadUpdate: () => Promise.resolve(null),
      quitAndInstall: () => {},
      on: () => _noopUpdater.autoUpdater,
      once: () => _noopUpdater.autoUpdater,
      removeListener: () => _noopUpdater.autoUpdater,
      logger: null,
    }
  }
  _Module._load = function (request, parent, isMain) {
    if (request === 'electron-updater') return _noopUpdater
    return _origLoad.call(this, request, parent, isMain)
  }
} catch (e) {}

//? Disable built-in Electron autoUpdater as fallback
try {
  _electron.autoUpdater.setFeedURL = () => {}
  _electron.autoUpdater.checkForUpdates = () => {}
  _electron.autoUpdater.quitAndInstall = () => {}
} catch (e) {}

_electron.app.on('ready', () => {
  //? Patching CORS headers to allow requests from localhost
  _electron.session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    //* Blocking unwanted requests to prevent tracking and auto-updates
    const blockedHosts = ['events.httptoolkit.tech', 'update.electronjs.org']
    if (blockedHosts.includes(new URL(details.url).hostname) || details.url.includes('sentry')) return callback({ cancel: true })
    details.requestHeaders.Origin = 'https://app.httptoolkit.tech'
    callback({ requestHeaders: details.requestHeaders })
  })
  _electron.session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    details.responseHeaders['Access-Control-Allow-Origin'] = [`http://localhost:${port}`]
    delete details.responseHeaders['access-control-allow-origin']
    callback({ responseHeaders: details.responseHeaders })
  })
})

//? Disable caching for all requests
_electron.app.commandLine.appendSwitch('disable-http-cache')
