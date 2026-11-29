import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode, type DepthOfFieldEffect } from "postprocessing";
import * as THREE from "three";
import { CROWN_H, createMacroVeneerGeometry, createToothGeometry, type ShapeKey } from "./geometry";
import { createBodyTexture, createGlowTexture, createSurfaceNormal, createTransmissionTexture } from "./textures";
import { FIT_INDEX, archLayout, toothTransform } from "./arcade";
import { onFrame } from "../lib/scroll";
import { film } from "./filmState";

/*
 * O filme da página: uma lente de resina em macro que, conforme a rolagem,
 * é inspecionada (Avaliação), vista de perfil e ganha cor/formato (Planejamento)
 * e por fim pousa num incisivo enquanto a arcada surge da penumbra (Aplicação).
 * Sem controles: só rolagem (film.progress) e um parallax leve do mouse.
 */


const BG = "#070606";
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const damp = (a: number, b: number, l: number, dt: number) => a + (b - a) * (1 - Math.exp(-l * dt));
const smooth = (t: number) => t * t * (3 - 2 * t);

type Keys = [number, number][];
function kf(p: number, k: Keys) {
  if (p <= k[0][0]) return k[0][1];
  for (let i = 0; i < k.length - 1; i++) {
    const [p0, v0] = k[i];
    const [p1, v1] = k[i + 1];
    if (p <= p1) return v0 + (v1 - v0) * smooth((p - p0) / (p1 - p0));
  }
  return k[k.length - 1][1];
}

function sceneTime(t: number) {
  const o = (window as unknown as { __macroT?: number }).__macroT;
  return typeof o === "number" ? o : t;
}

const SHAPE_W: Record<ShapeKey, [number, number]> = { oval: [0, 0], quadrado: [1, 0], triangular: [0, 1] };

/** coreografia por capítulo — valores para desktop (w=1) e celular (w=0) */
function choreo(p: number, w: number) {
  const mix = (a: number, b: number) => b + (a - b) * w; // a = desktop, b = celular
  return {
    // lente flutuando (antes de encaixar)
    vx: kf(p, [[0, mix(0.56, 0)], [0.12, mix(0.56, 0)], [0.32, mix(0.62, 0)], [0.55, mix(0.6, 0)], [0.68, mix(0.85, 0.1)]]),
    vy: kf(p, [[0, mix(0, 0.42)], [0.12, mix(0, 0.42)], [0.32, mix(0.05, 0.42)], [0.55, mix(0.05, 0.42)], [0.68, mix(0.15, 0.5)]]),
    vz: kf(p, [[0, 0], [0.12, 0], [0.32, 0.15], [0.55, 0.1], [0.68, 0]]),
    rx: kf(p, [[0, 0.22], [0.14, 0.2], [0.32, 0.06], [0.55, 0.12], [0.68, 0.1]]),
    ry: kf(p, [[0, -0.92], [0.12, -0.9], [0.32, -0.22], [0.45, -0.7], [0.55, -1.38], [0.68, -0.9]]),
    rz: kf(p, [[0, 0.24], [0.32, 0.06], [0.55, 0.16], [0.68, 0.1]]),
    vs: kf(p, [[0, mix(0.86, 0.52)], [0.12, mix(0.86, 0.52)], [0.32, mix(0.74, 0.5)], [0.55, mix(0.7, 0.48)], [0.68, mix(0.6, 0.4)]]),
    // encaixe na arcada
    fit: easeInOut(clamp01((p - 0.72) / 0.16)),
    // arcada surge do fundo (à direita no desktop)
    ax: mix(0.95, 0.05),
    ay: mix(-0.3, 0.3),
    as: mix(0.5, 0.32),
    az: kf(p, [[0, -8], [0.6, -8], [0.8, 0]]),
    // câmera
    cx: kf(p, [[0, 0], [0.12, 0], [0.32, mix(0.12, 0)], [0.6, mix(0.08, 0)], [0.82, mix(-1.6, -1.2)], [1, mix(-1.8, -1.3)]]),
    cy: kf(p, [[0, 0], [0.6, 0], [0.82, mix(-0.25, 0.05)], [1, mix(-0.3, 0.0)]]),
    cz: kf(p, [[0, 4.4], [0.12, 4.4], [0.32, 4.0], [0.6, 4.1], [0.82, mix(4.6, 5.6)], [1, mix(4.4, 5.4)]]),
    tx: kf(p, [[0, 0], [0.6, mix(0.08, 0)], [0.82, mix(0.25, -0.05)], [1, mix(0.3, -0.05)]]),
    ty: kf(p, [[0, 0], [0.6, mix(0, 0.1)], [0.82, mix(-0.12, 0.05)], [1, mix(-0.12, 0.05)]]),
    tz: kf(p, [[0, 0], [0.6, 0], [0.82, -0.3], [1, -0.3]]),
  };
}

