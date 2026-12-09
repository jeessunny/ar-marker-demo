import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const MODELS_MANIFEST_PATH = "./assets/models.json";
const DEFAULT_MIND_FILE_PATH = "./assets/targets.mind";
const DEFAULT_TARGET_HEIGHT_M = 0.45;
const MIN_SCALE_FACTOR = 0.25;
const MAX_SCALE_FACTOR = 6.0;
const ROTATE_RAD_PER_PX = 0.01;
const HORIZONTAL_NORMAL_MIN_Y = 0.88;
const DRAG_MIN_DIST_M = 0.25;
const DRAG_MAX_DIST_M = 6.0;
const TAP_MAX_MOVE_PX = 14;
const TAP_MAX_DURATION_MS = 450;
const SESSION_END_TIMEOUT_MS = 900;

/**
 * Fallback model catalog used only if ./assets/models.json cannot be fetched.
 * Add entries to ./assets/models.json to support multiple .mind files & .glb models.
 */
const DEFAULT_MODEL_ENTRIES = [
  {
    id: "fire-dragon",
    name: "Fire Dragon",
    description:
      "Point your camera at a tracked image to identify the 3D model, then place and anchor it on any flat table or floor.",
    credit: "Fire Dragon model by vinish.dev (CC BY 4.0).",
    mindPath: DEFAULT_MIND_FILE_PATH,
    targetIndex: 0,
    modelPath: "./assets/fire-dragon.glb",
    imagePath: null,
    targetHeight: DEFAULT_TARGET_HEIGHT_M,
  },
];

const UP = new THREE.Vector3(0, 1, 0);
const tempPos = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempScale = new THREE.Vector3();
const surfaceNormal = new THREE.Vector3();
const hitMatrix = new THREE.Matrix4();
const dragPlane = new THREE.Plane();
const dragHitPoint = new THREE.Vector3();
const camWorldPos = new THREE.Vector3();
const offsetVec = new THREE.Vector3();
const ndcPointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();

// Landing DOM
const landingScreen = document.getElementById("landing-screen");
const brandTitle = document.getElementById("brand-title");
const modelPreviewImg = document.getElementById("model-preview-img");
const defaultEmblem = document.getElementById("default-emblem");
const heroTitle = document.getElementById("hero-title");
const heroCopy = document.getElementById("hero-copy");
const contextWarning = document.getElementById("context-warning");
const startBtn = document.getElementById("start-ar-btn");
const permissionNote = document.getElementById("permission-note");

// Step 1: MindAR Scanner DOM
const scannerScreen = document.getElementById("scanner-screen");
const scannerVideo = document.getElementById("scanner-video");
const scannerStatusPill = document.getElementById("scanner-status-pill");
const scannerStatusText = document.getElementById("scanner-status-text");
const stopScannerBtn = document.getElementById("stop-scanner-btn");
const scannerReticle = document.getElementById("scanner-reticle");
const scannerCaption = document.getElementById("scanner-caption");

const detectedSheet = document.getElementById("detected-sheet");
const detectedBadge = document.getElementById("detected-badge");
const detectedPreviewImg = document.getElementById("detected-preview-img");
const detectedTitle = document.getElementById("detected-title");
const detectedDetail = document.getElementById("detected-detail");
const launchPlaneArBtn = document.getElementById("launch-plane-ar-btn");
const rescanBtn = document.getElementById("rescan-btn");

const scannerErrorOverlay = document.getElementById("scanner-error-overlay");
const scannerErrorTitle = document.getElementById("scanner-error-title");
const scannerErrorDetail = document.getElementById("scanner-error-detail");
const scannerRetryBtn = document.getElementById("scanner-retry-btn");
const scannerBackBtn = document.getElementById("scanner-back-btn");

// Step 2: WebXR Plane AR DOM
const arCanvasHost = document.getElementById("ar-canvas-host");
const arHud = document.getElementById("ar-hud");
const statusPill = document.getElementById("status-pill");
const statusText = document.getElementById("status-text");
const rescanFromXrBtn = document.getElementById("rescan-from-xr-btn");
const stopBtn = document.getElementById("stop-ar-btn");
const surfaceHint = document.getElementById("surface-hint");
const surfaceHintText = document.getElementById("surface-hint-text");
const dragonControls = document.getElementById("dragon-controls");
const gestureHint = document.getElementById("gesture-hint");
const animationRow = document.getElementById("animation-row");
const modeRotateBtn = document.getElementById("mode-rotate-btn");
const modeMoveBtn = document.getElementById("mode-move-btn");
const resetBtn = document.getElementById("reset-ar-btn");
const repositionBtn = document.getElementById("reposition-ar-btn");

const loadingOverlay = document.getElementById("loading-overlay");
const loadingTitle = document.getElementById("loading-title");
const loadingDetail = document.getElementById("loading-detail");
const cancelStartBtn = document.getElementById("cancel-start-btn");

const errorOverlay = document.getElementById("error-overlay");
const errorTitle = document.getElementById("error-title");
const errorDetail = document.getElementById("error-detail");
const retryBtn = document.getElementById("retry-ar-btn");
const backBtn = document.getElementById("back-landing-btn");

// Model & MindAR caches
let queryOverrideConfig = null;
let manifestEntries = [...DEFAULT_MODEL_ENTRIES];
let manifestLoadPromise = null;
let activeModelConfig = { ...DEFAULT_MODEL_ENTRIES[0] };
let mergedTargetsCache = null;
let mergedTargetsPromise = null;
let mindModulePromise = null;
const modelCacheByPath = new Map();
const modelPromiseByPath = new Map();
let activeModelCache = null;

// Scanner state
let scannerStream = null;
let mindController = null;
let scannerActive = false;
let scannerSessionId = 0;

// WebXR & Three.js state
let renderer = null;
let scene = null;
let camera = null;
let reticle = null;
let reticleDot = null;
let anchorGroup = null;
let modelRoot = null;

let xrSession = null;
let hitTestSource = null;
let activeAnchor = null;
let anchorsSupported = false;
let hasDomOverlay = false;
let cancelXrRequested = false;
let isStoppingXr = false;

let isPlaced = false;
let isDragging = false;
let interactionMode = "rotate"; // "rotate" | "move"
let pendingPlacementTap = false;
let pendingReanchor = false;
let anchorGeneration = 0;

let lastValidHitPos = null;
let lastValidHitTime = 0;

let baseScale = 0.12;
let modelScale = 0.12;
let modelYaw = 0;
let currentClipName = "Idle";
let initialPlacement = null;

const clock = new THREE.Clock();

// Gesture tracking state
const activePointers = new Map();
let tapCandidate = null;
let lastRotateX = 0;
let dragOffset = new THREE.Vector3();
let dragMoved = false;
let twoFingerStart = null;

function sanitizeRelativeAssetPath(raw, allowedExtensions) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (
    /^(https?:|javascript:|data:|vbscript:|\/\/)/i.test(trimmed) ||
    trimmed.includes("..") ||
    trimmed.includes("\\")
  ) {
    return null;
  }
  const normalized =
    trimmed.startsWith("./") || trimmed.startsWith("/")
      ? trimmed.replace(/^\/+/, "./")
      : `./${trimmed}`;
  const lower = normalized.split("?")[0].toLowerCase();
  if (!allowedExtensions.some((ext) => lower.endsWith(ext))) {
    return null;
  }
  return normalized;
}

