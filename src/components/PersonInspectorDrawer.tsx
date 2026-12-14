import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Crown, GitCompare, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { computeKinship, fullName } from '../shared/kinship.ts';
import type { FamilyTree, Gender, PersonNode } from '../shared/types.ts';

interface PersonInspectorDrawerProps {
  tree: FamilyTree;
  person: PersonNode;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSave: (updated: PersonNode) => void;
  onDelete: (personId: string) => void;
  onSetRoot: (personId: string) => void;
  onQuickAddRelative: (personId: string) => void;
  onSelectPerson: (personId: string) => void;
  onDeleteRelation: (relationId: string) => void;
}

export function PersonInspectorDrawer({
  tree,
  person,
  canEdit,
  canDelete,
  onClose,
  onSave,
  onDelete,
  onSetRoot,
  onQuickAddRelative,
  onSelectPerson,
  onDeleteRelation,
}: PersonInspectorDrawerProps) {
  const [form, setForm] = useState<PersonNode>(person);
  const [compareTargetId, setCompareTargetId] = useState<string>('');
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setForm(person);
    setImgError(false);
    const other = tree.persons.find((p) => p.id !== person.id);
    setCompareTargetId((prev) =>
      prev && prev !== person.id && tree.persons.some((p) => p.id === prev)
        ? prev
        : other?.id ?? ''
    );
  }, [person, tree.persons]);

  const directRelations = useMemo(() => {
    return tree.relations
      .filter((r) => r.sourceId === person.id || r.targetId === person.id)
      .map((r) => {
        const otherId = r.sourceId === person.id ? r.targetId : r.sourceId;
        const other = tree.persons.find((p) => p.id === otherId);
        let roleDesc = r.label;
        if (r.kind === 'parent_of') {
          roleDesc =
            r.sourceId === person.id
              ? other?.gender === 'F'
                ? 'Filha'
                : 'Filho'
              : other?.gender === 'F'
                ? 'Mãe'
                : 'Pai';
        }
        return { relation: r, other, roleDesc };
      })
      .filter((item) => Boolean(item.other));
  }, [person.id, tree.persons, tree.relations]);

  const kinshipPreview = useMemo(() => {
    if (!compareTargetId || compareTargetId === person.id) return null;
    return computeKinship(tree, person.id, compareTargetId);
  }, [compareTargetId, person.id, tree]);

  const handleFieldChange = <K extends keyof PersonNode>(key: K, value: PersonNode[K]) => {
    const next = { ...form, [key]: value };
    setForm(next);
  };

  const handleCommit = () => {
    if (!canEdit) return;
    onSave(form);
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 320;
        const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL('image/jpeg', 0.82);
          const next = { ...form, photoUrl: compressed };
          setForm(next);
          setImgError(false);
          onSave(next);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const isRoot = tree.rootPersonId === person.id;

  return (
    <aside className="fixed inset-x-0 bottom-0 z-40 max-h-[82vh] sm:inset-y-0 sm:left-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[390px] flex flex-col rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-200 bg-white shadow-2xl sm:shadow-lg">
      {/* Mobile Bottom-Sheet Drag Handle */}
      <div className="sm:hidden flex justify-center pt-2.5 pb-1">
        <div className="h-1.5 w-10 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg font-semibold text-slate-900">
            {fullName(form) || 'Detalhes da Pessoa'}
          </h2>
          <p className="text-xs text-slate-500">
            {isRoot ? 'Pessoa Raiz da Árvore' : 'Perfil Genealógico'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* Photo & Quick Actions */}
        <div className="flex items-center gap-4">
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {form.photoUrl && !imgError ? (
              <img
                src={form.photoUrl}
                alt={fullName(form)}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-teal-50 text-lg font-semibold text-teal-900">
                {form.firstName.charAt(0)}
                {form.lastName.charAt(0)}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[36px]">
                <Upload className="h-3.5 w-3.5" />
                Carregar Foto
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            )}
            {canEdit && !isRoot && (
              <button
                type="button"
                onClick={() => onSetRoot(person.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700/25 bg-teal-50/70 px-3 py-2 text-xs font-medium text-teal-800 hover:bg-teal-100/70 min-h-[36px]"
              >
                <Crown className="h-3.5 w-3.5" />
                Tornar Raiz
              </button>
            )}
          </div>
        </div>

        {/* Form Fields (All 9 requested fields + Gender) */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Nome
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.firstName}
              onChange={(e) => handleFieldChange('firstName', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Sobrenome
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.lastName}
              onChange={(e) => handleFieldChange('lastName', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Data nascimento
            </label>
            <input
              type="text"
              placeholder="Ex: 1960-06-18"
              disabled={!canEdit}
              value={form.birthDate}
              onChange={(e) => handleFieldChange('birthDate', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Data falecimento
            </label>
            <input
              type="text"
              placeholder="Opcional"
              disabled={!canEdit}
              value={form.deathDate}
              onChange={(e) => handleFieldChange('deathDate', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Cidade
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.city}
              onChange={(e) => handleFieldChange('city', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              País
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.country}
              onChange={(e) => handleFieldChange('country', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Ocupação
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.occupation}
              onChange={(e) => handleFieldChange('occupation', e.target.value)}
              onBlur={handleCommit}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Género
            </label>
            <select
              disabled={!canEdit}
              value={form.gender}
              onChange={(e) => {
                const g = e.target.value as Gender;
                const next = { ...form, gender: g };
                setForm(next);
                onSave(next);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
            >
              <option value="M">Masculino</option>
              <option value="F">Feminino</option>
              <option value="O">Outro</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Fotografia (URL)
          </label>
          <input
            type="url"
            placeholder="https://..."
            disabled={!canEdit}
            value={form.photoUrl.startsWith('data:') ? '' : form.photoUrl}
            onChange={(e) => handleFieldChange('photoUrl', e.target.value)}
            onBlur={handleCommit}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Notas e História
          </label>
          <textarea
            rows={3}
            disabled={!canEdit}
            value={form.notes}
            onChange={(e) => handleFieldChange('notes', e.target.value)}
            onBlur={handleCommit}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
          />
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={handleCommit}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Guardar Alterações
          </button>
        )}

        {/* Instant Graph Kinship Calculator */}
        {tree.persons.length > 1 && (
          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
              <GitCompare className="h-3.5 w-3.5 text-teal-700" />
              Calcular Parentesco no Grafo
            </div>
            <select
              value={compareTargetId}
              onChange={(e) => setCompareTargetId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {tree.persons
                .filter((p) => p.id !== person.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    Comparar com {fullName(p)}
                  </option>
                ))}
            </select>
            {kinshipPreview && (
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold text-teal-800">
                  {kinshipPreview.sentence}
                </p>
                {kinshipPreview.explanation && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {kinshipPreview.explanation}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Direct Family Connections */}
        <div className="border-t border-slate-200 pt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-900">
              Ligações Familiares ({directRelations.length})
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onQuickAddRelative(person.id)}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Ligar Familiar
              </button>
            )}
          </div>
          {directRelations.length === 0 ? (
            <p className="text-xs text-slate-400">
              Sem ligações ainda. Arrasta um ponto de ligação no cartão ou clica em Ligar Familiar.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {directRelations.map(({ relation, other, roleDesc }) => (
                <div
                  key={relation.id}
                  className="flex items-center justify-between py-2"
                >
                  <button
                    type="button"
                    onClick={() => other && onSelectPerson(other.id)}
                    className="min-w-0 text-left hover:text-teal-700 transition-colors"
                  >
                    <p className="truncate text-xs font-medium text-slate-900">
                      {other ? fullName(other) : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">{roleDesc}</p>
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onDeleteRelation(relation.id)}
                      className="text-xs text-slate-400 hover:text-red-600 px-2 py-1"
                      title="Remover ligação"
                    >
                      Remover
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Delete Action */}
      {canDelete && (
        <div className="border-t border-slate-200 px-5 py-3 flex justify-end">
          <button
            type="button"
            onClick={() => {
              onDelete(person.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remover Pessoa
          </button>
        </div>
      )}
    </aside>
  );
}
