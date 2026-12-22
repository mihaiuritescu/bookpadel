# BookPadel

Book padel courts with no booking fee. Web app for players and clubs, in Romanian and English.

## Start

You only need Docker.

```sh
docker compose up
```

| What | Where |
|---|---|
| App | http://localhost:5173 |
| Emails the app sends | http://localhost:8025 |

The first start builds the image, creates the database and adds demo accounts. They all use the password `padel-demo-2026`:

| Account | Type |
|---|---|
| `ana@bookpadel.local` (also `stefan@`, `ioana@`, `vlad@`) | Player |
| `club@bookpadel.local` | Club account without a club, for trying the setup |
| `bucuresti@bookpadel.local` | Club, approved |
| `cluj@bookpadel.local` | Club, waiting for approval |
| `admin@bookpadel.local` | Admin |

If a port is taken, choose another: `WEB_PORT=8080 MAILPIT_PORT=8026 docker compose up`.

## Logging in with Google

The "Continue with Google" button is always shown. Until it is set up, it leads back to the login page with a message saying so. To turn it on:

1. In the [Google Cloud Console](https://console.cloud.google.com/apis/credentials) create an **OAuth client ID** of type **Web application**.
2. Add `http://localhost:5173/api/auth/google/callback` as an authorised redirect URI (in production: `https://<your domain>/api/auth/google/callback`, the same address as `APP_URL`).
3. Copy `.env.example` to `.env`, put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and run `docker compose up`.

Someone who logs in with Google is matched to an account with the same address that Google has verified, or gets a new player account without a password. Clubs still register by email.

## Payments

Without any setup, online payments are **simulated**: a test page lets you choose whether the payment works, and no money moves. The demo club in Bucharest already accepts them.

To use a Stripe sandbox:

1. Create a Stripe account, turn on Connect, and copy `.env.example` to `.env`.
2. Put the test key (`sk_test_…`, or a restricted `rk_test_…`) in `STRIPE_SECRET_KEY` and run `docker compose up`.
3. In a club account open **Plăți** and connect a Stripe account. Pay with Stripe's test card `4242 4242 4242 4242`.

A restricted key needs these permissions for connected accounts: write for Checkout Sessions, Customers, Payment Intents, and Charges and Refunds; read for Payment Methods. Without Payment Intents, saved cards cannot be charged, and without Charges and Refunds no money can be returned, although paying works. Without write access to Customers, the saved cards of deleted accounts stay at Stripe: the app logs it and keeps trying, at least once a day. It must also be allowed to create and read connected accounts and their onboarding links through Accounts v2. When Stripe refuses something, the app says that online payments did not work just now, and `docker compose logs api` has the type and code of the error, any missing permissions Stripe named, and Stripe's request id. Search for that id in Stripe's request logs to read the whole answer: the app does not log error messages, because they can quote personal data.

Webhooks are optional on your computer, because the app also asks Stripe itself. Only with them does it hear about a refund that fails later, a refund the club makes in its own Stripe dashboard, or changes to a club's Stripe account after it has left the registration. To try them, log in once to the sandbox the key belongs to, and keep the second command running:

```sh
docker run --rm -it -v bookpadel-stripe-cli:/root/.config/stripe stripe/stripe-cli login
docker run --rm -it --network bookpadel_default -v bookpadel-stripe-cli:/root/.config/stripe stripe/stripe-cli listen \
  --events checkout.session.completed,checkout.session.expired,refund.created,refund.failed,account.updated \
  --events-from @accounts --forward-connect-to http://api:3000/api/stripe/webhook
```

Put the secret it prints in `STRIPE_WEBHOOK_SECRET` and run `docker compose up -d`. A live webhook needs the same five events, from connected accounts. A refund made in the club's dashboard counts as the club lowering the price: the booking stays, and nobody is charged for it at the deadline. To see a refund fail, pay with `4000 0000 0000 5126` and cancel in time: Stripe reports the failure a few minutes later.

Accounts connected while payments were simulated do not work with Stripe: clubs connect again.

## Everyday commands

Code changes in `src` folders reload by themselves.

```sh
docker compose up --build        # after changing dependencies or pulling new ones
docker compose down              # stop, keep data
docker compose down -v           # stop and delete all local data

docker compose --profile test up -d stripe-mock  # once, for the Stripe tests
docker compose run --rm api npm test          # shared, API and web tests
docker compose run --rm api npm run typecheck
docker compose run --rm e2e                   # browser tests, app must be running
# afterwards the tests delete the accounts they registered (e2e-…@example.ro) and everything those own,
# clubs included; to keep a test club, change its owner's address (e2e/cleanup.ts)

# after editing apps/api/src/db/schema.ts (applied on the next API start)
docker compose run --rm --user "$(id -u):$(id -g)" api npm run db:generate -w @bookpadel/api -- --name=what_changed
```

Registration and password reset send at most 3 emails per address in 15 minutes and 30 per hour from one computer. The browser tests reset these counters. To do it yourself:

```sh
docker compose exec redis sh -c "redis-cli --scan --pattern 'rate-limit:*' | xargs -r redis-cli del"
```

## Production

`TRUSTED_PROXIES` says whose word the API takes for the address of a visitor, and the rate limits depend on it. In production (`NODE_ENV=production`) the API does not start without it.

- List only what is in front of the API: the load balancer's addresses or subnet, or your CDN's published ranges, separated by commas, for example `10.20.0.0/16`.
- A range wider than /8 (IPv4) or /16 (IPv6) is refused, also when IPv4 is written as IPv6.
- `loopback` is right for a proxy on the same machine, and also when there is no proxy at all. `uniquelocal` trusts every private network, so use it only when nothing else there can reach the API.
- The proxy must be the only way to the API.

`EMAIL_HASH_KEY` is at least 32 random characters, for example from `openssl rand -hex 32`. The API does not start in production without it. With another key, addresses that were barred before are no longer recognised.

Keep logs and backups 30 days. After restoring a backup, the accounts deleted since it was made are back: for each "Account deleted" in the log since then, run this with its `userId` and `deletedAt`, and `--hide-messages` where `hidesMessages` is true. It cancels and refunds as of that time and writes to nobody. Do it before anyone can log in.

```sh
docker compose exec api npm run account:delete-again -w @bookpadel/api -- <user id> <deletedAt> [--hide-messages]
```

`PRIVACY_EMAIL` is the address for requests about personal data. The data download, the profile of club accounts and the login of suspended players tell people to write there. An admin answers suspended players under "Cereri", which sends a link to the account's own address.

## Layout

```
apps/api          Fastify, Drizzle (MySQL), sessions in Redis
apps/web          Vue 3, Pinia, Vue Router, Vuetify, Tailwind, vue-i18n
packages/shared   Validation rules, error codes and types used by both
e2e               Playwright browser tests
docs/plan.md      Decisions and roadmap
```

- **Texts** live in `apps/web/src/locales`. A key missing in one language fails the type check. The API only returns error codes; emails are in `apps/api/src/lib/email-templates.ts`.
- **Styling:** Vuetify provides components, Tailwind provides utility classes. Vuetify's own utility classes are not loaded.
- **Schedule and price rules** are in `packages/shared/src/schedule.ts`, used by the pages and the API alike. Times are minutes after midnight in the club's time zone, weekdays go from 1 (Monday) to 7, prices are in bani.
- **Free times** are calculated in `packages/shared/src/availability.ts`, time zones in `time.ts`. Bookings are stored in UTC, with one `booking_slots` row per court and half hour; its primary key is what prevents double booking.
- **Waiting list:** `apps/api/src/modules/waitlist`. `waitlist_entries` holds who waits for which time; `WaitlistService.tick` (every 15 seconds) checks only the times people wait for, with `freeOption` from `packages/shared/src/availability.ts`, the rule the availability screen uses too, so "free" means the same everywhere. It does not hook the places where court time is given back. Nothing is held for anyone.
- **Matches:** a player's booking plus the rows in `booking_players`. Every change locks the booking first, so a match can never have too many players.
- **Payments** are in `apps/api/src/modules/payments`. What is owed is always worked out from `payments` and `refunds`. `PaymentService.settle` is the only place where a payment becomes paid, and `tick` does everything that is due. A saved card charge only ends when Stripe said how or that it has none, is only repeated with the same content and id, and is never replaced while it is open. A payment without a page is never given up while that page may still be on its way, and a page is only handed out while its payment is open.
- **Invoices** are made by clubs in their own software. `apps/api/src/modules/invoices` only keeps who asked for one and what the club answered; what is still to be made is worked out from `payments`, `refunds` and `invoice_documents`. PDFs are in `PRIVATE_DIR`, never in the public uploads folder. Company details come from the tax office's public web service, which needs no account.
- **Data download:** `apps/api/src/modules/export`. Data about other people comes from the functions behind the screens, and each field is listed by hand. A new table or column with personal data has to be added there, or to its list of what is left out.
- **Account deletion:** `apps/api/src/modules/deletion`. A row in `users` is never deleted: it would take bookings, other people's conversations and the spots that decide what is owed with it. It is emptied instead, with the status `deleted`. `erase.ts` lists what goes and what stays: a new table or column with personal data has to be decided there. Who paid is in `deleted_identities`, read only through `identity.ts`. An empty name means a deleted player: screens show it through `usePersonName`, emails and files through `lib/names.ts`. Every deletion logs "Account deleted" with the id, to repeat it after restoring a backup. `retention.ts` erases what was kept when its time is over, with the periods in `periods.ts`: the dialog and the last email state the same periods. `modules/results` holds match results: `service.ts` enters, answers and confirms them (the 15-second check confirms those nobody answered), `propose`, `answerChange` and `withdrawChange` correct a result that counts (the proposal waits in `match_results.change`, the result counts until it is accepted); `stats.ts` makes the profile statistics and the club ranking, and the one score rule is `checkScore` in `packages/shared/src/results.ts`. Results keep only ids, so a deleted player's name is gone and the others' statistics stay. `unused.ts` handles players nobody used for 3 years: `users.last_active_at` (a login, a visit, a new password) is kept to the day; a month before the three years end an email warns them, and a month later the account is deleted like any other, with its messages left. Any visit cancels the warning. A player with a booking, a match or money still going on, a suspended player, a club and an admin are never touched. Existing accounts count as used on the day migration 0019 runs.
- **Live updates** go through `apps/api/src/lib/realtime.ts` and `apps/web/src/stores/live.ts`.
- **Settings** for the API are listed in `apps/api/src/config.ts`. `docker-compose.yml` is for local development only.
