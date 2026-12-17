import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { apiGet, operatorErrorMessage } from '@/lib/api'
import type { Overview } from '@/lib/webAdapters/overview'
import { cn, formatMoney, formatShort, localDateKey } from '@/lib/utils'

type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'custom'
const PRESETS: Array<[Exclude<Preset, 'custom'>, string]> = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', '7 days'], ['month', 'This month']]
const shift = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return localDateKey(date) }
function rangeOf(preset: Exclude<Preset, 'custom'>) {
  const today = localDateKey()
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'yesterday') return { from: shift(-1), to: shift(-1) }
  if (preset === 'week') return { from: shift(-6), to: today }
  return { from: `${today.slice(0, 8)}01`, to: today }
}
const day = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/** How the business is doing, for one period, on one screen. */
export default function LaundryOverview() {
  const [preset, setPreset] = useState<Preset>('week')
  const [range, setRange] = useState(() => rangeOf('week'))
  const [custom, setCustom] = useState({ from: shift(-29), to: localDateKey() })
  const [customOpen, setCustomOpen] = useState(false)
  const query = useQuery({ queryKey: ['laundry-overview', range], queryFn: () => apiGet<Overview>(`/laundry/overview?from=${range.from}&to=${range.to}`), placeholderData: keepPreviousData })
  const data = query.data
  const days = Math.round((Date.parse(custom.to) - Date.parse(custom.from)) / 86_400_000) + 1
  const customProblem = !custom.from || !custom.to ? 'Choose both dates.' : days < 1 ? 'The first date must be before the last.' : days > 366 ? 'Choose one year or less.' : ''
  const chart = useMemo(() => (data?.current.daily || []).map((row) => ({ ...row, label: day(row.date) })), [data])
  const choose = (next: Exclude<Preset, 'custom'>) => { setPreset(next); setRange(rangeOf(next)) }

  return <div className="flex flex-col gap-3 p-4 md:p-5 lg:h-[100dvh] lg:min-h-[640px] lg:overflow-hidden">
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5">
      <h1 className="font-figure text-[28px] font-extrabold leading-none tracking-tight">Overview</h1>
      <p className="mr-auto text-pos-copy">{range.from === range.to ? day(range.from) : `${day(range.from)} to ${day(range.to)}`}</p>
      {query.isFetching && data ? <Loader2 className="h-4 w-4 animate-spin text-pos-copy" aria-label="Updating" /> : null}
      <div role="group" aria-label="Period" className="pos-bare flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-pos-soft p-[3px]">
        {PRESETS.map(([value, label]) => <button key={value} type="button" aria-pressed={preset === value} onClick={() => choose(value)} className={cn('h-10 shrink-0 rounded-lg px-3 text-[13px] font-semibold', preset === value ? 'bg-pos-paper text-pos-link shadow-sm' : 'text-pos-copy')}>{label}</button>)}
        <Popover open={customOpen} onOpenChange={setCustomOpen}><PopoverTrigger asChild><button type="button" aria-pressed={preset === 'custom'} className={cn('h-10 shrink-0 rounded-lg px-3 text-[13px] font-semibold', preset === 'custom' ? 'bg-pos-paper text-pos-link shadow-sm' : 'text-pos-copy')}>Choose dates</button></PopoverTrigger>
          <PopoverContent align="end" className="w-[min(320px,calc(100vw-24px))] rounded-xl border-pos-line bg-pos-paper p-4 font-pos text-pos-ink shadow-2xl"><form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (customProblem) return; setRange(custom); setPreset('custom'); setCustomOpen(false) }}><div className="grid grid-cols-2 gap-2"><label className="pos-label">From<input type="date" value={custom.from} max={localDateKey()} onChange={(event) => setCustom({ ...custom, from: event.target.value })} className="pos-field px-2 text-sm font-normal" /></label><label className="pos-label">To<input type="date" value={custom.to} max={localDateKey()} onChange={(event) => setCustom({ ...custom, to: event.target.value })} className="pos-field px-2 text-sm font-normal" /></label></div>{customProblem ? <p role="alert" className="text-[13px] text-pos-danger">{customProblem}</p> : null}<button disabled={Boolean(customProblem)} className="pos-fill">Show</button></form></PopoverContent></Popover>
      </div>
    </header>

    {query.isError && !data ? <div role="alert" className="grid flex-1 place-content-center justify-items-center gap-3 py-20 text-center"><p className="font-figure text-xl font-bold">The overview could not be loaded</p><p className="text-pos-copy">{operatorErrorMessage(query.error, 'Check the internet and try again.')}</p><button type="button" onClick={() => void query.refetch()} className="pos-fill">Try again</button></div>
      : !data ? <div role="status" className="grid min-h-[50dvh] flex-1 place-items-center"><Loader2 className="h-7 w-7 animate-spin text-pos-brand" /><span className="sr-only">Opening the overview</span></div> : <>
        <section aria-label="Money" className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-xl border border-pos-line bg-pos-line sm:grid-cols-3 xl:grid-cols-6">
          <Figure label="Sales" value={data.current.sales} before={data.previous?.sales} />
          <Figure label="Received" value={data.current.collected} before={data.previous?.collected} />
          <Figure label="Expenses" value={data.current.expenses} before={data.previous?.expenses} moreIsGood={false} />
          <Figure label="Left after expenses" value={data.current.net} before={data.previous?.net} />
          <Figure label="Orders" value={data.current.orders} before={data.previous?.orders} count />
          <Link to="/laundry/orders?tab=due" className="bg-pos-paper px-4 py-2.5 hover:bg-pos-soft"><span className="block text-[13px] text-pos-copy">Still to collect</span><span className="block truncate font-figure text-2xl font-extrabold leading-snug tracking-tight">{formatMoney(data.current.due)}</span><span className="text-xs text-pos-copy">{data.current.dueOrders} {data.current.dueOrders === 1 ? 'order' : 'orders'}</span></Link>
        </section>
        <div className="grid gap-3 lg:min-h-0 lg:flex-[1.15] lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_360px]">
          <Panel title="Sales and money received" aside={<span className="flex gap-4 text-[13px] text-pos-copy"><Key className="bg-[#3048ff] dark:bg-[#7992ff]" label="Sales" /><Key className="bg-[#0b8a6a] dark:bg-[#4cc9a4]" label="Received" /></span>}>
            {chart.length > 1 ? <div className="h-[240px] px-2 pb-1 lg:h-full"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--pos-line)" vertical={false} /><XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={28} tick={{ fill: 'var(--pos-copy)', fontSize: 12 }} /><YAxis width={54} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatShort(value)} tick={{ fill: 'var(--pos-copy)', fontSize: 12 }} />
              <Tooltip cursor={{ stroke: 'var(--pos-field)' }} content={({ active, payload }) => { const row = payload?.[0]?.payload as (typeof chart)[number] | undefined; return active && row ? <div className="rounded-lg border border-pos-line bg-pos-paper px-3 py-2 text-[13px] shadow-xl"><p className="font-semibold">{row.label}</p><p className="flex justify-between gap-5">Sales<strong>{formatMoney(row.sales)}</strong></p><p className="flex justify-between gap-5">Received<strong>{formatMoney(row.collected)}</strong></p><p className="flex justify-between gap-5">Expenses<strong>{formatMoney(row.expenses)}</strong></p></div> : null }} />
              <Area type="monotone" dataKey="sales" stroke="#3048ff" strokeWidth={2.5} fill="#3048ff" fillOpacity={0.09} isAnimationActive={false} dot={chart.length < 15 ? { r: 3, fill: '#3048ff', strokeWidth: 0 } : false} />
              <Area type="monotone" dataKey="collected" stroke="#0b8a6a" strokeWidth={2.5} fill="none" isAnimationActive={false} dot={chart.length < 15 ? { r: 3, fill: '#0b8a6a', strokeWidth: 0 } : false} /></AreaChart></ResponsiveContainer></div>
              : <div className="grid h-full min-h-[150px] grid-cols-2 place-items-center px-6"><Big label="Sales" value={formatMoney(data.current.sales)} /><Big label="Received" value={formatMoney(data.current.collected)} /></div>}
          </Panel>
          <div className="grid gap-3 sm:grid-cols-2 lg:min-h-0 lg:grid-cols-1">
            <Panel title="How customers paid"><Bars rows={data.current.payments.map((row) => ({ name: row.mode, amount: row.amount }))} empty="No payments in this period." /></Panel>
            <Panel title="Where these orders are"><div className="grid h-full grid-cols-4 content-center gap-1 px-3 py-3 text-center">{([['Booked', data.current.status.booked], ['Washing', data.current.status.washing], ['Ready', data.current.status.ready], ['Given', data.current.status.delivered]] as const).map(([label, count]) => <div key={label}><p className="font-figure text-2xl font-extrabold leading-tight">{count}</p><p className="text-[13px] text-pos-copy">{label}</p></div>)}</div></Panel>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-3 lg:min-h-0 lg:flex-1">
          <Panel title="Top garments"><Bars rows={data.current.garments.map((row) => ({ name: row.name, amount: row.amount, note: `${Number(row.quantity.toFixed(1))}` }))} empty="No garments in this period." /></Panel>
          <Panel title="Services"><Bars rows={data.services.map((row) => ({ name: row.name, amount: row.amount }))} empty="No services in this period." /></Panel>
          <Panel title="Best customers" aside={<span className="text-[13px] text-pos-copy">{data.customers.repeat} of {data.customers.total} came again</span>}>
            {data.customers.top.length ? <ol>{data.customers.top.map((row) => <li key={row.id || row.phone}><Link to={row.id ? `/laundry/customers/${row.id}` : '/laundry/customers'} className="flex min-h-9 items-center gap-3 px-4 py-1 hover:bg-pos-soft"><span className="min-w-0 flex-1 truncate font-medium">{row.name || row.phone}</span><span className="text-[13px] text-pos-copy">{row.orders} {row.orders === 1 ? 'order' : 'orders'}</span><strong className="w-[76px] text-right tabular-nums">{formatMoney(row.amount)}</strong></Link></li>)}</ol> : <Empty text="No customers in this period." />}
          </Panel>
        </div>
        {data.partial ? <p className="shrink-0 text-[13px] text-pos-copy">This period has a lot of orders. Services and customers show the newest ones; the money above is complete.</p> : null}
      </>}
  </div>
}

