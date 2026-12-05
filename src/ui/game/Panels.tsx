import { BUILDINGS, CITY, PURPOSES } from '../../core/city/catalog';
import { type Case, type Field, missingConnections } from '../../core/city/city';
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
import {
  MIN_PRESSURE,
  planWaterRun,
  WATER_COVER,
  WATER_DIAMETERS_MM,
  waterPipePricePerMetre,
} from '../../core/water/network';
import flomveiUrl from '../assets/icons/flomvei.png';
import hydrantUrl from '../assets/icons/hydrant.png';
import kumUrl from '../assets/icons/kum.png';
import regnbedUrl from '../assets/icons/regnbed.png';
import { applyDraft, decide, discardDraft, finishDrawing, startRain, stopRain } from './actions';
import { dateText, duration, kr, nb, shortDate, signedKr } from './format';
import {
  cityContext,
  currentGround,
  type GameState,
  type Layers,
  NETWORK_TOOLS,
  type Options,
  ORGANISATION,
  pressureAt,
  type SideTab,
  START_TIME,
  setState,
  TERRAIN_TOOLS,
  TOOL_NAMES,
  type Tool,
  useGame,
  useHourClock,
} from './store';

function setOption<K extends keyof Options>(key: K, value: Options[K]): void {
  setState((s) => ({ options: { ...s.options, [key]: value } }));
}

let focusCounter = 0;
function focusOn(x: number, y: number): void {
  focusCounter++;
  setState({ focus: { x, y, n: focusCounter } });
}

const SPEED_LABELS: [number, string][] = [
  [0, '❚❚'],
  [1, '1×'],
  [2, '2×'],
  [4, '4×'],
  [8, '8×'],
];

export function TopBar() {
  const clock = useGame((s) => s.clock);
  const speed = useGame((s) => s.speed);
  const rain = useGame((s) => s.rain);
  const preset = useGame((s) => s.options.rainPreset);
  const money = useGame((s) => s.city.money);
  const trust = useGame((s) => s.city.trust);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="wordmark">VANNSJEFEN</span>
        <span className="org">{ORGANISATION}</span>
      </div>
      <div className="clock" data-testid="clock">
        {dateText(START_TIME, clock)}
      </div>
      <div className="speeds" title={rain ? 'Under regn går tiden saktere' : 'Mellomrom pauser'}>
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
      <div className="stat" data-testid="money">
        <span>Kasse</span>
        <b className={money < 0 ? 'bad' : ''}>{kr(money)}</b>
      </div>
      <div className="stat" data-testid="trust" title="Bystyrets tillit til etaten">
        <span>Tillit</span>
        <div className="trust-bar">
          <span
            style={{ width: `${trust}%` }}
            className={trust < 30 ? 'low' : trust < 50 ? 'mid' : ''}
          />
        </div>
        <b>{nb(trust, 0)}</b>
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
            Test regn
          </button>
        )}
      </div>
      <a className="link" href="#/tester">
        Tekniske tester
      </a>
    </header>
  );
}

const TOOL_ICONS: Partial<Record<Tool, string>> = {
  ledning: kumUrl,
  vannledning: hydrantUrl,
  grøft: flomveiUrl,
  forsenkning: regnbedUrl,
};

const TOOL_GLYPHS: Partial<Record<Tool, string>> = {
  velg: '↖',
  sluk: '▦',
  utløp: '◆',
  senk: '▼',
  hev: '▲',
  planer: '▬',
  voll: '⌒',
};

function ToolButton({ tool }: { tool: Tool }) {
  const active = useGame((s) => s.tool === tool);
  const icon = TOOL_ICONS[tool];
  return (
    <button
      type="button"
      className={`tool ${active ? 'active' : ''}`}
      onClick={() => setState({ tool, drawing: [], terrainLine: [], rect: undefined })}
      data-testid={`tool-${tool}`}
      title={TOOL_NAMES[tool]}
    >
      {icon ? <img src={icon} alt="" /> : <span className="glyph">{TOOL_GLYPHS[tool]}</span>}
      <span className="label">{TOOL_NAMES[tool]}</span>
    </button>
  );
}

