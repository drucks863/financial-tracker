<script setup lang="ts">
import { computed, ref, watch, type WritableComputedRef } from 'vue'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import SimulatorShell from '../components/SimulatorShell.vue'
import SimField from '../components/SimField.vue'
import BaseChart from '../components/BaseChart.vue'
import { useScenario } from '../lib/scenario'
import { summarize, rentVsBuy, PMI_ENDS_AT, type MortgageInputs } from '../lib/mortgage'
import { realFigures } from '../store/real-figures'
import { STATES, US_AVERAGE, INSURANCE_BASIS, stateByCode, stateDefaults, stateChecks } from '../lib/states'
import { localYm, money, moneyCompact, pct, shortDate, ymLabel } from '../lib/format'
import { series, ROLE, brand, otherColor } from '../lib/chart-colors'
import type { ChartBuilder } from '../lib/chart-types'

const emit = defineEmits<{ navigate: [id: string] }>()

// Starting assumptions that don't come from your data. US figures, each one an input below.
const DEFAULTS = {
  price: 410_000, // US median existing-home price, NAR 2025
  downPayment: 0.2,
  closingCosts: 0.03, // buyer closing costs usually run 2–5% of the price
  rate: 0.072, // Freddie Mac 30-year fixed average, December 2026 (~7.2%)
  termYears: 30,
  points: 0,
  pmiRate: 0.007, // conventional PMI is usually 0.3–1.5% of the loan a year
  propertyTaxRate: 0.01, // US effective property tax is about 0.9–1% of value
  hoaMonthly: 0,
  maintenanceRate: 0.01, // the 1% rule for upkeep and repairs
  costGrowth: 0.03,
  appreciation: 0.03,
  extraMonthly: 0,
  extraYearly: 0,
  rentGrowth: 0.03,
  investReturn: 0.07,
  sellingCosts: 0.06
}

// Where the home is: sets the tax, insurance and closing-tax starting numbers and the checks.
// Kept in this browser like the rest of the page, but outside the scenario, so "Reset to my numbers"
// keeps the state and untouched fields follow it.
const STATE_KEY = 'financial-tracker.mortgage-state'
const readState = () => {
  try {
    return localStorage.getItem(STATE_KEY) || US_AVERAGE.code
  } catch {
    return US_AVERAGE.code
  }
}
const stateCode = ref(readState())
const STATE_OPTIONS = [US_AVERAGE, ...STATES].map((state) => ({ label: state.name, value: state.code }))
const homeState = computed(() => stateByCode(stateCode.value))
watch(stateCode, (code) => {
  try {
    localStorage.setItem(STATE_KEY, code)
  } catch {
    /* storage blocked */
  }
})
const thisYear = new Date().getFullYear()

// The starting point: your real numbers where the app has them (copied as plain numbers).
function fromReal() {
  const real = realFigures.value
  const local = stateDefaults(homeState.value, DEFAULTS.price)
  // your share of the home: your share of today's rent when it's split, otherwise all of it
  const share = real.rentTotalMonthly > 0 ? real.rentMonthly / real.rentTotalMonthly : 1
  return {
    price: DEFAULTS.price,
    downPayment: DEFAULTS.downPayment,
    closingCosts: DEFAULTS.closingCosts,
    mortgageTaxRate: local.mortgageTaxRate,
    yearBuilt: 0,
    yourShare: Math.round(share * 100) / 100,
    rate: DEFAULTS.rate,
    termYears: DEFAULTS.termYears,
    points: DEFAULTS.points,
    pmiRate: DEFAULTS.pmiRate,
    extraMonthly: DEFAULTS.extraMonthly,
    extraYearly: DEFAULTS.extraYearly,
    propertyTaxRate: homeState.value.code === US_AVERAGE.code ? DEFAULTS.propertyTaxRate : local.propertyTaxRate,
    taxExemption: local.taxExemption,
    taxGrowth: Math.min(local.taxCap ?? DEFAULTS.costGrowth, DEFAULTS.costGrowth),
    assessmentsYearly: 0,
    // 0 = follow the state's average for the price you enter (see `insuranceEstimate`) until you type a quote
    insuranceYearly: 0,
    floodInsuranceYearly: 0,
    hoaMonthly: DEFAULTS.hoaMonthly,
    maintenanceRate: DEFAULTS.maintenanceRate,
    costGrowth: DEFAULTS.costGrowth,
    rentMonthly: Math.round(real.rentTotalMonthly),
    rentGrowth: DEFAULTS.rentGrowth,
    investReturn: DEFAULTS.investReturn,
    appreciation: DEFAULTS.appreciation,
    sellingCosts: DEFAULTS.sellingCosts,
    salary: real.salary,
    loanPaymentsMonthly: Math.round(real.loans.reduce((total, loan) => total + loan.monthlyPayment, 0))
  }
}
type Inputs = ReturnType<typeof fromReal>
type Key = keyof Inputs & string

const scenario = useScenario<Inputs>('mortgage', fromReal)
// Insurance follows the state's average for the price you enter until you type your own quote.
const insuranceTyped = computed(() => scenario.changed('insuranceYearly'))
const insuranceEstimate = computed(() => stateDefaults(homeState.value, scenario.inputs.value.price).insuranceYearly)
const values = computed(() => (insuranceTyped.value ? scenario.inputs.value : { ...scenario.inputs.value, insuranceYearly: insuranceEstimate.value }))

const toEngine = (v: Inputs): MortgageInputs => ({
  price: v.price,
  downPayment: v.downPayment,
  rate: v.rate,
  termYears: Math.max(1, Math.round(v.termYears)),
  points: v.points,
  closingCosts: v.closingCosts,
  mortgageTaxRate: v.mortgageTaxRate,
  propertyTaxRate: v.propertyTaxRate,
  taxExemption: v.taxExemption,
  taxGrowth: v.taxGrowth,
  assessmentsYearly: v.assessmentsYearly,
  insuranceYearly: v.insuranceYearly,
  floodInsuranceYearly: v.floodInsuranceYearly,
  pmiRate: v.pmiRate,
  hoaMonthly: v.hoaMonthly,
  maintenanceRate: v.maintenanceRate,
  costGrowth: v.costGrowth,
  appreciation: v.appreciation,
  extraMonthly: v.extraMonthly,
  extraYearly: v.extraYearly
})
const engine = computed(() => toEngine(values.value))
const result = computed(() => summarize(engine.value))
const comparison = computed(() =>
  rentVsBuy(
    engine.value,
    { rentMonthly: values.value.rentMonthly, rentGrowth: values.value.rentGrowth, investReturn: values.value.investReturn, sellingCosts: values.value.sellingCosts },
    Math.max(30, engine.value.termYears)
  )
)

