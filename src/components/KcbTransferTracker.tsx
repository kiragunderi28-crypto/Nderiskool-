import React, { useEffect, useMemo, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { CashierTransaction, TxLifecycleEvent, TxLifecycleStage } from '../types/trading';
import { usdToKes } from '../utils/mpesa';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Landmark,
  Loader2,
  Radio,
  RefreshCw,
  XCircle,
} from 'lucide-react';

interface KcbTransferTrackerProps {
  defaultFilter?: 'ALL' | 'KCB_TO_DERIV' | 'PENDING';
  compact?: boolean;
  onStatusFeedback?: (feedback: { ok: boolean; message: string; txId: string }) => void;
  title?: string;
}

const formatClockDuration = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins < 60) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
};

const formatEventTime = (ts?: number): string => {
  if (!ts || !Number.isFinite(ts)) return '--:--:--';
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
};

const formatRailLabel = (rail?: CashierTransaction['kcbTransferRail']): string => {
  switch (rail) {
    case 'paybill_522522':
      return 'Paybill 522522';
    case 'kcb_vooma':
      return 'KCB Vooma';
    case 'pesalink':
      return 'PesaLink';
    default:
      return 'KCB iBank IFT';
  }
};

const buildEffectiveLifecycleEvents = (tx: CashierTransaction): TxLifecycleEvent[] => {
  if (Array.isArray(tx.lifecycleEvents) && tx.lifecycleEvents.length > 0) {
    return [...tx.lifecycleEvents].sort((a, b) => a.timestamp - b.timestamp);
  }
  const isDeposit = tx.type === 'DEPOSIT' || tx.kcbAction === 'DEPOSIT';
  const base: TxLifecycleEvent[] = [
    {
      id: `${tx.id}-init`,
      stage: 'INITIATED',
      label: isDeposit ? 'KCB-to-Deriv Transfer Initiated' : `KCB ${tx.kcbAction || 'TRANSFER'} Initiated`,
      detail: `$${tx.amount.toFixed(2)} USD · ${tx.destinationOrSource || tx.kcbAccountNumber || 'KCB iBank'}`,
      source: 'KCB_GATEWAY',
      timestamp: tx.timestamp,
    },
  ];
  if (tx.status === 'PENDING') {
    base.push({
      id: `${tx.id}-proc`,
      stage: 'PROCESSING',
      label:
        tx.gatewayStatus === 'GATEWAY_UNCONFIGURED'
          ? 'Awaiting KCB / Paybill 522522 IPN'
          : 'Processing via KCB Gateway',
      detail: tx.note || 'Awaiting bank or M-Pesa confirmation callback.',
      source: 'KCB_GATEWAY',
      timestamp: tx.timestamp + 1,
    });
  } else if (tx.status === 'COMPLETED') {
    base.push({
      id: `${tx.id}-proc`,
      stage: 'PROCESSING',
      label: 'Processed by KCB Gateway',
      detail: 'Gateway verified transfer payload.',
      timestamp: tx.timestamp + 1,
    });
    base.push({
      id: `${tx.id}-done`,
      stage: 'COMPLETED',
      label: isDeposit ? 'KCB-to-Deriv Transfer Completed' : 'KCB Settlement Completed',
      detail: tx.safaricomConfirmationText || tx.note || `Receipt ${tx.mpesaReceipt || tx.reference}`,
      source: tx.verificationSource || 'KCB_CALLBACK',
      timestamp: tx.timestamp + 2,
    });
  } else if (tx.status === 'REJECTED') {
    base.push({
      id: `${tx.id}-rej`,
      stage: 'REJECTED',
      label: 'Transfer Rejected',
      detail: tx.note || 'Transaction did not complete.',
      source: tx.verificationSource || 'KCB_CALLBACK',
      timestamp: tx.timestamp + 2,
    });
  }
  return base;
};

interface KcbProgressSummary {
  currentStage: TxLifecycleStage;
  progressPct: number;
  elapsedLabel: string;
  initiatedAt?: number;
  processingAt?: number;
  completedAt?: number;
  events: TxLifecycleEvent[];
}

