export function launchConfetti() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999;';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); return; }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.scale(dpr, dpr);

  const vw = window.innerWidth, vh = window.innerHeight;
  const colors = ['#00f0ff', '#6366f1', '#ec4899', '#10b981', '#fbbf24', '#ffffff'];
  const pieces = Array.from({ length: 65 }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.3;
    const speed = 6 + Math.random() * 10;
    return {
      x: vw * (0.3 + Math.random() * 0.4),
      y: vh * 0.55,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.25,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1
    };
  });

  const start = performance.now();
  function frame(now) {
    const elapsed = now - start;
    ctx.clearRect(0, 0, vw, vh);
    let alive = false;
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.28;
      p.vx *= 0.99;
      p.rot += p.vr;
      if (elapsed > 1100) p.alpha = Math.max(0, 1 - (elapsed - 1100) / 800);
      if (p.alpha > 0.02 && p.y < vh + 40) alive = true;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
      ctx.restore();
    }
    if (alive && elapsed < 2200) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
}

export function animateCount(el, from, to, suffix = '') {
  if (!el) return;
  if (from === to || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = `${to}${suffix}`;
    return;
  }
  const duration = 450, start = performance.now();
  function step(now) {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = `${Math.round(from + (to - from) * eased)}${suffix}`;
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

export function initCoolEffects() {
  if (window.__exhibitionEffectsInit) return;
  window.__exhibitionEffectsInit = true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  initAmbientParticles();
  initClickShockwave();

  // Desktop mouse-only effects (never runs on touchscreens)
  if (window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
    initNeonCursor();
    initCardSpotlightAndTilt();
  }
}

function initAmbientParticles() {
  const canvas = document.createElement('canvas');
  canvas.className = 'ambient-canvas no-print';
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let w = 0, h = 0;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });

  const count = w < 640 ? 18 : 30;
  const palette = ['rgba(0, 240, 255, ', 'rgba(168, 85, 247, ', 'rgba(236, 72, 153, '];
  const motes = Array.from({ length: count }, (_, i) => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: 1.2 + Math.random() * 2.1,
    vx: (Math.random() - 0.5) * 0.32,
    vy: -0.15 - Math.random() * 0.3,
    color: palette[i % palette.length],
    alpha: 0.22 + Math.random() * 0.42
  }));

  let rafId = null;
  function tick() {
    if (document.hidden) { rafId = null; return; }
    ctx.clearRect(0, 0, w, h);
    for (const m of motes) {
      m.x += m.vx;
      m.y += m.vy;
      if (m.y < -10) { m.y = h + 10; m.x = Math.random() * w; }
      if (m.x < -10) m.x = w + 10;
      if (m.x > w + 10) m.x = -10;

      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fillStyle = `${m.color}${m.alpha})`;
      ctx.fill();
    }
    rafId = requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !rafId) rafId = requestAnimationFrame(tick);
  });
  rafId = requestAnimationFrame(tick);
}

function initClickShockwave() {
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('button, .btn, .option-btn, .card')) return;
    const ring = document.createElement('span');
    ring.className = 'click-ring no-print';
    ring.style.left = `${e.clientX}px`;
    ring.style.top = `${e.clientY}px`;
    document.body.appendChild(ring);
    const cleanup = () => ring.remove();
    ring.addEventListener('animationend', cleanup, { once: true });
    setTimeout(cleanup, 600);
  }, { passive: true });
}

function initNeonCursor() {
  const dot = document.createElement('div');
  dot.className = 'cursor-dot no-print';
  const halo = document.createElement('div');
  halo.className = 'cursor-halo no-print';
  document.body.append(halo, dot);

  let mx = -100, my = -100, hx = -100, hy = -100, visible = false, hovering = false;

  document.addEventListener('pointermove', e => {
    mx = e.clientX;
    my = e.clientY;
    if (!visible) {
      hx = mx; hy = my;
      visible = true;
      dot.style.opacity = '1';
      halo.style.opacity = '1';
    }
    hovering = Boolean(e.target.closest('button, a, .btn, select, input, textarea'));
    dot.classList.toggle('active', hovering);
    halo.classList.toggle('active', hovering);
  }, { passive: true });

  document.addEventListener('mouseleave', () => {
    visible = false;
    dot.style.opacity = '0';
    halo.style.opacity = '0';
  });

  function loop() {
    if (visible) {
      hx += (mx - hx) * 0.18;
      hy += (my - hy) * 0.18;
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0) translate(-50%, -50%)`;
      halo.style.transform = `translate3d(${hx}px, ${hy}px, 0) translate(-50%, -50%)`;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

function initCardSpotlightAndTilt() {
  let activeTiltEl = null;

  document.addEventListener('pointermove', e => {
    const card = e.target.closest('.card');
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    }

    const tiltTarget = e.target.closest('.welcome-hero, .demo-step-card');
    if (activeTiltEl && activeTiltEl !== tiltTarget) {
      activeTiltEl.style.transform = '';
      activeTiltEl = null;
    }
    if (tiltTarget) {
      activeTiltEl = tiltTarget;
      const r = tiltTarget.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      tiltTarget.style.transform = `perspective(900px) rotateX(${(-py * 4).toFixed(2)}deg) rotateY(${(px * 4).toFixed(2)}deg)`;
    }
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (activeTiltEl) { activeTiltEl.style.transform = ''; activeTiltEl = null; }
  });
}