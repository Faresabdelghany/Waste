// Organisation & Access on the prototype's records (Issue #81): the company
// and its projects as the `configure.organization` module, users and roles as
// `configure.access`, and the service providers as
// `service-providers.service-providers`. The wire shapes are the contracts'
// (`@waste/contracts/organisation`, `access`), imported as types so no zod
// reaches the bundle; the routes are apps/api/src/routes/{company,projects,
// service-providers,users,roles}.ts.
//
// What each record carries from the wire is set out per adapter. The
// organisation module's project records are what the workspace scopes by
// (lib/data/project-scope.ts): a project's web id is `project-<uuid>`, the
// `project-` prefix that `isProjectRecordId` reads; and `weekend` and
// `holidayList` land on `submittedValues`, which `resolveProjectCalendar`
// reads. A role's web id is `role-<key>` for a
// seeded role, since that is how lib/data/role-permissions.ts keys the
// charter defaults.
//
// A user names its role, its projects and its provider by server id, and the
// form names them back by web id: the mapping reads both through the
// context's resolver, which the store composes over what it has loaded, so
// the access module lists its roles before its users and the organisation
// and service-provider modules are loaded first (records/modules.ts).
import type { Role, User, UserInvite, UserPatch } from "@waste/contracts/access"
import type { Company, CompanyPatch, Project, ServiceProvider, ServiceProviderCreate, ServiceProviderPatch } from "@waste/contracts/organisation"
import { COMPANY_STATUSES, PROJECT_STATUSES } from "@waste/domain/access/vocabulary"
import { SERVICE_DAYS } from "@waste/domain/days"
import { PAYMENT_REFERENCE_SCHEMES } from "@waste/domain/finance/vocabulary"
import type { Grant } from "@waste/contracts/permissions"

import { moduleAt } from "@/lib/modules/keys"
import { offersGrant } from "@/lib/modules/manifest"
import type { BusinessRecord } from "@/lib/data/business-modules"
import { BRANDING_KEY } from "@/lib/data/project-branding"
import { COMPANY_IDENTITY_FIELDS, holdForReviewLabel, paymentReferenceSchemeLabel, paymentTermsLabel, paymentTermsRefusalOf } from "@/lib/data/finance-settings"
import { isRoleAccessMap, type RoleAccessMap } from "@/lib/data/role-permissions"

import { command, create, get, listAll, patch, put, remove } from "../client"
import { countryCode, countryName, languageName, patchOf, type MappingContext, type RecordAction, type ResourceAdapter, type ServerModule } from "./adapter"
import type { ActionOutcome, SendAction } from "./server-records"
import { hasPrefix, isLocalRefusal, ofKind, statusLabel, statusToken, typed, typedFlag, webIdOf, type LocalRefusal } from "@/lib/records/fields"
import { projectWebIdOf } from "./me-projects"
import { referencedServerId } from "./references"
import { capitalised } from "@/lib/format/words"

const refusal = (path: string, message: string): LocalRefusal => ({ path, message })

/** The payment terms a record's form typed, as the wire's days: undefined when it typed none, a refusal when the API would refuse them (#291 C4). */
export function typedPaymentTerms(record: BusinessRecord, blank: "refused" | "cleared"): number | null | undefined | LocalRefusal {
  const value = record.submittedValues?.paymentTermsDays
  if (typeof value !== "string") return undefined
  if (value.trim() === "" && blank === "cleared") return null
  const refused = paymentTermsRefusalOf(value)
  return refused === null ? Number(value.trim()) : refusal("paymentTermsDays", refused)
}

export const daysOf = (terms: ReturnType<typeof typedPaymentTerms>): number | undefined => (typeof terms === "number" ? terms : undefined)

export const daysOrNoneOf = (terms: ReturnType<typeof typedPaymentTerms>): number | null | undefined => (typeof terms === "number" || terms === null ? terms : undefined)