const LAYER_NAMES: Record<keyof Layers, string> = {
  plans: 'Planer og felt',
  pressure: 'Trykk og tilknytning',
  drainage: 'Dreneringslinjer',
  depressions: 'Lavbrekk',
  water: 'Vann under regn',
  capacity: 'Kapasitet i avløp',
};

export function Toolbar() {
  const layers = useGame((s) => s.layers);
  return (
    <nav className="toolbar">
      <h4>Ledninger</h4>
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
      <div className="legend">
        <div>
          <i className="sw water" /> Vannledning
        </div>
        <div>
          <i className="sw sewer" /> Avløpsledning
        </div>
        <div>
          <i className="ring water" />
          <i className="ring sewer" /> Tomt mangler vann / avløp
        </div>
        <div>
          <i className="dot bad" /> Bygg mangler vann eller avløp
        </div>
        <div>
          <i className="dot mid" /> Lavt trykk (under {MIN_PRESSURE} m)
        </div>
      </div>
    </nav>
  );
}

const TOOL_HELP: Record<Tool, string> = {
  velg: 'Klikk på en avløpsledning for å åpne lengdeprofilet, eller på et felt for å se status. Dra for å flytte kartet, rull for å zoome.',
  vannledning:
    'Klikk fra vannverket eller en vannledning og ut til feltet. Klikk på en ledning for å koble til midt på den. Dobbeltklikk for å avslutte. Tomter innenfor 40 m av en vannledning kan kobles til.',
  ledning:
    'Klikk for å sette kummer fra oppstrøms til nedstrøms. Klikk på en kum eller et utløp for å koble til, eller dobbeltklikk for å avslutte. Tomter innenfor 40 m av en avløpsledning kan kobles til.',
  sluk: 'Klikk der vannet renner. Inntaket legges der tilrenningen er størst innenfor 12 m, og kobles til nærmeste kum innenfor 60 m.',
  utløp: 'Klikk for å legge et utløp. Avløpsledninger må ende i et utløp.',
  senk: 'Hold inne og dra for å senke terrenget.',
  hev: 'Hold inne og dra for å heve terrenget.',
  planer: 'Hold inne og dra. Terrenget flates ut mot høyden der du startet.',
  grøft:
    'Klikk punkter langs grøfta og dobbeltklikk for å avslutte. Grøfta får jevnt fall fra start til slutt.',
  voll: 'Klikk punkter langs vollen og dobbeltklikk for å avslutte.',
  forsenkning:
    'Dra et rektangel. Bunnen blir flat og ligger under det laveste punktet, så i skrånende terreng blir det mye graving.',
};

