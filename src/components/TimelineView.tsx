import { useMemo, useState } from 'react';
import { ArrowUpRight, BookOpen, Calendar, Check, Copy } from 'lucide-react';
import {
  extractTimelineEvents,
  generateLocalFamilyStory,
} from '../shared/kinship.ts';
import type { FamilyTree } from '../shared/types.ts';

interface TimelineViewProps {
  tree: FamilyTree;
  onSelectPerson: (personId: string) => void;
}

export function TimelineView({ tree, onSelectPerson }: TimelineViewProps) {
  const events = useMemo(() => extractTimelineEvents(tree), [tree]);
  const [story, setStory] = useState<string>('');
  const [storyLoading, setStoryLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleGenerateStory = async () => {
    setStoryLoading(true);
    try {
      const res = await fetch('/api/ai/story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ treeId: tree.id }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { story?: string };
        if (data.story) {
          setStory(data.story);
          setStoryLoading(false);
          return;
        }
      }
    } catch {
      // Static fallback below
    }
    setStory(generateLocalFamilyStory(tree));
    setStoryLoading(false);
  };

  const handleCopyStory = async () => {
    if (!story) return;
    try {
      await navigator.clipboard.writeText(story);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-slate-50 px-4 py-8 pb-24 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 text-balance">
              Timeline Familiar — {tree.title}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Cronologia de nascimentos e marcos registados na árvore ({events.length} eventos).
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateStory}
            disabled={storyLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <BookOpen className="h-4 w-4" />
            {storyLoading ? 'A escrever história...' : 'Gerar história familiar'}
          </button>
        </div>

        {/* AI Family Chronicle Card (#7) */}
        {story && (
          <div className="mb-8 rounded-2xl border border-teal-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <span className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                Crónica da Família
              </span>
              <button
                type="button"
                onClick={handleCopyStory}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-teal-700" />
                    Copiada
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copiar
                  </>
                )}
              </button>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
              {story}
            </p>
          </div>
        )}

        {events.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <Calendar className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-3 text-sm font-medium text-slate-900">
              Ainda sem datas registadas
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Adiciona datas de nascimento ou falecimento às pessoas da árvore para construir a linha temporal.
            </p>
          </div>
        ) : (
          <div className="relative pl-6 sm:pl-10 space-y-6 before:absolute before:left-2.5 sm:before:left-4 before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
            {events.map((ev) => (
              <div key={ev.id} className="relative flex items-start gap-4">
                <span
                  className={`absolute -left-[19px] sm:-left-[29px] top-4 h-3 w-3 rounded-full border-2 border-white shadow-xs ${
                    ev.type === 'birth' ? 'bg-teal-700' : 'bg-amber-600'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => onSelectPerson(ev.personId)}
                  className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-teal-700/40"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="shrink-0 text-right w-14">
                      <span className="font-mono-tabular text-lg font-semibold text-slate-900">
                        {ev.year}
                      </span>
                    </div>
                    <div className="h-10 w-px bg-slate-100 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-teal-800">
                        {ev.title}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {ev.subtitle} · {ev.dateDisplay}
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-teal-700" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
