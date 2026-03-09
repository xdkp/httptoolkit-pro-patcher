<h1 align="center">HTTP Toolkit Pro Patcher</h1>

This is a simple tool to patch HTTP Toolkit to enable the Pro features without a license or subscription. **But please consider supporting the developer by purchasing a license if you find the HTTP Toolkit useful.**

## Usage

1. Clone this repository using `git clone https://github.com/IPTVmanreal/httptoolkit-pro-patcher.git`
2. cd into the directory using `cd httptoolkit-pro-patcher`
3. Run `npm install` or whatever package manager you use
4. Run `node . patch` to patch the HTTP Toolkit

That's it! The HTTP Toolkit should now have the Pro features enabled.

***Tip**: You can also run `node . restore` to restore the original HTTP Toolkit.*

**Note**: You may need to run the patcher again after updating the HTTP Toolkit.

## CLI Usage

```sh
Usage: node . <command> [options]

Commands:
  patch    Patch HTTP Toolkit
  restore  Restore HTTP Toolkit
  start    Start HTTP Toolkit

Options:
      --version  Show version number                                   [boolean]
  -p, --proxy    Specify a global proxy (only http/https supported)     [string]
  -P, --path     Specify the path to the HTTP Toolkit folder (auto-detected by d
                 efault)                                                [string]
  -h, --help     Show this help message                                [boolean]

You need at least one command before moving on
```

## Non-Interactive Patching

You can set the `HTK_EMAIL` environment variable to skip the email prompt. This is useful for scripts and CI/CD pipelines.

```sh
# Windows (PowerShell)
$env:HTK_EMAIL="your@email.com"; node . patch

# Linux/macOS
HTK_EMAIL=your@email.com node . patch
```

## Using with Proxy

If you want to add a proxy to the patcher, you can set the use the `--proxy` option. For example, `node . patch --proxy http://x.x.x.x:8080`.

You can also set the `PROXY` environment variable to use a proxy. For example, `PROXY=http://x.x.x.x:8080 node . start`.

**Note**: The proxy must be an HTTPS/HTTP proxy. SOCKS proxies are not supported.

**Note**: `Proxy` is only used for the patcher. The HTTP Toolkit itself will not use the proxy, so you will need to configure the HTTP Toolkit to use the proxy if you want to use it.

![HTTP Toolkit Proxy Settings](https://i.imgur.com/Ti2vIgb.png)

## How it works

This tool simply creates a server *(at port 5067)* and acts as like a MITM proxy to intercept and download app files ([app.httptoolkit.tech](https://app.httptoolkit.tech)) and patches the `main.js` file to enable the Pro features. It also disables Electron's embedded ASAR integrity validation fuse to allow the modified archive to load. For more detailed information, see the [patch's source code](patch.js) or the [patcher](index.js) file.

***Tip**: You can also change the `PORT` environment variable to use a different port. For example, `PORT=8080 httptoolkit` or `PORT=8080 node . start`.*

**Note**: This tool modifies the `app.asar` file and the Electron binary fuse in your HTTP Toolkit installation. A backup (`app.asar.bak`) is created automatically and can be restored with `node . restore`.

## Requirements

- [Node.js](https://nodejs.org) (v20 or higher)

## Compatibility

- **Windows**: ✔
- **Linux**: ✔
- **macOS**: ✔

## macOS Notes

macOS has extra security layers that the patcher handles automatically:

1. **`/Applications` is not directly writable** — the patcher automatically copies `HTTP Toolkit.app` to `~/Applications/HTTP Toolkit.app` (your personal Applications folder) where you have full write access. No `sudo` needed.
2. **Electron ASAR integrity fuse** — on macOS the fuse byte lives inside the `Electron Framework` binary (not the main stub). The patcher finds and disables it automatically so Electron doesn't crash when loading the modified `app.asar`.
3. **Code signature** — after modifying the binaries the original Apple signature is broken. The patcher re-signs the entire bundle bottom-up with an ad-hoc signature so macOS accepts it.
4. **"App is damaged" warning** — this happens if Gatekeeper quarantines the app. The patcher avoids this by using `ditto --norsrc` when copying, which strips quarantine attributes. If you still see the warning, run:
   ```sh
   xattr -rd com.apple.quarantine ~/Applications/HTTP\ Toolkit.app
   ```

**After patching, launch from `~/Applications/HTTP Toolkit.app`** (not `/Applications`), or run:
```sh
node . start
```

## Known Issues

- **Linux**: Try using `sudo` if you get permission errors
- If you get an error like `No internet connection and file is not cached`, it means the patcher is unable to connect to the internet. Make sure you have an active internet connection and try again. If you are using a proxy, make sure proxy is working well.
- If HTTP Toolkit does not start after patching, try updating your Node.js version to the latest version.
- If you see `FATAL: Integrity check failed for asar archive`, the patcher should handle this automatically. If it persists, try restoring first (`node . restore`) and then patching again.

## Screenshot

![Screenshot](https://i.imgur.com/eAmDmZF.png)
<small>Background: [Doki Theme](https://github.com/doki-theme/doki-theme-vscode)</small>

## License

This project is licensed under the [MIT License](LICENSE).

## Disclaimer

This project is for educational purposes only. I do not condone piracy or any illegal activities. Use at your own risk.

## Credits

- [HTTP Toolkit](https://httptoolkit.com) for the awesome app
- [Titoot](https://github.com/Titoot) for the creating the [httptoolkit-interceptor](https://github.com/Titoot/httptoolkit-interceptor)
- [XielQ](https://github.com/XielQs) for the creator of the original patcher

## ⭐️ Show Your Support

If you found this project helpful or interesting, please give it a star! 🌟

[![Star History Chart](https://api.star-history.com/svg?repos=IPTVmanreal/httptoolkit-pro-patcher&type=Date)](https://star-history.com/#IPTVmanreal/httptoolkit-pro-patcher&Date)
