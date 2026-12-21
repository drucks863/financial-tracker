<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import SelectButton from 'primevue/selectbutton'
import InputText from 'primevue/inputtext'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import Button from 'primevue/button'
import MonthStrip from '../components/MonthStrip.vue'
import CategoryIcon from '../components/CategoryIcon.vue'
import { ui, selectedYm, openEntry } from '../store/ui'
import { state, categoriesOf, monthTotals } from '../store/finance'
import { money, money2, monthLabel, dayLabel, localIso, localYm } from '../lib/format'
import { isWageCategory, monthEstimates, shiftYm, type EstimateLine } from '../lib/estimates'
import type { Entry, EntryType } from '../types'

/** An entry in the list; estimates carry the line they stand in for. */
type ShownEntry = Entry & { estimate?: EstimateLine }
interface SubGroup {
  name: string
  total: number
  entries: ShownEntry[]
}
interface CatGroup {
  name: string
  total: number
  subs: Record<string, SubGroup>
}

const type = ref<EntryType>('expense')
const query = ref('')
const collapsed = reactive<Record<string, boolean>>({})

/* ---------- estimates: typical pay, rent and utilities not entered yet ---------- */
// Listed under the search bar for this month, the month before (often still being filled in)
// and later months. Tapping one counts it in the month, marked Estimate, until its real entries
// are in; then it drops out on its own. Which ones are counted in is kept per browser, never saved
// as entries.
const ESTIMATES_KEY = 'financial-tracker.cashflow-estimates'
function readIncluded(): Record<string, string[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(ESTIMATES_KEY) || '{}') as unknown
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, string[]>) : {}
  } catch {
    return {}
  }
}
const included = reactive<Record<string, string[]>>(readIncluded())
watch(
  included,
  () => {
    try {
      localStorage.setItem(ESTIMATES_KEY, JSON.stringify(included))
    } catch {
      /* storage blocked: the choice just won't stick */
    }
  },
  { deep: true }
)
const estimateLines = computed<EstimateLine[]>(() => {
  const ym = selectedYm.value
  if (ym < shiftYm(localYm(), -1)) return []
  const wageCategories = state.categories.filter((c) => c.type === 'income' && isWageCategory(c.name)).map((c) => c.name)
  // Essentials are rent and utilities (the sheet's definition).
  const billCategories = state.categories.filter((c) => c.type === 'expense' && c.essential).map((c) => c.name)
  return monthEstimates(state.entries, ym, wageCategories, billCategories)
})
const isIncluded = (line: EstimateLine) => (included[selectedYm.value] || []).includes(line.key)
const includedLines = computed(() => estimateLines.value.filter(isIncluded))
const notIncluded = computed(() => estimateLines.value.filter((line) => !isIncluded(line)))
function toggleEstimate(line: EstimateLine): void {
  const keys = included[selectedYm.value] || []
  included[selectedYm.value] = keys.includes(line.key) ? keys.filter((key) => key !== line.key) : [...keys, line.key]
}
function includeAll(): void {
  included[selectedYm.value] = estimateLines.value.map((line) => line.key)
}
const estimatedTotal = (entryType: EntryType) => includedLines.value.filter((line) => line.type === entryType).reduce((a, line) => a + line.amount, 0)
const estimateEntries = computed<ShownEntry[]>(() =>
  includedLines.value.map((line) => ({
    id: `estimate:${line.key}`,
    date: `${selectedYm.value}-01`,
    type: line.type,
    category: line.category,
    subcategory: line.subcategory,
    description: line.usualCount - line.enteredCount > 1 ? `${line.description} ×${line.usualCount - line.enteredCount}` : line.description,
    amount: line.amount,
    estimate: line
  }))
)
// Opens Add entry with the estimate filled in, to be corrected to the real amount.
function enterActual(line: EstimateLine): void {
  const today = localIso(new Date())
  const date = today.startsWith(selectedYm.value) ? today : `${selectedYm.value}-01`
  // An empty id makes the dialog add a new entry rather than edit one.
  openEntry({ id: '', date, type: line.type, category: line.category, subcategory: line.subcategory, description: line.description, amount: line.perEntry })
}
const openShown = (entry: ShownEntry) => (entry.estimate ? enterActual(entry.estimate) : openEntry(entry))

