import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Lightbulb, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { fullName, splitFullName } from '../shared/kinship.ts';
import type {
  FamilyTree,
  Gender,
  LifeStatus,
  PersonNode,
  UserRelationInput,
} from '../shared/types.ts';

const RELATION_PRESETS: Array<{
  value: UserRelationInput;
  label: string;
  gender: Gender;
  tip: string;
}> = [
  {
    value: 'Filho',
    label: 'Filho',
    gender: 'M',
    tip: 'Será ligado abaixo do pai/mãe selecionado. Podes repetir para adicionar todos os filhos.',
  },
  {
    value: 'Filha',
    label: 'Filha',
    gender: 'F',
    tip: 'Será ligada abaixo do pai/mãe selecionado. Podes repetir para adicionar todas as filhas.',
  },
  {
    value: 'Esposa',
    label: 'Esposa',
    gender: 'F',
    tip: 'Será posicionada ao lado do cônjuge com ligação de casamento.',
  },
  {
    value: 'Marido',
    label: 'Esposo / Marido',
    gender: 'M',
    tip: 'Será posicionado ao lado da cônjuge com ligação de casamento.',
  },
  {
    value: 'Pai',
    label: 'Pai',
    gender: 'M',
    tip: 'Será colocado uma geração acima do familiar selecionado.',
  },
  {
    value: 'Mãe',
    label: 'Mãe',
    gender: 'F',
    tip: 'Será colocada uma geração acima do familiar selecionado.',
  },
  {
    value: 'Irmão',
    label: 'Irmão',
    gender: 'M',
    tip: 'Será posicionado ao lado como irmão direto.',
  },
  {
    value: 'Irmã',
    label: 'Irmã',
    gender: 'F',
    tip: 'Será posicionada ao lado como irmã direta.',
  },
  {
    value: 'Avô',
    label: 'Avô',
    gender: 'M',
    tip: 'Ligação direta de avô para neto(a) no grafo familiar.',
  },
  {
    value: 'Avó',
    label: 'Avó',
    gender: 'F',
    tip: 'Ligação direta de avó para neto(a) no grafo familiar.',
  },
  {
    value: 'Tio',
    label: 'Tio',
    gender: 'M',
    tip: 'Ligação direta de tio para sobrinho(a).',
  },
  {
    value: 'Tia',
    label: 'Tia',
    gender: 'F',
    tip: 'Ligação direta de tia para sobrinho(a).',
  },
];

interface AddPersonModalProps {
  tree: FamilyTree;
  anchorPersonId: string | null;
  defaultCreatorName: string;
  onSaveCreatorName: (name: string) => void;
  onClose: () => void;
  onCreate: (
    newPerson: PersonNode,
    connectToId: string | null,
    relationType: UserRelationInput
  ) => void;
}

