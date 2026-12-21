<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import DatePicker from 'primevue/datepicker'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import { useToast } from 'primevue/usetoast'
import BaseChart from '../components/BaseChart.vue'
import { state, netWorthSeries, saveSnapshot, deleteSnapshot, addAccount, setRothShare, profileCopies, NW_GROUPS } from '../store/finance'
import { canHaveRothPart } from '../lib/retirement'
import { profileCopyOf } from '../lib/net-worth-import'
import { money, signedMoney, pct, shortDate, ymLabel, localIso } from '../lib/format'
import { series, ROLE, brand, good, bad } from '../lib/chart-colors'
import type { ChartBuilder } from '../lib/chart-types'
import type { ScriptableContext, TooltipItem } from 'chart.js'
import { loanSummary, currentYm } from '../lib/loan'
import { planned } from '../store/plan'
import type { AccountGroup, NetWorthPoint } from '../types'

const toast = useToast()
const all = computed(() => netWorthSeries())
const last = computed(() => all.value.at(-1))
const prev = computed(() => all.value.at(-2))
const yearAgo = computed(() => {
  if (!last.value) return null
  const target = `${+last.value.date.slice(0, 4) - 1}${last.value.date.slice(4, 7)}`
  return all.value.find((p) => p.date.startsWith(target)) || null
})
const first = computed(() => all.value[0])
// the highest month-end net worth on record (the earliest month, if it was reached more than once)
const peak = computed(() => all.value.reduce<NetWorthPoint | null>((best, p) => (!best || p.total > best.total ? p : best), null))
// Percent change only makes sense against a positive starting value.
// Expected monthly growth from the financial profile: contributions (yours, company, paycheck deductions)
// plus loan principal paid down. Market moves come on top of this.
const expected = computed(() => {
  const m = planned.value.monthly
  const ym = last.value?.date.slice(0, 7) ?? currentYm()
  const principal = (state.plan?.loans ?? []).reduce((a, l) => a + (loanSummary(l).rows.find((r) => r.ym === ym)?.principal ?? 0), 0)
  return { contributions: m.saved, principal, total: m.saved + principal }
})
const rel = (now: number, then: number) => (then > 0 ? pct((now - then) / then) : '')

const range = ref<number | 'all'>('all')
const RANGES: { label: string; value: number | 'all' }[] = [
  { label: '6M', value: 6 },
  { label: '1Y', value: 12 },
  { label: 'All', value: 'all' }
]
const shown = computed(() => {
  const r = range.value
  return r === 'all' ? all.value : all.value.slice(-(r + 1))
})

// Chart picker. "Trend" draws only the net worth line on an axis fitted to it, so gradual change is
// visible; "Breakdown" is the stacked view from zero; the rest look at the month-to-month changes.
// Green is always up and red down. The choice is remembered in this browser.
type ChartView = 'trend' | 'bars' | 'change' | 'waterfall' | 'split' | 'groups' | 'breakdown' | 'yoy'
const VIEWS: { label: string; value: ChartView; note: string }[] = [
  { label: 'Trend line', value: 'trend', note: 'Axis fitted to your net worth; tap a month for the breakdown' },
  { label: 'Bar chart', value: 'bars', note: 'Net worth at each month end, from zero' },
  { label: 'Monthly change', value: 'change', note: 'How much net worth went up or down each month' },
  { label: 'Waterfall', value: 'waterfall', note: 'From the first month shown, step by step to the latest' },
  { label: 'Saved vs market', value: 'split', note: 'What you put in each month (from your profile) vs what the market did' },
  { label: 'Stacked by group', value: 'groups', note: 'Assets stacked above zero, debt below; the line is net worth' },
  { label: 'Breakdown (area)', value: 'breakdown', note: 'Assets stacked above zero, debt below; the line is net worth' },
  { label: 'Year over year', value: 'yoy', note: 'Each year on the same January to December axis' }
]
const VIEW_KEY = 'financial-tracker.netWorthChart'
const view = ref<ChartView>(VIEWS.find((v) => v.value === localStorage.getItem(VIEW_KEY))?.value ?? 'trend')
watch(view, (v) => localStorage.setItem(VIEW_KEY, v))
// "Saved vs market" needs the expected monthly saving from the financial profile.
const views = computed(() => VIEWS.filter((v) => v.value !== 'split' || expected.value.total > 0))
const shownView = computed<ChartView>(() => (views.value.some((v) => v.value === view.value) ? view.value : 'trend'))
const viewNote = computed(() => VIEWS.find((v) => v.value === shownView.value)?.note ?? '')
// month-to-month changes within the shown range (the range keeps one extra month in front for this)
const changes = computed(() => shown.value.slice(1).map((p, i) => ({ date: p.date, change: p.total - shown.value[i].total })))
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// last four calendar years with a snapshot, oldest first; a month without one is left as a gap
const years = computed(() => {
  const byYear = new Map<string, (number | null)[]>()
  for (const p of all.value) {
    const y = p.date.slice(0, 4)
    if (!byYear.has(y)) byYear.set(y, Array(12).fill(null))
    byYear.get(y)![+p.date.slice(5, 7) - 1] = p.total
  }
  return [...byYear.entries()].slice(-4).map(([year, data]) => ({ year, data }))
})

