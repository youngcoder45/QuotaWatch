interface Props {
  values: number[];
  width?: number;
  height?: number;
  risk?: string;
  title?: string;
}

const RISK_HEX: Record<string, string> = {
  OK: '#2ea043',
  WATCH: '#d29922',
  WARNING: '#d29922',
  CRITICAL: '#f85149',
  EXHAUSTED: '#f85149',
};

/** Tiny flat SVG sparkline (no gradients, no glow). Shows a 60-minute trend. */
export default function BurnRateSparkline({ values, width = 84, height = 24, risk = 'OK', title }: Props) {
  const color = RISK_HEX[risk] || '#58a6ff';
  if (!values || values.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label="No trend data yet" role="img">
        <line x1="0" y1={height - 2} x2={width} y2={height - 2} stroke="#30363d" strokeWidth="1" strokeDasharray="2 3" />
      </svg>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = 2;
  const points = values
    .map((value, index) => {
      const x = pad + (index / (values.length - 1)) * (width - pad * 2);
      const y = pad + (1 - (value - min) / range) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const last = values[values.length - 1];
  const lastX = width - pad;
  const lastY = pad + (1 - (last - min) / range) * (height - pad * 2);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title || '60 minute trend'}>
      {title && <title>{title}</title>}
      <line x1="0" y1={height - 1} x2={width} y2={height - 1} stroke="#21262d" strokeWidth="1" />
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <rect x={lastX - 1.5} y={lastY - 1.5} width="3" height="3" fill={color} />
    </svg>
  );
}
