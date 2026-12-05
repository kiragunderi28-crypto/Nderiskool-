import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Inbox,
  Mail,
  MailOpen,
  PenSquare,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  GmailAuthError,
  GmailLabel,
  GmailMessageSummary,
  createDraft,
  createLabel,
  getMessage,
  listLabels,
  listMessages,
  modifyMessageLabels,
  sendMessage,
  trashMessage,
} from '../lib/gmail';

type PendingGmailMutation =
  | {
      kind: 'SEND_EMAIL';
      to: string;
      subject: string;
      body: string;
    }
  | {
      kind: 'SAVE_DRAFT';
      to: string;
      subject: string;
      body: string;
    }
  | {
      kind: 'TRASH_MESSAGE';
      message: GmailMessageSummary;
    }
  | {
      kind: 'ARCHIVE_MESSAGE';
      message: GmailMessageSummary;
    }
  | {
      kind: 'TOGGLE_READ';
      message: GmailMessageSummary;
      markRead: boolean;
    }
  | {
      kind: 'TOGGLE_STAR';
      message: GmailMessageSummary;
      star: boolean;
    };

const SYSTEM_LABEL_ORDER = ['INBOX', 'STARRED', 'SENT', 'DRAFT', 'TRASH'];

function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  return (match ? match[1] : fromHeader).trim();
}

