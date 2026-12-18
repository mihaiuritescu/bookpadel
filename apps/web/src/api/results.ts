import type { ClubRanking, Match, PlayerStats, RankingPeriod, ResultInput } from '@bookpadel/shared';
import { http } from './client.ts';

const match = (request: Promise<{ data: { booking: Match } }>) => request.then(({ data }) => data.booking);

export const resultApi = {
  enter: (id: string, input: ResultInput) => match(http.post(`/matches/${id}/result`, input)),
  answer: (id: string, accept: boolean) => match(http.post(`/matches/${id}/result/answer`, { accept })),
  /** Proposes another score for a result that counts. */
  change: (id: string, input: ResultInput) => match(http.post(`/matches/${id}/result/change`, input)),
  answerChange: (id: string, accept: boolean) => match(http.post(`/matches/${id}/result/change/answer`, { accept })),
  withdrawChange: (id: string) => match(http.delete(`/matches/${id}/result/change`)),
  stats: () => http.get<PlayerStats>('/me/stats').then(({ data }) => data),
  ranking: (clubId: string, period: RankingPeriod) =>
    http.get<ClubRanking>(`/clubs/${clubId}/ranking`, { params: { period } }).then(({ data }) => data),
};
