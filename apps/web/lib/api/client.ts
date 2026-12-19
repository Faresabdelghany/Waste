// The one way the web reaches `apps/api` (Issue #81; ADR-0001). The client is @waste/client's, which the native Driver App (apps/driver) calls through too; the web's modules read it from here.
export * from "@waste/client/client"