const share = computed(() => Math.min(1, Math.max(0, values.value.yourShare)))
const split = computed(() => share.value < 0.995)
const mine = (amount: number) => amount * share.value

// Closing this month, first payment the month after next (the usual gap).
const addMonths = (ym: string, count: number) => {
  const [year, month] = ym.split('-').map(Number)
  const total = year * 12 + month - 1 + count
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}
const firstPayment = computed(() => addMonths(localYm(), 2))
const monthOf = (index: number) => addMonths(firstPayment.value, index)
const yearsAndMonths = (months: number) => {
  const years = Math.floor(months / 12)
  const rest = months % 12
  return [years ? `${years} yr` : '', rest ? `${rest} mo` : ''].filter(Boolean).join(' ') || '0 mo'
}

/* ---- results ---- */

const first = computed(() => result.value.firstMonth)
const payoff = computed(() => monthOf(result.value.months - 1))
const savedMonths = computed(() => result.value.baseMonths - result.value.months)
const savedInterest = computed(() => result.value.baseInterest - result.value.totalInterest)
const ltv = computed(() => (values.value.price ? result.value.loan / values.value.price : 0))
const pmiEnds = computed(() => (result.value.pmiMonths ? monthOf(result.value.pmiMonths) : null))

/** The monthly bill, piece by piece; upkeep is a cost of owning but not in the payment. */
const PARTS = computed(() => {
  const parts = [
    { key: 'pi', label: 'Principal and interest', amount: first.value.principalAndInterest, color: 'var(--nw-investments)' },
    { key: 'tax', label: 'Property tax', amount: first.value.tax, color: 'var(--series-expense)' },
    { key: 'assessments', label: 'Special assessments (CDD)', amount: first.value.assessments, color: 'var(--c-assessments)' },
    {
      key: 'insurance',
      label: values.value.floodInsuranceYearly > 0 ? 'Homeowners and flood insurance' : 'Homeowners insurance',
      amount: first.value.insurance,
      color: 'var(--c-insurance)'
    },
    { key: 'pmi', label: 'PMI', amount: first.value.pmi, color: 'var(--nw-debt)' },
    { key: 'hoa', label: 'HOA dues', amount: first.value.hoa, color: 'var(--c-hoa)' }
  ]
  return parts.filter((part) => part.amount > 0.5 || part.key === 'pi')
})
const firstInterest = computed(() => result.value.rows[0]?.interest ?? 0)
const showUpkeep = computed(() => showMore.value && first.value.maintenance > 0.5)
const closingMonth = computed(() => localYm())
const closeItems = computed(() => {
  const close = result.value.cashToClose
  return [
    { label: `Down payment (${pct(values.value.downPayment)})`, amount: close.down, note: '' },
    { label: `Closing costs (${pct(values.value.closingCosts)})`, amount: close.closing, note: 'lender fees, title, appraisal, prepaid escrow' },
    { label: `${homeState.value.code === 'FL' ? 'Florida' : 'State'} mortgage taxes`, amount: close.mortgageTax, note: homeState.value.code === 'FL' ? 'doc stamps 0.35% + intangible tax 0.2% of the loan' : '' },
    { label: 'Discount points', amount: close.points, note: '' }
  ].filter((item) => item.amount > 0.5 || item.label.startsWith('Down'))
})
const allIn = computed(() => first.value.total + first.value.maintenance)

// Affordability: your share against your own gross pay. Lenders look for about 28% on housing and
// 36% with other debts (up to ~45–50% is approved with strong credit).
const grossMonthly = computed(() => values.value.salary / 12)
const housingRatio = computed(() => (grossMonthly.value ? mine(first.value.total) / grossMonthly.value : null))
const debtRatio = computed(() => (grossMonthly.value ? (mine(first.value.total) + values.value.loanPaymentsMonthly) / grossMonthly.value : null))
const ratioClass = (ratio: number | null, limit: number) => (ratio === null ? '' : ratio <= limit ? 'pos' : ratio <= limit + 0.08 ? 'warn' : 'neg')
const cash = computed(() => realFigures.value.netWorth?.Cash ?? null)
const cashLeft = computed(() => (cash.value === null ? null : cash.value - mine(result.value.cashToClose.total)))
const rentNow = computed(() => values.value.rentMonthly)
const versusRent = computed(() => mine(first.value.total) - mine(rentNow.value))

/* ---- state checks ---- */

const checks = computed(() =>
  stateChecks(homeState.value, {
    price: values.value.price,
    loan: result.value.loan,
    yearBuilt: values.value.yearBuilt,
    insuranceYearly: values.value.insuranceYearly,
    floodInsuranceYearly: values.value.floodInsuranceYearly,
    assessmentsYearly: values.value.assessmentsYearly,
    taxExemption: values.value.taxExemption,
    propertyTaxRate: values.value.propertyTaxRate,
    mortgageTaxRate: values.value.mortgageTaxRate,
    thisYear
  })
)
const CHECK_ICON = { warn: 'pi pi-exclamation-triangle', info: 'pi pi-info-circle', good: 'pi pi-check-circle' } as const

/* ---- inputs ---- */

type Kind = 'money' | 'percent' | 'years' | 'year'
interface FieldSpec {
  key: Key
  label: string
  kind: Kind
  source?: () => string | undefined
  hint?: () => string | undefined
  min?: number
  max?: number
  /** percent fields: decimals shown */
  step?: number
  hidden?: () => boolean
}

const profileRent = () => (realFigures.value.rentTotalMonthly ? 'your profile’s rent' : undefined)
const hasHomestead = () => !!homeState.value.homesteadExemption || values.value.taxExemption > 0 || scenario.real.value.taxExemption > 0

