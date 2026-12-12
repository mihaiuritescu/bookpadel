<script setup lang="ts">
import type { PlayerCard } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';
import { playerApi } from '@/api/social.ts';
import { useAction } from '@/composables/useAction.ts';

const props = defineProps<{ player: PlayerCard }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const { pending, run } = useAction();

async function change(action: 'befriend' | 'unfriend', done: string) {
  if (await run(() => playerApi[action](props.player.id), done)) emit('changed');
}
const label = (key: 'add' | 'accept' | 'decline' | 'cancel') =>
  `${t(`friends.${key}`)}: ${props.player.firstName} ${props.player.lastName}`;
</script>

<template>
  <v-btn v-if="player.relation === 'none'" variant="outlined" color="primary" :loading="pending" :aria-label="label('add')" @click="change('befriend', $t('friends.added'))">
    {{ $t('friends.add') }}
  </v-btn>
  <template v-else-if="player.relation === 'request_received'">
    <v-btn color="primary" :loading="pending" :aria-label="label('accept')" @click="change('befriend', $t('friends.accepted'))">{{ $t('match.accept') }}</v-btn>
    <v-btn variant="text" :disabled="pending" :aria-label="label('decline')" @click="change('unfriend', $t('friends.removed'))">{{ $t('match.decline') }}</v-btn>
  </template>
  <v-btn v-else-if="player.relation === 'request_sent'" variant="text" :loading="pending" :aria-label="label('cancel')" @click="change('unfriend', $t('friends.removed'))">
    {{ $t('friends.cancel') }}
  </v-btn>
</template>
