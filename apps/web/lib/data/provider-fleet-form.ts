// A Service Provider's own fleet forms (#291 slice 23b): what the vehicle's
// and the driver's forms pick by name from the API's fleet options (`GET
// /fleet/options`), since a provider's role reads neither the company's
// projects nor its master data nor its depots, and what such a create is
// stamped with.
import type { FleetOptions } from "@waste/contracts/fleet"

import type { BusinessFormField, BusinessFormOption, BusinessFormValues, BusinessFormSchema } from "./business-form-types"
import { MASTER_DATA_KIND_DETAILS } from "./master-data-kinds"
import type { ProviderForm } from "@/lib/modules/spec"
import { webIdOf } from "@/lib/records/fields"

export type FleetOptionList = keyof FleetOptions

/** The web prefix each list's ids are spelled under: the one its own module's rows carry, so a form's value is the record's value. */
export const FLEET_OPTION_PREFIX: Readonly<Record<FleetOptionList, string>> = {
  projects: "project",
  vehicleTypes: MASTER_DATA_KIND_DETAILS["vehicle-type"].prefix,
  wasteFractions: MASTER_DATA_KIND_DETAILS["waste-fraction"].prefix,
  depots: "depot",
}

/** One list of the options as a select offers it, by name; nothing while the options are still being read. */
export function fleetOptionsOf(list: FleetOptionList, options: FleetOptions | null): BusinessFormOption[] {
  return (options?.[list] ?? []).map((row) => ({ value: webIdOf(FLEET_OPTION_PREFIX[list], row.id), label: row.name }))
}

/** The depots under each project's web id, for the form's project field (the one its provider form picks from `projects`); nothing without one. */
function depotsByProject(named: ProviderForm["named"], options: FleetOptions | null): Pick<BusinessFormField, "optionsBy"> {
  const projectField = Object.entries(named ?? {}).find(([, list]) => list === "projects")?.[0]
  if (projectField === undefined || options === null) return {}
  const byProject: Record<string, BusinessFormOption[]> = {}
  for (const project of options.projects) byProject[webIdOf(FLEET_OPTION_PREFIX.projects, project.id)] = []
  for (const depot of options.depots) (byProject[webIdOf(FLEET_OPTION_PREFIX.projects, depot.projectId)] ??= []).push({ value: webIdOf(FLEET_OPTION_PREFIX.depots, depot.id), label: depot.name })
  return { optionsBy: { fieldId: projectField, options: byProject } }
}

/** What a picker over the options says when it has nothing to offer. */
export const NO_HELD_PROJECT = "Your service provider holds no award in force today: the office assigns one in Service Providers › Service Areas"

/**
 * The form with its `named` fields picked from the options instead of a
 * module, and its `relations` fields from the module the provider reads.
 * A form whose provider form names neither is the form as it was.
 */
export function withProviderPickers(schema: BusinessFormSchema, providerForm: ProviderForm, options: FleetOptions | null): BusinessFormSchema {
  const { named, relations } = providerForm
  if (named === undefined && relations === undefined) return schema
  return {
    ...schema,
    sections: schema.sections.map((section) => ({
      ...section,
      fields: section.fields.map((field) => {
        const list = named?.[field.id]
        if (list !== undefined) {
          const offered = fleetOptionsOf(list, options)
          // A home depot is one of the row's own project's: the depots follow the project picked in the form.
          if (list === "depots") return { ...field, relation: undefined, options: offered, ...depotsByProject(named, options) }
          // One project held: it is the one, preselected.
          const only = list === "projects" && offered.length === 1 ? { defaultValue: offered[0].value } : {}
          return { ...field, relation: undefined, options: offered, ...only, ...(list === "projects" && options !== null && offered.length === 0 ? { emptyLabel: NO_HELD_PROJECT } : {}) }
        }
        const relation = relations?.[field.id]
        return relation === undefined ? field : { ...field, relation: { ...field.relation, ...relation } }
      }),
    })),
  }
}

/** A provider's create as it is sent: the values its scope answers stamped over the form's — its provider, and the provider form's `stamps`. */
export function withProviderStamps(values: BusinessFormValues, providerForm: ProviderForm | undefined, serviceProviderId: string): BusinessFormValues {
  if (providerForm?.stamps === undefined) return values
  return { ...values, ...providerForm.stamps, serviceProviderId }
}
