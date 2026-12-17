import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { POST } from "../../app/api/cms/v1/[module]/route";
import { createClient } from "@supabase/supabase-js";
const env = process.env;
const url = "https://kstvtiakoaljskbajmbt.supabase.co";
assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, url);
assert.equal(env.TIGER_STUDIO_ENV, "staging");
const pair = (name: string) => {
  const keys = generateKeyPairSync("ed25519");
  env[name] = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
  return keys.privateKey;
};
const owner = pair("STUDIO_OWNER_PUBLIC"),
  bot = pair("STUDIO_PROPOSAL_PUBLIC");
type Obj = Record<string, unknown>;
async function send(instruction: Obj, status = 200, meta: Obj = {}, tamper = false) {
  const key = String(instruction.module ?? "faq"),
    endpoint = "https://studio-staging.invalid/api/cms/v1/" + key;
  const proposal = instruction.action === "propose";
  const raw = JSON.stringify({
    agent: "troly",
    at: Date.now(),
    message: randomUUID(),
    sender: proposal ? "troly" : "owner-demo",
    channel: proposal ? "internal" : "zalo-private",
    source: proposal ? "suggestion" : "human",
    ...meta,
    original: JSON.stringify({ module: key, ...instruction }),
  });
  const signature = sign(null, Buffer.from(JSON.stringify(["studio.command.v1", endpoint, raw])), proposal ? bot : owner);
  const res = await POST(
    new Request(endpoint, {
      method: "POST",
      body: tamper ? raw + " " : raw,
      headers: { "x-tiger-signature": signature.toString("base64") },
    }),
    { params: Promise.resolve({ module: key }) },
  );
  const result = await res.json();
  assert.equal(res.status, status, JSON.stringify([result.error, res.status, status, instruction.action, key]));
  return result;
}
async function main() {
  const client = () =>
    createClient(url, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { autoRefreshToken: false, persistSession: false } });
  const db = client(),
    guest = client(),
    reader = client();
  for (const [c, prefix] of [
    [db, "ADMIN"],
    [reader, "READER"],
  ] as const) {
    assert.equal(
      (await c.auth.signInWithPassword({ email: env["QA_" + prefix + "_EMAIL"]!, password: env["QA_" + prefix + "_PASSWORD"]! })).error,
      null,
    );
    assert.equal((await c.rpc("is_admin")).data, c === db);
  }
  for (const c of [db, reader, guest]) assert.ok((await c.rpc("studio_command", { req: { message: "check", digest: "x" } })).error);
  const direct = { action: "apply", fields: { question: "QA " + randomUUID(), answer: "A", published: true, verified: true } };
  for (const meta of [
    { agent: "cskh" },
    { sender: "staff" },
    { channel: "group" },
    { channel: "web" },
    { at: 1 },
    { source: "suggestion", sender: "troly", channel: "internal" },
  ])
    await send(direct, 403, meta);
  await send(direct, 403, {}, true);
  await send({ ...direct, module: "icafe" }, 403);
  await send({ action: "apply", fields: {} }, 422);
  console.log("PASS access + integrity");
  const meta = { message: randomUUID() };
  const first = await send(direct, 200, meta);
  assert.ok(first.link.includes(first.target));
  const get = async (id: string, table = "faq_items") => {
    const { data, error } = await db
      .from(table)
      .select("*")
      .eq(table === "cms_commands" ? "message_id" : "id", id)
      .single();
    assert.equal(error, null);
    return data!;
  };
  const target = first.target,
    version = first.version;
  assert.equal((await get(target)).answer, "A");
  assert.deepEqual(await send(direct, 200, meta), first);
  await send({ ...direct, fields: { answer: "tamper" } }, 409, meta);
  const edit = { target, version, fields: { answer: "B" } };
  const draft = await send({ ...edit, action: "propose" });
  assert.equal(draft.state, "proposed");
  assert.equal((await get(target)).answer, "A");
  const approve = { action: "approve", reference: draft.message, revision: draft.revision };
  await send({ ...approve, revision: "0".repeat(64) }, 409);
  const ok = await send(approve);
  assert.equal((await get(target)).answer, "B");
  await send(approve, 409);
  await send({ ...edit, action: "apply" }, 409);
  const restored = await send({ action: "restore", reference: ok.message, revision: ok.revision });
  assert.equal((await get(target)).answer, "A");
  console.log("PASS publish, retry, proposal + approval, stale write, restore");
  const due = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
  const hidden = await send({ ...direct, fields: { ...direct.fields, question: "QA " + randomUUID(), published: false } });
  const paired = await send({
    action: "schedule",
    target: hidden.target,
    version: hidden.version,
    fields: { published: true },
    due: due(6),
    until: due(70),
  });
  const stale = await send({ ...direct, fields: { ...direct.fields, question: "QA " + randomUUID() } });
  const staleJob = await send({
    action: "schedule",
    target: stale.target,
    version: stale.version,
    fields: { published: false },
    due: due(6),
  });
  await send({ action: "apply", target: stale.target, version: stale.version, fields: { answer: "new" } });
  const slide = await send({
    module: "slides",
    action: "apply",
    fields: { title: "QA slide", published: false, verified: true, duration_seconds: 10 },
  });
  await send({ module: "announcements", action: "apply", target: slide.target, version: slide.version, fields: { title: "invalid" } }, 409);
  const schedule = { action: "schedule", target, version: restored.version, fields: { published: false }, due: due(5) };
  const job = await send(schedule);
  assert.equal(job.state, "scheduled");
  const cancelled = await send({ ...schedule, due: due(200) });
  await send({ action: "cancel", reference: cancelled.message, revision: cancelled.revision });
  console.log("PASS scheduled, cancelled", job.message);
  if (env.QA_PROMOTION && env.QA_TOURNAMENT) {
    const p = await get(env.QA_PROMOTION, "promotions"),
      t = await get(env.QA_TOURNAMENT, "tournaments");
    const tiers = async () => {
      const r = await db.from("promotion_tiers").select("*").eq("promotion_id", p.id).order("id");
      assert.ok(r.data?.length);
      return r.data;
    };
    const before = await tiers();
    const change = await send({
      module: "promotions",
      action: "apply",
      target: p.id,
      version: p.updated_at,
      fields: { note: "QA-56", extend: { branch_id: p.branch_ids[0], valid_until: "2030-01-01" } },
    });
    assert.deepEqual(await tiers(), before);
    assert.equal(
      (await db.from("promotion_branches").select("valid_until").eq("promotion_id", p.id).eq("branch_id", p.branch_ids[0]).single()).data
        ?.valid_until,
      "2030-01-01",
    );
    await send({ module: "promotions", action: "restore", reference: change.message, revision: change.revision });
    assert.equal((await get(p.id, "promotions")).note, p.note);
    assert.ok(t.placements.length === 3);
    const recap = await send({
      module: "recaps",
      target: t.id,
      version: t.updated_at,
      action: "apply",
      fields: { top_2: "QA silver", summary_title: "QA recap" },
    });
    const places = (await get(t.id, "tournaments")).placements;
    assert.equal(places[1].displayName, "QA silver");
    assert.deepEqual(
      places.map((r: Obj) => r.imageUrl),
      t.placements.map((r: Obj) => r.imageUrl),
    );
    await send({ module: "recaps", action: "restore", reference: recap.message, revision: recap.revision });
    console.log("PASS promotion tiers, branch extension, Top 3 + restore");
  }
  for (let n = 0; n < 19; n++) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    if (!(await get(target)).published) break;
  }
  assert.equal((await get(target)).published, false);
  assert.equal((await send(schedule, 200, { message: job.message })).state, "done");
  assert.equal((await get(staleJob.message, "cms_commands")).state, "failed");
  assert.equal((await get(stale.target)).published, true);
  assert.equal((await get(paired.message, "cms_commands")).result.published, true);
  for (let n = 0; n < 36; n++) {
    if ((await get("off:" + paired.message, "cms_commands")).state === "done") break;
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  assert.equal((await get("off:" + paired.message, "cms_commands")).state, "done");
  assert.equal((await get(hidden.target)).published, false);
  console.log("PASS pg_cron paired on/off, stale job, replay, Hub isolation");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
