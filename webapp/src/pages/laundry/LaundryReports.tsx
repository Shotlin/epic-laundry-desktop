import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, BarChart3, CalendarDays, CircleDollarSign, Download, Loader2, Printer, RefreshCw, Scissors, ShieldCheck, Shirt, Users, WalletCards } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPost } from '@/lib/api'
import { formatINR } from '@/lib/utils'
import VisualEmptyState from '@/components/laundry/VisualEmptyState'
import VisualLoadingState from '@/components/laundry/VisualLoadingState'
import ReportDateFilter from '@/components/laundry/ReportDateFilter'
import ReportChartPeriod, { type ChartDateRange } from '@/components/laundry/ReportChartPeriod'

type TrendPoint = { date: string; orders: number; orderValue: number; collected: number; expenses: number }
type RankedItem = { name: string; quantity: number; amount: number }
type Reports = {
  summary: { orderValue: number; collected: number; outstanding: number; expenses: number; operatingCash: number; orders: number; customers: number }
  stateBreakdown: Array<{ state: string; count: number; amount: number }>
  paymentBreakdown: Array<{ paymentMode: string; count: number; amount: number }>
  trend: TrendPoint[]
  fulfillmentBreakdown: Array<{ mode: string; count: number; amount: number }>
  topGarments: RankedItem[]
  topServices: RankedItem[]
}
type Reconciliation = { status: string; totals: { invoice: number; collected: number; outstanding: number; expenses: number; canonicalNet?: number }; journals: { balanced: boolean }; checks: { issueCount: number; passed: boolean }; issues: Array<{ code: string; entity: string; id: string; message: string }>; cash?: { closedShiftCount: number; normalizedCloseCount: number; missingSnapshotCount: number; totals: { opening: number; collections: number; expenses: number; refunds: number; expected: number; counted: number; variance: number } } }
type FinancialEntry = { id: string; kind: string; sourceEntity: string; sourceId: string; direction: 'IN' | 'OUT'; amountPaise: number; occurredAt: string; actor: string }
type SavedReportView = { id: string; name: string; kind: string; from: string | null; to: string | null; search: string; shared: boolean; owner: string }

