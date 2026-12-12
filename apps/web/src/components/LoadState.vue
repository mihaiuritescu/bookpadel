<script setup lang="ts">
import LoadStatus from './LoadStatus.vue';

// Stands in for content that is not there yet. The slot is its skeleton.
defineProps<{ failed: boolean }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div>
    <LoadStatus :busy="!failed" />
    <div v-if="failed" role="alert">
      <p>{{ $t('common.loadFailed') }}</p>
      <v-btn color="primary" class="mt-4" @click="$emit('retry')">{{ $t('common.retry') }}</v-btn>
    </div>
    <div v-else aria-hidden="true" inert><slot /></div>
  </div>
</template>
