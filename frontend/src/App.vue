<script setup lang="ts">
import { computed, onMounted, ref, watch, type Component } from 'vue'
import Toast from 'primevue/toast'
import Button from 'primevue/button'
import EntryDialog from './components/EntryDialog.vue'
import OverviewView from './views/OverviewView.vue'
import CashFlowView from './views/CashFlowView.vue'
import TrendsView from './views/TrendsView.vue'
import NetWorthView from './views/NetWorthView.vue'
import PlanView from './views/PlanView.vue'
import RetirementView from './views/RetirementView.vue'
import MortgageView from './views/MortgageView.vue'
import { state } from './store/finance'
import { sync } from './lib/api'
import { ui, isProfileTab } from './store/ui'
import { SIMULATORS, isSimulator } from './lib/simulators'

// Pages showing your real data come first in the nav; the simulator pages (what-if pages, listed
// in lib/simulators.ts) sit in their own section below, so it's clear which numbers are real.
type Section = 'real' | 'plan' | 'hidden'
const SIMULATOR_VIEWS: Record<string, Component> = { retirement: RetirementView, mortgage: MortgageView }
const VIEWS: { id: string; label: string; icon: string; component: Component; section: Section }[] = [
  { id: 'overview', label: 'Overview', icon: 'pi pi-home', component: OverviewView, section: 'real' },
  { id: 'cashflow', label: 'Cash flow', icon: 'pi pi-list', component: CashFlowView, section: 'real' },
  { id: 'networth', label: 'Net worth', icon: 'pi pi-chart-line', component: NetWorthView, section: 'real' },
  { id: 'trends', label: 'Trends', icon: 'pi pi-chart-bar', component: TrendsView, section: 'real' },
  ...SIMULATORS.map((simulator) => ({ ...simulator, component: SIMULATOR_VIEWS[simulator.id], section: 'plan' as const })),
  // opened from the avatar, not listed in the nav
  { id: 'plan', label: 'Financial profile', icon: 'pi pi-calculator', component: PlanView, section: 'hidden' }
]

// after a failed save, reloading shows what the server actually has
const reload = () => location.reload()

const NAV = VIEWS.filter((v) => v.section === 'real')
const PLAN_NAV = VIEWS.filter((v) => v.section === 'plan')
const onPlanPage = computed(() => isSimulator(current.value))
const me = computed(() => {
  // with Google sign-in, the Google name and photo; otherwise the name typed on the profile
  const name = (sync.profile?.name || state.plan?.name || '').trim()
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return { name, initials, pictureUrl: sync.profile?.pictureUrl || null }
})

const current = ref('overview')
const view = computed(() => VIEWS.find((v) => v.id === current.value) || VIEWS[0])

// Phones: a More tab opens a small menu with the calculators and the financial profile.
const moreOpen = ref(false)
const inMore = computed(() => onPlanPage.value || current.value === 'plan')
function pick(id: string): void {
  moreOpen.value = false
  go(id)
}
watch(current, () => (moreOpen.value = false))

// Routes are view ids; the profile also takes a tab ("plan/categories").
// "#data" is the old Data page, now the profile's Import & export tab.
function route(h: string): boolean {
  if (h === 'data') h = 'plan/files'
  const [id, tab] = h.split('/')
  if (!VIEWS.some((v) => v.id === id)) return false
  current.value = id
  if (id === 'plan') ui.profileTab = tab && isProfileTab(tab) ? tab : 'plan'
  return true
}

function go(h: string): void {
  if (!route(h)) return
  const hash = current.value === 'plan' && ui.profileTab !== 'plan' ? `plan/${ui.profileTab}` : current.value
  try {
    history.replaceState(null, '', `#${hash}`)
  } catch {
    /* sandboxed */
  }
  window.scrollTo({ top: 0 })
}

