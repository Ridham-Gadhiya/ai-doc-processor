import type { Transition, Variants } from 'framer-motion';

export const LUXURY_EASE: readonly [number, number, number, number] = [0.22, 1, 0.36, 1];
export const OPERATE_EASE = LUXURY_EASE;

export const FAST_TRANSITION: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1],
};

export const BASE_TRANSITION: Transition = {
  duration: 0.36,
  ease: [0.22, 1, 0.36, 1],
};

export const PANEL_TRANSITION: Transition = {
  duration: 0.42,
  ease: [0.22, 1, 0.36, 1],
};

export const SPRING_SNAPPY: Transition = {
  duration: 0.34,
  ease: [0.22, 1, 0.36, 1],
};

export const SPRING_GENTLE: Transition = {
  duration: 0.48,
  ease: [0.22, 1, 0.36, 1],
};

export const STAGGER_CONTAINER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.065,
      delayChildren: 0.03,
    },
  },
};

export const STAGGER_ITEM: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.48,
      ease: [0.22, 1, 0.36, 1],
    },
  },
};
