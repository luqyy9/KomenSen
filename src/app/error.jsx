'use client';

export default function Error({ error, reset, retry }) {
  // Next 16 documents `retry` as the preferred recovery prop; `reset` is kept
  // as a fallback for callers that still provide it.
  const tryAgain = retry || reset;

  return (
    <div className="app">
      <header className="topbar">
        <h1>Housemate Hub</h1>
      </header>
      <main className="view">
        <div className="card">
          <h2>Something went wrong</h2>
          <p className="muted small">
            The page hit an unexpected error. Try again, or reload if it keeps happening.
          </p>
          {error?.digest && <p className="muted small">Error reference: {error.digest}</p>}
          <button className="btn" onClick={() => tryAgain?.()}>Try again</button>
          <button className="btn ghost" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </main>
    </div>
  );
}