/** The company is one row with no collection: read at `/company`, changed there, created by nobody here. */
export const companyAdapter: ResourceAdapter<Company, unknown, CompanyPatch> = {
  prefix: "company",
  auditTable: "company",
  owns: hasPrefix("company"),
  statuses: COMPANY_STATUSES,
  list: async (client) => [await get<Company>(client, "/company")],
  toRecord: (company) => {
    // The invoice identity (#291 C4): a fact and a typed value each where it is set, none where it is not.
    const identityFacts: Record<string, string> = {}
    const identityValues: Record<string, string> = {}
    for (const field of COMPANY_IDENTITY_FIELDS) {
      const value = company[field.key]
      if (value === null) continue
      identityFacts[field.fact] = value
      identityValues[field.key] = value
    }
    // The postal address (#291 C5): its lines as typed, one line in its fact.
    if (company.postalAddress !== null) {
      identityFacts["Postal address"] = company.postalAddress.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "").join(", ")
      identityValues.postalAddress = company.postalAddress
    }
    return {
      name: company.legalName,
      context: "Company · tenant",
      status: statusLabel(company.status),
      facts: {
        Name: company.name,
        CVR: company.registrationNumber,
        Country: countryName(company.country),
        ...identityFacts,
      },
      recordKind: "Company",
      submittedValues: {
        name: company.name,
        legalName: company.legalName,
        registrationNumber: company.registrationNumber,
        country: company.country,
        ...(company.language === null ? {} : { language: company.language }),
        ...identityValues,
      },
    }
  },
  toPatchBody: (before, after) =>
    patchOf(before, after, (record) => ({
      name: typed(record, "name"),
      legalName: typed(record, "legalName") ?? record.name,
      // The form seeds `registrationNumber` from the read above, so it is always typed; a fact is presentation and never read back.
      registrationNumber: typed(record, "registrationNumber"),
      country: typed(record, "country") === undefined ? undefined : countryCode(typed(record, "country") as string),
      // The record's own status, as Settings › Company & projects sets it.
      status: COMPANY_STATUSES.find((candidate) => candidate === statusToken(record.status)),
      // Settings › Finance & invoicing sets the identity and clears it (#291 C4): a field not typed is none.
      ...Object.fromEntries(COMPANY_IDENTITY_FIELDS.map((field) => [field.key, typed(record, field.key) ?? null])),
      postalAddress: typed(record, "postalAddress") ?? null,
    })),
  update: (client, _serverId, body) => patch<Company>(client, "/company", body),
}

/**
 * The tenant's own record among the organisation module's: the company
 * adapter's row, by its `owns` and its kind — the `company-` prefix alone is
 * a customer organisation's too (registry.ts).
 */
export const isCompanyRecord = (record: BusinessRecord): boolean => companyAdapter.owns(record) && record.recordKind === "Company"

/** `Project · municipality`, the fixture's context shape, from the wire's free-text kind. */
const projectContext = (kind: string) => `Project · ${kind.toLowerCase()}`

