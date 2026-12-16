import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Boxes, Check, CheckCircle2, CircleOff, Clock3, Cloud, IndianRupee, Package, Plus, RefreshCw, Send, Tag, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiPatch, apiPost, operatorErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'
import { canUseUi } from '@/lib/permissions'
import VisualEmptyState from '@/components/laundry/VisualEmptyState'

// Mirrors cloud-catalogue.ts's real response shape exactly — only ever
// populated from a real GET /shop-garment_rates call against the
// marketplace, never guessed locally.
type CatalogueItem = {
  id: string; garmentTypeId: string; name: string; sku?: string; categoryName?: string
  price?: number; salePrice?: number; costPrice?: number
  stockQuantity: number; lowStockThreshold: number; maxOrderQty: number
  isAvailable: boolean; isFeatured: boolean; approvalStatus: string; updatedAt: string
}
type CloudStatus = { configured: boolean; connected: boolean; remoteVendorName?: string; remoteVendorId?: string }

const formatINR = (value?: number) => value === undefined ? '—' : `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const timeLabel = (value?: string) => value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

export default function LaundryMarketplaceCatalogue() {
  const client = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState('')

  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const cloud = useQuery({ queryKey: ['marketplace-cloud-status'], queryFn: () => apiGet<CloudStatus>('/marketplace/cloud/status'), staleTime: 10_000 })
  const catalogue = useQuery({ queryKey: ['marketplace-cloud-catalogue'], queryFn: () => apiGet<CatalogueItem[]>('/marketplace/cloud/catalogue'), enabled: Boolean(cloud.data?.connected && cloud.data?.remoteVendorId), staleTime: 10_000 })

  const canManage = canUseUi(session.data?.user?.roles, 'catalogue.manage')
  const cloudReady = Boolean(cloud.data?.connected && cloud.data?.remoteVendorId)
  const cloudBlocker = !cloud.isLoading && !cloud.data?.configured ? 'Marketplace connector is not configured for this workspace.'
    : !cloud.isLoading && !cloud.data?.connected ? 'Connect this store to its marketplace account to see real pricing and stock.'
    : !cloud.isLoading && cloud.data?.connected && !cloud.data?.remoteVendorId ? 'Connected, but no vendor is linked to this account yet.'
    : undefined

  const items = catalogue.data || []
  const selected = items.find((item) => item.id === selectedId)
  useEffect(() => { if (!selectedId && items.length) setSelectedId(items[0].id) }, [items, selectedId])

  const available = items.filter((item) => item.isAvailable).length
  const lowStock = items.filter((item) => item.stockQuantity <= item.lowStockThreshold).length

  const invalidate = () => void client.invalidateQueries({ queryKey: ['marketplace-cloud-catalogue'] })

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => apiPatch<CatalogueItem>(`/marketplace/cloud/catalogue/${encodeURIComponent(id)}`, patch),
    onSuccess: () => { setNotice('Saved. The marketplace now reflects this price/availability.'); invalidate() },
  })
  const updateStock = useMutation({
    mutationFn: ({ id, stockQuantity }: { id: string; stockQuantity: number }) => apiPatch<CatalogueItem>(`/marketplace/cloud/catalogue/${encodeURIComponent(id)}/stock`, { stockQuantity }),
    onSuccess: () => { setNotice('Stock updated on the marketplace.'); invalidate() },
  })

  return <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
    <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div><h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">App prices</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-pos-copy">What customers see and pay in the LNDRY app.</p></div>
      <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
        <button type="button" onClick={() => catalogue.refetch()} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-pos-line bg-pos-paper px-3 text-xs font-bold text-pos-ink shadow-sm"><RefreshCw className={cn('h-3.5 w-3.5', catalogue.isFetching && 'animate-spin')} />Refresh</button>
      </div>
    </header>

    <section className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={<Package />} label="Catalogue items" value={String(items.length)} accent="teal" />
      <Metric icon={<Check />} label="Available" value={String(available)} accent="blue" />
      <Metric icon={<Boxes />} label="Low stock" value={String(lowStock)} accent="amber" />
      <Metric icon={<Cloud />} label="Marketplace account" value={cloud.isError ? 'Unavailable' : cloudReady ? 'Connected' : cloud.data?.connected ? 'No vendor linked' : cloud.data?.configured ? 'Not connected' : 'Not configured'} accent={cloudReady ? 'teal' : cloud.data?.connected ? 'amber' : 'slate'} />
    </section>

    {cloudBlocker ? <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-pos-line bg-pos-soft px-3 py-2.5 text-xs font-semibold text-pos-copy"><CircleOff className="h-3.5 w-3.5 shrink-0" /><span>{cloudBlocker}</span><Link to="/laundry/sync-status" className="underline decoration-[#39786f]/40 underline-offset-2 hover:text-pos-ink">Open marketplace sync</Link></div> : null}
    {!session.isLoading && !canManage ? <div className="mt-5 rounded-xl border border-pos-line bg-pos-soft px-3 py-2.5 text-xs font-semibold text-pos-copy">Read-only view. Ask an owner to manage marketplace prices, stock, and availability.</div> : null}
    {update.isError || updateStock.isError ? <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-pos-danger"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{operatorErrorMessage(update.error || updateStock.error, 'The catalogue update failed. Refresh and try again.')}</div> : null}
    {notice ? <div role="status" className="mt-4 rounded-xl bg-pos-wash px-3 py-2.5 text-xs font-semibold text-pos-ink">{notice}</div> : null}

    <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.82fr)]">
      <section className="overflow-hidden rounded-xl border border-pos-line bg-pos-paper" aria-label="Marketplace catalogue list">
        <div className="flex items-center justify-between border-b border-pos-line px-4 py-3"><div><p className="text-xs font-bold text-pos-copy">Real marketplace services</p><p className="mt-0.5 text-sm font-semibold text-pos-ink">{items.length} item{items.length === 1 ? '' : 's'}</p></div><Tag className="h-4 w-4 text-pos-copy" /></div>
        <div className="divide-y divide-pos-line">
          {catalogue.isLoading && cloudReady ? <div className="p-10 text-center text-sm text-pos-copy">Loading the real catalogue…</div> : null}
          {!catalogue.isLoading && cloudReady ? items.map((item) => <CatalogueRow key={item.id} item={item} selected={selected?.id === item.id} onSelect={() => setSelectedId(item.id)} />) : null}
          {!catalogue.isLoading && cloudReady && !items.length ? <VisualEmptyState kind="orders" compact title="No catalogue items yet" detail="Pricing configured on the marketplace for this vendor will appear here." /> : null}
          {!cloudReady ? <VisualEmptyState kind="orders" compact title="Not connected" detail="Connect this store to its marketplace account to see real pricing and stock." /> : null}
        </div>
      </section>

      <aside className="rounded-xl border border-pos-line bg-pos-paper text-pos-copy" aria-label="Catalogue item detail">
        {!selected ? <div className="grid min-h-[420px] place-items-center p-8 text-center"><Package className="h-8 w-8 text-pos-copy" /><p className="mt-3 text-xl font-figure font-bold">Select an item</p><p className="mt-1 max-w-xs text-sm leading-6 text-pos-copy">Pick a service to edit its real marketplace price, stock, and availability.</p></div> : <ItemDetail
          item={selected} canEdit={canManage}
          onSaveFields={(patch) => update.mutate({ id: selected.id, patch })}
          onSaveStock={(stockQuantity) => updateStock.mutate({ id: selected.id, stockQuantity })}
          pending={update.isPending || updateStock.isPending}
        />}
      </aside>
    </div>

    {cloudReady ? <ServiceRequestSection canEdit={canManage} /> : null}
  </div>
}

// ─── Request a new garment/service ─────────────────────────────────────
// A brand-new service goes through the same PENDING → admin approve/reject
// lifecycle a vendor application itself goes through (service_categories/
// vendor_services — the modern model; see cloud-vendor-services.ts's header
// for why this is a different real backend surface than the legacy
// shop-garment_rates catalogue above). Creating a service auto-seeds a
// zero-rate row for every garment type in that category on the real
// backend, so step 2 is filling in real prices for garments that already
// exist — never inventing a brand-new garment type from a text field.

type CloudCategory = { id: string; name: string; description: string; imageUrl?: string }
type CloudService = { id: string; name: string; description: string; categoryId: string; categoryName?: string; pricePerPiecePaise: number; isAvailable: boolean; approvalStatus: string; rejectionReason?: string }
type CloudServiceGarmentRate = { garmentTypeId: string; garmentName: string; unit: string; ratePaise: number; isAvailable: boolean }
type CloudServiceDetails = { categoryName: string; service: CloudService; garments: CloudServiceGarmentRate[] }

function statusBadge(status: string) {
  const normalized = (status || 'PENDING').toUpperCase()
  if (normalized === 'APPROVED') return <span className="inline-flex items-center gap-1 rounded-full bg-pos-wash px-2 py-1 text-xs font-bold text-pos-ink"><CheckCircle2 className="h-3 w-3" />Approved</span>
  if (normalized === 'REJECTED') return <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-1 text-xs font-bold text-pos-danger"><XCircle className="h-3 w-3" />Rejected</span>
  return <span className="inline-flex items-center gap-1 rounded-full bg-pos-warnwash px-2 py-1 text-xs font-bold text-pos-warn"><Clock3 className="h-3 w-3" />Awaiting LNDRY approval</span>
}

function ServiceRequestSection({ canEdit }: { canEdit: boolean }) {
  const client = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [categoryId, setCategoryId] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [draftServiceId, setDraftServiceId] = useState<string | undefined>(undefined)
  const [rates, setRates] = useState<Record<string, string>>({})

  const categories = useQuery({ queryKey: ['marketplace-cloud-service-categories'], queryFn: () => apiGet<CloudCategory[]>('/marketplace/cloud/service-categories') })
  const myServices = useQuery({ queryKey: ['marketplace-cloud-my-services'], queryFn: () => apiGet<CloudService[]>('/marketplace/cloud/my-services') })
  const draft = useQuery({
    queryKey: ['marketplace-cloud-service-details', draftServiceId],
    queryFn: () => apiGet<CloudServiceDetails>(`/marketplace/cloud/services/${encodeURIComponent(draftServiceId!)}`),
    enabled: Boolean(draftServiceId),
  })

  useEffect(() => {
    if (draft.data) {
      const next: Record<string, string> = {}
      for (const garment of draft.data.garments) next[garment.garmentTypeId] = garment.ratePaise ? String(garment.ratePaise / 100) : ''
      setRates(next)
    }
  }, [draft.data])

  const createDraft = useMutation({
    mutationFn: () => apiPost<CloudService>('/marketplace/cloud/services', {
      categoryId, name: name.trim(), description: description.trim(),
      pricePerPiecePaise: Math.round((Number(price) || 0) * 100),
    }),
    onSuccess: (created) => { setDraftServiceId(created.id); void client.invalidateQueries({ queryKey: ['marketplace-cloud-my-services'] }) },
  })

  const saveRates = useMutation({
    mutationFn: () => apiPost(`/marketplace/cloud/services/${encodeURIComponent(draftServiceId!)}/garment-rates/bulk`, {
      rates: Object.entries(rates).filter(([, value]) => value.trim() !== '').map(([garmentTypeId, value]) => ({ garmentTypeId, ratePaise: Math.round(Number(value) * 100) })),
    }),
    onSuccess: () => {
      setShowForm(false); setDraftServiceId(undefined); setCategoryId(''); setName(''); setDescription(''); setPrice(''); setRates({})
      void client.invalidateQueries({ queryKey: ['marketplace-cloud-my-services'] })
    },
  })

  const services = myServices.data || []

  return <section className="mt-6 overflow-hidden rounded-xl border border-pos-line bg-pos-paper" aria-label="Request a new garment or service">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-pos-line px-5 py-4">
      <div><h2 className="mt-0.5 text-xl text-pos-ink font-figure font-bold">Request a new garment or service</h2></div>
      {canEdit && !showForm ? <button type="button" onClick={() => setShowForm(true)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-pos-brand px-3.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />New request</button> : null}
    </div>

    {showForm ? <div className="border-b border-pos-line bg-pos-paper p-5">
      {!draftServiceId ? <form onSubmit={(event) => { event.preventDefault(); createDraft.mutate() }} className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-bold text-pos-copy">Category</span>
          <select required value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-sm">
            <option value="" disabled>Choose a category…</option>
            {(categories.data || []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-bold text-pos-copy">Service name</span>
          <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Premium Silk Care" className="w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-sm" />
        </label>
        <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-bold text-pos-copy">Description</span>
          <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What makes this service different" className="w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-sm" />
        </label>
        <label className="block"><span className="mb-1 block text-xs font-bold text-pos-copy">Starting price (₹)</span>
          <input required type="number" min="0" step="1" value={price} onChange={(event) => setPrice(event.target.value)} className="w-full rounded-xl border border-pos-line bg-pos-paper px-3 py-2.5 text-sm" />
        </label>
        {createDraft.isError ? <p role="alert" className="sm:col-span-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-pos-danger">{operatorErrorMessage(createDraft.error, 'Could not create the request. Try again.')}</p> : null}
        <div className="flex gap-2 sm:col-span-2">
          <button type="submit" disabled={createDraft.isPending} className="inline-flex items-center gap-2 rounded-xl bg-pos-brand px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"><Send className="h-3.5 w-3.5" />{createDraft.isPending ? 'Creating…' : 'Continue to pricing'}</button>
          <button type="button" onClick={() => setShowForm(false)} className="rounded-xl border border-pos-line px-4 py-2.5 text-xs font-bold text-pos-copy">Cancel</button>
        </div>
      </form> : <div>
        <p className="text-sm text-pos-copy">Set your real price for each garment under <strong>{draft.data?.categoryName || 'this category'}</strong>. Garments left blank stay at ₹0 until you fill them in later from here.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(draft.data?.garments || []).map((garment) => <label key={garment.garmentTypeId} className="flex items-center justify-between gap-3 rounded-xl border border-pos-line bg-pos-paper px-3 py-2"><span className="text-xs font-semibold text-pos-ink">{garment.garmentName} <span className="text-pos-copy">· {garment.unit}</span></span><span className="flex items-center gap-1 text-xs"><span className="text-pos-copy">₹</span><input type="number" min="0" step="1" value={rates[garment.garmentTypeId] || ''} onChange={(event) => setRates({ ...rates, [garment.garmentTypeId]: event.target.value })} className="w-20 rounded-lg border border-pos-line px-2 py-1 text-right" /></span></label>)}
        </div>
        {saveRates.isError ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-pos-danger">{operatorErrorMessage(saveRates.error, 'Could not save prices. Try again.')}</p> : null}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={saveRates.isPending} onClick={() => saveRates.mutate()} className="inline-flex items-center gap-2 rounded-xl bg-pos-brand px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"><Send className="h-3.5 w-3.5" />{saveRates.isPending ? 'Submitting…' : 'Submit for LNDRY review'}</button>
          <button type="button" onClick={() => { setShowForm(false); setDraftServiceId(undefined) }} className="rounded-xl border border-pos-line px-4 py-2.5 text-xs font-bold text-pos-copy">Do this later</button>
        </div>
      </div>}
    </div> : null}

    <div className="divide-y divide-pos-line">
      {myServices.isLoading ? <div className="p-8 text-center text-sm text-pos-copy">Loading your service requests…</div> : null}
      {!myServices.isLoading && !services.length ? <VisualEmptyState kind="orders" compact title="No service requests yet" detail="Services you request here will show up alongside your existing marketplace services." /> : null}
      {services.map((service) => <div key={service.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div><p className="font-bold text-pos-ink">{service.name}</p><p className="text-xs text-pos-copy">{service.categoryName || 'Uncategorised'}</p>{service.approvalStatus === 'REJECTED' && service.rejectionReason ? <p className="mt-1 text-xs text-pos-danger">{service.rejectionReason}</p> : null}</div>
        {statusBadge(service.approvalStatus)}
      </div>)}
    </div>
  </section>
}

function Metric({ icon, label, value, accent }: { icon?: React.ReactNode; label: string; value: string; accent: 'teal' | 'amber' | 'blue' | 'violet' | 'slate' }) {
  const colors = { teal: 'bg-pos-wash text-pos-ink', amber: 'bg-pos-warnwash text-pos-warn', blue: 'bg-pos-wash text-pos-copy', violet: 'bg-pos-wash text-pos-copy', slate: 'bg-pos-soft text-pos-copy' } as const
  return <div className="rounded-xl border border-pos-line bg-pos-paper p-3.5"><div className="flex items-start justify-between gap-3"><span className={cn('grid h-8 w-8 place-items-center rounded-xl', colors[accent])}>{icon && <span className="[&>svg]:h-4 [&>svg]:w-4">{icon}</span>}</span><p className="text-right text-xs font-bold text-pos-copy">{label}</p></div><p className="mt-3 text-xl font-bold tabular-nums text-pos-ink">{value}</p></div>
}

function CatalogueRow({ item, selected, onSelect }: { item: CatalogueItem; selected: boolean; onSelect: () => void }) {
  const low = item.stockQuantity <= item.lowStockThreshold
  return <button type="button" onClick={onSelect} className={cn('group block w-full px-4 py-4 text-left transition-colors hover:bg-pos-paper', selected ? 'bg-pos-wash' : 'bg-pos-paper')}>
    <div className="flex items-start gap-3">
      <span className={cn('mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full', !item.isAvailable ? 'bg-pos-brand' : low ? 'bg-pos-brand' : 'bg-pos-brand')} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><p className="font-bold text-pos-ink">{item.name || 'Old catalogue entry (no service linked)'}</p>{!item.name ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Not linked to a service — check before editing</span> : null}{item.categoryName ? <span className="rounded-full bg-pos-soft px-2 py-0.5 text-xs font-bold text-pos-copy">{item.categoryName}</span> : null}</div>
        <p className="mt-1 truncate text-xs text-pos-copy">{formatINR(item.price)}{item.salePrice !== undefined ? ` · sale ${formatINR(item.salePrice)}` : ''} · Stock {item.stockQuantity}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2"><span className={cn('rounded-full px-2 py-1 text-xs font-bold', item.isAvailable ? 'bg-pos-wash text-pos-ink' : 'bg-rose-50 text-pos-danger')}>{item.isAvailable ? 'Available' : 'Unavailable'}</span></div>
    </div>
  </button>
}

function ItemDetail({ item, canEdit, onSaveFields, onSaveStock, pending }: { item: CatalogueItem; canEdit: boolean; onSaveFields: (patch: Record<string, unknown>) => void; onSaveStock: (stockQuantity: number) => void; pending: boolean }) {
  const [price, setPrice] = useState(String(item.price ?? ''))
  const [salePrice, setSalePrice] = useState(String(item.salePrice ?? ''))
  const [costPrice, setCostPrice] = useState(String(item.costPrice ?? ''))
  const [lowStockThreshold, setLowStockThreshold] = useState(String(item.lowStockThreshold))
  const [maxOrderQty, setMaxOrderQty] = useState(String(item.maxOrderQty))
  const [isAvailable, setIsAvailable] = useState(item.isAvailable)
  const [stockQuantity, setStockQuantity] = useState(String(item.stockQuantity))

  // Reset local edit state whenever a different item is selected, or this
  // item's own server values change after a save — otherwise a prior item's
  // half-typed edits would bleed into the next selection.
  useEffect(() => {
    setPrice(String(item.price ?? '')); setSalePrice(String(item.salePrice ?? '')); setCostPrice(String(item.costPrice ?? ''))
    setLowStockThreshold(String(item.lowStockThreshold)); setMaxOrderQty(String(item.maxOrderQty)); setIsAvailable(item.isAvailable)
    setStockQuantity(String(item.stockQuantity))
  }, [item.id, item.updatedAt])

  return <div className="space-y-4 p-4">
    <div><p className="flex items-center gap-2 text-xs font-bold text-pos-copy"><Tag className="h-3.5 w-3.5" />{item.categoryName || 'Service'}</p><h2 className="mt-1 text-xl font-figure font-bold">{item.name || 'Old catalogue entry (no service linked)'}</h2>{item.sku ? <p className="mt-0.5 text-xs text-pos-copy">SKU {item.sku}</p> : null}<p className="mt-1 text-xs text-pos-copy">Updated {timeLabel(item.updatedAt)} · Approval {item.approvalStatus || 'unknown'}</p></div>

    <div className="space-y-3 rounded-xl border border-pos-line bg-pos-soft p-3.5">
      <p className="flex items-center gap-2 text-xs font-bold text-pos-copy"><IndianRupee className="h-3.5 w-3.5" />Pricing & availability</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Price" value={price} onChange={setPrice} disabled={!canEdit} />
        <Field label="Sale price" value={salePrice} onChange={setSalePrice} disabled={!canEdit} />
        <Field label="Cost price" value={costPrice} onChange={setCostPrice} disabled={!canEdit} />
        <Field label="Max order qty" value={maxOrderQty} onChange={setMaxOrderQty} disabled={!canEdit} />
      </div>
      <Field label="Low stock threshold" value={lowStockThreshold} onChange={setLowStockThreshold} disabled={!canEdit} />
      <label className="flex items-center gap-2 text-xs text-pos-copy"><input type="checkbox" aria-label="Available on the marketplace" checked={isAvailable} onChange={(event) => setIsAvailable(event.target.checked)} disabled={!canEdit} className="h-3.5 w-3.5 rounded border-pos-line bg-pos-soft" />Available on the marketplace</label>
      <button type="button" disabled={!canEdit || pending} onClick={() => onSaveFields({
        price: price.trim() === '' ? undefined : Number(price),
        salePrice: salePrice.trim() === '' ? undefined : Number(salePrice),
        costPrice: costPrice.trim() === '' ? undefined : Number(costPrice),
        lowStockThreshold: lowStockThreshold.trim() === '' ? undefined : Number(lowStockThreshold),
        maxOrderQty: maxOrderQty.trim() === '' ? undefined : Number(maxOrderQty),
        isAvailable,
      })} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-pos-brand px-3 py-2.5 text-xs font-bold text-pos-ink disabled:opacity-50"><Check className="h-3.5 w-3.5" />Save pricing & availability</button>
    </div>

    <div className="space-y-3 rounded-xl border border-pos-line bg-pos-soft p-3.5">
      <p className="flex items-center gap-2 text-xs font-bold text-pos-copy"><Boxes className="h-3.5 w-3.5" />Stock</p>
      <p className="text-xs leading-4 text-pos-copy">Stock is a separate, row-locked update on the marketplace — saved independently of pricing.</p>
      <Field label="Stock quantity" value={stockQuantity} onChange={setStockQuantity} disabled={!canEdit} />
      <button type="button" disabled={!canEdit || pending} onClick={() => onSaveStock(Number(stockQuantity) || 0)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-pos-line px-3 py-2.5 text-xs font-bold text-pos-copy hover:bg-pos-wash disabled:opacity-50"><Boxes className="h-3.5 w-3.5" />Save stock</button>
    </div>
  </div>
}

function Field({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  // Explicit aria-label rather than relying on the wrapping <label>+<span> to
  // supply an implicit accessible name — matches the convention already
  // established (and audited) in LaundryOnlineOrders.tsx's own number/date
  // inputs, not a new pattern invented here.
  return <label className="block"><span className="mb-1 block text-xs font-bold text-pos-copy">{label}</span><input type="number" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} className="w-full rounded-xl border border-pos-line bg-pos-soft px-2.5 py-2 text-xs text-pos-ink outline-none placeholder:text-pos-copy disabled:opacity-50" /></label>
}
