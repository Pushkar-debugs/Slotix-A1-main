import React from 'react';
import { motion, useReducedMotion, type Variants } from 'motion/react';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const containerVariants: Variants = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.065,
      delayChildren: 0.04,
    },
  },
};

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 14, scale: 0.985 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.38, ease: EASE_OUT },
  },
};

const reducedItemVariants: Variants = {
  hidden: { opacity: 1, y: 0, scale: 1 },
  show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0 } },
};

function flattenChildren(children: React.ReactNode, keyPrefix = 's'): React.ReactNode[] {
  const result: React.ReactNode[] = [];
  React.Children.forEach(children, (child, index) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (React.isValidElement(child) && child.type === React.Fragment) {
      const fragmentProps = child.props as { children?: React.ReactNode };
      result.push(...flattenChildren(fragmentProps.children, `${keyPrefix}-${index}`));
      return;
    }
    const key = React.isValidElement(child) && child.key !== null ? child.key : `${keyPrefix}-${index}`;
    result.push(
      <React.Fragment key={key}>{child}</React.Fragment>
    );
  });
  return result;
}

export interface StaggerViewProps {
  children: React.ReactNode;
  className?: string;
  /** Wrap each direct child in a GPU-only reveal item. Set false when children are already StaggerCard. */
  wrap?: boolean;
  stagger?: number;
  delay?: number;
}

/**
 * Container that cascades its direct children in one after another on mount/remount.
 * Key it by the active tab/section ID to replay the entrance on every tab switch.
 * Animates opacity and transform only.
 */
export function StaggerView({
  children,
  className,
  wrap = true,
  stagger = 0.065,
  delay = 0.04,
}: StaggerViewProps) {
  const reduced = useReducedMotion();
  const items = React.useMemo(() => (wrap ? flattenChildren(children) : []), [children, wrap]);

  return (
    <motion.div
      className={className}
      variants={{
        hidden: {},
        show: {
          transition: reduced
            ? { staggerChildren: 0, delayChildren: 0 }
            : { staggerChildren: stagger, delayChildren: delay },
        },
      }}
      initial="hidden"
      animate="show"
    >
      {wrap
        ? items.map((child, index) => (
            <motion.div
              key={(React.isValidElement(child) && child.key !== null ? child.key : index) as React.Key}
              variants={reduced ? reducedItemVariants : itemVariants}
            >
              {child}
            </motion.div>
          ))
        : children}
    </motion.div>
  );
}

export function StaggerCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div className={className} variants={reduced ? reducedItemVariants : itemVariants}>
      {children}
    </motion.div>
  );
}