const totals = computed(() => monthTotals(ui.year)[ui.month])
const TYPES = computed<{ label: string; value: EntryType; total: number; estimated: boolean }[]>(() => [
  { label: 'Expenses', value: 'expense', total: totals.value.expense + estimatedTotal('expense'), estimated: estimatedTotal('expense') !== 0 },
  { label: 'Income', value: 'income', total: totals.value.income + estimatedTotal('income'), estimated: estimatedTotal('income') !== 0 }
])

// Category → subcategory → entries, in the category order from the sheet.
const groups = computed(() => {
  const ym = selectedYm.value
  const q = query.value.trim().toLowerCase()
  const list = [...state.entries, ...estimateEntries.value].filter(
    (e) =>
      e.type === type.value &&
      e.date.startsWith(ym) &&
      (!q || `${e.description} ${e.category} ${e.subcategory}`.toLowerCase().includes(q))
  )
  const order = categoriesOf(type.value).map((c) => c.name)
  const byCat: Record<string, CatGroup> = {}
  for (const e of list) {
    const c = (byCat[e.category] ??= { name: e.category, total: 0, subs: {} })
    c.total += e.amount
    const s = (c.subs[e.subcategory] ??= { name: e.subcategory, total: 0, entries: [] })
    s.total += e.amount
    s.entries.push(e)
  }
  const cats = Object.values(byCat).sort((a, b) => {
    const ia = order.indexOf(a.name)
    const ib = order.indexOf(b.name)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
  const catDef = (name: string) => categoriesOf(type.value).find((c) => c.name === name)
  return cats.map((c) => {
    const subOrder = catDef(c.name)?.subcategories || []
    return {
      ...c,
      essential: !!catDef(c.name)?.essential,
      subs: Object.values(c.subs)
        .sort((a, b) => subOrder.indexOf(a.name) - subOrder.indexOf(b.name))
        .map((s) => ({ ...s, entries: s.entries.sort((a, b) => b.amount - a.amount) }))
    }
  })
})

const shownTotal = computed(() => groups.value.reduce((a, g) => a + g.total, 0))
const shownEstimate = computed(() => estimateEntries.value.filter((e) => groups.value.some((g) => g.subs.some((s) => s.entries.includes(e)))).reduce((a, e) => a + e.amount, 0))
</script>

<template>
  <div class="stack">
    <header class="head">
      <div>
        <h1>Cash flow</h1>
        <p class="muted">Every entry for {{ monthLabel(selectedYm) }}, grouped the way your sheet groups them</p>
      </div>
      <Button class="add-top" label="Add entry" icon="pi pi-plus" @click="openEntry()" />
    </header>

    <MonthStrip />

    <div class="toolbar">
      <SelectButton v-model="type" :options="TYPES" option-value="value" :allow-empty="false" aria-label="Entry type" class="type-switch">
        <template #option="{ option }">
          <span class="opt">
            <span>{{ option.label }}</span>
            <small class="num">{{ money(option.total) }}{{ option.estimated ? ' est.' : '' }}</small>
          </span>
        </template>
      </SelectButton>
      <IconField class="search">
        <InputIcon class="pi pi-search" />
        <InputText id="cashflow-search" v-model="query" placeholder="Search this month" fluid />
      </IconField>
    </div>

    <section v-if="estimateLines.length" class="estimates" aria-labelledby="estimates-title">
      <div class="est-head">
        <h2 id="estimates-title">Not entered yet</h2>
        <Button v-if="notIncluded.length > 1" label="Add all" text size="small" @click="includeAll" />
      </div>
      <p class="muted est-note">Your typical pay and bills (median of recent months). Tap one to count it in as an estimate until the real entry is in.</p>
      <div class="est-chips">
        <button
          v-for="line in estimateLines"
          :key="line.key"
          type="button"
          class="est-chip"
          :aria-pressed="isIncluded(line)"
          :title="isIncluded(line) ? 'Counted in as an estimate. Tap to take it out' : 'Count it in as an estimate'"
          @click="toggleEstimate(line)"
        >
          <i class="pi" :class="isIncluded(line) ? 'pi-check' : 'pi-plus'" aria-hidden="true"></i>
          <span>{{ line.description }}</span>
          <span class="num" :class="{ pos: line.type === 'income' }">{{ line.type === 'income' ? '+' : '' }}{{ money(line.amount) }}</span>
        </button>
      </div>
    </section>

    <section v-if="groups.length" class="panel list-panel">
      <div class="list-head">
        <span class="muted">{{ groups.length }} categories</span>
        <span class="num">
          <span v-if="shownEstimate" class="est-tag" :title="`Includes ${money2(shownEstimate)} estimated`">Estimate</span>
          <span class="muted">Total</span> {{ money2(shownTotal) }}
        </span>
      </div>
      <div v-for="g in groups" :key="g.name" class="cat">
        <button type="button" class="cat-row" :aria-expanded="!collapsed[g.name]" @click="collapsed[g.name] = !collapsed[g.name]">
          <CategoryIcon :name="g.name" :type="type" />
          <span class="cat-name">
            {{ g.name }}
            <small v-if="g.essential" class="tag">Essential</small>
          </span>
          <span class="num cat-total">{{ money2(g.total) }}</span>
          <i class="pi" :class="collapsed[g.name] ? 'pi-chevron-down' : 'pi-chevron-up'" aria-hidden="true"></i>
        </button>
        <div v-if="!collapsed[g.name]" class="subs">
          <div v-for="s in g.subs" :key="s.name" class="sub">
            <div class="sub-row">
              <span>{{ s.name }}</span>
              <span class="num ink2">{{ money2(s.total) }}</span>
            </div>
            <ul class="entries">
              <li v-for="e in s.entries" :key="e.id">
                <button
                  type="button"
                  class="entry"
                  :class="{ estimated: e.estimate }"
                  :title="e.estimate ? 'Estimate. Tap to enter the real amount' : undefined"
                  @click="openShown(e)"
                >
                  <span class="desc">{{ e.description || s.name }}</span>
                  <span v-if="e.estimate" class="est-tag">Estimate</span>
                  <span v-else class="date muted">{{ dayLabel(e.date) }}</span>
                  <span class="num amt">{{ money2(e.amount) }}</span>
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section v-else class="panel empty-state">
      <h2>{{ query ? 'No matches' : `No ${type === 'expense' ? 'expenses' : type} for ${monthLabel(selectedYm)}` }}</h2>
      <p class="muted">{{ query ? 'Try a different search, or clear it.' : 'Add the first one and it will show up here.' }}</p>
      <Button v-if="!query" label="Add entry" icon="pi pi-plus" @click="openEntry()" />
      <Button v-else label="Clear search" text @click="query = ''" />
    </section>
    <Button class="fab" icon="pi pi-plus" rounded aria-label="Add entry" @click="openEntry()" />
  </div>
</template>

<style scoped>
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.add-top {
  display: none !important;
  flex: none;
}
.fab {
  position: fixed;
  right: calc(16px + env(safe-area-inset-right, 0px));
  bottom: calc(var(--nav-h) + 16px + env(safe-area-inset-bottom, 0px));
  z-index: 21;
  width: 56px !important;
  height: 56px !important;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--accent) 35%, transparent);
}
/* room so the last entry can scroll above the button */
.stack {
  padding-bottom: 72px;
}
@media (min-width: 960px) {
  .add-top {
    display: inline-flex !important;
  }
  .fab {
    display: none !important;
  }
  .stack {
    padding-bottom: 0;
  }
}
.toolbar {
  display: grid;
  gap: 10px;
}
@media (min-width: 720px) {
  .toolbar {
    grid-template-columns: auto minmax(0, 320px);
    justify-content: space-between;
    align-items: center;
  }
}
.type-switch {
  display: flex;
  width: 100%;
}
.type-switch :deep(.p-togglebutton) {
  flex: 1;
}
.opt {
  display: grid;
  line-height: 1.15;
  text-align: center;
}
.opt small {
  font-size: 0.7rem;
  opacity: 0.75;
}
.list-panel {
  padding: 0;
  overflow: hidden;
}
.list-head {
  display: flex;
  justify-content: space-between;
  padding: 12px 16px;
  font-size: 0.8125rem;
  border-bottom: 1px solid var(--line);
}
/* Each category is its own bordered card, so categories read as the top level and
   subcategories as labels inside them. */
