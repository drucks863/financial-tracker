<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import BaseChart from '../components/BaseChart.vue'
import { ui, categoryRank, categoryColor } from '../store/ui'
import { monthTotals, avgNonZero, yearGrid, yearsAvailable, categoriesOf, findCategory } from '../store/finance'
import { planned, normName as norm } from '../store/plan'
import { planItemsForCategory } from '../lib/plan-match'
import { money, signedMoney, pct, MONTHS, MONTHS_LONG, localYm } from '../lib/format'
import { series, otherColor, ROLE, categorySeries, CATEGORY_COLOR_COUNT, good, bad } from '../lib/chart-colors'
import { summarize, finishedMean, linearTrend, rollingAverage, runningTotal, categoryChanges, changeShare, lastWithData, type MonthValues } from '../lib/trend-stats'
import { isDark } from '../lib/theme-mode'
import type { ChartBuilder } from '../lib/chart-types'
import type { EntryType } from '../types'

const years = computed(() => yearsAvailable().map((y) => ({ label: String(y), value: y })))
const rows = computed(() => monthTotals(ui.year))
const active = computed(() => rows.value.filter((r) => r.income || r.expense))

// The average tiles use the same months as the Statistics table (months with anything entered, leaving out the
// one that isn't over yet), so the two never disagree. Before 2026-12-21 the tiles skipped $0 months one field at
// a time and counted the open month.
const stats = computed(() => {
  const r = rows.value
  const income = r.reduce((a, x) => a + x.income, 0)
  const expense = r.reduce((a, x) => a + x.expense, 0)
  const m = monthly.value
  const avg = (values: MonthValues) => finishedMean(values, openMonth.value)
  return {
    avgIncome: avg(m.income),
    avgExpense: avg(m.expense),
    avgDiscretionary: avg(r.map((x, i) => (m.has[i] ? x.discretionary : null))),
    avgNet: avg(m.net),
    income,
    expense,
    net: income - expense,
    rate: income ? (income - expense) / income : null,
    months: active.value.length
  }
})

/* ---- planned amounts from the financial profile ---- */
const planTakeHome = computed(() => planned.value.monthly.takeHome)
/** Planned monthly amount for one category, when the financial profile has one (wages, rent, bills, loans). */
function planFor(type: EntryType, name: string): number {
  const n = planned.value
  if (type === 'income') return norm(name).includes('wage') ? n.monthly.takeHome : 0
  const subcategories = findCategory('expense', name)?.subcategories ?? []
  const housing = planItemsForCategory(name, subcategories, n.housing).reduce((a, h) => a + h.mine, 0)
  const activeLoans = n.loans.filter((l) => l.balance > 0).map((l) => ({ id: l.loan.id, name: l.loan.name, payment: l.payment }))
  const loans = planItemsForCategory(name, subcategories, activeLoans).reduce((a, l) => a + l.payment, 0)
  return housing + loans
}

/* ---- stacked spending by category ---- */
const stacked = computed<ChartBuilder>(() => {
  const grid = yearGrid('expense', ui.year)
  const top = categoryRank.value.slice(0, CATEGORY_COLOR_COUNT)
  const rest = Object.keys(grid).filter((n) => !top.includes(n))
  const otherLabel = top.includes('Other') ? 'Everything else' : 'Other'
  /** What makes up the grey bar in one month, biggest first, so a tap on it says what's inside. */
  const otherBreakdown = (month: number): string[] => {
    const parts = rest
      .map((name) => ({ name, amount: grid[name].months[month] }))
      .filter((part) => part.amount > 0)
      .sort((a, b) => b.amount - a.amount)
    const shown = parts.slice(0, 4).map((part) => `   ${part.name} ${money(part.amount)}`)
    return parts.length > 4 ? [...shown, `   and ${parts.length - 4} more`] : shown
  }
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: MONTHS,
      datasets: [
        ...top.map((name, i) => ({
          label: name,
          data: grid[name]?.months || Array(12).fill(0),
          backgroundColor: categorySeries(i, dark),
          borderColor: c.surface,
          borderWidth: { top: 2 },
          borderSkipped: 'start' as const
        })),
        ...(planTakeHome.value > 0
          ? [
              {
                type: 'line' as const,
                label: 'Take-home pay',
                data: MONTHS.map(() => planTakeHome.value),
                borderColor: c.ink,
                borderDash: [5, 4],
                borderWidth: 1.5,
                pointRadius: 0,
                stack: 'plan'
              }
            ]
          : []),
        {
          label: otherLabel,
          data: MONTHS.map((_, m) => rest.reduce((a, n) => a + grid[n].months[m], 0)),
          backgroundColor: otherColor(dark),
          borderColor: c.surface,
          borderWidth: { top: 2 },
          borderRadius: { topLeft: 4, topRight: 4 },
          borderSkipped: 'start' as const
        }
      ]
    },
    options: {
      scales: { x: { stacked: true }, y: { stacked: true } },
      datasets: { bar: { categoryPercentage: 0.7, barPercentage: 0.9 } },
      plugins: {
        tooltip: {
          filter: (item) => item.parsed.y > 0,
          itemSort: (a, b) => b.parsed.y - a.parsed.y,
          callbacks: { afterLabel: (item) => (item.dataset.label === otherLabel ? otherBreakdown(item.dataIndex) : []) }
        }
      }
    }
  })
})
const stackedLegend = computed(() => {
  const topCategories = categoryRank.value.slice(0, CATEGORY_COLOR_COUNT)
  return [
    ...topCategories.map((name, rankIndex) => ({ name, rankIndex })),
    { name: topCategories.includes('Other') ? 'Everything else' : 'Other', rankIndex: -1 }
  ]
})
/** The categories inside Other that had spending this year, biggest first (categoryRank is ordered by this year). */
const otherNames = computed(() => {
  const grid = yearGrid('expense', ui.year)
  return categoryRank.value.slice(CATEGORY_COLOR_COUNT).filter((name) => grid[name]?.months.some((amount) => amount > 0))
})

