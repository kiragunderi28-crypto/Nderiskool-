import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { useBiometric } from '../context/BiometricContext';
import { derivWsService } from '../services/derivWs';
import { KES_PER_USD_RATE, normalizeKenyanPhone, usdToKes } from '../utils/mpesa';
import { DerivAuthGuardBar } from './DerivAuthGuardBar';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Landmark,
  Link2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  XCircle,
  Zap,
} from 'lucide-react';

interface PaymentAgentItem {
  loginId: string;
  name: string;
  minWithdrawal: number;
  maxWithdrawal: number;
  withdrawalCommission: number;
  depositCommission: number;
  telephone: string;
  url: string;
  summary: string;
  isLiveAgent: boolean;
}

export const DerivMpesaCashierPanel: React.FC<{
  onOpenConnectToken?: () => void;
}> = ({ onOpenConnectToken }) => {
  const {
    account,
    realAccount,
    mpesaGatewayStatus,
    refreshMpesaGatewayStatus,
    verifyDarajaOAuth,
    safaricomPhone,
    safaricomMsisdn,
    updateSafaricomPhone,
    depositFunds,
    withdrawFunds,
    withdrawViaDerivPaymentAgent,
    transferBetweenDerivAccounts,
    createKcbDirectTransfer,
    cancelPendingWithdrawal,
    syncMpesaBalance,
    syncDerivRealBalance,
    switchAccountMode,
    cashierTransactions,
    setCashierTab,
    setIsConnectModalOpen,
    openKcbDebitDrawer,
  } = useTrading();
  const { requireStepUpAuth } = useBiometric();

  const [direction, setDirection] = useState<'DEPOSIT' | 'TRANSFER' | 'WITHDRAWAL'>('DEPOSIT');
  const [withdrawRail, setWithdrawRail] = useState<'DARAJA_B2C' | 'DERIV_AGENT'>('DARAJA_B2C');
  const [transferRail, setTransferRail] = useState<'DERIV_INTERNAL' | 'KCB_IBANK' | 'MPESA_B2C'>('DERIV_INTERNAL');
  const [transferToId, setTransferToId] = useState<string>(() => {
    const alt = realAccount.accountList?.find(
      (a) => a.loginid && a.loginid !== realAccount.loginId && !a.is_virtual
    );
    return alt?.loginid || '';
  });
  const [kcbRail, setKcbRail] = useState<'kcb_account' | 'paybill_522522' | 'kcb_vooma' | 'pesalink'>('kcb_account');
  const [kcbAccountNumber, setKcbAccountNumber] = useState<string>('');
  const [kcbAccountName, setKcbAccountName] = useState<string>('');
  const [targetAccount, setTargetAccount] = useState<'REAL' | 'CURRENT'>('REAL');

  const [usdAmount, setUsdAmount] = useState<number>(25);
  const [phone, setPhone] = useState<string>(safaricomPhone);
  const [verificationCode, setVerificationCode] = useState<string>('');
  const [checkingTxId, setCheckingTxId] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSyncingDeriv, setIsSyncingDeriv] = useState<boolean>(false);
  const [isSyncingMpesa, setIsSyncingMpesa] = useState<boolean>(false);
  const [isVerifyingDaraja, setIsVerifyingDaraja] = useState<boolean>(false);
  const [isTogglingTill, setIsTogglingTill] = useState<boolean>(false);
  const [isLoadingAgents, setIsLoadingAgents] = useState<boolean>(false);
  const [paymentAgents, setPaymentAgents] = useState<PaymentAgentItem[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [officialCashierUrl, setOfficialCashierUrl] = useState<string | null>(null);
  const [isFetchingOfficialUrl, setIsFetchingOfficialUrl] = useState<boolean>(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
    cashierUrl?: string;
  } | null>(null);

  useEffect(() => {
    setPhone(safaricomPhone);
  }, [safaricomPhone]);

  useEffect(() => {
    const alt = realAccount.accountList?.find(
      (a) => a.loginid && a.loginid !== realAccount.loginId && !a.is_virtual
    );
    if (alt?.loginid) {
      setTransferToId((prev) => (!prev || prev === realAccount.loginId ? alt.loginid : prev));
    }
  }, [realAccount.loginId, realAccount.accountList]);

  const loadPaymentAgents = useCallback(async () => {
    setIsLoadingAgents(true);
    try {
      const res = await derivWsService.fetchKenyanPaymentAgents();
      setPaymentAgents(res.agents);
      if (res.agents.length > 0) {
        setSelectedAgentId((prev) => prev || res.agents[0].loginId);
      }
    } catch {
      // keep existing list
    } finally {
      setIsLoadingAgents(false);
    }
  }, []);

  useEffect(() => {
    void loadPaymentAgents();
  }, [loadPaymentAgents]);

  const hasLiveToken = Boolean(realAccount.token && realAccount.token !== 'CR-NDERISKOOL-LIVE');
  const parsedPhone = normalizeKenyanPhone(phone);
  const kesAmount = usdToKes(Math.max(0, usdAmount));
  const selectedAgent = useMemo(
    () => paymentAgents.find((a) => a.loginId === selectedAgentId) || null,
    [paymentAgents, selectedAgentId]
  );

  const amountError = useMemo(() => {
    if (!Number.isFinite(usdAmount) || usdAmount <= 0) {
      return 'Enter a valid USD amount.';
    }
    if (usdAmount < 10) {
      return 'Minimum Deriv M-Pesa Cashier transaction is $10.00 USD.';
    }
    if ((direction === 'WITHDRAWAL' || direction === 'TRANSFER') && usdAmount > realAccount.balance) {
      return `Exceeds Deriv Real (${realAccount.loginId}) available balance ($${realAccount.balance.toFixed(2)} USD).`;
    }
    return null;
  }, [direction, realAccount.balance, realAccount.loginId, usdAmount]);

  const recentMpesaLedger = useMemo(
    () =>
      cashierTransactions
        .filter((tx) =>
          ['MPESA', 'DERIV_P2P', 'DERIV_REAL_ACCOUNT', 'DERIV_PAYMENT_AGENT', 'KCB_BANK'].includes(tx.method)
        )
        .slice(0, 8),
    [cashierTransactions]
  );

  const handleSyncDeriv = async () => {
    setIsSyncingDeriv(true);
    const res = await syncDerivRealBalance();
    setIsSyncingDeriv(false);
    setFeedback({
      type: res.ok ? 'success' : 'error',
      text: res.message,
    });
  };

  const handleSyncMpesa = async () => {
    setIsSyncingMpesa(true);
    const res = await syncMpesaBalance();
    setIsSyncingMpesa(false);
    setFeedback({
      type: res.ok ? 'success' : 'info',
      text: res.message,
    });
  };

  const handleVerifyDaraja = async () => {
    setIsVerifyingDaraja(true);
    const res = await verifyDarajaOAuth();
    setIsVerifyingDaraja(false);
    setFeedback({
      type: res.ok ? 'success' : 'error',
      text: res.message,
    });
  };

  const handleToggleTillMode = async () => {
    setIsTogglingTill(true);
    try {
      const useBuyGoods = mpesaGatewayStatus.stkTransactionType !== 'CustomerBuyGoodsOnline';
      await fetch('/api/mpesa/till-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          useBuyGoods
            ? { transactionType: 'CustomerBuyGoodsOnline', storeNumber: '1470353', tillNumber: '1953263' }
            : { transactionType: 'CustomerPayBillOnline', shortcode: '8167850' }
        ),
      });
      await refreshMpesaGatewayStatus(false);
    } finally {
      setIsTogglingTill(false);
    }
  };

  const handleFetchOfficialCashier = async (action: 'deposit' | 'withdraw') => {
    setIsFetchingOfficialUrl(true);
    try {
      const res = await derivWsService.getCashierUrl(action);
      setOfficialCashierUrl(res.url);
      if (res.error) {
        setFeedback({ type: 'info', text: res.error, cashierUrl: res.url });
      } else {
        setFeedback({
          type: 'success',
          text: `Live Deriv Official Cashier ${action} link ready for ${realAccount.loginId}.`,
          cashierUrl: res.url,
        });
      }
    } finally {
      setIsFetchingOfficialUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (amountError) {
      setFeedback({ type: 'error', text: amountError });
      return;
    }

    const needsPhone =
      direction === 'DEPOSIT' ||
      (direction === 'TRANSFER' && (transferRail === 'MPESA_B2C' || (transferRail === 'KCB_IBANK' && kcbRail === 'kcb_vooma'))) ||
      (direction === 'WITHDRAWAL' && withdrawRail === 'DARAJA_B2C');

    if (needsPhone && !parsedPhone.valid) {
      setFeedback({
        type: 'error',
        text: 'Enter a valid Safaricom M-Pesa mobile number (e.g. 0793950512, 0728424076, or +254183974572).',
      });
      return;
    }

    if (parsedPhone.valid) {
      updateSafaricomPhone(parsedPhone.local);
    }

    if (direction === 'DEPOSIT') {
      setIsSubmitting(true);
      const res = await depositFunds({
        amount: usdAmount,
        method: 'MPESA',
        methodName: 'Deriv M-Pesa Express (Daraja STK)',
        sourceDetails: parsedPhone.local,
        targetAccount,
      });
      setIsSubmitting(false);
      setFeedback({
        type: res.success ? (res.pendingConfirmation ? 'info' : 'success') : 'error',
        text: res.message,
        cashierUrl: res.cashierUrl,
      });
      return;
    }

    if (direction === 'TRANSFER') {
      if (transferRail === 'DERIV_INTERNAL') {
        const cleanTo = transferToId.trim().toUpperCase();
        if (!cleanTo || cleanTo === realAccount.loginId.toUpperCase()) {
          setFeedback({
            type: 'error',
            text: 'Enter a valid destination Deriv CR, MTR, or MT5 login ID different from the source account.',
          });
          return;
        }
        const approved = await requireStepUpAuth(
          'Authorize Deriv Account Transfer',
          `$${usdAmount.toFixed(2)} USD: ${realAccount.loginId} -> ${cleanTo}`
        );
        if (!approved) {
          setFeedback({
            type: 'error',
            text: 'Biometric confirmation cancelled. Deriv internal transfer was not executed.',
          });
          return;
        }
        setIsSubmitting(true);
        const res = await transferBetweenDerivAccounts({
          accountFrom: realAccount.loginId,
          accountTo: cleanTo,
          amount: usdAmount,
          currency: realAccount.currency || 'USD',
        });
        setIsSubmitting(false);
        setFeedback({
          type: res.success ? 'success' : 'error',
          text: res.message,
          cashierUrl: 'https://app.deriv.com/cashier/account-transfer',
        });
        return;
      }

      if (transferRail === 'KCB_IBANK') {
        const cleanedKcbAcct = kcbAccountNumber.trim().replace(/\s+/g, '');
        if (kcbRail !== 'kcb_vooma' && !/^[A-Za-z0-9-]{6,20}$/.test(cleanedKcbAcct)) {
          setFeedback({
            type: 'error',
            text: 'Enter a valid KCB iBank account number (6-20 alphanumeric/digit characters).',
          });
          return;
        }
        const approved = await requireStepUpAuth(
          'Authorize Deriv Real -> KCB Transfer',
          `$${usdAmount.toFixed(2)} USD (KES ${kesAmount.toLocaleString()}) -> KCB ${
            kcbRail === 'kcb_vooma' ? parsedPhone.local : cleanedKcbAcct
          }`
        );
        if (!approved) {
          setFeedback({
            type: 'error',
            text: 'Biometric confirmation cancelled. KCB transfer was not dispatched.',
          });
          return;
        }
        setIsSubmitting(true);
        const res = await createKcbDirectTransfer({
          action: 'TRANSFER',
          kcbRail,
          usdAmount,
          kesAmount,
          accountNumber: kcbRail === 'kcb_vooma' ? parsedPhone.local : cleanedKcbAcct,
          accountName: kcbAccountName.trim() || undefined,
          phone: parsedPhone.valid ? parsedPhone.local : undefined,
          fundingSource: 'DERIV_REAL',
        });
        setIsSubmitting(false);
        setFeedback({
          type: res.success ? (res.confirmed ? 'success' : 'info') : 'error',
          text: res.message,
        });
        return;
      }

      // transferRail === 'MPESA_B2C'
      const approved = await requireStepUpAuth(
        'Authorize Deriv Real -> M-Pesa Transfer',
        `$${usdAmount.toFixed(2)} USD (KES ${kesAmount.toLocaleString()}) -> ${parsedPhone.formatted}`
      );
      if (!approved) {
        setFeedback({
          type: 'error',
          text: 'Biometric confirmation cancelled. Deriv -> M-Pesa transfer was not executed.',
        });
        return;
      }
      setIsSubmitting(true);
      const res = await withdrawFunds({
        amount: usdAmount,
        method: 'MPESA',
        methodName: 'Deriv Transfer -> M-Pesa B2C',
        destinationDetails: parsedPhone.local,
        withdrawalDirection: 'FROM_REAL',
      });
      setIsSubmitting(false);
      setFeedback({
        type: res.success ? (res.pendingConfirmation ? 'info' : 'success') : 'error',
        text: res.message,
        cashierUrl: res.cashierUrl,
      });
      return;
    }

    // WITHDRAWAL (Deriv Real -> M-Pesa or Payment Agent)
    const approved = await requireStepUpAuth(
      'Authorize Deriv M-Pesa Withdrawal',
      `$${usdAmount.toFixed(2)} USD (KES ${kesAmount.toLocaleString()}) -> ${
        withdrawRail === 'DERIV_AGENT' ? selectedAgent?.name || 'Deriv Payment Agent' : parsedPhone.formatted
      }`
    );
    if (!approved) {
      setFeedback({
        type: 'error',
        text: 'Biometric confirmation cancelled. Deriv withdrawal was not executed.',
      });
      return;
    }

    setIsSubmitting(true);
    if (withdrawRail === 'DERIV_AGENT') {
      if (!selectedAgent?.loginId) {
        setIsSubmitting(false);
        setFeedback({
          type: 'error',
          text: 'Select a live Kenya Payment Agent to execute paymentagent_withdraw.',
          cashierUrl: 'https://app.deriv.com/cashier/payment-agent',
        });
        return;
      }
      const paRes = await withdrawViaDerivPaymentAgent({
        paymentagentLoginid: selectedAgent.loginId,
        paymentagentName: selectedAgent.name,
        amount: usdAmount,
        currency: realAccount.currency || 'USD',
        verificationCode: verificationCode.trim(),
        recipientPhone: parsedPhone.valid ? parsedPhone.local : undefined,
        description: `Deriv Payment Agent withdrawal to ${parsedPhone.valid ? parsedPhone.local : selectedAgent.name}`,
      });
      setIsSubmitting(false);
      setFeedback({
        type: paRes.success ? (paRes.liveExecuted ? 'success' : 'info') : 'error',
        text: paRes.message,
        cashierUrl: paRes.cashierUrl || 'https://app.deriv.com/cashier/payment-agent',
      });
      return;
    }

    const res = await withdrawFunds({
      amount: usdAmount,
      method: 'MPESA',
      methodName: 'Deriv M-Pesa Cashier (Daraja B2C)',
      destinationDetails: parsedPhone.local,
      withdrawalDirection: 'FROM_REAL',
    });
    setIsSubmitting(false);
    setFeedback({
      type: res.success ? (res.pendingConfirmation ? 'info' : 'success') : 'error',
      text: res.message,
      cashierUrl: res.cashierUrl,
    });
  };

  return (
    <div className="space-y-4">
      {/* Deriv Account + Safaricom Daraja Production Header */}
      <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0b1930] to-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Smartphone className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-slate-900 text-sm">Deriv M-Pesa Cashier</h3>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                    mpesaGatewayStatus.oauthVerified
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {mpesaGatewayStatus.oauthVerified
                    ? `DARAJA ${mpesaGatewayStatus.environment.toUpperCase()} LIVE`
                    : 'DARAJA AUTH PENDING'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                    hasLiveToken
                      ? 'bg-[#0b1930] text-[#2bbbad]'
                      : 'bg-slate-100 text-slate-700 border border-slate-300'
                  }`}
                >
                  {hasLiveToken ? 'LIVE DERIV WS' : 'DERIV LEDGER SYNC'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                {mpesaGatewayStatus.stkTransactionType === 'CustomerBuyGoodsOnline'
                  ? `Store #${mpesaGatewayStatus.storeNumber || mpesaGatewayStatus.shortcode || '1470353'} -> Till #${
                      mpesaGatewayStatus.tillNumber || '1953263'
                    }`
                  : `Paybill #${mpesaGatewayStatus.shortcode || '8167850'}`}{' '}
                · B2C #{mpesaGatewayStatus.b2cShortcode || mpesaGatewayStatus.shortcode || '1470353'} · MSISDN{' '}
                {safaricomMsisdn}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!hasLiveToken && (
              <button
                type="button"
                onClick={() => {
                  if (onOpenConnectToken) {
                    onOpenConnectToken();
                  } else {
                    setIsConnectModalOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[10px] font-bold cursor-pointer"
              >
                <Link2 className="w-3 h-3 text-[#2bbbad]" />
                <span>Connect Deriv Token</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleVerifyDaraja}
              disabled={isVerifyingDaraja}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
            >
              <ShieldCheck className="w-3 h-3 text-emerald-700" />
              <span>{isVerifyingDaraja ? 'Verifying...' : 'Verify Daraja'}</span>
            </button>
            <button
              type="button"
              onClick={handleSyncMpesa}
              disabled={isSyncingMpesa}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2bbbad]/15 hover:bg-[#2bbbad]/25 border border-[#2bbbad]/40 text-teal-900 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncingMpesa ? 'animate-spin' : ''}`} />
              <span>{isSyncingMpesa ? 'Syncing...' : 'Sync M-Pesa'}</span>
            </button>
          </div>
        </div>

        {/* Deriv Real Account Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono text-slate-500 block">
                Deriv Real ({realAccount.loginId})
              </span>
              <span className="text-base font-bold text-slate-900 font-mono tabular-nums">
                ${realAccount.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })} {realAccount.currency}
              </span>
              <span className="text-[10px] font-mono text-emerald-700 block">
                ≈ KES {usdToKes(realAccount.balance).toLocaleString()}
              </span>
            </div>
            <div className="flex flex-col items-end gap-1">
              {hasLiveToken && (
                <button
                  type="button"
                  onClick={handleSyncDeriv}
                  disabled={isSyncingDeriv}
                  className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {isSyncingDeriv ? 'Syncing...' : 'Sync Deriv'}
                </button>
              )}
              <button
                type="button"
                onClick={() => switchAccountMode(!account.isReal)}
                className="px-2 py-1 rounded bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[10px] font-bold cursor-pointer"
              >
                Use {account.isReal ? 'Demo' : 'Real'}
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-mono text-emerald-800 font-bold block">
                Official Deriv Cashier &amp; Agents
              </span>
              <span className="text-[11px] font-mono text-slate-700 block truncate">
                {paymentAgents.length > 0
                  ? `${paymentAgents.length} Kenya Payment Agent(s) active`
                  : 'Direct M-Pesa STK / B2C + DP2P'}
              </span>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => handleFetchOfficialCashier(direction === 'DEPOSIT' ? 'deposit' : 'withdraw')}
                  disabled={isFetchingOfficialUrl}
                  className="text-[10px] font-mono font-bold text-emerald-800 hover:underline cursor-pointer"
                >
                  {isFetchingOfficialUrl ? 'Loading URL...' : 'Get Live Deriv URL'}
                </button>
                <button
                  type="button"
                  onClick={() => setCashierTab('dp2p')}
                  className="text-[10px] font-mono font-bold text-[#0b1930] hover:underline cursor-pointer"
                >
                  Open DP2P
                </button>
                <button
                  type="button"
                  onClick={() => setCashierTab('deriv_transfer')}
                  className="text-[10px] font-mono font-bold text-indigo-700 hover:underline cursor-pointer"
                >
                  Deriv Transfer
                </button>
              </div>
            </div>
            {officialCashierUrl && (
              <a
                href={officialCashierUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-mono text-[10px] font-bold shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open</span>
              </a>
            )}
          </div>
        </div>
      </div>

      <DerivAuthGuardBar
        onOpenConnectToken={onOpenConnectToken}
        contextLabel="Deriv Account · Deposit, Transfer & Withdrawal"
      />

      {/* Direction Switch: Deposit vs Transfer vs Withdraw */}
      <div className="grid grid-cols-3 gap-2 p-1 bg-white border border-slate-200 rounded-xl shadow-xs font-mono text-xs">
        <button
          type="button"
          onClick={() => {
            setDirection('DEPOSIT');
            setFeedback(null);
          }}
          className={`min-h-[44px] py-2.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer font-bold ${
            direction === 'DEPOSIT'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ArrowDownLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">Deposit -&gt; Deriv</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirection('TRANSFER');
            setFeedback(null);
          }}
          className={`min-h-[44px] py-2.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer font-bold ${
            direction === 'TRANSFER'
              ? 'bg-[#0b1930] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4 shrink-0 text-[#2bbbad]" />
          <span className="truncate">Deriv Transfer</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirection('WITHDRAWAL');
            setFeedback(null);
          }}
          className={`min-h-[44px] py-2.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer font-bold ${
            direction === 'WITHDRAWAL'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          }`}
        >
          <ArrowUpRight className="w-4 h-4 shrink-0" />
          <span className="truncate">Withdraw Deriv</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border font-mono text-[11px] space-y-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : feedback.type === 'error' ? (
              <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          {feedback.cashierUrl && (
            <div className="pl-6">
              <a
                href={feedback.cashierUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white text-[10px] font-bold"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Official Deriv Cashier</span>
              </a>
            </div>
          )}
        </div>
      )}

      {/* Main Deriv M-Pesa Form */}
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3.5">
        {/* Account & Rail Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 block">
              {direction === 'DEPOSIT'
                ? 'Target Deriv Trading Account'
                : direction === 'TRANSFER'
                ? 'Source Deriv Real Account -> Internal / KCB / M-Pesa Transfer'
                : 'Source Deriv Real Account -> M-Pesa / Kenya Payment Agent'}
            </span>
            <span className="font-mono font-bold text-slate-900 text-xs">
              {direction === 'DEPOSIT'
                ? targetAccount === 'REAL' || account.isReal
                  ? `Deriv Real (${realAccount.loginId})`
                  : `Demo Virtual (${account.loginId})`
                : `${realAccount.loginId} · $${realAccount.balance.toFixed(2)} USD Available`}
            </span>
          </div>

          {direction === 'DEPOSIT' && !account.isReal ? (
            <div className="flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setTargetAccount('REAL')}
                className={`px-2.5 py-1 rounded-md cursor-pointer font-bold ${
                  targetAccount === 'REAL' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                }`}
              >
                Deriv Real
              </button>
              <button
                type="button"
                onClick={() => setTargetAccount('CURRENT')}
                className={`px-2.5 py-1 rounded-md cursor-pointer font-bold ${
                  targetAccount === 'CURRENT' ? 'bg-[#0b1930] text-white' : 'text-slate-600'
                }`}
              >
                Demo Virtual
              </button>
            </div>
          ) : direction === 'DEPOSIT' ? (
            <button
              type="button"
              onClick={handleToggleTillMode}
              disabled={isTogglingTill}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-60"
            >
              {mpesaGatewayStatus.stkTransactionType === 'CustomerBuyGoodsOnline'
                ? 'Switch to Paybill 8167850'
                : 'Use Till 1953263 (Store 1470353)'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setUsdAmount(Math.max(10, Math.floor(realAccount.balance)))}
              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-mono text-[10px] font-bold cursor-pointer"
            >
              Max Real (${Math.floor(realAccount.balance)})
            </button>
          )}
        </div>

        {/* Rail Selector */}
        {direction === 'DEPOSIT' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10px]">
            <div className="p-2.5 rounded-xl border text-left bg-emerald-50 border-emerald-500 text-slate-900 shadow-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                <span>Daraja STK Push</span>
              </div>
              <div className="text-[9px] text-emerald-700 mt-0.5">
                {mpesaGatewayStatus.stkTransactionType === 'CustomerBuyGoodsOnline'
                  ? `Till #${mpesaGatewayStatus.tillNumber || '1953263'}`
                  : `Paybill #${mpesaGatewayStatus.shortcode || '8167850'}`}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCashierTab('dp2p')}
              className="p-2.5 rounded-xl border text-left cursor-pointer bg-teal-50/50 border-teal-200 text-slate-700 hover:bg-teal-50"
            >
              <div className="font-bold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-teal-700" />
                <span>Deriv DP2P &amp; Daraja B2B</span>
              </div>
              <div className="text-[9px] text-teal-800 mt-0.5">Open DP2P Desk -&gt;</div>
            </button>
          </div>
        ) : direction === 'TRANSFER' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => setTransferRail('DERIV_INTERNAL')}
                className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                  transferRail === 'DERIV_INTERNAL'
                    ? 'bg-[#0b1930] border-[#0b1930] text-white shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <ArrowLeftRight className={`w-3.5 h-3.5 ${transferRail === 'DERIV_INTERNAL' ? 'text-[#2bbbad]' : 'text-[#0b1930]'}`} />
                  <span>Deriv CR / MT5</span>
                </div>
                <div className={`text-[9px] mt-0.5 ${transferRail === 'DERIV_INTERNAL' ? 'text-slate-300' : 'text-slate-500'}`}>
                  transfer_between_accounts
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTransferRail('KCB_IBANK')}
                className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                  transferRail === 'KCB_IBANK'
                    ? 'bg-[#004d25] border-[#004d25] text-white shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Landmark className={`w-3.5 h-3.5 ${transferRail === 'KCB_IBANK' ? 'text-[#84bd00]' : 'text-[#004d25]'}`} />
                  <span>KCB iBank Payout</span>
                </div>
                <div className={`text-[9px] mt-0.5 ${transferRail === 'KCB_IBANK' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  IFT / Paybill 522522 / PesaLink
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTransferRail('MPESA_B2C')}
                className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                  transferRail === 'MPESA_B2C'
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Safaricom M-Pesa</span>
                </div>
                <div className={`text-[9px] mt-0.5 ${transferRail === 'MPESA_B2C' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  Daraja B2C Direct
                </div>
              </button>
            </div>

            {transferRail === 'DERIV_INTERNAL' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-slate-800 text-[11px]">
                    Destination Deriv Sub-Account (CR / MTR / MT5)
                  </label>
                  <span className="text-[10px] font-mono text-slate-500">From: {realAccount.loginId}</span>
                </div>
                <input
                  type="text"
                  value={transferToId}
                  onChange={(e) => setTransferToId(e.target.value)}
                  placeholder="e.g. MTR123456 or CR7654321"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900 font-semibold focus:outline-none focus:border-[#2bbbad]"
                />
                {realAccount.accountList && realAccount.accountList.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {realAccount.accountList
                      .filter((a) => a.loginid && a.loginid !== realAccount.loginId && !a.is_virtual)
                      .map((sub) => (
                        <button
                          key={sub.loginid}
                          type="button"
                          onClick={() => setTransferToId(sub.loginid)}
                          className={`px-2 py-1 rounded border font-mono text-[10px] cursor-pointer ${
                            transferToId === sub.loginid
                              ? 'bg-[#0b1930] text-white border-[#0b1930] font-bold'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {sub.loginid} ({sub.currency})
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {transferRail === 'KCB_IBANK' && (
              <div className="p-3 rounded-xl bg-emerald-50/40 border border-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 text-[11px]">KCB iBank Destination</span>
                  <button
                    type="button"
                    onClick={openKcbDebitDrawer}
                    className="text-[10px] font-mono font-bold text-[#004d25] hover:underline cursor-pointer"
                  >
                    Open KCB Debit Drawer -&gt;
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[10px]">
                  {(
                    [
                      { id: 'kcb_account', label: 'KCB IFT' },
                      { id: 'paybill_522522', label: 'Paybill 522522' },
                      { id: 'kcb_vooma', label: 'KCB Vooma' },
                      { id: 'pesalink', label: 'PesaLink' },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setKcbRail(r.id)}
                      className={`py-1.5 px-2 rounded-lg border cursor-pointer font-bold ${
                        kcbRail === r.id
                          ? 'bg-[#004d25] text-white border-[#004d25]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                {kcbRail !== 'kcb_vooma' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={kcbAccountNumber}
                      onChange={(e) => setKcbAccountNumber(e.target.value)}
                      placeholder="KCB Account No. (e.g. 1100293847)"
                      className="px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900 font-semibold"
                    />
                    <input
                      type="text"
                      value={kcbAccountName}
                      onChange={(e) => setKcbAccountName(e.target.value)}
                      placeholder="Beneficiary Name (optional)"
                      className="px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setWithdrawRail('DARAJA_B2C')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                withdrawRail === 'DARAJA_B2C'
                  ? 'bg-rose-50 border-rose-500 text-slate-900 shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-rose-600" />
                <span>Daraja B2C Direct</span>
              </div>
              <div className="text-[9px] text-rose-700 mt-0.5">
                Shortcode #{mpesaGatewayStatus.b2cShortcode || mpesaGatewayStatus.shortcode || '1470353'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setWithdrawRail('DERIV_AGENT')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                withdrawRail === 'DERIV_AGENT'
                  ? 'bg-teal-50 border-teal-600 text-slate-900 shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-teal-700" />
                <span>Deriv Payment Agent</span>
              </div>
              <div className="text-[9px] text-teal-800 mt-0.5">paymentagent_withdraw</div>
            </button>
          </div>
        )}

        {/* Deriv Payment Agent Selector (when withdrawing via Deriv Agent) */}
        {direction === 'WITHDRAWAL' && withdrawRail === 'DERIV_AGENT' && (
          <div className="p-3 rounded-xl bg-teal-50/50 border border-teal-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 text-[11px]">Select Authorized Kenya Payment Agent</span>
              <button
                type="button"
                onClick={loadPaymentAgents}
                disabled={isLoadingAgents}
                className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-teal-800 hover:underline cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingAgents ? 'animate-spin' : ''}`} />
                <span>Refresh Agents</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900 font-semibold"
              >
                {paymentAgents.length === 0 ? (
                  <option value="">No live Kenya Payment Agent loaded (Refresh Agents)</option>
                ) : (
                  paymentAgents.map((ag) => (
                    <option key={ag.loginId} value={ag.loginId}>
                      {ag.name} ({ag.loginId})
                    </option>
                  ))
                )}
              </select>
              <input
                type="text"
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value)}
                placeholder="Deriv Email Verification Code (required for live WS)"
                className="px-2.5 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900"
              />
            </div>
            {selectedAgent && (
              <div className="text-[10px] font-mono text-slate-600 tabular-nums">
                Limits: ${selectedAgent.minWithdrawal}–${selectedAgent.maxWithdrawal.toLocaleString()} USD · Withdrawal fee: {selectedAgent.withdrawalCommission}%
                {selectedAgent.telephone ? ` · Tel: ${selectedAgent.telephone}` : ''}
              </div>
            )}
          </div>
        )}

        {/* Phone Number + Saved Lines */}
        {(direction === 'DEPOSIT' ||
          direction === 'WITHDRAWAL' ||
          (direction === 'TRANSFER' && (transferRail === 'MPESA_B2C' || (transferRail === 'KCB_IBANK' && kcbRail === 'kcb_vooma')))) && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-800 text-xs">
                {direction === 'DEPOSIT'
                  ? 'Safaricom M-Pesa Number (STK Prompt)'
                  : direction === 'TRANSFER' && transferRail === 'KCB_IBANK'
                  ? 'KCB Vooma / Mobile Number'
                  : 'Recipient Safaricom M-Pesa Number'}
              </label>
              <span className="text-[10px] font-mono text-emerald-700 font-semibold">
                {parsedPhone.valid ? `MSISDN: ${parsedPhone.msisdn}` : 'Enter valid Kenyan line'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0793950512"
                className="flex-1 min-w-[160px] px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-sm text-slate-900 font-semibold focus:outline-none focus:border-emerald-600"
              />
              {[
                { label: '0793950512', val: '0793950512' },
                { label: '0728424076', val: '0728424076' },
                { label: 'Till +254183974572', val: '+254183974572' },
              ].map((item) => {
                const active = normalizeKenyanPhone(phone).local === normalizeKenyanPhone(item.val).local;
                return (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => setPhone(item.val)}
                    className={`px-2.5 py-2 rounded-xl border font-mono text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* USD Amount & KES Conversion */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label className="font-bold text-slate-800">Amount (USD)</label>
            <span className="font-mono font-bold text-emerald-700 tabular-nums">
              = KES {kesAmount.toLocaleString()} @ {KES_PER_USD_RATE.toFixed(2)}
            </span>
          </div>
          <div className="relative mb-2">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400 font-mono text-sm">$</span>
            <input
              type="number"
              min={10}
              step={5}
              value={usdAmount}
              onChange={(e) => setUsdAmount(Number(e.target.value))}
              className={`w-full pl-8 pr-3 py-2.5 bg-white border rounded-xl font-mono text-base text-slate-900 font-bold focus:outline-none tabular-nums ${
                amountError
                  ? 'border-rose-400 focus:border-rose-600 bg-rose-50/30'
                  : 'border-slate-300 focus:border-emerald-600'
              }`}
            />
          </div>
          {amountError && (
            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-mono text-[10px] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>{amountError}</span>
            </div>
          )}

          {direction === 'DEPOSIT' ? (
            <div className="grid grid-cols-6 gap-1 font-mono text-[10px]">
              {[10, 25, 50, 100, 250, 500].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setUsdAmount(amt)}
                  className={`py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    usdAmount === amt
                      ? 'bg-emerald-600 text-white border-emerald-600 font-bold'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  ${amt}
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
              {[0.25, 0.5, 0.75, 1.0].map((pct) => {
                const val = Math.max(10, Math.floor(realAccount.balance * pct));
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setUsdAmount(val)}
                    className="py-1.5 rounded-lg border bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 cursor-pointer font-bold"
                  >
                    {(pct * 100).toFixed(0)}% (${val})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || Boolean(amountError)}
          className={`w-full min-h-[44px] py-3 rounded-xl text-white font-bold font-mono text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs disabled:opacity-50 ${
            direction === 'DEPOSIT'
              ? 'bg-emerald-600 hover:bg-emerald-500'
              : direction === 'TRANSFER'
              ? 'bg-[#0b1930] hover:bg-slate-800'
              : 'bg-rose-600 hover:bg-rose-500'
          }`}
        >
          {direction === 'DEPOSIT' ? (
            <ArrowDownLeft className="w-4 h-4" />
          ) : direction === 'TRANSFER' ? (
            <ArrowLeftRight className="w-4 h-4 text-[#2bbbad]" />
          ) : (
            <ArrowUpRight className="w-4 h-4" />
          )}
          <span>
            {isSubmitting
              ? direction === 'DEPOSIT'
                ? `SENDING M-PESA STK TO ${parsedPhone.msisdn}...`
                : direction === 'TRANSFER'
                ? 'EXECUTING DERIV TRANSFER...'
                : `DISPATCHING WITHDRAWAL...`
              : direction === 'DEPOSIT'
              ? `DEPOSIT $${usdAmount.toFixed(2)} (KES ${kesAmount.toLocaleString()}) -> ${
                  targetAccount === 'REAL' || account.isReal ? realAccount.loginId : 'Demo'
                }`
              : direction === 'TRANSFER'
              ? transferRail === 'DERIV_INTERNAL'
                ? `TRANSFER $${usdAmount.toFixed(2)} USD: ${realAccount.loginId} -> ${transferToId.trim().toUpperCase() || 'TARGET'}`
                : transferRail === 'KCB_IBANK'
                ? `TRANSFER $${usdAmount.toFixed(2)} (KES ${kesAmount.toLocaleString()}) -> KCB IBANK`
                : `TRANSFER $${usdAmount.toFixed(2)} (KES ${kesAmount.toLocaleString()}) -> ${parsedPhone.local}`
              : withdrawRail === 'DERIV_AGENT'
              ? `WITHDRAW $${usdAmount.toFixed(2)} VIA ${selectedAgent?.name || 'DERIV AGENT'}`
              : `WITHDRAW $${usdAmount.toFixed(2)} (KES ${kesAmount.toLocaleString()}) -> ${parsedPhone.local}`}
          </span>
        </button>
      </form>

      {/* Recent Deriv M-Pesa Cashier Activity */}
      <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-xs space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[#0b1930]" />
            <h4 className="font-bold text-slate-900 text-xs">
              Recent Deriv M-Pesa Cashier Transactions ({recentMpesaLedger.length})
            </h4>
          </div>
          <button
            type="button"
            onClick={() => setCashierTab('history')}
            className="text-[10px] font-mono font-bold text-[#0b1930] hover:underline cursor-pointer"
          >
            View All History
          </button>
        </div>

        {recentMpesaLedger.length === 0 ? (
          <div className="p-4 text-center rounded-lg bg-slate-50 border border-slate-200 text-slate-500 font-mono text-[11px]">
            No Deriv M-Pesa Cashier deposits or withdrawals yet.
          </div>
        ) : (
          <div className="space-y-2">
            {recentMpesaLedger.map((tx) => (
              <div key={tx.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 text-[11px] truncate">
                      {tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'} · {tx.destinationOrSource}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {tx.methodName} · Ref: {tx.mpesaReceipt || tx.reference}
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div
                      className={`font-bold text-xs tabular-nums ${
                        tx.type === 'DEPOSIT' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {tx.type === 'DEPOSIT' ? '+' : '-'}${tx.amount.toFixed(2)}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        tx.status === 'COMPLETED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : tx.status === 'REJECTED'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {tx.status === 'PENDING' && <Clock className="w-2.5 h-2.5" />}
                      {tx.status}
                    </span>
                  </div>
                </div>

                {tx.status === 'PENDING' && tx.method === 'MPESA' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
                    <span className="text-[10px] font-mono text-amber-800 truncate flex-1 min-w-[160px]">
                      Awaiting Safaricom Daraja callback · Server probe active
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={checkingTxId === tx.id}
                        onClick={async () => {
                          setCheckingTxId(tx.id);
                          try {
                            const res = await syncMpesaBalance();
                            setFeedback({
                              type: res.confirmedCount > 0 ? 'success' : 'info',
                              text: res.message || 'Checked Safaricom Daraja status.',
                            });
                          } finally {
                            setCheckingTxId(null);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[#0b1930] hover:bg-slate-800 disabled:opacity-50 text-white font-mono text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <RefreshCw className={`w-2.5 h-2.5 ${checkingTxId === tx.id ? 'animate-spin' : ''}`} />
                        <span>{checkingTxId === tx.id ? 'Checking...' : 'Check Status'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cancelPendingWithdrawal(tx.id);
                          setFeedback({
                            type: 'info',
                            text: `Cancelled pending ${tx.methodName} transaction (${tx.reference}).`,
                          });
                        }}
                        className="px-2.5 py-1 rounded bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-mono text-[10px] font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
