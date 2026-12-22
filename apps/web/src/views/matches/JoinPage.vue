<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '@/api/client.ts';
import { matchApi } from '@/api/social.ts';
import AuthPage from '@/components/AuthPage.vue';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import BentoTile from '@/components/ui/BentoTile.vue';
import CourtArt from '@/components/ui/CourtArt.vue';
import TimeHero from '@/components/ui/TimeHero.vue';
import { useAction } from '@/composables/useAction.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useKeyedLoad } from '@/composables/useKeyedLoad.ts';
import { rememberReturnPath } from '@/composables/useReturnPath.ts';
import { useSessionStore } from '@/stores/session.ts';

const props = defineProps<{ token: string }>();
const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const { day, playing } = useFormat();
const { pending, run } = useAction();

const isInvalid = ref(false);
const { data: match, failed, load } = useKeyedLoad(
  () => props.token,
  async (token) => {
    isInvalid.value = false;
    try {
      return await matchApi.preview(token);
    } catch (error) {
      isInvalid.value = error instanceof ApiError && ['not_found', 'validation_failed'].includes(error.code);
      throw error;
    }
  },
);

async function join() {
  const done = await run(async () => {
    const { id } = await matchApi.joinByLink(props.token);
    await router.push({ name: 'booking', params: { id } });
  }, t('match.joinedToast'));
  if (!done) await load();
}
</script>

<template>
  <AuthPage v-if="isInvalid" :title="$t('join.invalid')" :lead="$t('join.invalidText')">
    <v-btn :to="{ name: 'landing' }" color="primary" size="large">{{ $t('notFound.back') }}</v-btn>
  </AuthPage>
  <div v-else class="mx-auto w-full max-w-md px-4 py-8 sm:py-16">
    <LoadState v-if="!match" :failed="failed" @retry="load">
      <h1 class="mb-4"><Skel width="90%" /></h1>
      <BentoTile tone="brand" class="ticket">
        <p class="day"><Skel width="9em" /></p>
        <p class="hours"><Skel width="6em" /></p>
        <p class="mt-3"><Skel width="80%" /></p>
        <p class="mt-1"><Skel width="60%" /></p>
      </BentoTile>
      <Skel height="44px" />
    </LoadState>
    <template v-else>
      <h1 class="mb-4">{{ $t('join.title', { name: match.organiserName }) }}</h1>
      <BentoTile tone="brand" class="ticket">
        <CourtArt class="art" />
        <p class="day">{{ day(match.date) }}</p>
        <TimeHero :time="playing(match.start, match.duration)" class="hours" />
        <p class="mt-3 font-semibold">{{ match.clubName }}, {{ match.clubCity }}</p>
        <p class="mt-1">{{ $t('join.players', { names: match.playerNames.join(', ') }) }} · {{ $t('match.freeSpots', match.freeSpots) }}</p>
      </BentoTile>
      <BentoTile as="section" class="actions">
        <p v-if="match.freeSpots === 0">{{ $t('join.full') }}</p>
        <v-btn v-else-if="session.user?.role === 'player'" color="secondary" size="large" block :loading="pending" @click="join">{{ $t('join.submit') }}</v-btn>
        <p v-else-if="session.user">{{ $t('join.playersOnly') }}</p>
        <template v-else>
          <p class="mb-4">{{ $t('join.needAccount') }}</p>
          <div class="flex flex-wrap gap-3">
            <v-btn :to="{ name: 'register' }" color="secondary" size="large" @click="rememberReturnPath(route.fullPath)">{{ $t('nav.register') }}</v-btn>
            <v-btn :to="{ name: 'login', query: { redirect: route.fullPath } }" variant="outlined" color="primary" size="large">{{ $t('nav.login') }}</v-btn>
          </div>
        </template>
      </BentoTile>
    </template>
  </div>
</template>

<style scoped>
.ticket {
  position: relative;
  overflow: hidden;
  margin-bottom: 12px;
  padding: 24px;
  border-radius: var(--radius-xl);
}
.art {
  position: absolute;
  right: -48px;
  bottom: -28px;
  width: 15rem;
  opacity: 0.2;
  pointer-events: none;
}
.day {
  font-size: 1.25rem;
  font-weight: 700;
}
.day::first-letter {
  text-transform: uppercase;
}
.hours :deep(.time) {
  font-size: clamp(2.5rem, 1.5rem + 5vw, 3.5rem);
}
.actions {
  padding: 20px;
}
</style>
