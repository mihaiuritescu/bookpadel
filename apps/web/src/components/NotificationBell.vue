<script setup lang="ts">
import { mdiBellOutline } from '@mdi/js';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import HeaderMenu from '@/components/HeaderMenu.vue';
import NotificationList from '@/components/NotificationList.vue';
import { usePhone } from '@/composables/usePhone.ts';
import { useLive } from '@/composables/useLive.ts';
import { useAlertsStore } from '@/stores/alerts.ts';
import { useLiveStore } from '@/stores/live.ts';

/** The bell's menu: a dropdown under it on larger screens, a sheet on phones, like every menu in the header. */
const { t } = useI18n();
const live = useLiveStore();
const route = useRoute();
const isPhone = usePhone();
const open = ref(false);
const alerts = useAlertsStore();
watch(open, (value) => (alerts.isBellOpen = value));

// A short ring for something that just arrived, so that the eye finds the bell.
const isRinging = ref(false);
let ringTimer: ReturnType<typeof setTimeout> | undefined;
useLive('notification', () => {
  isRinging.value = true;
  clearTimeout(ringTimer);
  ringTimer = setTimeout(() => (isRinging.value = false), 1800);
});

const count = computed(() => live.counts.notifications);
const label = computed(() =>
  count.value > 0 ? t('nav.unread', { label: t('nav.notifications'), n: count.value }) : t('nav.notifications'),
);
// Following a link, or the back button, closes it.
watch(() => route.fullPath, () => (open.value = false));
</script>

<template>
  <HeaderMenu v-model="open" :title="$t('nav.notifications')" :width="400">
    <template #activator="{ props }">
      <button v-bind="props" type="button" class="bell" :aria-label="label">
        <span class="relative" :class="{ ringing: isRinging }">
          <v-icon :icon="mdiBellOutline" size="26" />
          <span v-if="count > 0" class="badge">{{ count > 99 ? '99+' : count }}</span>
        </span>
      </button>
    </template>
    <!-- On a phone the sheet has the title already. -->
    <h2 v-if="!isPhone" class="panel-head text-lg">{{ $t('nav.notifications') }}</h2>
    <NotificationList @navigate="open = false" />
  </HeaderMenu>
</template>

<style scoped>
.bell {
  display: inline-flex;
  transition: transform var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease);
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-sm);
  color: var(--c-text);
  cursor: pointer;
}
.bell:hover,
.bell[aria-expanded='true'] {
  color: var(--c-accent);
}
.bell:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -2px;
}
.ringing {
  animation: ring 0.9s ease-in-out 2;
  transform-origin: 50% 10%;
}
@keyframes ring {
  0%, 100% { transform: rotate(0); }
  15% { transform: rotate(14deg); }
  30% { transform: rotate(-12deg); }
  45% { transform: rotate(9deg); }
  60% { transform: rotate(-6deg); }
  75% { transform: rotate(3deg); }
}
@media (prefers-reduced-motion: reduce) {
  .ringing {
    animation: none;
  }
}
.panel-head {
  display: flex;
  align-items: center;
  min-height: 56px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--c-line);
}
</style>
