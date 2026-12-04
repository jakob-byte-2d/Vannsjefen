export interface Series {
  label: string;
  color: string;
  points: [number, number][];
}

interface Props {
  series: Series[];
  xLabel: string;
  yLabel: string;
  width?: number;
  height?: number;
}

const fmt = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });

/** Enkel linjegraf i SVG. */
export function LineChart({ series, xLabel, yLabel, width = 520, height = 200 }: Props) {
  const pad = { l: 48, r: 12, t: 10, b: 34 };
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return null;
  const xMin = Math.min(...all.map((p) => p[0]));
  const xMax = Math.max(...all.map((p) => p[0]));
  const yMin = Math.min(0, ...all.map((p) => p[1]));
  const yMax = Math.max(...all.map((p) => p[1])) || 1;
  const sx = (x: number) => pad.l + ((x - xMin) / (xMax - xMin || 1)) * (width - pad.l - pad.r);
  const sy = (y: number) =>
    height - pad.b - ((y - yMin) / (yMax - yMin || 1)) * (height - pad.t - pad.b);
  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const xTicks = [xMin, (xMin + xMax) / 2, xMax];

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={yLabel}>
      {yTicks.map((y) => (
        <g key={`y${y}`}>
          <line x1={pad.l} x2={width - pad.r} y1={sy(y)} y2={sy(y)} className="grid" />
          <text x={pad.l - 6} y={sy(y) + 4} textAnchor="end">
            {fmt.format(y)}
          </text>
        </g>
      ))}
      {xTicks.map((x) => (
        <text key={`x${x}`} x={sx(x)} y={height - pad.b + 16} textAnchor="middle">
          {fmt.format(x)}
        </text>
      ))}
      <text x={(width + pad.l) / 2} y={height - 4} textAnchor="middle" className="axis-label">
        {xLabel}
      </text>
      <text x={12} y={pad.t + 8} className="axis-label">
        {yLabel}
      </text>
      {series.map((s) => (
        <polyline
          key={s.label}
          fill="none"
          stroke={s.color}
          strokeWidth={2}
          points={s.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ')}
        />
      ))}
      <g transform={`translate(${pad.l + 8}, ${pad.t + 6})`}>
        {series.map((s, i) => (
          <g key={s.label} transform={`translate(${i * 150}, 0)`}>
            <rect width={10} height={10} fill={s.color} />
            <text x={14} y={9}>
              {s.label}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