// The basic groups are what a realistic monthly payment and cash to close need. Everything else
// (upkeep, extra payments, flood, renting, affordability) sits under "More options".
const GROUPS: { title: string; more?: boolean; fields: FieldSpec[] }[] = [
  {
    title: 'Home and loan',
    fields: [
      { key: 'price', label: 'Home price', kind: 'money', hint: () => 'The US median existing home sold for about $410,000 in 2025.' },
      {
        key: 'downPayment',
        label: 'Down payment',
        kind: 'percent',
        max: 100,
        hint: () => `${money(result.value.cashToClose.down)}.${values.value.downPayment < 0.2 ? ' Under 20% adds mortgage insurance (PMI) until you owe 78% of the price.' : ''}`
      },
      { key: 'rate', label: 'Interest rate', kind: 'percent', max: 20, step: 3, hint: () => 'The 30-year fixed average was about 7.2% in December 2026 (Freddie Mac). Use your quote; 15-year loans run lower.' },
      { key: 'termYears', label: 'Loan length, years', kind: 'years', min: 1, max: 40, hint: () => '30 and 15 are the usual choices.' },
      {
        key: 'closingCosts',
        label: 'Closing costs',
        kind: 'percent',
        max: 10,
        hint: () =>
          `${money(result.value.cashToClose.closing)}. Lender fees, title, appraisal, prepaid escrow: usually 2–5% of the price.${values.value.mortgageTaxRate ? ` ${homeState.value.name}’s mortgage taxes are added on top.` : ''}`
      },
      {
        key: 'yourShare',
        label: 'Your share',
        kind: 'percent',
        max: 100,
        source: () => (realFigures.value.rentTotalMonthly && realFigures.value.rentMonthly < realFigures.value.rentTotalMonthly - 0.5 ? 'your share of rent on the profile' : undefined),
        hint: () => 'If you buy with someone, the share of the payment and cash to close that’s yours. 100% on your own.'
      }
    ]
  },
  {
    title: 'Taxes and insurance',
    fields: [
      {
        key: 'propertyTaxRate',
        label: 'Property tax rate, yearly',
        kind: 'percent',
        max: 5,
        step: 3,
        source: () => (homeState.value.code === US_AVERAGE.code ? undefined : homeState.value.buyerTaxRate ? `typical ${homeState.value.name} buyer` : `${homeState.value.name} average`),
        hint: () =>
          `${money(result.value.firstMonth.tax * 12)} a year, on the price${values.value.taxExemption ? ' less the exemption' : ''}. Use the total rate for the address (millage ÷ 10), not the seller’s bill: it resets when the home sells.`
      },
      {
        key: 'taxExemption',
        label: 'Homestead exemption',
        kind: 'money',
        source: () => (homeState.value.homesteadExemption ? `${homeState.value.name} homestead` : undefined),
        hint: () => 'Value taken off the price before tax, for a home you live in. 0 for a rental or second home.',
        hidden: () => !hasHomestead()
      },
      {
        key: 'insuranceYearly',
        label: 'Homeowners insurance, yearly',
        kind: 'money',
        source: () => (insuranceTyped.value ? undefined : `${homeState.value.name} average for this price`),
        hint: () =>
          `Get a quote. The ${homeState.value.name} average is about ${money((homeState.value.insurance * values.value.price) / INSURANCE_BASIS)} a year at this price (NerdWallet, 2026); older homes and coastal areas cost more.`
      },
      { key: 'hoaMonthly', label: 'HOA dues a month', kind: 'money' }
    ]
  },
  {
    title: 'More costs',
    more: true,
    fields: [
      {
        key: 'maintenanceRate',
        label: 'Upkeep and repairs, yearly',
        kind: 'percent',
        max: 5,
        step: 2,
        hint: () => `${money((values.value.price * values.value.maintenanceRate) / 12)} a month. Not in the payment, but a real cost of owning; about 1% of the value a year, more for an older home. 0 to leave it out.`
      },
      { key: 'floodInsuranceYearly', label: 'Flood insurance, yearly', kind: 'money', hint: () => 'Not in homeowners policies. Required by the lender in a high-risk FEMA zone (A or V).' },
      { key: 'assessmentsYearly', label: 'Special assessments (CDD), yearly', kind: 'money', hint: () => 'Non-ad valorem charges on the tax bill: a CDD, Mello-Roos, solid waste. Shown on the listing’s tax bill.' },
      {
        key: 'mortgageTaxRate',
        label: 'State mortgage taxes',
        kind: 'percent',
        max: 3,
        step: 3,
        source: () => (homeState.value.mortgageTaxRate ? homeState.value.name : undefined),
        hint: () => `${money(result.value.cashToClose.mortgageTax)}, a share of the loan paid at closing. Florida: doc stamps 0.35% + intangible tax 0.2%. Most states charge none.`
      },
      {
        key: 'taxGrowth',
        label: 'Property tax rise, yearly',
        kind: 'percent',
        max: 15,
        source: () => (homeState.value.taxCap ? `${homeState.value.name} cap ${pct(homeState.value.taxCap)}` : undefined),
        hint: () => (homeState.value.taxCap ? 'A homestead’s taxable value can only rise so much a year; millage changes can still move the bill.' : 'How fast the tax bill grows.')
      },
      { key: 'costGrowth', label: 'Insurance and HOA rise, yearly', kind: 'percent', max: 15, hint: () => 'The escrow part of the payment goes up over time even on a fixed-rate loan.' },
      { key: 'yearBuilt', label: 'Year built', kind: 'year', min: 0, max: thisYear + 2, hint: () => 'For the insurance checks. Leave empty if you don’t know yet.' }
    ]
  },
  {
    title: 'Loan extras',
    more: true,
    fields: [
      { key: 'extraMonthly', label: 'Extra principal a month', kind: 'money', hint: () => 'Paid with each payment, straight off the balance.' },
      { key: 'extraYearly', label: 'Extra principal once a year', kind: 'money', hint: () => 'A bonus or tax refund, paid with the last payment of each year.' },
      { key: 'points', label: 'Discount points', kind: 'percent', max: 5, step: 3, hint: () => 'Paid at closing as a share of the loan to buy a lower rate. Each point usually takes about 0.25% off.' },
      {
        key: 'pmiRate',
        label: 'PMI, yearly',
        kind: 'percent',
        max: 3,
        step: 3,
        hint: () => 'Share of the loan a year, by credit score and down payment: usually 0.3–1.5%. Stops once you owe 78% of the price.',
        hidden: () => values.value.downPayment >= 0.2
      }
    ]
  },
  {
    title: 'Compared with renting',
    more: true,
    fields: [
      { key: 'rentMonthly', label: 'Rent a month, whole place', kind: 'money', source: profileRent, hint: () => 'What renting a similar place costs. Your share is taken from it like the payment.' },
      { key: 'rentGrowth', label: 'Rent rise, yearly', kind: 'percent', max: 15 },
      { key: 'appreciation', label: 'Home value change, yearly', kind: 'percent', min: -10, max: 15, hint: () => 'US home prices have grown about 3–4% a year over the long run.' },
      { key: 'investReturn', label: 'Investment return, yearly', kind: 'percent', min: -10, max: 20, hint: () => 'What the down payment and any monthly difference would earn invested instead.' },
      { key: 'sellingCosts', label: 'Cost to sell', kind: 'percent', max: 12, hint: () => 'Agent commissions, title and transfer taxes when you sell: about 6–8%.' }
    ]
  },
  {
    title: 'Your pay',
    more: true,
    fields: [
      { key: 'salary', label: 'Your gross salary, yearly', kind: 'money', source: () => 'profile', hint: () => 'For the share of pay check only.' },
      {
        key: 'loanPaymentsMonthly',
        label: 'Other loan payments a month',
        kind: 'money',
        source: () => (realFigures.value.loans.length ? 'your profile’s loans' : undefined),
        hint: () => 'Car, student loans, card minimums: lenders count them in the debt check.'
      }
    ]
  }
]

