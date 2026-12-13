"use client"

import {
  DEFAULT_MIN_NOTICE_HOURS,
  MIN_NOTICE_OPTIONS,
  minNoticeLabel,
  normalizeMinNoticeHours,
} from "@/lib/bookings/min-notice"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useDropzone } from "react-dropzone"
import { useForm, type FieldErrors, type Path } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Check, ImagePlus, Loader2, MapPin } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { accessTypeForMethod, methodNeedsCode } from "@/lib/access/access-readiness"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
  CANCELLATION_POLICIES,
  getCancellationPolicy,
} from "@/lib/constants/cancellation-policies"
import { AMENITIES_BY_SERVICE_TYPE, getAmenityGroups } from "@/lib/constants/amenities"
import {
  ACCESS_METHOD_OPTIONS,
  DOOR_OPERATION_OPTIONS,
  HOST_AVAILABILITY_OPTIONS,
  LEGACY_SAFETY_AMENITY_VALUES,
  SAFETY_AMENITY_OPTIONS,
  type AccessMethod,
  type DoorOperation,
  type HostAvailability,
  type SafetyAmenity,
} from "@/lib/constants/listing-safety"
import { getLaunchVisibleServiceTypes, isSaunasOnlyLaunch } from "@/lib/launch-config"
import {
  findHostClaimViolations,
  formatHostClaimError,
  HOST_CLAIM_GUIDANCE,
} from "@/lib/listings/host-claim-policy"
import { trackGaEvent } from "@/lib/analytics/ga"
import { sanitizeText } from "@/lib/sanitize"
import { createClient } from "@/lib/supabase/client"
import { getPricePerPerson } from "@/lib/pricing"
import type { ServiceTypeId } from "@/lib/service-types"
import { getFacebookPixelCookies, trackMetaEvent } from "@/components/meta-pixel"
import { trackHostListingPublishedMeta } from "@/lib/analytics/host-listing-publish-meta"
import { formatApiErrorMessage, parseJsonResponse, readApiErrorResponse } from "@/lib/api/read-error-response"
import { HostInsuranceAttestation } from "@/components/host/HostInsuranceAttestation"
import { INSURANCE_ATTESTATION_BLOCK_MESSAGE } from "@/lib/host/insurance-attestation"

const saunaTypes = ["Finnish", "Infrared", "Steam", "Barrel", "Wood-Fired"] as const
const doorOperations = DOOR_OPERATION_OPTIONS.map((option) => option.value)
const accessMethods = ACCESS_METHOD_OPTIONS.map((option) => option.value)
const hostAvailabilities = HOST_AVAILABILITY_OPTIONS.map((option) => option.value)
const safetyAmenityValues: SafetyAmenity[] = [
  ...SAFETY_AMENITY_OPTIONS.map((option) => option.value),
  ...LEGACY_SAFETY_AMENITY_VALUES,
]
const cancellationPolicies = ["flexible", "moderate", "strict"] as const
const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const

const serviceTypeOptions = getLaunchVisibleServiceTypes().map((serviceType) => ({
  id: serviceType.value,
  display_name: serviceType.label,
  icon: serviceType.emoji,
  tagline: serviceType.description,
}))
const FIXED_SESSION_SERVICES = new Set(["cold_plunge", "infrared", "float_tank", "pemf", "halotherapy", "hyperbaric"])

const serviceAttributeFieldConfig: Record<
  string,
  { key: string; label: string; type?: "text" | "number"; placeholder?: string }[]
> = {
  sauna: [
    { key: "sauna_type", label: "Sauna type", type: "text", placeholder: "Traditional, Barrel, Infrared..." },
    { key: "max_temp", label: "Max temp (F)", type: "number" },
    { key: "capacity", label: "Capacity", type: "number" },
  ],
  cold_plunge: [
    { key: "min_temp", label: "Min temp (F)", type: "number" },
    { key: "chiller_type", label: "Chiller type", type: "text" },
    { key: "vessel", label: "Tub material / vessel", type: "text" },
  ],
  hot_tub: [
    { key: "capacity", label: "Capacity", type: "number" },
    { key: "temperature", label: "Temperature (F)", type: "number" },
    { key: "jets", label: "Jets", type: "text", placeholder: "Hydro, air, mixed..." },
    { key: "cover_included", label: "Cover included", type: "text", placeholder: "Yes/No" },
  ],
  float_tank: [
    { key: "vessel_type", label: "Vessel type", type: "text", placeholder: "Pod or Pool" },
    { key: "salt_type", label: "Salt type", type: "text" },
    { key: "sensory_options", label: "Sensory options", type: "text", placeholder: "Music, lights, silence" },
  ],
}

function bookingModelForService(serviceType: string) {
  if (FIXED_SESSION_SERVICES.has(serviceType)) return "fixed_session"
  return "hourly"
}

const availabilitySchema = z
  .object({
    day: z.string(),
    enabled: z.boolean(),
    start: z.string(),
    end: z.string(),
  })
  .superRefine((value, ctx) => {
    if (value.enabled && value.start >= value.end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End time must be later than start time.",
        path: ["end"],
      })
    }
  })

const listingFormSchema = z
  .object({
    serviceType: z.string(),
    title: z.string().min(6, "Title must be at least 6 characters."),
    saunaType: z.enum(saunaTypes),
    capacity: z.coerce.number().int().min(1).max(20),
    minDurationMinutes: z.coerce.number().int().min(30).max(480),
    serviceDurationMinHours: z.coerce.number().int().min(0).max(24).optional(),
    serviceDurationMinMinutes: z.coerce.number().int().min(0).max(59).optional(),
    serviceDurationMaxHours: z.coerce.number().int().min(0).max(24).optional(),
    serviceDurationMaxMinutes: z.coerce.number().int().min(0).max(59).optional(),
    maxTemperature: z.coerce.number().int().min(80).max(250),
    description: z.string().min(100, "Description must be at least 100 characters."),
    doorOperation: z.enum(doorOperations as [DoorOperation, ...DoorOperation[]], {
      message: "Select how the sauna door opens from the inside.",
    }),
    accessMethod: z.enum(accessMethods as [AccessMethod, ...AccessMethod[]], {
      message: "Select how guests access the space.",
    }),
    accessCode: z.string().trim().max(20, "Keep the code to 20 characters or fewer.").optional(),
    hostAvailability: z.enum(hostAvailabilities as [HostAvailability, ...HostAvailability[]], {
      message: "Select your availability during the session.",
    }),
    emergencyContact: z.string().optional(),
    controlsInReach: z.boolean(),
    hasVentilation: z.boolean(),
    safetyAmenities: z.array(z.enum(safetyAmenityValues as [SafetyAmenity, ...SafetyAmenity[]])),
    amenities: z.array(z.string()).min(1, "Select at least one amenity."),
    address: z.string().min(5, "Address is required."),
    lat: z.number(),
    lng: z.number(),
    availability: z.array(availabilitySchema),
    priceSolo: z.coerce.number().positive("Solo price must be greater than 0."),
    priceSession: z.coerce.number().optional(),
    enableGroupTiers: z.boolean(),
    price2: z.coerce.number().optional(),
    price3: z.coerce.number().optional(),
    price4plus: z.coerce.number().optional(),
    offerBundle: z.boolean(),
    selectedServices: z.array(z.string()).optional(),
    bundleName: z.string().optional(),
    comboPrice: z.coerce.number().optional(),
    serviceAttributes: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    instantBook: z.boolean(),
    minNoticeHours: z.coerce.number().optional(),
    cancellationPolicy: z.enum(cancellationPolicies),
  })
  .superRefine((value, ctx) => {
    if (methodNeedsCode(value.accessMethod) && !value.accessCode?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Add the door code. We send it to guests automatically before their session.",
        path: ["accessCode"],
      })
    }
    const enabledDays = value.availability.filter((day) => day.enabled).length
    if (enabledDays === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enable at least one day of availability.",
        path: ["availability"],
      })
    }

    const bookingModel = bookingModelForService(value.serviceType)

    if (bookingModel === "hourly" && value.enableGroupTiers) {
      if (!value.price2 || value.price2 < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter a valid price for 2 guests.",
          path: ["price2"],
        })
      }
      if (!value.price3 || value.price3 < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter a valid price for 3 guests.",
          path: ["price3"],
        })
      }
      if (!value.price4plus || value.price4plus < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter a valid price for 4+ guests.",
          path: ["price4plus"],
        })
      }

      if (value.price2 && value.price2 > value.priceSolo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Group price can't exceed solo price.",
          path: ["price2"],
        })
      }
      if (value.price2 && value.price3 && value.price3 > value.price2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Group price can't exceed solo price.",
          path: ["price3"],
        })
      }
      if (value.price3 && value.price4plus && value.price4plus > value.price3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Group price can't exceed solo price.",
          path: ["price4plus"],
        })
      }
    }

    if (bookingModel === "fixed_session" && (!value.priceSession || value.priceSession <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a valid price per session.",
        path: ["priceSession"],
      })
    }
    if (value.minDurationMinutes % 30 !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Time slot increment must use 30-minute increments.",
        path: ["minDurationMinutes"],
      })
    }
    const minServiceDuration =
      Number(value.serviceDurationMinHours ?? 0) * 60 + Number(value.serviceDurationMinMinutes ?? 0)
    const maxServiceDuration =
      Number(value.serviceDurationMaxHours ?? 0) * 60 + Number(value.serviceDurationMaxMinutes ?? 0)
    const hasAnyServiceDuration = minServiceDuration > 0 || maxServiceDuration > 0
    if (hasAnyServiceDuration && (minServiceDuration <= 0 || maxServiceDuration <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Set both min and max typical session length.",
        path: ["serviceDurationMaxMinutes"],
      })
    }
    if (hasAnyServiceDuration && maxServiceDuration < minServiceDuration) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Maximum session length must be greater than or equal to minimum.",
        path: ["serviceDurationMaxMinutes"],
      })
    }

    if (value.offerBundle) {
      const selected = value.selectedServices ?? []
      if (selected.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Select at least 2 services to create a bundle",
          path: ["selectedServices"],
        })
      }
    }

    for (const violation of findHostClaimViolations({
      title: value.title,
      description: value.description,
    })) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: formatHostClaimError([violation]),
        path: [violation.field],
      })
    }
  })