function ToolOptions() {
  const tool = useGame((s) => s.tool);
  const o = useGame((s) => s.options);
  const drawing = useGame((s) => s.drawing);
  const net = useGame((s) => s.net);
  const water = useGame((s) => s.water);
  const cursor = useGame((s) => s.cursor);
  const pts = cursor ? [...drawing, { x: cursor.x, y: cursor.y }] : drawing;
  const plan =
    tool === 'ledning' && drawing.length >= 1
      ? planRun(net, pts, o.diameter, o.material, currentGround())
      : undefined;
  const waterPlan =
    tool === 'vannledning' && drawing.length >= 1 && pts.length >= 2
      ? planWaterRun(water, pts, o.waterDiameter)
      : undefined;
  return (
    <div className="panel-block tool-options">
      <h3>{TOOL_NAMES[tool]}</h3>
      <p className="muted">{TOOL_HELP[tool]}</p>
      {tool === 'vannledning' && (
        <>
          <label>
            Dimensjon{' '}
            <select
              value={o.waterDiameter}
              onChange={(e) => setOption('waterDiameter', Number(e.target.value))}
            >
              {WATER_DIAMETERS_MM.map((d) => (
                <option key={d} value={d / 1000}>
                  PE Ø{d} mm ({kr(waterPipePricePerMetre(d / 1000))}/m + graving)
                </option>
              ))}
            </select>
          </label>
          <p className="muted">Overdekning {WATER_COVER} m (frostfritt).</p>
          {waterPlan && (
            <div className="plan">
              <div>
                {nb(waterPlan.length, 0)} m: <b>{kr(waterPlan.cost)}</b>
              </div>
              <button type="button" onClick={finishDrawing}>
                Bygg vannledningen
              </button>
            </div>
          )}
        </>
      )}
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
  const draft = useGame((s) => s.draft);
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
  const rain = useGame((s) => s.rain);
  if (!rain) return null;
  const s = rain.snapshot;
  const t = s.totals;
  const flooding = Object.values(s.nodeOverflow).filter((q) => q > 0).length;
  return (
    <div className="panel-block rain" data-testid="rain-info">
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
            <th>Tak og spillvann fra bygg</th>
            <td>{nb(t.buildings, 0)} m³</td>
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
            <th>Kummer som går over nå</th>
            <td className={flooding > 0 ? 'bad' : ''}>{flooding}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Saker

function Deadline({ deadline, clock }: { deadline: number; clock: number }) {
  const left = deadline - clock;
  if (left < 0)
    return <span className="deadline over">Fristen gikk ut for {duration(-left)} siden</span>;
  return (
    <span className={`deadline ${left < 3 * 86_400 ? 'soon' : ''}`}>
      Svarfrist om {duration(left)}
    </span>
  );
}

function fieldDemand(s: { city: GameState['city'] }, f: Field) {
  let water = 0;
  let ww = 0;
  let roof = 0;
  for (const id of f.plots) {
    const p = s.city.plots.find((v) => v.id === id);
    if (!p) continue;
    water += BUILDINGS[p.type].water;
    ww += BUILDINGS[p.type].wastewater;
    roof += BUILDINGS[p.type].roof;
  }
  return { water, ww, roof };
}

function CaseCard({ k }: { k: Case }) {
  const city = useGame((st) => st.city);
  const clock = useHourClock();
  const s = { city };
  if (k.kind === 'plan') {
    const f = s.city.fields.find((v) => v.id === k.ref);
    if (!f) return null;
    const d = fieldDemand(s, f);
    const types = new Map<string, number>();
    for (const id of f.plots) {
      const p = s.city.plots.find((v) => v.id === id);
      if (p) types.set(BUILDINGS[p.type].name, (types.get(BUILDINGS[p.type].name) ?? 0) + 1);
    }
    return (
      <article className="case plan" data-testid="case">
        <header>
          <span className="chip">Reguleringsplan</span>
          <Deadline deadline={k.deadline} clock={clock} />
        </header>
        <button type="button" className="case-title" onClick={() => focusOn(f.cx, f.cy)}>
          {f.name}
        </button>
        <div className="muted">
          {PURPOSES[f.purpose].name}:{' '}
          {[...types.entries()].map(([name, n]) => `${n} × ${name.toLowerCase()}`).join(', ')}
        </div>
        <dl>
          <dt>Vann</dt>
          <dd>{nb(d.water, 1)} l/s</dd>
          <dt>Spillvann</dt>
          <dd>{nb(d.ww, 1)} l/s</dd>
          <dt>Takflate</dt>
          <dd>{nb(d.roof, 0)} m²</dd>
        </dl>
        <p className="muted">
          Godkjenner du, får etaten <b>{kr(f.payment)}</b> og må ha vann og avløp fram til alle
          tomtene innen {CITY.infraTime / 86_400} dager. Ellers blir det dagmulkt på{' '}
          {kr(CITY.dailyFinePerPlot * f.plots.length)} per dag.
        </p>
        <div className="row">
          <button type="button" onClick={() => decide(k.id, 'godkjenn')} data-testid="approve">
            Godkjenn
          </button>
          <button type="button" className="ghost" onClick={() => decide(k.id, 'avslå')}>
            Avslå
          </button>
        </div>
      </article>
    );
  }
  const p = s.city.plots.find((v) => v.id === k.ref);
  if (!p) return null;
  const f = s.city.fields.find((v) => v.id === p.field);
  const spec = BUILDINGS[p.type];
  return (
    <article className="case" data-testid="case">
      <header>
        <span className="chip app">Byggesøknad</span>
        <Deadline deadline={k.deadline} clock={clock} />
      </header>
      <button type="button" className="case-title" onClick={() => focusOn(p.cx, p.cy)}>
        {spec.name} i {f?.name}
      </button>
      <dl>
        <dt>Vann</dt>
        <dd>{nb(spec.water, 1)} l/s</dd>
        <dt>Spillvann</dt>
        <dd>{nb(spec.wastewater, 1)} l/s</dd>
        <dt>Kjeller</dt>
        <dd className={k.basement ? 'warn' : ''}>{k.basement ? 'Ja' : 'Nei'}</dd>
        <dt>Gebyr</dt>
        <dd>{kr(spec.fee)}</dd>
      </dl>
      {k.basement && (
        <p className="muted">
          Kjeller under bakken kan få tilbakeslag fra avløpsnettet. Uten kjeller får du{' '}
          {nb(CITY.noBasementFeeFactor * 100, 0)} % av gebyret.
        </p>
      )}
      <div className="row">
        <button type="button" onClick={() => decide(k.id, 'godkjenn')} data-testid="approve">
          Godkjenn
        </button>
        {k.basement && (
          <button type="button" className="ghost" onClick={() => decide(k.id, 'uten-kjeller')}>
            Uten kjeller
          </button>
        )}
        <button type="button" className="ghost" onClick={() => decide(k.id, 'avslå')}>
          Avslå
        </button>
      </div>
    </article>
  );
}

function Inbox() {
  const cases = useGame((s) => s.city.cases);
  const nextPlanAt = useGame((s) => s.city.nextPlanAt);
  const clock = useHourClock();
  const open = cases.filter((k) => k.open).sort((a, b) => a.deadline - b.deadline);
  const shown = open.slice(0, 12);
  return (
    <div className="panel-block inbox">
      {open.length === 0 && (
        <div className="empty">
          <p>Ingen saker venter.</p>
          {nextPlanAt > clock && (
            <p className="muted">
              Neste reguleringsplan kommer om omtrent {duration(nextPlanAt - clock)}.
            </p>
          )}
          <ol className="muted how">
            <li>Bystyret sender reguleringsplaner. Godkjenn dem for å få penger.</li>
            <li>
              Legg vannledning fra vannverket og avløpsledning til et utløp langs veien i feltet.
            </li>
            <li>Når alle tomtene har vann og avløp, bygges veien. Så kommer byggesøknadene.</li>
            <li>Svar på saker innen fristen, ellers mister du tillit.</li>
          </ol>
        </div>
      )}
      {shown.map((k) => (
        <CaseCard key={k.id} k={k} />
      ))}
      {open.length > shown.length && (
        <p className="muted">… og {open.length - shown.length} saker til.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Felt

const STATUS_NAMES: Record<Field['status'], string> = {
  foreslått: 'Venter på svar',
  infrastruktur: 'Vann og avløp',
  veibygging: 'Veibygging',
  utbygging: 'Utbygging',
  ferdig: 'Ferdig',
  avslått: 'Avslått',
};

function FieldRow({ f }: { f: Field }) {
  const city = useGame((st) => st.city);
  const net = useGame((st) => st.net);
  const water = useGame((st) => st.water);
  const waterResult = useGame((st) => st.waterResult);
  const selected = useGame((st) => st.selectedField === f.id);
  const clock = useHourClock();
  const s = { city, clock };
  const plots = f.plots
    .map((id) => s.city.plots.find((p) => p.id === id))
    .filter((p) => p !== undefined);
  let detail: React.ReactNode = null;
  if (f.status === 'infrastruktur') {
    const missing = missingConnections(
      f,
      s.city,
      cityContext({ ...useGame.getState(), net, water }),
    );
    const left = (f.infraDeadline ?? 0) - s.clock;
    detail = (
      <>
        <div>
          Mangler vann: <b className={missing.water ? 'warn' : 'good'}>{missing.water}</b> · avløp:{' '}
          <b className={missing.sewer ? 'warn' : 'good'}>{missing.sewer}</b> av {f.plots.length}{' '}
          tomter
        </div>
        {f.late ? (
          <div className="bad">
            Forsinket. Dagmulkt {kr(CITY.dailyFinePerPlot * f.plots.length)} per dag, betalt{' '}
            {kr(CITY.dailyFinePerPlot * f.plots.length * f.finedDays)}.
          </div>
        ) : (
          <div className={left < 7 * 86_400 ? 'warn' : 'muted'}>Frist om {duration(left)}</div>
        )}
      </>
    );
  } else if (f.status === 'veibygging') {
    detail = (
      <div className="muted">Veien er ferdig om {duration((f.roadDoneAt ?? 0) - s.clock)}</div>
    );
  } else if (f.status === 'utbygging' || f.status === 'ferdig') {
    const lived = plots.filter((p) => p.status === 'bebodd').length;
    const building = plots.filter((p) => p.status === 'bygges').length;
    const applied = plots.filter((p) => p.status === 'søkt').length;
    const noWater = plots.filter(
      (p) =>
        p.status === 'bebodd' && (pressureAt(waterResult, clock, p.waterNode) ?? -1) < MIN_PRESSURE,
    ).length;
    detail = (
      <>
        <div className="muted">
          {lived} bebodd, {building} under bygging, {applied} søknader
        </div>
        {noWater > 0 && (
          <div className="warn">{noWater} bygg har for lavt trykk eller mangler vann</div>
        )}
      </>
    );
  }
  return (
    <button
      type="button"
      className={`field-row ${selected ? 'selected' : ''}`}
      onClick={() => {
        setState({ selectedField: f.id });
        focusOn(f.cx, f.cy);
      }}
    >
      <div className="field-head">
        <b>{f.name}</b>
        <span className={`chip status-${f.status}`}>{STATUS_NAMES[f.status]}</span>
      </div>
      <div className="muted">
        {PURPOSES[f.purpose].name}, {f.plots.length} tomter
      </div>
      {detail}
    </button>
  );
}

function Fields() {
  const fields = useGame((s) => s.city.fields);
  const order: Field['status'][] = [
    'infrastruktur',
    'foreslått',
    'veibygging',
    'utbygging',
    'ferdig',
  ];
  const list = fields
    .filter((f) => f.status !== 'avslått')
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <div className="panel-block">
      {list.length === 0 && <p className="muted">Ingen felt ennå.</p>}
      {list.map((f) => (
        <FieldRow key={f.id} f={f} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Logg

function Ledger() {
  const log = useGame((s) => s.city.log);
  const income = useGame((s) => s.city.income);
  const spent = useGame((s) => s.city.spent);
  return (
    <div className="panel-block ledger">
      <div className="totals">
        <span>
          Inntekter <b className="good">{kr(income)}</b>
        </span>
        <span>
          Bygget for <b>{kr(spent)}</b>
        </span>
      </div>
      {log.length === 0 && <p className="muted">Ingenting har skjedd ennå.</p>}
      <ul>
        {log.map((e) => (
          <li key={e.id}>
            <span className="date">{shortDate(START_TIME, e.t)}</span>
            <span className="text">{e.text}</span>
            {e.amount !== 0 && (
              <span className={e.amount > 0 ? 'good' : 'bad'}>{signedKr(e.amount)}</span>
            )}
            {e.trust !== 0 && (
              <span className={e.trust > 0 ? 'good' : 'bad'}>
                {e.trust > 0 ? '+' : ''}
                {nb(e.trust, 1)} tillit
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Supply() {
  const plots = useGame((st) => st.city.plots);
  const waterResult = useGame((st) => st.waterResult);
  const clock = useHourClock();
  const lived = plots.filter((p) => p.status === 'bebodd');
  if (lived.length === 0) return null;
  const okWater = lived.filter(
    (p) => (pressureAt(waterResult, clock, p.waterNode) ?? -1) >= MIN_PRESSURE,
  ).length;
  const okSewer = lived.filter((p) => p.sewerNode !== undefined).length;
  return (
    <div className="panel-block supply">
      <div>
        Vann nå: <b className={okWater < lived.length ? 'warn' : 'good'}>{okWater}</b> av{' '}
        {lived.length} bygg har minst {MIN_PRESSURE} m trykk
      </div>
      <div>
        Avløp: <b className={okSewer < lived.length ? 'warn' : 'good'}>{okSewer}</b> av{' '}
        {lived.length} bygg er tilknyttet
      </div>
      {waterResult?.error && <div className="bad">EPANET: {waterResult.error}</div>}
    </div>
  );
}

function InfoBlock() {
  const cursor = useGame((s) => s.cursor);
  const net = useGame((s) => s.net);
  const water = useGame((s) => s.water);
  const terrainVersion = useGame((s) => s.terrain?.version);
  void terrainVersion;
  const warnings = networkWarnings(net, currentGround());
  return (
    <div className="panel-block info">
      {cursor && (
        <p className="muted">
          Terreng {nb(cursor.ground, 1)} moh ({nb(cursor.x, 0)}, {nb(cursor.y, 0)})
        </p>
      )}
      <p className="muted">
        Vann: {water.pipes.length} ledninger. Avløp: {net.pipes.length} ledninger,{' '}
        {net.nodes.filter((n) => n.kind === 'manhole').length} kummer, {net.inlets.length} sluk.
      </p>
      {warnings.slice(0, 4).map((w) => (
        <div key={`${w.where}-${w.text}`} className="warn">
          {w.where}: {w.text}
        </div>
      ))}
    </div>
  );
}

function Message() {
  const message = useGame((s) => s.message);
  if (!message) return null;
  return (
    <div className="message">
      <span>{message}</span>
      <button
        type="button"
        className="close"
        onClick={() => setState({ message: undefined })}
        aria-label="Lukk"
      >
        ×
      </button>
    </div>
  );
}

const TABS: [SideTab, string][] = [
  ['saker', 'Saker'],
  ['felt', 'Felt'],
  ['logg', 'Logg'],
];

export function SidePanel() {
  const tab = useGame((s) => s.tab);
  const tool = useGame((s) => s.tool);
  const openCases = useGame((s) => s.city.cases.filter((k) => k.open).length);
  return (
    <aside className="side">
      <Message />
      <RainBlock />
      <DraftBlock />
      {tool !== 'velg' && <ToolOptions />}
      <div className="tabs" role="tablist">
        {TABS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => setState({ tab: id })}
            data-testid={`tab-${id}`}
          >
            {name}
            {id === 'saker' && openCases > 0 && <span className="badge">{openCases}</span>}
          </button>
        ))}
      </div>
      {tab === 'saker' && <Inbox />}
      {tab === 'felt' && <Fields />}
      {tab === 'logg' && <Ledger />}
      <Supply />
      <InfoBlock />
    </aside>
  );
}
