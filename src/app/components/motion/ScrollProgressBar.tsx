'use client';

import { motion, useReducedMotion, useScroll, useSpring } from 'framer-motion';

/** Thin emerald bar across the top of the window that fills as the page is scrolled. */
export default function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const reduceMotion = useReducedMotion();
  const smooth = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.3, restDelta: 0.001 });

  return (
    <motion.div
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-gradient-to-r from-emerald-400 via-teal-400 to-lime-400 shadow-[0_0_12px_rgba(16,185,129,0.55)] pointer-events-none"
      style={{ scaleX: reduceMotion ? scrollYProgress : smooth }}
    />
  );
}
