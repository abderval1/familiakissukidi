import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Bot, Check, Send, Users, X } from 'lucide-react';
import { fullName } from '../shared/kinship.ts';
import type { FamilyTree, PersonNode } from '../shared/types.ts';

interface FamilyChatPanelProps {
  tree: FamilyTree;
  userName: string;
  aiThinking: boolean;
  canEdit: boolean;
  onClose: () => void;
  onSendMessage: (text: string, askAi: boolean) => void;
  onResolveProposedAction: (messageId: string, accept: boolean) => void;
  onHighlightPersons: (personIds: string[]) => void;
}

const EXAMPLE_PROMPTS = [
  '@Maria qual é o meu grau de parentesco com @Pedro?',
  '@Carlos como estou ligado ao @Manuel?',
  '@Carlos adiciona os filhos do João: Tiago e Marta',
];

export function FamilyChatPanel({
  tree,
  userName,
  aiThinking,
  canEdit,
  onClose,
  onSendMessage,
  onResolveProposedAction,
  onHighlightPersons,
}: FamilyChatPanelProps) {
  const [input, setInput] = useState('');
  const [askAiMode, setAskAiMode] = useState(true);
  const [mentionPrefix, setMentionPrefix] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [tree.chatMessages.length, aiThinking]);

  const mentionSuggestions = useMemo(() => {
    if (mentionPrefix === null) return [];
    const clean = mentionPrefix.toLowerCase();
    return tree.persons
      .filter((p) => fullName(p).toLowerCase().includes(clean))
      .slice(0, 5);
  }, [mentionPrefix, tree.persons]);

  const handleInputChange = (val: string) => {
    setInput(val);
    const match = val.match(/@([A-Za-zÀ-ÿ0-9_-]*)$/);
    setMentionPrefix(match ? match[1] : null);
  };

  const insertMention = (p: PersonNode) => {
    const replaced = input.replace(/@([A-Za-zÀ-ÿ0-9_-]*)$/, `@${p.firstName} `);
    setInput(replaced);
    setMentionPrefix(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    onSendMessage(input, askAiMode);
    setInput('');
    setMentionPrefix(null);
  };

  return (
    <aside className="fixed inset-0 sm:inset-auto sm:top-14 sm:right-0 sm:bottom-0 sm:w-[400px] z-40 flex flex-col bg-slate-50 sm:border-l border-slate-200 shadow-2xl sm:shadow-lg">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Chat da Árvore & IA
          </h2>
          <p className="text-[11px] text-slate-500">
            Conversa em tempo real · Usa @Nome para perguntar parentescos
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar chat"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="border-b border-slate-200 bg-white px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setAskAiMode(true)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              askAiMode
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Perguntar à IA
          </button>
          <button
            type="button"
            onClick={() => setAskAiMode(false)}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              !askAiMode
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Chat Familiar
          </button>
        </div>
        <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
          Tu: {userName}
        </span>
      </div>

      {/* Messages Stream (WhatsApp style) */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {tree.chatMessages.map((msg) => {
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
                    : isAi
                      ? 'border border-slate-200 bg-white text-slate-800 rounded-bl-xs'
                      : 'border border-slate-200 bg-white text-slate-800 rounded-bl-xs'
                }`}
              >
                {!isMe && (
                  <p
                    className={`mb-1 text-[11px] font-semibold ${
                      isAi ? 'text-teal-700' : 'text-slate-500'
                    }`}
                  >
                    {msg.senderName}
                  </p>
                )}
                <p className="whitespace-pre-wrap">{msg.text}</p>

                {/* Highlight Persons Shortcut */}
                {msg.highlightPersonIds && msg.highlightPersonIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onHighlightPersons(msg.highlightPersonIds!)}
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    Mostrar na árvore →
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

      {/* Quick Prompt Suggestions */}
      {askAiMode && (
        <div className="border-t border-slate-200 bg-white px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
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
        {mentionSuggestions.length > 0 && (
          <div className="absolute bottom-full left-3 right-3 mb-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
            {mentionSuggestions.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => insertMention(p)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50"
              >
                <span className="font-medium text-slate-900">
                  @{p.firstName} {p.lastName}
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
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder={
              askAiMode
                ? 'Pergunta com @Nome (ex: @Maria parentesco com @Pedro)...'
                : 'Escreve uma mensagem para a família...'
            }
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none min-h-[44px]"
          />
          <button
            type="submit"
            disabled={!input.trim() || aiThinking}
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
