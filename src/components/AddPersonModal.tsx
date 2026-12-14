import { useState, type FormEvent } from 'react';
import { UserPlus, X } from 'lucide-react';
import { fullName } from '../shared/kinship.ts';
import type {
  FamilyTree,
  Gender,
  PersonNode,
  UserRelationInput,
} from '../shared/types.ts';

const RELATION_TYPES: UserRelationInput[] = [
  'Filho',
  'Filha',
  'Pai',
  'Mãe',
  'Marido',
  'Esposa',
  'Irmão',
  'Irmã',
  'Avô',
  'Avó',
  'Tio',
  'Tia',
];

interface AddPersonModalProps {
  tree: FamilyTree;
  anchorPersonId: string | null;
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
  onClose,
  onCreate,
}: AddPersonModalProps) {
  const anchor = tree.persons.find((p) => p.id === anchorPersonId) ?? tree.persons[0] ?? null;

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState(anchor?.lastName ?? '');
  const [gender, setGender] = useState<Gender>('M');
  const [birthDate, setBirthDate] = useState('');
  const [city, setCity] = useState(anchor?.city ?? '');
  const [country, setCountry] = useState(anchor?.country ?? '');
  const [occupation, setOccupation] = useState('');
  const [notes, setNotes] = useState('');
  const [connectToId, setConnectToId] = useState<string>(anchor?.id ?? '');
  const [relationType, setRelationType] = useState<UserRelationInput>('Filho');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) return;

    const targetAnchor = tree.persons.find((p) => p.id === connectToId) ?? anchor;
    let offsetX = 0;
    let offsetY = 180;
    if (relationType === 'Pai' || relationType === 'Mãe' || relationType === 'Avô' || relationType === 'Avó') {
      offsetY = -200;
    } else if (relationType === 'Marido' || relationType === 'Esposa' || relationType === 'Irmão' || relationType === 'Irmã') {
      offsetX = 290;
      offsetY = 0;
    } else {
      const siblingOffset = (tree.relations.filter((r) => r.sourceId === targetAnchor?.id).length % 3 - 1) * 140;
      offsetX = siblingOffset;
      offsetY = 200;
    }

    const newPerson: PersonNode = {
      id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      gender,
      birthDate: birthDate.trim(),
      deathDate: '',
      city: city.trim(),
      country: country.trim(),
      photoUrl: '',
      occupation: occupation.trim(),
      notes: notes.trim(),
      x: (targetAnchor?.x ?? 240) + offsetX,
      y: (targetAnchor?.y ?? 120) + offsetY,
    };

    onCreate(newPerson, connectToId || null, relationType);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Adicionar Familiar
            </h3>
            <p className="text-xs text-slate-500">
              A pessoa aparecerá em tempo real para todos com o link.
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nome *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Ex: Marta"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Sobrenome
              </label>
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Ex: Kissukidi"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Connection Builder */}
          {tree.persons.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <p className="text-xs font-semibold text-slate-800">
                Ligação na Árvore
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Esta pessoa é...
                  </label>
                  <select
                    value={relationType}
                    onChange={(e) => {
                      const val = e.target.value as UserRelationInput;
                      setRelationType(val);
                      if (['Mãe', 'Filha', 'Esposa', 'Irmã', 'Avó', 'Tia'].includes(val)) {
                        setGender('F');
                      } else {
                        setGender('M');
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    {RELATION_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt} de
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Familiar na árvore
                  </label>
                  <select
                    value={connectToId}
                    onChange={(e) => setConnectToId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="">Sem ligação imediata (livre)</option>
                    {tree.persons.map((p) => (
                      <option key={p.id} value={p.id}>
                        {fullName(p)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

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
          </div>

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

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Adicionar à Árvore
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
