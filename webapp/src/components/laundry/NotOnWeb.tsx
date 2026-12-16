import { Link } from 'react-router-dom'

/** Shown on the website build for desktop-only screens that have no equivalent on the LNDRY backend. */
export default function NotOnWeb({ title, reason }: { title: string; reason: string }) {
  return (
    <div className="mx-auto mt-10 max-w-xl rounded-xl border border-pos-line bg-pos-paper p-8 text-center">
      <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">{title}</h1>
      <p className="mt-3 text-sm leading-6 text-pos-copy">{reason}</p>
      <Link to="/laundry/dashboard" className="mt-6 inline-flex min-h-10 items-center rounded-xl bg-pos-brand px-5 text-sm font-bold text-white hover:bg-pos-brand">Back to dashboard</Link>
    </div>
  )
}
