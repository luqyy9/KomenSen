'use client';

import React from 'react';

// KomenSen logo (komensen-logo.svg): cyan rounded tile, dark roof, split coin.
// Inline SVG keeps it crisp at every size; `xl` is the auth screen variant.
export default function Logo({ className = 'mark' }) {
  return (
    <svg className={className} viewBox="0 0 48 48" role="img" aria-label="KomenSen logo">
      <rect x="3" y="3" width="42" height="42" rx="13" fill="currentColor" stroke="none" />
      <path d="M13 21 24 11l11 10" fill="none" stroke="#23262c" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23 23a8 8 0 0 0 0 16z" fill="#23262c" stroke="none" />
      <path d="M25 23a8 8 0 0 1 0 16z" fill="none" stroke="#23262c" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
