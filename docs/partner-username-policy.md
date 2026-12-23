# Partner username policy

Usernames are public handles. They are not account identifiers.

## What never changes

- The partner UUID.
- The referral code used by existing `/r/<code>` links.
- Sponsorship, opportunity ownership, commissions, payout records, and historical attribution.

Changing a username only changes the public handle used in newer links.

## Format

- 3 to 24 characters.
- Letters and numbers, with single hyphens allowed between them.
- Stored and compared in lowercase. `Ada` and `ada` are the same username.
- No spaces, punctuation, or lookalike-only names.

## Reserved and blocked names

Usernames that match admin routes, Ivara brand terms, staff roles, or a short blocklist of misleading or offensive terms are rejected. The check runs on the server, not only in the browser.

## Changes

A partner may change their username from Settings.

- The previous username is retired immediately.
- Retired usernames stay reserved forever and cannot be claimed by anyone else.
- A visit to an old `/r/<old-username>/...` link is attributed to the same partner and then sent to that partner’s current handle when one exists.
- Rapid repeated attempts are rate-limited.

## Privacy

Referral and invitation pages do not show a partner’s email or legal name. A username is shown on an invitation page only when that partner has explicitly allowed it.
