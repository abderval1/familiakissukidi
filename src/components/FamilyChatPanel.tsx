import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  Check,
  Edit3,
  Lock,
  MessageSquareText,
  Phone,
  RefreshCw,
  Send,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { fullName } from '../shared/kinship.ts';
import type {
  AnimatedPathStep,
  FamilyTree,
  PersonNode,
  PresenceUser,
} from '../shared/types.ts';

interface FamilyChatPanelProps {
  tree: FamilyTree;
  userName: string;
  userPhone: string;
  presence: PresenceUser[];
  isOnline: boolean;
  syncingMessages: boolean;
  aiThinking: boolean;
  canEdit: boolean;
  onClose: () => void;
  onUpdateProfile: (name: string, phone: string) => void;
  onPullOffline: () => Promise<{ pulledCount: number; flushedCount: number }>;
  onSendMessage: (text: string, askAi: boolean) => void;
  onSendPrivateMessage: (
    recipientName: string,
    recipientPhone: string,
    text: string
  ) => void;
  onResolveProposedAction: (messageId: string, accept: boolean) => void;
  onHighlightPersons: (personIds: string[]) => void;
  onAnimatePath: (steps: AnimatedPathStep[]) => void;
  onOpenWhatsAppImport: () => void;
}

type ChatTab = 'public' | 'ai' | 'private';

const EXAMPLE_PROMPTS = [
  '@Agostinho como estou ligado ao @José?',
  '@Maria qual é o meu grau de parentesco com @Pedro?',
  '@João quem foi a primeira esposa do @Manuel?',
  'Quem são os descendentes vivos do @António?',
];

