import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Archive,
  Calendar,
  Check,
  CheckSquare,
  Edit3,
  FolderPlus,
  ListTodo,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTrading } from '../context/TradingContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  GoogleTaskItem,
  GoogleTaskList,
  GoogleTasksAuthError,
  createTask,
  createTaskList,
  deleteTask,
  deleteTaskList,
  listTaskLists,
  listTasks,
  updateTask,
  updateTaskList,
} from '../lib/googleTasks';

interface TaskNoteMeta {
  id: string;
  ownerId: string;
  googleTaskId: string;
  taskListId: string;
  title: string;
  symbol?: string;
  priority: 'low' | 'medium' | 'high';
  status: 'active' | 'archived';
  notes?: string;
}

type PendingMutation =
  | {
      kind: 'TOGGLE_TASK';
      listId: string;
      task: GoogleTaskItem;
      nextStatus: 'completed' | 'needsAction';
    }
  | {
      kind: 'EDIT_TASK';
      listId: string;
      task: GoogleTaskItem;
      nextTitle: string;
      nextNotes: string;
      nextDue?: string;
    }
  | {
      kind: 'DELETE_TASK';
      listId: string;
      task: GoogleTaskItem;
    }
  | {
      kind: 'RENAME_LIST';
      list: GoogleTaskList;
      nextTitle: string;
    }
  | {
      kind: 'DELETE_LIST';
      list: GoogleTaskList;
    };

function toSafeTaskNoteId(googleTaskId: string): string {
  const cleaned = googleTaskId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `task_${Date.now()}`;
}

