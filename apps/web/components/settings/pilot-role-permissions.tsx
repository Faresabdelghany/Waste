"use client"

// A role's permissions on the Pilot (#291): the access module's role record,
// its matrix held as a draft while boxes are ticked and saved whole, once, as
// `PUT /roles/:id/grants` through the store's command (`REPLACE_ROLE_GRANTS`)
// — never a request per tick. A system role's matrix is the platform's, which
// every seed restores to its charter, so it is shown read-only with the
// sentence the API refuses a change in (`roleMatrixOf`); a company that wants
// another reach makes a custom role, which New role may start from it.
//
// Edit role changes the role's copy through the store to `PATCH /roles/:id`
// (`roleAdapter.toPatchBody` sends what moved). A system role's name and
// description are the company's, as the API takes them, but its scope is the
// platform's, so the dialog shows that scope without offering another.
//
// Delete role is offered on a custom role alone, to whoever may edit roles: a
// confirmation naming the role sends `DELETE /roles/:id`, and the API's
// refusal — a role someone holds, an invitation names or a ticket type's
// permissions name, in the sentence that says what to do first — stays in the
// dialog. A system role is never deleted, so it offers no Delete.
import { useState, type FormEvent, type ReactNode } from "react"
import { toast } from "sonner"

import { RoleGone, RolePermissionsMatrix } from "@/components/settings/role-permissions"
import { useBusinessRecordStore } from "@/components/platform/business-record-store"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { genericProblem, problemSentence } from "@/lib/api/problem"
import { REPLACE_ROLE_GRANTS } from "@/lib/api/records/organisation"
import type { ActionOutcome, WriteOutcome } from "@/lib/api/records/server-records"
import type { BusinessRecord } from "@/lib/data/business-modules"
import type { RoleAccessMap } from "@/lib/data/role-permissions"
import { typed, typedFlag } from "@/lib/records/fields"
import { accessChanged, newRoleMissing, roleMatrixOf } from "@/lib/api/users-roles"

/** The store's write of an edited role: the outcome once the API has answered, or undefined when the module is not ready. */
type SaveRole = (record: BusinessRecord) => Promise<WriteOutcome> | undefined

/** The store's delete of a role (`removeRole`), its refusal left to the dialog. */
type RemoveRole = (record: BusinessRecord) => Promise<ActionOutcome<null>>

export function PilotRolePermissionsPanel({
  record,
  onBack,
  scopes,
  save,
  remove,
  onRemoved,
}: {
  record: BusinessRecord | undefined
  onBack: () => void
  /** The scopes a custom role may take, as New role offers them. */
  scopes: readonly string[]
  /** Undefined for a role that does not edit the company's roles: no Edit role is offered. */
  save: SaveRole | undefined
  /** Undefined for a role that does not edit the company's roles: no Delete role is offered. */
  remove?: RemoveRole
  /** Once the API has deleted the role: back to the list, read again. */
  onRemoved?: (name: string) => void
}) {
  if (record === undefined) return <RoleGone onBack={onBack} />
  // Keyed by the role, so another role's panel opens on its own matrix and never on a draft left from this one.
  return <PilotRoleMatrix key={record.id} record={record} onBack={onBack} scopes={scopes} save={save} remove={remove} onRemoved={onRemoved} />
}

