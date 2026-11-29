import { describe, expect, it } from "vitest"

import { listingCardCoverUrl, listingPhotoThumbnailUrl } from "@/lib/listings/thumbnail-url"

const RAW = "https://abc.supabase.co/storage/v1/object/public/listing-photos/u/p.jpeg"

describe("listing photo transform URLs", () => {
  it("width-only requests keep the photo's aspect ratio (resize=contain)", () => {
    const url = new URL(listingCardCoverUrl(RAW)!)
    expect(url.pathname).toContain("/render/image/public/")
    expect(url.searchParams.get("width")).toBe("720")
    expect(url.searchParams.get("resize")).toBe("contain")
    expect(url.searchParams.has("height")).toBe(false)
  })

  it("explicit width + height + cover crops to that box", () => {
    const url = new URL(listingPhotoThumbnailUrl(RAW, { width: 192, height: 192, resize: "cover" })!)
    expect(url.searchParams.get("resize")).toBe("cover")
    expect(url.searchParams.get("height")).toBe("192")
  })
})
