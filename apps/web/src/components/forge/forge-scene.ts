import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

import { layoutWord } from "./forge-glyphs";
import { createEmbers, createSparks, forged, tickForged } from "./forge-materials";
import {
  ANVIL_HEIGHT,
  HAMMER_HALF,
  HAMMER_REACH,
  anvilGeometry,
  hammerGeometries,
  letterGeometry,
} from "./forge-models";
import { HITS, INTRO_END, forgeFrame, heroLayout, type HeroLayout } from "./forge-timeline";

const NIGHT = 0x0d0d13;
const STUMP_HEIGHT = 0.85;
const FACE_Y = STUMP_HEIGHT + ANVIL_HEIGHT;
const BAR_HEIGHT = 0.2;
const RAISED = 1.12;
const FOV = 30;
/** Width of the anvil with the hammer resting on it. */
const ANVIL_SPAN = 4.1;
const MAX_PIXELS = 3840 * 2160;

export interface ForgeScene {
  /** Builds the shaders in the background, so the first frame does not stall. */
  prepare(): Promise<void>;
  /** Draws the moment `time`; `idle` keeps running and moves only small things. */
  render(time: number, idle?: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Where the visitor points, -1 to 1 on both axes. */
  point(x: number, y: number): void;
  dispose(): void;
}

/** Strip lights in a dark room: what the metal reflects. */
function createSurroundings(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x07070b);
  const geometry = new THREE.BoxGeometry();
  const lights: [color: number, power: number, position: [number, number, number], size: [number, number, number]][] = [
    [0xdfe8ff, 11, [-4, 7, 3], [5, 0.2, 1.6]],
    [0xdfe8ff, 5, [6, 5, 5], [0.3, 5, 1.4]],
    [0xffa25a, 6, [-7, 1.5, 0], [0.3, 2.6, 5]],
    [0x8fb8ff, 3.5, [2, 3, -8], [9, 1.1, 0.3]],
    [0xe9edff, 2.1, [-3, 3.4, 10], [9, 2.4, 0.3]],
    [0xb9cbff, 1.1, [7, 1.2, 9], [3, 5, 0.3]],
    [0xff6a26, 1.6, [0, -6, 3], [9, 0.3, 5]],
  ];
  const materials = lights.map(([color, power, position, size]) => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(power),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.scale.set(...size);
    room.add(mesh);
    return material;
  });

  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.03);
  generator.dispose();
  geometry.dispose();
  materials.forEach((material) => material.dispose());
  return target;
}

