import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useToastStore = defineStore('toast', () => {
  const visible = ref(false);
  const text = ref('');
  const kind = ref<'success' | 'error'>('success');

  function show(message: string, as: 'success' | 'error' = 'success') {
    text.value = message;
    kind.value = as;
    visible.value = true;
  }

  return { visible, text, kind, show };
});
