import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const DEFAULT_MODEL_ID = "fire-dragon";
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
 * Registry of named models for QR-code entry links (e.g. ?model=fire-dragon).
 * Additional models & preview images can be registered here or passed via safe
 * relative query params (?model=./assets/item.glb&image=./assets/item.png&name=Item).
 */
const MODEL_CATALOG = {
  "fire-dragon": {
    id: "fire-dragon",
    name: "Fire Dragon",
    description:
      "Scan a table, desk, or floor with your camera, then tap the surface ring to anchor the animated 3D dragon in place.",
    credit: "Fire Dragon model by vinish.dev (CC BY 4.0).",
    modelPath: "./assets/fire-dragon.glb",
    imagePath: null,
    targetHeight: 0.45,
  },
};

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

// DOM references
const landingScreen = document.getElementById("landing-screen");
const brandTitle = document.getElementById("brand-title");
const modelPreviewImg = document.getElementById("model-preview-img");
const defaultEmblem = document.getElementById("default-emblem");
const heroTitle = document.getElementById("hero-title");
const heroCopy = document.getElementById("hero-copy");
const contextWarning = document.getElementById("context-warning");
const startBtn = document.getElementById("start-ar-btn");
const permissionNote = document.getElementById("permission-note");
const arCanvasHost = document.getElementById("ar-canvas-host");

const arHud = document.getElementById("ar-hud");
const statusPill = document.getElementById("status-pill");
const statusText = document.getElementById("status-text");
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

let activeModelConfig = { ...MODEL_CATALOG[DEFAULT_MODEL_ID], error: null };

// Cached GLB asset state (loaded once per model URL, reused across sessions)
let modelLoadPromise = null;
let loadedModelKey = null;
let modelAssetCache = null; // { scene, mixer, actions, activeAction, clipNames, nativeHeight, baseScale }

// Three.js & WebXR runtime state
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
let cancelRequested = false;
let isStopping = false;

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
let initialPlacement = null; // { position: THREE.Vector3, yaw: number, scale: number }

const clock = new THREE.Clock();

// Gesture tracking state
const activePointers = new Map();
let tapCandidate = null;
let lastRotateX = 0;
let dragOffset = new THREE.Vector3();
let dragMoved = false;
let twoFingerStart = null; // { dist, scale }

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
  const normalized = trimmed.startsWith("./") || trimmed.startsWith("/")
    ? trimmed.replace(/^\/+/, "./")
    : `./${trimmed}`;
  const lower = normalized.split("?")[0].toLowerCase();
  if (!allowedExtensions.some((ext) => lower.endsWith(ext))) {
    return null;
  }
  return normalized;
}

function resolveModelFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const modelParam = params.get("model");
  const imageParam = params.get("image");
  const nameParam = params.get("name");
  const heightParam = params.get("height");

  let config = { ...MODEL_CATALOG[DEFAULT_MODEL_ID], error: null };

  if (modelParam) {
    const trimmed = modelParam.trim();
    if (MODEL_CATALOG[trimmed]) {
      config = { ...MODEL_CATALOG[trimmed], error: null };
    } else {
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
            "Scan a table, desk, or floor with your camera, then tap the surface ring to anchor this 3D model in place.",
          credit: null,
          modelPath: safeModelPath,
          imagePath: null,
          targetHeight: DEFAULT_TARGET_HEIGHT_M,
          error: null,
        };
      } else {
        config.error = `Unknown or invalid model parameter "${trimmed}" in QR link.`;
      }
    }
  }

  if (nameParam && nameParam.trim()) {
    config.name = nameParam.trim().slice(0, 60);
  }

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

  if (heightParam) {
    const parsedHeight = parseFloat(heightParam);
    if (Number.isFinite(parsedHeight) && parsedHeight >= 0.1 && parsedHeight <= 3.0) {
      config.targetHeight = parsedHeight;
    }
  }

  return config;
}

