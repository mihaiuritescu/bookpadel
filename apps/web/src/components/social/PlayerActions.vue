<script setup lang="ts">
import { mdiDotsHorizontal } from '@mdi/js';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { playerApi } from '@/api/social.ts';
import { useAction } from '@/composables/useAction.ts';
import ReportDialog from './ReportDialog.vue';

/**
 * Block and report, wherever another player appears. Both work for anyone, also for someone who
 * looks suspended, so the menu itself never tells whether that person blocked you.
 */
const props = defineProps<{
  playerId: string;
  /** Tells the menus apart where there are several. */
  name?: string;
  /** Deleted their account: only a report still makes sense. */
  isGone?: boolean;
}>();
const emit = defineEmits<{ blocked: [] }>();
const { t } = useI18n();
const { pending, run } = useAction();

const dialog = ref<'block' | 'report' | null>(null);
const dialogOpen = computed({
  get: () => dialog.value !== null,
  set: (open) => {
    if (!open) dialog.value = null;
  },
});
const label = computed(() => (props.name ? `${t('player.more')}: ${props.name}` : t('player.more')));

async function block() {
  const done = await run(() => playerApi.block(props.playerId), t('player.blocked'));
  dialog.value = null;
  if (done) emit('blocked');
}
</script>

<template>
  <!-- One element, so that a class given to it lands somewhere. -->
  <div class="inline-flex">
    <v-menu>
      <template #activator="{ props: menu }">
        <v-btn v-bind="menu" :icon="mdiDotsHorizontal" variant="text" :aria-label="label" />
      </template>
      <v-list>
        <slot />
        <v-list-item v-if="!isGone" :title="$t('player.block')" @click="dialog = 'block'" />
        <v-list-item :title="$t('player.report')" @click="dialog = 'report'" />
      </v-list>
    </v-menu>
    <v-dialog v-model="dialogOpen" max-width="480" scrollable>
      <ReportDialog v-if="dialog === 'report'" :player-id="playerId" @close="dialog = null" />
      <v-card v-else-if="dialog === 'block'" :title="$t('player.blockTitle')" :text="$t('player.blockText')">
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = null">{{ $t('common.cancel') }}</v-btn>
          <v-btn variant="flat" color="error" :loading="pending" @click="block">{{ $t('player.block') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