const GROUP_COLOR: Record<AccountGroup, number> = { Cash: ROLE.cash, Investments: ROLE.investments, 'Other assets': ROLE.other, Debt: ROLE.debt }
const groupsInUse = computed(() =>
  NW_GROUPS.filter(
    (g) =>
      countedAccounts.value.some((a) => a.group === g) ||
      (g === 'Other assets' && all.value.some((p) => Object.keys(p.properties).length)) ||
      (g === 'Debt' && all.value.some((p) => Object.keys(p.loans).length))
  )
)

// Groups are drawn as stacked areas (pre-summed so the net worth line stays unstacked);
// tooltips report each group's own balance.
const chart = computed<ChartBuilder>(() => {
  const pts = shown.value
  const groups = groupsInUse.value.filter((g) => g !== 'Debt')
  let running = pts.map(() => 0)
  const layers = groups.map((g) => {
    const raw = pts.map((p) => p.byGroup[g])
    running = running.map((v, i) => v + raw[i])
    return { g, raw, top: running }
  })
  const hasDebt = pts.some((p) => p.debt > 0)
  const offset = hasDebt ? 2 : 1 // datasets before the group layers
  const v = shownView.value
  if (v === 'bars') return barsChart.value
  if (v === 'change') return changeChart.value
  if (v === 'waterfall') return waterfallChart.value
  if (v === 'split') return splitChart.value
  if (v === 'groups') return groupsChart.value
  if (v === 'yoy') return yoyChart.value
  if (v === 'trend') {
    const debtGroup = groupsInUse.value.includes('Debt')
    return (dark, c) => ({
      type: 'line',
      data: {
        labels: pts.map((p) => shortDate(p.date)),
        datasets: [
          {
            label: 'Net worth',
            data: pts.map((p) => p.total),
            // Brand green line over a wash of the same green that fades out toward the axis.
            borderColor: brand(dark),
            backgroundColor: (context: ScriptableContext<'line'>) => {
              const area = context.chart.chartArea
              const green = brand(dark)
              if (!area) return green + '22'
              const gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom)
              gradient.addColorStop(0, green + (dark ? '5c' : '40'))
              gradient.addColorStop(1, green + '00')
              return gradient
            },
            borderWidth: 2.5,
            pointRadius: pts.map((_, i) => (i === pts.length - 1 ? 4 : 0)),
            pointBackgroundColor: brand(dark),
            pointBorderColor: c.surface,
            pointBorderWidth: 2,
            pointHoverRadius: 5,
            tension: 0.25,
            fill: 'start' as const
          }
        ]
      },
      options: {
        // Fitted to the line (not from zero) with a little headroom either side.
        scales: { y: { beginAtZero: false, grace: '8%' } },
        plugins: {
          tooltip: {
            callbacks: {
              afterBody: (items) => {
                const p = pts[items[0]?.dataIndex ?? -1]
                if (!p) return []
                const lines = groups.map((g) => `   ${g}: ${money(p.byGroup[g])}`)
                if (debtGroup || p.debt > 0) lines.push(`   Debt: −${money(p.debt)}`)
                return lines
              }
            }
          }
        }
      }
    })
  }
  return (dark, c) => ({
    type: 'line',
    data: {
      labels: pts.map((p) => shortDate(p.date)),
      datasets: [
        {
          label: 'Net worth',
          data: pts.map((p) => p.total),
          borderColor: c.ink,
          backgroundColor: c.ink,
          borderWidth: 2,
          pointRadius: pts.map((_, i) => (i === pts.length - 1 ? 4 : 0)),
          pointHoverRadius: 5,
          tension: 0.25,
          fill: false
        },
        ...(hasDebt
          ? [
              {
                label: 'Debt',
                data: pts.map((p) => -p.debt),
                borderColor: series(ROLE.debt, dark),
                backgroundColor: series(ROLE.debt, dark) + (dark ? '66' : '33'),
                borderWidth: 1.5,
                pointRadius: 0,
                pointHoverRadius: 4,
                tension: 0.25,
                fill: 'origin' as const
              }
            ]
          : []),
        ...layers.map(({ g, top }, i) => ({
          label: g,
          data: top,
          borderColor: series(GROUP_COLOR[g], dark),
          backgroundColor: series(GROUP_COLOR[g], dark) + (dark ? '8c' : '40'),
          borderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.25,
          fill: i === 0 ? ('origin' as const) : ('-1' as const)
        }))
      ]
    },
    options: {
      scales: { y: { beginAtZero: true } },
      plugins: {
        tooltip: {
          // dataset 0 is the net worth line, then debt (drawn below zero), then the pre-summed group layers
          callbacks: {
            label: (ctx) => {
              const i = ctx.datasetIndex
              const v = i >= offset ? layers[i - offset].raw[ctx.dataIndex] : ctx.parsed.y
              return ` ${ctx.dataset.label}: ${money(v)}`
            }
          }
        }
      }
    }
  })
})

const upDown = (values: number[], dark: boolean) => values.map((v) => (v >= 0 ? good(dark) : bad(dark)))
const signedLabel = (ctx: TooltipItem<'bar'>) => ` ${ctx.dataset.label}: ${signedMoney(ctx.parsed.y)}`

