import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTrading } from '../context/TradingContext';
import {
  CashierDiagnosticLog,
  DiagnosticChannel,
  WebhookCallbackEntry,
  WebhookCallbackKind,
} from '../types/trading';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Check,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  Wifi,
  XCircle,
  Link2,
  Webhook,
  Send,
  Lock,
  Settings,
} from 'lucide-react';

interface BackendDiagnosticsHealth {
  darajaEnv: 'sandbox' | 'production';
  stkConfigured: boolean;
  b2cConfigured: boolean;
  b2bConfigured?: boolean;
  b2bCommandId?: string;
  darajaWarnings: string[];
  kcbBuniConfigured?: boolean;
  kcbDarajaB2bReady?: boolean;
  kcbDarajaStkReady?: boolean;
  kcbIbankConnected?: boolean;
  kcbMode?: 'KCB_BUNI_API' | 'DARAJA_B2B_522522' | 'KCB_WEBHOOK_BRIDGE';
  kcbUrls?: {
    checkoutUrl: string;
    apiBaseUrl: string;
    depositUrl?: string;
    withdrawUrl?: string;
    transferUrl: string;
    inquiryUrl?: string;
    ipnUrl?: string;
    callbackUrl: string;
    confirmUrl: string;
  };
  verifiedP2pReceiversCount: number;
  callbackConfig?: {
    publicBaseUrl: string;
    source: 'RUNTIME_CONFIG' | 'ENV_SECRET' | 'APP_URL_ENV' | 'REQUEST_HOST' | 'UNRESOLVED';
    runtimeOverrideUrl?: string;
    envCallbackBaseUrl?: string;
    envAppUrl?: string;
    callbackAuthGated: boolean;
    isHttps: boolean;
    isDarajaCompatible: boolean;
    warning?: string | null;
  };
  callbackUrls?: {
    healthUrl?: string;
    stkCallbackUrl?: string;
    b2cResultUrl: string;
    b2cTimeoutUrl?: string;
    b2bResultUrl?: string;
    b2bTimeoutUrl?: string;
    c2bValidationUrl?: string;
    c2bConfirmationUrl?: string;
    kcbIpnUrl?: string;
    kcbCallbackUrl?: string;
    kcbDepositUrl?: string;
    kcbWithdrawUrl?: string;
    kcbTransferUrl?: string;
  };
}

