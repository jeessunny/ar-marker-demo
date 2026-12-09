# Fire Dragon WebAR Demo

A static WebAR image-tracking experience built with [MindAR.js](https://hiukim.github.io/mind-ar-js-doc/) and [A-Frame](https://aframe.io/), summoning an animated 3D **Fire Dragon** (`fire-dragon.glb`) at large scale above MindAR target index `0` (`targets.mind`).

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
├── assets/
│   ├── targets.mind
│   └── fire-dragon.glb
├── .github/
│   └── workflows/
│       └── deploy.yml
└── README.md
```

## Key Tracking, Orientation & Framing Improvements

- **Camera resolution, continuous focus & framing**: Requests orientation-matched HD rear-camera capture (`960×1280` portrait / `1280×960` landscape with `aspectRatio` matching the viewport), enables continuous autofocus (`focusMode: "continuous"`) and auto-exposure when supported, synchronizes A-Frame canvas `resize()` and MindAR `_resize()` projection updates across viewport/address-bar shifts, and restarts cleanly if the video stream flips orientation.
- **MindAR stability tuning**: Configured with `warmupTolerance: 2`, `missTolerance: 12`, `filterMinCF: 0.0003`, and `filterBeta: 1000` to acquire the marker cleanly and prevent premature `targetLost` flicker when moving slightly farther back.
- **Correct GLB orientation & independent scaling**: `fire-dragon.glb` uses glTF Y-up (`0..3.797`) and +Z-forward (`-5.617..+2.563`). `#dragon-anchor` defaults to **Table** (`position="0 0 0.05"`, `rotation="90 0 0"`) so the dragon stands upright off a flat table marker facing the viewer, with an **Upright** (`0 0 0`) toggle for vertically held/screen markers and without rotating `<a-camera>` or `<a-scene>`. Scale is computed from the GLB's `THREE.Box3` height independently of marker dimensions (`Big` default `1.8`, `Fit` `1.0`, `Giant` `2.7`).
- **Live skeletal animations**: Custom `dragon-animator` component drives `THREE.AnimationMixer` across `Idle`, `Fly`, `Roar`, `Attack`, and `Walk`.

## Recommended Marker Size & Feature Guidance

- **Recommended physical marker size**: Print the square marker at **16 cm × 16 cm to 20 cm × 20 cm** (`~6.5–8 in` square) on **matte non-glossy paper** so MindAR's smaller pyramid levels remain sharp at **40–100 cm** viewing distance.
- **Feature distribution in `assets/targets.mind`**:
  - `trackingData[1]` (`128×128`) contains 31 tracking points distributed across the 3×3 grid (`~29%` center, with points on the inner dragon silhouette as well as borders).
  - Because the current marker uses solid black-and-white shapes with four symmetric corner L-brackets and open white margins, coarse matching levels (`L8`–`L11`, `200px`–`100px`) drop to 34–73 features. If you recompile a custom marker in the future, adding varied asymmetric grayscale/color texture across the interior and avoiding identical corner brackets will further extend long-range detection.

## Testing with the Printed Marker

1. Open the deployed HTTPS GitHub Pages URL in **Chrome on Android**.
2. Display or print the marker image (`targets.mind` target `0`) at ~16–20 cm without glare.
3. Tap **Start AR** and grant rear-camera permission when Chrome prompts.
4. Hold your phone 35–80 cm in front of the marker; once detected, use the bottom controls to switch between **Idle**, **Fly**, **Roar**, **Attack**, **Walk**, size (**Fit / Big / Giant**), and placement (**Upright / Table**).
5. Tap **Stop AR** to stop the camera stream and return to the landing screen.

## Credits

- **3D Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, deploying static assets to **GitHub Pages** via GitHub Actions.