export const GmailView: React.FC = () => {
  const {
    googleAccessToken,
    needsAuth,
    authError,
    signInWithGoogle,
    clearGoogleAccessToken,
  } = useAuth();

  const [labels, setLabels] = useState<GmailLabel[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<string>('INBOX');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');

  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingMessageBody, setIsLoadingMessageBody] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // New label form
  const [showNewLabel, setShowNewLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');

  // Compose modal state
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  // Mandatory explicit confirmation dialog before any mutating/destructive Gmail API action
  const [pendingMutation, setPendingMutation] = useState<PendingGmailMutation | null>(null);

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof GmailAuthError) {
        clearGoogleAccessToken();
        setErrorMessage(err.message);
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to communicate with Gmail.');
    },
    [clearGoogleAccessToken]
  );

  const loadLabels = useCallback(
    async (token: string) => {
      try {
        const fetched = await listLabels(token);
        setLabels(fetched);
      } catch (err) {
        handleApiError(err);
      }
    },
    [handleApiError]
  );

  const loadMessages = useCallback(
    async (token: string, labelId: string, q: string) => {
      setIsLoadingMessages(true);
      setErrorMessage(null);
      try {
        const list = await listMessages(token, { labelId, q, maxResults: 20 });
        setMessages(list);
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsLoadingMessages(false);
      }
    },
    [handleApiError]
  );

  useEffect(() => {
    if (googleAccessToken) {
      void loadLabels(googleAccessToken);
    } else {
      setLabels([]);
      setMessages([]);
      setSelectedMessage(null);
    }
  }, [googleAccessToken, loadLabels]);

  useEffect(() => {
    if (googleAccessToken) {
      void loadMessages(googleAccessToken, selectedLabelId, appliedQuery);
    }
  }, [googleAccessToken, selectedLabelId, appliedQuery, loadMessages]);

  const handleOpenMessage = async (msg: GmailMessageSummary) => {
    if (!googleAccessToken) return;
    setSelectedMessage(msg);
    setIsLoadingMessageBody(true);
    setErrorMessage(null);
    try {
      const full = await getMessage(googleAccessToken, msg.id);
      setSelectedMessage(full);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsLoadingMessageBody(false);
    }
  };

  const handleCreateLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleAccessToken || !newLabelName.trim()) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createLabel(googleAccessToken, newLabelName.trim());
      setLabels((prev) => [...prev, created]);
      setNewLabelName('');
      setShowNewLabel(false);
      setSuccessBanner(`Created label "${created.name}".`);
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
    setSuccessBanner(null);

    try {
      if (mutation.kind === 'SEND_EMAIL') {
        await sendMessage(googleAccessToken, {
          to: mutation.to,
          subject: mutation.subject,
          body: mutation.body,
        });
        setIsComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setSuccessBanner(`Email sent to ${mutation.to}.`);
        void loadMessages(googleAccessToken, selectedLabelId, appliedQuery);
      } else if (mutation.kind === 'SAVE_DRAFT') {
        await createDraft(googleAccessToken, {
          to: mutation.to,
          subject: mutation.subject,
          body: mutation.body,
        });
        setIsComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setSuccessBanner(`Draft saved in Gmail.`);
        void loadMessages(googleAccessToken, selectedLabelId, appliedQuery);
      } else if (mutation.kind === 'TRASH_MESSAGE') {
        await trashMessage(googleAccessToken, mutation.message.id);
        setMessages((prev) => prev.filter((m) => m.id !== mutation.message.id));
        if (selectedMessage?.id === mutation.message.id) {
          setSelectedMessage(null);
        }
        setSuccessBanner(`Moved "${mutation.message.subject}" to Trash.`);
      } else if (mutation.kind === 'ARCHIVE_MESSAGE') {
        await modifyMessageLabels(googleAccessToken, mutation.message.id, [], ['INBOX']);
        if (selectedLabelId === 'INBOX') {
          setMessages((prev) => prev.filter((m) => m.id !== mutation.message.id));
          if (selectedMessage?.id === mutation.message.id) {
            setSelectedMessage(null);
          }
        }
        setSuccessBanner(`Archived "${mutation.message.subject}".`);
      } else if (mutation.kind === 'TOGGLE_READ') {
        await modifyMessageLabels(
          googleAccessToken,
          mutation.message.id,
          mutation.markRead ? [] : ['UNREAD'],
          mutation.markRead ? ['UNREAD'] : []
        );
        setMessages((prev) =>
          prev.map((m) =>
            m.id === mutation.message.id ? { ...m, isUnread: !mutation.markRead } : m
          )
        );
        if (selectedMessage?.id === mutation.message.id) {
          setSelectedMessage((prev) => (prev ? { ...prev, isUnread: !mutation.markRead } : null));
        }
      } else if (mutation.kind === 'TOGGLE_STAR') {
        await modifyMessageLabels(
          googleAccessToken,
          mutation.message.id,
          mutation.star ? ['STARRED'] : [],
          mutation.star ? [] : ['STARRED']
        );
        setMessages((prev) =>
          prev.map((m) => (m.id === mutation.message.id ? { ...m, isStarred: mutation.star } : m))
        );
        if (selectedMessage?.id === mutation.message.id) {
          setSelectedMessage((prev) => (prev ? { ...prev, isStarred: mutation.star } : null));
        }
      }

      setPendingMutation(null);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const sortedLabels = useMemo(() => {
    const system = SYSTEM_LABEL_ORDER.map((id) => labels.find((l) => l.id === id)).filter(
      (l): l is GmailLabel => Boolean(l)
    );
    const custom = labels
      .filter((l) => l.type === 'user')
      .sort((a, b) => a.name.localeCompare(b.name));
    return { system, custom };
  }, [labels]);

  const mutationSummary = useMemo(() => {
    if (!pendingMutation) return null;
    switch (pendingMutation.kind) {
      case 'SEND_EMAIL':
        return {
          title: 'Send Email via Gmail?',
          description: `Send email to "${pendingMutation.to}" with subject "${pendingMutation.subject}"?`,
          confirmLabel: 'Send Email',
          danger: false,
        };
      case 'SAVE_DRAFT':
        return {
          title: 'Save Gmail Draft?',
          description: `Save draft to "${pendingMutation.to || '(no recipient)'}" with subject "${pendingMutation.subject || '(no subject)'}" in Gmail?`,
          confirmLabel: 'Save Draft',
          danger: false,
        };
      case 'TRASH_MESSAGE':
        return {
          title: 'Move Message to Trash?',
          description: `Move "${pendingMutation.message.subject}" from ${pendingMutation.message.from} to Gmail Trash?`,
          confirmLabel: 'Move to Trash',
          danger: true,
        };
      case 'ARCHIVE_MESSAGE':
        return {
          title: 'Archive Gmail Message?',
          description: `Remove "${pendingMutation.message.subject}" from your Inbox (archive)?`,
          confirmLabel: 'Archive Message',
          danger: false,
        };
      case 'TOGGLE_READ':
        return {
          title: pendingMutation.markRead ? 'Mark as Read?' : 'Mark as Unread?',
          description: `Update read status for "${pendingMutation.message.subject}" in Gmail?`,
          confirmLabel: pendingMutation.markRead ? 'Mark Read' : 'Mark Unread',
          danger: false,
        };
      case 'TOGGLE_STAR':
        return {
          title: pendingMutation.star ? 'Star Message?' : 'Remove Star?',
          description: `${pendingMutation.star ? 'Add star to' : 'Remove star from'} "${pendingMutation.message.subject}" in Gmail?`,
          confirmLabel: pendingMutation.star ? 'Star Message' : 'Remove Star',
          danger: false,
        };
    }
  }, [pendingMutation]);

  if (needsAuth) {
    return (
      <div className="max-w-3xl mx-auto p-4 md:p-8 pb-24 w-full">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">Gmail Workspace</h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Sign in with Google to read, search, organize, draft, and send emails directly from
              your Gmail account with explicit confirmation before sending or updating messages.
            </p>
          </div>

          {(authError || errorMessage) && (
            <div className="max-w-md mx-auto p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {errorMessage || authError}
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

      {successBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-3">
          <span>{successBanner}</span>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="p-1 rounded hover:bg-emerald-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Sidebar: Compose & Gmail Labels */}
        <aside className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-4 h-fit">
          <button
            type="button"
            onClick={() => {
              setComposeTo('');
              setComposeSubject('');
              setComposeBody('');
              setIsComposeOpen(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0b1930] hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
          >
            <PenSquare className="w-4 h-4 text-emerald-400" />
            <span>Compose Email</span>
          </button>

          <div className="space-y-1">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Mailboxes
            </div>
            {(sortedLabels.system.length > 0
              ? sortedLabels.system
              : [
                  { id: 'INBOX', name: 'INBOX' },
                  { id: 'STARRED', name: 'STARRED' },
                  { id: 'SENT', name: 'SENT' },
                  { id: 'DRAFT', name: 'DRAFT' },
                  { id: 'TRASH', name: 'TRASH' },
                ]
            ).map((lbl) => {
              const active = selectedLabelId === lbl.id;
              return (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => {
                    setSelectedLabelId(lbl.id);
                    setSelectedMessage(null);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    active ? 'bg-rose-50 text-rose-700' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2 capitalize">
                    <Inbox className="w-3.5 h-3.5" />
                    <span>{lbl.name.toLowerCase()}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-2">
            <div className="flex items-center justify-between px-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Labels
              </span>
              <button
                type="button"
                onClick={() => setShowNewLabel((v) => !v)}
                title="Create Gmail label"
                className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {showNewLabel && (
              <form onSubmit={handleCreateLabel} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="Label name..."
                  maxLength={64}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !newLabelName.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Add
                </button>
              </form>
            )}

            <div className="space-y-1 max-h-48 overflow-y-auto">
              {sortedLabels.custom.map((lbl) => (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => {
                    setSelectedLabelId(lbl.id);
                    setSelectedMessage(null);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    selectedLabelId === lbl.id
                      ? 'bg-rose-50 text-rose-700 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Tag className="w-3 h-3 shrink-0" />
                  <span className="truncate">{lbl.name}</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Content: Message List & Reader */}
        <section className="lg:col-span-9 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          {/* Search & Refresh Toolbar */}
          <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center gap-2 justify-between">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedQuery(searchQuery);
              }}
              className="flex items-center gap-2 flex-1 min-w-[220px]"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Gmail messages (e.g. from:deriv, KCB, invoice)..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                Search
              </button>
              {appliedQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setAppliedQuery('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() =>
                googleAccessToken && void loadMessages(googleAccessToken, selectedLabelId, appliedQuery)
              }
              title="Refresh messages"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingMessages ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 min-h-[480px]">
            {/* Message List */}
            <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-slate-100 divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {messages.map((msg) => {
                const isActive = selectedMessage?.id === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => {
                      void handleOpenMessage(msg);
                    }}
                    className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors cursor-pointer space-y-1 ${
                      isActive ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs truncate ${
                          msg.isUnread ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-700'
                        }`}
                      >
                        {msg.from}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {msg.isStarred && <Star className="w-3 h-3 text-amber-500 fill-current" />}
                        {msg.isUnread && <span className="w-2 h-2 rounded-full bg-blue-600" />}
                      </div>
                    </div>
                    <div
                      className={`text-xs truncate ${
                        msg.isUnread ? 'font-bold text-slate-900' : 'font-medium text-slate-800'
                      }`}
                    >
                      {msg.subject}
                    </div>
                    <div className="text-[11px] text-slate-500 line-clamp-1">{msg.snippet}</div>
                  </button>
                );
              })}

              {!isLoadingMessages && messages.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400">
                  No messages found in this view.
                </div>
              )}
            </div>

            {/* Message Reader */}
            <div className="md:col-span-7 p-4 sm:p-5 flex flex-col">
              {selectedMessage ? (
                <div className="space-y-4 flex-1 flex flex-col">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900 break-words">
                        {selectedMessage.subject}
                      </h2>
                      <div className="text-[11px] text-slate-600 break-all">
                        <strong>From:</strong> {selectedMessage.from}
                      </div>
                      {selectedMessage.to && (
                        <div className="text-[11px] text-slate-500 break-all">
                          <strong>To:</strong> {selectedMessage.to}
                        </div>
                      )}
                      {selectedMessage.date && (
                        <div className="text-[10px] font-mono text-slate-400">
                          {selectedMessage.date}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setComposeTo(extractEmailAddress(selectedMessage.from));
                          setComposeSubject(
                            selectedMessage.subject.startsWith('Re:')
                              ? selectedMessage.subject
                              : `Re: ${selectedMessage.subject}`
                          );
                          setComposeBody('');
                          setIsComposeOpen(true);
                        }}
                        title="Reply"
                        className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Reply className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'TOGGLE_STAR',
                            message: selectedMessage,
                            star: !selectedMessage.isStarred,
                          })
                        }
                        title={selectedMessage.isStarred ? 'Remove star' : 'Star message'}
                        className="p-2 rounded-lg text-slate-600 hover:bg-amber-50 cursor-pointer"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            selectedMessage.isStarred ? 'text-amber-500 fill-current' : ''
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'TOGGLE_READ',
                            message: selectedMessage,
                            markRead: selectedMessage.isUnread,
                          })
                        }
                        title={selectedMessage.isUnread ? 'Mark as read' : 'Mark as unread'}
                        className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        {selectedMessage.isUnread ? (
                          <MailOpen className="w-4 h-4" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'ARCHIVE_MESSAGE',
                            message: selectedMessage,
                          })
                        }
                        title="Archive"
                        className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <Archive className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            kind: 'TRASH_MESSAGE',
                            message: selectedMessage,
                          })
                        }
                        title="Move to Trash"
                        className="p-2 rounded-lg text-slate-600 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed bg-slate-50/60 p-3.5 rounded-xl border border-slate-100">
                    {isLoadingMessageBody
                      ? 'Loading message content...'
                      : selectedMessage.bodyText || selectedMessage.snippet || '(Empty message)'}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-400 space-y-2 py-12">
                  <Mail className="w-8 h-8 text-slate-300" />
                  <span>Select an email to read its contents or compose a new message.</span>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Compose / Reply Modal (triggers explicit confirmation before sending or saving draft) */}
      {isComposeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">Compose Email</h3>
              <button
                type="button"
                onClick={() => setIsComposeOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">To</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="recipient@example.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Subject</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Email subject"
                  maxLength={250}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Message</label>
                <textarea
                  rows={6}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your email..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() =>
                  setPendingMutation({
                    kind: 'SAVE_DRAFT',
                    to: composeTo.trim(),
                    subject: composeSubject.trim(),
                    body: composeBody,
                  })
                }
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Save Draft
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsComposeOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!composeTo.trim() || !composeSubject.trim()}
                  onClick={() =>
                    setPendingMutation({
                      kind: 'SEND_EMAIL',
                      to: composeTo.trim(),
                      subject: composeSubject.trim(),
                      body: composeBody,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Review &amp; Send</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MANDATORY User Confirmation Dialog before sending, drafting, modifying, or deleting emails */}
      {pendingMutation && mutationSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  mutationSummary.danger ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-slate-900">{mutationSummary.title}</h3>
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
                {isSubmitting ? 'Processing...' : mutationSummary.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