function Film({ onReady }: { onReady: () => void }) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const veneer = useRef<THREE.Mesh>(null!);
  const arcade = useRef<THREE.Group>(null!);
  const key = useRef<THREE.DirectionalLight>(null!);
  const back = useRef<THREE.DirectionalLight>(null!);
  const glow = useRef<THREE.Mesh>(null!);

  const assets = useMemo(() => {
    // ---- lente
    const geometry = createMacroVeneerGeometry();
    const trans = {
      uBackDir: { value: new THREE.Vector3(0.4, 0.2, -1).normalize() },
      uTransColor: { value: new THREE.Color("#ffb877") },
      uTrans: { value: 1.3 },
    };
    const veneerMat = new THREE.MeshPhysicalMaterial({
      color: "#ffffff",
      map: createBodyTexture(),
      normalMap: createSurfaceNormal(),
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.2,
      transmission: 0.95,
      transmissionMap: createTransmissionTexture(),
      thickness: 0.45,
      thicknessMap: createTransmissionTexture(),
      ior: 1.5,
      attenuationColor: new THREE.Color("#f0c896"),
      attenuationDistance: 0.6,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      sheen: 0.35,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color("#fff0dc"),
      iridescence: 0.1,
      iridescenceIOR: 1.3,
      envMapIntensity: 1.9,
    });
    veneerMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, trans);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aThick;\nvarying float vThick;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvThick = aThick;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uBackDir;\nuniform vec3 uTransColor;\nuniform float uTrans;\nvarying float vThick;")
        .replace(
          "#include <opaque_fragment>",
          `{
            vec3 Vd = normalize(vViewPosition);
            vec3 Hd = normalize(uBackDir + normal * 0.35);
            float tr = pow(clamp(dot(Vd, -Hd), 0.0, 1.0), 2.6);
            float thin = 1.0 - smoothstep(0.15, 1.0, vThick);
            #ifdef USE_MAP
              float inc = 1.0 - smoothstep(0.0, 0.3, vMapUv.y);
              outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.78, 0.8, 0.84), inc * 0.55);
              thin *= 1.0 - inc * 0.8;
            #endif
            outgoingLight += uTransColor * tr * (0.25 + thin) * uTrans;
            float rim = pow(1.0 - clamp(dot(Vd, normal), 0.0, 1.0), 3.0);
            outgoingLight += uTransColor * rim * 0.22 * uTrans * (0.4 + thin);
          }
          #include <opaque_fragment>`,
        );
    };
    veneerMat.customProgramCacheKey = () => "film-veneer";

    // ---- arcada
    const layout = archLayout();
    const toothGeo = createToothGeometry();
    const toothMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      color: "#c4b9a7",
      roughness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      sheen: 0.1,
      sheenColor: new THREE.Color("#fff4e6"),
      specularIntensity: 0.7,
      envMapIntensity: 0.85,
    });
    const rootMat = toothMat.clone();
    rootMat.transparent = true;
    rootMat.depthWrite = false;
    rootMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFade = { value: new THREE.Vector2(CROWN_H - 0.1, CROWN_H + 0.45) };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vLocalY;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvLocalY = transformed.y;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec2 uFade;\nvarying float vLocalY;")
        .replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a *= 1.0 - smoothstep(uFade.x, uFade.y, vLocalY);");
    };
    rootMat.customProgramCacheKey = () => "film-root";
    // o dente que recebe a lente começa um pouco mais "natural" (fosco)
    const natMat = toothMat.clone();
    natMat.color.set("#ece0cb");
    natMat.roughness = 0.34;
    natMat.clearcoat = 0.4;
    const teeth = layout.map((t, i) => {
      const m = new THREE.Mesh(toothGeo, [i === FIT_INDEX ? natMat : toothMat, rootMat]);
      m.updateMorphTargets();
      toothTransform(t, m);
      return m;
    });

    const glowMat = new THREE.MeshBasicMaterial({
      map: createGlowTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      color: new THREE.Color(1.25, 1.0, 0.78),
    });

    // auxiliares para interpolar a pose flutuante → pose encaixada
    const floatRoot = new THREE.Object3D();
    const floatInner = new THREE.Object3D();
    floatInner.position.set(0, -0.5, -0.22);
    floatInner.scale.set(1, 1.16, 1);
    floatRoot.add(floatInner);

    return { geometry, veneerMat, trans, teeth, toothGeo, toothMat, rootMat, natMat, glowMat, floatRoot, floatInner };
  }, []);

  useEffect(() => {
    scene.fog = new THREE.Fog(BG, 5.6, 10.5);
    return () => {
      scene.fog = null;
      const a = assets;
      a.geometry.dispose();
      a.toothGeo.dispose();
      [a.veneerMat, a.toothMat, a.rootMat, a.natMat, a.glowMat].forEach((m) => m.dispose());
    };
  }, [assets, scene]);

  const mem = useRef({
    frames: 0,
    ready: false,
    px: 0,
    py: 0,
    morph: [0, 0],
    lensC: new THREE.Color(),
    toothC: new THREE.Color(),
    p: 0,
    v: {
      fp: new THREE.Vector3(),
      fq: new THREE.Quaternion(),
      fs: new THREE.Vector3(),
      tp: new THREE.Vector3(),
      tq: new THREE.Quaternion(),
      ts: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      look: new THREE.Vector3(),
    },
  });

  useFrame((state, rawDt) => {
    const m = mem.current;
    const v = m.v;
    const dt = Math.min(Math.max(rawDt, 0.0001), 1 / 20);
    const t = sceneTime(state.clock.elapsedTime);
    if (!m.ready && ++m.frames > 2) {
      m.ready = true;
      onReady();
    }
    const reduced = film.reduced;
    const intro = film.introAt < 0 ? 0 : reduced ? 1 : clamp01((t - film.introAt) / 3.2);
    const idle = reduced ? 0 : t;
    // progresso suavizado (a rolagem nativa no celular chega "em degraus")
    m.p = damp(m.p, film.progress, reduced ? 60 : 9, dt);
    const p = m.p;
    const c = choreo(p, film.wide);
    m.px = damp(m.px, film.mx, 2.5, dt);
    m.py = damp(m.py, film.my, 2.5, dt);

    // ---- câmera
    camera.position.set(c.cx + m.px * 0.06, c.cy - m.py * 0.04, c.cz);
    v.look.set(c.tx, c.ty, c.tz);
    camera.lookAt(v.look);

    // ---- pose flutuante da lente
    const a = assets;
    const fr = a.floatRoot;
    fr.position.set(c.vx, c.vy + 0.02 * Math.sin(idle * 0.6), c.vz);
    fr.rotation.set(
      c.rx + 0.05 * Math.sin(idle * 0.37) + m.py * 0.06,
      c.ry + 0.12 * Math.sin(idle * 0.23) + m.px * 0.1 + (1 - easeOut(intro)) * -0.45,
      c.rz + 0.03 * Math.sin(idle * 0.31),
    );
    fr.scale.setScalar(c.vs * (0.9 + 0.1 * easeOut(intro)));
    fr.updateMatrixWorld(true);
    a.floatInner.matrixWorld.decompose(v.fp, v.fq, v.fs);

    // ---- arcada e pose encaixada
    arcade.current.position.set(c.ax, c.ay, c.az);
    arcade.current.scale.setScalar(c.as);
    arcade.current.visible = c.az > -7.9;
    arcade.current.updateMatrixWorld(true);
    a.teeth[FIT_INDEX].matrixWorld.decompose(v.tp, v.tq, v.ts);
    const f = c.fit;
    veneer.current.position.lerpVectors(v.fp, v.tp, f);
    veneer.current.quaternion.slerpQuaternions(v.fq, v.tq, f);
    veneer.current.scale.lerpVectors(v.fs, v.ts, f);
    // o dente natural ganha brilho quando a lente encaixa
    a.natMat.clearcoat = 0.4 + 0.6 * f;

    // ---- luzes
    const sweep = easeInOut(intro);
    key.current.position.set(-4 + 6.5 * sweep + 0.6 * Math.sin(idle * 0.4), 2.4, 2.6);
    key.current.intensity = (0.15 + 1.35 * easeOut(intro * 1.3)) * (1 - 0.35 * clamp01((p - 0.66) / 0.15));
    back.current.intensity = 0.4 + 2.2 * easeOut((intro - 0.15) * 1.4);
    a.trans.uTrans.value = (0.2 + 1.1 * easeOut((intro - 0.1) * 1.3)) * (1 - 0.6 * f);
    v.a.copy(back.current.position).applyMatrix4(camera.matrixWorldInverse);
    v.b.copy(veneer.current.position).applyMatrix4(camera.matrixWorldInverse);
    a.trans.uBackDir.value.copy(v.a.sub(v.b)).normalize();
    scene.environmentRotation.set(0, -1.2 + 2.4 * sweep + 0.25 * Math.sin(idle * 0.2) + p * 1.4, 0);

    // bokeh quente atrás da lente (some quando a arcada entra)
    glow.current.position.set(c.vx + 2.5, c.vy - 1.5, -3.6);
    glow.current.lookAt(camera.position);
    (glow.current.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.45 * easeOut((intro - 0.05) * 1.2)) * (1 - 0.7 * clamp01((p - 0.62) / 0.18));

    // ---- cor e formato (Planejamento)
    const cl = 1 - Math.exp(-dt * 5);
    m.lensC.set(film.shade.lens);
    m.toothC.set(film.shade.tooth);
    a.veneerMat.color.lerp(m.lensC, cl);
    a.veneerMat.attenuationColor.lerp(m.toothC, cl);
    const tw = SHAPE_W[film.shape];
    m.morph[0] = damp(m.morph[0], tw[0], 5, dt);
    m.morph[1] = damp(m.morph[1], tw[1], 5, dt);
    for (const o of [veneer.current, a.teeth[FIT_INDEX]]) {
      if (o.morphTargetInfluences) {
        o.morphTargetInfluences[0] = m.morph[0];
        o.morphTargetInfluences[1] = m.morph[1];
      }
    }
  });

  return (
    <>
      <mesh
        ref={veneer}
        name="film-veneer"
        geometry={assets.geometry}
        material={assets.veneerMat}
        renderOrder={2}
        onUpdate={(o) => o.updateMorphTargets()}
      />
      <group ref={arcade}>
        {assets.teeth.map((t, i) => (
          <primitive key={i} object={t} />
        ))}
      </group>
      <mesh ref={glow} material={assets.glowMat} scale={[7.5, 6, 1]} renderOrder={-1}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <directionalLight ref={key} position={[-4, 2.4, 2.6]} intensity={0} color="#ffe9d2" />
      <directionalLight ref={back} position={[1.8, 0.6, -3.5]} intensity={0} color="#ffc185" />
      <directionalLight position={[-3, -1, 1]} intensity={0.12} color="#cfd6ff" />
    </>
  );
}

