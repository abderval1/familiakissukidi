import { useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  Copy,
  Link2,
  MessageSquareText,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  auditGenealogy,
  fullName,
  generateLocalFamilyStory,
  normalizeRelationInput,
  parseWhatsAppFamilyText,
} from '../shared/kinship.ts';
import type {
  FamilyRelation,
  FamilyTree,
  MediaAttachment,
  PersonNode,
  UserRelationInput,
} from '../shared/types.ts';

export type GenealogyToolTab = 'audit' | 'whatsapp' | 'photo' | 'story';

interface GenealogyToolsModalProps {
  tree: FamilyTree;
  initialTab?: GenealogyToolTab;
  canEdit: boolean;
  userName: string;
  onClose: () => void;
  onSelectPerson: (personId: string) => void;
  onHighlightPersons: (personIds: string[]) => void;
  onAddRelation: (fromId: string, toId: string, relType: UserRelationInput) => void;
  onImportParsedBranch: (newPersons: PersonNode[], newRelations: FamilyRelation[]) => void;
  onAttachPhotoToPersons: (
    personIds: string[],
    photoDataUrl: string,
    title: string
  ) => void;
}

export function GenealogyToolsModal({
  tree,
  initialTab = 'audit',
  canEdit,
  userName,
  onClose,
  onSelectPerson,
  onHighlightPersons,
  onAddRelation,
  onImportParsedBranch,
  onAttachPhotoToPersons,
}: GenealogyToolsModalProps) {
  const [tab, setTab] = useState<GenealogyToolTab>(initialTab);

  // WhatsApp Mode state
  const [waText, setWaText] = useState(
    'João é filho de Manuel\nMaria é irmã de João\nPedro é filho de Maria'
  );
  const [waLoading, setWaLoading] = useState(false);
  const [waPreview, setWaPreview] = useState<{
    newPersons: PersonNode[];
    newRelations: FamilyRelation[];
    summaryLines: string[];
  } | null>(null);
  const [waImported, setWaImported] = useState(false);

  // Photo Recognition state
  const [photoData, setPhotoData] = useState('');
  const [photoTitle, setPhotoTitle] = useState('Fotografia antiga de família');
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoAnalysis, setPhotoAnalysis] = useState<{
    question: string;
    description: string;
    suggestedPersonIds: string[];
  } | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [photoAttached, setPhotoAttached] = useState(false);

  // Story Generator state
  const [story, setStory] = useState<string>('');
  const [storyLoading, setStoryLoading] = useState(false);
  const [storyCopied, setStoryCopied] = useState(false);

  const audit = useMemo(() => auditGenealogy(tree), [tree]);

  const handleAnalyzeWhatsApp = async () => {
    if (!waText.trim()) return;
    setWaLoading(true);
    setWaImported(false);
    try {
      const res = await fetch('/api/ai/parse-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ treeId: tree.id, text: waText }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const parsed = (await res.json()) as {
          newPersons: Array<{
            tempId: string;
            firstName: string;
            lastName: string;
            gender: 'M' | 'F' | 'O';
          }>;
          newRelations: Array<{
            sourceIdOrTempId: string;
            targetIdOrTempId: string;
            relationType: UserRelationInput;
          }>;
        };

        const idMap = new Map<string, string>();
        const createdPersons: PersonNode[] = (parsed.newPersons ?? []).map((np, idx) => {
          const realId = `p-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
          idMap.set(np.tempId, realId);
          return {
            id: realId,
            firstName: np.firstName,
            lastName: np.lastName,
            gender: np.gender === 'F' ? 'F' : np.gender === 'O' ? 'O' : 'M',
            birthDate: '',
            deathDate: '',
            city: '',
            country: '',
            photoUrl: '',
            occupation: '',
            notes: 'Importado via Modo Família WhatsApp',
            createdBy: userName,
            x: 220 + (idx % 4) * 240,
            y: 180 + Math.floor(idx / 4) * 190,
          };
        });

        const allKnown = [...tree.persons, ...createdPersons];
        const summaryLines: string[] = [];
        const createdRelations: FamilyRelation[] = [];

        for (const r of parsed.newRelations ?? []) {
          const srcId = idMap.get(r.sourceIdOrTempId) ?? r.sourceIdOrTempId;
          const tgtId = idMap.get(r.targetIdOrTempId) ?? r.targetIdOrTempId;
          const src = allKnown.find((p) => p.id === srcId);
          const tgt = allKnown.find((p) => p.id === tgtId);
          if (!src || !tgt || src.id === tgt.id) continue;
          const norm = normalizeRelationInput(src, tgt, r.relationType);
          createdRelations.push({
            id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            sourceId: norm.sourceId,
            targetId: norm.targetId,
            kind: norm.kind,
            label: norm.label,
          });
          summaryLines.push(`${fullName(src)} (${r.relationType} de ${fullName(tgt)})`);
        }

        if (createdPersons.length > 0 || createdRelations.length > 0) {
          setWaPreview({
            newPersons: createdPersons,
            newRelations: createdRelations,
            summaryLines,
          });
          setWaLoading(false);
          return;
        }
      }
    } catch {
      // Fallback to deterministic parser below
    }

    const localParsed = parseWhatsAppFamilyText(tree, waText, userName);
    setWaPreview(localParsed);
    setWaLoading(false);
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoAttached(false);
    setPhotoAnalysis(null);
    setSelectedTagIds([]);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        const maxSide = 640;
        const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const compressed = (() => {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', 0.84);
        })();

        setPhotoData(compressed);
        setPhotoLoading(true);
        try {
          const res = await fetch('/api/ai/recognize-photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ treeId: tree.id, imageDataUrl: compressed }),
          });
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const data = (await res.json()) as {
              question: string;
              description: string;
              suggestedPersonIds: string[];
            };
            setPhotoAnalysis(data);
            setSelectedTagIds(
              data.suggestedPersonIds.filter((id) =>
                tree.persons.some((p) => p.id === id)
              )
            );
            setPhotoLoading(false);
            return;
          }
        } catch {
          // Offline / Vercel fallback
        }

        setPhotoAnalysis({
          question: 'Quem aparece nesta fotografia?',
          description:
            'Seleciona abaixo os familiares que aparecem nesta imagem para guardar na galeria de cada um.',
          suggestedPersonIds: [],
        });
        setPhotoLoading(false);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGenerateStory = async () => {
    setStoryLoading(true);
    try {
      const res = await fetch('/api/ai/story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ treeId: tree.id }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as { story?: string };
        if (data.story) {
          setStory(data.story);
          setStoryLoading(false);
          return;
        }
      }
    } catch {
      // Fallback below
    }
    setStory(generateLocalFamilyStory(tree));
    setStoryLoading(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Inteligência & Ferramentas da Árvore
            </h3>
            <p className="text-xs text-slate-500">
              Auditoria de erros, descobertas automáticas, WhatsApp, fotos e crónica familiar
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

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2">
          {(
            [
              {
                id: 'audit',
                label: `Auditoria (${audit.issues.length + audit.suggestions.length})`,
                icon: ShieldAlert,
              },
              { id: 'whatsapp', label: 'Modo WhatsApp', icon: MessageSquareText },
              { id: 'photo', label: 'Reconhecer Foto', icon: Camera },
              { id: 'story', label: 'História IA', icon: BookOpen },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5 text-teal-700" />
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'audit' && (
            <>
              {/* Errors */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Inconsistências Genealógicas ({audit.issues.length})
                </h4>
                {audit.issues.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                    Nenhuma inconsistência detetada nas datas e ligações da árvore.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {audit.issues.map((issue) => (
                      <div
                        key={issue.id}
                        className={`rounded-xl border p-3.5 ${
                          issue.severity === 'error'
                            ? 'border-red-200 bg-red-50/60'
                            : 'border-amber-200 bg-amber-50/60'
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-900">
                          {issue.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          {issue.description}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onHighlightPersons(issue.personIds);
                              if (issue.personIds[0]) onSelectPerson(issue.personIds[0]);
                              onClose();
                            }}
                            className="text-[11px] font-semibold text-teal-700 hover:underline"
                          >
                            Inspecionar e corrigir →
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Auto-discovery Suggestions */}
              <div>
                <h4 className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-teal-700" />
                  Descobertas Automáticas de Parentesco ({audit.suggestions.length})
                </h4>
                {audit.suggestions.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-500">
                    Todas as ligações implícitas entre irmãos e cônjuges já estão ligadas no grafo.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {audit.suggestions.map((sug) => (
                      <div
                        key={sug.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div>
                          <p className="text-xs font-semibold text-slate-900">
                            {sug.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {sug.description}
                          </p>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              onAddRelation(sug.sourceId, sug.targetId, sug.relationType)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 shrink-0"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            Ligar como {sug.relationType}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'whatsapp' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Modo Família WhatsApp — Construir Árvore por Texto
                </h4>
                <p className="mt-1 text-xs text-slate-500">
                  Cola frases naturais enviadas pela família (uma por linha) e a aplicação cria automaticamente pessoas e ligações.
                </p>
              </div>

              <textarea
                rows={5}
                value={waText}
                onChange={(e) => setWaText(e.target.value)}
                placeholder={'Exemplo:\nJoão é filho de Manuel\nMaria é irmã de João\nPedro é filho de Maria'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!waText.trim() || waLoading || !canEdit}
                  onClick={handleAnalyzeWhatsApp}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {waLoading ? 'A interpretar frases...' : 'Analisar e Pré-visualizar'}
                </button>
              </div>

              {waPreview && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-semibold text-slate-900">
                    Encontrados: {waPreview.newPersons.length} nova(s) pessoa(s) e{' '}
                    {waPreview.newRelations.length} ligação(ões)
                  </p>
                  {waPreview.summaryLines.length > 0 ? (
                    <ul className="space-y-1 text-xs text-slate-700">
                      {waPreview.summaryLines.map((line, i) => (
                        <li key={i}>• {line}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Nenhuma nova ligação por adicionar (já existem ou formato não reconhecido).
                    </p>
                  )}

                  {(waPreview.newPersons.length > 0 || waPreview.newRelations.length > 0) &&
                    canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          onImportParsedBranch(
                            waPreview.newPersons,
                            waPreview.newRelations
                          );
                          setWaImported(true);
                          setWaPreview(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Adicionar tudo à Árvore
                      </button>
                    )}
                </div>
              )}

              {waImported && (
                <p className="text-xs font-semibold text-teal-700">
                  Ramo importado e ligado na árvore em tempo real!
                </p>
              )}
            </div>
          )}

          {tab === 'photo' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Fotos Reconhecidas por IA
                </h4>
                <p className="mt-1 text-xs text-slate-500">
                  Carrega uma fotografia antiga de família. A IA analisa a imagem, pergunta quem aparece e associa às fichas correspondentes.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-800 hover:bg-slate-100">
                  <Upload className="h-4 w-4 text-teal-700" />
                  Carregar Fotografia
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={photoTitle}
                  onChange={(e) => setPhotoTitle(e.target.value)}
                  placeholder="Título da fotografia"
                  className="flex-1 min-w-[180px] rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              {photoData && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-slate-200 p-4 bg-slate-50">
                  <img
                    src={photoData}
                    alt={photoTitle}
                    className="w-full h-48 object-cover rounded-xl border border-slate-200"
                  />
                  <div className="space-y-3">
                    {photoLoading ? (
                      <p className="text-xs text-slate-600">
                        A analisar rostos e época da fotografia...
                      </p>
                    ) : photoAnalysis ? (
                      <>
                        <p className="text-sm font-semibold text-slate-900">
                          {photoAnalysis.question}
                        </p>
                        {photoAnalysis.description && (
                          <p className="text-xs text-slate-600">
                            {photoAnalysis.description}
                          </p>
                        )}
                      </>
                    ) : null}

                    <div className="max-h-36 overflow-y-auto space-y-1 border-t border-slate-200 pt-2">
                      {tree.persons.map((p) => {
                        const checked = selectedTagIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-0.5"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedTagIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== p.id)
                                    : [...prev, p.id]
                                )
                              }
                              className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                            />
                            <span>{fullName(p)}</span>
                          </label>
                        );
                      })}
                    </div>

                    {canEdit && selectedTagIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onAttachPhotoToPersons(
                            selectedTagIds,
                            photoData,
                            photoTitle.trim() || 'Fotografia de família'
                          );
                          setPhotoAttached(true);
                        }}
                        className="w-full rounded-xl bg-teal-700 py-2 text-xs font-medium text-white hover:bg-teal-800"
                      >
                        Associar foto a {selectedTagIds.length} pessoa(s)
                      </button>
                    )}

                    {photoAttached && (
                      <p className="text-xs font-semibold text-teal-700">
                        Fotografia guardada nas histórias dos membros selecionados!
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'story' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Crónica & História da Família
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Gera uma narrativa com as origens, migrações e gerações da {tree.title}.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={storyLoading}
                  onClick={handleGenerateStory}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {storyLoading ? 'A redigir...' : 'Gerar história familiar'}
                </button>
              </div>

              {story ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-3">
                  <p className="whitespace-pre-line font-serif text-sm leading-relaxed text-slate-800">
                    {story}
                  </p>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(story).catch(() => {});
                        setStoryCopied(true);
                        setTimeout(() => setStoryCopied(false), 1800);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {storyCopied ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {storyCopied ? 'Copiado' : 'Copiar História'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                  Clica em <span className="font-semibold text-slate-800">Gerar história familiar</span> para criar o relato completo das gerações desta árvore.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