// "More options" is a view setting, kept in this browser; hidden options still count if you changed them.
const MORE_KEY = 'financial-tracker.mortgage-more'
const readMore = () => {
  try {
    return localStorage.getItem(MORE_KEY) === '1'
  } catch {
    return false
  }
}
const showMore = ref(readMore())
watch(showMore, (on) => {
  try {
    if (on) localStorage.setItem(MORE_KEY, '1')
    else localStorage.removeItem(MORE_KEY)
  } catch {
    /* storage blocked */
  }
})
const shownGroups = computed(() => GROUPS.filter((group) => !group.more || showMore.value))
const openGroups = ref<Record<string, boolean>>({ 'Home and loan': true, 'Taxes and insurance': true, 'More costs': true, 'Loan extras': true })
const groupChanged = (group: (typeof GROUPS)[number]) => group.fields.filter((spec) => scenario.changed(spec.key)).length
const moreChanged = computed(() => GROUPS.filter((group) => group.more).reduce((total, group) => total + groupChanged(group), 0))
const allSpecs = GROUPS.flatMap((group) => group.fields)

// Percents are stored 0–1 and edited as 0–100.
const models = Object.fromEntries(
  allSpecs.map((spec) => {
    const raw = scenario.field(spec.key)
    const model: WritableComputedRef<number | null> =
      spec.kind === 'percent'
        ? computed({ get: () => Math.round(raw.value * 1e6) / 1e4, set: (value) => (raw.value = value === null ? NaN : value / 100) })
        : spec.key === 'insuranceYearly'
          ? computed({ get: () => values.value.insuranceYearly, set: (value) => (raw.value = value === null ? NaN : value) })
          : spec.kind === 'year'
          ? computed({ get: () => (raw.value > 0 ? raw.value : null), set: (value) => (raw.value = value === null ? 0 : value) })
          : computed({ get: () => raw.value, set: (value) => (raw.value = value === null ? NaN : value) })
    return [spec.key, model]
  })
) as Record<Key, WritableComputedRef<number | null>>

const realText = (spec: FieldSpec) => {
  if (spec.key === 'insuranceYearly') return `${money(insuranceEstimate.value)}, the ${homeState.value.name} average at this price`
  const value = scenario.real.value[spec.key]
  if (spec.kind === 'year' && !value) return 'not set'
  return spec.kind === 'money' ? money(value) : spec.kind === 'percent' ? `${Math.round(value * 10000) / 100}%` : String(value)
}
const inputProps = (spec: FieldSpec) =>
  spec.kind === 'money'
    ? { mode: 'currency', currency: 'USD', locale: 'en-US', maxFractionDigits: 0, min: 0 }
    : spec.kind === 'percent'
      ? { suffix: '%', maxFractionDigits: spec.step ?? 2, min: spec.min ?? 0, max: spec.max }
      : { useGrouping: false, min: spec.min, max: spec.max, placeholder: spec.kind === 'year' ? 'Not set' : undefined }

/* ---- chart ---- */

const VIEWS = [
  { label: 'Balance', value: 'balance' },
  { label: 'Yearly costs', value: 'costs' },
  { label: 'Rent vs buy', value: 'rent' }
] as const
type ChartView = (typeof VIEWS)[number]['value']
const chartView = ref<ChartView>('balance')
const calendarYear = (year: number) => +monthOf(year * 12 - 1).slice(0, 4)

