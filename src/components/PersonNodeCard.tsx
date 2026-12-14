import { memo, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Plus, Crown } from 'lucide-react';
import { resolveLifeStatus } from '../shared/kinship.ts';
import type { PersonNode } from '../shared/types.ts';

export type HighlightKind = 'none' | 'primary' | 'path' | 'family' | 'dimmed';

export interface PersonCardNodeData extends Record<string, unknown> {
  person: PersonNode;
  isRoot: boolean;
  isSelected: boolean;
  highlight: HighlightKind;
  canEdit: boolean;
  onQuickAdd: (personId: string) => void;
}

export type PersonFlowNode = Node<PersonCardNodeData, 'person'>;

function extractYear(dateStr: string): string {
  if (!dateStr) return '';
  const m = dateStr.match(/\d{4}/);
  return m ? m[0] : dateStr;
}

function getInitials(p: PersonNode): string {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0) || ''}`.toUpperCase() || '?';
}

export const PersonNodeCard = memo(function PersonNodeCard({
  data,
}: NodeProps<PersonFlowNode>) {
  const { person, isRoot, isSelected, highlight, canEdit, onQuickAdd } = data;
  const [imgError, setImgError] = useState(false);

  const lifeStatus = resolveLifeStatus(person);
  const birthYear = extractYear(person.birthDate);
  const deathYear = extractYear(person.deathDate);
  const yearsText = birthYear
    ? deathYear
      ? `${birthYear} – ${deathYear}`
      : `${birthYear}`
    : deathYear
      ? `† ${deathYear}`
      : '';

  const locationText = [person.city, person.country].filter(Boolean).join(', ');

  const statusSurface =
    lifeStatus === 'deceased'
      ? 'border-2 border-slate-400 bg-slate-200/85 hover:border-slate-500'
      : lifeStatus === 'missing'
        ? 'border-2 border-amber-500 bg-amber-50/55 hover:border-amber-600'
        : 'border-2 border-emerald-600 bg-white hover:border-emerald-700';

  let ringClasses = 'shadow-sm';
  if (highlight === 'primary') {
    ringClasses = 'ring-4 ring-teal-700/25 shadow-lg shadow-teal-900/10';
  } else if (highlight === 'path') {
    ringClasses = 'ring-3 ring-blue-600/25 shadow-md';
  } else if (highlight === 'family') {
    ringClasses = 'ring-2 ring-teal-600/20 shadow-md';
  } else if (isSelected) {
    ringClasses = 'ring-4 ring-slate-900/15 shadow-md';
  } else if (isRoot) {
    ringClasses = 'shadow-md';
  }

  const opacityClass = highlight === 'dimmed' ? 'opacity-40' : 'opacity-100';

  const avatarTint =
    lifeStatus === 'deceased'
      ? 'bg-slate-300/70 text-slate-700 border-slate-400/60'
      : lifeStatus === 'missing'
        ? 'bg-amber-100 text-amber-900 border-amber-300'
        : person.gender === 'F'
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-teal-50 text-teal-900 border-teal-200';

  return (
    <div
      className={`group relative w-[244px] rounded-2xl p-3.5 transition-all duration-150 select-none ${statusSurface} ${ringClasses} ${opacityClass}`}
    >
      {/* 4-sided ER-diagrammer handles for dragging connections from any direction */}
      <Handle
        type="target"
        position={Position.Top}
        id="t-top"
        className="!-top-1.5 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="s-bottom"
        className="!-bottom-1.5 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="t-left"
        className="!-left-1.5 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="s-right"
        className="!-right-1.5 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity"
      />

      <div className="flex items-start gap-3">
        {/* Portrait Avatar with Zero-Broken-Image fallback */}
        <div
          className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border ${
            lifeStatus === 'deceased'
              ? 'border-slate-400 bg-slate-300'
              : 'border-slate-200 bg-slate-100'
          }`}
        >
          {person.photoUrl && !imgError ? (
            <img
              src={person.photoUrl}
              alt={`${person.firstName} ${person.lastName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`h-full w-full object-cover ${
                lifeStatus === 'deceased' ? 'grayscale-[40%]' : ''
              }`}
              draggable={false}
            />
          ) : (
            <div
              className={`flex h-full w-full items-center justify-center border text-sm font-semibold ${avatarTint}`}
            >
              {getInitials(person)}
            </div>
          )}
        </div>

        {/* Name & Clean Unboxed Metadata */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <h3 className="truncate text-[14px] font-semibold leading-tight text-slate-900">
              {person.firstName} {person.lastName}
            </h3>
            {isRoot && (
              <span
                title="Raiz da Árvore"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-teal-700"
              >
                <Crown className="h-3 w-3" />
                Raiz
              </span>
            )}
          </div>

          {(yearsText || locationText) && (
            <p className="mt-1 truncate text-[12px] text-slate-600 font-mono-tabular">
              {yearsText}
              {yearsText && locationText ? ' · ' : ''}
              {locationText}
            </p>
          )}

          {person.occupation ? (
            <p className="mt-0.5 truncate text-[12px] text-slate-600">
              {person.occupation}
            </p>
          ) : (
            <p className="mt-0.5 truncate text-[12px] text-teal-700/80">
              Clica para preencher detalhes
            </p>
          )}

          <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
            <span
              className={`font-medium ${
                lifeStatus === 'deceased'
                  ? 'text-slate-600'
                  : lifeStatus === 'missing'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {lifeStatus === 'deceased'
                ? 'Falecido(a)'
                : lifeStatus === 'missing'
                  ? 'Desaparecido(a)'
                  : 'Em vida'}
            </span>
            {person.createdBy && (
              <span className="truncate text-slate-400">
                Por {person.createdBy}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Quick-Add Relative Trigger */}
      {canEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickAdd(person.id);
          }}
          title="Criar novo cartão ligado"
          aria-label={`Criar novo cartão ligado a ${person.firstName}`}
          className="nodrag nopan absolute -bottom-3 left-1/2 -translate-x-1/2 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm opacity-100 sm:opacity-0 group-hover:opacity-100 hover:border-teal-700 hover:bg-teal-700 hover:text-white transition-all focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});
