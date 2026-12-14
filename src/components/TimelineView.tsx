import { useMemo } from 'react';
import { Calendar, ArrowUpRight } from 'lucide-react';
import { extractTimelineEvents } from '../shared/kinship.ts';
import type { FamilyTree } from '../shared/types.ts';

interface TimelineViewProps {
  tree: FamilyTree;
  onSelectPerson: (personId: string) => void;
}

export function TimelineView({ tree, onSelectPerson }: TimelineViewProps) {
  const events = useMemo(() => extractTimelineEvents(tree), [tree]);

  return (
    <div className="h-full w-full overflow-y-auto bg-slate-50 px-4 py-8 pb-24 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 border-b border-slate-200 pb-5">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 text-balance">
            Timeline Familiar — {tree.title}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Cronologia de nascimentos e marcos registados na árvore ({events.length} eventos).
          </p>
        </div>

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
