# Mission 085 — Ground numbers in marketing ideas

## Problem and scope

Live marketing campaign drafts already reject numeric tokens absent from the
owner-reviewed brief. Marketing strategy ideas had strict response shape but no
equivalent check, so a provider could return an invented numeric discount,
price, or other claim. This mission applies an equivalent bounded guard to
each idea title, goal, and audience, using only the business and selected
service facts reviewed for that request. It does not modify the provider
request, price quote, reservation, or mock-preview path.

If any idea contains an unsupported numeric token, all ideas are withheld and
the existing safe error is returned. The owner-facing explanation says the
provider call may already have consumed credits; no automatic retry is added.
The guard runs for both selected live providers after the response is parsed.

## Verification and limitations

Synthetic provider responses cover both OpenAI and xAI adapter paths, approved
numbers, unapproved numbers in every output field, and exactly one request per
attempt. A local authenticated HTTP test exercises the free preview followed by
one synthetic provider response, verifies that no idea content is returned on
rejection, and checks the existing cost warning. No live provider or Telegram
requests, customer data, deployment, or merge are part of this mission.

Local verification: focused marketing/error tests 23/23; complete suite
178/178; lint, typecheck, browser syntax, secret scan, and diff check passed.
This evidence uses synthetic responses and does not prove live model behavior.

This is a literal ASCII numeric-token check, not semantic verification: a
number present in the supplied facts can still be applied to the wrong claim,
and spelled-out numbers, non-ASCII digits, invented nonnumeric statements,
misleading claims, and false scarcity are not reliably detected. The owner
must review all ideas. Changes to fact data or quote remain subject to the
existing pre-dispatch review and spend gates.
