// Settings › Company & projects for a Platform Operator (ADR-0015): what is
// typed in Add company and Edit company, judged before the API is asked. The
// first project's fields are judged as any project's
// (lib/data/project-settings.ts); a registration or an address already taken
// is the API's to say.
import type { PlatformCompany, PlatformCompanyCreate, PlatformCompanyPatch } from "@waste/contracts/platform"
import { LABEL_MAX } from "@waste/domain/text"

import { newProjectDraft, projectDraftRefusals, type ProjectDraft } from "@/lib/data/project-settings"

export type CompanyIdentityDraft = { name: string; legalName: string; registrationNumber: string }
export type CompanyProjectDraft = Pick<ProjectDraft, "name" | "kind" | "language" | "currency" | "timezone">
export type CompanyDraft = CompanyIdentityDraft & { country: string; project: CompanyProjectDraft; administratorName: string; administratorEmail: string }

export type Refusals<Draft> = Partial<Record<keyof Draft, string>>

export function newCompanyDraft(): CompanyDraft {
  const { name, kind, language, currency, timezone } = newProjectDraft()
  return { name: "", legalName: "", registrationNumber: "", country: "", project: { name, kind, language, currency, timezone }, administratorName: "", administratorEmail: "" }
}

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

export type CompanyDraftRefusals = Refusals<Omit<CompanyDraft, "project">> & { project: Refusals<CompanyProjectDraft> }

export function companyDraftRefusals(draft: CompanyDraft): CompanyDraftRefusals {
  const { name, kind, language, currency, timezone } = projectDraftRefusals({ ...newProjectDraft(), ...draft.project })
  return {
    ...identityRefusals(draft),
    ...given<CompanyDraft>({
      country: draft.country === "" ? "A company needs a country" : undefined,
      administratorName: labelRefusal(draft.administratorName, "An administrator", "name"),
      administratorEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.administratorEmail.trim()) ? undefined : "An administrator needs an e-mail address",
    }),
    project: given<CompanyProjectDraft>({ name, kind, language, currency, timezone }),
  }
}

export const isRefused = ({ project, ...own }: CompanyDraftRefusals): boolean => Object.keys(own).length + Object.keys(project).length > 0

const trimmed = <Draft extends Record<string, string>>(draft: Draft): Draft => Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])) as Draft

export const companyCreateOf = ({ project, administratorName, administratorEmail, ...identity }: CompanyDraft): PlatformCompanyCreate => ({
  ...trimmed(identity),
  project: trimmed(project),
  administrator: { fullName: administratorName.trim(), email: administratorEmail.trim() },
})

/** What moved, as the patch says it; null where nothing did. */
export function companyPatchOf(company: PlatformCompany, draft: CompanyIdentityDraft): PlatformCompanyPatch | null {
  const moved = Object.entries(trimmed(draft)).filter(([key, value]) => value !== company[key as keyof CompanyIdentityDraft])
  return moved.length === 0 ? null : Object.fromEntries(moved)
}

export function companyMatches(company: PlatformCompany, query: string): boolean {
  const text = query.trim().toLowerCase()
  const { name, legalName, registrationNumber, status, primaryAdministrator } = company
  return text === "" || [name, legalName, registrationNumber, status, primaryAdministrator?.fullName, primaryAdministrator?.email].some((value) => value?.toLowerCase().includes(text))
}