function normalizeModelEntry(raw, fallbackIndex = 0) {
  if (!raw || typeof raw !== "object") return null;

  const modelPath = sanitizeRelativeAssetPath(raw.modelPath, [".glb", ".gltf"]);
  const mindPath = sanitizeRelativeAssetPath(
    raw.mindPath || DEFAULT_MIND_FILE_PATH,
    [".mind"]
  );
  if (!modelPath || !mindPath) return null;

  const imagePath = raw.imagePath
    ? sanitizeRelativeAssetPath(raw.imagePath, [
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".svg",
      ])
    : null;

  const targetIndex =
    Number.isInteger(raw.targetIndex) && raw.targetIndex >= 0
      ? raw.targetIndex
      : 0;
  const parsedHeight = Number(raw.targetHeight);
  const targetHeight =
    Number.isFinite(parsedHeight) && parsedHeight > 0.02 && parsedHeight < 10
      ? parsedHeight
      : DEFAULT_TARGET_HEIGHT_M;

  const inferredName = modelPath
    .split("/")
    .pop()
    .replace(/\.(glb|gltf)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

  return {
    id:
      typeof raw.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : `model-${fallbackIndex}`,
    name:
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name.trim()
        : inferredName || "3D Model",
    description:
      typeof raw.description === "string" && raw.description.trim()
        ? raw.description.trim()
        : "Scan a flat table, desk, or floor, then tap the ring to anchor this 3D model.",
    credit:
      typeof raw.credit === "string" && raw.credit.trim()
        ? raw.credit.trim()
        : null,
    mindPath,
    targetIndex,
    modelPath,
    imagePath,
    targetHeight,
  };
}

async function loadModelManifest() {
  if (manifestLoadPromise) return manifestLoadPromise;

  manifestLoadPromise = (async () => {
    try {
      const res = await fetch(MODELS_MANIFEST_PATH, { cache: "no-cache" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (!Array.isArray(data)) {
        throw new Error("models.json must be a JSON array");
      }
      const normalized = data
        .map((entry, idx) => normalizeModelEntry(entry, idx))
        .filter(Boolean);
      if (normalized.length > 0) {
        manifestEntries = normalized;
        mergedTargetsCache = null;
        mergedTargetsPromise = null;
        if (!queryOverrideConfig) {
          activeModelConfig = { ...manifestEntries[0] };
        }
      }
    } catch (_err) {
      manifestEntries = [...DEFAULT_MODEL_ENTRIES];
    }
    return manifestEntries;
  })();

  return manifestLoadPromise;
}

function findCatalogModelById(id) {
  return manifestEntries.find((entry) => entry.id === id) || null;
}

function resolveModelOverrideFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const modelParam = params.get("model");
  if (!modelParam) return null;

  const trimmed = modelParam.trim();
  const catalogMatch = findCatalogModelById(trimmed);
  let config = catalogMatch ? { ...catalogMatch, error: null } : null;

  if (!config) {
    const safeModelPath = sanitizeRelativeAssetPath(trimmed, [".glb", ".gltf"]);
    if (safeModelPath) {
      const inferredName = safeModelPath
        .split("/")
        .pop()
        .replace(/\.(glb|gltf)$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      config = {
        id: safeModelPath,
        name: inferredName || "3D Model",
        description:
          "Scan a flat table, desk, or floor, then tap the ring to anchor this 3D model.",
        credit: null,
        modelPath: safeModelPath,
        imagePath: null,
        targetHeight: DEFAULT_TARGET_HEIGHT_M,
        error: null,
      };
    } else {
      const fallback = manifestEntries[0] || DEFAULT_MODEL_ENTRIES[0];
      return {
        ...fallback,
        error: `Unknown or invalid model parameter "${trimmed}" in QR link.`,
      };
    }
  }

  const nameParam = params.get("name");
  if (nameParam && nameParam.trim()) {
    config.name = nameParam.trim().slice(0, 60);
  }

  const imageParam = params.get("image");
  if (imageParam) {
    const safeImagePath = sanitizeRelativeAssetPath(imageParam, [
      ".png",
      ".jpg",
      ".jpeg",
      ".webp",
      ".svg",
    ]);
    if (safeImagePath) {
      config.imagePath = safeImagePath;
    }
  }

  const heightParam = params.get("height");
  if (heightParam) {
    const parsedHeight = parseFloat(heightParam);
    if (Number.isFinite(parsedHeight) && parsedHeight >= 0.1 && parsedHeight <= 3.0) {
      config.targetHeight = parsedHeight;
    }
  }

  return config;
}

function applyLandingMetadata() {
  if (!queryOverrideConfig) {
    document.title = "Hybrid WebAR";
    brandTitle.textContent = "Hybrid WebAR";
    heroTitle.textContent = "Scan an image to summon its 3D model";
    heroCopy.textContent =
      "Point your camera at a tracked image to identify the 3D model, then place and anchor it on any flat table or floor.";
    const credits = [
      ...new Set(manifestEntries.map((entry) => entry.credit).filter(Boolean)),
    ];
    permissionNote.textContent = credits.length
      ? `Requires Google Chrome with WebXR & ARCore on Android over HTTPS. ${credits.join(" ")}`
      : "Requires Google Chrome with WebXR & ARCore on Android over HTTPS.";
    modelPreviewImg.hidden = true;
    defaultEmblem.hidden = false;
    return;
  }

  const { name, description, credit, imagePath } = queryOverrideConfig;
  document.title = `${name} AR`;
  brandTitle.textContent = `${name} AR`;
  heroTitle.textContent = `Place ${name} in your world`;
  heroCopy.textContent = description;

  const baseNote =
    "Requires Google Chrome with WebXR & ARCore on Android over HTTPS.";
  permissionNote.textContent = credit ? `${baseNote} ${credit}` : baseNote;

  if (imagePath) {
    modelPreviewImg.alt = `${name} preview`;
    modelPreviewImg.onload = () => {
      modelPreviewImg.hidden = false;
      defaultEmblem.hidden = true;
    };
    modelPreviewImg.onerror = () => {
      modelPreviewImg.hidden = true;
      defaultEmblem.hidden = false;
    };
    modelPreviewImg.src = imagePath;
  } else {
    modelPreviewImg.hidden = true;
    defaultEmblem.hidden = false;
  }
}

function setStatus(pillEl, textEl, status, label) {
  pillEl.dataset.status = status;
  textEl.textContent = label;
}

function setXrStatus(status, label) {
  setStatus(statusPill, statusText, status, label);
}

function setScannerStatus(status, label) {
  setStatus(scannerStatusPill, scannerStatusText, status, label);
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function setInteractionMode(mode) {
  interactionMode = mode === "move" ? "move" : "rotate";
  modeRotateBtn.classList.toggle("is-active", interactionMode === "rotate");
  modeMoveBtn.classList.toggle("is-active", interactionMode === "move");
  gestureHint.textContent =
    interactionMode === "rotate"
      ? "Swipe with one finger to rotate, pinch with two to scale"
      : "Drag with one finger to move, pinch with two to scale";
}

function forceChromiumReflowRecovery() {
  window.requestAnimationFrame(() => {
    const prevDisplay = document.body.style.display;
    document.body.style.display = "none";
    void document.body.offsetHeight;
    document.body.style.display = prevDisplay;
    window.dispatchEvent(new Event("resize"));
  });
}

// ---------- Model Loading & Animation Caching ----------

function createContactShadow(radius = 0.95) {
  const shadowGeo = new THREE.CircleGeometry(radius, 36);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x080707,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.002;
  return shadow;
}

function renderAnimationButtons(clipNames) {
  animationRow.replaceChildren();
  if (!clipNames || clipNames.length === 0) {
    animationRow.hidden = true;
    return;
  }

  animationRow.hidden = false;
  const preferredDefault = clipNames.includes("Idle") ? "Idle" : clipNames[0];
  if (!clipNames.includes(currentClipName)) {
    currentClipName = preferredDefault;
  }

  clipNames.forEach((name) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    if (name === currentClipName) {
      btn.classList.add("is-active");
    }
    btn.dataset.clip = name;
    btn.textContent = name;
    btn.addEventListener("click", () => {
      playModelClip(name);
      animationRow.querySelectorAll("[data-clip]").forEach((item) => {
        item.classList.toggle("is-active", item === btn);
      });
    });
    animationRow.appendChild(btn);
  });
}

function playModelClip(clipName) {
  currentClipName = clipName;
  if (!activeModelCache) return;
  const { actions, activeAction, clipNames } = activeModelCache;
  if (!clipNames.length) return;
  const next = actions[clipName] || actions.Idle || Object.values(actions)[0];
  if (!next || next === activeAction) return;

  next.reset().play();
  if (activeAction) {
    activeAction.crossFadeTo(next, 0.28, false);
  }
  activeModelCache.activeAction = next;
}

async function ensureModelLoaded(modelConfig) {
  const path = modelConfig.modelPath;
  if (modelCacheByPath.has(path)) {
    activeModelCache = modelCacheByPath.get(path);
    renderAnimationButtons(activeModelCache.clipNames);
    return activeModelCache;
  }
  if (modelPromiseByPath.has(path)) {
    return modelPromiseByPath.get(path);
  }

  const loader = new GLTFLoader();
  const promise = loader
    .loadAsync(path)
    .then((gltf) => {
      const modelScene = gltf.scene || gltf.scenes[0];
      modelScene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(modelScene);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (Math.abs(box.min.y) > 0.005) {
        modelScene.position.y -= box.min.y;
      }

      const nativeHeight = size.y > 0.05 ? size.y : 1.0;
      const computedBaseScale =
        (modelConfig.targetHeight || DEFAULT_TARGET_HEIGHT_M) / nativeHeight;

      const footprintRadius = Math.max(size.x, size.z, 0.4) * 0.24;
      const shadow = createContactShadow(footprintRadius);
      shadow.position.y = box.min.y + 0.002;
      modelScene.add(shadow);

      const mixer = new THREE.AnimationMixer(modelScene);
      const actions = {};
      const clipNames = [];
      (gltf.animations || []).forEach((clip) => {
        if (!clip.name) return;
        actions[clip.name] = mixer.clipAction(clip);
        clipNames.push(clip.name);
      });

      const entry = {
        scene: modelScene,
        mixer,
        actions,
        activeAction: null,
        clipNames,
        nativeHeight,
        baseScale: computedBaseScale,
      };

      modelCacheByPath.set(path, entry);
      activeModelCache = entry;
      renderAnimationButtons(clipNames);
      if (clipNames.length > 0) {
        playModelClip(currentClipName);
      }
      return entry;
    })
    .catch((err) => {
      modelPromiseByPath.delete(path);
      throw err;
    });

  modelPromiseByPath.set(path, promise);
  return promise;
}

function attachModelToRoot() {
  if (!activeModelCache || !modelRoot) return;
  if (activeModelCache.scene.parent !== modelRoot) {
    modelRoot.clear();
    modelRoot.add(activeModelCache.scene);
  }
}

// ---------- Step 1: MindAR .mind Scanner ----------

function applyTrackFocusAndExposure(stream) {
  const [track] = stream.getVideoTracks();
  if (
    !track ||
    typeof track.getCapabilities !== "function" ||
    typeof track.applyConstraints !== "function"
  ) {
    return;
  }
  try {
    const caps = track.getCapabilities();
    const advanced = [];
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
      advanced.push({ focusMode: "continuous" });
    }
    if (
      Array.isArray(caps.exposureMode) &&
      caps.exposureMode.includes("continuous")
    ) {
      advanced.push({ exposureMode: "continuous" });
    }
    if (advanced.length > 0) {
      track.applyConstraints({ advanced }).catch(() => {});
    }
  } catch (_err) {
    // Ignore unsupported camera track capability queries.
  }
}

async function fetchSingleMindFile(mindPath) {
  const res = await fetch(mindPath, { cache: "default" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${mindPath}`);
  }
  const buf = await res.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    throw new Error(`Empty .mind file: ${mindPath}`);
  }
  return buf;
}

async function prepareMindTargets(mindModule) {
  await loadModelManifest();
  if (mergedTargetsCache) {
    return {
      buffer: mergedTargetsCache.buffer.slice(0),
      targets: mergedTargetsCache.targets,
    };
  }
  if (!mergedTargetsPromise) {
    mergedTargetsPromise = (async () => {
      const entries =
        manifestEntries.length > 0 ? manifestEntries : DEFAULT_MODEL_ENTRIES;
      const uniquePaths = [...new Set(entries.map((entry) => entry.mindPath))];
      const rawEntries = await Promise.all(
        uniquePaths.map(async (path) => [path, await fetchSingleMindFile(path)])
      );
      const rawByPath = new Map(rawEntries);

      const { Compiler } = mindModule;
      const decodeCompiler = new Compiler();
      const decodedByPath = new Map();
      for (const [path, buf] of rawByPath.entries()) {
        const parsed = decodeCompiler.importData(buf);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error(`No image targets found in ${path}`);
        }
        decodedByPath.set(path, parsed);
      }

      if (entries.length === 1 && uniquePaths.length === 1) {
        const onlyEntry = entries[0];
        const fileTargets = decodedByPath.get(onlyEntry.mindPath);
        if (
          onlyEntry.targetIndex < 0 ||
          onlyEntry.targetIndex >= fileTargets.length
        ) {
          throw new Error(
            `Target index ${onlyEntry.targetIndex} not found in ${onlyEntry.mindPath}`
          );
        }
        if (fileTargets.length === 1 && onlyEntry.targetIndex === 0) {
          mergedTargetsCache = {
            buffer: rawByPath.get(onlyEntry.mindPath),
            targets: [onlyEntry],
          };
          return mergedTargetsCache;
        }
      }

      const mergedDataList = [];
      const resolvedTargets = [];
      for (const entry of entries) {
        const fileTargets = decodedByPath.get(entry.mindPath);
        if (
          !fileTargets ||
          entry.targetIndex < 0 ||
          entry.targetIndex >= fileTargets.length
        ) {
          throw new Error(
            `Target index ${entry.targetIndex} not found in ${entry.mindPath} (${fileTargets ? fileTargets.length : 0} target(s) available)`
          );
        }
        mergedDataList.push(fileTargets[entry.targetIndex]);
        resolvedTargets.push(entry);
      }

      const mergeCompiler = new Compiler();
      mergeCompiler.data = mergedDataList;
      const exported = mergeCompiler.exportData();
      const mergedBuffer = exported.buffer.slice(
        exported.byteOffset,
        exported.byteOffset + exported.byteLength
      );
      mergedTargetsCache = {
        buffer: mergedBuffer,
        targets: resolvedTargets,
      };
      return mergedTargetsCache;
    })().catch((err) => {
      mergedTargetsPromise = null;
      throw err;
    });
  }

  const result = await mergedTargetsPromise;
  return {
    buffer: result.buffer.slice(0),
    targets: result.targets,
  };
}

function loadMindARModule() {
  if (!mindModulePromise) {
    mindModulePromise = import("mindar-image");
  }
  return mindModulePromise;
}

function stopMindARScanner() {
  scannerActive = false;

  if (mindController) {
    try {
      mindController.stopProcessVideo();
      mindController.dispose();
    } catch (_err) {
      // Ignore controller dispose errors.
    }
    mindController = null;
  }

  if (scannerStream) {
    scannerStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch (_err) {
        // Ignore track stop errors.
      }
    });
    scannerStream = null;
  }

  if (scannerVideo.srcObject) {
    const tracks = scannerVideo.srcObject.getTracks?.() || [];
    tracks.forEach((t) => {
      try {
        t.stop();
      } catch (_err) {
        // Ignore cleanup errors.
      }
    });
    scannerVideo.srcObject = null;
  }
}

function showScannerError(title, detail) {
  stopMindARScanner();
  scannerReticle.hidden = true;
  detectedSheet.hidden = true;
  scannerErrorTitle.textContent = title;
  scannerErrorDetail.textContent = detail;
  scannerErrorOverlay.hidden = false;
  setScannerStatus("error", "Unavailable");
}

function exitScannerToLanding() {
  scannerSessionId += 1;
  stopMindARScanner();
  scannerErrorOverlay.hidden = true;
  detectedSheet.hidden = true;
  scannerScreen.hidden = true;
  scannerScreen.setAttribute("aria-hidden", "true");
  landingScreen.hidden = false;
  forceChromiumReflowRecovery();
  startBtn.focus();
}

function handleTargetDetected(targetIndex, resolvedTargets) {
  if (!scannerActive) return;

  // Release MindAR camera immediately so ARCore/WebXR can claim the camera cleanly.
  stopMindARScanner();
  scannerReticle.hidden = true;
  scannerErrorOverlay.hidden = true;

  const targetConfig =
    (Array.isArray(resolvedTargets) && resolvedTargets[targetIndex]) ||
    manifestEntries[targetIndex];
  if (!targetConfig) {
    detectedBadge.textContent = `Target #${targetIndex}`;
    detectedTitle.textContent = "Unassigned image target";
    detectedDetail.textContent = `No 3D model is configured for target #${targetIndex} in ${MODELS_MANIFEST_PATH}.`;
    detectedPreviewImg.hidden = true;
    launchPlaneArBtn.disabled = true;
    launchPlaneArBtn.textContent = "No model assigned";
    detectedSheet.hidden = false;
    setScannerStatus("error", "Unknown target");
    return;
  }

  activeModelConfig = { ...targetConfig };
  const mindBasename = targetConfig.mindPath.split("/").pop();
  detectedBadge.textContent = `${mindBasename} · #${targetConfig.targetIndex}`;
  detectedTitle.textContent = targetConfig.name;

  if (targetConfig.imagePath) {
    detectedPreviewImg.alt = `${targetConfig.name} preview`;
    detectedPreviewImg.onload = () => {
      detectedPreviewImg.hidden = false;
    };
    detectedPreviewImg.onerror = () => {
      detectedPreviewImg.hidden = true;
    };
    detectedPreviewImg.hidden = false;
    detectedPreviewImg.src = targetConfig.imagePath;
  } else {
    detectedPreviewImg.hidden = true;
    detectedPreviewImg.removeAttribute("src");
  }

  detectedDetail.textContent = "Loading 3D model…";
  launchPlaneArBtn.disabled = true;
  launchPlaneArBtn.textContent = "Loading model…";
  detectedSheet.hidden = false;
  setScannerStatus("tracking", `${targetConfig.name} found`);

  const currentId = scannerSessionId;
  ensureModelLoaded(activeModelConfig)
    .then(() => {
      if (currentId !== scannerSessionId) return;
      detectedDetail.textContent =
        "Model ready. Tap below to detect a flat table or floor and place it.";
      launchPlaneArBtn.disabled = false;
      launchPlaneArBtn.textContent = "Place in AR";
      launchPlaneArBtn.focus();
    })
    .catch(() => {
      if (currentId !== scannerSessionId) return;
      detectedDetail.textContent = `Could not load ${activeModelConfig.modelPath}. Check your connection and try scanning again.`;
      launchPlaneArBtn.disabled = true;
      launchPlaneArBtn.textContent = "Model failed to load";
    });
}

async function openRearCameraForScanner() {
  const cw = window.innerWidth || 360;
  const ch = window.innerHeight || 640;
  const isPortrait = ch >= cw;

  const hdConstraints = {
    audio: false,
    video: {
      facingMode: { ideal: "environment" },
      width: { ideal: isPortrait ? 960 : 1280 },
      height: { ideal: isPortrait ? 1280 : 960 },
      aspectRatio: { ideal: cw / ch },
      frameRate: { ideal: 30, max: 60 },
    },
  };

  try {
    return await navigator.mediaDevices.getUserMedia(hdConstraints);
  } catch (err) {
    if (
      err &&
      (err.name === "OverconstrainedError" ||
        err.name === "ConstraintNotSatisfiedError")
    ) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "environment" },
      });
    }
    throw err;
  }
}