function fromHash() {
  route(location.hash.slice(1))
}
onMounted(() => {
  fromHash()
  window.addEventListener('hashchange', fromHash)
})
</script>

<template>
  <div class="shell">
    <nav class="rail" aria-label="Main">
      <div class="brand">
        <!-- same mark as the app icon (public/favicon.svg) -->
        <svg class="brand-mark" viewBox="0 0 512 512" aria-hidden="true">
          <rect width="512" height="512" rx="104" fill="#131312" />
          <polyline points="88,372 200,262 276,318 392,170" fill="none" stroke="#d6d5d0" stroke-width="64" stroke-linecap="round" stroke-linejoin="round" />
          <circle cx="398" cy="150" r="62" fill="#5fbf8f" />
        </svg>
        <span class="brand-name">Financial Tracker</span>
      </div>
      <button
        v-for="v in NAV"
        :key="v.id"
        type="button"
        class="nav-item"
        :aria-label="v.label"
        :aria-current="current === v.id ? 'page' : undefined"
        @click="go(v.id)"
      >
        <i :class="v.icon" aria-hidden="true"></i>
        <span class="full">{{ v.label }}</span>
      </button>
      <div class="nav-section" aria-hidden="true"></div>
      <button
        v-for="v in PLAN_NAV"
        :key="v.id"
        type="button"
        class="nav-item sim-item"
        :aria-label="v.label"
        :aria-current="current === v.id ? 'page' : undefined"
        @click="go(v.id)"
      >
        <i :class="v.icon" aria-hidden="true"></i>
        <span class="full">{{ v.label }}</span>
      </button>
      <button
        type="button"
        class="nav-item plan-tab"
        aria-label="More: calculators and financial profile"
        aria-haspopup="menu"
        :aria-expanded="moreOpen"
        :aria-current="inMore ? 'page' : undefined"
        @click="moreOpen = !moreOpen"
      >
        <i class="pi pi-ellipsis-h" aria-hidden="true"></i>
        <span class="full">More</span>
      </button>
      <button type="button" class="me" :aria-current="current === 'plan' ? 'page' : undefined" :aria-label="`${me.name || 'You'}: financial profile`" @click="go('plan')">
        <span class="avatar" aria-hidden="true">
          <img v-if="me.pictureUrl" :src="me.pictureUrl" alt="" referrerpolicy="no-referrer" />
          <template v-else-if="me.initials">{{ me.initials }}</template>
          <i v-else class="pi pi-user"></i>
        </span>
        <span class="me-text">
          <span class="me-name">{{ me.name || 'You' }}</span>
          <span class="me-sub">Financial profile</span>
        </span>
      </button>
    </nav>

    <main class="main">
      <div v-if="sync.error" class="sync-error" role="alert">
        <i class="pi pi-cloud" aria-hidden="true"></i>
        <p>
          <strong>Your last change wasn't saved.</strong>
          <span class="why">{{ sync.error }}</span>
        </p>
        <Button label="Reload" size="small" severity="secondary" @click="reload" />
      </div>
      <component :is="view.component" @navigate="go" />
    </main>

    <!-- Phones: the More tab's menu, above the tab bar -->
    <Transition name="more">
      <div v-if="moreOpen" class="more-backdrop" @click="moreOpen = false">
        <div class="more-sheet" role="menu" aria-label="More" @click.stop>
          <p class="more-label">Calculators</p>
          <button
            v-for="v in PLAN_NAV"
            :key="v.id"
            type="button"
            role="menuitem"
            class="more-item sim"
            :aria-current="current === v.id ? 'page' : undefined"
            @click="pick(v.id)"
          >
            <i :class="v.icon" aria-hidden="true"></i>
            <span>{{ v.label }}</span>
          </button>
          <button type="button" role="menuitem" class="more-item profile" :aria-current="current === 'plan' ? 'page' : undefined" @click="pick('plan')">
            <span class="avatar" aria-hidden="true">
              <img v-if="me.pictureUrl" :src="me.pictureUrl" alt="" referrerpolicy="no-referrer" />
              <template v-else-if="me.initials">{{ me.initials }}</template>
              <i v-else class="pi pi-user"></i>
            </span>
            <span class="me-text">
              <span>{{ me.name || 'You' }}</span>
              <small>Financial profile</small>
            </span>
          </button>
        </div>
      </div>
    </Transition>

    <EntryDialog />
    <Toast position="top-center" />
  </div>
