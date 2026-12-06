'use client';

import React, { useEffect } from 'react';
import { motion, MotionValue, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

type ShapeKind = 'petal' | 'orb' | 'ring';

interface Shape {
  kind: ShapeKind;
  left: string;   // horizontal position
  top: number;    // starting position in viewport heights
  size: number;   // px
  z: number;      // depth: negative = far away
  spin: number;   // degrees of rotation per 1000px scrolled
  tilt: number;   // base 3D tilt
  hue: 'emerald' | 'teal' | 'lime';
}

// Hand-placed so the scene feels composed rather than random. Far shapes drift
// slowly, near ones rush past — that speed difference is what reads as depth.
const SHAPES: Shape[] = [
  { kind: 'orb',   left: '8%',  top: 0.15, size: 220, z: -700, spin: 0,   tilt: 0,  hue: 'teal' },
  { kind: 'petal', left: '78%', top: 0.10, size: 150, z: -250, spin: 40,  tilt: 55, hue: 'emerald' },
  { kind: 'ring',  left: '62%', top: 0.55, size: 260, z: -500, spin: 60,  tilt: 65, hue: 'emerald' },
  { kind: 'petal', left: '14%', top: 0.75, size: 110, z: 80,   spin: -70, tilt: 40, hue: 'lime' },
  { kind: 'orb',   left: '86%', top: 1.10, size: 120, z: -120, spin: 0,   tilt: 0,  hue: 'emerald' },
  { kind: 'ring',  left: '4%',  top: 1.35, size: 170, z: -300, spin: -50, tilt: 70, hue: 'teal' },
  { kind: 'petal', left: '55%', top: 1.60, size: 190, z: -600, spin: 30,  tilt: 50, hue: 'teal' },
  { kind: 'orb',   left: '30%', top: 2.10, size: 90,  z: 140,  spin: 0,   tilt: 0,  hue: 'lime' },
  { kind: 'petal', left: '82%', top: 2.40, size: 130, z: -80,  spin: -45, tilt: 60, hue: 'emerald' },
  { kind: 'ring',  left: '40%', top: 2.90, size: 220, z: -650, spin: 45,  tilt: 60, hue: 'emerald' },
  { kind: 'orb',   left: '10%', top: 3.20, size: 160, z: -400, spin: 0,   tilt: 0,  hue: 'emerald' },
  { kind: 'petal', left: '68%', top: 3.60, size: 100, z: 120,  spin: 80,  tilt: 35, hue: 'lime' },
];

const COLORS = {
  emerald: ['#34d399', '#059669'],
  teal: ['#5eead4', '#0d9488'],
  lime: ['#bef264', '#65a30d'],
} as const;

function ShapeView({ shape, scrollY }: { shape: Shape; scrollY: MotionValue<number> }) {
  // Parallax speed grows as the shape gets nearer (z toward +)
  const speed = 0.12 + ((shape.z + 700) / 850) * 0.75;
  const y = useTransform(scrollY, (v) => -v * speed);
  const rotateZ = useTransform(scrollY, (v) => (v / 1000) * shape.spin);
  const rotateY = useTransform(scrollY, (v) => (shape.kind === 'orb' ? 0 : (v / 1000) * shape.spin * 0.8));
  const [light, dark] = COLORS[shape.hue];
  const farFade = shape.z < -450 ? 0.6 : shape.z < -150 ? 0.8 : 0.95;

  const base: React.CSSProperties = {
    position: 'absolute',
    left: shape.left,
    top: `${shape.top * 100}vh`,
    width: shape.size,
    height: shape.size,
    opacity: farFade,
  };

  if (shape.kind === 'orb') {
    return (
      <motion.div
        style={{
          ...base, y, z: shape.z, borderRadius: '50%',
          background: `radial-gradient(circle at 32% 28%, #ffffff 0%, ${light} 22%, ${dark} 70%, rgba(6,78,59,0.9) 100%)`,
          boxShadow: `0 30px 60px -20px ${dark}66, inset -12px -18px 30px rgba(0,0,0,0.18)`,
        }}
      />
    );
  }

  if (shape.kind === 'ring') {
    return (
      <motion.div
        style={{
          ...base, y, z: shape.z, rotateX: shape.tilt, rotateZ, rotateY,
          borderRadius: '50%', border: `3px solid ${light}`,
          boxShadow: `0 0 30px ${light}55, inset 0 0 24px ${light}44`,
        }}
      />
    );
  }

  // petal: a leaf-like lozenge with a sheen, spinning in 3D
  return (
    <motion.div
      style={{
        ...base, y, z: shape.z, rotateX: shape.tilt, rotateZ, rotateY,
        borderRadius: '70% 0 70% 0',
        background: `linear-gradient(135deg, ${light} 0%, ${dark} 100%)`,
        boxShadow: `0 25px 50px -18px ${dark}80, inset 6px 6px 18px rgba(255,255,255,0.45)`,
      }}
    />
  );
}

/**
 * A fixed 3D scene behind the app: shapes at different depths drift past at
 * different speeds as you scroll, over a perspective grid floor that rolls by.
 * The whole scene tilts gently toward the mouse. Sits behind everything
 * (z-index -10) and ignores pointer events. Static for reduced-motion users.
 */
export default function DepthBackground() {
  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const smoothY = useSpring(scrollY, { stiffness: 120, damping: 30, mass: 0.4 });

  const still = useMotionValue(0);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const tiltY = useSpring(useTransform(mouseX, [-1, 1], [-6, 6]), { stiffness: 60, damping: 20 });
  const tiltX = useSpring(useTransform(mouseY, [-1, 1], [5, -5]), { stiffness: 60, damping: 20 });
  // The camera also pitches a little as you travel down the page
  const scrollPitch = useTransform(smoothY, [0, 3000], [0, 8], { clamp: false });
  const sceneRotateX = useTransform([tiltX, scrollPitch] as MotionValue<number>[], ([a, b]) => (a as number) + (b as number));

  // Floor grid rolls toward you as you scroll
  const floorOffset = useTransform(smoothY, (v) => `0px ${(v * 0.6) % 80}px`);

  useEffect(() => {
    if (reduceMotion || !window.matchMedia?.('(pointer: fine)').matches) return;
    const onMove = (e: PointerEvent) => {
      mouseX.set((e.clientX / window.innerWidth) * 2 - 1);
      mouseY.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [mouseX, mouseY, reduceMotion]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-gradient-to-b from-slate-50 via-emerald-50/40 to-teal-50/50 dark:from-black dark:via-emerald-950/20 dark:to-black"
      style={{ perspective: 1000, perspectiveOrigin: '50% 30%' }}
    >
      {/* perspective floor */}
      <motion.div
        className="absolute left-[-50%] right-[-50%] bottom-[-35%] h-[90%] opacity-60 dark:opacity-40"
        style={{
          rotateX: 72,
          transformOrigin: '50% 100%',
          backgroundImage:
            'linear-gradient(rgba(16,185,129,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(16,185,129,0.3) 1px, transparent 1px)',
          backgroundSize: '80px 80px',
          backgroundPosition: reduceMotion ? '0 0' : floorOffset,
          maskImage: 'linear-gradient(to top, black 10%, transparent 85%)',
          WebkitMaskImage: 'linear-gradient(to top, black 10%, transparent 85%)',
        }}
      />

      {/* horizon glow */}
      <div className="absolute inset-x-0 top-[38%] h-64 bg-emerald-300/20 blur-3xl dark:bg-emerald-500/10" />

      {/* floating shapes */}
      <motion.div
        className="absolute inset-0"
        style={{ transformStyle: 'preserve-3d', rotateX: reduceMotion ? 0 : sceneRotateX, rotateY: reduceMotion ? 0 : tiltY }}
      >
        {SHAPES.map((shape, i) => (
          <ShapeView key={i} shape={shape} scrollY={reduceMotion ? still : smoothY} />
        ))}
      </motion.div>

      {/* soft veil keeps foreground text readable */}
      <div className="absolute inset-0 bg-white/20 dark:bg-black/40" />
    </div>
  );
}
