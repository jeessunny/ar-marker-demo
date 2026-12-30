const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Normalize an angle in degrees into [0, 360).
 */
export function normalizeDeg360(deg) {
  return ((deg % 360) + 360) % 360;
}

/**
 * Normalize an angle in radians into (-PI, PI].
 */
export function normalizeRadSigned(rad) {
  let r = (rad + Math.PI) % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r - Math.PI;
}

/**
 * Compute great-circle distance in meters between two WGS84 lat/lon points.
 */
export function haversineDistanceM(lat1, lon1, lat2, lon2) {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;

  const sinHalfPhi = Math.sin(dPhi / 2);
  const sinHalfLambda = Math.sin(dLambda / 2);
  const a =
    sinHalfPhi * sinHalfPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfLambda * sinHalfLambda;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

/**
 * Compute initial compass bearing (degrees clockwise from True North)
 * from (lat1, lon1) to (lat2, lon2).
 */
export function initialBearingDeg(lat1, lon1, lat2, lon2) {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return normalizeDeg360(Math.atan2(y, x) * RAD_TO_DEG);
}

/**
 * Compute the circular mean of angles in radians.
 * Returns { meanRad, resultant } where resultant in [0, 1] measures consistency.
 */
export function circularMeanRad(anglesRad) {
  if (!Array.isArray(anglesRad) || anglesRad.length === 0) {
    return null;
  }
  let sumSin = 0;
  let sumCos = 0;
  let count = 0;
  for (const angle of anglesRad) {
    if (!Number.isFinite(angle)) continue;
    sumSin += Math.sin(angle);
    sumCos += Math.cos(angle);
    count += 1;
  }
  if (count === 0) return null;
  const resultant = Math.hypot(sumSin, sumCos) / count;
  return {
    meanRad: normalizeRadSigned(Math.atan2(sumSin, sumCos)),
    resultant,
    count,
  };
}

/**
 * Compute the circular mean of angles in degrees [0, 360).
 */
export function circularMeanDeg(anglesDeg) {
  if (!Array.isArray(anglesDeg) || anglesDeg.length === 0) {
    return null;
  }
  const radResult = circularMeanRad(
    anglesDeg.filter(Number.isFinite).map((d) => d * DEG_TO_RAD)
  );
  if (!radResult) return null;
  return {
    meanDeg: normalizeDeg360(radResult.meanRad * RAD_TO_DEG),
    resultant: radResult.resultant,
    count: radResult.count,
  };
}

/**
 * Combine multiple GPS fixes using inverse-variance weights (1 / accuracy^2).
 * Uses a conservative weighted-mean accuracy rather than shrinking accuracy
 * optimistically, because consumer phone GPS errors are correlated over seconds.
 */
export function averageGpsSamples(samples, { maxAccuracyM = 150 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return null;
  }
  const valid = samples.filter(
    (s) =>
      s &&
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lon) &&
      Number.isFinite(s.accuracyM) &&
      s.accuracyM >= 0
  );
  if (valid.length === 0) return null;

  const usable = valid.filter((s) => s.accuracyM <= maxAccuracyM);
  const pool = usable.length > 0 ? usable : valid;

  let weightSum = 0;
  let latSum = 0;
  let lonSum = 0;
  let weightedAccSum = 0;
  let bestAccuracyM = Infinity;

  for (const s of pool) {
    const clampedAcc = Math.max(s.accuracyM, 1);
    const weight = 1 / (clampedAcc * clampedAcc);
    weightSum += weight;
    latSum += s.lat * weight;
    lonSum += s.lon * weight;
    weightedAccSum += s.accuracyM * weight;
    if (s.accuracyM < bestAccuracyM) {
      bestAccuracyM = s.accuracyM;
    }
  }

  return {
    lat: latSum / weightSum,
    lon: lonSum / weightSum,
    accuracyM: weightedAccSum / weightSum,
    bestAccuracyM,
    count: pool.length,
  };
}

function rotateDeviceVectorToEnu(vx, vy, vz, alphaDeg, betaDeg, gammaDeg) {
  // W3C DeviceOrientation intrinsic Z-X'-Y'' rotation: R = Rz(alpha) * Rx(beta) * Ry(gamma)
  const a = alphaDeg * DEG_TO_RAD;
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;

  const cZ = Math.cos(a);
  const sZ = Math.sin(a);
  const cX = Math.cos(b);
  const sX = Math.sin(b);
  const cY = Math.cos(g);
  const sY = Math.sin(g);

  // Ry(gamma) * v
  const x1 = cY * vx + sY * vz;
  const y1 = vy;
  const z1 = -sY * vx + cY * vz;

  // Rx(beta) * v1
  const x2 = x1;
  const y2 = cX * y1 - sX * z1;
  const z2 = sX * y1 + cX * z1;

  // Rz(alpha) * v2 -> ENU (East, North, Up)
  return {
    east: cZ * x2 - sZ * y2,
    north: sZ * x2 + cZ * y2,
    up: z2,
  };
}

/**
 * Convert a DeviceOrientationEvent into a compass heading in degrees clockwise
 * from North [0, 360) representing where the rear camera (or top of viewport
 * when lying flat) is pointed.
 */
