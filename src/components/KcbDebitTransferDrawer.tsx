import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { useBiometric } from '../context/BiometricContext';
import { KES_PER_USD_RATE, normalizeKenyanPhone, usdToKes } from '../utils/mpesa';
import { DerivAuthGuardBar } from './DerivAuthGuardBar';
import { KcbTransferTracker } from './KcbTransferTracker';
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  KeyRound,
  Landmark,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';

interface KcbStatusSnapshot {
  loaded: boolean;
  ibankConnected: boolean;
  environment: 'sandbox' | 'production';
  mode: 'KCB_BUNI_API' | 'DARAJA_B2B_522522' | 'KCB_WEBHOOK_BRIDGE';
  buniBaseUrl: string;
  buniConfigured: boolean;
  darajaB2bConfigured: boolean;
  debitAccountMasked?: string;
  ibankAccountMasked?: string;
  kcbPaybill: string;
  companyCode: string;
  merchantId: string;
  callbackAuthGated?: boolean;
  buniOauthError?: string | null;
  apiWarning?: string | null;
  waitingReasons?: string[];
}

interface OAuthCheckResult {
  checked: boolean;
  loading: boolean;
  ok?: boolean;
  message?: string;
  keyLength?: number;
  secretLength?: number;
  tokenUrl?: string;
}

interface AccountInquiryResult {
  checked: boolean;
  loading: boolean;
  ok?: boolean;
  accountMasked?: string;
  accountTitle?: string;
  currency?: string;
  availableBalance?: number;
  status?: string;
  error?: string;
}

