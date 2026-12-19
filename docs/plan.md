# Plan and decisions

## Decisions

- Launch in Romania, prices in RON, interface in Romanian and English.
- Booking is always free. Clubs absorb Stripe's card fee; the platform takes nothing.
- Each club connects its own Stripe account and is paid directly (Connect, direct charges, Stripe bills the club).
- Split payment: the organiser pays their share and saves their card. Unpaid shares are charged to it at the free-cancellation deadline, or at match start for bookings made or paid later than that.
- Each club sets its free-cancellation deadline, 24 h by default. No refund after it.
- Player level is chosen by the player, from 1 to 7 in steps of 0.5.
- Clubs register themselves and appear after an admin approves them.
- One club per club account for now.
- A court's own price wins over the general price; where it has none, the general price applies. Prices are whole lei per hour for the whole court. Time without a price cannot be booked.
- Each club sets how far ahead players can book, 14 days by default. A player can have 10 upcoming bookings.
- The price and the free-cancellation deadline are frozen when a booking is made. A booking is refused if the price changed since the player saw it.
- Clubs can write in their own calendar outside opening hours and on closed days. Closing a day does not cancel bookings already made on it.
- Times when the clocks change cannot be booked, because the length of the booking would be ambiguous.
- An invitation does not hold a spot: spots go to whoever accepts first. At most 10 unanswered invitations per match.
- Only the organiser invites, removes and cancels. Others can leave. Someone who was removed can only come back by invitation.
- Open matches: the organiser picks the level range and whether people join directly (default) or ask first. Invitations and links ignore the level.
- Friends and people who joined the same match can message freely. A stranger can send one message, which opens the chat when it is answered. The sender is not told about a refusal.
- Players are found by name, with photo, level and side, never by email. They can hide from search; friends still find them.
- Blocking works both ways and is silent: to the player who was blocked, the other looks like someone suspended. Two players who blocked each other cannot join the same match or be invited into it, and are not told why. If both are in already, both stay and still share its chat. A report includes the last 20 messages between the two people, and works about a suspended player too. Block and report are offered wherever another player appears (profile, conversation, a match's players), for anyone, also someone suspended, so they give nothing away. Blocking back is possible; whoever blocked first keeps looking suspended to the other until they unblock.
- Anyone logged in can download their data as a ZIP with JSON, photos and PDFs, after typing the password again. It holds what the screens show that person, without their page limits, and never more about other people: received messages are in it, a block looks like a suspension, and a chat someone left only gives their own messages. Clubs get their club, not their customers. The file says what it leaves out and where to ask for it. Reports about a person are only handed out on request, case by case, without who reported.
- Players delete their account themselves, at once and with no undo, after seeing what it does and typing the password. It is never refused: future bookings are cancelled and matches left by the normal rules, as of that moment, and money that is moving settles afterwards. What stays for others has no name: matches played, and messages unless the player takes them away, which hides them at once and keeps them reportable for a while. Who paid online is kept apart, only to settle money and for legal claims. The saved cards are deleted at Stripe once the money settled, never redacted, because redacted payments cannot be refunded.
- What is left of a deleted account has an end: who paid 3 years after the last match, payment or refund (Codul civil 2517); requested invoices and amounts 5 years from 1 July of the next year (Legea 82/1991 art. 25); hidden messages 30 days; other messages while someone in the conversation has an account; reports 6 months after closing; the proof of deletion 3 years. Who deletes while suspended cannot register that address again for 3 years: only a keyed hash of it and the reason are kept, and an admin can allow it again.
- Suspended players download their data or delete the account through a link that an admin sends to the account's own address, so that no admin sees the data. Club and admin accounts are deleted by hand, on request.
- A match's chat room follows its player list: leaving or being removed closes it at once.
- A notification that arrives while the app is open also shows as an alert under the header, with a button for the next step, a ringing bell and the number in the tab title. A free court from the waiting list, a match invitation and a result to confirm stay until the player closes them, the others fade after 15 seconds. Three at a time, at most 10 queued (the rest are in the bell only), none while the bell's list is open. A message from someone else is an alert too, with a button to answer; not for the chat that is open, and a newer one from the same chat takes the place of the one waiting. No sound, and nothing outside the open page (no browser or push notifications) for now. On the club page, a court given back at a time the player waits for shows at once.
- Every browser has one live connection that only receives. Everything people do goes through the normal API, with its checks and limits.
- Clubs always accept at least one of: online, at the club. Clubs without online payment keep working as before.
- Online bookings keep the court for 10 minutes. Starting another booking gives up the one before, except in the seconds (at most 90) while its payment page is still being made.
- Split: the price is divided by the spots of the court (4 or 2), free or not. The organiser pays their part first and covers whatever is unpaid at the deadline, also for guests and empty spots. They can pay the rest earlier.
- Until the deadline, whoever leaves gets their part back. Afterwards nothing is returned, and a player who paid cannot be removed.
- Cancelling after the deadline returns nothing and collects the rest. If the club cancels, everyone gets everything back.
- If the organiser's card is refused, the booking stays, the club sees what is missing, and the organiser cannot book again until it is paid.
- If the saved card cannot be charged for another reason (Stripe does not answer or refuses our key), the app tries again after 2, 4, 8… minutes, at most 10 times in about 17 hours. Admins get one email after about half an hour. It never sends again after 23 hours: Stripe recognises a repeated charge for only 24, so a later one could take the money twice. Then it looks the charge up among the customer's payments at Stripe: if it went through it is recorded, and only if there is none does it count as a refused card.
- A charge whose end is unknown, because Stripe does not say or it is still processing, stays open however long that takes. The app asks again at least once an hour and admins get an email. The organiser cannot pay the rest meanwhile, so that they cannot pay twice.
- A refund that Stripe refuses is tried again for almost three days. If it still fails, or the player's bank sends the money back later (up to a month), the player, the club and the admins get an email. The app does not try again: the club has to return the money another way.
- A day before the deadline, whoever has not paid gets one reminder.
- The app issues no invoices. The club is the seller: it makes them in its own software, which can also send them to e-Factura, and notes the number here. Otherwise one payment could get two invoices.
- An invoice for an online payment is made only when the player asks, while paying or up to 30 days later, as a private person or a company. This rests on online payments getting a fiscal receipt from the club's cash register; an accountant has to confirm it before launch.
- Everyone who pays asks for their own part. The rest taken from the saved card has the same buyer as the organiser's first payment.
- Money returned before the invoice makes it smaller or unnecessary; money returned afterwards needs a credit note. The club gets one email for each and one reminder after 3 days. When a request changes or is taken back the club gets an email too, at most one an hour for each payment.
- Private buyers give their county and place, the street if they want, and never their CNP. Company details are filled in from the tax office's public register and can be corrected.
- Invoice PDFs are private: only the player who paid and the club can download them.
- Money that arrives for a payment the app had given up is recorded and returned in full. The player gets one notification about it, no email. Without the webhook this is only noticed when the player comes back from paying.
- Anything paid twice or too late is returned automatically. Stripe's fee for a returned payment is lost for the club.
- A refund the club makes in its own Stripe dashboard counts as the club lowering the price: the booking stays, nobody is charged for that amount at the deadline, and it shrinks the invoice or asks for a credit note like any refund. It needs the webhook.
- Scheduled work (holds, deadlines, refunds) is found in the database every 15 seconds instead of using a job queue: nothing can get lost between two systems.
- A player account nobody used for 3 years (no login, visit or new password) gets an email a month before the end of the third year, and is deleted a month later, with the normal deletion: messages stay as "deleted player". Any visit in between cancels it. Not touched: players with a booking, match or money still going on, suspended players, clubs and admins. 3 years is a rule of ours (GDPR 5(1)(e)), not a legal period.
- A player can wait for a time with no free court: a day, a start and a length, on any court of the club. Where a court is free they book it instead. When a court is given back (a cancellation by the player or the club, a payment page that ran out, a deleted account), everyone waiting for that time gets a notification and an email, within 15 seconds. Nothing is held and nothing is booked for them: whoever books first has it, and the message says so. A list holds 25 players and a player waits for 10 times at most. A time that is full again tells them again the next time. Whoever gets a match at that time, or is suspended, is not told, and an entry ends when its time starts. Clubs see how many wait for a time, never who. Entries are in the data download and erased with the account. Players ask from the club page, where a full time shows a bell instead of being crossed out, and see and leave their list under "Rezervările mele" (the tab "Așteptare"). Clubs see the numbers under their calendar.
- Anyone can search clubs and see free times; booking needs a player account.
- Approved clubs can change anything without a new approval.
- Login with email and password. Google later.
- Registration sends an email and the account is created when its link is used, where the password is chosen. No form reveals whether an address has an account, so every account has a proven address.
- Double booking is prevented by the database: one row per court and 30-minute block, with a unique key.
- Times are stored in UTC, money as whole bani.

## Phases

1. **Foundation: done.** Docker, accounts, confirmed addresses, password reset, player profile, two languages.
2. **Clubs: done.** Club profile, photos, courts, opening hours, closures, prices, durations, free-cancellation deadline, approval by an admin.
3. **Booking: done.** Club search, free slots, reservation, cancelling, club calendar, manual bookings and blocks, emails. Bookings are confirmed at once and paid at the club until phase 4.
4. **Payments: done.** Full and split payment, refunds, pay at the club, saved card for the rest, simulated mode without keys. Checked against Stripe's mock server. Clubs are connected through Stripe Accounts v2. In a real Stripe sandbox, connecting a club, a full payment, a player's part of a split payment, a refund (also after Stripe first refused it), a refund that failed later, charging the saved card at the deadline, a refused card, a saved card refused later, and the webhooks for payments, failed refunds and account changes all worked with it.
5. **Social: done.** Invitations, guests, invite links, friends, open matches, messages, match rooms, notifications, block and report, suspending players. Built before phase 4, so payments can be split between real players.
6. **Finish: done.** Favourite clubs, add to calendar, full browser tests, mobile polish.
7. **Invoices.** One step at a time:
   - **On request: done.** Players ask, clubs make the invoice in their own software and note the number, with the PDF if they want. Credit notes in the same way.
   - **Receipts: done.** Online payments and refunds by day for the club's cash register, with a CSV export. Until the accountant answers: payments with an invoice request are counted apart, and refunds are on the day they were decided.
   - **Refunds made in Stripe's dashboard: done.** Noticed through the webhook, counted as a lower price.
   - Later, if clubs get many requests: a connection to SmartBill or Oblio.

## Later

Recurring bookings, club reviews, tournaments and lessons.

## Match results

Modelled on Playtomic's rules, with tennis' scoring for the ratings later.

- **Done: results, statistics and club ranking.** After a match, one player enters who played with whom and the score (best of 3 sets, or one set; a super tie-break to 10 may decide the third). A score is checked by one function, `checkScore` in `packages/shared/src/results.ts`, which the form, the API and `POST /api/matches/score/validate` all use. One of the other team says it is true, or it counts by itself after 24 hours; if they turn it down, anyone can enter it again for a week after the match. 
- **Done: correcting a result that counts** (so nobody has to write to support, as on Playtomic). For a week after the match any of the four proposes another score or other teams. It is only a proposal: the result, the statistics and the ranking stay as they were until one of the team that the proposal puts against the proposer says yes. Silence never accepts a correction: an unanswered one is dropped after a day. A correction made on the last day can still be answered after the week. It can be turned down, taken back by who made it, and made again, also after an accepted one. When the other team is only guests it counts at once. `changedAt` records that a result was corrected.
- A result is friendly or competitive, chosen when it is entered. A match with a guest is always friendly; with only guests on the other team it counts at once.
- Statistics (profile): played, won, lost, sets, form, who they played with and against most. Only confirmed results.
- Club ranking (club page, players only): 100 points for a win and 25 for each set won, in competitive matches at that club, for the last 30 days or all time. It is a reason to book at the same club. Players who cannot be found by name, who blocked or were blocked by the viewer, and deleted players are left out.
- **The level (done).** Computed from confirmed competitive matches only, starting from the level a player declared (`start_level`). Each match raises or lowers it by how far the result is from what the two teams' levels predict (Elo on team averages, with the share of games won as the score, as UTR does), and by how sure the app is of each player's level: new players move more, and reliability grows with every match (and with how settled the opponents are). It stays between 1.0 and 7.0 and is shown with one decimal.
  - It is computed by replaying: `Ratings` takes a lock, and plays every confirmed competitive result from the earliest one that was marked (`rating_pending`) in the order the matches ended. What each match did to each player is kept with the result (`level_before` and `level_after`, and the same for reliability). So a result that is corrected, made friendly, or confirmed late fixes every level after it by itself. Marked in the same transaction that confirms or corrects a result, worked in right after and again by the 15-second check.
  - The declared level can be changed until a match counted for it. Then the API answers `level_locked` and the profile shows the computed level and how sure the app is of it.
  - A player with no declared level starts at the average of the others in their first match (or 4.0), with reliability 0.
  - The profile shows the level after each of the last 20 matches, and a match shows what it did to the viewer's level. The download has the declared level and the reliability.
  - The numbers (`rating.ts`) are a starting point: they should be looked at again with real matches.
- Open: entering results again and again with the same friends can farm the ranking. A result corrected after its level was computed has to recompute the levels after it: the level should be computed by replaying the confirmed results in order, so a correction fixes it by itself.

## Before going public

- Set `TRUSTED_PROXIES` to the load balancer's addresses (the API does not start in production without it), and make sure the API can only be reached through it. Rate limits depend on this.
- With more than one API server, add the Redis adapter for Socket.IO and sticky sessions, or live messages only reach people on the same server.
- Serve the web app with the headers from `apps/web/security-headers.ts`. Payments happen on Stripe's own pages, so no Stripe address is needed there.
- **Done:** Check that Accounts v2 is available for the live Stripe account: some of Stripe's guides still show a preview version.
- **Done:** Set live Stripe keys and a webhook for connected accounts. Without the webhook, failed refunds and restricted club accounts go unnoticed.
- Have an accountant confirm: a private buyer gets an invoice only on request; whether a payment with an invoice needs a receipt too; that county and place are enough for a private buyer; how a returned payment is recorded on the cash register.
- Have a lawyer check the terms for saved cards and cancellations.
- Independent security test before real payments.
- Set `PRIVACY_EMAIL`, which the data download names, and answer requests sent there.
- Have a lawyer check what the data download leaves out.
- Set `EMAIL_HASH_KEY` and keep it. Keep logs and backups 30 days, and after restoring a backup run `account:delete-again` for the deletions made since.
- **Done:** The live Stripe key needs write access to Customers, to delete saved cards.
- Terms and privacy pages, a real email provider, production images and hosting.

## Loading states

- First load: a skeleton with the size and shape of the real content (`Skel` inside the same markup, wrapped in `LoadState`). It holds its space at once and becomes visible after 200 ms, so fast loads do not flash.
- Changing a choice on a visible page: what is known stays (`useKeyedLoad` also keeps what was loaded before); what is outdated stays in place, dimmed (`.stale`) and not clickable.
- What may or may not exist, such as photos, goes below what people use.
- Buttons show their own progress. Changing pages shows a thin bar at the top.
- `e2e/loading.spec.ts` slows the API down and fails when something moves. New pages belong in it.
