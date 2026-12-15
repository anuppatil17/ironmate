// IronMate — health sync.
//
// A phone sends daily health numbers here: steps, sleep, calories burned, weight.
//   iPhone : a Shortcut reads the Health app and posts a small form.
//   Android: the "Health Connect Webhook" app posts JSON records.
//
// Who may call this: anyone who holds a person's private sync key (made in the app under Weight).
// The key comes as ?key=… in the link, or in the header "x-ironmate-key". Only its hash is stored.
// The function is deployed with verify_jwt = false because the phone has no sign-in session.

import { createClient } from "npm:@supabase/supabase-js@2";
import { bodyToObject, dayInZone, describe, parsePayload, totalsFromRecords } from "./parse.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-ironmate-key",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
  } catch { /* fall through to the legacy key */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const MAX_BODY = 600_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST" && req.method !== "GET") return json({ ok: false, error: "Use POST." }, 405);

  try {
    const url = new URL(req.url);
    const key = (req.headers.get("x-ironmate-key") ?? url.searchParams.get("key") ?? "").trim();
    if (!/^[0-9a-f]{64}$/.test(key)) return json({ ok: false, error: "The sync link is not right. Copy it again from IronMate." }, 401);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: link } = await admin.from("wl_sync").select("user_id, family_id").eq("key_hash", await sha256Hex(key)).maybeSingle();
    if (!link) return json({ ok: false, error: "This sync link is no longer valid. Make a new one in IronMate." }, 401);

    // Opening the link in a browser only checks it.
    if (req.method === "GET") return json({ ok: true, message: "The sync link works. Send the health numbers with POST." });

    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ ok: false, error: "Too much data in one message." }, 413);
    const type = req.headers.get("content-type") ?? "";

    let obj: Record<string, unknown> = {};
    if (/multipart\/form-data/i.test(type)) {
      // Re-read the body as a form. (The text was needed first for the size check.)
      const form = await new Response(raw, { headers: { "content-type": type } }).formData();
      for (const [k, v] of form.entries()) {
        if (typeof v !== "string") continue;
        obj[k] = obj[k] != null ? `${obj[k]}\n${v}` : v;
      }
    } else {
      obj = bodyToObject(raw, type) as Record<string, unknown>;
    }
    // Values may also sit in the link itself: …&steps=8421
    for (const [k, v] of url.searchParams) if (k !== "key" && obj[k] == null) obj[k] = v;

    const { data: fam } = await admin.from("families").select("tz").eq("id", link.family_id).maybeSingle();
    const tz = fam?.tz ?? "UTC";
    const now = new Date();
    const parsed = parsePayload(obj, { tz, now });

    let days: Record<string, Record<string, number>> = {};
    if (parsed.kind === "records") {
      const recs = parsed.records.slice(0, 5000);
      for (let i = 0; i < recs.length; i += 500) {
        const rows = recs.slice(i, i + 500).map((r: { id: string; kind: string; day: string; at: string | null; val: number }) => ({
          user_id: link.user_id, rec_id: r.id, kind: r.kind, day: r.day, at: r.at, val: r.val,
        }));
        const { error } = await admin.from("wl_health_records").upsert(rows, { onConflict: "user_id,rec_id" });
        if (error) throw new Error(error.message);
      }
      const touched = new Set<string>(recs.map((r: { day: string }) => r.day));
      if (parsed.deleted.length) {
        const ids = parsed.deleted.flatMap((id: string) => ["steps", "sleepMin", "weight", "activeKcal", "exerciseMin", "distanceKm", "restingHr"].map((k) => `${k}:${id}`));
        const { data: gone } = await admin.from("wl_health_records").delete().eq("user_id", link.user_id).in("rec_id", ids.slice(0, 2000)).select("day");
        for (const g of gone ?? []) touched.add(g.day);
      }
      if (touched.size) {
        const { data: rows, error } = await admin.from("wl_health_records").select("kind, day, at, val").eq("user_id", link.user_id).in("day", [...touched]).limit(20000);
        if (error) throw new Error(error.message);
        days = totalsFromRecords(rows ?? []);
      }
      // Keep the table small.
      await admin.from("wl_health_records").delete().eq("user_id", link.user_id).lt("day", dayInZone(new Date(now.getTime() - 45 * 86400000), tz));
    } else {
      days = parsed.days;
    }

    const saved: Record<string, unknown> = {};
    for (const [day, patch] of Object.entries(days)) {
      if (!Object.keys(patch).length) continue;
      const { data, error } = await admin.rpc("wl_ingest_stats", { p_user: link.user_id, p_day: day, p_patch: patch });
      if (error) throw new Error(error.message);
      if (data) saved[day] = patch;
    }

    const lastDay = Object.keys(saved).sort().pop();
    const note = lastDay
      ? `${lastDay}: ${describe(saved[lastDay] as Record<string, number>)}`
      : "The message came in, but no health numbers could be read from it.";
    await admin.from("wl_sync").update({ last_at: now.toISOString(), last_note: note.slice(0, 300), last_raw: raw.slice(0, 1500) }).eq("user_id", link.user_id);

    return json({ ok: true, saved, message: note });
  } catch (e) {
    console.error("health-sync failed", (e as Error).message);
    return json({ ok: false, error: "The numbers could not be saved. Please try again." }, 500);
  }
});