/* ---- one category over time ---- */
const trendType = ref<EntryType>('expense')
const trendCat = ref<string | null>(null)
const trendOptions = computed(() => categoriesOf(trendType.value).map((c) => c.name))
const trendName = computed<string>(() => (trendCat.value && trendOptions.value.includes(trendCat.value) ? trendCat.value : (trendOptions.value[0] ?? '')))
const trend = computed(() => {
  const grid = yearGrid(trendType.value, ui.year)
  const name = trendName.value
  const data = grid[name]?.months || Array(12).fill(0)
  const average = avgNonZero(data)
  const color = trendType.value === 'expense' ? null : ROLE.income
  const plan = planFor(trendType.value, name)
  return {
    average,
    plan,
    total: data.reduce((a, b) => a + b, 0),
    build: ((dark, c) => ({
      type: 'bar',
      data: {
        labels: MONTHS,
        datasets: [
          {
            type: 'line',
            label: 'Monthly average',
            data: MONTHS.map(() => average),
            borderColor: c.ink2,
            borderDash: [5, 4],
            borderWidth: 1.5,
            pointRadius: 0,
            order: 0
          },
          ...(plan > 0
            ? [
                {
                  type: 'line' as const,
                  label: 'Expected',
                  data: MONTHS.map(() => plan),
                  borderColor: c.ink,
                  borderWidth: 1.5,
                  pointRadius: 0,
                  order: 0
                }
              ]
            : []),
          {
            label: name,
            data,
            backgroundColor: color === null ? categoryColor(name, dark) : series(color, dark),
            borderRadius: 4,
            borderSkipped: 'start',
            categoryPercentage: 0.7,
            barPercentage: 0.9,
            order: 1
          }
        ]
      }
    })) satisfies ChartBuilder
  }
})

/* ---- sheet-style year grid ---- */
const gridType = ref<EntryType>('expense')
const expanded = reactive<Record<string, boolean>>({})
const grid = computed(() => {
  const g = yearGrid(gridType.value, ui.year)
  const order = categoriesOf(gridType.value).map((c) => c.name)
  const names = Object.keys(g).sort((a, b) => order.indexOf(a) - order.indexOf(b))
  const row = (label: string, months: number[]) => ({ label, months, total: months.reduce((a, b) => a + b, 0), avg: avgNonZero(months) })
  const cats = names.map((n) => ({
    ...row(n, g[n].months),
    subs: Object.entries(g[n].subs).map(([s, months]) => row(s, months))
  }))
  const totalMonths = MONTHS.map((_, m) => cats.reduce((a, c) => a + c.months[m], 0))
  return { cats, total: row('Monthly totals', totalMonths) }
})
const cell = (v: number): string => (Math.abs(v) < 0.005 ? '' : money(v))
const allExpanded = computed(() => grid.value.cats.every((c) => expanded[c.label]))
function toggleAll() {
  const to = !allExpanded.value
  grid.value.cats.forEach((c) => (expanded[c.label] = to))
}

/* ---- year over year ---- */
const yoy = computed(() => {
  const ys = yearsAvailable().sort((a, b) => a - b)
  const data = ys.map((y) => {
    const r = monthTotals(y)
    const has = r.map((x) => Boolean(x.income || x.expense))
    const open = y === +localYm().slice(0, 4) ? +localYm().slice(5, 7) - 1 : -1
    const avg = (value: (x: (typeof r)[number]) => number) => finishedMean(r.map((x, i) => (has[i] ? value(x) : null)), open)
    return { y, income: avg((x) => x.income), expense: avg((x) => x.expense) }
  })
  return {
    count: ys.length,
    build: ((dark) => ({
      type: 'bar',
      data: {
        labels: data.map((d) => String(d.y)),
        datasets: [
          { label: 'Avg monthly income', data: data.map((d) => d.income), backgroundColor: series(ROLE.income, dark), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 48 },
          { label: 'Avg monthly expenses', data: data.map((d) => d.expense), backgroundColor: series(ROLE.expense, dark), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 48 }
        ]
      }
    })) satisfies ChartBuilder
  }
})

