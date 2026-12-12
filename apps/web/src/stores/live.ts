import type { InboxSummary, ServerEvents } from '@bookpadel/shared';
import { defineStore } from 'pinia';
import type { Socket } from 'socket.io-client';
import { ref, watch } from 'vue';
import { inboxApi } from '@/api/social.ts';
import { useSessionStore } from './session.ts';

/** Everything the server sends, plus `resync` after a gap in the connection. */
export interface LiveEvents extends ServerEvents {
  resync: () => void;
}
const NOTHING: InboxSummary = { notifications: 0, messages: 0, overdueBookingId: null };
type Handler = (...args: unknown[]) => void;

/**
 * One live connection for the whole app while a player is logged in, and the
 * numbers on the bell and the messages icon.
 */
export const useLiveStore = defineStore('live', () => {
  const session = useSessionStore();
  const counts = ref<InboxSummary>({ ...NOTHING });
  const handlers = new Map<string, Set<Handler>>();
  let socket: Socket<ServerEvents> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Goes up with every login and logout, so late answers for someone else are ignored. */
  let generation = 0;

  /** Several events often come together; one request is enough. */
  function refreshCounts() {
    clearTimeout(timer);
    const mine = generation;
    timer = setTimeout(() => {
      inboxApi
        .summary()
        .then((summary) => {
          if (mine === generation) counts.value = summary;
        })
        .catch(() => {});
    }, 150);
  }

  function emit<E extends keyof LiveEvents>(event: E, ...args: Parameters<LiveEvents[E]>) {
    for (const handler of [...(handlers.get(event) ?? [])]) handler(...args);
  }

  /** Returns a function that stops listening. */
  function on<E extends keyof LiveEvents>(event: E, handler: LiveEvents[E]): () => void {
    const added = handler as Handler;
    const set = handlers.get(event) ?? new Set();
    handlers.set(event, set.add(added));
    return () => {
      set.delete(added);
    };
  }

  function disconnect() {
    generation++;
    clearTimeout(timer);
    socket?.disconnect();
    socket = undefined;
    counts.value = { ...NOTHING };
  }

  async function connect() {
    disconnect();
    const mine = generation;
    const { io } = await import('socket.io-client');
    if (mine !== generation) return;
    const connection: Socket<ServerEvents> = io({ path: '/api/live' });
    socket = connection;
    let wasConnected = false;
    connection.on('connect', () => {
      refreshCounts();
      // Whatever happened while the phone slept was not delivered.
      if (wasConnected) emit('resync');
      wasConnected = true;
    });
    connection.on('disconnect', (reason) => {
      // The server ends connections after a password change; this device may still be logged in.
      if (reason === 'io server disconnect') {
        setTimeout(() => {
          if (socket === connection) connection.connect();
        }, 1000);
      }
    });
    connection.on('message', (message) => {
      emit('message', message);
      refreshCounts();
    });
    connection.on('conversation', (id) => {
      emit('conversation', id);
      refreshCounts();
    });
    connection.on('notification', (notification) => {
      emit('notification', notification);
      refreshCounts();
    });
    connection.on('match', (id) => emit('match', id));
    connection.on('friends', () => emit('friends'));
  }

  watch(
    () => (session.user?.role === 'player' ? session.user.id : null),
    (playerId) => {
      if (playerId) void connect();
      else disconnect();
    },
    { immediate: true },
  );

  return { counts, refreshCounts, on };
});
