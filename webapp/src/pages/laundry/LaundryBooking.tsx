import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarDays, ChevronUp, Loader2, MapPin, Minus, PackagePlus, Pencil, Plus, RotateCcw, Search, Upload, UserPlus, Wallet, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError, OfflineQueuedError, apiGet, apiPatch, apiPost, apiPostOffline, operatorErrorMessage } from '@/lib/api'
import { useVendorAccess } from '@/lib/vendorAccess'
import PieceDetailsDialog from '@/components/laundry/PieceDetailsDialog'
import WeightDialog from '@/components/laundry/WeightDialog'
import { OfflineQueueIndicator } from '@/components/laundry/LaundryShell'
import BillPanel, { Adjustments, type BillLine } from '@/components/laundry/pos/BillPanel'
import BookedDialog from '@/components/laundry/pos/BookedDialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { garmentVisuals, lndryBrand } from '@/assets/generated/manifest'
import type { LaundryCatalogue, LaundryOrder, LaundryQuote } from '@/lib/laundry'
import { cn, formatMoney, localDateKey } from '@/lib/utils'
import { garmentImage } from '@/lib/garmentVisual'
import { composeOrderNotes, detailsFor as noteDetailsFor, parseOrderNotes } from '@/lib/orderNotes'
import type { PrintSettings } from '@/lib/laundryPrint'
import { printAndReport, printBookingDocuments, type BookingResult, type TagData } from '@/lib/bookingPrint'
import { canUseUi } from '@/lib/permissions'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { isWebOnly } from '@/lib/cloudAuth'

type CartLine = { garment: string; service: string; qty: number; color?: string; garmentType?: string; rateOverride?: number; pieceCount?: number; brand?: string; packaging?: string; defects?: string; alias?: string; breakdown?: Record<string, number>; stains?: string[]; remarks?: string }
type Customer = { id: string; name: string; phone: string; email?: string; address?: string }
type NewCustomerDraft = { name: string; phone: string; email: string; address: string }
const blankNewCustomer: NewCustomerDraft = { name: '', phone: '', email: '', address: '' }
type PreparedPaymentLink = { method: 'upi' | 'razorpay'; intent?: string }
type BookingDraft = { cart: Record<string, CartLine>; customer: Customer | null; newCustomerName: string; newCustomerPhone: string; deliveryAddress: string; serviceZone: string; containerCount?: number; deliveryMode: 'Pickup Order' | 'Home Delivery' | 'Express Delivery'; expectedDeliveryDate: string; charges: number; discounts: number; taxRate: number; chargeRuleIds: string[]; chargeRuleSelectionTouched?: boolean; discountRuleIds: string[]; taxRuleId: string; customChargeEnabled?: boolean; customChargeValue?: string; customDiscountType?: 'amount' | 'percentage'; customDiscountValue?: string; notes: string; walletAuth?: { requestId: string; amountPaise: number; holdExpiresAt: string } }
type HeldDraft = BookingDraft & { id: string; savedAt: string; paymentMode: 'Pay Later' | 'Cash' | 'UPI' | 'Card' | 'Bank'; paymentReference: string; serverHoldId?: string; holdCode?: string; ownership?: 'mine' | 'other' | 'expired' | 'unassigned' }
type ServerHold = { id: string; holdCode: string; status: 'Held' | 'Resumed' | 'Cancelled'; payload: HeldDraft; createdAt: string; ownership: 'mine' | 'other' | 'expired' | 'unassigned'; leaseExpiresAt?: string }
type HoldPresence = { leaseMinutes: number; totalHeld: number; mineActive: number; otherActive: number; expired: number; unassigned: number }
type RepeatOrder = { items: CartLine[]; fulfillmentMode?: 'Pickup Order' | 'Home Delivery' | 'Express Delivery'; serviceZone?: string; deliveryAddress?: string; notes?: string }
const DRAFT_KEY = 'epic-laundry-booking-draft-v1'
const HELD_DRAFTS_KEY = 'epic-laundry-held-drafts-v1'

// What this counter books most, so the everyday garments are one tap away. Kept on this computer only.
const POPULAR_KEY = 'lndry-pos-popular-v1'
function readPopular(): Record<string, number> {
  try { const saved = JSON.parse(window.localStorage.getItem(POPULAR_KEY) || '{}'); return saved && typeof saved === 'object' ? saved : {} } catch { return {} }
}
function countPopular(lines: CartLine[]): Record<string, number> {
  const next = readPopular()
  for (const line of lines) { const key = `${line.garment}:${line.service}`; next[key] = (Number(next[key]) || 0) + 1 }
  try { window.localStorage.setItem(POPULAR_KEY, JSON.stringify(next)) } catch { /* best effort */ }
  return next
}

/** "+91 98220 55641", "098220 55641" and "98220-55641" are all the same customer: 9822055641. Names are left alone. */
function cleanCustomerSearch(value: string): string {
  if (!/^[+\d\s()-]+$/.test(value)) return value
  const digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1)
  return digits
}
const MODES = [['Pickup Order', 'Pickup'], ['Home Delivery', 'Home'], ['Express Delivery', 'Express']] as const

