# apps/driver

The native Driver App (ADR-0014): Expo (SDK 58, expo-router, New Architecture, React Compiler on) for Android and iOS, on the API's driver door. It is the only Driver App: the web's was removed. The rules it runs are `@waste/driver-app` and `@waste/client`; a comment that compares a screen with the web's names that removed app.

## Where things are

- `src/phone.ts` is the only module that names the native modules and hands them to the rules: the session over the keystore, the controller and the unsent messages over their SQLite stores, the location service, the randomness. `src/wiring.ts` keeps the session and the controller in step (token refresh on a clock, waking, the open session's route watched from every screen, sign-out). `src/session.ts` is the phone's session: the web's rules, no tabs, and a refresh Auth could not answer ends nothing.
- `src/storage/` — the Command Queue, the display cache and the driver's unsent messages as SQLite, a file each, behind `Sql` (`sql.ts`), which runs a connection's statements one at a time. `src/device/` — one adapter a native module: positions (`geolocation.ts`, the task in `position-task.ts`), photos, the keystore, the buzz (`haptics.ts`).
- `src/screens/` — `route-screen.tsx` is one map with one card on it: `route-content.tsx` has what the card says of the route, `route-sheets.tsx` what it turns into (all stops, options, Add), and every `*-page.tsx` and `stop-pages.tsx` a full page over it. `src/ui/` holds the only parts and colours a screen uses: `kit.tsx`, `form.tsx` (fields, the number pad), `drive.tsx` (the map's card and bars), `route-map.tsx` (MapLibre on OpenFreeMap's tiles, coloured by `theme.ts`), and `theme.ts`, day and night. The font is Figtree, built in by `app.config.ts`. `src/app/` is expo-router's routes, each a line or two.

## Rules

- Copy and rules a screen needs live in `@waste/driver-app/route-view`, `stop-view` and their neighbours, never in a screen.
- What the driver presses at a stop shows at once (`withTaps`) and a rejection takes it off again; nothing on the phone judges a press: no local `decide`.
- Complete is held on the phone for its Undo, since the server never opens a completed stop again. Whatever leaves the app from a screen calls `sendHeld` first, and the provider does when the app goes to the background.
- A message to the office is on the disk from the press (`@waste/driver-app/message-outbox`) and goes from any screen; one refused is kept until the driver sends it anew or dismisses it.
- A page opened from a page is drawn inside it: a phone is not asked to raise one modal while another falls, which iOS drops.
- The contracts are imported as types only; ESLint refuses `zod` and every server-only package here.
- Hermes has no `crypto` global: ids are minted through `device/random.ts`, handed to the controller as `fill` and `mintDeviceId`.
- Positions run under the "while using the app" permission alone, as a foreground service on Android and the location background mode on iOS; the app never asks for "all the time", the microphone or the photo library (`app.config.ts` blocks what a library's manifest would add).
- A native module is imported only by `phone.ts`, a `device/*` binding or the part that draws it (the camera in `photo-page.tsx`, the map in `route-map.tsx`). Everything else takes what it needs as an argument, so it is tested without a phone.

## Commands

- `pnpm --filter @waste/driver test` — the rules on `node:test` (`*.test.ts`; the SQL stores run on Node's own SQLite), then the screens on jest-expo with React Native Testing Library 14, whose `render` and `fireEvent` are awaited (`*.test.tsx`). A screen's test renders on `testPhone()` (`src/testing/render-phone.tsx`): the real session and controller over the shared fake door.
- `e2e/` runs against a real local stack and never in `pnpm test`: `test:live` is the phone's logic on Node against the real driver door, Auth and Storage (seconds), `test:emulator` the Maestro flows on an Android emulator with the built app. Neither is named after a turbo task (`test:e2e` is the web's), or CI would run it. `e2e/README.md` says what each needs.
- `pnpm --filter @waste/driver start` needs a development build on the device (`expo run:android`, or EAS): the app does not run in Expo Go, which has no background location.
- The build reads `EXPO_PUBLIC_WASTE_API_URL`, `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (and `EXPO_PUBLIC_DRIVER_STOP_PHOTOS`) from `apps/driver/.env` or the shell, inlined at bundle time; unlike the web it calls the API's own origin, with no proxy. `README.md` has the local run and the store build.
- `android/` and `ios/` are written by `expo prebuild` from `app.config.ts` and never committed. The icons are drawn by `scripts/icons.mjs` into `assets/`; rerun it after a change of drawing.
