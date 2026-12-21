<script setup lang="ts">
// The month tabs from the sheet, as a strip: each month shows its net cash flow as a
// small bar above (saved) or below (overspent) a shared baseline.
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import Select from 'primevue/select'
import { ui } from '../store/ui'
import { monthTotals, yearsAvailable } from '../store/finance'
import { estimatedTotals } from '../store/estimates'
import { MONTHS, signedMoney } from '../lib/format'

// A month with estimates counted in (Cash flow's "Not entered yet") also gets `withEstimates`, its
// net including them: the bar shows the recorded net solid and the net with estimates as a dashed
// outline from the same baseline, and the figure under the month is the one with estimates.
const rows = computed(() =>
  monthTotals(ui.year).map((r) => {
    const estimated = estimatedTotals(r.ym)
    return { ...r, withEstimates: estimated.count ? r.net + estimated.net : null }
  })
)
// The bars share one scale across the whole zone, and the baseline sits wherever the
// data needs it: at the bottom when every month saved, in the middle when gains and
// losses are as big as each other. That way small months still read against a big one.
const ZONE = 84
const scale = computed(() => {
  const nets = rows.value.flatMap((r) => [...(r.count ? [r.net] : []), ...(r.withEstimates !== null ? [r.withEstimates] : [])])
  const up = Math.max(0, ...nets)
  const down = Math.max(0, ...nets.map((net) => -net))
  const span = Math.max(1, up + down)
  const usable = ZONE - 2 // a pixel of headroom above and below
  return { perDollar: usable / span, baseline: 1 + (up / span) * usable }
})
function monthTitle(r: (typeof rows.value)[number]): string {
  const name = MONTHS[r.month]
  if (r.withEstimates !== null) return `${name}: net ${signedMoney(r.withEstimates)} with estimates (${r.count ? signedMoney(r.net) : '$0'} entered so far)`
  return r.count ? `${name}: net ${signedMoney(r.net)}` : `${name}: no entries yet`
}
const barHeight = (net: number) => Math.max(3, Math.abs(net) * scale.value.perDollar)
const years = computed(() => {
  const ys = yearsAvailable()
  if (!ys.includes(ui.year)) ys.unshift(ui.year)
  return ys.map((y) => ({ label: String(y), value: y }))
})

const strip = ref<HTMLElement | null>(null)
function scrollToActive() {
  nextTick(() => {
    const el = strip.value?.querySelector('[aria-pressed="true"]')
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  })
}
onMounted(scrollToActive)
watch(() => [ui.month, ui.year], scrollToActive)
</script>

<template>
  <div class="month-strip">
    <Select v-model="ui.year" :options="years" option-label="label" option-value="value" class="year" aria-label="Year" size="small" />
    <div ref="strip" class="months" role="group" aria-label="Month">
      <button
        v-for="r in rows"
        :key="r.month"
        type="button"
        class="m"
        :class="{ empty: !r.count && r.withEstimates === null }"
        :aria-pressed="ui.month === r.month"
        :title="monthTitle(r)"
        @click="ui.month = r.month"
      >
        <span class="bar-zone" aria-hidden="true" :style="{ '--zone': `${ZONE}px`, '--base': `${scale.baseline}px` }">
          <span
            v-if="r.count"
            class="bar"
            :class="r.net >= 0 ? 'up' : 'down'"
            :style="{ height: `${barHeight(r.net)}px` }"
          ></span>
          <span
            v-if="r.withEstimates !== null"
            class="bar estimate"
            :class="r.withEstimates >= 0 ? 'up' : 'down'"
            :style="{ height: `${barHeight(r.withEstimates)}px` }"
          ></span>
        </span>
        <span class="label">{{ MONTHS[r.month] }}</span>
        <span v-if="r.withEstimates !== null" class="net num est" :class="r.withEstimates >= 0 ? 'up' : 'down'">{{ signedMoney(r.withEstimates) }}</span>
        <span v-else class="net num" :class="r.count ? (r.net >= 0 ? 'up' : 'down') : ''">{{ r.count ? signedMoney(r.net) : '—' }}</span>
        <span v-if="r.withEstimates !== null" class="est-mark">est.</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.month-strip {
  display: flex;
  align-items: stretch;
  gap: 8px;
  min-width: 0;
}
.year {
  flex: none;
  align-self: center;
  width: 108px;
}
/* The year sits on its own line above the month scroller, so the months get the full width. */
.month-strip {
  flex-direction: column;
  gap: 6px;
}
.year {
  align-self: flex-start;
}
.months {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  scroll-snap-type: x proximity;
  min-width: 0;
  flex: 1;
  padding: 2px;
}
.months::-webkit-scrollbar {
  display: none;
}
.m {
  flex: 1 0 58px;
  scroll-snap-align: center;
  display: grid;
  justify-items: center;
  gap: 2px;
  padding: 6px 4px 7px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  cursor: pointer;
}
.m:hover {
  background: var(--accent-soft);
}
.m[aria-pressed='true'] {
  background: var(--panel);
  border-color: var(--accent);
  color: var(--ink);
}
.bar-zone {
  position: relative;
  width: 100%;
  height: var(--zone);
}
.bar-zone::after {
  content: '';
  position: absolute;
  left: 22%;
  right: 22%;
  top: var(--base);
  height: 1px;
  background: var(--line);
}
.bar {
  position: absolute;
  left: 50%;
  width: 16px;
  margin-left: -8px;
  border-radius: 4px;
}
.bar.up {
  bottom: calc(var(--zone) - var(--base));
  background: var(--good);
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}
.bar.down {
  top: calc(var(--base) + 1px);
  background: var(--bad);
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}
/* Net with estimates: a dashed outline from the same baseline, a little wider than the solid
   recorded bar so it still shows where the two overlap. */
.bar.estimate {
  width: 20px;
  margin-left: -10px;
  background: transparent;
  border: 1.5px dashed var(--muted);
}
.bar.estimate.up {
  border-color: var(--good);
  border-bottom: 0;
}
.bar.estimate.down {
  border-color: var(--bad);
  border-top: 0;
}
.net.est {
  text-decoration: underline dashed;
  text-underline-offset: 3px;
}
.est-mark {
  margin-top: -2px;
  font-size: 0.625rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--muted);
}
.label {
  font-size: 0.8125rem;
  font-weight: 600;
}
.net {
  font-size: 0.6875rem;
  color: var(--muted);
}
.net.up {
  color: var(--good);
}
.net.down {
  color: var(--bad);
}
.m.empty .label {
  color: var(--muted);
  font-weight: 500;
}
</style>