async function diagnoseScannerCameraError(err) {
  if (!window.isSecureContext) {
    return {
      title: "HTTPS required",
      detail:
        "Camera access requires HTTPS. Open the deployed HTTPS GitHub Pages URL on Android Chrome.",
    };
  }
  if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
    return {
      title: "Camera permission blocked",
      detail:
        "Allow Camera access in your browser site settings and tap Try again.",
    };
  }
  if (navigator.permissions && typeof navigator.permissions.query === "function") {
    try {
      const perm = await navigator.permissions.query({ name: "camera" });
      if (perm.state === "denied") {
        return {
          title: "Camera permission blocked",
          detail:
            "Camera access is blocked for this site. Allow Camera in Chrome site settings and tap Try again.",
        };
      }
    } catch (_permErr) {
      // Ignore unsupported permission query.
    }
  }
  return {
    title: "Unable to start scanner",
    detail:
      "Grant rear camera permission when prompted and ensure no other app is using the camera.",
  };
}

async function startMindARScanner() {
  const mySessionId = ++scannerSessionId;
  stopMindARScanner();

  landingScreen.hidden = true;
  arHud.hidden = true;
  arCanvasHost.hidden = true;
  scannerScreen.hidden = false;
  scannerScreen.setAttribute("aria-hidden", "false");
  scannerErrorOverlay.hidden = true;
  detectedSheet.hidden = true;
  scannerReticle.hidden = false;
  scannerCaption.textContent = "Point your camera at the target image";
  setScannerStatus("scanning", "Starting camera…");

  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    const { title, detail } = await diagnoseScannerCameraError(null);
    showScannerError(title, detail);
    return;
  }

  let stream;
  try {
    stream = await openRearCameraForScanner();
  } catch (err) {
    if (mySessionId !== scannerSessionId) return;
    const { title, detail } = await diagnoseScannerCameraError(err);
    showScannerError(title, detail);
    return;
  }

  if (mySessionId !== scannerSessionId) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }

  scannerStream = stream;
  applyTrackFocusAndExposure(stream);
  scannerVideo.srcObject = stream;

  await new Promise((resolve) => {
    if (scannerVideo.readyState >= 1 && scannerVideo.videoWidth > 0) {
      resolve();
    } else {
      scannerVideo.addEventListener("loadedmetadata", resolve, { once: true });
    }
  });

  if (mySessionId !== scannerSessionId) return;

  scannerVideo.width = scannerVideo.videoWidth;
  scannerVideo.height = scannerVideo.videoHeight;
  await scannerVideo.play().catch(() => {});

  setScannerStatus("scanning", "Loading image recognizer…");

  let mindModule;
  let preparedTargets;
  try {
    mindModule = await loadMindARModule();
    preparedTargets = await prepareMindTargets(mindModule);
  } catch (err) {
    if (mySessionId !== scannerSessionId) return;
    showScannerError(
      "Scanner assets failed to load",
      err?.message
        ? `${err.message}. Check your .mind files in ${MODELS_MANIFEST_PATH} and tap Try again.`
        : "Could not load .mind targets or MindAR recognizer. Check your connection and tap Try again."
    );
    return;
  }

  if (mySessionId !== scannerSessionId) return;

  const { Controller } = mindModule;
  const resolvedTargets = preparedTargets.targets;
  scannerActive = true;

  let detected = false;
  mindController = new Controller({
    inputWidth: scannerVideo.videoWidth,
    inputHeight: scannerVideo.videoHeight,
    maxTrack: 1,
    warmupTolerance: 2,
    missTolerance: 10,
    onUpdate: (data) => {
      if (!scannerActive || detected || mySessionId !== scannerSessionId) return;
      if (data.type === "updateMatrix" && data.worldMatrix !== null) {
        detected = true;
        handleTargetDetected(data.targetIndex, resolvedTargets);
      }
    },
  });

  mindController.addImageTargetsFromBuffer(preparedTargets.buffer);
  await mindController.dummyRun(scannerVideo);

  if (!scannerActive || mySessionId !== scannerSessionId) return;

  setScannerStatus("scanning", "Scanning image target…");
  mindController.processVideo(scannerVideo);

  const onVideoResize = () => {
    if (!scannerActive || mySessionId !== scannerSessionId || !mindController) return;
    if (
      scannerVideo.videoWidth &&
      scannerVideo.videoHeight &&
      (scannerVideo.videoWidth !== mindController.inputWidth ||
        scannerVideo.videoHeight !== mindController.inputHeight)
    ) {
      scannerVideo.removeEventListener("resize", onVideoResize);
      startMindARScanner();
    }
  };
  scannerVideo.addEventListener("resize", onVideoResize);
}

