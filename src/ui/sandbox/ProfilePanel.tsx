import { useRef, useState } from 'react';
import {
  DIAMETERS_MM,
  MATERIALS,
  type MaterialId,
  MIN_COVER,
  MIN_SLOPE,
} from '../../core/sandbox/catalog';
import { runProfile, setNodeInvert, upgradeCost } from '../../core/sandbox/network';
import {
  profileEditCost,
  saveProfileEdits,
  setNetwork,
  undoProfileEdits,
  upgrade,
} from './actions';
import { kr, nb } from './format';
import { currentGround, setState, useSandbox } from './store';

const W = 900;
const H = 230;
const PAD = { l: 52, r: 16, t: 14, b: 26 };

/** Lengdeprofil for valgt strekning, med dra-håndtak for bunnhøyder. */
export function ProfilePanel() {
  const net = useSandbox((s) => s.net);
  const runId = useSandbox((s) => s.selectedRun);
  const selectedPipe = useSandbox((s) => s.selectedPipe);
  const rain = useSandbox((s) => s.rain?.snapshot);
  const terrainVersion = useSandbox((s) => s.terrain?.version);
  const [drag, setDrag] = useState<{ node: number; startY: number; startInvert: number }>();
  const svgRef = useRef<SVGSVGElement>(null);
  const [upDiameter, setUpDiameter] = useState<number>();
  const [upMaterial, setUpMaterial] = useState<MaterialId>();

  if (runId === undefined || !net.runs.some((r) => r.id === runId)) return null;
  void terrainVersion;
  const ground = currentGround();
  const profile = runProfile(net, runId, ground);
  const { stations, segments, terrain } = profile;
  const length = stations[stations.length - 1].chainage || 1;
  const pipeD = (id: number) =>
    Math.max(0, ...net.pipes.filter((p) => p.from === id || p.to === id).map((p) => p.diameter));
  const zs = [
    ...terrain.map((t) => t[1]),
    ...stations.map((s) => s.node.invert),
    ...stations.map((s) => rain?.maxHead[s.node.id] ?? s.node.invert),
  ];
  const zMin = Math.min(...zs) - 0.5;
  const zMax = Math.max(...zs) + 0.5;
  const sx = (c: number) => PAD.l + (c / length) * (W - PAD.l - PAD.r);
  const sy = (z: number) => PAD.t + ((zMax - z) / (zMax - zMin)) * (H - PAD.t - PAD.b);
  const metresPerPixel = (zMax - zMin) / (H - PAD.t - PAD.b);

  const onPointerDown = (e: React.PointerEvent, node: number, invert: number) => {
    if (rain) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ node, startY: e.clientY, startInvert: invert });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scale = H / rect.height;
    const dz = -(e.clientY - drag.startY) * scale * metresPerPixel;
    const invert = Math.round((drag.startInvert + dz) / 0.05) * 0.05;
    setNetwork(setNodeInvert(useSandbox.getState().net, drag.node, invert));
  };
  const onPointerUp = () => setDrag(undefined);

  const editCost = profileEditCost();
  const runPipes = segments.map((s) => s.pipe.id);
  const target =
    selectedPipe !== undefined && runPipes.includes(selectedPipe) ? [selectedPipe] : runPipes;
  const change = { diameter: upDiameter, material: upMaterial };
  const changeCost =
    upDiameter !== undefined || upMaterial !== undefined
      ? upgradeCost(net, target, change, ground)
      : 0;

  return (
    <section className="profile" data-testid="profile">
      <header>
        <h3>Lengdeprofil</h3>
        <span className="muted">
          {nb(length, 0)} m, {stations.length} kummer. Dra i de hvite punktene for å endre
          bunnhøyden.
        </span>
        <button
          type="button"
          className="ghost"
          onClick={() => setState({ selectedRun: undefined })}
        >
          Lukk
        </button>
      </header>
      <div className="profile-body">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="profile-svg"
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          role="img"
          aria-label="Lengdeprofil"
        >
          {[zMin + 0.5, (zMin + zMax) / 2, zMax - 0.5].map((z) => (
            <g key={z}>
              <line x1={PAD.l} x2={W - PAD.r} y1={sy(z)} y2={sy(z)} className="grid" />
              <text x={PAD.l - 6} y={sy(z) + 4} textAnchor="end">
                {nb(z, 1)}
              </text>
            </g>
          ))}
          <text x={4} y={12} className="axis">
            moh
          </text>
          {/* Terreng og krav til overdekning */}
          <polyline
            className="terrain-line"
            points={terrain.map(([c, z]) => `${sx(c)},${sy(z)}`).join(' ')}
          />
          <polyline
            className="cover-line"
            points={terrain.map(([c, z]) => `${sx(c)},${sy(z - MIN_COVER)}`).join(' ')}
          />
          {/* Ledninger */}
          {segments.map((seg, i) => {
            const a = stations[i];
            const b = stations[i + 1];
            const d = seg.pipe.diameter;
            const bad = seg.slope < MIN_SLOPE - 1e-6;
            const use = rain?.maxPipeUse[seg.pipe.id];
            // Etiketten tilpasses plassen: full, kort eller ingen
            const px = sx(b.chainage) - sx(a.chainage);
            const useText = use !== undefined ? ` · ${nb(use * 100, 0)} %` : '';
            const label =
              px > 190
                ? `Ø${Math.round(d * 1000)} · ${nb(seg.slope * 1000, 1)} ‰ · ${nb(seg.capacity * 1000, 0)} l/s${useText}`
                : px > 90
                  ? `${nb(seg.slope * 1000, 1)} ‰${useText}`
                  : '';
            return (
              // biome-ignore lint/a11y/useSemanticElements: et SVG-element kan ikke være <button>
              <g
                key={seg.pipe.id}
                role="button"
                tabIndex={0}
                onClick={() => setState({ selectedPipe: seg.pipe.id })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setState({ selectedPipe: seg.pipe.id });
                }}
              >
                <polygon
                  className={`pipe ${seg.pipe.id === selectedPipe ? 'selected' : ''} ${bad ? 'bad' : ''}`}
                  points={`${sx(a.chainage)},${sy(a.node.invert)} ${sx(b.chainage)},${sy(b.node.invert)} ${sx(b.chainage)},${sy(b.node.invert + d)} ${sx(a.chainage)},${sy(a.node.invert + d)}`}
                />
                <title>
                  {`Ø${Math.round(d * 1000)} ${MATERIALS[seg.pipe.material].name.toLowerCase()}, fall ${nb(seg.slope * 1000, 1)} ‰, kapasitet ${nb(seg.capacity * 1000, 0)} l/s${use !== undefined ? `, største fylling ${nb(use * 100, 0)} %` : ''}`}
                </title>
                {label && (
                  <text
                    x={(sx(a.chainage) + sx(b.chainage)) / 2}
                    y={sy(Math.max(a.ground, b.ground)) - 6 - (i % 2) * 13}
                    textAnchor="middle"
                    className={`seg-label ${bad ? 'bad' : ''}`}
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
          {/* Høyeste vannstand under regnet */}
          {rain && Object.keys(rain.maxHead).length > 0 && (
            <polyline
              className="hgl"
              points={stations
                .map((s) => `${sx(s.chainage)},${sy(rain.maxHead[s.node.id] ?? s.node.invert)}`)
                .join(' ')}
            />
          )}
          {/* Kummer */}
          {stations.map((s) => (
            <g key={s.node.id}>
              <line
                x1={sx(s.chainage)}
                x2={sx(s.chainage)}
                y1={sy(s.node.invert)}
                y2={sy(s.ground)}
                className={`manhole ${s.cover < MIN_COVER - 0.01 && s.node.kind === 'manhole' ? 'bad' : ''}`}
              />
              <circle
                cx={sx(s.chainage)}
                cy={sy(s.node.invert)}
                r={6}
                className="handle"
                data-testid={`handle-${s.node.id}`}
                onPointerDown={(e) => onPointerDown(e, s.node.id, s.node.invert)}
              >
                <title>
                  {s.node.kind === 'outfall' ? 'Utløp' : 'Kum'}: bunn {nb(s.node.invert, 2)} moh,
                  overdekning {nb(s.ground - s.node.invert - pipeD(s.node.id), 2)} m
                </title>
              </circle>
            </g>
          ))}
        </svg>
        <div className="profile-side">
          <h4>{target.length === 1 ? 'Valgt strekk' : 'Hele strekningen'}</h4>
          <label>
            Dimensjon{' '}
            <select
              value={upDiameter ?? ''}
              onChange={(e) => setUpDiameter(e.target.value ? Number(e.target.value) : undefined)}
            >
              <option value="">Som nå</option>
              {DIAMETERS_MM.map((d) => (
                <option key={d} value={d / 1000}>
                  Ø{d} mm
                </option>
              ))}
            </select>
          </label>
          <label>
            Materiale{' '}
            <select
              value={upMaterial ?? ''}
              onChange={(e) =>
                setUpMaterial((e.target.value || undefined) as MaterialId | undefined)
              }
            >
              <option value="">Som nå</option>
              {Object.values(MATERIALS).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={changeCost === 0 || !!rain}
            onClick={() => {
              upgrade(target, change);
              setUpDiameter(undefined);
              setUpMaterial(undefined);
            }}
          >
            Oppgrader ({kr(changeCost)})
          </button>
          {selectedPipe !== undefined && (
            <button
              type="button"
              className="ghost"
              onClick={() => setState({ selectedPipe: undefined })}
            >
              Velg hele strekningen
            </button>
          )}
          <h4>Profilendringer</h4>
          <p className="muted">Endringer legges om på nytt: {kr(editCost)}</p>
          <div className="row">
            <button type="button" disabled={editCost === 0} onClick={saveProfileEdits}>
              Bygg endringene
            </button>
            <button
              type="button"
              className="ghost"
              disabled={editCost === 0}
              onClick={undoProfileEdits}
            >
              Angre
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
