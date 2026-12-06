'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';

// useLayoutEffect hides blocks before the first paint (no flash); falls back on the server.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const STAGGER_MS = 70;
const MAX_STAGGER_STEPS = 8;
const ANIMATION_MS = 900;

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Reveals the blocks of whatever it wraps as they scroll into view: each card/section
 * rises, sharpens from a soft blur and fades in, with a short cascade between neighbours.
 * Rows of cards (grid/flex) cascade card-by-card. Content added later (new habits,
 * loaded data) animates in the same way.
 *
 * Works on any view without editing it. Fixed/sticky elements (modals, toolbars) are
 * never touched, all inline state is removed once a block has arrived, and users who
 * prefer reduced motion get the content instantly.
 */
export default function ScrollReveal({ children, className = '' }: ScrollRevealProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const tracked = new WeakSet<Element>();
    const timers = new Set<number>();
    let pending: HTMLElement[] = [];
    let frame = 0;

    const settle = (el: HTMLElement) => {
      el.classList.remove('sr-item', 'sr-in');
      el.style.removeProperty('transition-delay');
    };

    const flush = () => {
      frame = 0;
      // Reveal top-to-bottom, left-to-right so the cascade reads naturally
      const batch = pending
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
      pending = [];
      batch.forEach(({ el }, i) => {
        const delay = Math.min(i, MAX_STAGGER_STEPS) * STAGGER_MS;
        el.style.transitionDelay = `${delay}ms`;
        el.classList.add('sr-in');
        const t = window.setTimeout(() => {
          timers.delete(t);
          settle(el);
        }, delay + ANIMATION_MS);
        timers.add(t);
      });
    };

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          io.unobserve(entry.target);
          pending.push(entry.target as HTMLElement);
        });
        if (pending.length && !frame) frame = requestAnimationFrame(flush);
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0 },
    );

    const isAnimatable = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const style = getComputedStyle(el);
      return style.position !== 'fixed' && style.position !== 'sticky' && style.display !== 'none';
    };

    // A "block" is a top-level section of the view. Single wrapper divs are skipped, and
    // grid/flex rows of a few cards are split so each card gets its own beat.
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

    const collect = () => {
      const fresh = findBlocks().filter((el) => !tracked.has(el));
      if (!fresh.length) return;
      // Hide new blocks instantly (no fade-out), then re-enable transitions for the reveal
      fresh.forEach((el) => {
        tracked.add(el);
        el.style.transition = 'none';
        el.classList.add('sr-item');
      });
      void root.offsetHeight; // commit the hidden state before transitions come back
      fresh.forEach((el) => {
        el.style.removeProperty('transition');
        io.observe(el);
      });
    };

    collect();

    let mutationFrame = 0;
    const mo = new MutationObserver(() => {
      if (mutationFrame) return;
      mutationFrame = requestAnimationFrame(() => {
        mutationFrame = 0;
        collect();
      });
    });
    mo.observe(root, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(mutationFrame);
      timers.forEach((t) => clearTimeout(t));
      root.querySelectorAll<HTMLElement>('.sr-item').forEach(settle);
    };
  }, []);

  return (
    <div ref={rootRef} className={className}>
      {children}
    </div>
  );
}
