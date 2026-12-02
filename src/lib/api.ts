import type { SampleRepositoryPreset, TaskPackage } from '../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return payload as T;
}

export async function fetchTasks(): Promise<TaskPackage[]> {
  const data = await requestJson<{ tasks: TaskPackage[] }>('/api/tasks');
  return data.tasks;
}

export async function fetchTaskById(id: string): Promise<TaskPackage> {
  const data = await requestJson<{ task: TaskPackage }>(`/api/tasks/${encodeURIComponent(id)}`);
  return data.task;
}

export async function fetchPresets(): Promise<SampleRepositoryPreset[]> {
  const data = await requestJson<{ presets: SampleRepositoryPreset[] }>('/api/presets');
  return data.presets;
}

export async function createTaskAnalysis(input: {
  repoUrl: string;
  branch: string;
  featureFocus?: string;
  autoStart: boolean;
}): Promise<TaskPackage> {
  const data = await requestJson<{ task: TaskPackage }>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.task;
}

export async function startTaskPipeline(taskId: string): Promise<void> {
  await requestJson(`/api/tasks/${encodeURIComponent(taskId)}/run`, {
    method: 'POST',
  });
}

export async function revalidateTaskPackage(taskId: string): Promise<TaskPackage> {
  const data = await requestJson<{ task: TaskPackage }>(
    `/api/tasks/${encodeURIComponent(taskId)}/revalidate`,
    { method: 'POST' }
  );
  return data.task;
}

export async function deleteTaskPackage(taskId: string): Promise<void> {
  await requestJson(`/api/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}
