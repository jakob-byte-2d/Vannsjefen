import { Application, Assets, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { useEffect, useRef } from 'react';
import {
  buildingRect,
  type Field,
  type Plot,
  plotConnection,
  rectCorners,
} from '../../core/city/city';
import { nodeById, planRun } from '../../core/sandbox/network';
import { basin, brush, flatten, line, makeGround } from '../../core/sandbox/terrainEdit';
import {
  connectedToSource,
  MIN_PRESSURE,
  planWaterRun,
  waterPoint,
} from '../../core/water/network';
import hoydebassengUrl from '../assets/icons/hoydebasseng.png';
import {
  addDrawingPoint,
  cancelDrawing,
  draftChanged,
  ensureDraft,
  finishDrawing,
  placeInlet,
  placeOutfall,
  selectAt,
} from './actions';
import { paintOverlay, paintTerrain } from './paint';
import {
  cityContext,
  currentGround,
  displayedZ,
  type GameState,
  getState,
  hourOfDay,
  pressureAt,
  setState,
  useGame,
} from './store';

/** Piksler per terrengrute i terrengtegningen. */
const TERRAIN_SCALE = 2;

interface PixiParts {
  app: Application;
  world: Container;
  terrainCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
  terrainTexture: Texture;
  overlayTexture: Texture;
  terrainSprite: Sprite;
  overlaySprite: Sprite;
  city: Graphics;
  net: Graphics;
  labels: Container;
  source: Sprite;
  tool: Graphics;
}

export const PALETTE = {
  road: 0xe9dcbc,
  roadEdge: 0xbca77c,
  roadPlanned: 0xa48a5c,
  plot: 0x8f8466,
  proposed: 0xc98a2b,
  infra: 0x3e5566,
  late: 0xb23a2a,
  sewer: 0x7b5236,
  sewerPlastic: 0xa0663a,
  water: 0x2f6fb0,
  waterOff: 0x8a9aa6,
  flat: 0xa3a9ad,
  flatEdge: 0x5f676c,
  ink: 0x2f3a40,
  paper: 0xefe6ce,
};

const capacityColor = (use: number) =>
  use < 0.5 ? 0x4c8c3a : use < 0.8 ? 0xd9a520 : use < 1 ? 0xe07b1f : 0xc0392b;

const pressureColor = (p: number | undefined) =>
  p === undefined
    ? PALETTE.waterOff
    : p < MIN_PRESSURE
      ? 0xc0392b
      : p < MIN_PRESSURE + 10
        ? 0xd9a520
        : PALETTE.water;

function darken(color: number, k: number): number {
  const r = ((color >> 16) & 255) * k;
  const g = ((color >> 8) & 255) * k;
  const b = (color & 255) * k;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

const flat = (pts: { x: number; y: number }[]) => pts.flatMap((p) => [p.x, p.y]);

/** Stiplet linje gjennom punktene. */
function dashed(
  g: Graphics,
  pts: { x: number; y: number }[],
  dash: number,
  gap: number,
  style: { width: number; color: number; alpha?: number },
): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let s = 0; s < len; s += dash + gap) {
      const e = Math.min(len, s + dash);
      g.moveTo(a.x + ((b.x - a.x) * s) / len, a.y + ((b.y - a.y) * s) / len)
        .lineTo(a.x + ((b.x - a.x) * e) / len, a.y + ((b.y - a.y) * e) / len)
        .stroke(style);
    }
  }
}