export const projectAdapter: ResourceAdapter<Project> = {
  prefix: "project",
  auditTable: "project",
  // A fixture's or a `webIdOf`, or a row the workspace just made under the organisation module's form (`recordKind: "Project"`).
  owns: ofKind("project", ["Project"]),
  statuses: PROJECT_STATUSES,
  list: (client) => listAll<Project>(client, "/projects"),
  toRecord: (project) => {
    const id = projectWebIdOf(project)
    const facts: Record<string, string> = {
      Language: languageName(project.language),
      Currency: project.currency,
      Timezone: project.timezone,
      Weekend: weekendLabel(project.weekend),
    }
    if (project.holidayList === null) delete facts["Holiday list"]
    else facts["Holiday list"] = project.holidayList
    // The public address a published project's pages are read at (ADR-0010, #293).
    if (project.publicSlug === null) delete facts["Public address"]
    else facts["Public address"] = `/p/${project.publicSlug}`
    // What its invoices are due by and the reference they carry (#291 C4).
    facts["Payment terms"] = paymentTermsLabel(project.paymentTermsDays)
    facts["Payment reference"] = paymentReferenceSchemeLabel(project.paymentReferenceScheme)
    // How far a weighbridge's net may differ from what the stops weighed on board (O9 of #290).
    facts["Weight tolerance"] = `${project.weightTolerancePercent}%`
    // Whether its hires and jobs wait for a person before a run (M14 of #293).
    facts["Hires and jobs"] = holdForReviewLabel(project.holdForReview)
    const submittedValues: Record<string, string> = {
      name: project.name,
      kind: project.kind,
      language: project.language,
      currency: project.currency,
      timezone: project.timezone,
      weekend: project.weekend.join(", "),
      paymentTermsDays: String(project.paymentTermsDays),
      paymentReferenceScheme: project.paymentReferenceScheme,
      weightTolerancePercent: String(project.weightTolerancePercent),
    }
    if (project.holidayList !== null) submittedValues.holidayList = project.holidayList
    if (project.publicSlug !== null) submittedValues.publicSlug = project.publicSlug
    return {
      id,
      name: project.name,
      context: projectContext(project.kind),
      status: statusLabel(project.status),
      facts,
      projectIds: [id],
      recordKind: "Project",
      // Whether its hires and jobs wait for a person before a run (M14 of #293), a flag as the form's switch says it.
      // Its branding on its public pages (M22 of #293) as the wire's JSON, which Settings › Portals & branding reads and writes whole through its own route (lib/data/project-branding.ts).
      submittedValues: { ...submittedValues, holdForReview: project.holdForReview, [BRANDING_KEY]: JSON.stringify(project.branding) },
    }
  },
  toCreateBody: (record) => {
    const name = typed(record, "name") ?? record.name
    const kind = typed(record, "kind") ?? kindOfContext(record.context)
    const language = typed(record, "language")
    const currency = typed(record, "currency")
    const timezone = typed(record, "timezone")
    if (!language) return refusal("language", "A project needs a language")
    if (!currency) return refusal("currency", "A project needs a currency")
    if (!timezone) return refusal("timezone", "A project needs a timezone")
    // The record's own status is what the workspace shows and moves; a create
    // says it only when the form set one the lifecycle knows (`Active`,
    // `Onboarding`), else the API's default stands.
    const status = PROJECT_STATUSES.find((candidate) => candidate === statusToken(record.status))
    const terms = typedPaymentTerms(record, "refused")
    if (isLocalRefusal(terms)) return terms
    const scheme = typedScheme(record)
    const hold = typedFlag(record, "holdForReview")
    return {
      name,
      kind,
      language,
      currency,
      timezone,
      ...projectCalendarBody(record),
      ...(status === undefined ? {} : { status }),
      // A create says the terms, the scheme and the hold only where the form gave them; the API's defaults do the rest.
      ...(typeof terms === "number" ? { paymentTermsDays: terms } : {}),
      ...(scheme === undefined ? {} : { paymentReferenceScheme: scheme }),
      ...(toleranceOf(record) === undefined ? {} : { weightTolerancePercent: toleranceOf(record) }),
      ...(hold === undefined ? {} : { holdForReview: hold }),
    }
  },
  toPatchBody: (before, after) => {
    const terms = typedPaymentTerms(after, "refused")
    if (isLocalRefusal(terms)) return terms
    return patchOf(before, after, (record) => ({
      name: typed(record, "name") ?? record.name,
      kind: typed(record, "kind"),
      language: typed(record, "language"),
      currency: typed(record, "currency"),
      timezone: typed(record, "timezone"),
      // A controlled action moves the record's status; the wire's two are what a patch may say.
      status: PROJECT_STATUSES.find((candidate) => candidate === statusToken(record.status)),
      ...projectCalendarBody(record),
      // Settings › Portals & branding publishes the project under a slug and takes it down again (#293, #487); no slug is unpublished.
      publicSlug: typed(record, "publicSlug") ?? null,
      // Settings › Finance & invoicing (#291 C4); `before` was read with both, so an unmoved value moves nothing.
      paymentTermsDays: daysOf(typedPaymentTerms(record, "refused")),
      paymentReferenceScheme: typedScheme(record),
      weightTolerancePercent: toleranceOf(record),
      holdForReview: typedFlag(record, "holdForReview"),
    }))
  },
  create: (client, body) => create<Project>(client, "/projects", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Project>(client, `/projects/${serverId}`, body),
}

/** The reference scheme a project record's form typed, when it is one the wire knows. */
function typedScheme(record: BusinessRecord): Project["paymentReferenceScheme"] | undefined {
  const value = typed(record, "paymentReferenceScheme")
  return PAYMENT_REFERENCE_SCHEMES.find((scheme) => scheme === value)
}

/** The weighbridge tolerance a project record says, in whole percent; undefined where it says none, which the API answers with its default (O9 of #290). */
function toleranceOf(record: BusinessRecord): number | undefined {
  const text = typed(record, "weightTolerancePercent")
  const percent = text === undefined ? Number.NaN : Number(text)
  return Number.isInteger(percent) ? percent : undefined
}

/** `Sat–Sun`, the fixture's spelling of a weekend, from the wire's day list. */
export function weekendLabel(weekend: readonly string[]): string {
  const short = weekend.map((day) => capitalised(day.slice(0, 3)))
  return short.length === 2 && consecutive(weekend[0], weekend[1]) ? `${short[0]}–${short[1]}` : short.join(", ")
}

const dayIndex = (day: string): number => (SERVICE_DAYS as readonly string[]).indexOf(day)
const consecutive = (a: string, b: string) => (dayIndex(a) + 1) % SERVICE_DAYS.length === dayIndex(b)

/**
 * The `weekend` and `holidayList` a project record says, as the wire spells
 * them. On a record that carries a weekend an absent list is "no list",
 * which the wire spells null; a record that carries neither says nothing
 * about either.
 */
function projectCalendarBody(record: BusinessRecord): { weekend?: string[]; holidayList?: string | null } {
  // Read as it stands, not `typed`: a weekend of no days is said as an empty text, and is a project that works every day (#744).
  const weekend = record.submittedValues?.weekend
  if (typeof weekend !== "string") return {}
  return {
    weekend: weekend
      .split(",")
      .map((day) => day.trim().toLowerCase())
      .filter((day) => dayIndex(day) >= 0),
    holidayList: typed(record, "holidayList") ?? null,
  }
}

/** `Project · municipality` → `Municipality`; a bare context is a kind of its own. */
function kindOfContext(context: string): string {
  const [, kind] = context.split("·").map((part) => part.trim())
  const text = kind ?? context
  return text ? capitalised(text) : "Project"
}

const PROVIDER_CHILD_PREFIXES = ["service-provider-access-", "service-provider-activity-", "service-provider-price-", "service-provider-workspace-"]

/** The provider adapter's commands, by the names its page and its list's rows send (#739). */
export const DEACTIVATE_PROVIDER = "deactivate"
export const REACTIVATE_PROVIDER = "reactivate"

export const serviceProviderAdapter: ResourceAdapter<ServiceProvider, ServiceProviderCreate, ServiceProviderPatch> = {
  prefix: "service-provider",
  auditTable: "service_provider",
  // Other modules' records carry the prefix too (`service-provider-access-…`); here the prefix is the provider row's own, and a new row is the form's `recordKind`.
  owns: (record) => (hasPrefix("service-provider")(record) && !PROVIDER_CHILD_PREFIXES.some((prefix) => record.id.startsWith(prefix))) || record.recordKind === "Service provider company",
  // A provider's status (#739) is the server's and `ServiceProviderPatch` has no member for it: it moves through the two commands below, never a patch.
  statuses: undefined,
  list: (client) => listAll<ServiceProvider>(client, "/service-providers"),
  toRecord: (provider) => {
    const id = webIdOf("service-provider", provider.id)
    return {
      id,
      name: provider.legalName,
      context: `${countryName(provider.country)} · ${provider.registrationNumber}`,
      value: provider.contactName,
      status: statusLabel(provider.status),
      facts: {
        CVR: provider.registrationNumber,
        Country: countryName(provider.country),
        "Primary contact": provider.contactName,
        "Contact email": provider.contactEmail,
      },
      serviceProviderId: id,
      recordKind: "Service provider company",
      submittedValues: {
        legalName: provider.legalName,
        registrationNumber: provider.registrationNumber,
        // By name, as the form types it and the facts show it (#728); a write reads it back to the code (`countryCode`).
        country: countryName(provider.country),
        contactName: provider.contactName,
        contactEmail: provider.contactEmail,
      },
    }
  },
  toCreateBody: (record) => {
    const legalName = typed(record, "legalName") ?? record.name
    const registrationNumber = typed(record, "registrationNumber")
    const country = typed(record, "country")
    const contactName = typed(record, "contactName")
    const contactEmail = typed(record, "contactEmail")
    if (!registrationNumber) return refusal("registrationNumber", "A service provider needs a registration number")
    if (!country) return refusal("country", "A service provider needs a country")
    if (!contactName) return refusal("contactName", "A service provider needs a primary contact")
    if (!contactEmail) return refusal("contactEmail", "A service provider needs a contact e-mail")
    return { legalName, registrationNumber, country: countryCode(country), contactName, contactEmail }
  },
  toPatchBody: (before, after) =>
    patchOf(before, after, (record) => ({
      legalName: typed(record, "legalName") ?? record.name,
      registrationNumber: typed(record, "registrationNumber"),
      country: typed(record, "country") === undefined ? undefined : countryCode(typed(record, "country") as string),
      contactName: typed(record, "contactName"),
      contactEmail: typed(record, "contactEmail"),
    })),
  create: (client, body) => create<ServiceProvider>(client, "/service-providers", body).then((created) => created.body),
  update: (client, serverId, body) => patch<ServiceProvider>(client, `/service-providers/${serverId}`, body),
  // Both need `edit` on `service-providers.service-providers`; a deactivation under live work is the API's 409, shown as it words it.
  commands: {
    [DEACTIVATE_PROVIDER]: {
      run: (client, serverId) => command<ServiceProvider>(client, `/service-providers/${serverId}/deactivate`),
      refused: (record) => `${record.name} was not deactivated`,
    },
    [REACTIVATE_PROVIDER]: {
      run: (client, serverId) => command<ServiceProvider>(client, `/service-providers/${serverId}/reactivate`),
      refused: (record) => `${record.name} was not reactivated`,
    },
  },
}

/** The web's sparse access map from the wire's normalised grants. */
export function accessMapOf(grants: readonly Grant[]): RoleAccessMap {
  return Object.fromEntries(grants.map((grant) => [grant.moduleKey, [...grant.actions]])) as RoleAccessMap
}

/** The wire's grants from the web's access map: an entry with no action is no entry. */
export function grantsOf(access: RoleAccessMap): Grant[] {
  return Object.entries(access)
    .filter(([, actions]) => actions.length > 0)
    .map(([moduleKey, actions]) => ({ moduleKey, actions: [...new Set(actions)] }) as Grant)
}

/** A seeded role's web id is its key's, the id the charter defaults are keyed by; a custom role's is the server's. */
export const roleWebIdOf = (role: Pick<Role, "id" | "key">) => (role.key === null ? webIdOf("role", role.id) : `role-${role.key}`)

/** `Role.grants` as a record carries it: one JSON string on `submittedValues`, read back by `grantsOfRecord`. */
export const GRANTS_KEY = "grants"

/** The role adapter's command, by the name the Users & roles pane sends: the whole matrix replaced (#291). */
export const REPLACE_ROLE_GRANTS = "replace-grants"

export function grantsOfRecord(record: Pick<BusinessRecord, "submittedValues">): Grant[] | undefined {
  const raw = typed(record, GRANTS_KEY)
  if (raw === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Grant[]) : undefined
  } catch {
    return undefined
  }
}

