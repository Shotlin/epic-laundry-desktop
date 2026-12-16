import { useQuery } from '@tanstack/react-query'
import { Loader2, Printer, ShieldCheck } from 'lucide-react'
import { apiGet, apiPost } from '@/lib/api'
import { buildLaundryCorrectionPrintHtml, type PrintSettings } from '@/lib/laundryPrint'
import VisualEmptyState from '@/components/laundry/VisualEmptyState'
import VisualLoadingState from '@/components/laundry/VisualLoadingState'

type Correction = { id: string; customerId: string; orderId: string; claimId: string; garmentUnitId: string; decision: string; status: string; summary: string; customerMessage: string; issuedAt: string; issuedBy: string; customerName?: string | null; orderNumber?: string | null; tagCode?: string | null; garmentName?: string | null }

export default function LaundryCorrections() {
  const corrections = useQuery({ queryKey: ['customer-corrections'], queryFn: () => apiGet<Correction[]>('/laundry/customer-corrections') })
  if (corrections.isLoading) return <VisualLoadingState title="Loading correction documents" detail="Reading immutable quality decisions and customer-facing evidence." />
  if (corrections.isError || !corrections.data) return <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">Customer correction documents could not be loaded.</div>
  return <div className="animate-in fade-in slide-in-from-bottom-2 space-y-6 duration-500"><div><h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">Corrections</h1><p className="mt-1 max-w-2xl text-sm text-pos-copy">Letters given to customers after a quality problem was settled.</p></div><section className="overflow-hidden rounded-xl border border-pos-line bg-pos-paper"><header className="flex items-center gap-2 border-b border-pos-line bg-pos-paper p-5"><ShieldCheck className="h-5 w-5 text-pos-link" /><div><h2 className="text-xl text-pos-ink font-figure font-bold">Issued corrections</h2><p className="text-xs text-pos-copy">{corrections.data.length} document{corrections.data.length === 1 ? '' : 's'} · read-only history</p></div></header>{corrections.data.length ? <div className="divide-y divide-pos-line">{corrections.data.map((correction) => <article key={correction.id} className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-bold text-pos-ink">{correction.decision} · {correction.summary}</p><span className="rounded-full bg-pos-wash px-2 py-0.5 text-xs font-bold text-pos-ink">{correction.status}</span></div><p className="mt-1 text-xs text-pos-copy">{correction.customerName || 'Customer'} · {correction.orderNumber || 'Order'} · {[correction.garmentName, correction.tagCode].filter(Boolean).join(' · ') || 'Garment'}</p><p className="mt-2 max-w-3xl text-sm leading-6 text-pos-copy">{correction.customerMessage}</p><p className="mt-2 text-xs text-pos-copy">Issued {new Date(correction.issuedAt).toLocaleString('en-IN')} · {correction.issuedBy}</p></div><button type="button" onClick={() => void printCorrection(correction)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-xs font-bold text-pos-link hover:bg-pos-wash"><Printer className="h-4 w-4" />Print copy</button></article>)}</div> : <VisualEmptyState kind="quality" title="No corrections issued" detail="Terminal quality decisions will create an immutable customer document here. The underlying claim and garment history remain the source of truth." />}</section></div>
}

async function printCorrection(correction: Correction) {
  const settings = await apiGet<PrintSettings>('/laundry/print-settings').catch(() => ({} as PrintSettings))
  const html = await buildLaundryCorrectionPrintHtml(correction, settings)
  if (window.epic?.printHtml) {
    const result = await window.epic.printHtml(html)
    try { await apiPost('/ops/hardware-receipts', { kind: 'receipt-printer', operation: 'print-correction', status: result.ok ? 'Completed' : 'Cancelled', device: 'electron-system-dialog', sourceEntity: 'laundry_customer_correction', sourceId: correction.id, evidence: result.ok ? 'Electron print callback reported success' : 'Operator cancelled the native print dialog' }) } catch (error) { console.warn('Correction print receipt could not be recorded', error) }
    return
  }
  const win = window.open('', '_blank', 'width=760,height=900'); if (!win) return
  try { win.opener = null } catch { /* browser may make opener read-only */ }
  win.document.write(`${html}<script>window.onload=()=>window.print()<\/script>`); win.document.close()
}
