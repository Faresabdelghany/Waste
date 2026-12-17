@AGENTS.md

# apps/site

The public marketing website: a static export (`output: "export"`), plain CSS in `app/globals.css`, on :3003. It reads no domain data and imports no workspace package.

- Every page is written to `out/` at build, so there is no route handler, Server Action or request-time read. A dynamic segment lists its pages in `generateStaticParams`: a feature page is an entry in `lib/features.ts`, which `app/[slug]` renders, not a file of its own.
- The copy follows `CONTEXT.md`, and what the pages share — the name, the description, the contact details — is `lib/site.ts`.
- The contact form posts to `/api/contact`, the Vercel function in `api/contact.ts`, which sends through Resend. It sits outside the Next app: `next dev` has no such address, so the form answers only on the published site. `deploy.sh` ships `api/` without a `package.json`, so the function imports nothing from npm, and `RESEND_API_KEY` and `CONTACT_EMAIL` are the Vercel project's, never the repository's.
- `deploy.sh` builds and publishes straight to production on Vercel (`vercel deploy --prod`); there is no preview step.
- `public/photos/SOURCES.md` names each photo's source and licence, and the deploy leaves it out of the published site.