/* ---- statistics ---- */
// Each figure month by month, null where nothing was entered, so the stats skip empty months like the averages do.
const monthly = computed(() => {
  const r = rows.value
  const has = r.map((x) => Boolean(x.income || x.expense))
  const pick = (value: (x: (typeof r)[number]) => number): MonthValues => r.map((x, m) => (has[m] ? value(x) : null))
  return {
    has,
    income: pick((x) => x.income),
    expense: pick((x) => x.expense),
    net: pick((x) => x.income - x.expense),
    rate: r.map((x, m) => (has[m] && x.income ? (x.income - x.expense) / x.income : null))
  }
})
// This month isn't over yet, so it would always look like the lowest month. The statistics, the trend line and the
// last-year comparison leave it out (Devin, 2026-12-21); the charts and totals still show it.
const openMonth = computed(() => {
  const ym = localYm()
  return +ym.slice(0, 4) === ui.year ? +ym.slice(5, 7) - 1 : -1
})
const finished = (values: MonthValues): MonthValues => values.map((value, m) => (m === openMonth.value ? null : value))
const finishedCount = computed(() => monthly.value.has.filter((has, m) => has && m !== openMonth.value).length)
const openMonthNote = computed(() => (openMonth.value >= 0 && monthly.value.has[openMonth.value] ? `${MONTHS_LONG[openMonth.value]} is left out until it’s over.` : ''))
const statRows = computed(() =>
  [
    { label: 'Income', values: finished(monthly.value.income), upIsGood: true, color: 'var(--series-income)', signed: false },
    { label: 'Expenses', values: finished(monthly.value.expense), upIsGood: false, color: 'var(--series-expense)', signed: false },
    { label: 'Left over', values: finished(monthly.value.net), upIsGood: true, color: '', signed: true }
  ].map((row) => ({ ...row, summary: summarize(row.values), slope: linearTrend(row.values)?.slope ?? null }))
)
/** pos/neg class for a change, given whether up is good; nothing for changes under a dollar. */
const tone = (change: number | null, upIsGood: boolean) => (change === null || Math.abs(change) < 1 ? '' : change > 0 === upIsGood ? 'pos' : 'neg')
const spendTrend = computed(() => statRows.value[1].slope)

// The same months last year, for a fair comparison partway through a year.
const lastYear = computed(() => {
  const year = ui.year - 1
  if (!yearsAvailable().includes(year)) return null
  const months = monthly.value.has.flatMap((has, m) => (has && m !== openMonth.value ? [m] : []))
  if (!months.length) return null
  const before = monthTotals(year)
  const sum = (list: { income: number; expense: number }[], key: 'income' | 'expense') => months.reduce((a, m) => a + list[m][key], 0)
  const now = { income: sum(rows.value, 'income'), expense: sum(rows.value, 'expense') }
  const then = { income: sum(before, 'income'), expense: sum(before, 'expense') }
  if (!then.income && !then.expense) return null
  const byCategory = (y: number) =>
    Object.fromEntries(Object.entries(yearGrid('expense', y)).map(([name, row]) => [name, months.reduce((a, m) => a + row.months[m], 0)]))
  const range = months.length === 12 ? 'Full year' : months.length === 1 ? MONTHS[months[0]] : `${MONTHS[months[0]]}–${MONTHS[months.at(-1)!]}`
  return {
    year,
    range,
    rows: [
      { label: 'Income', now: now.income, then: then.income, upIsGood: true },
      { label: 'Expenses', now: now.expense, then: then.expense, upIsGood: false },
      { label: 'Left over', now: now.income - now.expense, then: then.income - then.expense, upIsGood: true }
    ],
    categories: categoryChanges(byCategory(ui.year), byCategory(year)),
    previousExpense: before.map((x) => x.expense)
  }
})

