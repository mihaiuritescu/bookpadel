<script setup lang="ts">
import AuthPage from '@/components/AuthPage.vue';
</script>

<template>
  <AuthPage :title="$t('notFound.title')" :lead="$t('notFound.text')">
    <v-btn :to="{ name: 'landing' }" color="primary" size="large">{{ $t('notFound.back') }}</v-btn>
  </AuthPage>
</template>
