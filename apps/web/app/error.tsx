'use client';
import { useEffect } from 'react';

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error('[TERRA]', error);
  }, [error]);
  return (
    <div className="page">
      <div className="page-body" role="alert">
        <p className="lead">Something went wrong while drawing TERRA.</p>
        <p className="fine">No data was changed. Try again, or reload the page.</p>
        <button className="btn" onClick={() => retry()}>Try again</button>
      </div>
    </div>
  );
}
