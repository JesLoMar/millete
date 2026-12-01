import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Spinner } from '@/shared/components/Spinner'
import { Button } from '@/shared/components/core/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/core/dialog'
import { Input } from '@/shared/components/core/input'
import { Label } from '@/shared/components/core/label'
import { getLocalCurrencyCode } from '@/shared/utils/i18nFormat'

interface UpdateGoalDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentMonthlyTarget: number
  onSave: (monthlyTarget: number) => Promise<void>
  isSaving?: boolean
}

export function UpdateGoalDialog({
  open,
  onOpenChange,
  currentMonthlyTarget,
  onSave,
  isSaving = false,
}: UpdateGoalDialogProps) {
  const { t } = useTranslation()

  const [editedMonthlyTarget, setEditedMonthlyTarget] =
    useState<string | null>(null)

  const monthlyTarget =
    editedMonthlyTarget ??
    (currentMonthlyTarget > 0
      ? currentMonthlyTarget.toString()
      : '')

  const handleSave = async () => {
    const parsedGoal = parseFloat(monthlyTarget)

    if (parsedGoal > 0) {
      await onSave(parsedGoal)
      onOpenChange(false)
    }
  }

  const isValid =
    monthlyTarget.trim() !== '' &&
    parseFloat(monthlyTarget) > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-card border-border sm:max-w-md"
        aria-describedby="update-goal-description"
      >
        <div className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg sm:text-xl font-semibold text-foreground">
              {t('groupGoals:changeGoalTitle')}
            </DialogTitle>

            <DialogDescription
              id="update-goal-description"
              className="text-sm text-muted-foreground"
            >
              {t('groupGoals:changeGoalDesc')}
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 sm:py-4">
            <div className="space-y-2">
              <Label
                htmlFor="goal"
                className="text-sm font-semibold text-foreground/80"
              >
                {t('groupGoals:monthlyGoal')} ({getLocalCurrencyCode()})
              </Label>

              <div className="relative">
                <Input
                  id="goal"
                  type="number"
                  value={monthlyTarget}
                  onChange={(e) =>
                    setEditedMonthlyTarget(e.target.value)
                  }
                  className="bg-background border-border text-base pr-12"
                  min="0.01"
                  step="0.01"
                  aria-label={t('groupGoals:monthlyGoal')}
                />

                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground select-none">
                  {getLocalCurrencyCode()}
                </span>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-3 pt-2 pb-1 sticky bottom-0 bg-card">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-border text-foreground min-h-11"
            >
              {t('common:actions.cancel')}
            </Button>

            <Button
              onClick={handleSave}
              disabled={!isValid || isSaving}
              className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 min-h-11"
            >
              {isSaving ? (
                <Spinner size={20} />
              ) : (
                t('common:actions.save')
              )}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