type ListingFormInput = z.input<typeof listingFormSchema>
type ListingFormValues = z.output<typeof listingFormSchema>

type PhotoItem = {
  id: string
  /** Local file, until (or if) the background upload to the draft folder finishes. */
  file?: File
  preview: string
  /** Public URL once uploaded — survives in the saved draft and is reused at publish. */
  url?: string
}

export type ListingDraft = {
  step: number
  form: Partial<ListingFormInput>
  photoUrls: string[]
}

type DraftSaveState = "idle" | "pending" | "saving" | "saved" | "error"

type GeocodeSuggestion = {
  id: string
  place_name: string
  center: [number, number]
}

function stepHasFormErrors(errors: FieldErrors<ListingFormInput>, stepNumber: number) {
  const fields = STEP_FIELDS[stepNumber] ?? []
  return fields.some((field) => {
    const root = field.split(".")[0] as keyof ListingFormInput
    return Boolean(errors[root])
  })
}

function resolveStepFromFormErrors(errors: FieldErrors<ListingFormInput>): number {
  for (let stepNumber = FIRST_STEP; stepNumber <= TOTAL_STEPS; stepNumber += 1) {
    if (stepHasFormErrors(errors, stepNumber)) return stepNumber
  }
  return FIRST_STEP
}

const STEP_FIELDS: Record<number, Path<ListingFormInput>[]> = {
  1: ["serviceType"],
  2: [
    "title",
    "saunaType",
    "capacity",
    "minDurationMinutes",
    "serviceDurationMinHours",
    "serviceDurationMinMinutes",
    "serviceDurationMaxHours",
    "serviceDurationMaxMinutes",
    "maxTemperature",
    "description",
    "doorOperation",
    "accessMethod",
    "accessCode",
    "hostAvailability",
    "emergencyContact",
    "controlsInReach",
    "hasVentilation",
  ],
  3: [
    "priceSolo",
    "priceSession",
    "enableGroupTiers",
    "price2",
    "price3",
    "price4plus",
    "offerBundle",
    "selectedServices",
    "bundleName",
    "comboPrice",
    "serviceAttributes",
    "instantBook",
    "minNoticeHours",
    "cancellationPolicy",
  ],
  4: ["amenities", "safetyAmenities"],
  5: ["address", "lat", "lng", "availability"],
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value)
}

const SKIP_SERVICE_TYPE_STEP = isSaunasOnlyLaunch()
const TOTAL_STEPS = 5
const FIRST_STEP = SKIP_SERVICE_TYPE_STEP ? 2 : 1
const WIZARD_STEP_COUNT = SKIP_SERVICE_TYPE_STEP ? TOTAL_STEPS - 1 : TOTAL_STEPS

function getWizardDisplayStep(step: number) {
  return SKIP_SERVICE_TYPE_STEP ? step - 1 : step
}

function ProgressBar({ step, totalSteps }: { step: number; totalSteps: number }) {
  const progress = (step / totalSteps) * 100
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>Step {step} of {totalSteps}</span>
        <span>{Math.round(progress)}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full bg-brand-500 transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}