/** The role adapter's action that deletes a custom role nothing stands on, answering nothing (`DELETE /roles/:id`). */
export const REMOVE_ROLE = "remove-role"

const roleActions: Readonly<Record<string, RecordAction<unknown>>> = {
  [REMOVE_ROLE]: {
    run: (client, serverId) => remove(client, `/roles/${serverId}`).then(() => null),
    refused: (record) => `${record.name} was not deleted`,
  },
}

/**
 * Deletes a role through the store's `sendAction`, its refusal left to the
 * caller: the API refuses a system role, and a role an account holds or a
 * ticket type's permissions name, each in a sentence the dialog shows. The
 * caller reads the module again once it lands.
 */
export function removeRole(sendAction: SendAction, recordId: string): Promise<ActionOutcome<null>> {
  return sendAction("configure", "access", recordId, REMOVE_ROLE, undefined, { report: false }) as Promise<ActionOutcome<null>>
}

export const roleAdapter: ResourceAdapter<Role> = {
  prefix: "role",
  auditTable: "role",
  owns: ofKind("role", ["Role"]),
  // A role has no status on the wire.
  statuses: undefined,
  list: (client) => listAll<Role>(client, "/roles"),
  toRecord: (role) => {
    // What a person is offered to grant (`offersGrant`): a stored grant on a module not available yet is kept, and not counted.
    const grantCount = role.grants.filter((grant) => offersGrant(grant.moduleKey)).reduce((total, grant) => total + grant.actions.length, 0)
    return {
      id: roleWebIdOf(role),
      name: role.name,
      context: `Role · ${role.scope.toLowerCase()} scope`,
      status: "Active",
      value: `${grantCount} permissions`,
      description: role.description,
      facts: {
        Identity: "Role",
        Type: role.system ? "System" : "Custom",
        Scope: role.scope,
        Projects: role.scope,
        Roles: role.name,
        Permissions: String(grantCount),
      },
      recordKind: "Role",
      submittedValues: {
        name: role.name,
        scope: role.scope,
        description: role.description,
        system: role.system,
        [GRANTS_KEY]: JSON.stringify(role.grants),
      },
    }
  },
  toCreateBody: (record) => {
    const name = typed(record, "name") ?? record.name
    const scope = typed(record, "scope")
    const description = typed(record, "description") ?? record.description
    if (!scope) return refusal("scope", "A role needs a scope")
    if (!description) return refusal("description", "A role needs a description")
    const grants = grantsOfRecord(record)
    return { name, scope, description, ...(grants === undefined ? {} : { grants }) }
  },
  toPatchBody: (before, after) =>
    patchOf(before, after, (record) => ({
      name: typed(record, "name") ?? record.name,
      scope: typed(record, "scope"),
      description: typed(record, "description") ?? record.description,
    })),
  create: (client, body) => create<Role>(client, "/roles", body).then((created) => created.body),
  update: (client, serverId, body) => patch<Role>(client, `/roles/${serverId}`, body),
  commands: {
    // `PUT /roles/:id/grants` (#291): the whole matrix as the panel holds it, one request per save. A system role's is the
    // platform's, which the panel shows read-only (`roleMatrixOf`); the API's 409 says so to any other caller.
    [REPLACE_ROLE_GRANTS]: {
      toBody: (input) => ({ grants: grantsOf(isRoleAccessMap(input.access) ? input.access : {}) }),
      run: (client, serverId, body) => put<Role>(client, `/roles/${serverId}/grants`, body),
      refused: (record) => `${record.name}'s permissions were not saved`,
    },
  },
  actions: roleActions,
}

