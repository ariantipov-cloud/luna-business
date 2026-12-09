# Mission 053: ordered Telegram Business connection state

## Outcome

Telegram documents `update_id` as the identifier for deduplicating updates and
restoring their sequence when deliveries are out of order. It also documents
that, after at least a week with no new updates, the next ID is random rather
than sequential ([Bot API Update object](https://core.telegram.org/bots/api#update)).

LUNA now stores the last applied Telegram update ID on each Business connection.
An enable or disable event changes that connection only when its ID is newer
than the stored ID. A smaller ID is allowed when the connection's last state
change was at least seven days ago, covering Telegram's documented sequence
reset without treating ordinary out-of-order delivery as a reset.

Disconnect events create or retain a disabled connection mapping when the
Telegram owner is already bound to a LUNA workspace. This disabled record is a
tombstone: if a delayed older connect event follows, it cannot enable message
routing. A newer connect event can enable the mapping again. Consent and pending
consent-command data are deleted only when a newer disable event is applied;
stale disable events do not revoke state from a later connection event.

Migration `0014_business_connection_update_order` adds a nullable watermark so
existing mappings safely accept their first update after upgrade. The regular
48-hour processed-update deduplication remains unchanged.

## Verification

- Synthetic in-memory and PostgreSQL tests cover a disconnect arriving before
  its older connect event, a later valid reconnect, preservation of consent
  after a stale disconnect, and a lower update ID after the one-week reset
  interval.
- Focused update and PostgreSQL repository checks passed: 18/18. The full suite
  (including Business-chat AI checks) passed: 128/128.
- TypeScript typecheck, lint, browser JavaScript syntax checks, secret scan, and
  `git diff --check` passed.
- Migration `0014` applied, rolled back, and reapplied in local PGlite tests.
- GitHub Actions CI run #94 passed for commit `ef384fd3c3ee91768ccd98b6821acd67a5bc5068`.
- Railway Development deployment `f34cfb04-b330-41dc-9633-66ab1e9eeae8`
  succeeded. Its log confirms migration `0014_business_connection_update_order`
  was applied; the API and PostgreSQL are online, there is no pending Railway
  work, and `/health` returned HTTP 200.
- No Telegram message, Bot API request, AI-provider call, or customer data was
  used for these checks. The owner still needs to reconnect the selected
  synthetic test chat to verify the live workspace mapping; that is independent
  from this state-ordering fix.

## Migration and rollback

Migration `0014_business_connection_update_order` adds a nullable `last_update_id`
to `business_connections`. Existing rows remain unchanged until Telegram sends
their next connection update. The down migration removes only this column;
rolling it back with the previous application code would restore the stale
enable/disable ordering gap.

## Remaining gate

Automated synthetic tests do not verify real Telegram webhook mapping or
Development database migration. No live Telegram check was performed.
