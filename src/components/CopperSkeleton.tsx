import React from 'react';

/**
 * Dark-glass placeholder with a single GPU-composited copper sheen sweep.
 * The sheen is a transform-only pseudo-element; no box-shadow or layout shift.
 * Under prefers-reduced-motion the sweep stops and a static placeholder stays.
 */
export function CopperSkeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`copper-skeleton rounded-xl ${className}`} />;
}

export default CopperSkeleton;
