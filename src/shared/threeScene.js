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

export function createThreeExhibitionScene() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;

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
  } catch {
    canvas.remove();
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, 9.5);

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

  const palette = readThemePalette();
  const isMobile = window.innerWidth < 640;

  // 1. Custom GLSL Morphing Particle Field
  const count = isMobile ? 750 : 1500;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 2.6 + Math.random() * 4.2;
    positions[i3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.78;
    positions[i3 + 2] = r * Math.cos(phi);

    seeds[i3] = Math.random();
    seeds[i3 + 1] = Math.random();
    seeds[i3 + 2] = 0.6 + Math.random() * 1.4;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  particleGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const uniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uProgress: { value: 0 },
    uCelebrate: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uColor1: { value: palette.c1.clone() },
    uColor2: { value: palette.c2.clone() },
    uColor3: { value: palette.c3.clone() },
    uAlphaScale: { value: palette.isLight ? 0.55 : 0.9 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) }
  };

  const particleMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: palette.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPulse;
      uniform float uProgress;
      uniform float uCelebrate;
      uniform vec2 uPointer;
      uniform float uPixelRatio;
      varying float vMix;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float t = uTime * (0.32 + aSeed.z * 0.12);

        // Organic gallery ribbon / wave displacement
        p.x += sin(t + p.y * 0.65 + aSeed.x * 6.28) * 0.42;
        p.y += cos(t * 0.9 + p.x * 0.55 + aSeed.y * 6.28) * 0.38;
        p.z += sin(t * 0.7 + p.x * 0.4) * 0.35;

        // Survey progress tightens and elevates the field subtly
        p *= mix(1.0, 0.84, uProgress);
        p.y += uProgress * 0.35;

        // Radial shockwave on tap/interaction
        float dist = length(p.xy);
        float wave = sin(dist * 2.2 - (1.0 - uPulse) * 8.0) * uPulse;
        p += normalize(p + 0.001) * (wave * 0.45 + uCelebrate * 1.15);

        // Subtle pointer repulsion/attraction parallax
        p.xy += uPointer * (0.35 * aSeed.x);

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (18.0 + aSeed.z * 16.0 + uPulse * 10.0) * uPixelRatio / max(1.0, -mvPosition.z);

        vMix = clamp(0.5 + 0.5 * sin(aSeed.x * 6.28 + uTime * 0.4 + p.y * 0.35), 0.0, 1.0);
        vAlpha = smoothstep(14.0, 3.0, -mvPosition.z) * (0.45 + 0.55 * aSeed.y);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uColor3;
      uniform float uAlphaScale;
      varying float vMix;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.2);
        vec3 col = vMix < 0.5
          ? mix(uColor1, uColor2, vMix * 2.0)
          : mix(uColor2, uColor3, (vMix - 0.5) * 2.0);
        gl_FragColor = vec4(col, glow * vAlpha * uAlphaScale);
      }
    `
  });

  const points = new THREE.Points(particleGeo, particleMat);
  scene.add(points);

  // 2. Central Abstract Geodesic Core + Orbital Rings
  const sculptureGroup = new THREE.Group();
  scene.add(sculptureGroup);

  const coreMat = new THREE.MeshBasicMaterial({
    color: palette.c1,
    wireframe: true,
    transparent: true,
    opacity: palette.isLight ? 0.16 : 0.14
  });
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(2.05, 2), coreMat);
  sculptureGroup.add(coreMesh);

  const ringMat1 = new THREE.MeshBasicMaterial({
    color: palette.c2,
    transparent: true,
    opacity: palette.isLight ? 0.22 : 0.24
  });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.014, 12, 110), ringMat1);
  ring1.rotation.x = Math.PI * 0.38;
  sculptureGroup.add(ring1);

  const ringMat2 = new THREE.MeshBasicMaterial({
    color: palette.c3,
    transparent: true,
    opacity: palette.isLight ? 0.18 : 0.2
  });
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.011, 12, 110), ringMat2);
  ring2.rotation.y = Math.PI * 0.32;
  sculptureGroup.add(ring2);

  // Interactive State
  let targetX = 0, targetY = 0, curX = 0, curY = 0;
  let pulse = 0, celebrate = 0, targetProgress = 0, curProgress = 0;
  let spinBoost = 0;

  window.addEventListener('pointermove', e => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    targetY = -(e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  const syncTheme = () => {
    const next = readThemePalette();
    uniforms.uColor1.value.copy(next.c1);
    uniforms.uColor2.value.copy(next.c2);
    uniforms.uColor3.value.copy(next.c3);
    uniforms.uAlphaScale.value = next.isLight ? 0.55 : 0.9;
    particleMat.blending = next.isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    particleMat.needsUpdate = true;
    coreMat.color.copy(next.c1);
    coreMat.opacity = next.isLight ? 0.16 : 0.14;
    ringMat1.color.copy(next.c2);
    ringMat2.color.copy(next.c3);
  };

  let rafId = null;
  let last = performance.now();

  const tick = now => {
    if (document.hidden) { rafId = null; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    uniforms.uTime.value += dt;
    curX += (targetX - curX) * 0.06;
    curY += (targetY - curY) * 0.06;
    uniforms.uPointer.value.set(curX, curY);

    pulse *= Math.pow(0.06, dt);
    celebrate *= Math.pow(0.18, dt);
    spinBoost *= Math.pow(0.12, dt);
    curProgress += (targetProgress - curProgress) * 0.08;

    uniforms.uPulse.value = pulse;
    uniforms.uCelebrate.value = celebrate;
    uniforms.uProgress.value = curProgress;

    const baseSpin = dt * (0.14 + curProgress * 0.16 + spinBoost);
    points.rotation.y += baseSpin * 0.45;
    points.rotation.x = curY * 0.14;

    sculptureGroup.rotation.y += baseSpin * 1.2;
    sculptureGroup.rotation.x = curY * 0.28 + Math.sin(uniforms.uTime.value * 0.4) * 0.1;
    sculptureGroup.position.x = curX * 0.35;
    sculptureGroup.position.y = curY * 0.25;

    const scale = 1 + pulse * 0.16 + celebrate * 0.24;
    sculptureGroup.scale.setScalar(scale);
    ring1.rotation.z += dt * (0.28 + spinBoost);
    ring2.rotation.x -= dt * (0.22 + spinBoost);

    camera.position.z = 9.5 - curProgress * 0.9 - celebrate * 0.6;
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
      pulse = Math.min(1.4, Math.max(pulse, strength));
      spinBoost = Math.min(2.2, spinBoost + strength * 0.9);
    },
    setProgress(p) {
      targetProgress = Math.max(0, Math.min(1, Number(p) || 0));
    },
    celebrate() {
      celebrate = 1.0;
      pulse = 1.2;
      spinBoost = 2.6;
    }
  };
}