</template>

<style scoped>
.shell {
  min-height: 100%;
}
.main {
  max-width: 1180px;
  margin: 0 auto;
  padding-left: max(16px, env(safe-area-inset-left, 0px));
  padding-right: max(16px, env(safe-area-inset-right, 0px));
  padding-block: 16px calc(var(--nav-h) + 24px + env(safe-area-inset-bottom, 0px));
}

.sync-error {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 16px;
  padding: 10px 10px 10px 14px;
  border-radius: 10px;
  background: var(--bad-soft);
  border: 1px solid color-mix(in srgb, var(--bad) 40%, transparent);
  color: var(--ink);
  font-size: 0.8125rem;
  line-height: 1.4;
}
.sync-error > .pi {
  color: var(--bad);
  font-size: 1rem;
}
.sync-error p {
  flex: 1;
  min-width: 0;
  margin: 0;
}
.sync-error strong {
  display: block;
  font-weight: 600;
}
.sync-error .why {
  color: var(--ink-2);
  overflow-wrap: anywhere;
}
/* Mobile: bottom tab bar */
.rail {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  justify-content: space-around;
  background: var(--panel);
  border-top: 1px solid var(--line);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  padding-left: max(4px, env(safe-area-inset-left, 0px));
  padding-right: max(4px, env(safe-area-inset-right, 0px));
}
.brand {
  display: none;
}
.nav-item {
  flex: 1;
  display: grid;
  justify-items: center;
  gap: 3px;
  height: var(--nav-h);
  align-content: center;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: 0.6875rem;
  font-weight: 500;
  cursor: pointer;
}
.nav-item .pi {
  display: grid;
  place-items: center;
  height: 24px;
  font-size: 1.15rem;
}
.nav-item[aria-current='page'] {
  color: var(--accent);
}
.nav-item[aria-current='page'] .pi {
  color: var(--brand);
}
/* Simulators: on phones they're in the More tab's menu; on desktop they're listed under a dashed divider. */
.nav-section {
  display: none;
}
.more-backdrop {
  position: fixed;
  inset: 0;
  z-index: 19;
  background: rgb(0 0 0 / 0.35);
}
.more-sheet {
  position: absolute;
  right: max(8px, env(safe-area-inset-right, 0px));
  bottom: calc(var(--nav-h) + 8px + env(safe-area-inset-bottom, 0px));
  width: min(260px, calc(100vw - 16px));
  display: grid;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--panel);
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.35);
}
.more-label {
  margin: 2px 8px 4px;
  font-size: 0.75rem;
  color: var(--muted);
}
.more-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--ink);
  font: inherit;
  font-size: 0.9375rem;
  text-align: left;
  cursor: pointer;
}
.more-item .pi {
  width: 18px;
  text-align: center;
  color: var(--ink-2);
}
/* what-if pages: dashed, like their nav items on desktop */
.more-item.sim[aria-current='page'] {
  outline: 1px dashed var(--muted);
  outline-offset: -1px;
}
.more-item.sim[aria-current='page'] .pi {
  color: var(--brand);
}
.more-item.profile {
  margin-top: 6px;
  padding-top: 8px;
  padding-bottom: 6px;
  border-top: 1px solid var(--line);
  border-radius: 0 0 10px 10px;
}
.more-item.profile[aria-current='page'] {
  background: var(--panel-2);
}
.more-item .me-text {
  display: grid;
}
.more-item small {
  font-size: 0.75rem;
  color: var(--muted);
}
.more-enter-active,
.more-leave-active {
  transition: opacity 0.12s ease;
}
.more-enter-from,
.more-leave-to {
  opacity: 0;
}
.sim-item {
  display: none;
}

