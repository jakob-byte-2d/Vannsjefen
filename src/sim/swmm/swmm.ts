import { ConsoleStdout, File, OpenFile, PreopenDirectory, WASI } from '@bjorn3/browser_wasi_shim';
import { SwmmObject, SwmmProperty } from './constants';

interface SwmmExports {
  memory: WebAssembly.Memory;
  _initialize?: () => unknown;
  malloc(size: number): number;
  free(ptr: number): void;
  swmm_open(inp: number, rpt: number, out: number): number;
  swmm_start(saveFlag: number): number;
  swmm_step(elapsedPtr: number): number;
  swmm_stride(strideSeconds: number, elapsedPtr: number): number;
  swmm_end(): number;
  swmm_report(): number;
  swmm_close(): number;
  swmm_run(inp: number, rpt: number, out: number): number;
  swmm_getMassBalErr(runoffPtr: number, flowPtr: number, qualPtr: number): number;
  swmm_getVersion(): number;
  swmm_getError(bufPtr: number, bufLen: number): number;
  swmm_getWarnings(): number;
  swmm_getCount(objectType: number): number;
  swmm_getName(objectType: number, index: number, bufPtr: number, size: number): void;
  swmm_getIndex(objectType: number, namePtr: number): number;
  swmm_getValue(property: number, index: number): number;
  swmm_setValue(property: number, index: number, value: number): void;
}

const INP = '/model.inp';
const RPT = '/model.rpt';
const OUT = '/model.out';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Én SWMM-motor. Hver motor har sitt eget minne og filsystem i minnet. */
export class SwmmEngine {
  private readonly scratch: number;

  private constructor(
    private readonly ex: SwmmExports,
    private readonly root: PreopenDirectory,
    /** Det SWMM skriver til konsollen. */
    readonly console: string[],
  ) {
    this.scratch = ex.malloc(256);
  }

