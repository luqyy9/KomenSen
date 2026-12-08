'use client';

import React, { useEffect, useRef, useState } from 'react';

// Counts from 0 to `value` over 900ms (ease-out cubic), keeping the decimal
// places of the target. Falls back to the plain value with reduced motion.
// The value's source is unchanged — this only animates its display.
export default function CountUp({ value, decimals = 2, prefix = '', suffix = '' }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(target);
  const raf = useRef(0);

  useEffect(() => {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !target) { setShown(target); return; }
    const t0 = performance.now();
    const dur = 900;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(target * e);
      if (k < 1) raf.current = requestAnimationFrame(tick);
      else setShown(target);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);

  return <span>{prefix + shown.toFixed(decimals) + suffix}</span>;
}
