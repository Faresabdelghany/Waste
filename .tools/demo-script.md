# Demo click-path: planning, collection, Driver App, fleet

Two browser windows, each on its own address, so the two sign-ins don't replace each other:
- **Office** window (laptop size): Fares Abdelghany, Kystbyen Renovation.
- **Driver** window (phone size, or a real phone): Mads Jensen.

On the Pilot, use two different browsers (or one normal and one private window). In one browser, signing in as the driver signs the office out.

⚠ = known risky, with its workaround.

## 1. Planning (Office)
1. Sidebar → **Route Studio** → **Route Schemes** tab. The client sees the list of schemes.
2. Open **RS-Central · Week A**. The client sees project Copenhagen Central, Mon–Fri, its collection group (vehicle WH-24, driver Mads Jensen, rule "Residual · Rear loader"). (The empty "Owner" row is gone.)
3. **Holidays** tab. Danish public holidays, with Christmas and New Year shown as skipped collections.
4. **Generate routes** → keep the 7-day window → **Generate**. The **Routes** tab lists the run ("Succeeded", with routes refreshed or "No route changed") and the next collections, with holidays marked "Skipped".
   - ⚠ The orange **Attention** badge next to the status comes from overlapping schemes. If asked: "it flags rules that match the same containers". Don't click it.

## 2. Routes and dispatch (Office)
1. **Routes** tab → open a **Planned** route (for example the first future RC- route of RS-Central). The client sees the stops, Route information, and **Map** (click "Map" to expand: stops, depot and unloading station).
2. **Actions → Assign**. Pick a **Trailer** (WH-T12) and an **Unloading station** (ARC Amager) → **Assign**. A green toast appears, and the panel shows the trailer and station. The pickers offer only the route's project's fleet.
3. **Dispatch** → confirm. The status becomes **Ready**, with "Dispatched at".
4. Ad-hoc route: Routes tab → **New route**. Project Copenhagen Central, today's date, depot Nordhavn, vehicle **WH-31**, driver Mads Jensen. **Tick "Plan the crew beside another route of the day: confirm the same day"** → **Create route**.
   - ⚠ Without the tick, the server refuses when the driver already has a route that day, with a red message ending "confirm the same day to plan Mads Jensen on both". Those are the words at the end of the box's label. The dialog has already closed, so open New route again and tick the box.
5. On the new route: **Actions → Add stop** → Collect "A container" → Container **BIN-91005** (Glass, which WH-31 carries) → **Add stop**. Then **Dispatch**.
   - ⚠ Pick a container whose waste fraction the vehicle carries: WH-24 Residual/Mixed, WH-31 Glass, NR-08 Organic, NR-12 Paper. Otherwise the server refuses with "has no compartment for …". "No stock record" beside each container only means no warehouse movement yet, not an error.
6. **Live Operations** tab: the board of today's active routes.

## 3. Driver App (Driver window, phone size)
1. Sign in as Mads Jensen. He lands on **Your routes**: today's routes, each with its planned vehicle preselected.
2. On a Ready route of today, **Start route**. The badge turns **Active**. Tap **Open route**.
3. Stop 1 → **Complete**. The counter goes up.
4. Stop 2 → **Skip** → reason, note → **Skip stop**. It shows "Skipped · Inaccessible".
5. Stop 3 → **Fail** → reason **Contamination** → add a **Photo** (phone camera) → **Fail stop**.
   - ⚠ On the Pilot, a red "Photos and signatures are not stored on this deployment" banner means `SUPABASE_SERVICE_ROLE_KEY` is not set in Suga. Check this before the demo, or skip the photo.
6. **Report a problem** → Safety, "Road works" → **Report problem**. A green line under the route says "Problem reported to the office." (offline: "Problem saved on this phone…"). It shows up in the office as a ticket.
7. **Pause** (badge "Paused") → **Resume**.
8. **Record unload** → gross 14200, tare 11800 (net fills in as 2400) → **Record unload**. A green line says "Unload recorded."
9. Offline: switch the phone to airplane mode, complete a stop. The banner "Can't reach the server · 1 action waiting" appears. Switch it back and tap **Retry**: the banner clears and the counter goes up.
10. **End route** → "N stops not done will be marked skipped" → **End route**. The route shows **Completed**.

## 4. Outcomes back in the office (Office)
1. Open the same route (Routes tab). Each stop shows its outcome and reason; status **Completed**, with started and completed times.
2. **Tickets** tab on the route: missed-collection tickets for the failed and route-ended stops, plus "Problem reported: safety".
3. Click the failed stop's ticket title (or **Open** on the right). The client sees it opened via the Driver app at High priority. In the right panel, scroll down to **Evidence**: outcome, the **photo**, and "The reply quoting the record", a ready-made customer answer. The status buttons (Start, Complete…) resolve it.

## 5. Fleet (Office)
1. Sidebar → **Fleet** → **Vehicles**: types, depots, owners (company or NordRen ApS), fractions, fuel.
2. **Drivers**: licence class and expiry per driver. Lars Møller's reads "C · Expired · valid to 2026-09-05": an expired licence is flagged in the list.
3. **Vehicle Planning**: empty in the seed ("No allocations"). Skip it.

## 6. Other screens
- **Dashboard**: collection rate, missed pickups, routes on time, tickets, charts. Works.
- **Map Planning**: the map takes about 10 seconds to draw its streets; the markers come first. Wait before talking.
