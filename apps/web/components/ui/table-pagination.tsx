"use client"

import { useMemo, useState } from "react"
import { CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr"

import { Button } from "@/components/ui/button"
import { pageRangeLabel } from "@/lib/table-copy"
import { cn } from "@/lib/utils"

export const TABLE_PAGINATION_PAGE_SIZE = 25

/** A table's page over its rows. It stands on `openOn` until a page is picked, and again once `setPage(null)` lets go of the pick. */
export function useTablePagination<T>(
  rows: readonly T[],
  pageSize: number = TABLE_PAGINATION_PAGE_SIZE,
  openOn: number = 1,
) {
  const [page, setPage] = useState<number | null>(null)
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const safePage = Math.min(page ?? openOn, pageCount)
  const pageRows = useMemo(
    () => rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [rows, safePage, pageSize],
  )
  return {
    page: safePage,
    setPage,
    pageCount,
    pageRows,
    totalCount: rows.length,
    pageSize,
  }
}

type TablePaginationProps = {
  page: number
  pageCount: number
  totalCount: number
  onPageChange: (page: number) => void
  pageSize?: number
  emptyLabel?: string
  /** False while the table's read has not answered: there are no pages to turn yet, and a footer drawn now would jump as the rows arrive (#655). */
  answered?: boolean
  className?: string
}

export function TablePagination({
  page,
  pageCount,
  totalCount,
  onPageChange,
  pageSize = TABLE_PAGINATION_PAGE_SIZE,
  emptyLabel = "No matching records",
  answered = true,
  className,
}: TablePaginationProps) {
  if (!answered) return null
  return (
    <div
      className={cn(
        "flex items-center justify-between border-t border-border/70 px-4 py-2.5",
        className,
      )}
    >
      <p className="text-[10px] text-muted-foreground">
        {pageRangeLabel({ page, pageSize, totalCount, emptyLabel, answered })}
      </p>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <CaretLeft className="h-3.5 w-3.5" />
          <span className="sr-only">Previous page</span>
        </Button>
        {Array.from({ length: pageCount }, (_, index) => index + 1).map(
          (pageNumber) => (
            <Button
              key={pageNumber}
              variant={page === pageNumber ? "default" : "ghost"}
              size="icon"
              className="h-7 w-7 text-xs"
              onClick={() => onPageChange(pageNumber)}
            >
              {pageNumber}
            </Button>
          ),
        )}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={page >= pageCount}
          onClick={() => onPageChange(Math.min(pageCount, page + 1))}
        >
          <CaretRight className="h-3.5 w-3.5" />
          <span className="sr-only">Next page</span>
        </Button>
      </div>
    </div>
  )
}