function formatDueDateInput(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function toRfc3339Due(dateStr: string): string | undefined {
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  return `${trimmed}T00:00:00.000Z`;
}

export const GoogleTasksView: React.FC = () => {
  const {
    user,
    loading: authLoading,
    googleAccessToken,
    needsAuth,
    authError,
    signInWithGoogle,
    clearGoogleAccessToken,
  } = useAuth();
  const { activeSymbol } = useTrading();

  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [isLoadingLists, setIsLoadingLists] = useState(false);
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');

  // New list & rename list state
  const [newListTitle, setNewListTitle] = useState('');
  const [showNewListForm, setShowNewListForm] = useState(false);
  const [renamingListTitle, setRenamingListTitle] = useState('');
  const [isRenamingList, setIsRenamingList] = useState(false);

  // New task form
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskNotes, setNewTaskNotes] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskSymbol, setNewTaskSymbol] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');

  // Edit task drawer/modal
  const [editingTask, setEditingTask] = useState<GoogleTaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDue, setEditDue] = useState('');

  // Mandatory confirmation dialog for every mutating/destructive operation
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);

  // Firestore synced trading desk metadata
  const [taskMetaByGoogleId, setTaskMetaByGoogleId] = useState<Record<string, TaskNoteMeta>>({});
  const [activeNoteEditorTask, setActiveNoteEditorTask] = useState<GoogleTaskItem | null>(null);
  const [deskSymbol, setDeskSymbol] = useState('');
  const [deskPriority, setDeskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [deskNotes, setDeskNotes] = useState('');

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof GoogleTasksAuthError) {
        clearGoogleAccessToken();
        setErrorMessage(err.message);
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to communicate with Google Tasks.');
    },
    [clearGoogleAccessToken]
  );

  const loadLists = useCallback(
    async (token: string) => {
      setIsLoadingLists(true);
      setErrorMessage(null);
      try {
        const lists = await listTaskLists(token);
        setTaskLists(lists);
        if (lists.length > 0) {
          setSelectedListId((prev) =>
            prev && lists.some((l) => l.id === prev) ? prev : lists[0].id
          );
        } else {
          setSelectedListId('');
          setTasks([]);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsLoadingLists(false);
      }
    },
    [handleApiError]
  );

  const loadTasksForList = useCallback(
    async (token: string, listId: string) => {
      if (!listId) return;
      setIsLoadingTasks(true);
      setErrorMessage(null);
      try {
        const items = await listTasks(token, listId);
        setTasks(items);
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsLoadingTasks(false);
      }
    },
    [handleApiError]
  );

  useEffect(() => {
    if (googleAccessToken) {
      void loadLists(googleAccessToken);
    } else {
      setTaskLists([]);
      setTasks([]);
    }
  }, [googleAccessToken, loadLists]);

  useEffect(() => {
    if (googleAccessToken && selectedListId) {
      void loadTasksForList(googleAccessToken, selectedListId);
    }
  }, [googleAccessToken, selectedListId, loadTasksForList]);

  // Real-time Firestore listener for user-owned trading desk notes
  useEffect(() => {
    if (authLoading || !user) {
      setTaskMetaByGoogleId({});
      return;
    }

    const notesPath = `users/${user.uid}/taskNotes`;
    const q = query(
      collection(db, 'users', user.uid, 'taskNotes'),
      where('ownerId', '==', user.uid),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const map: Record<string, TaskNoteMeta> = {};
        for (const snap of snapshot.docs) {
          const data = snap.data() as Omit<TaskNoteMeta, 'id'>;
          if (data?.googleTaskId) {
            map[data.googleTaskId] = {
              id: snap.id,
              ownerId: data.ownerId,
              googleTaskId: data.googleTaskId,
              taskListId: data.taskListId,
              title: data.title,
              symbol: data.symbol,
              priority: data.priority || 'medium',
              status: data.status || 'active',
              notes: data.notes,
            };
          }
        }
        setTaskMetaByGoogleId(map);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notesPath);
      }
    );

    return () => unsubscribe();
  }, [authLoading, user]);

  const upsertDeskNote = useCallback(
    async (params: {
      googleTaskId: string;
      taskListId: string;
      title: string;
      symbol?: string;
      priority: 'low' | 'medium' | 'high';
      notes?: string;
    }) => {
      if (!user || !user.emailVerified || !user.email) return;

      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      try {
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            email: user.email.trim().slice(0, 320),
            ...(user.displayName ? { displayName: user.displayName.trim().slice(0, 120) } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, userPath);
      }

      const safeId = toSafeTaskNoteId(params.googleTaskId);
      const notePath = `users/${user.uid}/taskNotes/${safeId}`;
      const noteRef = doc(db, 'users', user.uid, 'taskNotes', safeId);

      const safeTitle = params.title.trim().slice(0, 200) || 'Untitled task';
      const safeSymbol = (params.symbol || '').trim().slice(0, 32);
      const safeNotes = (params.notes || '').trim().slice(0, 1000);

      try {
        const existingSnap = await getDoc(noteRef);
        if (!existingSnap.exists()) {
          await setDoc(noteRef, {
            ownerId: user.uid,
            googleTaskId: params.googleTaskId.slice(0, 128),
            taskListId: params.taskListId.slice(0, 128),
            title: safeTitle,
            ...(safeSymbol ? { symbol: safeSymbol } : {}),
            priority: params.priority,
            status: 'active',
            ...(safeNotes ? { notes: safeNotes } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (existingSnap.data()?.status !== 'archived') {
          await updateDoc(noteRef, {
            title: safeTitle,
            ...(safeSymbol ? { symbol: safeSymbol } : {}),
            priority: params.priority,
            ...(safeNotes ? { notes: safeNotes } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, notePath);
      }
    },
    [user]
  );

  const archiveOrDeleteDeskNote = useCallback(
    async (taskNoteId: string, mode: 'archive' | 'delete') => {
      if (!user) return;
      const notePath = `users/${user.uid}/taskNotes/${taskNoteId}`;
      const noteRef = doc(db, 'users', user.uid, 'taskNotes', taskNoteId);
      try {
        if (mode === 'delete') {
          await deleteDoc(noteRef);
        } else {
          await updateDoc(noteRef, {
            status: 'archived',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(
          error,
          mode === 'delete' ? OperationType.DELETE : OperationType.UPDATE,
          notePath
        );
      }
    },
    [user]
  );

  const handleCreateTaskList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleAccessToken || !newListTitle.trim()) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createTaskList(googleAccessToken, newListTitle.trim());
      setTaskLists((prev) => [...prev, created]);
      setSelectedListId(created.id);
      setNewListTitle('');
      setShowNewListForm(false);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleAccessToken || !selectedListId || !newTaskTitle.trim()) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createTask(googleAccessToken, selectedListId, {
        title: newTaskTitle.trim(),
        notes: newTaskNotes.trim() || undefined,
        due: toRfc3339Due(newTaskDue),
      });
      setTasks((prev) => [created, ...prev]);

      if (newTaskSymbol.trim() || newTaskPriority !== 'medium') {
        await upsertDeskNote({
          googleTaskId: created.id,
          taskListId: selectedListId,
          title: created.title,
          symbol: newTaskSymbol.trim() || activeSymbol?.symbol,
          priority: newTaskPriority,
          notes: newTaskNotes.trim(),
        });
      }

      setNewTaskTitle('');
      setNewTaskNotes('');
      setNewTaskDue('');
      setNewTaskSymbol('');
      setNewTaskPriority('medium');
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const executePendingMutation = async () => {
    if (!pendingMutation || !googleAccessToken) return;
    const mutation = pendingMutation;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      if (mutation.kind === 'TOGGLE_TASK') {
        const updated = await updateTask(
          googleAccessToken,
          mutation.listId,
          mutation.task.id,
          { status: mutation.nextStatus }
        );
        setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      } else if (mutation.kind === 'EDIT_TASK') {
        const updated = await updateTask(
          googleAccessToken,
          mutation.listId,
          mutation.task.id,
          {
            title: mutation.nextTitle,
            notes: mutation.nextNotes,
            ...(mutation.nextDue ? { due: mutation.nextDue } : {}),
          }
        );
        setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        setEditingTask(null);
      } else if (mutation.kind === 'DELETE_TASK') {
        await deleteTask(googleAccessToken, mutation.listId, mutation.task.id);
        setTasks((prev) => prev.filter((t) => t.id !== mutation.task.id));
        const linkedMeta = taskMetaByGoogleId[mutation.task.id];
        if (linkedMeta) {
          await archiveOrDeleteDeskNote(linkedMeta.id, 'delete');
        }
      } else if (mutation.kind === 'RENAME_LIST') {
        const updated = await updateTaskList(
          googleAccessToken,
          mutation.list.id,
          mutation.nextTitle
        );
        setTaskLists((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        setIsRenamingList(false);
      } else if (mutation.kind === 'DELETE_LIST') {
        await deleteTaskList(googleAccessToken, mutation.list.id);
        const remaining = taskLists.filter((l) => l.id !== mutation.list.id);
        setTaskLists(remaining);
        setSelectedListId(remaining[0]?.id || '');
      }
      setPendingMutation(null);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedList = useMemo(
    () => taskLists.find((l) => l.id === selectedListId) || null,
    [taskLists, selectedListId]
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (statusFilter === 'pending') return task.status !== 'completed';
      if (statusFilter === 'completed') return task.status === 'completed';
      return true;
    });
  }, [tasks, statusFilter]);

  const mutationSummary = useMemo(() => {
    if (!pendingMutation) return null;
    switch (pendingMutation.kind) {
      case 'TOGGLE_TASK':
        return {
          title:
            pendingMutation.nextStatus === 'completed'
              ? 'Complete Google Task?'
              : 'Reopen Google Task?',
          description:
            pendingMutation.nextStatus === 'completed'
              ? `Mark "${pendingMutation.task.title}" as completed in your Google Tasks account?`
              : `Mark "${pendingMutation.task.title}" as pending in your Google Tasks account?`,
          confirmLabel:
            pendingMutation.nextStatus === 'completed' ? 'Mark Completed' : 'Reopen Task',
          danger: false,
        };
      case 'EDIT_TASK':
        return {
          title: 'Update Google Task?',
          description: `Save changes to "${pendingMutation.task.title}" (new title: "${pendingMutation.nextTitle}") in Google Tasks?`,
          confirmLabel: 'Save Changes',
          danger: false,
        };
      case 'DELETE_TASK':
        return {
          title: 'Delete Google Task?',
          description: `Permanently delete "${pendingMutation.task.title}" from Google Tasks? This action cannot be undone.`,
          confirmLabel: 'Delete Task',
          danger: true,
        };
      case 'RENAME_LIST':
        return {
          title: 'Rename Google Task List?',
          description: `Rename list "${pendingMutation.list.title}" to "${pendingMutation.nextTitle}"?`,
          confirmLabel: 'Rename List',
          danger: false,
        };
      case 'DELETE_LIST':
        return {
          title: 'Delete Google Task List?',
          description: `Permanently delete task list "${pendingMutation.list.title}" and all tasks inside it? This action cannot be undone.`,
          confirmLabel: 'Delete List',
          danger: true,
        };
    }
  }, [pendingMutation]);

  if (needsAuth) {
    return (
      <div className="max-w-3xl mx-auto p-4 md:p-8 pb-24 w-full">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto">
            <CheckSquare className="w-6 h-6" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Google Tasks Workspace
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Sign in with Google to view, organize, and manage your Google Tasks lists alongside
              your trading checklists and market priorities.
            </p>
          </div>

          {authError && (
            <div className="max-w-md mx-auto p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {authError}
            </div>
          )}

          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => {
                void signInWithGoogle();
              }}
              className="gsi-material-button inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-white hover:bg-slate-50 active:bg-slate-100 border border-[#747775] text-[#1f1f1f] text-sm font-medium shadow-xs transition-colors cursor-pointer"
            >
              <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="block w-full h-full"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">Sign in with Google</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 pb-24 w-full space-y-4">
      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-3">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="p-1 rounded hover:bg-rose-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Sidebar: Google Task Lists */}
        <aside className="lg:col-span-4 xl:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ListTodo className="w-4 h-4 text-blue-600" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Task Lists
              </h2>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => googleAccessToken && void loadLists(googleAccessToken)}
                title="Refresh lists"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLists ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setShowNewListForm((v) => !v)}
                title="Create new list"
                className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showNewListForm && (
            <form onSubmit={handleCreateTaskList} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newListTitle}
                onChange={(e) => setNewListTitle(e.target.value)}
                placeholder="New task list name..."
                maxLength={100}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={isSubmitting || !newListTitle.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          <div className="space-y-1">
            {taskLists.map((list) => {
              const active = list.id === selectedListId;
              return (
                <button
                  key={list.id}
                  type="button"
                  onClick={() => {
                    setSelectedListId(list.id);
                    setIsRenamingList(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0b1930] text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate">{list.title}</span>
                </button>
              );
            })}
            {!isLoadingLists && taskLists.length === 0 && (
              <div className="text-xs text-slate-400 py-4 text-center">No task lists found.</div>
            )}
          </div>
        </aside>

        {/* Main Workspace: Selected List Tasks + Trading Checklist Context */}
        <section className="lg:col-span-8 xl:col-span-9 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
            {/* List Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              {isRenamingList && selectedList ? (
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <input
                    type="text"
                    value={renamingListTitle}
                    onChange={(e) => setRenamingListTitle(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={!renamingListTitle.trim()}
                    onClick={() =>
                      setPendingMutation({
                        kind: 'RENAME_LIST',
                        list: selectedList,
                        nextTitle: renamingListTitle.trim(),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRenamingList(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                    {selectedList?.title || 'Select a Task List'}
                  </h1>
                  {selectedList && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingListTitle(selectedList.title);
                          setIsRenamingList(true);
                        }}
                        title="Rename task list"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {taskLists.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingMutation({
                              kind: 'DELETE_LIST',
                              list: selectedList,
                            })
                          }
                          title="Delete task list"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1.5">
                {(['all', 'pending', 'completed'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize cursor-pointer transition-colors ${
                      statusFilter === tab
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    googleAccessToken &&
                    selectedListId &&
                    void loadTasksForList(googleAccessToken, selectedListId)
                  }
                  title="Reload tasks"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTasks ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Add New Task Form */}
            {selectedListId && (
              <form
                onSubmit={handleCreateTask}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Add a trading or operational task to Google Tasks..."
                    maxLength={200}
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting || !newTaskTitle.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Task</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={newTaskNotes}
                    onChange={(e) => setNewTaskNotes(e.target.value)}
                    placeholder="Notes (optional)"
                    maxLength={500}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px]"
                  />
                  <input
                    type="date"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700"
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newTaskSymbol}
                      onChange={(e) => setNewTaskSymbol(e.target.value)}
                      placeholder={activeSymbol?.symbol || 'Symbol tag'}
                      maxLength={32}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px]"
                    />
                    <select
                      value={newTaskPriority}
                      onChange={(e) =>
                        setNewTaskPriority(e.target.value as 'low' | 'medium' | 'high')
                      }
                      className="px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Med</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                </div>
              </form>
            )}

            {/* Task List Items */}
            <div className="space-y-2">
              {filteredTasks.map((task) => {
                const isDone = task.status === 'completed';
                const linkedMeta = taskMetaByGoogleId[task.id];
                const dueLabel = formatDueDateInput(task.due);

                return (
                  <div
                    key={task.id}
                    className={`p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                      isDone
                        ? 'bg-slate-50/70 border-slate-200/70 opacity-75'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'TOGGLE_TASK',
                            listId: selectedListId,
                            task,
                            nextStatus: isDone ? 'needsAction' : 'completed',
                          })
                        }
                        title={isDone ? 'Mark as pending' : 'Mark as completed'}
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          isDone
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300 hover:border-blue-500'
                        }`}
                      >
                        {isDone && <Check className="w-3.5 h-3.5" />}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs sm:text-sm font-semibold break-words ${
                              isDone ? 'line-through text-slate-500' : 'text-slate-900'
                            }`}
                          >
                            {task.title || '(Untitled task)'}
                          </span>

                          {linkedMeta?.symbol && (
                            <span className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 font-mono text-[10px] font-bold">
                              {linkedMeta.symbol}
                            </span>
                          )}

                          {linkedMeta && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                linkedMeta.priority === 'high'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : linkedMeta.priority === 'low'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {linkedMeta.priority}
                            </span>
                          )}
                        </div>

                        {task.notes && (
                          <p className="text-[11px] text-slate-600 whitespace-pre-wrap break-words">
                            {task.notes}
                          </p>
                        )}

                        {linkedMeta?.notes && linkedMeta.notes !== task.notes && (
                          <p className="text-[11px] text-indigo-700 bg-indigo-50/70 px-2 py-1 rounded border border-indigo-100">
                            Desk Note: {linkedMeta.notes}
                          </p>
                        )}

                        {dueLabel && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500">
                            <Calendar className="w-3 h-3" />
                            <span>Due {dueLabel}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNoteEditorTask(task);
                          setDeskSymbol(linkedMeta?.symbol || activeSymbol?.symbol || '');
                          setDeskPriority(linkedMeta?.priority || 'medium');
                          setDeskNotes(linkedMeta?.notes || '');
                        }}
                        title="Attach / update trading desk note"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(task);
                          setEditTitle(task.title);
                          setEditNotes(task.notes || '');
                          setEditDue(formatDueDateInput(task.due));
                        }}
                        title="Edit Google Task"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'DELETE_TASK',
                            listId: selectedListId,
                            task,
                          })
                        }
                        title="Delete Google Task"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {!isLoadingTasks && filteredTasks.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-400">
                  No tasks match this filter in {selectedList?.title || 'this list'}.
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Edit Google Task Modal (triggers confirmation modal before mutating) */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">Edit Task Details</h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Title</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={200}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Notes</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  maxLength={1000}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Due Date</label>
                <input
                  type="date"
                  value={editDue}
                  onChange={(e) => setEditDue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!editTitle.trim()}
                onClick={() =>
                  setPendingMutation({
                    kind: 'EDIT_TASK',
                    listId: selectedListId,
                    task: editingTask,
                    nextTitle: editTitle.trim(),
                    nextNotes: editNotes.trim(),
                    nextDue: toRfc3339Due(editDue),
                  })
                }
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                Review &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trading Desk Note Modal (Firestore per-user metadata) */}
      {activeNoteEditorTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                Trading Desk Context
              </h3>
              <button
                type="button"
                onClick={() => setActiveNoteEditorTask(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 font-medium truncate">
              Task: {activeNoteEditorTask.title}
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Market Symbol
                  </label>
                  <input
                    type="text"
                    value={deskSymbol}
                    onChange={(e) => setDeskSymbol(e.target.value)}
                    placeholder="e.g. R_100"
                    maxLength={32}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Priority
                  </label>
                  <select
                    value={deskPriority}
                    onChange={(e) =>
                      setDeskPriority(e.target.value as 'low' | 'medium' | 'high')
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Execution Notes
                </label>
                <textarea
                  rows={3}
                  value={deskNotes}
                  onChange={(e) => setDeskNotes(e.target.value)}
                  maxLength={1000}
                  placeholder="Entry checklist, risk limit, or timing notes..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {taskMetaByGoogleId[activeNoteEditorTask.id] ? (
                <button
                  type="button"
                  onClick={() => {
                    const meta = taskMetaByGoogleId[activeNoteEditorTask.id];
                    if (meta) {
                      void archiveOrDeleteDeskNote(meta.id, 'archive').then(() =>
                        setActiveNoteEditorTask(null)
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-amber-700 hover:bg-amber-50 text-xs font-semibold cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive Note</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveNoteEditorTask(null)}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void upsertDeskNote({
                      googleTaskId: activeNoteEditorTask.id,
                      taskListId: selectedListId,
                      title: activeNoteEditorTask.title,
                      symbol: deskSymbol,
                      priority: deskPriority,
                      notes: deskNotes,
                    }).then(() => setActiveNoteEditorTask(null));
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Save Desk Note
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY User Confirmation Dialog before modifying or deleting Google Tasks data */}
      {pendingMutation && mutationSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  mutationSummary.danger
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-amber-50 text-amber-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900">
                  {mutationSummary.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {mutationSummary.description}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setPendingMutation(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  void executePendingMutation();
                }}
                className={`px-4 py-2 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  mutationSummary.danger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {isSubmitting ? 'Applying...' : mutationSummary.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