// ---------- Step 2: WebXR Plane-Based AR ----------

function createReticle() {
  const group = new THREE.Group();

  const ringGeo = new THREE.RingGeometry(0.12, 0.155, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe28b3b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  group.add(new THREE.Mesh(ringGeo, ringMat));

  const dotGeo = new THREE.CircleGeometry(0.028, 32);
  dotGeo.rotateX(-Math.PI / 2);
  const dotMat = new THREE.MeshBasicMaterial({
    color: 0xf4efea,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
  });
  reticleDot = new THREE.Mesh(dotGeo, dotMat);
  reticleDot.position.y = 0.001;
  group.add(reticleDot);

  const tickGeo = new THREE.PlaneGeometry(0.014, 0.042);
  tickGeo.rotateX(-Math.PI / 2);
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xe28b3b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const offsets = [
    [0, 0.185, 0],
    [0, -0.185, 0],
    [0.185, 0, Math.PI / 2],
    [-0.185, 0, Math.PI / 2],
  ];
  offsets.forEach(([x, z, rotY]) => {
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(x, 0.001, z);
    tick.rotation.y = rotY;
    group.add(tick);
  });

  group.visible = false;
  return group;
}

function ensureThreeInitialized() {
  if (renderer) return;

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");

  arCanvasHost.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.02,
    30
  );

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x4a3a2f, 1.45);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff6ea, 2.1);
  keyLight.position.set(2, 4, 3);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xffd9b3, 1.05);
  fillLight.position.set(-2.5, 2, -2);
  scene.add(fillLight);

  reticle = createReticle();
  scene.add(reticle);

  anchorGroup = new THREE.Group();
  anchorGroup.visible = false;
  scene.add(anchorGroup);

  modelRoot = new THREE.Group();
  anchorGroup.add(modelRoot);

  window.addEventListener("resize", () => {
    if (!renderer || renderer.xr.isPresenting || arCanvasHost.hidden) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

function releaseAnchor() {
  anchorGeneration += 1;
  if (activeAnchor) {
    try {
      activeAnchor.delete();
    } catch (_err) {
      // Ignore anchor deletion errors.
    }
    activeAnchor = null;
  }
}

function getActiveXRCamera() {
  if (!renderer) return camera;
  if (renderer.xr.isPresenting) {
    const xrCam = renderer.xr.getCamera();
    const viewCam =
      xrCam.isArrayCamera && xrCam.cameras.length > 0 ? xrCam.cameras[0] : xrCam;
    viewCam.matrixWorld.copy(viewCam.matrix);
    return viewCam;
  }
  return camera;
}

function raycastHorizontalPlane(clientX, clientY, planeY, outVec) {
  const activeCam = getActiveXRCamera();
  ndcPointer.set(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1
  );
  raycaster.setFromCamera(ndcPointer, activeCam);
  dragPlane.set(UP, -planeY);
  const hit = raycaster.ray.intersectPlane(dragPlane, outVec);
  if (!hit) return false;

  camWorldPos.setFromMatrixPosition(activeCam.matrixWorld);
  offsetVec.subVectors(outVec, camWorldPos);
  offsetVec.y = 0;
  const dist = offsetVec.length();
  if (dist < DRAG_MIN_DIST_M) {
    if (dist > 0.001) {
      offsetVec.multiplyScalar(DRAG_MIN_DIST_M / dist);
      outVec.x = camWorldPos.x + offsetVec.x;
      outVec.z = camWorldPos.z + offsetVec.z;
    }
  } else if (dist > DRAG_MAX_DIST_M) {
    offsetVec.multiplyScalar(DRAG_MAX_DIST_M / dist);
    outVec.x = camWorldPos.x + offsetVec.x;
    outVec.z = camWorldPos.z + offsetVec.z;
  }

  return true;
}

async function createAnchorFromPlacement(frame, referenceSpace, hit, position) {
  const myGen = ++anchorGeneration;
  let newAnchor = null;

  try {
    if (hit && typeof hit.createAnchor === "function") {
      newAnchor = await hit.createAnchor();
    } else if (frame && typeof frame.createAnchor === "function") {
      const xf = new XRRigidTransform({
        x: position.x,
        y: position.y,
        z: position.z,
        w: 1,
      });
      newAnchor = await frame.createAnchor(xf, referenceSpace);
    }
  } catch (_err) {
    newAnchor = null;
  }

  if (!newAnchor) return;

  if (!isPlaced || !xrSession || isStoppingXr || myGen !== anchorGeneration) {
    try {
      newAnchor.delete();
    } catch (_err) {
      // Ignore stale anchor cleanup.
    }
    return;
  }

  if (activeAnchor && activeAnchor !== newAnchor) {
    try {
      activeAnchor.delete();
    } catch (_err) {
      // Ignore old anchor cleanup.
    }
  }
  activeAnchor = newAnchor;
}

function placeModelAtPosition(frame, referenceSpace, hit, worldPos) {
  if (!activeModelCache || !anchorGroup || !modelRoot) return;

  attachModelToRoot();

  const activeCam = getActiveXRCamera();
  camWorldPos.setFromMatrixPosition(activeCam.matrixWorld);
  const initialYaw = Math.atan2(
    camWorldPos.x - worldPos.x,
    camWorldPos.z - worldPos.z
  );

  baseScale = activeModelCache.baseScale;
  modelScale = baseScale;
  modelYaw = initialYaw;

  anchorGroup.position.copy(worldPos);
  anchorGroup.quaternion.identity();
  anchorGroup.visible = true;

  modelRoot.position.set(0, 0, 0);
  modelRoot.rotation.set(0, modelYaw, 0);
  modelRoot.scale.setScalar(modelScale);

  initialPlacement = {
    position: worldPos.clone(),
    yaw: initialYaw,
    scale: baseScale,
  };

  isPlaced = true;
  setInteractionMode("rotate");
  reticle.visible = false;
  surfaceHint.hidden = true;
  dragonControls.hidden = false;
  playModelClip(currentClipName);
  setXrStatus("tracking", `${activeModelConfig.name} anchored`);

  if (anchorsSupported) {
    createAnchorFromPlacement(frame, referenceSpace, hit, worldPos);
  }
}

function clearPlacementToScan() {
  releaseAnchor();
  isPlaced = false;
  isDragging = false;
  pendingPlacementTap = false;
  pendingReanchor = false;
  initialPlacement = null;
  activePointers.clear();
  twoFingerStart = null;
  tapCandidate = null;

  if (anchorGroup) {
    anchorGroup.visible = false;
  }
  if (reticle) {
    reticle.visible = false;
  }
  dragonControls.hidden = true;
  surfaceHint.hidden = false;
  surfaceHintText.textContent = "Move your phone slowly over a flat table or floor";
  setXrStatus("scanning", "Scanning surfaces…");
}

function resetPlacedModel() {
  if (!isPlaced || !initialPlacement || !anchorGroup || !modelRoot) return;

  modelScale = initialPlacement.scale;
  modelYaw = initialPlacement.yaw;
  anchorGroup.position.copy(initialPlacement.position);
  anchorGroup.quaternion.identity();
  anchorGroup.visible = true;

  modelRoot.rotation.set(0, modelYaw, 0);
  modelRoot.scale.setScalar(modelScale);
  setInteractionMode("rotate");

  if (anchorsSupported) {
    pendingReanchor = true;
  }
  setXrStatus("tracking", `${activeModelConfig.name} reset`);
}

function renderXRFrame(timestamp, frame) {
  if (document.hidden || !xrSession || isStoppingXr) return;

  const delta = Math.min(clock.getDelta(), 0.1);
  if (activeModelCache && isPlaced && anchorGroup && anchorGroup.visible) {
    activeModelCache.mixer.update(delta);
  }

  if (!frame || !renderer) return;

  const referenceSpace = renderer.xr.getReferenceSpace();
  if (!referenceSpace) {
    renderer.render(scene, camera);
    return;
  }

  const viewerPose = frame.getViewerPose(referenceSpace);
  if (!viewerPose) {
    setXrStatus("scanning", "Tracking paused — move phone slowly");
    renderer.render(scene, camera);
    return;
  }

  if (!isPlaced) {
    let validHit = null;
    let validHitPos = null;

    if (hitTestSource) {
      const results = frame.getHitTestResults(hitTestSource);
      for (let i = 0; i < results.length; i += 1) {
        const hit = results[i];
        const pose = hit.getPose(referenceSpace);
        if (!pose) continue;

        hitMatrix.fromArray(pose.transform.matrix);
        hitMatrix.decompose(tempPos, tempQuat, tempScale);
        surfaceNormal.set(0, 1, 0).applyQuaternion(tempQuat);

        if (surfaceNormal.y >= HORIZONTAL_NORMAL_MIN_Y) {
          validHit = hit;
          validHitPos = tempPos.clone();
          break;
        }
      }
    }

    if (validHit && validHitPos) {
      reticle.position.copy(validHitPos);
      reticle.quaternion.setFromUnitVectors(UP, surfaceNormal);
      reticle.visible = true;
      if (reticleDot) {
        const pulse = 1 + 0.14 * Math.sin(timestamp * 0.005);
        reticleDot.scale.set(pulse, 1, pulse);
      }
      lastValidHitPos = validHitPos;
      lastValidHitTime = timestamp;
      surfaceHintText.textContent = `Tap the ring to place ${activeModelConfig.name}`;
      setXrStatus("scanning", "Surface ready");
    } else {
      reticle.visible = false;
      surfaceHintText.textContent =
        "Move your phone slowly over a flat table or floor";
      setXrStatus("scanning", "Scanning surfaces…");
    }

    if (pendingPlacementTap) {
      pendingPlacementTap = false;
      if (validHit && validHitPos) {
        placeModelAtPosition(frame, referenceSpace, validHit, validHitPos);
      } else if (lastValidHitPos && timestamp - lastValidHitTime < 300) {
        placeModelAtPosition(frame, referenceSpace, null, lastValidHitPos);
      }
    }
  } else {
    reticle.visible = false;

    if (pendingReanchor && anchorsSupported) {
      pendingReanchor = false;
      createAnchorFromPlacement(
        frame,
        referenceSpace,
        null,
        anchorGroup.position.clone()
      );
    }

    if (activeAnchor && !isDragging) {
      const tracked = frame.trackedAnchors;
      if (tracked && !tracked.has(activeAnchor)) {
        anchorGroup.visible = false;
        setXrStatus("scanning", "Relocalizing anchor…");
      } else {
        const anchorPose = frame.getPose(activeAnchor.anchorSpace, referenceSpace);
        if (anchorPose) {
          anchorGroup.visible = true;
          anchorGroup.position.set(
            anchorPose.transform.position.x,
            anchorPose.transform.position.y,
            anchorPose.transform.position.z
          );
          anchorGroup.quaternion.identity();
          setXrStatus("tracking", `${activeModelConfig.name} anchored`);
        } else {
          anchorGroup.visible = false;
          setXrStatus("scanning", "Relocalizing anchor…");
        }
      }
    } else if (anchorGroup) {
      anchorGroup.visible = true;
      setXrStatus(
        "tracking",
        isDragging ? `Moving ${activeModelConfig.name}` : `${activeModelConfig.name} anchored`
      );
    }
  }

  renderer.render(scene, camera);
}

function enterXrUI() {
  landingScreen.hidden = true;
  scannerScreen.hidden = true;
  scannerScreen.setAttribute("aria-hidden", "true");
  arCanvasHost.hidden = false;
  arCanvasHost.setAttribute("aria-hidden", "false");
  arHud.hidden = false;
  arHud.setAttribute("aria-hidden", "false");
  errorOverlay.hidden = true;
  loadingOverlay.hidden = false;
  surfaceHint.hidden = true;
  dragonControls.hidden = true;
}

function exitXrUI({ openScanner = false } = {}) {
  loadingOverlay.hidden = true;
  errorOverlay.hidden = true;
  dragonControls.hidden = true;
  surfaceHint.hidden = true;
  arHud.hidden = true;
  arHud.setAttribute("aria-hidden", "true");
  arCanvasHost.hidden = true;
  arCanvasHost.setAttribute("aria-hidden", "true");

  if (openScanner) {
    startMindARScanner();
  } else {
    landingScreen.hidden = false;
    forceChromiumReflowRecovery();
    startBtn.focus();
  }
}

function showXrErrorModal(title, detail) {
  loadingOverlay.hidden = true;
  surfaceHint.hidden = true;
  dragonControls.hidden = true;
  errorTitle.textContent = title;
  errorDetail.textContent = detail;
  errorOverlay.hidden = false;
  setXrStatus("error", "Unavailable");
}

function cleanupSessionResources() {
  if (renderer) {
    renderer.setAnimationLoop(null);
  }
  if (hitTestSource) {
    try {
      hitTestSource.cancel();
    } catch (_err) {
      // Ignore hit-test cancel errors.
    }
    hitTestSource = null;
  }
  releaseAnchor();
  isPlaced = false;
  isDragging = false;
  interactionMode = "rotate";
  pendingPlacementTap = false;
  pendingReanchor = false;
  lastValidHitPos = null;
  activePointers.clear();
  twoFingerStart = null;
  tapCandidate = null;
  if (anchorGroup) {
    anchorGroup.visible = false;
  }
  if (reticle) {
    reticle.visible = false;
  }
}

function resetRendererAfterXR() {
  if (!renderer) return;
  renderer.xr.enabled = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.clear();
}

function onXrSessionEnded() {
  if (xrSession) {
    xrSession.removeEventListener("end", onXrSessionEnded);
    xrSession = null;
  }
  cleanupSessionResources();
  resetRendererAfterXR();
  isStoppingXr = false;
  if (errorOverlay.hidden) {
    exitXrUI();
  }
}

async function stopXR({ openScanner = false } = {}) {
  if (isStoppingXr) return;
  isStoppingXr = true;
  cancelXrRequested = true;

  cleanupSessionResources();

  if (xrSession) {
    const session = xrSession;
    xrSession = null;
    session.removeEventListener("end", onXrSessionEnded);
    try {
      await Promise.race([
        session.end(),
        new Promise((resolve) => window.setTimeout(resolve, SESSION_END_TIMEOUT_MS)),
      ]);
    } catch (_err) {
      // Ignore session end errors.
    }
  }

  resetRendererAfterXR();
  isStoppingXr = false;
  exitXrUI({ openScanner });
}

function describeXrError(err) {
  if (!window.isSecureContext) {
    return {
      title: "HTTPS required",
      detail:
        "WebXR camera access requires HTTPS. Open the deployed HTTPS GitHub Pages URL in Google Chrome on Android.",
    };
  }
  if (err && err.name === "NotAllowedError") {
    return {
      title: "AR permission required",
      detail:
        "Camera or AR access was denied. Allow Camera permission in Chrome site settings and tap Try again.",
    };
  }
  if (err && err.name === "NotReadableError") {
    return {
      title: "Camera still busy",
      detail:
        "The camera is still finishing handoff from the image scanner. Wait a moment and tap Try again.",
    };
  }
  if (err && err.name === "NotSupportedError") {
    return {
      title: "Plane-based AR unsupported",
      detail:
        "This device or browser does not support WebXR hit-test plane detection. Use Google Chrome on an ARCore-enabled Android device with Google Play Services for AR installed.",
    };
  }
  return {
    title: "Unable to start WebXR AR",
    detail:
      "Could not initialize an immersive WebXR session. Make sure Google Play Services for AR is up to date and no other app is using the camera.",
  };
}

async function onXrSessionStarted(session) {
  if (cancelXrRequested || isStoppingXr) {
    try {
      await session.end();
    } catch (_err) {
      // Ignore cancel cleanup errors.
    }
    return;
  }

  xrSession = session;
  session.addEventListener("end", onXrSessionEnded);

  ensureThreeInitialized();
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  await renderer.xr.setSession(session);

  const enabledFeatures = session.enabledFeatures || [];
  anchorsSupported =
    enabledFeatures.includes("anchors") ||
    typeof XRAnchor !== "undefined";
  hasDomOverlay = Boolean(session.domOverlayState);

  const viewerSpace = await session.requestReferenceSpace("viewer");
  hitTestSource = await session.requestHitTestSource({ space: viewerSpace });

  if (!hasDomOverlay) {
    session.addEventListener("select", () => {
      if (!isPlaced && reticle && reticle.visible) {
        pendingPlacementTap = true;
      }
    });
  }

  await ensureModelLoaded(activeModelConfig);
  if (cancelXrRequested || isStoppingXr || xrSession !== session) return;

  attachModelToRoot();
  clock.getDelta();

  loadingOverlay.hidden = true;
  surfaceHint.hidden = false;
  dragonControls.hidden = true;
  setXrStatus("scanning", "Scanning surfaces…");

  renderer.setAnimationLoop(renderXRFrame);
}

function launchPlaneARSession() {
  if (xrSession || isStoppingXr) return;

  stopMindARScanner();

  if (activeModelConfig.error) {
    enterXrUI();
    showXrErrorModal("Invalid QR model link", activeModelConfig.error);
    return;
  }

  if (!window.isSecureContext || !("xr" in navigator)) {
    enterXrUI();
    const { title, detail } = describeXrError({ name: "NotSupportedError" });
    showXrErrorModal(title, detail);
    return;
  }

  cancelXrRequested = false;
  enterXrUI();
  loadingTitle.textContent = "Starting WebXR";
  loadingDetail.textContent =
    "Allow AR services when prompted to scan horizontal surfaces.";
  setXrStatus("scanning", "Starting AR…");

  const modelPromise = ensureModelLoaded(activeModelConfig).catch(() => null);

  navigator.xr
    .requestSession("immersive-ar", {
      requiredFeatures: ["hit-test"],
      optionalFeatures: ["anchors", "dom-overlay", "local-floor"],
      domOverlay: { root: arHud },
    })
    .then(async (session) => {
      const loaded = await modelPromise;
      if (!loaded) {
        try {
          await session.end();
        } catch (_err) {
          // Ignore close error.
        }
        if (!cancelXrRequested) {
          enterXrUI();
          showXrErrorModal(
            "3D model failed to load",
            `Could not load ${activeModelConfig.modelPath}. Check your connection and tap Try again.`
          );
        }
        return;
      }
      await onXrSessionStarted(session);
    })
    .catch((err) => {
      if (cancelXrRequested) return;
      const { title, detail } = describeXrError(err);
      showXrErrorModal(title, detail);
    });
}

// ---------- Gesture Handling inside WebXR ----------

function initTwoFingerPinch() {
  const pts = Array.from(activePointers.values());
  if (pts.length !== 2) return;
  const dx = pts[1].x - pts[0].x;
  const dy = pts[1].y - pts[0].y;
  twoFingerStart = {
    dist: Math.max(Math.hypot(dx, dy), 12),
    scale: modelScale,
  };
  isDragging = false;
}

function setupGestures() {
  arHud.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });

  arHud.addEventListener("pointerdown", (event) => {
    if (!xrSession || isStoppingXr || !loadingOverlay.hidden || !errorOverlay.hidden) {
      return;
    }
    if (event.target.closest(".hud-interactive")) return;

    try {
      arHud.setPointerCapture(event.pointerId);
    } catch (_err) {
      // Ignore pointer capture errors.
    }

    activePointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (!isPlaced) {
      if (activePointers.size === 1) {
        tapCandidate = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          time: performance.now(),
          reticleWasVisible: Boolean(reticle && reticle.visible),
        };
      } else {
        tapCandidate = null;
      }
      return;
    }

    if (activePointers.size === 1) {
      if (interactionMode === "rotate") {
        lastRotateX = event.clientX;
      } else if (anchorGroup) {
        const hitPlane = raycastHorizontalPlane(
          event.clientX,
          event.clientY,
          anchorGroup.position.y,
          dragHitPoint
        );
        if (hitPlane) {
          dragOffset.subVectors(anchorGroup.position, dragHitPoint);
          dragOffset.y = 0;
          isDragging = true;
          dragMoved = false;
        }
      }
    } else if (activePointers.size === 2) {
      initTwoFingerPinch();
    }
  });

  arHud.addEventListener("pointermove", (event) => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (!isPlaced) {
      if (
        tapCandidate &&
        tapCandidate.pointerId === event.pointerId &&
        Math.hypot(
          event.clientX - tapCandidate.x,
          event.clientY - tapCandidate.y
        ) > TAP_MAX_MOVE_PX
      ) {
        tapCandidate = null;
      }
      return;
    }

    if (activePointers.size === 1 && modelRoot) {
      if (interactionMode === "rotate") {
        const deltaX = event.clientX - lastRotateX;
        lastRotateX = event.clientX;
        modelYaw += deltaX * ROTATE_RAD_PER_PX;
        modelRoot.rotation.y = modelYaw;
      } else if (isDragging && anchorGroup) {
        const hitPlane = raycastHorizontalPlane(
          event.clientX,
          event.clientY,
          anchorGroup.position.y,
          dragHitPoint
        );
        if (hitPlane) {
          anchorGroup.position.x = dragHitPoint.x + dragOffset.x;
          anchorGroup.position.z = dragHitPoint.z + dragOffset.z;
          dragMoved = true;
        }
      }
    } else if (activePointers.size === 2 && twoFingerStart && modelRoot) {
      const pts = Array.from(activePointers.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const dist = Math.max(Math.hypot(dx, dy), 12);

      const nextScale = clamp(
        twoFingerStart.scale * (dist / twoFingerStart.dist),
        baseScale * MIN_SCALE_FACTOR,
        baseScale * MAX_SCALE_FACTOR
      );
      modelScale = nextScale;
      modelRoot.scale.setScalar(modelScale);
    }
  });

  const handlePointerEnd = (event) => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.delete(event.pointerId);
    try {
      if (arHud.hasPointerCapture(event.pointerId)) {
        arHud.releasePointerCapture(event.pointerId);
      }
    } catch (_err) {
      // Ignore capture release errors.
    }

    if (!isPlaced) {
      if (
        tapCandidate &&
        tapCandidate.pointerId === event.pointerId &&
        tapCandidate.reticleWasVisible &&
        performance.now() - tapCandidate.time <= TAP_MAX_DURATION_MS &&
        Math.hypot(
          event.clientX - tapCandidate.x,
          event.clientY - tapCandidate.y
        ) <= TAP_MAX_MOVE_PX
      ) {
        pendingPlacementTap = true;
      }
      tapCandidate = null;
      return;
    }

    if (isDragging && dragMoved && anchorsSupported) {
      pendingReanchor = true;
    }
    if (activePointers.size < 2) {
      twoFingerStart = null;
    }
    if (activePointers.size === 0) {
      isDragging = false;
      dragMoved = false;
    } else if (activePointers.size === 1) {
      const [remaining] = Array.from(activePointers.values());
      if (interactionMode === "rotate") {
        lastRotateX = remaining.x;
      } else if (anchorGroup) {
        const hitPlane = raycastHorizontalPlane(
          remaining.x,
          remaining.y,
          anchorGroup.position.y,
          dragHitPoint
        );
        if (hitPlane) {
          dragOffset.subVectors(anchorGroup.position, dragHitPoint);
          dragOffset.y = 0;
          isDragging = true;
          dragMoved = false;
        }
      }
    }
  };

  arHud.addEventListener("pointerup", handlePointerEnd);
  arHud.addEventListener("pointercancel", handlePointerEnd);
}

