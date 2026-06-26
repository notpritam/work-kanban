import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  PlusIcon,
  SpinnerIcon,
  XIcon,
} from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@vibe/ui/components/Button';
import { TaskPipelineIndicator } from '@/shared/components/pipeline/TaskPipelineIndicator';
import { TaskPipelinePanel } from '@/shared/components/pipeline/TaskPipelinePanel';
import {
  useLocalTasks,
  useFlows,
  useCreateLocalTask,
  localBoardKeys,
} from '@/shared/hooks/useLocalBoard';
import { usePipeline, pipelineKeys } from '@/shared/hooks/usePipeline';
import {
  derivePipeline,
  stageLabelKey,
  DEFAULT_FLOW_KEY,
} from '@/shared/lib/pipeline';
import type { Stage, TaskWithPipeline } from 'shared/types';

type ColumnKind = 'unassigned' | 'stage' | 'complete';

interface BoardColumnModel {
  key: string;
  kind: ColumnKind;
  stage: Stage | null;
  tasks: TaskWithPipeline[];
}

/** Bucket tasks into board columns: unassigned, one per flow stage, complete. */
function buildColumns(
  stages: Stage[],
  tasks: TaskWithPipeline[]
): BoardColumnModel[] {
  const unassigned: BoardColumnModel = {
    key: 'unassigned',
    kind: 'unassigned',
    stage: null,
    tasks: [],
  };
  const complete: BoardColumnModel = {
    key: 'complete',
    kind: 'complete',
    stage: null,
    tasks: [],
  };
  const stageColumns = stages.map<BoardColumnModel>((stage) => ({
    key: stage.key,
    kind: 'stage',
    stage,
    tasks: [],
  }));
  const byKey = new Map(stageColumns.map((column) => [column.key, column]));

  for (const item of tasks) {
    if (!item.pipeline) {
      unassigned.tasks.push(item);
      continue;
    }
    const derived = derivePipeline(item.pipeline);
    if (derived.isComplete || !derived.currentStage) {
      complete.tasks.push(item);
      continue;
    }
    const column =
      byKey.get(derived.currentStage.key) ?? stageColumns[0] ?? complete;
    column.tasks.push(item);
  }

  return [unassigned, ...stageColumns, complete];
}

interface BoardTaskCardProps {
  item: TaskWithPipeline;
  isActive: boolean;
  onOpen: (taskId: string) => void;
}

const BoardTaskCard = memo(function BoardTaskCard({
  item,
  isActive,
  onOpen,
}: BoardTaskCardProps) {
  const { task, pipeline } = item;
  return (
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className={cn(
        'flex w-full flex-col gap-half rounded-md border p-base text-left',
        'bg-primary transition-colors hover:border-brand/50',
        isActive ? 'border-brand' : 'border-border'
      )}
    >
      <span className="truncate text-sm font-medium text-high">
        {task.title}
      </span>
      {task.description && (
        <span className="line-clamp-2 text-xs text-low">
          {task.description}
        </span>
      )}
      <TaskPipelineIndicator taskId={task.id} pipeline={pipeline} />
    </button>
  );
});

BoardTaskCard.displayName = 'BoardTaskCard';

interface BoardColumnProps {
  column: BoardColumnModel;
  activeTaskId: string | null;
  onOpenTask: (taskId: string) => void;
}

const BoardColumn = memo(function BoardColumn({
  column,
  activeTaskId,
  onOpenTask,
}: BoardColumnProps) {
  const { t } = useTranslation('common');

  let label: string;
  if (column.kind === 'unassigned') {
    label = t('board.columns.unassigned');
  } else if (column.kind === 'complete') {
    label = t('board.columns.complete');
  } else {
    label = t(stageLabelKey(column.key), {
      defaultValue: column.stage?.label ?? column.key,
    });
  }

  return (
    <section className="flex w-[260px] shrink-0 flex-col gap-base">
      <header className="flex items-center justify-between px-half">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-low">
          {label}
        </h2>
        <span className="text-xs text-low tabular-nums">
          {column.tasks.length}
        </span>
      </header>
      <div className="flex flex-col gap-base rounded-lg bg-secondary p-base min-h-24">
        {column.tasks.length === 0 ? (
          <p className="px-half py-base text-center text-xs text-low/70">
            {t('board.columnEmpty')}
          </p>
        ) : (
          column.tasks.map((item) => (
            <BoardTaskCard
              key={item.task.id}
              item={item}
              isActive={item.task.id === activeTaskId}
              onOpen={onOpenTask}
            />
          ))
        )}
      </div>
    </section>
  );
});

BoardColumn.displayName = 'BoardColumn';

interface TaskDetailDrawerProps {
  item: TaskWithPipeline;
  onClose: () => void;
}

