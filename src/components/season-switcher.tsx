"use client";
export function SeasonSwitcher({ seasons, current }: { seasons: { id: number; name: string; is_demo: boolean }[]; current: number | null }) {
  if (seasons.length < 2) return null;
  return (
    <select
      aria-label="Season"
      className="rounded-[3px] border border-line bg-bg px-2 py-1 font-display text-xs font-bold uppercase tracking-wider text-ink"
      value={current ?? ""}
      onChange={(e) => {
        document.cookie = `pc_season=${e.target.value}; path=/; max-age=31536000; samesite=lax`;
        const url = new URL(location.href);
        url.searchParams.delete("season");
        url.searchParams.delete("round");
        location.href = url.toString();
      }}
    >
      {seasons.map((s) => (
        <option key={s.id} value={s.id}>
          {s.is_demo ? "DEMO · " : ""}{s.name}
        </option>
      ))}
    </select>
  );
}