// Bar chart: net worth itself, one bar per month from zero. The first bar shown has no month before it
// in view, so it compares with the month before that when there is one.
const barsChart = computed<ChartBuilder>(() => {
  const pts = shown.value
  const before = all.value[all.value.length - pts.length - 1]
  const rose = pts.map((p, i) => p.total - (i ? pts[i - 1].total : before?.total ?? p.total))
  return (dark) => ({
    type: 'bar',
    data: {
      labels: pts.map((p) => shortDate(p.date)),
      datasets: [{ label: 'Net worth', data: pts.map((p) => p.total), backgroundColor: upDown(rose, dark), borderRadius: 3, borderSkipped: 'start' as const }]
    },
    options: { scales: { y: { beginAtZero: true } } }
  })
})

// Monthly change: green and red bars, with a 3-month average to show the run rate.
const changeChart = computed<ChartBuilder>(() => {
  const rows = changes.value
  const values = rows.map((r) => r.change)
  const average = values.map((_, i) => {
    const window = values.slice(Math.max(0, i - 2), i + 1)
    return i < 2 ? null : window.reduce((a, b) => a + b, 0) / window.length
  })
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: rows.map((r) => shortDate(r.date)),
      datasets: [
        { type: 'line' as const, label: '3-month average', data: average, borderColor: c.ink, backgroundColor: c.ink, borderWidth: 2, pointRadius: 0, tension: 0.3, spanGaps: true, order: 0 },
        { label: 'Change', data: values, backgroundColor: upDown(values, dark), borderRadius: 3, borderSkipped: false as const, order: 1 }
      ]
    },
    options: { plugins: { tooltip: { callbacks: { label: signedLabel } } } }
  })
})

// Waterfall: the first month's total, a floating step for each month, then the latest total.
const waterfallChart = computed<ChartBuilder>(() => {
  const pts = shown.value
  const steps = changes.value
  const totals = pts.map((p) => p.total)
  // the axis starts a little under the lowest total so the steps aren't dwarfed by a bar from zero
  const low = totals.length ? Math.min(...totals) : 0
  const high = totals.length ? Math.max(...totals) : 0
  // rounded down to a tidy step (a tenth to a half of the spread) so the bottom tick reads cleanly
  const step = 10 ** Math.floor(Math.log10(Math.max(1, high - low))) / 2
  const padded = Math.floor((low - (high - low) * 0.1) / step) * step
  const floor = low >= 0 ? Math.max(0, padded) : padded
  const labels = [shortDate(pts[0]?.date ?? ''), ...steps.map((s) => shortDate(s.date)), 'Now']
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Net worth',
          data: [
            [floor, pts[0]?.total ?? 0],
            ...steps.map((_, i) => [pts[i].total, pts[i + 1].total]),
            [floor, pts.at(-1)?.total ?? 0]
          ] as [number, number][],
          backgroundColor: [c.muted, ...upDown(steps.map((s) => s.change), dark), c.muted],
          borderRadius: 3,
          borderSkipped: false as const
        }
      ]
    },
    options: {
      scales: { y: { min: floor, beginAtZero: false } },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const i = ctx.dataIndex
              if (i === 0 || i === labels.length - 1) return ` Net worth: ${money(i === 0 ? pts[0].total : pts.at(-1)!.total)}`
              return [` Change: ${signedMoney(steps[i - 1].change)}`, ` Net worth: ${money(pts[i].total)}`]
            }
          }
        }
      }
    }
  })
})

// Saved vs market: the expected monthly saving (contributions plus loan principal, from the
// financial profile) and whatever else moved, which is mostly the market. Positives stack up from
// zero and negatives down, so a month where the market took more than you put in dips below.
const splitChart = computed<ChartBuilder>(() => {
  const rows = changes.value
  const putIn = expected.value.total
  const market = rows.map((r) => r.change - putIn)
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: rows.map((r) => shortDate(r.date)),
      datasets: [
        { type: 'line' as const, label: 'Total change', data: rows.map((r) => r.change), borderColor: c.ink, backgroundColor: c.ink, borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, stack: 'total', order: 0 },
        { label: 'You put in', data: rows.map(() => putIn), backgroundColor: series(ROLE.investments, dark), stack: 'month', order: 1 },
        { label: 'Market', data: market, backgroundColor: upDown(market, dark), stack: 'month', order: 1 }
      ]
    },
    options: {
      scales: { x: { stacked: true }, y: { stacked: true } },
      plugins: { tooltip: { callbacks: { label: signedLabel } } }
    }
  })
})

// Stacked by group: the Breakdown as bars, one per month.
const groupsChart = computed<ChartBuilder>(() => {
  const pts = shown.value
  const groups = groupsInUse.value.filter((g) => g !== 'Debt')
  const hasDebt = pts.some((p) => p.debt > 0)
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: pts.map((p) => shortDate(p.date)),
      datasets: [
        { type: 'line' as const, label: 'Net worth', data: pts.map((p) => p.total), borderColor: c.ink, backgroundColor: c.ink, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, stack: 'total', order: 0 },
        ...groups.map((g) => ({ label: g, data: pts.map((p) => p.byGroup[g]), backgroundColor: series(GROUP_COLOR[g], dark), stack: 'groups', order: 1 })),
        ...(hasDebt ? [{ label: 'Debt', data: pts.map((p) => -p.debt), backgroundColor: series(ROLE.debt, dark), stack: 'groups', order: 1 }] : [])
      ]
    },
    options: { scales: { x: { stacked: true }, y: { stacked: true } } }
  })
})