/** The `projectAccess` option the access form spells, as the record's fact and typed value. */
export const ALL_PROJECTS_ACCESS = "All projects"
export const NO_PROJECT_ACCESS = "No project access"
export const SERVICE_PROVIDER_ACCESS = "Service provider"

function projectAccessLabel(user: User, projectName: (projectId: string) => string): string {
  if (user.serviceProviderId !== null) return SERVICE_PROVIDER_ACCESS
  if (user.allProjects) return ALL_PROJECTS_ACCESS
  if (user.projectIds.length === 0) return NO_PROJECT_ACCESS
  return user.projectIds.map(projectName).join(", ")
}

/**
 * The one way a user record reaches something, as `UserPatch` names it: its
 * service provider, every project, or the projects it was given (none is an
 * empty list). The account's own record and the one Edit hands the store
 * say it the same way, so the two compare.
 */
function userAccessHeld(record: BusinessRecord): { provider: string } | { allProjects: true } | { projects: string[] } {
  const provider = typed(record, "serviceProviderId") ?? record.serviceProviderId
  if (provider !== undefined) return { provider }
  const projects = (typed(record, "projectIds") ?? "").split(",").map((id) => id.trim()).filter((id) => id !== "")
  if (projects.length === 0 && typed(record, "projectAccess") === ALL_PROJECTS_ACCESS) return { allProjects: true }
  return { projects: [...projects].sort() }
}

