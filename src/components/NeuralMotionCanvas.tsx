import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  hue: 'cyan' | 'violet' | 'ice';
}

interface Spark {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
}

export function NeuralMotionCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let rafId = 0;
    let pointerX = 0.5;
    let pointerY = 0.5;
    let frame = 0;

    const particles: Particle[] = [];
    const sparks: Spark[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      particles.length = 0;
      const count = Math.min(72, Math.max(32, Math.floor((width * height) / 22000)));
      const hues: Array<'cyan' | 'violet' | 'ice'> = ['cyan', 'cyan', 'violet', 'ice'];
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.35,
          vy: (Math.random() - 0.5) * 0.28,
          r: 1.1 + Math.random() * 1.9,
          alpha: 0.28 + Math.random() * 0.55,
          hue: hues[i % hues.length],
        });
      }
    };

    const spawnSpark = () => {
      const centerX = width * 0.48;
      const baseY = height * 0.72;
      sparks.push({
        x: centerX + (Math.random() - 0.5) * Math.min(260, width * 0.28),
        y: baseY + (Math.random() - 0.5) * 18,
        vy: -(0.35 + Math.random() * 0.85),
        life: 0,
        maxLife: 110 + Math.random() * 120,
        r: 1 + Math.random() * 1.8,
      });
    };

    const handleMove = (e: PointerEvent) => {
      pointerX = e.clientX / Math.max(1, window.innerWidth);
      pointerY = e.clientY / Math.max(1, window.innerHeight);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handleMove, { passive: true });

    const colorFor = (hue: Particle['hue'], alpha: number) => {
      if (hue === 'violet') return `rgba(167, 139, 250, ${alpha})`;
      if (hue === 'ice') return `rgba(224, 242, 254, ${alpha})`;
      return `rgba(56, 189, 248, ${alpha})`;
    };

    const draw = () => {
      frame += 1;
      ctx.clearRect(0, 0, width, height);

      const pxOffset = (pointerX - 0.5) * 14;
      const pyOffset = (pointerY - 0.5) * 10;

      // Subtle animated DNA double-helix shimmer in upper-center
      const helixCenterX = width * 0.54 + pxOffset * 0.4;
      const helixTop = height * 0.04;
      const helixHeight = height * 0.46;
      const pairs = 14;
      for (let i = 0; i < pairs; i++) {
        const t = i / (pairs - 1);
        const y = helixTop + t * helixHeight;
        const phase = t * Math.PI * 3.1 + (reducedMotion ? 0 : frame * 0.014);
        const spread = 24 + Math.sin(t * Math.PI) * 18;
        const x1 = helixCenterX + Math.sin(phase) * spread + t * 28;
        const x2 = helixCenterX - Math.sin(phase) * spread + t * 28;
        const depth1 = (Math.cos(phase) + 1) * 0.5;
        const depth2 = 1 - depth1;

        ctx.strokeStyle = `rgba(96, 165, 250, ${0.12 + 0.1 * Math.abs(Math.cos(phase))})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();

        ctx.fillStyle = `rgba(56, 189, 248, ${0.16 + depth1 * 0.36})`;
        ctx.beginPath();
        ctx.arc(x1, y, 1.5 + depth1 * 1.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(167, 139, 250, ${0.16 + depth2 * 0.36})`;
        ctx.beginPath();
        ctx.arc(x2, y, 1.5 + depth2 * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Connect nearby synaptic particles
      const maxDist = 115;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        if (!reducedMotion) {
          a.x += a.vx;
          a.y += a.vy;
          if (a.x < -20) a.x = width + 20;
          if (a.x > width + 20) a.x = -20;
          if (a.y < -20) a.y = height + 20;
          if (a.y > height + 20) a.y = -20;
        }

        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDist * maxDist) {
            const dist = Math.sqrt(d2);
            const alpha = (1 - dist / maxDist) * 0.18;
            ctx.strokeStyle = `rgba(96, 165, 250, ${alpha})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(a.x + pxOffset * 0.5, a.y + pyOffset * 0.5);
            ctx.lineTo(b.x + pxOffset * 0.5, b.y + pyOffset * 0.5);
            ctx.stroke();
          }
        }
      }

      // Render glowing synaptic nodes
      for (const p of particles) {
        const x = p.x + pxOffset * 0.5;
        const y = p.y + pyOffset * 0.5;
        const pulse = reducedMotion ? 1 : 0.78 + Math.sin(frame * 0.03 + p.x * 0.02) * 0.22;
        ctx.fillStyle = colorFor(p.hue, p.alpha * pulse);
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rising pedestal energy sparks
      if (!reducedMotion && frame % 6 === 0 && sparks.length < 36) {
        spawnSpark();
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (!reducedMotion) {
          s.y += s.vy;
          s.life += 1;
        }
        const progress = s.life / s.maxLife;
        if (progress >= 1) {
          sparks.splice(i, 1);
          continue;
        }
        const fade = Math.sin(progress * Math.PI);
        ctx.fillStyle = `rgba(56, 189, 248, ${fade * 0.65})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handleMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    />
  );
}
