import { requireAdmin } from "@/lib/admin-guard"
import { loadTrustUsers } from "@/lib/trust/load-signals"
import { REPORT_KIND_LABELS, type ReportKind } from "@/lib/trust/risk"

import { TrustClient, type BannedRow, type TrustReportRow, type TrustUserRow } from "./trust-client"

export const dynamic = "force-dynamic"

export default async function AdminTrustPage() {
  const { admin } = await requireAdmin()

  const [users, reportsRes, bannedRes] = await Promise.all([
    loadTrustUsers(admin),
    admin
      .from("booking_reports")
      .select(
        "id, booking_id, listing_id, reporter_id, subject_user_id, kind, details, booked_guest_count, actual_guest_count, overstay_minutes, damage_estimate, evidence_paths, status, admin_note, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("profiles")
      .select("id, full_name, banned_at, ban_reason")
      .eq("is_banned", true)
      .order("banned_at", { ascending: false })
      .limit(200),
  ])
  const bannedRows: BannedRow[] = (bannedRes.data ?? []).map((p) => ({
    id: p.id as string,
    name: (p.full_name as string | null) ?? "Unnamed",
    banned_at: (p.banned_at as string | null) ?? null,
    ban_reason: (p.ban_reason as string | null) ?? null,
  }))

  const reports = reportsRes.data ?? []
  const nameIds = [...new Set(reports.flatMap((r) => [r.reporter_id, r.subject_user_id]))] as string[]
  const listingIds = [...new Set(reports.map((r) => r.listing_id).filter(Boolean))] as string[]
  const [names, listings] = await Promise.all([
    nameIds.length ? admin.from("profiles").select("id, full_name").in("id", nameIds) : { data: [] },
    listingIds.length ? admin.from("listings").select("id, title").in("id", listingIds) : { data: [] },
  ])
  const nameById = new Map((names.data ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? "Unnamed"]))
  const titleById = new Map((listings.data ?? []).map((l) => [l.id as string, (l.title as string | null) ?? "Listing"]))

  const reportRows: TrustReportRow[] = await Promise.all(
    reports.map(async (r) => {
      const paths = (r.evidence_paths as string[] | null) ?? []
      const signed = paths.length
        ? await admin.storage.from("report-evidence").createSignedUrls(paths, 60 * 60)
        : { data: [] }
      return {
        id: r.id as string,
        booking_id: r.booking_id as string,
        listing_title: r.listing_id ? (titleById.get(r.listing_id as string) ?? "Listing") : "Listing",
        reporter_name: nameById.get(r.reporter_id as string) ?? "Unknown",
        subject_id: r.subject_user_id as string,
        subject_name: nameById.get(r.subject_user_id as string) ?? "Unknown",
        kind_label: REPORT_KIND_LABELS[r.kind as ReportKind] ?? (r.kind as string),
        details: r.details as string,
        facts: [
          r.actual_guest_count ? `${r.actual_guest_count} came (booked ${r.booked_guest_count ?? "?"})` : null,
          r.overstay_minutes ? `~${r.overstay_minutes} min over` : null,
          r.damage_estimate ? `~$${r.damage_estimate} damage` : null,
        ].filter(Boolean) as string[],
        photos: (signed.data ?? []).map((s) => s.signedUrl).filter(Boolean) as string[],
        status: r.status as TrustReportRow["status"],
        admin_note: (r.admin_note as string | null) ?? null,
        created_at: r.created_at as string,
      }
    })
  )

  const userRows: TrustUserRow[] = users
    .filter((u) => u.summary.flagged || u.summary.openReports > 0)
    .sort((a, b) => Number(b.summary.flagged) - Number(a.summary.flagged) || b.summary.strikes - a.summary.strikes)
    .map((u) => ({
      id: u.id,
      name: u.full_name ?? "Unnamed",
      is_banned: u.is_banned,
      flagged: u.summary.flagged,
      reasons: u.summary.reasons,
      strikes: u.summary.strikes,
      open_reports: u.summary.openReports,
      last_reviewed_at: u.trust_reviewed_at,
      last_review_note: u.trust_review_note,
    }))

  return <TrustClient initialUsers={userRows} initialReports={reportRows} initialBanned={bannedRows} />
}
