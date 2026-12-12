<script setup lang="ts">
import { nameSchema, type Match, type PlayerCard } from '@bookpadel/shared';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { matchApi, playerApi } from '@/api/social.ts';
import LoadStatus from '@/components/LoadStatus.vue';
import PlayerLine from '@/components/social/PlayerLine.vue';
import { useAction } from '@/composables/useAction.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ match: Match }>();
const emit = defineEmits<{ close: []; changed: [match: Match] }>();
const { t } = useI18n();
const { day, playing } = useFormat();
const { fieldErrorText } = useErrorText();
const { pending, run } = useAction();

const query = ref('');
const friends = ref<PlayerCard[]>();
const results = ref<PlayerCard[]>();
const searching = ref(false);
playerApi
  .friends()
  .then((data) => {
    friends.value = data.friends;
  })
  .catch(() => {
    friends.value = [];
  });

let timer: ReturnType<typeof setTimeout>;
let latest = 0;
const isSearch = computed(() => query.value.trim().length >= 2);
watch(query, () => {
  clearTimeout(timer);
  const mine = ++latest;
  searching.value = isSearch.value;
  if (!isSearch.value) {
    results.value = undefined;
    return;
  }
  timer = setTimeout(async () => {
    const found = await playerApi.search(query.value.trim()).catch(() => []);
    if (mine !== latest) return;
    results.value = found;
    searching.value = false;
  }, 300);
});
const shown = computed(() => (isSearch.value ? results.value : friends.value));
const statusOf = (id: string) => props.match.players.find((entry) => entry.player?.id === id)?.status;

const change = (action: () => Promise<Match>, done: string) => run(async () => emit('changed', await action()), done);

const guest = ref('');
const guestError = ref('');
async function addGuest() {
  const name = nameSchema.safeParse(guest.value);
  guestError.value = name.success ? '' : fieldErrorText(name.error.issues[0]!.message);
  if (name.success && (await change(() => matchApi.addGuest(props.match.id, name.data), t('invite.guestAdded')))) {
    guest.value = '';
  }
}

const link = computed(() => props.match.inviteToken && `${location.origin}/join/${props.match.inviteToken}`);
const setLink = (on: boolean) => change(() => matchApi.setLink(props.match.id, on), t(on ? 'invite.ready' : 'invite.disabled'));
const copy = (url: string) => run(() => navigator.clipboard.writeText(url), t('invite.copied'));
const canShare = 'share' in navigator;
function share(url: string) {
  const { club, date, start, duration } = props.match;
  const text = t('invite.shareText', { club: club.name, when: `${day(date)}, ${playing(start, duration)}` });
  // Rejects when people close the sheet without choosing anything.
  navigator.share({ text, url }).catch(() => {});
}
</script>

<template>
  <v-card :title="$t('invite.title')">
    <v-card-text class="pt-3!">
      <v-text-field v-model="query" :label="$t('invite.search')" type="search" autofocus hide-details />
      <h3 class="mt-4">{{ isSearch ? $t('match.players') : $t('invite.friends') }}</h3>
      <!-- A fixed height, so the rest of the dialog does not jump with every letter. -->
      <div class="people" :class="{ stale: searching && results }" :aria-busy="searching" tabindex="0">
        <LoadStatus :busy="searching || !friends" />
        <template v-if="!shown"><PlayerLine v-for="row in 3" :key="row" :player="null" /></template>
        <p v-else-if="shown.length === 0" class="pt-3 text-muted">{{ $t(isSearch ? 'invite.noResults' : 'invite.noFriends') }}</p>
        <template v-else>
          <PlayerLine v-for="player in shown" :key="player.id" :player="player">
            <span v-if="statusOf(player.id) === 'joined'" class="px-3 text-sm font-semibold text-muted">{{ $t('invite.inMatch') }}</span>
            <span v-else-if="statusOf(player.id) === 'invited'" class="px-3 text-sm font-semibold text-muted">{{ $t('invite.invited') }}</span>
            <v-btn
              v-else
              variant="outlined"
              color="primary"
              :disabled="pending"
              :aria-label="$t('invite.inviteName', { name: `${player.firstName} ${player.lastName}` })"
              @click="change(() => matchApi.invite(match.id, [player.id]), $t('invite.sent'))"
            >
              {{ $t('invite.invite') }}
            </v-btn>
          </PlayerLine>
        </template>
      </div>

      <section>
        <h3>{{ $t('invite.linkTitle') }}</h3>
        <p class="text-sm text-muted">{{ $t('invite.linkHint') }}</p>
        <template v-if="link">
          <input :value="link" readonly class="number-input mt-2 w-full" :aria-label="$t('invite.linkTitle')" />
          <div class="mt-2 flex flex-wrap gap-2">
            <v-btn v-if="canShare" color="primary" @click="share(link)">{{ $t('invite.share') }}</v-btn>
            <v-btn variant="outlined" color="primary" :disabled="pending" @click="copy(link)">{{ $t('invite.copy') }}</v-btn>
            <v-btn variant="text" :disabled="pending" @click="setLink(false)">{{ $t('invite.disable') }}</v-btn>
          </div>
        </template>
        <v-btn v-else variant="outlined" color="primary" class="mt-2" :loading="pending" @click="setLink(true)">{{ $t('invite.createLink') }}</v-btn>
      </section>

      <section v-if="match.freeSpots > 0">
        <h3>{{ $t('invite.guestTitle') }}</h3>
        <p class="text-sm text-muted">{{ $t('invite.guestHint') }}</p>
        <form class="mt-2 flex items-start gap-2" novalidate @submit.prevent="addGuest">
          <v-text-field v-model="guest" :label="$t('invite.guestName')" hide-details="auto" :error-messages="guestError" />
          <v-btn type="submit" variant="outlined" color="primary" height="56" :disabled="pending">{{ $t('invite.addGuest') }}</v-btn>
        </form>
      </section>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="flat" color="primary" @click="$emit('close')">{{ $t('invite.close') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>

<style scoped>
.people {
  height: 196px;
  overflow-y: auto;
}
.people:focus-visible {
  outline: 3px solid var(--color-turf);
}
section {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--color-line);
}
h3 {
  font-size: 1rem;
}
</style>
