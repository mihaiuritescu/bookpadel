<script setup lang="ts">
defineProps<{ dirty: boolean; pending: boolean }>();
defineEmits<{ save: [] }>();
</script>

<template>
  <div class="bar" :class="{ dirty }">
    <p v-if="dirty" class="grow font-medium">{{ $t('common.unsaved') }}</p>
    <v-btn :color="dirty ? 'secondary' : 'primary'" :disabled="!dirty" :loading="pending" @click="$emit('save')">
      {{ $t('common.save') }}
    </v-btn>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 20px;
}
.dirty {
  position: sticky;
  bottom: 12px;
  z-index: 2;
  padding: 10px 10px 10px 18px;
  border-radius: var(--radius-sm);
  background: var(--c-inverse);
  color: var(--c-on-inverse);
}
</style>
