(() => {
  "use strict";

  const MARKER_PATH = "./assets/targets.mind";
  const MODEL_PATH = "./assets/fire-dragon.glb";
  const DEFAULT_SCALE = "0.55";
  const START_TIMEOUT_MS = 25000;

  if (window.AFRAME && !window.AFRAME.components["dragon-animator"]) {
    window.AFRAME.registerComponent("dragon-animator", {
      schema: {
        clip: { type: "string", default: "Idle" },
      },
      init() {
        this.mixer = null;
        this.actions = {};
        this.activeAction = null;
        this.onModelLoaded = (event) => {
          const model =
            (event.detail && event.detail.model) || this.el.getObject3D("mesh");
          if (model) {
            this.setupMixer(model);
          }
        };
        this.el.addEventListener("model-loaded", this.onModelLoaded);
        const existingMesh = this.el.getObject3D("mesh");
        if (existingMesh) {
          this.setupMixer(existingMesh);
        }
      },
      setupMixer(model) {
        if (this.mixer) {
          this.mixer.stopAllAction();
        }
        this.mixer = new window.AFRAME.THREE.AnimationMixer(model);
        this.actions = {};
        this.activeAction = null;

        const clips = model.animations || [];
        clips.forEach((clip) => {
          this.actions[clip.name] = this.mixer.clipAction(clip);
        });

        this.playClip(this.data.clip || "Idle");
      },
      playClip(clipName) {
        if (!this.mixer) return;
        const nextAction =
          this.actions[clipName] ||
          this.actions.Idle ||
          Object.values(this.actions)[0];
        if (!nextAction || nextAction === this.activeAction) return;

        nextAction.reset().play();
        if (this.activeAction) {
          this.activeAction.crossFadeTo(nextAction, 0.28, false);
        }
        this.activeAction = nextAction;
      },
      update(oldData) {
        if (oldData.clip !== this.data.clip) {
          this.playClip(this.data.clip);
        }
      },
      tick(_time, delta) {
        if (!this.mixer || !this.el.object3D.visible) return;
        const clampedSeconds = Math.min(delta || 16, 100) / 1000;
        this.mixer.update(clampedSeconds);
      },
      remove() {
        this.el.removeEventListener("model-loaded", this.onModelLoaded);
        if (this.mixer) {
          this.mixer.stopAllAction();
          this.mixer = null;
        }
        this.actions = {};
        this.activeAction = null;
      },
    });
  }

  const landingScreen = document.getElementById("landing-screen");
  const contextWarning = document.getElementById("context-warning");
  const startBtn = document.getElementById("start-ar-btn");
  const arContainer = document.getElementById("ar-container");
  const sceneEl = document.getElementById("ar-scene");
  const dragonAsset = document.getElementById("dragon-asset");
  const markerTarget = document.getElementById("marker-target");
  const dragonModel = document.getElementById("dragon-model");

  const arHud = document.getElementById("ar-hud");
  const statusPill = document.getElementById("status-pill");
  const statusText = document.getElementById("status-text");
  const stopBtn = document.getElementById("stop-ar-btn");
  const scanningIndicator = document.getElementById("scanning-indicator");
  const dragonControls = document.getElementById("dragon-controls");
  const loadingOverlay = document.getElementById("loading-overlay");
  const loadingTitle = document.getElementById("loading-title");
  const loadingDetail = document.getElementById("loading-detail");
  const cancelStartBtn = document.getElementById("cancel-start-btn");
  const errorOverlay = document.getElementById("error-overlay");
  const errorTitle = document.getElementById("error-title");
  const errorDetail = document.getElementById("error-detail");
  const retryBtn = document.getElementById("retry-ar-btn");
  const backBtn = document.getElementById("back-landing-btn");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  let arSystem = null;
  let appState = "idle"; // idle | starting | scanning | tracking | error
  let modelLoaded = false;
  let modelError = false;
  let markerVerified = false;
  let cancelRequested = false;
  let startTimeoutId = null;
  let activeSession = 0;

  function setStatus(status, label) {
    statusPill.dataset.status = status;
    statusText.textContent = label;
  }

  function clearStartTimer() {
    if (startTimeoutId !== null) {
      window.clearTimeout(startTimeoutId);
      startTimeoutId = null;
    }
  }

  function showError(title, detail) {
    clearStartTimer();
    appState = "error";
    teardownArEngine();
    loadingOverlay.hidden = true;
    scanningIndicator.hidden = true;
    dragonControls.hidden = true;
    errorTitle.textContent = title;
    errorDetail.textContent = detail;
    errorOverlay.hidden = false;
    setStatus("error", "Unavailable");
  }

  function showModelError(detail) {
    showError(
      "3D dragon model failed to load",
      detail ||
        "Could not load ./assets/fire-dragon.glb. Check your internet connection and tap Try again."
    );
  }

  function stopMediaTracksOnVideo(videoEl) {
    if (!videoEl || !videoEl.srcObject) return;
    const stream = videoEl.srcObject;
    if (typeof stream.getTracks === "function") {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (_err) {
          // Ignore track stop failures during cleanup.
        }
      });
    }
    videoEl.srcObject = null;
  }

  function teardownArEngine() {
    if (arSystem) {
      try {
        if (arSystem.controller && arSystem.video && arSystem.video.srcObject) {
          arSystem.stop();
        } else {
          if (arSystem.controller) {
            arSystem.controller.dispose();
          }
          stopMediaTracksOnVideo(arSystem.video);
          if (arSystem.video) {
            arSystem.video.remove();
          }
        }
      } catch (_err) {
        stopMediaTracksOnVideo(arSystem.video);
        if (arSystem.video) {
          arSystem.video.remove();
        }
      }
      arSystem.controller = null;
      arSystem.video = null;
    }

    arContainer.querySelectorAll("video").forEach((videoEl) => {
      stopMediaTracksOnVideo(videoEl);
      videoEl.remove();
    });

    if (markerTarget && markerTarget.object3D) {
      markerTarget.object3D.visible = false;
    }
    if (dragonModel) {
      dragonModel.setAttribute("visible", false);
    }
  }

  function enterArShell() {
    document.body.classList.add("ar-active");
    landingScreen.hidden = true;
    arContainer.setAttribute("aria-hidden", "false");
    arHud.hidden = false;
    arHud.setAttribute("aria-hidden", "false");
    if (themeMeta) {
      themeMeta.setAttribute("content", "#121011");
    }
  }

  function exitToLanding() {
    clearStartTimer();
    activeSession += 1;
    if (appState === "starting") {
      cancelRequested = true;
    }
    teardownArEngine();
    appState = "idle";

    document.body.classList.remove("ar-active");
    arHud.hidden = true;
    arHud.setAttribute("aria-hidden", "true");
    arContainer.setAttribute("aria-hidden", "true");
    loadingOverlay.hidden = true;
    errorOverlay.hidden = true;
    scanningIndicator.hidden = true;
    dragonControls.hidden = true;
    landingScreen.hidden = false;
    if (themeMeta) {
      themeMeta.setAttribute("content", "#121011");
    }
    startBtn.focus();
  }

  async function verifyMarkerAsset() {
    if (markerVerified) return true;
    const response = await fetch(MARKER_PATH, { cache: "default" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while loading marker`);
    }
    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) {
      throw new Error("Marker file is empty");
    }
    markerVerified = true;
    return true;
  }

  async function verifyModelAssetIfNeeded() {
    if (modelLoaded) return true;
    if (!modelError) return true;
    const response = await fetch(MODEL_PATH, { method: "HEAD" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while loading model`);
    }
    modelError = false;
    dragonModel.setAttribute("src", MODEL_PATH);
    return true;
  }

  async function diagnoseCameraFailure() {
    if (!window.isSecureContext) {
      return {
        title: "HTTPS required",
        detail:
          "Android Chrome blocks camera access on insecure HTTP pages. Open the deployed HTTPS GitHub Pages URL and try again.",
      };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        title: "Camera API unavailable",
        detail:
          "This browser does not support WebAR camera access. Open this page in Android Chrome or Safari.",
      };
    }

    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      try {
        const perm = await navigator.permissions.query({ name: "camera" });
        if (perm.state === "denied") {
          return {
            title: "Camera permission blocked",
            detail:
              "Camera access is blocked for this site. Tap the settings or lock icon in your browser address bar, allow Camera, and tap Try again.",
          };
        }
      } catch (_err) {
        // Ignore browsers that do not support camera permission queries.
      }
    }

    return {
      title: "Unable to start rear camera",
      detail:
        "Grant camera permission when prompted and ensure no other application is currently using the camera.",
    };
  }

  function patchMindArResize(system) {
    if (!system || system._patchedSafeResize || typeof system._resize !== "function") {
      return;
    }
    const originalResize = system._resize.bind(system);
    system._resize = function safeResize() {
      if (
        !this.video ||
        !this.video.isConnected ||
        !this.video.videoWidth ||
        !this.controller
      ) {
        return;
      }
      return originalResize();
    };
    system._patchedSafeResize = true;
  }

  function startAR() {
    if (!arSystem) {
      return;
    }
    if (appState === "starting" || appState === "scanning" || appState === "tracking") {
      return;
    }

    enterArShell();

    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      diagnoseCameraFailure().then(({ title, detail }) => {
        showError(title, detail);
      });
      return;
    }

    const mySession = ++activeSession;
    appState = "starting";
    cancelRequested = false;
    errorOverlay.hidden = true;
    scanningIndicator.hidden = true;
    dragonControls.hidden = true;
    loadingTitle.textContent = "Starting camera";
    loadingDetail.textContent =
      "Allow rear camera access when prompted to begin marker scanning.";
    loadingOverlay.hidden = false;
    setStatus("starting", "Starting camera…");

    clearStartTimer();
    startTimeoutId = window.setTimeout(() => {
      if (mySession === activeSession && appState === "starting") {
        showError(
          "AR startup timed out",
          "The camera or marker tracker took too long to initialize. Tap Try again to restart."
        );
      }
    }, START_TIMEOUT_MS);

    try {
      arSystem.start();
    } catch (_err) {
      showError(
        "Unable to start AR",
        "Could not initialize the camera stream. Check your browser camera permissions and try again."
      );
      return;
    }

    verifyMarkerAsset().catch(() => {
      if (mySession === activeSession && appState === "starting") {
        showError(
          "Marker failed to load",
          "Could not load ./assets/targets.mind. Check your internet connection and tap Try again."
        );
      }
    });

    verifyModelAssetIfNeeded().catch(() => {
      if (mySession === activeSession && (appState === "starting" || appState === "scanning")) {
        showModelError();
      }
    });
  }

  function wireDragonControls() {
    const clipButtons = dragonControls.querySelectorAll("[data-clip]");
    const scaleButtons = dragonControls.querySelectorAll("[data-scale]");

    clipButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const clip = btn.dataset.clip;
        if (!clip) return;
        dragonModel.setAttribute("dragon-animator", "clip", clip);
        clipButtons.forEach((item) =>
          item.classList.toggle("is-active", item === btn)
        );
      });
    });

    scaleButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = btn.dataset.scale || DEFAULT_SCALE;
        dragonModel.setAttribute("scale", `${s} ${s} ${s}`);
        scaleButtons.forEach((item) =>
          item.classList.toggle("is-active", item === btn)
        );
      });
    });
  }

  function wireSceneEvents() {
    sceneEl.addEventListener("arReady", () => {
      clearStartTimer();

      if (cancelRequested || appState === "idle" || appState === "error") {
        teardownArEngine();
        return;
      }

      if (modelError) {
        showModelError();
        return;
      }

      appState = "scanning";
      loadingOverlay.hidden = true;
      scanningIndicator.hidden = false;
      setStatus(
        "scanning",
        modelLoaded ? "Scanning for marker" : "Scanning (loading dragon…)"
      );

      if (typeof sceneEl.resize === "function") {
        sceneEl.resize();
      }
      if (arSystem && typeof arSystem._resize === "function") {
        arSystem._resize();
      }
    });

    sceneEl.addEventListener("arError", async () => {
      if (appState === "idle") return;
      const { title, detail } = await diagnoseCameraFailure();
      showError(title, detail);
    });

    markerTarget.addEventListener("targetFound", () => {
      if (appState !== "scanning" && appState !== "tracking") return;
      appState = "tracking";
      dragonModel.setAttribute("visible", true);
      scanningIndicator.hidden = true;
      dragonControls.hidden = false;
      setStatus(
        "tracking",
        modelLoaded ? "Dragon summoned" : "Marker detected (loading dragon…)"
      );
    });

    markerTarget.addEventListener("targetLost", () => {
      dragonModel.setAttribute("visible", false);
      dragonControls.hidden = true;
      if (appState === "tracking") {
        appState = "scanning";
        scanningIndicator.hidden = false;
        setStatus(
          "scanning",
          modelLoaded ? "Scanning for marker" : "Scanning (loading dragon…)"
        );
      }
    });

    if (dragonAsset) {
      dragonAsset.addEventListener("error", () => {
        modelError = true;
        if (appState === "starting" || appState === "scanning" || appState === "tracking") {
          showModelError();
        }
      });
    }

    dragonModel.addEventListener("model-loaded", () => {
      modelLoaded = true;
      modelError = false;
      if (appState === "scanning") {
        setStatus("scanning", "Scanning for marker");
      } else if (appState === "tracking") {
        setStatus("tracking", "Dragon summoned");
      }
    });

    dragonModel.addEventListener("model-error", () => {
      modelError = true;
      if (appState === "starting" || appState === "scanning" || appState === "tracking") {
        showModelError(
          "Could not render ./assets/fire-dragon.glb. Refresh the page and try again."
        );
      }
    });
  }

  function onSceneLoaded() {
    arSystem = sceneEl.systems && sceneEl.systems["mindar-image-system"];
    if (!arSystem) {
      if (contextWarning) {
        contextWarning.textContent =
          "MindAR failed to initialize. Check your internet connection and reload the page.";
        contextWarning.hidden = false;
      }
      startBtn.textContent = "AR unavailable";
      return;
    }
    patchMindArResize(arSystem);
    startBtn.disabled = false;
    startBtn.textContent = "Start AR";
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!window.isSecureContext && contextWarning) {
      contextWarning.hidden = false;
    }

    if (typeof window.AFRAME === "undefined" || !(window.MINDAR && window.MINDAR.IMAGE)) {
      if (contextWarning) {
        contextWarning.textContent =
          "AR libraries failed to load. Check your internet connection and reload the page.";
        contextWarning.hidden = false;
      }
      startBtn.textContent = "AR libraries unavailable";
      return;
    }

    wireDragonControls();
    wireSceneEvents();

    if (sceneEl.hasLoaded) {
      onSceneLoaded();
    } else {
      sceneEl.addEventListener("loaded", onSceneLoaded, { once: true });
    }

    startBtn.addEventListener("click", startAR);
    retryBtn.addEventListener("click", startAR);
    stopBtn.addEventListener("click", exitToLanding);
    cancelStartBtn.addEventListener("click", exitToLanding);
    backBtn.addEventListener("click", exitToLanding);

    window.addEventListener("pagehide", () => {
      if (appState !== "idle") {
        exitToLanding();
      }
    });
  });
})();
