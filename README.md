# Hybrid WebAR Viewer (Courtyard Dragon + Plane AR + Dragon Marker AR)

A single-page static WebAR experience built with **MindAR** (`mindar-image`), **Three.js**, and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, `dom-overlay`):

1. **Courtyard Dragon (`Find the Dragon`)**: Averages high-accuracy GPS and `deviceorientationabsolute` compass readings to place and anchor a **3 m** animated Fire Dragon at the configured courtyard spot (`11.2652301, 75.7799289`) on the detected WebXR floor, with an off-screen directional arrow, 1-finger rotate, 2-finger pinch scale, animation clips, `Move dragon`, `Recalibrate`, and `Stop`. Automatically falls back to tap-to-place crosshair when location/compass are denied/unavailable or GPS accuracy is worse than 15 m, and opens a rotatable 3D dragon viewer on phones without WebXR AR (including iPhone Safari).
2. **Plane AR (`Start Plane AR`)**: Scan a `.mind` image target configured in `assets/models.json`, identify the matching `.glb` model, and launch WebXR horizontal plane detection to tap, place, rotate (1-finger swipe), move (`Move`), and pinch-scale on real tables or floors.
3. **Dragon Marker AR (`Start Dragon Marker AR`)**: Live MindAR image-tracking mode (`filterMinCF: 0.0003`, `filterBeta: 1000`, `warmupTolerance: 2`, `missTolerance: 6`) that detects the square dragon marker in `./assets/targets.mind` (target index `0`), spawns `./assets/fire-dragon.glb` directly above the printed marker, stays locked as the camera moves, hides automatically when tracking is lost, and supports **Table / Upright** pose, **Size − / +**, **Height − / +**, **Reset**, and live animations.

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
├── courtyard-geo.js
├── assets/
│   ├── models.json
│   ├── fire-dragon.glb
│   └── targets.mind
├── .github/
│   └── workflows/
│       └── deploy.yml
└── README.md
```

## Adding More Models & `.mind` Files in the Future

You can add **separate `.mind` files per image** (for example `stool.mind`, `chair.mind`) **or** pack multiple images into a single `.mind` file (`targetIndex` `0`, `1`, `2`, ...) — both work automatically:

1. Place each compiled `.mind` file, `.glb` model, and optional preview image (`.png`/`.jpg`/`.webp`) inside `assets/`.
2. Add an entry to [`assets/models.json`](assets/models.json) for each image/model pair:

```json
[
  {
    "id": "fire-dragon",
    "name": "Fire Dragon",
    "description": "Fire dragon animated creature.",
    "credit": "Fire Dragon model by vinish.dev (CC BY 4.0).",
    "mindPath": "./assets/targets.mind",
    "targetIndex": 0,
    "modelPath": "./assets/fire-dragon.glb",
    "imagePath": null,
    "targetHeight": 0.45
  },
  {
    "id": "wooden-stool",
    "name": "Wooden Stool",
    "description": "Handcrafted wooden stool.",
    "mindPath": "./assets/stool.mind",
    "targetIndex": 0,
    "modelPath": "./assets/wooden_stool.glb",
    "imagePath": "./assets/wooden_stool.png",
    "targetHeight": 0.5
  }
]
```

At runtime, `app.js` reads `assets/models.json`, unpacks each `.mind` file via MindAR's `Compiler.importData()`, merges all configured targets into a single runtime recognizer, and automatically loads whichever model matches the scanned image.

Optional QR-code URL shortcuts are also supported (`?model=fire-dragon` or `?model=./assets/item.glb&image=./assets/item.png&name=Item&height=0.5`) to jump directly to a specific model without editing code.

## Marker Target Setup & Configuration

- **Compiled Target (`assets/targets.mind`)**: Already compiled at `1254 × 1254` (`1:1` square) matching the square black dragon emblem inside its square bracket border (without the QR code or surrounding card text). Point only at the square dragon marker graphic when using **Dragon Marker AR**.
- **Configurable Defaults (`DRAGON_MARKER_CONFIG` in `app.js`)**:
  - `targetHeight`: `1.2` (dragon height relative to marker width `1.0`)
  - `defaultPose`: `"table"` (`position: { x: 0, y: 0, z: 0.05 }`, `rotationDeg: { x: 90, y: 0, z: 0 }` for flat desk cards) and `"upright"` (`position: { x: 0, y: -0.35, z: 0.05 }`, `rotationDeg: { x: 0, y: 0, z: 0 }` for vertical cards/walls).
  - Live runtime adjustments for **Table / Upright**, **Size − / +**, **Height − / +**, and **Reset** are exposed on the Marker AR HUD.

## Courtyard Dragon Configuration

All modes live on the single landing page. Edit `COURTYARD_DRAGON_CONFIG` at the top of `app.js` to adjust the spawn location, size, or heading:

- `TARGET_LAT`: `11.2652301`
- `TARGET_LON`: `75.7799289`
- `DRAGON_HEIGHT_M`: `3`
- `DRAGON_HEADING_DEG`: `0` (`0` = North, `90` = East, `180` = South, `270` = West)
- `MAX_DISTANCE_M`: `40`
- `GOOD_ACCURACY_M`: `15` (falls back to tap-to-place crosshair if GPS accuracy is worse than this)

## Controls

- **Courtyard Dragon**: Automatically averages GPS and compass to place the 3 m dragon on the floor (or tap the crosshair in fallback mode). Once placed: 1-finger swipe to rotate, 2-finger pinch to scale, animation clips (`Idle`, `Walk`, `Fly`, `Roar`, `Attack`), `Move dragon`, `Recalibrate`, and `Stop`. On phones without WebXR AR (including iPhone Safari), opens a rotatable 3D dragon view.
- **Plane AR**: 1-finger swipe to rotate around Y, 2-finger pinch to scale, `Move` toggle to drag horizontally across surfaces, `Reset`, `New spot`, `Scan`, and `Stop AR`.
- **Dragon Marker AR**: `Table` / `Upright` pose switch, `Size −` / `Size +`, `Height −` / `Height +`, skeletal clip buttons (`Idle`, `Fly`, `Roar`, `Attack`, `Walk`), `Reset`, and `Stop AR`.

## Device Requirements

- Google Chrome on an ARCore-compatible Android device with **Google Play Services for AR** installed, served over **HTTPS**.

## Credits

- **Target #0 Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, publishing the static site directly to **GitHub Pages**.
