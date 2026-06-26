import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRightIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  ClockIcon,
  PlayIcon,
  SpinnerIcon,
  type Icon,
} from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@vibe/ui/components/Badge';
import { Button } from '@vibe/ui/components/Button';
import {
  usePipeline,
  useAssignFlow,
  useApproveGate,
  useTransitionStage,
} from '@/shared/hooks/usePipeline';
import {
  derivePipeline,
  gateKindLabelKey,
  stageStatusLabelKey,
  type DerivedStage,
  type StageStatus,
} from '@/shared/lib/pipeline';

const STATUS_ICON: Record<StageStatus, Icon> = {
  done: CheckCircleIcon,
  current: PlayIcon,
  awaiting_approval: ClockIcon,
  pending: CircleDashedIcon,
};

const STATUS_ICON_CLASS: Record<StageStatus, string> = {
  done: 'text-success',
  current: 'text-brand',
  awaiting_approval: 'text-warning',
  pending: 'text-muted-foreground',
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

interface StageRowProps {
  derivedStage: DerivedStage;
}

const StageRow = memo(function StageRow({ derivedStage }: StageRowProps) {
  const { t } = useTranslation('common');
  const { stage, status } = derivedStage;
  const Icon = STATUS_ICON[status];
  const isCurrent = status === 'current' || status === 'awaiting_approval';

  return (
    <li
      className={cn(
        'flex items-center gap-base rounded-sm px-half py-half',
        isCurrent && 'bg-brand/10'
      )}
    >
      <Icon
        className={cn('size-icon-sm shrink-0', STATUS_ICON_CLASS[status])}
        weight={status === 'done' ? 'fill' : 'regular'}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            'truncate text-sm',
            status === 'pending' ? 'text-low' : 'text-normal',
            isCurrent && 'font-medium'
          )}
        >
          {stage.label}
        </span>
        <span className="text-xs text-low">
          {t(stageStatusLabelKey(status))}
        </span>
      </div>
      <Badge variant="secondary" className="shrink-0">
        {t(gateKindLabelKey(stage.gate))}
      </Badge>
    </li>
  );
});

StageRow.displayName = 'StageRow';

interface TaskPipelinePanelProps {
  taskId: string;
}

/**
 * Detail-view pipeline panel: the ordered stage list with each stage's gate
 * kind + status, plus gate actions (approve a blocked human-approval gate,
 * advance/run the current gate) and an assign-flow affordance for tasks with
 * no pipeline yet.
 */
export const TaskPipelinePanel = memo(function TaskPipelinePanel({
  taskId,
}: TaskPipelinePanelProps) {
  const { t } = useTranslation('common');
  const [notice, setNotice] = useState<string | null>(null);

  const { data: pipeline, isLoading, isError } = usePipeline(taskId);
  const assignFlow = useAssignFlow(taskId);
  const approveGate = useApproveGate(taskId);
  const transitionStage = useTransitionStage(taskId);

  const isBusy =
    assignFlow.isPending || approveGate.isPending || transitionStage.isPending;
  const actionError =
    transitionStage.error ?? approveGate.error ?? assignFlow.error;

  const header = (
    <div className="flex items-center gap-half">
      <h3 className="text-sm font-medium text-normal">{t('pipeline.label')}</h3>
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-base px-base p-base">
        {header}
        <p className="text-low text-sm py-half">{t('states.loading')}</p>
      </div>
    );
  }

  // No flow assigned yet -> offer the default "feature" flow.
  if (!pipeline) {
    return (
      <div className="flex flex-col gap-base px-base p-base">
        {header}
        <div className="flex items-center justify-between gap-base">
          <p className="text-low text-sm">
            {isError ? t('pipeline.loadError') : t('pipeline.noPipeline')}
          </p>
          <Button
            variant="secondary"
            size="xs"
            disabled={assignFlow.isPending}
            onClick={() => {
              setNotice(null);
              assignFlow.mutate(undefined);
            }}
          >
            {assignFlow.isPending && (
              <SpinnerIcon className="size-icon-xs mr-half animate-spin" />
            )}
            {assignFlow.isPending
              ? t('pipeline.assigning')
              : t('pipeline.assignFlow')}
          </Button>
        </div>
        {assignFlow.error != null && (
          <p className="text-error text-xs">
            {errorMessage(assignFlow.error, t('pipeline.actionError'))}
          </p>
        )}
      </div>
    );
  }

  const derived = derivePipeline(pipeline);
  const { currentStage, currentStatus } = derived;
  const isHumanApproval = currentStage?.gate === 'human_approval';
  const awaitingApproval = currentStatus === 'awaiting_approval';
  const advanceLabel =
    currentStage?.gate === 'command'
      ? t('pipeline.runGate')
      : t('pipeline.advance');

  return (
    <div className="flex flex-col gap-base px-base p-base">
      <div className="flex items-center justify-between gap-base">
        {header}
        <span
          className={cn(
            'text-xs',
            derived.isComplete ? 'text-success' : 'text-low'
          )}
        >
          {derived.isComplete
            ? t('pipeline.complete')
            : t('pipeline.stageProgress', {
                current: derived.currentIndex + 1,
                total: derived.total,
              })}
        </span>
      </div>

      <ol className="flex flex-col gap-px">
        {derived.stages.map((derivedStage) => (
          <StageRow key={derivedStage.stage.key} derivedStage={derivedStage} />
        ))}
      </ol>

      {!derived.isComplete && currentStage && (
        <div className="flex flex-wrap items-center gap-half">
          {isHumanApproval && (
            <Button
              variant="default"
              size="xs"
              disabled={isBusy || !awaitingApproval}
              onClick={() => {
                setNotice(null);
                approveGate.mutate(currentStage.key);
              }}
            >
              {approveGate.isPending && (
                <SpinnerIcon className="size-icon-xs mr-half animate-spin" />
              )}
              {approveGate.isPending
                ? t('pipeline.approving')
                : t('pipeline.approve')}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            disabled={isBusy || (isHumanApproval && awaitingApproval)}
            onClick={() => {
              setNotice(null);
              transitionStage.mutate(undefined, {
                onSuccess: (result) => {
                  if (result.status === 'blocked') {
                    setNotice(t('pipeline.blocked'));
                  }
                },
              });
            }}
          >
            {transitionStage.isPending ? (
              <SpinnerIcon className="size-icon-xs mr-half animate-spin" />
            ) : (
              <ArrowRightIcon className="size-icon-xs mr-half" />
            )}
            {transitionStage.isPending ? t('pipeline.advancing') : advanceLabel}
          </Button>
        </div>
      )}

      {notice != null && <p className="text-warning text-xs">{notice}</p>}
      {actionError != null && (
        <p className="text-error text-xs">
          {errorMessage(actionError, t('pipeline.actionError'))}
        </p>
      )}
    </div>
  );
});

TaskPipelinePanel.displayName = 'TaskPipelinePanel';
