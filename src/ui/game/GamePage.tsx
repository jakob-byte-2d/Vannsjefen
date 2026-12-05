import { useEffect } from 'react';
import { initGame, tick } from './actions';
import { MapView } from './MapView';
import { SidePanel, Toolbar, TopBar } from './Panels';
import { ProfilePanel } from './ProfilePanel';
import { useGame } from './store';

let started = false;

export function GamePage() {
  const ready = useGame((s) => !!s.terrain);
  useEffect(() => {
    if (!started) {
      started = true;
      void initGame(7);
    }
    let last = performance.now();
    let frame = 0;
    const loop = (now: number) => {
      tick((now - last) / 1000);
      last = now;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="game">
      <TopBar />
      <div className="game-main">
        <Toolbar />
        <div className="map-wrap">
          <MapView />
          {!ready && <div className="loading">Lager terreng …</div>}
        </div>
        <SidePanel />
      </div>
      <ProfilePanel />
    </div>
  );
}
