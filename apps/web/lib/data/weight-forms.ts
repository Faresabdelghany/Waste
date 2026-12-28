// Weight Control's forms on the Pilot (Issue #186, slice 11 of #81, for #148):
// the office's capture of an unload and the three weight reviews, for the
// command surface (components/waste/commands/weight-surfaces.tsx). Every field
// id is a key the adapter reads (lib/api/records/weights.ts);
// lib/data/__tests__/weight-forms.test.ts holds the two together through the
// adapter itself.
import { UNLOAD_REFUSAL_REASONS } from "@waste/domain/execution/vocabulary"

import { DEPOTS_MODULE } from "./allocations"
import type { BusinessFormField, BusinessFormSchema, BusinessFormValues } from "./business-form-types"
import type { BusinessRecord } from "./business-modules"
import { mintedRecord } from "./containers"
import { blankNone } from "./form-values"
import { MASTER_DATA_MODULE } from "./master-data"
import { REVIEW_LABELS, UNLOAD_RECORD_KIND, type WeightReviewCommand } from "./provider-records"
import { ROUTES_MODULE } from "./routes"
import { REFUSAL_LABELS } from "./unload-refusals"

const review = (title: string, description: string, submitLabel: string, fields: readonly BusinessFormField[]): BusinessFormSchema => ({
  key: "route-studio.weights",
  mode: "action",
  recordKind: "Weight review",
  title,
  description,
  submitLabel,
  sections: [{ id: "review", title, fields }],
  execution: { kind: "append-event", completionMessage: `${title} recorded.` },
})

/** Record unload (O9 of #290): the office's capture of a weighbridge ticket the device did not record, on a route that ran, with the station's refusal where it turned the load away. */
export const UNLOAD_FORM: BusinessFormSchema = {
  key: "route-studio.weights",
  mode: "create",
  recordKind: UNLOAD_RECORD_KIND,
  title: "Record unload",
  description: "A weighbridge ticket the truck's device did not record: a forgotten one, or one that came by post. A load the station took is of a fraction it takes; one it turned away may be of any, with why.",
  submitLabel: "Record unload",
  sections: [
    {
      id: "where",
      title: "Where and when",
      fields: [
        { id: "routeId", label: "Route", type: "select", required: true, relation: ROUTES_MODULE, description: "A route that ran: active or completed." },
        { id: "unloadingStationId", label: "Unloading station", type: "select", required: true, relation: DEPOTS_MODULE, description: "Any station that serves the route's project, not only the route's own; a load it took is of a fraction it takes." },
        { id: "wasteFractionId", label: "Waste fraction", type: "select", required: true, relation: MASTER_DATA_MODULE },
        { id: "occurredAt", label: "Tipped at", type: "datetime", required: true, description: "On the route's project's clock." },
      ],
    },
    {
      id: "ticket",
      title: "The weighbridge's ticket",
      fields: [
        { id: "netKg", label: "Net (kg)", type: "number", required: true, min: 1 },
        { id: "grossKg", label: "Gross (kg)", type: "number", min: 1, description: "With the tare, or neither; net is gross less tare." },
        { id: "tareKg", label: "Tare (kg)", type: "number", min: 1 },
        { id: "weighbridgeTicket", label: "Weighbridge ticket", type: "text" },
        { id: "note", label: "Note", type: "textarea" },
      ],
    },
    {
      id: "refusal",
      title: "Refused by the station",
      description: "Leave this blank for a load the station took.",
      fields: [
        { id: "refusalReason", label: "Why it was refused", type: "select", options: UNLOAD_REFUSAL_REASONS.map((value) => ({ value, label: REFUSAL_LABELS[value] })) },
        { id: "refusalNote", label: "In the station's words", type: "textarea", requiredWhen: { fieldId: "refusalReason", equals: "other" } },
      ],
    },
  ],
  execution: { kind: "create-record", completionMessage: "The unload was recorded." },
}

/** An unload the form made, minted for the session: the desk's queue until it is reviewed. */
export function createUnloadRecord(values: BusinessFormValues, now: number): BusinessRecord {
  return mintedRecord({ id: `weights-unload-${now}`, name: "Unload", status: REVIEW_LABELS.captured, recordKind: UNLOAD_RECORD_KIND, values: blankNone(values) })
}

export const WEIGHT_REVIEW_FORMS: Readonly<Record<WeightReviewCommand, BusinessFormSchema>> = {
  approve: review("Approve weight", "The weight is right as recorded.", "Approve", [{ id: "note", label: "Note", type: "textarea" }]),
  reject: review("Reject weight", "The weight cannot be used: say why.", "Reject", [{ id: "note", label: "Why", type: "textarea", required: true }]),
  correct: review("Correct weight", "The right weights, recorded as a new unload beside this one.", "Correct", [
    { id: "netKg", label: "Net (kg)", type: "number", required: true, min: 1 },
    { id: "grossKg", label: "Gross (kg)", type: "number", min: 1, description: "With the tare, or neither; net is gross less tare." },
    { id: "tareKg", label: "Tare (kg)", type: "number", min: 1 },
    { id: "weighbridgeTicket", label: "Weighbridge ticket", type: "text" },
    { id: "note", label: "What was wrong", type: "textarea", required: true },
  ]),
}