/* Avatar: opens the financial profile. In the More menu on phones, the bottom-left corner of the rail on desktop. */
.me {
  flex: 1;
  display: none;
  justify-items: center;
  align-content: center;
  gap: 3px;
  height: var(--nav-h);
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: 0.6875rem;
  font-weight: 500;
  cursor: pointer;
}
.avatar {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--panel-2);
  border: 1px solid var(--line);
  color: var(--ink);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  overflow: hidden;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar .pi {
  font-size: 0.7rem;
}
.me[aria-current='page'] {
  color: var(--accent);
}
.me[aria-current='page'] .avatar {
  border-color: var(--accent);
}
.me-sub {
  display: none;
}
.nav-item {
  white-space: nowrap;
}
/* Desktop: narrow left rail with icon + label rows. The Data screen sits at the bottom like settings. */
@media (min-width: 960px) {
  .shell {
    display: grid;
    grid-template-columns: 208px minmax(0, 1fr);
  }
  .rail {
    position: sticky;
    top: 0;
    height: 100vh;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 2px;
    border-top: 0;
    border-right: 1px solid var(--line);
    padding: 16px 12px 22px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 6px 14px;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--line);
    font-weight: 600;
    font-size: 0.9375rem;
    order: -2;
  }
  .brand-mark {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 7px;
    /* the tile matches the dark sidebar, so a hairline keeps its edge visible */
    box-shadow: 0 0 0 1px var(--line);
  }
  .nav-item {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 0 12px;
    border-radius: 10px;
    border: 0;
    background: none;
    color: var(--ink-2);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .nav-item .pi {
    font-size: 1rem;
    width: 18px;
    text-align: center;
  }
  .nav-item:hover {
    background: var(--panel-2);
    color: var(--ink);
  }
  .nav-item[aria-current='page'] {
    background: var(--panel-2);
    color: var(--ink);
    font-weight: 600;
  }
  .nav-item[aria-current='page'] .pi {
    color: var(--brand);
  }
  .nav-section {
    display: flex;
    align-items: baseline;
    gap: 6px;
    align-self: stretch;
    width: auto;
    height: auto;
    border-left: 0;
    border-top: 1px dashed var(--line);
    margin: 12px 0 4px;
    padding: 0;
  }
  .sim-item {
    display: flex;
  }
  /* what-if pages: a dashed outline on the open one instead of a solid fill */
  .sim-item[aria-current='page'] {
    background: none;
    box-shadow: inset 0 0 0 1px var(--line);
    outline: 1px dashed var(--muted);
    outline-offset: -1px;
  }
  .plan-tab,
  .more-backdrop {
    display: none;
  }
  .me {
    flex: none;
    display: flex;
    align-items: center;
    justify-items: start;
    gap: 10px;
    height: auto;
    margin-top: auto;
    padding: 14px 8px 10px;
    border-top: 1px solid var(--line);
    border-radius: 0;
    text-align: left;
    color: var(--ink);
    font-size: 0.875rem;
  }
  .me:hover .avatar {
    border-color: var(--muted);
  }
  .avatar {
    width: 34px;
    height: 34px;
    font-size: 0.8125rem;
  }
  .me-text {
    display: grid;
    min-width: 0;
  }
  .me-name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .me-sub {
    display: block;
    font-size: 0.75rem;
    color: var(--muted);
    font-weight: 400;
  }
  .me[aria-current='page'] .me-sub {
    color: var(--accent);
  }
  .main {
    max-width: 1320px;
    padding-block: 24px 48px;
    padding-left: 28px;
    padding-right: 28px;
    width: 100%;
  }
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
