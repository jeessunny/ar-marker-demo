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

## Features

- **Manual AR start**: Camera permission is requested only after tapping **Start AR**.
- **Rear-camera tracking**: Configured for mobile rear-camera capture (`facingMode: "environment"`).
- **Large target index `0` spawn**: Renders `assets/fire-dragon.glb` upright and oversized (`scale="0.55 0.55 0.55"` default, ~4.4× the marker width) above `assets/targets.mind`, preserving original scales, horns, membranes, and glowing eye materials.
- **Live animation & size controls**: Switch between `Idle`, `Fly`, `Roar`, `Attack`, and `Walk` animations or toggle scale (`Fit` `0.3`, `Big` `0.55`, `Giant` `0.85`) while the marker is tracked.
- **Scanning & visibility states**: Displays an amber framing reticle while searching, reveals the dragon and controls on detection, and hides them when the marker leaves view.
- **Clean teardown**: **Stop AR** stops the camera stream, disposes MindAR tracking, and returns to the landing screen.

## Testing with the Printed Marker

1. Open the deployed HTTPS GitHub Pages URL in **Chrome on Android**.
2. Place the printed marker image (corresponding to target `0` in `assets/targets.mind`) flat on a well-lit table or floor without strong glare.
3. Tap **Start AR** and grant rear-camera permission when Chrome prompts.
4. Hold your phone 35–60 cm above the marker (stepping slightly back lets the full wingspan fit comfortably in view).
5. Once recognized, the Fire Dragon appears large above the marker; use the bottom dock to trigger **Fly**, **Roar**, **Attack**, or **Giant** scale.
6. Move the marker out of view to verify the model hides and the scanning indicator returns, or tap **Stop AR** to stop the camera and return to the landing screen.

## Credits

- **3D Model**: *"Fire Dragon"* by [vinish.dev](https://vinish.dev/free-3d-models/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which packages `index.html`, `style.css`, `app.js`, and `assets/` and deploys directly to **GitHub Pages** via GitHub Actions.
