import { AppModeSwitch } from "@/components/shared/AppModeSwitch"

/** Top of the Profile tab: who you are and the booking/hosting switch. The settings follow below. */
export function ProfileHome({ fullName, hostTools }: { fullName: string; hostTools: boolean }) {
  return (
    <section className="space-y-4">
      <div>
        <p className="text-[13px] font-medium tracking-[0.16em] text-[#C75B3A] uppercase">You</p>
        <h1 className="mt-1 font-serif text-4xl text-[#1A1410]">{fullName}</h1>
        <p className="mt-2 text-sm text-[#6D5E51]">
          {hostTools
            ? "Your profile, payouts, house rules, and notifications."
            : "The details hosts see, and how thrml reaches you."}
        </p>
      </div>

      <AppModeSwitch canHost={hostTools} />
    </section>
  )
}