  static async create(module: WebAssembly.Module): Promise<SwmmEngine> {
    const consoleLines: string[] = [];
    const root = new PreopenDirectory('/', new Map());
    const fds = [
      new OpenFile(new File([])),
      ConsoleStdout.lineBuffered((line) => consoleLines.push(line)),
      ConsoleStdout.lineBuffered((line) => consoleLines.push(line)),
      root,
    ];
    const wasi = new WASI([], [], fds);
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    });
    const exports = instance.exports as unknown as SwmmExports;
    wasi.initialize({ exports });
    return new SwmmEngine(exports, root, consoleLines);
  }

  get version(): number {
    return this.ex.swmm_getVersion();
  }

  writeFile(name: string, text: string): void {
    this.root.dir.contents.set(name.replace(/^\//, ''), new File(encoder.encode(text)));
  }

  readFile(name: string): Uint8Array | undefined {
    const entry = this.root.dir.contents.get(name.replace(/^\//, ''));
    return entry instanceof File ? entry.data : undefined;
  }

  readText(name: string): string {
    const data = this.readFile(name);
    return data ? decoder.decode(data) : '';
  }

  /** Kjører en hel simulering og returnerer rapporten. */
  run(inp: string): { code: number; report: string } {
    this.writeFile(INP, inp);
    const code = this.withStrings([INP, RPT, OUT], ([a, b, c]) => this.ex.swmm_run(a, b, c));
    return { code, report: this.readText(RPT) };
  }

  open(inp: string): void {
    this.writeFile(INP, inp);
    this.check(this.withStrings([INP, RPT, OUT], ([a, b, c]) => this.ex.swmm_open(a, b, c)));
  }

  start(saveResults = true): void {
    this.check(this.ex.swmm_start(saveResults ? 1 : 0));
  }

  /** Tar ett rutingssteg. Returnerer forløpt tid i dager, eller 0 når simuleringen er ferdig. */
  step(): number {
    this.check(this.ex.swmm_step(this.scratch));
    return new Float64Array(this.ex.memory.buffer, this.scratch, 1)[0];
  }

  /** Går fram minst `seconds` sekunder. Returnerer forløpt tid i dager, eller 0 når ferdig. */
  stride(seconds: number): number {
    this.check(this.ex.swmm_stride(seconds, this.scratch));
    return new Float64Array(this.ex.memory.buffer, this.scratch, 1)[0];
  }

  end(): void {
    this.check(this.ex.swmm_end());
  }

  report(): string {
    this.ex.swmm_report();
    return this.readText(RPT);
  }

  close(): void {
    this.ex.swmm_close();
  }

  count(objectType: number): number {
    return this.ex.swmm_getCount(objectType);
  }

  index(objectType: number, name: string): number {
    return this.withStrings([name], ([p]) => this.ex.swmm_getIndex(objectType, p));
  }

  nodeIndex(name: string): number {
    const i = this.index(SwmmObject.Node, name);
    if (i < 0) throw new Error(`Fant ikke noden ${name}`);
    return i;
  }

  name(objectType: number, index: number): string {
    this.ex.swmm_getName(objectType, index, this.scratch, 255);
    const bytes = new Uint8Array(this.ex.memory.buffer, this.scratch, 255);
    const end = bytes.indexOf(0);
    return decoder.decode(bytes.slice(0, end < 0 ? 255 : end));
  }

  get(property: number, index: number): number {
    return this.ex.swmm_getValue(property, index);
  }

  set(property: number, index: number, value: number): void {
    this.ex.swmm_setValue(property, index, value);
  }

  /** Setter tilløp (i modellens strømningsenhet) til en node fra nå av. */
  setNodeInflow(index: number, flow: number): void {
    this.set(SwmmProperty.NodeLatFlow, index, flow);
  }

  /** Overløp fra en node akkurat nå (i modellens strømningsenhet). */
  nodeOverflow(index: number): number {
    return this.get(SwmmProperty.NodeOverflow, index);
  }

  massBalanceErrors(): { runoff: number; flow: number; quality: number } {
    const p = this.scratch;
    this.ex.swmm_getMassBalErr(p, p + 4, p + 8);
    const f = new Float32Array(this.ex.memory.buffer, p, 3);
    return { runoff: f[0], flow: f[1], quality: f[2] };
  }

  lastError(): string {
    const code = this.ex.swmm_getError(this.scratch, 255);
    const bytes = new Uint8Array(this.ex.memory.buffer, this.scratch, 255);
    const end = bytes.indexOf(0);
    const text = decoder.decode(bytes.slice(0, end < 0 ? 255 : end)).trim();
    return code ? `${code}: ${text}` : text;
  }

  private check(code: number): void {
    if (code !== 0) throw new Error(`SWMM-feil ${code}. ${this.lastError()}`);
  }

  private withStrings<T>(values: string[], fn: (ptrs: number[]) => T): T {
    const ptrs = values.map((v) => {
      const bytes = encoder.encode(`${v}\0`);
      const p = this.ex.malloc(bytes.length);
      new Uint8Array(this.ex.memory.buffer, p, bytes.length).set(bytes);
      return p;
    });
    try {
      return fn(ptrs);
    } finally {
      for (const p of ptrs) this.ex.free(p);
    }
  }
}

/** Leser tabellen «Flow Routing Continuity» fra en SWMM-rapport (verdier i 10^6 liter). */
export function parseFlowContinuity(report: string): Record<string, number> {
  const start = report.indexOf('Flow Routing Continuity');
  if (start < 0) return {};
  const lines = report.slice(start).split('\n').slice(2, 16);
  const result: Record<string, number> = {};
  for (const line of lines) {
    const m = line.match(/^\s+([A-Za-z ()%]+?)\s*\.+\s+(-?[\d.]+)(?:\s+(-?[\d.]+))?/);
    if (!m) continue;
    const key = m[1].trim();
    result[key] = Number(m[3] ?? m[2]);
  }
  return result;
}