function userAccessOf(record: BusinessRecord, context: MappingContext): Pick<UserPatch, "allProjects" | "projectIds" | "serviceProviderId"> | LocalRefusal {
  const held = userAccessHeld(record)
  if ("provider" in held) {
    const serviceProviderId = referencedServerId(held.provider, "service-provider", context)
    return serviceProviderId === undefined ? refusal("serviceProviderId", "Not a service provider of this company") : { serviceProviderId }
  }
  if ("allProjects" in held) return { allProjects: true }
  const projectIds = held.projects.map((webId) => context.resolve.serverIdOf(webId))
  if (!projectIds.every((id): id is string => id !== undefined)) return refusal("projectIds", "Pick the projects the user works in, or all of them")
  return { projectIds }
}

/** The user adapter's commands, by the names the Users & roles pane sends (Issue #163). */
export const DEACTIVATE_USER = "deactivate"
export const REACTIVATE_USER = "reactivate"

export const userAdapter: ResourceAdapter<User, UserInvite, UserPatch> = {
  prefix: "user",
  auditTable: "user_account",
  owns: ofKind("user", ["User", "Service provider user"]),
  // A user's status is derived on the wire (`invited`, `active`, `deactivated`) and `UserPatch` has no member for it: it moves through the two commands below, never a patch.
  statuses: undefined,
  list: (client) => listAll<User>(client, "/users"),
  toRecord: (user, context) => {
    const role = context.resolve.byServerId(user.roleId)
    const roleName = role?.name ?? "Role"
    const projectName = (projectId: string) => context.resolve.byServerId(projectId)?.name ?? projectId
    const access = projectAccessLabel(user, projectName)
    const provider = user.serviceProviderId === null ? undefined : context.resolve.byServerId(user.serviceProviderId)
    const projectWebIds = user.projectIds.map((projectId) => context.resolve.byServerId(projectId)?.id ?? projectId)
    return {
      name: user.fullName,
      context: `${provider?.name ?? "Company"} · ${access.toLowerCase()}`,
      status: statusLabel(user.status),
      facts: {
        Identity: user.status === "invited" ? "Invitation pending" : "Login bound",
        Email: user.email,
        Roles: roleName,
        Projects: access,
        ...(provider === undefined ? {} : { "Service provider": provider.name }),
        ...(user.primaryAdministrator ? { "Primary administrator": "Yes" } : {}),
      },
      // A user with Project Access is scoped to those projects by web id. One
      // with every project, none yet, or a provider is company-wide: no
      // project at all, which `isInProjectScope` shows in every scope.
      projectIds: user.allProjects || user.projectIds.length === 0 ? undefined : projectWebIds,
      serviceProviderId: provider?.id,
      recordKind: "User",
      submittedValues: {
        fullName: user.fullName,
        email: user.email,
        role: roleName,
        roleId: role?.id ?? user.roleId,
        projectAccess: access,
        projectIds: projectWebIds.join(", "),
        ...(provider === undefined ? {} : { serviceProvider: provider.name, serviceProviderId: provider.id }),
      },
    }
  },
  toCreateBody: (record, context) => {
    const email = typed(record, "email")
    const fullName = typed(record, "fullName") ?? record.name
    if (!email) return refusal("email", "A user needs an e-mail address")
    const roleWebId = typed(record, "roleId")
    const roleId = roleWebId === undefined ? undefined : context.resolve.serverIdOf(roleWebId)
    if (roleId === undefined) return refusal("roleId", "Pick a role")
    const providerWebId = typed(record, "serviceProviderId") ?? record.serviceProviderId
    if (providerWebId !== undefined) {
      // By the providers module's row, or by the chip a provider's own account names it by where that module is not read (#291 C24).
      const serviceProviderId = referencedServerId(providerWebId, "service-provider", context)
      if (serviceProviderId === undefined) return refusal("serviceProviderId", "Not a service provider of this company")
      return { email, fullName, roleId, serviceProviderId }
    }
    // The projects the form ticked decide before the access label does: the
    // label is presentation, and a project may be called "All projects".
    const tickedIds = typed(record, "projectIds")?.split(",").map((id) => id.trim())
    if (tickedIds === undefined && typed(record, "projectAccess") === ALL_PROJECTS_ACCESS) return { email, fullName, roleId, allProjects: true }
    const webIds = tickedIds ?? record.projectIds ?? []
    // Every project named must be one the store loaded. One it has not is
    // refused, not dropped: the API would take the rest as the whole.
    const projectIds = webIds.map((webId) => context.resolve.serverIdOf(webId))
    if (projectIds.length === 0 || !projectIds.every((id): id is string => id !== undefined)) {
      return refusal("projectIds", "Pick the projects the user works in, or all of them")
    }
    return { email, fullName, roleId, projectIds }
  },
  toPatchBody: (before, after, context) => {
    const named = patchOf<UserPatch>(before, after, (record) => ({
      fullName: typed(record, "fullName") ?? record.name,
      roleId: typed(record, "roleId") === undefined ? undefined : context.resolve.serverIdOf(typed(record, "roleId") as string),
    }))
    // The access goes out whole, and only where it moved: a patch naming none
    // of the three leaves it as it is. Compared by web ids, so a name changed
    // by a role whose projects the store could not resolve still goes out.
    const moved = JSON.stringify(userAccessHeld(before)) !== JSON.stringify(userAccessHeld(after))
    const access = moved ? userAccessOf(after, context) : {}
    if (isLocalRefusal(access)) return access
    const body = { ...named, ...access }
    return Object.keys(body).length === 0 ? null : body
  },
  create: (client, body) => create<User>(client, "/users", body).then((created) => created.body),
  update: (client, serverId, body) => patch<User>(client, `/users/${serverId}`, body),
  // Both need `edit` on `configure.access`; the primary administrator's
  // deactivation is the API's 409, shown as it words it.
  commands: {
    [DEACTIVATE_USER]: {
      run: (client, serverId) => command<User>(client, `/users/${serverId}/deactivate`),
      refused: (record) => `${record.name} was not deactivated`,
    },
    [REACTIVATE_USER]: {
      run: (client, serverId) => command<User>(client, `/users/${serverId}/reactivate`),
      refused: (record) => `${record.name} was not reactivated`,
    },
  },
}

