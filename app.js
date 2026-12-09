import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const MODEL_PATH = "./assets/fire-dragon.glb";
const INITIAL_MODEL_HEIGHT_M = 0.45;
const MIN_SCALE_FACTOR = 0.25;
const MAX_SCALE_FACTOR = 6.0;
const HORIZONTAL_NORMAL_MIN_Y = 0.88;
const DRAG_MIN_DIST_M = 0.25;
const DRAG_MAX_DIST_M = 6.0;
const TAP_MAX_MOVE_PX = 14;
const TAP_MAX_DURATION_MS = 450;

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
const contextWarning = document.getElementById("context-warning");
const startBtn = document.getElementById("start-ar-btn");
const arCanvasHost = document.getElementById("ar-canvas-host");

const arHud = document.getElementById("ar-hud");
const statusPill = document.getElementById("status-pill");
const statusText = document.getElementById("status-text");
const stopBtn = document.getElementById("stop-ar-btn");
const surfaceHint = document.getElementById("surface-hint");
const surfaceHintText = document.getElementById("surface-hint-text");
const dragonControls = document.getElementById("dragon-controls");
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

// Cached GLB asset state (loaded once, reused across placements & sessions)
let dragonLoadPromise = null;
let dragonAssetCache = null; // { scene, mixer, actions, activeAction, nativeHeight, baseScale }

// Three.js & WebXR runtime state
let renderer = null;
let scene = null;
let camera = null;
let reticle = null;
let reticleDot = null;
let anchorGroup = null;
let dragonRoot = null;

let xrSession = null;
let hitTestSource = null;
let activeAnchor = null;
let anchorsSupported = false;
let hasDomOverlay = false;
let cancelRequested = false;

let isPlaced = false;
let isDragging = false;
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
let dragOffset = new THREE.Vector3();
let dragMoved = false;
let twoFingerStart = null; // { dist, angle, scale, yaw }

