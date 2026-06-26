import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircleIcon } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';
import { usePipeline } from '@/shared/hooks/usePipeline';
import { derivePipeline, type StageStatus } from '@/shared/lib/pipeline';

const DOT_CLASS: Record<StageStatus, string> = {
  done: 'bg-success',
  current: 'bg-brand',
  awaiting_approval: 'bg-warning',
  pending: 'bg-muted-foreground/30',
};

interface TaskPipelineIndicatorProps {
  taskId: string;
}

/**
 * Compact, board-friendly pipeline indicator for a task card: a row of stage
 * dots (current highlighted, gate state hinted) plus a short progress label.
 * Renders nothing when the task has no flow assigned, keeping cards clean.
 */
export const TaskPipelineIndicator = memo(function TaskPipelineIndicator({
  taskId,
}: TaskPipelineIndicatorProps) {
  const { t } = useTranslation('common');
  const { data: pipeline } = usePipeline(taskId);

  if (!pipeline) {
    return null;
  }

  const derived = derivePipeline(pipeline);
  const progressLabel = derived.isComplete
    ? t('pipeline.complete')
    : t('pipeline.stageProgress', {
        current: derived.currentIndex + 1,
        total: derived.total,
      });
  const stageLabel = derived.isComplete
    ? t('pipeline.complete')
    : (derived.currentStage?.label ?? '');

  return (
    <div
      className="mt-half flex items-center gap-half"
      aria-label={t('pipeline.label')}
      title={`${stageLabel} · ${progressLabel}`}
    >
      <div className="flex items-center gap-0.5">
        {derived.stages.map((derivedStage) => (
          <span
            key={derivedStage.stage.key}
            className={cn(
              'h-1.5 w-1.5 rounded-full shrink-0',
              DOT_CLASS[derivedStage.status]
            )}
          />
        ))}
      </div>
      <span
        className={cn(
          'flex items-center gap-half text-xs leading-none truncate',
          derived.isComplete ? 'text-success' : 'text-low'
        )}
      >
        {derived.isComplete && (
          <CheckCircleIcon className="size-icon-xs shrink-0" weight="fill" />
        )}
        <span className="truncate">{stageLabel}</span>
        {!derived.isComplete && (
          <span className="text-low shrink-0">
            {derived.currentIndex + 1}/{derived.total}
          </span>
        )}
      </span>
    </div>
  );
});

TaskPipelineIndicator.displayName = 'TaskPipelineIndicator';