const getKcbProgressSummary = (tx: CashierTransaction, nowMs: number): KcbProgressSummary => {
  const events = buildEffectiveLifecycleEvents(tx);
  const initiatedEv = events.find((e) => e.stage === 'INITIATED');
  const processingEvents = events.filter((e) => e.stage === 'PROCESSING');
  const firstProcessingEv = processingEvents[0];
  const terminalEv =
    [...events].reverse().find((e) => e.stage === 'COMPLETED' || e.stage === 'REJECTED') || undefined;

  const elapsedSec = Math.max(0, (nowMs - tx.timestamp) / 1000);
  const elapsedLabel = formatClockDuration(elapsedSec);

  if (tx.status === 'COMPLETED') {
    return {
      currentStage: 'COMPLETED',
      progressPct: 100,
      elapsedLabel,
      initiatedAt: initiatedEv?.timestamp || tx.timestamp,
      processingAt: firstProcessingEv?.timestamp || tx.timestamp,
      completedAt: terminalEv?.timestamp || tx.timestamp,
      events,
    };
  }

  if (tx.status === 'REJECTED') {
    return {
      currentStage: 'REJECTED',
      progressPct: 100,
      elapsedLabel,
      initiatedAt: initiatedEv?.timestamp || tx.timestamp,
      processingAt: firstProcessingEv?.timestamp,
      completedAt: terminalEv?.timestamp || tx.timestamp,
      events,
    };
  }

  const hasProcessing = processingEvents.length > 0 || elapsedSec >= 1.2;
  if (!hasProcessing) {
    return {
      currentStage: 'INITIATED',
      progressPct: 22,
      elapsedLabel,
      initiatedAt: initiatedEv?.timestamp || tx.timestamp,
      events,
    };
  }

  // Smoothly advance within Processing (48% -> 88%) without falsely showing 100% before confirmation
  const timeCurve = Math.min(34, Math.round((elapsedSec / 45) * 34));
  const gatewayTickBoost = Math.min(6, Math.max(0, processingEvents.length - 1) * 3);
  const progressPct = Math.min(88, 48 + timeCurve + gatewayTickBoost);

  return {
    currentStage: 'PROCESSING',
    progressPct,
    elapsedLabel,
    initiatedAt: initiatedEv?.timestamp || tx.timestamp,
    processingAt: firstProcessingEv?.timestamp || tx.timestamp,
    events,
  };
};

