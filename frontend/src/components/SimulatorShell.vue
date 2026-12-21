<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import { SIMULATORS } from '../lib/simulators'

// The frame every simulator page sits in: a title with one line saying changes stay on the page,
// a "Reset to my numbers" bar that sticks to the bottom while anything is changed, and links
// between simulators once there's more than one.
const props = defineProps<{ id: string; changedCount: number }>()
const emit = defineEmits<{ reset: []; navigate: [id: string] }>()
const info = computed(() => SIMULATORS.find((simulator) => simulator.id === props.id)!)
</script>

<template>
  <div class="stack sim">
    <header class="sim-head">
      <div class="sim-title">
        <h1>{{ info.label }}</h1>
        <p class="muted">{{ info.blurb }} Starts from your real numbers; changes here never touch your profile.</p>
      </div>
      <nav v-if="SIMULATORS.length > 1" class="sim-switch" aria-label="Simulators">
        <button
          v-for="simulator in SIMULATORS"
          :key="simulator.id"
          type="button"
          :aria-current="simulator.id === id ? 'page' : undefined"
          @click="emit('navigate', simulator.id)"
        >
          <i :class="simulator.icon" aria-hidden="true"></i> {{ simulator.label }}
        </button>
      </nav>
    </header>

    <slot />

    <!-- Follows you down the page while anything is changed, so the way back is always in reach. -->
    <Transition name="reset-bar">
      <div v-if="changedCount" class="reset-bar" role="status">
        <span class="reset-count"><span class="dot" aria-hidden="true"></span>{{ changedCount }} changed</span>
        <Button label="Reset to my numbers" icon="pi pi-replay" size="small" rounded @click="emit('reset')" />
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.sim-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.sim-title .muted {
  font-size: 0.875rem;
}
.sim-switch {
  display: flex;
  gap: 4px;
  overflow-x: auto;
}
.sim-switch button {
  border: 1px dashed var(--line);
  background: none;
  color: var(--ink-2);
  border-radius: 999px;
  padding: 6px 12px;
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
  white-space: nowrap;
}
.sim-switch button[aria-current='page'] {
  border-style: solid;
  border-color: var(--accent);
  color: var(--ink);
}
.reset-bar {
  position: sticky;
  /* above the phone tab bar; the page's own bottom padding leaves room for it */
  bottom: calc(var(--nav-h) + 12px + env(safe-area-inset-bottom, 0px));
  z-index: 5;
  justify-self: center;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 6px 6px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel-2);
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.25);
  font-size: 0.8125rem;
  color: var(--ink-2);
}
.reset-count {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.reset-count .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
}
.reset-bar-enter-active,
.reset-bar-leave-active {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}
.reset-bar-enter-from,
.reset-bar-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
@media (min-width: 960px) {
  .reset-bar {
    bottom: 20px;
  }
}
</style>