// ---------- Wiring & Startup Checks ----------

function startWorkflow() {
  if (queryOverrideConfig) {
    activeModelConfig = { ...queryOverrideConfig };
    launchPlaneARSession();
  } else {
    startMindARScanner();
  }
}

function setupControls() {
  startBtn.addEventListener("click", startWorkflow);

  // Step 1 scanner controls
  stopScannerBtn.addEventListener("click", exitScannerToLanding);
  rescanBtn.addEventListener("click", startMindARScanner);
  launchPlaneArBtn.addEventListener("click", launchPlaneARSession);
  scannerRetryBtn.addEventListener("click", startMindARScanner);
  scannerBackBtn.addEventListener("click", exitScannerToLanding);

  // Step 2 WebXR controls
  modeRotateBtn.addEventListener("click", () => setInteractionMode("rotate"));
  modeMoveBtn.addEventListener("click", () => setInteractionMode("move"));
  resetBtn.addEventListener("click", resetPlacedModel);
  repositionBtn.addEventListener("click", clearPlacementToScan);

  rescanFromXrBtn.addEventListener("click", () => stopXR({ openScanner: true }));
  stopBtn.addEventListener("click", () => stopXR({ openScanner: false }));
  cancelStartBtn.addEventListener("click", () => stopXR({ openScanner: false }));
  backBtn.addEventListener("click", () => stopXR({ openScanner: false }));
  retryBtn.addEventListener("click", launchPlaneARSession);
}

