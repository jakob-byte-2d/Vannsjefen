import { lazy, Suspense, useEffect, useState } from 'react';

const GamePage = lazy(() => import('./game/GamePage').then((m) => ({ default: m.GamePage })));
const Steg0Page = lazy(() => import('./steg0/Steg0Page').then((m) => ({ default: m.Steg0Page })));

/** Enkel ruting med #: forsiden er spillet, #/tester er de tekniske testene fra steg 0. */
export function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return (
    <Suspense fallback={<div className="loading">Laster …</div>}>
      {hash === '#/tester' ? <Steg0Page /> : <GamePage />}
    </Suspense>
  );
}