const signedTick = (value: number): string => {
  const a = Math.abs(value)
  const text = a >= 1000 ? `$${(a / 1000).toFixed(a % 1000 === 0 ? 0 : 1)}k` : `$${a}`
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

/* ---- left over and savings rate ---- */
const leftOverChart = computed<ChartBuilder>(() => {
  const { net, rate } = monthly.value
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: MONTHS,
      datasets: [
        {
          type: 'line' as const,
          label: 'Savings rate',
          // drawn within ±100% so one thin month doesn't flatten the rest; the tooltip shows the real figure
          data: rate.map((v) => (v === null ? null : Math.max(-1, Math.min(1, v)) * 100)),
          yAxisID: 'y1',
          borderColor: c.ink2,
          backgroundColor: c.ink2,
          borderWidth: 1.5,
          pointRadius: 2.5,
          tension: 0.25,
          spanGaps: true,
          order: 0
        },
        {
          label: 'Left over',
          data: net,
          backgroundColor: net.map((v) => ((v ?? 0) >= 0 ? good(dark) : bad(dark))),
          borderRadius: 4,
          borderSkipped: 'start',
          categoryPercentage: 0.7,
          barPercentage: 0.9,
          order: 1
        }
      ]
    },
    options: {
      scales: {
        y1: {
          position: 'right',
          grid: { display: false },
          border: { display: false },
          ticks: { color: c.muted, font: { size: 11 }, maxTicksLimit: 5, callback: (v) => `${v}%` }
        }
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => (ctx.datasetIndex === 0 ? ` Savings rate: ${pct(rate[ctx.dataIndex])}` : ` Left over: ${signedMoney(ctx.parsed.y ?? 0)}`)
          }
        }
      }
    }
  })
})

/* ---- spending with a rolling average and trend line ---- */
const spendingChart = computed<ChartBuilder>(() => {
  const { expense } = monthly.value
  const smooth = rollingAverage(expense, 3)
  const done = finished(expense)
  const fit = linearTrend(done)
  const first = done.findIndex((v) => v !== null)
  const last = lastWithData(done)
  const line = MONTHS.map((_, m) => (fit && m >= first && m <= last ? fit.intercept + fit.slope * m : null))
  return (dark, c) => ({
    type: 'bar',
    data: {
      labels: MONTHS,
      datasets: [
        { type: 'line' as const, label: '3-month average', data: smooth, borderColor: c.ink, backgroundColor: c.ink, borderWidth: 2, pointRadius: 0, tension: 0.3, spanGaps: true, order: 0 },
        ...(fit
          ? [{ type: 'line' as const, label: 'Trend', data: line, borderColor: c.muted, backgroundColor: c.muted, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, spanGaps: true, order: 0 }]
          : []),
        {
          label: 'Spending',
          data: expense,
          backgroundColor: series(ROLE.expense, dark) + (dark ? 'b3' : 'cc'),
          borderRadius: 4,
          borderSkipped: 'start',
          categoryPercentage: 0.7,
          barPercentage: 0.9,
          order: 1
        }
      ]
    }
  })
})

/* ---- running totals through the year ---- */
const runningChart = computed<ChartBuilder>(() => {
  const income = runningTotal(monthly.value.income)
  const expense = runningTotal(monthly.value.expense)
  const previous = lastYear.value ? runningTotal(lastYear.value.previousExpense.map((v) => v || null)) : null
  const previousLabel = `${ui.year - 1} spending`
  return (dark, c) => ({
    type: 'line',
    data: {
      labels: MONTHS,
      datasets: [
        { label: 'Income so far', data: income, borderColor: series(ROLE.income, dark), backgroundColor: series(ROLE.income, dark), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 },
        { label: 'Spending so far', data: expense, borderColor: series(ROLE.expense, dark), backgroundColor: series(ROLE.expense, dark), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 },
        ...(previous
          ? [{ label: previousLabel, data: previous, borderColor: c.muted, backgroundColor: c.muted, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 4, tension: 0.2 }]
          : [])
      ]
    },
    options: { scales: { y: { beginAtZero: true } } }
  })
})

/* ---- share of spending by category ---- */
const share = computed(() => {
  const grid = yearGrid('expense', ui.year)
  const totals = Object.entries(grid)
    .map(([name, row]) => ({ name, total: row.months.reduce((a, b) => a + b, 0) }))
    .filter((row) => row.total > 0.004)
    .sort((a, b) => b.total - a.total)
  const all = totals.reduce((a, row) => a + row.total, 0)
  const list = totals.slice(0, 10)
  const labels = list.map((row) => `${row.name} · ${pct(all ? row.total / all : 0)}`)
  const build: ChartBuilder = (dark, c) => ({
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Spent',
          data: list.map((row) => row.total),
          backgroundColor: list.map((row) => categoryColor(row.name, dark)),
          borderRadius: 4,
          borderSkipped: 'start',
          categoryPercentage: 0.8,
          barPercentage: 0.85
        }
      ]
    },
    options: {
      indexAxis: 'y',
      interaction: { mode: 'index', axis: 'y', intersect: false },
      scales: {
        x: { grid: { display: true, color: c.grid }, border: { display: false }, ticks: { maxTicksLimit: 5, callback: (v) => signedTick(Number(v)).replace('+', '') } },
        y: { grid: { display: false }, border: { color: c.axis }, ticks: { autoSkip: false, callback: (v) => labels[Number(v)] ?? '' } }
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: (items) => list[items[0]?.dataIndex ?? 0]?.name ?? '',
            label: (ctx) => {
              const row = list[ctx.dataIndex]
              return [` ${money(row.total)} this year, ${pct(all ? row.total / all : 0)} of spending`, ` ${money(row.total / Math.max(1, stats.value.months))} a month on average`]
            }
          }
        }
      }
    }
  })
  return { list, build, height: `${Math.max(120, list.length * 30 + 36)}px`, more: totals.length - list.length }
})
const categoryView = ref<'share' | 'change'>('share')
const categoryViews = computed(() => [
  { label: 'Share', value: 'share' },
  { label: `vs ${ui.year - 1}`, value: 'change' }
])

