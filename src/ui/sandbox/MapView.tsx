import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { useEffect, useRef } from 'react';
import { nodeById, planRun } from '../../core/sandbox/network';
import { basin, brush, flatten, line, makeGround } from '../../core/sandbox/terrainEdit';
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
  currentGround,
  displayedZ,
  getState,
  type SandboxState,
  setState,
  useSandbox,
} from './store';

interface PixiParts {
  app: Application;
  world: Container;
  terrainCanvas: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
  terrainTexture: Texture;
  overlayTexture: Texture;
  terrainSprite: Sprite;
  overlaySprite: Sprite;
  net: Graphics;
  tool: Graphics;
}

const capacityColor = (use: number) =>
  use < 0.5 ? 0x2f9e44 : use < 0.8 ? 0xe8b400 : use < 1 ? 0xf08c00 : 0xe03131;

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
        background: '#13212b',
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
      });
      if (destroyed) {
        app.destroy(true);
        return;
      }
      host.appendChild(app.canvas);
      // Kartet endrer størrelse når profilpanelet åpnes eller lukkes
      const observer = new ResizeObserver(() => app.resize());
      observer.observe(host);
      const stopObserving = () => observer.disconnect();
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
      const net = new Graphics();
      const tool = new Graphics();
      world.addChild(terrainSprite, overlaySprite, net, tool);
      parts.current = {
        app,
        world,
        terrainCanvas,
        overlayCanvas,
        terrainTexture,
        overlayTexture,
        terrainSprite,
        overlaySprite,
        net,
        tool,
      };

      let last: Partial<SandboxState> = {};
      const redraw = (s: SandboxState) => {
        const p = parts.current;
        if (!p || !s.terrain) return;
        const terrainChanged =
          s.terrain !== last.terrain || s.draft?.version !== last.draft?.version;
        if (terrainChanged) drawTerrain(p, s);
        if (
          terrainChanged ||
          s.draft?.preview !== last.draft?.preview ||
          s.layers !== last.layers ||
          s.rain?.snapshot !== last.rain?.snapshot
        ) {
          drawOverlay(p, s);
        }
        drawNetwork(p, s);
        drawTool(p, s);
        if (!last.terrain) fitView(p, s);
        last = s;
      };
      redraw(getState());
      const unsub = useSandbox.subscribe(redraw);
      unsubscribe = () => {
        unsub();
        stopObserving();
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
          pan.x = e.clientX;
          pan.y = e.clientY;
          drawNetwork(parts.current, getState());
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
      if (s.tool === 'ledning') {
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
        if (s.tool === 'ledning') finishDrawing();
        else if (s.tool === 'grøft' || s.tool === 'voll') finishLine();
      } else if (e.key === 'Escape') {
        cancelDrawing();
        setState({ terrainLine: [], rect: undefined });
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
      const next = Math.max(0.15, Math.min(12, old * 1.15 ** (-e.deltaY / 100)));
      p.world.position.x = mx - ((mx - p.world.position.x) * next) / old;
      p.world.position.y = my - ((my - p.world.position.y) * next) / old;
      p.world.scale.set(next);
      drawNetwork(p, getState());
      drawTool(p, getState());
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

function fitView(p: PixiParts, s: SandboxState): void {
  if (!s.terrain) return;
  const size = s.terrain.size * s.terrain.cellSize;
  const w = p.app.renderer.width / p.app.renderer.resolution;
  const h = p.app.renderer.height / p.app.renderer.resolution;
  const scale = Math.min(w, h) / size;
  p.world.scale.set(scale);
  p.world.position.set((w - size * scale) / 2, (h - size * scale) / 2);
}

/**
 * Gir lerretene riktig størrelse. Må skje før vi tegner: å endre størrelsen
 * på et lerret tømmer det.
 */
function ensureCanvasSize(p: PixiParts, size: number): void {
  if (p.terrainCanvas.width === size) return;
  p.terrainCanvas.width = p.terrainCanvas.height = size;
  p.overlayCanvas.width = p.overlayCanvas.height = size;
  // Pixi laster ikke opp en lerretstekstur på nytt etter størrelsesendring,
  // så vi lager nye teksturer når lerretene har fått riktig størrelse.
  const oldTerrain = p.terrainTexture;
  const oldOverlay = p.overlayTexture;
  p.terrainTexture = Texture.from(p.terrainCanvas, true);
  p.overlayTexture = Texture.from(p.overlayCanvas, true);
  p.terrainSprite.texture = p.terrainTexture;
  p.overlaySprite.texture = p.overlayTexture;
  oldTerrain.destroy(true);
  oldOverlay.destroy(true);
}

function drawTerrain(p: PixiParts, s: SandboxState): void {
  const t = s.terrain;
  const z = displayedZ(s);
  if (!t || !z) return;
  ensureCanvasSize(p, t.size);
  const ctx = p.terrainCanvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(t.size, t.size);
  paintTerrain(img, z, t.size, t.cellSize);
  ctx.putImageData(img, 0, 0);
  p.terrainTexture.source.update();
  const metres = t.size * t.cellSize;
  p.terrainSprite.width = metres;
  p.terrainSprite.height = metres;
}

function drawOverlay(p: PixiParts, s: SandboxState): void {
  const t = s.terrain;
  const z = displayedZ(s);
  if (!t || !z) return;
  ensureCanvasSize(p, t.size);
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

function drawNetwork(p: PixiParts, s: SandboxState): void {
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
  // Sluk og stikkledninger
  for (const inlet of net.inlets) {
    const node = net.nodes.find((n) => n.id === inlet.node);
    if (!node) continue;
    g.moveTo(inlet.x, inlet.y)
      .lineTo(node.x, node.y)
      .stroke({ width: 1 * k, color: 0xdfe7ec, alpha: 0.6 });
  }
  // Ledninger
  for (const pipe of net.pipes) {
    const a = nodeById(net, pipe.from);
    const b = nodeById(net, pipe.to);
    const width = (2 + pipe.diameter * 5) * k;
    if (selectedPipes.has(pipe.id)) {
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: width + 4 * k, color: 0xffffff, alpha: 0.9 });
    }
    let color = pipe.material === 'plast' ? 0x4a90c2 : 0x7d8b95;
    if (s.layers.capacity && snap?.maxPipeUse[pipe.id] !== undefined) {
      color = capacityColor(snap.pipeUse[pipe.id] ?? snap.maxPipeUse[pipe.id]);
    }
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
        .fill({ color: 0x1c4e80 })
        .stroke({ width: 1.5 * k, color: 0xffffff });
    } else {
      g.circle(n.x, n.y, 4 * k)
        .fill({ color: 0xffffff })
        .stroke({ width: 1.5 * k, color: 0x22313a });
    }
    const q = snap?.nodeOverflow[n.id];
    if (q && q > 0) {
      g.circle(n.x, n.y, (6 + Math.sqrt(q) * 40) * k).fill({ color: 0xe03131, alpha: 0.45 });
    }
  }
  for (const inlet of net.inlets) {
    const r = (2.5 + Math.sqrt(inlet.capacity / 0.02) * 1.2) * k;
    g.rect(inlet.x - r, inlet.y - r, 2 * r, 2 * r)
      .fill({ color: 0x222222 })
      .stroke({ width: 1 * k, color: 0xffffff });
  }
}

