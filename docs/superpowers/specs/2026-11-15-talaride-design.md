# TalaRide — Design

Date: 2026-11-15
Status: approved by owner, 2026-11-15

## Intent and why

TalaRide is a personal car-care companion for one owner, who may have several vehicles. It is used from Android and iPhone through the web browser and is installable as a PWA. The owner is building it for their own use, so they can:

1. Get notified when maintenance is due.
2. Keep track of the shops and mechanics they go to.
3. Know which parts were replaced, when, at what mileage, and by whom.
4. Find automotive shops and mechanics nearby.

Region defaults: Philippines. Defaults are kilometers, PHP, and the Asia/Manila timezone. The distance unit can be changed for each vehicle.

## Goals (first build)

1. **Reminders that reach the phone.** A reminder fires on a date threshold, a distance threshold, or both. It is delivered by web push on Android and iOS, with email as a fallback.
2. **Service history.** Maintenance and repair events record the date, odometer reading, shop, costs, receipt photos, and the parts replaced. Each part records its brand, part number, condition, cost, and warranty.
3. **Part lookup.** "When was X last replaced?" can be answered for any part or service type, with its date, mileage, shop, and cost.
4. **Personal shop list.** Each entry has contact details, a location, and notes. Every service event links to a shop, and each shop's page shows its history.
5. **Nearby search.** A map/list search for car repair shops near the current location. Any result can be saved to the personal shop list.
6. **Offline logging with cross-device sync.** Entries saved offline survive app restart and sync once a connection returns.

## Non-goals (deferred; each gets its own brainstorm later)

- Quote comparison
- Parts inventory
- 3D or 2D component diagram
- Symptom triage
- Multi-user sharing and fleet features
- Marketplace
- Parking search
- Charger search
- EV charging logs
- History export
- Receipt OCR

## Anti-goals (failure even if it "works")

- A reminder repeats for a service that was already done, or a due service is never notified.
- A record entered offline is lost.
- One universal interval is applied to every car. For example, an EV gets oil-change reminders.
- The dashboard is slow because maps or large media load up front.

## Constraints

- **Users:** one owner account. Every row still carries `owner_id` and uses RLS, so sharing can be added later without a migration of ownership.
- **Platforms:** mobile web on Android Chrome and iOS Safari.
  - iOS web push requires iOS 16.4 or newer and the app installed to the Home Screen.
  - The app must detect iOS Safari when it is not installed and show an "Add to Home Screen" guide before offering push.
