// The Companies as a Platform Operator reads and writes them (ADR-0015):
// `/platform/companies` and each one's projects. They are no module of the
// record store, which holds one company's rows, the signed-in person's. The
// contracts are types here; a runtime zod import would land in every
// workspace route's bundle.
import type { Project } from "@waste/contracts/organisation"
import type { PlatformCompany, PlatformCompanyCreate, PlatformCompanyPatch } from "@waste/contracts/platform"

import { create, listAll, patch, type ApiClient } from "./client"

const COMPANIES = "/platform/companies"
const projectsOf = (companyId: string) => `${COMPANIES}/${encodeURIComponent(companyId)}/projects`

export const listCompanies = (client: ApiClient): Promise<PlatformCompany[]> => listAll<PlatformCompany>(client, COMPANIES)
export const addCompany = async (client: ApiClient, body: PlatformCompanyCreate): Promise<PlatformCompany> => (await create<PlatformCompany>(client, COMPANIES, body)).body
export const changeCompany = (client: ApiClient, id: string, body: PlatformCompanyPatch): Promise<PlatformCompany> => patch<PlatformCompany>(client, `${COMPANIES}/${encodeURIComponent(id)}`, body)

export const listCompanyProjects = (client: ApiClient, companyId: string): Promise<Project[]> => listAll<Project>(client, projectsOf(companyId))
export const addCompanyProject = async (client: ApiClient, companyId: string, body: unknown): Promise<Project> => (await create<Project>(client, projectsOf(companyId), body)).body
export const changeCompanyProject = (client: ApiClient, companyId: string, projectId: string, body: unknown): Promise<Project> =>
  patch<Project>(client, `${projectsOf(companyId)}/${encodeURIComponent(projectId)}`, body)