export function AddPersonModal({
  tree,
  anchorPersonId,
  defaultCreatorName,
  onSaveCreatorName,
  onClose,
  onCreate,
}: AddPersonModalProps) {
  const anchor =
    tree.persons.find((p) => p.id === anchorPersonId) ?? tree.persons[0] ?? null;

  const [fullNameInput, setFullNameInput] = useState('');
  const [gender, setGender] = useState<Gender>('M');
  const [lifeStatus, setLifeStatus] = useState<LifeStatus>('alive');
  const [birthDate, setBirthDate] = useState('');
  const [deathDate, setDeathDate] = useState('');
  const [city, setCity] = useState(anchor?.city ?? '');
  const [country, setCountry] = useState(anchor?.country ?? '');
  const [occupation, setOccupation] = useState('');
  const [notes, setNotes] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoError, setPhotoError] = useState(false);
  const [createdBy, setCreatedBy] = useState(defaultCreatorName);
  const [connectToId, setConnectToId] = useState<string>(anchor?.id ?? '');
  const [relationType, setRelationType] = useState<UserRelationInput>('Filho');
  const [addedCount, setAddedCount] = useState(0);

  const activePreset =
    RELATION_PRESETS.find((r) => r.value === relationType) ?? RELATION_PRESETS[0];
  const selectedAnchor = tree.persons.find((p) => p.id === connectToId) ?? null;

  const handleSelectRelation = (value: UserRelationInput) => {
    setRelationType(value);
    const preset = RELATION_PRESETS.find((r) => r.value === value);
    if (preset) {
      setGender(preset.gender);
    }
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
          setPhotoUrl(canvas.toDataURL('image/jpeg', 0.82));
          setPhotoError(false);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const submitMember = (keepOpen: boolean) => {
    const parsedName = splitFullName(fullNameInput);
    if (!parsedName.firstName || !createdBy.trim()) return;
    onSaveCreatorName(createdBy.trim());

    const targetAnchor = tree.persons.find((p) => p.id === connectToId) ?? anchor;
    let offsetX = 0;
    let offsetY = 180;
    if (
      relationType === 'Pai' ||
      relationType === 'Mãe' ||
      relationType === 'Avô' ||
      relationType === 'Avó'
    ) {
      offsetY = -200;
    } else if (
      relationType === 'Marido' ||
      relationType === 'Esposa' ||
      relationType === 'Irmão' ||
      relationType === 'Irmã'
    ) {
      offsetX = 290;
      offsetY = 0;
    } else {
      const siblingOffset =
        ((tree.relations.filter((r) => r.sourceId === targetAnchor?.id).length +
          addedCount) %
          3 -
          1) *
        160;
      offsetX = siblingOffset;
      offsetY = 200;
    }

    const newPerson: PersonNode = {
      id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      firstName: parsedName.firstName,
      lastName: parsedName.lastName,
      gender,
      birthDate: birthDate.trim(),
      deathDate: lifeStatus === 'deceased' ? deathDate.trim() : '',
      lifeStatus,
      city: city.trim(),
      country: country.trim(),
      photoUrl: photoUrl.trim(),
      occupation: occupation.trim(),
      notes: notes.trim(),
      createdBy: createdBy.trim(),
      x: (targetAnchor?.x ?? 240) + offsetX,
      y: (targetAnchor?.y ?? 120) + offsetY,
    };

    onCreate(newPerson, connectToId || null, relationType);

    if (keepOpen) {
      setAddedCount((c) => c + 1);
      setFullNameInput('');
      setLifeStatus('alive');
      setBirthDate('');
      setDeathDate('');
      setOccupation('');
      setNotes('');
      setPhotoUrl('');
      setPhotoError(false);
    } else {
      onClose();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitMember(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Adicionar Familiar
            </h3>
            <p className="text-xs text-slate-500">
              {addedCount > 0
                ? `${addedCount} familiar${addedCount > 1 ? 'es adicionados' : ' adicionado'} agora · Podes continuar a adicionar.`
                : 'A pessoa aparecerá em tempo real para todos com o link.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {/* Quick-Select Relationship Presets + Contextual Tips */}
          {tree.persons.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900">
                  Quem estás a adicionar?
                </p>
                <span className="text-[11px] text-slate-500">
                  Escolhe o parentesco
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {RELATION_PRESETS.map((preset) => {
                  const active = relationType === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => handleSelectRelation(preset.value)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap truncate ${
                        active
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Em relação a quem na árvore?
                </label>
                <select
                  value={connectToId}
                  onChange={(e) => setConnectToId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="">Sem ligação imediata (nó livre)</option>
                  {tree.persons.map((p) => (
                    <option key={p.id} value={p.id}>
                      {activePreset.label} de {fullName(p)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Helpful Tip Box */}
              <div className="flex items-start gap-2 rounded-xl border border-teal-700/20 bg-white px-3 py-2.5 text-[11px] leading-relaxed text-slate-600">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                <div>
                  <span className="font-semibold text-slate-800">Dica: </span>
                  {selectedAnchor
                    ? `${activePreset.tip} Ligado a ${fullName(selectedAnchor)}.`
                    : 'Podes colocar esta pessoa livre no ecrã e depois arrastar uma linha entre os pontos para ligar.'}{' '}
                  Para ligar outros familiares (esposa, esposo, filhos ou irmãos) rapidamente no mapa, clica no botão{' '}
                  <span className="font-semibold text-slate-800">+</span> em qualquer cartão.
                </div>
              </div>
            </div>
          )}

          {/* Photo Upload + Preview + Remove */}
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              {photoUrl && !photoError ? (
                <img
                  src={photoUrl}
                  alt="Pré-visualização"
                  referrerPolicy="no-referrer"
                  onError={() => setPhotoError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-teal-50 text-xs font-semibold text-teal-900">
                  {(() => {
                    const p = splitFullName(fullNameInput);
                    return `${p.firstName.charAt(0).toUpperCase() || '?'}${p.lastName.charAt(0).toUpperCase() || ''}`;
                  })()}
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5" />
                  {photoUrl ? 'Alterar Foto' : 'Adicionar Foto'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl('');
                      setPhotoError(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover Foto
                  </button>
                )}
              </div>
              <input
                type="url"
                value={photoUrl.startsWith('data:') ? '' : photoUrl}
                onChange={(e) => {
                  setPhotoUrl(e.target.value);
                  setPhotoError(false);
                }}
                placeholder="Ou cola o link de uma foto (opcional)"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nome completo *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={fullNameInput}
              onChange={(e) => setFullNameInput(e.target.value)}
              placeholder="Ex: Marta Kissukidi"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Estado
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    value: 'alive',
                    label: 'Em vida',
                    activeClass: 'border-emerald-600 bg-emerald-50 text-emerald-900',
                  },
                  {
                    value: 'deceased',
                    label: 'Falecida',
                    activeClass: 'border-slate-500 bg-slate-200 text-slate-900',
                  },
                  {
                    value: 'missing',
                    label: 'Desaparecida',
                    activeClass: 'border-amber-500 bg-amber-50 text-amber-900',
                  },
                ] as const
              ).map((opt) => {
                const active = lifeStatus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setLifeStatus(opt.value);
                      if (opt.value !== 'deceased') setDeathDate('');
                    }}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? opt.activeClass
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Género
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as Gender)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="M">Masculino</option>
                <option value="F">Feminino</option>
                <option value="O">Outro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nascimento
              </label>
              <input
                type="text"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                placeholder="Ex: 1998"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none"
              />
            </div>
            {lifeStatus === 'deceased' ? (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Data falecimento
                </label>
                <input
                  type="text"
                  value={deathDate}
                  onChange={(e) => setDeathDate(e.target.value)}
                  placeholder="Ex: 2018"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none"
                />
              </div>
            ) : (
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Ocupação
                </label>
                <input
                  type="text"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="Ex: Médica"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
          </div>

          {lifeStatus === 'deceased' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Ocupação
              </label>
              <input
                type="text"
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                placeholder="Ex: Professor"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Cidade
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ex: Luanda"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                País
              </label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Ex: Angola"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Notas
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Breve história ou curiosidade..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Adicionado por (teu nome) *
            </label>
            <input
              type="text"
              required
              value={createdBy}
              onChange={(e) => setCreatedBy(e.target.value)}
              placeholder="Obrigatório — Ex: Carlos Kissukidi"
              className="w-full rounded-xl border border-teal-700/30 bg-teal-50/30 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={!fullNameInput.trim() || !createdBy.trim()}
              onClick={() => submitMember(true)}
              className="rounded-xl border border-teal-700/30 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800 hover:bg-teal-100/70 disabled:opacity-40"
            >
              Guardar e +1 Familiar
            </button>
            <button
              type="submit"
              disabled={!fullNameInput.trim() || !createdBy.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Adicionar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