const chart = computed<ChartBuilder>(() => {
  const years = result.value.years
  const labels = years.map((year) => String(year.year))
  if (chartView.value === 'costs') {
    const parts: { label: string; pick: (year: (typeof years)[number]) => number; role: number }[] = [
      { label: 'Principal', pick: (year) => year.principal, role: 2 },
      { label: 'Interest', pick: (year) => year.interest, role: 0 },
      { label: 'Tax and insurance', pick: (year) => year.tax + year.assessments + year.insurance, role: 1 },
      { label: 'PMI', pick: (year) => year.pmi, role: 7 },
      { label: 'HOA', pick: (year) => year.hoa, role: 3 },
      { label: 'Upkeep', pick: (year) => year.maintenance, role: 6 }
    ]
    const shown = parts.filter((part) => years.some((year) => part.pick(year) > 0.5))
    return (dark) => ({
      type: 'bar',
      data: {
        labels,
        datasets: shown.map((part) => ({
          label: part.label,
          data: years.map((year) => mine(part.pick(year))),
          backgroundColor: series(part.role, dark),
          borderWidth: 0,
          stack: 'costs'
        }))
      },
      options: {
        scales: { x: { stacked: true, ticks: { maxTicksLimit: 10, autoSkip: true } }, y: { stacked: true, beginAtZero: true } },
        plugins: { tooltip: { callbacks: { title: (items) => `Year ${items[0]?.label} · ${calendarYear(Number(items[0]?.label))}` } } }
      }
    })
  }
  if (chartView.value === 'rent') {
    const compare = comparison.value.years
    return (dark, colors) => ({
      type: 'line',
      data: {
        labels: compare.map((year) => String(year.year)),
        datasets: [
          { label: 'Buying: equity after selling costs', data: compare.map((year) => mine(year.buying)), borderColor: brand(dark), backgroundColor: brand(dark), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 },
          { label: 'Renting: down payment invested', data: compare.map((year) => mine(year.renting)), borderColor: colors.muted, backgroundColor: colors.muted, borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 4, tension: 0.2 }
        ]
      },
      options: {
        scales: { x: { ticks: { maxTicksLimit: 10, autoSkip: true } } },
        plugins: { tooltip: { callbacks: { title: (items) => `After ${items[0]?.label} years · ${calendarYear(Number(items[0]?.label))}` } } }
      }
    })
  }
  return (dark) => ({
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Home value', data: years.map((year) => mine(year.value)), borderColor: otherColor(dark), backgroundColor: otherColor(dark), borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 },
        { label: 'Equity', data: years.map((year) => mine(year.equity)), borderColor: brand(dark), backgroundColor: brand(dark) + (dark ? '2e' : '24'), fill: 'origin', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 },
        { label: 'Still owed', data: years.map((year) => mine(year.balance)), borderColor: series(ROLE.debt, dark), backgroundColor: series(ROLE.debt, dark), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 }
      ]
    },
    options: {
      scales: { y: { beginAtZero: true }, x: { ticks: { maxTicksLimit: 10, autoSkip: true } } },
      plugins: { tooltip: { callbacks: { title: (items) => `After year ${items[0]?.label} · ${calendarYear(Number(items[0]?.label))}` } } }
    }
  })
})
const chartNote = computed(() => {
  if (chartView.value === 'rent') {
    const breakEven = comparison.value.breakEvenYear
    return breakEven
      ? `Buying comes out ahead after about ${breakEven} year${breakEven === 1 ? '' : 's'} (${calendarYear(breakEven)}). Sell before that and renting would have left you with more.`
      : `Renting stays ahead for all ${comparison.value.years.length} years with these numbers.`
  }
  if (chartView.value === 'costs') return 'Everything paid each year, upkeep included. Early payments are mostly interest; the principal share grows every year.'
  return `Home value grows ${pct(values.value.appreciation)} a year; equity is the value minus what’s still owed.`
})
const legend = computed(() => {
  if (chartView.value === 'rent')
    return [
      { label: 'Buying: equity after selling, plus any savings', style: { background: 'var(--brand)' }, kind: 'line' },
      { label: 'Renting: cash to close invested, plus the difference', style: {}, kind: 'line dashed' }
    ]
  if (chartView.value === 'costs') return []
  return [
    { label: 'Home value', style: { background: 'var(--muted)' }, kind: 'line' },
    { label: 'Equity', style: { background: 'var(--brand)' }, kind: 'line' },
    { label: 'Still owed', style: { background: 'var(--nw-debt)' }, kind: 'line' }
  ]
})

/* ---- amortization ---- */

const amortization = computed(() => result.value.years)
const scaleNote = computed(() => (split.value ? `Your ${pct(share.value)} share.` : ''))
</script>

