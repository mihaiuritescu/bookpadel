import type {
  AdminReport,
  AppNotification,
  ChatMessage,
  ContactResponse,
  Conversation,
  FriendsResponse,
  InboxSummary,
  InvitePreview,
  Match,
  MatchSettingsInput,
  MessagesResponse,
  OpenMatchesInput,
  OpenMatchesResponse,
  PlayerCard,
  PlayerProfile,
  ReportInput,
} from '@bookpadel/shared';
import { http } from './client.ts';

const match = (request: Promise<{ data: { booking: Match } }>) => request.then(({ data }) => data.booking);

export const matchApi = {
  open: (params: OpenMatchesInput) => http.get<OpenMatchesResponse>('/matches/open', { params }).then(({ data }) => data),
  invite: (id: string, userIds: string[]) => match(http.post(`/matches/${id}/invites`, { userIds })),
  addGuest: (id: string, name: string) => match(http.post(`/matches/${id}/guests`, { name })),
  saveSettings: (id: string, input: MatchSettingsInput) => match(http.put(`/matches/${id}/settings`, input)),
  setLink: (id: string, on: boolean) => match(http.put(`/matches/${id}/link`, { on })),
  accept: (id: string) => match(http.post(`/matches/${id}/respond`, { accept: true })),
  decline: (id: string) => http.post(`/matches/${id}/respond`, { accept: false }),
  join: (id: string) => match(http.post(`/matches/${id}/join`)),
  leave: (id: string) => http.post(`/matches/${id}/leave`),
  acceptRequest: (id: string, entryId: string) => match(http.post(`/matches/${id}/players/${entryId}/accept`)),
  remove: (id: string, entryId: string) => match(http.delete(`/matches/${id}/players/${entryId}`)),
  preview: (token: string) =>
    http.get<{ match: InvitePreview }>(`/invite-links/${token}`).then(({ data }) => data.match),
  joinByLink: (token: string) => match(http.post(`/invite-links/${token}/join`)),
};

export const playerApi = {
  search: (q: string) => http.get<{ players: PlayerCard[] }>('/players', { params: { q } }).then(({ data }) => data.players),
  friends: () => http.get<FriendsResponse>('/players/friends').then(({ data }) => data),
  get: (id: string) => http.get<{ player: PlayerProfile }>(`/players/${id}`).then(({ data }) => data.player),
  befriend: (id: string) => http.put(`/players/${id}/friend`),
  unfriend: (id: string) => http.delete(`/players/${id}/friend`),
  block: (id: string) => http.put(`/players/${id}/block`),
  unblock: (id: string) => http.delete(`/players/${id}/block`),
  report: (id: string, input: ReportInput) => http.post(`/players/${id}/report`, input),
};

const message = (request: Promise<{ data: { message: ChatMessage } }>) => request.then(({ data }) => data.message);

export const chatApi = {
  list: () => http.get<{ conversations: Conversation[] }>('/conversations').then(({ data }) => data.conversations),
  get: (id: string) => http.get<{ conversation: Conversation }>(`/conversations/${id}`).then(({ data }) => data.conversation),
  messages: (id: string, before?: string) =>
    http.get<MessagesResponse>(`/conversations/${id}/messages`, { params: { before } }).then(({ data }) => data),
  send: (id: string, body: string) => message(http.post(`/conversations/${id}/messages`, { body })),
  markRead: (id: string, messageId: string) => http.post(`/conversations/${id}/read`, { messageId }),
  answerRequest: (id: string, accept: boolean) => http.post(`/conversations/${id}/request`, { accept }),
  contact: (playerId: string) => http.get<ContactResponse>(`/conversations/with/${playerId}`).then(({ data }) => data),
  start: (playerId: string, body: string) => message(http.post(`/conversations/with/${playerId}`, { body })),
};

export const inboxApi = {
  summary: () => http.get<InboxSummary>('/inbox').then(({ data }) => data),
  notifications: () =>
    http.get<{ notifications: AppNotification[] }>('/inbox/notifications').then(({ data }) => data.notifications),
  markRead: (ids: string[]) => http.post('/inbox/notifications/read', { ids }),
};

export const reportApi = {
  list: (closed: boolean) =>
    http.get<{ reports: AdminReport[] }>('/admin/reports', { params: { closed } }).then(({ data }) => data.reports),
  close: (id: string) => http.post(`/admin/reports/${id}/close`),
  setSuspended: (playerId: string, suspended: boolean) => http.put(`/admin/players/${playerId}/suspended`, { suspended }),
};
