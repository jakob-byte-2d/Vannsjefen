import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export function readData(name: string): string {
  return readFileSync(`${root}data/examples/${name}`, 'utf8');
}

let swmmModule: Promise<WebAssembly.Module> | undefined;

export function loadSwmmModule(): Promise<WebAssembly.Module> {
  swmmModule ??= WebAssembly.compile(readFileSync(`${root}engines/swmm/dist/swmm.wasm`));
  return swmmModule;
}

/** Fjerner linjer med tidsstempler fra en SWMM-rapport. */
export function withoutTimestamps(report: string): string {
  return report
    .split('\n')
    .filter((l) => !/Analysis begun|Analysis ended|Total elapsed/.test(l))
    .join('\n')
    .trim();
}
