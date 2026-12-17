import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, BarChart3, Bell, Bike, BookOpenCheck, ChevronDown, ClipboardList, LayoutDashboard, LogOut, MapPinned, LayoutGrid, Moon, Plus, Printer, ReceiptText, Settings2, Shirt, Sparkles, Sun, Upload, UsersRound, WalletCards, CircleDollarSign, ScanLine, Banknote, ShieldCheck, Route as RouteIcon, Wrench, Search, Cloud, RotateCcw, Landmark, X } from 'lucide-react'
import { Suspense } from 'react'
import { cn } from '@/lib/utils'
import { apiGet, apiPost } from '@/lib/api'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { lndryBrand } from '@/assets/generated/manifest'
import { exportOfflineQueue, offlineQueueSnapshot, replayOfflineQueue, retryOfflineDeadLetters } from '@/lib/api'
import { isWebOnly, sessionFromStoredCloud, clearStoredSession } from '@/lib/cloudAuth'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { canUseUi, type UiPermission } from '@/lib/permissions'

const allNavigation: Array<{ to: string; label: string; icon: typeof LayoutDashboard; permission: UiPermission }> = [
  { to: '/laundry/dashboard', label: 'Home', icon: LayoutDashboard, permission: 'orders.read' },
  { to: '/laundry/statistics', label: 'Overview', icon: BarChart3, permission: 'orders.read' },
  { to: '/laundry/operations', label: 'Work areas', icon: Wrench, permission: 'orders.read' },
  { to: '/laundry/finance', label: 'Finance', icon: ReceiptText, permission: 'settings.manage' },
  { to: '/laundry/finance/statutory', label: 'GST and tax', icon: ShieldCheck, permission: 'settings.manage' },
  { to: '/laundry/management', label: 'Staff and payroll', icon: UsersRound, permission: 'settings.manage' },
  { to: '/laundry/finance-setup', label: 'Finance setup', icon: Landmark, permission: 'settings.manage' },
  { to: '/laundry/packages', label: 'Care packages', icon: Sparkles, permission: 'packages.read' },
  { to: '/laundry/new-order', label: 'New order', icon: Plus, permission: 'orders.create' },
  { to: '/laundry/orders', label: 'Orders', icon: ClipboardList, permission: 'orders.read' },
  { to: '/laundry/customers', label: 'Customers', icon: UsersRound, permission: 'customers.read' },
  { to: '/laundry/online-orders', label: 'Online orders', icon: Cloud, permission: 'orders.read' },
  { to: '/laundry/marketplace-catalogue', label: 'App prices', icon: Cloud, permission: 'catalogue.read' },
  { to: '/laundry/sync-status', label: 'LNDRY app connection', icon: Cloud, permission: 'settings.manage' },
  { to: '/laundry/platform-control', label: 'Platform Control', icon: ShieldCheck, permission: 'settings.manage' },
  { to: '/laundry/platform-orders', label: 'Platform orders', icon: ShieldCheck, permission: 'settings.manage' },
  { to: '/laundry/platform-audit', label: 'Platform audit trail', icon: BookOpenCheck, permission: 'settings.manage' },
  { to: '/laundry/platform-finance', label: 'Platform finance', icon: Landmark, permission: 'settings.manage' },
  { to: '/laundry/garment-tracking', label: 'Garment tracking', icon: ScanLine, permission: 'garments.read' },
  { to: '/laundry/production-queue', label: 'Washing work list', icon: Wrench, permission: 'production.read' },
  { to: '/laundry/quality-claims', label: 'Quality problems', icon: ShieldCheck, permission: 'quality.read' },
  { to: '/laundry/corrections', label: 'Corrections', icon: AlertTriangle, permission: 'quality.read' },
  { to: '/laundry/returns', label: 'Returns', icon: RotateCcw, permission: 'quality.read' },
  { to: '/laundry/routes', label: 'Delivery routes', icon: RouteIcon, permission: 'routes.read' },
  { to: '/laundry/cash-closing', label: 'Cash closing', icon: Banknote, permission: 'cash.read' },
  { to: '/laundry/print-centre', label: 'Print bills and tags', icon: Printer, permission: 'orders.read' },
  { to: '/laundry/settlements', label: 'Captain cash', icon: CircleDollarSign, permission: 'orders.read' },
  { to: '/laundry/dispatch', label: 'Pickup & delivery', icon: Bike, permission: 'orders.read' },
  { to: '/laundry/expenses', label: 'Expenses', icon: WalletCards, permission: 'expenses.create' },
  { to: '/laundry/import-prices', label: 'Import prices', icon: Upload, permission: 'settings.manage' },
  { to: '/laundry/import-catalogue', label: 'Import catalogue', icon: Upload, permission: 'settings.manage' },
  { to: '/laundry/import-customers', label: 'Import customers', icon: UsersRound, permission: 'settings.manage' },
  { to: '/laundry/reports', label: 'Reports', icon: ReceiptText, permission: 'reports.read' },
  { to: '/laundry/catalogue', label: 'Garments & prices', icon: Shirt, permission: 'catalogue.read' },
  { to: '/laundry/settings', label: 'Settings', icon: Settings2, permission: 'settings.manage' },
]

