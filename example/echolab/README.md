# Echo Lab 07

The browser and Windows editions share the game in [template/src](template/src).
The template pins its extended engine under [template/vendor/web-fps-engine](template/vendor/web-fps-engine)
so its camera, hand interactions, UI and lighting build together.

Run these commands from this directory with Node.js 26 and npm.

## Browser

```sh
npm ci --prefix template
npm test --prefix template
npm run build --prefix template
```

Open `template/build/EchoLab.html` locally. See the [game guide](template/README.md)
for controls and the [Android exporter](../../README.md#android-apk-export)
for APK packaging. Use `icon.xml` for the launcher icon.

## Windows x64

Install the template dependencies first, then run the following from this directory.

```powershell
npm.cmd ci --prefix native
npm.cmd run build --prefix native
npm.cmd test --prefix native
Set-Location native
node run.mjs --window
```

See [Windows build and validation](native/BUILD.md) for portable packaging,
rendering checks and benchmark procedures.
