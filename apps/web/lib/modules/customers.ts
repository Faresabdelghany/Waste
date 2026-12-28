import { workspaceSpec } from "./spec"

export const CUSTOMERS = workspaceSpec("customers", {
  label: "Properties",
  description: "The addresses waste is collected from, and the containers that stand at each.",
  path: "/customers",
  modules: {
    properties: {
      shown: "tab",
      label: "Properties",
      title: "Properties",
      description: "The addresses waste is collected from, and the containers that stand at each.",
      entityLabel: "Property",
      contextColumns: [{ label: "Address" }, { label: "Property type" }],
      valueLabel: "Containers",
      primaryAction: "New property",
      lifecycle: ["Prospect", "Active", "On hold", "Inactive", "Archived"],
      rules: [
        "A container is put into service at a property, with its waste fraction and, where it is emptied on a schedule, its service frequency.",
        "A property that is not active takes no new container or stop; the ones it has stay.",
      ],
    },
  },
})
