/** Original fan-made mark: a football inside a chevron shield. Not affiliated with the NFL. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 1.5 29 6v10.5c0 7-5.6 12.2-13 14-7.4-1.8-13-7-13-14V6z" fill="#0b2230" stroke="#00a8e8" strokeWidth="1.6" />
      <ellipse cx="16" cy="16" rx="8.2" ry="5.2" transform="rotate(-35 16 16)" fill="#f5f5f5" />
      <path d="M12.6 19.4 19.4 12.6" stroke="#0b2230" strokeWidth="1.3" />
      {[-1.5, 0, 1.5].map((o) => (
        <path key={o} d={`M${14.9 + o} ${14.1 + o} l1.9 1.9`} stroke="#0b2230" strokeWidth="1.1" transform={`translate(${o * 0.2} ${-o * 0.2})`} />
      ))}
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className="font-display text-[19px] font-extrabold uppercase leading-none tracking-wide">
        Playoff <span className="text-accent">Challenge</span>
      </span>
    </span>
  );
}