- **Stack:** Next.js (App Router) and TypeScript, hosted on Vercel (Hobby). Supabase provides Auth, Postgres, Storage, and RLS. IndexedDB is accessed through Dexie.
- **Cost:** free tiers suitable for personal use. Google Maps Platform requires the owner to set up a billing account and API key, and usage stays within the free monthly allowance.
- **Supabase free-tier pausing:** Supabase pauses free projects after about a week without activity, which would silently stop reminders. The daily reminder job therefore runs from **Vercel Cron**, outside Supabase, and queries the database each day. That keeps the project active at no cost. *(Designer's call, made after the builder check.)*
- **Units:** all distances are stored in **kilometers**. A vehicle's `unit` affects display and input only, so changing it later converts nothing. `lead_distance` is stored in km and shown in each vehicle's unit. *(Designer's call.)*

## Approaches considered (offline and sync)

| Option | Trade-off | Decision |
| --- | --- | --- |
| **A. Custom local-first sync:** Dexie, an outbox, and versioned rows | Full control over conflict handling. No extra service and a light bundle. We write and test the sync code ourselves. | **Chosen.** It is the only option that meets "offline records survive restart" together with "keep both versions and ask" at no added cost. |
| B. PowerSync (managed sync engine for Supabase) | Proven sync. Adds a paid service and a heavier WASM SQLite bundle. Its default is last-write-wins, so the conflict UX needs extra work. | Rejected: cost and weight are not justified for a single user. |
| C. Online-first with a persisted query cache and a mutation queue | Least code. Records created offline and conflicts are handled poorly. | Rejected: it fails the offline success measure. |

The owner handed the "how" to the designer, so the stack and approach choices above are the designer's calls, accepted by the owner.

## Design

### Screens

- **Dashboard** (per vehicle, with a vehicle switcher)
  - Shows overdue items, items due soon, the latest odometer reading with its date, and recent services.
  - Quick actions: **Log mileage** and **Log service**.
  - Shows a sync status pill.
- **Vehicles:** add and edit. Fields:
  - nickname, brand, model, year, variant
  - powertrain: gas, diesel, hybrid, PHEV, or EV
  - optional plate number and VIN
  - distance unit and starting odometer
  - On add, the owner reviews the seeded service schedule (see Templates).
- **Log mileage:** a date and an odometer value.
  - A value lower than the previous reading is not rejected. A confirmation appears first, and the reading is stored with `flagged_lower = true`.
- **Log service:**
  - Event fields: date, odometer, category (maintenance or repair), shop, labor cost, total, notes, and photos.
  - The event has one or more items. Each item has a **part/service type** picked from a list:
    - The list starts with the vehicle's schedule items plus common parts (brake pads, battery, tires, wipers, bulbs, and so on).
    - "Other" lets the owner type a new type, which is saved for reuse.
    - If the type matches a schedule rule, the item is linked to that rule automatically.
    - An optional description holds details. Each item can also record whether a part was replaced, plus part brand, part number, condition (OEM, aftermarket, used, refurbished), cost, and warranty (months and/or distance).
  - The parts cost is the sum of the item costs. The total can be overridden.
  - Saving also records an odometer reading.
- **History:** a reverse-chronological list. It can be filtered by vehicle, service or part, shop, and category, and is paginated.
- **Parts:** for each vehicle, grouped by part/service type, the latest replacement of each type, with date, odometer, shop, and cost. Tapping an entry shows that part's full replacement history.
- **Schedule:** the vehicle's service rules, each with its next due date and/or odometer and its status.
  - Rules can be edited, added, disabled, or snoozed until a date.
  - **Mark done** opens Log service prefilled with that item.
- **My shops:**
  - List and detail views. The detail view shows contact info, notes, and all service events at that shop.
  - Contact actions: call (`tel:`), Messenger or other link, and directions (a Google Maps URL).
- **Find nearby:**
  - A list with a small map, loaded only on this screen.
  - It searches around the current location, or a typed place, for car repair shops and mechanics. Any result can be saved to My shops.
  - Online only. The last results are shown when offline, labeled with their time.
- **Settings:**
  - Notifications: enable push on this device, an email on/off toggle, a "remind me N days before" setting (default 7), and a "remind me N km before" setting (default 500).
  - Default unit and currency.
  - Sign out, which warns if any changes have not synced.
  - "Remove local data from this device".
- **Sync conflicts:** a simple list of records edited in two places. Each shows both versions side by side, and the owner picks one.

### Data model (Supabase Postgres)

Every table has these columns:

- `id uuid` (generated on the client)
- `owner_id uuid`
- `created_at`
- `updated_at` (set by a server trigger)
- `version int` (incremented by the server)
- `deleted_at` (a soft-delete tombstone)

RLS: `owner_id = auth.uid()`.

| Table | Key fields |
| --- | --- |
| profiles | email, timezone, currency, default_unit, notify_email bool, lead_days int (7), lead_distance int (500) |
| vehicles | nickname, brand, model, year, variant, powertrain enum, plate, vin, unit enum(km, mi) |
| odometer_readings | vehicle_id, read_on date, value int, source (manual, service), flagged_lower bool |
| part_types | name (unique per owner, case-insensitive), seeded with common types |
| service_rules | vehicle_id, part_type_id, name, kind (replace, inspect), interval_months?, interval_distance_km?, baseline_on?, baseline_odometer_km?, snoozed_until?, active |
| service_events | vehicle_id, date, odometer_km, category (maintenance, repair), shop_id?, labor_cost, parts_cost, total, notes |
| service_items | event_id, part_type_id, rule_id?, description, part_replaced bool, part_brand, part_number, part_condition, cost, warranty_months?, warranty_distance? |
| shops | name, phone, messenger_url, address, lat, lng, google_place_id?, notes |
| attachments | parent_type, parent_id, storage_path, mime, size_bytes |
| push_subscriptions | endpoint (unique), p256dh, auth, device_label, last_success_at |
| reminder_deliveries | rule_id, due_key, channel (push, email), sent_at. Unique on (rule_id, due_key, channel). |

Storage: one private bucket. Objects are stored at `{owner_id}/{attachment_id}`, and a storage RLS policy checks the path prefix.

### Due computation

These are pure functions shared by the client and the server reminder job, and they are unit tested.

- **Last done is derived, not stored** *(designer's call after the builder check)*. It comes from the latest non-deleted service event that has an item linked to the rule. If there is none, the rule's `baseline_on` and `baseline_odometer_km` are used. The owner enters the baseline at vehicle setup ("last done around…"). Editing or deleting an event fixes reminders automatically, and a rule completed on two devices needs no special handling.
- `next_due_date = last_done_on + interval_months`, when both are set.
- `next_due_odometer = last_done_odometer + interval_distance_km`, when both are set.
- `estimated_odometer` is computed as follows:
  - Take the average distance per day from readings in the last 90 days (at least 2 readings, at least 7 days apart).
  - Project from the latest reading to today.
  - If there is not enough data, use the latest reading and label it as "estimate unavailable".
- Status is one of:
  - **overdue:** either threshold has passed
  - **due soon:** within `lead_days` or `lead_distance`
  - **ok**
  - **snoozed:** `snoozed_until` is in the future
  - **needs setup:** no last-done baseline exists, and the owner is prompted to enter one
- `inspect` rules display as "Inspect brake pads" and so on. A snooze applies only to the current cycle: it is ignored once a newer linked event exists.

### Templates

Starting schedules by powertrain are seeded when a vehicle is added. The owner reviews them, and they are labeled "starting point — match your owner's manual".

- **Gas or diesel:**
  - engine oil and filter
  - air filter
  - cabin filter
  - brake inspection (inspect)
  - brake fluid
  - coolant
  - spark plugs (gas only)
  - fuel filter (diesel)
  - tire rotation
  - transmission fluid
  - 12V battery check (inspect)
  - timing belt (owner toggles it if the car has one)
- **Hybrid and PHEV:** the gas set, plus a hybrid system and inverter coolant check.
- **EV:** cabin filter, tire rotation, brake inspection, brake fluid, battery coolant, 12V battery check, and a high-voltage battery health check (inspect). There are no oil, spark plug, or timing items.

The builder picks the default interval numbers. They are generic and editable.

### Offline and sync (Approach A)

- **Local store:** a Dexie database named `talaride_{user_id}`. It mirrors the tables above, plus:
  - `outbox` (seq, table, id, op, payload, base_version, attempts, last_error)
  - `meta` (pull cursors, last_sync_at)
  - `conflicts`
- **Writes:**
  - The row and its outbox entry are written in one Dexie transaction.
  - The UI reads from Dexie (`liveQuery`), so saves show instantly (target: under 200 ms).
- **Push:**
  - The outbox is drained FIFO through a Postgres RPC, `apply_change(table, row, base_version)`. It runs as the caller under RLS and does the following:
    - insert-if-absent by `id` (idempotent retries)
    - update when `version = base_version`
    - otherwise return the server row as a conflict
  - On conflict, both versions are stored in `conflicts` and the row is marked `needs_attention`.
  - Deletes set `deleted_at`.
- **Pull:**
  - For each table, select `updated_at > cursor` (cursor taken from the server's `updated_at`), including tombstones, and upsert into Dexie.
  - Local rows with pending outbox entries are not overwritten by a pull.
- **Triggers:** app start, the `online` event, the page becoming visible, after each local write (debounced), and manual refresh. Nothing depends on the Background Sync API.
- **Attachments:**
  - Images are compressed on the client (longest side about 1600 px, JPEG) and stored as blobs in Dexie.
  - They are uploaded to Storage when online, and the local blob is then dropped (a small thumbnail is kept).
  - The app checks `navigator.storage.estimate()` and warns when it is near the limit.
- **Status pill:** shows online or offline, the pending count, the last successful sync, and an error state that links to details.
- **Sign out:** if the outbox is not empty, a warning appears first. The local database is deleted only after the owner confirms.

### Notifications

- **Schedule:**
  - Vercel Cron calls the Next.js route `/api/cron/send-reminders` daily at 00:00 UTC (08:00 Manila). The route is protected by `CRON_SECRET` and uses the Supabase service-role key on the server only.
  - It evaluates every active rule using the shared due logic, with server-side estimated odometer.
- **Stages and repeat rules:**
  - A notification is sent once when a rule enters **due soon** and once when it becomes **overdue**. After that, an overdue reminder repeats weekly.
  - `due_key = {last_done_on}|{last_done_odometer}:{stage}[:{iso_week}]`. It is keyed on the derived last-done values, not on `version`, so renaming, snoozing, or editing an interval does not restart the cycle. The unique index on `reminder_deliveries` prevents duplicates.
  - Completing the service changes the last-done values, which ends all reminders for that cycle.
- **Grouping:** reminders are batched per owner into one push and/or one email per day, listing every item.
- **Push:**
  - Web Push uses VAPID through the `web-push` library in the cron route and is sent to every subscription.
  - Subscriptions that return 404 or 410 are deleted.
  - Tapping the notification opens that vehicle's dashboard.
- **Email:** sent through Resend when `notify_email` is on, or when the owner has no working push subscription.
- **Enabling push:**
  - It happens only from a user tap in Settings or an onboarding prompt.
  - On iOS when the app is not installed, the app shows Add to Home Screen steps instead.
- **In-app:** the dashboard shows due and overdue items from local data, including when offline.

### Nearby shops

- A Next.js route handler proxies the Google Places API (New) Nearby Search and Text Search, so the API key stays on the server. The handler requires a signed-in user.
- The query uses `includedTypes: ["car_repair"]`, a radius of about 5 km by default, and a minimal field mask: id, displayName, formattedAddress, location, nationalPhoneNumber, regularOpeningHours, rating.
- The map loads lazily on this screen only. Results are not stored server-side. Saving a result creates a `shops` row with `google_place_id` and the details the owner keeps.

### Auth

Supabase Auth uses a **6-digit email code** (OTP) rather than a magic link, because on iOS a magic link opens in Safari instead of the installed app. The first sign-in requires a connection, and the session persists after that.

### PWA

- The web app manifest and a service worker cache the app shell and static assets, so a previously loaded app opens offline.
- Data comes from Dexie, not from the HTTP cache.
- The service worker also handles `push` and `notificationclick`.

### Performance and accessibility

- The dashboard renders from Dexie with no network wait (target: usable within 1 s from cache on a mid-range phone).
- Maps and image-heavy views are code-split.
- Tap targets are large, forms have labels, and error messages are clear.

### Testing

- Unit tests: due computation, odometer estimation, due_key and stage transitions, and sync conflict and idempotency.
- Integration tests: `apply_change` RPC against a local Supabase instance.
- One Playwright end-to-end flow: go offline, log a service, reload, go online, and check that it syncs and the rule's next due date updates.

## Left to the builder

- Visual design and component library (Tailwind is suggested).
- File layout.
- Exact template interval values.
- The email provider, if not Resend.
- Copy text.
- Next.js PWA tooling (for example, Serwist or a hand-written service worker).