export function deviceOrientationToHeadingDeg(eventData, screenAngleDeg = 0) {
  if (!eventData) return null;

  if (
    Number.isFinite(eventData.webkitCompassHeading) &&
    eventData.webkitCompassHeading >= 0
  ) {
    return normalizeDeg360(eventData.webkitCompassHeading);
  }

  const { alpha, beta, gamma } = eventData;
  if (
    !Number.isFinite(alpha) ||
    !Number.isFinite(beta) ||
    !Number.isFinite(gamma)
  ) {
    return null;
  }

  // Primary vector: rear camera forward (-Z in device coordinates).
  const camEnu = rotateDeviceVectorToEnu(0, 0, -1, alpha, beta, gamma);
  const camHoriz = Math.hypot(camEnu.east, camEnu.north);

  if (camHoriz >= 0.35) {
    return normalizeDeg360(Math.atan2(camEnu.east, camEnu.north) * RAD_TO_DEG);
  }

  // Fallback when phone is held nearly flat: project viewport-up onto ground plane.
  const screenRad = (Number.isFinite(screenAngleDeg) ? screenAngleDeg : 0) * DEG_TO_RAD;
  const upEnu = rotateDeviceVectorToEnu(
    -Math.sin(screenRad),
    Math.cos(screenRad),
    0,
    alpha,
    beta,
    gamma
  );
  const upHoriz = Math.hypot(upEnu.east, upEnu.north);
  if (upHoriz < 0.05) {
    return normalizeDeg360(360 - alpha);
  }
  return normalizeDeg360(Math.atan2(upEnu.east, upEnu.north) * RAD_TO_DEG);
}

/**
 * Convert a WebXR camera forward vector (projected onto XZ plane) into yaw
 * radians measured clockwise from -Z (matching compass clockwise from North).
 */
export function computeXrCameraYawFromNegZ(forwardX, forwardZ) {
  return Math.atan2(forwardX, -forwardZ);
}

/**
 * Compute the orientation offset linking True North to WebXR space.
 * Invariant as the user rotates the phone:
 *   directionAngleInXr = northYawOffsetRad + degToRad(compassBearing)
 */
export function computeNorthYawOffsetRad(xrCamYawRad, compassHeadingDeg) {
  return normalizeRadSigned(xrCamYawRad - compassHeadingDeg * DEG_TO_RAD);
}

/**
 * Compute the WebXR floor position and Y-rotation for the Courtyard Dragon.
 * Assumes the GLB model's front faces +Z in local space (matching existing Plane AR).
 */
export function computeCourtyardPlacement({
  camX,
  camZ,
  floorY,
  distanceM,
  bearingDeg,
  northYawOffsetRad,
  dragonHeadingDeg = 0,
  minDistanceM = 1.5,
  maxDistanceM = 45,
}) {
  const clampedDist = Math.min(maxDistanceM, Math.max(minDistanceM, distanceM));
  const targetDirAngleRad = northYawOffsetRad + bearingDeg * DEG_TO_RAD;
  const dirX = Math.sin(targetDirAngleRad);
  const dirZ = -Math.cos(targetDirAngleRad);

  const headingAngleRad = northYawOffsetRad + dragonHeadingDeg * DEG_TO_RAD;
  const dragonYawRad = normalizeRadSigned(Math.PI - headingAngleRad);

  return {
    x: camX + dirX * clampedDist,
    y: floorY,
    z: camZ + dirZ * clampedDist,
    placedDistanceM: clampedDist,
    targetDirAngleRad,
    dragonYawRad,
  };
}

/**
 * Compute screen-space position and rotation for the off-screen dragon arrow.
 * camPos is the dragon's target center transformed into camera space (-Z forward).
 * ndcX/ndcY are standard normalized device coordinates in [-1, 1].
 * Returns angleDeg where 0 points straight UP, 90 RIGHT, 180 DOWN, -90 LEFT.
 */
export function computeOffscreenArrow({
  camPosX,
  camPosY,
  camPosZ,
  ndcX,
  ndcY,
  viewportW,
  viewportH,
  marginX = 36,
  marginTop = 92,
  marginBottom = 136,
}) {
  const isBehind = camPosZ >= 0;
  const isOutside = Math.abs(ndcX) > 0.9 || Math.abs(ndcY) > 0.86;

  if (!isBehind && !isOutside) {
    return { offscreen: false, x: viewportW / 2, y: viewportH / 2, angleDeg: 0 };
  }

  // When behind camera, use camera-space X/Y directly to avoid negative-w flip.
  let dx = isBehind ? camPosX : ndcX;
  let dy = isBehind ? -camPosY : -ndcY;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    dx = 0;
    dy = 1;
  } else {
    dx /= len;
    dy /= len;
  }

  const centerX = viewportW / 2;
  const centerY = (marginTop + (viewportH - marginBottom)) / 2;
  const halfW = Math.max(40, viewportW / 2 - marginX);
  const halfH = Math.max(40, (viewportH - marginTop - marginBottom) / 2);

  // Project ray from center to the inset viewport ellipse/box edge.
  const scaleX = Math.abs(dx) > 1e-4 ? halfW / Math.abs(dx) : Infinity;
  const scaleY = Math.abs(dy) > 1e-4 ? halfH / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY);

  const x = Math.min(
    viewportW - marginX,
    Math.max(marginX, centerX + dx * t)
  );
  const y = Math.min(
    viewportH - marginBottom,
    Math.max(marginTop, centerY + dy * t)
  );

  // Angle for an upward-pointing chevron (0 deg = up, +90 = right, 180 = down).
  const angleDeg = Math.atan2(dx, -dy) * RAD_TO_DEG;

  return { offscreen: true, x, y, angleDeg };
}
