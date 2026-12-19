# The Driver App against a real stack

Two suites drive the native Driver App against the local stack, the API and the worker — neither runs in `pnpm test`, and both refuse anything but this machine.

| Suite | What runs | What it proves |
| --- | --- | --- |
| `live.test.ts` | The phone's logic as `src/phone.ts` composes it — session, wiring, controller, the two SQLite stores, positions, pictures — on Node, with Node's SQLite and a scripted location service in place of the native modules. | Every command of a driver's day is taken by the real driver door, Auth and Storage; taps made with no signal survive the app being killed and are sent in order afterwards. Seconds, no emulator. |
| `flows/*.yaml` | The built app on an Android emulator, driven by [Maestro](https://maestro.dev). | The screens, the native modules and the build itself: sign-in, the keystore, SQLite on the device, the location service and its notice. |

## What both need

1. The local stack with its Logins (`pnpm stack:start`), the API and the worker (`pnpm dev`, or the two `start` scripts) — the worker generates the route.
2. Three values in the shell:

   ```sh
   export E2E_API_URL=http://127.0.0.1:3001
   export E2E_SUPABASE_URL=http://127.0.0.1:54321
   export E2E_SUPABASE_ANON_KEY=<ANON_KEY from `supabase status -o env`>
   ```

`prepare.ts` readies the day: it signs in as the seeded administrator, cancels a route an earlier run left open for the seeded driver (Mads Jensen), generates the seeded scheme and dispatches one of its routes to him for today — the API e2e suite's `dispatchedRouteFor`, without a browser. Each run uses up one planned route; when none is left it says so, and the stack is reset (`pnpm db:stop --no-backup`, `pnpm stack:start`).

## The live test

```sh
pnpm --filter @waste/driver test:live
```

It calls `prepare.ts` itself. Without the three values it is skipped.

## The emulator flows

They need JDK 17, the Android SDK with an emulator image, and Maestro on the `PATH` (or named by `MAESTRO_BIN`).

1. Point the build at the stack in `apps/driver/.env` (the addresses the emulator will reach through `adb reverse`):

   ```sh
   EXPO_PUBLIC_WASTE_API_URL=http://127.0.0.1:3001
   EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<the same publishable key>
   ```

2. Build and install a release build that may talk plain http to this machine, with the emulator running:

   ```sh
   DRIVER_ALLOW_CLEARTEXT=true pnpm --filter @waste/driver exec expo prebuild --platform android --clean
   pnpm --filter @waste/driver exec expo run:android --variant release
   ```

3. Run the flows:

   ```sh
   pnpm --filter @waste/driver test:emulator
   ```

`run.ts` readies the route, opens the emulator's way to the API and Auth (`adb reverse`), and runs the flows in order. Between the second and the third it closes that way, so the flow in between runs with no signal: the taps wait on the phone, the app is stopped and opened again on its kept copy, and the last flow sends them. At the end it reads the route back as the office does: its status, each stop's outcome, and the track the phone recorded.
