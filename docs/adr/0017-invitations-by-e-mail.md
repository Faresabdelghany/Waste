---
status: accepted
date: 2026-12-27
---

# A Company's administrator is invited by e-mail

Until now nothing was mailed and every Login on the Pilot was made by hand: the Supabase organisation's Owner created it in the dashboard and handed a temporary password over out of band (#129, #150). That held while the people were a handful of testers. A Platform Operator now adds Companies in the app (ADR-0015), and each new Company waited on the Owner before its administrator could sign in. Automated invitation was the recorded direction ("Gate B", `supabase/README.md`); the owner asked for it for a new Company's administrator.

## Decision

**Adding a Company e-mails its administrator an invitation.** Once the Company has committed, the API asks Supabase Auth's admin API to invite the address (`apps/api/src/login-invitations.ts`). Auth makes the Login, unconfirmed and without a password, and mails the invitation. The call is made after the commit and outside every transaction, and its failure never undoes the Company: the answer says the mail did not go and why. A Platform Operator can send the invitation again, or have the API make the link and hand it over themselves, which is the way in wherever mail is not set up or did not arrive. All of it stands behind the operator's door.

**Auth sends the mail; the repository names no mail provider.** Which SMTP service carries it is a setting of the Supabase project, the Owner's to make in the dashboard and to change without a release.

**The API holds the project's secret key for this.** It already held it for the proofs' Storage. The key stays server-side, is never logged and never reaches the web. A deployment without it adds Companies as before, sends nothing, and says so.

**The link opens a page of the office app, and only a button press spends it.** The mail links to `/invitation` with the one-time token in the address's fragment, which is sent to no server. The page asks Auth to verify the token when the person presses its button, then sets the password they chose, and they are signed in. Auth's own link is spent by the first GET, which a mail scanner makes before the person does, so it is not used.

**A Login that already has a password is left alone.** Auth refuses to invite a confirmed Login, and the API reports that the address has one. Its holder signs in with the password they have. No route here sets or resets a password.

**The access token hook binds as before.** Verifying the link issues the Login's first token, and the hook binds the Login to the one open Invitation carrying its address, as on any first sign-in.

## Considered options

- **The Owner keeps making every Login.** No key use and no mail to set up, but every new Company waits on one person, and a password travels out of band. Rejected by the owner.
- **`createUser` with a password the operator types.** No mail needed, but the operator learns the administrator's password and has to pass it on. Rejected.
- **A mail provider called from the API or the worker.** A second secret and provider code to keep, for a mail Auth already sends. Rejected for now; the worker's customer messages remain their own decision (`MESSAGING_PROVIDER`).
- **Auth's default link.** One scan by a mail filter spends the invitation. Rejected.

## Consequences

- "The Pilot's Logins are the Owner's" no longer holds for a Company's administrator: such a Login is made by an invitation a Platform Operator caused. Every other Login is still the Owner's, and so is a forgotten password.
- Auth's mail settings on the Pilot become part of the product's behaviour: custom SMTP, the Site URL, the invitation's template and how long a link lasts. They are written down in `supabase/README.md`, and the template is kept in `supabase/templates/invitation.html`.
- An invitation link is a credential for a new account until it is used. It works once, lasts a day at most, and the next invitation or link for the address ends it.
- A Login already bound to another Company's account cannot open the new one, as before: one Login is one account. The invitation for such an address stays open.
- Inviting from Settings › Users & roles, and a forgotten password by mail, are not built.
