'use client';

import React from 'react';

// Empty states from the approved prototype: 88px inset circle with a 44px
// line drawing in accent (secondary lines in muted), bold title, one muted
// line, optional action button. Rendered when the real data list is empty.
const DRAWINGS = {
  // No receipts yet
  receipt: <svg viewBox="0 0 48 48"><path d="M12 6h24v36l-6-4-6 4-6-4-6 4z" /><path className="dim" d="M18 16h12M18 23h12M18 30h7" /><path d="M38 4v6M35 7h6" /></svg>,
  // No bills posted
  calendar: <svg viewBox="0 0 48 48"><rect x="7" y="10" width="34" height="30" rx="6" /><path className="dim" d="M7 19h34M16 6v8M32 6v8" /><path d="M18 29l4 4 8-8" /></svg>,
  // All settled up — a single check badge (no symbol stacking)
  settled: <svg viewBox="0 0 48 48"><circle className="dim" cx="24" cy="24" r="16" /><path d="M16 24.5l5.5 5.5L33 18" /></svg>,
  // No spending yet
  chart: <svg viewBox="0 0 48 48"><path className="dim" d="M6 40h36" /><path d="M12 40v-8M20 40v-14M28 40v-6M36 40v-18" /><path d="M8 20c6-6 10 2 16-4s10-2 16-8" /></svg>,
  // No groups yet
  groups: <svg viewBox="0 0 48 48"><circle cx="18" cy="16" r="6" /><circle cx="34" cy="18" r="5" /><path className="dim" d="M6 38c0-6 6-10 12-10s12 4 12 10M32 28c6 0 10 4 10 10" /></svg>,
};

export default function EmptyState({ art, title, children, action }) {
  return (
    <div className="empty">
      <div className="art">{DRAWINGS[art] || DRAWINGS.chart}</div>
      <strong>{title}</strong>
      <p className="muted sm">{children}</p>
      {action}
    </div>
  );
}