export default function LaundryReports() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [chartRange, setChartRange] = useState<ChartDateRange>(() => {
    const end = new Date()
    const start = new Date(end)
    start.setDate(start.getDate() - 6)
    return { from: localDateKey(start), to: localDateKey(end) }
  })
  const report = useQuery({ queryKey: ['laundry-reports', from, to], queryFn: () => apiGet<Reports>(`/laundry/reports?${from ? `from=${from}&` : ''}${to ? `to=${to}` : ''}`) })
  const chartReport = useQuery({ queryKey: ['laundry-report-chart', chartRange.from, chartRange.to], queryFn: () => apiGet<Reports>(`/laundry/reports?from=${chartRange.from}&to=${chartRange.to}`) })
  const reconciliation = useQuery({ queryKey: ['laundry-reconciliation'], queryFn: () => apiGet<Reconciliation>('/laundry/reconciliation') })
  const financialEntries = useQuery({ queryKey: ['laundry-financial-entries'], queryFn: () => apiGet<FinancialEntry[]>('/laundry/financial-entries') })
  const data = report.data

  if (report.isLoading) return <VisualLoadingState title="Preparing reports" detail="Reading bounded, store-scoped records for the selected reporting period." />
  if (report.isError || !data) return <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">Reports could not be loaded.</div>

  const chartPoints = chartReport.data?.trend || []
  const maxChartTrend = Math.max(...chartPoints.map((point) => Math.max(point.orderValue, point.collected)), 1)
  const maxFulfilment = Math.max(...data.fulfillmentBreakdown.map((row) => row.count), 1)
  const maxGarment = Math.max(...data.topGarments.map((row) => row.amount), 1)

  return (
    <div className="report-print-page min-w-0 animate-in fade-in slide-in-from-bottom-2 space-y-6 duration-500">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div><h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">Reports</h1><p className="mt-1 text-sm text-pos-copy">Collections, order value, payments, and posted store expenses.</p><p className="report-print-summary">Report period: {from || 'All dates'}{to ? ` to ${to}` : ''}</p></div>
        <div className="report-print-toolbar flex flex-wrap items-end gap-2">
          <ReportDateFilter from={from} to={to} onApply={({ from: nextFrom, to: nextTo }) => { setFrom(nextFrom); setTo(nextTo) }} onReset={() => { setFrom(''); setTo('') }} />
          <button type="button" onClick={() => window.print()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-pos-line bg-pos-paper px-3 text-xs font-bold text-pos-ink"><Printer className="h-3.5 w-3.5" />Print / PDF</button>
          <button type="button" onClick={() => void exportReport(data)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-pos-brand px-3 text-xs font-bold text-white"><Download className="h-3.5 w-3.5" />Excel</button>
        </div>
      </div>

      <SavedReportViews from={from} to={to} />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Order value" value={formatINR(data.summary.orderValue)} icon={BarChart3} hint={`${data.summary.orders} orders in range`} />
        <Metric label="Collected" value={formatINR(data.summary.collected)} icon={CircleDollarSign} hint={`${formatINR(data.summary.outstanding)} outstanding`} />
        <Metric label="Store expenses" value={formatINR(data.summary.expenses)} icon={WalletCards} hint="Posted operating costs" />
        <Metric label="Operating cash" value={formatINR(data.summary.operatingCash)} icon={Users} hint={`${data.summary.customers} customers served`} />
      </section>

      <section className={`rounded-xl border p-5 md:p-6 ${reconciliation.data?.checks.passed ? 'border-pos-line bg-pos-paper' : 'border-pos-line bg-pos-warnwash'}`}><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div className="flex items-start gap-3"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${reconciliation.data?.checks.passed ? 'bg-pos-wash text-pos-ink' : 'bg-pos-warnwash text-pos-warn'}`}>{reconciliation.data?.checks.passed ? <ShieldCheck className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}</span><div><h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">{reconciliation.isLoading ? 'Checking reconciliation…' : reconciliation.data?.status || 'Unavailable'}</h2><p className="mt-1 text-sm text-pos-copy">Invoices, collections, expenses, and posted journals are compared in paise. Exceptions stay visible for controlled correction.</p></div></div>{reconciliation.data ? <div className="grid grid-cols-2 gap-x-7 gap-y-2 text-sm sm:grid-cols-5"><Mini label="Invoices" value={formatINR(reconciliation.data.totals.invoice)} /><Mini label="Collected" value={formatINR(reconciliation.data.totals.collected)} /><Mini label="Outstanding" value={formatINR(reconciliation.data.totals.outstanding)} /><Mini label="Canonical net" value={formatINR(reconciliation.data.totals.canonicalNet || 0)} /><Mini label="Exceptions" value={String(reconciliation.data.checks.issueCount)} /></div> : null}</div>{reconciliation.data?.issues.length ? <div className="mt-4 space-y-2">{reconciliation.data.issues.slice(0, 3).map((issue) => <p key={`${issue.code}-${issue.id}`} className="rounded-lg bg-white/70 px-3 py-2 text-xs text-pos-warn"><strong>{issue.code}</strong> · {issue.message}</p>)}</div> : null}<div className="mt-4 flex items-center gap-2 text-xs font-semibold text-pos-copy"><CircleDollarSign className="h-4 w-4 text-pos-link" />{financialEntries.isLoading ? 'Loading canonical entries…' : `${financialEntries.data?.length || 0} immutable paise entries linked to source documents`}</div></section>

      {reconciliation.data?.cash ? <section className="rounded-xl border border-pos-line bg-pos-paper p-5 md:p-6"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">Cash drawer snapshots</h2><p className="mt-1 text-sm text-pos-copy">Immutable paise close totals remain available for audit and reconciliation.</p></div><div className="grid grid-cols-2 gap-x-7 gap-y-2 text-sm sm:grid-cols-4"><Mini label="Closed shifts" value={String(reconciliation.data.cash.closedShiftCount)} /><Mini label="Snapshots" value={String(reconciliation.data.cash.normalizedCloseCount)} /><Mini label="Expected" value={formatINR(reconciliation.data.cash.totals.expected)} /><Mini label="Variance" value={formatINR(reconciliation.data.cash.totals.variance)} /></div></div>{reconciliation.data.cash.missingSnapshotCount ? <p className="mt-4 rounded-lg bg-pos-warnwash px-3 py-2 text-xs font-semibold text-pos-warn">{reconciliation.data.cash.missingSnapshotCount} closed shift(s) still need a normalized snapshot.</p> : <p className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-pos-link"><ShieldCheck className="h-4 w-4" />Every closed shift has a normalized close snapshot.</p>}</section> : null}

      <section className="grid min-w-0 gap-5 xl:grid-cols-[1.4fr_.8fr]">
        <div className="min-w-0 rounded-xl border border-pos-line bg-pos-paper p-5 md:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">Revenue & collection</h2></div><div className="flex flex-wrap items-center gap-3"><ReportChartPeriod onChange={setChartRange} /><span className="inline-flex items-center gap-1.5 rounded-full bg-pos-wash px-2.5 py-1 text-xs font-bold text-pos-link"><CalendarDays className="h-3.5 w-3.5" />{rangeLabel(chartPoints)}</span></div></div>
          {chartReport.isError ? <p role="status" className="mt-5 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">Chart data could not be loaded. Refresh the page to retry.</p> : chartReport.isLoading ? <div className="mt-6 grid h-48 place-items-center rounded-xl bg-pos-paper text-xs text-pos-copy">Loading chart…</div> : chartPoints.length ? <div className="mt-6 overflow-x-auto pb-2"><div className="min-w-[540px] border-b border-pos-line" style={{ minWidth: `${Math.max(540, chartPoints.length * 34)}px` }}><div className="flex h-48 items-end gap-2 sm:gap-3" role="img" aria-label={`Daily order value and collection chart, ${chartRange.from} to ${chartRange.to}`}>
            {chartPoints.map((point) => <div key={point.date} className="group flex h-full min-w-0 flex-1 items-end justify-center gap-1" title={`${point.date}: ${formatINR(point.orderValue)} order value, ${formatINR(point.collected)} collected`}><div className="w-2.5 rounded-t-md bg-pos-brand transition-all group-hover:bg-pos-brand sm:w-4" style={{ height: `${Math.max(4, point.orderValue / maxChartTrend * 100)}%` }} /><div className="w-2.5 rounded-t-md bg-pos-brand transition-all group-hover:bg-pos-brand sm:w-4" style={{ height: `${Math.max(4, point.collected / maxChartTrend * 100)}%` }} /></div>)}
          </div><div className="mt-2 grid gap-2 text-center text-xs font-semibold text-pos-copy" style={{ gridTemplateColumns: `repeat(${chartPoints.length}, minmax(22px, 1fr))` }}>{chartPoints.map((point) => <span key={point.date}>{shortDate(point.date)}</span>)}</div></div></div> : <div className="mt-6 grid h-48 place-items-center rounded-xl bg-pos-paper text-center text-xs text-pos-copy">No chart data in this date range.</div>}
          <div className="mt-4 flex flex-wrap gap-4 text-xs font-semibold text-pos-copy"><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-pos-brand" />Order value</span><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-pos-brand" />Collected</span></div>
        </div>
        <div className="min-w-0 rounded-xl border border-pos-line bg-pos-paper p-5 md:p-6"><h2 className="mt-1 text-lg text-pos-ink font-figure font-bold">How orders leave</h2><div className="mt-6 space-y-4">{data.fulfillmentBreakdown.length ? data.fulfillmentBreakdown.map((row) => <div key={row.mode}><div className="flex justify-between gap-3 text-sm"><span className="font-semibold text-pos-ink">{row.mode}</span><span className="font-bold tabular-nums text-pos-ink">{row.count}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-pos-soft"><div className="h-full rounded-full bg-pos-brand" style={{ width: `${row.count / maxFulfilment * 100}%` }} /></div><p className="mt-1 text-xs text-pos-copy">{formatINR(row.amount)} order value</p></div>) : <p className="py-10 text-center text-sm text-pos-copy">No fulfilment data in this range.</p>}</div></div>
      </section>

      <section className="grid gap-5 xl:grid-cols-2"><Breakdown title="Order lifecycle" headers={['State', 'Orders', 'Value']} rows={data.stateBreakdown.map((row) => [row.state, String(row.count), formatINR(row.amount)])} /><Breakdown title="Payment mix" headers={['Method', 'Orders', 'Value']} rows={data.paymentBreakdown.map((row) => [row.paymentMode, String(row.count), formatINR(row.amount)])} /></section>

      <section className="grid gap-5 xl:grid-cols-2"><Ranking title="Top garments" icon={Shirt} rows={data.topGarments} max={maxGarment} /><Ranking title="Top services" icon={Scissors} rows={data.topServices} max={Math.max(...data.topServices.map((row) => row.amount), 1)} /></section>

      <div className="rounded-xl bg-pos-paper p-5 text-pos-copy md:p-6"><p className="text-xs text-pos-copy">Customer & balance snapshot</p><div className="mt-3 flex flex-wrap gap-x-10 gap-y-3"><span><strong className="text-lg text-pos-warn font-figure font-bold">{data.summary.orders}</strong><span className="ml-2 text-sm">orders in range</span></span><span><strong className="text-lg text-pos-warn font-figure font-bold">{data.summary.customers}</strong><span className="ml-2 text-sm">customers served</span></span><span><strong className="text-lg text-pos-warn font-figure font-bold">{formatINR(data.summary.outstanding)}</strong><span className="ml-2 text-sm">outstanding</span></span></div></div><section className="rounded-xl border border-pos-line bg-pos-paper p-5"><div className="flex items-center justify-between"><div><h2 className="mt-1 text-xl text-pos-ink font-figure font-bold">15 report destinations</h2></div><Link to="/laundry/reports/invoice" className="text-xs font-bold text-pos-link">Open Invoice Report →</Link></div><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[['invoice','Invoice Report'],['collection','Collection Report'],['order','Order Report'],['consolidated-invoices','Consolidated Invoices'],['customer','Customer Report'],['customer-package','Customer Package Report'],['customer-list','Customer List'],['growth','Growth Report'],['discount','Discount Report'],['expense','Expense Report'],['balance','Balance Report'],['pickup','Pickup Overview'],['rider-delivery','Rider Delivery'],['rider-collection','Rider Collection'],['warehouse-user-work','Warehouse User Work Report']].map(([id,label]) => <Link key={id} to={`/laundry/reports/${id}`} className="rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-sm font-semibold text-pos-ink transition hover:border-pos-field hover:bg-pos-wash"><span>{label}</span>{id === 'warehouse-user-work' ? <span className="ml-2 rounded-full bg-pos-warnwash px-2 py-0.5 text-xs font-bold text-pos-warn">Activation required</span> : null}</Link>)}</div></section>
    </div>
  )
}

function SavedReportViews({ from, to }: { from: string; to: string }) {
  const queryClient = useQueryClient()
  const views = useQuery({ queryKey: ['laundry-report-views'], queryFn: () => apiGet<SavedReportView[]>('/laundry/report-views') })
  const [name, setName] = useState('')
  const [kind, setKind] = useState('collection')
  const create = useMutation({ mutationFn: () => apiPost<SavedReportView>('/laundry/report-views', { name, kind, from: from || undefined, to: to || undefined }), onSuccess: () => { setName(''); queryClient.invalidateQueries({ queryKey: ['laundry-report-views'] }) } })
  const options = [['invoice', 'Invoice'], ['collection', 'Collection'], ['order', 'Order'], ['customer', 'Customer'], ['expense', 'Expense'], ['balance', 'Balance'], ['pickup', 'Pickup'], ['rider-delivery', 'Rider Delivery'], ['rider-collection', 'Rider Collection']] as const
  return <section className="rounded-xl border border-pos-line bg-pos-paper p-5"><div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"><div><h2 className="mt-1 text-xl text-pos-ink font-figure font-bold">Saved views</h2><p className="mt-1 text-xs text-pos-copy">Save the current date range as a reusable, store-scoped report filter.</p></div><form onSubmit={(event) => { event.preventDefault(); if (name.trim()) create.mutate() }} className="flex flex-wrap items-end gap-2"><label className="text-xs font-semibold text-pos-copy">Name<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="August collections" className="mt-1 h-9 w-44 rounded-lg border border-pos-line bg-pos-paper px-2.5 font-normal" /></label><label className="text-xs font-semibold text-pos-copy">Report<select value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 h-9 rounded-lg border border-pos-line bg-pos-paper px-2.5 font-normal">{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button disabled={create.isPending || !name.trim()} className="h-9 rounded-lg bg-pos-brand px-3 text-xs font-bold text-white disabled:opacity-50">{create.isPending ? 'Saving…' : 'Save view'}</button></form></div>{create.error ? <p className="mt-3 text-xs font-semibold text-rose-700">{(create.error as Error).message}</p> : null}<div className="mt-4 flex flex-wrap gap-2">{views.isLoading ? <span className="text-xs text-pos-copy">Loading saved views…</span> : views.data?.length ? views.data.map((view) => { const params = new URLSearchParams(); if (view.from) params.set('from', view.from); if (view.to) params.set('to', view.to); if (view.search) params.set('search', view.search); return <Link key={view.id} to={`/laundry/reports/${view.kind}?${params.toString()}`} className="rounded-xl border border-pos-line bg-pos-paper px-3 py-2 text-xs font-semibold text-pos-ink transition hover:border-pos-brand"><span className="block">{view.name}</span><span className="mt-0.5 block text-xs font-normal text-pos-copy">{view.kind} · {view.from || 'all dates'}{view.to ? ` → ${view.to}` : ''}{view.shared ? ' · shared' : ''}</span></Link> }) : <span className="text-xs text-pos-copy">No saved views yet.</span>}</div></section>
}

function Metric({ label, value, hint, icon: Icon }: { label: string; value: string; hint: string; icon: typeof BarChart3 }) { return <div className="rounded-xl border border-pos-line bg-pos-paper p-5"><Icon className="h-5 w-5 text-pos-link" /><p className="mt-4 text-xs font-bold text-pos-copy">{label}</p><p className="mt-1 text-2xl text-pos-ink font-figure font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-pos-copy">{hint}</p></div> }
function Mini({ label, value }: { label: string; value: string }) { return <div><p className="text-xs font-bold text-pos-copy">{label}</p><p className="mt-1 font-semibold tabular-nums text-pos-ink">{value}</p></div> }

function Breakdown({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) { return <section className="overflow-hidden rounded-xl border border-pos-line bg-pos-paper"><h2 className="border-b border-pos-line p-5 text-xl text-pos-ink font-figure font-bold">{title}</h2><table className="w-full text-left text-sm"><thead className="bg-pos-paper text-xs font-bold text-pos-copy"><tr>{headers.map((header) => <th key={header} className="px-5 py-3">{header}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row[0]} className="border-t border-pos-line">{row.map((cell, index) => <td key={index} className="px-5 py-3.5"><span className={index === 2 ? 'font-bold tabular-nums' : ''}>{cell}</span></td>)}</tr>) : <tr><td colSpan={headers.length}><VisualEmptyState kind="finance" compact title="No records in this range" detail="Adjust the date range to see posted activity." /></td></tr>}</tbody></table></section> }

function Ranking({ title, rows, max, icon: Icon }: { title: string; rows: RankedItem[]; max: number; icon: typeof Shirt }) { return <section className="rounded-xl border border-pos-line bg-pos-paper p-5 md:p-6"><div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-pos-wash text-pos-link"><Icon className="h-4 w-4" /></span><h2 className="text-xl text-pos-ink font-figure font-bold">{title}</h2></div><div className="mt-5 space-y-4">{rows.length ? rows.map((row) => <div key={row.name}><div className="flex justify-between gap-3 text-sm"><span className="font-semibold text-pos-ink">{row.name}</span><span className="font-bold tabular-nums text-pos-ink">{formatINR(row.amount)}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-pos-soft"><div className="h-full rounded-full bg-pos-brand" style={{ width: `${row.amount / max * 100}%` }} /></div><p className="mt-1 text-xs text-pos-copy">{row.quantity} units processed</p></div>) : <VisualEmptyState kind="finance" compact title="No ranking data" detail="Adjust the date range to see leading garments or services." />}</div></section> }

function shortDate(value: string) { return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(new Date(`${value}T00:00:00`)) }
function rangeLabel(points: TrendPoint[]) { if (!points.length) return 'No dates'; return `${shortDate(points[0].date)} – ${shortDate(points[points.length - 1].date)}` }
function localDateKey(date: Date) { const year = date.getFullYear(); const month = String(date.getMonth() + 1).padStart(2, '0'); const day = String(date.getDate()).padStart(2, '0'); return `${year}-${month}-${day}` }
async function exportReport(data: Reports) { const XLSX = await import('xlsx'); const sheet = XLSX.utils.json_to_sheet(data.trend.map((point) => ({ Date: point.date, Orders: point.orders, 'Order value': point.orderValue, Collected: point.collected, Expenses: point.expenses }))); const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, sheet, 'Business overview'); XLSX.writeFile(workbook, `laundry-report-${new Date().toISOString().slice(0, 10)}.xlsx`, { compression: true }) }
