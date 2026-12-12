<script setup lang="ts">
import { mdiEyeOffOutline, mdiEyeOutline } from '@mdi/js';
import { PASSWORD_MIN_LENGTH } from '@bookpadel/shared';
import { ref } from 'vue';

defineProps<{ label: string; error?: string; isNew?: boolean }>();
const model = defineModel<string>({ required: true });
const visible = ref(false);
</script>

<template>
  <v-text-field
    v-model="model"
    :label="label"
    :type="visible ? 'text' : 'password'"
    :autocomplete="isNew ? 'new-password' : 'current-password'"
    :error-messages="error"
    :hint="isNew ? $t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH }) : undefined"
    :persistent-hint="isNew"
  >
    <template #append-inner>
      <v-btn
        :icon="visible ? mdiEyeOffOutline : mdiEyeOutline"
        variant="text"
        size="small"
        :aria-label="$t(visible ? 'fields.hidePassword' : 'fields.showPassword')"
        @click="visible = !visible"
      />
    </template>
  </v-text-field>
</template>
