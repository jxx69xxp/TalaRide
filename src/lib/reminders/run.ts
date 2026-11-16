import type { SupabaseClient } from '@supabase/supabase-js'
import { computeDue, groupLinkedEvents } from '@/lib/domain/due'
import { isoWeek, todayIn } from '@/lib/domain/dates'
import type { Reading } from '@/lib/domain/odometer'
import type { Unit } from '@/lib/domain/units'
import { channelsFor, planOwner } from './plan'
import { sendOwner, type SendDeps, type Sub } from './send'

export type PushFn = NonNullable<SendDeps['push']>
export type EmailFn = NonNullable<SendDeps['email']>
type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const PAGE = 1000
/** PostgREST caps rows per request; page through so nothing due is missed. */
const all = async (q: () => { range(a: number, b: number): PromiseLike<{ data: Row[] | null; error: unknown }> }) => {
  const out: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q().range(from, from + PAGE - 1)
    if (error) throw error
    if (!data?.length) return out // a server max-rows below PAGE must not end paging early
    out.push(...data)
  }
}
const byOwner = (rows: Row[]) => {
  const m = new Map<string, Row[]>()
  for (const r of rows) m.set(r.owner_id, [...(m.get(r.owner_id) ?? []), r])
  return m
}

export const runReminders = async (
  admin: SupabaseClient,
  deps: { push: PushFn | null; email: EmailFn | null; now: Date; appUrl?: string },
) => {
  const since = new Date(deps.now.getTime() - 60 * 86_400_000).toISOString()
  const [profiles, vehicles, rules, items, events, readings, subs, sent] = await Promise.all([
    all(() => admin.from('profiles').select('id,email,timezone,notify_email,lead_days,lead_distance_km').is('deleted_at', null).order('id')),
    all(() => admin.from('vehicles').select('id,nickname,unit').is('deleted_at', null).order('id')),
    all(() => admin.from('service_rules')
      .select('id,owner_id,vehicle_id,name,kind,interval_months,interval_distance_km,baseline_on,baseline_odometer_km,snoozed_until,active')
      .eq('active', true).is('deleted_at', null).order('id')),
    all(() => admin.from('service_items').select('event_id,rule_id,deleted_at').not('rule_id', 'is', null).order('id')),
    all(() => admin.from('service_events').select('id,date,odometer_km,deleted_at').order('id')),
    all(() => admin.from('odometer_readings').select('vehicle_id,read_on,value_km,flagged_lower,deleted_at').order('id')),
    all(() => admin.from('push_subscriptions').select('id,owner_id,endpoint,p256dh,auth').order('id')),
    all(() => admin.from('reminder_deliveries').select('rule_id,due_key,channel').gte('sent_at', since).order('id')),
  ])

  const vehicleById = new Map(vehicles.map((v) => [v.id, v]))
  const linked = groupLinkedEvents(
    items.map((i) => ({ eventId: i.event_id, ruleId: i.rule_id, deleted: !!i.deleted_at })),
    events.map((e) => ({ id: e.id, date: e.date, odometerKm: e.odometer_km, deleted: !!e.deleted_at })),
  )
  const readingsByVehicle = new Map<string, Reading[]>()
  for (const r of readings) {
    const list = readingsByVehicle.get(r.vehicle_id) ?? []
    list.push({ readOn: r.read_on, valueKm: r.value_km, flaggedLower: r.flagged_lower, deleted: !!r.deleted_at })
    readingsByVehicle.set(r.vehicle_id, list)
  }
  const sentKeys = new Set(sent.map((d) => `${d.rule_id}|${d.due_key}|${d.channel}`))
  const rulesByOwner = byOwner(rules)
  const subsByOwner = byOwner(subs)

  const total = { owners: 0, planned: 0, sentPush: 0, sentEmail: 0, prunedSubs: 0, skipped: 0 }
  for (const p of profiles) {
    const ownerRules = (rulesByOwner.get(p.id) ?? []).filter((r) => vehicleById.has(r.vehicle_id))
    if (!ownerRules.length) continue
    total.owners++
    try {
      const today = todayIn(p.timezone, deps.now)
      const plan = planOwner({
        week: isoWeek(today),
        sent: sentKeys,
        channels: ['push', 'email'],
        rules: ownerRules.map((r) => {
          const v = vehicleById.get(r.vehicle_id)!
          const due = computeDue(
            {
              intervalMonths: r.interval_months, intervalDistanceKm: r.interval_distance_km,
              baselineOn: r.baseline_on, baselineOdometerKm: r.baseline_odometer_km,
              snoozedUntil: r.snoozed_until, active: r.active,
            },
            linked.get(r.id) ?? [],
            readingsByVehicle.get(r.vehicle_id) ?? [],
            today,
            { days: p.lead_days, distanceKm: p.lead_distance_km },
          )
          return { id: r.id, vehicleName: v.nickname, name: r.name, kind: r.kind, unit: v.unit as Unit, due }
        }),
      })
      if (!plan.length) continue
      const ownerSubs = subsByOwner.get(p.id) ?? []
      const res = await sendOwner(
        {
          push: deps.push,
          email: deps.email,
          claim: async (rows) => {
            const { data, error } = await admin.from('reminder_deliveries')
              .upsert(rows.map((c) => ({ owner_id: p.id, rule_id: c.ruleId, due_key: c.dueKey, channel: c.channel })),
                { onConflict: 'rule_id,due_key,channel', ignoreDuplicates: true })
              .select('id,rule_id,due_key,channel')
            if (error) throw error
            return data.map((d) => ({ id: d.id, ruleId: d.rule_id, dueKey: d.due_key, channel: d.channel }))
          },
          unclaim: async (ids) => { await admin.from('reminder_deliveries').delete().in('id', ids).throwOnError() },
          deleteSub: async (id) => { await admin.from('push_subscriptions').delete().eq('id', id).throwOnError() },
          touchSub: async (id) => {
            await admin.from('push_subscriptions').update({ last_success_at: deps.now.toISOString() }).eq('id', id).throwOnError()
          },
        },
        { email: p.email, subs: ownerSubs as Sub[], channels: channelsFor(p as { notify_email: boolean }, ownerSubs.length), appUrl: deps.appUrl },
        plan,
      )
      total.planned += res.planned
      total.sentPush += res.sentPush
      total.sentEmail += res.sentEmail
      total.prunedSubs += res.pruned
      total.skipped += res.skipped
    } catch (e) {
      console.error('reminders: owner failed', (e as { code?: string })?.code ?? (e as Error)?.name ?? 'error')
    }
  }
  return total
}
