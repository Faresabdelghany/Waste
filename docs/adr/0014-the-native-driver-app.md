---
status: proposed
date: 2026-12-18
---

# The native Driver App

The Driver App has been a page of the web (`/driver`) since the Pilot began: installable, offline through IndexedDB and a service worker, against the API's driver door. A page cannot do three things a driver's day needs. It gets no position once the screen is off or another app is in front, so a Route's track has holes wherever the phone was in a pocket. Its storage is the browser's to evict, and iOS evicts it. And it is not in the stores a Company's phones are managed from. ADR-0004 decided the driver app is Expo with PowerSync; this is the ADR that builds it, and it does not build it as ADR-0004 drew it.

We decided that `apps/driver` is an Expo application for Android and iOS, and that it talks to the same driver door as the web's Driver App, with ADR-0004's command discipline unchanged: no PowerSync. The Pilot's hosting (ADR-0008) has no machine for PowerSync's service, which is the condition under which ADR-0004 named its fallback, a hand-built SQLite outbox, and the door already is the server half of one: device-minted ids, idempotent receipts, rejections kept and told. So the phone keeps the Command Queue and the display cache in two SQLite files, and its session in the system's keystore. The controller that reads, queues, drains and records positions is not written twice: it moved out of the web into `@waste/driver-app`, over `@waste/client`, and each surface hands it its own storage, clock, randomness and position source. The web's Driver App stays, on the same controller, for a phone that cannot install the app and as the office's way to see what a driver sees.

The app records a Route's positions with the screen off. #344 decided that positions are recorded only while the route's screen shows, because a page can promise nothing more; for the native app that is reversed for an open, unpaused Session and for nothing else. It runs under the "while using the app" permission — Android's foreground service under a notice the driver sees, iOS's location background mode under the system's indicator — and never asks for "all the time". Pausing, ending the Route or signing out stops it, and what is kept of a fix, and for how long, is unchanged (`POSITION_RULES`, #381).

## Considered options

- PowerSync, as ADR-0004 drew it. Not now: it needs a hosted service and logical replication the Pilot does not run, and it would replace a door that works with a second write path to test. The `wms_sync` role and its publication stay in the schema; adopting PowerSync later replaces the two stores, not the commands.
- Wrapping the web page (Capacitor, or a Trusted Web Activity). Rejected: a web view's storage and background limits are the page's own, so it buys the store listing and none of the three things above.
- A second controller written for React Native. Rejected: the rules of the queue — order, the drain, what a rejection keeps — are where the bugs were, and two copies would drift.

## Consequences

- The shared controller is constrained to what both a browser and Hermes run: no DOM, no `crypto` global, storage and position behind interfaces. A change to it is tested on both stores.
- A build, a store listing and a release train exist beside the web's. A driver's phone runs the version it installed, so the door must keep answering commands of builds still in the field: a command body is changed additively.
- Android's foreground-service-location declaration and iOS's background-location review are obligations of each store submission, in the words the app shows the driver.
- iOS is built on a Mac with Xcode or on EAS; the repository's CI builds neither platform's binary yet.

## Amendment, 2026-12-22: the web's Driver App is removed

The web's Driver App does not stay. Each screen had to be built twice, and the redesign of the app would have been built twice too. `apps/driver` is the only Driver App. The web has no page for a driver and opens no session for an account that could only drive; `/login` sends them to the phone app, which signs in with the same account. The driver door, its commands and `@waste/driver-app` are unchanged.

- A phone that cannot install the app has no way to drive a Route, and the office no longer has a page that shows what a driver sees.
- Actions a phone had queued in the web's Driver App and not sent are not sent any more: every driver opens it with a connection, until nothing waits, before the release that removes it.
- `apps/web/public/driver-sw.js` stays as a worker that removes itself, for phones that still run the old one.