/* ---- biggest category moves vs last year ---- */
const changes = computed(() => {
  const list = (lastYear.value?.categories ?? []).filter((row) => Math.abs(row.change) >= 1).slice(0, 8)
  const range = lastYear.value?.range ?? ''
  const build: ChartBuilder = (dark, c) => ({
    type: 'bar',
    data: {
      labels: list.map((row) => row.name),
      datasets: [
        {
          label: 'Change',
          data: list.map((row) => row.change),
          backgroundColor: list.map((row) => (row.change <= 0 ? good(dark) : bad(dark))),
          borderRadius: 4,
          borderSkipped: false,
          categoryPercentage: 0.8,
          barPercentage: 0.85
        }
      ]
    },
    options: {
      indexAxis: 'y',
      interaction: { mode: 'index', axis: 'y', intersect: false },
      scales: {
        x: { grid: { display: true, color: c.grid }, border: { display: false }, ticks: { maxTicksLimit: 5, callback: (v) => signedTick(Number(v)) } },
        y: { grid: { display: false }, border: { color: c.axis }, ticks: { autoSkip: false, callback: (v) => list[Number(v)]?.name ?? '' } }
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const row = list[ctx.dataIndex]
              const share = changeShare(row.current, row.previous)
              return [` ${signedMoney(row.change)}${share === null ? '' : ` (${share > 0 ? '+' : ''}${pct(share)})`}`, ` ${range}: ${money(row.current)}, was ${money(row.previous)}`]
            }
          }
        }
      }
    }
  })
  return { list, build, height: `${Math.max(120, list.length * 30 + 36)}px` }
})
</script>