function DeleteRoleDialog({ record, remove, onClose, onRemoved }: { record: BusinessRecord; remove: RemoveRole; onClose: () => void; onRemoved?: (name: string) => void }) {
  const [submitting, setSubmitting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const close = () => {
    if (!submitting) onClose()
  }
  // A promise chain rather than try/finally, which the React Compiler skips.
  const confirm = () => {
    setRefusal(null)
    setSubmitting(true)
    void remove(record)
      .then((outcome) => {
        if (outcome.kind === "refused") {
          setRefusal(problemSentence(outcome.problem))
          return
        }
        onClose()
        toast.success(`${record.name} deleted`)
        onRemoved?.(record.name)
      })
      .finally(() => setSubmitting(false))
  }
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {record.name}?</DialogTitle>
          <DialogDescription>
            The role and its permissions are deleted. Only a role nobody holds and no pending invitation names can be deleted; its history stays in the audit log.
          </DialogDescription>
        </DialogHeader>
        {refusal !== null && (
          <p role="alert" className="text-sm text-destructive-foreground">
            {refusal}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={submitting}>
            {submitting ? "Deleting…" : "Delete role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The role as the store holds it with its copy replaced, which `roleAdapter.toPatchBody` compares with the record it was read as. */
function editedRoleRecord(record: BusinessRecord, edit: { name: string; scope: string; description: string }): BusinessRecord {
  const name = edit.name.trim()
  const description = edit.description.trim()
  return {
    ...record,
    name,
    description,
    context: `Role · ${edit.scope.toLowerCase()} scope`,
    facts: { ...record.facts, Scope: edit.scope, Projects: edit.scope, Roles: name },
    submittedValues: { ...record.submittedValues, name, scope: edit.scope, description },
  }
}

function EditRoleDialog({ record, scopes, save, onClose }: { record: BusinessRecord; scopes: readonly string[]; save: SaveRole; onClose: () => void }) {
  const system = typedFlag(record, "system") === true
  const [name, setName] = useState(record.name)
  const [scope, setScope] = useState(typed(record, "scope") ?? "")
  const [description, setDescription] = useState(record.description)
  const [submitting, setSubmitting] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // The role's own scope stays offered even where New role lists it not.
  const scopeOptions = scope === "" || scopes.includes(scope) ? scopes : [scope, ...scopes]

  const close = () => {
    if (!submitting) onClose()
  }

  // A promise chain rather than try/finally, which the React Compiler skips.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const missing = newRoleMissing({ name, scope, description })
    if (missing !== null) {
      setRefusal(missing)
      return
    }
    setRefusal(null)
    setSubmitting(true)
    const edited = editedRoleRecord(record, { name, scope, description })
    const outcome: Promise<WriteOutcome> =
      save(edited) ??
      Promise.resolve({ kind: "refused", recordId: record.id, problem: genericProblem(400, "The company's roles are not being read from the API right now, so nothing was changed.") })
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
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Edit {record.name}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-5">
            <div className="space-y-2">
              <Label htmlFor="edit-role-name">Role name</Label>
              <Input id="edit-role-name" value={name} onChange={(event) => setName(event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-role-scope">Scope</Label>
              <Select value={scope} onValueChange={setScope} disabled={system}>
                <SelectTrigger id="edit-role-scope">
                  <SelectValue placeholder="Select scope" />
                </SelectTrigger>
                <SelectContent>
                  {scopeOptions.map((candidate) => (
                    <SelectItem key={candidate} value={candidate}>
                      {candidate}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {system && <p className="text-xs text-muted-foreground">A system role&apos;s scope is the platform&apos;s, which every seed restores to its charter.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-role-description">Description</Label>
              <Textarea id="edit-role-description" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} required />
            </div>
            {refusal !== null && (
              <p role="alert" className="text-sm text-destructive-foreground">
                {refusal}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Save role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PilotRoleMatrix({
  record,
  onBack,
  scopes,
  save,
  remove,
  onRemoved,
}: {
  record: BusinessRecord
  onBack: () => void
  scopes: readonly string[]
  save: SaveRole | undefined
  remove: RemoveRole | undefined
  onRemoved: ((name: string) => void) | undefined
}) {
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // A system role is the platform's and every seed puts it back: it offers no Delete.
  const deletable = remove !== undefined && typedFlag(record, "system") !== true
  const editRole =
    save === undefined && !deletable ? null : (
      <>
        {save !== undefined && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit role
          </Button>
        )}
        {deletable && (
          <Button type="button" variant="outline" size="sm" className="text-destructive-foreground" onClick={() => setDeleting(true)}>
            Delete role
          </Button>
        )}
      </>
    )
  const dialog: ReactNode = (
    <>
      {editing && save !== undefined && <EditRoleDialog record={record} scopes={scopes} save={save} onClose={() => setEditing(false)} />}
      {deleting && remove !== undefined && <DeleteRoleDialog record={record} remove={remove} onClose={() => setDeleting(false)} onRemoved={onRemoved} />}
    </>
  )
  return <PilotRoleMatrixBody record={record} onBack={onBack} editRole={editRole} dialog={dialog} />
}

function PilotRoleMatrixBody({ record, onBack, editRole, dialog }: { record: BusinessRecord; onBack: () => void; editRole: ReactNode; dialog: ReactNode }) {
  const { sendCommand } = useBusinessRecordStore()
  const matrix = roleMatrixOf(record)
  // Null while nothing is ticked: the panel shows the matrix as the store holds it, so a save's answer is what it shows next.
  const [draft, setDraft] = useState<RoleAccessMap | null>(null)
  const [saving, setSaving] = useState(false)
  const shown = draft ?? matrix.access
  const changed = draft !== null && accessChanged(matrix.access, draft)

  if (matrix.readOnlyBecause !== null) {
    return (
      <>
        <RolePermissionsMatrix
          title={matrix.name}
          access={matrix.access}
          onBack={onBack}
          notice={
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
              <p data-testid="role-permissions-kept" className="text-sm text-muted-foreground">
                {matrix.readOnlyBecause}.
              </p>
              {editRole}
            </div>
          }
        />
        {dialog}
      </>
    )
  }

  // A promise chain rather than try/finally, which the React Compiler skips. A refusal is the store's toast in the API's words.
  const save = () => {
    setSaving(true)
    void sendCommand("configure", "access", record.id, REPLACE_ROLE_GRANTS, { access: shown })
      .then((outcome) => {
        if (outcome.kind !== "done") return
        setDraft(null)
        toast.success(`${outcome.record.name}'s permissions saved`, { description: "A holder's next request to the API is judged by them." })
      })
      .finally(() => setSaving(false))
  }

  return (
    <>
      <RolePermissionsMatrix
        title={matrix.name}
        access={shown}
        onAccessChange={saving ? undefined : setDraft}
        onBack={onBack}
        notice={
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2">
            <p className="text-sm text-muted-foreground">{changed ? "Unsaved changes: the role allows what it did until they are saved." : null}</p>
            <div className="flex gap-2">
              {editRole}
              <Button type="button" variant="outline" size="sm" disabled={!changed || saving} onClick={() => setDraft(null)}>
                Discard
              </Button>
              <Button type="button" size="sm" disabled={!changed || saving} onClick={save}>
                {saving ? "Saving…" : "Save permissions"}
              </Button>
            </div>
          </div>
        }
      />
      {dialog}
    </>
  )
}
