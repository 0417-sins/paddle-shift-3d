import { Vec3 } from '../types/gameTypes';

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function cloneV3(a: Vec3): Vec3 {
  return { x: a.x, y: a.y, z: a.z };
}

export function addV3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subV3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleV3(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dotV3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function crossV3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lenV3(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function lenXZ(a: Vec3): number {
  return Math.hypot(a.x, a.z);
}

export function normalizeV3(a: Vec3, fallback: Vec3 = { x: 0, y: 0, z: -1 }): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  if (l < 1e-8) return cloneV3(fallback);
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function normalizeXZ(a: Vec3, fallback: Vec3 = { x: 0, y: 0, z: -1 }): Vec3 {
  const l = Math.hypot(a.x, a.z);
  if (l < 1e-8) return { x: fallback.x, y: 0, z: fallback.z };
  return { x: a.x / l, y: 0, z: a.z / l };
}

export function lerpV3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}
