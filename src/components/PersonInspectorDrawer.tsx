import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Crown,
  FileText,
  Film,
  GitCompare,
  Link2,
  MessageCircle,
  Mic,
  Play,
  Send,
  Square,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  computeKinship,
  fullName,
  getInstantPersonSummary,
  resolveLifeStatus,
  splitFullName,
} from '../shared/kinship.ts';
import type {
  AnimatedPathStep,
  FamilyTree,
  Gender,
  LifeStatus,
  MediaAttachment,
  MediaAttachmentType,
  PersonNode,
  UserRelationInput,
} from '../shared/types.ts';

const QUICK_RELATIONS: Array<{ value: UserRelationInput; label: string }> = [
  { value: 'Filho', label: 'Filho de' },
  { value: 'Filha', label: 'Filha de' },
  { value: 'Esposa', label: 'Esposa de' },
  { value: 'Marido', label: 'Esposo de' },
  { value: 'Pai', label: 'Pai de' },
  { value: 'Mãe', label: 'Mãe de' },
  { value: 'Irmão', label: 'Irmão de' },
  { value: 'Irmã', label: 'Irmã de' },
  { value: 'Avô', label: 'Avô de' },
  { value: 'Avó', label: 'Avó de' },
  { value: 'Tio', label: 'Tio de' },
  { value: 'Tia', label: 'Tia de' },
];

interface PersonInspectorDrawerProps {
  tree: FamilyTree;
  person: PersonNode;
  referencePersonId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSave: (updated: PersonNode) => void;
  onDelete: (personId: string) => void;
  onSetRoot: (personId: string) => void;
  onSetReferencePerson: (personId: string | null) => void;
  onQuickAddRelative: (personId: string) => void;
  onSelectPerson: (personId: string) => void;
  onAddRelation: (fromId: string, toId: string, relationType: UserRelationInput) => void;
  onDeleteRelation: (relationId: string) => void;
  onAddComment: (personId: string, text: string) => void;
  onAddMedia: (
    personId: string,
    media: Omit<MediaAttachment, 'id' | 'addedBy' | 'timestamp'>
  ) => void;
  onAnimatePath: (steps: AnimatedPathStep[]) => void;
}