// Year over year: the latest year in brand green, earlier ones in fading greys.
const yoyChart = computed<ChartBuilder>(() => {
  const list = years.value
  return (dark, c) => {
    const fade = [c.axis, c.muted, c.ink2]
    return {
      type: 'line',
      data: {
        labels: MONTHS,
        datasets: list.map(({ year, data }, i) => {
          const latest = i === list.length - 1
          const color = latest ? brand(dark) : fade[Math.max(0, fade.length - (list.length - 1 - i))]
          return { label: year, data, borderColor: color, backgroundColor: color, borderWidth: latest ? 2.5 : 1.5, pointRadius: 0, pointHoverRadius: 4, tension: 0.25, spanGaps: true }
        })
      },
      options: { scales: { y: { beginAtZero: false, grace: '8%' } } }
    }
  }
})
const yoyLegend = computed(() => {
  const list = years.value
  const fade = ['var(--line)', 'var(--muted)', 'var(--ink-2)']
  return list.map(({ year }, i) => ({ year, color: i === list.length - 1 ? 'var(--brand)' : fade[Math.max(0, fade.length - (list.length - 1 - i))] }))
})

// Accounts that repeat a profile loan or its property aren't counted (the profile already is).
const copies = computed(() => profileCopies())
const countedAccounts = computed(() => state.netWorth.accounts.filter((account) => !copies.value.some((copy) => copy.account.id === account.id)))
const accountRows = computed(() => {
  const l = last.value
  const p = prev.value
  if (!l) return []
  return countedAccounts.value
    .map((a) => {
      const debt = a.group === 'Debt'
      const val = (pt: NetWorthPoint) => (debt ? Math.abs(pt.values[a.id] || 0) : pt.values[a.id] || 0)
      const value = val(l)
      // For debt, "change" is how much was paid down, so positive is good either way.
      const change = p ? (debt ? val(p) - value : value - val(p)) : null
      const note = debt ? (l.debt ? `${pct(value / l.debt)} of debt` : 'debt') : l.assets ? `${pct(value / l.assets)} of assets` : ''
      return { ...a, debt, value, change, note }
    })
    .concat(
      // Loans from the financial profile appear as debt rows; their balances are worked out, not entered.
      (state.plan?.loans ?? [])
        .filter((ln) => (l.loans[ln.id] || 0) > 0)
        .map((ln) => {
          const value = l.loans[ln.id] || 0
          const before = p ? p.loans[ln.id] ?? ln.amount : null
          return {
            id: ln.id,
            name: ln.name || 'Loan',
            group: 'Debt' as AccountGroup,
            debt: true,
            value,
            change: before === null ? null : before - value,
            note: 'from your profile'
          }
        }),
      // ...and the property each loan bought, at its conservative value.
      (state.plan?.loans ?? [])
        .filter((ln) => (l.properties[ln.id] || 0) > 0)
        .map((ln) => {
          const value = l.properties[ln.id] || 0
          const before = p ? p.properties[ln.id] ?? null : null
          return {
            id: `${ln.id}-property`,
            name: ln.property?.name || 'Property',
            group: 'Other assets' as AccountGroup,
            debt: false,
            value,
            change: before === null ? null : value - before,
            note: `${l.assets ? pct(value / l.assets) : ''} of assets · conservative value`
          }
        })
    )
    .sort((a, b) => NW_GROUPS.indexOf(a.group) - NW_GROUPS.indexOf(b.group) || b.value - a.value)
})

/* ---- loans: principal vs interest ---- */
const loans = computed(() => (state.plan?.loans ?? []).filter((l) => l.amount > 0).map((l) => ({ loan: l, ...loanSummary(l) })))
const loanPick = ref<string | null>(null)
const loan = computed(() => loans.value.find((x) => x.loan.id === loanPick.value) ?? loans.value[0])
const loanChart = computed<ChartBuilder>(() => {
  const L = loan.value
  const years: Record<string, { p: number; i: number }> = {}
  for (const r of L?.rows ?? []) {
    const y = r.ym.slice(0, 4)
    const t = (years[y] ??= { p: 0, i: 0 })
    t.p += r.principal
    t.i += r.interest
  }
  const labels = Object.keys(years)
  const now = currentYm().slice(0, 4)
  const dim = (color: string, i: number) => (labels[i] < now ? color + '8c' : color)
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Principal',
          data: labels.map((y) => years[y].p),
          backgroundColor: labels.map((_, i) => dim(series(ROLE.cash, dark), i)),
          borderColor: c.surface,
          borderWidth: { top: 1 },
          borderSkipped: false as const
        },
        {
          label: 'Interest',
          data: labels.map((y) => years[y].i),
          backgroundColor: labels.map((_, i) => dim(series(ROLE.debt, dark), i)),
          borderColor: c.surface,
          borderWidth: { top: 1 },
          borderSkipped: false as const
        }
      ]
    },
    options: {
      scales: { x: { stacked: true, ticks: { maxTicksLimit: 10, autoSkip: true } }, y: { stacked: true } },
      interaction: { mode: 'index', intersect: false }
    }
  })
})

