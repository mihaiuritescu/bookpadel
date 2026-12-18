/**
 * The API never returns text meant for people. It returns these codes and the
 * web app translates them, so every message exists in both languages.
 */
export const ERROR_CODES = [
  'validation_failed',
  'unauthenticated',
  'forbidden',
  'not_found',
  'rate_limited',
  'internal',
  'invalid_credentials',
  'account_suspended',
  'token_invalid',
  'wrong_password',
  'deletion_changed',
  'image_invalid',
  'image_too_large',
  'club_exists',
  'club_incomplete',
  'court_name_taken',
  'limit_reached',
  'court_has_bookings',
  'slot_taken',
  'slot_unavailable',
  'price_changed',
  'booking_limit',
  'slot_free',
  'waitlist_full',
  'waitlist_limit',
  'booking_started',
  'payment_unavailable',
  'payment_provider_failed',
  'payment_failed',
  'payment_overdue',
  'nothing_due',
  'payment_in_progress',
  'charge_in_progress',
  'player_paid',
  'billing_needed',
  'company_not_found',
  'company_lookup_failed',
  'invoice_issued',
  'invoice_changed',
  'invoice_too_late',
  'pdf_invalid',
  'pdf_too_large',
  'match_full',
  'match_over',
  'already_in_match',
  'too_many_invites',
  'level_required',
  'level_mismatch',
  'level_locked',
  'cannot_contact',
  'player_unavailable',
  'request_pending',
  'result_too_early',
  'result_too_late',
  'result_exists',
  'result_teams_invalid',
  'result_score_invalid',
  'result_guests_competitive',
  'result_not_allowed',
  'result_change_pending',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    /** Field name -> field error code, only for `validation_failed`. */
    fields?: Record<string, string>;
  };
}
