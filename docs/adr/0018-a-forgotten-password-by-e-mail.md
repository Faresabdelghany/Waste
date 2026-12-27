---
status: accepted
date: 2026-12-27
---

# A forgotten password is chosen again by e-mail

ADR-0017 had Auth mail one thing, a new Company's administrator's invitation, and left a forgotten password to the Supabase organisation's Owner, who set a temporary one through the Auth Admin API and handed it over out of band. With mail set up on the Pilot, the owner asked for the usual way: the person asks for a link and chooses a new password themselves.

## Decision

**A person asks for the link on the office app.** `/login` links to `/forgot-password`, which asks Auth to mail the address a recovery link (`POST /auth/v1/recover`, under the publishable key). No route of the API is involved and no key is added.

**The page never says who has a Login.** It answers the same for an address with a Login and one without. Only a request that itself failed is said: Auth did not answer, asked to slow down, or could not send.

**The link is the invitation's shape.** The mail links to `/reset-password` with the one-time token in the address's fragment, and the page asks Auth to verify it only when the person presses its button, then sets the password they chose and signs them in. Auth's own link is spent by the first GET, as ADR-0017 found. The invitation's page and this one are one component.

**It is every Login's, not the office's alone.** A Service Provider's account and a driver's sign in with the same Login, so the password chosen here is the one the Driver App takes. What a Login may then reach is unchanged: a deactivated User Account is still refused by the API.

## Considered options

- **The Owner keeps resetting passwords.** Nothing to build, but every forgotten password waits on one person and a temporary password travels out of band. Rejected by the owner.
- **Auth's default link and its redirect.** No page of ours to verify the token, but one scan by a mail filter spends the link. Rejected, as in ADR-0017.
- **A route of the API that sends the mail.** It could refuse by account state, but it would need the secret key for a mail Auth sends under the publishable one. Rejected.

## Consequences

- ADR-0017's "a forgotten password is the Owner's" no longer holds. The rest of ADR-0017 stands, and the Owner can still set a password through the Auth Admin API.
- Whoever reads a person's mailbox can take their Login. That was already true of an invitation.
- The page is public, so anyone can have Auth mail a link to an address that has a Login. Auth sends at most one mail a minute to an address, and all of Auth's mail shares the project's hourly limit, invitations included: a flood of requests can delay an invitation. No CAPTCHA is set; that is the next step if it happens.
- A recovery link also confirms a Login that was invited and never opened, so it works as a second way in for an invited administrator. The access token hook binds as on any first token.
- Auth's Reset password template becomes part of the product's behaviour and is kept in `supabase/templates/recovery.html`.
