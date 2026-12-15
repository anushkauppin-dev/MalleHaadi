import type { Legend } from '../map/registry'

export default function Swatch({ color, shape = 'square' }: Pick<Legend, 'color' | 'shape'>) {
  const box = 'inline-block shrink-0'
  switch (shape) {
    case 'line': return <span className={`${box} h-[4px] w-5 rounded-full`} style={{ background: color }} aria-hidden />
    case 'dash': return <span className={`${box} h-[4px] w-5`} style={{ background: `repeating-linear-gradient(90deg, ${color} 0 6px, transparent 6px 9px)` }} aria-hidden />
    case 'hatch': return <span className={`${box} h-3.5 w-5 rounded-[3px] ring-1 ring-inset ring-line`} style={{ background: `repeating-linear-gradient(135deg, ${color} 0 2px, #eef2f3 2px 5px)` }} aria-hidden />
    case 'dot': return <span className={`${box} h-3 w-3 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(11,59,71,.2)]`} style={{ background: color }} aria-hidden />
    case 'ring': return <span className={`${box} grid h-4 w-4 place-items-center rounded-full border-[1.5px] border-dashed`} style={{ borderColor: color }} aria-hidden><span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /></span>
    case 'pin': return <svg className={box} width="13" height="17" viewBox="0 0 30 38" aria-hidden><path d="M15 36S28 23 28 14A13 13 0 0 0 2 14c0 9 13 22 13 22z" fill={color} /></svg>
    case 'arch': case 'archOutline': return (
      <svg className={box} width="17" height="17" viewBox="0 0 28 28" aria-hidden>
        <rect x="2" y="2" width="24" height="24" rx="7" fill={shape === 'arch' ? color : '#fff'} stroke={color} strokeWidth="2" />
        <path d="M8 20v-5a6 6 0 0 1 12 0v5" fill="none" stroke={shape === 'arch' ? '#fff' : color} strokeWidth="2.2" strokeLinecap="round" />
      </svg>)
    case 'block': return (
      <svg className={box} width="18" height="17" viewBox="0 0 18 17" aria-hidden>
        <path d="M2 6l7-4 7 4v7l-7 3-7-3z" fill={color} /><path d="M2 6l7 3 7-3M9 9v7" fill="none" stroke="#fff" strokeWidth="1" opacity=".8" /><path d="M2 6l7-4 7 4v7l-7 3-7-3z" fill="none" stroke="#6f8790" strokeOpacity=".45" />
      </svg>)
    default: return <span className={`${box} h-3.5 w-5 rounded-[3px] ring-1 ring-inset ring-ink/10`} style={{ background: color }} aria-hidden />
  }
}
