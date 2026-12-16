import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowLeft, Check, ChevronLeft, ChevronRight, Eye, Loader2, Plus, RotateCcw, Search, Sparkles, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { apiGet, apiPatch, apiPost } from '@/lib/api'
import VisualLoadingState from '@/components/laundry/VisualLoadingState'

type Service = { id: string; name: string; description?: string; units?: string[]; image?: string; active?: boolean; source?: 'MARKETPLACE' | 'POS'; usageCount?: number }

export default function LaundryServices() {
  const client = useQueryClient()
  const [search, setSearch] = useState('')
  const [pageSize, setPageSize] = useState(100)
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState<Service | null>(null)
  const [editing, setEditing] = useState<Service | null>(null)
  const [switching, setSwitching] = useState<Service | null>(null)
  const [notice, setNotice] = useState('')
  const services = useQuery({ queryKey: ['laundry-settings-services'], queryFn: () => apiGet<Service[]>('/laundry/settings/services') })

  const save = useMutation({
    mutationFn: ({ service, name }: { service?: Service; name: string }) => {
      const payload = service
        ? { name, description: service.description || '', units: service.units, image: service.image || '', active: service.active !== false }
        : { name }
      return service
        ? apiPatch<Service>(`/laundry/catalogue/services/${encodeURIComponent(service.id)}`, payload)
        : apiPost<Service>('/laundry/catalogue/services', payload)
    },
    onSuccess: (_result, variables) => {
      void client.invalidateQueries({ queryKey: ['laundry-settings-services'] })
      void client.invalidateQueries({ queryKey: ['laundry-catalogue'] })
      setAdding(false); setEditing(null); setViewing(null)
      setNotice(variables.service ? 'Service updated.' : 'Service added.')
    },
  })
  const setActive = useMutation({
    mutationFn: ({ service, active }: { service: Service; active: boolean }) => apiPatch<Service>(`/laundry/catalogue/services/${encodeURIComponent(service.id)}`, {
      name: service.name, description: service.description || '', units: service.units, image: service.image || '', active,
    }),
    onSuccess: (_result, variables) => {
      void client.invalidateQueries({ queryKey: ['laundry-settings-services'] })
      void client.invalidateQueries({ queryKey: ['laundry-catalogue'] })
      setSwitching(null)
      setNotice(variables.active ? 'Service restored for new orders.' : 'Service switched off. It stays in Settings and can be restored.')
    },
  })

  const allRows = services.data || []
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return [...allRows].filter((service) => !query || service.name.toLocaleLowerCase().includes(query)).sort((a, b) => a.name.localeCompare(b.name))
  }, [allRows, search])
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const start = filtered.length ? (currentPage - 1) * pageSize + 1 : 0
  const end = Math.min(currentPage * pageSize, filtered.length)
  const visible = filtered.slice(start ? start - 1 : 0, end)
  const duplicate = (name: string, service?: Service) => allRows.some((item) => item.id !== service?.id && item.name.trim().toLocaleLowerCase() === name.trim().replace(/\s+/g, ' ').toLocaleLowerCase())

  if (services.isLoading) return <VisualLoadingState title="Loading services" detail="Reading the care services available to this store." />
  if (services.isError) return <div className="mx-auto max-w-5xl rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800"><p role="alert">The service list could not be loaded.</p><button type="button" onClick={() => void services.refetch()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 text-sm font-bold">Try again</button></div>

  return <div className="mx-auto max-w-5xl animate-in fade-in slide-in-from-bottom-2 duration-300">
    <Link to="/laundry/settings" className="inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm font-bold text-pos-link hover:bg-pos-wash focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pos-brand"><ArrowLeft className="h-4 w-4" />Back to Settings</Link>
    <div className="mt-4 flex flex-wrap items-end justify-between gap-4"><div><h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">Services</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-pos-copy">What you offer: dry cleaning, wash and fold, steam iron.</p></div><button type="button" onClick={() => { save.reset(); setNotice(''); setAdding(true) }} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-pos-brand px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-pos-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pos-brand focus-visible:ring-offset-2"><Plus className="h-4 w-4" />Add Service</button></div>
    {notice ? <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{notice}</p> : null}
    <section aria-label="Services" className="mt-6 overflow-hidden rounded-xl border border-pos-line bg-pos-paper">
      <div className="flex flex-wrap items-center gap-3 border-b border-pos-line px-5 py-4"><span className="grid h-9 w-9 place-items-center rounded-xl bg-pos-wash text-pos-link"><Sparkles className="h-4 w-4" /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-pos-ink">Service list</h2><p className="text-xs text-pos-copy">{allRows.length} services, including switched-off services</p></div><label className="relative min-w-[220px] flex-1 sm:max-w-sm"><span className="sr-only">Search services</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-copy" /><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Search services..." className="h-10 w-full rounded-xl border border-pos-line bg-pos-paper pl-9 pr-9 text-sm text-pos-ink outline-none focus:border-pos-line focus:ring-2 focus:ring-pos-line" />{search ? <button type="button" aria-label="Clear service search" onClick={() => { setSearch(''); setPage(1) }} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-pos-copy hover:bg-pos-wash"><X className="h-4 w-4" /></button> : null}</label></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-pos-line px-5 py-3 text-xs text-pos-copy" aria-live="polite"><span>{filtered.length ? `Showing ${start}–${end} of ${filtered.length}` : search ? 'No services match this search' : 'No services yet'}</span><div className={filtered.length ? 'flex items-center gap-2' : 'hidden'}><label htmlFor="service-page-size" className="font-semibold">Items per page</label><select id="service-page-size" aria-label="Items per page" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }} className="rounded-lg border border-pos-line bg-pos-paper px-2 py-1.5 font-semibold text-pos-ink">{[10, 20, 50, 100, 500].map((size) => <option key={size} value={size}>{size}</option>)}</select><button type="button" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-lg border border-pos-line p-1.5 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><span className="min-w-12 text-center">{currentPage} / {pageCount}</span><button type="button" aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="rounded-lg border border-pos-line p-1.5 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>
      {visible.length ? <div className="divide-y divide-pos-line">{visible.map((service) => <div key={service.id} className="flex flex-wrap items-center gap-3 px-5 py-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pos-wash text-pos-link"><Sparkles className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-bold text-pos-ink">{service.name}</h3><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${service.active === false ? 'bg-pos-wash text-pos-copy' : 'bg-emerald-50 text-emerald-700'}`}>{service.active === false ? 'Switched off' : 'Active'}</span>{service.source === 'MARKETPLACE' ? <span className="rounded-full bg-pos-wash px-2.5 py-1 text-xs font-bold text-pos-copy">LNDRY catalogue</span> : null}</div><p className="mt-1 text-xs text-pos-copy">{service.usageCount ? `Used by ${service.usageCount} active price rule${service.usageCount === 1 ? '' : 's'}` : 'No active price rules use this service'}{service.source === 'POS' ? ' · Counter service' : ''}</p></div><div className="flex items-center gap-2"><button type="button" aria-label={`View ${service.name}`} onClick={() => setViewing(service)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-pos-line px-3 py-1.5 text-xs font-bold text-pos-link hover:bg-pos-wash"><Eye className="h-3.5 w-3.5" />View</button>{service.active === false ? <button type="button" aria-label={`Restore ${service.name}`} disabled={setActive.isPending} onClick={() => setActive.mutate({ service, active: true })} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-pos-line px-3 py-1.5 text-xs font-bold text-pos-link hover:bg-pos-wash"><RotateCcw className="h-3.5 w-3.5" />Restore</button> : <button type="button" aria-label={`Switch off ${service.name}`} disabled={setActive.isPending || (service.usageCount || 0) > 0} title={(service.usageCount || 0) > 0 ? 'Disable active price rules first' : undefined} onClick={() => setSwitching(service)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-pos-line px-3 py-1.5 text-xs font-bold text-pos-danger hover:bg-pos-paper disabled:cursor-not-allowed disabled:opacity-50"><Archive className="h-3.5 w-3.5" />Switch off</button>}</div></div>)}</div> : <div className="px-6 py-14 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-pos-wash text-pos-link"><Sparkles className="h-5 w-5" /></span><h2 className="mt-3 text-base font-bold text-pos-ink">{search ? 'No Data Found' : 'No services yet'}</h2><p className="mx-auto mt-1 max-w-sm text-sm leading-5 text-pos-copy">{search ? 'Change the search or clear it to see the full list.' : 'Add a service so staff can choose how each garment is cared for.'}</p>{search ? <button type="button" onClick={() => setSearch('')} className="mt-4 rounded-lg border border-pos-line bg-pos-paper px-3 py-2 text-xs font-bold text-pos-link">Clear search</button> : <button type="button" onClick={() => setAdding(true)} className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-pos-line bg-pos-paper px-3 py-2 text-xs font-bold text-pos-link"><Plus className="h-3.5 w-3.5" />Add Service</button>}</div>}
    </section>
    {adding || editing ? <ServiceForm key={editing?.id || 'new'} service={editing || undefined} saving={save.isPending} error={save.error} isDuplicate={duplicate} onClose={() => { setAdding(false); setEditing(null); save.reset() }} onSave={(name) => save.mutate({ service: editing || undefined, name })} /> : null}
    {viewing ? <ServiceDetails service={viewing} onClose={() => setViewing(null)} onEdit={() => { setEditing(viewing); setViewing(null); save.reset() }} /> : null}
    {switching ? <SwitchServiceDialog service={switching} saving={setActive.isPending} error={setActive.error} onClose={() => setSwitching(null)} onConfirm={() => setActive.mutate({ service: switching, active: false })} /> : null}
  </div>
}

function ServiceDetails({ service, onEdit, onClose }: { service: Service; onEdit: () => void; onClose: () => void }) {
  const dialog = useDialogFocus<HTMLDivElement, HTMLButtonElement>(onClose)
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#17151f]/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div ref={dialog.dialogRef} role="dialog" aria-modal="true" aria-labelledby="service-view-title" tabIndex={-1} onKeyDown={dialog.onKeyDown} className="w-full max-w-md rounded-xl bg-pos-paper p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><h2 id="service-view-title" className="mt-1 text-lg text-pos-ink font-figure font-bold">View Service</h2></div><button ref={dialog.initialFocusRef} type="button" aria-label="Close service details" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-pos-copy hover:bg-pos-wash"><X className="h-4 w-4" /></button></div><dl className="mt-5 space-y-3"><div className="rounded-xl bg-pos-wash p-3"><dt className="text-xs font-bold text-pos-copy">Service</dt><dd className="mt-1 text-sm font-semibold text-pos-ink">{service.name}</dd></div><div className="rounded-xl bg-pos-wash p-3"><dt className="text-xs font-bold text-pos-copy">Status</dt><dd className="mt-1 text-sm font-semibold text-pos-ink">{service.active === false ? 'Switched off' : 'Active'}</dd></div><div className="rounded-xl bg-pos-wash p-3"><dt className="text-xs font-bold text-pos-copy">Active price rules</dt><dd className="mt-1 text-sm font-semibold text-pos-ink">{service.usageCount || 0}</dd></div></dl><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-pos-line px-4 py-2 text-sm font-bold text-pos-copy">Close</button><button type="button" onClick={onEdit} className="min-h-10 rounded-xl bg-pos-brand px-4 py-2 text-sm font-bold text-white">Edit Service</button></div></div></div>
}

function ServiceForm({ service, saving, error, isDuplicate, onClose, onSave }: { service?: Service; saving: boolean; error: unknown; isDuplicate: (name: string, service?: Service) => boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(service?.name || '')
  const dialog = useDialogFocus<HTMLDivElement, HTMLButtonElement>(onClose)
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); onSave(name.trim().replace(/\s+/g, ' ')) }
  const normalized = name.trim().replace(/\s+/g, ' ')
  const nameError = normalized.length > 0 && normalized.length < 2 ? 'Enter at least 2 characters.' : isDuplicate(normalized, service) ? 'A service with this name already exists.' : ''
  const valid = Boolean(normalized && normalized.length <= 100 && !nameError)
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#17151f]/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div ref={dialog.dialogRef} role="dialog" aria-modal="true" aria-labelledby="service-form-title" tabIndex={-1} onKeyDown={dialog.onKeyDown} className="w-full max-w-lg rounded-xl bg-pos-paper p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><h2 id="service-form-title" className="mt-1 text-lg text-pos-ink font-figure font-bold">{service ? 'Edit Service' : 'Add Service'}</h2></div><button ref={dialog.initialFocusRef} type="button" aria-label="Close service form" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-pos-copy hover:bg-pos-wash"><X className="h-4 w-4" /></button></div><form className="mt-5 space-y-4" onSubmit={submit}><label className="block text-sm font-semibold text-pos-ink">Service *<input autoFocus required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="Enter service name" aria-invalid={Boolean(nameError)} aria-describedby="service-name-count service-name-error" className="mt-1.5 w-full rounded-xl border border-pos-line px-3 py-2.5 font-normal outline-none focus:ring-2 focus:ring-pos-line" /><span id="service-name-count" className="mt-1 block text-right text-xs font-normal text-pos-copy">{name.length}/100</span></label>{nameError ? <p id="service-name-error" role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{nameError}</p> : null}<p className="rounded-xl bg-pos-wash px-3 py-2 text-xs leading-5 text-pos-copy">Service units, description and image stay available in the broader Catalogue editor.</p>{error ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error instanceof Error ? error.message : 'Could not save this service.'}</p> : null}<div className="flex justify-end gap-2 border-t border-pos-line pt-4"><button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-pos-line px-4 py-2 text-sm font-bold text-pos-copy">Cancel</button><button type="submit" disabled={saving || !valid} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-pos-brand px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Check className="h-4 w-4" />{saving ? 'Saving…' : 'Save'}</button></div></form></div></div>
}