export function HostNewListingClient({
  userId,
  defaultHouseRules,
  insuranceAttested: initialInsuranceAttested,
  insuranceAttestedAt: insuranceAttestedAtProp,
  initialDraft = null,
}: {
  userId: string
  defaultHouseRules: string[]
  insuranceAttested: boolean
  insuranceAttestedAt: string | null
  initialDraft?: ListingDraft | null
}) {
  const router = useRouter()
  const [step, setStep] = useState(() =>
    initialDraft ? Math.min(TOTAL_STEPS, Math.max(FIRST_STEP, initialDraft.step)) : FIRST_STEP
  )
  const [photos, setPhotos] = useState<PhotoItem[]>(() =>
    (initialDraft?.photoUrls ?? []).map((url) => ({ id: crypto.randomUUID(), preview: url, url }))
  )
  const [draftSaveState, setDraftSaveState] = useState<DraftSaveState>(initialDraft ? "saved" : "idle")
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const draftStartedRef = useRef(Boolean(initialDraft))
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [draggingPhotoId, setDraggingPhotoId] = useState<string | null>(null)
  const [mapSuggestions, setMapSuggestions] = useState<GeocodeSuggestion[]>([])
  const [mapLoading, setMapLoading] = useState(false)
  const [mapError, setMapError] = useState<string | null>(null)
  const [insuranceAttested, setInsuranceAttested] = useState(initialInsuranceAttested)
  const [insuranceAttestedAt, setInsuranceAttestedAt] = useState(insuranceAttestedAtProp)
  const [insuranceAttestationChecked, setInsuranceAttestationChecked] = useState(initialInsuranceAttested)
  const [insuranceAttestationError, setInsuranceAttestationError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const allowNavigationRef = useRef(false)
  const hostOnboardingPhase2TrackedRef = useRef(false)
  const savingInsuranceAttestationRef = useRef(false)

  useEffect(() => {
    if (!initialInsuranceAttested) return
    setInsuranceAttested(true)
    setInsuranceAttestationChecked(true)
  }, [initialInsuranceAttested])

  useEffect(() => {
    if (!insuranceAttestedAtProp) return
    setInsuranceAttestedAt(insuranceAttestedAtProp)
  }, [insuranceAttestedAtProp])

  async function handleInsuranceAttestationCheckedChange(checked: boolean) {
    setInsuranceAttestationChecked(checked)
    setInsuranceAttestationError(null)
    if (!checked || insuranceAttested || savingInsuranceAttestationRef.current) return

    savingInsuranceAttestationRef.current = true
    try {
      await persistInsuranceAttestation()
    } catch (error) {
      setInsuranceAttestationChecked(false)
      setInsuranceAttestationError(
        error instanceof Error ? error.message : "Unable to save insurance attestation."
      )
    } finally {
      savingInsuranceAttestationRef.current = false
    }
  }

  useEffect(() => {
    if (hostOnboardingPhase2TrackedRef.current) return
    hostOnboardingPhase2TrackedRef.current = true

    const eventId = crypto.randomUUID()
    const { fbp, fbc } = getFacebookPixelCookies()

    // The server decides whether this is the host's first time (once per host). Only then does
    // the browser fire its copy, with the same event_id so Meta deduplicates the pair. Without
    // this, every visit to listing setup (second listing, refresh) added another HO.
    void fetch("/api/events/host-onboarding-started", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        event_id: eventId,
        event_source_url: window.location.href,
        ...(fbp ? { fbp } : {}),
        ...(fbc ? { fbc } : {}),
      }),
    })
      .then((res) => res.json().catch(() => null))
      .then((json: { capi?: { fired?: boolean } } | null) => {
        if (!json?.capi?.fired) return
        trackMetaEvent(
          "host_onboarding_started",
          { content_name: "Host Onboarding", event_id: eventId },
          { eventId, sendServer: false, custom: true }
        )
        // Same once-per-host rule for GA4 (it's an imported Google Ads conversion).
        trackGaEvent("host_onboarding_started", {
          event_category: "host_funnel",
          event_label: "step_1",
        })
      })
      .catch(() => undefined)

    const w = window as { gtag?: (...args: unknown[]) => void }
    if (w.gtag) {
      // TODO(Google Ads): Phase 2 host funnel — set `send_to` when the conversion action exists, then uncomment:
      // w.gtag("event", "conversion", { send_to: "AW-CONVERSION_ID/CONVERSION_LABEL_PHASE2" })
    }
  }, [])

  const {
    register,
    handleSubmit,
    trigger,
    setValue,
    setError,
    getValues,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ListingFormInput, unknown, ListingFormValues>({
    resolver: zodResolver(listingFormSchema),
    defaultValues: {
      title: "",
      serviceType: "sauna",
      saunaType: "Finnish",
      capacity: 4,
      minDurationMinutes: 60,
      serviceDurationMinHours: 0,
      serviceDurationMinMinutes: 0,
      serviceDurationMaxHours: 0,
      serviceDurationMaxMinutes: 0,
      maxTemperature: 180,
      description: "",
      doorOperation: "push_pull_no_lock",
      accessMethod: "host_greets_in_person",
      hostAvailability: "on_site_whole_time",
      emergencyContact: "",
      controlsInReach: false,
      hasVentilation: false,
      safetyAmenities: [],
      amenities: [],
      address: "",
      lat: 0,
      lng: 0,
      availability: weekDays.map((day, index) => ({
        day,
        enabled: index < 5,
        start: "08:00",
        end: "20:00",
      })),
      priceSolo: 35,
      priceSession: 35,
      enableGroupTiers: false,
      price2: undefined,
      price3: undefined,
      price4plus: undefined,
      offerBundle: false,
      selectedServices: ["sauna"],
      bundleName: "",
      comboPrice: undefined,
      serviceAttributes: {},
      instantBook: true,
      minNoticeHours: DEFAULT_MIN_NOTICE_HOURS,
      cancellationPolicy: "moderate",
      // Resume a saved draft on top of the defaults.
      ...(initialDraft?.form ?? {}),
    },
  })

  const descriptionLength = watch("description").length
  const selectedAmenities = watch("amenities")
  const address = watch("address")
  const lat = watch("lat")
  const lng = watch("lng")
  const availability = watch("availability")
  const enableGroupTiers = watch("enableGroupTiers")
  const serviceType = watch("serviceType")
  const bookingModel = bookingModelForService(serviceType)

  const priceSolo = watch("priceSolo")
  const priceSession = watch("priceSession")
  const price2 = watch("price2")
  const price3 = watch("price3")
  const price4plus = watch("price4plus")
  const capacity = watch("capacity")
  const cancellationPolicy = watch("cancellationPolicy")
  const serviceDurationMinHours = Number(watch("serviceDurationMinHours") ?? 0)
  const serviceDurationMinMinutes = Number(watch("serviceDurationMinMinutes") ?? 0)
  const serviceDurationMaxHours = Number(watch("serviceDurationMaxHours") ?? 0)
  const serviceDurationMaxMinutes = Number(watch("serviceDurationMaxMinutes") ?? 0)
  const price2Value = typeof price2 === "number" ? price2 : undefined
  const price3Value = typeof price3 === "number" ? price3 : undefined
  const price4plusValue = typeof price4plus === "number" ? price4plus : undefined

  const amenityOptions = useMemo(
    () => AMENITIES_BY_SERVICE_TYPE[serviceType] ?? AMENITIES_BY_SERVICE_TYPE.general,
    [serviceType]
  )
  const amenityGroups = useMemo(() => getAmenityGroups(serviceType), [serviceType])
  const canBuildGroupPricing = bookingModel !== "fixed_session" && Number(capacity ?? 1) > 1
  // Progress autosaves to a draft, so only warn when a save is still in flight or failed.
  const hasUnsavedWork =
    (draftSaveState === "pending" || draftSaveState === "saving" || draftSaveState === "error") &&
    (isDirty || photos.length > 0 || step > FIRST_STEP)
  const hasPendingDraft = hasUnsavedWork && !allowNavigationRef.current

  const saveDraft = useCallback(async () => {
    if (allowNavigationRef.current) return
    setDraftSaveState("saving")
    const supabase = createClient()
    const { error } = await supabase.from("host_listing_drafts").upsert(
      {
        host_id: userId,
        step,
        total_steps: TOTAL_STEPS,
        form: getValues(),
        photo_urls: photos.map((photo) => photo.url).filter((url): url is string => Boolean(url)),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "host_id" }
    )
    setDraftSaveState(error ? "error" : "saved")
  }, [getValues, photos, step, userId])

  const scheduleDraftSave = useCallback(() => {
    // Don't create a draft row until the host has actually started.
    if (!draftStartedRef.current) return
    setDraftSaveState("pending")
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => void saveDraft(), 1200)
  }, [saveDraft])

  // Form edits.
  useEffect(() => {
    const subscription = watch(() => {
      draftStartedRef.current = true
      scheduleDraftSave()
    })
    return () => subscription.unsubscribe()
  }, [watch, scheduleDraftSave])

  // Step changes and photo uploads.
  useEffect(() => {
    if (step > FIRST_STEP || photos.length > 0) draftStartedRef.current = true
    scheduleDraftSave()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, photos])

  useEffect(
    () => () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    },
    []
  )

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      setPhotoError(null)
      const newItems: PhotoItem[] = acceptedFiles.map((file) => ({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
      }))
      setPhotos((current) => [...current, ...newItems].slice(0, 12))

      // Upload in the background so photos are part of the saved draft. If an upload fails the
      // local file is kept and uploaded at publish as before.
      const supabase = createClient()
      for (const item of newItems) {
        const file = item.file
        if (!file) continue
        const ext = file.name.split(".").pop() || "jpg"
        const filePath = `${userId}/drafts/${item.id}.${ext}`
        void supabase.storage
          .from("listing-photos")
          .upload(filePath, file, { upsert: false, cacheControl: "31536000" })
          .then(({ error }) => {
            if (error) return
            const { data } = supabase.storage.from("listing-photos").getPublicUrl(filePath)
            setPhotos((current) =>
              current.map((photo) => (photo.id === item.id ? { ...photo, url: data.publicUrl } : photo))
            )
          })
      }
    },
    [userId]
  )

  const dropzone = useDropzone({
    onDrop,
    accept: {
      "image/*": [],
    },
    maxFiles: 12,
  })

  useEffect(() => {
    setMapError(null)
    if (address.trim().length < 3) {
      setMapSuggestions([])
      return
    }

    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    if (!token) {
      setMapSuggestions([])
      setMapError("Map search is temporarily unavailable. Please try again later.")
      return
    }

    const controller = new AbortController()
    const timeout = setTimeout(async () => {
      setMapLoading(true)
      try {
        const response = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
            address
          )}.json?autocomplete=true&limit=5&access_token=${token}`,
          { signal: controller.signal }
        )

        if (!response.ok) {
          setMapSuggestions([])
          if (response.status === 401 || response.status === 403) {
            setMapError("Address search is not configured correctly right now. Please try again later.")
          } else if (response.status === 429) {
            setMapError("Address search is temporarily rate limited. Please wait a moment and try again.")
          } else if (response.status >= 500) {
            setMapError("Address search is temporarily unavailable. Please try again in a few minutes.")
          } else {
            setMapError("Could not load address suggestions. Check your connection and try again.")
          }
          return
        }
        const data = (await response.json()) as { features?: GeocodeSuggestion[] }
        setMapSuggestions(data.features ?? [])
        setMapError(null)
      } catch (error) {
        // Typing quickly aborts the previous request; that's expected and not a user-facing failure.
        if (error instanceof DOMException && error.name === "AbortError") {
          return
        }
        setMapSuggestions([])
        setMapError("Could not load address suggestions. Check your connection and try again.")
      } finally {
        setMapLoading(false)
      }
    }, 250)

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [address])

  useEffect(() => {
    if (!hasPendingDraft) return
    const message = "You have an unfinished listing. Leave without completing it?"

    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = message
      return message
    }

    const onDocumentClick = (event: MouseEvent) => {
      if (allowNavigationRef.current) return
      const target = event.target as HTMLElement | null
      const anchor = target?.closest("a")
      if (!anchor) return
      const href = anchor.getAttribute("href")
      if (!href || href.startsWith("#") || href.startsWith("javascript:")) return
      if (anchor.target === "_blank") return

      const confirmLeave = window.confirm(message)
      if (!confirmLeave) {
        event.preventDefault()
        event.stopPropagation()
      } else {
        allowNavigationRef.current = true
      }
    }

    const onPopState = () => {
      if (allowNavigationRef.current) return
      const confirmLeave = window.confirm(message)
      if (!confirmLeave) {
        window.history.pushState(null, "", window.location.href)
      } else {
        allowNavigationRef.current = true
      }
    }

    window.history.pushState(null, "", window.location.href)
    window.addEventListener("beforeunload", beforeUnload)
    document.addEventListener("click", onDocumentClick, true)
    window.addEventListener("popstate", onPopState)
    return () => {
      window.removeEventListener("beforeunload", beforeUnload)
      document.removeEventListener("click", onDocumentClick, true)
      window.removeEventListener("popstate", onPopState)
    }
  }, [hasPendingDraft])

  useEffect(() => {
    if (!enableGroupTiers || !canBuildGroupPricing) return
    const solo = Math.max(5, Number(priceSolo || 0))
    if (!price2) setValue("price2", Math.max(5, Math.round(solo * 0.8)), { shouldValidate: true })
    if (!price3) setValue("price3", Math.max(5, Math.round(solo * 0.7)), { shouldValidate: true })
    if (!price4plus) setValue("price4plus", Math.max(5, Math.round(solo * 0.6)), { shouldValidate: true })
  }, [canBuildGroupPricing, enableGroupTiers, price2, price3, price4plus, priceSolo, setValue])

  useEffect(() => {
    const validAmenities = new Set(amenityOptions)
    const filtered = selectedAmenities.filter((amenity) => validAmenities.has(amenity))
    if (filtered.length !== selectedAmenities.length) {
      setValue("amenities", filtered, { shouldValidate: true })
    }
  }, [amenityOptions, selectedAmenities, setValue])

  const pricingPreview = useMemo(() => {
    if (bookingModel === "fixed_session") {
      return [
        {
          guestCount: 1,
          perPerson: Number(priceSession || 0),
        },
      ]
    }

    const tiers = {
      price_solo: Number(priceSolo || 0),
      price_2: enableGroupTiers ? Number(price2 || 0) : undefined,
      price_3: enableGroupTiers ? Number(price3 || 0) : undefined,
      price_4plus: enableGroupTiers ? Number(price4plus || 0) : undefined,
    }
    return [1, 2, 3, 4].map((guestCount) => ({
      guestCount,
      perPerson: getPricePerPerson(tiers, guestCount),
    }))
  }, [bookingModel, enableGroupTiers, price2, price3, price4plus, priceSession, priceSolo])

  function handleInvalidSubmit(errors: FieldErrors<ListingFormInput>) {
    const targetStep = resolveStepFromFormErrors(errors)
    setStep(targetStep)
    setSubmitError("Some required fields are missing or invalid. We jumped you to the step that needs attention.")
    setPhotoError(null)
  }

  async function handleNextStep() {
    setPhotoError(null)
    setSubmitError(null)
    if (step === 4 && photos.length < 3) {
      setPhotoError("Please upload at least 3 photos.")
      return
    }

    const valid = await trigger(STEP_FIELDS[step])
    if (!valid) return

    setStep((current) => Math.min(TOTAL_STEPS, current + 1))
  }

  function handlePreviousStep() {
    setStep((current) => Math.max(FIRST_STEP, current - 1))
  }

  function toggleAmenity(amenityId: string) {
    const next = selectedAmenities.includes(amenityId)
      ? selectedAmenities.filter((value) => value !== amenityId)
      : [...selectedAmenities, amenityId]

    setValue("amenities", next, { shouldValidate: true })
  }

  function toggleSafetyAmenity(amenityId: SafetyAmenity) {
    const current = watch("safetyAmenities") ?? []
    const next = current.includes(amenityId)
      ? current.filter((value) => value !== amenityId)
      : [...current, amenityId]

    setValue("safetyAmenities", next, { shouldValidate: true })
  }

  function tierSavingsLabel(groupPrice: number | undefined, base: number) {
    if (!groupPrice || base <= 0) return null
    const pct = Math.max(0, Math.round((1 - groupPrice / base) * 100))
    return `Save ${pct}%`
  }

  function formatHoursMinutes(hours: number, minutes: number) {
    const safeHours = Math.max(0, Math.floor(hours))
    const safeMinutes = Math.max(0, Math.min(59, Math.floor(minutes)))
    if (safeHours === 0) return `${safeMinutes} min`
    if (safeMinutes === 0) return `${safeHours}hr`
    return `${safeHours}hr ${safeMinutes} min`
  }

  const serviceDurationPreview = useMemo(() => {
    const minTotal = serviceDurationMinHours * 60 + serviceDurationMinMinutes
    const maxTotal = serviceDurationMaxHours * 60 + serviceDurationMaxMinutes
    if (minTotal <= 0 || maxTotal <= 0) return null
    if (minTotal === maxTotal) {
      return `${formatHoursMinutes(serviceDurationMinHours, serviceDurationMinMinutes)} sessions`
    }
    return `${formatHoursMinutes(serviceDurationMinHours, serviceDurationMinMinutes)}—${formatHoursMinutes(serviceDurationMaxHours, serviceDurationMaxMinutes)} sessions`
  }, [
    serviceDurationMaxHours,
    serviceDurationMaxMinutes,
    serviceDurationMinHours,
    serviceDurationMinMinutes,
  ])

  const selectedCancellationPolicy = getCancellationPolicy(cancellationPolicy)

  function reorderPhotos(sourceId: string, targetId: string) {
    setPhotos((current) => {
      const from = current.findIndex((item) => item.id === sourceId)
      const to = current.findIndex((item) => item.id === targetId)
      if (from === -1 || to === -1 || from === to) return current

      const cloned = [...current]
      const [moved] = cloned.splice(from, 1)
      cloned.splice(to, 0, moved)
      return cloned
    })
  }

  function removePhoto(photoId: string) {
    setPhotos((current) => {
      const found = current.find((photo) => photo.id === photoId)
      if (found?.preview.startsWith("blob:")) URL.revokeObjectURL(found.preview)
      return current.filter((photo) => photo.id !== photoId)
    })
  }

  async function persistInsuranceAttestation() {
    const response = await fetch("/api/account/insurance-attestation", { method: "POST" })
    const payload = (await response.json().catch(() => null)) as {
      error?: string
      attestedAt?: string
    } | null
    if (!response.ok) {
      throw new Error(payload?.error ?? "Unable to save insurance attestation.")
    }
    setInsuranceAttested(true)
    setInsuranceAttestationChecked(true)
    setInsuranceAttestedAt(
      typeof payload?.attestedAt === "string" ? payload.attestedAt : new Date().toISOString()
    )
  }

  async function onSubmit(values: ListingFormValues) {
    setPhotoError(null)
    setSubmitError(null)
    setInsuranceAttestationError(null)

    if (!insuranceAttested && !insuranceAttestationChecked) {
      setInsuranceAttestationError(
        "Please confirm the insurance attestation below before publishing your listing."
      )
      setStep(5)
      return
    }

    const hasEnabledDay = values.availability.some((day) => day.enabled)
    if (!hasEnabledDay) {
      setError("availability", {
        type: "manual",
        message: "Enable at least one day of availability.",
      })
      setStep(5)
      return
    }

    const hasMappedAddress =
      Number.isFinite(values.lat) &&
      Number.isFinite(values.lng) &&
      !(values.lat === 0 && values.lng === 0)
    if (!hasMappedAddress) {
      setError("address", {
        type: "manual",
        message: "Select an address suggestion so we can map your listing location.",
      })
      setStep(5)
      return
    }

    if (photos.length < 3) {
      setPhotoError("Please upload at least 3 photos.")
      setStep(4)
      return
    }

    const supabase = createClient()

    const serviceDurationMinTotal =
      Number(values.serviceDurationMinHours ?? 0) * 60 + Number(values.serviceDurationMinMinutes ?? 0)
    const serviceDurationMaxTotal =
      Number(values.serviceDurationMaxHours ?? 0) * 60 + Number(values.serviceDurationMaxMinutes ?? 0)
    const hasServiceDuration = serviceDurationMinTotal > 0 && serviceDurationMaxTotal > 0

    const sanitizedTitle = sanitizeText(values.title)
    const sanitizedDescription = sanitizeText(values.description)
    const claimCheck = findHostClaimViolations({
      title: sanitizedTitle,
      description: sanitizedDescription,
    })
    if (claimCheck.length > 0) {
      setPhotoError(formatHostClaimError(claimCheck))
      setStep(2)
      return
    }
    const sanitizedHouseRules = defaultHouseRules.map((rule) => sanitizeText(rule)).filter(Boolean)

    if (!insuranceAttested) {
      try {
        await persistInsuranceAttestation()
      } catch (error) {
        setInsuranceAttestationError(
          error instanceof Error ? error.message : "Unable to save insurance attestation."
        )
        setStep(5)
        return
      }
    }

    const listingPayload: Record<string, unknown> = {
      title: sanitizedTitle,
      service_type: values.serviceType,
      sauna_type: values.saunaType,
      capacity: values.capacity,
      min_duration_override_minutes: Math.max(30, values.minDurationMinutes),
      fixed_session_minutes:
        bookingModelForService(values.serviceType) === "fixed_session"
          ? Math.max(30, values.minDurationMinutes)
          : null,
      max_duration_override_minutes:
        bookingModelForService(values.serviceType) === "fixed_session"
          ? Math.max(30, values.minDurationMinutes)
          : null,
      service_duration_min: hasServiceDuration ? serviceDurationMinTotal : null,
      service_duration_max: hasServiceDuration ? serviceDurationMaxTotal : null,
      service_duration_unit: "minutes",
      max_temp: values.maxTemperature,
      description: sanitizedDescription,
      door_operation: values.doorOperation,
      access_method: values.accessMethod,
      access_type: accessTypeForMethod(values.accessMethod),
      ...(methodNeedsCode(values.accessMethod) && values.accessCode?.trim()
        ? { access_code_template: values.accessCode.trim().slice(0, 20) }
        : {}),
      host_availability: values.hostAvailability,
      emergency_contact: values.emergencyContact?.trim() || null,
      controls_in_reach: values.controlsInReach,
      has_ventilation: values.hasVentilation,
      safety_amenities: values.safetyAmenities,
      amenities: values.amenities,
      location_address: values.address,
      location: values.address,
      lat: values.lat,
      lng: values.lng,
      availability: values.availability,
      price_solo:
        bookingModelForService(values.serviceType) === "fixed_session"
          ? values.priceSession ?? values.priceSolo
          : values.priceSolo,
      price_2:
        bookingModelForService(values.serviceType) === "hourly" && values.enableGroupTiers
          ? values.price2
          : null,
      price_3:
        bookingModelForService(values.serviceType) === "hourly" && values.enableGroupTiers
          ? values.price3
          : null,
      price_4plus:
        bookingModelForService(values.serviceType) === "hourly" && values.enableGroupTiers
          ? values.price4plus
          : null,
      service_attributes: values.serviceAttributes ?? {},
      instant_book: values.instantBook,
      min_notice_hours: normalizeMinNoticeHours(values.minNoticeHours),
      cancellation_policy: values.cancellationPolicy,
      house_rules: sanitizedHouseRules,
    }

    let listingId: string | null = null
    let listingMeta:
      | {
          host_listing_created_event_id?: string
          host_first_listing_created_event_id?: string
          is_first_listing?: boolean
        }
      | undefined
    try {
      const createResponse = await fetch("/api/listings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(listingPayload),
      })

      if (!createResponse.ok) {
        const { message, code } = await readApiErrorResponse(createResponse, "Failed to create listing.")
        const createError = formatApiErrorMessage(message, code)
        if (message === INSURANCE_ATTESTATION_BLOCK_MESSAGE) {
          setInsuranceAttestationError(createError)
          setStep(5)
          return
        }
        setSubmitError(createError)
        if (createResponse.status === 400 && message.includes("can't publish")) {
          setStep(2)
        }
        return
      }

      const createPayload = await parseJsonResponse<{
        listingId?: string
        error?: string
        meta?: {
          host_listing_created_event_id?: string
          host_first_listing_created_event_id?: string
          is_first_listing?: boolean
        }
      }>(createResponse)
      if (!createPayload?.listingId) {
        setSubmitError(createPayload?.error ?? "Failed to create listing.")
        return
      }
      listingId = createPayload.listingId
      listingMeta = createPayload.meta
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Network error while creating listing. Please try again."
      setSubmitError(message)
      return
    }

    const listing = { id: listingId }

    const photoRows: { listing_id: string; url: string; order_index: number }[] = []

    for (const [index, photo] of photos.entries()) {
      if (photo.url) {
        // Already uploaded while drafting.
        photoRows.push({ listing_id: listing.id, url: photo.url, order_index: index })
        continue
      }
      if (!photo.file) continue
      const ext = photo.file.name.split(".").pop() || "jpg"
      const filePath = `${userId}/${listing.id}/${Date.now()}-${index}.${ext}`

      const { error: uploadError } = await supabase.storage
        .from("listing-photos")
        // Paths are unique per upload, so photos can be cached for a year (default is 1 hour).
        .upload(filePath, photo.file, { upsert: false, cacheControl: "31536000" })

      if (uploadError) {
        setPhotoError(uploadError.message)
        return
      }

      const { data: publicData } = supabase.storage.from("listing-photos").getPublicUrl(filePath)
      photoRows.push({
        listing_id: listing.id,
        url: publicData.publicUrl,
        order_index: index,
      })
    }

    const { error: photosError } = await supabase.from("listing_photos").insert(photoRows)
    if (photosError) {
      setPhotoError(photosError.message)
      return
    }

    trackHostListingPublishedMeta({
      listingId: listing.id,
      userId,
      hostListingCreatedEventId: listingMeta?.host_listing_created_event_id,
      hostFirstListingCreatedEventId: listingMeta?.host_first_listing_created_event_id,
      isFirstListing: listingMeta?.is_first_listing ?? false,
      sendServer: false,
    })

    const win = window as { gtag?: (...args: unknown[]) => void }
    if (win.gtag) {
      // TODO(Google Ads): Phase 3 listing published — set `send_to` when the conversion action exists, then uncomment:
      // win.gtag("event", "conversion", { send_to: "AW-CONVERSION_ID/CONVERSION_LABEL_PHASE3" })
    }

    allowNavigationRef.current = true
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    await supabase.from("host_listing_drafts").delete().eq("host_id", userId)
    router.push("/dashboard/listings?created=1")
    router.refresh()
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 md:px-8">
      <Card className="card-base gap-4">
        <CardHeader className="space-y-3">
          <CardTitle className="type-h2">Create your thrml listing</CardTitle>
          <ProgressBar step={getWizardDisplayStep(step)} totalSteps={WIZARD_STEP_COUNT} />
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {draftSaveState === "saving" || draftSaveState === "pending"
              ? "Saving draft…"
              : draftSaveState === "saved"
                ? "Draft saved — you can leave and finish later."
                : draftSaveState === "error"
                  ? "Couldn't save your draft. Check your connection."
                  : null}
          </p>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit(onSubmit, handleInvalidSubmit)} className="space-y-6">
            <div className="transition-all duration-200">
              {!SKIP_SERVICE_TYPE_STEP && step === 1 ? (
                <div className="space-y-5">
                  <h2 className="type-h2">Step 1 — Select service type</h2>
                  <div className="space-y-2">
                    <Label>Service type</Label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {serviceTypeOptions.map((serviceOption) => (
                        <button
                          key={serviceOption.id}
                          type="button"
                          onClick={() =>
                            setValue("serviceType", serviceOption.id as ServiceTypeId, {
                              shouldValidate: true,
                            })
                          }
                          className={`rounded-lg border p-3 text-left ${
                            serviceType === serviceOption.id
                              ? "border-brand-500 bg-brand-100"
                              : "bg-white hover:bg-muted"
                          }`}
                        >
                          <p className="font-medium">
                            <span className="mr-1">{serviceOption.icon}</span>
                            {serviceOption.display_name}
                          </p>
                          <p className="type-label">{serviceOption.tagline}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="space-y-5">
                  <h2 className="type-h2">Step {getWizardDisplayStep(2)} — Service details</h2>
                  {SKIP_SERVICE_TYPE_STEP ? (
                    <p className="text-sm text-muted-foreground">
                      You&apos;re listing a private sauna on thrml. Payouts and identity verification are available
                      after you save your listing.
                    </p>
                  ) : null}
                  <div className="space-y-2">
                    <Label htmlFor="title">Listing title</Label>
                    <Input id="title" {...register("title")} />
                    {errors.title ? <p className="text-sm text-destructive">{errors.title.message}</p> : null}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="capacity">Capacity (1-20)</Label>
                      <Input id="capacity" type="number" min={1} max={20} {...register("capacity")} />
                      {errors.capacity ? (
                        <p className="text-sm text-destructive">{errors.capacity.message}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">This sets the max guests per booking.</p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="min-duration">Time slot increment</Label>
                      <Input
                        id="min-duration"
                        type="number"
                        min={30}
                        max={480}
                        step={30}
                        {...register("minDurationMinutes")}
                      />
                      {errors.minDurationMinutes ? (
                        <p className="text-sm text-destructive">{errors.minDurationMinutes.message}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        How long each bookable time block is. Minimum 30 minutes. This controls how slots appear on
                        the booking calendar.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-lg border border-[#E5E0D8] p-3">
                    <Label>Typical session length</Label>
                    <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-center">
                      <div className="space-y-2">
                        <p className="text-xs text-muted-foreground">Minimum</p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="relative">
                            <Input
                              type="number"
                              min={0}
                              max={24}
                              placeholder="Hours"
                              className="pr-10"
                              {...register("serviceDurationMinHours")}
                            />
                            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">hr</span>
                          </div>
                          <div className="relative">
                            <Input
                              type="number"
                              min={0}
                              max={59}
                              placeholder="Minutes"
                              className="pr-10"
                              {...register("serviceDurationMinMinutes")}
                            />
                            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">min</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-center text-xl text-[#B8B1A9] md:pt-6" aria-hidden="true">
                        —
                      </div>
                      <div className="space-y-2">
                        <p className="text-xs text-muted-foreground">Maximum</p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="relative">
                            <Input
                              type="number"
                              min={0}
                              max={24}
                              placeholder="Hours"
                              className="pr-10"
                              {...register("serviceDurationMaxHours")}
                            />
                            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">hr</span>
                          </div>
                          <div className="relative">
                            <Input
                              type="number"
                              min={0}
                              max={59}
                              placeholder="Minutes"
                              className="pr-10"
                              {...register("serviceDurationMaxMinutes")}
                            />
                            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">min</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    {errors.serviceDurationMaxMinutes ? (
                      <p className="text-sm text-destructive">{errors.serviceDurationMaxMinutes.message}</p>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Typical session length: how long guests typically spend on the experience. This is shown to guests
                    on your listing page and does not affect scheduling.
                  </p>
                  {serviceDurationPreview ? (
                    <p className="text-xs text-muted-foreground">Preview: {serviceDurationPreview}</p>
                  ) : null}

                  {serviceType === "sauna" ? (
                    <>
                      <div className="grid gap-4 md:grid-cols-1">
                        <div className="space-y-2">
                          <Label>Sauna type</Label>
                          <Select
                            value={watch("saunaType")}
                            onValueChange={(value) =>
                              setValue("saunaType", value as ListingFormValues["saunaType"], {
                                shouldValidate: true,
                              })
                            }
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {saunaTypes.map((type) => (
                                <SelectItem key={type} value={type}>
                                  {type}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="max-temperature">Max temperature (F)</Label>
                        <Input id="max-temperature" type="number" {...register("maxTemperature")} />
                        {errors.maxTemperature ? (
                          <p className="text-sm text-destructive">{errors.maxTemperature.message}</p>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      {(serviceAttributeFieldConfig[serviceType] ?? []).map((field) => (
                        <div className="space-y-2" key={field.key}>
                          <Label>{field.label}</Label>
                          <Input
                            type={field.type ?? "text"}
                            placeholder={field.placeholder}
                            value={String(watch(`serviceAttributes.${field.key}` as Path<ListingFormInput>) ?? "")}
                            onChange={(event) =>
                              setValue(
                                `serviceAttributes.${field.key}` as Path<ListingFormInput>,
                                field.type === "number"
                                  ? Number(event.target.value)
                                  : event.target.value,
                                { shouldValidate: true }
                              )
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="description">Description</Label>
                    <Textarea id="description" rows={6} {...register("description")} />
                    <p className="text-xs text-muted-foreground">{HOST_CLAIM_GUIDANCE}</p>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{descriptionLength}/100 min characters</span>
                      {errors.description ? (
                        <span className="text-destructive">{errors.description.message}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-5 border-t border-[#E5E0D8] pt-5">
                    <h3 className="font-serif text-xl font-normal">Safety &amp; Access</h3>

                    <div className="space-y-2">
                      <Label>How does the sauna door open from the inside?</Label>
                      <Select
                        value={watch("doorOperation") ?? ""}
                        onValueChange={(value) =>
                          setValue("doorOperation", value as DoorOperation, {
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select door operation" />
                        </SelectTrigger>
                        <SelectContent>
                          {DOOR_OPERATION_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.doorOperation ? (
                        <p className="text-sm text-destructive">{errors.doorOperation.message}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        Guests must always be able to exit freely from inside.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label>How do guests access the space?</Label>
                      <Select
                        value={watch("accessMethod") ?? ""}
                        onValueChange={(value) =>
                          setValue("accessMethod", value as AccessMethod, {
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select access method" />
                        </SelectTrigger>
                        <SelectContent>
                          {ACCESS_METHOD_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.accessMethod ? (
                        <p className="text-sm text-destructive">{errors.accessMethod.message}</p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        We&apos;ll share detailed entry instructions with guests after booking.
                      </p>
                    </div>

                    {methodNeedsCode(watch("accessMethod")) ? (
                      <div className="space-y-2">
                        <Label htmlFor="accessCode">Door code</Label>
                        <Input
                          id="accessCode"
                          autoComplete="off"
                          maxLength={20}
                          placeholder="e.g. 4821"
                          {...register("accessCode")}
                        />
                        {errors.accessCode ? (
                          <p className="text-sm text-destructive">{errors.accessCode.message}</p>
                        ) : null}
                        <p className="text-xs text-muted-foreground">
                          Required. Only guests with a confirmed booking get it, sent automatically before their
                          session. You can change it any time.
                        </p>
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <Label>Are you available during the session?</Label>
                      <Select
                        value={watch("hostAvailability") ?? ""}
                        onValueChange={(value) =>
                          setValue("hostAvailability", value as HostAvailability, {
                            shouldValidate: true,
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select availability" />
                        </SelectTrigger>
                        <SelectContent>
                          {HOST_AVAILABILITY_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.hostAvailability ? (
                        <p className="text-sm text-destructive">{errors.hostAvailability.message}</p>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="emergency-contact">Emergency contact number (optional)</Label>
                      <Input
                        id="emergency-contact"
                        type="tel"
                        autoComplete="tel"
                        {...register("emergencyContact")}
                      />
                      <p className="text-xs text-muted-foreground">
                        A number a guest can call if something goes wrong during their session.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <label className="flex items-start gap-3 rounded-lg border border-[#E5E0D8] px-3 py-3">
                        <Checkbox
                          checked={watch("controlsInReach")}
                          className="mt-0.5 border-[#D9CBB8] data-[state=checked]:border-brand-500 data-[state=checked]:bg-brand-500 data-[state=checked]:text-white"
                          onCheckedChange={(checked) =>
                            setValue("controlsInReach", Boolean(checked), { shouldValidate: true })
                          }
                        />
                        <span className="text-sm">
                          Guests can reach the temperature/timer controls from inside
                        </span>
                      </label>

                      <label className="flex items-start gap-3 rounded-lg border border-[#E5E0D8] px-3 py-3">
                        <Checkbox
                          checked={watch("hasVentilation")}
                          className="mt-0.5 border-[#D9CBB8] data-[state=checked]:border-brand-500 data-[state=checked]:bg-brand-500 data-[state=checked]:text-white"
                          onCheckedChange={(checked) =>
                            setValue("hasVentilation", Boolean(checked), { shouldValidate: true })
                          }
                        />
                        <span className="text-sm">The sauna has working ventilation</span>
                      </label>
                    </div>

                  </div>
                </div>
              ) : null}

              {step === 4 ? (
                <div className="space-y-5">
                  <h2 className="type-h2">Step {getWizardDisplayStep(4)} — Photos & amenities</h2>
                  <div className="space-y-3">
                    <Label>Photos (minimum 3)</Label>
                    <div
                      {...dropzone.getRootProps()}
                      className="cursor-pointer rounded-lg border border-dashed p-8 text-center hover:bg-muted/40"
                    >
                      <input {...dropzone.getInputProps()} />
                      <ImagePlus className="mx-auto mb-2 size-6 text-muted-foreground" />
                      <p className="text-sm">Drag photos here or click to browse</p>
                      <p className="mt-1 text-xs text-muted-foreground">Up to 12 photos</p>
                    </div>

                    {photos.length ? (
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {photos.map((photo) => (
                          <div
                            key={photo.id}
                            draggable
                            onDragStart={() => setDraggingPhotoId(photo.id)}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={() => {
                              if (!draggingPhotoId) return
                              reorderPhotos(draggingPhotoId, photo.id)
                              setDraggingPhotoId(null)
                            }}
                            className="space-y-2 rounded-lg border p-2"
                          >
                            <img src={photo.preview} alt="Listing upload" className="h-24 w-full rounded object-cover" />
                            <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => removePhoto(photo.id)}>
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {photoError ? <p className="text-sm text-destructive">{photoError}</p> : null}
                  </div>

                  <div className="space-y-2">
                    <Label>Amenities</Label>
                    <p className="text-xs text-muted-foreground">
                      Tailored for {serviceTypeOptions.find((item) => item.id === serviceType)?.display_name ?? "this service"}.
                    </p>
                    {amenityGroups.map((group) => (
                      <div key={group.label} className="space-y-2 pt-1">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{group.label}</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {group.items.map((amenity) => {
                            const isSelected = selectedAmenities.includes(amenity)
                            return (
                              <button
                                key={amenity}
                                type="button"
                                onClick={() => toggleAmenity(amenity)}
                                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                                  isSelected ? "border-brand-500 bg-brand-100" : "border-[#E5E0D8] bg-white text-muted-foreground"
                                }`}
                              >
                                <span className="min-w-0 flex-1">{amenity}</span>
                                {isSelected ? <Check className="size-4 text-brand-500" /> : null}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Safety on site</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {SAFETY_AMENITY_OPTIONS.map((option) => {
                          const isSelected = (watch("safetyAmenities") ?? []).includes(option.value)
                          return (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => toggleSafetyAmenity(option.value)}
                              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                                isSelected ? "border-brand-500 bg-brand-100" : "border-[#E5E0D8] bg-white text-muted-foreground"
                              }`}
                            >
                              <span className="min-w-0 flex-1">{option.label}</span>
                              {isSelected ? <Check className="size-4 text-brand-500" /> : null}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    {errors.amenities ? (
                      <p className="text-sm text-destructive">{errors.amenities.message}</p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {step === 5 ? (
                <div className="space-y-5">
                  <h2 className="type-h2">Step {getWizardDisplayStep(5)} — Location & availability</h2>
                  <div className="space-y-2">
                    <Label htmlFor="address">Address</Label>
                    <Input
                      id="address"
                      {...register("address")}
                      placeholder="Start typing address..."
                    />

                    {mapLoading ? <p className="text-xs text-muted-foreground">Searching...</p> : null}
                    {mapError ? <p className="text-xs text-destructive">{mapError}</p> : null}
                    {mapSuggestions.length ? (
                      <div className="rounded-md border">
                        {mapSuggestions.map((suggestion) => (
                          <button
                            key={suggestion.id}
                            type="button"
                            className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                            onClick={() => {
                              setValue("address", suggestion.place_name, { shouldValidate: true })
                              setValue("lng", suggestion.center[0], { shouldValidate: true })
                              setValue("lat", suggestion.center[1], { shouldValidate: true })
                              setMapSuggestions([])
                            }}
                          >
                            <MapPin className="mt-0.5 size-4 shrink-0" />
                            <span>{suggestion.place_name}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {errors.address ? (
                      <p className="text-sm text-destructive">{errors.address.message}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label>Map preview</Label>
                    {lat !== 0 && lng !== 0 && process.env.NEXT_PUBLIC_MAPBOX_TOKEN ? (
                      <img
                        src={`https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/pin-s+f97316(${lng},${lat})/${lng},${lat},13,0/900x340?access_token=${process.env.NEXT_PUBLIC_MAPBOX_TOKEN}`}
                        alt="Location preview map"
                        className="h-52 w-full rounded-lg border object-cover"
                      />
                    ) : (
                      <div className="flex h-52 items-center justify-center rounded-lg border bg-muted text-sm text-muted-foreground">
                        Select an address to preview map location
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <Label>Weekly availability</Label>
                    <div className="space-y-2">
                      {availability.map((day, index) => (
                        <div key={day.day} className="grid grid-cols-[100px_1fr] items-center gap-3 rounded-lg border p-3 md:grid-cols-[120px_1fr_1fr_1fr]">
                          <button
                            type="button"
                            className={`rounded-md px-2 py-1 text-sm ${
                              day.enabled ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"
                            }`}
                            onClick={() =>
                              setValue(`availability.${index}.enabled`, !day.enabled, {
                                shouldValidate: true,
                              })
                            }
                          >
                            {day.enabled ? "On" : "Off"} {day.day}
                          </button>

                          <Input
                            type="time"
                            disabled={!day.enabled}
                            {...register(`availability.${index}.start`)}
                          />
                          <Input
                            type="time"
                            disabled={!day.enabled}
                            {...register(`availability.${index}.end`)}
                          />
                        </div>
                      ))}
                    </div>
                    {errors.availability ? (
                      <p className="text-sm text-destructive">{errors.availability.message as string}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2 border-t border-[#E5E0D8] pt-5">
                    <Label>Host insurance attestation</Label>
                    <HostInsuranceAttestation
                      attested={insuranceAttested}
                      attestedAt={insuranceAttestedAt}
                      checked={insuranceAttestationChecked}
                      onCheckedChange={(checked) => void handleInsuranceAttestationCheckedChange(checked)}
                      error={insuranceAttestationError}
                      showAccountLink
                    />
                  </div>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="space-y-5">
                  <h2 className="type-h2">Step {getWizardDisplayStep(3)} — Pricing</h2>
                  {bookingModel === "fixed_session" ? (
                    <div className="space-y-2">
                      <Label htmlFor="price-session">Price per session</Label>
                      <Input id="price-session" type="number" min={1} {...register("priceSession")} />
                      {errors.priceSession ? (
                        <p className="text-sm text-destructive">{errors.priceSession.message}</p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="price-solo">Base solo price</Label>
                      <Input id="price-solo" type="number" min={1} {...register("priceSolo")} />
                      {errors.priceSolo ? (
                        <p className="text-sm text-destructive">{errors.priceSolo.message}</p>
                      ) : null}
                    </div>
                  )}

                  {canBuildGroupPricing ? (
                    <div className="space-y-4 rounded-xl border border-[#E5E0D8] p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold">Group pricing</p>
                          <p className="text-xs text-muted-foreground">Reward guests who bring friends</p>
                        </div>
                        <Switch
                          checked={enableGroupTiers}
                          onCheckedChange={(checked) =>
                            setValue("enableGroupTiers", checked, { shouldValidate: true })
                          }
                        />
                      </div>

                      {enableGroupTiers ? (
                        <>
                          <div className="space-y-2">
                            <div className="grid grid-cols-[1fr_120px_auto] items-center gap-3 text-sm">
                              <span>Solo (1 person)</span>
                              <Input
                                type="number"
                                min={5}
                                value={Number(priceSolo || 0)}
                                onChange={(event) =>
                                  setValue("priceSolo", Number(event.target.value), { shouldValidate: true })
                                }
                              />
                              <span className="text-muted-foreground">/person</span>
                            </div>
                            <div className="grid grid-cols-[1fr_120px_auto] items-center gap-3 text-sm">
                              <span>2 people</span>
                              <Input
                                id="price-2"
                                type="number"
                                min={5}
                                value={price2Value ?? ""}
                                onChange={(event) =>
                                  setValue("price2", Number(event.target.value), { shouldValidate: true })
                                }
                              />
                              <span className="text-emerald-700 text-xs">
                                {tierSavingsLabel(price2Value, Number(priceSolo || 0))}
                              </span>
                            </div>
                            {errors.price2 ? <p className="text-xs text-destructive">{errors.price2.message}</p> : null}
                            <div className="grid grid-cols-[1fr_120px_auto] items-center gap-3 text-sm">
                              <span>3 people</span>
                              <Input
                                id="price-3"
                                type="number"
                                min={5}
                                value={price3Value ?? ""}
                                onChange={(event) =>
                                  setValue("price3", Number(event.target.value), { shouldValidate: true })
                                }
                              />
                              <span className="text-emerald-700 text-xs">
                                {tierSavingsLabel(price3Value, Number(priceSolo || 0))}
                              </span>
                            </div>
                            {errors.price3 ? <p className="text-xs text-destructive">{errors.price3.message}</p> : null}
                            <div className="grid grid-cols-[1fr_120px_auto] items-center gap-3 text-sm">
                              <span>4+ people</span>
                              <Input
                                id="price-4"
                                type="number"
                                min={5}
                                value={price4plusValue ?? ""}
                                onChange={(event) =>
                                  setValue("price4plus", Number(event.target.value), { shouldValidate: true })
                                }
                              />
                              <span className="text-emerald-700 text-xs">
                                {tierSavingsLabel(price4plusValue, Number(priceSolo || 0))}
                              </span>
                            </div>
                            {errors.price4plus ? (
                              <p className="text-xs text-destructive">{errors.price4plus.message}</p>
                            ) : null}
                          </div>

                          <Card className="border-[#E5E0D8]">
                            <CardContent className="px-0 py-0">
                              <p className="border-b px-4 py-3 text-sm font-medium">
                                How guests will see your pricing:
                              </p>
                              <div className="divide-y">
                                <div className="flex items-center justify-between px-4 py-2 text-sm">
                                  <span className="text-muted-foreground">Solo</span>
                                  <span>${Number(priceSolo || 0).toFixed(0)} / person</span>
                                </div>
                                <div className="flex items-center justify-between bg-muted/40 px-4 py-2 text-sm">
                                  <span className="text-muted-foreground">2 guests</span>
                                  <span>
                                    ${Number(price2 || 0).toFixed(0)} / person ·{" "}
                                    {tierSavingsLabel(price2Value, Number(priceSolo || 0))?.toLowerCase() ?? "save 0%"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between px-4 py-2 text-sm">
                                  <span className="text-muted-foreground">3 guests</span>
                                  <span>
                                    ${Number(price3 || 0).toFixed(0)} / person ·{" "}
                                    {tierSavingsLabel(price3Value, Number(priceSolo || 0))?.toLowerCase() ?? "save 0%"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between bg-muted/40 px-4 py-2 text-sm">
                                  <span className="text-muted-foreground">4+ guests</span>
                                  <span>
                                    ${Number(price4plus || 0).toFixed(0)} / person ·{" "}
                                    {tierSavingsLabel(price4plusValue, Number(priceSolo || 0))?.toLowerCase() ?? "save 0%"}
                                  </span>
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        </>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Instant book</Label>
                      <div className="flex items-center gap-3 rounded-lg border px-3 py-2">
                        <Switch
                          checked={watch("instantBook")}
                          onCheckedChange={(checked) => setValue("instantBook", checked)}
                        />
                        <span className="text-sm text-muted-foreground">
                          {watch("instantBook") ? "Enabled" : "Disabled"}
                        </span>
                      </div>
                      <Label className="pt-2">Minimum notice</Label>
                      <select
                        className="h-10 w-full rounded-lg border bg-white px-3 text-sm"
                        value={String(normalizeMinNoticeHours(watch("minNoticeHours")))}
                        onChange={(event) =>
                          setValue("minNoticeHours", Number(event.target.value), { shouldDirty: true })
                        }
                      >
                        {MIN_NOTICE_OPTIONS.map((hours) => (
                          <option key={hours} value={hours}>
                            {minNoticeLabel(hours)}
                          </option>
                        ))}
                      </select>
                      <p className="text-xs text-muted-foreground">
                        How far ahead guests must book, so you have time to heat the sauna and get it ready.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label>Cancellation policy</Label>
                      <div className="space-y-2">
                        {cancellationPolicies.map((policyKey) => {
                          const policy = CANCELLATION_POLICIES[policyKey]
                          const isSelected = cancellationPolicy === policyKey
                          return (
                            <button
                              key={policyKey}
                              type="button"
                              onClick={() =>
                                setValue("cancellationPolicy", policyKey, {
                                  shouldValidate: true,
                                })
                              }
                              className={`w-full rounded-lg border p-3 text-left transition-colors ${
                                isSelected
                                  ? "border-[#C75B3A] ring-2 ring-[#C75B3A33]"
                                  : "border-[#E5DDD6] hover:bg-[#FCFAF7]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="inline-block size-2 rounded-full"
                                    style={{ backgroundColor: policy.color }}
                                  />
                                  <span className="text-sm font-semibold">{policy.label}</span>
                                </div>
                                {policyKey === "moderate" ? (
                                  <span className="text-xs font-medium text-[#8C5336]">✦ Recommended for most hosts</span>
                                ) : null}
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Full refund {policy.refundWindow}
                              </p>
                            </button>
                          )
                        })}
                      </div>
                      <p className="text-xs text-[#6D5E51]">{selectedCancellationPolicy.description}</p>
                    </div>
                  </div>

                  <Card className="card-base gap-3 py-4">
                    <CardContent className="space-y-2 px-4">
                      <p className="text-sm font-medium">Live guest pricing preview</p>
                      {pricingPreview.map((row) => (
                        <div key={row.guestCount} className="flex justify-between text-sm">
                          <span className="text-muted-foreground">
                            {bookingModel === "fixed_session"
                              ? "Per session"
                              : row.guestCount === 4
                                ? "4+ guests"
                                : `${row.guestCount} guest${row.guestCount > 1 ? "s" : ""}`}
                          </span>
                          <span>
                            {bookingModel === "fixed_session"
                              ? `${formatMoney(row.perPerson)} / session`
                              : `${formatMoney(row.perPerson)} / person / hr`}
                          </span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>
              ) : null}
            </div>

            {submitError ? <p className="text-sm text-destructive">{submitError}</p> : null}
            {photoError ? <p className="text-sm text-destructive">{photoError}</p> : null}
            {step === TOTAL_STEPS && !insuranceAttested && !insuranceAttestationChecked ? (
              <p className="text-sm text-[#6D5E51]">
                Confirm the insurance attestation on this step to publish. Identity verification and payouts can be
                completed afterward from My saunas.
              </p>
            ) : null}

            <div className="flex items-center justify-between">
              <Button type="button" variant="outline" onClick={handlePreviousStep} disabled={step === FIRST_STEP}>
                Back
              </Button>

              {step < TOTAL_STEPS ? (
                <Button type="button" onClick={handleNextStep}>
                  Next
                </Button>
              ) : (
                <Button type="submit" className="btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? "Creating listing..." : "Publish listing"}
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
