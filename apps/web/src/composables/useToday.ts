import { todayIn } from '@bookpadel/shared';
import { onBeforeUnmount, onMounted, readonly, ref, type Ref } from 'vue';

const CHECK_MS = 60_000;

/**
 * Today's date in that time zone, which moves on at midnight: a page can stay open all night,
 * such as the calendar on a club's reception desk. Phones pause timers in the background, so
 * it is checked again when the page is shown.
 */
export function useToday(timezone: string): Readonly<Ref<string>> {
  const today = ref(todayIn(timezone));
  const check = () => {
    const now = todayIn(timezone);
    if (now !== today.value) today.value = now;
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => {
    timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
  });
  return readonly(today);
}
