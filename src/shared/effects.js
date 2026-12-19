let sceneCtrl = null;

export function pulseScene(strength = 0.85) {
  sceneCtrl?.pulse(strength);
}

export function setSceneProgress(p) {
  sceneCtrl?.setProgress(p);
}

export function celebrateScene() {
  sceneCtrl?.celebrate();
}

export function syncSceneTheme() {
  sceneCtrl?.syncTheme();
}

export function triggerHaptic(ms = 10) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}

export function launchConfetti() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.scale(dpr, dpr);

  const colors = ['#00f0ff', '#6366f1', '#ec4899', '#10b981', '#f59e0b'];
  const pieces = Array.from({ length: 85 }, () => ({
    x: window.innerWidth * (0.2 + Math.random() * 0.6),
    y: window.innerHeight * 0.25,
    vx: (Math.random() - 0.5) * 11,
    vy: -Math.random() * 10 - 3,
    size: 5 + Math.random() * 6,
    rot: Math.random() * Math.PI * 2,
    vr: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)]
  }));

  let frame = 0;
  function step() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    pieces.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.28;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, 1 - frame / 120);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    });
    if (++frame < 125) requestAnimationFrame(step);
    else canvas.remove();
  }
  requestAnimationFrame(step);
}

export function animateCount(el, from, to, suffix = '') {
  if (!el) return;
  const start = performance.now();
  const dur = 520;
  const numFrom = Number(from) || 0;
  const numTo = Number(to) || 0;
  if (numFrom === numTo || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = `${numTo}${suffix}`;
    return;
  }
  function tick(now) {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = Math.round(numFrom + (numTo - numFrom) * eased);
    el.textContent = `${val}${suffix}`;
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function initAmbientParticles() {
  const canvas = document.createElement('canvas');
  canvas.className = 'ambient-canvas no-print';
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let w = 0;
  let h = 0;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const count = window.innerWidth < 640 ? 18 : 30;
  const colors = ['56, 189, 248', '129, 140, 248', '244, 114, 182'];
  const motes = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: 1.1 + Math.random() * 2.1,
    vx: (Math.random() - 0.5) * 0.28,
    vy: -0.14 - Math.random() * 0.34,
    alpha: 0.14 + Math.random() * 0.3,
    col: colors[Math.floor(Math.random() * colors.length)]
  }));

  let rafId = null;
  const draw = () => {
    if (document.hidden) {
      rafId = null;
      return;
    }
    ctx.clearRect(0, 0, w, h);
    for (const m of motes) {
      m.x += m.vx;
      m.y += m.vy;
      if (m.y < -12) {
        m.y = h + 12;
        m.x = Math.random() * w;
      }
      if (m.x < -12) m.x = w + 12;
      if (m.x > w + 12) m.x = -12;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${m.col}, ${m.alpha})`;
      ctx.fill();
    }
    rafId = requestAnimationFrame(draw);
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !rafId) rafId = requestAnimationFrame(draw);
  });
  rafId = requestAnimationFrame(draw);
}

function initClickShockwave() {
  document.addEventListener(
    'pointerdown',
    e => {
      const target = e.target.closest?.('.option-btn, button, .btn');
      if (!target) return;
      pulseScene(0.65);
      const ring = document.createElement('span');
      ring.className = 'click-ring';
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;
      ring.className = 'click-ring no-print';
      document.body.appendChild(ring);
      setTimeout(() => ring.remove(), 560);
    },
    { passive: true }
  );
}

function initNeonCursor() {
  const dot = document.createElement('div');
  dot.className = 'cursor-dot no-print';
  const halo = document.createElement('div');
  halo.className = 'cursor-halo no-print';
  document.body.append(halo, dot);

  let mx = window.innerWidth / 2;
  let my = window.innerHeight / 2;
  let hx = mx;
  let hy = my;
  let active = false;

  window.addEventListener(
    'pointermove',
    e => {
      mx = e.clientX;
      my = e.clientY;
      if (!active) {
        active = true;
        dot.style.opacity = '1';
        halo.style.opacity = '1';
      }
      dot.style.transform = `translate3d(${mx - 3.5}px, ${my - 3.5}px, 0)`;
      const interactive = e.target.closest?.('button, .btn, a, .option-btn, select, input');
      dot.classList.toggle('active', Boolean(interactive));
      halo.classList.toggle('active', Boolean(interactive));
    },
    { passive: true }
  );

  document.addEventListener('mouseleave', () => {
    dot.style.opacity = '0';
    halo.style.opacity = '0';
    active = false;
  });

  const lerpHalo = () => {
    hx += (mx - hx) * 0.16;
    hy += (my - hy) * 0.16;
    const offset = halo.classList.contains('active') ? 22 : 15;
    halo.style.transform = `translate3d(${hx - offset}px, ${hy - offset}px, 0)`;
    requestAnimationFrame(lerpHalo);
  };
  requestAnimationFrame(lerpHalo);
}

function initCardSpotlightAndTilt() {
  document.addEventListener(
    'pointermove',
    e => {
      const card = e.target.closest?.('.card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);

      if (card.matches('.welcome-hero, .demo-step-card')) {
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-py * 4).toFixed(2)}deg) rotateY(${(px * 4).toFixed(2)}deg) translateY(-2px)`;
      }
    },
    { passive: true }
  );

  document.addEventListener(
    'pointerout',
    e => {
      const card = e.target.closest?.('.welcome-hero, .demo-step-card');
      if (card && !card.contains(e.relatedTarget)) {
        card.style.transform = '';
      }
    },
    { passive: true }
  );
}

function initMagneticButtons() {
  document.addEventListener('pointermove', e => {
    const btn = e.target.closest?.('button.primary, .btn.primary, .welcome-cta');
    if (!btn || btn.disabled) return;
    const r = btn.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) * 0.14;
    const dy = (e.clientY - (r.top + r.height / 2)) * 0.18;
    btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }, { passive: true });

  document.addEventListener('pointerout', e => {
    const btn = e.target.closest?.('button.primary, .btn.primary, .welcome-cta');
    if (btn && !btn.contains(e.relatedTarget)) {
      btn.style.transform = '';
    }
  }, { passive: true });
}

export function initCoolEffects() {
  if (window.__exhibitionEffectsInit) return;
  window.__exhibitionEffectsInit = true;
  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  import('./threeScene.js')
    .then(({ createThreeExhibitionScene }) => {
      sceneCtrl = createThreeExhibitionScene({ reducedMotion });
      if (!sceneCtrl) initAmbientParticles();
    })
    .catch(err => {
      console.warn('Three.js load failed:', err);
      initAmbientParticles();
    });

  if (reducedMotion) return;

  initClickShockwave();

  if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
    initNeonCursor();
    initCardSpotlightAndTilt();
    initMagneticButtons();
  }
}