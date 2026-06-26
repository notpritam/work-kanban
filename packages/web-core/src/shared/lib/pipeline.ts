import type {
  GateKind,
  GateResult,
  Stage,
  TaskPipelineState,
} from 'shared/types';

/** Default flow template key used when assigning a pipeline to a task. */
export const DEFAULT_FLOW_KEY = 'feature';

/**
 * UI-facing status for a single stage, derived from the pipeline's current
 * index + recorded gate results. The backend does not store a per-stage
 * status, so we compute it here for display.
 */
export type StageStatus = 'done' | 'current' | 'pending' | 'awaiting_approval';

export interface DerivedStage {
  stage: Stage;
  index: number;
  status: StageStatus;
  gateResult: GateResult | null;
}

export interface DerivedPipeline {
  stages: DerivedStage[];
  currentIndex: number;
  total: number;
  /** The stage the pipeline is currently sitting on, or null when complete. */
  currentStage: Stage | null;
  currentStatus: StageStatus | null;
  /** True once the final stage's gate has passed. */
  isComplete: boolean;
  /** Number of stages whose gate has passed. */
  doneCount: number;
}

/**
 * Translate a raw {@link TaskPipelineState} into per-stage display statuses.
 *
 * - stages before the current index are `done`
 * - stages after the current index are `pending`
 * - the current stage is `awaiting_approval` when it is a human-approval gate
 *   that has not yet been approved, otherwise `current`
 * - when the last stage's gate has passed the whole pipeline is `isComplete`
 *   and every stage reports `done`
 */
export function derivePipeline(state: TaskPipelineState): DerivedPipeline {
  const total = state.stages.length;
  const currentIndex = state.current_stage_index;
  const lastIndex = total - 1;
  const lastStage = total > 0 ? state.stages[lastIndex] : undefined;
  const lastResult = lastStage
    ? (state.gate_results[lastStage.key] ?? null)
    : null;
  const isComplete =
    total > 0 && currentIndex >= lastIndex && lastResult?.status === 'passed';

  const stages: DerivedStage[] = state.stages.map((stage, index) => {
    const gateResult = state.gate_results[stage.key] ?? null;
    let status: StageStatus;
    if (isComplete || index < currentIndex) {
      status = 'done';
    } else if (index > currentIndex) {
      status = 'pending';
    } else {
      status =
        stage.gate === 'human_approval' && gateResult?.status !== 'approved'
          ? 'awaiting_approval'
          : 'current';
    }
    return { stage, index, status, gateResult };
  });

  return {
    stages,
    currentIndex,
    total,
    currentStage: isComplete ? null : (state.stages[currentIndex] ?? null),
    currentStatus: isComplete ? null : (stages[currentIndex]?.status ?? null),
    isComplete,
    doneCount: isComplete ? total : currentIndex,
  };
}

/** i18n key (under the `common` namespace) for a gate kind's short label. */
export function gateKindLabelKey(gate: GateKind): string {
  switch (gate) {
    case 'auto':
      return 'pipeline.gateAuto';
    case 'human_approval':
      return 'pipeline.gateHumanApproval';
    case 'command':
      return 'pipeline.gateCommand';
  }
}

/**
 * i18n key (under the `common` namespace) for a pipeline stage's display
 * label, looked up by the backend stage key. Render with a `defaultValue` of
 * the backend-provided `stage.label` so unknown/custom stages still show a
 * sensible label.
 */
export function stageLabelKey(stageKey: string): string {
  return `pipeline.stages.${stageKey}`;
}

/** i18n key (under the `common` namespace) for a stage's status label. */
export function stageStatusLabelKey(status: StageStatus): string {
  switch (status) {
    case 'done':
      return 'pipeline.statusDone';
    case 'current':
      return 'pipeline.statusCurrent';
    case 'pending':
      return 'pipeline.statusPending';
    case 'awaiting_approval':
      return 'pipeline.awaitingApproval';
  }
}
