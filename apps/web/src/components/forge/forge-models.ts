import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

import type { Glyph } from "./forge-glyphs";

type Ring = THREE.Vector3[];

/** A rounded rectangle around (u, v), as points. */
function ring(
  u: number,
  v: number,
  halfU: number,
  halfV: number,
  radius: number,
  place: (u: number, v: number) => THREE.Vector3,
  corner = 5,
): Ring {
  const r = Math.min(radius, halfU, halfV);
  const points: Ring = [];
  const corners = [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ] as const;

  for (const [su, sv, quarter] of corners) {
    for (let i = 0; i <= corner; i++) {
      const angle = ((quarter + i / corner) * Math.PI) / 2;
      points.push(
        place(
          u + su * (halfU - r) + Math.cos(angle) * r,
          v + sv * (halfV - r) + Math.sin(angle) * r,
        ),
      );
    }
  }

  return points;
}

/** Skins a row of rings into a closed solid; edges sharper than `crease` stay sharp. */
function loft(rings: Ring[], crease = 0.7): THREE.BufferGeometry {
  const size = rings[0]!.length;
  const positions = rings.flat().flatMap((p) => [p.x, p.y, p.z]);
  const index: number[] = [];

  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < size; i++) {
      const a = r * size + i;
      const b = r * size + ((i + 1) % size);
      index.push(a, b, b + size, a, b + size, a + size);
    }
  }
  for (const [r, flip] of [
    [0, true],
    [rings.length - 1, false],
  ] as const) {
    const centre = positions.length / 3;
    const middle = rings[r]!
      .reduce((sum, p) => sum.add(p), new THREE.Vector3())
      .divideScalar(size);
    positions.push(middle.x, middle.y, middle.z);
    for (let i = 0; i < size; i++) {
      const a = r * size + i;
      const b = r * size + ((i + 1) % size);
      index.push(...(flip ? [centre, b, a] : [centre, a, b]));
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);

  return toCreasedNormals(geometry, crease);
}

/** Rings stacked along y; loft order keeps the outside facing out. */
const upwards = (
  sections: readonly (readonly [y: number, x: number, halfX: number, halfZ: number, radius: number])[],
): Ring[] =>
  sections.map(([y, x, halfX, halfZ, radius]) =>
    ring(x, 0, halfX, halfZ, radius, (u, v) => new THREE.Vector3(u, y, -v)),
  );

/** Rings placed along x. */
const sideways = (
  sections: readonly (readonly [x: number, y: number, halfY: number, halfZ: number, radius: number])[],
): Ring[] =>
  sections.map(([x, y, halfY, halfZ, radius]) =>
    ring(y, 0, halfY, halfZ, radius, (u, v) => new THREE.Vector3(x, u, v)),
  );

/** Height of the anvil's face above its own base. */
export const ANVIL_HEIGHT = 1.12;

/** A London pattern anvil: horn to the left, heel to the right. */
export function anvilGeometry(): THREE.BufferGeometry {
  const body = loft(
    upwards([
      [0, 0, 0.8, 0.46, 0.1],
      [0.13, 0, 0.8, 0.46, 0.1],
      [0.16, 0, 0.77, 0.43, 0.1],
      [0.24, 0, 0.6, 0.34, 0.12],
      [0.34, 0, 0.46, 0.27, 0.13],
      [0.45, 0, 0.4, 0.235, 0.13],
      [0.56, 0, 0.42, 0.235, 0.12],
      [0.66, 0.02, 0.52, 0.26, 0.09],
      [0.76, 0.05, 0.66, 0.29, 0.05],
      [0.82, 0.05, 0.68, 0.3, 0.04],
    ]),
    0.6,
  );
  const block = loft(
    sideways([
      [-0.62, 0.92, 0.17, 0.295, 0.02],
      [-0.6, 0.94, 0.18, 0.315, 0.025],
      [0.7, 0.94, 0.18, 0.315, 0.025],
      [1.0, 0.995, 0.125, 0.31, 0.025],
      [1.28, 1.02, 0.1, 0.3, 0.025],
      [1.3, 1.02, 0.085, 0.285, 0.025],
    ]),
    0.4,
  );
  const step = new RoundedBoxGeometry(0.26, 0.3, 0.52, 3, 0.03).translate(-0.7, 0.88, 0);
  const hornSections = Array.from({ length: 22 }, (_, i) => {
    const s = i / 21;
    const radius = 0.255 * Math.sqrt(Math.max(0, 1 - s ** 1.75)) + 0.008;
    return [-0.76 - 1.02 * s, 0.8 + 0.2 * s ** 1.4, radius * 0.92, radius, 1] as const;
  });
  // Runs towards -x, so the rings are reversed to keep the outside facing out.
  const horn = loft(sideways([...hornSections].reverse()), 1.2);

  const parts = [body, block, step, horn].map((part) => {
    const plain = part.index ? part.toNonIndexed() : part;
    plain.deleteAttribute("uv");
    return plain;
  });

  return mergeGeometries(parts)!;
}

/** Half the height of the hammer's head: its face is this far below the handle. */
export const HAMMER_HALF = 0.43;
export const HAMMER_REACH = 2.35;

/** Head at the origin, striking face down, handle along +x. */
export function hammerGeometries(): { head: THREE.BufferGeometry; handle: THREE.BufferGeometry } {
  const head = loft(
    upwards([
      [-HAMMER_HALF, 0, 0.19, 0.19, 0.08],
      [-HAMMER_HALF + 0.035, 0, 0.225, 0.225, 0.09],
      [-0.26, 0, 0.225, 0.225, 0.09],
      [-0.2, 0, 0.18, 0.18, 0.07],
      [-0.14, 0, 0.205, 0.2, 0.04],
      [0.14, 0, 0.205, 0.2, 0.04],
      [0.2, 0, 0.18, 0.18, 0.07],
      [0.26, 0, 0.225, 0.225, 0.09],
      [HAMMER_HALF - 0.035, 0, 0.225, 0.225, 0.09],
      [HAMMER_HALF, 0, 0.19, 0.19, 0.08],
    ]),
    0.45,
  );
  const handle = loft(
    sideways([
      [-0.23, 0, 0.06, 0.045, 1],
      [0.2, 0, 0.062, 0.047, 1],
      [0.6, 0, 0.055, 0.042, 1],
      [1.3, 0, 0.068, 0.05, 1],
      [1.9, 0, 0.075, 0.056, 1],
      [2.25, 0, 0.09, 0.066, 1],
      [2.36, 0, 0.085, 0.062, 1],
      [2.4, 0, 0.05, 0.035, 1],
    ]),
    1,
  );
  return { head, handle };
}

/** One letter, centred on its own middle, 10 units tall. */
export function letterGeometry(glyph: Glyph): THREE.BufferGeometry {
  const toVectors = (points: readonly (readonly [number, number])[]) =>
    points.map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(toVectors(glyph.outline));
  if (glyph.hole) {
    shape.holes.push(new THREE.Path(toVectors(glyph.hole)));
  }
  const bevel = 0.24;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 2.2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
  });
  geometry.translate(-glyph.width / 2, -5, -1.1);
  return geometry;
}
