import { useCallback, useEffect, useMemo, useState } from 'react';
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
  Crown,
  GitBranch,
  LayoutGrid,
  Network,
  Orbit,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { findPathToRoot, fullName } from '../shared/kinship.ts';
import type {
  FamilyTree,
  PersonNode,
  TreeLayoutMode,
  UserRelationInput,
} from '../shared/types.ts';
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

interface TreeCanvasProps {
  tree: FamilyTree;
  layoutMode: TreeLayoutMode;
  canEdit: boolean;
  selectedPersonId: string | null;
  aiHighlightIds: string[];
  onSelectPerson: (id: string | null) => void;
  onMovePerson: (personId: string, x: number, y: number, force?: boolean) => void;
  onAddRelation: (fromId: string, toId: string, relationType: UserRelationInput) => void;
  onDeleteRelation: (relationId: string) => void;
  onApplyLayout: (mode: TreeLayoutMode) => void;
  onChangeLayoutMode: (mode: TreeLayoutMode) => void;
  onOpenAddModal: (anchorPersonId: string | null) => void;
  onQuickCreateNode: (anchorPersonId: string) => void;
  onOpenRootModal: () => void;
  onClearAiHighlight: () => void;
}

function TreeCanvasInner({
  tree,
  layoutMode,
  canEdit,
  selectedPersonId,
  aiHighlightIds,
  onSelectPerson,
  onMovePerson,
  onAddRelation,
  onDeleteRelation,
  onApplyLayout,
  onChangeLayoutMode,
  onOpenAddModal,
  onQuickCreateNode,
  onOpenRootModal,
  onClearAiHighlight,
}: TreeCanvasProps) {
  const { setCenter, fitView } = useReactFlow();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusedSearchId, setFocusedSearchId] = useState<string | null>(null);
  const [pendingConnection, setPendingConnection] = useState<{
    sourceId: string;
    targetId: string;
  } | null>(null);
  const [selectedRelationType, setSelectedRelationType] =
    useState<UserRelationInput>('Pai');

  // Smart search path & highlight computation
  const searchFocusInfo = useMemo(() => {
    if (!focusedSearchId) return null;
    const person = tree.persons.find((p) => p.id === focusedSearchId);
    if (!person) return null;
    const pathInfo = findPathToRoot(tree, focusedSearchId);
    const pathPersonNames = pathInfo.pathPersonIds
      .map((id) => tree.persons.find((p) => p.id === id)?.firstName)
      .filter(Boolean);
    return {
      person,
      ...pathInfo,
      pathPersonNames,
    };
  }, [focusedSearchId, tree]);

  // Center viewport when smart search picks a person
  const focusOnPerson = useCallback(
    (person: PersonNode) => {
      setFocusedSearchId(person.id);
      setSearchQuery(`@${person.firstName}`);
      setSearchOpen(false);
      onSelectPerson(person.id);
      setCenter(person.x + 122, person.y + 52, { zoom: 1.05, duration: 450 });
    },
    [onSelectPerson, setCenter]
  );

  // Also center when AI highlights specific people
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

  const nodes: PersonFlowNode[] = useMemo(() => {
    const hasSearch = Boolean(searchFocusInfo);
    const hasAi = !hasSearch && aiHighlightIds.length > 0;

    return tree.persons.map((person) => {
      let highlight: HighlightKind = 'none';
      if (searchFocusInfo) {
        if (person.id === searchFocusInfo.person.id) {
          highlight = 'primary';
        } else if (searchFocusInfo.pathPersonIds.includes(person.id)) {
          highlight = 'path';
        } else if (searchFocusInfo.directFamilyIds.includes(person.id)) {
          highlight = 'family';
        } else {
          highlight = 'dimmed';
        }
      } else if (hasAi) {
        if (aiHighlightIds.includes(person.id)) {
          highlight = person.id === aiHighlightIds[0] ? 'primary' : 'path';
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
    canEdit,
    onQuickCreateNode,
    searchFocusInfo,
    selectedPersonId,
    tree.persons,
    tree.rootPersonId,
  ]);

  const edges: RelationFlowEdge[] = useMemo(() => {
    const hasSearch = Boolean(searchFocusInfo);
    const hasAi = !hasSearch && aiHighlightIds.length > 0;
    const aiSet = new Set(aiHighlightIds);

    return tree.relations.map((rel) => {
      const highlighted = searchFocusInfo
        ? searchFocusInfo.pathRelationIds.includes(rel.id)
        : hasAi && aiSet.has(rel.sourceId) && aiSet.has(rel.targetId);

      const dimmed = (hasSearch || hasAi) && !highlighted;

      // Determine smart handle positions depending on layout mode
      let sourceHandle = 's-bottom';
      let targetHandle = 't-top';
      if (rel.kind === 'spouse_of' || layoutMode === 'horizontal' || layoutMode === 'organic') {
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
  }, [aiHighlightIds, canEdit, layoutMode, onDeleteRelation, searchFocusInfo, tree.persons, tree.relations]);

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
        onNodeClick={(_, node) => onSelectPerson(node.id)}
        onPaneClick={() => {
          onSelectPerson(null);
          setSearchOpen(false);
        }}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        minZoom={0.2}
        maxZoom={2}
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
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Editable Root Anchor + Layout Switcher */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenRootModal}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-800 shadow-sm backdrop-blur-md hover:border-teal-700/40 transition-colors min-h-[40px]"
            title="Editar Raiz da Árvore"
          >
            <Crown className="h-3.5 w-3.5 text-teal-700 shrink-0" />
            <span className="text-slate-400">Raiz:</span>
            <span className="max-w-[160px] truncate font-semibold text-slate-900">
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
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[32px] ${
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
            className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-md hover:bg-slate-50 transition-colors min-h-[40px] whitespace-nowrap shrink-0"
            title="Organizar automaticamente"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
            Organizar
          </button>
        </div>

        {/* Center/Right: Smart @ Search + Add Member */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <div className="flex items-center rounded-xl border border-slate-200 bg-white/95 px-3 shadow-sm backdrop-blur-md focus-within:border-teal-700 min-h-[40px]">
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
                  }
                }}
                placeholder="Pesquisar @Maria..."
                aria-label="Pesquisa inteligente na árvore"
                className="w-full bg-transparent px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {(searchQuery || focusedSearchId) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFocusedSearchId(null);
                    setSearchOpen(false);
                  }}
                  aria-label="Limpar pesquisa"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {searchOpen && searchSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg z-30">
                <div className="px-3 py-1.5 text-[11px] font-medium text-slate-400 border-b border-slate-100">
                  Destacar pessoa e caminho até à raiz
                </div>
                {searchSuggestions.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => focusOnPerson(p)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 transition-colors"
                  >
                    <span className="font-medium text-slate-900">
                      @{p.firstName} {p.lastName}
                    </span>
                    <span className="text-[11px] text-slate-400 truncate max-w-[100px]">
                      {p.city || p.occupation || ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => onOpenAddModal(selectedPersonId)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white shadow-sm hover:bg-teal-800 transition-colors min-h-[40px] whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Adicionar Pessoa
            </button>
          )}
        </div>
      </div>

      {/* Active Smart Search / AI Highlight Summary Banner */}
      {(searchFocusInfo || aiHighlightIds.length > 0) && (
        <div className="pointer-events-auto absolute bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-xl border border-teal-700/20 bg-white/95 px-4 py-2 text-xs shadow-md backdrop-blur-md max-w-[92vw]">
          {searchFocusInfo ? (
            <div className="truncate text-slate-700">
              <span className="font-semibold text-teal-800">
                Caminho até à Raiz:
              </span>{' '}
              <span>{searchFocusInfo.pathPersonNames.join(' → ')}</span>
              <span className="text-slate-400">
                {' '}
                · {searchFocusInfo.directFamilyIds.length} familiares diretos
              </span>
            </div>
          ) : (
            <div className="truncate text-slate-700">
              <span className="font-semibold text-teal-800">Destaque IA:</span>{' '}
              {aiHighlightIds
                .map((id) => tree.persons.find((p) => p.id === id)?.firstName)
                .filter(Boolean)
                .join(' → ')}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setFocusedSearchId(null);
              setSearchQuery('');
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
                {pendingSource.firstName} {pendingSource.lastName}
              </span>{' '}
              é o quê de{' '}
              <span className="font-semibold text-slate-900">
                {pendingTarget.firstName} {pendingTarget.lastName}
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