function applyLandingModelMetadata() {
  const { name, description, credit, imagePath } = activeModelConfig;
  document.title = `${name} AR`;
  brandTitle.textContent = `${name} AR`;
  heroTitle.textContent = `Place ${name} in your world`;
  heroCopy.textContent = description;

  const baseNote =
    "No printed marker required. Requires Google Chrome with WebXR & ARCore on Android over HTTPS.";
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

function setStatus(status, label) {
  statusPill.dataset.status = status;
  statusText.textContent = label;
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
  if (!modelAssetCache) return;
  const { actions, activeAction, clipNames } = modelAssetCache;
  if (!clipNames.length) return;
  const next = actions[clipName] || actions.Idle || Object.values(actions)[0];
  if (!next || next === activeAction) return;

  next.reset().play();
  if (activeAction) {
    activeAction.crossFadeTo(next, 0.28, false);
  }
  modelAssetCache.activeAction = next;
}

async function ensureModelLoaded() {
  const path = activeModelConfig.modelPath;
  if (modelAssetCache && loadedModelKey === path) return modelAssetCache;
  if (modelLoadPromise && loadedModelKey === path) return modelLoadPromise;

  loadedModelKey = path;
  const loader = new GLTFLoader();
  modelLoadPromise = loader
    .loadAsync(path)
    .then((gltf) => {
      const modelScene = gltf.scene || gltf.scenes[0];
      modelScene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(modelScene);
      const size = new THREE.Vector3();
      box.getSize(size);

      // Ground model cleanly at Y=0 if its base sits slightly above/below zero.
      if (Math.abs(box.min.y) > 0.005) {
        modelScene.position.y -= box.min.y;
      }

      const nativeHeight = size.y > 0.05 ? size.y : 1.0;
      baseScale = (activeModelConfig.targetHeight || DEFAULT_TARGET_HEIGHT_M) / nativeHeight;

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

      modelAssetCache = {
        scene: modelScene,
        mixer,
        actions,
        activeAction: null,
        clipNames,
        nativeHeight,
        baseScale,
      };

      renderAnimationButtons(clipNames);
      if (clipNames.length > 0) {
        playModelClip(currentClipName);
      }
      return modelAssetCache;
    })
    .catch((err) => {
      modelLoadPromise = null;
      loadedModelKey = null;
      throw err;
    });

  return modelLoadPromise;
}

function attachModelToRoot() {
  if (!modelAssetCache || !modelRoot) return;
  if (modelAssetCache.scene.parent !== modelRoot) {
    modelRoot.clear();
    modelRoot.add(modelAssetCache.scene);
  }
}

function releaseAnchor() {
  anchorGeneration += 1;
  if (activeAnchor) {
    try {
      activeAnchor.delete();
    } catch (_err) {
      // Ignore anchor deletion errors during cleanup.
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

  if (!isPlaced || !xrSession || isStopping || myGen !== anchorGeneration) {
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
  if (!modelAssetCache || !anchorGroup || !modelRoot) return;

  attachModelToRoot();

  const activeCam = getActiveXRCamera();
  camWorldPos.setFromMatrixPosition(activeCam.matrixWorld);
  const initialYaw = Math.atan2(
    camWorldPos.x - worldPos.x,
    camWorldPos.z - worldPos.z
  );

  baseScale = modelAssetCache.baseScale;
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
  setStatus("tracking", `${activeModelConfig.name} anchored`);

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
  setStatus("scanning", "Scanning surfaces…");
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
  setStatus("tracking", `${activeModelConfig.name} reset`);
}

function renderXRFrame(timestamp, frame) {
  if (document.hidden || !xrSession || isStopping) return;

  const delta = Math.min(clock.getDelta(), 0.1);
  if (modelAssetCache && isPlaced && anchorGroup && anchorGroup.visible) {
    modelAssetCache.mixer.update(delta);
  }

  if (!frame || !renderer) return;

  const referenceSpace = renderer.xr.getReferenceSpace();
  if (!referenceSpace) {
    renderer.render(scene, camera);
    return;
  }

  const viewerPose = frame.getViewerPose(referenceSpace);
  if (!viewerPose) {
    // Preserve placed model and anchor during temporary tracking loss.
    setStatus("scanning", "Tracking paused — move phone slowly");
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

        // Accept upward horizontal surfaces (tables, desks, floors); reject walls & ceilings.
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
      setStatus("scanning", "Surface ready");
    } else {
      reticle.visible = false;
      surfaceHintText.textContent =
        "Move your phone slowly over a flat table or floor";
      setStatus("scanning", "Scanning surfaces…");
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
        // Keep anchor intact while temporarily outside ARCore tracking.
        anchorGroup.visible = false;
        setStatus("scanning", "Relocalizing anchor…");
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
          setStatus("tracking", `${activeModelConfig.name} anchored`);
        } else {
          anchorGroup.visible = false;
          setStatus("scanning", "Relocalizing anchor…");
        }
      }
    } else if (anchorGroup) {
      anchorGroup.visible = true;
      setStatus(
        "tracking",
        isDragging ? `Moving ${activeModelConfig.name}` : `${activeModelConfig.name} anchored`
      );
    }
  }

  renderer.render(scene, camera);
}

function enterArUI() {
  landingScreen.hidden = true;
  arCanvasHost.hidden = false;
  arCanvasHost.setAttribute("aria-hidden", "false");
  arHud.hidden = false;
  arHud.setAttribute("aria-hidden", "false");
  errorOverlay.hidden = true;
  loadingOverlay.hidden = false;
  surfaceHint.hidden = true;
  dragonControls.hidden = true;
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

function exitArUI() {
  loadingOverlay.hidden = true;
  errorOverlay.hidden = true;
  dragonControls.hidden = true;
  surfaceHint.hidden = true;
  arHud.hidden = true;
  arHud.setAttribute("aria-hidden", "true");
  arCanvasHost.hidden = true;
  arCanvasHost.setAttribute("aria-hidden", "true");
  landingScreen.hidden = false;
  forceChromiumReflowRecovery();
  startBtn.focus();
}

function showErrorModal(title, detail) {
  loadingOverlay.hidden = true;
  surfaceHint.hidden = true;
  dragonControls.hidden = true;
  errorTitle.textContent = title;
  errorDetail.textContent = detail;
  errorOverlay.hidden = false;
  setStatus("error", "Unavailable");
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

function onSessionEnded() {
  if (xrSession) {
    xrSession.removeEventListener("end", onSessionEnded);
    xrSession = null;
  }
  cleanupSessionResources();
  resetRendererAfterXR();
  isStopping = false;
  if (errorOverlay.hidden) {
    exitArUI();
  }
}

async function stopAR() {
  if (isStopping) return;
  isStopping = true;
  cancelRequested = true;

  // Cancel XR hit-tests and anchors before ending session so Android Chrome tears down cleanly.
  cleanupSessionResources();

  if (xrSession) {
    const session = xrSession;
    xrSession = null;
    session.removeEventListener("end", onSessionEnded);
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
  isStopping = false;
  exitArUI();
}

function describeSessionError(err) {
  if (!window.isSecureContext) {
    return {
      title: "HTTPS required",
      detail:
        "WebXR camera access requires HTTPS. Open the deployed HTTPS GitHub Pages URL in Google Chrome on Android.",
    };
  }
  if (err && err.name === "NotAllowedError") {
    return {
      title: "Camera permission required",
      detail:
        "Camera or AR access was denied. Allow Camera permission in Chrome site settings and tap Try again.",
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

async function onSessionStarted(session) {
  if (cancelRequested || isStopping) {
    try {
      await session.end();
    } catch (_err) {
      // Ignore cancel cleanup errors.
    }
    return;
  }

  xrSession = session;
  session.addEventListener("end", onSessionEnded);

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

  if (!modelAssetCache) {
    loadingTitle.textContent = `Loading ${activeModelConfig.name}`;
    loadingDetail.textContent =
      "Preparing the 3D model for horizontal surface placement…";
  }

  await ensureModelLoaded();
  if (cancelRequested || isStopping || xrSession !== session) return;

  attachModelToRoot();
  clock.getDelta();

  loadingOverlay.hidden = true;
  surfaceHint.hidden = false;
  dragonControls.hidden = true;
  setStatus("scanning", "Scanning surfaces…");

  renderer.setAnimationLoop(renderXRFrame);
}

function startAR() {
  if (xrSession || isStopping) return;

  if (activeModelConfig.error) {
    enterArUI();
    showErrorModal("Invalid QR model link", activeModelConfig.error);
    return;
  }

  if (!window.isSecureContext || !("xr" in navigator)) {
    enterArUI();
    const { title, detail } = describeSessionError({ name: "NotSupportedError" });
    showErrorModal(title, detail);
    return;
  }

  cancelRequested = false;
  enterArUI();
  loadingTitle.textContent = "Starting WebXR";
  loadingDetail.textContent =
    "Allow camera access and AR services when prompted.";
  setStatus("scanning", "Starting AR…");

  const modelPromise = ensureModelLoaded().catch(() => null);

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
        if (!cancelRequested) {
          enterArUI();
          showErrorModal(
            "3D model failed to load",
            `Could not load ${activeModelConfig.modelPath}. Check your connection and tap Try again.`
          );
        }
        return;
      }
      await onSessionStarted(session);
    })
    .catch((err) => {
      if (cancelRequested) return;
      const { title, detail } = describeSessionError(err);
      showErrorModal(title, detail);
    });
}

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
    if (!xrSession || isStopping || !loadingOverlay.hidden || !errorOverlay.hidden) {
      return;
    }
    if (event.target.closest(".hud-interactive")) return;

    try {
      arHud.setPointerCapture(event.pointerId);
    } catch (_err) {
      // Ignore pointer capture errors on browsers without capture support.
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

function setupControls() {
  modeRotateBtn.addEventListener("click", () => setInteractionMode("rotate"));
  modeMoveBtn.addEventListener("click", () => setInteractionMode("move"));
  resetBtn.addEventListener("click", resetPlacedModel);
  repositionBtn.addEventListener("click", clearPlacementToScan);

  startBtn.addEventListener("click", startAR);
  retryBtn.addEventListener("click", startAR);
  stopBtn.addEventListener("click", stopAR);
  cancelStartBtn.addEventListener("click", stopAR);
  backBtn.addEventListener("click", stopAR);
}

async function checkWebXRSupport() {
  if (activeModelConfig.error) {
    contextWarning.textContent = activeModelConfig.error;
    contextWarning.hidden = false;
    startBtn.textContent = "Invalid QR link";
    startBtn.disabled = true;
    return;
  }

  if (!window.isSecureContext) {
    contextWarning.textContent =
      "WebXR requires HTTPS. Open this page via your HTTPS GitHub Pages link on Android Chrome.";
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

    ensureModelLoaded().catch(() => {});
  } catch (_err) {
    contextWarning.textContent =
      "Could not verify WebXR support in this browser. Open this link in Google Chrome on Android.";
    contextWarning.hidden = false;
    startBtn.textContent = "AR unavailable";
    startBtn.disabled = true;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  activeModelConfig = resolveModelFromQuery();
  applyLandingModelMetadata();
  setupControls();
  setupGestures();
  checkWebXRSupport();
});