<template>
  <div class="stack">
    <header class="page-head">
      <div>
        <h1>Trends</h1>
        <p class="muted">Monthly and yearly averages. Averages skip months with nothing entered, like the sheet does, and this month until it’s over.</p>
      </div>
      <Select v-model="ui.year" :options="years" option-label="label" option-value="value" aria-label="Year" />
    </header>

    <section class="panel">
      <dl class="tiles">
        <div>
          <dt><i class="swatch tile-swatch" style="background: var(--series-income)" aria-hidden="true"></i>Avg monthly income</dt>
          <dd class="num">{{ money(stats.avgIncome) }}</dd>
        </div>
        <div>
          <dt><i class="swatch tile-swatch" style="background: var(--series-expense)" aria-hidden="true"></i>Avg monthly expenses</dt>
          <dd class="num">{{ money(stats.avgExpense) }}</dd>
        </div>
        <div>
          <dt>Avg discretionary</dt>
          <dd class="num">{{ money(stats.avgDiscretionary) }}</dd>
        </div>
        <div>
          <dt>Avg monthly net</dt>
          <dd class="num" :class="stats.avgNet >= 0 ? 'pos' : 'neg'">{{ signedMoney(stats.avgNet) }}</dd>
        </div>
        <div>
          <dt>{{ ui.year }} net so far</dt>
          <dd class="num" :class="stats.net >= 0 ? 'pos' : 'neg'">{{ signedMoney(stats.net) }}</dd>
          <dd class="sub muted">{{ money(stats.income) }} in, {{ money(stats.expense) }} out</dd>
        </div>
        <div>
          <dt>Savings rate</dt>
          <dd class="num">{{ pct(stats.rate) }}</dd>
          <dd class="sub muted">over {{ stats.months }} months</dd>
        </div>
      </dl>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Statistics, {{ ui.year }}</h2>
          <p class="muted">
            Over the {{ finishedCount }} finished {{ finishedCount === 1 ? 'month' : 'months' }} with entries. {{ openMonthNote }} Typical swing is how far a usual month lands from the average (standard deviation). Trend is the
            straight line that best fits the months, as a change per month.
          </p>
        </div>
      </div>
      <div class="table-scroll">
        <table class="stats-table">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Figure</span></th>
              <th scope="col">Average</th>
              <th scope="col">Median</th>
              <th scope="col">Lowest month</th>
              <th scope="col">Highest month</th>
              <th scope="col">Typical swing</th>
              <th scope="col">Trend</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in statRows" :key="row.label">
              <th scope="row">
                <i v-if="row.color" class="swatch tile-swatch" :style="{ background: row.color }" aria-hidden="true"></i>{{ row.label }}
              </th>
              <td class="num" :class="row.signed ? (row.summary.mean >= 0 ? 'pos' : 'neg') : ''">{{ row.signed ? signedMoney(row.summary.mean) : money(row.summary.mean) }}</td>
              <td class="num">{{ row.signed ? signedMoney(row.summary.median) : money(row.summary.median) }}</td>
              <td class="num">
                <template v-if="row.summary.min">{{ row.signed ? signedMoney(row.summary.min.value) : money(row.summary.min.value) }} <span class="muted">{{ MONTHS[row.summary.min.month] }}</span></template>
                <template v-else>—</template>
              </td>
              <td class="num">
                <template v-if="row.summary.max">{{ row.signed ? signedMoney(row.summary.max.value) : money(row.summary.max.value) }} <span class="muted">{{ MONTHS[row.summary.max.month] }}</span></template>
                <template v-else>—</template>
              </td>
              <td class="num">±{{ money(row.summary.stdDev) }}</td>
              <td class="num" :class="tone(row.slope, row.upIsGood)">{{ row.slope === null ? '—' : Math.abs(row.slope) < 0.5 ? 'Flat' : `${signedMoney(row.slope)}/mo` }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <template v-if="lastYear">
        <h3 class="compare-title">{{ lastYear.range }} {{ ui.year }} vs the same months of {{ lastYear.year }}</h3>
        <dl class="tiles compare">
          <div v-for="row in lastYear.rows" :key="row.label">
            <dt>{{ row.label }}</dt>
            <dd class="num">{{ row.label === 'Left over' ? signedMoney(row.now) : money(row.now) }}</dd>
            <dd class="sub" :class="tone(row.now - row.then, row.upIsGood)">
              {{ signedMoney(row.now - row.then) }}<template v-if="row.label !== 'Left over' && changeShare(row.now, row.then) !== null"> ({{ pct(Math.abs(changeShare(row.now, row.then)!)) }} {{ row.now >= row.then ? 'more' : 'less' }})</template>
            </dd>
          </div>
          <div v-if="lastYear.categories.length">
            <dt>Biggest move</dt>
            <dd class="num">{{ lastYear.categories[0].name }}</dd>
            <dd class="sub" :class="tone(lastYear.categories[0].change, false)">{{ signedMoney(lastYear.categories[0].change) }} spent</dd>
          </div>
        </dl>
      </template>
    </section>

    <div class="grid-2">
      <section class="panel span-2">
        <div class="panel-head">
          <div>
            <h2>Spending by category, {{ ui.year }}</h2>
            <p class="muted">Your five biggest categories this year; the rest are grouped as {{ stackedLegend.at(-1)?.name }}. Tap a bar to see what’s in it.</p>
          </div>
        </div>
        <div class="legend legend-top">
          <span v-for="legendItem in stackedLegend" :key="legendItem.name">
            <i class="swatch" :style="{ background: legendItem.rankIndex < 0 ? otherColor(isDark) : categorySeries(legendItem.rankIndex, isDark) }"></i>{{ legendItem.name }}
          </span>
          <span v-if="planTakeHome > 0"><i class="swatch line" style="background: var(--ink)"></i>Take-home pay</span>
        </div>
        <BaseChart :build="stacked" height="280px" :label="`Monthly spending by category for ${ui.year}`" />
        <p v-if="otherNames.length" class="hint muted">{{ stackedLegend.at(-1)?.name }} is {{ otherNames.join(', ') }}.</p>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>One category over time</h2>
            <p class="muted num">{{ money(trend.total) }} this year · {{ money(trend.average) }} a month on average</p>
          </div>
        </div>
        <div class="trend-controls">
          <SelectButton
            v-model="trendType"
            :options="[
              { label: 'Expense', value: 'expense' },
              { label: 'Income', value: 'income' }
            ]"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            size="small"
            aria-label="Category type"
          />
          <Select :model-value="trendName" :options="trendOptions" aria-label="Category" size="small" class="trend-select" @update:model-value="trendCat = $event" />
        </div>
        <BaseChart :build="trend.build" height="220px" :label="`${trendName} by month`" />
        <div class="legend">
          <span><i class="swatch" :style="{ background: trendType === 'expense' ? categoryColor(trendName, isDark) : 'var(--series-income)' }"></i>{{ trendName }}</span>
          <span><i class="swatch line" style="background: var(--ink-2)"></i>Monthly average</span>
          <span v-if="trend.plan > 0"><i class="swatch line" style="background: var(--ink)"></i>Expected {{ money(trend.plan) }} (your profile)</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>Year over year</h2>
            <p class="muted">Average month in each year you have data for</p>
          </div>
        </div>
        <BaseChart :build="yoy.build" height="220px" label="Average monthly income and expenses by year" />
        <div class="legend">
          <span><i class="swatch" style="background: var(--series-income)"></i>Avg monthly income</span>
          <span><i class="swatch" style="background: var(--series-expense)"></i>Avg monthly expenses</span>
        </div>
        <p v-if="yoy.count < 2" class="hint muted">Only {{ ui.year }} is loaded. Import your Cash Flow ’22 to ’25 workbooks from your profile’s Import &amp; export tab to compare years.</p>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>Left over each month</h2>
            <p class="muted">Income minus spending, with the share of income you kept.</p>
          </div>
        </div>
        <BaseChart :build="leftOverChart" height="220px" :label="`Money left over and savings rate by month for ${ui.year}`" />
        <div class="legend">
          <span><i class="swatch" style="background: var(--good)"></i>Left over</span>
          <span><i class="swatch" style="background: var(--bad)"></i>Overspent</span>
          <span><i class="swatch line" style="background: var(--ink-2)"></i>Savings rate (right axis)</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>Spending, smoothed</h2>
            <p class="muted">
              <template v-if="spendTrend !== null">
                Trending <span :class="tone(spendTrend, false)">{{ spendTrend >= 0 ? 'up' : 'down' }} {{ money(Math.abs(spendTrend)) }} a month</span> this year<template v-if="openMonthNote">, not counting {{ MONTHS_LONG[openMonth] }}</template>.
              </template>
              <template v-else>The trend line shows once there are three finished months.</template>
            </p>
          </div>
        </div>
        <BaseChart :build="spendingChart" height="220px" :label="`Monthly spending with a 3-month average for ${ui.year}`" />
        <div class="legend">
          <span><i class="swatch" style="background: var(--series-expense)"></i>Spending</span>
          <span><i class="swatch line" style="background: var(--ink)"></i>3-month average</span>
          <span v-if="spendTrend !== null"><i class="swatch line dashed"></i>Trend</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>Running total, {{ ui.year }}</h2>
            <p class="muted">Income and spending added up month by month. The gap between them is what you’ve kept.</p>
          </div>
        </div>
        <BaseChart :build="runningChart" height="300px" :label="`Income and spending so far in ${ui.year}`" />
        <div class="legend">
          <span><i class="swatch line" style="background: var(--series-income)"></i>Income so far</span>
          <span><i class="swatch line" style="background: var(--series-expense)"></i>Spending so far</span>
          <span v-if="lastYear"><i class="swatch line dashed"></i>{{ ui.year - 1 }} spending</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>{{ categoryView === 'change' && lastYear ? `Biggest changes vs ${ui.year - 1}` : `Where the money went, ${ui.year}` }}</h2>
            <p class="muted">
              <template v-if="categoryView === 'change' && lastYear">Spending by category, {{ lastYear.range === 'Full year' ? 'the full year' : lastYear.range }}, against the same months last year.</template>
              <template v-else>Each category’s share of this year’s spending<template v-if="share.more > 0">; the {{ share.more }} smallest are left off</template>.</template>
            </p>
          </div>
          <SelectButton v-if="lastYear" v-model="categoryView" :options="categoryViews" option-label="label" option-value="value" :allow-empty="false" size="small" aria-label="Category view" />
        </div>
        <template v-if="categoryView === 'change' && lastYear">
          <BaseChart v-if="changes.list.length" :build="changes.build" :height="changes.height" :label="`Change in spending by category against ${ui.year - 1}`" />
          <div class="legend">
            <span><i class="swatch" style="background: var(--good)"></i>Spent less</span>
            <span><i class="swatch" style="background: var(--bad)"></i>Spent more</span>
          </div>
        </template>
        <BaseChart v-else-if="share.list.length" :build="share.build" :height="share.height" :label="`Share of spending by category for ${ui.year}`" />
        <p v-if="!lastYear" class="hint muted">Import {{ ui.year - 1 }} from your profile’s Import &amp; export tab to see which categories moved since last year.</p>
      </section>

      <section class="panel span-2">
        <div class="panel-head">
          <div>
            <h2>{{ gridType === 'expense' ? 'Expenses' : 'Income' }} by month, {{ ui.year }}</h2>
            <p class="muted">Same layout as the sheet’s {{ gridType === 'expense' ? 'Expenses' : 'Income' }} tab. Tap a category to see its subcategories.</p>
          </div>
          <div class="grid-controls">
            <SelectButton
              v-model="gridType"
              :options="[
                { label: 'Expenses', value: 'expense' },
                { label: 'Income', value: 'income' }
              ]"
              option-label="label"
              option-value="value"
              :allow-empty="false"
              size="small"
              aria-label="Grid type"
            />
            <button type="button" class="link" @click="toggleAll">{{ allExpanded ? 'Collapse all' : 'Expand all' }}</button>
          </div>
        </div>
        <div class="table-scroll">
          <table class="sheet">
            <thead>
              <tr>
                <th scope="col" class="sticky">Category</th>
                <th v-for="mn in MONTHS" :key="mn" scope="col">{{ mn }}</th>
                <th scope="col">Total</th>
                <th scope="col">Average</th>
              </tr>
            </thead>
            <tbody v-for="c in grid.cats" :key="c.label">
              <tr class="cat-row" @click="expanded[c.label] = !expanded[c.label]">
                <th scope="row" class="sticky">
                  <i class="pi" :class="expanded[c.label] ? 'pi-chevron-down' : 'pi-chevron-right'" aria-hidden="true"></i>
                  {{ c.label }}
                </th>
                <td v-for="(v, i) in c.months" :key="i" class="num">{{ cell(v) }}</td>
                <td class="num strong">{{ money(c.total) }}</td>
                <td class="num strong">{{ money(c.avg) }}</td>
              </tr>
              <template v-if="expanded[c.label]">
                <tr v-for="s in c.subs" :key="s.label" class="sub-row">
                  <th scope="row" class="sticky">{{ s.label }}</th>
                  <td v-for="(v, i) in s.months" :key="i" class="num">{{ cell(v) }}</td>
                  <td class="num">{{ money(s.total) }}</td>
                  <td class="num">{{ money(s.avg) }}</td>
                </tr>
              </template>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" class="sticky">Monthly totals</th>
                <td v-for="(v, i) in grid.total.months" :key="i" class="num">{{ cell(v) }}</td>
                <td class="num">{{ money(grid.total.total) }}</td>
                <td class="num">{{ money(grid.total.avg) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* income and expense tiles carry their chart colors, like the Year over year legend */
.tile-swatch {
  display: inline-block;
  margin-right: 6px;
  vertical-align: 0;
}
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.page-head p {
  max-width: 60ch;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin: 0;
}
@media (min-width: 720px) {
  .tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (min-width: 1100px) {
  .tiles {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
.tiles dt {
  font-size: 0.8125rem;
  color: var(--ink-2);
}
.tiles dd {
  margin: 2px 0 0;
  font-size: 1.375rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.tiles dd.sub {
  font-size: 0.75rem;
  font-weight: 400;
  letter-spacing: 0;
}
.stats-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
  white-space: nowrap;
}
.stats-table th,
.stats-table td {
  padding: 8px 10px;
  text-align: right;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
}
/* the row name stays put while the numbers scroll sideways on a phone */
.stats-table th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  padding-left: 0;
  text-align: left;
  background: var(--panel);
}
.stats-table thead th {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--muted);
}
.stats-table tbody th {
  font-weight: 600;
}
.stats-table tbody tr:last-child th,
.stats-table tbody tr:last-child td {
  border-bottom: 0;
}
.stats-table .muted {
  font-size: 0.75rem;
}
.compare-title {
  margin: 18px 0 10px;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--ink-2);
}
@media (min-width: 1100px) {
  .tiles.compare {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.swatch.dashed {
  background: repeating-linear-gradient(90deg, var(--muted) 0 5px, transparent 5px 9px);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.legend-top {
  margin-bottom: 10px;
}
.trend-controls,
.grid-controls {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.trend-select {
  min-width: 0;
  flex: 1;
  max-width: 240px;
}
.legend {
  margin-top: 8px;
}
.hint {
  font-size: 0.8125rem;
  margin-top: 10px;
}
.link {
  border: 0;
  background: none;
  font: inherit;
  font-size: 0.8125rem;
  color: var(--accent);
  cursor: pointer;
}
.sheet {
  border-collapse: separate;
  border-spacing: 0;
  width: 100%;
  font-size: 0.8125rem;
  white-space: nowrap;
}
.sheet th,
.sheet td {
  padding: 7px 10px;
  text-align: right;
  border-bottom: 1px solid var(--line);
}
.sheet thead th {
  font-weight: 500;
  color: var(--muted);
  font-size: 0.75rem;
}
.sheet .sticky {
  position: sticky;
  left: 0;
  text-align: left;
  background: var(--panel);
  z-index: 1;
  min-width: 150px;
}
.cat-row {
  cursor: pointer;
}
.cat-row th {
  font-weight: 600;
}
.cat-row .pi {
  font-size: 0.65rem;
  color: var(--muted);
  margin-right: 4px;
}
.cat-row:hover th,
.cat-row:hover td {
  background: var(--accent-soft);
}
.cat-row:hover .sticky {
  background: color-mix(in srgb, var(--accent) 10%, var(--panel));
}
.sub-row th {
  font-weight: 400;
  padding-left: 28px;
  color: var(--ink-2);
}
.sub-row td {
  color: var(--ink-2);
}
.strong {
  font-weight: 600;
}
.sheet tfoot th,
.sheet tfoot td {
  font-weight: 600;
  border-bottom: 0;
  border-top: 2px solid var(--line);
}
</style>