function SwitchServiceDialog({ service, saving, error, onClose, onConfirm }: { service: Service; saving: boolean; error: unknown; onClose: () => void; onConfirm: () => void }) {
  const dialog = useDialogFocus<HTMLDivElement, HTMLButtonElement>(onClose)
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#17151f]/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><div ref={dialog.dialogRef} role="dialog" aria-modal="true" aria-labelledby="switch-service-title" tabIndex={-1} onKeyDown={dialog.onKeyDown} className="w-full max-w-md rounded-xl bg-pos-paper p-5 shadow-2xl"><h2 id="switch-service-title" className="mt-1 text-xl text-pos-ink font-figure font-bold">Switch off {service.name}?</h2><p className="mt-2 text-sm leading-5 text-pos-copy">Staff will not see this service when making new orders. It stays in Settings and you can restore it later. Existing orders keep their saved service details.</p>{error ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error instanceof Error ? error.message : 'Could not switch off this service.'}</p> : null}<div className="mt-5 flex justify-end gap-2"><button ref={dialog.initialFocusRef} type="button" onClick={onClose} className="min-h-10 rounded-xl border border-pos-line px-4 py-2 text-sm font-bold text-pos-copy">Cancel</button><button type="button" disabled={saving} onClick={onConfirm} className="min-h-10 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? <><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />Switching off…</> : 'Switch off service'}</button></div></div></div>
}
