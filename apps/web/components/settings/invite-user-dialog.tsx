"use client"

// Add user on the Pilot (Issue #163): the dialog writes an Invitation through
// the record store to `POST /users`, in the shape `UserInvite` takes — the
// address, the full name, a role, and exactly one of every project, some
// projects or a service provider. There is no company picker, since the API
// invites into the caller's company, and the pickers list what the store
// loaded from the API (lib/api/users-roles.ts), so a role that exists only
// in the browser is never offered. A refusal — the 409 for an address the
// company already has, a 400 naming the field — is shown in the API's own
// sentence and the dialog stays open; nothing is sent to the person, and the
// account lists as invited until a Login with the address first signs in.
import { useState, type FormEvent } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { genericProblem, problemSentence } from "@/lib/api/problem"
import type { WriteOutcome } from "@/lib/api/records/server-records"
import type { BusinessRecord } from "@/lib/data/business-modules"
import {
  coversEveryProject,
  inviteMissing,
  inviteRecord,
  mintInviteId,
  type InviteAccess,
  type PickerOption,
} from "@/lib/api/users-roles"

type AccessKind = InviteAccess["kind"]

const ACCESS_LABELS: Record<AccessKind, string> = {
  "all-projects": "All current and future projects",
  projects: "Selected projects",
  "service-provider": "A service provider",
}

export function InviteUserDialog({
  open,
  onOpenChange,
  roles,
  projects,
  providers,
  invite,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  roles: readonly PickerOption[]
  projects: readonly PickerOption[]
  providers: readonly PickerOption[]
  /** The store's write: the outcome once the API has answered, or undefined when the record went to the browser instead. */
  invite: (record: BusinessRecord) => Promise<WriteOutcome> | undefined
}) {
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [roleId, setRoleId] = useState("")
  const [accessKind, setAccessKind] = useState<AccessKind>("all-projects")
  const [projectIds, setProjectIds] = useState<string[]>([])
  const [providerId, setProviderId] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)

  const role = roles.find((candidate) => candidate.id === roleId)
  const administrator = role !== undefined && coversEveryProject(role.id)
  const kind: AccessKind = administrator ? "all-projects" : accessKind

  const reset = () => {
    setFullName("")
    setEmail("")
    setRoleId("")
    setAccessKind("all-projects")
    setProjectIds([])
    setProviderId("")
    setRefusal(null)
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (submitting) return
    onOpenChange(nextOpen)
    if (!nextOpen) reset()
  }

  const chosenAccess = (): InviteAccess | null => {
    if (kind === "all-projects") return { kind }
    if (kind === "projects") {
      const chosen = projects.filter((project) => projectIds.includes(project.id))
      return chosen.length === 0 ? null : { kind, projects: chosen }
    }
    const provider = providers.find((candidate) => candidate.id === providerId)
    return provider === undefined ? null : { kind, provider }
  }

  // A promise chain rather than try/finally: the React Compiler skips a
  // component with a `try` it cannot compile, and this dialog's re-renders
  // are per keystroke.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const access = chosenAccess()
    const missing = inviteMissing({ fullName, email, role, accessKind: kind, access })
    if (missing !== null || role === undefined || access === null) {
      setRefusal(missing)
      return
    }
    setRefusal(null)
    setSubmitting(true)
    const record = inviteRecord({ fullName, email, role, access }, mintInviteId())
    // No outcome means the record went to the browser, which on the Pilot
    // is no Invitation at all: said so, never a success.
    const outcome: Promise<WriteOutcome> =
      invite(record) ??
      Promise.resolve({ kind: "refused", recordId: record.id, problem: genericProblem(400, "The company's users are not being read from the API right now, so no Invitation was written.") })
    void outcome
      .then((result) => {
        if (result.kind === "refused") {
          setRefusal(problemSentence(result.problem))
          return
        }
        onOpenChange(false)
        reset()
        toast.success("Invitation written", {
          description: `${record.name} lists as invited until a Login with this address first signs in.`,
        })
      })
      .finally(() => setSubmitting(false))
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl" aria-describedby={undefined}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 py-5 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="invite-user-name">Full name</Label>
              <Input
                id="invite-user-name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                autoComplete="name"
                required
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="invite-user-email">Email</Label>
              <Input
                id="invite-user-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>
            <UserRoleAndAccessFields
              idPrefix="invite-user"
              roles={roles}
              roleId={roleId}
              onRoleId={setRoleId}
              kind={kind}
              onAccessKind={setAccessKind}
              administrator={administrator}
              projects={projects}
              projectIds={projectIds}
              onProjectIds={setProjectIds}
              providers={providers}
              providerId={providerId}
              onProviderId={setProviderId}
            />
            {refusal && (
              <p role="alert" className="text-sm text-destructive-foreground sm:col-span-2">
                {refusal}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Writing…" : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The role and the one way the account reaches something: Add user's fields, and Edit user's. */
export function UserRoleAndAccessFields({
  idPrefix,
  roles,
  roleId,
  onRoleId,
  kind,
  onAccessKind,
  administrator,
  projects,
  projectIds,
  onProjectIds,
  providers,
  providerId,
  onProviderId,
  locked = false,
}: {
  idPrefix: string
  roles: readonly PickerOption[]
  roleId: string
  onRoleId: (roleId: string) => void
  kind: AccessKind
  onAccessKind: (kind: AccessKind) => void
  administrator: boolean
  projects: readonly PickerOption[]
  projectIds: readonly string[]
  onProjectIds: (projectIds: string[]) => void
  providers: readonly PickerOption[]
  providerId: string
  onProviderId: (providerId: string) => void
  /** The primary administrator's: the API keeps its role and its reach, so both are shown and not offered. */
  locked?: boolean
}) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-role`}>Role</Label>
        <Select value={roleId} onValueChange={onRoleId} disabled={locked}>
          <SelectTrigger id={`${idPrefix}-role`}>
            <SelectValue placeholder="Select role" />
          </SelectTrigger>
          <SelectContent>
            {roles.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-access`}>Access</Label>
        <Select
          value={kind}
          onValueChange={(value) => onAccessKind(value as AccessKind)}
          disabled={administrator || locked}
        >
          <SelectTrigger id={`${idPrefix}-access`}>
            <SelectValue placeholder="Select access" />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ACCESS_LABELS) as AccessKind[]).map((value) => (
              <SelectItem key={value} value={value}>
                {ACCESS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {administrator && (
          <p className="text-xs text-muted-foreground">
            Company administrators always cover all projects.
          </p>
        )}
      </div>
      {kind === "projects" && (
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium">Projects</legend>
          {projects.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No project has been read from the API yet.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {projects.map((project) => (
                <label key={project.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    disabled={locked}
                    checked={projectIds.includes(project.id)}
                    onCheckedChange={(checked) =>
                      onProjectIds(
                        checked
                          ? [...projectIds, project.id]
                          : projectIds.filter((id) => id !== project.id),
                      )
                    }
                  />
                  {project.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
      {kind === "service-provider" && (
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${idPrefix}-service-provider`}>Service provider</Label>
          <Select value={providerId} onValueChange={onProviderId} disabled={locked}>
            <SelectTrigger id={`${idPrefix}-service-provider`}>
              <SelectValue placeholder="Select service provider" />
            </SelectTrigger>
            <SelectContent>
              {providers.length === 0 ? (
                <SelectItem value="no-service-providers" disabled>
                  No service provider has been read from the API yet
                </SelectItem>
              ) : (
                providers.map((provider) => (
                  <SelectItem key={provider.id} value={provider.id}>
                    {provider.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  )
}
