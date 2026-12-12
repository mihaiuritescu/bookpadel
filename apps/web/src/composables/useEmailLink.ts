import { useRoute, useRouter } from 'vue-router';

/**
 * Reads the secret from an emailed link. It sits after the "#" so that it never
 * reaches server logs, and is removed from the address bar right away.
 */
export function useEmailLink(): { token: string | null; email: string } {
  const route = useRoute();
  const router = useRouter();
  const params = new URLSearchParams(route.hash.slice(1));
  const token = params.get('token');
  if (token) void router.replace({ path: route.path });
  return { token, email: params.get('email') ?? '' };
}
