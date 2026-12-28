import { moduleAt } from "@/lib/modules/keys"
import type { BusinessFormSchema } from "@/lib/data/business-form-types"
import { DROP_OFF_KIND_OPTIONS } from "@/lib/data/drop-off-points"
import { WAREHOUSE_STATUS_OPTIONS } from "@/lib/data/resources-vocabulary"
import { SERVICE_FREQUENCIES } from "@waste/fixtures/service-frequencies"

const projectRelation = moduleAt("configure.organization")

const propertyRelation = moduleAt("customers.properties")

const sourceOptions = [
  { value: "manual", label: "Entered by an office user" },
  { value: "import-job", label: "Validated import job" },
  { value: "integration", label: "Connected integration" },
] as const

/**
 * Entity-specific contracts for the Properties and Resources tabs.
 *
 * `mode: "create"` means the tab owns creation of the named entity.
 * `mode: "action"` means the primary button must launch the governed domain
 * action described by the schema; it must not append a generic table record.
 *
 * Cross-field validation is stated in section and field descriptions because
 * the shared form contract intentionally keeps its validation vocabulary
 * limited to required, range, relation, and option constraints.
 */
export const customerResourceBusinessFormSchemas: readonly BusinessFormSchema[] = [
  {
    key: "customers.properties",
    mode: "create",
    recordKind: "Property",
    title: "Create property",
    description: "",
    submitLabel: "Create property",
    nameField: "displayName",
    contextFieldIds: ["projectId", "serviceAddress"],
    sections: [
      {
        id: "scope-source",
        title: "Scope and source",
        fields: [
          {
            id: "projectId",
            label: "Operating project",
            type: "select",
            required: true,
            relation: projectRelation,
          },
          {
            id: "source",
            label: "Record source",
            type: "select",
            required: true,
            defaultValue: "manual",
            options: [
              ...sourceOptions,
              { value: "property-registry", label: "Property registry lookup" },
            ],
          },
        ],
      },
      {
        id: "identity-address",
        title: "Property identity and service address",
        fields: [
          {
            id: "displayName",
            label: "Property name",
            type: "text",
            required: true,
            placeholder: "Parkvej 18",
          },
          {
            id: "serviceAddress",
            label: "Service address",
            type: "textarea",
            required: true,
            placeholder: "Street, number, postal code, city, country",
          },
          {
            id: "registryId",
            label: "Property registry identifier",
            type: "text",
            description:
              "Required when the source is a registry; must resolve to the selected project and retain source provenance.",
          },
          {
            id: "buildingIdentifier",
            label: "Building or cadastral identifier",
            type: "text",
          },
          {
            id: "propertyType",
            label: "Property type",
            type: "select",
            required: true,
            options: [
              { value: "residential", label: "Residential" },
              { value: "commercial", label: "Commercial" },
              { value: "public", label: "Public body or institution" },
              { value: "mixed", label: "Mixed use" },
              { value: "other", label: "Other" },
            ],
          },
        ],
      },
      {
        id: "operating-context",
        title: "Operating context",
        fields: [
          {
            id: "specialConditions",
            label: "Special service conditions",
            type: "textarea",
          },
        ],
      },
    ],
  },
  {
    key: "resources.containers",
    mode: "create",
    recordKind: "Container",
    title: "Add container",
    description:
      "Create one physical container in the selected project, and configure its fractions and collection inputs.",
    submitLabel: "Add container",
    nameField: "containerId",
    contextFieldIds: ["projectId", "containerType", "serviceAddress"],
    execution: {
      kind: "create-record",
      resultValue: "Awaiting first measurement",
      reviewBeforeSubmit: true,
      completionMessage:
        "The container was added to the project registry with configuration and audit history preserved.",
    },
    validationRules: [
      {
        type: "date-order",
        startField: "warrantyStart",
        endField: "warrantyEnd",
        allowSame: true,
        message: "Warranty end must be on or after warranty start.",
      },
      {
        type: "different-values",
        firstField: "wasteFraction",
        secondField: "secondaryWasteFraction",
        message: "The additional fraction must differ from the primary fraction.",
      },
    ],
    sections: [
      {
        id: "scope-source",
        title: "Scope and source",
        description:
          "Every container belongs to one project. Company and project access are validated before the record is created.",
        fields: [
          {
            id: "projectId",
            label: "Operating project",
            type: "select",
            required: true,
            relation: projectRelation,
          },
          {
            id: "source",
            label: "Registration source",
            type: "select",
            required: true,
            defaultValue: "manual",
            options: [
              ...sourceOptions,
              { value: "inventory-receipt", label: "Inventory receipt" },
              { value: "mobile-scan", label: "Mobile scan" },
            ],
          },
        ],
      },
      {
        id: "basic",
        title: "Basic configuration",
        description:
          "Container ID is unique inside the project and may follow the company ID template. Barcode is globally unique. RFID is limited to 32 characters and is checked during pairing because legacy data may contain duplicates.",
        fields: [
          {
            id: "containerId",
            label: "Container ID",
            type: "text",
            placeholder: "Leave blank to use the company ID template",
            description:
              "When blank, the project creates the ID from the company template (for example fraction, type, prefix, separator, and sequence).",
          },
          {
            id: "barcode",
            label: "Barcode",
            type: "text",
          },
          {
            id: "rfid",
            label: "RFID",
            type: "text",
            description:
              "Maximum 32 characters. Use the force-pair workflow only after reviewing an existing pairing.",
          },
          {
            id: "serialNumber",
            label: "Serial number",
            type: "text",
          },
          {
            id: "containerType",
            label: "Container type",
            type: "select",
            required: true,
            options: [
              { value: "two-wheel-240", label: "Two-wheel bin · 240 L" },
              { value: "four-wheel-660", label: "Four-wheel bin · 660 L" },
              { value: "four-wheel-1100", label: "Four-wheel bin · 1,100 L" },
              { value: "wastewater-3000", label: "Wastewater tank · 3,000 L" },
            ],
          },
          {
            id: "wasteFraction",
            label: "Primary waste fraction",
            type: "select",
            required: true,
            description:
              "Additional fractions retain their order.",
            options: [
              { value: "residual", label: "Residual" },
              { value: "organic", label: "Organic" },
              { value: "cardboard", label: "Cardboard" },
              { value: "glass", label: "Glass" },
              { value: "mixed", label: "Mixed" },
              { value: "wastewater", label: "Wastewater" },
            ],
          },
          {
            id: "secondaryWasteFraction",
            label: "Additional waste fraction · order 2",
            type: "select",
            description:
              "Optional second ordered fraction. The primary fraction remains order 1.",
            options: [
              { value: "residual", label: "Residual" },
              { value: "organic", label: "Organic" },
              { value: "cardboard", label: "Cardboard" },
              { value: "glass", label: "Glass" },
              { value: "mixed", label: "Mixed" },
              { value: "wastewater", label: "Wastewater" },
            ],
          },
          {
            id: "ownership",
            label: "Ownership",
            type: "select",
            required: true,
            defaultValue: "company",
            options: [
              { value: "company", label: "Company owned" },
              { value: "customer", label: "Customer owned" },
              { value: "unrecorded", label: "Unrecorded" },
            ],
          },
          {
            id: "manufactured",
            label: "Manufactured month",
            type: "date",
          },
          {
            id: "warrantyStart",
            label: "Warranty start",
            type: "date",
          },
          {
            id: "warrantyEnd",
            label: "Warranty end",
            type: "date",
          },
        ],
      },
      {
        id: "location-status",
        title: "Location and manual lifecycle",
        description:
          "New units with no property normally enter In storage, which requires a storage depot.",
        fields: [
          {
            id: "status",
            label: "Manual status",
            type: "select",
            required: true,
            defaultValue: "in_storage",
            options: [
              { value: "defect", label: "Defect" },
              { value: "in_storage", label: "In storage" },
              { value: "in_transit", label: "In transit" },
            ],
          },
          {
            id: "planningAreaId",
            label: "Planning area",
            type: "select",
            relation: moduleAt("configure.areas"),
            description:
              "The operational planning geography this container is serviced in. Route Scheme stop-matching rules resolve containers by this area (issue #19); containers in storage have none.",
          },
          {
            id: "serviceAddress",
            label: "Location or service address",
            type: "textarea",
            required: true,
            placeholder: "Street, number, postal code, city or current transfer location",
            description:
              "Coordinates must resolve inside the company map country. Temporary relocations are created after registration.",
          },
          {
            id: "propertyId",
            label: "Linked property",
            type: "select",
            relation: propertyRelation,
          },
          {
            id: "curbLocation",
            label: "Curb-side location",
            type: "text",
            placeholder: "Courtyard, gate, loading bay, or placement note",
          },
          {
            id: "storageDepotId",
            label: "Storage depot",
            type: "select",
            requiredWhen: { fieldId: "status", equals: "in_storage" },
            relation: moduleAt("resources.warehouses"),
            description:
              "Required for In storage. Saving the depot also appends an inventory-ledger movement.",
          },
        ],
      },
      {
        id: "collection-routing",
        title: "Pickup, calendar, and route",
        description:
          "Static and Dynamic are routable. Disabled containers are excluded. Route selection also validates status, fractions, type, service frequency, and route-scheme membership.",
        fields: [
          {
            id: "pickupMethod",
            label: "Pickup method",
            type: "select",
            required: true,
            defaultValue: "none",
            options: [
              { value: "static", label: "Static" },
              { value: "dynamic", label: "Dynamic" },
              { value: "none", label: "Disabled" },
            ],
          },
          {
            // Field id retained from the retired term for localStorage
            // compatibility (issue #13); options are the typed frequency
            // catalog (issue #20).
            id: "pickupSetting",
            label: "Service frequency",
            type: "select",
            options: SERVICE_FREQUENCIES.map((definition) => ({
              value: definition.id,
              label: definition.name,
            })),
          },
          {
            id: "collectionCalendar",
            label: "Collection calendar",
            type: "select",
            options: [
              { value: "copenhagen-2026", label: "Copenhagen Central 2026" },
              { value: "commercial-2026", label: "Commercial 2026" },
              { value: "glass-2026", label: "Commercial Glass 2026" },
            ],
          },
          {
            id: "routeScheme",
            label: "Route scheme",
            type: "select",
            options: [
              { value: "osterbro-organic-b", label: "Østerbro Organic B" },
              { value: "amager-glass", label: "Amager Glass" },
              { value: "norrebro-mixed", label: "Nørrebro Mixed" },
              { value: "harbor-cardboard", label: "Harbor Cardboard" },
            ],
          },
          {
            id: "vehicle",
            label: "Vehicle",
            type: "select",
            options: [
              { value: "wh-18", label: "WH-18" },
              { value: "wh-24", label: "WH-24" },
              { value: "wh-31", label: "WH-31" },
            ],
            description:
              "When selected, the vehicle must belong to the selected route scheme.",
          },
          {
            id: "prioritizeAtStart",
            label: "Prioritize at route start",
            type: "checkbox",
            defaultValue: false,
          },
        ],
      },
      {
        id: "other",
        title: "Descriptions and custom fields",
        fields: [
          {
            id: "description",
            label: "Description",
            type: "textarea",
            placeholder: "Physical markings, access context, or service notes",
          },
          {
            id: "driverDescription",
            label: "Driver description",
            type: "textarea",
            placeholder: "Placement instructions visible during collection",
          },
          {
            id: "externalReference",
            label: "External reference",
            type: "text",
            description:
              "Stored as project-defined metadata and included in export and omnisearch.",
          },
        ],
      },
    ],
  },
  {
    key: "resources.inventory",
    mode: "action",
    recordKind: "Stock Movement",
    title: "Record stock movement",
    description: "",
    submitLabel: "Record movement",
    contextFieldIds: ["projectId", "movementType", "stockItemId"],
    sections: [
      {
        id: "scope-source",
        title: "Scope and source",
        fields: [
          {
            id: "projectId",
            label: "Operating project",
            type: "select",
            required: true,
            relation: projectRelation,
          },
          {
            id: "source",
            label: "Movement source",
            type: "select",
            required: true,
            defaultValue: "manual",
            options: [
              { value: "manual", label: "Warehouse user" },
              { value: "route-outcome", label: "Route outcome" },
              { value: "ticket-action", label: "Ticket action" },
              { value: "import-job", label: "Validated import job" },
              { value: "integration", label: "Connected integration" },
            ],
          },
          {
            id: "performedBy",
            label: "Performed by",
            type: "text",
            required: true,
          },
          {
            id: "occurredAt",
            label: "Movement time",
            type: "datetime",
            required: true,
          },
        ],
      },
      {
        id: "movement",
        title: "Movement",
        fields: [
          {
            id: "movementType",
            label: "Movement type",
            type: "select",
            required: true,
            options: [
              { value: "receipt", label: "Receive" },
              { value: "issue", label: "Issue or deliver" },
              { value: "return", label: "Return" },
              { value: "transfer", label: "Transfer" },
              { value: "adjustment", label: "Adjustment" },
              { value: "reservation-release", label: "Release reservation" },
              { value: "decommission", label: "Decommission" },
            ],
          },
          {
            id: "stockItemId",
            label: "Stock item",
            type: "select",
            required: true,
            relation: moduleAt("resources.inventory"),
          },
          {
            id: "quantity",
            label: "Quantity",
            type: "number",
            required: true,
            min: 0.001,
          },
          {
            id: "unit",
            label: "Unit",
            type: "select",
            required: true,
            options: [
              { value: "piece", label: "Piece" },
              { value: "kg", label: "Kilogram" },
              { value: "litre", label: "Litre" },
              { value: "pack", label: "Pack" },
            ],
          },
          {
            id: "originWarehouseId",
            label: "Origin warehouse",
            type: "select",
            relation: moduleAt("resources.warehouses"),
          },
          {
            id: "destinationWarehouseId",
            label: "Destination warehouse",
            type: "select",
            relation: moduleAt("resources.warehouses"),
          },
          {
            id: "individualAssetId",
            label: "Individually tracked asset",
            type: "select",
            relation: moduleAt("resources.containers"),
          },
        ],
      },
      {
        id: "business-context",
        title: "Business context and evidence",
        fields: [
          {
            id: "reservationReference",
            label: "Reservation reference",
            type: "text",
          },
          {
            id: "routeId",
            label: "Related route",
            type: "select",
            relation: moduleAt("route-studio.routes"),
          },
          {
            id: "ticketId",
            label: "Related ticket",
            type: "select",
            relation: moduleAt("operate.tickets"),
          },
        ],
      },
    ],
  },
  {
    key: "resources.warehouses",
    mode: "create",
    recordKind: "Warehouse",
    title: "Create warehouse",
    description:
      "Create a stock location with operating settings. A Warehouse controls inventory and remains separate from a Depot even when they share an address.",
    submitLabel: "Create warehouse",
    nameField: "name",
    contextFieldIds: ["projectId", "code", "address"],
    sections: [
      {
        id: "scope-source",
        title: "Scope, source, and effective period",
        description:
          "Project and effective start are required. Closing a Warehouse later requires zero or explicitly transferred stock and preserves its ledger.",
        fields: [
          {
            id: "projectId",
            label: "Operating project",
            type: "select",
            required: true,
            relation: projectRelation,
          },
          {
            id: "source",
            label: "Record source",
            type: "select",
            required: true,
            defaultValue: "manual",
            options: sourceOptions,
          },
          {
            id: "effectiveFrom",
            label: "Effective from",
            type: "date",
          },
        ],
      },
      {
        id: "identity-location",
        title: "Identity and location",
        description:
          "Required validation: warehouse code must be unique in the company and the address must resolve inside the selected project.",
        fields: [
          {
            id: "name",
            label: "Warehouse name",
            type: "text",
            required: true,
          },
          {
            id: "code",
            label: "Warehouse code",
            type: "text",
            required: true,
          },
          {
            id: "status",
            label: "Initial state",
            type: "select",
            required: true,
            defaultValue: "draft",
            // The wire's four (#180), so a warehouse in any of them opens in the edit dialog.
            options: WAREHOUSE_STATUS_OPTIONS,
          },
          {
            id: "address",
            label: "Address",
            type: "textarea",
            required: true,
          },
          {
            id: "latitude",
            label: "Latitude",
            type: "number",
            min: -90,
            max: 90,
          },
          {
            id: "longitude",
            label: "Longitude",
            type: "number",
            min: -180,
            max: 180,
          },
        ],
      },
      {
        id: "operating-settings",
        title: "Operating settings",
        fields: [
          {
            id: "zones",
            label: "Storage zones or aisles",
            type: "textarea",
            placeholder: "A–F, returns, quarantine, serialized assets",
          },
          {
            id: "allowFungibleStock",
            label: "Allow quantity-managed stock",
            type: "checkbox",
            defaultValue: true,
          },
          {
            id: "allowIndividualUnits",
            label: "Allow individually tracked units",
            type: "checkbox",
            defaultValue: true,
          },
          {
            id: "scanRequired",
            label: "Require scan for serialized movements",
            type: "checkbox",
            defaultValue: true,
          },
          {
            id: "colocatedDepotId",
            label: "Colocated depot",
            type: "select",
            description:
              "Optional physical relationship only; it does not merge the Warehouse ledger with Fleet operations.",
            relation: moduleAt("resources.depots"),
          },
        ],
      },
    ],
  },
  {
    key: "resources.depots",
    mode: "create",
    recordKind: "Depot or Unloading Station",
    title: "Create depot or unloading station",
    description:
      "Create an effective operational location. The current mixed tab is transitional: Depot belongs to Fleet planning, while Unloading Station belongs to route master data.",
    submitLabel: "Create draft location",
    nameField: "name",
    contextFieldIds: ["projectId", "locationType", "ownership"],
    sections: [
      {
        id: "scope-source",
        title: "Scope, source, and effective period",
        fields: [
          {
            id: "projectId",
            label: "Operating project",
            type: "select",
            required: true,
            relation: projectRelation,
          },
          {
            // The projects an unloading station serves (#759): none is every
            // project of the company, as a station shared by every project is.
            id: "servedProjectIds",
            label: "Serves projects",
            type: "multiselect",
            description: "The projects whose routes may unload here; none means every project.",
            relation: projectRelation,
          },
          {
            id: "source",
            label: "Record source",
            type: "select",
            required: true,
            defaultValue: "manual",
            options: sourceOptions,
          },
          {
            id: "effectiveFrom",
            label: "Effective from",
            type: "date",
          },
          {
            id: "effectiveTo",
            label: "Effective to",
            type: "date",
            description: "Optional; historic Route destinations remain unchanged.",
          },
        ],
      },
      {
        id: "identity-location",
        title: "Identity and location",
        description:
          "Required validation: code must be unique in the company, coordinates must be valid, and the location must resolve inside or explicitly outside the project boundary.",
        fields: [
          {
            id: "locationType",
            label: "Location type",
            type: "select",
            required: true,
            options: [
              { value: "depot", label: "Vehicle and driver depot" },
              { value: "unloading", label: "Unloading or disposal station" },
            ],
          },
          {
            id: "name",
            label: "Location name",
            type: "text",
            required: true,
          },
          {
            id: "code",
            label: "Location code",
            type: "text",
            required: true,
          },
          {
            id: "address",
            label: "Address",
            type: "textarea",
            required: true,
          },
          {
            id: "latitude",
            label: "Latitude",
            type: "number",
            required: true,
            min: -90,
            max: 90,
          },
          {
            id: "longitude",
            label: "Longitude",
            type: "number",
            required: true,
            min: -180,
            max: 180,
          },
        ],
      },
      {
        id: "ownership-operation",
        title: "Ownership and operation",
        description:
          "Owning service provider is required when Ownership is Service provider owned. An unloading station requires accepted fractions and operating hours; a Depot requires route-resource capacity.",
        fields: [
          {
            id: "ownership",
            label: "Ownership",
            type: "select",
            required: true,
            options: [
              { value: "company", label: "Company owned" },
              { value: "service-provider", label: "Service provider owned" },
              { value: "external", label: "External facility" },
            ],
          },
          {
            id: "serviceProviderId",
            label: "Owning service provider",
            type: "select",
            relation: moduleAt("service-providers.service-providers"),
          },
          {
            id: "operatingHours",
            label: "Operating hours",
            type: "text",
            placeholder: "05:00–22:00",
            format: "hours",
            description: "Opening and closing as HH:MM–HH:MM, or none.",
          },
          {
            // The master module's waste fractions by id (#180): what the
            // station accepts, replaced whole on the API.
            id: "acceptedFractionIds",
            label: "Accepted waste fractions",
            type: "multiselect",
            description:
              "Required for an Unloading Station; route assignment validates compatibility.",
            relation: moduleAt("configure.master"),
          },
          {
            id: "vehicleCapacity",
            label: "Vehicle capacity",
            type: "number",
            min: 0,
            unit: "vehicles",
            description: "Applicable to a Depot.",
          },
          {
            id: "weighbridgeAvailable",
            label: "Weighbridge available",
            type: "checkbox",
            defaultValue: false,
          },
          {
            id: "transferStation",
            label: "Transfer station",
            type: "checkbox",
            defaultValue: false,
            description: "Applicable to an Unloading Station that holds what is tipped there and sends it on in outbound loads.",
          },
          {
            id: "linkedWarehouseId",
            label: "Colocated warehouse",
            type: "select",
            description:
              "Physical relationship only; stock and route-resource ledgers remain separate.",
            relation: moduleAt("resources.warehouses"),
          },
        ],
      },
    ],
  },
  {
    // The Drop-off Points (#293 M3c): a project's recycling centres and bring
    // banks, on the API. The weekly hours and the exceptions are typed as text
    // and read by lib/data/drop-off-points.ts in the domain's words.
    key: "resources.drop-off-points",
    mode: "create",
    recordKind: "Drop-off Point",
    title: "New drop-off point",
    description: "A place residents bring waste to themselves: a staffed recycling centre or a bring bank on a street.",
    submitLabel: "Create drop-off point",
    nameField: "name",
    contextFieldIds: ["projectId", "kind"],
    sections: [
      {
        id: "identity-location",
        title: "Identity and location",
        fields: [
          { id: "projectId", label: "Project", type: "select", required: true, relation: projectRelation },
          {
            id: "kind",
            label: "Kind",
            type: "select",
            required: true,
            defaultValue: "recycling-centre",
            options: DROP_OFF_KIND_OPTIONS,
          },
          { id: "name", label: "Name", type: "text", required: true },
          { id: "code", label: "Code", type: "text", required: true, description: "The reference a person quotes, such as GS-AMAGER. Set once." },
          {
            id: "status",
            label: "Status",
            type: "select",
            required: true,
            defaultValue: "draft",
            options: [
              { value: "draft", label: "Draft — the office's alone" },
              { value: "active", label: "Active" },
              { value: "closed", label: "Closed" },
            ],
          },
          { id: "address", label: "Address", type: "textarea", required: true },
          { id: "latitude", label: "Latitude", type: "number", required: true, min: -90, max: 90 },
          { id: "longitude", label: "Longitude", type: "number", required: true, min: -180, max: 180 },
        ],
      },
      {
        id: "what-and-when",
        title: "What it takes and when it is open",
        fields: [
          {
            id: "acceptedFractionIds",
            label: "Takes",
            type: "multiselect",
            description: "The fractions a resident may hand in here.",
            relation: moduleAt("configure.master"),
          },
          { id: "openAlways", label: "Open always", type: "checkbox", description: "A bring bank on a street: no hours to keep." },
          {
            id: "weeklyHours",
            label: "Weekly hours",
            type: "textarea",
            placeholder: "Mon–Fri 10:00–18:00\nSat 09:00–12:00, 13:00–17:00",
            description: "A line a day or a run of days, then its windows on the project's clock. Several windows a day are allowed, never overlapping.",
          },
          { id: "closedOnHolidays", label: "Closed on the project's holidays", type: "checkbox" },
          {
            id: "openingExceptions",
            label: "Exceptions",
            type: "textarea",
            placeholder: "2026-12-24 09:00–12:00 Christmas Eve\n2026-12-25 closed Christmas Day",
            description: "A line a date: closed or its hours, then a note. An exception wins over the week and the holidays; a day gone by is dropped when you save.",
          },
          { id: "notes", label: "Office notes", type: "textarea" },
        ],
      },
    ],
  },
]
