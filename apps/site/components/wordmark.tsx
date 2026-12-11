// The mark is a round's first three stops: two served, one still ahead.
export function Wordmark() {
  return (
    <span className="wordmark">
      <svg viewBox="0 0 34 20" width="34" height="20" aria-hidden="true">
        <path d="M5 10h24" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="5" cy="10" r="4.5" fill="currentColor" />
        <circle cx="17" cy="10" r="4.5" fill="currentColor" />
        <circle cx="29" cy="10" r="3.5" fill="var(--paper)" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      <span>Waste</span>
    </span>
  )
}
