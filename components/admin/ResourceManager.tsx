import { EditorTabs, Album } from "./tournaments/TournamentEditor";
import { localTime, registrationState, todayVN } from "@/lib/cms/scheduling";
import Link from "next/link";
import { saveContent, saveDraft } from "@/app/admin/actions";
import type { AdminField, AdminRecord } from "@/lib/admin/types";
import { DeleteContentButton } from "./DeleteContentButton";
import { MediaUploadField } from "./MediaUploadField";
import { adminButton, adminGhostButton, adminInput, adminLabel } from "./styles";

export type { AdminField } from "@/lib/admin/types";

interface ResourceManagerProps {
  title: string;
  hint?: string;
  resource: string;
  fields: AdminField[];
  records: AdminRecord[];
  /** Full record being edited. Undefined while creating, or when the id was not found. */
  selected?: AdminRecord;
  /** True when the URL asks for the editor (a record id or "new"). */
  editing: boolean;
  /** True when the editor is for a new record. */
  creating: boolean;
  moduleHref: string;
  addLabel?: string;
  truncated?: boolean;
}

const groupLabels: Record<Exclude<NonNullable<AdminField["group"]>, "visibility">, string> = {
  main: "Thông tin chính",
  media: "Hình ảnh và video",
  details: "Nội dung chi tiết",
  status: "Tùy chọn nâng cao",
};

function recordLabel(record: AdminRecord) {
  if (typeof record.branch_slug === "string" && typeof record.period_type === "string")
    return `#${String(record.rank ?? "")} ${String(record.display_name ?? "")} · ${record.branch_slug} · ${record.period_type === "week" ? "Tuần" : "Tháng"} ${String(record.period_start ?? "")}`;
  return String(record.name ?? record.display_name ?? record.title ?? record.question ?? record.image_key ?? record.slug ?? record.id);
}

function recordStatus(record: AdminRecord, resource: string) {
  const live = Boolean(record.published && record.verified);
  const expired = typeof record.valid_until === "string" && record.valid_until < todayVN();

  if (!live) return "Nháp";
  if (resource === "tournaments" && registrationState(record) === "registration_open") return "Đang mở đăng ký";
  if (resource === "tournaments" && record.status === "ongoing") return "Đang thi đấu";
  if (resource === "tournaments" && record.status === "registration_open") return "Đã đóng đăng ký";
  if (resource === "tournaments" && record.status === "upcoming") return "Sắp diễn ra";
  if (resource === "studio_items") return "Bật trong Studio";
  if (resource === "tournaments" && record.status === "completed") return "Đã kết thúc";
  if (expired) return "Hết hạn";
  if (resource === "gear_items" && live && record.out_of_stock) return "Tạm hết";
  if (live && record.featured) return "Nổi bật";

  return "Đang hiển thị";
}

function pillClass(label: string) {
  if (label === "Hết hạn") return "bg-red-500/20 text-red-200";
  if (["Nổi bật", "Đang hiển thị", "Đang mở đăng ký"].includes(label)) return "bg-accent/20 text-[#e0c2ff]";
  return "bg-white/10 text-zinc-200";
}

