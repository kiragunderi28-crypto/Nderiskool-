import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { derivWsService } from '../services/derivWs';
import { usdToKes } from '../utils/mpesa';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Key,
  Link2,
  RefreshCw,
} from 'lucide-react';

interface DerivAuthGuardBarProps {
  onOpenConnectToken?: () => void;
  compact?: boolean;
  contextLabel?: string;
}

export const DerivAuthGuardBar: React.FC<DerivAuthGuardBarProps> = ({
  onOpenConnectToken,
  compact = false,
  contextLabel,
}) => {
  const {
    account,
    realAccount,
    selectRealAccountLoginId,
    syncDerivRealBalance,
    switchAccountMode,
    setIsConnectModalOpen,
    setIsCashierOpen,
  } = useTrading();

  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const hasLiveToken = Boolean(
    realAccount.token &&
      realAccount.token !== 'CR-NDERISKOOL-LIVE' &&
      !realAccount.token.startsWith('CR-NDERISKOOL')
  );
  const scopes = realAccount.scopes || [];
  const hasPaymentsScope = scopes.includes('payments');
  const realSubAccounts = (realAccount.accountList || []).filter((a) => !a.is_virtual && a.loginid);

  const handleOpenTokenModal = () => {
    if (onOpenConnectToken) {
      onOpenConnectToken();
    } else {
      setIsCashierOpen(false);
      setIsConnectModalOpen(true);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    setStatusMessage(null);
    const res = await syncDerivRealBalance();
    setIsSyncing(false);
    setStatusMessage(res.message);
  };

  const handleSwitchLogin = async (loginId: string) => {
    setStatusMessage(null);
    const res = await selectRealAccountLoginId(loginId);
    setStatusMessage(res.message);
  };

  return (
    <div className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-xs space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {hasLiveToken && hasPaymentsScope ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="font-bold text-slate-900">
              {contextLabel || 'Deriv Account Bridge'}
            </span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span
              className={`font-mono text-[11px] font-bold ${
                hasLiveToken && hasPaymentsScope
                  ? 'text-emerald-700'
                  : hasLiveToken
                  ? 'text-amber-700'
                  : 'text-slate-600'
              }`}
            >
              {hasLiveToken && hasPaymentsScope
                ? 'Live WS Payments Ready'
                : hasLiveToken
                ? 'Payments Scope Missing'
                : 'OAuth / Token Required for Live Deriv'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-600 tabular-nums">
            <span>
              Real ID: <strong className="text-slate-900">{realAccount.loginId}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Balance:{' '}
              <strong className="text-emerald-700">
                ${realAccount.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                {realAccount.currency || 'USD'}
              </strong>{' '}
              <span className="text-slate-400">
                (KES {usdToKes(realAccount.balance).toLocaleString()})
              </span>
            </span>
            {!compact && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Terminal: <strong className="text-slate-800">{account.isReal ? 'Real' : 'Demo'}</strong>
                </span>
              </>
            )}
            {scopes.length > 0 && !compact && (
              <>
                <span aria-hidden="true">·</span>
                <span>Scopes: {scopes.join(' / ')}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {realSubAccounts.length > 1 && (
            <select
              aria-label="Select Deriv Real Account"
              value={realAccount.loginId}
              onChange={(e) => handleSwitchLogin(e.target.value)}
              className="min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono text-[11px] font-bold text-slate-900 cursor-pointer focus:outline-none focus:border-[#2bbbad]"
            >
              {realSubAccounts.map((sub) => (
                <option key={sub.loginid} value={sub.loginid}>
                  {sub.loginid} ({sub.currency})
                </option>
              ))}
            </select>
          )}

          {hasLiveToken ? (
            <button
              type="button"
              onClick={handleSync}
              disabled={isSyncing}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 font-mono text-[11px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Deriv'}</span>
            </button>
          ) : (
            <>
              <a
                href={derivWsService.getOAuthAuthorizeUrl(realAccount.appId)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b1930] hover:bg-slate-800 text-white font-mono text-[11px] font-bold whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#2bbbad]" />
                <span>Connect Deriv OAuth</span>
              </a>
              <button
                type="button"
                onClick={handleOpenTokenModal}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 font-mono text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Key className="w-3.5 h-3.5 text-slate-700" />
                <span>API Token</span>
              </button>
            </>
          )}

          {hasLiveToken && !hasPaymentsScope && (
            <button
              type="button"
              onClick={handleOpenTokenModal}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-mono text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Upgrade Payments Scope</span>
            </button>
          )}

          {!compact && (
            <button
              type="button"
              onClick={() => switchAccountMode(!account.isReal)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-mono text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              Use {account.isReal ? 'Demo' : 'Real'}
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="text-[11px] font-mono text-slate-700 pt-1.5 border-t border-slate-100">
          {statusMessage}
        </div>
      )}
    </div>
  );
};
