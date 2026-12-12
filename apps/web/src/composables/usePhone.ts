import { computed } from 'vue';
import { useDisplay } from 'vuetify';

/** Narrower than Tailwind's `sm`, the same line the styles use between phones and larger screens. */
const PHONE_MAX_WIDTH = 639;

/** Whether menus should open as full-screen panels and sidebars instead of dropdowns. */
export function usePhone() {
  const { width } = useDisplay();
  return computed(() => width.value <= PHONE_MAX_WIDTH);
}