/** Settings › Company & projects: the company row first, then the projects. */
export const organisationModule = {
  ...moduleAt("configure.organization"),
  resources: [companyAdapter, projectAdapter],
  // Settings › Finance & invoicing is these rows' invoice identity and terms: the API reads them under the finance grant too, and takes those fields alone from it.
  alsoViewedUnder: ["configure.finance"],
  // A postal address saved releases the billing run's holds for want of it (apps/api routes/company.ts).
  alsoRereads: ["commercial.events"],
} satisfies ServerModule

/** Service providers, the company's external haulers. */
export const serviceProvidersModule = {
  ...moduleAt("service-providers.service-providers"),
  resources: [serviceProviderAdapter],
} satisfies ServerModule

/** Settings → Users, Roles & Teams: the roles first, so a user's mapping finds its role's name, then the users. */
export const accessModule = {
  ...moduleAt("configure.access"),
  resources: [roleAdapter, userAdapter],
} satisfies ServerModule

/**
 * A Service Provider's team (#291 C24): the accounts of its provider and the
 * roles they may be given, read through `/users` and `/roles` under
 * `service-providers.service-provider-workspace`, which a provider's account
 * alone reads (`providersOnly`). An invite names its provider, as the access
 * module's does. The list keeps the providers' accounts, which is all the
 * API answers a provider.
 */
export const teamUserAdapter: ResourceAdapter<User> = {
  ...userAdapter,
  // The accounts' history is `configure.access`'s, which a provider's role does not read: Settings › Users & roles shows it.
  auditTable: undefined,
  list: (client) => listAll<User>(client, "/users").then((users) => users.filter((user) => user.serviceProviderId !== null)),
  // The team's table, its filter and its grouping read a member's role under `Role`, as a provider's user has always carried it; Settings' table reads `Roles`.
  toRecord: (user, context) => {
    const record = userAdapter.toRecord(user, context)
    return { ...record, facts: { ...record.facts, Role: record.facts.Roles } }
  },
}

/** The roles a team reads beside its members, to name them and to offer them; their history is Settings' too. */
const teamRoleAdapter: ResourceAdapter<Role> = { ...roleAdapter, auditTable: undefined }

/** Service Providers › Service Provider Workspace: the roles first, so a member's mapping finds its role's name, then the members. */
export const teamModule = {
  ...moduleAt("service-providers.service-provider-workspace"),
  resources: [teamRoleAdapter, teamUserAdapter],
  // An office account's `/users` and `/roles` are `configure.access`'s, read by the access module: never twice, and never refused to a role without it.
  providersOnly: true,
} satisfies ServerModule
