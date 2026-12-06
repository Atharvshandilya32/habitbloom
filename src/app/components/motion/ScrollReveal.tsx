'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';

// Layout effect so blocks are placed in 3D before the first paint (no flash).
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/* ── Tuning ─────────────────────────────────────────────────────────────── */
const PERSPECTIVE = 1100;        // px — lower = more dramatic depth
const ENTER_TILT = 38;           // deg: cards start lying back, then stand up
const ENTER_SWING = 26;          // deg: side cards swing in from left/right
const ENTER_DEPTH = 260;         // px pushed back into the screen
const ENTER_LIFT = 90;           // px below their resting place
const ENTER_DISTANCE = 0.6;      // fraction of the viewport a block travels to land
const EXIT_TILT = 16;            // deg: blocks tip away as they leave the top
const EXIT_DEPTH = 120;
const EXIT_ZONE = 0.22;          // top fraction of the viewport where exit plays
const INTRO_MS = 950;            // on-load / newly-added entrance
const INTRO_STAGGER_MS = 85;

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
}

type BlockState = { introStart: number | null; intro: number; styled: boolean };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (t: number) => t * t * (3 - 2 * t); // stays in 3D longer, lands softly
const easeOutBack = (t: number) => { const c = 1.25; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/**
 * Scroll-driven 3D for every block of the wrapped view.
 *
 * Each card/section starts lying back in 3D space (tilted, pushed into the screen,
 * swung toward the side it sits on) and stands up into place as you scroll down;
 * as it leaves the top it tips back away. The motion is tied to the scroll position,
 * so scrolling up plays it in reverse. Blocks already on screen fly in with a
 * cascade on load, and newly added content (a new habit) does the same.
 *
 * Blocks at rest carry no inline styles at all, so hover effects and fixed-position
 * modals inside them behave normally. Fixed/sticky elements are never touched, and
 * reduced-motion users get static content.
 */
export default function ScrollReveal({ children, className = '' }: ScrollRevealProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const states = new Map<HTMLElement, BlockState>();
    let frame = 0;

    const isAnimatable = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = getComputedStyle(el);
      return style.position !== 'fixed' && style.position !== 'sticky' && style.display !== 'none';
    };

    // Top-level sections of the view; single wrapper divs are skipped and
    // rows of a few cards are split so each card moves on its own.
    const findBlocks = (): HTMLElement[] => {
      let level = Array.from(root.children);
      while (level.length === 1 && level[0].children.length > 0 && !(level[0] instanceof SVGElement)) {
        level = Array.from(level[0].children);
      }
      const blocks: HTMLElement[] = [];
      level.forEach((el) => {
        if (!isAnimatable(el)) return;
        const display = getComputedStyle(el).display;
        const kids = Array.from(el.children).filter(isAnimatable);
        if ((display.includes('grid') || display.includes('flex')) && kids.length > 1 && kids.length <= 12) {
          blocks.push(...kids);
        } else {
          blocks.push(el);
        }
      });
      return blocks;
    };

    const clear = (el: HTMLElement) => {
      el.style.removeProperty('transform');
      el.style.removeProperty('transform-origin');
      el.style.removeProperty('opacity');
      el.style.removeProperty('will-change');
      el.style.removeProperty('backface-visibility');
    };

    const render = (now: number) => {
      frame = 0;
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      let introRunning = false;

      states.forEach((st, el) => {
        if (!el.isConnected) { states.delete(el); return; }

        if (st.introStart !== null) {
          st.intro = clamp01((now - st.introStart) / INTRO_MS);
          if (st.intro >= 1) st.introStart = null; else introRunning = true;
        }

        const r = el.getBoundingClientRect();
        // Skip far-off blocks entirely (cheap), but reset any leftover styles
        if (r.top > vh * 1.6 || r.bottom < -vh * 0.6) { if (st.styled) { clear(el); st.styled = false; } return; }

        const scrollIn = clamp01((vh - r.top) / (vh * ENTER_DISTANCE));
        const scrollEnter = smoothstep(scrollIn);
        const introEnter = easeOutBack(st.intro); // springs slightly past, then settles
        const enter = scrollEnter < 1 ? Math.min(scrollEnter, introEnter) : introEnter;
        const exit = r.bottom < vh * EXIT_ZONE ? clamp01(1 - r.bottom / (vh * EXIT_ZONE)) : 0;

        if (st.introStart === null && enter >= 0.999 && exit <= 0.001) {
          if (st.styled) { clear(el); st.styled = false; }
          return;
        }

        const away = 1 - Math.min(enter, 1);                       // 1 → fully away, 0 → landed (can dip <0 for overshoot)
        const side = clamp01(Math.abs((r.left + r.width / 2) - vw / 2) / (vw / 2)) * Math.sign((r.left + r.width / 2) - vw / 2);

        let rx = away * ENTER_TILT - exit * EXIT_TILT;
        let ry = -side * ENTER_SWING * Math.max(away, 0);
        let tz = -Math.max(away, 0) * ENTER_DEPTH - exit * EXIT_DEPTH;
        let ty = away * ENTER_LIFT;
        const opacity = clamp01(Math.min(0.08 + 0.92 * Math.min(enter, 1) * 1.15, 1 - exit * 0.65));

        // Very tall blocks (big grids/charts) get a gentler version so they stay readable
        if (r.height > vh * 0.8) { rx *= 0.45; ry *= 0.45; tz *= 0.5; ty *= 0.6; }

        el.style.transformOrigin = exit > 0 ? '50% 0%' : '50% 100%';
        el.style.transform = `perspective(${PERSPECTIVE}px) translate3d(0, ${ty.toFixed(1)}px, ${tz.toFixed(1)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        el.style.opacity = opacity.toFixed(3);
        el.style.willChange = 'transform, opacity';
        el.style.backfaceVisibility = 'hidden';
        st.styled = true;
      });

      if (introRunning) frame = requestAnimationFrame(render);
    };

    const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };

    const collect = () => {
      const vh = window.innerHeight;
      const now = performance.now();
      const fresh = findBlocks().filter((el) => !states.has(el));
      if (!fresh.length) return;
      // Blocks already on screen get a cascading entrance, top-left first
      const onScreen = fresh
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.top < vh && r.bottom > 0)
        .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
        .map(({ el }) => el);
      fresh.forEach((el) => states.set(el, { introStart: null, intro: 1, styled: false }));
      onScreen.forEach((el, i) => {
        const st = states.get(el)!;
        st.introStart = now + Math.min(i, 9) * INTRO_STAGGER_MS;
        st.intro = 0;
      });
      render(now); // place them before paint
    };

    collect();

    let mutationFrame = 0;
    const mo = new MutationObserver(() => {
      if (mutationFrame) return;
      mutationFrame = requestAnimationFrame(() => { mutationFrame = 0; collect(); });
    });
    mo.observe(root, { childList: true, subtree: true });

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);

    return () => {
      mo.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(mutationFrame);
      states.forEach((_, el) => clear(el));
      states.clear();
    };
  }, []);

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}
