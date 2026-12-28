import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type CameraPreset = 'hero' | 'top' | 'detail';

interface CseHero3DProps {
  preset: CameraPreset;
  paused?: boolean;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte deep architectural slate board
  ctx.fillStyle = '#0c1524';
  ctx.fillRect(0, 0, size, size);

  // Fine substrate grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Concentric silicon bus traces radiating from center
  const cx = size / 2;
  const cy = size / 2;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let arm = 0; arm < 16; arm++) {
    const angle = (arm / 16) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const perpX = -sin;
    const perpY = cos;

    for (let lane = -2; lane <= 2; lane++) {
      const offset = lane * 9;
      ctx.strokeStyle = lane === 0 ? 'rgba(217, 169, 86, 0.62)' : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = lane === 0 ? 2.5 : 1.4;
      ctx.beginPath();
      const r0 = 150;
      const r1 = 290 + (arm % 3) * 28;
      const r2 = 445;
      ctx.moveTo(cx + cos * r0 + perpX * offset, cy + sin * r0 + perpY * offset);
      ctx.lineTo(cx + cos * r1 + perpX * offset, cy + sin * r1 + perpY * offset);
      const dogleg = lane * 18;
      ctx.lineTo(cx + cos * (r1 + 36) + perpX * (offset + dogleg), cy + sin * (r1 + 36) + perpY * (offset + dogleg));
      ctx.lineTo(cx + cos * r2 + perpX * (offset + dogleg), cy + sin * r2 + perpY * (offset + dogleg));
      ctx.stroke();

      // Solder micro-vias
      ctx.fillStyle = lane === 0 ? '#e5b96a' : '#7dd3fc';
      ctx.beginPath();
      ctx.arc(cx + cos * r2 + perpX * (offset + dogleg), cy + sin * r2 + perpY * (offset + dogleg), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outer brass silkscreen frame
  ctx.strokeStyle = 'rgba(217, 169, 86, 0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, size - 84, size - 84);

  // Corner mounting pads
  const padOffsets = [76, size - 76];
  for (const px of padOffsets) {
    for (const py of padOffsets) {
      ctx.strokeStyle = 'rgba(217, 169, 86, 0.75)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px, py, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#060a12';
      ctx.beginPath();
      ctx.arc(px, py, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Silkscreen stencil markings
  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CSE-C // CORE BUS', 112, 86);
  ctx.textAlign = 'right';
  ctx.fillText('REV 2026', size - 112, size - 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createDieTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#0f2342');
  grad.addColorStop(0.5, '#173866');
  grad.addColorStop(1, '#0b182e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Logic gate tiles across silicon die
  const blocks = 6;
  const pad = 28;
  const gap = 10;
  const cell = (size - pad * 2 - gap * (blocks - 1)) / blocks;
  for (let r = 0; r < blocks; r++) {
    for (let c = 0; c < blocks; c++) {
      const x = pad + c * (cell + gap);
      const y = pad + r * (cell + gap);
      ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(217, 169, 86, 0.12)';
      ctx.fillRect(x, y, cell, cell);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.32)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cell, cell);

      // Sub-array lines
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
      for (let k = 1; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(x + (cell / 4) * k, y + 4);
        ctx.lineTo(x + (cell / 4) * k, y + cell - 4);
        ctx.stroke();
      }
    }
  }

  // Crisp center emblem box
  ctx.fillStyle = 'rgba(8, 16, 32, 0.88)';
  ctx.fillRect(size / 2 - 96, size / 2 - 34, 192, 68);
  ctx.strokeStyle = '#e5b96a';
  ctx.lineWidth = 2;
  ctx.strokeRect(size / 2 - 96, size / 2 - 34, 192, 68);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 32px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CSE-C', size / 2, size / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(2, 6, 14, 0.72)');
  grad.addColorStop(0.5, 'rgba(2, 6, 14, 0.34)');
  grad.addColorStop(1, 'rgba(2, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createRoundedSquareShape(size: number, radius: number): THREE.Shape {
  const h = size / 2;
  const s = new THREE.Shape();
  s.moveTo(-h + radius, -h);
  s.lineTo(h - radius, -h);
  s.quadraticCurveTo(h, -h, h, -h + radius);
  s.lineTo(h, h - radius);
  s.quadraticCurveTo(h, h, h - radius, h);
  s.lineTo(-h + radius, h);
  s.quadraticCurveTo(-h, h, -h, h - radius);
  s.lineTo(-h, -h + radius);
  s.quadraticCurveTo(-h, -h, -h + radius, -h);
  return s;
}

export function CseHero3D({ preset, paused = false }: CseHero3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const presetRef = useRef<CameraPreset>(preset);
  const pausedRef = useRef<boolean>(paused);
  const [webglFallback, setWebglFallback] = useState(false);

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const handleContextRestored = () => setWebglFallback(false);
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b14');
    scene.fog = new THREE.FogExp2('#070b14', 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    camera.position.set(5.4, 3.6, 6.2);
    camera.lookAt(0, 0.15, 0);

    // Three-point studio lighting + hemisphere contrast
    const hemi = new THREE.HemisphereLight('#bfd9ff', '#1e293b', 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff1d6', 2.4);
    keyLight.position.set(6, 9, 5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 1.45);
    rimLight.position.set(-6, 4, -6);
    scene.add(rimLight);

    const coreLight = new THREE.PointLight('#60a5fa', 3.2, 8, 2);
    coreLight.position.set(0, 1.4, 0);
    scene.add(coreLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: { dispose: () => void }[] = [envTarget];

    const pcbTex = createPcbTexture(maxAniso);
    const dieTex = createDieTexture(maxAniso);
    const shadowTex = createContactShadowTexture();
    disposables.push(pcbTex, dieTex, shadowTex);

    // Shared calibrated PBR materials (varied roughness/metalness between neighbors)
    const matDarkAnodized = new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.78,
      roughness: 0.36,
    });
    const matBrushedSteel = new THREE.MeshPhysicalMaterial({
      color: '#cbd5e1',
      metalness: 0.94,
      roughness: 0.2,
      anisotropy: 0.75,
    });
    const matBrushedGold = new THREE.MeshPhysicalMaterial({
      color: '#d4a64a',
      metalness: 0.95,
      roughness: 0.22,
      anisotropy: 0.6,
    });
    const matSapphireGlass = new THREE.MeshPhysicalMaterial({
      color: '#93c5fd',
      metalness: 0.05,
      roughness: 0.06,
      transmission: isSoftwareGl ? 0 : 0.88,
      transparent: true,
      opacity: isSoftwareGl ? 0.34 : 0.96,
      ior: 1.56,
      thickness: 0.55,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
    });
    const matPcbTop = new THREE.MeshStandardMaterial({
      map: pcbTex,
      roughness: 0.52,
      metalness: 0.28,
    });
    const matDieTop = new THREE.MeshStandardMaterial({
      map: dieTex,
      emissive: '#1d4ed8',
      emissiveMap: dieTex,
      emissiveIntensity: 0.55,
      roughness: 0.16,
      metalness: 0.62,
    });
    const matCyanPulse = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 1.6,
      roughness: 0.15,
      metalness: 0.2,
    });
    const matAmberPulse = new THREE.MeshStandardMaterial({
      color: '#fcd34d',
      emissive: '#f59e0b',
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.3,
    });
    const matFiber = new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      metalness: 0.35,
      roughness: 0.42,
    });
    const matFloor = new THREE.MeshStandardMaterial({
      color: '#09101f',
      roughness: 0.78,
      metalness: 0.18,
    });
    disposables.push(
      matDarkAnodized,
      matBrushedSteel,
      matBrushedGold,
      matSapphireGlass,
      matPcbTop,
      matDieTop,
      matCyanPulse,
      matAmberPulse,
      matFiber,
      matFloor,
    );

    // Architectural studio floor plane extending smoothly into fog
    const floorGeo = new THREE.CircleGeometry(36, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(floorGeo, matFloor);
    floor.position.y = -1.35;
    floor.receiveShadow = true;
    scene.add(floor);
    disposables.push(floorGeo);

    // Subtle concentric floor grid ring (with polygonOffset to prevent z-fighting)
    const floorGridGeo = new THREE.RingGeometry(3.2, 3.24, 96);
    floorGridGeo.rotateX(-Math.PI / 2);
    const floorGridMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const floorRing1 = new THREE.Mesh(floorGridGeo, floorGridMat);
    floorRing1.position.y = -1.33;
    scene.add(floorRing1);
    const floorRing2 = floorRing1.clone();
    floorRing2.scale.setScalar(1.65);
    scene.add(floorRing2);
    disposables.push(floorGridGeo, floorGridMat);

    // Soft radial contact shadow beneath pedestal
    const shadowGeo = new THREE.PlaneGeometry(7.2, 7.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.position.y = -1.32;
    scene.add(shadowPlane);
    disposables.push(shadowGeo, shadowMat);

    // ---- Composite Hero Group: CSE-C Architectural Compute Core ----
    const heroGroup = new THREE.Group();
    heroGroup.position.set(0, -0.15, 0);
    scene.add(heroGroup);

    // 1. Grounded architectural plinth
    const plinthGeo = new THREE.CylinderGeometry(2.55, 2.95, 0.34, 8);
    const plinth = new THREE.Mesh(plinthGeo, matDarkAnodized);
    plinth.position.y = -1.03;
    plinth.rotation.y = Math.PI / 8;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    heroGroup.add(plinth);
    disposables.push(plinthGeo);

    // Gold trim ring around plinth top
    const plinthTrimGeo = new THREE.CylinderGeometry(2.56, 2.58, 0.05, 8);
    const plinthTrim = new THREE.Mesh(plinthTrimGeo, matBrushedGold);
    plinthTrim.position.y = -0.84;
    plinthTrim.rotation.y = Math.PI / 8;
    heroGroup.add(plinthTrim);
    disposables.push(plinthTrimGeo);

    // 2. Main beveled PCB carrier plate
    const pcbShape = createRoundedSquareShape(3.9, 0.28);
    const pcbGeo = new THREE.ExtrudeGeometry(pcbShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 3,
    });
    pcbGeo.rotateX(-Math.PI / 2);
    const pcbMesh = new THREE.Mesh(pcbGeo, matDarkAnodized);
    pcbMesh.position.y = -0.12;
    pcbMesh.castShadow = true;
    pcbMesh.receiveShadow = true;
    heroGroup.add(pcbMesh);
    disposables.push(pcbGeo);

    // PCB top patterned surface
    const pcbSurfaceGeo = new THREE.PlaneGeometry(3.68, 3.68);
    pcbSurfaceGeo.rotateX(-Math.PI / 2);
    const pcbSurface = new THREE.Mesh(pcbSurfaceGeo, matPcbTop);
    pcbSurface.position.y = 0.085;
    pcbSurface.receiveShadow = true;
    heroGroup.add(pcbSurface);
    disposables.push(pcbSurfaceGeo);

    // Four machined standoff pillars grounding PCB onto plinth
    const pillarGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.72, 16);
    const pillarCoords = [
      [-1.42, -1.42],
      [1.42, -1.42],
      [-1.42, 1.42],
      [1.42, 1.42],
    ];
    for (const [px, pz] of pillarCoords) {
      const pillar = new THREE.Mesh(pillarGeo, matBrushedSteel);
      pillar.position.set(px, -0.49, pz);
      pillar.castShadow = true;
      heroGroup.add(pillar);
    }
    disposables.push(pillarGeo);

    // 3. Instanced gold pins & micro-capacitor banks around PCB perimeter
    const pinCount = 88;
    const pinGeo = new THREE.BoxGeometry(0.08, 0.16, 0.08);
    const pinInstances = new THREE.InstancedMesh(pinGeo, matBrushedGold, pinCount);
    pinInstances.castShadow = !isSoftwareGl;
    let pinIdx = 0;
    const edgeRadius = 1.68;
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < 22; k++) {
        if (pinIdx >= pinCount) break;
        const t = -edgeRadius + (k / 21) * (edgeRadius * 2);
        const hScale = 0.8 + ((k * 7 + side * 3) % 5) * 0.18;
        let x = 0;
        let z = 0;
        if (side === 0) {
          x = t;
          z = -edgeRadius;
        } else if (side === 1) {
          x = t;
          z = edgeRadius;
        } else if (side === 2) {
          x = -edgeRadius;
          z = t;
        } else {
          x = edgeRadius;
          z = t;
        }
        _dummy.position.set(x, 0.08 + 0.08 * hScale, z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, hScale, 1);
        _dummy.updateMatrix();
        pinInstances.setMatrixAt(pinIdx, _dummy.matrix);
        pinIdx++;
      }
    }
    pinInstances.instanceMatrix.needsUpdate = true;
    pinInstances.computeBoundingSphere();
    heroGroup.add(pinInstances);
    disposables.push(pinGeo);

    // 4. Stepped titanium CPU socket collar
    const collarShape = createRoundedSquareShape(2.26, 0.22);
    const collarGeo = new THREE.ExtrudeGeometry(collarShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3,
    });
    collarGeo.rotateX(-Math.PI / 2);
    const collar = new THREE.Mesh(collarGeo, matBrushedSteel);
    collar.position.y = 0.09;
    collar.castShadow = true;
    collar.receiveShadow = true;
    heroGroup.add(collar);
    disposables.push(collarGeo);

    // 5. Recessed inner logic die with CSE-C etched canvas texture
    const dieGeo = new THREE.BoxGeometry(1.74, 0.14, 1.74);
    const dieBase = new THREE.Mesh(dieGeo, matDarkAnodized);
    dieBase.position.y = 0.34;
    heroGroup.add(dieBase);
    disposables.push(dieGeo);

    const dieFaceGeo = new THREE.PlaneGeometry(1.66, 1.66);
    dieFaceGeo.rotateX(-Math.PI / 2);
    const dieFace = new THREE.Mesh(dieFaceGeo, matDieTop);
    dieFace.position.y = 0.415;
    heroGroup.add(dieFace);
    disposables.push(dieFaceGeo);

    // 6. Optical sapphire cover lens floating cleanly on precision corner studs
    const glassShape = createRoundedSquareShape(2.04, 0.18);
    const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    glassGeo.rotateX(-Math.PI / 2);
    const glassLid = new THREE.Mesh(glassGeo, matSapphireGlass);
    glassLid.position.y = 0.54;
    glassLid.renderOrder = 3;
    heroGroup.add(glassLid);
    disposables.push(glassGeo);

    // Precision gold screw caps anchoring glass cover
    const studGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12);
    for (const [sx, sz] of [
      [-0.84, -0.84],
      [0.84, -0.84],
      [-0.84, 0.84],
      [0.84, 0.84],
    ]) {
      const stud = new THREE.Mesh(studGeo, matBrushedGold);
      stud.position.set(sx, 0.49, sz);
      heroGroup.add(stud);
    }
    disposables.push(studGeo);

    // 7. Three concentric precision orbital bus rings suspended around the core
    const ringsGroup = new THREE.Group();
    ringsGroup.position.y = 1.38;
    heroGroup.add(ringsGroup);

    const ring1Geo = new THREE.TorusGeometry(1.18, 0.024, 14, 96);
    const ring1 = new THREE.Mesh(ring1Geo, matBrushedGold);
    ring1.rotation.set(Math.PI * 0.36, 0.2, 0);
    ringsGroup.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(1.48, 0.018, 14, 112);
    const ring2 = new THREE.Mesh(ring2Geo, matBrushedSteel);
    ring2.rotation.set(-Math.PI * 0.28, 0.5, 0.4);
    ringsGroup.add(ring2);

    const ring3Geo = new THREE.TorusGeometry(1.78, 0.012, 12, 120);
    const ring3 = new THREE.Mesh(ring3Geo, matCyanPulse);
    ring3.rotation.set(Math.PI * 0.44, -0.35, 0.2);
    ringsGroup.add(ring3);
    disposables.push(ring1Geo, ring2Geo, ring3Geo);

    // Central floating crystal octahedron core
    const coreOctGeo = new THREE.OctahedronGeometry(0.46, 0);
    const coreOct = new THREE.Mesh(coreOctGeo, matSapphireGlass);
    coreOct.renderOrder = 4;
    ringsGroup.add(coreOct);

    const coreInnerGeo = new THREE.OctahedronGeometry(0.24, 0);
    const coreInner = new THREE.Mesh(coreInnerGeo, matAmberPulse);
    ringsGroup.add(coreInner);
    disposables.push(coreOctGeo, coreInnerGeo);

    // 8. Fiber-optic data curves arching between PCB corners and central node
    const curves: THREE.CatmullRomCurve3[] = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const rStart = 1.62;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(ang) * rStart, 0.12, Math.sin(ang) * rStart),
        new THREE.Vector3(Math.cos(ang) * 1.35, 0.85, Math.sin(ang) * 1.35),
        new THREE.Vector3(Math.cos(ang + 0.35) * 0.78, 1.36, Math.sin(ang + 0.35) * 0.78),
        new THREE.Vector3(0, 1.38, 0),
      ]);
      curves.push(curve);
      const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.016, 8, false);
      const tube = new THREE.Mesh(tubeGeo, matFiber);
      heroGroup.add(tube);
      disposables.push(tubeGeo);
    }

    // Data packets traveling along the fiber curves
    const packetGeo = new THREE.SphereGeometry(0.045, 10, 10);
    const packetCount = curves.length * 2;
    const packetInst = new THREE.InstancedMesh(packetGeo, matCyanPulse, packetCount);
    packetInst.frustumCulled = false;
    heroGroup.add(packetInst);
    disposables.push(packetGeo);

    // 9. Atmospheric starfield lattice nodes in background
    const starCount = 96;
    const starGeo = new THREE.OctahedronGeometry(0.032, 0);
    const starMat = new THREE.MeshBasicMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0.48,
    });
    const starInst = new THREE.InstancedMesh(starGeo, starMat, starCount);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const dist = 5.5 + Math.random() * 11;
      const y = -0.6 + Math.random() * 7.5;
      _dummy.position.set(Math.cos(theta) * dist, y, Math.sin(theta) * dist);
      _dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      const sc = 0.6 + Math.random() * 1.1;
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();
      starInst.setMatrixAt(i, _dummy.matrix);
    }
    starInst.instanceMatrix.needsUpdate = true;
    starInst.computeBoundingSphere();
    scene.add(starInst);
    disposables.push(starGeo, starMat);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer parallax state
    const pointer = { x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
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

    function getTargetCamera(p: CameraPreset): { pos: THREE.Vector3; look: THREE.Vector3 } {
      if (p === 'top') {
        return {
          pos: _vec3A.set(0.2, 6.8, 3.2),
          look: _vec3B.set(0, 0.25, 0),
        };
      }
      if (p === 'detail') {
        return {
          pos: _vec3A.set(3.4, 2.35, 3.85),
          look: _vec3B.set(0, 0.72, 0),
        };
      }
      return {
        pos: _vec3A.set(5.4, 3.45, 6.3),
        look: _vec3B.set(0, 0.25, 0),
      };
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;

      if (!pausedRef.current) {
        elapsed += dt;
      }

      // Smooth orbital motion for concentric bus rings & core crystal
      ring1.rotation.z = elapsed * 0.42;
      ring1.rotation.y = 0.2 + Math.sin(elapsed * 0.3) * 0.22;
      ring2.rotation.z = -elapsed * 0.32;
      ring2.rotation.x = -Math.PI * 0.28 + Math.cos(elapsed * 0.25) * 0.14;
      ring3.rotation.y = -elapsed * 0.22;
      coreOct.rotation.y = elapsed * 0.55;
      coreOct.rotation.x = Math.sin(elapsed * 0.4) * 0.18;
      coreInner.rotation.y = -elapsed * 0.9;
      ringsGroup.position.y = 1.38 + Math.sin(elapsed * 1.1) * 0.07;

      // Subtle slow rotation of the monument + gentle parallax
      heroGroup.rotation.y = elapsed * 0.08 + pointer.x * 0.18;

      // Move data packets smoothly along fiber tubes
      let pIdx = 0;
      for (let i = 0; i < curves.length; i++) {
        for (let copy = 0; copy < 2; copy++) {
          const t = (elapsed * 0.38 + i * 0.17 + copy * 0.5) % 1;
          curves[i].getPointAt(t, _dummy.position);
          const sc = 0.65 + Math.sin(t * Math.PI) * 0.65;
          _dummy.scale.setScalar(sc);
          _dummy.rotation.set(0, 0, 0);
          _dummy.updateMatrix();
          packetInst.setMatrixAt(pIdx, _dummy.matrix);
          pIdx++;
        }
      }
      packetInst.instanceMatrix.needsUpdate = true;

      // Smooth damped camera transition
      const { pos, look } = getTargetCamera(presetRef.current);
      const dampLambda = isSoftwareGl ? 8 : 3.2;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, pos.x + pointer.x * 0.55, dampLambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, pos.y - pointer.y * 0.32, dampLambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, pos.z, dampLambda, dt);
      camera.lookAt(look);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  if (webglFallback) {
    return (
      <div className="absolute inset-0 bg-[#070b14] flex items-center justify-center overflow-hidden">
        <div
          className="w-[460px] h-[460px] rounded-full opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(56,189,248,0.45) 0%, rgba(217,169,86,0.18) 42%, transparent 72%)',
          }}
        />
      </div>
    );
  }

  return <div ref={mountRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />;
}
