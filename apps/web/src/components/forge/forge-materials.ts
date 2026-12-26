import * as THREE from "three";

const NOISE = /* glsl */ `
  float fHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float fNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
      mix(mix(fHash(i), fHash(i + vec3(1,0,0)), f.x),
          mix(fHash(i + vec3(0,1,0)), fHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(fHash(i + vec3(0,0,1)), fHash(i + vec3(1,0,1)), f.x),
          mix(fHash(i + vec3(0,1,1)), fHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // Turned off the axes, or the noise's own grid shows on flat faces.
  const mat3 fTurn = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
  float fDents(vec3 p) {
    vec3 q = fTurn * p;
    return fNoise(q) + 0.45 * fNoise(fTurn * q * 2.3);
  }
  // Roughly the colour of steel as it heats: black, red, orange, yellow, white.
  vec3 fGlow(float h) {
    h = clamp(h, 0.0, 1.0);
    return vec3(
      2.5 * smoothstep(0.02, 0.8, h),
      0.42 * smoothstep(0.08, 0.7, h) + 0.6 * smoothstep(0.3, 1.0, h) * h,
      0.26 * smoothstep(0.6, 1.0, h) * h
    );
  }
`;

export interface ForgedOptions {
  color: number;
  metalness?: number;
  roughness: number;
  /** Dents per unit, along each axis. */
  grain: readonly [number, number, number];
  /** How deep the dents look. 0 skips them, which is much cheaper to draw. */
  depth: number;
  /** Polishes faces that point straight up, like the top of an anvil. */
  polishTop?: boolean;
  /** Makes the metal glow, hottest at `coolFrom[0]` and coolest at `[1]` (local y). */
  heat?: { value: number };
  coolFrom?: readonly [number, number];
}

/**
 * Metal or wood with its surface made in the shader, from the position on the
 * object: no image files, no seams, and it stays sharp however close the
 * camera is and however large the screen.
 */
export function forged(options: ForgedOptions): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    metalness: options.metalness ?? 1,
    roughness: options.roughness,
  });
  const [cool0, cool1] = options.coolFrom ?? [0, 1];
  const uniforms = {
    fHeat: options.heat ?? { value: 0 },
    fTime: { value: 0 },
    fGrain: { value: new THREE.Vector3(...options.grain) },
    fDepth: { value: options.depth },
    fPolish: { value: options.polishTop ? 1 : 0 },
    fCool: { value: new THREE.Vector2(cool0, cool1) },
  };
  material.userData.uniforms = uniforms;

  // Two versions of the shader exist; three needs telling them apart.
  material.customProgramCacheKey = () => (options.depth === 0 ? "forged-flat" : "forged");
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 fPos;\nvarying vec3 fNor;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nfPos = position;\nfNor = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 fPos;
        varying vec3 fNor;
        uniform mat3 normalMatrix;
        uniform float fHeat, fTime, fDepth, fPolish;
        uniform vec3 fGrain;
        uniform vec2 fCool;
        ${NOISE}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float fTop = fPolish * smoothstep(0.8, 1.0, fNor.y);
        float fWear = fDents(fPos * fGrain * 0.45) / 1.45;
        roughnessFactor = clamp(roughnessFactor * mix(0.7, 1.35, fWear) * mix(1.0, 0.55, fTop), 0.08, 1.0);
        diffuseColor.rgb *= mix(0.72, 1.12, fWear) * mix(1.0, 1.7, fTop);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        options.depth === 0 ? "#include <normal_fragment_maps>" : `#include <normal_fragment_maps>
        {
          vec3 q = fPos * fGrain;
          float e = 0.2;
          float d0 = fDents(q);
          vec3 slope = vec3(
            fDents(q + vec3(e, 0.0, 0.0)) - d0,
            fDents(q + vec3(0.0, e, 0.0)) - d0,
            fDents(q + vec3(0.0, 0.0, e)) - d0
          ) / e;
          // Undo the object's own scale: a small letter is not a rougher one.
          slope = normalMatrix * slope / length(normalMatrix[0]);
          slope -= normal * dot(slope, normal);
          normal = normalize(normal - fDepth * mix(1.0, 0.35, fTop) * slope);
        }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (fHeat > 0.001) {
          float level = clamp((fPos.y - fCool.x) / (fCool.y - fCool.x), 0.0, 1.0);
          float patchy = fDents(vec3(fPos.xy * fGrain.xy * 0.8, fTime * 0.3)) / 1.45;
          float h = fHeat * 1.55 - level * (1.0 - fHeat) * 1.5 - patchy * 0.32 * (1.15 - fHeat);
          // Edges cool first, which also keeps the shape readable while it glows.
          float facing = abs(dot(normal, normalize(vViewPosition)));
          totalEmissiveRadiance += fGlow(h) * mix(0.3, 1.0, facing * facing) * mix(1.1, 0.7, patchy);
          diffuseColor.rgb *= 1.0 - 0.6 * clamp(h, 0.0, 1.0);
        }`,
      );
  };

  return material;
}