/** Throws when the browser cannot do WebGL 2; the caller shows the flat page. */
export function createForgeScene(canvas: HTMLCanvasElement): ForgeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NIGHT);
  const fog = new THREE.Fog(NIGHT, 9, 20);
  scene.fog = fog;
  const surroundings = createSurroundings(renderer);
  scene.environment = surroundings.texture;

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  scene.add(camera);

  /* The workshop */

  const steel = forged({ color: 0x6d7078, roughness: 0.42, grain: [5, 5, 5], depth: 0.085, polishTop: true });
  const headSteel = forged({ color: 0x7d808a, roughness: 0.34, grain: [9, 9, 9], depth: 0.06 });
  const ash = forged({ color: 0x8a5a34, metalness: 0, roughness: 0.62, grain: [2.5, 34, 34], depth: 0.05 });
  const oak = forged({ color: 0x4a3222, metalness: 0, roughness: 0.9, grain: [16, 1.6, 16], depth: 0.3 });
  const ground = forged({ color: 0x25252c, metalness: 0.2, roughness: 0.75, grain: [2.2, 2.2, 2.2], depth: 0 });
  const barHeat = { value: 0 };
  const barSteel = forged({ color: 0x3a3a40, roughness: 0.6, grain: [9, 9, 9], depth: 0.1, heat: barHeat });
  const wordHeat = { value: 0 };
  const wordSteel = forged({
    color: 0xd3d6df,
    roughness: 0.3,
    grain: [0.8, 0.8, 0.8],
    depth: 0.05,
    heat: wordHeat,
    coolFrom: [-5, 5],
  });
  const materials = [steel, headSteel, ash, oak, ground, barSteel, wordSteel];

  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const floor = add(scene, new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), ground);
  floor.castShadow = false;

  const bench = new THREE.Group();
  bench.rotation.y = 0.32;
  scene.add(bench);
  add(bench, new THREE.CylinderGeometry(0.92, 1.0, STUMP_HEIGHT, 56).translate(0, STUMP_HEIGHT / 2, 0), oak);
  for (const y of [0.2, 0.68]) {
    add(bench, new THREE.CylinderGeometry(0.99 - y * 0.06, 0.995 - y * 0.06, 0.08, 72, 1, true).translate(0, y, 0), steel);
  }
  add(bench, anvilGeometry().translate(0, STUMP_HEIGHT, 0), steel);
  const bar = add(bench, new RoundedBoxGeometry(0.62, BAR_HEIGHT, 0.26, 4, 0.035).translate(0, BAR_HEIGHT / 2, 0), barSteel);
  bar.position.set(0, FACE_Y, 0);

  const swing = new THREE.Group();
  swing.rotation.y = -0.62;
  bench.add(swing);
  const hammer = new THREE.Group();
  hammer.position.x = HAMMER_REACH;
  swing.add(hammer);
  const { head, handle } = hammerGeometries();
  add(hammer, head.translate(-HAMMER_REACH, 0, 0), headSteel);
  add(hammer, handle.translate(-HAMMER_REACH, 0, 0), ash);

  /* The name */

  const word = new THREE.Group();
  scene.add(word);
  let layout: HeroLayout = heroLayout(1.78);
  let wordWidth = 1;
  const letterGeometries = new Map<string, THREE.BufferGeometry>();

  const setWord = (rows: readonly string[]): void => {
    word.clear();
    const placed = layoutWord(rows);
    wordWidth = placed.width;
    for (const { letter, glyph, x, y } of placed.letters) {
      let geometry = letterGeometries.get(letter);
      if (!geometry) {
        geometry = letterGeometry(glyph);
        letterGeometries.set(letter, geometry);
      }
      const mesh = new THREE.Mesh(geometry, wordSteel);
      // A gentle curve, so each letter catches the lights a little differently.
      mesh.position.set(x, y, (x / placed.width) ** 2 * 7);
      mesh.rotation.y = -(x / placed.width) * 0.42;
      word.add(mesh);
    }
  };
  setWord(layout.rows);

  /* Light and fire */

  const key = new THREE.SpotLight(0xdbe6ff, 130, 0, 0.5, 0.7, 2);
  key.position.set(-3.6, 7.2, 4.4);
  key.target.position.set(0, 1.4, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 3;
  key.shadow.camera.far = 16;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 5;
  const rim = new THREE.SpotLight(0x86b4ff, 60, 0, 0.7, 0.8, 2);
  rim.position.set(4.5, 4.2, -5);
  rim.target.position.set(0, 1.6, 0);
  const fire = new THREE.PointLight(0xff7a2a, 0, 0, 2);
  scene.add(key, key.target, rim, rim.target, fire);

  const strike = new THREE.Vector3(0, FACE_Y + 0.05, 0);
  const sparks = [
    createSparks(260, 0.72, strike),
    createSparks(380, 0.85, strike),
    createSparks(1500, 1.35, strike),
  ];
  const embers = createEmbers(170);
  scene.add(...sparks, embers);

  /* Picture */

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.17, 0.45, 1);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let aspect = 1.78;
  let hasShadows = false;
  const pointer = new THREE.Vector2();
  const lean = new THREE.Vector2();
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  // Scratch objects, so drawing a frame allocates nothing.
  const nearPosition = new THREE.Vector3();
  const farPosition = new THREE.Vector3();
  const nearTarget = new THREE.Vector3(0, FACE_Y - 0.12, 0);
  const farTarget = new THREE.Vector3();
  const look = new THREE.Vector3();
  const inBar = new THREE.Vector3(0, FACE_Y + 0.05, 0);
  const inView = new THREE.Vector3();
  const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0.32));

  const render = (time: number, idle = 0): void => {
    const frame = forgeFrame(time);
    // Nothing that casts a shadow moves once the hammer rests. The first frame
    // always needs them: it is the last one for a visitor who skips the film.
    renderer.shadowMap.autoUpdate = time < INTRO_END || !hasShadows;
    hasShadows = true;
    lean.lerp(pointer, 0.06);

    /* Hammer and bar */
    const barHeight = BAR_HEIGHT * frame.barHeight;
    hammer.rotation.z = -frame.hammer * RAISED;
    hammer.position.y = FACE_Y + barHeight + HAMMER_HALF;
    bar.visible = frame.barHeight > 0.01;
    bar.scale.set(1 + (1 - frame.barHeight) * 0.7, Math.max(0.01, frame.barHeight), 1 + (1 - frame.barHeight) * 0.5);
    barHeat.value = frame.barHeat;

    /* Camera: close to the anvil, then back until everything has its place */
    const wide = Math.max(1, 1.15 / aspect);
    const push = Math.min(time, HITS[2]) * 0.16;
    nearPosition.set(1.0, FACE_Y + 0.75, (5.0 - push) * wide);

    const distance = ANVIL_SPAN / (layout.anvilWidth * 2 * tanHalf * aspect);
    const viewHeight = 2 * tanHalf * distance;
    farTarget.set(
      0.35 - (layout.anvilX - 0.5) * viewHeight * aspect,
      1.35 + (layout.anvilY - 0.5) * viewHeight,
      0,
    );
    farPosition.set(farTarget.x + 0.5, farTarget.y + distance * 0.1, distance);

    camera.position.lerpVectors(nearPosition, farPosition, frame.pullBack);
    look.lerpVectors(nearTarget, farTarget, frame.pullBack);
    camera.position.x += lean.x * 0.22;
    camera.position.y -= lean.y * 0.12;
    const jolt = frame.flash * 0.05;
    camera.position.x += Math.sin(time * 71) * jolt;
    camera.position.y += Math.sin(time * 93) * jolt;
    camera.lookAt(look);
    camera.updateMatrixWorld();
    // Hides the far end of the floor, never the anvil: a tall screen stands
    // much further back to fit it in.
    const reach = camera.position.distanceTo(look);
    fog.near = reach + 1.5;
    fog.far = reach + 12;

    /* The word: out of the bar, up to the camera, back to its place */
    word.visible = frame.rise > 0;
    if (word.visible) {
      const depth = 0.55 * reach;
      const viewH = 2 * tanHalf * depth;
      const size = (layout.wordWidth * viewH * aspect * frame.wordScale) / wordWidth;
      const drift = Math.sin(idle * 0.6) * 0.004;
      inView
        .set(0, (0.5 - layout.wordY + drift) * viewH * frame.pullBack, -depth)
        .applyMatrix4(camera.matrixWorld);
      word.position.lerpVectors(inBar, inView, frame.rise);
      word.quaternion.slerpQuaternions(flat, camera.quaternion, Math.min(1, frame.rise * 1.15));
      word.rotateY(lean.x * 0.1);
      word.rotateX(lean.y * 0.06);
      word.scale.setScalar(Math.max(0.0001, size * Math.max(0.03, frame.rise)));
      // A last glow stays along the bottom edge, breathing slowly.
      wordHeat.value = Math.max(frame.wordHeat, 0.3 + 0.03 * Math.sin(idle * 1.3));
    }

    /* Light */
    scene.environmentIntensity = 0.75 * frame.light;
    key.intensity = 130 * frame.light;
    rim.intensity = 60 * frame.light;
    fire.intensity = frame.barHeat * 5 + frame.flash * 34 + frame.wordHeat * frame.rise * 12 + 5 * frame.pullBack;
    fire.position.set(0, FACE_Y + 0.4 + frame.rise * 0.5, 0.5);

    sparks.forEach((burst, i) => {
      const age = frame.sinceHit[i]!;
      burst.visible = age >= 0 && age < 2.2;
      burst.material.uniforms.uAge!.value = age;
    });
    embers.material.uniforms.uTime!.value = time + idle;
    embers.material.uniforms.uAmount!.value = 0.75 * Math.min(1, time / 2);
    tickForged(materials, time + idle);

    composer.render();
  };

  return {
    async prepare() {
      // The scene is drawn into the composer's target, and a shader is built
      // for the kind of target that is set at that moment.
      renderer.setRenderTarget(target);
      const compiled = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      await compiled;
    },

    render,

    point(x, y) {
      pointer.set(x, y);
    },

    resize(width, height, pixelRatio) {
      aspect = width / height;
      const ratio = Math.min(pixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      // A glow has no fine detail to lose, and this is a quarter of the work.
      bloom.setSize((width * ratio) / 2, (height * ratio) / 2);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      for (const burst of sparks) {
        burst.material.uniforms.uAspect!.value = aspect;
      }
      embers.material.uniforms.uPixels!.value = (height * ratio) / tanHalf;

      const next = heroLayout(aspect);
      if (next.rows !== layout.rows) {
        setWord(next.rows);
      }
      layout = next;
    },

    dispose() {
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose();
        }
      });
      letterGeometries.forEach((geometry) => geometry.dispose());
      [...materials, ...sparks.map((burst) => burst.material), embers.material].forEach((material) =>
        material.dispose(),
      );
      key.dispose();
      surroundings.dispose();
      bloom.dispose();
      composer.dispose();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
