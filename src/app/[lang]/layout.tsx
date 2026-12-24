import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { IntlProvider } from '@/components/IntlProvider'
import SiteHeader from '@/components/SiteHeader'
import SiteFooter from '@/components/SiteFooter'
import { getDictionary } from '@/i18n/server'
import { SUPPORTED_LOCALES, type Locale } from '@/i18n/config'

// Bez tohto Next skladá každú stránku na serveri pri každej návšteve (CPU limit
// Vercelu). Preložené jazyky sa pripravia pri zostavení, ostatné pri prvej
// návšteve a potom idú z CDN. Stránky závislé od prihlásenia majú vlastné
// `dynamic = 'force-dynamic'`.
export function generateStaticParams() {
  return [{ lang: 'sk' }, { lang: 'en' }]
}

type P = {
  children: React.ReactNode
  params: Promise<{ lang: string }>
}

export default async function LangLayout({ children, params }: P) {
  const { lang: rawLang } = await params
  const lang = rawLang as Locale

  if (!SUPPORTED_LOCALES.includes(lang)) notFound()

  const dict = await getDictionary(lang)

  return (
    <IntlProvider lang={lang} dict={dict}>
      <Suspense fallback={null}>
        <SiteHeader lang={lang} />
      </Suspense>
      <main>{children}</main>
      <SiteFooter lang={lang} />
    </IntlProvider>
  )
}