/** Tells every forged material under `root` what time it is. */
export function tickForged(materials: readonly THREE.Material[], time: number): void {
  for (const material of materials) {
    (material.userData.uniforms as { fTime: { value: number } }).fTime.value = time;
  }
}

/** Sparks thrown by one blow. Where each one is follows from its age alone. */
export function createSparks(
  count: number,
  force: number,
  origin: THREE.Vector3,
): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  const velocity = new Float32Array(count * 3);
  const seed = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    // Mostly low and flat, as metal squeezed from under a hammer flies.
    const lift = Math.random() ** 1.8 * 1.15 + 0.05;
    const speed = force * (1.4 + 6.5 * Math.random() ** 2);
    velocity.set(
      [
        Math.cos(angle) * Math.cos(lift) * speed,
        Math.sin(lift) * speed,
        Math.sin(angle) * Math.cos(lift) * speed,
      ],
      i * 3,
    );
    seed.set([0.35 + Math.random() * 1.1 * force, Math.random()], i * 2);
  }
  geometry.setAttribute("aVelocity", new THREE.InstancedBufferAttribute(velocity, 3));
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 2));
  geometry.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uAge: { value: -1 },
      uOrigin: { value: origin },
      uAspect: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aVelocity;
      attribute vec2 aSeed;
      uniform float uAge, uAspect;
      uniform vec3 uOrigin;
      varying float vLeft;
      varying float vAlong;
      vec3 at(float a) {
        vec3 p = uOrigin + aVelocity * (1.0 - exp(-1.7 * a)) / 1.7;
        p.y -= 4.2 * a * a;
        if (p.y < 0.02) p.y = 0.02 + min(0.35, abs(p.y) * 0.22) * exp(-2.0 * a);
        return p;
      }
      void main() {
        vLeft = 1.0 - uAge / aSeed.x;
        vAlong = position.y;
        if (uAge < 0.0 || vLeft <= 0.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 head = projectionMatrix * viewMatrix * vec4(at(uAge), 1.0);
        vec4 tail = projectionMatrix * viewMatrix * vec4(at(max(0.0, uAge - 0.045)), 1.0);
        if (head.w < 0.1 || tail.w < 0.1) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec2 along = (head.xy / head.w - tail.xy / tail.w) * vec2(uAspect, 1.0);
        along = length(along) > 1e-5 ? normalize(along) : vec2(0.0, 1.0);
        vec4 p = mix(tail, head, position.y);
        float width = (0.006 + 0.012 * aSeed.y) * (0.4 + 0.6 * vLeft);
        p.xy += vec2(-along.y / uAspect, along.x) * position.x * width * projectionMatrix[1][1] * 0.5;
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLeft;
      varying float vAlong;
      void main() {
        vec3 hot = mix(vec3(3.2, 0.55, 0.06), vec3(6.0, 3.6, 1.5), vLeft);
        gl_FragColor = vec4(hot, vAlong * smoothstep(0.0, 0.35, vLeft));
      }`,
  });

  const sparks = new THREE.Mesh(geometry, material);
  sparks.frustumCulled = false;
  return sparks;
}

/** Embers that keep drifting up after the work is done. */
export function createEmbers(count: number): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const start = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    start.set(
      [(Math.random() - 0.5) * 9, Math.random() * 5.5, (Math.random() - 0.65) * 5],
      i * 3,
    );
    seed[i] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(start, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uPixels: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime, uPixels;
      varying float vGlow;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.12 + 0.3 * aSeed), 5.5);
        p.x += sin(uTime * 0.5 + aSeed * 40.0) * 0.25;
        p.z += cos(uTime * 0.4 + aSeed * 70.0) * 0.2;
        vGlow = (0.35 + 0.65 * sin(uTime * (1.0 + 2.0 * aSeed) + aSeed * 90.0) * 0.5 + 0.3)
          * smoothstep(0.0, 0.6, p.y) * (1.0 - smoothstep(3.0, 5.5, p.y));
        vec4 view = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = uPixels * (0.006 + 0.012 * aSeed) / max(0.5, -view.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying float vGlow;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(4.0, 1.3, 0.25), uAmount * max(0.0, vGlow) * smoothstep(1.0, 0.1, d));
      }`,
  });

  const embers = new THREE.Points(geometry, material);
  embers.frustumCulled = false;
  return embers;
}