export default function LaundryBooking() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const editOrderId = searchParams.get('edit')?.trim() || ''
  const isEditing = Boolean(editOrderId)
  const requestedReturnPath = searchParams.get('returnTo')
  const amendmentReturnPath = isEditing && requestedReturnPath === `/laundry/orders/${editOrderId}`
    ? requestedReturnPath
    : `/laundry/orders?order=${encodeURIComponent(editOrderId)}`
  const [cart, setCart] = useState<Record<string, CartLine>>({})
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [customerSearch, setCustomerSearch] = useState('')
  const [showNewCustomer, setShowNewCustomer] = useState(false)
  const [showQuickAddGarment, setShowQuickAddGarment] = useState(false)
  const [detailsFor, setDetailsFor] = useState<{ garment: string; service: string } | null>(null)
  const [weightFor, setWeightFor] = useState<{ garment: string; service: string; garmentName: string; serviceName: string; categoryName: string; image: string } | null>(null)
  const [newCustomerDraft, setNewCustomerDraft] = useState<NewCustomerDraft>(blankNewCustomer)
  const [newCustomerName, setNewCustomerName] = useState('')
  const [newCustomerPhone, setNewCustomerPhone] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [serviceZone, setServiceZone] = useState('')
  const [containerCount, setContainerCount] = useState('')
  const [photoPath, setPhotoPath] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [category, setCategory] = useState('all')
  const [service, setService] = useState('all')
  const [garmentSearch, setGarmentSearch] = useState('')
  const [deliveryMode, setDeliveryMode] = useState<'Pickup Order' | 'Home Delivery' | 'Express Delivery'>('Home Delivery')
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(defaultDeliveryDate())
  const [paymentMode, setPaymentMode] = useState<'Pay Later' | 'Cash' | 'UPI' | 'Card' | 'Bank'>('Pay Later')
  const [cashRegister, setCashRegister] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [charges, setCharges] = useState(0)
  const [discounts, setDiscounts] = useState(0)
  const [customChargeEnabled, setCustomChargeEnabled] = useState(false)
  const [customChargeValue, setCustomChargeValue] = useState('')
  const [customDiscountType, setCustomDiscountType] = useState<'' | 'amount' | 'percentage'>('')
  const [customDiscountValue, setCustomDiscountValue] = useState('')
  const [taxRate, setTaxRate] = useState(0)
  const [chargeRuleIds, setChargeRuleIds] = useState<string[]>([])
  const [chargeRuleSelectionTouched, setChargeRuleSelectionTouched] = useState(false)
  const [discountRuleIds, setDiscountRuleIds] = useState<string[]>([])
  const [taxRuleId, setTaxRuleId] = useState('')
  const [taxDefaultInitialized, setTaxDefaultInitialized] = useState(false)
  const [notes, setNotes] = useState('')
  const [orderTrayTab, setOrderTrayTab] = useState<'payment' | 'photos'>('payment')
  const [receipt, setReceipt] = useState<BookingResult | null>(null)
  const [draftRestored, setDraftRestored] = useState(false)
  const [editHydrated, setEditHydrated] = useState(false)
  const [heldDrafts, setHeldDrafts] = useState<HeldDraft[]>([])
  const [repeatPending, setRepeatPending] = useState(false)
  const [repeatNotice, setRepeatNotice] = useState('')
  const [quickAddNotice, setQuickAddNotice] = useState('')
  const [billOpen, setBillOpen] = useState(false)
  const [popular, setPopular] = useState(readPopular)
  const [savedOffline, setSavedOffline] = useState(false)
  const customerInput = useRef<HTMLInputElement>(null)
  const garmentInput = useRef<HTMLInputElement>(null)
  const dismissedNumber = useRef('')
  const focusGarments = () => { if (window.matchMedia('(pointer: fine)').matches) window.requestAnimationFrame(() => garmentInput.current?.focus()) }
  function chooseCustomer(next: Customer) {
    setCustomer(next); setNewCustomerName(''); setNewCustomerPhone(''); setCustomerSearch('')
    setDeliveryAddress((current) => current.trim() ? current : next.address || '')
    focusGarments()
  }
  // ── LNDRY wallet redemption at the counter ──────────────────────────────
  const access = useVendorAccess()
  const sessionQuery = useQuery({ queryKey: ['auth-session'], queryFn: () => apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const canCreateCustomer = canUseUi(sessionQuery.data?.user?.roles, 'customers.create')
  const canManageCatalogue = canUseUi(sessionQuery.data?.user?.roles, 'catalogue.manage')
  const [walletEnabled, setWalletEnabled] = useState(false)
  const [walletRequest, setWalletRequest] = useState<{ requestId: string; expiresAt: string } | null>(null)
  const [walletConfirmed, setWalletConfirmed] = useState<{ requestId: string; amountPaise: number; holdExpiresAt?: string } | null>(null)
  const [walletOtp, setWalletOtp] = useState('')
  const [walletError, setWalletError] = useState('')
  const cashShifts = useQuery({ queryKey: ['laundry-cash-shifts'], queryFn: () => apiGet<Array<{ id: string; status: string; register: string }>>('/laundry/cash-shifts'), enabled: paymentMode === 'Cash', retry: false })
  const printSettings = useQuery({ queryKey: ['laundry-booking-print-settings'], queryFn: () => apiGet<PrintSettings>('/laundry/print-settings'), retry: false })
  const serverHolds = useQuery({ queryKey: ['laundry-order-holds'], queryFn: () => apiGet<ServerHold[]>('/laundry/order-holds'), retry: false })
  const holdPresence = useQuery({ queryKey: ['laundry-order-hold-presence'], queryFn: () => apiGet<HoldPresence>('/laundry/order-holds/presence'), retry: false, refetchInterval: 30_000 })
  const resumeServerHold = useMutation({ mutationFn: (id: string) => apiPost<ServerHold>(`/laundry/order-holds/${id}/resume`, {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['laundry-order-holds'] }) })
  const claimServerHold = useMutation({ mutationFn: (id: string) => apiPost<ServerHold>(`/laundry/order-holds/${id}/claim`, {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['laundry-order-holds'] }) })

  useEffect(() => {
    if (isEditing) { setDraftRestored(true); return }
    try {
      const parsed = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || 'null') as Partial<BookingDraft> | null
      if (parsed) {
        if (parsed.cart && typeof parsed.cart === 'object') setCart(parsed.cart as Record<string, CartLine>)
        if (parsed.customer) setCustomer(parsed.customer)
        if (typeof parsed.newCustomerName === 'string') setNewCustomerName(parsed.newCustomerName)
        if (typeof parsed.newCustomerPhone === 'string') setNewCustomerPhone(parsed.newCustomerPhone)
        if (typeof parsed.deliveryAddress === 'string') setDeliveryAddress(parsed.deliveryAddress)
        if (typeof parsed.serviceZone === 'string') setServiceZone(parsed.serviceZone)
        if (typeof parsed.containerCount === 'number') setContainerCount(String(parsed.containerCount))
        if (parsed.deliveryMode) setDeliveryMode(parsed.deliveryMode)
        if (typeof parsed.expectedDeliveryDate === 'string') setExpectedDeliveryDate(parsed.expectedDeliveryDate)
        if (typeof parsed.charges === 'number') setCharges(parsed.charges)
        if (typeof parsed.discounts === 'number') setDiscounts(parsed.discounts)
        if (typeof parsed.customChargeEnabled === 'boolean') setCustomChargeEnabled(parsed.customChargeEnabled)
        if (typeof parsed.customChargeValue === 'string') setCustomChargeValue(parsed.customChargeValue)
        if (parsed.customDiscountType === 'amount' || parsed.customDiscountType === 'percentage') setCustomDiscountType(parsed.customDiscountType)
        if (typeof parsed.customDiscountValue === 'string') setCustomDiscountValue(parsed.customDiscountValue)
        if (typeof parsed.taxRate === 'number') setTaxRate(parsed.taxRate)
        if (Array.isArray(parsed.chargeRuleIds)) setChargeRuleIds(parsed.chargeRuleIds)
        if (typeof parsed.chargeRuleSelectionTouched === 'boolean') setChargeRuleSelectionTouched(parsed.chargeRuleSelectionTouched)
        else if (Array.isArray(parsed.chargeRuleIds) && parsed.chargeRuleIds.length > 0) setChargeRuleSelectionTouched(true)
        if (Array.isArray(parsed.discountRuleIds)) setDiscountRuleIds(parsed.discountRuleIds)
        if (typeof parsed.taxRuleId === 'string') setTaxRuleId(parsed.taxRuleId)
        if (typeof parsed.notes === 'string') setNotes(parsed.notes)
        // A customer's wallet approval survives a reload / refresh while it is still valid (it lasts 15 minutes and
        // nothing has been debited), so the operator is not sent back to ask for a new code.
        const auth = parsed.walletAuth
        if (auth && typeof auth.requestId === 'string' && auth.holdExpiresAt && new Date(auth.holdExpiresAt).getTime() > Date.now()) setWalletConfirmed(auth)
      }
    } catch { /* a corrupt draft is ignored and replaced by the next save */ }
    try {
      const held = JSON.parse(window.localStorage.getItem(HELD_DRAFTS_KEY) || '[]')
      if (Array.isArray(held)) setHeldDrafts(held.slice(0, 10) as HeldDraft[])
    } catch { /* corrupt held drafts are ignored */ }
    setDraftRestored(true)
  }, [isEditing])
  useEffect(() => {
    if (!draftRestored || isEditing) return
    const draft: BookingDraft = { cart, customer, newCustomerName, newCustomerPhone, deliveryAddress, serviceZone, containerCount: containerCount === '' ? undefined : Number(containerCount), deliveryMode, expectedDeliveryDate, charges, discounts, taxRate, chargeRuleIds, chargeRuleSelectionTouched, discountRuleIds, taxRuleId, customChargeEnabled, customChargeValue, customDiscountType: customDiscountType || undefined, customDiscountValue, notes, walletAuth: walletConfirmed?.holdExpiresAt ? { requestId: walletConfirmed.requestId, amountPaise: walletConfirmed.amountPaise, holdExpiresAt: walletConfirmed.holdExpiresAt } : undefined }
    try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)) } catch { /* local storage is best effort */ }
  }, [draftRestored, isEditing, cart, customer, newCustomerName, newCustomerPhone, deliveryAddress, serviceZone, containerCount, deliveryMode, expectedDeliveryDate, charges, discounts, taxRate, chargeRuleIds, chargeRuleSelectionTouched, discountRuleIds, taxRuleId, customChargeEnabled, customChargeValue, customDiscountType, customDiscountValue, notes, walletConfirmed])
  useEffect(() => {
    if (!serverHolds.data) return
    const remote = serverHolds.data.filter((hold) => hold.status === 'Held').map((hold) => ({ ...hold.payload, id: `server-${hold.id}`, serverHoldId: hold.id, holdCode: hold.holdCode, savedAt: hold.createdAt, ownership: hold.ownership }))
    setHeldDrafts((previous) => {
      const local = previous.filter((item) => !item.serverHoldId)
      const next = [...remote, ...local].slice(0, 10)
      try { window.localStorage.setItem(HELD_DRAFTS_KEY, JSON.stringify(local.slice(0, 10))) } catch { /* best effort */ }
      return next
    })
  }, [serverHolds.data])

  const catalogueQuery = useQuery({ queryKey: ['laundry-catalogue'], queryFn: () => apiGet<LaundryCatalogue>('/laundry/catalogue') })
  const orderForEdit = useQuery({
    queryKey: ['laundry-order-for-builder-edit', editOrderId],
    queryFn: () => apiGet<LaundryOrder>(`/laundry/orders/${editOrderId}`),
    enabled: isEditing,
    retry: false,
    gcTime: 0, // always edit the order as it is now, never a copy from before its last status change
  })
  const customerQuery = useQuery({ queryKey: ['laundry-customers', customerSearch], queryFn: () => apiGet<Customer[]>(`/laundry/customers?search=${encodeURIComponent(customerSearch)}`), enabled: customerSearch.trim().length >= 2 })
  const createCustomer = useMutation({
    mutationFn: (draft: NewCustomerDraft) => apiPost<Customer>('/laundry/customers', { ...draft, openingBalance: 0, preferredContact: 'Phone', marketingConsent: false }),
    onSuccess: (created) => {
      setShowNewCustomer(false)
      chooseCustomer(created)
      setNewCustomerDraft(blankNewCustomer)
      void queryClient.invalidateQueries({ queryKey: ['laundry-customers'] })
    },
  })
  const quickAddGarment = useMutation({
    mutationFn: (input: { garment: { name: string; code?: string; category: string; unit: string; hsn?: string; visualKey: string; photo: string }; service: string; rate: number }) => apiPost<{ garment: { id: string }; price: { id?: string } }>('/laundry/catalogue/quick-add', input),
    onSuccess: async (saved, input) => {
      await queryClient.invalidateQueries({ queryKey: ['laundry-catalogue'] })
      const key = `${saved.garment.id}:${input.service}`
      if (input.garment.unit === 'Kilogram') {
        const serviceName = catalogue?.services.find((item) => item.id === input.service)?.name || ''
        const categoryName = catalogue?.categories.find((item) => item.id === input.garment.category)?.name || ''
        setWeightFor({ garment: saved.garment.id, service: input.service, garmentName: input.garment.name, serviceName, categoryName, image: input.garment.photo || '' })
      } else setCart((previous) => previous[key] ? previous : { ...previous, [key]: { garment: saved.garment.id, service: input.service, qty: 1 } })
      setCategory('all')
      setService('all')
      setGarmentSearch('')
      setShowQuickAddGarment(false)
      setQuickAddNotice('Garment and service price saved. Added to this order draft; no order has been booked.')
    },
  })
  const newCustomerPhoneDigits = newCustomerDraft.phone.replace(/\D/g, '')
  const canSaveNewCustomer = Boolean(newCustomerDraft.name.trim()) && newCustomerPhoneDigits.length >= 6 && newCustomerPhoneDigits.length <= 15 && !createCustomer.isPending
  function closeNewCustomerDialog() {
    if (createCustomer.isPending) return
    dismissedNumber.current = searchDigits
    setShowNewCustomer(false)
    createCustomer.reset()
  }
  function openNewCustomerDialog() {
    const search = customerSearch.trim()
    const digits = search.replace(/\D/g, '')
    const searchIsPhone = digits.length >= 6 && digits.length >= search.replace(/\s/g, '').length * 0.6
    createCustomer.reset()
    setNewCustomerDraft({
      ...blankNewCustomer,
      name: newCustomerName.trim() || (!searchIsPhone ? search : ''),
      phone: newCustomerPhone.trim() || (searchIsPhone ? search : ''),
    })
    setShowNewCustomer(true)
  }
  function submitNewCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canSaveNewCustomer) createCustomer.mutate(newCustomerDraft)
  }
  // A local search only ever finds customers this desktop has already
  // saved — it can never find a real LNDRY App customer who's never
  // bought here before. This asks the real backend directly, so a phone
  // that's already a real account still resolves to a real person instead
  // of forcing a "new customer" walk-in re-entry every time.
  const searchDigits = customerSearch.replace(/\D/g, '')
  const remoteMatchQuery = useQuery({
    queryKey: ['laundry-customers-remote', searchDigits],
    queryFn: () => apiGet<{ match: { userId: string; name?: string; phone: string } | null }>(`/laundry/customers/remote-lookup?phone=${encodeURIComponent(searchDigits)}`),
    enabled: searchDigits.length >= 8 && access.appSync,
  })
  const remoteMatch = access.appSync && remoteMatchQuery.data?.match && !(customerQuery.data || []).some((result) => result.phone.replace(/\D/g, '') === remoteMatchQuery.data!.match!.phone)
    ? remoteMatchQuery.data.match
    : null
  const adoptRemoteCustomer = useMutation({
    mutationFn: (match: { userId: string; name?: string; phone: string }) => apiPost<Customer>('/laundry/customers/adopt-remote', match),
    onSuccess: (created) => { chooseCustomer(created); void queryClient.invalidateQueries({ queryKey: ['laundry-customers'] }) },
  })
  // A full number answers itself: a saved customer is selected, an unknown one opens the new-customer form with the
  // number filled in. A number that already has an LNDRY app account is offered instead, so no duplicate is made.
  const localMatches = customerQuery.data
  const remoteSettled = !access.appSync || remoteMatchQuery.isSuccess
  useEffect(() => {
    if (customer || isEditing || searchDigits.length !== 10 || customerSearch !== searchDigits || !localMatches || customerQuery.isFetching) return
    const exact = localMatches.filter((item) => item.phone.replace(/\D/g, '').slice(-10) === searchDigits)
    if (exact.length === 1) { chooseCustomer(exact[0]); return }
    if (localMatches.length || !access.loaded || !remoteSettled || remoteMatch || !canCreateCustomer || showNewCustomer || dismissedNumber.current === searchDigits) return
    openNewCustomerDialog()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer, isEditing, searchDigits, customerSearch, localMatches, customerQuery.isFetching, access.loaded, remoteSettled, remoteMatch, canCreateCustomer, showNewCustomer])
  useEffect(() => { if (!isEditing && window.matchMedia('(pointer: fine)').matches) customerInput.current?.focus() }, [isEditing])
  // Someone dropping off often also has clothes waiting: show those orders as soon as the customer is known.
  const customerProfile = useQuery({
    queryKey: ['laundry-counter-customer', customer?.id],
    queryFn: () => apiGet<{ orders: Array<RepeatOrder & { id: string; orderNumber: string; state: string; grandTotal: number; paymentStatus: string }> }>(`/laundry/customers/${customer!.id}`),
    enabled: Boolean(customer?.id) && !isEditing, retry: false,
  })
  const waitingOrders = (customerProfile.data?.orders || []).filter((order) => order.state === 'Ready')
  useEffect(() => {
    const order = orderForEdit.data
    if (!isEditing || !order || editHydrated) return
    if (!catalogueQuery.data) return
    const saved = parseOrderNotes(order.notes)
    const idByName = new Map(catalogueQuery.data.garments.map((item) => [item.name.toLowerCase(), item.id]))
    const nextCart: Record<string, CartLine> = Object.fromEntries(order.items.filter((item) => item.garment && item.service && Number(item.qty) > 0).map((item) => {
      const { name: _name, qty: _qty, inside, ...details } = noteDetailsFor(saved.lines, item.garmentName, item.qty) || { name: '', qty: 0, inside: [] }
      const breakdown = Object.fromEntries(inside.flatMap((piece) => { const id = idByName.get(piece.name.toLowerCase()); return id ? [[id, piece.count]] : [] }))
      return [`${item.garment}:${item.service}`, { ...details, breakdown: Object.keys(breakdown).length ? breakdown : undefined, garment: item.garment!, service: item.service!, qty: item.qty, color: item.color || details.color, garmentType: item.garmentType, rateOverride: item.rateOverride }]
    }))
    setCart(nextCart)
    setCustomer({ id: order.customer.id || '', name: order.customer.name, phone: order.customer.phone, address: order.deliveryAddress })
    setCustomerSearch('')
    setNewCustomerName('')
    setNewCustomerPhone('')
    setDeliveryAddress(order.deliveryAddress || '')
    setServiceZone(order.serviceZone || '')
    setDeliveryMode(order.fulfillmentMode as 'Pickup Order' | 'Home Delivery' | 'Express Delivery')
    setExpectedDeliveryDate(order.expectedDeliveryDate)
    setCharges(order.charges)
    setDiscounts(order.discounts)
    setTaxRate(order.taxRate)
    setNotes(saved.remarks)
    setPaymentMode('Pay Later')
    setPaymentReference('')
    setEditHydrated(true)
  }, [editHydrated, isEditing, orderForEdit.data, catalogueQuery.data])
  const items = useMemo(() => Object.values(cart), [cart])
  const expressChargeRule = catalogueQuery.data?.chargeRules.find((rule) => rule.expressCharge && rule.active !== false)
  useEffect(() => {
    if (!draftRestored || isEditing || !catalogueQuery.data || chargeRuleSelectionTouched || deliveryMode !== 'Express Delivery' || chargeRuleIds.length > 0 || !expressChargeRule) return
    setChargeRuleIds([expressChargeRule.id])
  }, [chargeRuleIds.length, chargeRuleSelectionTouched, catalogueQuery.data, deliveryMode, draftRestored, expressChargeRule, isEditing])
  function changeDeliveryMode(mode: 'Pickup Order' | 'Home Delivery' | 'Express Delivery') {
    if (mode === 'Express Delivery') {
      if (expressChargeRule) setChargeRuleIds([expressChargeRule.id])
    } else {
      const expressRuleIds = new Set((catalogueQuery.data?.chargeRules || []).filter((rule) => rule.expressCharge).map((rule) => rule.id))
      setChargeRuleIds((current) => current.filter((id) => !expressRuleIds.has(id)))
    }
    setChargeRuleSelectionTouched(false)
    setDeliveryMode(mode)
  }
  // On the website a booked order is re-priced by the backend itself (same charges, discounts and GST as booked), so an
  // edit shows exactly the total that saving will store. Work already started = garments locked.
  const editedOrder = isEditing ? orderForEdit.data : undefined
  const itemsChanged = useMemo(() => {
    if (!editedOrder) return false
    const before = new Map(editedOrder.items.map((item) => [`${item.garment}:${item.service}`, item.qty]))
    return items.length !== before.size || items.some((item) => before.get(`${item.garment}:${item.service}`) !== item.qty)
  }, [editedOrder, items])
  const itemsLocked = Boolean(isWebOnly && editedOrder && !['Booked', 'Picked Up'].includes(editedOrder.state))
  const quoteQuery = useQuery({
    queryKey: ['laundry-quote', editOrderId, editedOrder?.version, itemsChanged, JSON.stringify(items.map((item) => [item.garment, item.service, item.qty, item.rateOverride])), customer?.id, charges, discounts, taxRate, deliveryMode, chargeRuleIds, discountRuleIds, taxRuleId],
    queryFn: async (): Promise<LaundryQuote> => {
      if (isWebOnly && editedOrder) {
        if (itemsChanged) return apiPost<LaundryQuote>(`/laundry/orders/${editOrderId}/edit-preview`, { items })
        const { items: lines, subtotal, charges: charge, discounts: discount, taxRate: rate, taxAmount, grandTotal, breakdown } = editedOrder
        return { items: lines, subtotal, charges: charge, discounts: discount, taxable: subtotal + charge - discount, taxRate: rate, taxAmount, grandTotal, breakdown: breakdown || { charges: [], discounts: [], tax: null } }
      }
      return apiPost<LaundryQuote>('/laundry/quote', { items, customerId: customer?.id, charges, discounts, taxRate, chargeRuleIds, discountRuleIds, taxRuleId })
    },
    enabled: items.length > 0 && (!isEditing || editHydrated),
    placeholderData: keepPreviousData, // keep the last total on screen (dimmed) while the new one is calculated
    retry: false,
  })
  const quote = items.length ? quoteQuery.data : undefined
  const quoteRefreshing = quoteQuery.isPlaceholderData || (items.length > 0 && quoteQuery.isFetching)
  useEffect(() => {
    if (!customChargeEnabled) return
    setCharges(Math.max(0, Number(customChargeValue) || 0))
  }, [customChargeEnabled, customChargeValue])
  useEffect(() => {
    if (!customDiscountType) return
    const value = Math.max(0, Number(customDiscountValue) || 0)
    const next = customDiscountType === 'percentage'
      ? (value > 100 ? 0 : Math.round(((quoteQuery.data?.subtotal || 0) * value) * 100) / 10_000)
      : value
    setDiscounts(next)
  }, [customDiscountType, customDiscountValue, quoteQuery.data?.subtotal])
  const runningTotalPaise = Math.round((quote?.grandTotal || 0) * 100)
  // Only a customer that resolved to (or was adopted as) a real LNDRY App
  // account has a real wallet to redeem from — a plain local walk-in never
  // does, and this lookup would just 404 for them, so it isn't attempted.
  const walletBalanceQuery = useQuery({
    queryKey: ['wallet-balance', customer?.phone],
    queryFn: async () => {
      try {
        return await apiPost<{ userId: string; name: string; balancePaise: number }>('/marketplace/cloud/wallet/lookup', { phone: customer!.phone })
      } catch (error) {
        // Refused because the vendor's type changed under us: pick up the current type right now, not at the next refresh.
        if (error instanceof ApiError && error.code === 'VENDOR_TIER_RESTRICTED') void queryClient.invalidateQueries({ queryKey: ['vendor-access'] })
        throw error
      }
    },
    enabled: Boolean(customer?.phone) && !walletConfirmed && access.walletAccess,
    retry: false,
  })
  // A Standard vendor has no LNDRY-wallet access — nothing from the wallet is ever shown or offered.
  const walletBalance = access.walletAccess ? walletBalanceQuery.data : undefined
  const walletProposedPaise = Math.max(0, Math.min(walletBalance?.balancePaise || 0, runningTotalPaise))
  // Say WHY there is nothing to offer, instead of the wallet option silently not appearing.
  const walletLookupFailed = access.walletAccess && walletBalanceQuery.isError && (walletBalanceQuery.error as { code?: string })?.code !== 'NOT_FOUND'
  const walletNote = walletBalance && walletBalance.balancePaise <= 0 ? 'The LNDRY wallet is empty.' : walletLookupFailed ? operatorErrorMessage(walletBalanceQuery.error, 'The LNDRY wallet could not be checked.') : ''
  const createWalletRequest = useMutation({
    mutationFn: () => apiPost<{ requestId: string; expiresAt: string }>('/marketplace/cloud/wallet/redemption-requests', { customerUserId: walletBalanceQuery.data!.userId, amountPaise: walletProposedPaise }),
    onSuccess: (created) => { setWalletRequest(created); setWalletError('') },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.code === 'VENDOR_TIER_RESTRICTED') void queryClient.invalidateQueries({ queryKey: ['vendor-access'] })
      setWalletError(operatorErrorMessage(error, 'Could not start a wallet redemption for this customer.')); setWalletEnabled(false)
    },
  })
  const confirmWalletRequest = useMutation({
    mutationFn: () => apiPost<{ requestId: string; amountPaise: number; holdExpiresAt?: string }>(`/marketplace/cloud/wallet/redemption-requests/${walletRequest!.requestId}/confirm`, { otp: walletOtp }),
    onSuccess: (confirmed) => { setWalletConfirmed(confirmed); setWalletRequest(null); setWalletOtp(''); setWalletError('') },
    onError: (error: Error) => setWalletError(operatorErrorMessage(error, 'That code did not match — ask the customer to check their app and try again.')),
  })
  const cancelWalletRequest = useMutation({
    mutationFn: () => apiPost(`/marketplace/cloud/wallet/redemption-requests/${walletRequest!.requestId}/cancel`, {}),
    onSuccess: () => { setWalletRequest(null); setWalletOtp(''); setWalletEnabled(false); setWalletError('') },
  })
  function toggleWallet(next: boolean) {
    setWalletEnabled(next)
    setWalletError('')
    if (next && walletBalance && walletProposedPaise > 0 && !walletRequest && !walletConfirmed) createWalletRequest.mutate()
    else if (!next && walletRequest) cancelWalletRequest.mutate()
  }
  function clearWalletRedemption() {
    if (walletRequest) cancelWalletRequest.mutate()
    // The customer's approval only RESERVED the amount (nothing was debited): removing it releases the reservation
    // right away instead of leaving it to lapse on its own.
    if (walletConfirmed) void apiPost(`/marketplace/cloud/wallet/redemption-requests/${walletConfirmed.requestId}/cancel`, {}).catch(() => undefined)
    setWalletEnabled(false); setWalletConfirmed(null); setWalletOtp(''); setWalletError('')
  }
  // If the vendor's type takes the wallet away while a code is out, withdraw that request so the customer's app
  // is not left showing it (a redemption the customer ALREADY confirmed stays applied — it was debited legitimately).
  useEffect(() => {
    if (!access.loaded || access.walletAccess) return
    setWalletEnabled(false)
    if (walletRequest) cancelWalletRequest.mutate()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.loaded, access.walletAccess])
  async function createPieceGarment(input: { name: string; code?: string; category: string; photo?: string; visualKey?: string }) {
    const saved = await apiPost<{ id: string }>('/laundry/catalogue/garments', { name: input.name, code: input.code, category: input.category, unit: 'Piece', photo: input.photo || (input.visualKey ? garmentVisuals[input.visualKey as keyof typeof garmentVisuals] : undefined), visual_key: input.visualKey, active: true })
    await queryClient.invalidateQueries({ queryKey: ['laundry-catalogue'] })
    return saved.id
  }
  function openLineDetails(garmentId: string, serviceId: string): boolean {
    const garment = garmentById.get(garmentId); const price = catalogue?.prices.find((item) => item.garment === garmentId && item.service === serviceId && !item.customer)
    if (!garment || !price) return false
    if (garment.unit === 'Kilogram') { setWeightFor({ garment: garmentId, service: serviceId, garmentName: price.garmentName, serviceName: price.serviceName, categoryName: garment.categoryName, image: garmentImage(garment) }); return true }
    if (['Piece', 'Pair'].includes(garment.unit)) { setDetailsFor({ garment: garmentId, service: serviceId }); return true }
    return false
  }
  const composeNotes = () => composeOrderNotes(notes, items, garmentById)
  const booking = useMutation({
    mutationFn: () => apiPostOffline<BookingResult>('/laundry/orders', {
      customer: customer ? { id: customer.id, address: deliveryAddress || customer.address } : { name: newCustomerName, phone: newCustomerPhone, address: deliveryAddress },
      items, containerCount: containerCount === '' ? undefined : Number(containerCount), expectedDeliveryDate, fulfillmentMode: deliveryMode, serviceZone, cashRegister: paymentMode === 'Cash' ? cashRegister || undefined : undefined, paymentMode, paymentReference, charges, discounts, taxRate, chargeRuleIds, discountRuleIds, taxRuleId, notes: composeNotes(), photoPaths: photoPath,
      walletRedemption: walletConfirmed ? { requestId: walletConfirmed.requestId, amountPaise: walletConfirmed.amountPaise } : undefined,
    }, 'laundry_order'),
    onError: (error: Error) => {
      // No internet: the order is safely queued and will be sent. Clear the bill so it is not booked a second time.
      if (error instanceof OfflineQueuedError) { setPopular(countPopular(items)); clearDraftToDefaults(); setBillOpen(false); setSavedOffline(true); booking.reset(); return }
      // The wallet approval lapsed / the wallet changed: nothing was taken, the approval is unusable — clear it so the
      // operator can ask the customer to approve again (the message says exactly that).
      if (error instanceof ApiError && /^(WALLET_|INSUFFICIENT_BALANCE)/.test(error.code || '')) { setWalletConfirmed(null); setWalletEnabled(false) }
    },
    onSuccess: (result) => {
      setPopular(countPopular(items)); setBillOpen(false); setSavedOffline(false); setRepeatNotice(''); setQuickAddNotice('')
      const printAction = printSettings.data?.afterBooking || 'ask'
      // Straight to the Orders section with this order open; its page shows "booked" and the print buttons.
      if (result.order?.id) { if (printAction !== 'open-print-centre') navigate(`/laundry/orders/${encodeURIComponent(result.order.id)}`, { state: { justBooked: true } }) } else setReceipt(result)
      setCart({}); setCustomer(null); setCustomerSearch(''); setNewCustomerName(''); setNewCustomerPhone(''); setDeliveryAddress(''); setServiceZone(''); setContainerCount(''); setPhotoPath(''); setPhotoError(''); setPaymentReference(''); setCashRegister(''); setPaymentMode('Pay Later'); setNotes(''); setCharges(0); setDiscounts(0); setChargeRuleIds([]); setChargeRuleSelectionTouched(false); setDiscountRuleIds([]); setTaxRuleId(''); setCustomChargeEnabled(false); setCustomChargeValue(''); setCustomDiscountType(''); setCustomDiscountValue('')
      setWalletEnabled(false); setWalletRequest(null); setWalletConfirmed(null); setWalletOtp(''); setWalletError('')
      try { window.localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
      queryClient.invalidateQueries({ queryKey: ['laundry-dashboard'] }); queryClient.invalidateQueries({ queryKey: ['laundry-orders'] }); queryClient.invalidateQueries({ queryKey: ['laundry-customers'] }); queryClient.invalidateQueries({ queryKey: ['laundry-counter-customer'] })
      if (paymentMode === 'Cash') {
        queryClient.invalidateQueries({ queryKey: ['cash-shift-current'] })
        queryClient.invalidateQueries({ queryKey: ['cash-shifts'] })
        queryClient.invalidateQueries({ queryKey: ['cash-close-drill'] })
      }
      if (printAction === 'open-print-centre' && result.order?.id) navigate(`/laundry/print-centre?order=${encodeURIComponent(result.order.id)}`)
      if (printAction === 'auto-print' && (result.tags?.length || result.containerTags?.length)) void printBookingDocuments(result, result.tags?.length ? 'tags' : 'bag-tags')
    },
  })
  const saveControlledEdit = useMutation({
    mutationFn: () => apiPatch<LaundryOrder>(`/laundry/orders/${editOrderId}`, {
      items,
      itemsChanged,
      expectedDeliveryDate,
      fulfillmentMode: deliveryMode,
      charges,
      discounts,
      taxRate,
      chargeRuleIds,
      discountRuleIds,
      taxRuleId,
      notes: composeNotes(),
      deliveryAddress,
      serviceZone,
      expectedVersion: orderForEdit.data?.version,
    }),
    onSuccess: (order) => {
      try { window.localStorage.removeItem(DRAFT_KEY) } catch { /* best effort */ }
      queryClient.invalidateQueries({ queryKey: ['laundry-dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['laundry-orders'] })
      queryClient.invalidateQueries({ queryKey: ['laundry-order', editOrderId] })
      queryClient.invalidateQueries({ queryKey: ['laundry-order-payments', editOrderId] })
      queryClient.invalidateQueries({ queryKey: ['laundry-order-for-builder-edit', editOrderId] })
      queryClient.invalidateQueries({ queryKey: ['laundry-reports'] })
      navigate(amendmentReturnPath)
    },
  })
  const preparePaymentLink = useMutation({
    mutationFn: () => apiPost<PreparedPaymentLink>('/payments/link', {
      amount: Math.max(0, (quoteQuery.data?.grandTotal || 0) - (walletConfirmed?.amountPaise || 0) / 100),
      description: `Epic Laundry order${customer?.name ? ` · ${customer.name}` : ''}`,
    }),
  })

  const catalogue = catalogueQuery.data
  useEffect(() => {
    if (taxDefaultInitialized || !draftRestored || !catalogue || printSettings.isLoading) return
    // GST is only defaulted after the store has positively opted into GST mode.
    // This keeps an unregistered store from accidentally charging tax.
    if (printSettings.data?.taxMode === 'gst' && !taxRuleId && taxRate === 0) {
      const standardLaundryGst = catalogue.taxRules.find((rule) => rule.rate === 18 && /laundry|9997/i.test(rule.name))
      if (standardLaundryGst) setTaxRuleId(standardLaundryGst.id)
      else setTaxRate(18)
    }
    setTaxDefaultInitialized(true)
  }, [catalogue, draftRestored, printSettings.data?.taxMode, printSettings.isLoading, taxDefaultInitialized, taxRate, taxRuleId])
  const garmentById = useMemo(() => new Map((catalogue?.garments || []).map((item) => [item.id, item])), [catalogue])
  const hasBulkItems = useMemo(() => items.some((item) => !['Piece', 'Pair'].includes(garmentById.get(item.garment)?.unit || 'Piece')), [items, garmentById])
  useEffect(() => { if (!hasBulkItems && containerCount !== '') setContainerCount('') }, [hasBulkItems, containerCount])
  const popularKeys = useMemo(() => Object.entries(popular).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([key]) => key), [popular])
  const visiblePrices = useMemo(() => (catalogue?.prices || []).filter((price) => {
    const garment = garmentById.get(price.garment)
    // A counter catalogue can have sub-categories (picking a category also shows its sub-categories), switched-off items and customer-only prices (applied at pricing time, not listed).
    const categoryIds = new Set([category, ...(catalogue?.categories || []).filter((item) => item.parentId === category).map((item) => item.id)])
    const serviceActive = (catalogue?.services || []).find((item) => item.id === price.service)?.active !== false
    return garment && garment.active !== false && price.active !== false && Number(price.rate) > 0 && serviceActive && !price.customer && (category === 'all' || (category === 'popular' ? popularKeys.includes(`${price.garment}:${price.service}`) : categoryIds.has(garment.category))) && (service === 'all' || price.service === service) && `${price.garmentName} ${price.serviceName}`.toLowerCase().includes(garmentSearch.trim().toLowerCase())
  }).sort((a, b) => category === 'popular' ? popularKeys.indexOf(`${a.garment}:${a.service}`) - popularKeys.indexOf(`${b.garment}:${b.service}`) : 0), [catalogue, garmentById, category, service, garmentSearch, popularKeys])

  function adjustLine(garment: string, serviceId: string, change: number) {
    const key = `${garment}:${serviceId}`
    setCart((previous) => {
      const next = { ...previous }; const line = next[key]
      const unit = garmentById.get(garment)?.unit || 'Piece'; const step = unit === 'Kilogram' ? 0.1 : unit === 'Square Foot' ? 0.25 : 1
      const qty = line ? Math.round((line.qty + change * step) * 1000) / 1000 : change > 0 ? 1 : 0
      if (qty <= 0) delete next[key]; else next[key] = { ...line, garment, service: serviceId, qty }
      return next
    })
  }
  function setLineQuantity(garment: string, serviceId: string, value: string) {
    const key = `${garment}:${serviceId}`; const unit = garmentById.get(garment)?.unit || 'Piece'; const parsed = Number(value); if (!Number.isFinite(parsed) || parsed <= 0) return
    const qty = ['Piece', 'Pair'].includes(unit) ? Math.round(parsed) : Math.round(parsed * 1000) / 1000
    setCart((previous) => ({ ...previous, [key]: { ...previous[key], garment, service: serviceId, qty } }))
  }
  function currentDraft(): BookingDraft {
    return { cart, customer, newCustomerName, newCustomerPhone, deliveryAddress, serviceZone, containerCount: containerCount === '' ? undefined : Number(containerCount), deliveryMode, expectedDeliveryDate, charges, discounts, taxRate, chargeRuleIds, chargeRuleSelectionTouched, discountRuleIds, taxRuleId, customChargeEnabled, customChargeValue, customDiscountType: customDiscountType || undefined, customDiscountValue, notes }
  }
  function clearCurrentDraft() {
    setCart({}); setCustomer(null); setCustomerSearch(''); setNewCustomerName(''); setNewCustomerPhone(''); setDeliveryAddress(''); setServiceZone(''); setContainerCount(''); setPhotoPath(''); setPhotoError(''); setPaymentReference(''); setPaymentMode('Pay Later'); setNotes(''); setChargeRuleIds([]); setChargeRuleSelectionTouched(false); setDiscountRuleIds([]); setTaxRuleId(''); setCustomChargeEnabled(false); setCustomChargeValue(''); setCustomDiscountType(''); setCustomDiscountValue('')
    try { window.localStorage.removeItem(DRAFT_KEY) } catch { /* best effort */ }
  }
  function clearDraftToDefaults() {
    clearCurrentDraft()
    clearWalletRedemption()
    setShowNewCustomer(false); setNewCustomerDraft(blankNewCustomer)
    setCategory('all'); setService('all'); setGarmentSearch('')
    setDeliveryMode('Home Delivery'); setExpectedDeliveryDate(defaultDeliveryDate())
    setCharges(0); setDiscounts(0); setTaxRate(0); setTaxDefaultInitialized(false)
    setCashRegister(''); setRepeatNotice(''); setQuickAddNotice('')
  }
  async function holdCurrentDraft() {
    if (isEditing || (!items.length && !customer && !newCustomerName.trim())) return
    const held: HeldDraft = { ...currentDraft(), id: `hold-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, savedAt: new Date().toISOString(), paymentMode, paymentReference }
    try {
      await apiPost<ServerHold>('/laundry/order-holds', held)
      await queryClient.invalidateQueries({ queryKey: ['laundry-order-holds'] })
    } catch {
      setHeldDrafts((previous) => { const next = [held, ...previous.filter((item) => !item.serverHoldId)].slice(0, 10); try { window.localStorage.setItem(HELD_DRAFTS_KEY, JSON.stringify(next)) } catch { /* best effort */ }; return next })
    }
    clearCurrentDraft()
  }
  async function resumeHeldDraft(held: HeldDraft) {
    let source = held
    if (held.serverHoldId) {
      try {
        if (held.ownership !== 'mine') await claimServerHold.mutateAsync(held.serverHoldId)
        const resumed = await resumeServerHold.mutateAsync(held.serverHoldId); source = { ...resumed.payload, ...held }
      } catch { return }
    }
    setCart(source.cart || {}); setCustomer(source.customer || null); setNewCustomerName(source.newCustomerName || ''); setNewCustomerPhone(source.newCustomerPhone || ''); setDeliveryAddress(source.deliveryAddress || ''); setServiceZone(source.serviceZone || ''); setContainerCount(source.containerCount === undefined ? '' : String(source.containerCount)); setDeliveryMode(source.deliveryMode || 'Home Delivery'); setExpectedDeliveryDate(source.expectedDeliveryDate || defaultDeliveryDate()); setCharges(source.charges || 0); setDiscounts(source.discounts || 0); setTaxRate(source.taxRate || 0); setChargeRuleIds(source.chargeRuleIds || []); setChargeRuleSelectionTouched(Boolean(source.chargeRuleSelectionTouched)); setDiscountRuleIds(source.discountRuleIds || []); setTaxRuleId(source.taxRuleId || ''); setCustomChargeEnabled(Boolean(source.customChargeEnabled)); setCustomChargeValue(source.customChargeValue || ''); setCustomDiscountType(source.customDiscountType || ''); setCustomDiscountValue(source.customDiscountValue || ''); setNotes(source.notes || ''); setPaymentMode(source.paymentMode || 'Pay Later'); setPaymentReference(source.paymentReference || '')
    setHeldDrafts((previous) => { const next = previous.filter((item) => item.id !== held.id); try { window.localStorage.setItem(HELD_DRAFTS_KEY, JSON.stringify(next.filter((item) => !item.serverHoldId))) } catch { /* best effort */ }; return next })
  }

  async function repeatLastOrder() {
    if (!customer) return
    setRepeatPending(true); setRepeatNotice('')
    try {
      const profile = await apiGet<{ orders: RepeatOrder[] }>(`/laundry/customers/${customer.id}`)
      const latest = profile.orders.find((order) => Array.isArray(order.items) && order.items.length > 0)
      if (!latest) { setRepeatNotice('No previous order is available for this customer.'); return }
      const available = new Set((catalogueQuery.data?.prices || []).map((price) => `${price.garment}:${price.service}`))
      const nextCart = Object.fromEntries(latest.items.filter((item) => available.has(`${item.garment}:${item.service}`) && Number(item.qty) > 0).map((item) => [`${item.garment}:${item.service}`, { garment: item.garment, service: item.service, qty: item.qty, color: item.color, garmentType: item.garmentType, rateOverride: item.rateOverride }]))
      if (!Object.keys(nextCart).length) { setRepeatNotice('The previous garments are no longer active in this branch catalogue.'); return }
      setCart(nextCart); if (latest.fulfillmentMode) changeDeliveryMode(latest.fulfillmentMode); setServiceZone(latest.serviceZone || ''); setDeliveryAddress(latest.deliveryAddress || customer.address || ''); setNotes('')
      setRepeatNotice(`${Object.keys(nextCart).length} previous line${Object.keys(nextCart).length === 1 ? '' : 's'} restored. Review quantities and today’s delivery date before booking.`)
    } catch (error) { setRepeatNotice(error instanceof Error ? error.message : 'The previous order could not be loaded.') } finally { setRepeatPending(false) }
  }

  const validOrderDraft = items.length > 0 && expectedDeliveryDate && Boolean(customer) && !booking.isPending
  const selectedTaxRule = catalogue?.taxRules.find((rule) => rule.id === taxRuleId)
  // Editing on the website keeps the GST the order was booked with, so there is nothing to choose.
  const taxChoiceRequiresReview = isEditing && isWebOnly ? false : printSettings.data?.taxMode !== 'gst'
    ? Boolean(taxRuleId) || taxRate > 0
    : Boolean(taxRuleId && (!selectedTaxRule || selectedTaxRule.rate !== 18)) || Boolean(!taxRuleId && taxRate > 0 && taxRate !== 18)
  const hasCommitPermission = canUseUi(sessionQuery.data?.user?.roles, isEditing ? 'orders.edit' : 'orders.create')
  const canCommit = hasCommitPermission && validOrderDraft && !taxChoiceRequiresReview && (!isEditing || (Boolean(orderForEdit.data) && !quoteQuery.isError)) && !saveControlledEdit.isPending
  const commitError = isEditing ? saveControlledEdit.error : booking.error
  function commitOrder() {
    if (isEditing) saveControlledEdit.mutate()
    else booking.mutate()
  }
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (canCommit && !receipt) commitOrder()
      } else if (event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        void holdCurrentDraft()
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [canCommit, commitOrder, holdCurrentDraft, receipt])

  // ── What the screen shows ────────────────────────────────────────────────
  // A price agreed for this customer is what the backend bills, so it is also what the card shows.
  const rateOf = (garment: string, serviceId: string) => {
    const matches = (catalogue?.prices || []).filter((item) => item.garment === garment && item.service === serviceId && item.active !== false)
    return (matches.find((item) => item.customer && item.customer === customer?.id) || matches.find((item) => !item.customer))?.rate
  }
  const lineAmounts = new Map((quoteRefreshing ? [] : quote?.items || []).map((item) => [`${item.garment}:${item.service}`, item.amount]))
  const billLines: BillLine[] = Object.entries(cart).map(([key, line]) => {
    const garment = garmentById.get(line.garment); const serviceName = catalogue?.services.find((item) => item.id === line.service)?.name || ''
    const booked = editedOrder?.items.find((item) => `${item.garment}:${item.service}` === key)
    const pieces = line.pieceCount || Object.values(line.breakdown || {}).reduce((sum, count) => sum + count, 0)
    const detail = [serviceName || booked?.serviceName, pieces ? `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}` : '', line.alias, line.color, line.brand, line.stains?.length ? `Stain ${line.stains.join(', ')}` : '', line.defects, line.packaging, line.remarks].filter(Boolean).join(', ')
    const unit = garment?.unit || booked?.unit || 'Piece'
    return { key, garment: line.garment, service: line.service, qty: line.qty, name: garment?.name || booked?.garmentName || 'Garment', serviceName, unit, detail, amount: lineAmounts.get(key) ?? line.qty * (line.rateOverride ?? rateOf(line.garment, line.service) ?? booked?.rate ?? 0), editable: Boolean(garment) && ['Piece', 'Pair', 'Kilogram'].includes(unit) }
  })
  const heldSummary = (held: HeldDraft) => `${Object.keys(held.cart || {}).length} ${Object.keys(held.cart || {}).length === 1 ? 'item' : 'items'}, ${new Date(held.savedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`
  const walletDue = walletConfirmed?.amountPaise || 0
  const actionText = booking.isPending ? 'Booking…' : saveControlledEdit.isPending ? 'Saving…'
    : !hasCommitPermission ? 'Not allowed for your login'
      : !items.length ? 'Add a garment' : !customer ? 'Add the customer'
        : taxChoiceRequiresReview ? 'Check the GST setting'
          : isEditing ? 'Save changes' : 'Book order'
  const categoryTabs = [
    ...(popularKeys.length >= 4 ? [{ id: 'popular', name: 'Most used', image: garmentVisuals.foldedShirt as string }] : []),
    { id: 'all', name: 'All', image: garmentVisuals.mixedClothes as string },
    ...(catalogue?.categories || []).filter((item) => item.active !== false).map((item) => {
      // The category's own picture, else the picture of the first garment in it that has one.
      const own = item.image || garmentImage({ name: item.name }) || (catalogue?.garments || []).filter((garment) => garment.category === item.id && garment.active !== false).map(garmentImage).find(Boolean) || ''
      return { id: item.id, name: item.name, image: own }
    }),
  ]
  const serviceTabs = [{ id: 'all', name: 'All' }, ...(catalogue?.services || []).filter((item) => item.active !== false)]
  const addFromCard = (garmentId: string, serviceId: string, unit: string) => {
    setSavedOffline(false)
    if (unit === 'Kilogram') openLineDetails(garmentId, serviceId); else adjustLine(garmentId, serviceId, 1)
  }
  // The order page can open a single garment for editing: ?edit=<order>&line=<garment>:<service>
  const requestedLine = searchParams.get('line')
  const openedLine = useRef(false)
  useEffect(() => {
    if (!requestedLine || openedLine.current || !editHydrated || itemsLocked || !cart[requestedLine]) return
    openedLine.current = true
    openLineDetails(cart[requestedLine].garment, cart[requestedLine].service)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedLine, editHydrated, itemsLocked, cart])
  const popoverClass = 'rounded-xl border-pos-line bg-pos-paper p-4 font-pos text-sm text-pos-ink shadow-2xl'
  const canRepeat = !customerProfile.data || customerProfile.data.orders.some((order) => order.items?.length)
  const notices: Array<{ key: string; tone?: 'warn'; text: ReactNode; close?: () => void }> = [
    ...(isEditing && orderForEdit.isError ? [{ key: 'edit-error', tone: 'warn' as const, text: 'This order could not be loaded. Go back and open it again.' }] : []),
    ...(itemsLocked ? [{ key: 'locked', tone: 'warn' as const, text: 'Work has started, so the garments are locked. You can still change the date, address and note.' }] : []),
    ...(savedOffline ? [{ key: 'offline', tone: 'warn' as const, text: 'No internet. The order is saved on this computer and will be sent when the connection is back.', close: () => setSavedOffline(false) }] : []),
    ...(!isEditing && waitingOrders.length ? [{ key: 'waiting', text: <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><strong className="font-semibold">Ready to give:</strong>{waitingOrders.slice(0, 3).map((order) => <button key={order.id} type="button" onClick={() => navigate(`/laundry/orders/${encodeURIComponent(order.id)}`)} className="inline-flex min-h-9 items-center gap-1 font-semibold text-pos-link underline-offset-2 hover:underline">{order.orderNumber}, {formatMoney(order.grandTotal)} {order.paymentStatus.toLowerCase()}<ArrowRight className="h-3.5 w-3.5" /></button>)}</span> }] : []),
    ...(repeatNotice ? [{ key: 'repeat', text: repeatNotice, close: () => setRepeatNotice('') }] : []),
    ...(quickAddNotice ? [{ key: 'quick', text: quickAddNotice, close: () => setQuickAddNotice('') }] : []),
    ...(!customer && !isEditing && (newCustomerName.trim() || newCustomerPhone.trim()) ? [{ key: 'draft', tone: 'warn' as const, text: <span>This older draft has an unsaved customer. <button type="button" onClick={openNewCustomerDialog} className="font-semibold underline">Save the customer</button></span> }] : []),
  ]

  return <div className="relative flex h-full flex-col overflow-hidden bg-pos-paper font-pos text-sm leading-[1.35] text-pos-ink">
    <h1 className="sr-only">{isEditing ? 'Edit order' : 'New order'}</h1>
    <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-pos-line px-3 py-2.5 short:flex-nowrap short:py-1.5 xl:gap-3 xl:px-4">
      <button type="button" onClick={() => navigate(isEditing ? amendmentReturnPath : '/laundry/dashboard')} aria-label={isEditing ? 'Back without saving' : 'Back to dashboard'} title={isEditing ? 'Back without saving' : 'Back to dashboard'} className="flex h-11 shrink-0 items-center rounded-[10px] hover:opacity-80"><img src={lndryBrand.horizontal} alt="Lndry" className="hidden w-[92px] xl:block" /><img src={lndryBrand.markTight} alt="Lndry" className="mx-0.5 h-9 w-9 object-contain xl:hidden" /></button>

      <div className="relative min-w-0 flex-1 basis-[210px] short:basis-0 xl:max-w-[460px]">
        {customer ? <div className="flex h-11 items-center gap-0.5 rounded-[10px] bg-pos-wash pl-3.5 pr-1">
          <p className="min-w-0 flex-1 truncate"><strong className="font-bold">{customer.name || 'Customer'}</strong> <span className="tabular-nums text-pos-copy">{customer.phone}</span></p>
          {!isEditing && access.walletAccess && (walletConfirmed || walletRequest || walletNote || walletBalance) ? <Popover><PopoverTrigger asChild><button type="button" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-pos-paper px-2.5 text-[13px] font-semibold text-pos-link"><Wallet className="h-4 w-4" /><span className={cn(!walletConfirmed && 'hidden sm:inline')}>{walletConfirmed ? `${formatMoney(walletConfirmed.amountPaise / 100)} used` : walletBalance ? formatMoney(walletBalance.balancePaise / 100) : 'Wallet'}</span></button></PopoverTrigger>
            <PopoverContent align="end" className={cn(popoverClass, 'w-[min(340px,calc(100vw-24px))]')}>
              {walletConfirmed ? <div className="flex flex-col gap-2"><p><strong>{formatMoney(walletConfirmed.amountPaise / 100)}</strong> will be taken from the wallet when you book.</p>{walletConfirmed.holdExpiresAt ? <WalletCountdown expiresAt={walletConfirmed.holdExpiresAt} /> : null}<button type="button" onClick={clearWalletRedemption} className="pos-btn">Do not use the wallet</button></div>
                : walletRequest ? <div className="flex flex-col gap-2.5"><p>Ask {customer.name || 'the customer'} for the code in their LNDRY app wallet ({formatMoney(walletProposedPaise / 100)}).</p><div className="flex gap-2"><input autoFocus aria-label="Wallet code" value={walletOtp} onChange={(event) => setWalletOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Code" inputMode="numeric" maxLength={6} className="pos-field flex-1 text-lg font-semibold tracking-[3px]" /><button type="button" disabled={walletOtp.length < 4 || confirmWalletRequest.isPending} onClick={() => confirmWalletRequest.mutate()} className="pos-fill">{confirmWalletRequest.isPending ? 'Checking…' : 'Confirm'}</button></div><div className="flex items-center justify-between"><WalletCountdown expiresAt={walletRequest.expiresAt} /><button type="button" disabled={cancelWalletRequest.isPending} onClick={() => cancelWalletRequest.mutate()} className="h-9 font-semibold text-pos-danger">Cancel</button></div></div>
                  : walletBalance && walletBalance.balancePaise > 0 ? <div className="flex flex-col gap-2.5"><p>Wallet balance <strong>{formatMoney(walletBalance.balancePaise / 100)}</strong></p><button type="button" disabled={!items.length || quoteRefreshing || createWalletRequest.isPending || walletProposedPaise <= 0} onClick={() => toggleWallet(true)} className="pos-fill">{createWalletRequest.isPending ? 'Asking the customer…' : items.length ? `Use ${formatMoney(walletProposedPaise / 100)}` : 'Add a garment first'}</button></div>
                    : <p>{walletNote}</p>}
              {walletError ? <p role="alert" className="mt-2 text-[13px] text-pos-danger">{walletError}</p> : null}
            </PopoverContent></Popover> : null}
          {!isEditing && canRepeat ? <button type="button" disabled={repeatPending} onClick={() => void repeatLastOrder()} title="Fill the bill with this customer's last order" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-pos-link hover:bg-pos-paper disabled:opacity-60"><RotateCcw className={cn('h-4 w-4', repeatPending && 'animate-spin')} /><span className="hidden sm:inline">Repeat last</span></button> : null}
          {!isEditing ? <button type="button" aria-label="Clear customer" onClick={() => { setCustomer(null); setNewCustomerName(''); setNewCustomerPhone(''); clearWalletRedemption(); window.requestAnimationFrame(() => customerInput.current?.focus()) }} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-pos-paper"><X className="h-4 w-4" strokeWidth={2.4} /></button> : null}
        </div> : isEditing ? <div className="flex h-11 items-center gap-2 px-2 text-pos-copy"><Loader2 className="h-4 w-4 animate-spin" />Opening the order…</div> : <>
          <label className="flex h-11 items-center gap-2 rounded-[10px] border-2 border-pos-brand bg-pos-paper pl-3"><Search className="h-[18px] w-[18px] shrink-0 text-pos-brand" strokeWidth={2.4} />
            <input ref={customerInput} aria-label="Search customers by name or phone" autoComplete="off" value={customerSearch} onChange={(event) => setCustomerSearch(cleanCustomerSearch(event.target.value))} onKeyDown={(event) => { if (event.key === 'Enter' && localMatches?.[0]) { event.preventDefault(); chooseCustomer(localMatches[0]) } else if (event.key === 'Escape') setCustomerSearch('') }} placeholder="Customer phone or name" className="h-full min-w-0 flex-1 bg-transparent text-base font-semibold outline-none placeholder:font-medium placeholder:text-pos-copy" />
            {canCreateCustomer ? <button type="button" onClick={openNewCustomerDialog} aria-label="Add new customer" title="Add new customer" className="grid h-full w-11 shrink-0 place-items-center rounded-r-lg text-pos-link hover:bg-pos-wash"><UserPlus className="h-[18px] w-[18px]" /></button> : null}</label>
          {customerSearch.trim().length >= 2 && !showNewCustomer ? <div aria-label="Customer matches" className="pos-scroll absolute inset-x-0 top-[50px] z-30 max-h-[min(320px,50dvh)] overflow-y-auto rounded-xl border border-pos-line bg-pos-paper p-1.5 shadow-2xl">
            {customerQuery.isError ? <p role="alert" className="px-3 py-2.5 text-pos-danger">Customer search failed. Check the connection and try again.</p> : null}
            {(localMatches || []).map((result) => <button type="button" key={result.id} onClick={() => chooseCustomer(result)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-3 text-left hover:bg-pos-wash"><span className="truncate font-semibold">{result.name || 'No name'}</span><span className="shrink-0 tabular-nums text-pos-copy">{result.phone}</span></button>)}
            {remoteMatch ? <button type="button" disabled={adoptRemoteCustomer.isPending} onClick={() => adoptRemoteCustomer.mutate(remoteMatch)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg bg-pos-wash px-3 text-left disabled:opacity-60"><span className="min-w-0"><span className="block truncate font-semibold">{remoteMatch.name || 'LNDRY app customer'}</span><span className="text-[13px] text-pos-copy">Has an LNDRY app account</span></span><span className="shrink-0 font-semibold text-pos-link">{adoptRemoteCustomer.isPending ? 'Adding…' : 'Use this customer'}</span></button> : null}
            {customerQuery.isFetching && !localMatches ? <p role="status" className="px-3 py-2.5 text-pos-copy">Searching…</p> : null}
            {localMatches && !localMatches.length && !remoteMatch && !customerQuery.isFetching ? <div className="flex items-center justify-between gap-3 py-1 pl-3 pr-1"><p className="text-pos-copy">{/^\d+$/.test(customerSearch) && searchDigits.length < 10 ? 'No match yet. Keep typing the number.' : 'No saved customer matches.'}</p>{canCreateCustomer ? <button type="button" onClick={openNewCustomerDialog} className="pos-btn border-0 text-pos-link">New customer</button> : null}</div> : null}
          </div> : null}</>}
      </div>

      <div className="order-last flex w-full min-w-0 items-center gap-2 short:order-none short:w-auto lg:order-none lg:w-auto">
        <div role="group" aria-label="Fulfilment type" className="flex shrink-0 gap-0.5 rounded-[10px] bg-pos-soft p-[3px]">{MODES.map(([mode, label]) => <button type="button" key={mode} aria-pressed={deliveryMode === mode} onClick={() => changeDeliveryMode(mode)} className={cn('h-[38px] rounded-lg px-2 text-[13px] font-semibold min-[400px]:px-2.5 xl:px-3', deliveryMode === mode ? 'bg-pos-paper text-pos-link shadow-sm' : 'text-pos-copy')}>{label}</button>)}</div>
        <label title="Expected delivery" className="relative flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-[10px] border border-pos-line px-2.5 focus-within:outline focus-within:outline-[3px] focus-within:outline-brand-300 hover:bg-pos-wash lg:flex-none"><CalendarDays className="h-4 w-4 shrink-0 text-pos-copy" aria-hidden="true" /><span className="truncate text-[13px] font-semibold tabular-nums">{expectedDeliveryDate ? new Date(`${expectedDeliveryDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Due date'}</span><input type="date" aria-label="Expected delivery" value={expectedDeliveryDate} onClick={(event) => { try { event.currentTarget.showPicker() } catch { /* the browser opens it itself */ } }} onChange={(event) => setExpectedDeliveryDate(event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></label>
        <Popover><PopoverTrigger asChild><button type="button" aria-label={deliveryAddress || serviceZone ? 'Address added. Change it' : 'Delivery address'} className={cn('pos-btn px-3', (deliveryAddress || serviceZone) && 'border-pos-brand bg-pos-wash text-pos-link')}><MapPin className="h-4 w-4" /><span className="hidden min-[1360px]:inline">Address</span></button></PopoverTrigger>
          <PopoverContent align="end" className={cn(popoverClass, 'flex w-[min(360px,calc(100vw-24px))] flex-col gap-3')}><label className="pos-label">Delivery address<input aria-label="Pickup / delivery address" value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} placeholder="Flat, building, street" className="pos-field font-normal" /></label><label className="pos-label">Area<input aria-label="Service zone" value={serviceZone} onChange={(event) => setServiceZone(event.target.value.slice(0, 120))} placeholder="Viman Nagar" className="pos-field font-normal" /></label></PopoverContent></Popover>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <OfflineQueueIndicator />
        {isEditing ? <span className="hidden whitespace-nowrap rounded-lg bg-pos-wash px-3 py-2 font-semibold text-pos-link sm:block">Editing {editedOrder?.orderNumber}</span> : <>
          {items.length || customer ? <button type="button" title="Keep this bill and serve the next customer (Ctrl + Shift + H)" onClick={() => void holdCurrentDraft()} className="pos-btn">Hold</button> : null}
          {heldDrafts.length ? <Popover><PopoverTrigger asChild><button type="button" className="pos-btn">Held <span className="grid h-6 min-w-6 place-items-center rounded-md bg-pos-wash px-1 text-xs font-bold text-pos-link">{heldDrafts.length}</span></button></PopoverTrigger>
            <PopoverContent align="end" className={cn(popoverClass, 'pos-scroll max-h-[70dvh] w-[min(340px,calc(100vw-24px))] overflow-y-auto p-1.5')}>
              {items.length ? <p className="px-3 py-2 text-[13px] text-pos-copy">Hold or clear the current bill before opening another.</p> : null}
              {heldDrafts.map((held) => <button type="button" key={held.id} disabled={items.length > 0} onClick={() => void resumeHeldDraft(held)} className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-lg px-3 text-left hover:bg-pos-wash disabled:opacity-50"><span className="min-w-0"><span className="block truncate font-semibold">{held.customer?.name || held.newCustomerName || 'No customer yet'}</span>{held.ownership === 'other' || held.ownership === 'expired' ? <span className="text-[13px] text-pos-copy">{held.ownership === 'expired' ? 'Left by another counter' : 'On another counter'}</span> : null}</span><span className="shrink-0 text-[13px] text-pos-copy">{heldSummary(held)}</span></button>)}
              {holdPresence.data && holdPresence.data.totalHeld > heldDrafts.length ? <p className="px-3 py-2 text-[13px] text-pos-copy">{holdPresence.data.totalHeld} held in the shop. The newest {heldDrafts.length} are shown.</p> : null}
            </PopoverContent></Popover> : null}</>}
      </div>
    </header>

    {notices.length ? <div className="shrink-0">{notices.map((notice) => <div key={notice.key} role={notice.tone ? 'alert' : 'status'} className={cn('flex min-h-10 items-center gap-3 border-b border-pos-line px-4 py-0.5 text-[13px]', notice.tone === 'warn' ? 'bg-pos-warnwash text-pos-warn' : 'bg-pos-wash')}><div className="min-w-0 flex-1">{notice.text}</div>{notice.close ? <button type="button" aria-label="Dismiss" onClick={notice.close} className="grid h-9 w-9 shrink-0 place-items-center"><X className="h-4 w-4" /></button> : null}</div>)}</div> : null}

    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <nav aria-label="Categories" className="pos-scroll pos-bare flex shrink-0 gap-1 overflow-x-auto border-b border-pos-line p-1.5 md:w-[92px] md:flex-col md:overflow-y-auto md:overflow-x-hidden md:border-b-0 md:border-r">
        {categoryTabs.map((tab) => <button type="button" key={tab.id} aria-pressed={category === tab.id} title={tab.name} onClick={() => setCategory(tab.id)} className={cn('flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold leading-[1.15] md:h-[74px] md:w-full md:flex-col md:justify-center md:gap-1 md:px-0.5 md:text-center md:text-[11.5px] md:tracking-[-.01em]', category === tab.id ? 'bg-[#e6e1fd] text-[#4f35d2] dark:bg-pos-wash dark:text-pos-link' : 'text-pos-copy hover:bg-pos-wash')}>{tab.image ? <img src={tab.image} alt="" className="h-7 w-7 shrink-0 object-contain md:h-[38px] md:w-[38px]" /> : <span className="hidden h-[38px] w-[38px] shrink-0 place-items-center rounded-lg bg-pos-wash font-figure text-lg font-bold text-pos-link md:grid">{tab.name.slice(0, 1)}</span>}<span className="whitespace-nowrap md:line-clamp-2 md:whitespace-normal md:break-words">{tab.name}</span></button>)}
      </nav>

      <section aria-label="Garments" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pb-2 pt-2.5 short:flex-nowrap short:py-1.5 xl:flex-nowrap xl:px-3.5">
          <label className="flex h-11 min-w-0 flex-1 basis-[180px] items-center gap-2 rounded-[10px] border border-pos-line px-3 focus-within:border-pos-brand"><Search className="h-4 w-4 shrink-0 text-pos-copy" strokeWidth={2.4} /><input ref={garmentInput} aria-label="Search garments, categories or services" autoComplete="off" value={garmentSearch} onChange={(event) => setGarmentSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && garmentSearch.trim() && visiblePrices[0] && !itemsLocked) { event.preventDefault(); const first = visiblePrices[0]; addFromCard(first.garment, first.service, garmentById.get(first.garment)?.unit || 'Piece'); event.currentTarget.select() } else if (event.key === 'Escape') setGarmentSearch('') }} placeholder="Search garment" className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-pos-copy" />{garmentSearch ? <button type="button" aria-label="Clear garment search" onClick={() => { setGarmentSearch(''); garmentInput.current?.focus() }} className="-mr-2 grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button> : null}</label>
          {canManageCatalogue ? <button type="button" aria-label="Quick add garment" title="Add a new garment and price" onClick={() => { quickAddGarment.reset(); setQuickAddNotice(''); setShowQuickAddGarment(true) }} className="pos-btn w-11 px-0 short:order-last xl:order-last"><Plus className="h-[18px] w-[18px]" strokeWidth={2.4} /></button> : null}
          <div role="group" aria-label="Care service" className="pos-bare flex w-full min-w-0 gap-0.5 overflow-x-auto short:w-auto short:max-w-[60%] short:shrink xl:w-auto xl:max-w-[72%] xl:shrink">{serviceTabs.map((tab) => <button type="button" key={tab.id} aria-pressed={service === tab.id} onClick={() => setService(tab.id)} className={cn('h-11 shrink-0 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-semibold', service === tab.id ? 'bg-pos-ink text-pos-paper' : 'text-pos-copy hover:bg-pos-wash')}>{tab.name}</button>)}</div>
        </div>
        <div className="pos-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-0.5 xl:px-3.5">
          {catalogueQuery.isLoading ? <div className="grid h-full min-h-40 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-pos-brand" /></div> : catalogueQuery.isError ? <div className="py-16 text-center"><p className="text-pos-danger">The garment list could not be loaded.</p><button type="button" onClick={() => void catalogueQuery.refetch()} className="pos-btn mt-3">Try again</button></div> : <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-[repeat(auto-fill,minmax(148px,1fr))]">
            {visiblePrices.map((price) => {
              const garment = garmentById.get(price.garment)!; const line = cart[`${price.garment}:${price.service}`]; const picture = garmentImage(garment)
              const rate = rateOf(price.garment, price.service) ?? price.rate; const unit = garment.unit === 'Kilogram' ? ' / kg' : garment.unit === 'Piece' ? '' : ` / ${garment.unit.toLowerCase()}`
              return <article key={price.id} className="relative">
                <button type="button" disabled={itemsLocked} aria-label={`Add ${price.garmentName}, ${price.serviceName}, ${formatMoney(rate)}${unit}`} onClick={() => addFromCard(price.garment, price.service, garment.unit)} className={cn('flex h-full min-h-[146px] w-full flex-col rounded-xl border-[1.5px] p-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-brand-300 enabled:hover:border-pos-brand disabled:opacity-60', line ? 'border-pos-brand bg-pos-wash' : 'border-pos-line bg-pos-paper')}>
                  {picture ? <img src={picture} alt="" loading="lazy" className="mx-auto h-[66px] w-[72px] object-contain" /> : <span className="mx-auto grid h-[66px] w-[66px] place-items-center rounded-xl bg-pos-wash font-figure text-2xl font-bold text-pos-link">{price.garmentName.slice(0, 1)}</span>}
                  <span className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-[1.2]">{price.garmentName}</span>
                  <span className="mt-auto truncate pr-9 text-xs text-pos-copy">{price.serviceName}</span>
                  <span className="truncate pr-9 text-sm font-bold tabular-nums">{formatMoney(rate)}{unit}</span>
                </button>
                {line ? <><button type="button" disabled={itemsLocked} aria-label={`Decrease ${price.garmentName}`} onClick={() => adjustLine(price.garment, price.service, garment.unit === 'Kilogram' ? -100000 : -1)} className="absolute left-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-[9px] border border-pos-line bg-pos-paper text-pos-link"><Minus className="h-4 w-4" strokeWidth={2.6} /></button><span className="pointer-events-none absolute right-1.5 top-1.5 grid h-[30px] min-w-[30px] place-items-center rounded-[9px] bg-pos-brand px-2 text-sm font-bold tabular-nums text-white">{line.qty}{garment.unit === 'Kilogram' ? ' kg' : ''}</span></> : null}
                {['Piece', 'Pair', 'Kilogram'].includes(garment.unit) && !itemsLocked ? <button type="button" aria-label={`Edit ${price.garmentName} details`} title="Colour, stains, quantity and more" onClick={() => openLineDetails(price.garment, price.service)} className={cn('absolute bottom-1.5 right-1.5 grid h-10 w-10 place-items-center rounded-[9px]', line ? 'bg-pos-brand text-white' : 'text-pos-link hover:bg-pos-wash')}><Pencil className="h-4 w-4" /></button> : null}
              </article>
            })}
          </div>}
          {!catalogueQuery.isLoading && !catalogueQuery.isError && !visiblePrices.length ? <div className="py-16 text-center text-pos-copy"><p>No garment found here.</p><button type="button" onClick={() => { setCategory('all'); setService('all'); setGarmentSearch('') }} className="pos-btn mt-3">Show all garments</button></div> : null}
        </div>
      </section>

      <BillPanel
        open={billOpen} onClose={() => setBillOpen(false)} lines={billLines} locked={itemsLocked}
        onStep={(line, change) => adjustLine(line.garment, line.service, change)} onQuantity={(line, value) => setLineQuantity(line.garment, line.service, value)} onRemove={(line) => adjustLine(line.garment, line.service, -100000)} onEdit={(line) => openLineDetails(line.garment, line.service)} onClear={() => { setCart({}); clearWalletRedemption() }}
        quote={quote} quoteError={items.length && quoteQuery.isError ? operatorErrorMessage(quoteQuery.error, 'The total could not be calculated.') : ''} refreshing={quoteRefreshing}
        adjustmentNote={isEditing && isWebOnly ? 'The charge, discount and GST stay as they were booked. Percentages are worked out again on the new total.' : undefined}
        adjustments={<Adjustments catalogue={catalogue} gstEnabled={printSettings.data?.taxMode === 'gst'}
          chargeRuleIds={chargeRuleIds} onChargeChange={(value) => { setChargeRuleIds(value); setChargeRuleSelectionTouched(true) }} chargeCustom={customChargeEnabled} chargeValue={customChargeValue} setChargeCustom={setCustomChargeEnabled} setChargeValue={setCustomChargeValue} setCharges={setCharges}
          discountRuleIds={discountRuleIds} onDiscountChange={setDiscountRuleIds} discountType={customDiscountType} discountValue={customDiscountValue} setDiscountType={setCustomDiscountType} setDiscountValue={setCustomDiscountValue} setDiscounts={setDiscounts}
          taxRuleId={taxRuleId} taxRate={taxRate} onTaxChange={(value) => { if (value === '__gst18__') { setTaxRuleId(''); setTaxRate(18) } else { setTaxRuleId(value); setTaxRate(0) } }} />}
        isEditing={isEditing} paymentMode={paymentMode} setPaymentMode={setPaymentMode} cashShifts={cashShifts.data || []} cashRegister={cashRegister} setCashRegister={setCashRegister} paymentReference={paymentReference} setPaymentReference={setPaymentReference}
        paymentLink={{ pending: preparePaymentLink.isPending, intent: preparePaymentLink.data?.intent || '', failed: preparePaymentLink.isError, prepare: () => preparePaymentLink.mutate() }}
        walletPaise={walletDue} notes={notes} setNotes={setNotes} hasBulkItems={hasBulkItems} containerCount={containerCount} setContainerCount={setContainerCount}
        photoPath={photoPath} photoError={photoError} setPhotoPath={setPhotoPath} setPhotoError={setPhotoError}
        error={commitError ? operatorErrorMessage(commitError, isEditing ? 'The changes could not be saved.' : 'The order could not be booked.') : ''} actionText={actionText} canCommit={Boolean(canCommit)} pending={booking.isPending || saveControlledEdit.isPending} onBook={commitOrder}
      />
    </div>

    <div className="flex shrink-0 items-center gap-3 border-t border-pos-line bg-pos-paper px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5 short:pt-1.5 lg:hidden">
      <div className="min-w-[92px]"><p className="text-xs text-pos-copy">{items.length} {items.length === 1 ? 'item' : 'items'}</p><p className={cn('font-figure text-2xl font-extrabold leading-tight', quoteRefreshing && 'opacity-50')}>{formatMoney(Math.max(0, (quote?.grandTotal || 0) - walletDue / 100))}</p></div>
      <button type="button" onClick={() => setBillOpen(true)} className="pos-main h-[52px] flex-1 short:h-11">View bill<ChevronUp className="h-5 w-5" /></button>
    </div>
    {showNewCustomer && <NewCustomerDialog draft={newCustomerDraft} setDraft={setNewCustomerDraft} pending={createCustomer.isPending} canSave={canSaveNewCustomer} supportsExtendedFields={!isWebOnly} error={createCustomer.error ? operatorErrorMessage(createCustomer.error, 'Could not save this customer. Check the details and try again.') : ''} onCancel={closeNewCustomerDialog} onSubmit={submitNewCustomer} />}
    {detailsFor && catalogue ? (() => { const garment = garmentById.get(detailsFor.garment); const price = catalogue.prices.find((item) => item.garment === detailsFor.garment && item.service === detailsFor.service && !item.customer); const key = `${detailsFor.garment}:${detailsFor.service}`; if (!garment || !price) return null; return <PieceDetailsDialog isNew={!cart[key]} title={price.garmentName} subtitle={`${price.serviceName}, ${garment.categoryName}`} unitLabel={garment.unit === 'Pair' ? 'pair' : 'piece'} image={garmentImage(garment)} rate={rateOf(price.garment, price.service)} initial={cart[key] || {}} onCancel={() => setDetailsFor(null)} onSave={(details) => { setCart((previous) => ({ ...previous, [key]: { ...previous[key], garment: detailsFor.garment, service: detailsFor.service, ...details } })); setDetailsFor(null) }} /> })() : null}
    {weightFor && catalogue ? <WeightDialog title={weightFor.garmentName} subtitle={`${weightFor.serviceName}, by weight`} unitLabel="kg" image={weightFor.image} rate={rateOf(weightFor.garment, weightFor.service)} initial={cart[`${weightFor.garment}:${weightFor.service}`]} garments={catalogue.garments} categories={catalogue.categories} defaultCategory={catalogue.garments.find((item) => item.id === weightFor.garment)?.category} onCreateGarment={createPieceGarment} onCancel={() => setWeightFor(null)} onSave={(details) => { const key = `${weightFor.garment}:${weightFor.service}`; setCart((previous) => ({ ...previous, [key]: { ...previous[key], garment: weightFor.garment, service: weightFor.service, ...details } })); setWeightFor(null) }} /> : null}
    {showQuickAddGarment && canManageCatalogue && catalogue ? <QuickAddGarmentDialog catalogue={catalogue} defaultCategory={category === 'popular' ? 'all' : category} defaultService={service} pending={quickAddGarment.isPending} error={quickAddGarment.error instanceof Error ? quickAddGarment.error.message : ''} onCancel={() => { if (!quickAddGarment.isPending) { setShowQuickAddGarment(false); quickAddGarment.reset() } }} onSubmit={(input) => quickAddGarment.mutate(input)} /> : null}
    {receipt ? <BookedDialog
      order={{ orderId: receipt.order?.id, orderNumber: receipt.receipt.orderNumber, customer: receipt.receipt.customer, expectedDeliveryDate: formatDay(receipt.receipt.expectedDeliveryDate), grandTotal: receipt.receipt.grandTotal, paymentStatus: receipt.receipt.paymentStatus, paymentMode: receipt.receipt.paymentMode, tags: (receipt.tags || []).map(readableTag), bagTags: (receipt.containerTags || []).map(readableTag) }}
      onPrint={(kind, pdf) => printAndReport(receipt, kind, pdf)}
      onOpenOrder={() => { if (receipt.order?.id) navigate(`/laundry/orders/${encodeURIComponent(receipt.order.id)}`) }}
      onClose={() => { setReceipt(null); window.requestAnimationFrame(() => customerInput.current?.focus()) }} /> : null}
  </div>
}

type QuickAddInput = { garment: { name: string; code?: string; category: string; unit: string; hsn?: string; visualKey: string; photo: string }; service: string; rate: number }
function QuickAddGarmentDialog({ catalogue, defaultCategory, defaultService, pending, error, onCancel, onSubmit }: { catalogue: LaundryCatalogue; defaultCategory?: string; defaultService?: string; pending: boolean; error: string; onCancel: () => void; onSubmit: (input: QuickAddInput) => void }) {
  const categories = catalogue.categories.filter((item) => item.active !== false)
  const units = catalogue.serviceUnits.length ? catalogue.serviceUnits : ['Piece']
  const services = catalogue.services.filter((item) => item.active !== false)
  const [form, setForm] = useState(() => {
    const unit = units.includes('Piece') ? 'Piece' : units[0]
    const preferred = defaultService && defaultService !== 'all' ? services.find((item) => item.id === defaultService && (!item.units?.length || item.units.includes(unit))) : undefined
    const service = preferred?.id || services.find((item) => !item.units?.length || item.units.includes(unit))?.id || ''
    const category = defaultCategory && defaultCategory !== 'all' && categories.some((item) => item.id === defaultCategory) ? defaultCategory : categories[0]?.id || ''
    return { name: '', code: '', category, unit, hsn: '', service, rate: '', visualKey: 'foldedShirt' }
  })
  const focus = useDialogFocus<HTMLElement, HTMLInputElement>(onCancel)
  const existing = catalogue.garments.find((item) => item.name.trim().toLocaleLowerCase() === form.name.trim().toLocaleLowerCase())
  const existingPrice = existing && catalogue.prices.find((price) => price.garment === existing.id && price.service === form.service && !price.customer)
  const matchingDetails = !existing || (existing.category === form.category && existing.unit === form.unit && (!form.code.trim() || !existing.code || existing.code.toLocaleLowerCase() === form.code.trim().toLocaleLowerCase()))
  const serviceOptions = services.filter((item) => !item.units?.length || item.units.includes(form.unit))
  const rate = Number(form.rate)
  const canSave = form.name.trim().length >= 2 && Boolean(form.category && serviceOptions.some((item) => item.id === form.service)) && Number.isFinite(rate) && rate > 0 && rate <= 1_000_000 && !pending && matchingDetails && (!existingPrice || (existingPrice.active !== false && Number(existingPrice.rate) === rate))
  const duplicateMessage = existing
    ? !matchingDetails ? `A garment named “${existing.name}” already uses ${existing.categoryName} · ${existing.unit}. Match those details to add a new service price.`
      : existingPrice?.active === false ? 'This garment already has a disabled price for this service. Review it in Catalogue before adding another.'
        : existingPrice ? Number(existingPrice.rate) === rate ? 'This garment and service price already exist. Choose a different item or review it in Catalogue.' : 'This garment already has a different price for this service. Review it in Catalogue.'
          : 'This garment already exists. Saving will add the selected service price to that garment.'
    : ''
  function changeUnit(unit: string) {
    const matchingService = services.find((item) => !item.units?.length || item.units.includes(unit))?.id || ''
    setForm((previous) => ({ ...previous, unit, service: matchingService }))
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return
    const photo = photoData || garmentVisuals[form.visualKey as keyof typeof garmentVisuals]
    onSubmit({ garment: { name: form.name.trim(), code: form.code.trim() || undefined, category: form.category, unit: form.unit, hsn: form.hsn.trim() || undefined, visualKey: form.visualKey, photo }, service: form.service, rate })
  }
  const visualOptions = Object.entries(garmentVisuals)
  const [photoData, setPhotoData] = useState('')
  const [photoError, setPhotoError] = useState('')
  return <div className="fixed inset-0 z-[60] grid place-items-center bg-[#17151f]/50 p-4 font-pos text-pos-ink"><section ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="quick-add-garment-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-pos-paper p-5 shadow-2xl outline-none sm:p-6"><header className="flex items-start justify-between gap-3"><div><h2 id="quick-add-garment-title" className="font-figure text-[22px] font-bold">Add garment and price</h2></div><button type="button" aria-label="Close quick add garment" disabled={pending} onClick={onCancel} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#617178] hover:bg-[#f0eee9] disabled:opacity-50"><X className="h-4 w-4" /></button></header><div className="mt-4 rounded-xl border border-[#d7c38e]/60 bg-[#fff8e8] px-3 py-2.5 text-[11px] leading-4 text-[#704f19]">Save adds this item to the store catalogue and this order draft. It does not book an order or take payment. Only users with Catalogue management access can add items.</div>
    {!categories.length || !serviceOptions.length ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2.5 text-xs leading-5 text-pos-danger">Add an active category and a service that supports this unit in Catalogue before using Quick Add.</p> : null}
    <form onSubmit={submit} className="mt-4 space-y-3"><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-pos-ink">Garment name / type <span className="text-pos-danger">*</span><input ref={focus.initialFocusRef} required minLength={2} maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Cotton shirt" className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand focus:ring-2 focus:ring-brand-200" /></label><label className="block text-xs font-semibold text-pos-ink">Garment code <span className="font-normal text-pos-copy">(optional)</span><input maxLength={48} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 48) })} placeholder="Auto-generated if blank" className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand focus:ring-2 focus:ring-brand-200" /></label></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-pos-ink">Category / classification <span className="text-pos-danger">*</span><select required value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand">{categories.map((item) => <option key={item.id} value={item.id}>{item.parentId ? `${catalogue.categories.find((parent) => parent.id === item.parentId)?.name || ''} › ${item.name}` : item.name}</option>)}</select></label><label className="block text-xs font-semibold text-pos-ink">Unit <span className="text-pos-danger">*</span><select required value={form.unit} onChange={(event) => changeUnit(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand">{units.map((unit) => <option key={unit} value={unit}>{unit === 'Piece' ? 'Quantity (Piece)' : unit === 'Square Foot' ? 'Sq.Ft' : unit}</option>)}</select></label></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-pos-ink">Service <span className="text-pos-danger">*</span><select required value={form.service} onChange={(event) => setForm({ ...form, service: event.target.value })} className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand">{serviceOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="block text-xs font-semibold text-pos-ink">Price <span className="text-pos-danger">*</span><span className="relative mt-1 block"><span className="absolute left-3 top-2.5 text-sm text-pos-copy">₹</span><input required type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" value={form.rate} onChange={(event) => setForm({ ...form, rate: event.target.value })} placeholder="0.00" className="h-11 w-full rounded-xl border border-pos-field bg-pos-paper pl-8 pr-3 text-sm font-normal outline-none focus:border-pos-brand" /></span></label></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-pos-ink">HSN / classification code <span className="font-normal text-pos-copy">(optional)</span><input maxLength={32} value={form.hsn} onChange={(event) => setForm({ ...form, hsn: event.target.value.slice(0, 32) })} placeholder="e.g. 9997" className="mt-1 h-11 w-full rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-normal outline-none focus:border-pos-brand" /></label><div className="sm:col-span-2 block text-xs font-semibold text-pos-ink">Picture <span className="font-normal text-pos-copy">(choose one or upload your own)</span>
        <div className="mt-1 flex items-center gap-3"><span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-pos-field bg-pos-paper">{(photoData || garmentVisuals[form.visualKey as keyof typeof garmentVisuals]) ? <img src={photoData || garmentVisuals[form.visualKey as keyof typeof garmentVisuals]} alt="Chosen picture" className="h-full w-full object-contain p-1" /> : null}</span>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-pos-field bg-pos-paper px-3 text-sm font-bold text-pos-link"><Upload className="h-4 w-4" />Upload photo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (event) => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; setPhotoError(''); try { setPhotoData(await shrinkToDataUrl(file)) } catch { setPhotoError('That picture could not be used. Try a .jpg or .png file.') } }} /></label>
          {photoData ? <button type="button" onClick={() => setPhotoData('')} className="text-xs font-bold text-pos-danger">Remove</button> : null}</div>
        {photoError ? <p role="alert" className="mt-1 text-xs text-pos-danger">{photoError}</p> : null}
        <div className="mt-2 grid max-h-36 grid-cols-6 gap-1.5 overflow-y-auto rounded-xl border border-pos-line bg-pos-paper p-2">{visualOptions.map(([key, src]) => <button key={key} type="button" title={key.replace(/([A-Z])/g, ' $1')} onClick={() => { setForm({ ...form, visualKey: key }); setPhotoData('') }} className={`grid h-12 place-items-center overflow-hidden rounded-lg border ${!photoData && form.visualKey === key ? 'border-pos-brand bg-pos-wash' : 'border-transparent hover:bg-pos-wash'}`}><img src={src as string} alt={key} loading="lazy" className="h-full w-full object-contain p-1" /></button>)}</div></div></div>
      {existing ? <p role="status" className="rounded-xl border border-[#d7c38e]/60 bg-[#fff8e8] px-3 py-2 text-[11px] leading-4 text-[#704f19]">{duplicateMessage}</p> : null}{error ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs leading-5 text-pos-danger">{error}</p> : null}
      <footer className="sticky bottom-[-1.25rem] z-10 -mx-5 -mb-5 mt-1 flex flex-col-reverse gap-2 border-t border-pos-line bg-pos-paper px-5 py-3 backdrop-blur sm:bottom-[-1.5rem] sm:-mx-6 sm:-mb-6 sm:flex-row sm:justify-end sm:px-6"><button type="button" disabled={pending} onClick={onCancel} className="rounded-xl border border-pos-field bg-pos-paper px-4 py-2.5 text-sm font-semibold text-pos-ink disabled:opacity-50">Cancel</button><button type="submit" disabled={!canSave || !categories.length} className="inline-flex items-center justify-center gap-2 rounded-xl bg-pos-brand px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}{pending ? 'Saving garment & price…' : 'Save garment & price'}</button></footer></form></section></div>
}
function NewCustomerDialog({ draft, setDraft, pending, canSave, supportsExtendedFields, error, onCancel, onSubmit }: { draft: NewCustomerDraft; setDraft: (draft: NewCustomerDraft) => void; pending: boolean; canSave: boolean; supportsExtendedFields: boolean; error: string; onCancel: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const digits = draft.phone.replace(/\D/g, '')
  const phoneReady = digits.length >= 6 && digits.length <= 15
  const focus = useDialogFocus<HTMLElement, HTMLInputElement>(onCancel)
  return <div className="fixed inset-0 z-[60] grid items-start bg-[#17151f]/50 font-pos text-pos-ink sm:place-items-center sm:p-5"><section ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Add new customer" className="pos-scroll max-h-[100dvh] w-full overflow-y-auto rounded-b-2xl bg-pos-paper p-5 outline-none sm:max-w-[440px] sm:rounded-2xl">
    <div className="flex items-center justify-between"><h2 className="font-figure text-[22px] font-bold">New customer</h2><button type="button" aria-label="Close add customer" disabled={pending} onClick={onCancel} className="-mr-2 grid h-11 w-11 place-items-center rounded-lg hover:bg-pos-wash"><X className="h-5 w-5" /></button></div>
    <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-3.5">
      <label className="pos-label">Customer name<input ref={focus.initialFocusRef} required maxLength={160} autoComplete="off" enterKeyHint="done" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Type the name" className="pos-field h-[52px] text-lg font-semibold" /></label>
      <label className="pos-label">Phone number<input required maxLength={24} type="tel" inputMode="tel" autoComplete="off" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} placeholder="10-digit number" className="pos-field h-[52px] text-lg font-semibold tabular-nums" /></label>
      {supportsExtendedFields ? <><label className="pos-label">Email (optional)<input type="email" maxLength={254} value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} className="pos-field font-normal" /></label><label className="pos-label">Address (optional)<textarea maxLength={500} rows={2} value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} className="pos-field h-auto py-2 font-normal" /></label></> : null}
      {digits.length > 0 && !phoneReady ? <p role="status" className="text-[13px] text-pos-warn">Enter a phone number with 6 to 15 digits.</p> : null}
      {error ? <p role="alert" className="text-[13px] text-pos-danger">{error}</p> : null}
      <div className="flex gap-2.5"><button type="button" disabled={pending} onClick={onCancel} className="pos-btn h-12 flex-1 text-sm">Cancel</button><button type="submit" disabled={!canSave} className="pos-fill h-12 flex-[2] text-[15px]">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{pending ? 'Saving…' : 'Save customer'}</button></div>
    </form></section></div>
}
/** Live "mm:ss remaining" for a pending wallet redemption request — purely
 * a display timer, the real expiry is enforced server-side on confirm. */
function WalletCountdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [])
  const remainingMs = Math.max(0, new Date(expiresAt).getTime() - now)
  const label = remainingMs <= 0 ? 'Expired — cancel and start again' : `Expires in ${String(Math.floor(remainingMs / 60000)).padStart(1, '0')}:${String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, '0')}`
  return <p className={cn('text-[10px] font-semibold', remainingMs <= 0 ? 'text-rose-700' : 'text-[#8a959a]')}>{label}</p>
}
const formatDay = (value: string) => { const date = new Date(`${String(value).slice(0, 10)}T00:00:00`); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
const readableTag = (tag: TagData) => ({ ...tag, expectedDeliveryDate: formatDay(tag.expectedDeliveryDate) })
function defaultDeliveryDate() { const date = new Date(); date.setDate(date.getDate() + 2); return localDateKey(date) }

/** Shrinks an uploaded picture so it stays small enough to store with the catalogue. */
async function shrinkToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.82)
}
