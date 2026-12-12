<script setup lang="ts">
import {
  calendarEntrySchema,
  DAY_MINUTES,
  quoteBooking,
  SLOT_MINUTES,
  type CalendarResponse,
  type ClubDetails,
  type Court,
} from '@bookpadel/shared';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { calendarApi } from '@/api/bookings.ts';
import ChoiceCards from '@/components/ChoiceCards.vue';
import TimeSelect from '@/components/TimeSelect.vue';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useFormat } from '@/composables/useFormat.ts';

const props = defineProps<{ club: ClubDetails; court: Court; date: string; start: number; maxEnd: number }>();
const emit = defineEmits<{ close: []; saved: [calendar: CalendarResponse] }>();
const { t } = useI18n();
const { day } = useFormat();
const { errorText, fieldErrorText } = useErrorText();

const kind = ref<'manual' | 'block'>('manual');
const kinds = computed(() =>
  (['manual', 'block'] as const).map((value) => ({ value, title: t(`calendar.${value}`), hint: t(`calendar.${value}Hint`) })),
);
const start = ref(props.start);
const end = ref(Math.min(props.start + 90, props.maxEnd, DAY_MINUTES));
const customerName = ref('');
const customerPhone = ref('');
const note = ref('');
const lei = ref('');
const errors = ref<Record<string, string>>({});
const fields = { customerName, customerPhone, price: lei, note };
for (const [field, value] of Object.entries(fields)) {
  watch(value, () => delete errors.value[field]);
}
watch([start, end], () => delete errors.value.duration);
const formError = ref('');
const pending = ref(false);

// Suggests the usual price until the club types its own.
const priceTouched = ref(false);
const usualPrice = computed(() =>
  end.value > start.value
    ? quoteBooking(props.club, props.court.id, props.date, start.value, end.value - start.value)
    : null,
);
watch(
  usualPrice,
  (bani) => {
    if (!priceTouched.value) lei.value = bani === null ? '' : String(bani / 100);
  },
  { immediate: true },
);
watch(start, (value, previous) => {
  end.value = Math.min(end.value + value - previous, DAY_MINUTES);
  if (end.value <= value) end.value = value + SLOT_MINUTES;
});

async function save() {
  const price = lei.value.trim() === '' ? null : Math.round(Number(lei.value.replace(',', '.')) * 100);
  const result = calendarEntrySchema.safeParse({
    kind: kind.value,
    courtId: props.court.id,
    date: props.date,
    start: start.value,
    duration: end.value - start.value,
    note: note.value,
    ...(kind.value === 'manual' && { customerName: customerName.value, customerPhone: customerPhone.value, price }),
  });
  errors.value = {};
  formError.value = '';
  if (!result.success) {
    for (const issue of result.error.issues) errors.value[issue.path.join('.')] ??= fieldErrorText(issue.message);
    return;
  }
  pending.value = true;
  try {
    emit('saved', await calendarApi.add(result.data));
  } catch (error) {
    formError.value = errorText(error);
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <v-card :title="$t('calendar.addTitle')" :subtitle="`${court.name}, ${day(date)}`">
    <v-card-text>
      <form id="entry-form" novalidate class="flex flex-col gap-4" @submit.prevent="save">
        <v-alert v-if="formError" type="error" role="alert">{{ formError }}</v-alert>
        <ChoiceCards v-model="kind" :legend="$t('calendar.kind')" :options="kinds" />
        <div class="flex flex-wrap items-center gap-2">
          <TimeSelect v-model="start" kind="start" :label="$t('common.from')" />
          <span aria-hidden="true">–</span>
          <TimeSelect v-model="end" kind="end" :label="$t('common.to')" :invalid="!!errors.duration" />
          <p v-if="errors.duration" class="row-error" role="alert">{{ errors.duration }}</p>
        </div>
        <template v-if="kind === 'manual'">
          <v-text-field v-model="customerName" :label="$t('calendar.customerName')" hide-details="auto" :error-messages="errors.customerName" />
          <div class="grid gap-4 sm:grid-cols-2">
            <v-text-field v-model="customerPhone" type="tel" :label="$t('calendar.customerPhone')" hide-details="auto" :error-messages="errors.customerPhone" />
            <v-text-field v-model="lei" inputmode="decimal" :label="$t('calendar.price')" hide-details="auto" :error-messages="errors.price" @input="priceTouched = true" />
          </div>
        </template>
        <v-text-field v-model="note" :label="$t('calendar.note')" hide-details="auto" :error-messages="errors.note" />
      </form>
    </v-card-text>
    <v-card-actions>
      <v-spacer />
      <v-btn variant="text" @click="$emit('close')">{{ $t('common.cancel') }}</v-btn>
      <v-btn type="submit" form="entry-form" variant="flat" color="primary" :loading="pending">{{ $t('common.save') }}</v-btn>
    </v-card-actions>
  </v-card>
</template>