export const KcbDebitTransferDrawer: React.FC = () => {
  const {
    realAccount,
    safaricomPhone,
    cashierTransactions,
    createKcbDirectTransfer,
    verifyKcbTransferStatus,
    cancelPendingWithdrawal,
    isKcbDebitDrawerOpen,
    setIsKcbDebitDrawerOpen,
    openCashier,
  } = useTrading();
  const { requireStepUpAuth } = useBiometric();

  const [targetPreset, setTargetPreset] = useState<'DEBIT_ACCOUNT' | 'IBANK_ACCOUNT' | 'CUSTOM'>('DEBIT_ACCOUNT');
  const [customAccountNumber, setCustomAccountNumber] = useState<string>('');
  const [kcbRail, setKcbRail] = useState<'kcb_account' | 'paybill_522522' | 'kcb_vooma' | 'pesalink'>('kcb_account');
  const [fundingSource, setFundingSource] = useState<'STANDALONE_GATEWAY' | 'DERIV_REAL'>('STANDALONE_GATEWAY');
  const [dispatchVia, setDispatchVia] = useState<
    'auto' | 'buni' | 'daraja_b2b' | 'bridge'
  >('auto');
  const [usdAmount, setUsdAmount] = useState<number>(25);
  const [accountName, setAccountName] = useState<string>('KCB Debit Account');
  const [phone, setPhone] = useState<string>(safaricomPhone);
  const [narration, setNarration] = useState<string>('');

  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [verifyingTxId, setVerifyingTxId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [rowFeedback, setRowFeedback] = useState<{
    txId: string;
    ok: boolean;
    text: string;
  } | null>(null);

  const [oauthState, setOauthState] = useState<OAuthCheckResult>({ checked: false, loading: false });
  const [inquiryState, setInquiryState] = useState<AccountInquiryResult>({ checked: false, loading: false });

  const [statusInfo, setStatusInfo] = useState<KcbStatusSnapshot>({
    loaded: false,
    ibankConnected: false,
    environment: 'production',
    mode: 'KCB_WEBHOOK_BRIDGE',
    buniBaseUrl: 'https://api.buni.kcbgroup.com',
    buniConfigured: false,
    darajaB2bConfigured: false,
    kcbPaybill: '8167850',
    companyCode: '3193807',
    merchantId: 'JN01',
    apiWarning: null,
  });

  useEffect(() => {
    setPhone(safaricomPhone);
  }, [safaricomPhone]);

  const loadKcbStatus = useCallback(async () => {
    setIsLoadingStatus(true);
    try {
      const res = await fetch('/api/kcb/status');
      if (res.ok) {
        const data = await res.json();
        setStatusInfo({
          loaded: true,
          ibankConnected: Boolean(data.ibankConnected),
          environment: data.environment === 'sandbox' ? 'sandbox' : 'production',
          mode: data.mode || 'KCB_WEBHOOK_BRIDGE',
          buniBaseUrl: String(data.buniBaseUrl || 'https://api.buni.kcbgroup.com'),
          buniConfigured: Boolean(data.buniConfigured),
          darajaB2bConfigured: Boolean(data.darajaB2bConfigured),
          debitAccountMasked: data.debitAccountMasked || undefined,
          ibankAccountMasked: data.ibankAccountMasked || undefined,
          kcbPaybill: String(data.kcbPaybill || '8167850'),
          companyCode: String(data.companyCode || '3193807'),
          merchantId: String(data.merchantId || 'JN01'),
          callbackAuthGated: Boolean(data.callbackAuthGated),
          buniOauthError: data.buniOauthError ? String(data.buniOauthError) : null,
          apiWarning: data.apiWarning || null,
          waitingReasons: Array.isArray(data.waitingReasons) ? data.waitingReasons.map(String) : [],
        });
      } else {
        setStatusInfo((prev) => ({ ...prev, loaded: true }));
      }
    } catch {
      setStatusInfo((prev) => ({ ...prev, loaded: true }));
    } finally {
      setIsLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (!isKcbDebitDrawerOpen) return;
    void loadKcbStatus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsKcbDebitDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isKcbDebitDrawerOpen, loadKcbStatus, setIsKcbDebitDrawerOpen]);

  const parsedPhone = normalizeKenyanPhone(phone);
  const kesAmount = usdToKes(Math.max(0, usdAmount));
  const cleanedCustomAcct = customAccountNumber.trim().replace(/\s+/g, '');
  const customAcctValid = /^[A-Za-z0-9-]{6,20}$/.test(cleanedCustomAcct);

  const amountValidationError = useMemo(() => {
    if (!Number.isFinite(usdAmount) || usdAmount <= 0) {
      return 'Enter a valid transfer amount in USD.';
    }
    if (usdAmount < 10) {
      return 'Minimum KCB transfer is $10.00 USD.';
    }
    if (fundingSource === 'STANDALONE_GATEWAY') {
      if (usdAmount > 10000) {
        return 'Maximum single standalone KCB transfer is $10,000.00 USD.';
      }
      return null;
    }
    if (usdAmount > realAccount.balance) {
      return `Exceeds Deriv Real balance ($${realAccount.balance.toFixed(2)} USD on ${realAccount.loginId}).`;
    }
    return null;
  }, [fundingSource, realAccount.balance, realAccount.loginId, usdAmount]);

  const recentKcbTransfers = useMemo(
    () => cashierTransactions.filter((tx) => tx.method === 'KCB_BANK').slice(0, 6),
    [cashierTransactions]
  );

  const handleVerifyKeys = async () => {
    setOauthState({ checked: false, loading: true });
    try {
      const res = await fetch('/api/kcb/verify-oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: true }),
      });
      const data = await res.json().catch(() => ({}));
      setOauthState({
        checked: true,
        loading: false,
        ok: Boolean(data.ok),
        message: String(data.message || data.error || 'KCB Buni credential handshake finished.'),
        keyLength: typeof data.keyLength === 'number' ? data.keyLength : undefined,
        secretLength: typeof data.secretLength === 'number' ? data.secretLength : undefined,
        tokenUrl: data.tokenUrl ? String(data.tokenUrl) : undefined,
      });
      await loadKcbStatus();
    } catch {
      setOauthState({
        checked: true,
        loading: false,
        ok: false,
        message: 'Unable to reach /api/kcb/verify-oauth.',
      });
    }
  };

  const handleAccountInquiry = async () => {
    setInquiryState({ checked: false, loading: true });
    try {
      const payload =
        targetPreset === 'CUSTOM' && cleanedCustomAcct
          ? { accountNumber: cleanedCustomAcct }
          : {
              targetPreset,
              useConfiguredDebitAccount: targetPreset === 'DEBIT_ACCOUNT',
            };
      const res = await fetch('/api/kcb/account-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setInquiryState({
          checked: true,
          loading: false,
          ok: true,
          accountMasked: data.accountMasked,
          accountTitle: data.accountTitle,
          currency: data.currency || 'KES',
          availableBalance: data.availableBalance,
          status: data.status || 'ACTIVE',
        });
      } else {
        setInquiryState({
          checked: true,
          loading: false,
          ok: false,
          accountMasked: data.accountMasked,
          error: String(data.error || 'Unable to query KCB account details.'),
        });
      }
    } catch {
      setInquiryState({
        checked: true,
        loading: false,
        ok: false,
        error: 'Unable to reach /api/kcb/account-inquiry.',
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setRowFeedback(null);

    if (amountValidationError) {
      setFeedback({ type: 'error', text: amountValidationError });
      return;
    }

    if (kcbRail === 'kcb_vooma') {
      if (!parsedPhone.valid) {
        setFeedback({
          type: 'error',
          text: 'Enter a valid Kenyan mobile number registered on KCB Vooma (e.g. 0728424076).',
        });
        return;
      }
    } else if (targetPreset === 'CUSTOM' && !customAcctValid) {
      setFeedback({
        type: 'error',
        text: 'Enter a valid KCB account number (6–20 alphanumeric or digit characters).',
      });
      return;
    } else if (targetPreset === 'DEBIT_ACCOUNT' && statusInfo.loaded && !statusInfo.debitAccountMasked) {
      setFeedback({
        type: 'error',
        text: 'KCB_DEBIT_ACCOUNT is not set in Secrets. Select Custom KCB Account or configure KCB_DEBIT_ACCOUNT.',
      });
      return;
    } else if (targetPreset === 'IBANK_ACCOUNT' && statusInfo.loaded && !statusInfo.ibankAccountMasked) {
      setFeedback({
        type: 'error',
        text: 'KCB_IBANK_ACCOUNT is not set in Secrets. Select KCB Debit Account or Custom KCB Account.',
      });
      return;
    }

    const targetSummary =
      kcbRail === 'kcb_vooma'
        ? `KCB Vooma ${parsedPhone.formatted}`
        : targetPreset === 'DEBIT_ACCOUNT'
        ? `KCB Debit Account (${statusInfo.debitAccountMasked || 'Configured'})`
        : targetPreset === 'IBANK_ACCOUNT'
        ? `KCB iBank Account (${statusInfo.ibankAccountMasked || 'Configured'})`
        : `KCB Account ${cleanedCustomAcct}`;

    const approved = await requireStepUpAuth(
      `Authorize Transfer to ${targetSummary}`,
      `$${usdAmount.toFixed(2)} USD (KES ${kesAmount.toLocaleString()})`
    );
    if (!approved) {
      setFeedback({
        type: 'error',
        text: 'Biometric confirmation cancelled. Transfer to KCB debit account was not sent.',
      });
      return;
    }

    setIsSubmitting(true);
    const res = await createKcbDirectTransfer({
      action: 'TRANSFER',
      kcbRail,
      usdAmount,
      kesAmount,
      targetPreset: kcbRail === 'kcb_vooma' ? 'CUSTOM' : targetPreset,
      accountNumber:
        kcbRail === 'kcb_vooma'
          ? parsedPhone.local
          : targetPreset === 'CUSTOM'
          ? cleanedCustomAcct
          : undefined,
      accountName: accountName.trim() || undefined,
      phone: parsedPhone.valid ? parsedPhone.local : undefined,
      narration:
        narration.trim() ||
        `Transfer to ${
          targetPreset === 'DEBIT_ACCOUNT'
            ? `KCB Debit (${statusInfo.debitAccountMasked || '37**0012'})`
            : targetPreset === 'IBANK_ACCOUNT'
            ? `KCB iBank (${statusInfo.ibankAccountMasked || '13****7222'})`
            : cleanedCustomAcct || 'KCB'
        }`,
      dispatchVia,
      fundingSource,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setFeedback({ type: 'error', text: res.message });
      return;
    }

    setFeedback({
      type: res.confirmed ? 'success' : 'info',
      text: res.message,
    });
    void loadKcbStatus();
  };

  const handleVerifyRow = async (txId: string, refOrId: string) => {
    setVerifyingTxId(txId);
    setRowFeedback(null);
    const res = await verifyKcbTransferStatus(refOrId);
    setVerifyingTxId(null);
    setRowFeedback({
      txId,
      ok: res.ok,
      text: res.message,
    });
    void loadKcbStatus();
  };

  if (!isKcbDebitDrawerOpen) return null;

  const modeBadgeLabel =
    statusInfo.mode === 'KCB_BUNI_API'
      ? `KCB BUNI (${statusInfo.environment.toUpperCase()})`
      : statusInfo.mode === 'DARAJA_B2B_522522'
      ? `DARAJA B2B -> ${statusInfo.kcbPaybill}`
      : 'KCB IPN BRIDGE';

  return (
    <div className="fixed inset-0 z-50 flex justify-end select-none">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1.5px]"
        onClick={() => setIsKcbDebitDrawerOpen(false)}
      />

      {/* Right-Hand Slide-Over Drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Transfer to KCB Debit Account"
        className="relative z-10 w-full max-w-lg bg-white border-l border-slate-200 shadow-2xl flex flex-col h-full text-xs"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-[#004d25] text-white border-b border-[#003b1c]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0b1930] text-[#84bd00] flex items-center justify-center shrink-0 border border-white/10">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-white text-sm truncate">Transfer to KCB Debit Account</h3>
                <span className="px-1.5 py-0.5 rounded bg-[#0b1930] text-[#84bd00] font-mono text-[9px] font-bold">
                  {modeBadgeLabel}
                </span>
              </div>
              <p className="text-[11px] text-emerald-100/90 font-mono truncate">
                Paybill #{statusInfo.kcbPaybill} · Co. {statusInfo.companyCode} · Merchant {statusInfo.merchantId}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsKcbDebitDrawerOpen(false)}
            aria-label="Close KCB Debit Transfer Drawer"
            className="p-2 text-emerald-100 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#f8fafc]">
          {/* KCB API Keys & Account Handshake Card */}
          <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#004d25]" />
                <div>
                  <div className="font-bold text-slate-900 text-xs">KCB Buni Communication Layer</div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {statusInfo.buniConfigured
                      ? 'KCB_CONSUMER_KEY & SECRET active on server'
                      : 'KCB_CONSUMER_KEY / SECRET missing in Secrets'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleVerifyKeys}
                  disabled={oauthState.loading}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#004d25] hover:bg-[#006633] text-white font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="w-3 h-3 text-[#84bd00]" />
                  <span>{oauthState.loading ? 'Testing...' : 'Verify Keys'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAccountInquiry}
                  disabled={inquiryState.loading}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
                >
                  <Wallet className="w-3 h-3 text-[#004d25]" />
                  <span>{inquiryState.loading ? 'Querying...' : 'Check Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={loadKcbStatus}
                  disabled={isLoadingStatus}
                  title="Refresh KCB gateway status"
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStatus ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[10px] pt-1">
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[9px]">KCB_DEBIT_ACCOUNT</span>
                <span className="font-bold text-slate-900">
                  {statusInfo.debitAccountMasked || 'Not Configured'}
                </span>
              </div>
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[9px]">KCB_IBANK_ACCOUNT</span>
                <span className="font-bold text-slate-900">
                  {statusInfo.ibankAccountMasked || 'Not Configured'}
                </span>
              </div>
            </div>

            {oauthState.checked && (
              <div
                className={`p-2.5 rounded-lg border font-mono text-[10px] leading-relaxed ${
                  oauthState.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="font-bold mb-0.5">
                  {oauthState.ok ? 'KCB Buni OAuth2 Verified' : 'KCB Buni OAuth2 Notice'}
                  {typeof oauthState.keyLength === 'number' && typeof oauthState.secretLength === 'number'
                    ? ` (Key ${oauthState.keyLength}ch / Secret ${oauthState.secretLength}ch)`
                    : ''}
                </div>
                <div>{oauthState.message}</div>
              </div>
            )}

            {inquiryState.checked && (
              <div
                className={`p-2.5 rounded-lg border font-mono text-[10px] leading-relaxed ${
                  inquiryState.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                {inquiryState.ok ? (
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {inquiryState.accountMasked} {inquiryState.accountTitle ? `(${inquiryState.accountTitle})` : ''} ·{' '}
                      <strong>{inquiryState.status}</strong>
                    </span>
                    <span className="font-bold text-emerald-800">
                      {inquiryState.availableBalance !== undefined
                        ? `${inquiryState.currency} ${inquiryState.availableBalance.toLocaleString()}`
                        : 'Verified'}
                    </span>
                  </div>
                ) : (
                  <span>{inquiryState.error}</span>
                )}
              </div>
            )}

            {statusInfo.loaded &&
              ((statusInfo.waitingReasons && statusInfo.waitingReasons.length > 0) ||
                (!oauthState.checked && (statusInfo.apiWarning || statusInfo.buniOauthError))) && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 font-mono text-[10px] space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Why KCB transfers stay in waiting</span>
                  </div>
                  <ul className="space-y-0.5 leading-snug list-disc pl-4">
                    {(statusInfo.waitingReasons && statusInfo.waitingReasons.length > 0
                      ? statusInfo.waitingReasons
                      : [statusInfo.apiWarning, statusInfo.buniOauthError].filter(Boolean)
                    ).map((reason, idx) => (
                      <li key={idx} className="break-words">
                        {reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border font-mono text-[11px] flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : feedback.type === 'error' ? (
                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{feedback.text}</span>
            </div>
          )}

          {/* Transfer Form */}
          <form onSubmit={handleSubmit} className="p-4 bg-white border border-slate-200 rounded-xl shadow-xs space-y-3.5">
            {/* Destination Target Account Selector */}
            {kcbRail !== 'kcb_vooma' && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-800 block">Destination KCB Account</span>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setTargetPreset('DEBIT_ACCOUNT')}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      targetPreset === 'DEBIT_ACCOUNT'
                        ? 'bg-[#004d25] text-white border-[#004d25] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold">
                      <CreditCard className="w-3 h-3 shrink-0" />
                      <span>KCB Debit</span>
                    </div>
                    <div
                      className={`text-[9px] mt-0.5 truncate ${
                        targetPreset === 'DEBIT_ACCOUNT' ? 'text-[#84bd00]' : 'text-slate-500'
                      }`}
                    >
                      {statusInfo.debitAccountMasked || 'Configured Secret'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTargetPreset('IBANK_ACCOUNT')}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      targetPreset === 'IBANK_ACCOUNT'
                        ? 'bg-[#004d25] text-white border-[#004d25] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold">
                      <Landmark className="w-3 h-3 shrink-0" />
                      <span>KCB iBank</span>
                    </div>
                    <div
                      className={`text-[9px] mt-0.5 truncate ${
                        targetPreset === 'IBANK_ACCOUNT' ? 'text-[#84bd00]' : 'text-slate-500'
                      }`}
                    >
                      {statusInfo.ibankAccountMasked || 'Configured Secret'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTargetPreset('CUSTOM')}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      targetPreset === 'CUSTOM'
                        ? 'bg-[#0b1930] text-white border-[#0b1930] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-bold">
                      <Building2 className="w-3 h-3 shrink-0" />
                      <span>Custom Acct</span>
                    </div>
                    <div
                      className={`text-[9px] mt-0.5 truncate ${
                        targetPreset === 'CUSTOM' ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      6–20 Digits
                    </div>
                  </button>
                </div>

                {targetPreset === 'CUSTOM' && (
                  <div className="pt-1">
                    <input
                      type="text"
                      value={customAccountNumber}
                      onChange={(e) => setCustomAccountNumber(e.target.value)}
                      placeholder="Enter KCB Account Number (e.g. 1100293847)"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#004d25]"
                    />
                    {cleanedCustomAcct.length > 0 && !customAcctValid && (
                      <span className="text-[10px] font-mono text-rose-600 block mt-1">
                        Enter 6–20 alphanumeric or digit characters.
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Funding Source */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800">Funding Source</span>
                <div className="flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setFundingSource('STANDALONE_GATEWAY')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer font-bold ${
                      fundingSource === 'STANDALONE_GATEWAY' ? 'bg-[#004d25] text-white' : 'text-slate-600'
                    }`}
                  >
                    Direct KCB Keys
                  </button>
                  <button
                    type="button"
                    onClick={() => setFundingSource('DERIV_REAL')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer font-bold ${
                      fundingSource === 'DERIV_REAL' ? 'bg-[#0b1930] text-white' : 'text-slate-600'
                    }`}
                  >
                    Deriv Real ({realAccount.loginId} · ${realAccount.balance.toFixed(0)})
                  </button>
                </div>
              </div>

              {fundingSource === 'DERIV_REAL' && (
                <DerivAuthGuardBar
                  compact
                  contextLabel="Deriv Real Funding Source"
                  onOpenConnectToken={() => {
                    setIsKcbDebitDrawerOpen(false);
                    openCashier('deriv_mpesa');
                  }}
                />
              )}
            </div>

            {/* Channel Selector */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-800 block">Transfer Rail</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[10px]">
                {(
                  [
                    { id: 'kcb_account', label: 'KCB IFT', icon: Landmark },
                    { id: 'paybill_522522', label: `Paybill ${statusInfo.kcbPaybill}`, icon: Building2 },
                    { id: 'kcb_vooma', label: 'Vooma App', icon: Smartphone },
                    { id: 'pesalink', label: 'PesaLink', icon: ArrowRightLeft },
                  ] as const
                ).map((rail) => {
                  const Icon = rail.icon;
                  return (
                    <button
                      key={rail.id}
                      type="button"
                      onClick={() => setKcbRail(rail.id)}
                      className={`py-2 px-2 rounded-lg border flex items-center justify-center gap-1 cursor-pointer font-bold transition-colors ${
                        kcbRail === rail.id
                          ? 'bg-[#004d25] text-white border-[#004d25]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span className="truncate">{rail.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Amount */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label className="font-bold text-slate-800">Amount (USD)</label>
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  = KES {kesAmount.toLocaleString()} @ {KES_PER_USD_RATE.toFixed(2)}
                </span>
              </div>
              <div className="relative mb-2">
                <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-mono text-sm">
                  $
                </span>
                <input
                  type="number"
                  min={10}
                  step={5}
                  value={usdAmount}
                  onChange={(e) => setUsdAmount(Number(e.target.value))}
                  className={`w-full pl-8 pr-3 py-2 bg-white border rounded-xl font-mono text-base text-slate-900 font-bold focus:outline-none tabular-nums ${
                    amountValidationError
                      ? 'border-rose-400 focus:border-rose-600 bg-rose-50/30'
                      : 'border-slate-300 focus:border-[#004d25]'
                  }`}
                />
              </div>
              {amountValidationError && (
                <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-mono text-[10px] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>{amountValidationError}</span>
                </div>
              )}
              <div className="grid grid-cols-6 gap-1 font-mono text-[10px]">
                {[10, 25, 50, 100, 250, 500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setUsdAmount(amt)}
                    className={`py-1.5 rounded-lg border transition-colors cursor-pointer ${
                      usdAmount === amt
                        ? 'bg-[#004d25] text-white border-[#004d25] font-bold'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    ${amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Metadata & Route */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-slate-800 text-[11px] block mb-1">
                  {kcbRail === 'kcb_vooma' ? 'KCB Vooma Mobile' : 'SMS Alert Mobile (Optional)'}
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0728424076"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#004d25]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-800 text-[11px] block mb-1">Beneficiary Holder Name</label>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="KCB Debit Account"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#004d25]"
                />
              </div>

              <div>
                <label className="font-bold text-slate-800 text-[11px] block mb-1">Communication Route</label>
                <select
                  value={dispatchVia}
                  onChange={(e) => setDispatchVia(e.target.value as typeof dispatchVia)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-xl font-mono text-[11px] text-slate-900 font-semibold focus:outline-none focus:border-[#004d25]"
                >
                  <option value="auto">Auto (KCB Keys -&gt; Daraja -&gt; IPN)</option>
                  <option value="buni">KCB Buni API Keys Only</option>
                  <option value="daraja_b2b">Safaricom Daraja B2B Paybill</option>
                  <option value="bridge">KCB IPN Bridge</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-800 text-[11px] block mb-1">Narration / Reference</label>
                <input
                  type="text"
                  value={narration}
                  onChange={(e) => setNarration(e.target.value)}
                  placeholder="Optional bank remark"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#004d25]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || Boolean(amountValidationError)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#004d25] hover:bg-[#006633] disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
            >
              <Send className="w-3.5 h-3.5 text-[#84bd00]" />
              <span>
                {isSubmitting
                  ? 'Dispatching via KCB Gateway...'
                  : `Send $${Number.isFinite(usdAmount) ? usdAmount.toFixed(2) : '0.00'} (KES ${kesAmount.toLocaleString()}) to KCB`}
              </span>
            </button>
          </form>

          {/* Real-Time KCB Transfer Status Tracker */}
          <KcbTransferTracker
            compact={true}
            defaultFilter="ALL"
            title="KCB Transfer Real-Time Status Tracker"
            onStatusFeedback={() => {
              void loadKcbStatus();
            }}
          />
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-white border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-slate-500">
            Keys remain server-side in `/api/kcb/*`
          </span>
          <button
            type="button"
            onClick={() => {
              setIsKcbDebitDrawerOpen(false);
              openCashier('kcb');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[10px] font-bold cursor-pointer"
          >
            <ExternalLink className="w-3 h-3 text-[#2bbbad]" />
            <span>Open Full KCB Panel</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
