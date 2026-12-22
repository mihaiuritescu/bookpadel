import type {
  AdminClubResponse,
  AdminClubSummary,
  BookingRulesInput,
  ClosureInput,
  ClubDecisionInput,
  ClubLocationInput,
  ClubProfileInput,
  ClubResponse,
  ClubStatus,
  CourtInput,
  OpeningInterval,
  PriceRule,
} from '@bookpadel/shared';
import { http } from './client.ts';

const club = (request: Promise<{ data: ClubResponse }>) => request.then(({ data }) => data.club);

export const clubApi = {
  get: () => club(http.get('/club')),
  create: (input: ClubProfileInput) => club(http.post('/club', input)),
  saveProfile: (input: ClubProfileInput) => club(http.put('/club/profile', input)),
  saveLocation: (input: ClubLocationInput) => club(http.put('/club/location', input)),
  saveBookingRules: (input: BookingRulesInput) => club(http.put('/club/booking-rules', input)),
  saveHours: (hours: OpeningInterval[]) => club(http.put('/club/hours', { hours })),
  savePrices: (rules: PriceRule[]) => club(http.put('/club/prices', { rules })),
  addCourt: (input: CourtInput) => club(http.post('/club/courts', input)),
  saveCourt: (id: string, input: CourtInput) => club(http.put(`/club/courts/${id}`, input)),
  removeCourt: (id: string) => club(http.delete(`/club/courts/${id}`)),
  addClosure: (input: ClosureInput) => club(http.post('/club/closures', input)),
  removeClosure: (id: string) => club(http.delete(`/club/closures/${id}`)),
  addPhoto: (file: File) => club(http.postForm('/club/photos', { file }, { timeout: 120_000 })),
  makeCover: (id: string) => club(http.put(`/club/photos/${id}/cover`)),
  removePhoto: (id: string) => club(http.delete(`/club/photos/${id}`)),
  submit: () => club(http.post('/club/submit')),
};

export const adminApi = {
  clubs: (status?: ClubStatus) =>
    http.get<{ clubs: AdminClubSummary[] }>('/admin/clubs', { params: { status } }).then(({ data }) => data.clubs),
  club: (id: string) => http.get<AdminClubResponse>(`/admin/clubs/${id}`).then(({ data }) => data),
  decide: (id: string, input: ClubDecisionInput) =>
    http.post<AdminClubResponse>(`/admin/clubs/${id}/decision`, input).then(({ data }) => data),
};
