// src/shared/threeScene.js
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
    console.warn('Three.js WebGL unavailable, falling back to 2D:', err);
    canvas.remove();
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0.6, 10);

  const uniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0 },
    uProgress: { value: 0 },
    uCelebrate: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uColor1: { value: new THREE.Color('#00f0ff') },
    uColor2: { value: new THREE.Color('#6366f1') },
    uColor3: { value: new THREE.Color('#ec4899') },
    uAlphaScale: { value: 1.0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 1.75) }
  };

  const palette = readThemePalette();
  uniforms.uColor1.value.copy(palette.c1);
  uniforms.uColor2.value.copy(palette.c2);
  uniforms.uColor3.value.copy(palette.c3);
  uniforms.uAlphaScale.value = palette.isLight ? 0.65 : 1.0;

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 1.75);
    uniforms.uPixelRatio.value = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const isMobile = window.innerWidth < 640;

  // 1. Full-Viewport 3D GLSL Undulating Wave Mesh (visible across entire screen)
  const waveGeo = new THREE.PlaneGeometry(28, 16, isMobile ? 36 : 64, isMobile ? 22 : 38);
  const waveMat = new THREE.ShaderMaterial({
    uniforms,
    wireframe: true,
    transparent: true,
    depthWrite: false,
    blending: palette.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime;
      uniform float uPulse;
      uniform float uProgress;
      uniform vec2 uPointer;
      varying float vElev;
      varying float vEdge;

      void main() {
        vec3 p = position;
        float wave1 = sin(p.x * 0.42 + uTime * 0.85) * cos(p.y * 0.52 + uTime * 0.65);
        float wave2 = sin((p.x + p.y) * 0.32 - uTime * 0.55) * 0.6;
        float dist = length(p.xy - uPointer * vec2(6.0, 3.5));
        float ripple = sin(dist * 1.4 - (1.0 - uPulse) * 9.0) * uPulse * 1.35;
        float hoverBump = exp(-dist * 0.28) * 1.1;

        p.z += (wave1 + wave2) * (0.95 + uProgress * 0.55) + ripple + hoverBump;
        vElev = p.z;
        vEdge = smoothstep(14.0, 3.0, length(p.xy));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uColor3;
      uniform float uAlphaScale;
      varying float vElev;
      varying float vEdge;

      void main() {
        float t = clamp((vElev + 1.5) / 3.0, 0.0, 1.0);
        vec3 col = t < 0.5
          ? mix(uColor2, uColor1, t * 2.0)
          : mix(uColor1, uColor3, (t - 0.5) * 2.0);
        float alpha = (0.14 + t * 0.22) * vEdge * uAlphaScale;
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
  const waveMesh = new THREE.Mesh(waveGeo, waveMat);
  waveMesh.rotation.x = -Math.PI * 0.34;
  waveMesh.position.set(0, -1.8, -2.5);
  scene.add(waveMesh);

  // 2. Large Glowing Bokeh Particles spread across full screen width
  const count = isMobile ? 550 : 1200;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    positions[i3] = (Math.random() - 0.5) * 20;
    positions[i3 + 1] = (Math.random() - 0.5) * 12;
    positions[i3 + 2] = (Math.random() - 0.5) * 8;

    seeds[i3] = Math.random();
    seeds[i3 + 1] = Math.random();
    seeds[i3 + 2] = 0.5 + Math.random() * 1.5;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  particleGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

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
        float t = uTime * (0.35 + aSeed.z * 0.16);

        p.x += sin(t + p.y * 0.55 + aSeed.x * 6.28) * 0.65;
        p.y += cos(t * 0.85 + p.x * 0.45 + aSeed.y * 6.28) * 0.55;
        p.z += sin(t * 0.65 + p.x * 0.3) * 0.45;

        float dist = length(p.xy);
        float wave = sin(dist * 1.5 - (1.0 - uPulse) * 8.0) * uPulse;
        p += normalize(p + 0.001) * (wave * 0.85 + uCelebrate * 1.8);
        p.xy += uPointer * (0.85 * aSeed.x);

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (62.0 + aSeed.z * 68.0 + uPulse * 48.0 + uCelebrate * 55.0) * uPixelRatio / max(1.0, -mvPosition.z);

        vMix = clamp(0.5 + 0.5 * sin(aSeed.x * 6.28 + uTime * 0.5 + p.x * 0.25), 0.0, 1.0);
        vAlpha = smoothstep(18.0, 3.0, -mvPosition.z) * (0.55 + 0.45 * aSeed.y);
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
        float core = smoothstep(0.5, 0.05, d);
        float glow = pow(core, 1.8);
        vec3 col = vMix < 0.5
          ? mix(uColor1, uColor2, vMix * 2.0)
          : mix(uColor2, uColor3, (vMix - 0.5) * 2.0);
        gl_FragColor = vec4(col, glow * vAlpha * 0.85 * uAlphaScale);
      }
    `
  });

  const points = new THREE.Points(particleGeo, particleMat);
  scene.add(points);

  // 3. Wide Orbital Rings visible outside the card edges
  const ringGroup = new THREE.Group();
  scene.add(ringGroup);

  const ringMat1 = new THREE.MeshBasicMaterial({
    color: palette.c1,
    transparent: true,
    opacity: palette.isLight ? 0.28 : 0.34
  });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(4.8, 0.025, 12, 128), ringMat1);
  ring1.rotation.x = Math.PI * 0.38;
  ringGroup.add(ring1);

  const ringMat2 = new THREE.MeshBasicMaterial({
    color: palette.c3,
    transparent: true,
    opacity: palette.isLight ? 0.24 : 0.28
  });
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.9, 0.02, 12, 128), ringMat2);
  ring2.rotation.y = Math.PI * 0.34;
  ringGroup.add(ring2);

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
    uniforms.uAlphaScale.value = next.isLight ? 0.65 : 1.0;
    const blend = next.isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    particleMat.blending = blend;
    waveMat.blending = blend;
    particleMat.needsUpdate = true;
    waveMat.needsUpdate = true;
    ringMat1.color.copy(next.c1);
    ringMat2.color.copy(next.c3);
  };

  let rafId = null;
  let last = performance.now();

  const tick = now => {
    if (document.hidden) { rafId = null; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    uniforms.uTime.value += dt;
    curX += (targetX - curX) * 0.07;
    curY += (targetY - curY) * 0.07;
    uniforms.uPointer.value.set(curX, curY);

    pulse *= Math.pow(0.06, dt);
    celebrate *= Math.pow(0.18, dt);
    spinBoost *= Math.pow(0.12, dt);
    curProgress += (targetProgress - curProgress) * 0.08;

    uniforms.uPulse.value = pulse;
    uniforms.uCelebrate.value = celebrate;
    uniforms.uProgress.value = curProgress;

    const baseSpin = dt * (0.16 + curProgress * 0.2 + spinBoost);
    points.rotation.y += baseSpin * 0.3;
    ringGroup.rotation.y += baseSpin * 0.95;
    ringGroup.rotation.x = curY * 0.24 + Math.sin(uniforms.uTime.value * 0.4) * 0.1;
    ringGroup.scale.setScalar(1 + pulse * 0.12 + celebrate * 0.2);
    ring1.rotation.z += dt * (0.25 + spinBoost);
    ring2.rotation.x -= dt * (0.2 + spinBoost);

    camera.position.x = curX * 0.55;
    camera.position.y = 0.6 + curY * 0.4;
    camera.position.z = 10 - curProgress * 1.1 - celebrate * 0.7;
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
      spinBoost = Math.min(2.4, spinBoost + strength * 0.95);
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