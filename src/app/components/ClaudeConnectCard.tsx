'use client';

import React, { useEffect, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { get, ref, remove, set } from 'firebase/database';
import { Bot, Copy, KeyRound, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { database } from '../../../lib/firebase';

// "Connect to Claude": creates a personal token for the HabitBloom MCP server
// (mcp-server/). Only the token's SHA-256 is stored, at mcpTokens/{hash};
// the raw token is shown once and pasted into Claude's custom connector.

const MCP_URL = process.env.NEXT_PUBLIC_HABITBLOOM_MCP_URL || '';

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `hb_${b64}`;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default function ClaudeConnectCard({ user }: { user: FirebaseUser | null }) {
  const [hasToken, setHasToken] = useState(false);
  const [lastUsedAt, setLastUsedAt] = useState<number | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || !database) return;
    get(ref(database, `users/${user.uid}/mcpTokenHash`))
      .then((snap) => setHasToken(snap.exists()))
      .catch(() => setHasToken(false));
    get(ref(database, `users/${user.uid}/mcpTokenLastUsedAt`))
      .then((snap) => setLastUsedAt(typeof snap.val() === 'number' ? snap.val() : null))
      .catch(() => setLastUsedAt(null));
  }, [user]);

  const revokeExisting = async () => {
    if (!user || !database) return;
    const snap = await get(ref(database, `users/${user.uid}/mcpTokenHash`));
    if (snap.exists()) {
      await remove(ref(database, `mcpTokens/${snap.val()}`));
      await remove(ref(database, `users/${user.uid}/mcpTokenHash`));
    }
    await remove(ref(database, `users/${user.uid}/mcpTokenLastUsedAt`)).catch(() => {});
    setLastUsedAt(null);
  };

  const createToken = async () => {
    if (!user || !database) return;
    setBusy(true);
    try {
      await revokeExisting();
      const token = randomToken();
      const hash = await sha256Hex(token);
      await set(ref(database, `mcpTokens/${hash}`), {
        uid: user.uid,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
        createdAt: Date.now(),
      });
      await set(ref(database, `users/${user.uid}/mcpTokenHash`), hash);
      setFreshToken(token);
      setHasToken(true);
    } catch (err) {
      console.warn('Could not create Claude token', err);
      toast.error('Could not create a token. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await revokeExisting();
      setHasToken(false);
      setFreshToken(null);
      toast.success('Claude disconnected. The old token no longer works.');
    } catch {
      toast.error('Could not revoke the token.');
    } finally {
      setBusy(false);
    }
  };

  const copy = (value: string, label: string) => {
    navigator.clipboard.writeText(value).then(() => toast.success(`${label} copied`));
  };

  if (!user) {
    return (
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
        Sign in to connect HabitBloom to Claude.
      </div>
    );
  }

  return (
    <div className="p-4 rounded-xl bg-violet-50/60 border border-violet-200/80 space-y-3">
      <div className="flex items-center gap-2 text-xs font-bold text-violet-900">
        <Bot size={16} />
        Connect to Claude
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">
        Let Claude check your habits, log what you did and add journal entries from a chat. In Claude, open
        Customize → Connectors → Add custom connector, paste the server URL, then add a request header
        <code className="mx-1 px-1 rounded bg-white border border-violet-100">Authorization</code>
        with the value <code className="px-1 rounded bg-white border border-violet-100">Bearer &lt;your token&gt;</code>.
      </p>

      <ul className="text-[11px] text-slate-600 leading-relaxed list-disc pl-4 space-y-0.5">
        <li>Claude can read your habits, check-ins, streaks and journal entries.</li>
        <li>It can log habits, add or edit habits, write journal entries, and delete a habit or entry after showing you what would be lost and getting your OK.</li>
        <li>It can&apos;t see other users&apos; data, your account settings, or anything outside HabitBloom.</li>
        <li>Disconnect any time below; the token stops working immediately.</li>
      </ul>

      {hasToken && (
        <p className="text-[11px] text-slate-500">
          {lastUsedAt
            ? `Claude last connected ${new Date(lastUsedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`
            : 'Claude hasn’t connected with this token yet.'}
        </p>
      )}

      {MCP_URL && (
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate text-[11px] px-2 py-1.5 rounded-lg bg-white border border-violet-100">{MCP_URL}</code>
          <button onClick={() => copy(MCP_URL, 'Server URL')} className="p-1.5 rounded-lg hover:bg-violet-100" aria-label="Copy server URL">
            <Copy size={14} />
          </button>
        </div>
      )}

      {freshToken && (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <code className="flex-1 truncate text-[11px] px-2 py-1.5 rounded-lg bg-white border border-amber-200">Bearer {freshToken}</code>
            <button onClick={() => copy(`Bearer ${freshToken}`, 'Header value')} className="p-1.5 rounded-lg hover:bg-violet-100" aria-label="Copy header value">
              <Copy size={14} />
            </button>
          </div>
          <p className="text-[11px] text-amber-700">Copy this now. It won&apos;t be shown again, and anyone with it can edit your habits.</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={createToken}
          disabled={busy}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50"
        >
          <KeyRound size={14} />
          {hasToken ? 'Replace token' : 'Create token'}
        </button>
        {hasToken && (
          <button
            onClick={disconnect}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            <Trash2 size={14} />
            Disconnect
          </button>
        )}
      </div>
    </div>
  );
}
