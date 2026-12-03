export interface GoogleTaskList {
  id: string;
  title: string;
  updated?: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
  completed?: string;
  updated?: string;
  position?: string;
}

export class GoogleTasksAuthError extends Error {
  constructor(message = 'Google Tasks authorization expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GoogleTasksAuthError';
  }
}

const TASKS_BASE_URL = 'https://tasks.googleapis.com/tasks/v1';

async function tasksRequest<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${TASKS_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new GoogleTasksAuthError();
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg =
      json?.error?.message ||
      (typeof text === 'string' && text.trim()) ||
      `Google Tasks request failed (HTTP ${res.status})`;
    throw new Error(msg);
  }

  return json as T;
}

export async function listTaskLists(accessToken: string): Promise<GoogleTaskList[]> {
  const data = await tasksRequest<{ items?: GoogleTaskList[] }>(
    accessToken,
    '/users/@me/lists?maxResults=50'
  );
  return Array.isArray(data?.items) ? data.items : [];
}

export async function createTaskList(
  accessToken: string,
  title: string
): Promise<GoogleTaskList> {
  return tasksRequest<GoogleTaskList>(accessToken, '/users/@me/lists', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
}

export async function updateTaskList(
  accessToken: string,
  taskListId: string,
  title: string
): Promise<GoogleTaskList> {
  return tasksRequest<GoogleTaskList>(
    accessToken,
    `/users/@me/lists/${encodeURIComponent(taskListId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }
  );
}

export async function deleteTaskList(
  accessToken: string,
  taskListId: string
): Promise<void> {
  return tasksRequest<void>(
    accessToken,
    `/users/@me/lists/${encodeURIComponent(taskListId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function listTasks(
  accessToken: string,
  taskListId: string
): Promise<GoogleTaskItem[]> {
  const data = await tasksRequest<{ items?: GoogleTaskItem[] }>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks?showCompleted=true&showHidden=true&maxResults=100`
  );
  return Array.isArray(data?.items) ? data.items : [];
}

export async function createTask(
  accessToken: string,
  taskListId: string,
  payload: { title: string; notes?: string; due?: string }
): Promise<GoogleTaskItem> {
  return tasksRequest<GoogleTaskItem>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks`,
    {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        ...(payload.notes ? { notes: payload.notes } : {}),
        ...(payload.due ? { due: payload.due } : {}),
      }),
    }
  );
}

export async function updateTask(
  accessToken: string,
  taskListId: string,
  taskId: string,
  payload: Partial<Pick<GoogleTaskItem, 'title' | 'notes' | 'status' | 'due'>>
): Promise<GoogleTaskItem> {
  return tasksRequest<GoogleTaskItem>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteTask(
  accessToken: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  return tasksRequest<void>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'DELETE',
    }
  );
}
