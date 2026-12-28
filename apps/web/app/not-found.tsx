import Image from "next/image"
import Link from "next/link"

import { Button } from "@/components/ui/button"

// An address no page answers, and a page's own notFound().
export default function NotFound() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-background shadow-2xl">
        <div className="flex flex-col items-center gap-1.5 px-6 pt-8 pb-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Image src="/logo-wrapper.png" alt="Waste" width={24} height={24} />
          </div>
          <h1 className="mt-2 text-xl font-semibold">There is no page at this address</h1>
          <p className="text-sm text-muted-foreground">The link may be old or mistyped.</p>
          <Button asChild className="mt-6">
            <Link href="/">Back to Waste</Link>
          </Button>
        </div>
      </div>
    </main>
  )
}