export const KcbTransferTracker: React.FC<KcbTransferTrackerProps> = ({
  defaultFilter = 'ALL',
  compact = false,
  onStatusFeedback,
  title = 'KCB-to-Deriv Real-Time Status Tracker',
}) => {
  const {
    cashierTransactions,
    verifyKcbTransferStatus,
    cancelPendingWithdrawal,
    mpesaSseConnected,
  } = useTrading();

  const [filter, setFilter] = useState<'ALL' | 'KCB_TO_DERIV' | 'PENDING'>(defaultFilter);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [expandedEventTxIds, setExpandedEventTxIds] = useState<Record<string, boolean>>({});
  const [rowFeedback, setRowFeedback] = useState<{ txId: string; ok: boolean; text: string } | null>(
    null
  );
  const [envDiagnostics, setEnvDiagnostics] = useState<{
    loaded: boolean;
    loading: boolean;
    waitingReasons: string[];
    callbackAuthGated: boolean;
    buniOauthError: string | null;
  }>({
    loaded: false,
    loading: false,
    waitingReasons: [],
    callbackAuthGated: false,
    buniOauthError: null,
  });

  const loadKcbDiagnostics = async () => {
    setEnvDiagnostics((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/kcb/status');
      if (res.ok) {
        const data = await res.json();
        setEnvDiagnostics({
          loaded: true,
          loading: false,
          waitingReasons: Array.isArray(data.waitingReasons) ? data.waitingReasons.map(String) : [],
          callbackAuthGated: Boolean(data.callbackAuthGated),
          buniOauthError: data.buniOauthError ? String(data.buniOauthError) : null,
        });
        return;
      }
    } catch {
      // keep previous diagnostics state
    }
    setEnvDiagnostics((prev) => ({ ...prev, loaded: true, loading: false }));
  };

  useEffect(() => {
    void loadKcbDiagnostics();
  }, []);

  const allKcbTxs = useMemo(
    () =>
      cashierTransactions
        .filter((tx) => tx.method === 'KCB_BANK')
        .sort((a, b) => b.timestamp - a.timestamp),
    [cashierTransactions]
  );

  const pendingCount = useMemo(
    () => allKcbTxs.filter((tx) => tx.status === 'PENDING').length,
    [allKcbTxs]
  );
  const completedCount = useMemo(
    () => allKcbTxs.filter((tx) => tx.status === 'COMPLETED').length,
    [allKcbTxs]
  );
  const kcbToDerivCount = useMemo(
    () => allKcbTxs.filter((tx) => tx.type === 'DEPOSIT' || tx.kcbAction === 'DEPOSIT').length,
    [allKcbTxs]
  );

  const filteredTxs = useMemo(() => {
    if (filter === 'PENDING') {
      return allKcbTxs.filter((tx) => tx.status === 'PENDING');
    }
    if (filter === 'KCB_TO_DERIV') {
      return allKcbTxs.filter((tx) => tx.type === 'DEPOSIT' || tx.kcbAction === 'DEPOSIT');
    }
    return allKcbTxs;
  }, [allKcbTxs, filter]);

  useEffect(() => {
    if (pendingCount === 0) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pendingCount]);

  const handleVerifyStatus = async (tx: CashierTransaction) => {
    const refKey = tx.conversationId || tx.reference;
    setVerifyingId(tx.id);
    setRowFeedback(null);
    const res = await verifyKcbTransferStatus(refKey);
    await loadKcbDiagnostics();
    setVerifyingId(null);
    const fb = { txId: tx.id, ok: res.ok, text: res.message };
    setRowFeedback(fb);
    onStatusFeedback?.({ ok: res.ok, message: res.message, txId: tx.id });
  };

  const toggleEventLog = (txId: string, currentlyOpen: boolean) => {
    setExpandedEventTxIds((prev) => ({ ...prev, [txId]: !currentlyOpen }));
  };

  const visibleTxs = compact ? filteredTxs.slice(0, 4) : filteredTxs;

  return (
    <section
      aria-label={title}
      className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#003b1c] to-[#004d25] text-white flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-white/10 border border-[#84bd00]/40 flex items-center justify-center shrink-0">
            <Landmark className="w-3.5 h-3.5 text-[#84bd00]" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="font-bold text-xs tracking-tight text-white truncate">{title}</h3>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                  mpesaSseConnected
                    ? 'bg-[#84bd00]/20 text-[#b8eb3b] border border-[#84bd00]/40'
                    : 'bg-white/10 text-emerald-100 border border-white/15'
                }`}
              >
                <Radio className={`w-2.5 h-2.5 ${mpesaSseConnected ? 'animate-pulse' : ''}`} />
                <span>{mpesaSseConnected ? 'LIVE SSE' : 'GATEWAY SYNC'}</span>
              </span>
            </div>
            <span className="text-[10px] font-mono text-emerald-100/85 block truncate">
              Lifecycle: Initiated -&gt; Processing -&gt; Completed ({pendingCount} pending · {completedCount}{' '}
              completed)
            </span>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="flex items-center gap-1 bg-black/20 p-0.5 rounded-lg border border-white/10 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
              filter === 'ALL' ? 'bg-white text-[#004d25]' : 'text-emerald-100 hover:text-white'
            }`}
          >
            All ({allKcbTxs.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('KCB_TO_DERIV')}
            className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
              filter === 'KCB_TO_DERIV'
                ? 'bg-white text-[#004d25]'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            KCB -&gt; Deriv ({kcbToDerivCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('PENDING')}
            className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
              filter === 'PENDING'
                ? 'bg-[#84bd00] text-[#003318]'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            Pending ({pendingCount})
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-3 bg-slate-50/60">
        {envDiagnostics.loaded && envDiagnostics.waitingReasons.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[11px] text-amber-950">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Why KCB Withdrawals &amp; Transfers Stay in Waiting</span>
              </div>
              <button
                type="button"
                onClick={() => void loadKcbDiagnostics()}
                disabled={envDiagnostics.loading}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/80 hover:bg-white border border-amber-300 font-mono text-[9px] font-bold text-amber-900 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${envDiagnostics.loading ? 'animate-spin' : ''}`} />
                <span>Re-check</span>
              </button>
            </div>
            <ul className="space-y-1 font-mono text-[10px] leading-relaxed list-disc pl-4">
              {envDiagnostics.waitingReasons.map((reason, idx) => (
                <li key={idx} className="break-words">
                  {reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {visibleTxs.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 text-[11px]">
                {filter === 'PENDING'
                  ? 'No pending KCB-to-Deriv transfers right now'
                  : filter === 'KCB_TO_DERIV'
                  ? 'No KCB-to-Deriv transfers started in this session yet'
                  : 'Ready to track KCB-to-Deriv transfers in real time'}
              </span>
              <span className="font-mono text-[10px] text-slate-500">0% · Awaiting initiation</span>
            </div>

            <div
              role="progressbar"
              aria-label="Transfer progress preview"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={0}
              className="w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200"
            >
              <div className="h-full w-0 bg-[#004d25] rounded-full transition-all duration-500" />
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
              {(['Initiated', 'Processing', 'Completed'] as const).map((label, idx) => (
                <div
                  key={label}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-500"
                >
                  <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 font-bold text-[9px] flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-semibold truncate">{label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleTxs.map((tx, idx) => {
              const summary = getKcbProgressSummary(tx, nowMs);
              const isDeposit = tx.type === 'DEPOSIT' || tx.kcbAction === 'DEPOSIT';
              const isWithdrawal = tx.kcbAction === 'WITHDRAWAL';
              const isCompleted = tx.status === 'COMPLETED';
              const isRejected = tx.status === 'REJECTED';
              const isPending = tx.status === 'PENDING';
              const isEventsOpen =
                expandedEventTxIds[tx.id] ?? (isPending || idx === 0);

              const step2Done =
                summary.currentStage === 'COMPLETED' ||
                (summary.currentStage === 'REJECTED' && Boolean(summary.processingAt));
              const step2Active = summary.currentStage === 'PROCESSING';

              const barColorClass = isCompleted
                ? 'bg-emerald-600'
                : isRejected
                ? 'bg-rose-500'
                : 'bg-gradient-to-r from-[#004d25] via-[#0b7a3e] to-[#84bd00]';

              return (
                <article
                  key={tx.id}
                  className={`rounded-xl border p-3 shadow-xs space-y-2.5 transition-colors ${
                    isCompleted
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : isRejected
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-white border-amber-300'
                  }`}
                >
                  {/* Top Summary */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                            isDeposit
                              ? 'bg-emerald-600 text-white'
                              : isWithdrawal
                              ? 'bg-rose-600 text-white'
                              : 'bg-[#004d25] text-[#84bd00]'
                          }`}
                        >
                          {isDeposit ? (
                            <ArrowDownLeft className="w-3 h-3" />
                          ) : isWithdrawal ? (
                            <ArrowUpRight className="w-3 h-3" />
                          ) : (
                            <ArrowRightLeft className="w-3 h-3" />
                          )}
                          <span>
                            {isDeposit
                              ? 'KCB -> DERIV'
                              : isWithdrawal
                              ? 'DERIV -> KCB'
                              : 'KCB TRANSFER'}
                          </span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-semibold text-slate-700">
                          {formatRailLabel(tx.kcbTransferRail)}
                        </span>
                        {tx.loginId && tx.loginId !== 'STANDALONE' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#0b1930] text-[#2bbbad] font-mono text-[10px] font-bold">
                            {tx.loginId}
                          </span>
                        )}
                      </div>

                      <div className="font-mono text-[11px] text-slate-800 font-semibold truncate">
                        {tx.destinationOrSource || tx.kcbAccountNumber || 'KCB iBank'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>Ref: {tx.mpesaReceipt || tx.reference}</span>
                        <span>·</span>
                        <span>Started {formatEventTime(tx.timestamp)}</span>
                        {isPending && (
                          <>
                            <span>·</span>
                            <span className="text-amber-700 font-semibold tabular-nums">
                              Elapsed {summary.elapsedLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1 font-mono">
                      <div className="font-bold text-slate-900 text-xs tabular-nums">
                        ${tx.amount.toFixed(2)} USD
                      </div>
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        KES {usdToKes(tx.amount).toLocaleString()}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          isCompleted
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : isRejected
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : 'bg-amber-100 text-amber-900 border border-amber-300'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : isRejected ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>
                          {isCompleted
                            ? 'Completed'
                            : isRejected
                            ? 'Rejected'
                            : summary.currentStage === 'INITIATED'
                            ? 'Initiated'
                            : 'Processing'}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="font-semibold text-slate-700">
                        {isCompleted
                          ? 'Transfer confirmed & ledger synced'
                          : isRejected
                          ? 'Transfer did not complete'
                          : summary.currentStage === 'INITIATED'
                          ? 'Transfer initiated — preparing gateway dispatch'
                          : 'Processing on KCB / Safaricom gateway'}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {summary.progressPct}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`Progress for ${tx.reference}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={summary.progressPct}
                      className="w-full h-2.5 rounded-full bg-slate-200/80 overflow-hidden p-0.5"
                    >
                      <div
                        style={{ width: `${summary.progressPct}%` }}
                        className={`h-full rounded-full transition-all duration-500 ${barColorClass} ${
                          isPending ? 'animate-pulse' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {/* 3-Stage Lifecycle Stepper: Initiated -> Processing -> Completed */}
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                    {/* Stage 1: Initiated */}
                    <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold truncate">Initiated</div>
                        <div className="text-[9px] text-emerald-700 tabular-nums truncate">
                          {formatEventTime(summary.initiatedAt)}
                        </div>
                      </div>
                    </div>

                    {/* Stage 2: Processing */}
                    <div
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border ${
                        step2Done
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : step2Active
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-slate-100 border-slate-200 text-slate-500'
                      }`}
                    >
                      {step2Done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : step2Active ? (
                        <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold truncate">Processing</div>
                        <div className="text-[9px] opacity-80 tabular-nums truncate">
                          {summary.processingAt
                            ? formatEventTime(summary.processingAt)
                            : isPending
                            ? 'In progress'
                            : 'Skipped'}
                        </div>
                      </div>
                    </div>

                    {/* Stage 3: Completed / Rejected */}
                    <div
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border ${
                        isCompleted
                          ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                          : isRejected
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : 'bg-slate-100 border-slate-200 text-slate-500'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      ) : isRejected ? (
                        <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold truncate">
                          {isRejected ? 'Rejected' : 'Completed'}
                        </div>
                        <div className="text-[9px] opacity-80 tabular-nums truncate">
                          {summary.completedAt
                            ? formatEventTime(summary.completedAt)
                            : 'Awaiting callback'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Per-Transaction Waiting Diagnostics */}
                  {isPending &&
                    ((tx.waitingReasons && tx.waitingReasons.length > 0) ||
                      envDiagnostics.waitingReasons.length > 0) && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 space-y-1">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold text-amber-900">
                          <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>Why this transfer is waiting</span>
                        </div>
                        <ul className="space-y-0.5 font-mono text-[10px] leading-snug list-disc pl-4">
                          {(tx.waitingReasons && tx.waitingReasons.length > 0
                            ? tx.waitingReasons
                            : envDiagnostics.waitingReasons
                          ).map((reason, rIdx) => (
                            <li key={rIdx} className="break-words">
                              {reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {/* Lifecycle Events Feed Toggle + Chronological Timeline */}
                  <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleEventLog(tx.id, isEventsOpen)}
                        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-slate-700 hover:text-[#004d25] cursor-pointer"
                      >
                        {isEventsOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>Lifecycle Events ({summary.events.length})</span>
                      </button>

                      {isPending && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={verifyingId === tx.id}
                            onClick={() => handleVerifyStatus(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#004d25] hover:bg-[#006633] text-white font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`w-3 h-3 text-[#84bd00] ${
                                verifyingId === tx.id ? 'animate-spin' : ''
                              }`}
                            />
                            <span>{verifyingId === tx.id ? 'Checking...' : 'Check Status'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRowFeedback(null);
                              cancelPendingWithdrawal(tx.id);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-mono text-[10px] font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    {isEventsOpen && (
                      <ol className="space-y-1 pl-1">
                        {summary.events.map((ev) => {
                          const badgeTone =
                            ev.stage === 'COMPLETED'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                              : ev.stage === 'REJECTED'
                              ? 'bg-rose-100 text-rose-800 border-rose-200'
                              : ev.stage === 'PROCESSING'
                              ? 'bg-amber-100 text-amber-900 border-amber-200'
                              : 'bg-sky-100 text-sky-900 border-sky-200';
                          const dotColor =
                            ev.stage === 'COMPLETED'
                              ? 'bg-emerald-600'
                              : ev.stage === 'REJECTED'
                              ? 'bg-rose-600'
                              : ev.stage === 'PROCESSING'
                              ? 'bg-amber-500'
                              : 'bg-sky-600';

                          return (
                            <li
                              key={ev.id}
                              className="flex items-start gap-2 font-mono text-[10px] bg-slate-50/80 border border-slate-200/70 rounded-lg px-2 py-1.5"
                            >
                              <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${dotColor}`} />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${badgeTone}`}
                                  >
                                    {ev.stage}
                                  </span>
                                  <span className="font-bold text-slate-900">{ev.label}</span>
                                  {ev.source && (
                                    <span className="text-[9px] text-slate-400">{ev.source}</span>
                                  )}
                                  <span className="ml-auto text-[9px] text-slate-500 tabular-nums">
                                    {formatEventTime(ev.timestamp)}
                                  </span>
                                </div>
                                {ev.detail && (
                                  <p className="text-[10px] text-slate-600 mt-0.5 leading-snug break-words">
                                    {ev.detail}
                                  </p>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}

                    {rowFeedback?.txId === tx.id && (
                      <div
                        className={`px-2.5 py-1.5 rounded-lg border font-mono text-[10px] ${
                          rowFeedback.ok
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {rowFeedback.text}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