export const CashierDiagnosticLogs: React.FC = () => {
  const {
    realAccount,
    activeP2pReceiverPhone,
    clientDiagnosticLogs,
    clearClientDiagnosticLogs,
    setIsCashierOpen,
    setIsConnectModalOpen,
  } = useTrading();

  const [backendLogs, setBackendLogs] = useState<CashierDiagnosticLog[]>([]);
  const [webhookCallbacks, setWebhookCallbacks] = useState<WebhookCallbackEntry[]>([]);
  const [health, setHealth] = useState<BackendDiagnosticsHealth | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isProbing, setIsProbing] = useState<boolean>(false);
  const [isSendingWebhookTest, setIsSendingWebhookTest] = useState<boolean>(false);
  const [autoPoll, setAutoPoll] = useState<boolean>(true);
  const [activeView, setActiveView] = useState<'ALL' | 'WEBHOOKS' | 'RESPONSES' | 'ENV_AUDIT'>('ALL');
  const [webhookKindFilter, setWebhookKindFilter] = useState<'ALL' | WebhookCallbackKind>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | DiagnosticChannel | 'DERIV_SOURCE'>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'ISSUES' | 'HEALTHY'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [collapsedWebhooks, setCollapsedWebhooks] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [callbackBaseInput, setCallbackBaseInput] = useState<string>('');
  const [callbackInputDirty, setCallbackInputDirty] = useState<boolean>(false);
  const [isSavingCallbackBase, setIsSavingCallbackBase] = useState<boolean>(false);
  const [isProbingCallbackBase, setIsProbingCallbackBase] = useState<boolean>(false);
  const [isVerifyingMpesaCallbacks, setIsVerifyingMpesaCallbacks] = useState<boolean>(false);
  const [mpesaVerifyEndpoints, setMpesaVerifyEndpoints] = useState<
    Array<{
      name: string;
      path: string;
      ok: boolean;
      httpStatus: number;
      resultCode?: unknown;
      resultDesc?: string;
    }>
  >([]);
  const [callbackFeedback, setCallbackFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [envAudit, setEnvAudit] = useState<{
    nonSecrets: Array<{
      key: string;
      group: string;
      effectiveValue: string;
      rawValue: string;
      editableKey: string;
      warning: string | null;
    }>;
    hiddenSecrets: Array<{
      key: string;
      group: string;
      configured: boolean;
      status: 'SET' | 'WARNING' | 'MISSING';
      note: string;
    }>;
  } | null>(null);
  const [nonSecretForm, setNonSecretForm] = useState<{
    mpesaEnv: string;
    transactionType: string;
    storeNumber: string;
    tillNumber: string;
    b2cShortcode: string;
    b2cCommandId: string;
    b2bShortcode: string;
    b2bCommandId: string;
    kcbBuniEnv: string;
    kcbBuniBaseUrl: string;
    kcbPaybill: string;
    kcbCompanyCode: string;
    kcbMerchantId: string;
  }>({
    mpesaEnv: 'production',
    transactionType: 'CustomerBuyGoodsOnline',
    storeNumber: '',
    tillNumber: '',
    b2cShortcode: '',
    b2cCommandId: 'BusinessPayment',
    b2bShortcode: '',
    b2bCommandId: 'BusinessPayBill',
    kcbBuniEnv: 'production',
    kcbBuniBaseUrl: 'https://api.buni.kcbgroup.com',
    kcbPaybill: '522522',
    kcbCompanyCode: '',
    kcbMerchantId: '',
  });
  const [nonSecretFormDirty, setNonSecretFormDirty] = useState<boolean>(false);
  const [isSavingNonSecrets, setIsSavingNonSecrets] = useState<boolean>(false);
  const [nonSecretFeedback, setNonSecretFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const hasRealDerivToken = Boolean(realAccount.token && realAccount.token !== 'CR-NDERISKOOL-LIVE');

  const fetchBackendDiagnostics = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const [diagRes, auditRes, tillRes] = await Promise.all([
          fetch('/api/cashier/diagnostics'),
          fetch('/api/cashier/env-audit'),
          fetch('/api/mpesa/till-config'),
        ]);
        if (diagRes.ok) {
          const data = await diagRes.json();
          if (data?.health) {
            setHealth(data.health);
            if (!callbackInputDirty) {
              const cfgUrl =
                data.health?.callbackConfig?.runtimeOverrideUrl ||
                data.health?.callbackConfig?.envCallbackBaseUrl ||
                data.health?.callbackConfig?.publicBaseUrl ||
                '';
              setCallbackBaseInput(cfgUrl);
            }
          }
          if (Array.isArray(data?.logs)) setBackendLogs(data.logs);
          if (Array.isArray(data?.webhookCallbacks)) setWebhookCallbacks(data.webhookCallbacks);
          setLastUpdated(Date.now());
        }
        if (auditRes.ok) {
          const auditData = await auditRes.json();
          if (Array.isArray(auditData?.nonSecrets) && Array.isArray(auditData?.hiddenSecrets)) {
            setEnvAudit({
              nonSecrets: auditData.nonSecrets,
              hiddenSecrets: auditData.hiddenSecrets,
            });
          }
        }
        if (tillRes.ok && !nonSecretFormDirty) {
          const td = await tillRes.json();
          setNonSecretForm({
            mpesaEnv: td.mpesaEnv || 'production',
            transactionType: td.stkTransactionType || 'CustomerBuyGoodsOnline',
            storeNumber: td.storeNumber || td.shortcode || '',
            tillNumber: td.tillNumber || '',
            b2cShortcode: td.b2cShortcode || '',
            b2cCommandId: td.b2cCommandId || 'BusinessPayment',
            b2bShortcode: td.b2bShortcode || '',
            b2bCommandId: td.b2bCommandId || 'BusinessPayBill',
            kcbBuniEnv: td.kcbBuniEnv || 'production',
            kcbBuniBaseUrl: td.kcbBuniBaseUrl || 'https://api.buni.kcbgroup.com',
            kcbPaybill: td.kcbPaybill || '522522',
            kcbCompanyCode: td.kcbCompanyCode || '',
            kcbMerchantId: td.kcbMerchantId || '',
          });
        }
      } catch {
        // Backend unreachable
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [callbackInputDirty, nonSecretFormDirty]
  );

  useEffect(() => {
    fetchBackendDiagnostics();
  }, [fetchBackendDiagnostics]);

  useEffect(() => {
    if (!autoPoll) return;
    const timer = setInterval(() => {
      fetchBackendDiagnostics(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [autoPoll, fetchBackendDiagnostics]);

  const handleRunLiveProbe = async () => {
    setIsProbing(true);
    try {
      await Promise.allSettled([
        fetch('/api/mpesa/verify-oauth', { method: 'POST' }),
        fetch('/api/mpesa/b2c-verify-oauth', { method: 'POST' }),
        fetch('/api/mpesa/b2b-verify-oauth', { method: 'POST' }),
        fetch('/api/p2p/verify-receiver', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: activeP2pReceiverPhone || '0728424076',
            loginId: realAccount.loginId,
          }),
        }),
        fetch('/api/kcb/verify-oauth', { method: 'POST' }),
      ]);
      await fetchBackendDiagnostics();
    } finally {
      setIsProbing(false);
    }
  };

  const handleLoopbackWebhookTest = async (target: 'B2C' | 'B2B' | 'KCB') => {
    setIsSendingWebhookTest(true);
    const pingRef = `PING-LOOPBACK-${Date.now()}`;
    try {
      if (target === 'B2C') {
        await fetch('/api/mpesa/b2c-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            Result: {
              ResultType: 0,
              ResultCode: 0,
              ResultDesc: 'LOOPBACK ROUTE CHECK (unmatched diagnostic ping — no balance changed)',
              OriginatorConversationID: pingRef,
              ConversationID: `AG_${pingRef}`,
              TransactionID: 'PING000000',
              ResultParameters: {
                ResultParameter: [
                  { Key: 'TransactionAmount', Value: 0 },
                  { Key: 'ReceiverPartyPublicName', Value: '254728424076 - Diagnostic Loopback' },
                ],
              },
            },
          }),
        });
      } else if (target === 'B2B') {
        await fetch('/api/mpesa/b2b-result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            Result: {
              ResultType: 0,
              ResultCode: 0,
              ResultDesc: 'B2B LOOPBACK ROUTE CHECK (unmatched diagnostic ping — no balance changed)',
              OriginatorConversationID: pingRef,
              ConversationID: `AG_B2B_${pingRef}`,
              TransactionID: 'PINGB2B000',
              ResultParameters: {
                ResultParameter: [
                  { Key: 'Amount', Value: 0 },
                  { Key: 'ReceiverPartyPublicName', Value: '247247 - B2B Paybill Diagnostic' },
                ],
              },
            },
          }),
        });
      } else {
        await fetch('/api/kcb/ipn/test-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
      }
      await fetchBackendDiagnostics();
    } finally {
      setIsSendingWebhookTest(false);
    }
  };

  const handleClearLogs = async () => {
    clearClientDiagnosticLogs();
    setBackendLogs([]);
    setWebhookCallbacks([]);
    try {
      await fetch('/api/cashier/diagnostics?scope=all', { method: 'DELETE' });
      await fetchBackendDiagnostics();
    } catch {
      // ignore
    }
  };

  const handleClearWebhooksOnly = async () => {
    setWebhookCallbacks([]);
    try {
      await fetch('/api/cashier/webhooks', { method: 'DELETE' });
      await fetchBackendDiagnostics();
    } catch {
      // ignore
    }
  };

  const handleSaveCallbackBaseUrl = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCallbackFeedback(null);
    setIsSavingCallbackBase(true);
    try {
      const res = await fetch('/api/cashier/callback-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callbackBaseUrl: callbackBaseInput }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCallbackFeedback({
          type: 'error',
          text: data.error || 'Failed to save MPESA_CALLBACK_BASE_URL.',
        });
      } else {
        setCallbackInputDirty(false);
        setCallbackBaseInput(data.publicBaseUrl || '');
        setCallbackFeedback({
          type: data.isDarajaCompatible ? 'success' : 'warning',
          text: data.isDarajaCompatible
            ? `Saved public callback base URL: ${data.publicBaseUrl}`
            : data.warning || `Saved ${data.publicBaseUrl}`,
        });
        await fetchBackendDiagnostics(true);
      }
    } catch {
      setCallbackFeedback({ type: 'error', text: 'Network error saving callback base URL.' });
    } finally {
      setIsSavingCallbackBase(false);
    }
  };

  const handleResetCallbackBaseUrl = async () => {
    setCallbackFeedback(null);
    setIsSavingCallbackBase(true);
    try {
      const res = await fetch('/api/cashier/callback-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: true }),
      });
      const data = await res.json();
      setCallbackInputDirty(false);
      setCallbackBaseInput(data.publicBaseUrl || '');
      setCallbackFeedback({
        type: data.isDarajaCompatible ? 'success' : 'warning',
        text: `Reset to environment default (${data.publicBaseUrl || 'request host'}).`,
      });
      await fetchBackendDiagnostics(true);
    } catch {
      setCallbackFeedback({ type: 'error', text: 'Unable to reset callback base URL.' });
    } finally {
      setIsSavingCallbackBase(false);
    }
  };

  const handleProbeCallbackReachability = async () => {
    setCallbackFeedback(null);
    setIsProbingCallbackBase(true);
    try {
      const res = await fetch('/api/cashier/callback-config/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callbackBaseUrl: callbackBaseInput.trim() || undefined }),
      });
      const data = await res.json();
      setCallbackFeedback({
        type: data.reachable ? 'success' : 'warning',
        text: data.summary || data.error || 'Reachability check finished.',
      });
      await fetchBackendDiagnostics(true);
    } catch {
      setCallbackFeedback({ type: 'error', text: 'Unable to reach probe endpoint.' });
    } finally {
      setIsProbingCallbackBase(false);
    }
  };

  const handleVerifyAllMpesaCallbacks = async () => {
    setCallbackFeedback(null);
    setIsVerifyingMpesaCallbacks(true);
    try {
      const res = await fetch('/api/mpesa/callback/test-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (Array.isArray(data?.endpoints)) {
        setMpesaVerifyEndpoints(data.endpoints);
      }
      setCallbackFeedback({
        type: data.localCallbacksOk && data.publicReachable ? 'success' : data.localCallbacksOk ? 'warning' : 'error',
        text: data.summary || data.error || 'M-Pesa callback verification completed.',
      });
      await fetchBackendDiagnostics(true);
    } catch {
      setCallbackFeedback({ type: 'error', text: 'Unable to run M-Pesa callback verification suite.' });
    } finally {
      setIsVerifyingMpesaCallbacks(false);
    }
  };

  const handleSaveNonSecretConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setNonSecretFeedback(null);
    setIsSavingNonSecrets(true);
    try {
      const res = await fetch('/api/mpesa/till-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nonSecretForm),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setNonSecretFeedback({
          type: 'error',
          text: data.error || 'Failed to update non-secret cashier settings.',
        });
      } else {
        setNonSecretFormDirty(false);
        setNonSecretFeedback({
          type: 'success',
          text: `Saved non-secret config (Store #${data.storeNumber}, Till #${data.tillNumber}, B2C #${data.b2cShortcode}, B2B #${data.b2bShortcode}, KCB Paybill #${data.kcbPaybill}).`,
        });
        await fetchBackendDiagnostics(true);
      }
    } catch {
      setNonSecretFeedback({ type: 'error', text: 'Network error saving configuration.' });
    } finally {
      setIsSavingNonSecrets(false);
    }
  };

  const mergedLogs = useMemo(() => {
    return [...backendLogs, ...clientDiagnosticLogs].sort((a, b) => b.timestamp - a.timestamp);
  }, [backendLogs, clientDiagnosticLogs]);

  const filteredLogs = useMemo(() => {
    return mergedLogs.filter((log) => {
      if (channelFilter === 'DERIV_SOURCE') {
        if (log.source !== 'DERIV_WS') return false;
      } else if (channelFilter !== 'ALL') {
        if (log.channel !== channelFilter) return false;
      }

      if (outcomeFilter === 'ISSUES') {
        if (log.outcome !== 'REJECTED' && log.outcome !== 'WARNING' && log.outcome !== 'UNCONFIGURED') {
          return false;
        }
      } else if (outcomeFilter === 'HEALTHY') {
        if (log.outcome !== 'OK' && log.outcome !== 'PENDING') return false;
      }

      return true;
    });
  }, [channelFilter, mergedLogs, outcomeFilter]);

  const filteredWebhooks = useMemo(() => {
    if (webhookKindFilter === 'ALL') return webhookCallbacks;
    return webhookCallbacks.filter((cb) => cb.kind === webhookKindFilter);
  }, [webhookCallbacks, webhookKindFilter]);

  const issueCount = useMemo(
    () =>
      mergedLogs.filter(
        (l) => l.outcome === 'REJECTED' || l.outcome === 'WARNING' || l.outcome === 'UNCONFIGURED'
      ).length,
    [mergedLogs]
  );

  const handleCopyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCopyJson = (log: CashierDiagnosticLog) => {
    const payload = JSON.stringify(
      {
        id: log.id,
        timestamp: new Date(log.timestamp).toISOString(),
        source: log.source,
        channel: log.channel,
        endpoint: `${log.method} ${log.endpoint}`,
        httpStatus: log.httpStatus,
        outcome: log.outcome,
        phoneOrTarget: log.phoneOrTarget,
        reference: log.reference,
        summary: log.summary,
        responsePayload: log.responsePayload,
      },
      null,
      2
    );
    handleCopyText(log.id, payload);
  };

  const formatRawPayload = (cb: WebhookCallbackEntry): string => {
    if (cb.rawPayload !== undefined && cb.rawPayload !== null) {
      if (typeof cb.rawPayload === 'string') {
        return cb.rawPayload;
      }
      try {
        return JSON.stringify(cb.rawPayload, null, 2);
      } catch {
        // fallback below
      }
    }
    return cb.rawBodyText || '{}';
  };

  const renderWebhookKindBadge = (kind: WebhookCallbackKind) => {
    switch (kind) {
      case 'MPESA_B2C_RESULT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold text-[10px]">
            M-PESA B2C RESULT
          </span>
        );
      case 'MPESA_B2C_TIMEOUT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px]">
            M-PESA B2C TIMEOUT
          </span>
        );
      case 'MPESA_B2B_RESULT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-indigo-700 text-white font-bold text-[10px]">
            M-PESA B2B RESULT
          </span>
        );
      case 'MPESA_B2B_TIMEOUT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-amber-700 text-white font-bold text-[10px]">
            M-PESA B2B TIMEOUT
          </span>
        );
      case 'MPESA_STK_CALLBACK':
        return (
          <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white font-bold text-[10px]">
            M-PESA STK
          </span>
        );
      case 'MPESA_C2B_VALIDATION':
        return (
          <span className="px-1.5 py-0.5 rounded bg-sky-700 text-white font-bold text-[10px]">
            C2B VALIDATION
          </span>
        );
      case 'MPESA_C2B_CONFIRMATION':
        return (
          <span className="px-1.5 py-0.5 rounded bg-emerald-800 text-white font-bold text-[10px]">
            C2B CONFIRMATION
          </span>
        );
      case 'MPESA_BALANCE_RESULT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-bold text-[10px]">
            DARAJA BALANCE
          </span>
        );
      case 'MPESA_TX_STATUS_RESULT':
        return (
          <span className="px-1.5 py-0.5 rounded bg-cyan-800 text-white font-bold text-[10px]">
            TX STATUS
          </span>
        );
      case 'KCB_CALLBACK':
        return (
          <span className="px-1.5 py-0.5 rounded bg-[#004d25] text-[#84bd00] font-bold text-[10px]">
            KCB IPN WEBHOOK
          </span>
        );
    }
  };

  type NormalizedPayloadStatus = 'Success' | 'Pending' | 'Failed';

  const resolvePayloadStatusBadge = (
    payload: unknown,
    fallbackValue?: string | number
  ): { label: NormalizedPayloadStatus; rawStatus: string } | null => {
    let rawValue: unknown;

    if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      if (obj.status !== undefined && obj.status !== null && obj.status !== '') {
        rawValue = obj.status;
      } else if (
        obj.receiver &&
        typeof obj.receiver === 'object' &&
        (obj.receiver as Record<string, unknown>).status !== undefined
      ) {
        rawValue = (obj.receiver as Record<string, unknown>).status;
      } else if (
        obj.transaction &&
        typeof obj.transaction === 'object' &&
        (obj.transaction as Record<string, unknown>).status !== undefined
      ) {
        rawValue = (obj.transaction as Record<string, unknown>).status;
      } else if (
        obj.p2p_order_create &&
        typeof obj.p2p_order_create === 'object' &&
        (obj.p2p_order_create as Record<string, unknown>).status !== undefined
      ) {
        rawValue = (obj.p2p_order_create as Record<string, unknown>).status;
      } else if (
        obj.Result &&
        typeof obj.Result === 'object' &&
        (obj.Result as Record<string, unknown>).ResultCode !== undefined
      ) {
        const code = (obj.Result as Record<string, unknown>).ResultCode;
        rawValue = Number(code) === 0 ? 'SUCCESS' : `FAILED (${String(code)})`;
      } else if (
        obj.Body &&
        typeof obj.Body === 'object' &&
        (obj.Body as Record<string, unknown>).stkCallback &&
        typeof (obj.Body as Record<string, unknown>).stkCallback === 'object' &&
        ((obj.Body as Record<string, unknown>).stkCallback as Record<string, unknown>).ResultCode !== undefined
      ) {
        const code = ((obj.Body as Record<string, unknown>).stkCallback as Record<string, unknown>).ResultCode;
        rawValue = Number(code) === 0 ? 'SUCCESS' : `FAILED (${String(code)})`;
      } else if (obj.ResponseCode !== undefined) {
        rawValue = String(obj.ResponseCode) === '0' ? 'PENDING' : `FAILED (${String(obj.ResponseCode)})`;
      } else if (obj.error) {
        rawValue = 'FAILED';
      } else if (typeof obj.ok === 'boolean') {
        rawValue = obj.ok ? 'SUCCESS' : 'FAILED';
      }
    } else if (typeof payload === 'string' && payload.trim().startsWith('{')) {
      try {
        return resolvePayloadStatusBadge(JSON.parse(payload), fallbackValue);
      } catch {
        // ignore invalid JSON text
      }
    }

    if (rawValue === undefined && fallbackValue !== undefined && fallbackValue !== '') {
      rawValue = fallbackValue;
    }

    if (rawValue === undefined || rawValue === null || rawValue === '') {
      return null;
    }

    const rawText = String(rawValue).trim();
    const upper = rawText.toUpperCase();

    if (
      upper === '0' ||
      upper === 'OK' ||
      upper === 'ACCEPTED' ||
      upper.includes('SUCCESS') ||
      upper.includes('COMPLETE') ||
      upper.includes('VERIFIED') ||
      upper.includes('SETTLED')
    ) {
      return { label: 'Success', rawStatus: rawText };
    }

    if (
      upper.includes('PENDING') ||
      upper.includes('PROCESS') ||
      upper.includes('QUEUE') ||
      upper.includes('INITIATED') ||
      upper.includes('AWAIT') ||
      upper.includes('BUYER-CONFIRMED') ||
      upper.includes('PING')
    ) {
      return { label: 'Pending', rawStatus: rawText };
    }

    return { label: 'Failed', rawStatus: rawText };
  };

  const renderPayloadStatusBadge = (payload: unknown, fallbackValue?: string | number) => {
    const resolved = resolvePayloadStatusBadge(payload, fallbackValue);
    if (!resolved) return null;

    if (resolved.label === 'Success') {
      return (
        <span
          title={`Raw JSON status: ${resolved.rawStatus}`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]"
        >
          <CheckCircle2 className="w-3 h-3" />
          <span>Success</span>
        </span>
      );
    }

    if (resolved.label === 'Pending') {
      return (
        <span
          title={`Raw JSON status: ${resolved.rawStatus}`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[10px]"
        >
          <Clock className="w-3 h-3" />
          <span>Pending</span>
        </span>
      );
    }

    return (
      <span
        title={`Raw JSON status: ${resolved.rawStatus}`}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]"
      >
        <XCircle className="w-3 h-3" />
        <span>Failed</span>
      </span>
    );
  };

  const renderOutcomeBadge = (outcome: CashierDiagnosticLog['outcome']) => {
    switch (outcome) {
      case 'OK':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
            <CheckCircle2 className="w-3 h-3" />
            <span>OK</span>
          </span>
        );
      case 'PENDING':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[10px]">
            <Clock className="w-3 h-3" />
            <span>PENDING</span>
          </span>
        );
      case 'WARNING':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 font-bold text-[10px]">
            <AlertCircle className="w-3 h-3" />
            <span>WARNING</span>
          </span>
        );
      case 'UNCONFIGURED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 font-bold text-[10px]">
            <ShieldAlert className="w-3 h-3" />
            <span>UNCONFIGURED</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
            <XCircle className="w-3 h-3" />
            <span>REJECTED</span>
          </span>
        );
    }
  };

  const callbackEndpoints = [
    {
      key: 'b2cResult',
      label: 'M-Pesa B2C ResultURL',
      url: health?.callbackUrls?.b2cResultUrl || '/api/mpesa/b2c-result',
    },
    {
      key: 'b2bResult',
      label: 'M-Pesa B2B ResultURL',
      url: health?.callbackUrls?.b2bResultUrl || '/api/mpesa/b2b-result',
    },
    {
      key: 'b2cTimeout',
      label: 'M-Pesa B2C QueueTimeOutURL',
      url: health?.callbackUrls?.b2cTimeoutUrl || '/api/mpesa/b2c-timeout',
    },
    {
      key: 'b2bTimeout',
      label: 'M-Pesa B2B QueueTimeOutURL',
      url: health?.callbackUrls?.b2bTimeoutUrl || '/api/mpesa/b2b-timeout',
    },
    {
      key: 'stkCallback',
      label: 'M-Pesa STK CallBackURL',
      url: health?.callbackUrls?.stkCallbackUrl || '/api/mpesa/callback',
    },
    {
      key: 'c2bValidation',
      label: 'M-Pesa C2B ValidationURL',
      url: health?.callbackUrls?.c2bValidationUrl || '/api/mpesa/c2b-validation',
    },
    {
      key: 'c2bConfirmation',
      label: 'M-Pesa C2B ConfirmationURL',
      url: health?.callbackUrls?.c2bConfirmationUrl || '/api/mpesa/c2b-confirmation',
    },
    {
      key: 'kcbDeposit',
      label: 'KCB iBank Deposit URL',
      url: health?.callbackUrls?.kcbDepositUrl || health?.kcbUrls?.depositUrl || '/api/kcb/deposit',
    },
    {
      key: 'kcbWithdraw',
      label: 'KCB iBank Withdrawal URL',
      url: health?.callbackUrls?.kcbWithdrawUrl || health?.kcbUrls?.withdrawUrl || '/api/kcb/withdraw',
    },
    {
      key: 'kcbTransfer',
      label: 'KCB iBank Real Money Transfer URL',
      url: health?.callbackUrls?.kcbTransferUrl || health?.kcbUrls?.transferUrl || '/api/kcb/transfer',
    },
    {
      key: 'kcbIpn',
      label: 'KCB Buni IPN URL',
      url: health?.callbackUrls?.kcbIpnUrl || health?.kcbUrls?.ipnUrl || '/api/kcb/ipn',
    },
    {
      key: 'kcbCallback',
      label: 'KCB Buni Callback URL',
      url: health?.callbackUrls?.kcbCallbackUrl || health?.kcbUrls?.callbackUrl || '/api/kcb/callback',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Top Banner */}
      <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0b1930] text-white flex items-center justify-center shrink-0">
            <Terminal className="w-4 h-4 text-[#2bbbad]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-slate-900 text-sm">Cashier Backend &amp; Webhook Diagnostic Logs</h3>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                  autoPoll
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                <Activity className="w-3 h-3" />
                <span>{autoPoll ? 'Live 4s Poll' : 'Paused'}</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Monitors real-time P2P, KCB iBank, M-Pesa B2C/B2B responses &amp; raw incoming webhook JSON callbacks
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setAutoPoll((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-bold cursor-pointer transition-colors ${
              autoPoll
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {autoPoll ? 'Pause Poll' : 'Resume Poll'}
          </button>

          <button
            type="button"
            onClick={handleRunLiveProbe}
            disabled={isProbing}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Wifi className={`w-3 h-3 text-[#2bbbad] ${isProbing ? 'animate-pulse' : ''}`} />
            <span>{isProbing ? 'Probing...' : 'Run Gateway Probe'}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchBackendDiagnostics()}
            disabled={isLoading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleClearLogs}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-semibold cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear All</span>
          </button>
        </div>
      </div>

      {/* 3-Card Real-Time Gateway Diagnosis Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono text-[11px]">
        {/* Card 1: Deriv Live Token */}
        <div
          className={`p-3 rounded-xl border space-y-1.5 ${
            hasRealDerivToken ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50/80 border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">1. Deriv Payments WS</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                hasRealDerivToken ? 'bg-emerald-600 text-white' : 'bg-amber-200 text-amber-950'
              }`}
            >
              {hasRealDerivToken ? 'LIVE TOKEN' : 'LOCAL LEDGER'}
            </span>
          </div>
          <p className="text-[10px] text-slate-700 font-sans leading-snug">
            {hasRealDerivToken
              ? `Connected to ${realAccount.loginId}. Live DP2P & Payment Agent calls authorized.`
              : `${realAccount.loginId} uses local ledger only. Connect a Payments-scoped Deriv API Token to reflect real withdrawals.`}
          </p>
          {!hasRealDerivToken && (
            <button
              type="button"
              onClick={() => {
                setIsCashierOpen(false);
                setIsConnectModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0b1930] text-white text-[10px] font-bold cursor-pointer"
            >
              <Link2 className="w-3 h-3 text-[#2bbbad]" />
              <span>Connect Deriv Token</span>
            </button>
          )}
        </div>

        {/* Card 2: Daraja B2C & B2B / P2P */}
        <div
          className={`p-3 rounded-xl border space-y-1.5 ${
            health?.darajaWarnings?.length
              ? 'bg-amber-50/80 border-amber-300'
              : health?.b2cConfigured || health?.b2bConfigured
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">2. P2P &amp; Daraja B2C / B2B</span>
            <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-bold text-slate-800">
              {(health?.darajaEnv || 'production').toUpperCase()}
            </span>
          </div>
          <p className="text-[10px] text-slate-700 font-sans leading-snug">
            {health?.darajaWarnings?.length
              ? health.darajaWarnings[0]
              : health?.b2bConfigured || health?.b2cConfigured
              ? `B2C & B2B configured (${health?.b2bCommandId || 'BusinessPayBill'}) · ${health.verifiedP2pReceiversCount} verified receiver(s) (${activeP2pReceiverPhone}).`
              : 'Daraja B2C & B2B awaiting full Safaricom Consumer Key/Secret.'}
          </p>
        </div>

        {/* Card 3: KCB Buni / iBank Bridge */}
        <div
          className={`p-3 rounded-xl border space-y-1.5 ${
            health?.kcbIbankConnected || health?.kcbBuniConfigured
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">3. KCB Buni &amp; iBank</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                health?.kcbBuniConfigured
                  ? 'bg-[#004d25] text-[#84bd00]'
                  : health?.kcbIbankConnected
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {health?.kcbBuniConfigured
                ? 'BUNI API READY'
                : health?.kcbIbankConnected
                ? 'DARAJA CONNECTED'
                : 'IPN BRIDGE'}
            </span>
          </div>
          <p className="text-[10px] text-slate-700 font-sans leading-snug">
            {health?.kcbBuniConfigured
              ? `KCB Buni API & IPN webhooks active (${health?.kcbUrls?.ipnUrl || '/api/kcb/ipn'}).`
              : health?.kcbDarajaB2bReady
              ? 'Daraja B2B Paybill 522522 & KCB IPN callbacks active.'
              : `KCB iBank IPN Bridge active (${health?.kcbUrls?.transferUrl || '/api/kcb/transfer'}).`}
          </p>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-2 font-mono text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveView('ALL')}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
              activeView === 'ALL'
                ? 'bg-[#0b1930] text-white'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            Combined View
          </button>
          <button
            type="button"
            onClick={() => setActiveView('WEBHOOKS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
              activeView === 'WEBHOOKS'
                ? 'bg-[#0b1930] text-white'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Webhook className="w-3 h-3 text-[#2bbbad]" />
            <span>Incoming Webhooks ({webhookCallbacks.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('RESPONSES')}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
              activeView === 'RESPONSES'
                ? 'bg-[#0b1930] text-white'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            API &amp; WS Stream ({mergedLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView('ENV_AUDIT')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer transition-colors ${
              activeView === 'ENV_AUDIT'
                ? 'bg-[#0b1930] text-white'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Settings className="w-3 h-3 text-[#2bbbad]" />
            <span>Env &amp; Secrets Audit</span>
          </button>
        </div>
        <span className="text-slate-500 px-2 tabular-nums">
          {lastUpdated ? `Synced ${new Date(lastUpdated).toLocaleTimeString()}` : 'Syncing...'}
        </span>
      </div>

      {/* ENVIRONMENT & SECRETS AUDIT (EDITABLE NON-SECRETS + MASKED HIDDEN SECRETS) */}
      {(activeView === 'ALL' || activeView === 'ENV_AUDIT') && envAudit && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#0b1930]" />
              <div>
                <h4 className="font-bold text-slate-900 text-xs">
                  Environment Variables &amp; AI Studio Secrets Audit
                </h4>
                <p className="text-[10px] text-slate-500">
                  Change non-secret routing settings here; sensitive keys &amp; passwords remain hidden in AI Studio Secrets.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200/80 text-slate-700 font-mono text-[9px] font-bold">
              <Lock className="w-3 h-3" />
              <span>KEYS MASKED SERVER-SIDE</span>
            </span>
          </div>

          <div className="p-3.5 space-y-4">
            {/* Editable Non-Secret Configuration */}
            <form onSubmit={handleSaveNonSecretConfig} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                  Editable Non-Secret Settings (Runtime Overrides)
                </h5>
                <button
                  type="submit"
                  disabled={isSavingNonSecrets}
                  className="px-3 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[10px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingNonSecrets ? 'Saving...' : 'Save Non-Secret Settings'}
                </button>
              </div>

              {nonSecretFeedback && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg border font-mono text-[10px] ${
                    nonSecretFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {nonSecretFeedback.text}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 font-mono text-[10px]">
                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_ENV</span>
                  <select
                    value={nonSecretForm.mpesaEnv}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, mpesaEnv: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  >
                    <option value="production">production</option>
                    <option value="sandbox">sandbox</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_TRANSACTION_TYPE</span>
                  <select
                    value={nonSecretForm.transactionType}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, transactionType: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  >
                    <option value="CustomerBuyGoodsOnline">CustomerBuyGoodsOnline</option>
                    <option value="CustomerPayBillOnline">CustomerPayBillOnline</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_SHORTCODE / STORE_NUMBER</span>
                  <input
                    type="text"
                    value={nonSecretForm.storeNumber}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, storeNumber: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="1470353"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_TILL_NUMBER</span>
                  <input
                    type="text"
                    value={nonSecretForm.tillNumber}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, tillNumber: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="1953263"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_B2C_SHORTCODE</span>
                  <input
                    type="text"
                    value={nonSecretForm.b2cShortcode}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, b2cShortcode: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="1470353"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_B2C_COMMAND_ID</span>
                  <select
                    value={nonSecretForm.b2cCommandId}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, b2cCommandId: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  >
                    <option value="BusinessPayment">BusinessPayment</option>
                    <option value="SalaryPayment">SalaryPayment</option>
                    <option value="PromotionPayment">PromotionPayment</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_B2B_SHORTCODE</span>
                  <input
                    type="text"
                    value={nonSecretForm.b2bShortcode}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, b2bShortcode: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="1470353"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">MPESA_B2B_COMMAND_ID</span>
                  <select
                    value={nonSecretForm.b2bCommandId}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, b2bCommandId: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  >
                    <option value="BusinessPayBill">BusinessPayBill</option>
                    <option value="BusinessBuyGoods">BusinessBuyGoods</option>
                    <option value="B2CAccountTopUp">B2CAccountTopUp</option>
                    <option value="MerchantToMerchantTransfer">MerchantToMerchantTransfer</option>
                    <option value="BusinessTransferFromMMFToUtility">BusinessTransferFromMMFToUtility</option>
                    <option value="BusinessToBusinessTransfer">BusinessToBusinessTransfer</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">KCB_PAYBILL</span>
                  <input
                    type="text"
                    value={nonSecretForm.kcbPaybill}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, kcbPaybill: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="522522"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 font-bold">KCB_BUNI_ENV</span>
                  <select
                    value={nonSecretForm.kcbBuniEnv}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, kcbBuniEnv: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  >
                    <option value="production">production</option>
                    <option value="sandbox">sandbox</option>
                  </select>
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-slate-600 font-bold">KCB_BUNI_BASE_URL</span>
                  <input
                    type="url"
                    value={nonSecretForm.kcbBuniBaseUrl}
                    onChange={(e) => {
                      setNonSecretForm((p) => ({ ...p, kcbBuniBaseUrl: e.target.value }));
                      setNonSecretFormDirty(true);
                    }}
                    placeholder="https://api.buni.kcbgroup.com"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                  />
                </label>
              </div>
            </form>

            {/* Raw vs Effective Non-Secret Warnings Summary */}
            {envAudit.nonSecrets.some((item) => item.warning) && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1 font-mono text-[10px]">
                <div className="font-bold text-amber-900">Raw Secret Values Currently Overridden / Flagged:</div>
                {envAudit.nonSecrets
                  .filter((item) => item.warning)
                  .map((item) => (
                    <div key={item.key} className="text-amber-900">
                      • <strong>{item.key}</strong> (raw: <code>{item.rawValue}</code>) → {item.warning}
                    </div>
                  ))}
              </div>
            )}

            {/* Hidden Sensitive Secrets (Status-Only) */}
            <div className="space-y-2 pt-1 border-t border-slate-200">
              <h5 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                Hidden Sensitive Secrets (Edit in AI Studio → Settings → Secrets)
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[10px]">
                {envAudit.hiddenSecrets.map((sec) => (
                  <div
                    key={sec.key}
                    className="p-2 rounded-lg border border-slate-200 bg-slate-50/70 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{sec.key}</div>
                      <div className="text-[9px] text-slate-500 font-sans mt-0.5">{sec.note}</div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                        sec.status === 'SET'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : sec.status === 'WARNING'
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {sec.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE INCOMING WEBHOOK CALLBACKS FEED */}
      {(activeView === 'ALL' || activeView === 'WEBHOOKS') && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Webhook className="w-4 h-4 text-[#0b1930]" />
              <div>
                <h4 className="font-bold text-slate-900 text-xs">
                  Incoming M-Pesa B2C/B2B &amp; KCB Webhook Callbacks ({webhookCallbacks.length})
                </h4>
                <p className="text-[10px] text-slate-500">
                  Live raw JSON payloads captured directly as POST requests arrive at backend callback endpoints
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => handleLoopbackWebhookTest('B2C')}
                disabled={isSendingWebhookTest}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer disabled:opacity-50"
                title="Sends a safe unmatched PING payload to /api/mpesa/b2c-result to verify Express callback ingestion"
              >
                <Send className="w-3 h-3 text-emerald-600" />
                <span>Ping B2C Route</span>
              </button>
              <button
                type="button"
                onClick={() => handleLoopbackWebhookTest('B2B')}
                disabled={isSendingWebhookTest}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer disabled:opacity-50"
                title="Sends a safe unmatched PING payload to /api/mpesa/b2b-result to verify Express B2B callback ingestion"
              >
                <Send className="w-3 h-3 text-indigo-600" />
                <span>Ping B2B Route</span>
              </button>
              <button
                type="button"
                onClick={() => handleLoopbackWebhookTest('KCB')}
                disabled={isSendingWebhookTest}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold cursor-pointer disabled:opacity-50"
                title="Sends a safe unmatched PING payload to /api/kcb/callback to verify Express callback ingestion"
              >
                <Send className="w-3 h-3 text-[#004d25]" />
                <span>Ping KCB Route</span>
              </button>
              {webhookCallbacks.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearWebhooksOnly}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Feed</span>
                </button>
              )}
            </div>
          </div>

          {/* Public MPESA_CALLBACK_BASE_URL Configurator & Registered Callback Endpoints */}
          <div className="p-3 bg-slate-50/60 border-b border-slate-200 space-y-2.5">
            <form
              onSubmit={handleSaveCallbackBaseUrl}
              className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#0b1930]" />
                  <span className="text-[11px] font-bold text-slate-900">
                    Public M-Pesa &amp; Webhook Callback Base URL (MPESA_CALLBACK_BASE_URL)
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[9px] font-bold ${
                    health?.callbackConfig?.isDarajaCompatible
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {health?.callbackConfig?.isDarajaCompatible
                    ? `PUBLIC HTTPS (${health.callbackConfig.source})`
                    : health?.callbackConfig?.callbackAuthGated
                    ? 'AUTH-GATED PREVIEW'
                    : 'CHECK HTTPS'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <input
                  type="url"
                  value={callbackBaseInput}
                  onChange={(e) => {
                    setCallbackBaseInput(e.target.value);
                    setCallbackInputDirty(true);
                  }}
                  placeholder="https://your-public-domain-or-tunnel.example.com"
                  className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-semibold focus:outline-none focus:border-[#0b1930]"
                />
                <button
                  type="submit"
                  disabled={isSavingCallbackBase}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingCallbackBase ? 'Saving...' : 'Save Base URL'}
                </button>
                <button
                  type="button"
                  onClick={handleProbeCallbackReachability}
                  disabled={isProbingCallbackBase || isVerifyingMpesaCallbacks}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isProbingCallbackBase ? 'Testing...' : 'Test Reachability'}
                </button>
                <button
                  type="button"
                  onClick={handleVerifyAllMpesaCallbacks}
                  disabled={isVerifyingMpesaCallbacks || isProbingCallbackBase}
                  className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold cursor-pointer disabled:opacity-50"
                  title="Verifies all 5 M-Pesa webhook handlers (STK, B2C, B2B, C2B Validation & C2B Confirmation) without creating synthetic ledger entries"
                >
                  {isVerifyingMpesaCallbacks ? 'Verifying 5/5...' : 'Verify M-Pesa Callbacks'}
                </button>
                {health?.callbackConfig?.runtimeOverrideUrl && (
                  <button
                    type="button"
                    onClick={handleResetCallbackBaseUrl}
                    disabled={isSavingCallbackBase}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Reset
                  </button>
                )}
              </div>

              {callbackFeedback && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg border font-mono text-[10px] ${
                    callbackFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : callbackFeedback.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {callbackFeedback.text}
                </div>
              )}

              {mpesaVerifyEndpoints.length > 0 && (
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  {mpesaVerifyEndpoints.map((ep) => (
                    <span
                      key={ep.path}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-semibold ${
                        ep.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}
                    >
                      {ep.ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                      <span>
                        {ep.name}: HTTP {ep.httpStatus}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              {health?.callbackConfig?.warning && (
                <p className="text-[10px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                  {health.callbackConfig.warning} (Note: AI Studio <strong>Share</strong> URLs{' '}
                  <code className="font-mono">ais-pre-*</code> still enforce Google login; use{' '}
                  <strong>Deploy to Cloud Run</strong> with unauthenticated access allowed for live Safaricom push
                  delivery. Active STK Query polling still verifies deposits while auth-gated.)
                </p>
              )}
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[10px]">
              {callbackEndpoints.map((ep) => (
                <div
                  key={ep.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200"
                >
                  <div className="min-w-0">
                    <div className="text-[9px] text-slate-500 font-sans font-semibold">{ep.label}</div>
                    <div className="text-slate-800 truncate">{ep.url}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(`ep-${ep.key}`, ep.url)}
                    className="p-1 rounded hover:bg-slate-100 text-slate-600 shrink-0 cursor-pointer"
                    title="Copy callback URL"
                  >
                    {copiedId === `ep-${ep.key}` ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              ))}
            </div>

            {/* Webhook Kind Filters */}
            <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] pt-0.5">
              {(
                [
                  { id: 'ALL', label: `All Webhooks (${webhookCallbacks.length})` },
                  { id: 'MPESA_B2C_RESULT', label: 'B2C Result' },
                  { id: 'MPESA_B2C_TIMEOUT', label: 'B2C Timeout' },
                  { id: 'MPESA_B2B_RESULT', label: 'B2B Result' },
                  { id: 'MPESA_B2B_TIMEOUT', label: 'B2B Timeout' },
                  { id: 'MPESA_STK_CALLBACK', label: 'M-Pesa STK' },
                  { id: 'KCB_CALLBACK', label: 'KCB App' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWebhookKindFilter(tab.id)}
                  className={`px-2 py-1 rounded border font-bold cursor-pointer transition-colors ${
                    webhookKindFilter === tab.id
                      ? 'bg-[#0b1930] text-white border-[#0b1930]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredWebhooks.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-slate-600">
                No incoming M-Pesa Daraja or KCB IPN webhook POST callbacks have reached the backend server yet.
              </p>
              <p className="text-[11px] text-slate-500">
                When Safaricom Daraja or KCB posts to <span className="font-mono">/api/mpesa/b2c-result</span> or{' '}
                <span className="font-mono">/api/kcb/callback</span>, the raw JSON body will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredWebhooks.map((cb) => {
                const rawJson = formatRawPayload(cb);
                const isCollapsed = Boolean(collapsedWebhooks[cb.id]);
                return (
                  <div key={cb.id} className="p-3.5 space-y-2 hover:bg-slate-50/50 transition-colors">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                          <span className="text-slate-500 tabular-nums font-semibold">
                            {new Date(cb.receivedAt).toLocaleTimeString()}
                          </span>
                          {renderWebhookKindBadge(cb.kind)}
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-bold">
                            {cb.method} {cb.endpoint}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              cb.matchedTransaction
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-300'
                            }`}
                          >
                            {cb.matchedTransaction ? 'MATCHED TX' : 'UNMATCHED REF'}
                          </span>
                          {cb.resultCode !== undefined && (
                            <span className="px-1.5 py-0.5 rounded bg-white text-slate-700 border border-slate-200 font-semibold">
                              ResultCode: {String(cb.resultCode)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-500">
                          {cb.reference && <span>Ref: {cb.reference}</span>}
                          {cb.mpesaReceipt && (
                            <span className="text-emerald-700 font-bold">Receipt: {cb.mpesaReceipt}</span>
                          )}
                          <span>Source IP: {cb.sourceIp}</span>
                          <span className="truncate max-w-[220px]" title={cb.userAgent}>
                            UA: {cb.userAgent}
                          </span>
                          <span>Type: {cb.contentType}</span>
                        </div>

                        {cb.resultDesc && (
                          <p className="text-[11px] text-slate-800 font-medium">{cb.resultDesc}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 font-mono">
                        {renderPayloadStatusBadge(cb.rawPayload ?? cb.rawBodyText, cb.resultCode)}
                        <button
                          type="button"
                          onClick={() => handleCopyText(`wh-${cb.id}`, rawJson)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                          title="Copy Raw Webhook JSON"
                        >
                          {copiedId === `wh-${cb.id}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>Copy Raw</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedWebhooks((prev) => ({
                              ...prev,
                              [cb.id]: !prev[cb.id],
                            }))
                          }
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                        >
                          <span>{isCollapsed ? 'Show JSON' : 'Hide JSON'}</span>
                          {isCollapsed ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronUp className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <pre className="p-2.5 rounded-lg bg-slate-900 text-emerald-300 font-mono text-[10px] overflow-x-auto leading-relaxed">
                        {rawJson}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* API & DERIV WS DIAGNOSTIC RESPONSE STREAM */}
      {(activeView === 'ALL' || activeView === 'RESPONSES') && (
        <>
          {/* Filters Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'ALL', label: `All (${mergedLogs.length})` },
                  { id: 'P2P', label: 'P2P' },
                  { id: 'KCB_BANK', label: 'KCB App' },
                  { id: 'MPESA_B2C', label: 'M-Pesa B2C' },
                  { id: 'MPESA_B2B', label: 'M-Pesa B2B' },
                  { id: 'DERIV_SOURCE', label: 'Deriv WS' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChannelFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md border font-bold cursor-pointer transition-colors ${
                    channelFilter === tab.id
                      ? 'bg-[#0b1930] text-white border-[#0b1930]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setOutcomeFilter('ALL')}
                className={`px-2 py-1 rounded-md border font-semibold cursor-pointer ${
                  outcomeFilter === 'ALL'
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                All Outcomes
              </button>
              <button
                type="button"
                onClick={() => setOutcomeFilter('ISSUES')}
                className={`px-2 py-1 rounded-md border font-semibold cursor-pointer ${
                  outcomeFilter === 'ISSUES'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-50 text-rose-700 border-slate-200'
                }`}
              >
                Issues / Warnings ({issueCount})
              </button>
              <button
                type="button"
                onClick={() => setOutcomeFilter('HEALTHY')}
                className={`px-2 py-1 rounded-md border font-semibold cursor-pointer ${
                  outcomeFilter === 'HEALTHY'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-emerald-700 border-slate-200'
                }`}
              >
                OK / Pending
              </button>
            </div>
          </div>

          {/* Diagnostic Log Stream */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between font-mono text-[10px] text-slate-500">
              <span>
                Showing {filteredLogs.length} response event{filteredLogs.length === 1 ? '' : 's'}
              </span>
              <span>
                {lastUpdated ? `Last synced ${new Date(lastUpdated).toLocaleTimeString()}` : 'Syncing...'}
              </span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-xs text-slate-600">
                  No backend or Deriv WebSocket response events recorded yet for this filter.
                </p>
                <button
                  type="button"
                  onClick={handleRunLiveProbe}
                  disabled={isProbing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[11px] font-bold cursor-pointer"
                >
                  <Wifi className="w-3.5 h-3.5 text-[#2bbbad]" />
                  <span>Run Gateway Probe Now</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((log) => {
                  const isExpanded = expandedId === log.id;
                  return (
                    <div key={log.id} className="p-3 hover:bg-slate-50/70 transition-colors space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span className="text-slate-400 tabular-nums">
                              {new Date(log.timestamp).toLocaleTimeString()}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                log.source === 'DERIV_WS'
                                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                  : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {log.source === 'DERIV_WS' ? 'DERIV WS' : 'BACKEND'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#0b1930] text-white font-bold">
                              {log.channel}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold tabular-nums ${
                                log.httpStatus >= 400
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-slate-50 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {log.method} · {log.httpStatus}
                            </span>
                            <span className="text-slate-600 font-semibold truncate max-w-[260px]">
                              {log.endpoint}
                            </span>
                          </div>

                          <p className="text-[11px] text-slate-800 font-medium leading-relaxed">
                            {log.summary}
                          </p>

                          {(log.phoneOrTarget || log.usdAmount || log.reference) && (
                            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-500 tabular-nums">
                              {log.phoneOrTarget && <span>Target: {log.phoneOrTarget}</span>}
                              {typeof log.usdAmount === 'number' && log.usdAmount > 0 && (
                                <span>
                                  Amount: ${log.usdAmount.toFixed(2)}
                                  {log.kesAmount ? ` (KES ${log.kesAmount.toLocaleString()})` : ''}
                                </span>
                              )}
                              {log.reference && <span>Ref: {log.reference}</span>}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 font-mono">
                          {renderPayloadStatusBadge(log.responsePayload, log.outcome) ||
                            renderOutcomeBadge(log.outcome)}
                          {(log.outcome === 'WARNING' || log.outcome === 'UNCONFIGURED') &&
                            resolvePayloadStatusBadge(log.responsePayload, log.outcome) &&
                            renderOutcomeBadge(log.outcome)}

                          <button
                            type="button"
                            onClick={() => handleCopyJson(log)}
                            className="p-1.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 cursor-pointer"
                            title="Copy Diagnostic JSON"
                          >
                            {copiedId === log.id ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>

                          {log.responsePayload && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : log.id)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                            >
                              <span>Payload</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && log.responsePayload && (
                        <pre className="p-2.5 rounded-lg bg-slate-900 text-emerald-300 font-mono text-[10px] overflow-x-auto leading-relaxed">
                          {JSON.stringify(log.responsePayload, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