export function MapView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const parts = useRef<PixiParts | undefined>(undefined);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let destroyed = false;
    const app = new Application();
    let unsubscribe = () => {};

    (async () => {
      await app.init({
        resizeTo: host,
        background: '#d9cfb6',
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
      });
      const sourceTexture = await Assets.load<Texture>(hoydebassengUrl);
      if (destroyed) {
        app.destroy(true);
        return;
      }
      host.appendChild(app.canvas);
      // Kartet endrer størrelse når profilpanelet åpnes eller lukkes
      const observer = new ResizeObserver(() => app.resize());
      observer.observe(host);
      const world = new Container();
      app.stage.addChild(world);
      const terrainCanvas = document.createElement('canvas');
      const overlayCanvas = document.createElement('canvas');
      terrainCanvas.width = terrainCanvas.height = 1;
      overlayCanvas.width = overlayCanvas.height = 1;
      const terrainTexture = Texture.from(terrainCanvas);
      const overlayTexture = Texture.from(overlayCanvas);
      const terrainSprite = new Sprite(terrainTexture);
      const overlaySprite = new Sprite(overlayTexture);
      const city = new Graphics();
      const net = new Graphics();
      const labels = new Container();
      const source = new Sprite(sourceTexture);
      source.anchor.set(0.5, 0.62);
      source.visible = false;
      const tool = new Graphics();
      world.addChild(terrainSprite, city, overlaySprite, net, source, labels, tool);
      parts.current = {
        app,
        world,
        terrainCanvas,
        overlayCanvas,
        terrainTexture,
        overlayTexture,
        terrainSprite,
        overlaySprite,
        city,
        net,
        labels,
        source,
        tool,
      };

      let last: Partial<GameState> = {};
      let lastBuilt = '';
      let lastHour = -1;
      let lastFocus = 0;
      const redraw = (s: GameState) => {
        const p = parts.current;
        if (!p || !s.terrain) return;
        const built = builtKey(s);
        const terrainChanged =
          s.terrain !== last.terrain ||
          s.draft?.version !== last.draft?.version ||
          built !== lastBuilt;
        if (terrainChanged) drawTerrain(p, s);
        if (
          terrainChanged ||
          s.draft?.preview !== last.draft?.preview ||
          s.layers !== last.layers ||
          s.rain?.snapshot !== last.rain?.snapshot
        ) {
          drawOverlay(p, s);
        }
        const hour = hourOfDay(s.clock);
        const cityChanged =
          s.city.fields !== last.city?.fields ||
          s.city.plots !== last.city?.plots ||
          s.layers !== last.layers ||
          s.selectedField !== last.selectedField ||
          s.waterResult !== last.waterResult ||
          s.net !== last.net ||
          s.water !== last.water ||
          hour !== lastHour;
        if (cityChanged) {
          drawCity(p, s);
          if (s.city.fields !== last.city?.fields || s.selectedField !== last.selectedField)
            drawLabels(p, s);
        }
        if (
          cityChanged ||
          s.net !== last.net ||
          s.water !== last.water ||
          s.rain?.snapshot !== last.rain?.snapshot ||
          s.selectedRun !== last.selectedRun ||
          s.selectedPipe !== last.selectedPipe
        ) {
          drawNetwork(p, s);
        }
        if (
          s.drawing !== last.drawing ||
          s.cursor !== last.cursor ||
          s.terrainLine !== last.terrainLine ||
          s.rect !== last.rect ||
          s.tool !== last.tool
        ) {
          drawTool(p, s);
        }
        if (!last.terrain) fitView(p, s);
        if (s.focus && s.focus.n !== lastFocus) {
          lastFocus = s.focus.n;
          centreOn(p, s.focus.x, s.focus.y);
        }
        lastBuilt = built;
        lastHour = hour;
        last = s;
      };
      redraw(getState());
      // Kartutsnittet for nettlesertester: window.vannsjefen.view()
      const handle = (window as unknown as { vannsjefen?: Record<string, unknown> }).vannsjefen;
      if (handle)
        handle.view = () => ({ x: world.position.x, y: world.position.y, scale: world.scale.x });
      const unsub = useGame.subscribe(redraw);
      unsubscribe = () => {
        unsub();
        observer.disconnect();
      };
    })();

    return () => {
      destroyed = true;
      unsubscribe();
      if (parts.current) {
        parts.current.app.destroy(true, { children: true, texture: true });
        parts.current = undefined;
      }
    };
  }, []);

  // ---- Interaksjon ----
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let pan: { x: number; y: number; moved: boolean; button: number } | undefined;
    let painting: { x: number; y: number; target: number } | undefined;

    const toWorld = (e: { clientX: number; clientY: number }) => {
      const p = parts.current;
      const r = host.getBoundingClientRect();
      if (!p) return { x: 0, y: 0, scale: 1 };
      const scale = p.world.scale.x;
      return {
        x: (e.clientX - r.left - p.world.position.x) / scale,
        y: (e.clientY - r.top - p.world.position.y) / scale,
        scale,
      };
    };

    const dab = (x: number, y: number) => {
      const s = getState();
      const t = s.terrain;
      const delta = ensureDraft();
      if (!t || !delta) return;
      const grid = { size: t.size, cellSize: t.cellSize, z: t.z };
      if (s.tool === 'senk')
        brush(grid, delta, x, y, s.options.brushRadius, -s.options.brushAmount);
      else if (s.tool === 'hev')
        brush(grid, delta, x, y, s.options.brushRadius, s.options.brushAmount);
      else if (s.tool === 'planer' && painting)
        flatten(grid, delta, x, y, s.options.brushRadius, painting.target, 0.35);
      draftChanged(false);
    };

    const onDown = (e: PointerEvent) => {
      host.setPointerCapture(e.pointerId);
      const w = toWorld(e);
      const s = getState();
      if (e.button !== 0 || s.tool === 'velg') {
        pan = { x: e.clientX, y: e.clientY, moved: false, button: e.button };
        return;
      }
      const snap = 12 / w.scale;
      switch (s.tool) {
        case 'ledning':
        case 'vannledning':
          addDrawingPoint(w.x, w.y, snap);
          break;
        case 'utløp':
          placeOutfall(w.x, w.y);
          break;
        case 'sluk':
          placeInlet(w.x, w.y);
          break;
        case 'senk':
        case 'hev':
        case 'planer': {
          const z = displayedZ(s);
          if (!z || !s.terrain) break;
          const ground = makeGround({ size: s.terrain.size, cellSize: s.terrain.cellSize, z });
          painting = { x: w.x, y: w.y, target: ground(w.x, w.y) };
          dab(w.x, w.y);
          break;
        }
        case 'grøft':
        case 'voll':
          if (!s.rain) setState({ terrainLine: [...s.terrainLine, { x: w.x, y: w.y }] });
          break;
        case 'forsenkning':
          if (!s.rain) setState({ rect: { x0: w.x, y0: w.y, x1: w.x, y1: w.y } });
          break;
      }
    };

    const onMove = (e: PointerEvent) => {
      const w = toWorld(e);
      const s = getState();
      if (s.terrain) setState({ cursor: { x: w.x, y: w.y, ground: currentGround()(w.x, w.y) } });
      if (pan && parts.current) {
        const dx = e.clientX - pan.x;
        const dy = e.clientY - pan.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
        if (pan.moved) {
          parts.current.world.position.x += dx;
          parts.current.world.position.y += dy;
          clampView(parts.current, s);
          pan.x = e.clientX;
          pan.y = e.clientY;
        }
        return;
      }
      if (
        painting &&
        Math.hypot(w.x - painting.x, w.y - painting.y) > s.options.brushRadius * 0.3
      ) {
        painting.x = w.x;
        painting.y = w.y;
        dab(w.x, w.y);
      }
      if (s.rect) setState({ rect: { ...s.rect, x1: w.x, y1: w.y } });
    };

    const onUp = (e: PointerEvent) => {
      const w = toWorld(e);
      const s = getState();
      if (pan) {
        if (!pan.moved && pan.button === 0 && s.tool === 'velg') selectAt(w.x, w.y, 10 / w.scale);
        pan = undefined;
        return;
      }
      if (painting) {
        painting = undefined;
        draftChanged(true);
      }
      if (s.rect && s.terrain) {
        const { x0, y0, x1, y1 } = s.rect;
        setState({ rect: undefined });
        if (Math.abs(x1 - x0) > 4 && Math.abs(y1 - y0) > 4) {
          const delta = ensureDraft();
          if (delta) {
            basin(
              { size: s.terrain.size, cellSize: s.terrain.cellSize, z: s.terrain.z },
              delta,
              x0,
              y0,
              x1,
              y1,
              s.options.basinDepth,
            );
            draftChanged(true);
          }
        }
      }
    };

    const finishLine = () => {
      const s = getState();
      if (s.terrainLine.length < 2 || !s.terrain) {
        setState({ terrainLine: [] });
        return;
      }
      const delta = ensureDraft();
      if (delta) {
        line(
          { size: s.terrain.size, cellSize: s.terrain.cellSize, z: s.terrain.z },
          delta,
          s.terrainLine,
          {
            kind: s.tool === 'voll' ? 'voll' : 'grøft',
            width: s.options.lineWidth,
            depth: s.options.lineDepth,
            sideSlope: 2,
          },
        );
        draftChanged(true);
      }
      setState({ terrainLine: [] });
    };

    const onDouble = () => {
      const s = getState();
      if (s.tool === 'ledning' || s.tool === 'vannledning') {
        // Dobbeltklikk la til et punkt to ganger: fjern duplikatet
        const d = s.drawing;
        if (d.length >= 2) {
          const a = d[d.length - 1];
          const b = d[d.length - 2];
          if (Math.hypot(a.x - b.x, a.y - b.y) < 1) setState({ drawing: d.slice(0, -1) });
        }
        finishDrawing();
      } else if (s.tool === 'grøft' || s.tool === 'voll') {
        const d = s.terrainLine;
        if (d.length >= 2) {
          const a = d[d.length - 1];
          const b = d[d.length - 2];
          if (Math.hypot(a.x - b.x, a.y - b.y) < 1) setState({ terrainLine: d.slice(0, -1) });
        }
        finishLine();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const s = getState();
      if (e.key === 'Enter') {
        if (s.tool === 'ledning' || s.tool === 'vannledning') finishDrawing();
        else if (s.tool === 'grøft' || s.tool === 'voll') finishLine();
      } else if (e.key === 'Escape') {
        cancelDrawing();
        setState({ terrainLine: [], rect: undefined });
      } else if (e.key === ' ') {
        e.preventDefault();
        setState({ speed: s.speed === 0 ? 1 : 0 });
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = parts.current;
      if (!p) return;
      const r = host.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const old = p.world.scale.x;
      const next = Math.max(0.3, Math.min(12, old * 1.15 ** (-e.deltaY / 100)));
      p.world.position.x = mx - ((mx - p.world.position.x) * next) / old;
      p.world.position.y = my - ((my - p.world.position.y) * next) / old;
      p.world.scale.set(next);
      const s = getState();
      clampView(p, s);
      drawCity(p, s);
      drawLabels(p, s);
      drawNetwork(p, s);
      drawTool(p, s);
    };

    const noMenu = (e: Event) => e.preventDefault();
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('dblclick', onDouble);
    host.addEventListener('wheel', onWheel, { passive: false });
    host.addEventListener('contextmenu', noMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('dblclick', onDouble);
      host.removeEventListener('wheel', onWheel);
      host.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return <div ref={hostRef} className="map" data-testid="map" />;
}

// ---- Tegning ----

function fitView(p: PixiParts, s: GameState): void {
  if (!s.terrain) return;
  const size = s.terrain.size * s.terrain.cellSize;
  const w = p.app.renderer.width / p.app.renderer.resolution;
  const h = p.app.renderer.height / p.app.renderer.resolution;
  // Start litt innzoomet over sentrum
  const scale = Math.max(Math.min(w, h) / size, Math.min(w, h) / 620);
  p.world.scale.set(scale);
  const c = s.city.centre;
  p.world.position.set(w / 2 - c.x * scale, h / 2 - c.y * scale);
  clampView(p, s);
}

/** Holder kartet innenfor visningen, så det ikke blir tomt rom langs kantene. */
function clampView(p: PixiParts, s: GameState): void {
  if (!s.terrain) return;
  const extent = s.terrain.size * s.terrain.cellSize * p.world.scale.x;
  const w = p.app.renderer.width / p.app.renderer.resolution;
  const h = p.app.renderer.height / p.app.renderer.resolution;
  const pos = p.world.position;
  pos.x = extent <= w ? (w - extent) / 2 : Math.min(0, Math.max(w - extent, pos.x));
  pos.y = extent <= h ? (h - extent) / 2 : Math.min(0, Math.max(h - extent, pos.y));
}

function centreOn(p: PixiParts, x: number, y: number): void {
  const w = p.app.renderer.width / p.app.renderer.resolution;
  const h = p.app.renderer.height / p.app.renderer.resolution;
  const scale = Math.max(p.world.scale.x, 1.2);
  p.world.scale.set(scale);
  p.world.position.set(w / 2 - x * scale, h / 2 - y * scale);
  const s = getState();
  clampView(p, s);
  drawCity(p, s);
  drawLabels(p, s);
  drawNetwork(p, s);
  drawTool(p, s);
}

/** Felt der skogen er hogd, fordi planen er godkjent. */
function clearedFields(s: GameState): Field[] {
  return s.city.fields.filter((f) => f.status !== 'foreslått' && f.status !== 'avslått');
}

function builtKey(s: GameState): string {
  return clearedFields(s)
    .map((f) => f.id)
    .join(',');
}

/**
 * Gir lerretene riktig størrelse. Må skje før vi tegner: å endre størrelsen
 * på et lerret tømmer det. Pixi laster ikke opp en lerretstekstur på nytt
 * etter størrelsesendring, så vi lager nye teksturer.
 */
function ensureCanvasSize(p: PixiParts, which: 'terrain' | 'overlay', size: number): void {
  const canvas = which === 'terrain' ? p.terrainCanvas : p.overlayCanvas;
  if (canvas.width === size) return;
  canvas.width = canvas.height = size;
  const old = which === 'terrain' ? p.terrainTexture : p.overlayTexture;
  const texture = Texture.from(canvas, true);
  if (which === 'terrain') {
    p.terrainTexture = texture;
    p.terrainSprite.texture = texture;
  } else {
    p.overlayTexture = texture;
    p.overlaySprite.texture = texture;
  }
  old.destroy(true);
}

function drawTerrain(p: PixiParts, s: GameState): void {
  const t = s.terrain;
  const z = displayedZ(s);
  if (!t || !z) return;
  ensureCanvasSize(p, 'terrain', t.size * TERRAIN_SCALE);
  const ctx = p.terrainCanvas.getContext('2d');
  if (!ctx) return;
  // Ingen trær der planer er godkjent
  const built = new Uint8Array(t.size * t.size);
  for (const f of clearedFields(s)) {
    const corners = rectCorners(f.cx, f.cy, f.length + 12, f.width + 12, f.angle);
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const i0 = Math.max(0, Math.floor(Math.min(...xs) / t.cellSize));
    const i1 = Math.min(t.size - 1, Math.ceil(Math.max(...xs) / t.cellSize));
    const j0 = Math.max(0, Math.floor(Math.min(...ys) / t.cellSize));
    const j1 = Math.min(t.size - 1, Math.ceil(Math.max(...ys) / t.cellSize));
    const ca = Math.cos(f.angle);
    const sa = Math.sin(f.angle);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * t.cellSize - f.cx;
        const dy = (j + 0.5) * t.cellSize - f.cy;
        if (
          Math.abs(dx * ca + dy * sa) <= f.length / 2 + 8 &&
          Math.abs(-dx * sa + dy * ca) <= f.width / 2 + 8
        )
          built[j * t.size + i] = 1;
      }
    }
    for (let k = 1; k < f.road.length; k++) {
      const a = f.road[k - 1];
      const b = f.road[k];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      for (let d = 0; d <= len; d += t.cellSize) {
        const x = a.x + ((b.x - a.x) * d) / len;
        const y = a.y + ((b.y - a.y) * d) / len;
        for (let oj = -4; oj <= 4; oj++)
          for (let oi = -4; oi <= 4; oi++) {
            const i = Math.floor(x / t.cellSize) + oi;
            const j = Math.floor(y / t.cellSize) + oj;
            if (i >= 0 && j >= 0 && i < t.size && j < t.size) built[j * t.size + i] = 1;
          }
      }
    }
  }
  paintTerrain(ctx, {
    z,
    N: t.size,
    cellSize: t.cellSize,
    accumulation: t.analysis.accumulation,
    scale: TERRAIN_SCALE,
    built,
  });
  p.terrainTexture.source.update();
  const metres = t.size * t.cellSize;
  p.terrainSprite.width = metres;
  p.terrainSprite.height = metres;
}