// LNDRY platform administration lives in the LNDRY admin dashboard, and the desktop's finance-setup ledger has no
// counterpart on the LNDRY backend — neither belongs in a shop's website.
const webHiddenScreens = new Set(['/laundry/platform-control', '/laundry/platform-orders', '/laundry/platform-audit', '/laundry/platform-finance', '/laundry/finance-setup'])
const navigation = isWebOnly ? allNavigation.filter((item) => !webHiddenScreens.has(item.to)) : allNavigation

const pick = (...paths: string[]) => paths.flatMap((path) => navigation.find((item) => item.to === `/laundry/${path}`) || [])
/** Everything the shop can open, by the job it belongs to. The rail shows the everyday ones; "More" shows all. */
const navigationGroups: Array<{ id: string; label: string; items: typeof navigation }> = [
  { id: 'counter', label: 'Counter', items: pick('dashboard', 'new-order', 'orders', 'online-orders', 'customers', 'packages', 'print-centre') },
  { id: 'production', label: 'Washing', items: pick('operations', 'production-queue', 'garment-tracking', 'quality-claims', 'corrections', 'returns') },
  { id: 'delivery', label: 'Pickup and delivery', items: pick('dispatch', 'routes', 'settlements') },
  { id: 'money', label: 'Money', items: pick('statistics', 'reports', 'cash-closing', 'expenses', 'finance', 'finance/statutory', 'finance-setup') },
  { id: 'prices', label: 'Garments and prices', items: pick('catalogue', 'marketplace-catalogue', 'import-prices', 'import-catalogue', 'import-customers') },
  { id: 'shop', label: 'Shop', items: pick('settings', 'management', 'sync-status', 'platform-control', 'platform-orders', 'platform-audit', 'platform-finance') },
]
const RAIL: Array<[string, string]> = [['dashboard', 'Home'], ['orders', 'Orders'], ['online-orders', 'Online'], ['customers', 'Customers'], ['dispatch', 'Delivery'], ['garment-tracking', 'Tags'], ['statistics', 'Overview']]
const PHONE_BAR = ['dashboard', 'orders', 'customers']

const themeStorageKey = 'epic-laundry-theme-v1'
function initialDarkTheme() {
  try { return window.localStorage.getItem(themeStorageKey) === 'dark' } catch { return false }
}

