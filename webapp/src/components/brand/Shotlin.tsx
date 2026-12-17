import { useId } from 'react'
import { cn } from '@/lib/utils'

/** The Shotlin Laundry POS mark: a blue tile, a washer door, an orange wave of water inside it. */
export function ShotlinMark({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, '')
  return <svg viewBox="0 0 128 128" className={cn('h-9 w-9 shrink-0', className)} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    <defs>
      <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4F66FF" /><stop offset="1" stopColor="#2238E6" /></linearGradient>
      <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FF9248" /><stop offset="1" stopColor="#FF5A0F" /></linearGradient>
      <clipPath id={`${id}c`}><circle cx="64" cy="66" r="29" /></clipPath>
    </defs>
    <rect x="3" y="3" width="122" height="122" rx="32" fill={`url(#${id}t)`} stroke="#0E0D0C" strokeWidth="4" />
    <circle cx="64" cy="66" r="40" fill="#fff" stroke="#0E0D0C" strokeWidth="4" />
    <circle cx="64" cy="66" r="29" fill="#15227F" />
    <g clipPath={`url(#${id}c)`}>
      <path d="M26 68C40 52 54 54 64 66S88 80 102 62V100H26Z" fill={`url(#${id}w)`} />
      <path d="M26 68C40 52 54 54 64 66S88 80 102 62" fill="none" stroke="#FFD2B0" strokeWidth="3" strokeLinecap="round" />
    </g>
    <circle cx="54" cy="52" r="4" fill="#fff" opacity=".85" /><circle cx="72" cy="46" r="2.6" fill="#fff" opacity=".7" />
    <circle cx="98" cy="28" r="7" fill="#FF6A1A" stroke="#0E0D0C" strokeWidth="3" />
  </svg>
}

/** Mark plus the name: "Shotlin" with "Laundry POS" under it. */
export function ShotlinLogo({ className, markClass, size = 'md' }: { className?: string; markClass?: string; size?: 'sm' | 'md' | 'lg' }) {
  const scale = { sm: ['h-8 w-8', 'text-[17px]', 'text-[9.5px]'], md: ['h-11 w-11', 'text-[22px]', 'text-[11px]'], lg: ['h-14 w-14', 'text-[28px]', 'text-[12.5px]'] }[size]
  return <span className={cn('inline-flex items-center gap-2.5', className)}>
    <ShotlinMark className={cn(scale[0], markClass)} />
    <span className="flex flex-col leading-none"><span className={cn('font-figure font-extrabold tracking-tight text-pos-ink', scale[1])}>shotlin<span className="text-[#FF6A1A]">.</span></span><span className={cn('mt-1 font-bold uppercase tracking-[.2em] text-pos-link', scale[2])}>Laundry POS</span></span>
  </span>
}

/** The 3D-style washing-machine character (bobs, blinks, water spins in the door). */
export function ShotlinCharacter({ className }: { className?: string }) {
  return <div className={cn('flex flex-col items-center gap-4', className)}>
    <div className="sl-bob relative">
        <span className="sl-bubble left-[-14px] top-3 h-3 w-3" style={{ animationDelay: '0s' }} /><span className="sl-bubble right-[-10px] top-0 h-4 w-4" style={{ animationDelay: '.6s' }} /><span className="sl-bubble right-[-22px] top-10 h-2.5 w-2.5" style={{ animationDelay: '1.1s' }} />
        <svg viewBox="0 0 160 170" className="h-[150px] w-[140px]" aria-hidden="true">
          <defs>
            <linearGradient id="slb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6F82FF" /><stop offset=".55" stopColor="#3048FF" /><stop offset="1" stopColor="#1C2FC2" /></linearGradient>
            <radialGradient id="slg" cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#6F86FF" /><stop offset="1" stopColor="#101A66" /></radialGradient>
            <linearGradient id="slw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFA05C" /><stop offset="1" stopColor="#FF5A0F" /></linearGradient>
            <clipPath id="slc"><circle cx="80" cy="96" r="38" /></clipPath>
          </defs>
          <rect x="30" y="152" width="22" height="12" rx="6" fill="#0E0D0C" /><rect x="108" y="152" width="22" height="12" rx="6" fill="#0E0D0C" />
          <rect x="14" y="10" width="132" height="148" rx="30" fill="url(#slb)" stroke="#0E0D0C" strokeWidth="5" />
          <path d="M26 40c0-14 10-22 24-22h40" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="5" strokeLinecap="round" />
          <circle cx="42" cy="36" r="6" fill="#FF6A1A" stroke="#0E0D0C" strokeWidth="3" /><circle cx="60" cy="36" r="6" fill="#fff" stroke="#0E0D0C" strokeWidth="3" /><rect x="96" y="30" width="38" height="12" rx="6" fill="#0E0D0C" opacity=".85" />
          <circle cx="80" cy="96" r="48" fill="#fff" stroke="#0E0D0C" strokeWidth="5" />
          <circle cx="80" cy="96" r="38" fill="url(#slg)" />
          <g clipPath="url(#slc)"><g className="sl-spin"><path d="M30 98C48 76 64 80 80 96S112 114 130 90V150H30Z" fill="url(#slw)" /><path d="M30 98C48 76 64 80 80 96S112 114 130 90" fill="none" stroke="#FFD9BD" strokeWidth="4" strokeLinecap="round" /></g></g>
          <g className="sl-blink" style={{ transformOrigin: '80px 88px' }}><ellipse cx="67" cy="88" rx="5" ry="6.5" fill="#fff" /><ellipse cx="93" cy="88" rx="5" ry="6.5" fill="#fff" /><circle cx="68.5" cy="89" r="2.6" fill="#0E0D0C" /><circle cx="94.5" cy="89" r="2.6" fill="#0E0D0C" /></g>
          <path d="M71 103q9 8 18 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
          <circle cx="56" cy="100" r="5" fill="#FF8A4D" opacity=".75" /><circle cx="104" cy="100" r="5" fill="#FF8A4D" opacity=".75" />
          <path d="M52 68c6-9 16-13 26-13" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </div>
    <div className="sl-shadow h-2.5 w-24 rounded-full bg-[#0E0D0C]/15" />
  </div>
}

/** Loading screen: the character plus a short line while the app opens. */
export function ShotlinLoader({ label = 'Opening your shop…', className }: { label?: string; className?: string }) {
  return <div role="status" aria-live="polite" className={cn('grid place-items-center', className)}>
    <div className="flex flex-col items-center gap-3">
      <ShotlinCharacter />
      <p className="font-figure text-[15px] font-bold text-pos-ink">{label}</p>
    </div>
  </div>
}
