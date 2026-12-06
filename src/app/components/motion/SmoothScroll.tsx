'use client';

import { useEffect } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

let instance: Lenis | null = null;

/** The app-wide Lenis instance, or null before mount / for reduced-motion users. */
export const getLenis = () => instance;

/**
 * Scrolls the page to a position, through Lenis when it is running so the
 * movement uses the same easing as wheel scrolling.
 */
export function scrollToTop({ immediate = false }: { immediate?: boolean } = {}) {
  if (instance) {
    instance.scrollTo(0, { immediate });
  } else {
    window.scrollTo({ top: 0 });
  }
}

/**
 * Lenis smooth scrolling for the whole site (https://github.com/darkroomengineering/lenis).
 *
 * Lenis smooths the real window scroll rather than faking it with a transformed
 * wrapper, so everything that reads scroll position (the 3D card flight, depth
 * background, progress bar, back-to-top ring, sticky navbar) keeps working and
 * simply rides the eased motion.
 */
export default function SmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.085,              // lower = silkier glide (default 0.1)
      smoothWheel: true,
      wheelMultiplier: 0.95,
      anchors: true,            // in-page #links glide too
      allowNestedScroll: true,  // modals, lists and charts with their own scrollbars scroll normally
      stopInertiaOnNavigate: true,
      respectReducedMotion: true,
    });
    instance = lenis;
    return () => {
      lenis.destroy();
      if (instance === lenis) instance = null;
    };
  }, []);

  return null;
}