/* ---- snapshot dialog ---- */
const dlg = reactive({ open: false, date: null as Date | null, values: {} as Record<string, number>, editing: false })
const newAcct = reactive<{ name: string; group: AccountGroup }>({ name: '', group: 'Investments' })

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0)
}

function openSnapshot(point: NetWorthPoint | null = null): void {
  confirmDelete.value = false // a cancelled delete must not carry over to the next snapshot
  if (point) {
    const [y, m, d] = point.date.split('-').map(Number)
    Object.assign(dlg, { open: true, date: new Date(y, m - 1, d), values: { ...point.values }, editing: true })
  } else {
    const base = last.value ? new Date(+last.value.date.slice(0, 4), +last.value.date.slice(5, 7), 1) : new Date()
    Object.assign(dlg, { open: true, date: endOfMonth(base), values: { ...(last.value?.values || {}) }, editing: false })
  }
}
const dlgTotal = computed(() =>
  countedAccounts.value.reduce((a, acc) => (acc.group === 'Debt' ? a - Math.abs(dlg.values[acc.id] || 0) : a + (dlg.values[acc.id] || 0)), 0)
)
function addAcct() {
  const copy = profileCopyOf(newAcct, state.plan?.loans ?? [])
  if (copy) {
    toast.add({ severity: 'info', summary: 'Already counted', detail: `${newAcct.name.trim()} comes from ${copy.name || 'a loan'} on your profile, so it isn't added here.`, life: 4000 })
    return
  }
  const a = addAccount(newAcct.name, newAcct.group)
  if (!a) return
  dlg.values[a.id] = 0
  newAcct.name = ''
}
function saveDlg() {
  if (!dlg.date) return
  saveSnapshot(localIso(dlg.date), dlg.values)
  dlg.open = false
  toast.add({ severity: 'success', summary: 'Snapshot saved', detail: `${shortDate(localIso(dlg.date))} · ${money(dlgTotal.value)}`, life: 2200 })
}
const confirmDelete = ref(false)
function removeDlg() {
  if (dlg.date) deleteSnapshot(localIso(dlg.date))
  dlg.open = false
  confirmDelete.value = false
  toast.add({ severity: 'info', summary: 'Snapshot deleted', life: 2000 })
}
const history = computed(() => [...all.value].reverse())

/* ---- Roth share of a 401k holding both kinds of money ---- */
// One balance is entered (the brokerage shows them combined); the share splits it. Gains are shared in
// proportion, so the share only moves with new contributions (Devin, 2026-12-21).
const accountById = (id: string) => countedAccounts.value.find((account) => account.id === id)
const rothEditable = (id: string): boolean => {
  const account = accountById(id)
  return !!account && account.group === 'Investments' && canHaveRothPart(account.name)
}
const rothSplit = (row: { id: string; value: number }) => {
  const share = rothEditable(row.id) ? accountById(row.id)?.rothShare ?? 0 : 0
  return share > 0 ? { share, roth: row.value * share, traditional: row.value * (1 - share) } : null
}
const rothDlg = reactive({ open: false, id: '', name: '', value: 0, pct: null as number | null })
function openRoth(row: { id: string; name: string; value: number }): void {
  const share = accountById(row.id)?.rothShare ?? 0
  Object.assign(rothDlg, { open: true, id: row.id, name: row.name, value: row.value, pct: share ? Math.round(share * 10000) / 100 : null })
}
function saveRoth(): void {
  const account = accountById(rothDlg.id)
  if (account) setRothShare(account, rothDlg.pct === null ? null : Math.min(100, Math.max(0, rothDlg.pct)) / 100)
  rothDlg.open = false
}
const isMobile = () => window.matchMedia('(max-width: 640px)').matches
</script>

