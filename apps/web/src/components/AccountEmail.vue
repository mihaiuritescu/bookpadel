<script setup lang="ts">
// Shown next to a new password, so people and password managers know which account it is for.
defineProps<{ email: string }>();
</script>

<template>
  <v-text-field v-if="email" :model-value="email" :label="$t('fields.email')" type="email" autocomplete="username" readonly />
</template>
