import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type OnNodesChange,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Clock,
  Crown,
  GitBranch,
  Heart,
  HeartPulse,
  LayoutGrid,
  Network,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import {
  extractYearNumber,
  findPathToRoot,
  fullName,
  getInstantPersonSummary,
  resolveLifeStatus,
  searchByKinshipQuery,
} from '../shared/kinship.ts';
import type {
  AnimatedPathStep,
  FamilyTree,
  PersonNode,
  TreeLayoutMode,
  UserRelationInput,
} from '../shared/types.ts';
import type { GenealogyToolTab } from './GenealogyToolsModal.tsx';
import {
  PersonNodeCard,
  type HighlightKind,
  type PersonCardNodeData,
  type PersonFlowNode,
} from './PersonNodeCard.tsx';
import { RelationEdge, type RelationFlowEdge } from './RelationEdge.tsx';

const nodeTypes: NodeTypes = {
  person: PersonNodeCard,
};

const edgeTypes: EdgeTypes = {
  relation: RelationEdge,
};

const RELATION_OPTIONS: UserRelationInput[] = [
  'Pai',
  'Mãe',
  'Filho',
  'Filha',
  'Marido',
  'Esposa',
  'Irmão',
  'Irmã',
  'Avô',
  'Avó',
  'Tio',
  'Tia',
];

const KINSHIP_SEARCH_SHORTCUTS = [
  'meus primos',
  'vivos',
  'descendentes de António',
  'ancestrais de Agostinho',
];

interface TreeCanvasProps {
  tree: FamilyTree;
  layoutMode: TreeLayoutMode;
  canEdit: boolean;
  selectedPersonId: string | null;
  referencePersonId: string | null;
  aiHighlightIds: string[];
  animatedPath: AnimatedPathStep[] | null;
  onSelectPerson: (id: string | null) => void;
  onMovePerson: (personId: string, x: number, y: number, force?: boolean) => void;
  onAddRelation: (fromId: string, toId: string, relationType: UserRelationInput) => void;
  onDeleteRelation: (relationId: string) => void;
  onApplyLayout: (mode: TreeLayoutMode) => void;
  onChangeLayoutMode: (mode: TreeLayoutMode) => void;
  onOpenAddModal: (anchorPersonId: string | null) => void;
  onQuickCreateNode: (anchorPersonId: string) => void;
  onOpenRootModal: () => void;
  onOpenTools: (tab?: GenealogyToolTab) => void;
  onClearAiHighlight: () => void;
  onStopAnimation: () => void;
}

