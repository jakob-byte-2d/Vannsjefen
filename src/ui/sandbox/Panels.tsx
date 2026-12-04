import {
  DIAMETERS_MM,
  INLET_SIZES,
  MATERIALS,
  type MaterialId,
  MIN_COVER,
  MIN_SLOPE,
} from '../../core/sandbox/catalog';
import { inletCost, networkWarnings, planRun } from '../../core/sandbox/network';
import { RAIN_PRESETS } from '../../core/sandbox/rain';
import { applyDraft, discardDraft, finishDrawing, startRain, stopRain } from './actions';
import { clockText, kr, nb } from './format';
import {
  currentGround,
  type Layers,
  NETWORK_TOOLS,
  type Options,
  START_TIME,
  setState,
  TERRAIN_TOOLS,
  TOOL_NAMES,
  type Tool,
  useSandbox,
} from './store';

function setOption<K extends keyof Options>(key: K, value: Options[K]): void {
  setState((s) => ({ options: { ...s.options, [key]: value } }));
}

const SPEED_LABELS: [number, string][] = [
  [0, '⏸'],
  [1, '1×'],
  [2, '2×'],
  [4, '4×'],
  [8, '8×'],
];

export function TopBar() {
  const clock = useSandbox((s) => s.clock);
  const speed = useSandbox((s) => s.speed);
  const rain = useSandbox((s) => s.rain);
  const preset = useSandbox((s) => s.options.rainPreset);
  const spent = useSandbox((s) => s.spent);
  return (
    <header className="topbar">
      <h1>Vannsjefen</h1>
      <span className="tag">Sandkasse</span>
      <div className="clock" data-testid="clock">
        {clockText(START_TIME, clock)}
      </div>
      <div className="speeds">
        {SPEED_LABELS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            className={speed === v ? 'active' : ''}
            onClick={() => setState({ speed: v })}
            title={v === 0 ? 'Pause' : `${label} fart`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rain-controls">
        <select
          value={preset}
          onChange={(e) => setOption('rainPreset', e.target.value)}
          disabled={!!rain}
          aria-label="Regn"
        >
          {RAIN_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {rain ? (
          <button type="button" onClick={stopRain}>
            Stopp regnet
          </button>
        ) : (
          <button type="button" className="rain-btn" onClick={startRain}>
            🌧 Start regn
          </button>
        )}
      </div>
      <div className="spent" title="Brukt så langt">
        Brukt: <b>{kr(spent)}</b>
      </div>
      <a className="link" href="#/tester">
        Tekniske tester
      </a>
    </header>
  );
}

function ToolButton({ tool }: { tool: Tool }) {
  const active = useSandbox((s) => s.tool === tool);
  return (
    <button
      type="button"
      className={`tool ${active ? 'active' : ''}`}
      onClick={() => setState({ tool, drawing: [], terrainLine: [], rect: undefined })}
      data-testid={`tool-${tool}`}
    >
      {TOOL_NAMES[tool]}
    </button>
  );
}

const LAYER_NAMES: Record<keyof Layers, string> = {
  depressions: 'Lavbrekk',
  drainage: 'Dreneringslinjer',
  water: 'Vann under regn',
  capacity: 'Kapasitet i ledninger',
};

export function Toolbar() {
  const layers = useSandbox((s) => s.layers);
  return (
    <nav className="toolbar">
      <h4>Ledningsnett</h4>
      {NETWORK_TOOLS.map((t) => (
        <ToolButton key={t} tool={t} />
      ))}
      <h4>Terreng</h4>
      {TERRAIN_TOOLS.map((t) => (
        <ToolButton key={t} tool={t} />
      ))}
      <h4>Kartlag</h4>
      {(Object.keys(LAYER_NAMES) as (keyof Layers)[]).map((k) => (
        <label key={k} className="check">
          <input
            type="checkbox"
            checked={layers[k]}
            onChange={(e) => setState((s) => ({ layers: { ...s.layers, [k]: e.target.checked } }))}
          />{' '}
          {LAYER_NAMES[k]}
        </label>
      ))}
    </nav>
  );
}

const TOOL_HELP: Record<Tool, string> = {
  velg: 'Klikk på en ledning for å åpne lengdeprofilet. Dra for å flytte kartet, rull for å zoome.',
  ledning:
    'Klikk for å sette kummer fra oppstrøms til nedstrøms. Klikk på en kum eller et utløp for å koble til, eller dobbeltklikk for å avslutte. Esc avbryter.',
  sluk: 'Klikk der vannet renner. Inntaket legges der tilrenningen er størst innenfor 12 m, og kobles til nærmeste kum innenfor 60 m.',
  utløp: 'Klikk for å legge et utløp. Ledninger må ende i et utløp for at vannet skal komme ut.',
  senk: 'Hold inne og dra for å senke terrenget.',
  hev: 'Hold inne og dra for å heve terrenget.',
  planer: 'Hold inne og dra. Terrenget flates ut mot høyden der du startet.',
  grøft:
    'Klikk punkter langs grøfta og dobbeltklikk for å avslutte. Grøfta får jevnt fall fra start til slutt.',
  voll: 'Klikk punkter langs vollen og dobbeltklikk for å avslutte.',
  forsenkning:
    'Dra et rektangel. Bunnen blir flat og ligger under det laveste punktet i rektangelet, så i skrånende terreng blir det mye graving. Legg forsenkninger der det er flatt.',
};

function ToolOptions() {
  const tool = useSandbox((s) => s.tool);
  const o = useSandbox((s) => s.options);
  const drawing = useSandbox((s) => s.drawing);
  const net = useSandbox((s) => s.net);
  const cursor = useSandbox((s) => s.cursor);
  const plan =
    tool === 'ledning' && drawing.length >= 1
      ? planRun(
          net,
          cursor ? [...drawing, { x: cursor.x, y: cursor.y }] : drawing,
          o.diameter,
          o.material,
          currentGround(),
        )
      : undefined;
  return (
    <div className="panel-block">
      <h3>{TOOL_NAMES[tool]}</h3>
      <p className="muted">{TOOL_HELP[tool]}</p>
      {tool === 'ledning' && (
        <>
          <label>
            Dimensjon{' '}
            <select
              value={o.diameter}
              onChange={(e) => setOption('diameter', Number(e.target.value))}
            >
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
              value={o.material}
              onChange={(e) => setOption('material', e.target.value as MaterialId)}
            >
              {Object.values(MATERIALS).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            Overdekning minst {MIN_COVER} m, fall minst {MIN_SLOPE * 1000} ‰.
          </p>
          {plan && plan.nodes.length >= 2 && (
            <div className="plan">
              <div>
                {nb(plan.length, 0)} m, {plan.nodes.length} kummer: <b>{kr(plan.cost)}</b>
              </div>
              {plan.warnings.map((w) => (
                <div key={`${w.where}-${w.text}`} className="warn">
                  {w.where}: {w.text}
                </div>
              ))}
              <button type="button" onClick={finishDrawing}>
                Bygg strekningen
              </button>
            </div>
          )}
        </>
      )}
      {(tool === 'senk' || tool === 'hev' || tool === 'planer') && (
        <>
          <label>
            Radius (m){' '}
            <input
              type="number"
              min={2}
              max={60}
              value={o.brushRadius}
              onChange={(e) => setOption('brushRadius', Number(e.target.value))}
            />
          </label>
          {tool !== 'planer' && (
            <label>
              Styrke (m per strøk){' '}
              <input
                type="number"
                min={0.05}
                max={2}
                step={0.05}
                value={o.brushAmount}
                onChange={(e) => setOption('brushAmount', Number(e.target.value))}
              />
            </label>
          )}
        </>
      )}
      {(tool === 'grøft' || tool === 'voll') && (
        <>
          <label>
            {tool === 'grøft' ? 'Bunnbredde' : 'Toppbredde'} (m){' '}
            <input
              type="number"
              min={0.5}
              max={20}
              step={0.5}
              value={o.lineWidth}
              onChange={(e) => setOption('lineWidth', Number(e.target.value))}
            />
          </label>
          <label>
            {tool === 'grøft' ? 'Dybde' : 'Høyde'} (m){' '}
            <input
              type="number"
              min={0.1}
              max={5}
              step={0.1}
              value={o.lineDepth}
              onChange={(e) => setOption('lineDepth', Number(e.target.value))}
            />
          </label>
        </>
      )}
      {tool === 'sluk' && (
        <label>
          Størrelse{' '}
          <select
            value={o.inletCapacity}
            onChange={(e) => setOption('inletCapacity', Number(e.target.value))}
          >
            {INLET_SIZES.map((s) => (
              <option key={s.capacity} value={s.capacity}>
                {s.name} ({kr(inletCost(s.capacity))})
              </option>
            ))}
          </select>
        </label>
      )}
      {tool === 'forsenkning' && (
        <label>
          Dybde (m){' '}
          <input
            type="number"
            min={0.2}
            max={5}
            step={0.1}
            value={o.basinDepth}
            onChange={(e) => setOption('basinDepth', Number(e.target.value))}
          />
        </label>
      )}
    </div>
  );
}

function DraftBlock() {
  const draft = useSandbox((s) => s.draft);
  if (!draft) return null;
  const { stats, preview } = draft;
  return (
    <div className="panel-block draft" data-testid="draft">
      <h3>Utkast til terrengendring</h3>
      <div>Graves ut: {nb(stats.cut, 0)} m³</div>
      <div>Fylles: {nb(stats.fill, 0)} m³</div>
      <div>
        Pris: <b>{kr(stats.cost)}</b>
      </div>
      {preview ? (
        <div className="muted">
          Etter endringen: {preview.depressions} lavbrekk med plass til {nb(preview.capacity, 0)}{' '}
          m³.
        </div>
      ) : (
        <div className="muted">Regner ut ny avrenning …</div>
      )}
      <div className="row">
        <button type="button" onClick={applyDraft}>
          Bekreft
        </button>
        <button type="button" className="ghost" onClick={discardDraft}>
          Forkast
        </button>
      </div>
    </div>
  );
}

function RainBlock() {
  const rain = useSandbox((s) => s.rain);
  if (!rain) return null;
  const s = rain.snapshot;
  const t = s.totals;
  const flooding = Object.values(s.nodeOverflow).filter((q) => q > 0).length;
  return (
    <div className="panel-block" data-testid="rain-info">
      <h3>Regn</h3>
      <div>
        {s.running
          ? `Intensitet nå: ${nb(s.intensity, 0)} mm/t`
          : 'Regnet er over. Stopp for å bygge igjen.'}
      </div>
      <table>
        <tbody>
          <tr>
            <th>Avrenning fra terrenget</th>
            <td>{nb(t.runoff, 0)} m³</td>
          </tr>
          <tr>
            <th>Fanget av sluk</th>
            <td>{nb(t.captured, 0)} m³</td>
          </tr>
          <tr>
            <th>Ut gjennom utløp</th>
            <td>{nb(t.outfall, 0)} m³</td>
          </tr>
          <tr>
            <th>Overløp fra kummer</th>
            <td className={t.overflow > 0 ? 'bad' : ''}>{nb(t.overflow, 0)} m³</td>
          </tr>
          <tr>
            <th>Står i lavbrekk</th>
            <td>{nb(t.stored, 0)} m³</td>
          </tr>
          <tr>
            <th>Rant ut av kartet</th>
            <td>{nb(t.offMap, 0)} m³</td>
          </tr>
          <tr>
            <th>Kummer som går over nå</th>
            <td className={flooding > 0 ? 'bad' : ''}>{flooding}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function InfoBlock() {
  const cursor = useSandbox((s) => s.cursor);
  const net = useSandbox((s) => s.net);
  const message = useSandbox((s) => s.message);
  const terrainVersion = useSandbox((s) => s.terrain?.version);
  void terrainVersion;
  const warnings = networkWarnings(net, currentGround());
  return (
    <div className="panel-block">
      {message && <p className="message">{message}</p>}
      {cursor && (
        <p className="muted">
          Terreng {nb(cursor.ground, 1)} moh ({nb(cursor.x, 0)}, {nb(cursor.y, 0)})
        </p>
      )}
      <p className="muted">
        {net.pipes.length} ledninger, {net.nodes.filter((n) => n.kind === 'manhole').length} kummer,{' '}
        {net.inlets.length} sluk
      </p>
      {warnings.slice(0, 6).map((w) => (
        <div key={`${w.where}-${w.text}`} className="warn">
          {w.where}: {w.text}
        </div>
      ))}
    </div>
  );
}

export function SidePanel() {
  return (
    <aside className="side">
      <RainBlock />
      <DraftBlock />
      <ToolOptions />
      <InfoBlock />
    </aside>
  );
}
