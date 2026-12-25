import { herdTexts } from '@/lib/herdvote/texts'

/** Čo je zadarmo a čo za 9 €. Rovnaké znenie na úvodnej stránke aj pred založením hry. */
export default function Pricing({ lang }: { lang: string }) {
  const t = herdTexts(lang).price
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {([[t.freeTitle, t.freePrice, t.free], [t.fullTitle, t.fullPrice, t.full]] as const).map(([title, price, items]) => (
          <div key={title} className="hv-card p-5 text-left">
            <h3 className="font-sans text-sm font-bold tracking-normal text-white/85">{title}</h3>
            <p className="mt-1 text-3xl font-black text-white">{price}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-white/90">
              {items.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-center text-sm font-semibold text-white">{t.players}</p>
    </div>
  )
}