function drawTool(p: PixiParts, s: SandboxState): void {
  const g = p.tool;
  g.clear();
  const k = 1 / p.world.scale.x;
  const c = s.cursor;
  // Ledning som tegnes
  if (s.tool === 'ledning' && s.drawing.length > 0) {
    const pts = [...s.drawing];
    if (c) pts.push({ x: c.x, y: c.y });
    const plan =
      pts.length >= 2
        ? planRun(s.net, pts, s.options.diameter, s.options.material, currentGround())
        : undefined;
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ width: 3 * k, color: plan?.warnings.length ? 0xf08c00 : 0xffffff, alpha: 0.85 });
    for (const n of plan?.nodes ?? [])
      g.circle(n.x, n.y, 3.5 * k).fill({ color: 0xffffff, alpha: 0.8 });
  }
  // Grøft eller voll som tegnes
  if ((s.tool === 'grøft' || s.tool === 'voll') && s.terrainLine.length > 0) {
    const pts = [...s.terrainLine];
    if (c) pts.push({ x: c.x, y: c.y });
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({
      width: Math.max(2 * k, s.options.lineWidth),
      color: s.tool === 'voll' ? 0x8a6d3b : 0xe8590c,
      alpha: 0.7,
    });
  }
  if (s.rect) {
    const { x0, y0, x1, y1 } = s.rect;
    g.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)).stroke({
      width: 2 * k,
      color: 0xe8590c,
    });
  }
  // Pensel
  if (c && (s.tool === 'senk' || s.tool === 'hev' || s.tool === 'planer')) {
    g.circle(c.x, c.y, s.options.brushRadius).stroke({
      width: 1.5 * k,
      color: 0xffffff,
      alpha: 0.8,
    });
  }
}
