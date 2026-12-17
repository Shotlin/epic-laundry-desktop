import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Loader2, Printer, ReceiptText, ScanLine, Shirt } from 'lucide-react'
import { ShotlinCharacter, ShotlinLogo } from '@/components/brand/Shotlin'
import { cn } from '@/lib/utils'

const CODE_LENGTH = 6
const RESEND_AFTER = 30
const spaced = (phone: string) => `${phone.slice(0, 5)} ${phone.slice(5)}`

/** Sign in with the shop's phone number, then the code from the SMS. Each step is one field; the full code signs in by itself. */
export default function PhoneLogin({ phone, setPhone, otp, setOtp, otpSent, devOtp, error, saving, onSubmit, onResend, onChangeNumber, onOpenDemo }: {
  phone: string; setPhone: (value: string) => void; otp: string; setOtp: (value: string) => void; otpSent: boolean; devOtp: string
  error: string; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onResend: () => Promise<void>; onChangeNumber: () => void; onOpenDemo?: () => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const tried = useRef('')
  const [wait, setWait] = useState(RESEND_AFTER)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!otpSent) return
    setWait(RESEND_AFTER); tried.current = ''
    const timer = window.setInterval(() => setWait((left) => Math.max(0, left - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [otpSent])
  useEffect(() => {
    // Once per code: a wrong code waits for the person to change it, so it is never sent twice.
    if (!otpSent || saving || otp.length !== CODE_LENGTH || tried.current === otp) return
    tried.current = otp
    form.current?.requestSubmit()
  }, [otp, otpSent, saving])

  return <main className="grid min-h-[100dvh] bg-pos-paper font-pos text-pos-ink lg:grid-cols-[minmax(440px,1fr)_1.25fr]">
    <div className="flex flex-col px-5 py-6 sm:px-10">
      <ShotlinLogo size="md" />
      <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-10">
        <form ref={form} onSubmit={onSubmit} className="flex flex-col gap-5">
          {!otpSent ? <>
            <h1 className="font-figure text-[34px] font-extrabold leading-[1.1] tracking-tight">Open your shop</h1>
            <label className="pos-label text-sm">Shop phone number
              <span className="flex h-[60px] items-center rounded-xl border-2 border-pos-field bg-pos-paper focus-within:border-pos-brand"><span className="border-r border-pos-line px-4 text-xl font-semibold text-pos-copy">+91</span>
                <input type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[0-9]{10}" title="10-digit mobile number" required autoFocus disabled={saving} value={phone} onChange={(event) => { const digits = event.target.value.replace(/\D/g, ''); setPhone((digits.length > 10 ? digits.replace(/^(91|0)/, '') : digits).slice(0, 10)) }} placeholder="98765 43210" className="h-full w-full min-w-0 rounded-r-xl bg-transparent px-4 text-[22px] font-semibold tabular-nums tracking-wide outline-none placeholder:font-normal placeholder:text-pos-field" /></span></label>
            {error ? <p role="alert" className="text-sm text-pos-danger">{error}</p> : null}
            <button disabled={saving || phone.length !== 10} className="pos-main h-[58px] w-full text-[17px]">{saving ? <><Loader2 className="h-5 w-5 animate-spin" />Sending the code…</> : <>Get the code<ArrowRight className="h-5 w-5" /></>}</button>
            <p className="text-sm leading-6 text-pos-copy">Use the number you use in the LNDRY Partner app. Owners and staff can sign in here.</p>
          </> : <>
            <button type="button" disabled={saving} onClick={onChangeNumber} className="-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-sm font-semibold text-pos-link hover:bg-pos-wash"><ArrowLeft className="h-4 w-4" />Change number</button>
            <div><h1 className="font-figure text-[34px] font-extrabold leading-[1.1] tracking-tight">Enter the code</h1><p className="mt-2 text-base text-pos-copy">Sent by SMS to <strong className="whitespace-nowrap font-semibold tabular-nums text-pos-ink">+91 {spaced(phone)}</strong></p></div>
            <div className="relative">
              <input aria-label="6-digit code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus disabled={saving} value={otp} maxLength={CODE_LENGTH + 4} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))} className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0" />
              <div aria-hidden="true" className="grid grid-cols-6 gap-2 sm:gap-2.5">{Array.from({ length: CODE_LENGTH }, (_, index) => <span key={index} className={cn('grid h-[60px] place-items-center rounded-xl border-2 font-figure text-[28px] font-bold transition-colors', error ? 'border-pos-danger' : focused && index === Math.min(otp.length, CODE_LENGTH - 1) ? 'border-pos-brand bg-pos-wash' : otp[index] ? 'border-pos-ink' : 'border-pos-field')}>{otp[index] || ''}</span>)}</div>
            </div>
            {devOtp ? <p className="rounded-lg bg-pos-warnwash px-3 py-2 text-sm text-pos-warn">Test code: <strong>{devOtp}</strong></p> : null}
            {error ? <p role="alert" className="text-sm text-pos-danger">{error}</p> : null}
            <button disabled={saving || otp.length !== CODE_LENGTH} className="pos-main h-[58px] w-full text-[17px]">{saving ? <><Loader2 className="h-5 w-5 animate-spin" />Opening your shop…</> : 'Sign in'}</button>
            <p className="text-sm text-pos-copy">{wait > 0 ? <>Send again in <span className="tabular-nums">{wait}</span> seconds</> : <button type="button" disabled={saving} onClick={() => { setWait(RESEND_AFTER); setOtp(''); tried.current = ''; void onResend() }} className="h-11 font-semibold text-pos-link underline-offset-2 hover:underline">Send the code again</button>}</p>
          </>}
        </form>
        <p className="mt-8 text-xs text-pos-copy">A product of <a href="https://shotlin.in" target="_blank" rel="noreferrer" className="font-bold text-pos-link hover:underline">Shotlin</a> · shotlin.in</p>
        {onOpenDemo ? <button type="button" disabled={saving} onClick={onOpenDemo} className="mt-6 h-11 w-fit text-sm font-semibold text-pos-link">Open the demo workspace</button> : null}
      </div>
    </div>
    <div aria-hidden="true" className="relative hidden overflow-hidden bg-[#3048ff] lg:block">
      <div className="absolute inset-0 opacity-[.16]" style={{ backgroundImage: 'radial-gradient(#fff 1.4px, transparent 1.4px)', backgroundSize: '26px 26px' }} />
      <div className="absolute -right-24 -top-24 h-[360px] w-[360px] rounded-full bg-[#ff6a1a]" />
      <div className="absolute -bottom-32 -left-20 h-[320px] w-[320px] rounded-full bg-[#2236d6]" />
      <div className="relative flex h-full flex-col justify-between px-12 pb-10 pt-[9vh]">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-[#0e0d0c] bg-white px-3.5 py-1.5 text-[12px] font-extrabold uppercase tracking-[.14em] text-[#0e0d0c] shadow-[3px_3px_0_#0e0d0c]">Shotlin Laundry POS</span>
          <p className="mt-6 font-figure text-[clamp(36px,3.6vw,56px)] font-extrabold leading-[1.04] tracking-tight text-white">Bill, tag and track<br />every garment.</p>
          <p className="mt-4 max-w-[430px] text-[17px] leading-7 text-white/85">One counter for booking, tags, payments and delivery. Built by Shotlin for busy laundry shops.</p>
        </div>
        <div className="grid grid-cols-[auto_1fr] items-end gap-8">
          <ShotlinCharacter className="scale-[1.15]" />
          <div className="mb-6 grid max-w-[420px] grid-cols-2 gap-3">
            {[[Shirt, 'Book orders', '#ff6a1a'], [ScanLine, 'Scan tags', '#0e0d0c'], [Printer, 'Print labels', '#2236d6'], [ReceiptText, 'Take payment', '#12906a']].map(([Icon, label, color]) => { const I = Icon as typeof Shirt; return <span key={label as string} className="flex items-center gap-3 rounded-[12px] border-2 border-[#0e0d0c] bg-white px-3 py-3 text-[15px] font-bold text-[#0e0d0c] shadow-[4px_4px_0_#0e0d0c]"><span className="grid h-9 w-9 place-items-center rounded-[9px] text-white" style={{ background: color as string }}><I className="h-5 w-5" /></span>{label as string}</span> })}
          </div>
        </div>
      </div>
    </div>
  </main>
}
