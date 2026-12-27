"use client"

// "How should this change apply?" — the question a scheme under "Ask each
// time" puts to the person when an edit shapes a collection and future
// routes can still follow it (issue #38). The edit-save planner answers
// `outcome: "ask"` with the question and no writes; this dialog shows the
// two choices and the save runs again with the answer. Cancel returns to
// the edit, nothing saved.

import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { cn } from "@/lib/utils"
import type { SchemeEditApplication, SchemeEditQuestion } from "@/lib/prototype/route-schemes/edit"
import { formatShortDay } from "@waste/domain/days"
import { count } from "@waste/domain/text"

const CHOICES: readonly SchemeEditApplication[] = ["future", "single"]

export function SchemeEditPolicyDialog({
  schemeName,
  question,
  onClose,
  onChoose,
}: {
  /** The edited scheme's name; null closes the dialog. */
  schemeName: string | null
  question: SchemeEditQuestion | null
  onClose: () => void
  onChoose: (apply: SchemeEditApplication) => void
}) {
  const open = schemeName !== null && question !== null
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {open && (
          // Mounted only while open and keyed on the question, so each edit
          // that asks starts from the default choice — never from the answer
          // to the previous one, even when one question replaces another.
          <SchemeEditPolicyQuestion
            key={`${schemeName}:${question.futureRoutes}:${question.nextCollectionDate ?? ""}`}
            schemeName={schemeName}
            question={question}
            onClose={onClose}
            onChoose={onChoose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function SchemeEditPolicyQuestion({
  schemeName,
  question,
  onClose,
  onChoose,
}: {
  schemeName: string
  question: SchemeEditQuestion
  onClose: () => void
  onChoose: (apply: SchemeEditApplication) => void
}) {
  const [choice, setChoice] = useState<SchemeEditApplication>("future")

  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle>How should this change apply?</DialogTitle>
        <DialogDescription>
          {schemeName} is running: {count(question.futureRoutes, "future route")}{" "}
          {question.futureRoutes === 1 ? "is" : "are"} planned and can still follow this edit
          {question.nextCollectionDate
            ? `; the next collection is ${formatShortDay(question.nextCollectionDate)}.`
            : "."}
        </DialogDescription>
      </DialogHeader>
      <RadioGroup
        value={choice}
        onValueChange={(value) => setChoice(value as SchemeEditApplication)}
        className="gap-3 py-2"
      >
        {CHOICES.map((value) => {
          const option = question.options[value]
          const id = `scheme-edit-apply-${value}`
          // A choice the question shows and does not offer says why (the Pilot's one-off, #209).
          const unavailable = option.unavailable !== undefined
          return (
            <Label
              key={value}
              htmlFor={id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 font-normal",
                choice === value && "border-primary bg-primary/5",
                unavailable && "cursor-not-allowed opacity-70",
              )}
            >
              <RadioGroupItem value={value} id={id} className="mt-0.5" disabled={unavailable} />
              <span className="space-y-1">
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="block text-xs leading-5 text-muted-foreground">
                  {option.description}
                </span>
                {unavailable && <span className="block text-xs leading-5 text-warning-foreground">{option.unavailable}</span>}
                {/* What the choice undoes, said before it is saved: the office's holds it hands back (#780). */}
                {option.warning !== undefined && <span className="block text-xs leading-5 text-warning-foreground" data-testid={`${id}-warning`}>{option.warning}</span>}
              </span>
            </Label>
          )
        })}
      </RadioGroup>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Back to the edit
        </Button>
        <Button onClick={() => onChoose(choice)}>Save route scheme</Button>
      </DialogFooter>
    </>
  )
}
