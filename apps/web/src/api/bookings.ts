import type {
  AvailabilityResponse,
  BillTo,
  CalendarEntryInput,
  CalendarResponse,
  CheckoutResponse,
  ClubPaymentsResponse,
  ClubSearchInput,
  ClubSearchResponse,
  CreateBookingInput,
  Match,
  PaymentOutcome,
  PublicClub,
  ReceiptsQuery,
  ReceiptsResponse,
  SimulatedCard,
  SimulatedCheckout,
} from '@bookpadel/shared';
import { http } from './client.ts';

type BookingReply = { booking: Match };

export const bookingApi = {
  searchClubs: (params: ClubSearchInput) => http.get<ClubSearchResponse>('/clubs', { params }).then(({ data }) => data),
  club: (id: string) => http.get<{ club: PublicClub }>(`/clubs/${id}`).then(({ data }) => data.club),
  setFavourite: (clubId: string, isFavourite: boolean) =>
    isFavourite ? http.put(`/clubs/${clubId}/favourite`) : http.delete(`/clubs/${clubId}/favourite`),
  availability: (clubId: string, date: string) =>
    http.get<AvailabilityResponse>(`/clubs/${clubId}/availability`, { params: { date } }).then(({ data }) => data),
  /** With online payment there is a page to go to before the court is really booked. */
  create: (input: CreateBookingInput) =>
    http.post<BookingReply & { checkoutUrl: string | null }>('/bookings', input).then(({ data }) => data),
  pay: (id: string, what: 'share' | 'rest', billTo: BillTo) =>
    http.post<CheckoutResponse>(`/bookings/${id}/pay`, { what, billTo }).then(({ data }) => data.url),
  checkout: (id: string) => http.post<CheckoutResponse>(`/bookings/${id}/checkout`).then(({ data }) => data.url),
  refreshPayment: (id: string, payment?: string) =>
    http
      .post<BookingReply & { payment: PaymentOutcome | null }>(`/bookings/${id}/refresh-payment`, undefined, { params: { payment } })
      .then(({ data }) => data),
  abandon: (id: string) => http.post(`/bookings/${id}/abandon`),
  list: (scope: 'upcoming' | 'pending' | 'past') =>
    http.get<{ bookings: Match[] }>('/bookings', { params: { scope } }).then(({ data }) => data.bookings),
  get: (id: string) => http.get<BookingReply>(`/bookings/${id}`).then(({ data }) => data.booking),
  cancel: (id: string) => http.post<BookingReply>(`/bookings/${id}/cancel`).then(({ data }) => data.booking),
};

export const calendarApi = {
  day: (date: string) => http.get<CalendarResponse>('/club/calendar', { params: { date } }).then(({ data }) => data),
  add: (input: CalendarEntryInput) => http.post<CalendarResponse>('/club/calendar', input).then(({ data }) => data),
  cancel: (id: string, reason: string | null) => http.post(`/club/calendar/${id}/cancel`, { reason }),
};

const clubPayments = (request: Promise<{ data: ClubPaymentsResponse }>) => request.then(({ data }) => data);

export const clubPaymentApi = {
  get: () => clubPayments(http.get('/club/payments')),
  setPayAtClub: (payAtClub: boolean) => clubPayments(http.put('/club/payments', { payAtClub })),
  connect: () => http.post<CheckoutResponse>('/club/payments/connect').then(({ data }) => data.url),
  refresh: () => clubPayments(http.post('/club/payments/refresh')),
  receipts: (params: ReceiptsQuery) => http.get<ReceiptsResponse>('/club/payments/receipts', { params }).then(({ data }) => data),
  /** A plain link: the browser downloads it with the session cookie. */
  receiptsFile: ({ from, to }: ReceiptsQuery) => `/api/club/payments/receipts.csv?from=${from}&to=${to}`,
};

export const simulatedPaymentApi = {
  get: (id: string) => http.get<SimulatedCheckout>(`/simulated-payments/${id}`).then(({ data }) => data),
  pay: (id: string, card: SimulatedCard) => http.post(`/simulated-payments/${id}`, { card }),
};
