<script setup lang="ts">
import { COUNTIES, clubDecisionSchema, type AdminClubResponse, type ClubDecisionInput } from '@bookpadel/shared';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { adminApi } from '@/api/clubs.ts';
import CourtMark from '@/components/CourtMark.vue';
import ListSkeleton from '@/components/ListSkeleton.vue';
import LoadState from '@/components/LoadState.vue';
import PageSection from '@/components/PageSection.vue';
import PriceWeek from '@/components/PriceWeek.vue';
import Skel from '@/components/Skel.vue';
import StatusChip from '@/components/StatusChip.vue';
import { useAction } from '@/composables/useAction.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ id: string }>();
const { t } = useI18n();
const { cancellation, period } = useFormat();
const { fieldErrorText } = useErrorText();
const { pending, run } = useAction();

const data = ref<AdminClubResponse>();
const failed = ref(false);
const courtId = ref<string | null>(null);

async function load() {
  failed.value = false;
  try {
    data.value = await adminApi.club(props.id);
    courtId.value = data.value.club.courts[0]?.id ?? null;
  } catch {
    failed.value = true;
  }
}
onMounted(load);

const club = computed(() => data.value?.club);
const rules = computed(() =>
  t('admin.rulesText', {
    durations: club.value?.durations.map((duration) => t(`duration.${duration}`)).join(', '),
    cancellation: cancellation(club.value?.cancellationHours ?? 0),
  }),
);

const negative = computed(() => {
  if (club.value?.status === 'pending') return 'reject';
  return club.value?.status === 'approved' ? 'suspend' : null;
});
const dialogOpen = ref(false);
const note = ref('');
const noteError = ref('');

async function decide(decision: ClubDecisionInput['decision']) {
  const input = clubDecisionSchema.safeParse({ decision, note: decision === 'approve' ? null : note.value });
  noteError.value = input.success ? '' : fieldErrorText(input.error.issues[0]!.message);
  if (!input.success) return;
  const done = await run(async () => {
    data.value = await adminApi.decide(props.id, input.data);
  }, t(`admin.done.${decision}`));
  if (done) {
    dialogOpen.value = false;
    note.value = '';
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
    <RouterLink :to="{ name: 'admin-clubs' }" class="link">{{ $t('admin.back') }}</RouterLink>
    <LoadState v-if="!data || !club" :failed="failed" class="mt-5" @retry="load">
      <h1><Skel width="min(12em, 90%)" /></h1>
      <div class="mt-5 mb-10 flex gap-3"><Skel width="140px" height="44px" /><Skel width="140px" height="44px" /></div>
      <ListSkeleton :rows="6" />
    </LoadState>
    <template v-else>
      <div class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 class="min-w-0 wrap-anywhere">{{ club.name }}</h1>
        <StatusChip :status="club.status" />
      </div>
      <p v-if="club.statusNote" class="mt-3 wrap-anywhere whitespace-pre-line">
        {{ $t('club.overview.reason', { note: club.statusNote }) }}
      </p>
      <div class="mt-5 mb-10 flex flex-wrap gap-3">
        <v-btn v-if="club.status === 'pending' || club.status === 'suspended'" color="primary" :loading="pending" @click="decide('approve')">
          {{ $t(club.status === 'pending' ? 'admin.approve' : 'admin.reactivate') }}
        </v-btn>
        <v-btn v-if="negative" variant="outlined" color="error" :disabled="pending" @click="dialogOpen = true">
          {{ $t(`admin.${negative}`) }}
        </v-btn>
      </div>

      <PageSection :title="$t('club.tabs.details')">
        <dl>
          <dt>{{ $t('admin.address') }}</dt>
          <dd>{{ club.address }}, {{ club.city }}, {{ COUNTIES[club.county] }}</dd>
          <dt>{{ $t('admin.contact') }}</dt>
          <dd>
            {{ club.phone }}
            <a v-if="club.website" :href="club.website" target="_blank" rel="noopener noreferrer nofollow" class="link block">{{ club.website }}</a>
          </dd>
          <dt>{{ $t('admin.owner') }}</dt>
          <dd>{{ data.owner.firstName }} {{ data.owner.lastName }}, {{ data.owner.email }}</dd>
          <template v-if="club.amenities.length > 0">
            <dt>{{ $t('club.details.amenities') }}</dt>
            <dd>{{ club.amenities.map((amenity) => $t(`amenities.${amenity}`)).join(', ') }}</dd>
          </template>
        </dl>
        <p v-if="club.description" class="mt-5 max-w-prose wrap-anywhere whitespace-pre-line">{{ club.description }}</p>
        <div v-if="club.photos.length > 0" class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <img
            v-for="(photo, index) in club.photos"
            :key="photo.id"
            :src="photo.url"
            :alt="$t('club.details.photoAlt', { n: index + 1 })"
            class="aspect-3/2 w-full rounded-md object-cover"
          />
        </div>
      </PageSection>

      <PageSection :title="$t('admin.courts')">
        <ul class="m-0 list-none p-0">
          <li v-for="court in club.courts" :key="court.id" class="flex items-center gap-4 py-2">
            <CourtMark :key="court.type" :type="court.type" />
            <span>
              <strong class="block wrap-anywhere">{{ court.name }}</strong>
              <span class="text-muted">
                {{ $t(`court.type.${court.type}`) }} · {{ $t(`court.environment.${court.environment}`) }}
                <template v-if="!court.isActive"> · {{ $t('court.inactive') }}</template>
              </span>
            </span>
          </li>
        </ul>
      </PageSection>

      <PageSection :title="$t('admin.week')">
        <template v-if="club.hours.length > 0">
          <select v-if="club.courts.length > 1" v-model="courtId" class="select mb-5" :aria-label="$t('admin.court')">
            <option v-for="court in club.courts" :key="court.id" :value="court.id">{{ court.name }}</option>
          </select>
          <PriceWeek :hours="club.hours" :rules="club.priceRules" :court-id="courtId" />
        </template>
        <p v-else class="text-muted">{{ $t('club.schedule.closed') }}</p>
      </PageSection>

      <PageSection :title="$t('admin.rules')">
        <p>{{ rules }}</p>
        <ul v-if="club.closures.length > 0" class="mt-3 pl-5">
          <li v-for="closure in club.closures" :key="closure.id">
            {{ $t('club.schedule.closed') }}: {{ period(closure.startDate, closure.endDate) }}
            <template v-if="closure.reason">({{ closure.reason }})</template>
          </li>
        </ul>
      </PageSection>

      <v-dialog v-model="dialogOpen" max-width="480">
        <v-card v-if="negative" :title="$t(`admin.${negative}`)">
          <v-card-text>
            <v-textarea v-model="note" :label="$t('admin.note')" rows="4" autofocus :counter="500" :error-messages="noteError" />
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="dialogOpen = false">{{ $t('common.cancel') }}</v-btn>
            <v-btn variant="flat" color="error" :loading="pending" @click="decide(negative)">{{ $t(`admin.${negative}`) }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 24px;
  margin: 0;
}
dt {
  color: var(--c-text-muted);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
