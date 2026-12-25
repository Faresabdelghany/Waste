import { Skeleton } from "@/components/ui/skeleton"

const ROWS = [0, 1, 2, 3, 4, 5, 6, 7]

/** Rows still on their way: the same empty rows as the frame drawn before the page (`ShellFrame`), so a list goes from them straight to its records. */
export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col gap-3 p-4">
      <span className="sr-only">{label}</span>
      {ROWS.map((row) => (
        <Skeleton key={row} className="h-9" />
      ))}
    </div>
  )
}