const TaskDetailDrawer = memo(function TaskDetailDrawer({
  item,
  onClose,
}: TaskDetailDrawerProps) {
  const { t } = useTranslation('common');

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label={t('actions.close')}
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-label={t('board.detailTitle')}
        className={cn(
          'relative flex h-full w-full max-w-md flex-col',
          'border-l border-border bg-primary shadow-xl'
        )}
      >
        <header className="flex items-start justify-between gap-base border-b border-border p-base">
          <div className="flex min-w-0 flex-col gap-half">
            <h2 className="truncate text-base font-semibold text-high">
              {item.task.title}
            </h2>
            {item.task.description && (
              <p className="text-sm text-low">{item.task.description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label={t('actions.close')}
            onClick={onClose}
            className="shrink-0 rounded-sm p-half text-low hover:text-normal"
          >
            <XIcon className="size-icon-sm" weight="bold" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TaskPipelinePanel taskId={item.task.id} />
        </div>
      </aside>
    </div>
  );
});

TaskDetailDrawer.displayName = 'TaskDetailDrawer';

/**
 * Dev 10x local board: a SQLite-backed task board, reachable without signing
 * in, that renders the gated pipeline. Columns are grouped by pipeline stage
 * (plus an "Unassigned" column for tasks with no flow and a "Complete" column
 * for finished pipelines).
 */
export function LocalBoardPage() {
  const { t } = useTranslation('common');
  const queryClient = useQueryClient();

  const { data: flows, isLoading: flowsLoading } = useFlows();
  const { data: tasks, isLoading: tasksLoading, isError } = useLocalTasks();
  const createTask = useCreateLocalTask();

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [title, setTitle] = useState('');

  const stages = useMemo<Stage[]>(() => {
    const template =
      flows?.templates.find((tpl) => tpl.key === DEFAULT_FLOW_KEY) ??
      flows?.templates[0];
    return template?.stages ?? [];
  }, [flows]);

  const columns = useMemo(
    () => buildColumns(stages, tasks ?? []),
    [stages, tasks]
  );

  const selectedItem = useMemo(
    () => tasks?.find((item) => item.task.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  // Seed the pipeline cache for the open task so the reused panel renders
  // immediately (it still refetches itself after gate mutations).
  useEffect(() => {
    if (selectedItem) {
      queryClient.setQueryData(
        pipelineKeys.byTask(selectedItem.task.id),
        selectedItem.pipeline
      );
    }
  }, [selectedItem, queryClient]);

  // Watch the open task's pipeline; when a gate action changes it, refresh the
  // board list so the card re-groups into its new stage column.
  const { data: selectedPipeline } = usePipeline(selectedTaskId ?? undefined);
  const selectedPipelineUpdatedAt = selectedPipeline?.updated_at ?? null;
  useEffect(() => {
    if (!selectedTaskId) return;
    queryClient.invalidateQueries({ queryKey: localBoardKeys.tasks });
  }, [selectedTaskId, selectedPipelineUpdatedAt, queryClient]);

  const handleCreate = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const trimmed = title.trim();
      if (!trimmed || createTask.isPending) return;
      createTask.mutate(
        { title: trimmed, description: null },
        {
          onSuccess: () => {
            setTitle('');
            setIsComposing(false);
          },
        }
      );
    },
    [title, createTask]
  );

  const isLoading = flowsLoading || tasksLoading;
  const hasTasks = (tasks?.length ?? 0) > 0;

  return (
    <div className="flex h-screen flex-col bg-primary text-normal">
      <header className="flex flex-col gap-base border-b border-border p-base">
        <div className="flex items-center justify-between gap-base">
          <div className="flex min-w-0 items-center gap-base">
            <Link
              to="/workspaces"
              className="flex items-center gap-half text-sm text-low hover:text-normal"
            >
              <ArrowLeftIcon className="size-icon-sm" />
              {t('board.backToWorkspaces')}
            </Link>
            <div className="flex min-w-0 flex-col">
              <h1 className="truncate text-lg font-semibold text-high">
                {t('board.title')}
              </h1>
              <p className="truncate text-xs text-low">{t('board.subtitle')}</p>
            </div>
          </div>
          <Button
            variant="default"
            size="sm"
            onClick={() => setIsComposing((value) => !value)}
          >
            <PlusIcon className="size-icon-xs mr-half" />
            {t('board.newTask')}
          </Button>
        </div>

        {isComposing && (
          <form onSubmit={handleCreate} className="flex items-center gap-base">
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('board.newTaskPlaceholder')}
              aria-label={t('board.newTaskPlaceholder')}
              className={cn(
                'flex-1 rounded-md border border-border bg-primary px-base py-half',
                'text-sm text-normal placeholder:text-low/60',
                'focus:border-brand focus:outline-none'
              )}
            />
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={!title.trim() || createTask.isPending}
            >
              {createTask.isPending && (
                <SpinnerIcon className="size-icon-xs mr-half animate-spin" />
              )}
              {t('board.create')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setTitle('');
                setIsComposing(false);
              }}
            >
              {t('actions.cancel')}
            </Button>
          </form>
        )}
        {createTask.isError && (
          <p className="text-xs text-error">{t('board.createError')}</p>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <SpinnerIcon className="size-6 animate-spin text-low" />
          </div>
        ) : isError ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-error">{t('board.loadError')}</p>
          </div>
        ) : (
          <div className="flex h-full flex-col gap-base overflow-hidden p-base">
            {!hasTasks && (
              <p className="text-sm text-low">{t('board.emptyHint')}</p>
            )}
            <div className="flex flex-1 gap-base overflow-x-auto pb-base">
              {columns.map((column) => (
                <BoardColumn
                  key={column.key}
                  column={column}
                  activeTaskId={selectedTaskId}
                  onOpenTask={setSelectedTaskId}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedItem && (
        <TaskDetailDrawer
          item={selectedItem}
          onClose={() => setSelectedTaskId(null)}
        />
      )}
    </div>
  );
}