export function PersonInspectorDrawer({
  tree,
  person,
  referencePersonId,
  canEdit,
  canDelete,
  onClose,
  onSave,
  onDelete,
  onSetRoot,
  onSetReferencePerson,
  onQuickAddRelative,
  onSelectPerson,
  onAddRelation,
  onDeleteRelation,
  onAddComment,
  onAddMedia,
  onAnimatePath,
}: PersonInspectorDrawerProps) {
  const [drawerTab, setDrawerTab] = useState<'profile' | 'stories' | 'comments'>('profile');
  const [form, setForm] = useState<PersonNode>(person);
  const [fullNameInput, setFullNameInput] = useState<string>(fullName(person));
  const [compareTargetId, setCompareTargetId] = useState<string>('');
  const [linkTargetId, setLinkTargetId] = useState<string>('');
  const [linkType, setLinkType] = useState<UserRelationInput>('Esposa');
  const [imgError, setImgError] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  // Comments state
  const [commentInput, setCommentInput] = useState('');

  // Media / Stories state
  const [mediaType, setMediaType] = useState<MediaAttachmentType>('photo');
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    setForm(person);
    setFullNameInput(fullName(person));
    setImgError(false);
    const other = tree.persons.find((p) => p.id !== person.id);
    setCompareTargetId((prev) =>
      prev && prev !== person.id && tree.persons.some((p) => p.id === prev)
        ? prev
        : other?.id ?? ''
    );
    setLinkTargetId((prev) =>
      prev && prev !== person.id && tree.persons.some((p) => p.id === prev)
        ? prev
        : other?.id ?? ''
    );
  }, [person, tree.persons]);

  const instantSummary = useMemo(
    () => getInstantPersonSummary(tree, person.id, referencePersonId),
    [person.id, referencePersonId, tree]
  );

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

  const mediaCounts = useMemo(() => {
    const list = person.mediaItems ?? [];
    return {
      photo: list.filter((m) => m.type === 'photo').length,
      audio: list.filter((m) => m.type === 'audio').length,
      video: list.filter((m) => m.type === 'video').length,
      document: list.filter((m) => m.type === 'document').length,
      total: list.length,
    };
  }, [person.mediaItems]);

  const handleFieldChange = <K extends keyof PersonNode>(key: K, value: PersonNode[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const buildMergedPerson = (base: PersonNode): PersonNode | null => {
    const parsed = splitFullName(fullNameInput);
    if (!parsed.firstName || !base.createdBy?.trim()) return null;
    return {
      ...base,
      firstName: parsed.firstName,
      lastName: parsed.lastName,
      createdBy: base.createdBy.trim(),
    };
  };

  const handleCommit = () => {
    if (!canEdit) return;
    const merged = buildMergedPerson(form);
    if (!merged) return;
    setForm(merged);
    onSave(merged);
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
          const nextBase = { ...form, photoUrl: compressed };
          const merged = buildMergedPerson(nextBase) ?? nextBase;
          setForm(merged);
          setImgError(false);
          if (merged.firstName.trim() && merged.createdBy?.trim()) {
            onSave(merged);
          }
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemovePhoto = () => {
    if (!canEdit) return;
    const nextBase = { ...form, photoUrl: '' };
    const merged = buildMergedPerson(nextBase) ?? nextBase;
    setForm(merged);
    setImgError(false);
    if (merged.firstName.trim() && merged.createdBy?.trim()) {
      onSave(merged);
    }
  };

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/?tree=${encodeURIComponent(tree.id)}&role=editor&person=${encodeURIComponent(person.id)}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 2000);
  };

  const handleMediaFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canEdit) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      let detectedType: MediaAttachmentType = mediaType;
      if (file.type.startsWith('image/')) detectedType = 'photo';
      else if (file.type.startsWith('audio/')) detectedType = 'audio';
      else if (file.type.startsWith('video/')) detectedType = 'video';
      else detectedType = 'document';

      onAddMedia(person.id, {
        type: detectedType,
        title: mediaTitle.trim() || file.name,
        url: dataUrl,
      });
      setMediaTitle('');
      setMediaUrlInput('');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleAudioRecording = async () => {
    setRecordError(null);
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          onAddMedia(person.id, {
            type: 'audio',
            title:
              mediaTitle.trim() ||
              `Gravação de voz (${new Date().toLocaleDateString('pt-PT')})`,
            url: reader.result as string,
          });
          setMediaTitle('');
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = rec;
      rec.start();
      setIsRecording(true);
    } catch {
      setRecordError('Microfone indisponível neste dispositivo. Podes carregar um ficheiro de áudio.');
    }
  };

  const handleCommentSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim()) return;
    onAddComment(person.id, commentInput);
    setCommentInput('');
  };

  const isRoot = tree.rootPersonId === person.id;
  const isRef = referencePersonId === person.id;
  const commentsCount = person.comments?.length ?? 0;

  return (
    <aside className="fixed inset-x-0 bottom-0 z-40 max-h-[85vh] sm:inset-y-0 sm:left-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[410px] flex flex-col rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-200 bg-white shadow-2xl sm:shadow-lg">
      {/* Mobile Bottom-Sheet Drag Handle */}
      <div className="sm:hidden flex justify-center pt-2.5 pb-1">
        <div className="h-1.5 w-10 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg font-semibold text-slate-900">
            {fullNameInput.trim() || 'Detalhes da Pessoa'}
          </h2>
          <p className="text-xs font-medium text-teal-800">
            {instantSummary.kinshipTerm}
            {instantSummary.lineageLines.length > 0
              ? ` · ${instantSummary.lineageLines.join(' · ')}`
              : ''}
          </p>
          {form.createdBy && (
            <p className="text-[11px] text-slate-400 mt-0.5">
              Adicionado por {form.createdBy}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="grid grid-cols-3 gap-1 border-b border-slate-200 bg-slate-50 px-4 py-1.5">
        <button
          type="button"
          onClick={() => setDrawerTab('profile')}
          className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
            drawerTab === 'profile'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Perfil
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab('stories')}
          className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
            drawerTab === 'stories'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Histórias ({mediaCounts.total})
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab('comments')}
          className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
            drawerTab === 'comments'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Comentários ({commentsCount})
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {drawerTab === 'profile' && (
          <>
            {/* Photo & Quick Actions */}
            <div className="flex items-start gap-4">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                {form.photoUrl && !imgError ? (
                  <img
                    src={form.photoUrl}
                    alt={fullNameInput || fullName(form)}
                    referrerPolicy="no-referrer"
                    onError={() => setImgError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-teal-50 text-lg font-semibold text-teal-900">
                    {(() => {
                      const p = splitFullName(fullNameInput);
                      return `${p.firstName.charAt(0).toUpperCase() || '?'}${p.lastName.charAt(0).toUpperCase() || ''}`;
                    })()}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canEdit && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="h-3.5 w-3.5" />
                    {form.photoUrl ? 'Alterar Foto' : 'Foto'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                )}
                {canEdit && form.photoUrl && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover Foto
                  </button>
                )}
                {canEdit && !isRoot && (
                  <button
                    type="button"
                    onClick={() => onSetRoot(person.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-teal-700/25 bg-teal-50/70 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100/70"
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Tornar Raiz
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSetReferencePerson(isRef ? null : person.id)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                    isRef
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {isRef ? 'Sou Eu (Ativo)' : 'Marcar como Eu'}
                </button>
              </div>
            </div>

            {/* Smart Invite Link (#16) */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-700/20 bg-teal-50/50 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  Convidar {splitFullName(fullNameInput).firstName || 'familiar'} para completar dados
                </p>
                <p className="text-[11px] text-slate-500">
                  Abre diretamente esta ficha sem precisar de conta
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
              >
                {inviteCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    Convidar
                  </>
                )}
              </button>
            </div>

            {/* Form Fields */}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={fullNameInput}
                  placeholder="Ex: Manuel Kissukidi"
                  onFocus={(e) => {
                    if (e.target.value.trim() === 'Nova Pessoa') e.target.select();
                  }}
                  onChange={(e) => setFullNameInput(e.target.value)}
                  onBlur={handleCommit}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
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
                    const currentStatus = resolveLifeStatus(form);
                    const active = currentStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => {
                          const nextStatus: LifeStatus = opt.value;
                          const nextBase: PersonNode = {
                            ...form,
                            lifeStatus: nextStatus,
                            deathDate: nextStatus === 'deceased' ? form.deathDate : '',
                          };
                          const merged = buildMergedPerson(nextBase) ?? nextBase;
                          setForm(merged);
                          if (merged.firstName.trim() && merged.createdBy?.trim()) {
                            onSave(merged);
                          }
                        }}
                        className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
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
                  placeholder={
                    resolveLifeStatus(form) === 'deceased'
                      ? 'Ex: 2012-11-03'
                      : 'Só se falecida'
                  }
                  disabled={!canEdit || resolveLifeStatus(form) !== 'deceased'}
                  value={form.deathDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      deathDate: val,
                      lifeStatus: val.trim() ? 'deceased' : prev.lifeStatus,
                    }));
                  }}
                  onBlur={handleCommit}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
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
                    const nextBase = { ...form, gender: g };
                    const merged = buildMergedPerson(nextBase) ?? nextBase;
                    setForm(merged);
                    if (merged.firstName.trim() && merged.createdBy?.trim()) {
                      onSave(merged);
                    }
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

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Adicionado por *
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={form.createdBy ?? ''}
                onChange={(e) => handleFieldChange('createdBy', e.target.value)}
                onBlur={handleCommit}
                placeholder="Nome obrigatório de quem adicionou"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            {canEdit && (
              <button
                type="button"
                disabled={!fullNameInput.trim() || !form.createdBy?.trim()}
                onClick={handleCommit}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 transition-colors"
              >
                Guardar Alterações
              </button>
            )}

            {/* Instant Graph Kinship Calculator + Step-by-Step Path Animation (#17) */}
            {tree.persons.length > 1 && (
              <div className="border-t border-slate-200 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
                  <GitCompare className="h-3.5 w-3.5 text-teal-700" />
                  Calcular & Animar Parentesco no Grafo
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
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <p className="text-xs font-semibold text-teal-800">
                      {kinshipPreview.sentence}
                    </p>
                    {kinshipPreview.explanation && (
                      <p className="text-[11px] text-slate-500">
                        {kinshipPreview.explanation}
                      </p>
                    )}
                    {kinshipPreview.steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onAnimatePath(kinshipPreview.steps)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-teal-800"
                      >
                        <Play className="h-3 w-3" />
                        Animar percurso na árvore
                      </button>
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
                    Novo Familiar
                  </button>
                )}
              </div>

              {canEdit && tree.persons.length > 1 && (
                <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                  <p className="text-[11px] font-medium text-slate-600">
                    Ligar {splitFullName(fullNameInput).firstName || form.firstName} a alguém existente:
                  </p>
                  <div className="flex gap-1.5">
                    <select
                      value={linkType}
                      onChange={(e) => setLinkType(e.target.value as UserRelationInput)}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                    >
                      {QUICK_RELATIONS.map((qr) => (
                        <option key={qr.value} value={qr.value}>
                          {qr.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                    >
                      {tree.persons
                        .filter((p) => p.id !== person.id)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {fullName(p)}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (linkTargetId) {
                          onAddRelation(person.id, linkTargetId, linkType);
                        }
                      }}
                      className="shrink-0 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      Ligar
                    </button>
                  </div>
                </div>
              )}

              {directRelations.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Sem ligações ainda. Arrasta um ponto de ligação no cartão ou clica em Novo Familiar.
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
          </>
        )}

        {drawerTab === 'stories' && (
          <div className="space-y-4">
            {/* Clean Summary Counters */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 border-b border-slate-100 pb-3">
              <span className="inline-flex items-center gap-1">
                <Camera className="h-3.5 w-3.5 text-teal-700" />
                {mediaCounts.photo} fotos
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Mic className="h-3.5 w-3.5 text-amber-600" />
                {mediaCounts.audio} gravações
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Film className="h-3.5 w-3.5 text-blue-600" />
                {mediaCounts.video} vídeos
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <FileText className="h-3.5 w-3.5 text-slate-600" />
                {mediaCounts.document} documentos
              </span>
            </div>

            {canEdit && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <p className="text-xs font-semibold text-slate-900">
                  Adicionar memória (áudio, vídeo, foto ou documento)
                </p>

                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'photo', label: 'Foto' },
                      { id: 'audio', label: 'Áudio' },
                      { id: 'video', label: 'Vídeo' },
                      { id: 'document', label: 'Doc' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMediaType(item.id)}
                      className={`rounded-lg py-1.5 text-[11px] font-medium border ${
                        mediaType === item.id
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={mediaTitle}
                  onChange={(e) => setMediaTitle(e.target.value)}
                  placeholder="Ex: Certidão de nascimento / História da infância"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    Carregar ficheiro
                    <input
                      type="file"
                      accept="image/*,audio/*,video/*,.pdf,.doc,.docx"
                      onChange={handleMediaFileUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={toggleAudioRecording}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium ${
                      isRecording
                        ? 'bg-red-600 text-white'
                        : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-3.5 w-3.5" />
                        Parar gravação
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" />
                        Gravar voz
                      </>
                    )}
                  </button>
                </div>

                {recordError && (
                  <p className="text-[11px] text-red-600">{recordError}</p>
                )}

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={mediaUrlInput}
                    onChange={(e) => setMediaUrlInput(e.target.value)}
                    placeholder="Ou cola um link (YouTube, Drive, áudio, documento)..."
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!mediaTitle.trim() && !mediaUrlInput.trim()}
                    onClick={() => {
                      onAddMedia(person.id, {
                        type: mediaType,
                        title: mediaTitle.trim() || 'Registo familiar',
                        url: mediaUrlInput.trim(),
                      });
                      setMediaTitle('');
                      setMediaUrlInput('');
                    }}
                    className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                  >
                    Guardar
                  </button>
                </div>
              </div>
            )}

            {(person.mediaItems ?? []).length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-6">
                Ainda sem fotografias, áudios ou documentos registados para {form.firstName}.
              </p>
            ) : (
              <div className="space-y-3">
                {(person.mediaItems ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {item.type.toUpperCase()} · Por {item.addedBy}
                        </p>
                      </div>
                    </div>

                    {item.type === 'photo' && item.url && (
                      <img
                        src={item.url}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-44 object-cover rounded-lg border border-slate-100"
                      />
                    )}
                    {item.type === 'audio' && item.url && (
                      <audio controls src={item.url} className="w-full h-9" />
                    )}
                    {item.type === 'video' && item.url && (
                      <video
                        controls
                        src={item.url}
                        className="w-full max-h-48 rounded-lg bg-slate-950"
                      />
                    )}
                    {item.type === 'document' && item.url && (
                      <a
                        href={item.url}
                        download={item.title}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Abrir documento
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {drawerTab === 'comments' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Área de discussão colaborativa sobre <span className="font-semibold text-slate-800">{fullName(person)}</span> (datas, memórias, confirmações).
            </p>

            <form onSubmit={handleCommentSubmit} className="flex gap-2">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Ex: Alguém sabe a data correta de nascimento?"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!commentInput.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                Enviar
              </button>
            </form>

            {(person.comments ?? []).length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
                <MessageCircle className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 text-xs text-slate-500">
                  Ainda sem comentários. Pergunta à família para confirmar factos sobre esta pessoa.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {(person.comments ?? []).map((cmt) => (
                  <div
                    key={cmt.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {cmt.authorName}
                      </span>
                      <span className="text-[10px] font-mono-tabular text-slate-400">
                        {new Date(cmt.timestamp).toLocaleString('pt-PT', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {cmt.text}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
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
