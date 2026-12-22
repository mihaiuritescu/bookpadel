<script setup lang="ts">
import type { Match, MatchPlayer } from '@bookpadel/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { bookingApi } from '@/api/bookings.ts';
import { matchApi } from '@/api/social.ts';
import PlayerActions from '@/components/social/PlayerActions.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { usePersonName } from '@/composables/usePersonName.ts';
import { useAction } from '@/composables/useAction.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ match: Match; canChange: boolean }>();
const emit = defineEmits<{ changed: [match: Match] }>();
const session = useSessionStore();
const { t } = useI18n();
const { pending, run } = useAction();
const { isDeleted, fullNameOf } = usePersonName();

const withStatus = (status: MatchPlayer['status']) => props.match.players.filter((entry) => entry.status === status);
const groups = computed(() =>
  (
    [
      { status: 'requested', title: t('match.requests') },
      { status: 'invited', title: t('match.invited') },
      { status: 'declined', title: t('match.declined') },
    ] as const
  )
    // My own invitation or request is shown above, with its buttons.
    .map((group) => ({ ...group, entries: withStatus(group.status).filter((entry) => entry.player?.id !== session.user?.id) }))
    .filter((group) => group.entries.length > 0),
);

const nameOf = (entry: MatchPlayer) =>
  entry.player ? fullNameOf(entry.player) : entry.guestName || t('match.guest');
function noteOf(entry: MatchPlayer) {
  const role = entry.isOrganiser ? t('match.organiser') : entry.player?.id === session.user?.id ? t('match.you') : null;
  const paid = entry.hasPaid && props.match.payment.mode === 'split' ? t('pay.paid') : null;
  return [role, paid].filter(Boolean).join(' · ') || undefined;
}

/** Players other than me get the block and report menu, also someone who looks suspended. */
const isOther = (entry: MatchPlayer) => entry.player !== null && entry.player.id !== session.user?.id;
/** Blocking takes them out of my own matches where they were only invited or asking. */
const reload = async () => emit('changed', await bookingApi.get(props.match.id));

const update = (action: () => Promise<Match>) => run(async () => emit('changed', await action()), t('match.updated'));

const asking = ref<MatchPlayer>();
const askOpen = ref(false);
function ask(entry: MatchPlayer) {
  asking.value = entry;
  askOpen.value = true;
}
async function removeAsked(entry: MatchPlayer) {
  await update(() => matchApi.remove(props.match.id, entry.id));
  askOpen.value = false;
}
</script>

<template>
  <div>
    <ul>
      <li v-for="entry in withStatus('joined')" :key="entry.id">
        <PlayerLine v-if="entry.player" :player="entry.player" :note="noteOf(entry)">
          <v-btn v-if="canChange && !entry.isOrganiser" variant="text" :aria-label="`${$t('match.remove')}: ${nameOf(entry)}`" @click="ask(entry)">
            {{ $t('match.remove') }}
          </v-btn>
          <PlayerActions v-if="isOther(entry)" :player-id="entry.player.id" :name="nameOf(entry)" :is-gone="isDeleted(entry.player)" @blocked="reload" />
        </PlayerLine>
        <div v-else class="flex items-center gap-3 py-2">
          <UserAvatar :user="{ firstName: entry.guestName ?? '', lastName: '', avatarUrl: null }" :size="44" />
          <span class="grow">
            <strong class="block wrap-anywhere">{{ nameOf(entry) }}</strong>
            <span class="text-sm text-muted">{{ $t('match.guest') }}</span>
          </span>
          <v-btn v-if="canChange" variant="text" :aria-label="`${$t('match.remove')}: ${nameOf(entry)}`" @click="ask(entry)">{{ $t('match.remove') }}</v-btn>
        </div>
      </li>
      <li v-for="spot in match.freeSpots" :key="-spot" class="flex items-center gap-3 py-2 text-muted">
        <span class="spot" aria-hidden="true" />
        {{ $t('match.free') }}
      </li>
    </ul>

    <section v-for="group in groups" :key="group.status" class="mt-5">
      <h3>{{ group.title }}</h3>
      <ul>
        <li v-for="entry in group.entries" :key="entry.id">
          <PlayerLine :player="entry.player">
            <template v-if="canChange && group.status === 'requested'">
              <v-btn color="primary" :disabled="pending || match.freeSpots === 0" :aria-label="`${$t('match.accept')}: ${nameOf(entry)}`" @click="update(() => matchApi.acceptRequest(match.id, entry.id))">
                {{ $t('match.accept') }}
              </v-btn>
              <v-btn variant="text" :disabled="pending" :aria-label="`${$t('match.decline')}: ${nameOf(entry)}`" @click="update(() => matchApi.remove(match.id, entry.id))">
                {{ $t('match.decline') }}
              </v-btn>
            </template>
            <v-btn v-else-if="canChange && group.status === 'invited'" variant="text" :disabled="pending" :aria-label="`${$t('match.takeBack')}: ${nameOf(entry)}`" @click="update(() => matchApi.remove(match.id, entry.id))">
              {{ $t('match.takeBack') }}
            </v-btn>
            <PlayerActions v-if="isOther(entry)" :player-id="entry.player!.id" :name="nameOf(entry)" @blocked="reload" />
          </PlayerLine>
        </li>
      </ul>
    </section>

    <v-dialog v-model="askOpen" max-width="420">
      <v-card v-if="asking" :title="$t('match.removeTitle', { name: nameOf(asking) })">
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="askOpen = false">{{ $t('common.cancel') }}</v-btn>
          <v-btn variant="flat" color="error" :loading="pending" @click="removeAsked(asking)">{{ $t('match.remove') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
h3 {
  color: var(--c-text-muted);
  font-size: 0.9375rem;
  font-weight: 650;
}
.spot {
  width: 44px;
  height: 44px;
  border: 2px dashed var(--c-line-strong);
  border-radius: 50%;
}
</style>