export function FamilyChatPanel({
  tree,
  userName,
  userPhone,
  presence,
  isOnline,
  syncingMessages,
  aiThinking,
  canEdit,
  onClose,
  onUpdateProfile,
  onPullOffline,
  onSendMessage,
  onSendPrivateMessage,
  onResolveProposedAction,
  onHighlightPersons,
  onAnimatePath,
  onOpenWhatsAppImport,
}: FamilyChatPanelProps) {
  const [tab, setTab] = useState<ChatTab>('public');
  const [input, setInput] = useState('');
  const [mentionPrefix, setMentionPrefix] = useState<string | null>(null);

  // Quick Name + Phone registration / live edit (zero verification)
  const [editingProfile, setEditingProfile] = useState(
    !userName || userName.startsWith('Familiar ') || userName === 'Visitante'
  );
  const [draftName, setDraftName] = useState(
    userName.startsWith('Familiar ') || userName === 'Visitante' ? '' : userName
  );
  const [draftPhone, setDraftPhone] = useState(userPhone);

  // Private "Puxar no off" target peer
  const [selectedPeer, setSelectedPeer] = useState<{
    name: string;
    phone: string;
  } | null>(null);

  // Sync feedback banner
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [tree.chatMessages.length, tree.privateMessages?.length, aiThinking, tab]);

  const mentionSuggestions = useMemo(() => {
    if (mentionPrefix === null) return [];
    const clean = mentionPrefix.toLowerCase();
    return tree.persons
      .filter((p) => fullName(p).toLowerCase().includes(clean))
      .slice(0, 5);
  }, [mentionPrefix, tree.persons]);

  // Unique contacts from presence + past chat/private history (excluding self)
  const contacts = useMemo(() => {
    const map = new Map<
      string,
      { name: string; phone: string; online: boolean; color: string }
    >();

    for (const u of presence) {
      if (u.name === userName && (u.phone || '') === userPhone) continue;
      const key = `${u.name.toLowerCase()}|${u.phone || ''}`;
      map.set(key, {
        name: u.name,
        phone: u.phone || '',
        online: true,
        color: u.color,
      });
    }

    for (const m of tree.chatMessages) {
      if (m.senderType !== 'user') continue;
      if (m.senderName === userName && (m.senderPhone || '') === userPhone) continue;
      const key = `${m.senderName.toLowerCase()}|${m.senderPhone || ''}`;
      if (!map.has(key)) {
        map.set(key, {
          name: m.senderName,
          phone: m.senderPhone || '',
          online: false,
          color: '#64748b',
        });
      }
    }

    for (const pm of tree.privateMessages ?? []) {
      const otherName =
        pm.senderName === userName ? pm.recipientName : pm.senderName;
      const otherPhone =
        pm.senderName === userName ? pm.recipientPhone : pm.senderPhone;
      if (otherName === userName) continue;
      const key = `${otherName.toLowerCase()}|${otherPhone || ''}`;
      if (!map.has(key)) {
        map.set(key, {
          name: otherName,
          phone: otherPhone || '',
          online: false,
          color: '#0f766e',
        });
      }
    }

    return Array.from(map.values());
  }, [presence, tree.chatMessages, tree.privateMessages, userName, userPhone]);

  // Private messages filtered by selected peer
  const activePrivateMessages = useMemo(() => {
    const all = tree.privateMessages ?? [];
    if (!selectedPeer) return [];
    return all.filter((pm) => {
      const iAmSender =
        pm.senderName === userName && pm.recipientName === selectedPeer.name;
      const iAmRecipient =
        pm.recipientName === userName && pm.senderName === selectedPeer.name;
      return iAmSender || iAmRecipient;
    });
  }, [selectedPeer, tree.privateMessages, userName]);

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!draftName.trim()) return;
    onUpdateProfile(draftName.trim(), draftPhone.trim());
    setEditingProfile(false);
  };

  const handlePullNow = async () => {
    const res = await onPullOffline();
    if (res.pulledCount > 0 || res.flushedCount > 0) {
      setSyncNotice(
        `${res.pulledCount} recebida(s) · ${res.flushedCount} enviada(s) do offline`
      );
    } else {
      setSyncNotice('Tudo sincronizado e em dia');
    }
    window.setTimeout(() => setSyncNotice(null), 3200);
  };

  const handleInputChange = (val: string) => {
    setInput(val);
    if (tab === 'ai') {
      const match = val.match(/@([A-Za-zÀ-ÿ0-9_-]*)$/);
      setMentionPrefix(match ? match[1] : null);
    } else {
      setMentionPrefix(null);
    }
  };

  const insertMention = (p: PersonNode) => {
    const replaced = input.replace(/@([A-Za-zÀ-ÿ0-9_-]*)$/, `@${p.firstName} `);
    setInput(replaced);
    setMentionPrefix(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    if (tab === 'private') {
      if (!selectedPeer) return;
      onSendPrivateMessage(selectedPeer.name, selectedPeer.phone, input);
    } else {
      onSendMessage(input, tab === 'ai');
    }
    setInput('');
    setMentionPrefix(null);
  };

  const startPrivateWith = (name: string, phone: string) => {
    setSelectedPeer({ name, phone });
    setTab('private');
  };

  const publicMessages = useMemo(() => {
    if (tab === 'ai') return tree.chatMessages;
    // Public room shows all family & AI messages together in real time
    return tree.chatMessages;
  }, [tab, tree.chatMessages]);

  return (
    <aside className="fixed inset-0 sm:inset-auto sm:top-14 sm:right-0 sm:bottom-0 sm:w-[420px] z-40 flex flex-col bg-slate-50 sm:border-l border-slate-200 shadow-2xl sm:shadow-lg">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 truncate">
              Chat da Família
            </h2>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                isOnline ? 'text-teal-700' : 'text-amber-700'
              }`}
            >
              {isOnline ? (
                <Wifi className="h-3 w-3" />
              ) : (
                <WifiOff className="h-3 w-3" />
              )}
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 truncate">
            Todos online em tempo real · Puxar no off & Assistente IA
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handlePullNow}
            disabled={syncingMessages}
            title="Puxar mensagens em falta / sincronizar offline"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-700 hover:text-teal-800 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${syncingMessages ? 'animate-spin' : ''}`}
            />
            Puxar
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar chat"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="bg-teal-50 border-b border-teal-200 px-4 py-1.5 text-[11px] font-medium text-teal-800">
          {syncNotice}
        </div>
      )}

      {/* Simple Name + Phone Registration / Live Edit Bar */}
      <div className="border-b border-slate-200 bg-white px-4 py-2.5">
        {editingProfile ? (
          <form onSubmit={handleSaveProfile} className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-700">
              Identificação rápida no chat (sem código nem verificação):
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5">
                <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  required
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="O teu nome"
                  className="w-full bg-transparent px-1.5 py-1.5 text-xs text-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5">
                <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <input
                  type="tel"
                  value={draftPhone}
                  onChange={(e) => setDraftPhone(e.target.value)}
                  placeholder="Telefone (opcional)"
                  className="w-full bg-transparent px-1.5 py-1.5 text-xs text-slate-900 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              {userName && !userName.startsWith('Familiar ') && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
              >
                Entrar no Chat
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-semibold text-white">
                {userName.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {userName}
                  {userPhone && (
                    <span className="ml-1.5 font-mono-tabular font-normal text-slate-500">
                      · {userPhone}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraftName(userName);
                setDraftPhone(userPhone);
                setEditingProfile(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 shrink-0"
            >
              <Edit3 className="h-3 w-3" />
              Alterar nome
            </button>
          </div>
        )}
      </div>

      {/* Visible Online Users Strip (with "Puxar no off" action) */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold text-slate-600">
            Online agora ({presence.length})
          </span>
          <span className="text-[10px] text-slate-400">
            Clica num familiar para puxar no off
          </span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {presence.map((u) => {
            const isSelf =
              u.name === userName && (u.phone || '') === userPhone;
            return (
              <button
                key={u.clientId}
                type="button"
                disabled={isSelf}
                onClick={() => !isSelf && startPrivateWith(u.name, u.phone || '')}
                title={
                  isSelf
                    ? 'Tu (online)'
                    : `Puxar ${u.name} no off (chat privado)`
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-[11px] shrink-0 transition-colors ${
                  isSelf
                    ? 'border-teal-200 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-teal-700 hover:text-teal-800'
                }`}
              >
                <span
                  style={{ backgroundColor: u.color }}
                  className="h-2 w-2 rounded-full shrink-0"
                />
                <span className="font-medium max-w-[100px] truncate">
                  {u.name}
                  {isSelf ? ' (Tu)' : ''}
                </span>
                {u.phone && !isSelf && (
                  <span className="text-[10px] text-slate-400 font-mono-tabular">
                    {u.phone}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Tab Switcher: Chat Público | Assistente IA | No Off */}
      <div className="border-b border-slate-200 bg-white px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 w-full">
          <button
            type="button"
            onClick={() => setTab('public')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
              tab === 'public'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Público
          </button>
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
              tab === 'ai'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Assistente IA
          </button>
          <button
            type="button"
            onClick={() => setTab('private')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
              tab === 'private'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            No Off
          </button>
        </div>
      </div>

      {/* Messages / Private Thread View */}
      {tab === 'private' ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Contact selector bar for 1-to-1 private chat */}
          <div className="border-b border-slate-200 bg-white px-3 py-2">
            {contacts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Quando outro familiar entrar no chat ou enviar mensagem, podes clicar aqui para conversar em privado (no off).
              </p>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {contacts.map((c) => {
                  const active =
                    selectedPeer?.name === c.name &&
                    selectedPeer?.phone === c.phone;
                  return (
                    <button
                      key={`${c.name}|${c.phone}`}
                      type="button"
                      onClick={() =>
                        setSelectedPeer({ name: c.name, phone: c.phone })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs shrink-0 transition-colors ${
                        active
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          c.online ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-medium">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {!selectedPeer ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center">
                <Lock className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 text-xs font-semibold text-slate-800">
                  Conversa Privada (No Off)
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Escolhe um familiar acima ou na lista "Online agora" para conversar diretamente 1-para-1.
                </p>
              </div>
            ) : activePrivateMessages.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-8">
                Ainda sem mensagens privadas com {selectedPeer.name}. Envia a primeira!
              </p>
            ) : (
              activePrivateMessages.map((pm) => {
                const isMe = pm.senderName === userName;
                const time = new Date(pm.timestamp).toLocaleTimeString('pt-PT', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div
                    key={pm.id}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] shadow-xs ${
                        isMe
                          ? 'bg-slate-900 text-white rounded-br-xs'
                          : 'border border-slate-200 bg-white text-slate-800 rounded-bl-xs'
                      }`}
                    >
                      {!isMe && (
                        <p className="mb-0.5 text-[11px] font-semibold text-teal-700">
                          {pm.senderName}
                          {pm.senderPhone ? ` · ${pm.senderPhone}` : ''}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap">{pm.text}</p>
                      <p
                        className={`mt-1 text-right text-[10px] font-mono-tabular ${
                          isMe ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {pm.pendingOffline ? 'Em fila offline · ' : ''}
                        {time}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {publicMessages.map((msg) => {
            const isMe = msg.senderType === 'user' && msg.senderName === userName;
            const isAi = msg.senderType === 'ai';
            const time = new Date(msg.timestamp).toLocaleTimeString('pt-PT', {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                    isMe
                      ? 'bg-teal-700 text-white rounded-br-xs'
                      : 'border border-slate-200 bg-white text-slate-800 rounded-bl-xs'
                  }`}
                >
                  {!isMe && (
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <p
                        className={`text-[11px] font-semibold ${
                          isAi ? 'text-teal-700' : 'text-slate-600'
                        }`}
                      >
                        {msg.senderName}
                        {msg.senderPhone && (
                          <span className="ml-1 font-normal font-mono-tabular text-slate-400">
                            · {msg.senderPhone}
                          </span>
                        )}
                      </p>
                      {!isAi && (
                        <button
                          type="button"
                          onClick={() =>
                            startPrivateWith(msg.senderName, msg.senderPhone || '')
                          }
                          className="text-[10px] font-medium text-teal-700 hover:underline shrink-0"
                        >
                          Puxar no off
                        </button>
                      )}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap">{msg.text}</p>

                  {/* Animated Kinship Path Button (#17) */}
                  {msg.animatedPath && msg.animatedPath.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onAnimatePath(msg.animatedPath!)}
                      className="mt-2 mr-3 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      Animar percurso na árvore →
                    </button>
                  )}

                  {/* Highlight Persons Shortcut */}
                  {msg.highlightPersonIds && msg.highlightPersonIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onHighlightPersons(msg.highlightPersonIds!)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:underline"
                    >
                      Destacar pessoas →
                    </button>
                  )}

                  {/* Proposed Graph Action Confirmation Card */}
                  {msg.proposedAction && (
                    <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-900">
                        {msg.proposedAction.summary}
                      </p>
                      <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                        {msg.proposedAction.newPersons.map((np) => (
                          <li key={np.tempId}>
                            • {np.firstName} {np.lastName}
                          </li>
                        ))}
                      </ul>

                      {msg.actionStatus === 'pending' && canEdit && (
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onResolveProposedAction(msg.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => onResolveProposedAction(msg.id, false)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                      {msg.actionStatus === 'accepted' && (
                        <p className="mt-2 text-[11px] font-semibold text-teal-700">
                          Adicionado à árvore em tempo real
                        </p>
                      )}
                      {msg.actionStatus === 'dismissed' && (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Ação cancelada
                        </p>
                      )}
                    </div>
                  )}

                  <p
                    className={`mt-1 text-right text-[10px] font-mono-tabular ${
                      isMe ? 'text-teal-100' : 'text-slate-400'
                    }`}
                  >
                    {msg.pendingOffline ? 'Em fila offline · ' : ''}
                    {time}
                  </p>
                </div>
              </div>
            );
          })}

          {aiThinking && (
            <div className="flex items-start">
              <div className="rounded-2xl rounded-bl-xs border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-500">
                A analisar o grafo familiar...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {/* Quick Prompt Suggestions & WhatsApp Mode shortcut in AI tab */}
      {tab === 'ai' && (
        <div className="border-t border-slate-200 bg-white px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={onOpenWhatsAppImport}
            className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
          >
            <MessageSquareText className="h-3 w-3" />
            Modo WhatsApp
          </button>
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => setInput(prompt)}
              className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:border-teal-700/40 hover:text-teal-800 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Composer with @Mention Autocomplete */}
      <form
        onSubmit={handleSubmit}
        className="relative border-t border-slate-200 bg-white p-3 pb-safe"
      >
        {tab === 'ai' && mentionSuggestions.length > 0 && (
          <div className="absolute bottom-full left-3 right-3 mb-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            {mentionSuggestions.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => insertMention(p)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50"
              >
                <span className="font-medium text-slate-900">
                  @{fullName(p)}
                </span>
                <span className="text-[11px] text-slate-400">{p.city}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            disabled={tab === 'private' && !selectedPeer}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder={
              tab === 'private'
                ? selectedPeer
                  ? `Mensagem privada para ${selectedPeer.name}...`
                  : 'Seleciona um familiar acima...'
                : tab === 'ai'
                  ? 'Pergunta com @Nome (ex: @Agostinho como estou ligado ao @José?)'
                  : 'Escreve para toda a família em tempo real...'
            }
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none min-h-[44px] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={
              !input.trim() ||
              aiThinking ||
              (tab === 'private' && !selectedPeer)
            }
            aria-label="Enviar mensagem"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-40 transition-colors"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