export function LaundryShell() {
  const navigate = useNavigate()
  const location = useLocation()
  // Billing owns the whole window and brings its own top bar.
  const isCounterScreen = /^\/laundry\/new-order\/?$/.test(location.pathname)
  const [moreOpen, setMoreOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [darkTheme, setDarkTheme] = useState(initialDarkTheme)
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => isWebOnly ? Promise.resolve(sessionFromStoredCloud()) : apiGet<Session>('/auth/session') })
  const workspace = useQuery({ queryKey: ['workspace-mode'], queryFn: () => window.epic?.workspaceStatus?.() || (isWebOnly ? Promise.resolve({ mode: 'production' as const }) : apiGet<{ mode: 'production' | 'demo' }>('/workspace/status')) })
  const notifications = useQuery({ queryKey: ['notifications'], queryFn: () => apiGet<NotificationItem[]>('/notifications') })
  const markRead = useMutation({ mutationFn: (id: string) => apiPost(`/notifications/${id}/read`, { read: true }), onSuccess: () => notifications.refetch() })
  const signOut = useMutation({ mutationFn: () => isWebOnly ? Promise.resolve(clearStoredSession()) : apiPost('/auth/sign-out'), onSuccess: () => window.location.assign(import.meta.env.BASE_URL) })
  const resetDemo = useMutation({ mutationFn: () => window.epic?.resetDemoWorkspace?.() || Promise.reject(new Error('Demo reset is only available in the desktop application.')) })
  const permittedNavigation = navigation.filter((item) => canUseUi(session.data?.user?.roles, item.permission))
  const allowed = (path: string) => permittedNavigation.find((item) => item.to === `/laundry/${path}`)
  const canBook = canUseUi(session.data?.user?.roles, 'orders.create')
  const unread = (notifications.data || []).filter((item) => !item.read).length
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkTheme)
    document.documentElement.style.colorScheme = darkTheme ? 'dark' : 'light'
    try { window.localStorage.setItem(themeStorageKey, darkTheme ? 'dark' : 'light') } catch { /* preference remains session-local */ }
  }, [darkTheme])
  useEffect(() => {
    // A new page starts at its own heading, not at the scroll position of the page before it.
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    setMoreOpen(false); setNotificationsOpen(false)
  }, [location.pathname])
  useEffect(() => {
    let buffer = ''
    let timeout: number | undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        const value = buffer.trim()
        buffer = ''
        window.clearTimeout(timeout)
        if (!value || !/^(ELT|GU|ELB|LND|INV)-/i.test(value)) return
        event.preventDefault()
        event.stopPropagation()
        const routed = window.dispatchEvent(new CustomEvent('epic-global-scan', { cancelable: true, detail: { code: value } }))
        if (routed) {
          void apiGet<Array<{ path: string; kind?: string }>>(`/laundry/search?q=${encodeURIComponent(value)}`)
            .then((matches) => {
              const exact = matches.find((match) => match.path)
              if (exact) {
                const scanTarget = exact.kind === 'garment' || exact.kind === 'container'
                navigate(`${exact.path}${scanTarget ? (exact.path.includes('?') ? '&' : '?') + 'scan=1' : ''}`)
              }
              else navigate(`/laundry/garment-tracking?tag=${encodeURIComponent(value)}&scan=1`)
            })
            .catch(() => navigate(`/laundry/garment-tracking?tag=${encodeURIComponent(value)}&scan=1`))
        }
        return
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        buffer = `${buffer}${event.key}`.slice(-160)
        window.clearTimeout(timeout)
        timeout = window.setTimeout(() => { buffer = '' }, 180)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true); window.clearTimeout(timeout) }
  }, [navigate])

  const palette = <CommandPalette destinations={permittedNavigation.map((item) => ({ to: item.to, label: item.label, icon: item.icon, ws: 'Laundry' }))} recordSearchPath="/laundry/search" />
  const loading = <div role="status" data-testid="route-transition-loading" aria-live="polite" className="grid min-h-[60dvh] place-items-center text-sm font-semibold text-pos-copy">Opening…</div>
  if (isCounterScreen) return <div className="h-[100dvh] overflow-hidden bg-pos-paper font-pos text-pos-ink"><Suspense key={location.pathname} fallback={loading}><Outlet /></Suspense>{palette}</div>

  const isHere = (path: string) => location.pathname === `/laundry/${path}` || location.pathname.startsWith(`/laundry/${path}/`)
  const railItem = 'relative flex h-[54px] w-full shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] text-[11.5px] font-semibold leading-none transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-brand-300'
  const tone = (on: boolean) => on ? 'bg-pos-wash text-pos-link' : 'text-pos-copy hover:bg-pos-soft hover:text-pos-ink'
  return <div className="min-h-[100dvh] bg-pos-paper font-pos text-sm leading-normal text-pos-ink selection:bg-brand-100">
    <aside className="pos-scroll pos-bare fixed inset-y-0 left-0 z-30 hidden w-[84px] flex-col gap-0.5 overflow-y-auto border-r border-pos-line bg-pos-paper px-1.5 pb-2 md:flex print:hidden" aria-label="Main menu">
      <NavLink to="/laundry/dashboard" aria-label="LNDRY home" className="grid h-[58px] shrink-0 place-items-center"><img src={lndryBrand.markTight} alt="" className="h-9 w-9 object-contain" /></NavLink>
      {canBook ? <NavLink to="/laundry/new-order" className="mb-1.5 flex h-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] bg-pos-brand text-[11.5px] font-semibold leading-none text-white transition-colors hover:bg-brand-600 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-1 focus-visible:outline-brand-300"><Plus className="h-5 w-5" strokeWidth={2.6} />New order</NavLink> : null}
      {RAIL.map(([path, label]) => { const item = allowed(path); if (!item) return null; const Icon = item.icon; return <NavLink key={path} to={item.to} aria-current={isHere(path) ? 'page' : undefined} className={cn(railItem, tone(isHere(path)))}><Icon className="h-5 w-5" />{label}</NavLink> })}
      <button type="button" aria-expanded={moreOpen} aria-controls="laundry-more-menu" onClick={() => setMoreOpen(true)} className={cn(railItem, tone(moreOpen))}><LayoutGrid className="h-5 w-5" />More</button>
      <button type="button" onClick={() => setNotificationsOpen(true)} aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className={cn(railItem, 'mt-auto', tone(false))}><Bell className="h-5 w-5" />Alerts{unread ? <span className="absolute right-4 top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-pos-danger px-1 text-[11px] font-bold text-white dark:text-[#17151f]">{unread > 9 ? '9+' : unread}</span> : null}</button>
    </aside>

    <nav aria-label="Main menu" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-pos-line bg-pos-paper px-1 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      {PHONE_BAR.slice(0, 2).map((path) => <PhoneTab key={path} item={allowed(path)} label={RAIL.find(([to]) => to === path)![1]} here={isHere(path)} />)}
      {canBook ? <NavLink to="/laundry/new-order" className="my-1.5 flex h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl bg-pos-brand text-[11px] font-semibold text-white"><Plus className="h-5 w-5" strokeWidth={2.6} />New</NavLink> : <span />}
      {PHONE_BAR.slice(2).map((path) => <PhoneTab key={path} item={allowed(path)} label="Customers" here={isHere(path)} />)}
      <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className="relative flex h-[62px] flex-col items-center justify-center gap-1 text-[11px] font-semibold text-pos-copy"><LayoutGrid className="h-5 w-5" />More{unread ? <span className="absolute right-5 top-2.5 h-2 w-2 rounded-full bg-pos-danger" /> : null}</button>
    </nav>

    <div className="pb-[62px] md:pb-0 md:pl-[84px] print:p-0">
      <div className="fixed right-4 top-3 z-20 print:hidden"><OfflineQueueIndicator /></div>
      <main className={cn('mx-auto w-full', !OWN_LAYOUT.test(location.pathname) && 'max-w-[1440px] px-4 py-5 md:px-6')}>
        <Suspense key={location.pathname.split('/').slice(0, 3).join('/')} fallback={loading}><Outlet /></Suspense>
      </main>
    </div>

    {notificationsOpen ? <><button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)} className="fixed inset-0 z-40 cursor-default bg-[#17151f]/30" /><div className="fixed bottom-[70px] left-3 right-3 z-50 md:bottom-3 md:left-[92px] md:right-auto md:w-[380px]"><NotificationPopover rows={notifications.data || []} pending={markRead.isPending} onRead={(id) => markRead.mutate(id)} onClose={() => setNotificationsOpen(false)} /></div></> : null}
    {moreOpen ? <MoreMenu items={permittedNavigation} unread={unread} signedInAs={session.data?.user?.username || ''} dark={darkTheme} demo={workspace.data?.mode === 'demo'} resetting={resetDemo.isPending}
      onTheme={() => setDarkTheme((current) => !current)} onAlerts={() => { setMoreOpen(false); setNotificationsOpen(true) }} onReset={() => { if (window.confirm('Reset all sample customers, orders and settings in the writable sample workspace? Production data is not affected.')) resetDemo.mutate() }} onSignOut={() => signOut.mutate()} onClose={() => setMoreOpen(false)} /> : null}
    {palette}
  </div>
}

