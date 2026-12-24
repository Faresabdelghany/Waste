// The body of `GET /me`: who the caller is, as the API resolved it for this
// request (Issue #70). Everything here is what the request path already looked
// up to let the request through, so it costs nothing extra: the account the
// token's `sub` is bound to, the company its `app_metadata.company_id` names,
// the role with its grants normalised (edit, create and delete imply view,
// `@waste/domain/access/grants`), the projects the account works in (every
// project of the company when `allProjects`, else its Project Access rows),
// the Service Provider it belongs to or null, and the active driver profile
// bound to it or null (Issue #150).
//
// Summaries, not resources: a project is its id, its name, and the clock, the
// currency and the calendar (its weekend, and its holiday list with the days
// it rests on, #777) a role that does not view the organisation nor the
// holiday lists reads its rows and previews its schemes on;
// the full Project is `organisation.ts`'s, the full User and Role are
// `access.ts`'s (slices 4 and 5), the full Driver `fleet.ts`'s. The frontend
// reads this once after sign-in to draw the sidebar and the permission gates,
// and to land the person: a provider's account on its workspace, the office on its
// pages. The web refuses an account that could only drive (ADR-0014).
// A change to a grant or a project shows on the next call, since nothing here
// is cached server-side.
import * as z from "zod"

import { Currency, Timezone } from "./codes"
import { Id } from "./ids"
import { HolidayListHoliday } from "./holiday-lists"
import { Grant } from "./permissions"
import { ServiceDays } from "./planning"
import { Label } from "./text"

/** The caller's account. Always `active`: an invited account has no token yet and a deactivated one is refused with 403 before this body. */
const MeUser = z.object({
  id: Id,
  email: z.email(),
  fullName: Label,
  status: z.literal("active"),
  /** Works in every project of the company; `projects` then lists them all. */
  allProjects: z.boolean(),
  /** The one account per company that cannot be deactivated, re-roled or scoped down. */
  primaryAdministrator: z.boolean(),
  /** Runs the platform itself (ADR-0015): sees every company and adds one, through `/platform/companies`. */
  platformOperator: z.boolean(),
})

const MeCompany = z.object({
  id: Id,
  name: Label,
})

/** The caller's role, with the grants the API applies to this request. */
const MeRole = z.object({
  id: Id,
  /** The stable key of a seeded role; null for a custom one. */
  key: z.string().nullable(),
  name: Label,
  scope: Label,
  system: z.boolean(),
  /** Normalised: one entry per module, sorted by key, `view` wherever anything else is granted. */
  grants: z.array(Grant),
})

/** The holiday list a project rests on, with its days, as `GET /holiday-lists` reads them under `configure.calendars`. */
const MeHolidayList = z.object({
  name: Label,
  /** Every day of the list, by day. */
  holidays: z.array(HolidayListHoliday),
})

const MeProject = z.object({
  id: Id,
  name: Label,
  timezone: Timezone,
  currency: Currency,
  /** The days the project rests on, as `Project.weekend`. */
  weekend: ServiceDays,
  /** The holiday list it rests on; null is no list, and then it rests on its weekend only. */
  holidayList: MeHolidayList.nullable(),
})

const MeServiceProvider = z.object({
  id: Id,
  legalName: Label,
})

/** The driver profile the account drives under: its id and nothing more, since the landing reads only whether there is one. */
const MeDriver = z.object({
  id: Id,
})

export const Me = z.object({
  user: MeUser,
  company: MeCompany,
  role: MeRole,
  /** Sorted by name. Empty for a provider user, who reaches Service Areas through the provider instead. */
  projects: z.array(MeProject),
  /** The provider a provider user belongs to; null for a company user. */
  serviceProvider: MeServiceProvider.nullable(),
  /**
   * The active driver profile whose `user_account_id` is this account; null
   * when there is none, or when it is `inactive` or `suspended`. Told for
   * the surfaces that need it; the web signs nobody in or out by it.
   */
  driver: MeDriver.nullable(),
})
export type Me = z.infer<typeof Me>