<template>
  <SimulatorShell id="mortgage" :changed-count="scenario.changedCount.value" @reset="scenario.reset()" @navigate="(id) => emit('navigate', id)">
    <!-- Phones: the answer stays in view while you scroll through the inputs -->
    <div class="sticky-answer" aria-hidden="true">
      <span>Payment <strong class="num">{{ money(first.total) }}</strong></span>
      <span v-if="split">Yours <strong class="num">{{ money(mine(first.total)) }}</strong></span>
      <span>To close <strong class="num">{{ moneyCompact(result.cashToClose.total) }}</strong></span>
    </div>

    <div class="layout">
      <div class="results">
        <section class="panel hero" aria-live="polite">
          <div class="main-kpi">
            <p class="ink2">Monthly payment</p>
            <p class="hero-num num">{{ money(first.total) }}</p>
            <p class="muted small">principal, interest and escrow, first year</p>
            <p v-if="split" class="ink2 small">Your share: <strong class="num">{{ money(mine(first.total)) }}</strong> ({{ pct(share) }})</p>
          </div>
          <dl class="kpis">
            <div>
              <dt>Cash to close</dt>
              <dd class="num">{{ money(result.cashToClose.total) }}</dd>
              <dd v-if="split" class="sub ink2">Your share: <strong class="num">{{ money(mine(result.cashToClose.total)) }}</strong></dd>
              <dd class="sub muted">{{ pct(values.downPayment) }} down + closing{{ result.cashToClose.mortgageTax ? ' + mortgage taxes' : '' }}{{ result.cashToClose.points ? ' + points' : '' }}</dd>
            </div>
            <div>
              <dt>Loan</dt>
              <dd class="num">{{ money(result.loan) }}</dd>
              <dd class="sub muted">{{ pct(ltv) }} of the price · {{ pct(values.rate) }}, {{ engine.termYears }} yr</dd>
            </div>
            <div>
              <dt>Total interest{{ split ? ', whole loan' : '' }}</dt>
              <dd class="num">{{ money(result.totalInterest) }}</dd>
              <dd class="sub muted">{{ savedInterest > 0.5 ? `${money(savedInterest)} less with extra payments` : `${pct(result.loan ? result.totalInterest / result.loan : 0)} of the loan` }}</dd>
            </div>
            <div>
              <dt>Paid off</dt>
              <dd class="num">{{ ymLabel(payoff) }}</dd>
              <dd class="sub muted">{{ savedMonths > 0 ? `${yearsAndMonths(savedMonths)} early` : `first payment ${ymLabel(firstPayment)}` }}</dd>
            </div>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>Where the payment goes</h2>
            <p class="muted">first month</p>
          </div>
          <div class="bar" role="img" :aria-label="PARTS.map((part) => `${part.label} ${money(part.amount)}`).join(', ')">
            <span v-for="part in PARTS" :key="part.key" :style="{ flexGrow: part.amount, background: part.color }"></span>
          </div>
          <table class="breakdown">
            <thead v-if="split">
              <tr>
                <th scope="col"><span class="sr-only">Item</span></th>
                <th scope="col" class="r">Total</th>
                <th scope="col" class="r">Yours</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="part in PARTS" :key="part.key">
                <th scope="row">
                  <i class="swatch" :style="{ background: part.color }"></i>{{ part.label }}
                  <span v-if="part.key === 'pi'" class="muted sub-label">{{ money(firstInterest) }} interest, {{ money(first.principalAndInterest - firstInterest) }} principal</span>
                  <span v-if="part.key === 'pmi' && pmiEnds" class="muted sub-label">until about {{ ymLabel(pmiEnds) }} ({{ yearsAndMonths(result.pmiMonths) }})</span>
                </th>
                <td class="num r">{{ money(part.amount) }}</td>
                <td v-if="split" class="num r">{{ money(mine(part.amount)) }}</td>
              </tr>
              <tr class="total">
                <th scope="row">Monthly payment</th>
                <td class="num r">{{ money(first.total) }}</td>
                <td v-if="split" class="num r">{{ money(mine(first.total)) }}</td>
              </tr>
              <tr v-if="showUpkeep" class="extra">
                <th scope="row">Upkeep and repairs <span class="muted sub-label">not in the payment, set aside</span></th>
                <td class="num r">{{ money(first.maintenance) }}</td>
                <td v-if="split" class="num r">{{ money(mine(first.maintenance)) }}</td>
              </tr>
              <tr v-if="showUpkeep" class="total">
                <th scope="row">All-in cost to own</th>
                <td class="num r">{{ money(allIn) }}</td>
                <td v-if="split" class="num r">{{ money(mine(allIn)) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="values.extraMonthly || values.extraYearly" class="muted small note">
            Plus extra principal: {{ [values.extraMonthly ? `${money(values.extraMonthly)} a month` : '', values.extraYearly ? `${money(values.extraYearly)} once a year` : ''].filter(Boolean).join(' and ') }}.
          </p>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>Cash to close</h2>
            <p class="muted">due at closing, {{ ymLabel(closingMonth) }}</p>
          </div>
          <table class="breakdown">
            <thead v-if="split">
              <tr>
                <th scope="col"><span class="sr-only">Item</span></th>
                <th scope="col" class="r">Total</th>
                <th scope="col" class="r">Yours</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in closeItems" :key="item.label">
                <th scope="row">{{ item.label }}<span v-if="item.note" class="muted sub-label">{{ item.note }}</span></th>
                <td class="num r">{{ money(item.amount) }}</td>
                <td v-if="split" class="num r">{{ money(mine(item.amount)) }}</td>
              </tr>
              <tr class="total">
                <th scope="row">Cash to close</th>
                <td class="num r">{{ money(result.cashToClose.total) }}</td>
                <td v-if="split" class="num r">{{ money(mine(result.cashToClose.total)) }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <template v-if="showMore">
        <section class="panel">
          <div class="panel-head">
            <h2>Can you afford it</h2>
            <p class="muted">{{ split ? 'your share against your pay' : 'against your pay' }}</p>
          </div>
          <dl class="checks">
            <div>
              <dt>Payment, share of gross pay</dt>
              <dd class="num" :class="ratioClass(housingRatio, 0.28)">{{ pct(housingRatio) }}</dd>
              <dd class="sub muted">Lenders like 28% or less</dd>
            </div>
            <div>
              <dt>With other debts</dt>
              <dd class="num" :class="ratioClass(debtRatio, 0.36)">{{ pct(debtRatio) }}</dd>
              <dd class="sub muted">36% or less; up to ~45% can be approved</dd>
            </div>
            <div>
              <dt>Compared with rent</dt>
              <dd class="num" :class="versusRent > 0 ? 'neg' : 'pos'">{{ versusRent >= 0 ? '+' : '−' }}{{ money(Math.abs(versusRent)) }}/mo</dd>
              <dd class="sub muted">{{ rentNow ? `vs ${money(mine(rentNow))} rent${split ? ' (your share)' : ''}` : 'add rent under Compared with renting' }}</dd>
            </div>
            <div>
              <dt>Cash to close{{ split ? ' (yours)' : '' }} vs your cash</dt>
              <dd class="num" :class="cashLeft === null ? '' : cashLeft >= 0 ? 'pos' : 'neg'">
                {{ cashLeft === null ? '—' : cashLeft >= 0 ? `${money(cashLeft)} left` : `${money(-cashLeft)} short` }}
              </dd>
              <dd class="sub muted">{{ cash === null ? 'no Net worth snapshot yet' : `${money(cash)} cash on Net worth, ${shortDate(realFigures.netWorth!.date)}; investments not counted` }}</dd>
            </div>
          </dl>
          <p class="muted small note">
            The all-in cost with upkeep is {{ pct(grossMonthly ? mine(allIn) / grossMonthly : null) }} of your gross pay. Lenders check your income and debts together with anyone on the loan; these use yours only.
          </p>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>{{ homeState.code === 'US' ? 'Local checks' : `${homeState.name} checks` }}</h2>
            <p class="muted">{{ checks.filter((check) => check.level === 'warn').length ? `${checks.filter((check) => check.level === 'warn').length} to look at` : '' }}</p>
          </div>
          <p v-if="homeState.code === 'US'" class="muted small">Pick the state under Home and loan to start from its property tax and insurance and see what to check there.</p>
          <ul v-else class="checks-list">
            <li v-for="check in checks" :key="check.title" :class="check.level">
              <i :class="CHECK_ICON[check.level]" aria-hidden="true"></i>
              <div>
                <strong>{{ check.title }}</strong>
                <p>{{ check.text }}</p>
              </div>
            </li>
          </ul>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>Over the loan</h2>
            <SelectButton v-model="chartView" :options="[...VIEWS]" option-label="label" option-value="value" :allow-empty="false" size="small" aria-label="Chart" />
          </div>
          <BaseChart :build="chart" height="260px" :label="`Mortgage over time: ${VIEWS.find((view) => view.value === chartView)!.label}`" />
          <div v-if="legend.length" class="legend">
            <span v-for="item in legend" :key="item.label"><i class="swatch" :class="item.kind" :style="item.style"></i>{{ item.label }}</span>
          </div>
          <div v-else class="legend">
            <span><i class="swatch" :style="{ background: 'var(--nw-cash)' }"></i>Principal</span>
            <span><i class="swatch" :style="{ background: 'var(--nw-investments)' }"></i>Interest</span>
            <span><i class="swatch" :style="{ background: 'var(--series-expense)' }"></i>Tax and insurance</span>
            <span v-if="result.totalPmi"><i class="swatch" :style="{ background: 'var(--nw-debt)' }"></i>PMI</span>
            <span v-if="values.hoaMonthly"><i class="swatch" :style="{ background: 'var(--c-hoa)' }"></i>HOA</span>
            <span v-if="values.maintenanceRate > 0"><i class="swatch" :style="{ background: 'var(--nw-other-assets)' }"></i>Upkeep</span>
          </div>
          <p class="muted small chart-note">{{ chartNote }} {{ scaleNote }}</p>
        </section>

        <details class="panel amortization">
          <summary>Year by year</summary>
          <div class="table-scroll">
            <table class="years">
              <thead>
                <tr>
                  <th scope="col">Year</th>
                  <th scope="col" class="r">Principal</th>
                  <th scope="col" class="r">Interest</th>
                  <th scope="col" class="r">Tax, ins., PMI, HOA</th>
                  <th scope="col" class="r">Owed</th>
                  <th scope="col" class="r">Equity</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="year in amortization" :key="year.year">
                  <th scope="row">{{ year.year }} <span class="muted">· {{ calendarYear(year.year) }}</span></th>
                  <td class="num r">{{ money(mine(year.principal)) }}</td>
                  <td class="num r">{{ money(mine(year.interest)) }}</td>
                  <td class="num r">{{ money(mine(year.tax + year.assessments + year.insurance + year.pmi + year.hoa)) }}</td>
                  <td class="num r">{{ money(mine(year.balance)) }}</td>
                  <td class="num r">{{ money(mine(year.equity)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="muted small note">{{ split ? `Your ${pct(share)} share. ` : '' }}Years count from the first payment ({{ ymLabel(firstPayment) }}).</p>
        </details>
        </template>

        <details class="panel assumptions">
          <summary>How this is worked out</summary>
          <ul>
            <li>Month by month, like the lender’s schedule: a fixed principal and interest payment; each month’s interest is the balance times the rate ÷ 12, and the rest pays down the balance. Extra principal comes straight off the balance, so the loan ends sooner and the payment stays the same.</li>
            <li>Escrow: property tax (the rate on the price less any homestead exemption, plus special assessments) and homeowners and flood insurance are a twelfth of the year’s bill, added to the payment. Tax rises by its own rate (a state cap such as Florida’s 3% can hold it down), insurance and HOA dues by theirs, so the payment rises even with a fixed rate.</li>
            <li>States: picking one starts property tax at its rate (the average across homeowners, or what a new buyer typically pays where caps make those differ, as in Florida and California) and insurance at its average for $400,000 of coverage, scaled to the price (NerdWallet, 2026). Florida adds the homestead exemption, the Save Our Homes cap and the mortgage taxes due at closing. The checks list what to look up for the address.</li>
            <li>PMI applies with less than 20% down: a yearly share of the original loan, until the balance reaches {{ pct(PMI_ENDS_AT) }} of the price (cancelled automatically by law; you can ask at 80%) or the middle of the term. FHA loans charge mortgage insurance differently and aren’t modelled.</li>
            <li>Closing comes this month and the first payment the month after next. Cash to close is the down payment, closing costs on the price, and any state mortgage taxes and points on the loan. It’s shown in full, with your share underneath when you buy with someone.</li>
            <li>Upkeep (under More options) isn’t billed but is a real cost of owning: a share of the home’s value each year. It’s counted in the all-in cost and rent vs buy, never in the payment.</li>
            <li>Rent vs buy: both sides spend the same each month. Whoever pays less invests the difference at the return you set; the renter also invests the cash to close. Buying is the home’s value after selling costs minus what’s still owed, plus anything invested. It doesn’t include the mortgage interest deduction (most people take the standard deduction) or capital gains tax.</li>
            <li>Your share splits every amount by the same share. The share of pay checks use your salary only.</li>
          </ul>
        </details>
      </div>

      <div class="inputs">
        <details
          v-for="group in shownGroups"
          :key="group.title"
          class="panel sim-panel"
          :open="openGroups[group.title]"
          @toggle="(event: Event) => (openGroups[group.title] = (event.target as HTMLDetailsElement).open)"
        >
          <summary>
            <h2>{{ group.title }}</h2>
            <span v-if="groupChanged(group)" class="group-status changed">{{ groupChanged(group) }} changed</span>
            <i class="pi pi-chevron-down" aria-hidden="true"></i>
          </summary>
          <div class="grid">
            <div v-if="group.title === 'Home and loan'" class="state-field">
              <label for="mortgage-state" class="state-label">State</label>
              <Select
                v-model="stateCode"
                input-id="mortgage-state"
                :options="STATE_OPTIONS"
                option-label="label"
                option-value="value"
                filter
                filter-placeholder="Search"
                fluid
              />
              <small class="muted">Sets the property tax rate, insurance and any state taxes at closing.</small>
            </div>
            <template v-for="spec in group.fields" :key="spec.key">
            <SimField
              v-if="!spec.hidden?.()"
              :label="spec.label"
              :changed="scenario.changed(spec.key)"
              :real-text="realText(spec)"
              :source="spec.source?.()"
              :hint="spec.hint?.()"
              @reset="scenario.reset(spec.key)"
            >
              <InputNumber
                :model-value="models[spec.key].value"
                v-bind="inputProps(spec)"
                fluid
                @update:model-value="(value: number | null) => (models[spec.key].value = value)"
              />
            </SimField>
            </template>
          </div>
        </details>
        <button type="button" class="more-toggle" :aria-expanded="showMore" @click="showMore = !showMore">
          <span>
            <strong>{{ showMore ? 'Fewer options' : 'More options' }}</strong>
            <small class="muted">{{ showMore ? 'Back to the payment and cash to close' : 'Upkeep, flood, extra payments, rent vs buy, affordability, state checks' }}</small>
          </span>
          <span v-if="!showMore && moreChanged" class="group-status changed">{{ moreChanged }} changed</span>
          <i :class="showMore ? 'pi pi-minus' : 'pi pi-plus'" aria-hidden="true"></i>
        </button>
      </div>
    </div>
  </SimulatorShell>
</template>

<style scoped>
.layout {
  display: grid;
  gap: 16px;
  /* chart palette slots that have no app-wide variable */
  --c-insurance: #d55181;
  --c-hoa: #c98500;
  --c-assessments: #9085e9;
}
:root[data-theme='light'] .layout {
  --c-insurance: #e87ba4;
  --c-hoa: #eda100;
  --c-assessments: #6250d6;
}
.results,
.inputs {
  display: grid;
  gap: 16px;
  align-content: start;
  min-width: 0;
}
@media (min-width: 960px) {
  .layout {
    grid-template-columns: minmax(0, 1.25fr) minmax(320px, 1fr);
    align-items: start;
  }
}

.sticky-answer {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 0 -16px;
  padding: 8px 16px;
  background: color-mix(in srgb, var(--bg) 92%, transparent);
  backdrop-filter: blur(6px);
  border-bottom: 1px solid var(--line);
  font-size: 0.8125rem;
  color: var(--ink-2);
  white-space: nowrap;
}
.sticky-answer strong {
  color: var(--ink);
}
@media (min-width: 960px) {
  .sticky-answer {
    display: none;
  }
}

.hero {
  display: grid;
  gap: 16px;
}
@media (min-width: 720px) {
  .hero {
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.6fr);
    align-items: center;
  }
}
.main-kpi {
  display: grid;
  gap: 2px;
}
.hero-num {
  font-size: clamp(2.25rem, 9vw, 3.25rem);
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.05;
}
.small {
  font-size: 0.8125rem;
}
.kpis,
.checks {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 12px;
  margin: 0;
}
.kpis div,
.checks div {
  display: grid;
  gap: 2px;
  align-content: start;
}
.kpis dt,
.checks dt {
  font-size: 0.75rem;
  color: var(--muted);
}
.kpis dd,
.checks dd {
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 600;
}
.kpis dd.sub,
.checks dd.sub {
  font-size: 0.75rem;
  font-weight: 400;
}
.warn {
  color: #c98500;
}
:root[data-theme='light'] .warn {
  color: #a36b00;
}

.bar {
  display: flex;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  gap: 2px;
  margin-bottom: 12px;
}
.bar span {
  flex-basis: 0;
  min-width: 3px;
}
.breakdown,
.years {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}
.breakdown th,
.breakdown td,
.years th,
.years td {
  padding: 7px 0;
  border-bottom: 1px solid var(--line);
  text-align: left;
  font-weight: 400;
  vertical-align: top;
}
.breakdown thead th,
.years thead th {
  font-size: 0.75rem;
  color: var(--muted);
  font-weight: 500;
}
.r {
  text-align: right !important;
  padding-left: 12px !important;
  white-space: nowrap;
}
.breakdown tbody th {
  color: var(--ink-2);
}
.breakdown .swatch {
  display: inline-block;
  margin-right: 8px;
  vertical-align: 0;
}
.sub-label {
  display: block;
  font-size: 0.75rem;
  margin-top: 1px;
}
.breakdown .swatch + .sub-label,
.breakdown th .sub-label {
  padding-left: 18px;
}
.breakdown .extra th .sub-label {
  padding-left: 0;
}
.breakdown .total th,
.breakdown .total td {
  font-weight: 600;
  color: var(--ink);
}
.years tbody th {
  color: var(--ink-2);
  white-space: nowrap;
}
.years {
  min-width: 520px;
}
.note,
.chart-note {
  margin-top: 8px;
}
.legend {
  margin-top: 10px;
}
.swatch.dashed {
  background: repeating-linear-gradient(90deg, var(--muted) 0 5px, transparent 5px 9px);
}

.more-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 14px 16px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-panel);
  background: none;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.more-toggle:hover {
  background: var(--panel);
}
.more-toggle > span:first-child {
  flex: 1;
  display: grid;
  gap: 2px;
}
.more-toggle strong {
  font-size: 0.9375rem;
  font-weight: 600;
}
.more-toggle small {
  font-size: 0.75rem;
}
.more-toggle .pi {
  font-size: 0.75rem;
  color: var(--muted);
}
.state-field {
  display: grid;
  gap: 6px;
  align-content: start;
  grid-column: 1 / -1;
}
.state-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--ink-2);
}
.state-field small {
  font-size: 0.75rem;
}
.checks-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}
.checks-list li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  gap: 10px;
  font-size: 0.8125rem;
  line-height: 1.45;
}
.checks-list .pi {
  margin-top: 2px;
  font-size: 0.9rem;
  color: var(--muted);
}
.checks-list .warn .pi {
  color: #c98500;
}
.checks-list .good .pi {
  color: var(--good);
}
.checks-list strong {
  font-weight: 600;
  color: var(--ink);
}
.checks-list p {
  margin: 2px 0 0;
  color: var(--ink-2);
}

/* Inputs on simulator pages get a dashed edge: scratch numbers, not your saved ones. */
.sim-panel {
  border-style: dashed;
}
.sim-panel > summary {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
  cursor: pointer;
  list-style: none;
}
.sim-panel > summary::-webkit-details-marker {
  display: none;
}
.sim-panel > summary h2 {
  flex: 1;
  margin: 0;
}
.sim-panel[open] > summary {
  margin-bottom: 12px;
}
.group-status {
  font-size: 0.75rem;
  color: var(--muted);
}
.group-status.changed {
  color: var(--ink);
}
.sim-panel > summary .pi {
  font-size: 0.75rem;
  color: var(--muted);
  transition: transform 0.15s ease;
}
.sim-panel[open] > summary .pi {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: reduce) {
  .sim-panel > summary .pi {
    transition: none;
  }
}
.grid {
  display: grid;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 520px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.amortization summary,
.assumptions summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 0.9375rem;
}
.amortization .table-scroll {
  margin-top: 10px;
  max-height: 420px;
  overflow: auto;
}
.assumptions ul {
  margin: 10px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 6px;
  color: var(--ink-2);
  font-size: 0.8125rem;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