function drawOverlay(p: PixiParts, s: GameState): void {
  const t = s.terrain;
  const z = displayedZ(s);
  if (!t || !z) return;
  ensureCanvasSize(p, 'overlay', t.size);
  const ctx = p.overlayCanvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(t.size, t.size);
  paintOverlay(img, {
    N: t.size,
    cellSize: t.cellSize,
    z,
    analysis: s.draft?.preview ?? t.analysis,
    layers: s.layers,
    rain: s.rain?.snapshot,
    draft: s.draft?.delta,
  });
  ctx.putImageData(img, 0, 0);
  p.overlayTexture.source.update();
  const metres = t.size * t.cellSize;
  p.overlaySprite.width = metres;
  p.overlaySprite.height = metres;
}

function drawRoad(g: Graphics, f: Field, k: number, state: 'built' | 'building' | 'planned'): void {
  const pts = f.road;
  if (state === 'planned') {
    dashed(g, pts, 6, 4, { width: Math.max(1.2 * k, 1), color: PALETTE.roadPlanned, alpha: 0.8 });
    return;
  }
  g.moveTo(pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
  g.stroke({ width: f.roadWidth + 1.6, color: PALETTE.roadEdge, cap: 'round', join: 'round' });
  g.moveTo(pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
  g.stroke({
    width: f.roadWidth,
    color: PALETTE.road,
    alpha: state === 'building' ? 0.55 : 1,
    cap: 'round',
    join: 'round',
  });
  if (state === 'building') {
    dashed(g, pts, 3, 3, { width: Math.max(0.8 * k, 0.4), color: PALETTE.roadEdge });
  }
}

function drawRoof(g: Graphics, plot: Plot, k: number): void {
  const b = buildingRect(plot);
  const corners = rectCorners(b.cx, b.cy, b.w, b.h, b.angle);
  // Skygge
  g.poly(flat(corners.map((c) => ({ x: c.x + 1.2, y: c.y + 1.2 })))).fill({
    color: 0x3b3524,
    alpha: 0.22,
  });
  if (plot.type === 'blokk' || plot.type === 'næring') {
    g.poly(flat(corners))
      .fill({ color: PALETTE.flat })
      .stroke({ width: Math.max(0.5, 0.8 * k), color: PALETTE.flatEdge });
    const inner = rectCorners(b.cx, b.cy, b.w - 2.4, b.h - 2.4, b.angle);
    g.poly(flat(inner)).stroke({ width: Math.max(0.3, 0.5 * k), color: 0xc4c8ca });
    // Tekniske rom på taket
    const ux = Math.cos(b.angle);
    const uy = Math.sin(b.angle);
    for (const f of [-0.25, 0.2]) {
      const box = rectCorners(b.cx + f * b.w * ux, b.cy + f * b.w * uy, 3.5, 2.5, b.angle);
      g.poly(flat(box)).fill({ color: 0x80878b });
    }
    return;
  }
  // Saltak: mønet går langs bygget. Halvdelen mot veien er lys, den andre i skygge.
  const ux = Math.cos(b.angle);
  const uy = Math.sin(b.angle);
  const vx = -uy;
  const vy = ux;
  const hw = b.w / 2;
  const hh = b.h / 2;
  const P = (a: number, c: number) => ({ x: b.cx + a * ux + c * vx, y: b.cy + a * uy + c * vy });
  const light = plot.roof;
  const dark = darken(plot.roof, 0.72);
  const front = -plot.side; // mot veien
  g.poly(flat([P(-hw, 0), P(hw, 0), P(hw, front * hh), P(-hw, front * hh)])).fill({ color: light });
  g.poly(flat([P(-hw, 0), P(hw, 0), P(hw, -front * hh), P(-hw, -front * hh)])).fill({
    color: dark,
  });
  g.poly(flat(corners)).stroke({ width: Math.max(0.4, 0.7 * k), color: darken(plot.roof, 0.5) });
  g.moveTo(P(-hw, 0).x, P(-hw, 0).y)
    .lineTo(P(hw, 0).x, P(hw, 0).y)
    .stroke({ width: Math.max(0.4, 0.8 * k), color: darken(plot.roof, 0.45) });
  if (plot.type === 'rekkehus') {
    for (let i = 1; i < 4; i++) {
      const a = -hw + (i * b.w) / 4;
      g.moveTo(P(a, -hh).x, P(a, -hh).y)
        .lineTo(P(a, hh).x, P(a, hh).y)
        .stroke({ width: Math.max(0.3, 0.5 * k), color: darken(plot.roof, 0.55) });
    }
  }
  // Pipe
  const chimney = rectCorners(
    P(hw * 0.45, -front * 1.6).x,
    P(hw * 0.45, -front * 1.6).y,
    1.3,
    1.3,
    b.angle,
  );
  g.poly(flat(chimney))
    .fill({ color: 0x6d4c3d })
    .stroke({ width: Math.max(0.2, 0.4 * k), color: 0x3d2b22 });
}

function drawCity(p: PixiParts, s: GameState): void {
  const g = p.city;
  g.clear();
  const k = 1 / p.world.scale.x;
  const plotsById = new Map(s.city.plots.map((v) => [v.id, v]));
  const ctx = cityContext(s);
  const connected = connectedToSource(s.water);
  for (const f of s.city.fields) {
    if (f.status === 'avslått') continue;
    const planned = f.status === 'foreslått' || f.status === 'infrastruktur';
    if (planned && !s.layers.plans && f.id !== s.selectedField) continue;
    const corners = rectCorners(f.cx, f.cy, f.length, f.width, f.angle);
    const selected = f.id === s.selectedField;
    if (planned || f.status === 'veibygging') {
      const color =
        f.status === 'foreslått' ? PALETTE.proposed : f.late ? PALETTE.late : PALETTE.infra;
      g.poly(flat(corners)).fill({ color, alpha: f.status === 'foreslått' ? 0.1 : 0.07 });
      dashed(g, [...corners, corners[0]], 5, 3, {
        width: (selected ? 2.4 : 1.4) * k,
        color,
        alpha: 0.95,
      });
    } else if (selected) {
      g.poly(flat(corners)).stroke({ width: 2.4 * k, color: PALETTE.ink, alpha: 0.8 });
    }
    drawRoad(
      g,
      f,
      k,
      f.status === 'utbygging' || f.status === 'ferdig'
        ? 'built'
        : f.status === 'veibygging'
          ? 'building'
          : 'planned',
    );
    for (const id of f.plots) {
      const plot = plotsById.get(id);
      if (!plot) continue;
      const pc = rectCorners(plot.cx, plot.cy, plot.w, plot.h, plot.angle);
      if (f.status === 'infrastruktur') {
        // Hva tomta mangler: blå ring for vann, brun for avløp, grønn når alt er på plass
        const con = plotConnection(plot, ctx, connected);
        const r = Math.max(1.6, 3.2 * k);
        if (con.water === undefined) {
          g.circle(plot.cx - r * 1.2, plot.cy, r).stroke({
            width: Math.max(0.5, 1.6 * k),
            color: PALETTE.water,
          });
        }
        if (con.sewer === undefined) {
          g.circle(plot.cx + r * 1.2, plot.cy, r).stroke({
            width: Math.max(0.5, 1.6 * k),
            color: PALETTE.sewer,
          });
        }
        if (con.water !== undefined && con.sewer !== undefined) {
          g.circle(plot.cx, plot.cy, r).fill({ color: 0x4c7a34 });
        }
      }
      if (plot.status !== 'bebodd') {
        g.poly(flat(pc)).stroke({
          width: Math.max(0.3, 0.6 * k),
          color: PALETTE.plot,
          alpha: planned ? 0.45 : 0.6,
        });
      } else {
        // Hage med hekk
        g.poly(flat(pc))
          .fill({ color: 0xd9dcb0, alpha: 0.55 })
          .stroke({ width: Math.max(0.3, 0.6 * k), color: 0x8c9a5a, alpha: 0.7 });
      }
      if (plot.status === 'bygges') {
        const b = buildingRect(plot);
        const bc = rectCorners(b.cx, b.cy, b.w, b.h, b.angle);
        g.poly(flat(bc))
          .fill({ color: 0xf4ecd8 })
          .stroke({ width: Math.max(0.4, 0.8 * k), color: 0x8f7e5c });
        g.moveTo(bc[0].x, bc[0].y)
          .lineTo(bc[2].x, bc[2].y)
          .stroke({ width: Math.max(0.3, 0.5 * k), color: 0x8f7e5c });
        g.moveTo(bc[1].x, bc[1].y)
          .lineTo(bc[3].x, bc[3].y)
          .stroke({ width: Math.max(0.3, 0.5 * k), color: 0x8f7e5c });
      } else if (plot.status === 'bebodd') {
        drawRoof(g, plot, k);
        if (s.layers.pressure) {
          const pressure = pressureAt(s.waterResult, s.clock, plot.waterNode);
          const noWater = plot.waterNode === undefined || pressure === undefined;
          const low = !noWater && (pressure as number) < MIN_PRESSURE;
          const noSewer = plot.sewerNode === undefined;
          if (noWater || low || noSewer) {
            const b = buildingRect(plot);
            g.circle(b.cx, b.cy, Math.max(2.2, 5 * k))
              .fill({ color: noWater || noSewer ? 0xc0392b : 0xd9a520 })
              .stroke({ width: Math.max(0.4, 1 * k), color: 0xffffff });
          }
        }
      } else if (plot.status === 'søkt') {
        g.circle(plot.cx, plot.cy, Math.max(2, 4 * k))
          .fill({ color: 0xd9a520 })
          .stroke({ width: Math.max(0.4, 1 * k), color: 0xffffff });
      }
    }
  }
}

function drawLabels(p: PixiParts, s: GameState): void {
  const k = 1 / p.world.scale.x;
  for (const c of p.labels.removeChildren()) c.destroy();
  for (const f of s.city.fields) {
    if (f.status === 'avslått') continue;
    const planned = f.status === 'foreslått' || f.status === 'infrastruktur';
    if (planned && !s.layers.plans && f.id !== s.selectedField) continue;
    const t = new Text({
      text: f.name.toUpperCase(),
      style: {
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontSize: 12,
        letterSpacing: 2,
        fill: f.status === 'foreslått' ? 0x8a5a14 : 0x3b4148,
        stroke: { color: PALETTE.paper, width: 3 },
        fontStyle: 'italic',
      },
      resolution: 2,
    });
    t.anchor.set(0.5);
    // Navnet over feltet, utenfor tomtene
    const vx = -Math.sin(f.angle);
    const vy = Math.cos(f.angle);
    const off = f.width / 2 + 10 * k;
    t.position.set(f.cx - vx * off, f.cy - vy * off);
    t.scale.set(k);
    p.labels.addChild(t);
  }
  // Vannverket
  const src = s.water.source;
  if (src) {
    p.source.visible = true;
    const size = Math.max(36, 64 * k);
    p.source.width = size;
    p.source.height = size;
    p.source.position.set(src.x, src.y);
  }
}

function drawNetwork(p: PixiParts, s: GameState): void {
  const g = p.net;
  g.clear();
  const k = 1 / p.world.scale.x; // meter per skjermpiksel
  const net = s.net;
  const snap = s.rain?.snapshot;
  const selected = s.net.runs.find((r) => r.id === s.selectedRun);
  const selectedPipes = new Set<number>();
  if (selected) {
    for (let i = 1; i < selected.nodes.length; i++) {
      const pipe = net.pipes.find(
        (x) => x.from === selected.nodes[i - 1] && x.to === selected.nodes[i],
      );
      if (pipe) selectedPipes.add(pipe.id);
    }
  }

  // Vannledninger
  const water = s.water;
  const connected = connectedToSource(water);
  for (const pipe of water.pipes) {
    const a = waterPoint(water, pipe.from);
    const b = waterPoint(water, pipe.to);
    let color = connected.has(pipe.from) ? PALETTE.water : PALETTE.waterOff;
    if (s.layers.pressure && s.waterResult && connected.has(pipe.from)) {
      const pa =
        pipe.from === water.source?.id ? undefined : pressureAt(s.waterResult, s.clock, pipe.from);
      const pb =
        pipe.to === water.source?.id ? undefined : pressureAt(s.waterResult, s.clock, pipe.to);
      const values = [pa, pb].filter((v): v is number => v !== undefined);
      if (values.length) color = pressureColor(Math.min(...values));
    }
    const width = Math.max(0.8, (1.6 + pipe.diameter * 10) * k);
    g.moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ width: width + 1.4 * k, color: 0xffffff, alpha: 0.7 });
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color });
  }
  if (k < 1.2) {
    for (const n of water.nodes) {
      g.circle(n.x, n.y, Math.max(0.6, 2 * k))
        .fill({ color: 0xffffff })
        .stroke({ width: Math.max(0.3, 1 * k), color: PALETTE.water });
    }
  }

  // Sluk og stikkledninger
  for (const inlet of net.inlets) {
    const node = net.nodes.find((n) => n.id === inlet.node);
    if (!node) continue;
    g.moveTo(inlet.x, inlet.y)
      .lineTo(node.x, node.y)
      .stroke({ width: 1 * k, color: PALETTE.sewer, alpha: 0.6 });
  }
  // Avløpsledninger
  for (const pipe of net.pipes) {
    const a = nodeById(net, pipe.from);
    const b = nodeById(net, pipe.to);
    const width = Math.max(1, (2 + pipe.diameter * 5) * k);
    if (selectedPipes.has(pipe.id)) {
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: width + 4 * k, color: 0xffd43b, alpha: 0.9 });
    }
    let color = pipe.material === 'plast' ? PALETTE.sewerPlastic : PALETTE.sewer;
    if (s.layers.capacity && snap?.maxPipeUse[pipe.id] !== undefined) {
      color = capacityColor(snap.pipeUse[pipe.id] ?? snap.maxPipeUse[pipe.id]);
    }
    g.moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ width: width + 1.4 * k, color: 0xffffff, alpha: 0.6 });
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color });
    if (pipe.id === s.selectedPipe) {
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 1.5 * k, color: 0x111111 });
    }
  }
  // Kummer og utløp
  for (const n of net.nodes) {
    if (n.kind === 'outfall') {
      const r = 7 * k;
      g.poly([n.x, n.y - r, n.x + r, n.y, n.x, n.y + r, n.x - r, n.y])
        .fill({ color: 0x2c5d6e })
        .stroke({ width: 1.5 * k, color: 0xffffff });
    } else {
      g.circle(n.x, n.y, Math.max(0.8, 3.5 * k))
        .fill({ color: 0xf4ecd8 })
        .stroke({ width: 1.5 * k, color: PALETTE.sewer });
    }
    const q = snap?.nodeOverflow[n.id];
    if (q && q > 0) {
      g.circle(n.x, n.y, (6 + Math.sqrt(q) * 40) * k).fill({ color: 0xc0392b, alpha: 0.45 });
    }
  }
  for (const inlet of net.inlets) {
    const r = (2.5 + Math.sqrt(inlet.capacity / 0.02) * 1.2) * k;
    g.rect(inlet.x - r, inlet.y - r, 2 * r, 2 * r)
      .fill({ color: 0x3a3a3a })
      .stroke({ width: 1 * k, color: 0xffffff });
  }
}