function setStatus(status, label) {
  statusPill.dataset.status = status;
  statusText.textContent = label;
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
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
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  group.add(ringMesh);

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

function createContactShadow() {
  const shadowGeo = new THREE.CircleGeometry(0.95, 36);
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

  dragonRoot = new THREE.Group();
  anchorGroup.add(dragonRoot);

  window.addEventListener("resize", () => {
    if (!renderer || renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

function playDragonClip(clipName) {
  currentClipName = clipName;
  if (!dragonAssetCache) return;
  const { actions, activeAction } = dragonAssetCache;
  const next =
    actions[clipName] || actions.Idle || Object.values(actions)[0];
  if (!next || next === activeAction) return;

  next.reset().play();
  if (activeAction) {
    activeAction.crossFadeTo(next, 0.28, false);
  }
  dragonAssetCache.activeAction = next;
}

async function ensureDragonLoaded() {
  if (dragonAssetCache) return dragonAssetCache;
  if (dragonLoadPromise) return dragonLoadPromise;

  const loader = new GLTFLoader();
  dragonLoadPromise = loader
    .loadAsync(MODEL_PATH)
    .then((gltf) => {
      const modelScene = gltf.scene || gltf.scenes[0];
      modelScene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(modelScene);
      const size = new THREE.Vector3();
      box.getSize(size);
      const nativeHeight = size.y > 0.1 ? size.y : 3.8;
      baseScale = INITIAL_MODEL_HEIGHT_M / nativeHeight;

      const shadow = createContactShadow();
      modelScene.add(shadow);

      const mixer = new THREE.AnimationMixer(modelScene);
      const actions = {};
      (gltf.animations || []).forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      dragonAssetCache = {
        scene: modelScene,
        mixer,
        actions,
        activeAction: null,
        nativeHeight,
        baseScale,
      };

      playDragonClip(currentClipName);
      return dragonAssetCache;
    })
    .catch((err) => {
      dragonLoadPromise = null;
      throw err;
    });

  return dragonLoadPromise;
}

function attachDragonToRoot() {
  if (!dragonAssetCache || !dragonRoot) return;
  if (dragonAssetCache.scene.parent !== dragonRoot) {
    dragonRoot.add(dragonAssetCache.scene);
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

  if (!isPlaced || !xrSession || myGen !== anchorGeneration) {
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

function placeDragonAtPosition(frame, referenceSpace, hit, worldPos) {
  if (!dragonAssetCache || !anchorGroup || !dragonRoot) return;

  attachDragonToRoot();

  const activeCam = getActiveXRCamera();
  camWorldPos.setFromMatrixPosition(activeCam.matrixWorld);
  const initialYaw = Math.atan2(
    camWorldPos.x - worldPos.x,
    camWorldPos.z - worldPos.z
  );

  baseScale = dragonAssetCache.baseScale;
  modelScale = baseScale;
  modelYaw = initialYaw;

  anchorGroup.position.copy(worldPos);
  anchorGroup.quaternion.identity();
  anchorGroup.visible = true;

  dragonRoot.position.set(0, 0, 0);
  dragonRoot.rotation.set(0, modelYaw, 0);
  dragonRoot.scale.setScalar(modelScale);

  initialPlacement = {
    position: worldPos.clone(),
    yaw: initialYaw,
    scale: baseScale,
  };

  isPlaced = true;
  reticle.visible = false;
  surfaceHint.hidden = true;
  dragonControls.hidden = false;
  playDragonClip(currentClipName);
  setStatus("tracking", "Dragon anchored");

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

function resetPlacedDragon() {
  if (!isPlaced || !initialPlacement || !anchorGroup || !dragonRoot) return;

  modelScale = initialPlacement.scale;
  modelYaw = initialPlacement.yaw;
  anchorGroup.position.copy(initialPlacement.position);
  anchorGroup.quaternion.identity();
  anchorGroup.visible = true;

  dragonRoot.rotation.set(0, modelYaw, 0);
  dragonRoot.scale.setScalar(modelScale);

  if (anchorsSupported) {
    pendingReanchor = true;
  }
  setStatus("tracking", "Dragon reset");
}

function renderXRFrame(timestamp, frame) {
  const delta = Math.min(clock.getDelta(), 0.1);
  if (dragonAssetCache && isPlaced && anchorGroup && anchorGroup.visible) {
    dragonAssetCache.mixer.update(delta);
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
      surfaceHintText.textContent = "Tap the ring to place the dragon";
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
        placeDragonAtPosition(frame, referenceSpace, validHit, validHitPos);
      } else if (lastValidHitPos && timestamp - lastValidHitTime < 300) {
        placeDragonAtPosition(frame, referenceSpace, null, lastValidHitPos);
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
        setStatus("scanning", "Relocalizing dragon…");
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
          setStatus("tracking", "Dragon anchored");
        } else {
          anchorGroup.visible = false;
          setStatus("scanning", "Relocalizing dragon…");
        }
      }
    } else if (anchorGroup) {
      anchorGroup.visible = true;
      setStatus("tracking", isDragging ? "Moving dragon" : "Dragon anchored");
    }
  }

  renderer.render(scene, camera);
}

function enterArUI() {
  landingScreen.hidden = true;
  arHud.hidden = false;
  arHud.setAttribute("aria-hidden", "false");
  arCanvasHost.setAttribute("aria-hidden", "false");
  errorOverlay.hidden = true;
  loadingOverlay.hidden = false;
  surfaceHint.hidden = true;
  dragonControls.hidden = true;
}

function exitArUI() {
  loadingOverlay.hidden = true;
  errorOverlay.hidden = true;
  dragonControls.hidden = true;
  surfaceHint.hidden = true;
  arHud.hidden = true;
  arHud.setAttribute("aria-hidden", "true");
  arCanvasHost.setAttribute("aria-hidden", "true");
  landingScreen.hidden = false;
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

function onSessionEnded() {
  if (xrSession) {
    xrSession.removeEventListener("end", onSessionEnded);
    xrSession = null;
  }
  cleanupSessionResources();
  if (errorOverlay.hidden) {
    exitArUI();
  }
}

async function stopAR() {
  cancelRequested = true;
  if (xrSession) {
    const session = xrSession;
    xrSession = null;
    try {
      await session.end();
    } catch (_err) {
      // Session already ended.
    }
  }
  cleanupSessionResources();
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
  if (cancelRequested) {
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

  if (!dragonAssetCache) {
    loadingTitle.textContent = "Loading 3D dragon";
    loadingDetail.textContent =
      "Preparing the Fire Dragon model for surface placement…";
  }

  await ensureDragonLoaded();
  if (cancelRequested || xrSession !== session) return;

  attachDragonToRoot();
  clock.getDelta();

  loadingOverlay.hidden = true;
  surfaceHint.hidden = false;
  dragonControls.hidden = true;
  setStatus("scanning", "Scanning surfaces…");

  renderer.setAnimationLoop(renderXRFrame);
}

function startAR() {
  if (xrSession) return;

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

  // Begin or reuse cached GLB download concurrently without losing click user gesture.
  const modelPromise = ensureDragonLoaded().catch(() => null);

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
            "Could not load ./assets/fire-dragon.glb. Check your connection and tap Try again."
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

function initTwoFingerGesture() {
  const pts = Array.from(activePointers.values());
  if (pts.length !== 2) return;
  const dx = pts[1].x - pts[0].x;
  const dy = pts[1].y - pts[0].y;
  twoFingerStart = {
    dist: Math.max(Math.hypot(dx, dy), 12),
    angle: Math.atan2(dy, dx),
    scale: modelScale,
    yaw: modelYaw,
  };
  isDragging = false;
}

function setupGestures() {
  arHud.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });

  arHud.addEventListener("pointerdown", (event) => {
    if (!xrSession || !loadingOverlay.hidden || !errorOverlay.hidden) return;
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

    if (activePointers.size === 1 && anchorGroup) {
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
    } else if (activePointers.size === 2) {
      initTwoFingerGesture();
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

    if (activePointers.size === 1 && isDragging && anchorGroup) {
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
    } else if (activePointers.size === 2 && twoFingerStart && dragonRoot) {
      const pts = Array.from(activePointers.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const dist = Math.max(Math.hypot(dx, dy), 12);
      const angle = Math.atan2(dy, dx);

      const nextScale = clamp(
        twoFingerStart.scale * (dist / twoFingerStart.dist),
        baseScale * MIN_SCALE_FACTOR,
        baseScale * MAX_SCALE_FACTOR
      );
      const deltaAngle = normalizeAngle(angle - twoFingerStart.angle);
      const nextYaw = twoFingerStart.yaw - deltaAngle;

      modelScale = nextScale;
      modelYaw = nextYaw;
      dragonRoot.scale.setScalar(modelScale);
      dragonRoot.rotation.y = modelYaw;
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
    } else if (activePointers.size === 1 && anchorGroup) {
      const [remaining] = Array.from(activePointers.values());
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
  };

  arHud.addEventListener("pointerup", handlePointerEnd);
  arHud.addEventListener("pointercancel", handlePointerEnd);
}

function setupControls() {
  const clipButtons = dragonControls.querySelectorAll("[data-clip]");
  clipButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const clip = btn.dataset.clip;
      if (!clip) return;
      playDragonClip(clip);
      clipButtons.forEach((item) =>
        item.classList.toggle("is-active", item === btn)
      );
    });
  });

  resetBtn.addEventListener("click", resetPlacedDragon);
  repositionBtn.addEventListener("click", clearPlacementToScan);

  startBtn.addEventListener("click", startAR);
  retryBtn.addEventListener("click", startAR);
  stopBtn.addEventListener("click", stopAR);
  cancelStartBtn.addEventListener("click", stopAR);
  backBtn.addEventListener("click", stopAR);
}

async function checkWebXRSupport() {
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

    // Preload fire-dragon.glb once in the background so placement is instant.
    ensureDragonLoaded().catch(() => {});
  } catch (_err) {
    contextWarning.textContent =
      "Could not verify WebXR support in this browser. Open this link in Google Chrome on Android.";
    contextWarning.hidden = false;
    startBtn.textContent = "AR unavailable";
    startBtn.disabled = true;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupControls();
  setupGestures();
  checkWebXRSupport();
});
