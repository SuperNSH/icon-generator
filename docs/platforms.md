# Platforms

What the tool writes for each `icon` key NSH 0.8 reads, what NSH does with the file, and what NSH 0.8 cannot take. Evidence tags: **binary** means read from `strings` of the nsh 0.8.0 binary or its `--help`; **package** means seen in a package NSH 0.8.0 (or earlier) already built, inspected without rebuilding; **dex** means read from NSH's Android runtime `classes.dex` with `dexdump`; **vendor** means the platform owner's documentation; **community** means consistent third-party reports. Nothing here comes from running `nsh package` locally: CI does that, and `scripts/inspect-package.sh` checks each package it makes.

## nsh.json `icon`

- A PNG path, or an object keyed by `android`, `ios`, `macos`, `windows`, `linux`, `web` (binary: untagged enum `AppIcon`, struct `AdaptiveIcon` with `foreground`, `background`, `monochrome`).
- Other keys warn `unknown key \`icon.…\`` and are ignored (binary). `check` makes them errors, since they do nothing.
- Only `android` takes an object: `an adaptive icon is Android's only; give the path of a PNG` (binary).
- Paths are relative to the directory holding `nsh.json` (package: EasyQuran's `assets/android/foreground.png` reached its APK).
- NSH takes PNG only, square, "ideally 1024×1024" (`nsh package --help`). It resizes what it is given and adds no padding or mask, so every file the tool writes already has its platform's shape and padding.

## Android

| File | Size | nsh.json |
|---|---|---|
| `android/foreground.png` | 1024, RGBA | `icon.android.foreground` |
| `android/monochrome.png` | 1024, RGBA, white | `icon.android.monochrome` |
| `android/background.png` (gradients only) | 1024, RGB | `icon.android.background`; a solid colour is written as `"#rrggbb"` |

What NSH does:
- With the layers object: `res/mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml` (`<adaptive-icon>` with background, foreground, monochrome), and `ic_launcher_foreground.png` / `ic_launcher_monochrome.png` in `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}-v4` at 108/162/216/324/432 px. A colour background becomes `@color/ic_launcher_background`, a PNG `@mipmap/ic_launcher_background`. No legacy `ic_launcher.png` (package: EasyQuran's 0.8.0 APK, plain resource names; binary for the background forms).
- With a PNG path: only `res/mipmap-xxxhdpi-v4/ic_launcher.png` at 192 px (package: nsh-starter's APK). Android 8+ launchers draw it shrunk on a white circle. The tool never writes this form, and `check` fails it (`nsh-icon-android-png`).
- minSdk is 26 (package: `aapt2 dump xmltree` of EasyQuran's manifest), so every device NSH supports uses the adaptive icon.

Geometry (vendor: developer.android.com, adaptive icons): layers are 108 dp; launchers show the inner 72 dp through their mask; "the inner 66 dp is never clipped". A 66 dp square is not safe under a circular mask (its corners are 46.7 dp from the centre), so the rule `check` applies is the 66 dp circle: no pixel with alpha 8 or more further than 33 dp (312.9 px of 1024) from the centre. The monochrome layer is the mark's silhouette; Android 13+ uses only its alpha for themed icons.

Q3 (entry names in an NSH 0.8.1 APK): settled for 0.8.0 by EasyQuran's APK, listed above. `inspect-package.sh android` asserts the same names on every master run; the first master run confirms 0.8.1.

## iOS and iPadOS

| File | Size | nsh.json |
|---|---|---|
| `ios.png` | 1024, RGB (no alpha channel) | `icon.ios` |

What NSH does: writes `AppIcon.appiconset/Contents.json` with one `universal` 1024x1024 entry and runs `xcrun actool --app-icon AppIcon` (binary). The app gets `Assets.car`, `AppIcon60x60@2x.png`, `AppIcon76x76@2x~ipad.png` and `CFBundleIconName = AppIcon` (package: EasyQuran's simulator app).

Rules:
- Full-bleed and square; iOS applies its own rounded mask (vendor: HIG, App icons). Pre-rounded corners show through as a ring, so `check` warns on a hand-made file whose corners differ from its edges (`ios-prerounded`).
- The App Store rejects a 1024 icon with an alpha channel, even a fully opaque one: ITMS-90717 (community, widely reported). The tool writes colour type 2; `check` fails colour types 4 and 6 and any `tRNS` chunk (`ios-alpha-channel`).

Gap (`gap-ios-appearances`): iOS 18 and 26 make the dark, tinted and clear icons themselves from the one image, because the appiconset has no `appearances` entries (binary: the `Contents.json` literal is fixed). The demo shows approximations of those looks.

## macOS

| File | Size | nsh.json |
|---|---|---|
| `macos.png` | 1024, RGBA: an 824 px squircle centred on transparency | `icon.macos` |

What NSH does: `AppIcon.icns` from the PNG with `sips -z` and `iconutil`, 16 to 1024 px, and `CFBundleIconFile = AppIcon` (binary; package: nsh-starter's `.app`, whose `.icns` keeps alpha). The PNG is used as drawn.

Rules:
- Big Sur to Sequoia draw a bitmap icon as given; the convention is an 824 px continuous-corner rectangle centred on a 1024 canvas (community, Apple's macOS icon template). A full-bleed square shows as a square.
- macOS 26 draws an icon that is not already that shape shrunk inside a grey squircle plate (community: lapcatsoftware.com 2025-06, daringfireball.net 2025-08, 9to5mac.com 2025-08). `check` fails a macOS icon with opaque corners (`macos-full-bleed`) and warns when its shape is not close to the squircle (`macos-not-squircle`).
- The squircle uses the widely used reconstruction of UIKit's continuous corners. Apple does not publish the curve; whether it is close enough for macOS 26's shape detection is open (Q5).

Gap (`gap-macos-liquid-glass`): the full macOS 26 icon is an Icon Composer `.icon` compiled into `Assets.car`. NSH runs `actool` for iOS only and ships a flat `.icns` for macOS (binary), so the icon gets no Liquid Glass layers.

ios.png and macos.png are always separate files (`nsh-icon-shared-apple`): one must be an opaque full-bleed square, the other a squircle on transparency.

## Windows

| File | Size | nsh.json |
|---|---|---|
| `windows.png` | 1024, RGBA, a rounded square inset 64 px by default | `icon.windows` |

What NSH does (binary):
- `.exe`: the icon is converted to `.ico` and embedded, but only when packaging on Windows; elsewhere NSH warns that the exe keeps the default icon. Which sizes go into the `.ico` is not visible in the binary (Q6, open).
- MSIX: `Assets\Square150x150Logo.png`, `Assets\Square44x44Logo.png`, `Assets\StoreLogo.png` and `BackgroundColor="transparent"`. No `targetsize-*`, `altform-unplated`, wide or large tile assets.
- The Inno Setup installer uses it for `SetupIconFile` and `UninstallDisplayIcon`.

Rules (vendor: learn.microsoft.com, app icon construction): Windows shows the icon at 16 to 256 px and scales down only; icons look best on a transparent background. Microsoft publishes no padding figure for app icons, so the 0.0625 inset and 0.08 radius are a starting point the demo lets you tune. `check` fails a file under 256 px and warns under 600 px (the 400% Square150x150 logo).

Gap (`gap-windows-plate`): without `targetsize-*_altform-unplated` assets, Windows draws the icon smaller on an accent-coloured plate in the taskbar and Start (vendor: same page). NSH 0.8 writes none, so every NSH app gets the plate.

## Linux

| File | Size | nsh.json |
|---|---|---|
| `linux.png` | 512, RGBA, squircle inset 50 px by default | `icon.linux` |

What NSH does (binary): installs the icon as `share/icons/hicolor/<N>x<N>/apps/<app id>.png`, writes a `.desktop` with `Icon=<app id>` (a name, not a path) and uses it as the AppImage `.DirIcon`. One size only. A smaller source is "scaled up"; a non-square one fails `nsh publish doctor linux` ("it must be square"). The AppStream metainfo has no `<icon>`.

Rules: Flatpak refuses hicolor icons larger than 512x512 (vendor: docs.flatpak.org, conventions), so the file is 512 and `check` fails anything larger (`linux-too-large`). Flathub asks for at least 256 (vendor: docs.flathub.org, requirements); `check` warns below that. Linux desktops apply no mask, so the shape is baked in, like macOS.

Gap (`gap-linux-sizes`): desktops scale the one 512 icon down for 16 to 48 px; NSH 0.8 installs no other size and no scalable SVG.

Q7 (which `<N>x<N>` directory NSH 0.8.1 uses for a 512 PNG): open. `inspect-package.sh linux` prints it; record it here from the first master run.

## Web

| File | Size | nsh.json |
|---|---|---|
| `web.png` | 1024, RGB, full bleed | `icon.web` |

What NSH does (package: nsh-starter's web build; binary for 0.8.0): writes `icons/32.<hash>.png`, `180`, `192` and `512`; `index.html` gets `<link rel="icon" type="image/png" sizes="32x32">`, `<link rel="apple-touch-icon">` (180) and `<link rel="manifest">`; `manifest.webmanifest` lists the 192 and 512 icons with `type` and `sizes` and no `purpose`. No `favicon.ico`, no SVG favicon.

Rules:
- A manifest icon with no `purpose` is `any`. Chrome on Android draws a non-maskable icon on a white circle when it installs the app (vendor: web.dev, maskable icons). Keeping the mark inside the maskable safe zone, a centred circle of 40% radius (vendor: W3C manifest spec, icon masks), means it survives that crop and iOS's rounding. `check` warns when the mark reaches past it (`web-safe-zone`).
- iOS fills transparent parts of an apple-touch-icon with black, and an Android install puts them on white (community), so `web.png` is opaque and `check` fails transparency (`web-transparent`).

Gap (`gap-web-maskable`): the manifest cannot list a `maskable` or `monochrome` icon, so Android installs may still draw it on a white circle.

Q9 (the manifest NSH 0.8.1 writes): assumed as above. `inspect-package.sh web` prints it; record it here from the first master run.

## Notifications

Gap (`gap-android-notification`, shown when `nsh.json` enables `capabilities.notifications` or a dependency's `push` feature): NSH's Android runtime calls `Notification.Builder.setSmallIcon(getApplicationInfo().icon)` (dex), and `ShowNotificationOptions` has no icon (binary). The status bar draws the small icon's alpha, so it shows the adaptive launcher icon's mask: a filled shape, not the mark (vendor: developer.android.com, notifications). An `ic_stat_*` drawable would need an NSH setting that does not exist; the app's `android/res` cannot replace resources NSH makes (binary: "which NSH makes for the package (its icon, launch screen or notification sounds)").

iOS, macOS and Windows notifications use the app icon as packaged, so they need nothing extra.

## Not written, and why

Each needs an `nsh.json` input NSH 0.8 does not have, so a file for it would never ship: `favicon.ico`, an SVG favicon, maskable or monochrome manifest icons, Windows `targetsize-*` / unplated assets, a multi-size hicolor set, iOS dark, tinted and clear icons, a macOS `.icon`, an Android notification icon, store listing icons and launch-screen images. If NSH starts reading one of them, the tool can add it in a minor version.