function drawTool(p: PixiParts, s: GameState): void {
  const g = p.tool;
  g.clear();
  const k = 1 / p.world.scale.x;
  const c = s.cursor;
  // Avløpsledning som tegnes
  if (s.tool === 'ledning' && s.drawing.length > 0) {
    const pts = [...s.drawing];
    if (c) pts.push({ x: c.x, y: c.y });
    const plan =
      pts.length >= 2
        ? planRun(s.net, pts, s.options.diameter, s.options.material, currentGround())
        : undefined;
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({
      width: 3 * k,
      color: plan?.warnings.length ? 0xe07b1f : PALETTE.sewer,
      alpha: 0.85,
    });
    for (const n of plan?.nodes ?? [])
      g.circle(n.x, n.y, 3.5 * k).fill({ color: 0xffffff, alpha: 0.9 });
  }
  // Vannledning som tegnes
  if (s.tool === 'vannledning' && s.drawing.length > 0) {
    const pts = [...s.drawing];
    if (c) pts.push({ x: c.x, y: c.y });
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ width: 3 * k, color: PALETTE.water, alpha: 0.85 });
    if (pts.length >= 2) {
      const plan = planWaterRun(s.water, pts, s.options.waterDiameter);
      for (const n of plan.points)
        g.circle(n.x, n.y, 2.5 * k).fill({ color: 0xffffff, alpha: 0.9 });
    }
  }
  // Grøft eller voll som tegnes
  if ((s.tool === 'grøft' || s.tool === 'voll') && s.terrainLine.length > 0) {
    const pts = [...s.terrainLine];
    if (c) pts.push({ x: c.x, y: c.y });
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({
      width: Math.max(2 * k, s.options.lineWidth),
      color: s.tool === 'voll' ? 0x8a6d3b : 0x4a96a0,
      alpha: 0.7,
    });
  }
  if (s.rect) {
    const { x0, y0, x1, y1 } = s.rect;
    g.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)).stroke({
      width: 2 * k,
      color: 0x4a96a0,
    });
  }
  // Pensel
  if (c && (s.tool === 'senk' || s.tool === 'hev' || s.tool === 'planer')) {
    g.circle(c.x, c.y, s.options.brushRadius).stroke({
      width: 1.5 * k,
      color: PALETTE.ink,
      alpha: 0.8,
    });
  }
}
