'use client';

import Logo from '../components/Logo.jsx';

export default function Error({ error, reset, retry }) {
  // Next 16 documents `retry` as the preferred recovery prop; `reset` is kept
  // as a fallback for callers that still provide it.
  const tryAgain = retry || reset;

  return (
    <div className="main auth">
      <div className="brand">
        <Logo className="mark xl" />
        <h1>KomenSen</h1>
      </div>
      <div className="card">
        <h2>Something went wrong</h2>
        <p className="muted sm">
          The page hit an unexpected error. Try again, or reload if it keeps happening.
        </p>
        {error?.digest && <p className="muted sm">Error reference: {error.digest}</p>}
        <div className="actions">
          <button className="btn p" onClick={() => tryAgain?.()}>Try again</button>
          <button className="btn" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    </div>
  );
}
