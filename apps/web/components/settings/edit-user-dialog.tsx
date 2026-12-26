"use client"

// Edit user on the Pilot: an account's name, role and the one way it reaches
// something, written through the record store to `PATCH /users/:id` in the
// shape `UserPatch` takes (`userAdapter.toPatchBody` sends what moved, the
// access whole). The address is the Invitation's and the status moves by
// Deactivate and Reactivate, so neither is here. The primary administrator's
// role and reach are the API's to keep (its 409), so the dialog offers only
// its name. A refusal is shown in the API's own sentence and the dialog stays
// open.
import { useState, type FormEvent } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UserRoleAndAccessFields } from "@/components/settings/invite-user-dialog"
import { genericProblem, problemSentence } from "@/lib/api/problem"
import type { WriteOutcome } from "@/lib/api/records/server-records"
import type { BusinessRecord } from "@/lib/data/business-modules"
import {
  coversEveryProject,
  editedUserRecord,
  userEditDraftOf,
  userEditMissing,
  type InviteAccess,
  type PickerOption,
} from "@/lib/api/users-roles"

type AccessKind = InviteAccess["kind"]

export function EditUserDialog({
  record,
  primaryAdministrator,
  onClose,
  roles,
  projects,
  providers,
  save,
}: {
  /** The account as the store holds it; the dialog is mounted per account, so its fields start from it. */
  record: BusinessRecord
  primaryAdministrator: boolean
  onClose: () => void
  roles: readonly PickerOption[]
  projects: readonly PickerOption[]
  providers: readonly PickerOption[]
  /** The store's write: the outcome once the API has answered, or undefined when the module is not ready. */
  save: (record: BusinessRecord) => Promise<WriteOutcome> | undefined
}) {
  const [draft] = useState(() => userEditDraftOf(record))
  const [fullName, setFullName] = useState(draft.fullName)
  const [roleId, setRoleId] = useState(draft.roleId)
  const [accessKind, setAccessKind] = useState<AccessKind>(draft.accessKind)
  const [projectIds, setProjectIds] = useState<string[]>(draft.projectIds)
  const [providerId, setProviderId] = useState(draft.providerId)
  const [submitting, setSubmitting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)

  const role = roles.find((candidate) => candidate.id === roleId)
  const administrator = role !== undefined && coversEveryProject(role.id)
  const kind: AccessKind = administrator ? "all-projects" : accessKind

  const chosenAccess = (): InviteAccess | null => {
    if (kind === "all-projects") return { kind }
    if (kind === "projects") {
      const chosen = projects.filter((project) => projectIds.includes(project.id))
      return chosen.length === 0 ? null : { kind, projects: chosen }
    }
    const provider = providers.find((candidate) => candidate.id === providerId)
    return provider === undefined ? null : { kind, provider }
  }

  const close = () => {
    if (!submitting) onClose()
  }

  // A promise chain rather than try/finally, as in Add user: the React
  // Compiler skips a component with a `try` it cannot compile.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const access = chosenAccess()
    const missing = userEditMissing({ fullName, role, accessKind: kind, access })
    if (missing !== null || role === undefined || access === null) {
      setRefusal(missing)
      return
    }
    setRefusal(null)
    setSubmitting(true)
    const edited = editedUserRecord(record, { fullName, role, access })
    const outcome: Promise<WriteOutcome> =
      save(edited) ??
      Promise.resolve({ kind: "refused", recordId: record.id, problem: genericProblem(400, "The company's users are not being read from the API right now, so nothing was changed.") })
    void outcome
      .then((result) => {
        if (result.kind === "refused") {
          setRefusal(problemSentence(result.problem))
          return
        }
        onClose()
        toast.success(`${edited.name} saved`)
      })
      .finally(() => setSubmitting(false))
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="sm:max-w-xl" aria-describedby={undefined}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Edit {record.name}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 py-5 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-user-name">Full name</Label>
              <Input id="edit-user-name" value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required />
            </div>
            <UserRoleAndAccessFields
              idPrefix="edit-user"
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
              locked={primaryAdministrator}
            />
            {primaryAdministrator && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                The primary administrator keeps the administrator role and every project.
              </p>
            )}
            {refusal && (
              <p role="alert" className="text-sm text-destructive-foreground sm:col-span-2">
                {refusal}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
