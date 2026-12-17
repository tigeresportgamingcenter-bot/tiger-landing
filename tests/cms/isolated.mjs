import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
const db = new PGlite();
const exec = async (sql) => {
  try {
    await db.exec(sql);
  } catch (e) {
    console.error(e.message, e.detail, e.where, e.position, sql.slice(+e.position - 100, +e.position + 100));
    process.exit(1);
  }
};
await exec(
  `create role authenticated;create role anon;create schema auth; create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text); `,
);
for (const f of fs.readdirSync("supabase/migrations").sort((a, b) => {
  let key = (f) => f.replace("phase2b_tournaments_and", "phase2b_0").replace("phase2c_promotion", "phase2c_0");
  return key(a) < key(b) ? -1 : 1;
})) {
  // pg_cron requires the hosted staging database. Covered by mock-zalo.ts.
  if (f === "20261216_cms_commands.sql") continue;
  console.log(f);
  await exec(fs.readFileSync("supabase/migrations/" + f, "utf8").replace(/create extension if not exists pgcrypto;/gi, ""));
}
await exec("grant usage on schema auth to authenticated; grant select on public.admin_users to authenticated;");
await exec(
  "grant select,insert,update,delete on public.branches, public.tournaments,public.promotions,public.promotion_tiers to authenticated;grant usage on schema storage to authenticated; grant all on storage.objects to authenticated;alter table storage.objects enable row level security;",
);
await exec(fs.readFileSync("tests/cms/transactions.sql", "utf8"));
console.log("SQL OK");
await db.close();
