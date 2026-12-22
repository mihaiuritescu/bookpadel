<script setup lang="ts">
import { MESSAGE_MAX_LENGTH, type ChatMessage, type ContactResponse, type Conversation } from '@bookpadel/shared';
import { mdiArrowLeft, mdiSend } from '@mdi/js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRouter } from 'vue-router';
import { ApiError } from '@/api/client.ts';
import { chatApi } from '@/api/social.ts';
import LoadState from '@/components/LoadState.vue';
import Skel from '@/components/Skel.vue';
import PlayerActions from '@/components/social/PlayerActions.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useAction } from '@/composables/useAction.ts';
import { useErrorText } from '@/composables/useErrorText.ts';
import { useFormat } from '@/composables/useFormat.ts';
import { useLive } from '@/composables/useLive.ts';
import { useSessionStore } from '@/stores/session.ts';
import { useToastStore } from '@/stores/toast.ts';
import { usePersonName } from '@/composables/usePersonName.ts';

// Either an existing conversation (id) or a first message to a player (playerId).
const props = defineProps<{ id?: string; playerId?: string }>();
const session = useSessionStore();
const toast = useToastStore();
const router = useRouter();
const { t } = useI18n();
const { clock, messageDay, day, playing } = useFormat();
const { errorText } = useErrorText();
const { pending: answering, run } = useAction();

const conversation = ref<Conversation>();
/** The other person, while there is no conversation yet. */
const contact = ref<ContactResponse>();
const messages = ref<ChatMessage[]>([]);
const hasMore = ref(false);
const loadingMore = ref(false);
const state = ref<'loading' | 'ready' | 'failed'>('loading');

const scroller = useTemplateRef('scroller');
/** Something new arrived below what is on screen. */
const missed = ref(false);
function isNearEnd() {
  const box = scroller.value;
  return !box || box.scrollHeight - box.scrollTop - box.clientHeight < 120;
}
async function scrollToEnd() {
  await nextTick();
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
  missed.value = false;
}

async function load() {
  const isFirst = state.value !== 'ready';
  if (isFirst) state.value = 'loading';
  try {
    if (props.playerId) {
      const found = await chatApi.contact(props.playerId);
      if (found.conversationId) {
        await router.replace({ name: 'conversation', params: { id: found.conversationId } });
        return;
      }
      contact.value = found;
    } else {
      const [found, page] = await Promise.all([chatApi.get(props.id!), chatApi.messages(props.id!)]);
      conversation.value = found;
      // Keeps older pages that were already opened.
      const oldest = page.messages[0]?.id ?? '';
      const older = isFirst ? [] : messages.value.filter((message) => message.id < oldest);
      if (older.length === 0) hasMore.value = page.hasMore;
      const follow = isFirst || isNearEnd();
      messages.value = [...older, ...page.messages];
      markRead();
      if (!isFirst && follow) await scrollToEnd();
    }
    state.value = 'ready';
    if (isFirst) await scrollToEnd();
  } catch {
    if (isFirst) state.value = 'failed';
  }
}
onMounted(load);

async function loadOlder() {
  const box = scroller.value;
  const first = messages.value[0];
  if (!box || !first) return;
  loadingMore.value = true;
  try {
    const page = await chatApi.messages(props.id!, first.id);
    const fromEnd = box.scrollHeight - box.scrollTop;
    messages.value = [...page.messages, ...messages.value];
    hasMore.value = page.hasMore;
    await nextTick();
    // What people were reading stays where it was.
    box.scrollTop = box.scrollHeight - fromEnd;
  } catch (error) {
    toast.show(errorText(error), 'error');
  } finally {
    loadingMore.value = false;
  }
}

function markRead() {
  const last = messages.value.at(-1);
  // A request stays unread until it is answered.
  if (!last || !props.id || document.visibilityState !== 'visible' || conversation.value?.request === 'received') return;
  chatApi.markRead(props.id, last.id).catch(() => {});
}
onMounted(() => document.addEventListener('visibilitychange', markRead));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', markRead));

/** The same message can come back from sending it and from the live connection. */
function add(message: ChatMessage): boolean {
  if (messages.value.some((item) => item.id === message.id)) return false;
  messages.value = [...messages.value, message].sort((a, b) => (a.id < b.id ? -1 : 1));
  return true;
}
async function refreshConversation() {
  if (!props.id) return;
  try {
    conversation.value = await chatApi.get(props.id);
  } catch (error) {
    // For example no longer in this match.
    if (error instanceof ApiError && error.code === 'not_found') await router.replace({ name: 'messages' });
  }
}
useLive('message', (message) => {
  if (message.conversationId !== props.id || state.value !== 'ready') return;
  const follow = isNearEnd();
  if (!add(message)) return;
  if (follow) void scrollToEnd();
  else missed.value = true;
  markRead();
});
useLive('conversation', (id) => {
  if (id === props.id) void refreshConversation();
});
useLive('match', (bookingId) => {
  if (bookingId === conversation.value?.match?.id) void refreshConversation();
});
useLive('resync', () => void load());