function TreeCanvasInner({
  tree,
  layoutMode,
  canEdit,
  selectedPersonId,
  referencePersonId,
  aiHighlightIds,
  animatedPath,
  onSelectPerson,
  onMovePerson,
  onAddRelation,
  onDeleteRelation,
  onApplyLayout,
  onChangeLayoutMode,
  onOpenAddModal,
  onQuickCreateNode,
  onOpenRootModal,
  onOpenTools,
  onClearAiHighlight,
  onStopAnimation,
}: TreeCanvasProps) {
  const { setCenter, fitView } = useReactFlow();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusedSearchId, setFocusedSearchId] = useState<string | null>(null);
  const [kinshipResultFilter, setKinshipResultFilter] = useState<{
    title: string;
    personIds: string[];
  } | null>(null);

  // Temporal & Living Modes
  const [livingOnly, setLivingOnly] = useState(false);
  const [temporalActive, setTemporalActive] = useState(false);
  const currentYear = new Date().getFullYear();

  const yearBounds = useMemo(() => {
    const years = tree.persons
      .map((p) => extractYearNumber(p.birthDate))
      .filter((y): y is number => Boolean(y));
    const min = years.length > 0 ? Math.min(...years) : 1920;
    return { min: Math.min(min, 1920), max: currentYear };
  }, [currentYear, tree.persons]);

  const [temporalYear, setTemporalYear] = useState<number>(currentYear);

  // Step-by-step animated path playback state
  const [animStepIndex, setAnimStepIndex] = useState(0);
  const [animPlaying, setAnimPlaying] = useState(true);

  useEffect(() => {
    if (animatedPath && animatedPath.length > 0) {
      setAnimStepIndex(0);
      setAnimPlaying(true);
    }
  }, [animatedPath]);

  useEffect(() => {
    if (!animatedPath || animatedPath.length === 0 || !animPlaying) return;
    const timer = window.setInterval(() => {
      setAnimStepIndex((prev) => {
        if (prev + 1 >= animatedPath.length) {
          setAnimPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [animPlaying, animatedPath]);

  useEffect(() => {
    if (!animatedPath || animatedPath.length === 0) return;
    const activeStep = animatedPath[animStepIndex];
    if (!activeStep) return;
    const target = tree.persons.find((p) => p.id === activeStep.personId);
    if (target) {
      setCenter(target.x + 122, target.y + 52, { zoom: 1.05, duration: 500 });
    }
  }, [animStepIndex, animatedPath, setCenter, tree.persons]);

  const [pendingConnection, setPendingConnection] = useState<{
    sourceId: string;
    targetId: string;
  } | null>(null);
  const [selectedRelationType, setSelectedRelationType] =
    useState<UserRelationInput>('Pai');

  // Determine active focus person for automatic bloodline highlight & instant kinship card
  const activeFocusId = focusedSearchId ?? selectedPersonId;

  const bloodlineInfo = useMemo(() => {
    if (!activeFocusId) return null;
    const person = tree.persons.find((p) => p.id === activeFocusId);
    if (!person) return null;
    const pathInfo = findPathToRoot(tree, activeFocusId);
    const pathPersons = pathInfo.pathPersonIds
      .map((id) => tree.persons.find((p) => p.id === id))
      .filter((p): p is PersonNode => Boolean(p));
    const instant = getInstantPersonSummary(tree, activeFocusId, referencePersonId);
    return {
      person,
      ...pathInfo,
      pathPersons,
      instant,
    };
  }, [activeFocusId, referencePersonId, tree]);

  const focusOnPerson = useCallback(
    (person: PersonNode) => {
      setKinshipResultFilter(null);
      setFocusedSearchId(person.id);
      setSearchQuery(`@${person.firstName}`);
      setSearchOpen(false);
      onSelectPerson(person.id);
      setCenter(person.x + 122, person.y + 52, { zoom: 1.05, duration: 450 });
    },
    [onSelectPerson, setCenter]
  );

  const runKinshipSearch = useCallback(
    (raw: string) => {
      const res = searchByKinshipQuery(tree, raw, referencePersonId);
      if (res) {
        setFocusedSearchId(null);
        setKinshipResultFilter(res);
        setSearchQuery(raw);
        setSearchOpen(false);
        if (res.personIds.length > 0) {
          const first = tree.persons.find((p) => p.id === res.personIds[0]);
          if (first) {
            setCenter(first.x + 122, first.y + 52, { zoom: 0.9, duration: 450 });
          }
        }
        return true;
      }
      return false;
    },
    [referencePersonId, setCenter, tree]
  );

  // Center when AI highlights specific people
  useEffect(() => {
    if (aiHighlightIds.length > 0) {
      const target = tree.persons.find((p) => p.id === aiHighlightIds[0]);
      if (target) {
        setCenter(target.x + 122, target.y + 52, { zoom: 0.95, duration: 450 });
      }
    }
  }, [aiHighlightIds, setCenter, tree.persons]);

  const searchSuggestions = useMemo(() => {
    const clean = searchQuery.replace(/^@/, '').trim().toLowerCase();
    if (!clean) return tree.persons.slice(0, 6);
    return tree.persons
      .filter((p) => fullName(p).toLowerCase().includes(clean))
      .slice(0, 6);
  }, [searchQuery, tree.persons]);

  // Temporal & Living Visibility Filtering
  const visiblePersons = useMemo(() => {
    return tree.persons.filter((p) => {
      if (livingOnly && resolveLifeStatus(p) !== 'alive') {
        return false;
      }
      if (temporalActive) {
        const bYear = extractYearNumber(p.birthDate);
        if (bYear && bYear > temporalYear) {
          return false;
        }
      }
      return true;
    });
  }, [livingOnly, temporalActive, temporalYear, tree.persons]);

  const visiblePersonIdSet = useMemo(
    () => new Set(visiblePersons.map((p) => p.id)),
    [visiblePersons]
  );

  const nodes: PersonFlowNode[] = useMemo(() => {
    const hasAnim = Boolean(animatedPath && animatedPath.length > 0);
    const animStep = hasAnim ? animatedPath![animStepIndex] : null;
    const animTraversedIds = hasAnim
      ? new Set(animatedPath!.slice(0, animStepIndex + 1).map((s) => s.personId))
      : null;

    const hasKinshipFilter = !hasAnim && Boolean(kinshipResultFilter);
    const kinshipSet = kinshipResultFilter
      ? new Set(kinshipResultFilter.personIds)
      : null;

    const hasAi = !hasAnim && !hasKinshipFilter && aiHighlightIds.length > 0;
    const hasBloodline =
      !hasAnim && !hasKinshipFilter && !hasAi && Boolean(bloodlineInfo);

    return visiblePersons.map((person) => {
      let highlight: HighlightKind = 'none';
      if (hasAnim && animStep && animTraversedIds) {
        if (person.id === animStep.personId) {
          highlight = 'primary';
        } else if (animTraversedIds.has(person.id)) {
          highlight = 'path';
        } else {
          highlight = 'dimmed';
        }
      } else if (hasKinshipFilter && kinshipSet) {
        if (kinshipSet.has(person.id)) {
          highlight = person.id === kinshipResultFilter?.personIds[0] ? 'primary' : 'path';
        } else {
          highlight = 'dimmed';
        }
      } else if (hasAi) {
        if (aiHighlightIds.includes(person.id)) {
          highlight = person.id === aiHighlightIds[0] ? 'primary' : 'path';
        } else {
          highlight = 'dimmed';
        }
      } else if (hasBloodline && bloodlineInfo) {
        if (person.id === bloodlineInfo.person.id) {
          highlight = 'primary';
        } else if (bloodlineInfo.pathPersonIds.includes(person.id)) {
          highlight = 'path';
        } else if (bloodlineInfo.directFamilyIds.includes(person.id)) {
          highlight = 'family';
        } else {
          highlight = 'dimmed';
        }
      }

      return {
        id: person.id,
        type: 'person',
        position: { x: person.x, y: person.y },
        draggable: canEdit,
        data: {
          person,
          isRoot: person.id === tree.rootPersonId,
          isSelected: person.id === selectedPersonId,
          highlight,
          canEdit,
          onQuickAdd: (id: string) => onQuickCreateNode(id),
        },
      };
    });
  }, [
    aiHighlightIds,
    animStepIndex,
    animatedPath,
    bloodlineInfo,
    canEdit,
    kinshipResultFilter,
    onQuickCreateNode,
    selectedPersonId,
    tree.rootPersonId,
    visiblePersons,
  ]);

  const edges: RelationFlowEdge[] = useMemo(() => {
    const hasAnim = Boolean(animatedPath && animatedPath.length > 0);
    const animTraversedIds = hasAnim
      ? new Set(animatedPath!.slice(0, animStepIndex + 1).map((s) => s.personId))
      : null;

    const hasKinshipFilter = !hasAnim && Boolean(kinshipResultFilter);
    const kinshipSet = kinshipResultFilter
      ? new Set(kinshipResultFilter.personIds)
      : null;

    const hasAi = !hasAnim && !hasKinshipFilter && aiHighlightIds.length > 0;
    const aiSet = new Set(aiHighlightIds);
    const hasBloodline =
      !hasAnim && !hasKinshipFilter && !hasAi && Boolean(bloodlineInfo);

    return tree.relations
      .filter(
        (rel) =>
          visiblePersonIdSet.has(rel.sourceId) && visiblePersonIdSet.has(rel.targetId)
      )
      .map((rel) => {
        let highlighted = false;
        if (hasAnim && animTraversedIds) {
          highlighted =
            animTraversedIds.has(rel.sourceId) && animTraversedIds.has(rel.targetId);
        } else if (hasKinshipFilter && kinshipSet) {
          highlighted =
            kinshipSet.has(rel.sourceId) && kinshipSet.has(rel.targetId);
        } else if (hasAi) {
          highlighted = aiSet.has(rel.sourceId) && aiSet.has(rel.targetId);
        } else if (hasBloodline && bloodlineInfo) {
          highlighted = bloodlineInfo.pathRelationIds.includes(rel.id);
        }

        const dimmed =
          (hasAnim || hasKinshipFilter || hasAi || hasBloodline) && !highlighted;

        let sourceHandle = 's-bottom';
        let targetHandle = 't-top';
        if (
          rel.kind === 'spouse_of' ||
          layoutMode === 'horizontal' ||
          layoutMode === 'organic'
        ) {
          const src = tree.persons.find((p) => p.id === rel.sourceId);
          const tgt = tree.persons.find((p) => p.id === rel.targetId);
          if (src && tgt) {
            if (Math.abs(src.x - tgt.x) >= Math.abs(src.y - tgt.y)) {
              if (src.x <= tgt.x) {
                sourceHandle = 's-right';
                targetHandle = 't-left';
              } else {
                sourceHandle = 't-left';
                targetHandle = 's-right';
              }
            } else if (src.y > tgt.y) {
              sourceHandle = 't-top';
              targetHandle = 's-bottom';
            }
          }
        }

        return {
          id: rel.id,
          source: rel.sourceId,
          target: rel.targetId,
          sourceHandle,
          targetHandle,
          type: 'relation',
          animated: highlighted,
          data: {
            kind: rel.kind,
            label: rel.label,
            layoutMode,
            highlighted,
            dimmed,
            canEdit,
            onDeleteEdge: onDeleteRelation,
          },
        };
      });
  }, [
    aiHighlightIds,
    animStepIndex,
    animatedPath,
    bloodlineInfo,
    canEdit,
    kinshipResultFilter,
    layoutMode,
    onDeleteRelation,
    tree.persons,
    tree.relations,
    visiblePersonIdSet,
  ]);

  const handleNodesChange: OnNodesChange<PersonFlowNode> = useCallback(
    (changes) => {
      for (const ch of changes) {
        if (ch.type === 'position' && ch.position) {
          onMovePerson(
            ch.id,
            Math.round(ch.position.x),
            Math.round(ch.position.y),
            !ch.dragging
          );
        }
      }
    },
    [onMovePerson]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!canEdit || !conn.source || !conn.target || conn.source === conn.target) return;
      setPendingConnection({ sourceId: conn.source, targetId: conn.target });
      setSelectedRelationType('Pai');
    },
    [canEdit]
  );

  const handleConfirmConnection = () => {
    if (!pendingConnection) return;
    onAddRelation(
      pendingConnection.sourceId,
      pendingConnection.targetId,
      selectedRelationType
    );
    setPendingConnection(null);
  };

  const pendingSource = pendingConnection
    ? tree.persons.find((p) => p.id === pendingConnection.sourceId)
    : null;
  const pendingTarget = pendingConnection
    ? tree.persons.find((p) => p.id === pendingConnection.targetId)
    : null;

  const handleLayoutSelect = (mode: TreeLayoutMode) => {
    onChangeLayoutMode(mode);
    onApplyLayout(mode);
    window.setTimeout(() => fitView({ padding: 0.22, duration: 400 }), 80);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    if (runKinshipSearch(searchQuery)) return;
    if (searchSuggestions[0]) {
      focusOnPerson(searchSuggestions[0]);
    }
  };

  const reversedBloodline = bloodlineInfo
    ? [...bloodlineInfo.pathPersons].reverse()
    : [];

  return (
    <div className="relative h-full w-full bg-slate-50">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionMode={ConnectionMode.Loose}
        onNodesChange={handleNodesChange}
        onConnect={handleConnect}
        onNodeClick={(_, node) => {
          setKinshipResultFilter(null);
          setFocusedSearchId(null);
          onSelectPerson(node.id);
        }}
        onPaneClick={() => {
          onSelectPerson(null);
          setFocusedSearchId(null);
          setSearchOpen(false);
        }}
        onlyRenderVisibleElements={true}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        minZoom={0.05}
        maxZoom={3}
        translateExtent={[
          [-50000, -50000],
          [50000, 50000],
        ]}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.25} color="#cbd5e1" />
        <Controls position="bottom-left" showInteractive={false} className="!mb-16 sm:!mb-4" />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          className="hidden md:block !mb-4"
          nodeColor={(n) => {
            const d = n.data as PersonCardNodeData | undefined;
            if (d?.isRoot) return '#0f766e';
            if (d?.highlight === 'primary') return '#0d9488';
            return '#cbd5e1';
          }}
        />
      </ReactFlow>

      {/* Top Floating Workspace Controls */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col gap-2">
        <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
          {/* Left: Editable Root Anchor + Layout Switcher + Living/Temporal/Tools */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenRootModal}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-800 shadow-sm backdrop-blur-md hover:border-teal-700/40 transition-colors min-h-[38px]"
              title="Editar Raiz da Árvore"
            >
              <Crown className="h-3.5 w-3.5 text-teal-700 shrink-0" />
              <span className="text-slate-400">Raiz:</span>
              <span className="max-w-[140px] truncate font-semibold text-slate-900">
                {tree.rootLabel}
              </span>
            </button>

            {/* 4 Layout Style Modes */}
            <div
              role="group"
              aria-label="Estilo da árvore"
              className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur-md"
            >
              {(
                [
                  { id: 'vertical', label: 'Vertical', icon: GitBranch },
                  { id: 'horizontal', label: 'Horizontal', icon: Network },
                  { id: 'radial', label: 'Radial', icon: Orbit },
                  { id: 'organic', label: 'Orgânico', icon: Sparkles },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = layoutMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleLayoutSelect(id)}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => handleLayoutSelect(layoutMode)}
              className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-md hover:bg-slate-50 transition-colors min-h-[38px] whitespace-nowrap shrink-0"
              title="Organizar automaticamente"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
              Organizar
            </button>

            {/* Família Viva Mode Toggle (#15) */}
            <button
              type="button"
              onClick={() => setLivingOnly((v) => !v)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-sm backdrop-blur-md transition-colors min-h-[38px] whitespace-nowrap shrink-0 ${
                livingOnly
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50'
              }`}
              title="Mostrar apenas pessoas vivas"
            >
              <HeartPulse className="h-3.5 w-3.5" />
              <span>Família Viva</span>
            </button>

            {/* Árvore Temporal Toggle (#4) */}
            <button
              type="button"
              onClick={() => setTemporalActive((v) => !v)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium shadow-sm backdrop-blur-md transition-colors min-h-[38px] whitespace-nowrap shrink-0 ${
                temporalActive
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50'
              }`}
              title="Filtrar árvore por época histórica"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{temporalActive ? `Até ${temporalYear}` : 'Época'}</span>
            </button>

            {/* IA & Auditoria Tools Trigger */}
            <button
              type="button"
              onClick={() => onOpenTools('audit')}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-800 shadow-sm backdrop-blur-md hover:border-teal-700/40 hover:text-teal-800 transition-colors min-h-[38px] whitespace-nowrap shrink-0"
              title="Auditoria IA, Modo WhatsApp, Fotos e História"
            >
              <Wand2 className="h-3.5 w-3.5 text-teal-700" />
              <span>IA & Ferramentas</span>
            </button>
          </div>

          {/* Right: Smart Search (@Pessoa + Parentesco) + Add Member */}
          <div className="pointer-events-auto flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="relative flex-1 sm:w-72 sm:flex-none">
              <div className="flex items-center rounded-xl border border-slate-200 bg-white/95 px-3 shadow-sm backdrop-blur-md focus-within:border-teal-700 min-h-[38px]">
                <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                    if (!e.target.value.trim()) {
                      setFocusedSearchId(null);
                      setKinshipResultFilter(null);
                    }
                  }}
                  placeholder="@Maria, meus primos, descendentes..."
                  aria-label="Pesquisa inteligente e por parentesco"
                  className="w-full bg-transparent px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {(searchQuery || focusedSearchId || kinshipResultFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFocusedSearchId(null);
                      setKinshipResultFilter(null);
                      setSearchOpen(false);
                    }}
                    aria-label="Limpar pesquisa"
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {searchOpen && (
                <div className="absolute left-0 right-0 top-full mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg z-30">
                  <div className="px-3 py-1.5 text-[11px] font-medium text-slate-400 border-b border-slate-100">
                    Procurar pessoa ou parentesco
                  </div>
                  <div className="flex flex-wrap gap-1 border-b border-slate-100 px-2.5 py-2 bg-slate-50/70">
                    {KINSHIP_SEARCH_SHORTCUTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => runKinshipSearch(q)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-teal-700 hover:text-teal-800"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                  {searchSuggestions.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => focusOnPerson(p)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 transition-colors"
                    >
                      <span className="font-medium text-slate-900">
                        @{fullName(p)}
                      </span>
                      <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                        {p.city || p.occupation || ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            {canEdit && (
              <button
                type="button"
                onClick={() => onOpenAddModal(selectedPersonId)}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-teal-800 transition-colors min-h-[38px] whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Adicionar Pessoa
              </button>
            )}
          </div>
        </div>

        {/* Temporal Slider Bar (#4 Árvore Temporal) */}
        {temporalActive && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 self-start rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 shadow-sm backdrop-blur-md">
            <span className="text-xs font-semibold text-slate-800">
              Época: até <span className="font-mono-tabular text-teal-800">{temporalYear}</span>
            </span>
            <input
              type="range"
              min={yearBounds.min}
              max={yearBounds.max}
              value={temporalYear}
              onChange={(e) => setTemporalYear(Number(e.target.value))}
              className="w-44 sm:w-64 accent-teal-700"
              aria-label="Selecionar ano da árvore temporal"
            />
            <span className="text-[11px] font-mono-tabular text-slate-500">
              {visiblePersons.length}/{tree.persons.length} membros visíveis
            </span>
            <button
              type="button"
              onClick={() => {
                setTemporalYear(currentYear);
                setTemporalActive(false);
              }}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
            >
              Fechar
            </button>
          </div>
        )}
      </div>

      {/* Left Vertical Bloodline Stack (#1 Linha de sangue destacada) */}
      {!animatedPath && bloodlineInfo && reversedBloodline.length > 1 && (
        <div className="pointer-events-auto hidden md:flex flex-col gap-1 absolute left-3 bottom-16 z-20 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-md backdrop-blur-md max-w-[230px]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-800">
            Linha de sangue até à raiz
          </p>
          <div className="mt-1 flex flex-col items-start">
            {reversedBloodline.map((p, idx) => (
              <div key={p.id} className="flex flex-col items-start w-full">
                <button
                  type="button"
                  onClick={() => {
                    onSelectPerson(p.id);
                    setCenter(p.x + 122, p.y + 52, { zoom: 1.05, duration: 400 });
                  }}
                  className={`truncate w-full text-left rounded-lg px-2 py-1 text-xs transition-colors ${
                    idx === 0
                      ? 'bg-teal-50 font-semibold text-teal-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {fullName(p)}
                </button>
                {idx < reversedBloodline.length - 1 && (
                  <span className="pl-2 text-[11px] text-slate-400 leading-none py-0.5">
                    ↑
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* #17 Animated Kinship Path Overlay */}
      {animatedPath && animatedPath.length > 0 && (
        <div className="pointer-events-auto absolute bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-30 w-[94vw] max-w-2xl rounded-2xl border border-teal-700/30 bg-white/95 p-3.5 shadow-xl backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-teal-800">
              Percurso Genealógico Animado ({animStepIndex + 1}/{animatedPath.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAnimPlaying((p) => !p)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                {animPlaying ? (
                  <>
                    <Pause className="h-3 w-3" /> Pausa
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" /> Reproduzir
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnimStepIndex(0);
                  setAnimPlaying(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" /> Repetir
              </button>
              <button
                type="button"
                onClick={onStopAnimation}
                aria-label="Fechar animação"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
            {animatedPath.map((step, idx) => {
              const isCurrent = idx === animStepIndex;
              const isDone = idx < animStepIndex;
              return (
                <div key={`${step.personId}-${idx}`} className="flex items-center gap-1.5 shrink-0">
                  {idx > 0 && (
                    <span className="inline-flex items-center text-slate-400">
                      {step.direction === 'up' ? (
                        <ArrowUp className="h-3.5 w-3.5 text-teal-700" />
                      ) : step.direction === 'down' ? (
                        <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
                      ) : step.direction === 'spouse' ? (
                        <Heart className="h-3.5 w-3.5 text-amber-600" />
                      ) : (
                        <ArrowRight className="h-3.5 w-3.5" />
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAnimPlaying(false);
                      setAnimStepIndex(idx);
                    }}
                    className={`rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                      isCurrent
                        ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                        : isDone
                          ? 'border-teal-200 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <p className="text-[11px] font-semibold leading-tight">
                      {step.personName}
                    </p>
                    <p
                      className={`text-[10px] leading-tight ${
                        isCurrent ? 'text-teal-100' : 'text-slate-500'
                      }`}
                    >
                      {step.relationLabel}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* #2 Instant Kinship Card / Kinship Filter / AI Highlight Banner */}
      {!animatedPath && (bloodlineInfo || kinshipResultFilter || aiHighlightIds.length > 0) && (
        <div className="pointer-events-auto absolute bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl border border-teal-700/20 bg-white/95 px-4 py-2.5 text-xs shadow-md backdrop-blur-md max-w-[92vw]">
          {kinshipResultFilter ? (
            <div className="truncate text-slate-700">
              <span className="font-semibold text-teal-800">
                {kinshipResultFilter.title}:
              </span>{' '}
              {kinshipResultFilter.personIds.length > 0
                ? kinshipResultFilter.personIds
                    .map((id) => tree.persons.find((p) => p.id === id)?.firstName)
                    .filter(Boolean)
                    .join(', ')
                : 'Nenhum membro encontrado.'}
            </div>
          ) : aiHighlightIds.length > 0 ? (
            <div className="truncate text-slate-700">
              <span className="font-semibold text-teal-800">Destaque IA:</span>{' '}
              {aiHighlightIds
                .map((id) => tree.persons.find((p) => p.id === id)?.firstName)
                .filter(Boolean)
                .join(' → ')}
            </div>
          ) : bloodlineInfo ? (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-teal-800">
                  {bloodlineInfo.instant.kinshipTerm}
                </span>
                {bloodlineInfo.instant.lineageLines.length > 0 && (
                  <span className="text-slate-600 truncate">
                    · {bloodlineInfo.instant.lineageLines.join(' · ')}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                Caminho: {reversedBloodline.map((p) => p.firstName).join(' ↑ ')}
              </p>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setFocusedSearchId(null);
              setKinshipResultFilter(null);
              setSearchQuery('');
              onSelectPerson(null);
              onClearAiHighlight();
            }}
            className="shrink-0 font-medium text-slate-500 hover:text-slate-900"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Drag-to-Connect Relation Picker Modal */}
      {pendingConnection && pendingSource && pendingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Definir Ligação Familiar
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-semibold text-slate-900">
                {fullName(pendingSource)}
              </span>{' '}
              é o quê de{' '}
              <span className="font-semibold text-slate-900">
                {fullName(pendingTarget)}
              </span>
              ?
            </p>

            <div className="mt-4 grid grid-cols-3 gap-2">
              {RELATION_OPTIONS.map((rel) => {
                const active = selectedRelationType === rel;
                return (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => setSelectedRelationType(rel)}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors min-h-[40px] ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {rel}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConnection(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmConnection}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 min-h-[40px]"
              >
                <Plus className="h-3.5 w-3.5" />
                Criar Ligação
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function TreeCanvas(props: TreeCanvasProps) {
  return (
    <ReactFlowProvider>
      <TreeCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