// These pages lay themselves out edge to edge and to the full height of the window.
const OWN_LAYOUT = /^\/laundry\/(dashboard|statistics|orders(\/[^/]+)?|customers)\/?$/

function PhoneTab({ item, label, here }: { item?: (typeof navigation)[number]; label: string; here: boolean }) {
  if (!item) return <span />
  const Icon = item.icon
  return <NavLink to={item.to} aria-current={here ? 'page' : undefined} className={cn('flex h-[62px] flex-col items-center justify-center gap-1 text-[11px] font-semibold', here ? 'text-pos-link' : 'text-pos-copy')}><Icon className="h-5 w-5" strokeWidth={here ? 2.4 : 2} />{label}</NavLink>
}

/** Every page on one sheet, with a search box: no menu inside a menu. */
function MoreMenu({ items, unread, signedInAs, dark, demo, resetting, onTheme, onAlerts, onReset, onSignOut, onClose }: {
  items: typeof navigation; unread: number; signedInAs: string; dark: boolean; demo: boolean; resetting: boolean
  onTheme: () => void; onAlerts: () => void; onReset: () => void; onSignOut: () => void; onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const focus = useDialogFocus<HTMLDivElement, HTMLInputElement>(onClose)
  const navigate = useNavigate()
  const wanted = search.trim().toLowerCase()
  const groups = navigationGroups.map((group) => ({ ...group, items: group.items.filter((item) => items.includes(item) && (!wanted || `${item.label} ${group.label}`.toLowerCase().includes(wanted))) })).filter((group) => group.items.length)
  return <div className="fixed inset-0 z-50 bg-[#17151f]/40 print:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} id="laundry-more-menu" role="dialog" aria-modal="true" aria-label="All pages" className="flex h-full w-full flex-col bg-pos-paper outline-none md:ml-[84px] md:w-[min(880px,calc(100%-84px))]">
      <div className="flex shrink-0 items-center gap-2 p-3 md:p-4"><label className="flex h-12 flex-1 items-center gap-2.5 rounded-[10px] border border-pos-line px-3.5 focus-within:border-pos-brand"><Search className="h-[18px] w-[18px] text-pos-copy" /><input ref={focus.initialFocusRef} aria-label="Find a page" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && groups[0]) navigate(groups[0].items[0].to) }} placeholder="Find a page" className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-pos-copy" /></label><button type="button" onClick={onClose} aria-label="Close menu" className="pos-btn h-12 w-12 px-0"><X className="h-5 w-5" /></button></div>
      <nav className="pos-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4 md:px-4"><div className="gap-x-6 sm:columns-2 md:columns-3">{groups.map((group) => <section key={group.id} className="mb-5 break-inside-avoid"><h2 className="px-2.5 pb-1 text-[13px] font-semibold text-pos-copy">{group.label}</h2>{group.items.map((item) => <NavLink key={item.to} to={item.to} end className={({ isActive }) => cn('flex min-h-11 items-center gap-3 rounded-[10px] px-2.5 text-[15px] font-medium', isActive ? 'bg-pos-wash text-pos-link' : 'hover:bg-pos-soft')}><item.icon className="h-[18px] w-[18px] shrink-0 text-pos-link" />{item.label}</NavLink>)}</section>)}</div>
        {!groups.length ? <p className="py-12 text-center text-pos-copy">No page has that name.</p> : null}</nav>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-pos-line p-3 md:px-4">
        <div className="mr-auto min-w-0"><StoreSwitcher /><p className="truncate font-semibold tabular-nums">{signedInAs}</p></div>
        {demo ? <button type="button" disabled={resetting} onClick={onReset} className="pos-btn">{resetting ? 'Resetting…' : 'Sample workspace: reset'}</button> : null}
        <button type="button" onClick={onAlerts} className="pos-btn md:hidden"><Bell className="h-4 w-4" />Alerts{unread ? ` (${unread})` : ''}</button>
        <button type="button" onClick={onTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} className="pos-btn">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{dark ? 'Light' : 'Dark'}</button>
        <button type="button" onClick={onSignOut} className="pos-btn text-pos-danger"><LogOut className="h-4 w-4" />Sign out</button>
      </div>
    </div>
  </div>
}

