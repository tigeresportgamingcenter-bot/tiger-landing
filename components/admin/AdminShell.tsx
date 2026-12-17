import { StudioNav } from "./tournaments/TournamentEditor";
import Link from "next/link";
import { logout } from "@/app/admin/actions";
import { TigerMark } from "@/components/ui/TigerMark";
import type { ListFilter } from "@/lib/admin/data";
import { adminGhostButton, adminInputBare } from "./styles";

type NoticeTone = "error" | "warning" | "success";

const toneClass: Record<NoticeTone, string> = {
  error: "bg-red-500/15 text-red-200",
  warning: "bg-amber-500/15 text-amber-200",
  success: "bg-emerald-500/15 text-emerald-200",
};

export interface NavItem {
  key: string;
  label: string;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

export function AdminHeader({ email }: { email?: string }) {
  return (
    <header className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <TigerMark />
        <div>
          <p className="hidden text-xs font-bold uppercase tracking-widest text-accent sm:block">Tiger Esports</p>
          <h1 className="text-lg font-black italic leading-none text-white sm:text-2xl">Tiger Studio</h1>
          {email ? <p className="mt-1 hidden text-sm text-zinc-400 sm:block">{email}</p> : null}
        </div>
      </div>
      <div className="flex gap-2">
        <Link href="/" target="_blank" className="hidden p-2 text-sm text-zinc-300 sm:block">
          Xem website
        </Link>
        <form action={logout}>
          <button className="rounded-lg bg-white/10 p-2 text-sm">Đăng xuất</button>
        </form>
      </div>
    </header>
  );
}

export function AdminNav({ groups, active }: { groups: NavGroup[]; active: string }) {
  return <StudioNav groups={groups} active={active} />;
}

export function AdminNotice({ tone, children }: { tone: NoticeTone; children: React.ReactNode }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`mt-5 rounded-lg px-4 py-3 text-base leading-7 ${toneClass[tone]}`}>
      {children}
    </p>
  );
}

export interface OverviewData {
  quickActions: Array<{ href: string; label: string }>;
  groups: Array<{ label: string; items: Array<{ key: string; label: string; count: number | null }> }>;
}

export function Overview({ quickActions, groups }: OverviewData) {
  return (
    <div className="space-y-8">
      <details>
        <summary className="cursor-pointer py-2 text-zinc-300">Lối tắt và thống kê nội dung</summary>
        <section aria-labelledby="quick">
          <h2 id="quick" className="font-display text-3xl uppercase text-white">
            Việc hay làm
          </h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {quickActions.map((action) => (
              <Link key={action.href} href={action.href} className={adminGhostButton}>
                {action.label}
              </Link>
            ))}
          </div>
        </section>

        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="font-display text-3xl uppercase text-white">{group.label}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.items.map((item) => (
                <Link
                  key={item.key}
                  href={`/admin/dashboard?module=${item.key}`}
                  className="press group flex items-center justify-between gap-4 rounded-xl bg-panel p-5 transition-colors hover:bg-white/10"
                >
                  <span className="text-lg font-semibold text-zinc-100 group-hover:text-accent">{item.label}</span>
                  <span className="font-display text-4xl leading-none text-white">{item.count ?? "–"}</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </details>
    </div>
  );
}

export function ListToolbar({ module, q, filter, filters }: { module: string; q: string; filter: string; filters: ListFilter[] }) {
  const href = (value: string) =>
    `/admin/dashboard?module=${module}${q ? `&q=${encodeURIComponent(q)}` : ""}${value !== "all" ? `&filter=${value}` : ""}`;
  return (
    <div className="space-y-3">
      <form className="flex gap-2">
        <input type="hidden" name="module" value={module} />
        {filter !== "all" ? <input type="hidden" name="filter" value={filter} /> : null}
        <input name="q" defaultValue={q} placeholder="Tìm theo tên..." aria-label="Tìm kiếm" className={adminInputBare} />
        <button className={adminGhostButton}>Tìm</button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo trạng thái">
        {filters.map((item) => (
          <Link
            key={item.value}
            href={href(item.value)}
            aria-current={filter === item.value ? "true" : undefined}
            className={`press inline-flex min-h-11 items-center rounded-full px-4 text-base font-semibold transition-colors ${filter === item.value ? "bg-accent text-ground" : "bg-panel text-zinc-200 hover:bg-white/10"}`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