.list-panel {
  display: grid;
  gap: 10px;
  padding: 0;
  border: 0;
  background: none;
}
.list-head {
  padding: 0 4px;
  border-bottom: 0;
}
.cat {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  overflow: hidden;
}
.cat-row[aria-expanded='true'] {
  border-bottom: 1px solid var(--line);
  margin-bottom: 10px;
}
.cat-row {
  width: 100%;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border: 0;
  background: var(--panel-2);
  font: inherit;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
}
.cat-row:hover {
  background: var(--accent-soft);
}
.cat-name {
  font-size: 1.0625rem;
  font-weight: 650;
}
.tag {
  margin-left: 6px;
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--ink-2);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 0 6px;
}
.cat-total {
  font-size: 1.0625rem;
  font-weight: 650;
}
.cat-row .pi {
  font-size: 0.75rem;
  color: var(--muted);
}
.subs {
  padding: 0 16px 12px 28px;
  display: grid;
  gap: 14px;
}
.sub-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--ink-2);
  padding: 4px 0 5px;
  border-bottom: 1px solid var(--line);
}
.sub-row .num {
  letter-spacing: 0;
  font-size: 0.8125rem;
}
/* Entries sit indented under their subcategory with a guide line, so the two never read as peers. */
.entries {
  list-style: none;
  margin: 4px 0 0 10px;
  padding: 0 0 0 10px;
  border-left: 1px solid var(--line);
}
.entry {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 12px;
  align-items: baseline;
  padding: 7px 4px;
  border: 0;
  border-radius: 6px;
  background: none;
  font: inherit;
  font-size: 0.875rem;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
}
.entry:hover {
  background: var(--accent-soft);
}
.desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.date {
  font-size: 0.75rem;
}
/* ---------- estimates ---------- */
/* Dashed, like the simulator inputs: a scratch number, never mistaken for a saved one. */
.estimates {
  display: grid;
  gap: 6px;
  padding: 12px 14px;
  border: 1px dashed color-mix(in srgb, var(--muted) 60%, transparent);
  border-radius: 12px;
}
.est-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
}
.est-head h2 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 650;
}
.est-note {
  margin: 0;
  font-size: 0.75rem;
}
.est-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
.est-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 12px;
  border: 1px dashed color-mix(in srgb, var(--muted) 70%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
}
.est-chip:hover {
  background: var(--accent-soft);
}
.est-chip[aria-pressed='true'] {
  background: var(--panel-2);
  border-color: var(--ink-2);
}
.est-chip .pi {
  font-size: 0.7rem;
  color: var(--muted);
}
.est-chip[aria-pressed='true'] .pi {
  color: var(--ink);
}
.est-tag {
  display: inline-flex;
  align-items: center;
  height: 18px;
  margin-right: 6px;
  padding: 0 6px;
  border: 1px dashed var(--muted);
  border-radius: 5px;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ink-2);
  white-space: nowrap;
  align-self: center;
}
.entry.estimated {
  outline: 1px dashed color-mix(in srgb, var(--muted) 60%, transparent);
  outline-offset: -1px;
}
.entry.estimated .amt {
  color: var(--ink-2);
}
.empty-state {
  display: grid;
  gap: 8px;
  justify-items: start;
  padding: 24px 16px;
}
</style>
