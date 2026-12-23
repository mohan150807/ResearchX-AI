import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Pre-allocated math helpers for zero GC inside the render loop
const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _color = new THREE.Color();

function createHemisphereGeometry(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.95, 28, 22);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Flatten medial wall facing longitudinal fissure
    if (side === -1 && x > 0) x *= 0.28;
    if (side === 1 && x < 0) x *= 0.28;

    // Anatomical proportions: elongated anterior-posterior (Z), slightly domed (Y)
    x *= 0.72;
    y *= 0.86;
    z *= 1.32;

    // Slight frontal taper and temporal bulge
    const frontalFactor = THREE.MathUtils.clamp((z + 1.25) / 2.5, 0, 1);
    const widthScale = 0.82 + Math.sin(frontalFactor * Math.PI) * 0.28;
    x *= widthScale;

    // Flatten inferior surface slightly and pull temporal lobe slightly downward/outward
    if (y < -0.1) {
      y *= 0.62;
      if (z > -0.35 && z < 0.55) {
        const temporal = Math.sin(((z + 0.35) / 0.9) * Math.PI);
        y -= temporal * 0.14;
        x += side * temporal * 0.08;
      }
    }

    // Multi-frequency cortical gyri / sulci folding displacement
    const fold =
      Math.sin(x * 7.5 + z * 5.2) * 0.042 +
      Math.cos(y * 8.4 - z * 6.5) * 0.036 +
      Math.sin((x + y) * 11.0 + z * 8.0) * 0.018;

    const len = Math.hypot(x, y, z) || 1;
    x += (x / len) * fold;
    y += (y / len) * fold;
    z += (z / len) * fold;

    // Slight outward offset from midline fissure
    x += side * 0.34;
    y += 0.22;

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

function createCerebellumLobe(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.42, 18, 14);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.88;
    let y = pos.getY(i) * 0.68;
    let z = pos.getZ(i) * 0.78;
    // Fine horizontal folia ridges characteristic of cerebellum
    const folia = Math.sin(y * 26.0) * 0.022;
    x += (x / (Math.hypot(x, z) || 1)) * folia;
    z += (z / (Math.hypot(x, z) || 1)) * folia;
    pos.setXYZ(i, x + side * 0.28, y - 0.56, z - 0.62);
  }

  geo.computeVertexNormals();
  return geo;
}

function sampleSurfacePoints(geometries: THREE.BufferGeometry[], targetCount: number): THREE.Vector3[] {
  const allVerts: THREE.Vector3[] = [];
  for (const g of geometries) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const step = Math.max(1, Math.floor(pos.count / 120));
    for (let i = 0; i < pos.count; i += step) {
      allVerts.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
  }
  const picked: THREE.Vector3[] = [];
  if (allVerts.length === 0) return picked;
  // Deterministic evenly spread sampling across both hemispheres & cerebellum
  const stride = Math.max(1, Math.floor(allVerts.length / targetCount));
  for (let i = 0; i < allVerts.length && picked.length < targetCount; i += stride) {
    picked.push(allVerts[i]);
  }
  return picked;
}

