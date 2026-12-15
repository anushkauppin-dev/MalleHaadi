import { useEffect, useRef, useState } from 'react'

export interface BarDatum { label: string; value: number | null; color?: string }

/** Horizontal labelled bars (counts). */
export function HBars({ data, color = '#2f80c9', max, format }: { data: { label: string; value: number; color?: string }[]; color?: string; max?: number; format?: (n: number) => string }) {
  const m = max ?? Math.max(1, ...data.map((d) => d.value))
  if (!data.length) return <p className="text-sm text-ink-soft">No data</p>
  return (
    <ul className="space-y-2" role="list">
      {data.map((d) => (
        <li key={d.label} className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-3 text-xs">
          <span className="truncate text-ink-soft" title={d.label}>{d.label}</span>
          <span className="h-2 rounded-full bg-brand-50 overflow-hidden">
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(d.value / m) * 100}%`, background: d.color ?? color }} />
          </span>
          <span className="text-right tabular-nums text-ink">{format ? format(d.value) : d.value}</span>
        </li>
      ))}
    </ul>
  )
}

/** Vertical bar chart with optional line overlay (0-100 scale) and tooltips-on-hover/focus readout. */
export function TimeBars({ labels, values, line, unit = 'mm', lineUnit = '%', color = '#1d5c97', height = 180, nullLabel = 'no data', colorFor }: {
  labels: string[]; values: (number | null)[]; line?: (number | null)[]; unit?: string; lineUnit?: string; color?: string; height?: number; nullLabel?: string; colorFor?: (v: number | null, i: number) => string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(260, Math.round(el.clientWidth))))
    ro.observe(el); setW(Math.max(260, Math.round(el.clientWidth)))
    return () => ro.disconnect()
  }, [])
  const H = height, padL = 34, padR = line ? 30 : 8, padT = 10, padB = 22
  const n = values.length
  const maxV = Math.max(1, ...values.map((v) => v ?? 0))
  const niceMax = maxV <= 1 ? 1 : maxV <= 2 ? 2 : maxV <= 5 ? 5 : Math.ceil(maxV / 5) * 5
  const iw = W - padL - padR, ih = H - padT - padB
  const bw = n ? iw / n : 0
  const y = (v: number) => padT + ih - (v / niceMax) * ih
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 44))))
  const linePts = line ? line.map((v, i) => v === null ? null : [padL + bw * i + bw / 2, padT + ih - (v / 100) * ih] as const) : []
  const segs: string[] = []
  let cur = ''
  linePts.forEach((p) => { if (!p) { if (cur) segs.push(cur); cur = ''; return } cur += `${cur ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}` })
  if (cur) segs.push(cur)
  const hv = hover !== null ? hover : null
  return (
    <div ref={box}>
      <div className="h-5 text-xs text-ink-soft tabular-nums" aria-live="polite">
        {hv !== null ? (
          <span>{labels[hv]} · {values[hv] === null ? nullLabel : `${values[hv]} ${unit}`}{line && line[hv] !== null ? ` · ${line[hv]}${lineUnit} chance` : ''}</span>
        ) : <span className="text-ink-mute">Hover or tap a bar for values</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label={`Bar chart, ${n} points, max ${maxV} ${unit}`}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={padL} x2={W - padR} y1={y(niceMax * f)} y2={y(niceMax * f)} stroke="#d3e2e5" />
            <text x={padL - 6} y={y(niceMax * f)} textAnchor="end" dominantBaseline="central" fontSize="10" fill="#6f8790">{Number((niceMax * f).toFixed(1))}</text>
            {line && <text x={W - padR + 5} y={y(niceMax * f)} dominantBaseline="central" fontSize="10" fill="#d98a1b">{Math.round(f * 100)}</text>}
          </g>
        ))}
        {values.map((v, i) => {
          const x = padL + bw * i + bw * 0.12
          const h = v === null ? 0 : Math.max(v > 0 ? 1.5 : 0, ih - (y(v) - padT))
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)} tabIndex={0} aria-label={`${labels[i]}: ${v === null ? nullLabel : v + ' ' + unit}`} className="outline-none">
              <rect x={padL + bw * i} y={padT} width={bw} height={ih} fill={hv === i ? '#eef5f6' : 'transparent'} />
              {v === null
                ? <rect x={x} y={padT + ih - 2} width={bw * 0.76} height={2} fill="#a3b5bb" />
                : <rect x={x} y={padT + ih - h} width={bw * 0.76} height={h} rx={1.5} fill={colorFor ? colorFor(v, i) : color} opacity={hv === null || hv === i ? 1 : 0.55} />}
              {i % step === 0 && <text x={padL + bw * i + bw / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#6f8790">{labels[i]}</text>}
            </g>
          )
        })}
        {segs.map((d, i) => <path key={i} d={d} fill="none" stroke="#d98a1b" strokeWidth="1.8" strokeLinejoin="round" />)}
      </svg>
    </div>
  )
}