export function OfflineQueueIndicator() {
  const [items, setItems] = useState(() => offlineQueueSnapshot())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = () => setItems(offlineQueueSnapshot())
  async function replay() {
    setBusy(true); setError('')
    try {
      const result = await replayOfflineQueue()
      refresh()
      if (result.failed) {
        const reason = offlineQueueSnapshot().find((item) => item.lastError)?.lastError
        setError(`${result.failed} offline command${result.failed === 1 ? '' : 's'} could not be delivered.${reason ? ` Last error: ${reason}` : ''}`)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Offline replay is unavailable.') } finally { setBusy(false) }
  }
  function retryDeadLetters() { retryOfflineDeadLetters(); refresh(); setError('Dead-letter commands were reset and are ready for replay.') }
  async function exportQueue() {
    const content = exportOfflineQueue()
    try {
      if (window.epic?.saveFile) {
        const result = await window.epic.saveFile({ content, suggestedName: 'epic-laundry-offline-queue.json', filters: [{ name: 'JSON', extensions: ['json'] }, { name: 'All Files', extensions: ['*'] }] })
        if (result.ok) setError(`Offline queue exported${result.path ? ` to ${result.path}` : ''}.`)
        else setError('Offline queue export was cancelled.')
        return
      }
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url; link.download = 'epic-laundry-offline-queue.json'; link.style.display = 'none'
      document.body.append(link); link.click(); link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
      setError('Offline queue downloaded as epic-laundry-offline-queue.json.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not export the offline queue.') }
  }
  useEffect(() => {
    const onChange = () => refresh(); const onOnline = () => void replay()
    window.addEventListener('epic-offline-queue-changed', onChange); window.addEventListener('online', onOnline)
    const timer = window.setInterval(() => { if (navigator.onLine && offlineQueueSnapshot().some((item) => !item.deadLetter)) void replay() }, 15000)
    return () => { window.removeEventListener('epic-offline-queue-changed', onChange); window.removeEventListener('online', onOnline); window.clearInterval(timer) }
  }, [])
  const pending = items.filter((item) => !item.deadLetter).length; const dead = items.filter((item) => item.deadLetter).length
  if (!pending && !dead && !error) return null
  return <div className="relative"><button type="button" onClick={() => void replay()} disabled={busy || !pending} className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[10px] font-extrabold uppercase tracking-[.1em] ${dead ? 'bg-rose-50 text-rose-700' : 'bg-[#fff2ce] text-[#855815]'} disabled:opacity-50`} title={error || `${pending} offline command${pending === 1 ? '' : 's'} waiting`}><span className={`h-2 w-2 rounded-full ${dead ? 'bg-rose-500' : 'bg-[#c79129]'}`} />{busy ? 'Syncing…' : `${pending || dead} offline`}</button>{(error || dead) ? <div className="absolute right-0 top-11 z-40 w-80 rounded-xl border border-[#263f44]/10 bg-pos-paper p-3 text-xs text-[#617178] shadow-xl"><p className="font-semibold text-[#31484d]">Offline replay</p><p className="mt-1 leading-5">{error || `${dead} command${dead === 1 ? '' : 's'} need review after five failed attempts.`}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={retryDeadLetters} disabled={!dead} className="rounded-lg bg-[#39786f] px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-40">Retry dead letters</button><button type="button" onClick={() => void exportQueue()} className="rounded-lg border border-[#39786f]/20 px-2.5 py-1.5 text-[10px] font-bold text-[#39786f]">Export queue</button></div></div> : null}</div>
}

type Session = { user: { username: string; roles: string[]; storeId: string } | null }
type Branch = { id: string; name: string; code: string; enabled: boolean; roles: string[] }
type NotificationItem = { id: string; title: string; body?: string; kind?: string; severity?: string; read?: boolean; created_at: string }

function NotificationPopover({ rows, pending, onRead, onClose }: { rows: NotificationItem[]; pending: boolean; onRead: (id: string) => void; onClose: () => void }) {
  return <div role="dialog" aria-label="Notifications" className="overflow-hidden rounded-xl border border-pos-line bg-pos-paper shadow-2xl"><div className="flex items-center justify-between border-b border-[#263f44]/10 px-4 py-3"><div><p className="font-figure text-lg font-bold">Alerts</p></div><button type="button" onClick={onClose} className="text-xs font-semibold text-[#718087]">Close</button></div><div className="max-h-80 overflow-y-auto">{rows.length ? rows.slice(0, 20).map((item) => <div key={item.id} className={`border-b border-[#263f44]/8 px-4 py-3 ${item.read ? 'bg-pos-paper' : 'bg-[#f4f8f5]'}`}><div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold text-[#24464a]">{item.title}</p><p className="mt-1 text-xs leading-5 text-[#718087]">{item.body}</p><p className="mt-1 text-[10px] uppercase tracking-[.1em] text-[#91a09f]">{item.kind || 'System'} · {new Date(item.created_at).toLocaleString('en-IN')}</p></div>{!item.read && <button type="button" disabled={pending} onClick={() => onRead(item.id)} className="shrink-0 rounded-lg bg-pos-paper px-2 py-1 text-[10px] font-bold text-[#39786f] ring-1 ring-inset ring-[#39786f]/20">Mark read</button>}</div></div>) : <p className="p-8 text-center text-sm text-[#718087]">No notifications yet.</p>}</div></div>
}

function StoreSwitcher() {
  // A LNDRY vendor account is one shop, not several interchangeable
  // branches — epic's own multi-branch switcher has no real-backend
  // equivalent to switch between, so the website build skips the query
  // entirely rather than crash on a shape (session.user.roles) the real
  // backend never returns the way the local desktop server's own
  // /auth/session did.
  if (isWebOnly) return null
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => apiGet<Session>('/auth/session') })
  const isOwner = Boolean(session.data?.user?.roles.includes('owner'))
  const branches = useQuery({ queryKey: ['branch-memberships'], queryFn: () => apiGet<Branch[]>('/settings/stores'), enabled: isOwner })
  const active = branches.data?.find((branch) => branch.id === session.data?.user?.storeId)
  const switchStore = useMutation({ mutationFn: (storeId: string) => apiPost('/auth/switch-store', { storeId }), onSuccess: () => window.location.assign(`${import.meta.env.BASE_URL}#/laundry/dashboard`) })
  if (!isOwner || !branches.data?.length) return <div className="flex items-center gap-2 text-sm text-pos-copy"><BookOpenCheck className="h-4 w-4 text-[#3a7d78]" /><span>Local desktop workspace</span></div>
  return <label className="flex items-center gap-2 text-sm text-pos-copy"><MapPinned className="h-4 w-4 text-[#3a7d78]" /><span className="sr-only">Active branch</span><div className="relative"><select aria-label="Active branch" value={session.data?.user?.storeId || ''} disabled={switchStore.isPending} onChange={(event) => switchStore.mutate(event.target.value)} className="appearance-none rounded-lg bg-transparent py-1 pr-6 font-semibold text-[#31484d] outline-none hover:bg-[#eeece6] disabled:opacity-60">{branches.data.filter((branch) => branch.enabled).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-0 top-1.5 h-4 w-4" /></div><span className="text-xs text-[#819095]">{active ? 'Local branch' : 'Switching…'}</span></label>
}
