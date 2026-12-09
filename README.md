# Hybrid WebAR Viewer (.mind Image Scan + WebXR Plane AR)

A two-step hybrid WebAR application built with **MindAR** (`mindar-image`), **Three.js**, and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, `dom-overlay`):

1. **Step 1 — Scan `.mind` image target**: Point the camera at any tracked image configured in `assets/models.json` (across one or multiple separate `.mind` files). The app merges and scans all configured `.mind` targets, identifies the matched model and optional preview image, releases the scanner camera cleanly, and preloads the `.glb` asset.
2. **Step 2 — Place & anchor in WebXR plane AR**: Tap **Place in AR** to launch an `immersive-ar` WebXR session, detect horizontal surfaces (tables, desks, floors — ignoring walls), tap the ring to place the model anchored in world space (`XRAnchor`), and interact using **1-finger swipe rotation**, **2-finger pinch scaling**, **Move**, **Reset**, and live animations.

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

## Controls

- **One-finger swipe (`Rotate` default)**: Rotates the placed model around its vertical Y axis.
- **Two-finger pinch**: Scales the model smoothly up and down.
- **`Move` toggle**: Switches one-finger drag to reposition on the horizontal surface and re-anchors on release.
- **`Reset` / `New spot` / `Scan` / `Stop AR`**: Restores initial placement size and rotation, re-opens surface detection, returns to the `.mind` image scanner, or ends the AR session cleanly back to the landing page.

## Device Requirements

- Google Chrome on an ARCore-compatible Android device with **Google Play Services for AR** installed, served over **HTTPS**.

## Credits

- **Target #0 Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, publishing the static site directly to **GitHub Pages**.
