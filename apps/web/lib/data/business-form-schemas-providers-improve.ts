import { moduleAt } from "@/lib/modules/keys"
import type { BusinessFormSchema } from "@/lib/data/business-form-types"

/**
 * Service Providers and Improve creation contracts.
 *
 * A schema in `disabled` mode is intentional: the module contains generated
 * records or several unlike domain workflows, so the generic create dialog
 * must hand off to the named wizard/action instead of inventing a weak record.
 * Its sections still document the fields and integrity rules required by that
 * domain workflow.
 */
export const providerImproveBusinessFormSchemas = [
  {
    key: "service-providers.service-providers",
    mode: "create",
    recordKind: "Service provider company",
    title: "Add service provider",
    description:
      "Create a service provider company and its initial operating relationship. Service area awards, protected changes, access, and vehicle links remain separate governed records.",
    submitLabel: "Add service provider",
    nameField: "legalName",
    contextFieldIds: ["registrationNumber", "projectId", "relationshipStart"],
    sections: [
      {
        id: "company",
        title: "Company identity",
        description:
          "Validation: legal name and registration number are required; registration number is unique per legal entity and country.",
        fields: [
          {
            id: "legalName",
            label: "Legal company name",
            type: "text",
            required: true,
          },
          {
            id: "registrationNumber",
            label: "Registration number",
            type: "text",
            required: true,
            placeholder: "CVR or local company number",
          },
          {
            id: "country",
            label: "Country",
            type: "text",
            required: true,
            defaultValue: "Denmark",
          },
          {
            id: "contactName",
            label: "Primary contact",
            type: "text",
            required: true,
          },
          {
            id: "contactEmail",
            label: "Contact email",
            type: "text",
            required: true,
            description: "Must be a valid email address.",
          },
        ],
      },
      {
        id: "operating-scope",
        title: "Initial operating scope",
        description:
          "Relationship: a service provider relationship is explicit for each project. This does not award work; an effective-dated service area record must be approved separately.",
        fields: [
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "relationshipStart",
            label: "Relationship starts",
            type: "date",
            required: true,
          },
          {
            id: "relationshipEnd",
            label: "Relationship ends",
            type: "date",
            description: "Optional; must follow Relationship starts.",
          },
          {
            id: "serviceAreaId",
            label: "Proposed service area",
            type: "select",
            relation: moduleAt("service-providers.service-areas"),
            description:
              "Optional relationship only. Award dates and approval are completed in the Create service area action.",
          },
          {
            id: "documentsComplete",
            label: "Required documents verified",
            type: "checkbox",
            defaultValue: false,
            description:
              "A service provider can remain Draft without verification but cannot receive an Active area award.",
          },
        ],
      },
    ],
  },
  {
    key: "service-providers.service-areas",
    mode: "create",
    recordKind: "Service area",
    title: "Create service area",
    description: "Award a geographic and time-bounded service scope to a service provider.",
    submitLabel: "Create service area",
    nameField: "areaName",
    contextFieldIds: ["areaCode", "serviceProviderId", "projectId", "validFrom", "validTo"],
    sections: [
      {
        id: "identity",
        title: "Service area",
        fields: [
          {
            id: "areaName",
            label: "Service area name",
            type: "text",
            required: true,
          },
          {
            id: "areaCode",
            label: "Area code",
            type: "text",
            required: true,
          },
          {
            id: "serviceProviderId",
            label: "Service provider",
            type: "select",
            required: true,
            relation: moduleAt("service-providers.service-providers"),
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
        ],
      },
      {
        id: "scope",
        title: "Scope and period",
        fields: [
          {
            id: "boundary",
            label: "Geographic boundary",
            type: "textarea",
            required: true,
          },
          {
            id: "serviceResponsibilities",
            label: "Service responsibilities",
            type: "multiselect",
            required: true,
            options: [
              { value: "residual-waste-collection", label: "Residual waste collection" },
              { value: "organic-waste-collection", label: "Organic waste collection" },
              { value: "paper-collection", label: "Paper collection" },
              { value: "cardboard-collection", label: "Cardboard collection" },
              { value: "glass-collection", label: "Glass collection" },
              { value: "plastic-collection", label: "Plastic collection" },
              { value: "bulky-waste-collection", label: "Bulky waste collection" },
              { value: "container-maintenance", label: "Container maintenance" },
              { value: "container-washing", label: "Container washing" },
            ],
          },
          {
            // Deliberate cross-domain reference (issue #12): a Service area's
            // geographic scope is a set of operator-owned Planning Areas; the
            // service provider domain has no zone concept of its own.
            id: "zoneIds",
            label: "Planning areas",
            type: "multiselect",
            relation: moduleAt("configure.areas"),
          },
          {
            id: "validFrom",
            label: "Starts",
            type: "date",
            required: true,
          },
          {
            id: "validTo",
            label: "Ends",
            type: "date",
            required: true,
          },
        ],
      },
    ],
  },
  {
    key: "service-providers.activities",
    mode: "disabled",
    recordKind: "Service provider activity",
    title: "Activities come from operational workflows",
    description:
      "Route assignments, proposals, compliance follow-ups, and coordination entries appear here from their owning workflows.",
    submitLabel: "Open service provider",
    sections: [],
  },
  {
    key: "service-providers.service-provider-workspace",
    mode: "create",
    recordKind: "Service provider user",
    title: "Add user",
    description: "Add a user with access limited to the selected service provider.",
    submitLabel: "Add user",
    contextFieldIds: ["serviceProviderId", "projectId", "serviceAreaId", "role"],
    sections: [
      {
        id: "restricted-user-invite",
        title: "User access",
        fields: [
          {
            id: "serviceProviderId",
            label: "Service provider",
            type: "select",
            required: true,
            relation: moduleAt("service-providers.service-providers"),
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "serviceAreaId",
            label: "Allowed service area",
            type: "select",
            required: true,
            relation: moduleAt("service-providers.service-areas"),
          },
          {
            id: "firstName",
            label: "First name",
            type: "text",
            required: true,
          },
          {
            id: "lastName",
            label: "Last name",
            type: "text",
            required: true,
          },
          {
            id: "phone",
            label: "Phone number",
            type: "text",
            placeholder: "+45 12 34 56 78",
          },
          {
            id: "email",
            label: "Email",
            type: "email",
            required: true,
          },
          {
            id: "role",
            label: "Role",
            type: "select",
            required: true,
            options: [
              { value: "manager", label: "Service provider manager" },
              { value: "foreman", label: "Foreman" },
              { value: "driver", label: "Driver" },
              { value: "viewer", label: "Read-only viewer" },
            ],
          },
          {
            id: "invitedBy",
            label: "Invited by",
            type: "text",
            required: true,
          },
        ],
      },
    ],
  },
  {
    key: "improve.intelligence",
    mode: "disabled",
    recordKind: "Ask, monitor, insight, report, or trust record",
    title: "Choose an Intelligence workflow",
    description:
      "Ask, Monitor, Report, and Trust are distinct governed workflows. Insights are generated evidence records; reports and monitors have their own schedules, recipients, metrics, and permissions.",
    submitLabel: "Choose workflow",
    disabledReason:
      "Generic creation is disabled. Use Ask a question, Create monitor, Create report, or Define metric; generated insights cannot be manually invented.",
    contextFieldIds: ["projectId", "metricId", "analysisFrom", "analysisTo"],
    sections: [
      {
        id: "ask",
        title: "Ask a governed question",
        description:
          "Validation: project/data scope, period, grain, and metric are explicit. Missing values remain missing, not zero; incompatible aggregations are rejected. Asking cannot mutate business data.",
        fields: [
          {
            id: "question",
            label: "Question",
            type: "textarea",
            required: true,
            placeholder: "Why did completed routes fall last week?",
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "metricId",
            label: "Governed metric",
            type: "text",
            required: true,
          },
          {
            id: "analysisFrom",
            label: "From",
            type: "date",
            required: true,
          },
          {
            id: "analysisTo",
            label: "To",
            type: "date",
            required: true,
          },
          {
            id: "comparison",
            label: "Comparison",
            type: "select",
            options: [
              { value: "none", label: "No comparison" },
              { value: "previous-period", label: "Previous period" },
              { value: "previous-year", label: "Previous year" },
              { value: "target", label: "Target" },
            ],
          },
        ],
      },
      {
        id: "monitor",
        title: "Monitor definition",
        description:
          "Relationship: monitor uses a governed metric and scoped audience. Validation: condition, evaluation window, freshness tolerance, and channel are required.",
        fields: [
          {
            id: "monitorName",
            label: "Monitor name",
            type: "text",
            required: true,
          },
          {
            id: "condition",
            label: "Alert condition",
            type: "textarea",
            required: true,
          },
          {
            id: "evaluationWindow",
            label: "Evaluation window",
            type: "select",
            required: true,
            options: [
              { value: "hourly", label: "Hourly" },
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
            ],
          },
          {
            id: "freshnessToleranceHours",
            label: "Maximum source age",
            type: "number",
            required: true,
            min: 1,
            unit: "hours",
          },
          {
            id: "recipientRoles",
            label: "Recipient roles",
            type: "text",
            required: true,
          },
        ],
      },
      {
        id: "report",
        title: "Report definition",
        description:
          "Validation: report type, period, metrics, audience, access classification, format, and delivery destination are explicit. Email delivery cannot expose data beyond recipient project permissions.",
        fields: [
          {
            id: "reportName",
            label: "Report name",
            type: "text",
            required: true,
          },
          {
            id: "reportType",
            label: "Report type",
            type: "select",
            required: true,
            options: [
              { value: "management", label: "Management report" },
              { value: "regulatory", label: "Regulatory report" },
              { value: "data-extract", label: "Data extract" },
              { value: "digest", label: "Operational digest" },
            ],
          },
          {
            id: "metricSelection",
            label: "Metric IDs",
            type: "textarea",
            required: true,
          },
          {
            id: "reportSchedule",
            label: "Schedule",
            type: "select",
            options: [
              { value: "manual", label: "Manual only" },
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
            ],
          },
          {
            id: "deliveryDestination",
            label: "Delivery destination",
            type: "text",
            description: "Required for a scheduled report.",
          },
        ],
      },
      {
        id: "trust",
        title: "Trust and insight evidence",
        description:
          "Every insight/report exposes metric definition and version, source lineage, freshness, limits, scope, and feedback. Privacy thresholds apply to cohorts.",
        fields: [
          {
            id: "metricDefinitionVersion",
            label: "Metric definition version",
            type: "text",
            required: true,
          },
          {
            id: "sourceLineage",
            label: "Source lineage",
            type: "textarea",
            required: true,
          },
          {
            id: "knownLimitations",
            label: "Known limitations",
            type: "textarea",
            required: true,
          },
        ],
      },
    ],
  },
  {
    key: "improve.autopilot",
    mode: "create",
    recordKind: "Automation flow version",
    title: "Create automation flow",
    description:
      "Create a versioned flow that can generate suggestions, simulations, approvals, registered actions, executions, and impact records. A suggestion never applies a change by itself.",
    submitLabel: "Create draft flow",
    nameField: "flowName",
    contextFieldIds: ["projectId", "triggerType", "riskLevel", "validFrom"],
    sections: [
      {
        id: "identity-scope",
        title: "Identity and scope",
        description:
          "Validation: flow code is unique, project scope is explicit, and a new revision creates a version rather than overwriting history.",
        fields: [
          {
            id: "flowName",
            label: "Flow name",
            type: "text",
            required: true,
          },
          {
            id: "flowCode",
            label: "Flow code",
            type: "text",
            required: true,
            placeholder: "MISSED-COLLECTION-RECOVERY",
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "validFrom",
            label: "Effective from",
            type: "date",
            required: true,
          },
          {
            id: "changeReason",
            label: "Version reason",
            type: "textarea",
            required: true,
          },
        ],
      },
      {
        id: "trigger-suggestion",
        title: "Trigger and suggestion",
        description:
          "Validation: trigger source, condition, evaluation window, and evidence payload are explicit. The first output is a suggestion with reasons and expected impact.",
        fields: [
          {
            id: "triggerType",
            label: "Trigger",
            type: "select",
            required: true,
            options: [
              { value: "event", label: "Business event" },
              { value: "schedule", label: "Schedule" },
              { value: "monitor", label: "Intelligence monitor" },
              { value: "manual", label: "Manual evaluation" },
            ],
          },
          {
            id: "triggerSource",
            label: "Trigger source",
            type: "text",
            required: true,
          },
          {
            id: "condition",
            label: "Condition",
            type: "textarea",
            required: true,
          },
          {
            id: "suggestionTemplate",
            label: "Suggestion and explanation template",
            type: "textarea",
            required: true,
          },
          {
            id: "expectedImpactMetric",
            label: "Expected-impact metric",
            type: "text",
            required: true,
          },
        ],
      },
      {
        id: "action-governance",
        title: "Action and governance",
        description:
          "Relationship: action must exist in the approved action registry. High-risk actions require approval. Simulation assumptions and shadow-mode period are recorded before activation.",
        fields: [
          {
            id: "registeredAction",
            label: "Registered action",
            type: "text",
            required: true,
            description: "Must resolve to an enabled, typed action contract.",
          },
          {
            id: "riskLevel",
            label: "Risk level",
            type: "select",
            required: true,
            options: [
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "critical", label: "Critical" },
            ],
          },
          {
            id: "approvalGate",
            label: "Approval gate",
            type: "select",
            required: true,
            options: [
              { value: "none", label: "No approval" },
              { value: "single", label: "One approver" },
              { value: "dual", label: "Two approvers" },
            ],
            description: "High and Critical risk cannot use No approval.",
          },
          {
            id: "simulationPeriodDays",
            label: "Replay period",
            type: "number",
            required: true,
            min: 1,
            unit: "days",
          },
          {
            id: "simulationAssumptions",
            label: "Simulation assumptions",
            type: "textarea",
            required: true,
          },
          {
            id: "shadowMode",
            label: "Start in shadow mode",
            type: "checkbox",
            defaultValue: true,
          },
        ],
      },
    ],
  },
  {
    key: "improve.imports",
    mode: "disabled",
    recordKind: "Import or export job",
    title: "Choose import or export",
    description:
      "Imports and exports are unlike job workflows. Settings owns credentials and mappings; Job Center owns uploaded/source files, validation, run results, row errors, retries, and downloadable outputs.",
    submitLabel: "Choose job type",
    disabledReason:
      "Generic creation is disabled. Start an Import wizard or Export wizard so data type, mapping version, permissions, validation, destination, and retry behavior are explicit.",
    contextFieldIds: ["projectId", "jobType", "dataType", "mappingId"],
    sections: [
      {
        id: "import-job",
        title: "Import job",
        description:
          "Validation: project, data type, source file, configured mapping version, and write permission are required. Preflight reports exact valid, invalid, skipped, and duplicate rows before commit.",
        fields: [
          {
            id: "jobType",
            label: "Job type",
            type: "select",
            required: true,
            options: [
              { value: "import", label: "Import" },
              { value: "export", label: "Export" },
            ],
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "dataType",
            label: "Data type",
            type: "select",
            required: true,
            options: [
              { value: "properties", label: "Properties" },
              { value: "assets", label: "Containers and assets" },
              { value: "routes", label: "Routes and plans" },
              { value: "weights", label: "Weights" },
            ],
          },
          {
            id: "sourceFile",
            label: "Source file",
            type: "text",
            required: true,
            description: "Reference to the uploaded file; original is retained for audit.",
          },
          {
            id: "mappingId",
            label: "Configured mapping",
            type: "select",
            required: true,
            relation: moduleAt("configure.integrations"),
          },
          {
            id: "partialCommit",
            label: "Commit valid rows when other rows fail",
            type: "checkbox",
            defaultValue: false,
            description:
              "When enabled, the result must identify the exact committed, rejected, skipped, and duplicate row IDs.",
          },
        ],
      },
      {
        id: "export-job",
        title: "Export job or schedule",
        description:
          "Validation: export permission is separate from read permission. Scope, fields, format, destination, retention, and schedule are explicit and recorded in audit history.",
        fields: [
          {
            id: "exportScope",
            label: "Export scope and filters",
            type: "textarea",
            required: true,
          },
          {
            id: "exportFormat",
            label: "Format",
            type: "select",
            required: true,
            options: [
              { value: "csv", label: "CSV" },
              { value: "xlsx", label: "Excel" },
              { value: "json", label: "JSON" },
              { value: "xml", label: "XML" },
              { value: "pdf", label: "PDF report" },
            ],
          },
          {
            id: "destinationId",
            label: "Destination",
            type: "select",
            required: true,
            relation: moduleAt("configure.integrations"),
          },
          {
            id: "schedule",
            label: "Schedule",
            type: "select",
            required: true,
            options: [
              { value: "manual", label: "Run once" },
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
            ],
          },
          {
            id: "retentionDays",
            label: "Retain output",
            type: "number",
            required: true,
            min: 1,
            unit: "days",
          },
          {
            id: "requestedBy",
            label: "Requested by",
            type: "text",
            required: true,
          },
        ],
      },
      {
        id: "job-result",
        title: "Run, errors, and retry",
        description:
          "Generated result records are read-only. Each error identifies row/record, field, rejected value, rule, and recommended fix. Retry references the original job and processes only eligible failed items.",
        fields: [
          {
            id: "sourceJobId",
            label: "Source job",
            type: "select",
            required: true,
            relation: moduleAt("improve.imports"),
          },
          {
            id: "retryFailedOnly",
            label: "Retry failed items only",
            type: "checkbox",
            defaultValue: true,
          },
          {
            id: "retryReason",
            label: "Retry reason",
            type: "textarea",
            required: true,
          },
        ],
      },
    ],
  },
  {
    key: "improve.performance",
    mode: "create",
    recordKind: "Performance scorecard",
    title: "Create performance scorecard",
    description:
      "Create a governed scorecard for an explicit project, team, service provider, or service area. Metrics retain their definition versions and privacy restrictions.",
    submitLabel: "Create scorecard",
    nameField: "scorecardName",
    contextFieldIds: ["projectId", "subjectType", "period", "validFrom"],
    sections: [
      {
        id: "scope",
        title: "Scorecard scope",
        description:
          "Validation: project and subject are required and must be compatible. Service provider scorecards may use only awarded areas and must not expose individual driver data without permission.",
        fields: [
          {
            id: "scorecardName",
            label: "Scorecard name",
            type: "text",
            required: true,
          },
          {
            id: "projectId",
            label: "Project",
            type: "select",
            required: true,
            relation: moduleAt("configure.organization"),
          },
          {
            id: "subjectType",
            label: "Subject",
            type: "select",
            required: true,
            options: [
              { value: "project", label: "Project" },
              { value: "team", label: "Team" },
              { value: "service-provider", label: "Service provider" },
              { value: "service-area", label: "Service area" },
              { value: "route-scheme", label: "Route scheme" },
            ],
          },
          {
            id: "serviceProviderId",
            label: "Service provider",
            type: "select",
            relation: moduleAt("service-providers.service-providers"),
            description: "Required for Service provider or Service area subject.",
          },
          {
            id: "serviceAreaId",
            label: "Service area",
            type: "select",
            relation: moduleAt("service-providers.service-areas"),
          },
        ],
      },
      {
        id: "metrics-version",
        title: "Metrics and effective version",
        description:
          "Relationship: metrics come from the governed catalogue. Validation: incompatible grains or aggregation methods cannot share a total; weighting must sum to 100%.",
        fields: [
          {
            id: "metricIds",
            label: "Metric IDs and weights",
            type: "textarea",
            required: true,
          },
          {
            id: "period",
            label: "Evaluation period",
            type: "select",
            required: true,
            options: [
              { value: "daily", label: "Daily" },
              { value: "weekly", label: "Weekly" },
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
            ],
          },
          {
            id: "validFrom",
            label: "Effective from",
            type: "date",
            required: true,
          },
          {
            id: "validTo",
            label: "Effective until",
            type: "date",
          },
          {
            id: "minimumCohortSize",
            label: "Minimum privacy cohort",
            type: "number",
            required: true,
            min: 3,
            description:
              "Required when results could identify people; must meet or exceed the active privacy policy.",
          },
        ],
      },
    ],
  },
] as const satisfies readonly BusinessFormSchema[]