const draft = ref('');
const sending = ref(false);
async function send() {
  const body = draft.value.trim();
  if (!body || sending.value) return;
  sending.value = true;
  try {
    if (props.playerId) {
      const message = await chatApi.start(props.playerId, body);
      await router.replace({ name: 'conversation', params: { id: message.conversationId } });
      return;
    }
    const message = await chatApi.send(props.id!, body);
    draft.value = '';
    add(message);
    await scrollToEnd();
  } catch (error) {
    toast.show(errorText(error), 'error');
    await refreshConversation();
  } finally {
    sending.value = false;
  }
}
const hasKeyboard = matchMedia('(pointer: fine)').matches;
function onEnter(event: KeyboardEvent) {
  // On phones Enter starts a new line.
  if (!hasKeyboard || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void send();
}

async function answer(accept: boolean) {
  const done = t(accept ? 'messages.requestAccepted' : 'messages.requestDeclined');
  if (!(await run(() => chatApi.answerRequest(props.id!, accept), done))) return;
  if (accept) {
    await refreshConversation();
    markRead();
  } else await router.replace({ name: 'messages' });
}

const { isDeleted, fullNameOf, firstNameOf } = usePersonName();
const other = computed(() => conversation.value?.other ?? contact.value?.player);
const notice = computed(() => {
  if (conversation.value?.isBlocked || contact.value?.mode === 'blocked') return t('messages.cannotWrite');
  return conversation.value?.request === 'sent' ? t('messages.requestSent') : null;
});
const isRoom = computed(() => conversation.value?.type === 'match');
const isMine = (message: ChatMessage) => message.sender?.id === session.user?.id;
/** Day separators, and who starts a new run of messages. */
const lines = computed(() =>
  messages.value.map((message, index) => {
    const before = messages.value[index - 1];
    const isNewDay = !before || new Date(before.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
    const isStart = isNewDay || before.event !== null || before.sender?.id !== message.sender?.id;
    return { message, isNewDay, isStart, isMine: isMine(message) };
  }),
);
</script>

<template>
  <div class="chat">
    <header>
      <v-btn :to="{ name: 'messages' }" exact :active="false" :icon="mdiArrowLeft" variant="text" class="back" :aria-label="$t('messages.back')" />
      <template v-if="state !== 'ready'">
        <Skel width="40px" height="40px" class="rounded-full!" />
        <strong><Skel width="9em" /></strong>
      </template>
      <component
        :is="isDeleted(other) ? 'div' : RouterLink"
        v-else-if="other"
        v-bind="isDeleted(other) ? {} : { to: { name: 'player', params: { id: other.id } } }"
        class="title"
      >
        <UserAvatar :user="other" :size="40" />
        <h2>{{ fullNameOf(other) }}</h2>
      </component>
      <!-- Also for someone who looks suspended: a report must stay possible after they block you. -->
      <PlayerActions v-if="state === 'ready' && other" :player-id="other.id" :is-gone="isDeleted(other)" class="ml-auto" @blocked="load" />
      <RouterLink v-else-if="conversation?.match" :to="{ name: 'booking', params: { id: conversation.match.id } }" class="title">
        <span class="min-w-0">
          <h2>{{ conversation.match.clubName }}</h2>
          <span class="text-sm text-muted">{{ day(conversation.match.date) }}, {{ playing(conversation.match.start, conversation.match.duration) }} · {{ $t('messages.openMatch') }}</span>
        </span>
      </RouterLink>
    </header>

    <div ref="scroller" class="messages" role="log" :aria-label="$t('titles.messages')" tabindex="0" @scroll.passive="missed = missed && !isNearEnd()">
      <LoadState v-if="state !== 'ready'" :failed="state === 'failed'" @retry="load">
        <div v-for="row in 5" :key="row" class="bubble-row start" :class="{ mine: row % 2 === 0 }">
          <Skel :width="`${[60, 42, 55][row % 3]}%`" height="42px" />
        </div>
      </LoadState>
      <template v-else>
        <div class="text-center">
          <v-btn v-if="hasMore" variant="text" color="primary" :loading="loadingMore" @click="loadOlder">{{ $t('messages.older') }}</v-btn>
          <p v-else-if="messages.length === 0" class="text-muted">{{ $t('messages.first') }}</p>
        </div>
        <template v-for="line in lines" :key="line.message.id">
          <p v-if="line.isNewDay" class="event font-semibold">{{ messageDay(line.message.createdAt) }}</p>
          <p v-if="line.message.event" class="event">{{ $t(`messages.events.${line.message.event}`, { name: firstNameOf(line.message.sender) }) }}</p>
          <div v-else class="bubble-row" :class="{ mine: line.isMine, start: line.isStart }">
            <UserAvatar v-if="isRoom && !line.isMine && line.message.sender" :user="line.message.sender" :size="28" :class="{ invisible: !line.isStart }" />
            <div class="bubble">
              <strong v-if="isRoom && !line.isMine && line.isStart" class="block text-sm">{{ firstNameOf(line.message.sender) }}</strong>
              <em v-if="line.message.isDeleted" class="text-muted">{{ $t('messages.deleted') }}</em>
              <span v-else class="wrap-anywhere whitespace-pre-wrap">{{ line.message.body }}</span>
              <time :datetime="line.message.createdAt">{{ clock(line.message.createdAt) }}</time>
            </div>
          </div>
        </template>
      </template>
    </div>
    <v-btn v-if="missed" color="primary" class="missed" @click="scrollToEnd">{{ $t('messages.newer') }}</v-btn>

    <footer v-if="conversation?.request === 'received' && !conversation.isBlocked">
      <p>{{ $t('messages.requestReceived', { name: firstNameOf(other) }) }}</p>
      <div class="mt-3 flex gap-2">
        <v-btn color="primary" :loading="answering" @click="answer(true)">{{ $t('match.accept') }}</v-btn>
        <v-btn variant="text" :disabled="answering" @click="answer(false)">{{ $t('match.decline') }}</v-btn>
      </div>
    </footer>
    <footer v-else-if="notice"><p class="text-muted">{{ notice }}</p></footer>
    <footer v-else>
      <p v-if="contact?.mode === 'request'" class="mb-2 text-sm text-muted">{{ $t('messages.requestHint') }}</p>
      <form class="flex items-end gap-2" @submit.prevent="send">
        <v-textarea
          v-model="draft"
          :label="$t('messages.placeholder')"
          :maxlength="MESSAGE_MAX_LENGTH"
          :readonly="state !== 'ready'"
          :autofocus="hasKeyboard"
          rows="1"
          max-rows="6"
          auto-grow
          single-line
          hide-details
          @keydown.enter="onEnter"
        />
        <v-btn type="submit" :icon="mdiSend" color="primary" width="56" height="56" :loading="sending" :disabled="!draft.trim()" :aria-label="$t('messages.send')" />
      </form>
    </footer>
  </div>
</template>

<style scoped>
.chat {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border-radius: var(--radius-xl);
  background: var(--c-surface);
}
header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  min-height: 65px;
  padding: 8px 16px 8px 8px;
  background: var(--c-surface-variant);
}
.title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: inherit;
  text-decoration: none;
}
.title:focus-visible,
.messages:focus-visible {
  outline: 3px solid var(--c-focus);
  outline-offset: -3px;
}
.title h2 {
  overflow: hidden;
  font-size: 1.125rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (min-width: 900px) {
  header {
    padding-left: 20px;
  }
  .back {
    display: none;
  }
}
.messages {
  display: flex;
  flex: 1;
  flex-direction: column;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px;
}
/* A short conversation sits at the bottom, next to where people type. */
.messages > :first-child {
  margin-top: auto;
}
.event {
  margin: 14px auto 4px;
  color: var(--c-text-muted);
  font-size: 0.8125rem;
  text-align: center;
}
.bubble-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 3px;
}
.start {
  margin-top: 12px;
}
.mine {
  justify-content: flex-end;
}
.bubble {
  max-width: min(80%, 34rem);
  padding: 9px 14px;
  border-radius: var(--radius-md);
  border-end-start-radius: var(--radius-xs);
  background: var(--c-surface-strong);
}
.mine .bubble {
  border-end-start-radius: var(--radius-md);
  border-end-end-radius: var(--radius-xs);
  background: var(--c-brand);
  color: var(--c-on-brand);
}
time {
  float: right;
  margin: 7px 0 0 12px;
  font-size: 0.6875rem;
  opacity: 0.8;
}
.missed {
  position: absolute;
  bottom: 104px;
  left: 50%;
  transform: translateX(-50%);
}
footer {
  flex: none;
  padding: 12px 16px 16px;
  background: var(--c-surface-variant);
}
</style>
