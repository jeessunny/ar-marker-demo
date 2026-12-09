# Fire Dragon Plane-Based WebAR

A marker-free, plane-based WebAR experience built with **Three.js** and the **WebXR Device API** (`immersive-ar`, `hit-test`, `anchors`, and `dom-overlay`). Scan a QR code to open the site, detect real horizontal surfaces (tables, desks, floors), tap the placement ring to anchor the animated **Fire Dragon** (`fire-dragon.glb`) in world space, and interact with pinch-to-scale, drag-to-move, two-finger rotation, and **Reset**.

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

- **Marker-free horizontal plane detection**: Uses WebXR `hit-test` filtered by surface normal (`normal.y >= 0.88`) so the placement reticle appears only on flat horizontal surfaces (floors, tables, desks) and ignores walls.
- **Tap-to-place & world anchoring**: Tapping the visible placement indicator anchors the Fire Dragon at that exact real-world position using WebXR `XRAnchor` (`hit.createAnchor()` / `frame.createAnchor()`) when supported, or world `local` reference space otherwise. Moving away hides the model naturally outside the camera view and returning reveals it anchored in place.
- **Temporary tracking loss resilience**: Brief tracking interruptions pause pose updates without deleting the placed dragon or its anchor.
- **Touch gestures & animations**:
  - **One-finger drag**: Reposition across the horizontal surface plane and re-anchor at the new spot.
  - **Two-finger pinch**: Scale smoothly up and down.
  - **Two-finger twist**: Rotate around the vertical Y axis.
  - **Reset / New spot**: Restore original placement size, rotation, and position, or clear placement to scan another surface.
  - **Live skeletal animations**: Switch between `Idle`, `Fly`, `Roar`, `Attack`, and `Walk` via `THREE.AnimationMixer`.
- **Feature detection & asset reuse**: Verifies HTTPS, `navigator.xr`, and `isSessionSupported("immersive-ar")` upfront without falling back to marker tracking, and loads `assets/fire-dragon.glb` once per session.

## Device Requirements & Testing

- **Supported browser**: Google Chrome on an ARCore-compatible Android device (with **Google Play Services for AR** installed) over **HTTPS** (e.g., GitHub Pages).
- Open the site via QR code or browser, tap **Start AR**, allow camera permission, sweep slowly across a well-lit textured horizontal table or floor until the amber ring appears, then tap to place the Fire Dragon.

## Credits

- **3D Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, publishing the static site directly to **GitHub Pages**.