<template>
  <div class="stack">
    <header class="page-head">
      <div>
        <h1>Net worth</h1>
        <p class="muted">Month-end balances from your net worth tracker</p>
      </div>
      <Button label="Add snapshot" icon="pi pi-plus" outlined @click="openSnapshot()" />
    </header>

    <section v-if="last" class="panel hero">
      <div>
        <p class="ink2">Net worth on {{ shortDate(last.date) }}</p>
        <p class="hero-num num">{{ money(last.total) }}</p>
        <p v-if="last.debt" class="muted small num">{{ money(last.assets) }} assets · −{{ money(last.debt) }} debt</p>
        <p v-if="peak && all.length > 1" class="muted small num peak">
          <template v-if="peak.date === last.date || last.total > peak.total - 0.5"><span class="pos">All-time high</span> this month</template>
          <template v-else>All-time high {{ money(peak.total) }} in {{ shortDate(peak.date) }} · <span class="neg">{{ signedMoney(last.total - peak.total) }}</span> since</template>
        </p>
      </div>
      <dl class="changes">
        <div v-if="prev">
          <dt>vs prior month</dt>
          <dd class="num" :class="last.total >= prev.total ? 'pos' : 'neg'">{{ signedMoney(last.total - prev.total) }}</dd>
          <dd class="sub muted">
            {{ rel(last.total, prev.total) }}
            <template v-if="expected.total > 0">
              · <span :class="last.total - prev.total >= expected.total ? 'pos' : 'neg'">{{ last.total - prev.total >= expected.total ? 'above' : 'below' }} expected</span>
            </template>
          </dd>
        </div>
        <div v-if="expected.total > 0">
          <dt>Expected each month</dt>
          <dd class="num">{{ signedMoney(expected.total) }}</dd>
          <dd class="sub muted">{{ money(expected.contributions) }} contributions<template v-if="expected.principal"> + {{ money(expected.principal) }} loan principal</template></dd>
        </div>
        <div v-if="yearAgo">
          <dt>vs a year ago</dt>
          <dd class="num" :class="last.total >= yearAgo.total ? 'pos' : 'neg'">{{ signedMoney(last.total - yearAgo.total) }}</dd>
          <dd class="sub muted">{{ rel(last.total, yearAgo.total) }}</dd>
        </div>
        <div v-if="first && first !== last">
          <dt>since {{ shortDate(first.date) }}</dt>
          <dd class="num" :class="last.total >= first.total ? 'pos' : 'neg'">{{ signedMoney(last.total - first.total) }}</dd>
          <dd class="sub muted">{{ rel(last.total, first.total) }}</dd>
        </div>
      </dl>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>History</h2>
          <p class="muted">{{ viewNote }}</p>
        </div>
        <div class="chart-ctrls">
          <Select v-model="view" :options="views" option-label="label" option-value="value" size="small" aria-label="Chart type" />
          <SelectButton v-if="shownView !== 'yoy'" v-model="range" :options="RANGES" option-label="label" option-value="value" :allow-empty="false" size="small" aria-label="Range" />
        </div>
      </div>
      <BaseChart :build="chart" height="300px" :label="`Net worth history: ${VIEWS.find((v) => v.value === shownView)?.label}`" />
      <div v-if="shownView === 'bars'" class="legend">
        <span><i class="swatch" style="background: var(--good)"></i>Up from the month before</span>
        <span><i class="swatch" style="background: var(--bad)"></i>Down from the month before</span>
      </div>
      <div v-else-if="shownView === 'change'" class="legend">
        <span><i class="swatch" style="background: var(--good)"></i>Went up</span>
        <span><i class="swatch" style="background: var(--bad)"></i>Went down</span>
        <span><i class="swatch line" style="background: var(--ink)"></i>3-month average</span>
      </div>
      <div v-else-if="shownView === 'waterfall'" class="legend">
        <span><i class="swatch" style="background: var(--muted)"></i>Start and latest</span>
        <span><i class="swatch" style="background: var(--good)"></i>Up month</span>
        <span><i class="swatch" style="background: var(--bad)"></i>Down month</span>
      </div>
      <div v-else-if="shownView === 'split'" class="legend">
        <span><i class="swatch" style="background: var(--nw-investments)"></i>You put in ({{ money(expected.total) }} a month)</span>
        <span><i class="swatch" style="background: var(--good)"></i>Market gain</span>
        <span><i class="swatch" style="background: var(--bad)"></i>Market loss</span>
        <span><i class="swatch line" style="background: var(--ink)"></i>Total change</span>
      </div>
      <div v-else-if="shownView === 'yoy'" class="legend">
        <span v-for="y in yoyLegend" :key="y.year"><i class="swatch line" :style="{ background: y.color }"></i>{{ y.year }}</span>
      </div>
      <div v-else-if="shownView === 'breakdown' || shownView === 'groups'" class="legend">
        <span><i class="swatch line" style="background: var(--ink)"></i>Net worth</span>
        <span v-for="g in groupsInUse.filter((g) => g !== 'Debt')" :key="g">
          <i class="swatch" :style="{ background: `var(--nw-${g.replace(' ', '-').toLowerCase()})` }"></i>{{ g }}
        </span>
        <span v-if="last && last.debt > 0"><i class="swatch" style="background: var(--nw-debt)"></i>Debt (below zero)</span>
      </div>
    </section>

    <section v-if="loan" class="panel">
      <div class="panel-head">
        <div>
          <h2>{{ loan.loan.name || 'Loan' }}: principal vs interest</h2>
          <p class="muted num">
            Owe {{ money(loan.balance) }} · paid {{ money(loan.principalPaid) }} principal and {{ money(loan.interestPaid) }} interest so far · paid off {{ ymLabel(loan.payoff) }}
          </p>
          <p v-if="loan.equity !== null" class="num equity">
            Equity <strong :class="loan.equity >= 0 ? 'pos' : 'neg'">{{ money(loan.equity) }}</strong>&nbsp;
            <span class="muted">· {{ loan.loan.property?.name || 'Property' }} worth {{ money(loan.value) }} (conservative) − {{ money(loan.balance) }} owed</span>
          </p>
        </div>
        <Select
          v-if="loans.length > 1"
          v-model="loanPick"
          :options="loans.map((x) => ({ label: x.loan.name || 'Loan', value: x.loan.id }))"
          option-label="label"
          option-value="value"
          :placeholder="loan.loan.name || 'Loan'"
          size="small"
          aria-label="Loan"
        />
      </div>
      <BaseChart :build="loanChart" height="240px" :label="`Principal and interest paid each year on ${loan.loan.name || 'the loan'}`" />
      <div class="legend">
        <span><i class="swatch" style="background: var(--nw-cash)"></i>Principal</span>
        <span><i class="swatch" style="background: var(--nw-debt)"></i>Interest</span>
        <span class="muted">Faded bars are past years · {{ money(loan.interestTotal) }} interest over the whole loan · edit it in your profile</span>
      </div>
    </section>

    <div class="grid-2">
      <section class="panel">
        <div class="panel-head">
          <h2>Accounts</h2>
          <p class="muted" v-if="last">as of {{ shortDate(last.date) }}</p>
        </div>
        <table class="t">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col" class="r">Balance</th>
              <th scope="col" class="r">Change</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in accountRows" :key="a.id">
              <td>
                <span class="acct">{{ a.name }}</span>
                <small class="muted"><i class="group-dot" :style="{ background: `var(--nw-${a.group.replace(' ', '-').toLowerCase()})` }" aria-hidden="true"></i>{{ a.group }} · {{ a.note }}</small>
                <small v-if="rothSplit(a)" class="muted roth-split num">
                  Roth {{ money(rothSplit(a)!.roth) }} ({{ pct(rothSplit(a)!.share) }}) · Traditional {{ money(rothSplit(a)!.traditional) }} ·
                  <button type="button" class="link" :aria-label="`Edit the Roth share of ${a.name}`" @click="openRoth(a)">Edit</button>
                </small>
                <button v-else-if="rothEditable(a.id)" type="button" class="link roth-btn" @click="openRoth(a)">Part Roth? Set the Roth share</button>
              </td>
              <td class="r num" :class="{ neg: a.debt && a.value }">{{ a.debt && a.value ? `−${money(a.value)}` : money(a.value) }}</td>
              <td class="r num" :class="a.change === null || a.change === 0 ? 'muted' : a.change > 0 ? 'pos' : 'neg'">
                {{ a.change === null ? '—' : signedMoney(a.change) }}
                <small v-if="a.debt && a.change" class="muted paid">{{ a.change > 0 ? 'paid down' : 'added' }}</small>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="copies.length" class="muted small copies">
          Not counted, already on your profile:
          {{ copies.map((copy) => `${copy.account.name} (${copy.loan.name || 'loan'})`).join(', ') }}.
        </p>
      </section>

      <section class="panel snaps-panel">
        <div class="panel-head">
          <h2>Snapshots</h2>
          <p class="muted">{{ all.length }} months · tap one to edit</p>
        </div>
        <ul class="snaps">
          <li v-for="(p, i) in history" :key="p.date">
            <button type="button" @click="openSnapshot(p)">
              <span>{{ shortDate(p.date) }}</span>
              <span class="num">{{ money(p.total) }}</span>
              <span v-if="history[i + 1]" class="num small" :class="p.total >= history[i + 1].total ? 'pos' : 'neg'">
                {{ signedMoney(p.total - history[i + 1].total) }}
              </span>
              <span v-else class="small muted">first</span>
            </button>
          </li>
        </ul>
      </section>
    </div>

    <Dialog
      v-model:visible="dlg.open"
      modal
      :header="dlg.editing ? 'Edit snapshot' : 'Add snapshot'"
      :position="isMobile() ? 'bottom' : 'center'"
      :style="{ width: 'min(520px, 100vw)' }"
      :pt="{ root: { class: 'entry-dialog' } }"
      :draggable="false"
      dismissable-mask
    >
      <form class="snap-form" @submit.prevent="saveDlg">
        <label class="field">
          <span>Month-end date</span>
          <DatePicker v-model="dlg.date" input-id="snap-date" date-format="M d, yy" fluid :disabled="dlg.editing" />
        </label>
        <p class="muted small">Balances start from your last snapshot. For debts, enter what you still owe; it's subtracted. Loans set up in your financial profile are added for you.</p>
        <div v-for="g in NW_GROUPS" :key="g" class="grp">
          <template v-if="countedAccounts.some((a) => a.group === g)">
            <h3>{{ g }}</h3>
            <label v-for="a in countedAccounts.filter((x) => x.group === g)" :key="a.id" class="acct-row">
              <span>{{ a.name }}<small v-if="g === 'Debt'" class="muted"> owed</small></span>
              <InputNumber v-model="dlg.values[a.id]" :input-id="`snap-${a.id}`" mode="currency" currency="USD" locale="en-US" fluid />
            </label>
          </template>
        </div>
        <div class="add-acct">
          <InputText id="snap-new-account" v-model="newAcct.name" placeholder="New account, e.g. Credit card" />
          <Select v-model="newAcct.group" :options="NW_GROUPS" aria-label="Account group" />
          <Button type="button" label="Add" size="small" outlined @click="addAcct" />
        </div>
        <div class="dlg-total">
          <span class="ink2">Net worth</span>
          <span class="num">{{ money(dlgTotal) }}</span>
        </div>
        <div class="actions">
          <template v-if="dlg.editing && confirmDelete">
            <span class="ink2 grow">Delete this snapshot?</span>
            <Button type="button" label="Keep" text severity="secondary" @click="confirmDelete = false" />
            <Button type="button" label="Delete" severity="danger" @click="removeDlg" />
          </template>
          <template v-else>
            <Button v-if="dlg.editing" type="button" icon="pi pi-trash" text severity="danger" aria-label="Delete snapshot" @click="confirmDelete = true" />
            <span class="grow"></span>
            <Button type="button" label="Cancel" text severity="secondary" @click="dlg.open = false" />
            <Button type="submit" label="Save snapshot" />
          </template>
        </div>
      </form>
    </Dialog>

    <Dialog
      v-model:visible="rothDlg.open"
      modal
      :header="`Roth share of ${rothDlg.name}`"
      :position="isMobile() ? 'bottom' : 'center'"
      :style="{ width: 'min(420px, 100vw)' }"
      :pt="{ root: { class: 'entry-dialog' } }"
      :draggable="false"
      dismissable-mask
    >
      <form class="snap-form" @submit.prevent="saveRoth">
        <p class="muted small">
          How much of this account is Roth money. Your 401k provider's balance-by-source page shows it (the Roth line as a percent of the total). Gains and losses are shared in proportion, so it only changes with new contributions; update it every few months. Retirement counts the Roth part as tax-free.
        </p>
        <label class="field">
          <span>Roth share</span>
          <InputNumber v-model="rothDlg.pct" input-id="roth-share" suffix="%" :min="0" :max="100" :max-fraction-digits="2" fluid />
        </label>
        <p v-if="rothDlg.pct" class="small num">
          Of {{ money(rothDlg.value) }}: Roth {{ money((rothDlg.value * Math.min(100, rothDlg.pct)) / 100) }} · Traditional {{ money(rothDlg.value - (rothDlg.value * Math.min(100, rothDlg.pct)) / 100) }}
        </p>
        <div class="actions">
          <span class="grow"></span>
          <Button type="button" label="Cancel" text severity="secondary" @click="rothDlg.open = false" />
          <Button type="submit" label="Save" />
        </div>
      </form>
    </Dialog>
  </div>
