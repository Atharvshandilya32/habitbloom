'use client';

import { useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring } from 'framer-motion';
import { ArrowUp } from 'lucide-react';

const SHOW_AFTER_PX = 600;

/** Floating button that appears once you scroll down; its ring shows how far down the page you are. */
export default function BackToTopButton() {
  const { scrollY, scrollYProgress } = useScroll();
  const reduceMotion = useReducedMotion();
  const ring = useSpring(scrollYProgress, { stiffness: 160, damping: 30, restDelta: 0.001 });
  const [visible, setVisible] = useState(false);

  useMotionValueEvent(scrollY, 'change', (y) => setVisible(y > SHOW_AFTER_PX));

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          aria-label="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })}
          initial={{ opacity: 0, scale: 0.6, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.6, y: 16 }}
          whileHover={{ scale: 1.08, y: -2 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 420, damping: 26 }}
          className="fixed bottom-6 right-6 z-40 grid h-12 w-12 place-items-center rounded-full border border-emerald-100 bg-white/85 text-emerald-600 shadow-lg shadow-emerald-500/15 backdrop-blur-md transition-colors hover:text-emerald-700 dark:border-emerald-900/60 dark:bg-slate-900/85 dark:text-emerald-400"
        >
          <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="21" fill="none" strokeWidth="3" className="stroke-emerald-100 dark:stroke-emerald-950" />
            <motion.circle
              cx="24" cy="24" r="21" fill="none" strokeWidth="3" strokeLinecap="round"
              className="stroke-emerald-500"
              style={{ pathLength: reduceMotion ? scrollYProgress : ring }}
            />
          </svg>
          <ArrowUp size={18} strokeWidth={2.5} className="relative" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
