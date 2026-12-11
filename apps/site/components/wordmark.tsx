// The mark is a W driven as a round: one line, and the stop it ends at.
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 24" width="32" height="24" aria-hidden="true">
      <path
        d="M3 5 8.2 18.4Q9.4 21 10.6 18.4L14.8 9.2Q16 6.8 17.2 9.2L21.4 18.4Q22.6 21 23.8 18.4L27 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="28" cy="5" r="3.6" className="mark__stop" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <Mark />
      <span>Waste</span>
    </span>
  )
}