function Figure({ label, value, before, count, moreIsGood = true }: { label: string; value: number; before?: number; count?: boolean; moreIsGood?: boolean }) {
  const change = before ? Math.round((value - before) / Math.abs(before) * 100) : null
  const good = change !== null && (change >= 0) === moreIsGood
  return <div className="bg-pos-paper px-4 py-2.5"><p className="text-[13px] text-pos-copy">{label}</p><p className="truncate font-figure text-2xl font-extrabold leading-snug tracking-tight">{count ? value : formatMoney(value)}</p>
    <p className="text-xs text-pos-copy">{change === null ? 'No earlier figure' : change === 0 ? 'Same as before' : <><span className={cn('inline-flex items-center gap-0.5 font-semibold', good ? 'text-pos-good' : 'text-pos-danger')}>{change > 0 ? <ArrowUp className="h-3 w-3" strokeWidth={3} /> : <ArrowDown className="h-3 w-3" strokeWidth={3} />}{Math.abs(change) > 999 ? '999+' : Math.abs(change)}%</span> from before</>}</p></div>
}
function Panel({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return <section aria-label={title} className="flex min-w-0 flex-col rounded-xl border border-pos-line lg:min-h-0"><div className="flex min-h-11 shrink-0 items-center justify-between gap-3 px-4 pt-1"><h2 className="text-[15px] font-bold">{title}</h2>{aside}</div><div className="pos-scroll min-h-0 flex-1 pb-2 lg:overflow-y-auto">{children}</div></section>
}
const Key = ({ className, label }: { className: string; label: string }) => <span className="inline-flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-sm', className)} />{label}</span>
const Big = ({ label, value }: { label: string; value: string }) => <div className="text-center"><p className="font-figure text-[40px] font-extrabold leading-none tracking-tight">{value}</p><p className="mt-1.5 text-pos-copy">{label}</p></div>
const Empty = ({ text }: { text: string }) => <p className="grid min-h-[90px] place-items-center px-4 text-center text-pos-copy">{text}</p>
function Bars({ rows, empty }: { rows: Array<{ name: string; amount: number; note?: string }>; empty: string }) {
  if (!rows.length) return <Empty text={empty} />
  const top = Math.max(...rows.map((row) => row.amount), 1)
  return <ol className="px-4">{rows.slice(0, 8).map((row) => <li key={row.name} className="py-1"><span className="flex items-baseline gap-2 leading-tight"><span className="min-w-0 truncate font-medium">{row.name}</span>{row.note ? <span className="shrink-0 text-[13px] text-pos-copy">× {row.note}</span> : null}<strong className="ml-auto shrink-0 tabular-nums">{formatMoney(row.amount)}</strong></span><span className="mt-1 block h-1.5 rounded-full bg-pos-soft"><span className="block h-full rounded-full bg-pos-brand" style={{ width: `${Math.max(2, row.amount / top * 100)}%` }} /></span></li>)}</ol>
}
