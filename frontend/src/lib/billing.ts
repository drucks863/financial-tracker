// Subscription billing frequencies. The sheet's values are free text, so this reads them loosely.

/**
 * How many times a month a billing frequency charges. "Biweekly" and "every 2 weeks" are 26 a year and
 * "semimonthly" twice a month; anything not recognized counts as monthly. Before 2026-12-21 every
 * "semi…" was read as semiannual and every-two-weeks as monthly.
 */
export function chargesPerMonth(frequency: string): number {
  const f = (frequency || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (/^(year|annual)/.test(f)) return 1 / 12
  if (/^(semiannual|biannual|halfyear|every6months|twiceayear|semiyear)/.test(f)) return 1 / 6
  if (/^(semimonth|twiceamonth)/.test(f)) return 2
  if (/^quarter|^every3months/.test(f)) return 1 / 3
  if (/^(biweek|every2weeks|everytwoweeks|fortnight)/.test(f)) return 26 / 12
  if (/^week|^everyweek/.test(f)) return 52 / 12
  return 1
}
