import { useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { setAccessToken, verifyAccessToken } from '../api';

interface UnlockModalProps {
  open: boolean;
  onUnlocked: () => Promise<void>;
}

export function UnlockModal({ open, onUnlocked }: UnlockModalProps) {
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError('Enter your Agent Brukk access token or PIN.');
      return;
    }

    setChecking(true);
    setError(null);
    try {
      const ok = await verifyAccessToken(trimmed);
      if (!ok) {
        setError('Invalid access token. Check BRUKK_ACCESS_TOKEN on the host.');
        return;
      }
      setAccessToken(trimmed);
      setToken('');
      await onUnlocked();
    } catch {
      setError('Unable to reach Agent Brukk server.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-cinder-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-lg border border-[#242C37] bg-[#13171D] p-5 shadow-2xl"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#E58A3C]/15 text-[#E58A3C]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h2 id="unlock-cinder-title" className="font-display text-sm font-semibold text-[#E6EDF3]">
              Unlock Agent Brukk
            </h2>
            <p className="text-[11px] text-[#8B949E]">
              Remote access is protected by <code className="text-[#C9D1D9]">BRUKK_ACCESS_TOKEN</code>.
            </p>
          </div>
        </div>

        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Enter access token or PIN..."
          autoFocus
          className="mt-4 w-full rounded-md border border-[#242C37] bg-[#0D1014] px-3 py-2 font-mono text-xs text-[#E6EDF3] placeholder:text-[#56606D] focus:border-[#E58A3C] focus:outline-none"
        />

        {error && <p className="mt-2 text-xs text-[#F87171]">{error}</p>}

        <button
          type="submit"
          disabled={checking}
          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#E58A3C] py-2 text-xs font-semibold text-[#0D1014] transition hover:bg-[#F09A4E] disabled:opacity-50"
        >
          {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Unlock Workspace
        </button>
      </form>
    </div>
  );
}
