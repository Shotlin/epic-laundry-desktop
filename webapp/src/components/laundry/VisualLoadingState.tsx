import { Loader2, type LucideIcon } from 'lucide-react'

type VisualLoadingStateProps = {
  title: string
  detail: string
  icon?: LucideIcon
}

/**
 * A deliberate loading surface for operator pages. It keeps the workspace
 * visually grounded while a server-backed query is in flight and gives
 * automated visual review a stable, discoverable loading state.
 */
export default function VisualLoadingState({ title, detail, icon: Icon = Loader2 }: VisualLoadingStateProps) {
  return <section data-testid="page-loading" aria-live="polite" className="grid min-h-[18rem] place-items-center rounded-xl border border-pos-line bg-pos-paper px-6 py-12">
    <div className="max-w-sm text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-xl bg-pos-wash text-pos-link">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg text-pos-ink font-figure font-bold">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-pos-copy">{detail}</p>
      <div className="mx-auto mt-5 flex items-center justify-center gap-2 text-xs font-bold text-pos-link">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Reading local records
      </div>
    </div>
  </section>
}
