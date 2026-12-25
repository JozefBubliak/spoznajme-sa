import en from '@/i18n/dictionaries/herd-vote/en.json'
import sk from '@/i18n/dictionaries/herd-vote/sk.json'

/** Vlastný slovník, aby ho nesťahovala každá stránka webu. Česi dostanú slovenčinu, ostatní angličtinu. */
export function herdTexts(lang: string): typeof sk {
  return lang === 'sk' || lang === 'cs' ? sk : en
}
