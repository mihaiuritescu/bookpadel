<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { dataRequestApi } from '@/api/data-requests.ts';

/** Who to write to, for what cannot be done in the app. */
defineProps<{ about: 'suspended' | 'deletion' }>();
const email = ref<string | null>();
onMounted(async () => {
  email.value = await dataRequestApi
    .contact()
    .then((contact) => contact.privacyEmail)
    .catch(() => null);
});
</script>

<template>
  <p v-if="email !== undefined" class="wrap-anywhere">
    {{ $t(`privacyContact.${about}`) }}
    <template v-if="email">{{ $t('privacyContact.at') }} <a :href="`mailto:${email}`" class="link">{{ email }}</a></template>
    <template v-else>{{ $t('privacyContact.team') }}</template>
  </p>
</template>
