<script setup lang="ts">
import { levelSchema, preferredSideSchema, type PreferredSide } from '@bookpadel/shared';
import { useRouter } from 'vue-router';
import { z } from 'zod';
import BentoTile from '@/components/ui/BentoTile.vue';
import LevelPicker from '@/components/LevelPicker.vue';
import SidePicker from '@/components/SidePicker.vue';
import { useForm } from '@/composables/useForm.ts';
import { takeReturnPath } from '@/composables/useReturnPath.ts';
import { useSessionStore } from '@/stores/session.ts';

const session = useSessionStore();
const router = useRouter();
const player = session.user?.player;
// For example an invitation link opened before there was an account.
const next = takeReturnPath() ?? '/home';

const { values, errors, formError, pending, onSubmit } = useForm(
  z.object({ level: levelSchema, preferredSide: preferredSideSchema }),
  {
    level: (player?.level ?? null) as number | null,
    preferredSide: (player?.preferredSide ?? null) as PreferredSide | null,
  },
  async (input) => {
    await session.update(input);
    await router.push(next);
  },
);
</script>

<template>
  <div class="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
    <h1>{{ $t('welcome.title', { name: session.user?.firstName }) }}</h1>
    <p class="mt-3 max-w-prose text-muted">{{ $t('welcome.lead') }}</p>
    <form novalidate class="mt-8" @submit.prevent="onSubmit">
      <v-alert v-if="formError" type="error" role="alert" class="mb-6">{{ formError }}</v-alert>
      <div class="grid gap-4 md:grid-cols-[3fr_2fr]">
        <BentoTile><LevelPicker v-model="values.level" :error="errors.level" /></BentoTile>
        <BentoTile><SidePicker v-model="values.preferredSide" :error="errors.preferredSide" /></BentoTile>
      </div>
      <div class="mt-8 flex flex-wrap gap-3">
        <v-btn type="submit" color="primary" size="large" :loading="pending">{{ $t('welcome.submit') }}</v-btn>
        <v-btn :to="next" variant="text" size="large">{{ $t('welcome.skip') }}</v-btn>
      </div>
    </form>
  </div>
</template>