</template>

<style scoped>
/* the account's group color from the chart, so the table and the Breakdown view match */
.group-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-right: 6px;
  vertical-align: 1px;
}
.copies {
  margin: 10px 0 0;
}
.peak {
  margin-top: 2px;
}
.equity {
  margin: 6px 0 0;
  font-size: 0.875rem;
}
.paid {
  display: block;
  font-size: 0.6875rem;
}
.roth-split {
  display: block;
  margin-top: 2px;
}
.link {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 0.75rem;
  color: var(--accent);
  cursor: pointer;
}
.roth-btn {
  display: block;
  margin-top: 2px;
}
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.hero {
  display: grid;
  gap: 16px;
}
@media (min-width: 720px) {
  .hero {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
    align-items: center;
  }
}
.hero-num {
  font-size: clamp(2.25rem, 8vw, 3.25rem);
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.changes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 12px;
  margin: 0;
}
.changes dt {
  font-size: 0.75rem;
  color: var(--ink-2);
}
.changes dd {
  margin: 0;
  font-weight: 600;
  font-size: 1.05rem;
}
.changes dd.sub {
  font-size: 0.75rem;
  font-weight: 400;
}
.legend {
  margin-top: 10px;
}
.t {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}
.t th {
  font-weight: 500;
  font-size: 0.75rem;
  color: var(--muted);
  text-align: left;
  padding-bottom: 6px;
}
.t td {
  padding: 8px 0;
  border-top: 1px solid var(--line);
  vertical-align: top;
}
.acct {
  display: block;
  font-weight: 500;
}
.r {
  text-align: right !important;
}
.small {
  font-size: 0.75rem;
}
.chart-ctrls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
/* Phone: the list runs down the page with no inner scroll box. Side by side with Accounts, it
   fills the panel to the bottom (as tall as Accounts, at least 360px) and scrolls inside it. */
