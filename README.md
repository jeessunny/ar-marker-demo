# Hybrid WebAR Viewer (.mind Image Scan + WebXR Plane AR)

A two-step hybrid WebAR application built with **MindAR** (`mindar-image`), **Three.js**, and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, `dom-overlay`):

1. **Step 1 — Scan `.mind` image target**: Point the camera at an image compiled inside `assets/targets.mind` (`targetIndex` `0`, `1`, `2`, ...). The app identifies the target index, looks up its matching 3D model and preview metadata in `TARGET_MODELS`, releases the scanner camera cleanly, and preloads the `.glb` asset.
2. **Step 2 — Place & anchor in WebXR plane AR**: Tap **Place in AR** to launch an `immersive-ar` WebXR session, detect horizontal surfaces (tables, desks, floors — ignoring walls), tap the ring to place the model anchored in world space (`XRAnchor`), and interact using **1-finger swipe rotation**, **2-finger pinch scaling**, **Move**, **Reset**, and live animations.

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
├── assets/
│   ├── fire-dragon.glb
│   └── targets.mind
├── .github/
│   └── workflows/
│       └── deploy.yml
└── README.md
```

## Adding More Models & Images in the Future

1. Compile all your target images together into `assets/targets.mind` using the MindAR image target compiler (index `0`, `1`, `2`, ...).
2. Place each corresponding `.glb` model (and optional preview image) inside `assets/`.
3. Add an entry per target index inside `TARGET_MODELS` in `app.js`:

```js
1: {
  id: "wooden-stool",
  name: "Wooden Stool",
  description: "Handcrafted wooden stool unlocked from target #1.",
  modelPath: "./assets/wooden_stool.glb",
  imagePath: "./assets/wooden_stool.png",
  targetHeight: 0.5,
},
```

Optional QR-code URL shortcuts are also supported (`?model=fire-dragon` or `?model=./assets/item.glb&image=./assets/item.png&name=Item&height=0.5`) to jump directly to a specific model.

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