/** foco: "puxa" na entrada e acompanha a lente; no fim, a arcada */
function Focus() {
  const dof = useRef<DepthOfFieldEffect>(null);
  const tgt = useMemo(() => new THREE.Vector3(), []);
  const scene = useThree((s) => s.scene);
  useFrame((state) => {
    const d = dof.current;
    if (!d) return;
    const t = sceneTime(state.clock.elapsedTime);
    const intro = film.introAt < 0 ? 0 : film.reduced ? 1 : clamp01((t - film.introAt) / 2.6);
    d.bokehScale = 0.45 + 7 * (1 - easeOut(intro));
    const v = scene.getObjectByName("film-veneer");
    if (v) tgt.copy(v.position);
    d.target = tgt;
  });
  return <DepthOfField ref={dof} focalLength={0.03} bokehScale={8} height={480} />;
}

function Driver({ active }: { active: boolean }) {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    if (!active) return;
    return onFrame((time) => advance(time));
  }, [active, advance]);
  return null;
}

export default function FilmScene({
  active,
  maxDpr,
  effects,
  onReady,
}: {
  active: boolean;
  maxDpr: number;
  effects: boolean;
  onReady: () => void;
}) {
  return (
    <Canvas
      frameloop="never"
      dpr={[1, maxDpr]}
      gl={{ antialias: false, alpha: false, stencil: false, depth: true, powerPreference: "high-performance" }}
      camera={{ fov: 22, position: [0, 0, 4.4], near: 0.1, far: 40 }}
      style={{ pointerEvents: "none" }}
    >
      <color attach="background" args={[BG]} />
      <Driver active={active} />
      <Suspense fallback={null}>
        <Environment files="/hdr/studio.hdr" environmentIntensity={0.75} />
        <Film onReady={onReady} />
        <EffectComposer multisampling={effects ? 4 : 0} enableNormalPass={false}>
          {effects ? <Focus /> : <></>}
          <Bloom mipmapBlur intensity={0.3} luminanceThreshold={0.9} luminanceSmoothing={0.15} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.22} darkness={0.72} />
          <Noise opacity={0.028} />
        </EffectComposer>
      </Suspense>
    </Canvas>
  );
}
