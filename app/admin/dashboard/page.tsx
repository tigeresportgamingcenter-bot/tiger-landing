import Link from "next/link";
import { localTime } from "@/lib/cms/scheduling";
import { StudioOverview } from "@/components/admin/tournaments/TournamentEditor";
import { redirect } from "next/navigation";
import { uploadImage } from "@/app/admin/actions";
import { AdminHeader, AdminNav, AdminNotice, ListToolbar, Overview } from "@/components/admin/AdminShell";
import { LeaderboardQuickEntry } from "@/components/admin/LeaderboardQuickEntry";
import { ResourceManager } from "@/components/admin/ResourceManager";
import { adminButton, adminInput } from "@/components/admin/styles";
import { errorMessages, leaderboardFields, migrationNotices, moduleByKey, moduleFields, moduleGroups, modules } from "@/lib/admin/config";
import { filterRecords, filtersFor, loadCounts, loadModule } from "@/lib/admin/data";
import type { AdminField, AdminRecord, ModuleKey } from "@/lib/admin/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const savedMessages: Record<string, string> = {
  saved: "Đã lưu thay đổi.",
  deleted: "Đã xóa.",
  uploaded: "Đã tải ảnh lên.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    module?: string;
    draft?: string;
    q?: string;
    filter?: string;
    edit?: string;
    error?: string;
    status?: string;
  }>;
}) {
  if (!isSupabaseConfigured()) redirect("/admin/login?error=config");
  const params = await searchParams;
  const activeModule = modules.some((module) => module.key === params.module) ? (params.module as ModuleKey) : "overview";
  const q = params.q ?? "";
  const filter = params.filter ?? "all";

  const supabase = await createClient();

  // One round trip: who is signed in, are they an admin, and the data for the active section.
  // Row level security still applies to every query, and anyone who is not an admin is redirected below.
  // Only the active section is loaded. The overview uses count-only requests, so it stays fast as content grows.
  const current = moduleByKey[activeModule];
  const resource = current.resource;
  const [
    {
      data: { user },
    },
    adminCheck,
    counts,
    data,
  ] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("is_admin"),
    activeModule === "overview" ? loadCounts(supabase) : Promise.resolve(null),
    resource ? loadModule(supabase, current, params.edit) : Promise.resolve(null),
  ]);
  if (!user) redirect("/admin/login");
  if (adminCheck.data !== true) redirect("/admin/login?error=permission");

  const journal = activeModule === "history" || activeModule === "activity";
  const commands =
    !params.edit && process.env.TIGER_STUDIO_ENV === "staging" && (journal || activeModule === "jobs" || activeModule === "drafts")
      ? await (() => {
          const query = supabase
            .from("cms_commands")
            .select("message_id,module,digest,payload,state,due_at,action,error_code,created_at")
            .order("created_at", { ascending: false })
            .limit(60);
          return activeModule === "jobs"
            ? query.eq("action", "schedule")
            : activeModule === "drafts"
              ? query.eq("state", "proposed")
              : query;
        })()
      : null;
  const labels: Record<string, string> = {
    proposed: "Chờ anh duyệt",
    approved: "Đã duyệt",
    scheduled: "Đã hẹn giờ",
    done: "Đã thực hiện",
    failed: "Cần kiểm tra",
    cancelled: "Đã hủy",
  };
  const logs =
    journal || activeModule === "drafts"
      ? await supabase
          .from(journal ? "cms_revisions" : "cms_drafts")
          .select(journal ? "id,operation,resource,created_at,previous,current_data" : "id,resource,record_id,created_at,content")
          .order("created_at", { ascending: false })
          .limit(60)
      : null;
  const draft =
    params.draft && resource
      ? await supabase.from("cms_drafts").select("*").eq("id", params.draft).eq("resource", resource).maybeSingle()
      : null;
  const preview =
    activeModule === "overview"
      ? await Promise.all([
          supabase
            .from("tournaments")
            .select("id,name,status,starts_at,branch_name,placements")
            .order("starts_at", { ascending: false, nullsFirst: false })
            .limit(100),
          supabase
            .from("studio_items")
            .select("title,body,image_url,duration_seconds")
            .eq("kind", "slides")
            .eq("published", true)
            .eq("verified", true)
            .order("sort_order"),
          supabase.from("promotions").select("id,name,valid_from,valid_until").eq("published", true).eq("verified", true),
          supabase.from("cms_drafts").select("id", { count: "exact", head: true }),
        ])
      : null;
  let fields: AdminField[] =
    resource === "leaderboard_entries" ? leaderboardFields(data?.branches ?? []) : (moduleFields[resource ?? ""] ?? []);
  if (resource === "studio_items")
    fields = [
      ...fields.filter((f) => f.name !== "duration_seconds" || activeModule === "slides"),
      {
        name: "branch_id",
        type: "select",
        label: "Cơ sở",
        options: [
          { value: "", label: "Tất cả cơ sở" },
          ...(data?.branches ?? []).map((b) => ({
            label: b.name,
            value: b.id,
          })),
        ],
      },
    ];
  if (data && resource === "promotions") {
    const dates = data.selected?.branch_dates as { branch_id: string; valid_until: string }[] | undefined;
    for (const branch of data.branches) {
      const name = "until_" + branch.id;
      const key = "scope_" + branch.id;
      fields = [...fields, { name: key, type: "checkbox", label: branch.name }];
      if (data.selected) data.selected[key] = Array.isArray(data.selected.branch_ids) && data.selected.branch_ids.includes(branch.id);
      fields = [...fields, { name, label: "Gia hạn riêng · " + branch.name, type: "date" }];
      if (data.selected) data.selected[name] = dates?.find((d) => d.branch_id === branch.id)?.valid_until;
    }
  }
  if (params.draft) {
    const d = draft?.data;
    if (
      !data ||
      !d ||
      d.record_id !== (data.selected?.id ?? null) ||
      d.base_version !== (data.selected?.updated_at ?? null) ||
      params.edit !== (d.record_id ?? "new") ||
      (resource === "studio_items" && d.content.kind !== activeModule)
    )
      redirect("/admin/dashboard?module=drafts&error=studio-conflict");
    const input = { ...d.content };
    for (const f of fields) if (f.type === "checkbox") input[f.name] = input[f.name] === "on";
    data.selected = { ...input, id: d.record_id, updated_at: d.base_version };
  }
  const notice = resource ? migrationNotices[resource] : undefined;
  const needsMigration = Boolean(notice && data?.error);
  const loadError = data?.error && !needsMigration ? data.error : undefined;
  const visibleError = params.error ? (errorMessages[params.error] ?? params.error) : undefined;
  const successMessage = params.status ? savedMessages[params.status] : undefined;

  const moduleHref = `/admin/dashboard?module=${activeModule}${q ? `&q=${encodeURIComponent(q)}` : ""}${filter !== "all" ? `&filter=${filter}` : ""}`;
  const records = resource && data ? filterRecords(data.records, resource, q, filter) : [];
  const navGroups = moduleGroups.map((group) => ({
    label: group.label,
    items: group.keys.map((key) => ({ key, label: moduleByKey[key].label })),
  }));

  return (
    <main className="min-h-screen bg-ground px-4 pb-16 pt-6 text-white sm:px-6">
      <div className="mx-auto max-w-[1560px]">
        <AdminHeader email={user.email} />

        {visibleError ? <AdminNotice tone="error">{visibleError}</AdminNotice> : null}
        {loadError ? <AdminNotice tone="error">{`Không thể tải dữ liệu: ${loadError}`}</AdminNotice> : null}
        {needsMigration && notice ? (
          <AdminNotice tone="warning">
            Mục {notice.name} chưa được kích hoạt trên Supabase. Chạy migration <code>{notice.file}</code> trong SQL Editor, sau đó tải lại
            trang.
          </AdminNotice>
        ) : null}
        {successMessage && !visibleError ? <AdminNotice tone="success">{successMessage}</AdminNotice> : null}

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
          <aside className="min-w-0 lg:sticky lg:top-4 lg:max-h-[95vh] lg:overflow-y-auto lg:self-start">
            <AdminNav groups={navGroups} active={activeModule} />
          </aside>

          <section className="min-w-0 space-y-5">
            {commands ? (
              <details className="space-y-3 rounded-xl bg-panel p-4">
                <summary className="cursor-pointer text-base font-semibold">Mây · Zalo giả lập ({commands.data?.length ?? 0})</summary>
                {commands.error ? <AdminNotice tone="warning">Không đọc được nhật ký lệnh.</AdminNotice> : null}
                {commands.data?.length === 0 ? <p>Chưa có lệnh.</p> : null}
                {commands.data?.map((c) => (
                  <details key={c.message_id} className="rounded-xl border border-white/10 p-3 text-sm">
                    <summary className="cursor-pointer">
                      {labels[c.state] ?? c.state} · {modules.find((m) => m.key === c.module)?.label} ·{" "}
                      {localTime(c.due_at ?? c.created_at).replace("T", " ")} giờ Việt Nam
                    </summary>
                    <p className="mt-2 break-all">
                      Lệnh {c.message_id} · {c.action} {c.error_code}
                    </p>
                    <p className="break-all">Phiên bản {c.digest}</p>
                    <pre className="whitespace-pre-wrap break-all">{JSON.stringify(c.payload, null, 2)}</pre>
                  </details>
                ))}
              </details>
            ) : null}
            {logs ? (
              <section className="space-y-3">
                <h2 className="text-2xl font-bold">{current.title}</h2>
                {logs.error ? <AdminNotice tone="warning">Cần kiểm tra migration Studio và quyền đọc.</AdminNotice> : null}
                {logs.data?.length === 0 ? <p>Chưa có dữ liệu.</p> : null}
                {(logs.data as unknown as AdminRecord[] | null)?.map((r) => {
                  const item = (r.content ?? r.current_data ?? r.previous ?? {}) as AdminRecord;
                  const target = modules.find((m) => m.resource === r.resource && (m.resource !== "studio_items" || m.key === item.kind));
                  return (
                    <article className="rounded-xl bg-panel p-4" key={String(r.id)}>
                      <small>
                        {localTime(r.created_at).replace("T", " · ")} · {target?.label ?? String(r.resource)} ·{" "}
                        {String(r.operation ?? "Nháp riêng")}
                      </small>
                      <h3 className="text-lg font-semibold">
                        {String(
                          item.name ?? item.title ?? item.display_name ?? item.image_key ?? item.question ?? target?.title ?? "Nội dung",
                        )}
                      </h3>
                      {!journal && target ? (
                        <Link
                          className="text-violet-300"
                          href={"/admin/dashboard?module=" + target.key + "&edit=" + (r.record_id ?? "new") + "&draft=" + r.id}
                        >
                          Mở bản nháp
                        </Link>
                      ) : null}
                      {activeModule === "history" ? (
                        <details>
                          <summary>Đối chiếu thay đổi</summary>
                          <dl>
                            {Object.keys({
                              ...(r.previous as AdminRecord),
                              ...(r.current_data as AdminRecord),
                            })
                              .filter(
                                (k) =>
                                  JSON.stringify((r.previous as AdminRecord)?.[k]) !== JSON.stringify((r.current_data as AdminRecord)?.[k]),
                              )
                              .map((k) => (
                                <div className="my-2 break-all" key={k}>
                                  <dt className="font-bold">{k}</dt>
                                  <dd>
                                    {JSON.stringify((r.previous as AdminRecord)?.[k] ?? null)} →{" "}
                                    {JSON.stringify((r.current_data as AdminRecord)?.[k] ?? null)}
                                  </dd>
                                </div>
                              ))}
                          </dl>
                        </details>
                      ) : null}
                    </article>
                  );
                })}
              </section>
            ) : null}
            {preview ? (
              <>
                <StudioOverview
                  events={preview[0].data ?? []}
                  slides={preview[1].data ?? []}
                  promotions={preview[2].data ?? []}
                  drafts={preview[3].count ?? 0}
                />
                {preview.some((r) => r.error) ? (
                  <AdminNotice tone="warning">Chưa tải đủ dữ liệu. Kiểm tra quyền và migration Studio.</AdminNotice>
                ) : null}
              </>
            ) : null}
            {resource === "studio_items" ? (
              <AdminNotice tone="warning">Đang soạn trong Studio. Chưa kết nối phát trên máy khách hoặc chạy lệnh của Mây.</AdminNotice>
            ) : null}
            {activeModule === "overview" ? (
              <Overview
                quickActions={[
                  {
                    href: "/admin/dashboard?module=leaderboard",
                    label: "Nhập xếp hạng tuần này",
                  },
                  {
                    href: "/admin/dashboard?module=tournaments&edit=new",
                    label: "Thêm giải đấu",
                  },
                  {
                    href: "/admin/dashboard?module=promotions&edit=new",
                    label: "Thêm khuyến mãi",
                  },
                  {
                    href: "/admin/dashboard?module=gear&edit=new",
                    label: "Thêm thiết bị cho thuê",
                  },
                  {
                    href: "/admin/dashboard?module=media",
                    label: "Đổi ảnh hoặc video đầu trang",
                  },
                ]}
                groups={moduleGroups.map((group) => ({
                  label: group.label,
                  items: group.keys.map((key) => ({
                    key,
                    label: moduleByKey[key].label,
                    count: counts?.[key] ?? null,
                  })),
                }))}
              />
            ) : null}

            {activeModule === "leaderboard" && !params.edit && !needsMigration ? (
              <LeaderboardQuickEntry branches={data?.branches ?? []} returnTo={moduleHref} />
            ) : null}

            {activeModule === "media" && !params.edit ? (
              <details className="rounded-xl bg-panel p-5 sm:p-6">
                <summary className="cursor-pointer py-1 text-lg font-extrabold text-white">Tải ảnh mới lên nhanh</summary>
                <p className="mt-2 max-w-3xl text-base leading-7 text-zinc-300">
                  Ảnh tải lên ở đây chưa hiển thị. Hãy mở dòng ảnh trong danh sách bên dưới rồi bật Hiển thị.
                </p>
                <form action={uploadImage} className="mt-5 grid gap-3 md:grid-cols-2">
                  <input type="hidden" name="return_to" value={moduleHref} />
                  <select name="bucket" required aria-label="Nhóm ảnh" className={adminInput}>
                    <option value="hero">Ảnh đầu trang</option>
                    <option value="branches">Cơ sở</option>
                    <option value="community">Cộng đồng</option>
                    <option value="hall-of-fame">Vinh danh</option>
                    <option value="members">Hội viên</option>
                  </select>
                  <input name="image_key" placeholder="Vị trí, ví dụ hero-main" aria-label="Vị trí ảnh" required className={adminInput} />
                  <input name="alt_text" placeholder="Mô tả ảnh" aria-label="Mô tả ảnh" required className={adminInput} />
                  <input
                    name="file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="File ảnh"
                    required
                    className={`${adminInput} py-2.5`}
                  />
                  <button className={`${adminButton} md:col-span-2`}>Tải lên</button>
                </form>
              </details>
            ) : null}

            {resource && data && !loadError && !needsMigration ? (
              <>
                {!params.edit ? <ListToolbar module={activeModule} q={q} filter={filter} filters={filtersFor(resource)} /> : null}
                <ResourceManager
                  key={activeModule + (params.edit ?? "") + (params.draft ?? "")}
                  title={current.title}
                  hint={current.hint}
                  resource={resource}
                  fields={fields}
                  records={records}
                  selected={data.selected}
                  editing={Boolean(params.edit)}
                  creating={params.edit === "new"}
                  moduleHref={moduleHref}
                  addLabel={current.addLabel}
                  truncated={data.truncated}
                />
              </>
            ) : null}
          </section>
        </div>
      </div>
    </main>
  );
}
