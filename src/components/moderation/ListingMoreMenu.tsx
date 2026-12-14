"use client"

import { useState } from "react"
import { Flag, MoreHorizontal } from "lucide-react"

import { ReportDialog } from "@/components/moderation/ReportDialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

/** ⋯ menu next to Share and Save on a listing page. Holds "Report this listing". */
export function ListingMoreMenu({ listingId }: { listingId: string }) {
  const [reportOpen, setReportOpen] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="More options for this listing"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[#4F4035] transition-colors hover:bg-[#F3ECE4]"
        >
          <MoreHorizontal className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setReportOpen(true)} className="gap-2">
            <Flag className="size-4 text-[#8A7A6D]" />
            Report this listing
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} targetType="listing" targetId={listingId} />
    </>
  )
}
