// drizzle-kit's entry point and the shape `createDb` types its queries with.
// What is exported here is what `pnpm db:generate` sees, and what the
// hand-written gate (__tests__/hand-written.test.ts) holds to its fence and
// trigger, or to its fence and revoke for a ledger.
//
// The modules follow the contexts, a table exported after the ones it
// references where that can be: Organisation & Access, the Registry (the
// catalogue, properties, containers), Planning, Resources, Execution,
// Resolution, then the Service Areas and the weight reviews, and the modules
// that read several contexts. Where one reaches forward the import alone is
// enough, since every reference is read inside a table's extra-config callback
// and never at a module's top level, and drizzle-kit sorts what it writes.
export * from "./wms"
export * from "./organisation"
export * from "./access"
export * from "./catalogue"
export * from "./properties"
export * from "./containers"
export * from "./planning-areas"
export * from "./collection-calendars"
export * from "./route-schemes"
export * from "./fleet-types"
export * from "./places"
export * from "./fleet"
export * from "./stock"
export * from "./allocations"
export * from "./availability"
export * from "./execution"
export * from "./resolution"
export * from "./service-areas"
export * from "./weight-reviews"
export * from "./generation"
export * from "./routing"
export * from "./audit"
export * from "./imports"
export * from "./drop-off-points"
export * from "./pickup-exceptions"
export * from "./service-provider-activities"
export * from "./messaging"
export * from "./notifications"
export * from "./weighbridge"
export * from "./maintenance"
export * from "./scale-house"
export * from "./route-messages"
export * from "./inspections"
export * from "./tanks"
export * from "./haul-out"