async function checkBrowserCapabilities() {
  if (queryOverrideConfig && queryOverrideConfig.error) {
    contextWarning.textContent = queryOverrideConfig.error;
    contextWarning.hidden = false;
    startBtn.textContent = "Invalid QR link";
    startBtn.disabled = true;
    return;
  }

  if (!window.isSecureContext) {
    contextWarning.textContent =
      "WebAR requires HTTPS. Open this page via your HTTPS GitHub Pages link on Android Chrome.";
    contextWarning.hidden = false;
    startBtn.textContent = "HTTPS required";
    startBtn.disabled = true;
    return;
  }

  if (!("xr" in navigator) || typeof navigator.xr.isSessionSupported !== "function") {
    contextWarning.textContent =
      "WebXR is not available in this browser. Open this link in Google Chrome on an ARCore-supported Android phone.";
    contextWarning.hidden = false;
    startBtn.textContent = "WebXR unsupported";
    startBtn.disabled = true;
    return;
  }

  try {
    const supported = await navigator.xr.isSessionSupported("immersive-ar");
    if (!supported) {
      contextWarning.textContent =
        "Immersive WebXR AR is not supported on this device or browser. Use Google Chrome on an ARCore-enabled Android device with Google Play Services for AR.";
      contextWarning.hidden = false;
      startBtn.textContent = "AR not supported";
      startBtn.disabled = true;
      return;
    }

    startBtn.disabled = false;
    startBtn.textContent = "Start AR";

    // Preload MindAR + .mind targets (and query model if specified) quietly in background.
    loadMindARModule()
      .then((mod) => prepareMindTargets(mod))
      .catch(() => {});
    if (queryOverrideConfig) {
      ensureModelLoaded(queryOverrideConfig).catch(() => {});
    }
  } catch (_err) {
    contextWarning.textContent =
      "Could not verify WebXR support in this browser. Open this link in Google Chrome on Android.";
    contextWarning.hidden = false;
    startBtn.textContent = "AR unavailable";
    startBtn.disabled = true;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  applyLandingMetadata();
  setupControls();
  setupGestures();
  await loadModelManifest();
  queryOverrideConfig = resolveModelOverrideFromQuery();
  applyLandingMetadata();
  await checkBrowserCapabilities();
});
