import type { ReactNode } from 'react'
import VisualEmptyState from '@/components/laundry/VisualEmptyState'

type PlatformConnectionStateProps = {
  pageTitle: string
  pageDescription: string
  stateTitle: string
  stateDetail: string
  action?: ReactNode
}

export default function PlatformConnectionState({ pageTitle, pageDescription, stateTitle, stateDetail, action }: PlatformConnectionStateProps) {
  return <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
    <header className="max-w-3xl">
      <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">{pageTitle}</h1>
      <p className="mt-2 text-sm leading-6 text-pos-copy">{pageDescription}</p>
    </header>
    <section className="mt-5 rounded-xl border border-pos-line bg-pos-paper px-5" aria-label={pageTitle}>
      <VisualEmptyState kind="orders" title={stateTitle} detail={stateDetail} action={action} />
    </section>
  </div>
}
