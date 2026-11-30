# Garage data interfaces (2026-11-16)

For the screens that build the Garage, My Garage, vehicle form and pre-trip check. Migration: `supabase/migrations/0006_garage_moto_checks.sql`.

## Vehicle body type (motorcycles)

- `type BodyType = 'car' | 'suv' | 'pickup' | 'motorcycle'` in `@/lib/domain/types`.
- `Vehicle.bodyType?: BodyType | null`. Null or missing means car. The column is `vehicles.body_type`, a nullable enum.
- `VehicleInput.bodyType?: BodyType | null` in `@/features/vehicles/actions`. `createVehicleWithSchedule` saves it.
- For edits, `saveRow<Vehicle>(db, 'vehicles', { id, bodyType }, ownerId)` works like any other field.
- `templateFor(powertrain: Powertrain, bodyType?: BodyType | null): TemplateRule[]` in `@/lib/domain/templates`.
  - `'motorcycle'` returns the bike schedule:
    - engine oil 6 mo / 3,000 km
    - air filter
    - spark plug
    - drive chain clean & lube 1 mo / 800 km
    - chain slack check
    - CVT belt & rollers inspection (`optional: true`, scooters only)
    - brake pads
    - brake fluid
    - tires
    - 12V battery
  - An EV motorcycle gets no oil, chain or plug items.
  - Any other body type returns the same car schedule as before, so existing callers are unchanged.
- New default part types: `'Drive chain'` and `'CVT belt & rollers'`. `ensurePartTypes` now seeds 19 defaults.
- Add-rule filters you should apply in the rule picker:
  - `MOTO_ONLY_PART_TYPES`: hide these on cars.
  - `CAR_ONLY_PART_TYPES`: hide these on motorcycles.
  - `ICE_ONLY_PART_TYPES`: hide these on EVs, as before. It now also includes the CVT.

## Vehicle photo

There is no schema change. A vehicle photo is an `attachments` row with `parentType: 'vehicle'` and `parentId: vehicleId`. It goes through the same blobs, upload and thumbnail pipeline as receipts. Dexie now indexes `attachments.parentId`.

From `@/features/vehicles/photo`:

- `vehiclePhoto(db, vehicleId): Promise<Attachment | undefined>` returns the live photo.
- `setVehiclePhoto(db, ownerId, vehicleId, file: Blob): Promise<string>`
  - Compresses the image first.
  - Soft-deletes the previous photo.
  - Returns the new attachment id.
- `removeVehiclePhoto(db, ownerId, vehicleId): Promise<void>`
- `useVehiclePhotoUrl(db, vehicleId | undefined): string | null`
  - Live hook.
  - Uses the local blob first: the full image before upload, a 320px thumbnail after.
  - Otherwise uses a signed URL when online, valid for 1 hour.
  - Returns `null` when there is no photo, or the photo is remote and the phone is offline. Show an icon placeholder in that case.

## Pre-trip checks (BLOWBAGETS)

Table `pre_trip_checks` is synced, with RLS. It is written only through `apply_change`. Dexie table `pre_trip_checks` is indexed `'id, vehicleId'` (Dexie version 2). Type `PreTripCheck` is in `@/lib/domain/types`:

```ts
{ ...SyncedRow, vehicleId: string, checkedOn: string /* YYYY-MM-DD */, items: Record<string, boolean>, notes: string }
```

From `@/features/checklist/actions`:

- `BLOWBAGETS`: a readonly array of `{ key, label, check }`, in acronym order. The keys are `battery`, `lights`, `oil`, `water`, `brakes`, `air`, `gas`, `engine`, `tires` and `self`. `check` is a one-line hint for the user.
- `type ChecklistKey`
- `type CheckInput = { id?: string; vehicleId: string; checkedOn?: string; items: Partial<Record<ChecklistKey, boolean>>; notes?: string }`
- `saveCheck(db, ownerId, input): Promise<PreTripCheck>`
  - Creates a check, or updates it when `id` is given.
  - `checkedOn` defaults to today in Manila.
  - All ten keys are stored as booleans. Unknown keys are dropped.
- `deleteCheck(db, id): Promise<void>` soft-deletes.
- `checksFor(db, vehicleId): Promise<PreTripCheck[]>` returns live checks, newest first.
- `latestCheck(db, vehicleId): Promise<PreTripCheck | undefined>`
- `passedCount(check): number` returns the number of passed items out of `BLOWBAGETS.length`, which is 10.

Wrap reads in `useLiveQuery` for live updates. All writes call `requestSync()`.

## Local mode

`migrateLocalData` copies `pre_trip_checks` like any other synced table. It now also rewrites `attachments.storagePath` to `{accountId}/{id}`. Before this fix, migrated receipts and photos pointed at the old local id's storage folder.
