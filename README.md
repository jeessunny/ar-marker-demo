# Plane-Based WebAR Viewer

A marker-free, plane-based WebAR experience built with **Three.js** and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, and `dom-overlay`). Scan a QR code to open the site with the requested 3D model and preview image, detect real horizontal surfaces (tables, desks, floors), tap the placement ring to anchor the model in world space, and interact with touch gestures.

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
├── assets/
│   └── fire-dragon.glb
├── .github/
│   └── workflows/
│       └── deploy.yml
└── README.md
```

## Capabilities

- **QR-code model & preview loading**:
  - Opening the base URL (`https://jeessunny.github.io/ar-marker-demo/`) loads the default **Fire Dragon** (`assets/fire-dragon.glb`).
  - Future QR codes can select different models and preview images either by ID in `MODEL_CATALOG` inside `app.js` (`?model=fire-dragon`) or directly with relative asset paths:
    ```text
    https://jeessunny.github.io/ar-marker-demo/?model=./assets/my_model.glb&image=./assets/my_model.png&name=My%20Model&height=0.5
    ```
  - Animation buttons populate automatically from the loaded `.glb` file's embedded animations (and hide when a model has no animations).
- **Horizontal plane detection**: Uses WebXR `hit-test` filtered by surface normal (`normal.y >= 0.88`) so the placement ring appears only on flat horizontal surfaces (floors, tables, desks) and never on walls.
- **Tap-to-place & world anchoring**: Tapping the visible placement indicator anchors the model at that real-world pose using WebXR `XRAnchor` (`hit.createAnchor()` / `frame.createAnchor()`) when supported, or world `local` space otherwise. Temporary tracking loss preserves the placed model and anchor.
- **Touch gestures & controls**:
  - **One-finger swipe (`Rotate` default)**: Smoothly rotates the placed model around its vertical Y axis.
  - **Two-finger pinch**: Scales the model smoothly up and down.
  - **`Move` toggle**: Switches one-finger touch to horizontal plane dragging and re-anchors on release.
  - **`Reset` / `New spot` / `Stop AR`**: Restores initial placement size and rotation, re-opens surface scanning, or ends the WebXR session cleanly and returns to the landing page.

## Device Requirements & Testing

- **Supported browser**: Google Chrome on an ARCore-compatible Android device (with **Google Play Services for AR** installed) over **HTTPS**.
- Scan a QR code to open the URL, tap **Start AR**, grant camera permission, sweep slowly over a textured flat table or floor until the ring appears, then tap to place the model.

## Credits

- **Default 3D Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, publishing the static site directly to **GitHub Pages**.
