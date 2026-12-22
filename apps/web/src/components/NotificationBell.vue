<script setup lang="ts">
import { mdiBellOutline, mdiClose } from '@mdi/js';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import NotificationList from '@/components/NotificationList.vue';
import { usePhone } from '@/composables/usePhone.ts';
import { useLive } from '@/composables/useLive.ts';
import { useAlertsStore } from '@/stores/alerts.ts';
import { useLiveStore } from '@/stores/live.ts';

/** A dropdown under the bell on larger screens, a full-screen panel on phones. */
const { t } = useI18n();
const live = useLiveStore();
const route = useRoute();
const isPhone = usePhone();
const open = ref(false);
/** Both the dropdown and the panel open from the bell themselves; it has no click handler of its own. */
const bell = ref<HTMLButtonElement>();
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
  <button ref="bell" type="button" class="bell" :aria-label="label" aria-haspopup="dialog" :aria-expanded="open">
    <span class="relative" :class="{ ringing: isRinging }">
      <v-icon :icon="mdiBellOutline" size="26" />
      <span v-if="count > 0" class="badge">{{ count > 99 ? '99+' : count }}</span>
    </span>
  </button>

  <v-dialog v-if="isPhone" v-model="open" :activator="bell" fullscreen transition="dialog-bottom-transition" :aria-label="$t('nav.notifications')">
    <div class="phone-panel">
      <div class="panel-head">
        <h2 class="text-xl">{{ $t('nav.notifications') }}</h2>
        <v-btn :icon="mdiClose" variant="text" :aria-label="$t('common.close')" @click="open = false" />
      </div>
      <div class="grow overflow-y-auto">
        <NotificationList @navigate="open = false" />
      </div>
    </div>
  </v-dialog>
  <v-menu v-else v-model="open" :activator="bell" location="bottom end" offset="8" :close-on-content-click="false">
    <v-card class="dropdown" :aria-label="$t('nav.notifications')" role="dialog">
      <h2 class="panel-head text-lg">{{ $t('nav.notifications') }}</h2>
      <div class="overflow-y-auto">
        <NotificationList @navigate="open = false" />
      </div>
    </v-card>
  </v-menu>
</template>

<style scoped>
.bell {
  display: inline-flex;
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
  justify-content: space-between;
  min-height: 56px;
  padding: 8px 8px 8px 16px;
  border-bottom: 1px solid var(--c-line);
}
.dropdown {
  display: flex;
  flex-direction: column;
  width: min(400px, calc(100vw - 32px));
  max-height: min(560px, calc(100dvh - 96px));
}
.dropdown .panel-head {
  padding-right: 16px;
}
.phone-panel {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: var(--c-surface);
}
</style>
