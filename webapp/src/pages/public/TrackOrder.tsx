import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { BadgeCheck, CalendarClock, CheckCircle2, Clock3, Loader2, MapPin, PackageCheck, Phone, ShieldX, Shirt, Sparkles, Truck, WashingMachine, XCircle, type LucideIcon } from 'lucide-react'
import { fetchTrack, type TrackView } from '@/lib/trackLink'

type Step = { key: string; label: string; says: string; icon: LucideIcon; color: string }
const STEPS: Step[] = [
  { key: 'BOOKED', label: 'Booked', says: 'We have received your order', icon: Shirt, color: '#6246ea' },
  { key: 'IN_PROCESS', label: 'Washing', says: 'Your clothes are being cleaned', icon: WashingMachine, color: '#0a7fd1' },
  { key: 'READY', label: 'Ready', says: 'Clean, packed and ready for you', icon: PackageCheck, color: '#12906a' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way', says: 'Our captain is bringing it to you', icon: Truck, color: '#d9790b' },
  { key: 'DELIVERED', label: 'Given', says: 'Order complete. Thank you!', icon: BadgeCheck, color: '#1a8f3c' },
]
const rank = (status: string) => status === 'PICKED_UP' ? 0 : Math.max(0, STEPS.findIndex((step) => step.key === status))
const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const dayOf = (value?: string | null) => { const date = new Date(value && value.length <= 10 ? `${value}T00:00:00` : value || ''); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
const timeOf = (value?: string) => { const date = new Date(value || ''); return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }
const qtyOf = (item: TrackView['items'][number]) => /kilo/i.test(item.unit) || item.unit === 'KILOGRAM' ? `${item.qty} kg` : `× ${item.qty}`

/** What a customer sees when they open the link from WhatsApp. No sign-in, light theme, big and colourful. */
export default function TrackOrder() {
  const { token = '' } = useParams()
  const track = useQuery({ queryKey: ['public-track', token], queryFn: () => fetchTrack(token), retry: false, refetchInterval: 60_000 })
  const shell = 'min-h-dvh bg-[#f4f2fb] font-pos text-[#17151f]'
  if (track.isLoading) return <main className={`${shell} grid place-items-center`}><Loader2 className="h-9 w-9 animate-spin text-[#6246ea]" /></main>
  if (track.isError || !track.data) {
    const gone = (track.error as { status?: number } | null)?.status === 404
    return <main className={`${shell} grid place-items-center p-6 text-center`}><div className="max-w-sm"><span className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-[#ffe5e2] text-[#b3261e]"><ShieldX className="h-10 w-10" /></span><h1 className="mt-5 font-figure text-2xl font-extrabold">{gone ? 'This link is not valid' : 'Could not load your order'}</h1><p className="mt-2 text-[#5a5668]">{gone ? 'Please check the link we sent you, or ask the store to send it again.' : 'Check your internet and try again.'}</p>{!gone ? <button type="button" onClick={() => void track.refetch()} className="mt-5 h-12 rounded-xl bg-[#6246ea] px-6 font-bold text-white">Try again</button> : null}</div></main>
  }
  const order = track.data
  const cancelled = order.status === 'CANCELLED'
  const at = rank(order.status)
  const current = STEPS[at]
  const when = (key: string) => order.events.find((event) => event.status === key || (key === 'BOOKED' && event.status === 'PICKED_UP'))?.at || (key === 'BOOKED' ? order.placedAt : '')
  const Icon = cancelled ? XCircle : current.icon
  const colour = cancelled ? '#b3261e' : current.color
  return <main className={shell}>
    <div className="mx-auto w-full max-w-xl px-4 pb-10 pt-5">
      <header className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-[#6246ea] shadow-sm"><Sparkles className="h-6 w-6" /></span><div className="min-w-0"><p className="truncate text-lg font-extrabold leading-tight">{order.store.name}</p><p className="text-[13px] text-[#5a5668]">Track your laundry order</p></div></header>

      <section className="mt-5 overflow-hidden rounded-3xl text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${colour}, ${colour}cc)` }}>
        <div className="flex items-center gap-4 p-5"><span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/20"><Icon className="h-9 w-9" strokeWidth={2.2} /></span><div className="min-w-0"><p className="text-[13px] font-semibold opacity-90">Order {order.orderNumber}</p><h1 className="font-figure text-[30px] font-extrabold leading-tight">{cancelled ? 'Cancelled' : current.label}</h1><p className="text-[15px] opacity-95">{cancelled ? 'This order was cancelled. Please contact the store.' : current.says}</p></div></div>
        {!cancelled && order.status !== 'DELIVERED' && order.expectedDeliveryDate ? <div className="flex items-center gap-2 bg-black/15 px-5 py-3 text-[15px] font-semibold"><CalendarClock className="h-5 w-5" />Expected by {dayOf(order.expectedDeliveryDate)}</div> : null}
      </section>

      <section aria-label="Order progress" className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-extrabold">What has happened</h2>
        <ol>{STEPS.map((step, index) => {
          const done = !cancelled && index <= at; const now = !cancelled && index === at; const time = done ? when(step.key) : ''
          return <li key={step.key} className="flex gap-4">
            <span className="flex flex-col items-center"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ background: done ? step.color : '#e9e6f2', color: done ? '#fff' : '#9a95ab', boxShadow: now ? `0 0 0 5px ${step.color}33` : undefined }}>{done && !now ? <CheckCircle2 className="h-6 w-6" /> : <step.icon className="h-6 w-6" />}</span>{index < STEPS.length - 1 ? <span className="my-1 w-1 flex-1 rounded-full" style={{ background: !cancelled && index < at ? step.color : '#e9e6f2', minHeight: 18 }} /> : null}</span>
            <div className="pb-5 pt-1"><p className="text-[17px] font-extrabold leading-tight" style={{ color: done ? step.color : '#9a95ab' }}>{step.label}{now ? <span className="ml-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-bold text-white" style={{ background: step.color }}>Now</span> : null}</p><p className="text-[14px] text-[#5a5668]">{done ? (time ? timeOf(time) : step.says) : step.says}</p></div>
          </li>
        })}</ol>
        {cancelled ? <p className="flex items-center gap-2 rounded-2xl bg-[#ffe5e2] p-3 font-semibold text-[#b3261e]"><XCircle className="h-5 w-5" />Cancelled {timeOf(when('CANCELLED'))}</p> : null}
      </section>

      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#e8f3ff] text-[#0a7fd1]"><Shirt className="h-5 w-5" /></span>Your clothes</h2>
        <ul className="divide-y divide-[#eeecf5]">{order.items.map((item, index) => <li key={index} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0"><span className="block truncate font-bold">{item.name}</span><span className="block text-[13px] text-[#5a5668]">{item.serviceName}</span></span><span className="shrink-0 rounded-lg bg-[#f1eefe] px-3 py-1 font-bold text-[#4f35d2]">{qtyOf(item)}</span></li>)}</ul>
      </section>

      {!cancelled ? <section className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-3xl bg-white p-4 shadow-sm"><p className="text-[13px] text-[#5a5668]">Bill total</p><p className="font-figure text-2xl font-extrabold">{money(order.totalPaise)}</p></div>
        <div className="rounded-3xl p-4 shadow-sm" style={{ background: order.balancePaise > 0 ? '#fff4d9' : '#e6f5ee' }}><p className="text-[13px]" style={{ color: order.balancePaise > 0 ? '#7a4b00' : '#146b4f' }}>{order.balancePaise > 0 ? 'To pay' : 'Payment'}</p><p className="font-figure text-2xl font-extrabold" style={{ color: order.balancePaise > 0 ? '#7a4b00' : '#146b4f' }}>{order.balancePaise > 0 ? money(order.balancePaise) : 'Paid'}</p></div>
      </section> : null}

      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="mb-3 text-base font-extrabold">Your store</h2>
        <p className="text-lg font-bold">{order.store.name}</p>
        {order.store.address ? <p className="mt-1 flex items-start gap-2 text-[#5a5668]"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#d9790b]" />{order.store.address}</p> : null}
        {order.store.phone ? <a href={`tel:${order.store.phone}`} className="mt-4 flex h-14 items-center justify-center gap-2 rounded-2xl bg-[#12906a] text-[17px] font-bold text-white"><Phone className="h-6 w-6" />Call the store</a> : null}
      </section>
      <p className="mt-5 flex items-center justify-center gap-1.5 text-[13px] text-[#5a5668]"><Clock3 className="h-4 w-4" />Updates by itself every minute</p>
    </div>
  </main>
}
