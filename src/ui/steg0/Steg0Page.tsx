import * as Comlink from 'comlink';
import { type ReactNode, useState } from 'react';
import type { Steg0Api } from '../../sim/steg0.worker';
import type { StressResult } from '../../sim/stress/run';
import { LineChart } from './LineChart';
import { type RainData, type TerrainData, TerrainView } from './TerrainView';

const worker = Comlink.wrap<Steg0Api>(
  new Worker(new URL('../../sim/steg0.worker.ts', import.meta.url), { type: 'module' }),
);

const nb = (v: number, digits = 1) =>
  new Intl.NumberFormat('nb-NO', { maximumFractionDigits: digits }).format(v);
const ms = (v: number) => `${nb(v, 0)} ms`;

type Awaited<T> = T extends Promise<infer U> ? U : T;
type Result<K extends keyof Steg0Api> = Awaited<ReturnType<Steg0Api[K]>>;

function useTask<T, A extends unknown[]>(fn: (...args: A) => Promise<T>) {
  const [result, setResult] = useState<T>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = async (...args: A) => {
    setBusy(true);
    setError(undefined);
    try {
      setResult(await fn(...args));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { result, error, busy, run };
}

function Card(props: {
  title: string;
  intro: ReactNode;
  busy: boolean;
  error?: string;
  actions: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="card">
      <h2>{props.title}</h2>
      <p className="intro">{props.intro}</p>
      <div className="actions">
        {props.actions}
        {props.busy && <span className="busy">Regner …</span>}
      </div>
      {props.error && <p className="error">Feil: {props.error}</p>}
      {props.children}
    </section>
  );
}

const Ok = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <p className={ok ? 'ok' : 'error'}>
    {ok ? '✓ ' : '✗ '}
    {children}
  </p>
);

function SwmmCard() {
  const t = useTask(() => worker.swmmExample() as Promise<Result<'swmmExample'>>);
  const r = t.result;
  return (
    <Card
      title="1. SWMM i nettleseren"
      intro="Kjører EPA SWMM 5.2.4, kompilert til WebAssembly, på Example 1 og sammenligner rapporten med vanlig SWMM."
      busy={t.busy}
      error={t.error}
      actions={
        <button type="button" onClick={() => t.run()} disabled={t.busy}>
          Kjør Example 1
        </button>
      }
    >
      {r && (
        <>
          <Ok ok={r.identicalToNative && r.code === 0}>
            {r.identicalToNative
              ? 'Rapporten er identisk med vanlig EPA SWMM'
              : 'Rapporten avviker fra vanlig EPA SWMM'}
          </Ok>
          <table>
            <tbody>
              <tr>
                <th>Versjon</th>
                <td>{r.version}</td>
              </tr>
              <tr>
                <th>Tid</th>
                <td>{ms(r.millis)}</td>
              </tr>
              {Object.entries(r.continuity).map(([k, v]) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{nb(v, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

function ExchangeCard() {
  const [flow, setFlow] = useState(20);
  const t = useTask((q: number) => worker.swmmExchange(q) as Promise<Result<'swmmExchange'>>);
  const r = t.result;
  return (
    <Card
      title="2. Vannutveksling underveis"
      intro="Setter tilløp til kum 9 mellom time 1 og 2 mens SWMM regner, og leser overløp fra kummen underveis. Dette er koblingen mellom ledningsnett og terreng."
      busy={t.busy}
      error={t.error}
      actions={
        <>
          <label>
            Tilløp (m³/s){' '}
            <input
              type="number"
              min={0}
              max={50}
              step={1}
              value={flow}
              onChange={(e) => setFlow(Number(e.target.value))}
            />
          </label>
          <button type="button" onClick={() => t.run(flow)} disabled={t.busy}>
            Kjør
          </button>
        </>
      }
    >
      {r && (
        <>
          <Ok
            ok={
              Math.abs(r.continuity['External Inflow'] * 1000 - r.injectedVolume) <
              0.01 * r.injectedVolume
            }
          >
            Tilført {nb(r.injectedVolume, 0)} m³, SWMM registrerte{' '}
            {nb(r.continuity['External Inflow'] * 1000, 0)} m³ (avvik under 1 %, fordi SWMM regner
            middelverdien over hvert tidssteg)
          </Ok>
          <p>
            Største overløp fra kum 9: <b>{nb(r.maxOverflow, 3)} m³/s</b>. Overløp fra alle kummer:{' '}
            <b>{nb(r.overflowVolume, 0)} m³</b>. {r.steps} steg på {ms(r.millis)}.
          </p>
          <LineChart
            xLabel="Time"
            yLabel="m³/s"
            series={[
              {
                label: 'Tilløp',
                color: '#2b6cb0',
                points: r.samples.map((s) => [s.hour, s.inflow]),
              },
              {
                label: 'Overløp kum 9',
                color: '#c53030',
                points: r.samples.map((s) => [s.hour, s.overflow]),
              },
            ]}
          />
        </>
      )}
    </Card>
  );
}

function EpanetCard() {
  const t = useTask(() => worker.epanetNet1() as Promise<Result<'epanetNet1'>>);
  const r = t.result;
  return (
    <Card
      title="3. EPANET i nettleseren"
      intro="Kjører EPANET Net1 i 24 timer med epanet-js og sammenligner trykket i alle noder med vanlig EPANET 2.3."
      busy={t.busy}
      error={t.error}
      actions={
        <button type="button" onClick={() => t.run()} disabled={t.busy}>
          Kjør Net1
        </button>
      }
    >
      {r && (
        <>
          <Ok ok={r.maxDeviation < 0.001}>
            Største avvik fra vanlig EPANET: {nb(r.maxDeviation, 6)} psi ({r.nodes} noder ×{' '}
            {r.steps} tidssteg, {ms(r.millis)})
          </Ok>
          <LineChart
            xLabel="Time"
            yLabel="psi"
            series={[
              {
                label: 'Trykk i node 10',
                color: '#2b6cb0',
                points: r.series.map((s) => [s.hour, s.pressure]),
              },
            ]}
          />
        </>
      )}
    </Card>
  );
}

function TerrainCard() {
  const [seed, setSeed] = useState(7);
  const [size, setSize] = useState(512);
  const [rainMm, setRainMm] = useState(30);
  const [showDepressions, setShowDepressions] = useState(true);
  const [showDrainage, setShowDrainage] = useState(true);
  const [rain, setRain] = useState<
    (RainData & { stored: number; outflow: number; full: number; millis: number }) | undefined
  >();
  const t = useTask(async (s: number, n: number) => {
    setRain(undefined);
    return (await worker.terrain(s, n)) as Result<'terrain'>;
  });
  const r = t.result;
  const [rainBusy, setRainBusy] = useState(false);
  const doRain = async () => {
    setRainBusy(true);
    const r = (await worker.terrainRain(rainMm)) as Result<'terrainRain'>;
    setRain({ ...r, depth: rainMm / 1000 });
    setRainBusy(false);
  };
  const data: TerrainData | undefined = r && {
    size: r.size,
    cellSize: r.cellSize,
    z: r.z,
    filled: r.filled,
    depressionOf: r.depressionOf,
    accumulation: r.accumulation,
  };
  return (
    <Card
      title="4. Terrenganalyse"
      intro="Lager et testterreng og finner lavbrekk (Priority-Flood) og dreneringslinjer (D8). «Regn» fyller lavbrekkene og lar vannet renne videre når de er fulle."
      busy={t.busy || rainBusy}
      error={t.error}
      actions={
        <>
          <label>
            Startverdi{' '}
            <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
          </label>
          <label>
            Ruter{' '}
            <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
              <option value={256}>256 × 256 (0,5 km)</option>
              <option value={512}>512 × 512 (1 km)</option>
              <option value={1024}>1024 × 1024 (2 km)</option>
            </select>
          </label>
          <button type="button" onClick={() => t.run(seed, size)} disabled={t.busy}>
            Lag terreng
          </button>
          <label>
            Regn (mm){' '}
            <input
              type="number"
              min={0}
              value={rainMm}
              onChange={(e) => setRainMm(Number(e.target.value))}
            />
          </label>
          <button type="button" onClick={doRain} disabled={!r || rainBusy}>
            Regn
          </button>
        </>
      }
    >
      {r && data && (
        <div className="terrain-wrap">
          <TerrainView
            terrain={data}
            rain={rain}
            showDepressions={showDepressions}
            showDrainage={showDrainage}
          />
          <div>
            <label className="check">
              <input
                type="checkbox"
                checked={showDepressions}
                onChange={(e) => setShowDepressions(e.target.checked)}
              />{' '}
              Lavbrekk
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={showDrainage}
                onChange={(e) => setShowDrainage(e.target.checked)}
              />{' '}
              Dreneringslinjer
            </label>
            <table>
              <tbody>
                <tr>
                  <th>Kart</th>
                  <td>
                    {r.size} × {r.size} ruter à {r.cellSize} m
                  </td>
                </tr>
                <tr>
                  <th>Lavbrekk</th>
                  <td>
                    {r.depressions} (til sammen {nb(r.totalCapacity, 0)} m³)
                  </td>
                </tr>
                <tr>
                  <th>Fylling (Priority-Flood)</th>
                  <td>{ms(r.timings.fill)}</td>
                </tr>
                <tr>
                  <th>Strømningsretninger</th>
                  <td>{ms(r.timings.receivers)}</td>
                </tr>
                <tr>
                  <th>Lavbrekk og volumkurver</th>
                  <td>{ms(r.timings.depressions)}</td>
                </tr>
                <tr>
                  <th>Tilrenningsareal</th>
                  <td>{ms(r.timings.accumulation)}</td>
                </tr>
                {rain && (
                  <>
                    <tr>
                      <th>Lagret i lavbrekk</th>
                      <td>{nb(rain.stored, 0)} m³</td>
                    </tr>
                    <tr>
                      <th>Fulle lavbrekk</th>
                      <td>
                        {rain.full} av {r.depressions}
                      </td>
                    </tr>
                    <tr>
                      <th>Rant ut av kartet</th>
                      <td>{nb(rain.outflow, 0)} m³</td>
                    </tr>
                    <tr>
                      <th>Fyll-og-renn</th>
                      <td>{ms(rain.millis)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}

function StressCard() {
  const [rows, setRows] = useState<(StressResult & { id: number })[]>([]);
  const t = useTask(async (kind: 'swmm' | 'epanet', a: number, b: number) => {
    const r =
      kind === 'swmm'
        ? ((await worker.stressSwmm(a, b)) as StressResult)
        : ((await worker.stressEpanet(a, b)) as StressResult);
    setRows((prev) => [...prev, { ...r, id: prev.length + 1 }]);
    return r;
  });
  return (
    <Card
      title="5. Stresstest"
      intro="Måler hvor raskt motorene regner store nett i denne nettleseren. SWMM regner 3 timer med kraftig regn, EPANET regner ett døgn."
      busy={t.busy}
      error={t.error}
      actions={
        <>
          <button type="button" onClick={() => t.run('swmm', 10, 99)} disabled={t.busy}>
            SWMM 1 000 ledninger
          </button>
          <button type="button" onClick={() => t.run('swmm', 50, 99)} disabled={t.busy}>
            SWMM 5 000 ledninger
          </button>
          <button type="button" onClick={() => t.run('epanet', 50, 51)} disabled={t.busy}>
            EPANET 5 000 ledninger
          </button>
        </>
      }
    >
      {rows.length > 0 && (
        <table className="wide">
          <thead>
            <tr>
              <th>Motor</th>
              <th>Ledninger</th>
              <th>Simulert</th>
              <th>Regnetid</th>
              <th>Ganger sanntid</th>
              <th>Merknad</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.engine}</td>
                <td>{nb(r.links, 0)}</td>
                <td>{r.simulatedHours} t</td>
                <td>{nb(r.millis / 1000, 2)} s</td>
                <td>{nb(r.speedup, 0)}</td>
                <td>{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function Steg0Page() {
  return (
    <main>
      <header>
        <a href="#/">← Til sandkassen</a>
        <h1>Vannsjefen</h1>
        <p>
          Steg 0: tekniske tester. Her kjøres SWMM, EPANET og terrenganalysen direkte i nettleseren.
          Alle beregningene skjer på din maskin.
        </p>
      </header>
      <SwmmCard />
      <ExchangeCard />
      <EpanetCard />
      <TerrainCard />
      <StressCard />
      <footer>
        <a href="https://github.com/jakob-byte-2d/Vannsjefen">Kildekode og plan på GitHub</a>
      </footer>
    </main>
  );
}
