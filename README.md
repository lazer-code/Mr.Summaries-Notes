# Mr.Summaries Notes

Mr.Summaries Notes is an offline-first React/Vite notes editor. The browser build remains available as a PWA, and the same frontend can run in a Tauri v2 desktop window with native folder dialogs and filesystem access.

To display images or videos side by side, place them next to each other in the note, align them left, and resize them to fit (for example, choose **Width 50%** from each media item's right-click menu).
Right-click an image or video to copy or cut it, and right-click in the editor to paste. Clipboard access may require permission; keyboard clipboard shortcuts remain available.
Use **Line spacing** in the editor toolbar to adjust the current paragraph or selected paragraphs.

## Web development

```powershell
npm install
npm run dev
```

Create the web deployment bundle with `npm run build`, then serve `dist\` with the hosting provider of your choice. `npm run preview` serves the production bundle locally.

## Windows desktop development

Install these prerequisites once:

1. [Node.js LTS](https://nodejs.org/)
2. [Rust](https://www.rust-lang.org/tools/install) with the `stable-x86_64-pc-windows-msvc` toolchain
3. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++**
4. [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (normally already present on supported Windows versions)

Open a new PowerShell window after installing Rust and verify the toolchain:

```powershell
rustc --version
cargo --version
node --version
npm --version
```

Run the desktop app in development mode:

```powershell
cd C:\path\to\Mr.Summaries Notes
npm install
npm run tauri:dev
```

`npm run tauri:dev` starts Vite and opens the native Mr.Summaries Notes window. In the desktop app, **Open vault** and **Create vault** use a native Windows folder dialog; the browser build keeps its File System Access API fallback.

## Build and publish desktop installers

Build signed/unsigned release artifacts locally:

```powershell
cd C:\path\to\Mr.Summaries Notes
npm run tauri:build
```

Installers and portable bundles are written below `src-tauri\target\release\bundle\`, including Windows MSI and NSIS artifacts when the required WiX/NSIS tooling is available. To publish a GitHub release, create a tag and upload the generated files:

```powershell
git tag v0.1.0
git push origin v0.1.0
gh release create v0.1.0 src-tauri\target\release\bundle\msi\*.msi src-tauri\target\release\bundle\nsis\*.exe --title "Mr.Summaries Notes v0.1.0" --generate-notes
```

For CI publishing, store the signing and GitHub credentials as repository secrets and run `npm run tauri:build` on a Windows runner before uploading `src-tauri\target\release\bundle\`.

Useful diagnostics:

```powershell
npm run tauri:info
```

