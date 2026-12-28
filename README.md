# Hybrid WebAR Viewer (Floor Dragon + Plane AR + Dragon Marker AR)

A single-page static WebAR experience built with **MindAR** (`mindar-image`), **Three.js**, and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, `dom-overlay`):

1. **Place Dragon on Floor**: Direct outdoor/indoor WebXR mode — loads `./assets/fire-dragon.glb`, shows a crosshair reticle on the detected floor, and spawns a **3 m** animated Fire Dragon right where you tap (facing you), anchored in AR with 1-finger rotate, 2-finger pinch scale, animation clips, `Move dragon`, `Reset`, an off-screen directional arrow, and `Stop`. On phones without WebXR AR (including iPhone Safari), it smoothly opens a rotatable 3D dragon viewer.
2. **Plane AR (`Start Plane AR`)**: Scan a `.mind` image target configured in `assets/models.json`, identify the matching `.glb` model, and launch WebXR horizontal plane detection to tap, place, rotate (1-finger swipe), move (`Move`), and pinch-scale on real tables or floors.
3. **Dragon Marker AR (`Start Dragon Marker AR`)**: Live MindAR image-tracking mode (`filterMinCF: 0.0003`, `filterBeta: 1000`, `warmupTolerance: 2`, `missTolerance: 6`) that detects the square dragon marker in `./assets/targets.mind` (target index `0`), spawns `./assets/fire-dragon.glb` directly above the printed marker, stays locked as the camera moves, hides automatically when tracking is lost, and supports **Table / Upright** pose, **Size − / +**, **Height − / +**, **Reset**, and live animations.

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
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

## Floor Dragon Configuration

Edit `COURTYARD_DRAGON_CONFIG` at the top of `app.js` to adjust default height (`DRAGON_HEIGHT_M: 3`), crosshair size (`RETICLE_SCALE: 1.8`), or scale limits (`MIN_SCALE_FACTOR` / `MAX_SCALE_FACTOR`). No GPS, compass, or separate URL parameter is required — all modes live on the single landing page.

## Controls

- **Floor Dragon**: Point at the floor until the crosshair appears, tap to spawn the 3 m dragon, swipe with 1 finger to rotate, pinch with 2 fingers to scale, switch animation clips (`Idle`, `Walk`, `Fly`, `Roar`, `Attack`), `Move dragon`, `Reset`, and `Stop`. On phones without WebXR AR (including iPhone Safari), opens a rotatable 3D dragon view.
- **Plane AR**: 1-finger swipe to rotate around Y, 2-finger pinch to scale, `Move` toggle to drag horizontally across surfaces, `Reset`, `New spot`, `Scan`, and `Stop AR`.
- **Dragon Marker AR**: `Table` / `Upright` pose switch, `Size −` / `Size +`, `Height −` / `Height +`, skeletal clip buttons (`Idle`, `Fly`, `Roar`, `Attack`, `Walk`), `Reset`, and `Stop AR`.

## Device Requirements

- Google Chrome on an ARCore-compatible Android device with **Google Play Services for AR** installed, served over **HTTPS**.

## Credits

- **Target #0 Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, publishing the static site directly to **GitHub Pages**.
