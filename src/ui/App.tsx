import { lazy, Suspense, useEffect, useState } from 'react';

const SandboxPage = lazy(() =>
  import('./sandbox/SandboxPage').then((m) => ({ default: m.SandboxPage })),
);
const Steg0Page = lazy(() => import('./steg0/Steg0Page').then((m) => ({ default: m.Steg0Page })));

/** Enkel ruting med #: forsiden er sandkassen, #/tester er de tekniske testene fra steg 0. */
export function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return (
    <Suspense fallback={<div className="loading">Laster …</div>}>
      {hash === '#/tester' ? <Steg0Page /> : <SandboxPage />}
    </Suspense>
  );
}
