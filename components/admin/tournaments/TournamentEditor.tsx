"use client";
import Link from "next/link";
import { modules } from "@/lib/admin/config";
import { localTime, todayVN } from "@/lib/cms/scheduling";
import { isStudioMediaSrc, studioMediaObjectName } from "@/lib/cms/validation";

import { useState, useRef, useEffect, type ReactNode } from "react";
import Image from "next/image";
import { MediaUploadField } from "../MediaUploadField";
import { adminGhostButton } from "../styles";
import { Medal, Trophy, Plus } from "lucide-react";

type Panel = { title: string; children: ReactNode };
export function EditorTabs({ panels, initial = 0, tournament = false }: { panels: Panel[]; initial?: number; tournament?: boolean }) {
  const [tab, choose] = useState(initial);
  const root = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Record<string, string>>({});
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const changed = (event?: Event) => {
      const control = event?.target;
      if (control instanceof HTMLInputElement && control.name.startsWith("tier_")) {
        const replace = form.querySelector<HTMLInputElement>('[name="replace_tiers"]');
        if (replace) replace.checked = true;
      }
      if (control instanceof HTMLInputElement && control.name === "published" && control.checked) {
        const verified = form.querySelector<HTMLInputElement>('[name="verified"]');
        if (verified) verified.checked = true;
      }
      const type = form.querySelector<HTMLSelectElement>('[name="promotion_type"]');
      if (type) {
        const price = form.querySelector<HTMLElement>('[data-admin-field="price"]');
        const tiers = form.querySelector<HTMLElement>('[data-admin-field="promotion_tiers"]');
        if (price) price.style.display = type.value === "topup_bonus" ? "none" : "";
        if (tiers) tiers.style.display = type.value !== "topup_bonus" ? "none" : "";
      }
      if (tournament) {
        const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));
        form.querySelectorAll<HTMLInputElement>("input[data-preview]").forEach((el) => {
          if (el.dataset.preview && el.value.startsWith("studio:")) data[el.name] = el.dataset.preview;
        });
        setPreview(data);
      }
    };
    const reveal = (event: Event) => {
      if (event.target instanceof HTMLElement) {
        const index = event.target.closest<HTMLElement>("[data-tab]")?.dataset.tab;
        if (index) choose(Number(index));
      }
    };
    const guard = (event: Event) => {
      if (form.querySelector("[data-busy]")) {
        event.preventDefault();
        window.alert("Ảnh hoặc video đang tải. Vui lòng chờ tải xong.");
      }
    };
    changed();
    form.addEventListener("input", changed);
    form.addEventListener("invalid", reveal, true);
    form.addEventListener("submit", guard);
    return () => {
      form.removeEventListener("input", changed);
      form.removeEventListener("invalid", reveal, true);
      form.removeEventListener("submit", guard);
    };
  }, [tournament]);
  return (
    <div ref={root}>
      <div className="mb-4 flex flex-wrap gap-x-4 border-b border-white/10">
        {panels.map((p, i) => (
          <button
            type="button"
            key={p.title}
            aria-pressed={tab === i}
            onClick={() => choose(i)}
            className={"border-b-2 py-3 text-sm font-semibold " + (tab === i ? "border-accent text-white" : "border-transparent text-zinc-400")}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div className={tournament && tab > 1 ? "grid gap-5 xl:grid-cols-[1.15fr_1fr]" : ""}>
        <div>
          {panels.map((p, i) => (
            <div data-tab={i} hidden={i !== tab} key={p.title}>
              {p.children}
            </div>
          ))}
        </div>
        {tournament && tab > 1 ? (
          <aside className="self-start rounded-xl bg-panel p-4 xl:sticky xl:top-4">
            <h3 className="mb-4 font-bold">Xem trước tổng kết</h3>
            {preview.recap_cover && valid(preview.recap_cover) ? (
              <Image src={preview.recap_cover} alt="Poster tổng kết" width={960} height={540} unoptimized={isStudioMediaSrc(preview.recap_cover)} className="aspect-video w-full object-contain" />
            ) : (
              <div className="flex aspect-video flex-col justify-center gap-2 rounded-lg bg-gradient-to-br from-violet-900 to-ground p-3 text-center">
                <strong className="break-words text-lg font-black italic">{preview.name || "Tên giải"}</strong>
                <div className="grid grid-cols-3 items-end gap-2">
                  {[2, 1, 3].map((n) => {
                    const url = preview["top_" + n + "_image"];
                    return (
                      <div className="min-w-0" key={n}>
                        <span className={n === 1 ? "text-amber-300" : "text-zinc-200"}>Top {n}</span>
                        <div className={"relative grid place-items-center bg-black/30 " + (n === 1 ? "aspect-square" : "aspect-[4/3]")}>
                          {url && valid(url) ? (
                            <Image src={url} alt={"Top " + n} fill sizes="160px" unoptimized={isStudioMediaSrc(url)} className="object-contain" />
                          ) : n === 1 ? (
                            <Trophy />
                          ) : (
                            <Medal />
                          )}
                        </div>
                        <div className="break-words font-bold">{preview["top_" + n] || "—"}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <p className="mt-4 break-words font-bold">{preview.summary_title}</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-zinc-300">{preview.summary_content}</p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
function valid(url: string) {
  return (
    url.startsWith("blob:") || /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(url) || url.startsWith("/images/") || studioMediaObjectName(url) !== null
  );
}
export function Album({ urls }: { urls: string[] }) {
  const [slots, set] = useState(() => urls.map((url, id) => ({ url, id })));
  const next = useRef(urls.length);
  return (
    <div className="space-y-3 md:col-span-2">
      <p className="font-bold">Album thi đấu</p>
      {slots.map(({ url, id }, i) => (
        <div key={id} className="rounded-lg border border-white/10 p-3">
          <MediaUploadField name="album_image" kind="image" label={"Khoảnh khắc " + (i + 1)} currentUrl={url} resource="tournaments" />
          <button type="button" className="mt-2 text-zinc-300" onClick={() => set(slots.filter((s) => s.id !== id))}>
            Gỡ khỏi album
          </button>
        </div>
      ))}
      <button type="button" className={adminGhostButton} onClick={() => set([...slots, { url: "", id: next.current++ }])}>
        <Plus size={16} />
        Thêm ảnh
      </button>
    </div>
  );
}
type Entry = { id: string; name: string; status: string; branch_name: string | null; starts_at: string | null; placements: unknown[] };
type Slide = { title: string; body: string | null; image_url: string | null; duration_seconds: number | null };
type Offer = { id: string; name: string; valid_from: string | null; valid_until: string | null };
export function StudioOverview({
  events,
  slides,
  promotions,
  drafts,
}: {
  events: Entry[];
  slides: Slide[];
  promotions: Offer[];
  drafts: number;
}) {
  const [index, set] = useState(0);
  const [offset, week] = useState(0);
  const current = slides[index % slides.length];
  const now = new Date(todayVN() + "T00:00:00Z");
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(now.getTime() + (offset * 7 + i - ((now.getUTCDay() + 6) % 7)) * 86400000).toISOString().slice(0, 10),
  );
  const items = [
    ...promotions.map((p) => ({ label: p.name, start: p.valid_from ?? days[0], end: p.valid_until ?? days[6], href: "calendar&edit=" + p.id })),
    ...events
      .filter((t) => t.starts_at)
      .map((t) => ({
        label: t.name,
        start: localTime(t.starts_at).slice(0, 10),
        end: localTime(t.starts_at).slice(0, 10),
        href: "tournaments&edit=" + t.id,
      })),
  ]
    .filter((x) => x.start <= days[6] && x.end >= days[0])
    .sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-semibold">Tổng quan</h2>
        <details className="relative">
          <summary className="cursor-pointer rounded-lg bg-violet-300 px-4 py-2 font-bold text-black">Tạo nội dung</summary>
          <div className="absolute right-0 z-20 grid max-h-80 w-60 overflow-auto rounded-xl bg-panel p-3 shadow-xl">
            {modules
              .filter((m) => m.resource && !["recaps", "calendar"].includes(m.key))
              .map((m) => (
                <Link className="p-2 hover:bg-white/10" key={m.key} href={"/admin/dashboard?module=" + m.key + "&edit=new"}>
                  {m.label}
                </Link>
              ))}
          </div>
        </details>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-xl bg-panel p-5">
          <h3 className="mb-3 text-xl font-bold">Việc cần theo dõi</h3>
          <Link className="block py-3 text-violet-300" href="/admin/dashboard?module=drafts">
            {drafts} bản nháp riêng →
          </Link>
          {events
            .filter((t) => t.status !== "completed" || !t.placements?.length)
            .slice(0, 4)
            .map((t) => (
              <Link
                className="block border-t border-white/10 py-3"
                key={t.id}
                href={"/admin/dashboard?module=" + (t.status === "completed" ? "recaps" : "tournaments") + "&edit=" + t.id}
              >
                <span className="block text-sm text-amber-200">{t.status === "completed" ? "Chờ tổng kết" : t.branch_name}</span>
                <b>{t.name}</b>
              </Link>
            ))}
        </section>
        <section className="rounded-xl bg-panel p-5">
          <div className="mb-4 flex flex-wrap justify-between">
            <h3 className="text-xl font-bold">Gaming Hub</h3>
            <Link className="text-violet-300" href="/admin/dashboard?module=slides">
              Quản lý trình chiếu
            </Link>
          </div>
          <div className="relative flex aspect-video items-end overflow-hidden rounded-lg bg-ground p-4">
            {current?.image_url && valid(current.image_url) ? (
              <Image src={current.image_url} fill alt="" className="object-cover" sizes="600px" />
            ) : null}
            <div className="absolute inset-0 bg-gradient-to-t from-black" />
            <div className="relative">
              <strong className="text-2xl font-black uppercase italic">{current?.title ?? "Chưa có nội dung trình chiếu"}</strong>
              <p className="line-clamp-2">{current?.body}</p>
            </div>
          </div>
          {current ? (
            <div className="mt-2 flex justify-between">
              <small>
                Xem thử · {(index % slides.length) + 1}/{slides.length}
              </small>
              <button onClick={() => set(index + 1)}>Tiếp theo →</button>
            </div>
          ) : null}
        </section>
      </div>
      <section className="rounded-xl bg-panel p-5">
        <div className="flex flex-wrap justify-between gap-3">
          <h3 className="text-xl font-bold">Lịch trong tuần</h3>
          <div className="flex gap-4">
            <button aria-label="Tuần trước" onClick={() => week(offset - 1)}>
              ←
            </button>
            <button onClick={() => week(0)}>Tuần này</button>
            <button aria-label="Tuần sau" onClick={() => week(offset + 1)}>
              →
            </button>
          </div>
        </div>
        <div className="mt-3 hidden grid-cols-7 text-center text-sm md:grid">
          {days.map((d) => (
            <span key={d} className={d === todayVN() ? "text-violet-300" : "text-zinc-400"}>
              {d.slice(8)}/{d.slice(5, 7)}
            </span>
          ))}
        </div>
        {!items.length ? (
          <p className="py-3 text-zinc-400">
            Chưa có lịch từ {days[0]} đến {days[6]}.
          </p>
        ) : null}
        {items.map((x) => (
          <div className="mt-2 md:grid md:grid-cols-7" key={x.href}>
            <Link
              style={{ gridColumn: Math.max(0, days.indexOf(x.start)) + 1 + " / " + (x.end > days[6] ? 8 : days.indexOf(x.end) + 2) }}
              href={"/admin/dashboard?module=" + x.href}
              className={
                "block break-words rounded-md px-2 py-2 text-sm " +
                (x.href.startsWith("calendar") ? "bg-violet-400/20 text-violet-100" : "bg-emerald-400/20 text-emerald-100")
              }
            >
              <span className="md:hidden">{x.start} · </span>
              {x.label}
            </Link>
          </div>
        ))}
      </section>
    </div>
  );
}

import {
  LayoutDashboard,
  PanelsTopLeft,
  Clock3,
  Cloud,
  ScrollText,
  Gift,
  Monitor,
  Mouse,
  MapPin,
  Images,
  CalendarDays,
  ListOrdered,
  History,
  QrCode,
  Tv,
  Megaphone,
  Menu,
  Search,
  HelpCircle,
  ChevronDown,
} from "lucide-react";
const navIcons: Record<string, typeof Trophy> = {
  overview: LayoutDashboard,
  media: PanelsTopLeft,
  branches: MapPin,
  pc_tiers: Monitor,
  gear: Mouse,
  announcements: Megaphone,
  faq: HelpCircle,
  promotions: Gift,
  calendar: CalendarDays,
  tournaments: Trophy,
  recaps: Medal,
  leaderboard: ListOrdered,
  honors: Medal,
  slides: Tv,
  air: Clock3,
  hub_qr: QrCode,
  gallery: Images,
  drafts: Cloud,
  jobs: Clock3,
  history: History,
  activity: ScrollText,
};
export function StudioNav({ groups, active }: { groups: { label: string; items: { label: string; key: string }[] }[]; active: string }) {
  const [query, find] = useState("");
  const [mobile, set] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        set(true);
        requestAnimationFrame(() => search.current?.focus());
      }
      if (ev.key === "Escape") set(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  function item({ key, label }: { key: string; label: string }) {
    const Icon = navIcons[key] ?? ScrollText;
    return (
      <Link
        onClick={() => {
          set(false);
          find("");
        }}
        key={key}
        aria-current={active === key ? "page" : undefined}
        className={
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold " +
          (active === key ? "bg-white/10 text-violet-200" : "text-zinc-300 hover:bg-white/5")
        }
        href={"/admin/dashboard?module=" + key}
      >
        <Icon size={16} />
        {label}
      </Link>
    );
  }
  return (
    <nav aria-label="Chức năng" className="rounded-xl bg-panel p-2 lg:p-3">
      <button aria-expanded={mobile} onClick={() => set(!mobile)} className="flex w-full items-center gap-3 p-2 lg:hidden">
        <Menu size={18} />
        Danh mục quản trị
      </button>
      <div className={mobile ? "" : "hidden lg:block"}>
        <label className="mb-3 flex items-center gap-2 rounded-lg bg-ground p-2 text-zinc-300">
          <Search size={16} />
          <input
            aria-label="Tìm nhanh"
            ref={search}
            className="w-full min-w-0 bg-transparent text-sm"
            placeholder="Tìm nhanh · Ctrl K"
            type="search"
            value={query}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        {item({ key: "overview", label: "Tổng quan" })}
        {groups.map((g) => {
          const hit = g.items.filter((i) => i.label.toLowerCase().includes(query.toLowerCase()));
          return hit.length ? (
            <details open key={g.label + query}>
              <summary className="mt-3 flex cursor-pointer items-center justify-between px-3 py-1 text-xs text-zinc-400">
                {g.label}
                <ChevronDown size={13} />
              </summary>
              {hit.map(item)}
            </details>
          ) : null;
        })}
      </div>
    </nav>
  );
}
