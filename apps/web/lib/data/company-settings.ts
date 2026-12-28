// Settings › Company & projects for a Platform Operator (ADR-0015): what is
// typed in Add company and Edit company, judged before the API is asked. A
// company is added with its administrator alone, its projects inside it after;
// a registration or an address already taken is the API's to say.
import type { PlatformCompany, PlatformCompanyCreate, PlatformCompanyPatch } from "@waste/contracts/platform"
import { LABEL_MAX } from "@waste/domain/text"

export type CompanyIdentityDraft = { name: string; legalName: string; registrationNumber: string; language: string }
/** What Edit company holds: the identity, and the status an operator sets. */
export type CompanyEditDraft = CompanyIdentityDraft & { status: PlatformCompany["status"] }
export type CompanyDraft = CompanyIdentityDraft & { country: string; administratorName: string; administratorEmail: string }

export type Refusals<Draft> = Partial<Record<keyof Draft, string>>

export const newCompanyDraft = (): CompanyDraft => ({ name: "", legalName: "", registrationNumber: "", language: "", country: "", administratorName: "", administratorEmail: "" })

const labelRefusal = (text: string, subject: string, what: string): string | undefined => {
  const trimmed = text.trim()
  if (trimmed === "") return `${subject} needs a ${what}`
  return trimmed.length > LABEL_MAX ? `A ${what} is at most ${LABEL_MAX} characters` : undefined
}

const given = <Draft,>(refusals: Refusals<Draft>): Refusals<Draft> => Object.fromEntries(Object.entries(refusals).filter(([, refusal]) => refusal !== undefined)) as Refusals<Draft>

export const identityRefusals = (draft: CompanyIdentityDraft): Refusals<CompanyIdentityDraft> =>
  given<CompanyIdentityDraft>({
    name: labelRefusal(draft.name, "A company", "name"),
    legalName: labelRefusal(draft.legalName, "A company", "legal name"),
    registrationNumber: labelRefusal(draft.registrationNumber, "A company", "registration number"),
  })

export const companyDraftRefusals = (draft: CompanyDraft): Refusals<CompanyDraft> => ({
  ...identityRefusals(draft),
  ...given<CompanyDraft>({
    country: draft.country === "" ? "A company needs a country" : undefined,
    language: draft.language === "" ? "A company needs a language" : undefined,
    administratorName: labelRefusal(draft.administratorName, "An administrator", "name"),
    administratorEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.administratorEmail.trim()) ? undefined : "An administrator needs an e-mail address",
  }),
})

const trimmed = <Draft extends Record<string, string>>(draft: Draft): Draft => Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as Draft

export const companyCreateOf = ({ administratorName, administratorEmail, ...identity }: CompanyDraft): PlatformCompanyCreate => ({
  ...trimmed(identity),
  administrator: { fullName: administratorName.trim(), email: administratorEmail.trim() },
})

/** What moved, as the patch says it; null where nothing did. A company that has no language yet keeps none until one is picked. */
export function companyPatchOf(company: PlatformCompany, draft: CompanyEditDraft): PlatformCompanyPatch | null {
  const moved = Object.entries(trimmed(draft)).filter(([key, value]) => value !== (company[key as keyof CompanyEditDraft] ?? ""))
  return moved.length === 0 ? null : Object.fromEntries(moved)
}

export function companyMatches(company: PlatformCompany, query: string): boolean {
  const text = query.trim().toLowerCase()
  const { name, legalName, registrationNumber, status, primaryAdministrator } = company
  return text === "" || [name, legalName, registrationNumber, status, primaryAdministrator?.fullName, primaryAdministrator?.email].some((value) => value?.toLowerCase().includes(text))
}
