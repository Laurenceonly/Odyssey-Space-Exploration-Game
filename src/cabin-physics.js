// Interior dimensions are metres; the exterior retains compressed orbital units.
export const cabinLayout = Object.freeze({
  halfWidth: 2.9, aft: 6.2, height: 3.2, eyeHeight: 1.65, playerRadius: .22,
  cockpit: Object.freeze({ halfWidth: 2.4, front: -7.6, doorway: -3.2, doorwayHalfWidth: 1.05 }),
  quarters: Object.freeze({ front: 2.65, outer: 6.1, doorZ: 4.43, opening: .78 }),
  window: Object.freeze({ width: 4.3, height: 1.9, x: 0, y: 1.85, z: -7.59, yaw: 0 }),
  sideWindow: Object.freeze({ width: 3.3, height: 1.75, x: -2.89, y: 1.85, z: -.9, yaw: Math.PI / 2 }),
  furniture: Object.freeze([
    Object.freeze({ minX: -2.9, maxX: -1.95, minZ: .6, maxZ: 2.4 }),
    Object.freeze({ minX: 2.05, maxX: 2.9, minZ: .65, maxZ: 2.45 }),
    Object.freeze({ minX: -.44, maxX: .44, minZ: -5.85, maxZ: -4.65 }),
    Object.freeze({ minX: -2.4, maxX: 2.4, minZ: -7.6, maxZ: -6.65 }),
    Object.freeze({ minX: -6.1, maxX: -4.82, minZ: 3.12, maxZ: 5.66 }),
    Object.freeze({ minX: 5.44, maxX: 6.1, minZ: 2.8, maxZ: 4.65 }),
    Object.freeze({ minX: 4.79, maxX: 6.1, minZ: 4.99, maxZ: 6.2 }),
    Object.freeze({ minX: 3.51, maxX: 4.17, minZ: 5.38, maxZ: 6.2 }),
  ]),
});

export function cabinPositionClear(x, z) {
  const { halfWidth, aft, cockpit, quarters, playerRadius: r, furniture } = cabinLayout;
  if (z > aft - r || z < cockpit.front + r) return false;
  const width = Math.abs(x);
  if (width > halfWidth - r) {
    if (z < quarters.front + r || width > quarters.outer - r) return false;
    if (width < halfWidth + .18 + r && Math.abs(z-quarters.doorZ) > quarters.opening-r) return false;
  }
  if (z < cockpit.doorway && width > cockpit.halfWidth-r) return false;
  if (Math.abs(z - cockpit.doorway) < .12 + r && Math.abs(x) > cockpit.doorwayHalfWidth - r) return false;
  return !furniture.some(item => x > item.minX - r && x < item.maxX + r && z > item.minZ - r && z < item.maxZ + r);
}

export function cabinRoomName({x,z}) {
  if (z < cabinLayout.cockpit.doorway) return 'Cockpit';
  if (x < -cabinLayout.halfWidth) return 'Sleeping quarters';
  if (x > cabinLayout.halfWidth) return 'Washroom';
  return z > cabinLayout.quarters.front ? 'Observation deck' : 'Cabin';
}

export function moveCabinWalker(position, forward, strafe, yaw, dt, speed = 2.3) {
  const length = Math.hypot(forward, strafe);
  if (!length || dt <= 0) return 0;
  const startX=position.x, startZ=position.z;
  const distance = speed * Math.min(dt, .05) / Math.max(1, length);
  const dx = (strafe * Math.cos(yaw) - forward * Math.sin(yaw)) * distance;
  const dz = (-forward * Math.cos(yaw) - strafe * Math.sin(yaw)) * distance;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .08));
  for (let i = 0; i < steps; i++) {
    if (cabinPositionClear(position.x + dx / steps, position.z)) position.x += dx / steps;
    if (cabinPositionClear(position.x, position.z + dz / steps)) position.z += dz / steps;
  }
  return Math.hypot(position.x-startX,position.z-startZ);
}

export function nearCabinCockpit(position) {
  // Exploring the room never takes control; the pilot seat is a separate action.
  return position.z < -4.05 && position.z > -6.6 && Math.abs(position.x) < 1.35;
}

// Match the canvas pixel grid, bounded by GPU dimensions and a 4K pixel budget.
export function windowRenderSize(width, height, maxDimension = 4096) {
  const w = Math.max(1, Math.round(width) || 1), h = Math.max(1, Math.round(height) || 1);
  const scale = Math.min(1, maxDimension / Math.max(w, h), Math.sqrt(3840 * 2160 / (w * h)));
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}