export function HolographicBrain3D() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 440;
    const height = container.clientHeight || 440;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 40);
    camera.position.set(0, 0.25, 5.4);
    camera.lookAt(0, 0.0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    // Mandatory studio environment map for metallic/glass holographic depth
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Balanced cool/cyan/violet lighting rig
    const hemiLight = new THREE.HemisphereLight(0x67e8f9, 0x1e1b4b, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 2.2);
    keyLight.position.set(4, 5, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa855f7, 1.9);
    rimLight.position.set(-4, -2, -3);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight(0x22d3ee, 3.2, 8);
    coreLight.position.set(0, -0.3, 0.4);
    scene.add(coreLight);

    // Disposables registry
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    // Root composite 3D brain assembly
    const brainRoot = new THREE.Group();
    brainRoot.rotation.y = -0.58;
    brainRoot.rotation.x = 0.06;
    scene.add(brainRoot);

    const brainCoreGroup = new THREE.Group();
    brainRoot.add(brainCoreGroup);

    // 1. Left & Right Cerebral Hemispheres (translucent core + wireframe cortex)
    const leftGeo = createHemisphereGeometry(-1);
    const rightGeo = createHemisphereGeometry(1);
    geometries.push(leftGeo, rightGeo);

    const cortexShellMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b4f8c,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.42,
      roughness: 0.3,
      metalness: 0.25,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const cortexWireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materials.push(cortexShellMat, cortexWireMat);

    const leftShell = new THREE.Mesh(leftGeo, cortexShellMat);
    const rightShell = new THREE.Mesh(rightGeo, cortexShellMat);
    const leftWire = new THREE.Mesh(leftGeo, cortexWireMat);
    const rightWire = new THREE.Mesh(rightGeo, cortexWireMat);
    brainCoreGroup.add(leftShell, rightShell, leftWire, rightWire);

    // 2. Cerebellum Lobes
    const cbLeftGeo = createCerebellumLobe(-1);
    const cbRightGeo = createCerebellumLobe(1);
    geometries.push(cbLeftGeo, cbRightGeo);

    const cbWireMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    materials.push(cbWireMat);

    brainCoreGroup.add(
      new THREE.Mesh(cbLeftGeo, cortexShellMat),
      new THREE.Mesh(cbRightGeo, cortexShellMat),
      new THREE.Mesh(cbLeftGeo, cbWireMat),
      new THREE.Mesh(cbRightGeo, cbWireMat)
    );

    // 3. Brainstem (curved TubeGeometry descending toward pedestal)
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.25, -0.1),
      new THREE.Vector3(0, -0.68, -0.18),
      new THREE.Vector3(0, -1.08, -0.24),
      new THREE.Vector3(0, -1.35, -0.28),
    ]);
    const stemGeo = new THREE.TubeGeometry(stemCurve, 18, 0.145, 10, false);
    const stemMat = new THREE.MeshPhysicalMaterial({
      color: 0x1d4ed8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.65,
      roughness: 0.35,
      metalness: 0.4,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const stemWireMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(stemGeo);
    materials.push(stemMat, stemWireMat);
    brainCoreGroup.add(new THREE.Mesh(stemGeo, stemMat), new THREE.Mesh(stemGeo, stemWireMat));

    // 4. Inner Corpus Callosum / Glowing Core Energy Heart
    const innerCoreGeo = new THREE.IcosahedronGeometry(0.45, 1);
    const innerCoreMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(innerCoreGeo);
    materials.push(innerCoreMat);
    const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
    innerCore.position.set(0, 0.18, 0.0);
    brainCoreGroup.add(innerCore);

    // 5. Instanced Glowing Synapse Nodes across the cortical surface
    const nodePoints = sampleSurfacePoints([leftGeo, rightGeo, cbLeftGeo, cbRightGeo], 165);
    const nodeGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const nodeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(nodeGeo);
    materials.push(nodeMat);

    const nodeInstances = new THREE.InstancedMesh(nodeGeo, nodeMat, nodePoints.length);
    nodeInstances.frustumCulled = false;
    const nodePhases = new Float32Array(nodePoints.length);
    for (let i = 0; i < nodePoints.length; i++) {
      const p = nodePoints[i];
      nodePhases[i] = i * 0.43;
      _dummy.position.copy(p);
      _dummy.scale.setScalar(0.8 + (i % 4) * 0.25);
      _dummy.updateMatrix();
      nodeInstances.setMatrixAt(i, _dummy.matrix);
      _color.setHex(i % 5 === 0 ? 0xc084fc : i % 3 === 0 ? 0xe0f2fe : 0x22d3ee);
      nodeInstances.setColorAt(i, _color);
    }
    nodeInstances.instanceMatrix.needsUpdate = true;
    if (nodeInstances.instanceColor) nodeInstances.instanceColor.needsUpdate = true;
    brainCoreGroup.add(nodeInstances);

    // 6. Synaptic Connection Lattice connecting nearby nodes
    const linePositions: number[] = [];
    const pulseSegments: Array<{ a: THREE.Vector3; b: THREE.Vector3; offset: number; speed: number }> = [];
    for (let i = 0; i < nodePoints.length; i++) {
      const a = nodePoints[i];
      let linked = 0;
      for (let j = i + 1; j < nodePoints.length && linked < 3; j++) {
        const b = nodePoints[j];
        const dist = a.distanceTo(b);
        if (dist > 0.16 && dist < 0.56) {
          linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
          if (pulseSegments.length < 44 && (i + j) % 3 === 0) {
            pulseSegments.push({ a, b, offset: (i * 0.17) % 1, speed: 0.28 + (j % 5) * 0.08 });
          }
          linked++;
        }
      }
    }
    const synapseLineGeo = new THREE.BufferGeometry();
    synapseLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const synapseLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(synapseLineGeo);
    materials.push(synapseLineMat);
    brainCoreGroup.add(new THREE.LineSegments(synapseLineGeo, synapseLineMat));

    // 7. Traveling Neural Signal Pulses along the synaptic arcs
    const pulsePositions = new Float32Array(pulseSegments.length * 3);
    const pulseGeo = new THREE.BufferGeometry();
    pulseGeo.setAttribute('position', new THREE.BufferAttribute(pulsePositions, 3));
    const pulseMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 0.095,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    geometries.push(pulseGeo);
    materials.push(pulseMat);
    const pulsePoints = new THREE.Points(pulseGeo, pulseMat);
    brainCoreGroup.add(pulsePoints);

    // 8. 3D Tilted Orbital Energy Rings around the brain
    const ringGroup = new THREE.Group();
    brainRoot.add(ringGroup);

    const ringSpecs = [
      { radius: 1.88, tube: 0.014, color: 0x22d3ee, rotX: 1.32, rotY: 0.22, opacity: 0.72 },
      { radius: 2.12, tube: 0.011, color: 0x818cf8, rotX: 1.18, rotY: -0.45, opacity: 0.56 },
      { radius: 1.66, tube: 0.01, color: 0x67e8f9, rotX: 1.48, rotY: 0.12, opacity: 0.48 },
    ];

    const orbitMeshes: THREE.Group[] = [];
    for (const spec of ringSpecs) {
      const holder = new THREE.Group();
      holder.rotation.set(spec.rotX, spec.rotY, 0);

      const rGeo = new THREE.TorusGeometry(spec.radius, spec.tube, 8, 96);
      const rMat = new THREE.MeshBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      geometries.push(rGeo);
      materials.push(rMat);
      holder.add(new THREE.Mesh(rGeo, rMat));

      // Orbiting photon bead on each ring
      const beadGeo = new THREE.SphereGeometry(0.055, 10, 10);
      const beadMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      geometries.push(beadGeo);
      materials.push(beadMat);
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.position.set(spec.radius, 0, 0);
      holder.add(bead);

      ringGroup.add(holder);
      orbitMeshes.push(holder);
    }

    // 9. Pedestal Vertical Energy Projection Beam Cone beneath brainstem
    const beamGeo = new THREE.CylinderGeometry(0.75, 1.38, 1.1, 24, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    geometries.push(beamGeo);
    materials.push(beamMat);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, -1.55, 0);
    scene.add(beam);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer parallax tracking (smooth damped rotation)
    let targetPtrX = 0;
    let targetPtrY = 0;
    let dampedPtrX = 0;
    let dampedPtrY = 0;

    const handlePointerMove = (e: PointerEvent) => {
      targetPtrX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 0.45;
      targetPtrY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.25;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      const w = container.clientWidth || 440;
      const h = container.clientHeight || 440;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Animation loop with software WebGL fence-sync pacing
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateScene(elapsed: number, delta: number) {
      dampedPtrX = THREE.MathUtils.damp(dampedPtrX, targetPtrX, 4, delta);
      dampedPtrY = THREE.MathUtils.damp(dampedPtrY, targetPtrY, 4, delta);

      // Continuous graceful 3D brain rotation + hover breathing
      brainRoot.rotation.y = -0.58 + elapsed * 0.26 + dampedPtrX;
      brainRoot.rotation.x = 0.08 + Math.sin(elapsed * 0.45) * 0.06 + dampedPtrY;
      brainCoreGroup.position.y = Math.sin(elapsed * 1.15) * 0.1;

      const breath = 1 + Math.sin(elapsed * 1.8) * 0.025;
      brainCoreGroup.scale.setScalar(breath);

      innerCoreMat.opacity = 0.12 + Math.sin(elapsed * 2.4) * 0.06;
      coreLight.intensity = 2.8 + Math.sin(elapsed * 2.2) * 0.7;

      // Spin 3D orbital rings around distinct axes
      orbitMeshes[0].rotation.z = elapsed * 0.55;
      orbitMeshes[1].rotation.z = -elapsed * 0.38;
      orbitMeshes[2].rotation.z = elapsed * 0.72;

      // Pulse traveling synaptic signals along connections
      const pulseAttr = pulseGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pulseSegments.length; i++) {
        const seg = pulseSegments[i];
        const t = (elapsed * seg.speed + seg.offset) % 1;
        _vA.copy(seg.a);
        _vB.copy(seg.b);
        _vA.lerp(_vB, t);
        pulseAttr.setXYZ(i, _vA.x, _vA.y, _vA.z);
      }
      pulseAttr.needsUpdate = true;

      // Gentle scale shimmer on cortical synapse nodes
      for (let i = 0; i < nodePoints.length; i++) {
        const p = nodePoints[i];
        const s = 0.72 + (i % 3) * 0.2 + Math.sin(elapsed * 3.1 + nodePhases[i]) * 0.26;
        _dummy.position.copy(p);
        _dummy.scale.setScalar(Math.max(0.35, s));
        _dummy.updateMatrix();
        nodeInstances.setMatrixAt(i, _dummy.matrix);
      }
      nodeInstances.instanceMatrix.needsUpdate = true;
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      updateScene(elapsed, delta);
      renderer.render(scene, camera);

      if (reducedMotion) return;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    // Initial render
    updateScene(0, 0.016);
    renderer.render(scene, camera);
    if (!reducedMotion) {
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      envTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="pointer-events-none w-full h-full"
    />
  );
}