.snaps {
  list-style: none;
  margin: 0;
  padding: 0;
}
@media (min-width: 960px) {
  .snaps-panel {
    display: flex;
    flex-direction: column;
  }
  .snaps {
    flex: 1 1 0;
    min-height: 360px;
    overflow-y: auto;
  }
}
.snaps button {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 80px;
  gap: 12px;
  padding: 8px 4px;
  border: 0;
  border-top: 1px solid var(--line);
  background: none;
  font: inherit;
  font-size: 0.875rem;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
}
.snaps li:first-child button {
  border-top: 0;
}
.snaps button > :nth-child(n + 2) {
  text-align: right;
}
.snaps button:hover {
  background: var(--accent-soft);
}
.snap-form {
  display: grid;
  gap: 12px;
}
.field {
  display: grid;
  gap: 6px;
}
.field > span {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--ink-2);
}
.grp {
  display: grid;
  gap: 8px;
}
.grp:empty {
  display: none;
}
.grp h3 {
  font-size: 0.8125rem;
  color: var(--muted);
  font-weight: 500;
}
.acct-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 180px);
  gap: 12px;
  align-items: center;
  font-size: 0.875rem;
}
.add-acct {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--line);
}
.dlg-total {
  display: flex;
  justify-content: space-between;
  font-weight: 600;
  font-size: 1.05rem;
}
.actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.grow {
  flex: 1;
}
</style>
