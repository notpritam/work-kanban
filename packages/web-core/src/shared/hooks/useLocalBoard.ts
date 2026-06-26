import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { tasksApi, flowsApi } from '@/shared/lib/api';
import type {
  CreateTaskRequest,
  FlowTemplatesConfig,
  Task,
  TaskWithPipeline,
} from 'shared/types';

export const localBoardKeys = {
  tasks: ['local-board', 'tasks'] as const,
  flows: ['local-board', 'flows'] as const,
};

/** Fetch all local tasks, each paired with its pipeline state. */
export function useLocalTasks() {
  return useQuery<TaskWithPipeline[]>({
    queryKey: localBoardKeys.tasks,
    queryFn: () => tasksApi.list(),
    refetchOnWindowFocus: false,
  });
}

/** Fetch the configured flow templates used to render board columns. */
export function useFlows() {
  return useQuery<FlowTemplatesConfig>({
    queryKey: localBoardKeys.flows,
    queryFn: () => flowsApi.list(),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Create a local task and refresh the board on success. */
export function useCreateLocalTask(): UseMutationResult<
  Task,
  unknown,
  CreateTaskRequest
> {
  const queryClient = useQueryClient();

  return useMutation<Task, unknown, CreateTaskRequest>({
    mutationFn: (data) => tasksApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: localBoardKeys.tasks });
    },
  });
}
