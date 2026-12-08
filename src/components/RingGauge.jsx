'use client';

import React, { useEffect, useState } from 'react';
import CountUp from './CountUp.jsx';

// Ring gauge from the approved prototype: 112px (136px from 900px, via CSS),
// r=44 in a 100 viewBox, pathLength 100, 9px stroke, round cap, starts at
// 12 o'clock. The arc and the number animate in when mounted.
export default function RingGauge({ pct, label = 'free' }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const [dash, setDash] = useState('0 100');

  useEffect(() => {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setDash(p + ' 100'); return; }
    setDash('0 100');
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setDash(p + ' 100')));
    return () => cancelAnimationFrame(r);
  }, [p]);

  return (
    <div className="ring" role="img" aria-label={`${p}% ${label}`}>
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5fd6bd" />
            <stop offset="1" stopColor="#2f6f63" />
          </linearGradient>
        </defs>
        <circle className="trk" cx="50" cy="50" r="44" />
        <circle className="arc" cx="50" cy="50" r="44" pathLength="100"
          stroke="url(#ringGrad)" strokeDasharray={dash} />
      </svg>
      <div className="ring-c">
        <b><CountUp value={p} decimals={0} suffix="%" /></b>
        <span className="ring-l">{label}</span>
      </div>
    </div>
  );
}
