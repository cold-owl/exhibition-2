import * as THREE from 'three';

function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  const isLight = document.documentElement.dataset.theme === 'daylight';
  const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    isLight,
    c1: new THREE.Color(get('--cyan', '#00f0ff')),
    c2: new THREE.Color(get('--indigo', '#6366f1')),
    c3: new THREE.Color(get('--pink', '#ec4899'))
  };
}

export function createThreeExhibitionScene({ reducedMotion = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'three-bg-canvas no-print';
  document.body.prepend(canvas);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: window.innerWidth >= 768,
      powerPreference: 'high-performance'
    });
  } catch (err) {
    console.warn('Three.js WebGL unavailable:', err);
    canvas.remove();
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0.4, 10.5);

  const palette = readThemePalette();
  const uniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uProgress: { value: 0 },
    uCelebrate: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uColor1: { value: palette.c1.clone() },
    uColor2: { value: palette.c2.clone() },
    uColor3: { value: palette.c3.clone() },
    uAlphaScale: { value: palette.isLight ? 0.65 : 1.0 }
  };

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const isMobile = window.innerWidth < 640;

  // 1. Stripe-inspired Flowing 3D Silk & Shader Grid Plane
  const silkGeo = new THREE.PlaneGeometry(28, 18, isMobile ? 36 : 64, isMobile ? 24 : 40);
  const silkMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: palette.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime;
      uniform float uPulse;
      uniform float uProgress;
      uniform vec2 uPointer;
      varying vec2 vUv;
      varying float vElev;

      void main() {
        vUv = uv;
        vec3 p = position;
        float w1 = sin(p.x * 0.36 + uTime * 0.75) * cos(p.y * 0.44 + uTime * 0.55);
        float w2 = sin((p.x - p.y) * 0.28 - uTime * 0.5) * 0.7;
        float dist = length(p.xy - uPointer * vec2(7.0, 4.0));
        float ripple = sin(dist * 1.3 - (1.0 - uPulse) * 9.0) * uPulse * 1.4;
        float hover = exp(-dist * 0.25) * 1.25;

        p.z += (w1 + w2) * (1.05 + uProgress * 0.45) + ripple + hover;
        vElev = p.z;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uColor3;
      uniform float uAlphaScale;
      varying vec2 vUv;
      varying float vElev;

      void main() {
        // Subtle glowing shader grid lines
        vec2 grid = abs(fract(vUv * vec2(26.0, 16.0) - 0.5) - 0.5) / fwidth(vUv * vec2(26.0, 16.0));
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);

        float t = clamp((vElev + 1.6) / 3.2, 0.0, 1.0);
        vec3 col = t < 0.5
          ? mix(uColor2, uColor1, t * 2.0)
          : mix(uColor1, uColor3, (t - 0.5) * 2.0);

        float radialFade = smoothstep(0.75, 0.15, length(vUv - 0.5));
        float alpha = (0.08 + line * 0.26 + t * 0.1) * radialFade * uAlphaScale;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
  const silkMesh = new THREE.Mesh(silkGeo, silkMat);
  silkMesh.rotation.x = -Math.PI * 0.28;
  silkMesh.position.set(0, -1.2, -3.2);
  scene.add(silkMesh);

  // 2. Vanta.NET-style 3D Particle Constellation + Dynamic Lines
  const nodeCount = isMobile ? 48 : 88;
  const maxDist = isMobile ? 3.4 : 3.8;
  const nodes = Array.from({ length: nodeCount }, () => ({
    pos: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 11, (Math.random() - 0.5) * 5),
    vel: new THREE.Vector3((Math.random() - 0.5) * 0.018, (Math.random() - 0.5) * 0.015, (Math.random() - 0.5) * 0.01)
  }));

  const nodePosArr = new Float32Array(nodeCount * 3);
  const nodeGeo = new THREE.BufferGeometry();
  nodeGeo.setAttribute('position', new THREE.BufferAttribute(nodePosArr, 3));

  const nodeMat = new THREE.PointsMaterial({
    color: palette.c1,
    size: isMobile ? 0.24 : 0.28,
    transparent: true,
    opacity: palette.isLight ? 0.75 : 0.9,
    blending: palette.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false
  });
  const nodePoints = new THREE.Points(nodeGeo, nodeMat);
  scene.add(nodePoints);

  const maxSegments = nodeCount * nodeCount;
  const linePosArr = new Float32Array(maxSegments * 6);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePosArr, 3));
  lineGeo.setDrawRange(0, 0);

  const lineMat = new THREE.LineBasicMaterial({
    color: palette.c2,
    transparent: true,
    opacity: palette.isLight ? 0.35 : 0.42,
    blending: palette.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false
  });
  const lineMesh = new THREE.LineSegments(lineGeo, lineMat);
  scene.add(lineMesh);

  // 3. Floating Wireframe Polyhedron & Orbital Ring
  const orbGroup = new THREE.Group();
  scene.add(orbGroup);

  const icoMat = new THREE.MeshBasicMaterial({
    color: palette.c3,
    wireframe: true,
    transparent: true,
    opacity: palette.isLight ? 0.26 : 0.3
  });
  const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 1), icoMat);
  orbGroup.add(ico);

  const torusMat = new THREE.MeshBasicMaterial({
    color: palette.c1,
    transparent: true,
    opacity: palette.isLight ? 0.3 : 0.38
  });
  const torus = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.025, 12, 120), torusMat);
  torus.rotation.x = Math.PI * 0.36;
  orbGroup.add(torus);

  let targetX = 0, targetY = 0, curX = 0, curY = 0;
  let pulse = 0, celebrate = 0, targetProgress = 0, curProgress = 0, spinBoost = 0;

  window.addEventListener('pointermove', e => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    targetY = -(e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  const syncTheme = () => {
    const next = readThemePalette();
    uniforms.uColor1.value.copy(next.c1);
    uniforms.uColor2.value.copy(next.c2);
    uniforms.uColor3.value.copy(next.c3);
    uniforms.uAlphaScale.value = next.isLight ? 0.65 : 1.0;

    const blend = next.isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    silkMat.blending = blend;
    nodeMat.blending = blend;
    lineMat.blending = blend;
    silkMat.needsUpdate = true;

    nodeMat.color.copy(next.c1);
    nodeMat.opacity = next.isLight ? 0.75 : 0.9;
    lineMat.color.copy(next.c2);
    lineMat.opacity = next.isLight ? 0.35 : 0.42;
    icoMat.color.copy(next.c3);
    torusMat.color.copy(next.c1);
  };

  let rafId = null;
  let last = performance.now();
  const speedScale = reducedMotion ? 0.25 : 1.0;

  const tick = now => {
    if (document.hidden) { rafId = null; return; }
    const dt = Math.min(0.05, (now - last) / 1000) * speedScale;
    last = now;

    uniforms.uTime.value += dt;
    curX += (targetX - curX) * 0.08;
    curY += (targetY - curY) * 0.08;
    uniforms.uPointer.value.set(curX, curY);

    pulse *= Math.pow(0.06, dt);
    celebrate *= Math.pow(0.18, dt);
    spinBoost *= Math.pow(0.12, dt);
    curProgress += (targetProgress - curProgress) * 0.08;

    uniforms.uPulse.value = pulse;
    uniforms.uCelebrate.value = celebrate;
    uniforms.uProgress.value = curProgress;

    // Update constellation nodes & lines
    const ptrWorldX = curX * 7.5;
    const ptrWorldY = curY * 4.5;
    const velBoost = 1 + pulse * 1.8 + celebrate * 2.5;

    for (let i = 0; i < nodeCount; i++) {
      const n = nodes[i];
      n.pos.addScaledVector(n.vel, speedScale * velBoost);
      if (n.pos.x > 9.5 || n.pos.x < -9.5) n.vel.x *= -1;
      if (n.pos.y > 5.8 || n.pos.y < -5.8) n.vel.y *= -1;
      if (n.pos.z > 2.8 || n.pos.z < -2.8) n.vel.z *= -1;

      nodePosArr[i * 3] = n.pos.x;
      nodePosArr[i * 3 + 1] = n.pos.y;
      nodePosArr[i * 3 + 2] = n.pos.z;
    }
    nodeGeo.attributes.position.needsUpdate = true;

    let ptrIdx = 0;
    for (let i = 0; i < nodeCount; i++) {
      const a = nodes[i].pos;
      // Connect nodes to mouse pointer if close
      const dxP = a.x - ptrWorldX;
      const dyP = a.y - ptrWorldY;
      if (dxP * dxP + dyP * dyP < maxDist * maxDist * 1.2) {
        linePosArr[ptrIdx++] = a.x;
        linePosArr[ptrIdx++] = a.y;
        linePosArr[ptrIdx++] = a.z;
        linePosArr[ptrIdx++] = ptrWorldX;
        linePosArr[ptrIdx++] = ptrWorldY;
        linePosArr[ptrIdx++] = 0.5;
      }
      for (let j = i + 1; j < nodeCount; j++) {
        const b = nodes[j].pos;
        if (a.distanceToSquared(b) < maxDist * maxDist) {
          linePosArr[ptrIdx++] = a.x;
          linePosArr[ptrIdx++] = a.y;
          linePosArr[ptrIdx++] = a.z;
          linePosArr[ptrIdx++] = b.x;
          linePosArr[ptrIdx++] = b.y;
          linePosArr[ptrIdx++] = b.z;
        }
      }
    }
    lineGeo.setDrawRange(0, ptrIdx / 3);
    lineGeo.attributes.position.needsUpdate = true;

    const baseSpin = dt * (0.18 + curProgress * 0.22 + spinBoost);
    orbGroup.rotation.y += baseSpin;
    orbGroup.rotation.x = curY * 0.28 + Math.sin(uniforms.uTime.value * 0.4) * 0.12;
    orbGroup.scale.setScalar(1 + pulse * 0.14 + celebrate * 0.22);
    torus.rotation.z += dt * (0.28 + spinBoost);

    camera.position.x = curX * 0.6;
    camera.position.y = 0.4 + curY * 0.4;
    camera.position.z = 10.5 - curProgress * 1.0 - celebrate * 0.7;
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !rafId) {
      last = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  });

  rafId = requestAnimationFrame(tick);

  return {
    syncTheme,
    pulse(strength = 0.85) {
      pulse = Math.min(1.5, Math.max(pulse, strength));
      spinBoost = Math.min(2.5, spinBoost + strength);
    },
    setProgress(p) {
      targetProgress = Math.max(0, Math.min(1, Number(p) || 0));
    },
    celebrate() {
      celebrate = 1.0;
      pulse = 1.3;
      spinBoost = 2.8;
    }
  };
}