"use client";

export default function StudioError({ reset }: { reset: () => void }) {
  return <section className="panel" role="alert"><div className="panel-heading"><div><h2>Studio couldn’t load this view</h2><p>Try again. If it keeps happening, check the private database connection.</p></div></div><button className="button primary" onClick={reset}>Try again</button></section>;
}
