# Wooden Stool WebAR Demo

A static WebAR image-tracking experience built with [MindAR.js](https://hiukim.github.io/mind-ar-js-doc/) and [A-Frame](https://aframe.io/), displaying the `wooden_stool.glb` 3D model anchored above MindAR target index `0` (`targets.mind`).

## Project Structure

```text
ar-marker-demo/
├── index.html
├── style.css
├── app.js
├── assets/
│   ├── targets.mind
│   └── wooden_stool.glb
├── .github/
│   └── workflows/
│       └── deploy.yml
└── README.md
```

## Features

- **Manual AR start**: Camera permission is requested only after tapping **Start AR**.
- **Rear-camera tracking**: Configured for mobile rear-camera capture (`facingMode: "environment"`).
- **Target index `0` anchoring**: Displays `assets/wooden_stool.glb` upright above the detected `assets/targets.mind` marker with its original PBR materials and textures preserved.
- **Scanning & visibility states**: Shows a framing reticle while searching, hides it and reveals the anchored stool on detection, and hides the stool again when the marker leaves view.
- **Clean teardown**: **Stop AR** releases the camera stream and returns to the landing screen.
- **Zero runtime build step**: Runs directly as static HTML, CSS, and JavaScript with relative asset paths for GitHub Pages subdirectory hosting.

## Testing with the Printed Marker

1. Open the deployed HTTPS GitHub Pages URL in **Chrome on Android**.
2. Place the printed marker image (corresponding to target `0` in `assets/targets.mind`) flat on a well-lit surface such as a desk or table, avoiding strong glare.
3. Tap **Start AR** and grant rear-camera permission when Chrome prompts.
4. Hold the phone camera roughly 25–45 cm above the printed marker so the entire marker fits comfortably inside the scanning reticle.
5. Once recognized, the wooden stool appears upright above the marker and remains anchored as you orbit or tilt the phone around it.
6. Move the marker out of view to verify the model hides and the scanning indicator returns, or tap **Stop AR** to stop the camera and return to the landing screen.

## Local Preview

Because browsers require a web server context (`http://localhost` or HTTPS) for loading `.mind`/`.glb` assets and camera APIs, serve the folder with any static file server:

```bash
npx serve .
```

Or with Python:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` (for phone testing, use an HTTPS host such as GitHub Pages).

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which packages the static site (`index.html`, `style.css`, `app.js`, `assets/`) and deploys it to **GitHub Pages** via GitHub Actions.
