import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { pipelinesApi } from '@/shared/lib/api';
import { DEFAULT_FLOW_KEY } from '@/shared/lib/pipeline';
import type { TaskPipelineState, TransitionResult } from 'shared/types';

export const pipelineKeys = {
  all: ['pipeline'] as const,
  byTask: (taskId: string | undefined) => ['pipeline', taskId] as const,
};

type QueryOptions = {
  enabled?: boolean;
};

/**
 * Fetch the pipeline state for a task. Resolves to `null` when the task has no
 * flow assigned (the backend reports this as a 4xx, surfaced here as "no
 * pipeline" rather than an error so callers can offer an "assign flow"
 * affordance).
 */
export function usePipeline(taskId?: string, opts?: QueryOptions) {
  const enabled = (opts?.enabled ?? true) && !!taskId;

  return useQuery<TaskPipelineState | null>({
    queryKey: pipelineKeys.byTask(taskId),
    queryFn: () => pipelinesApi.get(taskId!),
    enabled,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
}

export interface AssignFlowVariables {
  flowKey?: string;
  version?: number | null;
}

/** Assign a flow template to a task (defaults to the `feature` template). */
export function useAssignFlow(
  taskId?: string
): UseMutationResult<TaskPipelineState, unknown, AssignFlowVariables | void> {
  const queryClient = useQueryClient();

  return useMutation<TaskPipelineState, unknown, AssignFlowVariables | void>({
    mutationFn: (variables) => {
      if (!taskId) throw new Error('Task id is not set');
      const vars = variables ?? {};
      return pipelinesApi.assign(taskId, {
        flow_key: vars.flowKey ?? DEFAULT_FLOW_KEY,
        version: vars.version ?? null,
      });
    },
    onSuccess: (pipeline) => {
      if (!taskId) return;
      queryClient.setQueryData(pipelineKeys.byTask(taskId), pipeline);
      queryClient.invalidateQueries({
        queryKey: pipelineKeys.byTask(taskId),
      });
    },
  });
}

/** Attempt to advance the task past its current stage's gate. */
export function useTransitionStage(
  taskId?: string
): UseMutationResult<TransitionResult, unknown, void> {
  const queryClient = useQueryClient();

  return useMutation<TransitionResult, unknown, void>({
    mutationFn: () => {
      if (!taskId) throw new Error('Task id is not set');
      return pipelinesApi.transition(taskId);
    },
    onSuccess: () => {
      if (!taskId) return;
      queryClient.invalidateQueries({
        queryKey: pipelineKeys.byTask(taskId),
      });
    },
  });
}

/** Approve a blocked human-approval gate by stage key. */
export function useApproveGate(
  taskId?: string
): UseMutationResult<TaskPipelineState, unknown, string> {
  const queryClient = useQueryClient();

  return useMutation<TaskPipelineState, unknown, string>({
    mutationFn: (stageKey) => {
      if (!taskId) throw new Error('Task id is not set');
      return pipelinesApi.approveGate(taskId, stageKey);
    },
    onSuccess: (pipeline) => {
      if (!taskId) return;
      queryClient.setQueryData(pipelineKeys.byTask(taskId), pipeline);
      queryClient.invalidateQueries({
        queryKey: pipelineKeys.byTask(taskId),
      });
    },
  });
}