function Field({ field, record, resource }: { field: AdminField; record?: AdminRecord; resource: string }) {
  const value = record?.[field.name];

  if (field.type === "image" || field.type === "video") {
    return (
      <MediaUploadField
        name={field.name}
        label={field.label}
        kind={field.type}
        resource={resource}
        currentUrl={typeof value === "string" ? value : ""}
        required={field.required}
      />
    );
  }

  if (field.type === "promotion-tiers") {
    return (
      <div data-admin-field={field.name} className="md:col-span-2">
        <p className={adminLabel}>{field.label}</p>
        <p className="mt-1 text-[13px] text-zinc-400">Dùng cho loại “Ưu đãi nạp tiền”. Bỏ trống toàn bộ dòng nếu chưa dùng.</p>
        <div className="mt-3 space-y-3">
          {Array.from({ length: Math.max(8, Array.isArray(record?.saved_tiers) ? record.saved_tiers.length : 0) }, (_, index) => {
            const row = index + 1;
            return (
              <div key={row} className="grid gap-3 rounded-lg bg-ground/60 p-3 md:grid-cols-[1fr_1fr_1fr_1.4fr_0.7fr]">
                <label className={adminLabel}>
                  Mức nạp
                  <input
                    name={`tier_${row}_pay_amount`}
                    type="number"
                    min="0"
                    defaultValue={String(record?.[`tier_${row}_pay_amount`] ?? "")}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className={adminLabel}>
                  Khách nhận
                  <input
                    name={`tier_${row}_receive_amount`}
                    type="number"
                    min="0"
                    defaultValue={String(record?.[`tier_${row}_receive_amount`] ?? "")}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className={adminLabel}>
                  Tặng thêm
                  <input
                    name={`tier_${row}_bonus_amount`}
                    type="number"
                    min="0"
                    defaultValue={String(record?.[`tier_${row}_bonus_amount`] ?? "")}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className={adminLabel}>
                  Ghi chú
                  <input name={`tier_${row}_note`} defaultValue={String(record?.[`tier_${row}_note`] ?? "")} className={`${adminInput} mt-1`} />
                </label>
                <label className={adminLabel}>
                  Thứ tự
                  <input
                    name={`tier_${row}_sort_order`}
                    type="number"
                    defaultValue={String(record?.[`tier_${row}_sort_order`] ?? index)}
                    className={`${adminInput} mt-1`}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <label data-admin-field={field.name} className="flex min-h-10 items-center gap-2 text-sm text-zinc-200">
        <input type="checkbox" name={field.name} defaultChecked={Boolean(value)} className="size-5 accent-violet-500" />
        {field.label}
      </label>
    );
  }

  if (field.type === "textarea") {
    return (
      <label data-admin-field={field.name} className={`${adminLabel} md:col-span-2`}>
        {field.label}
        <textarea
          name={field.name}
          defaultValue={typeof value === "string" ? value : ""}
          required={field.required}
          rows={4}
          className={`${adminInput} mt-1 py-3`}
        />
      </label>
    );
  }

  if (field.type === "select") {
    const first = field.options?.[0];
    return (
      <label data-admin-field={field.name} className={adminLabel}>
        {field.label}
        <select
          name={field.name}
          defaultValue={String(value ?? (typeof first === "string" ? first : first?.value) ?? "")}
          className={`${adminInput} mt-1`}
        >
          {field.options?.map((option) => {
            const optionValue = typeof option === "string" ? option : option.value;
            const label = typeof option === "string" ? option : option.label;
            return (
              <option key={optionValue} value={optionValue}>
                {label}
              </option>
            );
          })}
        </select>
      </label>
    );
  }

  const inputValue = field.type === "datetime-local" && typeof value === "string" ? localTime(value) : String(value ?? "");
  return (
    <label data-admin-field={field.name} className={adminLabel}>
      {field.label}
      <input
        name={field.name}
        type={field.type ?? "text"}
        defaultValue={inputValue}
        required={field.required}
        className={`${adminInput} mt-1`}
      />
    </label>
  );
}

function Editor({ resource, fields, record, backHref }: { resource: string; fields: AdminField[]; record?: AdminRecord; backHref: string }) {
  const grouped = fields.reduce<Record<string, AdminField[]>>((acc, field) => {
    const group = field.group ?? "main";
    acc[group] = [...(acc[group] ?? []), field];
    return acc;
  }, {});
  const draw = (f: AdminField) => <Field key={f.name} field={f} record={record} resource={resource} />;
  const body = fields.filter((f) => f.group !== "visibility");
  const grid = (inputs: AdminField[], extra?: React.ReactNode) => (
    <div className="grid gap-4 rounded-xl bg-panel p-5 md:grid-cols-2">
      {inputs.map(draw)}
      {extra}
    </div>
  );
  const groupIndex = (name: string) =>
    /^top_|^prize_/.test(name)
      ? 2
      : /^(summary_|highlight_|facebook_|recap_|show_in_hall|video_|poster_)/.test(name)
        ? 3
        : /^(registration_|rules|format|entry_fee)/.test(name)
          ? 1
          : 0;
  const tabs =
    resource === "tournaments"
      ? ["Thông tin giải", "Đăng ký & thể lệ", "Kết quả", "Tổng kết"].map((title, i) => ({
          title,
          children:
            i === 2 ? (
              <div className="space-y-3">
                <details className="rounded-lg bg-panel p-3">
                  <summary className="cursor-pointer text-sm">Tổng giải thưởng</summary>
                  {grid(body.filter((f) => f.name === "prize_pool"))}
                </details>
                {["first", "second", "third"].map((prize, j) => (
                  <section className="rounded-xl bg-panel pt-4" key={prize}>
                    <h3 className="px-5 font-bold text-amber-200">{["Nhà vô địch", "Á quân", "Hạng ba"][j]}</h3>
                    {grid(["top_" + (j + 1), "prize_" + prize, "top_" + (j + 1) + "_image"].map((name) => body.find((f) => f.name === name)!))}
                  </section>
                ))}
              </div>
            ) : (
              grid(
                body.filter((f) => groupIndex(f.name) === i),
                i === 3 ? <Album urls={Array.isArray(record?.recap_album) ? record.recap_album : []} /> : null,
              )
            ),
        }))
      : resource === "promotions"
        ? [
            {
              title: "Chương trình",
              children: grid(
                body.filter(
                  (f) =>
                    !f.name.startsWith("until_") &&
                    !f.name.startsWith("scope_") &&
                    !["promotion_tiers", "valid_from", "valid_until", "branch_scope"].includes(f.name),
                ),
              ),
            },
            {
              title: "Mốc thưởng",
              children: grid(
                body.filter((f) => f.name === "promotion_tiers"),
                <label className="md:col-span-2">
                  <input type="hidden" name="previous_type" value={String(record?.previous_type ?? record?.promotion_type ?? "")} />
                  <input type="checkbox" name="replace_tiers" defaultChecked={record?.replace_tiers === "on"} /> Cập nhật toàn bộ bảng mốc khi
                  lưu. Bỏ chọn để giữ nguyên các mốc hiện tại.
                </label>,
              ),
            },
            {
              title: "Cơ sở & lịch",
              children: (
                <div className="space-y-3">
                  <p className="text-sm text-zinc-300">
                    Chọn cơ sở tham gia. Nếu chưa chọn, giữ phạm vi cũ. Bỏ hết các cơ sở đã chọn để áp dụng toàn hệ thống.
                  </p>
                  <input type="hidden" name="was_scoped" value={Array.isArray(record?.branch_ids) || record?.was_scoped === "1" ? "1" : "0"} />
                  {grid(body.filter((f) => f.name.startsWith("scope_") || ["valid_from", "valid_until", "branch_scope"].includes(f.name)))}
                  {grid(
                    body.filter((f) => f.name.startsWith("until_")),
                    <p className="md:col-span-2 text-sm">
                      Hạn riêng chỉ dùng cho cơ sở cần gia hạn. Để trống để áp dụng lịch chung.
                      <input type="hidden" name="branch_editor" value="1" />
                    </p>,
                  )}
                </div>
              ),
            },
          ]
        : (["main", "media", "details", "status"] as const)
            .filter((g) => grouped[g]?.length)
            .map((g) => ({ title: groupLabels[g], children: grid(grouped[g]) }));
  const visibilityFields = grouped.visibility ?? [];

  return (
    <form action={saveDraft} className="space-y-3">
      <input type="hidden" name="resource" value={resource} />
      <input type="hidden" name="return_to" value={backHref} />
      <input type="hidden" name="expected_at" value={String(record?.updated_at ?? "")} />
      {resource === "studio_items" ? (
        <input type="hidden" name="kind" value={new URLSearchParams(backHref.split("?")[1]).get("module") ?? ""} />
      ) : null}
      {record?.id ? <input type="hidden" name="id" value={String(record.id)} /> : null}

      {visibilityFields.length ? (
        <div className="flex flex-wrap items-center gap-x-6 rounded-xl bg-panel px-4 py-1">
          {visibilityFields.map((field) => (
            <Field
              key={field.name}
              field={resource === "studio_items" && field.name === "published" ? { ...field, label: "Bật trong Studio" } : field}
              record={record}
              resource={resource}
            />
          ))}
        </div>
      ) : null}

      <EditorTabs
        panels={tabs}
        tournament={resource === "tournaments"}
        initial={backHref.includes("module=recaps") || backHref.includes("module=calendar") ? 2 : 0}
      />

      <p className="text-sm text-zinc-400">
        Lưu nháp riêng để giữ tệp mới trong kho riêng. Lưu thay đổi sẽ chuyển tệp sang kho công khai. Riêng ảnh kết quả giải đấu nằm ở kho riêng và chỉ hiện khi giải đang công khai.
      </p>
      <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 bg-ground py-3 [&>button]:px-3 [&>button]:text-sm [&>a]:px-3 [&>a]:text-sm">
        <button type="submit" formNoValidate className={adminGhostButton}>
          Lưu nháp riêng
        </button>
        <button type="submit" formAction={saveContent} className={adminButton + " !bg-violet-300"}>{record ? "Lưu thay đổi" : "Tạo mới"}</button>
        <Link href={backHref} className={adminGhostButton}>
          Hủy
        </Link>
      </div>
    </form>
  );
}

export function ResourceManager({
  title,
  hint,
  resource,
  fields,
  records,
  selected,
  editing,
  creating,
  moduleHref,
  addLabel,
  truncated,
}: ResourceManagerProps) {
  const missing = editing && !creating && !selected;

  return (
    <section className="space-y-5">
      <div className={editing ? "hidden" : "flex flex-wrap items-start justify-between gap-4"}>
        <div>
          <h2 className="text-2xl font-bold text-white">{title}</h2>
          {hint ? <p className="mt-3 max-w-3xl text-base leading-7 text-zinc-300">{hint}</p> : null}
        </div>
        {editing || moduleHref.includes("module=recaps") || moduleHref.includes("module=calendar") ? null : (
          <Link href={`${moduleHref}&edit=new`} className={adminButton}>
            {addLabel ?? "Thêm mới"}
          </Link>
        )}
      </div>

      <div className={editing ? "grid gap-5" : ""}>
        <div className={`self-start overflow-hidden rounded-xl bg-panel ${editing ? "hidden" : ""}`}>
          <div className="grid grid-cols-[1fr_auto] gap-3 px-5 py-4 text-[13px] font-bold uppercase tracking-wider text-zinc-400">
            <span>
              Danh sách ({records.length}
              {truncated ? "+" : ""})
            </span>
            <span>Trạng thái</span>
          </div>
          <div className="max-h-[70vh] space-y-1 overflow-y-auto px-2 pb-2">
            {records.map((record) => {
              const isSelected = selected?.id === record.id;
              const status = recordStatus(record, resource);
              return (
                <Link
                  key={String(record.id)}
                  href={`${moduleHref}&edit=${String(record.id)}`}
                  className={`press grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-3 py-3 transition-colors ${isSelected ? "bg-accent/15" : "hover:bg-white/5"}`}
                >
                  <span className="min-w-0">
                    <span className="block break-words text-base font-semibold text-zinc-100">{recordLabel(record)}</span>
                    {resource === "promotions" ? (
                      <span className="mt-1 block text-sm text-zinc-300">
                        {String(record.valid_from ?? "Không giới hạn")} → {String(record.valid_until ?? "Không giới hạn")} ·{" "}
                        {String(record.branch_scope ?? "Tất cả cơ sở")}
                      </span>
                    ) : null}
                    {resource === "studio_items" ? (
                      <span className="mt-1 block text-sm text-zinc-300">
                        {[localTime(record.starts_at), localTime(record.ends_at)].filter(Boolean).join(" → ").replaceAll("T", " ")}
                      </span>
                    ) : null}
                    {record.slug ? <span className="mt-1 block truncate text-[13px] text-zinc-400">{String(record.slug)}</span> : null}
                  </span>
                  <span className={`whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-bold ${pillClass(status)}`}>{status}</span>
                </Link>
              );
            })}
            {!records.length ? <p className="p-4 text-base text-zinc-300">Chưa có mục nào phù hợp.</p> : null}
            {truncated ? <p className="p-4 text-[13px] text-zinc-400">Đang hiển thị và tìm trong 200 mục gần nhất.</p> : null}
          </div>
        </div>

        {editing ? (
          <div className="min-w-0">
            <Link
              href={moduleHref}
              className="mb-2 inline-flex min-h-11 items-center text-base font-semibold text-zinc-300 underline hover:text-white"
            >
              ← {title}
            </Link>
            {missing ? (
              <p className="rounded-xl bg-panel p-5 text-base text-zinc-200">
                Không tìm thấy mục này. Có thể nó đã bị xóa. Hãy chọn lại trong danh sách.
              </p>
            ) : (
              <>
                <h3 className="mb-3 text-2xl font-bold text-white">{selected ? recordLabel(selected) : "Thêm mới"}</h3>
                <Editor resource={resource} fields={fields} record={selected} backHref={moduleHref} />
                {selected?.id ? <DeleteContentButton resource={resource} id={String(selected.id)} returnTo={moduleHref} /> : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
