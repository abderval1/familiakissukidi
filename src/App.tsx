import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, MapPin, MessageSquare, Network, Share2, UserPlus } from 'lucide-react';
import { AddPersonModal } from './components/AddPersonModal.tsx';
import { FamilyChatPanel } from './components/FamilyChatPanel.tsx';
import { FamilyMapView } from './components/FamilyMapView.tsx';
import {
  GenealogyToolsModal,
  type GenealogyToolTab,
} from './components/GenealogyToolsModal.tsx';
import { LoginGateModal } from './components/LoginGateModal.tsx';
import { PersonInspectorDrawer } from './components/PersonInspectorDrawer.tsx';
import {
  NewTreeModal,
  RootEditModal,
  ShareModal,
} from './components/ShareAndRootModals.tsx';
import { TimelineView } from './components/TimelineView.tsx';
import { TreeCanvas } from './components/TreeCanvas.tsx';
import { useCollaborativeTree } from './hooks/useCollaborativeTree.ts';
import {
  createLocalTreeRecord,
  saveLocalTree,
} from './shared/localTreeStore.ts';
import { writeFullTreeToFirestore } from './shared/firestoreSync.ts';
import type {
  AnimatedPathStep,
  FamilyTree,
  PersonNode,
  TreeLayoutMode,
  TreeRole,
  UserRelationInput,
} from './shared/types.ts';

function readUrlParams(): {
  treeId: string;
  roleOverride: TreeRole | null;
  invitePersonId: string | null;
} {
  const params = new URLSearchParams(window.location.search);
  const treeId = params.get('tree')?.trim() || 'familia-kissukidi';
  const roleParam = params.get('role');
  const roleOverride: TreeRole | null =
    roleParam === 'viewer' || roleParam === 'editor' || roleParam === 'admin'
      ? roleParam
      : null;
  const invitePersonId = params.get('person')?.trim() || null;
  return { treeId, roleOverride, invitePersonId };
}

export default function App() {
  const initial = useMemo(() => readUrlParams(), []);
  const [treeId, setTreeId] = useState(initial.treeId);
  const [roleOverride, setRoleOverride] = useState<TreeRole | null>(initial.roleOverride);

  const {
    tree,
    presence,
    isOnline,
    syncingMessages,
    loading,
    error,
    aiThinking,
    userName,
    userPhone,
    hasExplicitName,
    isProfileRegistered,
    effectiveRole,
    setUserName,
    updateUserProfile,
    logoutProfile,
    pullMissedMessages,
    upsertPerson,
    createPersonWithRelation,
    addPersonComment,
    addPersonMedia,
    movePerson,
    deletePerson,
    addRelation,
    deleteRelation,
    updateTreeMeta,
    applyLayout,
    sendChatMessage,
    sendPrivateMessage,
    resolveProposedAction,
    importParsedBranch,
    replaceTreeSnapshot,
  } = useCollaborativeTree(treeId, roleOverride);

  const [activeView, setActiveView] = useState<'canvas' | 'timeline' | 'map'>('canvas');
  const [layoutMode, setLayoutMode] = useState<TreeLayoutMode>('vertical');
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [referencePersonId, setReferencePersonId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [addModalAnchorId, setAddModalAnchorId] = useState<string | null | undefined>(
    undefined
  );
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [rootModalOpen, setRootModalOpen] = useState(false);
  const [newTreeModalOpen, setNewTreeModalOpen] = useState(false);
  const [toolsModalTab, setToolsModalTab] = useState<GenealogyToolTab | null>(null);
  const [aiHighlightIds, setAiHighlightIds] = useState<string[]>([]);
  const [animatedPath, setAnimatedPath] = useState<AnimatedPathStep[] | null>(null);

  const appliedInviteRef = useRef(false);
  useEffect(() => {
    if (appliedInviteRef.current || !tree || !initial.invitePersonId) return;
    const found = tree.persons.find((p) => p.id === initial.invitePersonId);
    if (found) {
      appliedInviteRef.current = true;
      setSelectedPersonId(found.id);
      setReferencePersonId(found.id);
    }
  }, [initial.invitePersonId, tree]);

  const canEdit = effectiveRole === 'editor' || effectiveRole === 'admin';
  const canDelete = effectiveRole === 'editor' || effectiveRole === 'admin';

  const selectedPerson = useMemo(() => {
    if (!tree || !selectedPersonId) return null;
    return tree.persons.find((p) => p.id === selectedPersonId) ?? null;
  }, [selectedPersonId, tree]);

  const handleCreatePerson = useCallback(
    (
      newPerson: PersonNode,
      connectToId: string | null,
      relationType: UserRelationInput
    ) => {
      createPersonWithRelation(newPerson, connectToId, relationType);
      setSelectedPersonId(newPerson.id);
    },
    [createPersonWithRelation]
  );

  const handleQuickCreateNode = useCallback(
    (anchorPersonId: string) => {
      if (!tree || !canEdit) return;
      const anchor = tree.persons.find((p) => p.id === anchorPersonId);
      if (!anchor) return;

      const existingChildrenCount = tree.relations.filter(
        (r) => r.sourceId === anchor.id && r.kind === 'parent_of'
      ).length;
      const xOffset = (existingChildrenCount % 3 - 1) * 180;

      const draftPerson: PersonNode = {
        id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        firstName: 'Nova Pessoa',
        lastName: '',
        gender: 'M',
        birthDate: '',
        deathDate: '',
        city: anchor.city,
        country: anchor.country,
        photoUrl: '',
        occupation: '',
        notes: '',
        createdBy: userName,
        x: anchor.x + xOffset,
        y: anchor.y + 200,
      };

      createPersonWithRelation(draftPerson, anchor.id, 'Filho');
      setSelectedPersonId(draftPerson.id);
    },
    [canEdit, createPersonWithRelation, tree, userName]
  );

  const handleAttachPhotoToPersons = useCallback(
    (personIds: string[], photoDataUrl: string, title: string) => {
      if (!tree || !canEdit) return;
      for (const id of personIds) {
        addPersonMedia(id, {
          type: 'photo',
          title: title || 'Fotografia de família',
          url: photoDataUrl,
        });
        const existing = tree.persons.find((p) => p.id === id);
        if (existing && !existing.photoUrl) {
          upsertPerson({ ...existing, photoUrl: photoDataUrl });
        }
      }
    },
    [addPersonMedia, canEdit, tree, upsertPerson]
  );

  const handleCreateNewTree = useCallback(
    async (data: {
      title: string;
      rootLabel: string;
      founderFullName: string;
      createdBy: string;
    }) => {
      setUserName(data.createdBy);
      let createdTree: FamilyTree | null = null;
      try {
        const res = await fetch('/api/trees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          createdTree = (await res.json()) as FamilyTree;
          saveLocalTree(createdTree);
        }
      } catch {
        // Fallback handled below
      }

      if (!createdTree) {
        createdTree = createLocalTreeRecord(data);
      }

      await writeFullTreeToFirestore(createdTree);
      const createdId = createdTree.id;

      const nextUrl = `/?tree=${encodeURIComponent(createdId)}&role=admin`;
      window.history.pushState({}, '', nextUrl);
      setRoleOverride('admin');
      setTreeId(createdId);
      setSelectedPersonId(null);
      setReferencePersonId(null);
      setActiveView('canvas');
    },
    [setUserName]
  );

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-slate-200 bg-white px-4 sm:px-6 z-30">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="/"
          className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Família Kissukidi
        </a>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveView('canvas')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
              activeView === 'canvas'
                ? 'text-slate-900 border-b-2 border-teal-700'
                : 'hover:text-slate-900'
            }`}
          >
            Árvore
          </button>
          <button
            type="button"
            onClick={() => setActiveView('timeline')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
              activeView === 'timeline'
                ? 'text-slate-900 border-b-2 border-teal-700'
                : 'hover:text-slate-900'
            }`}
          >
            Timeline
          </button>
          <button
            type="button"
            onClick={() => setActiveView('map')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
              activeView === 'map'
                ? 'text-slate-900 border-b-2 border-teal-700'
                : 'hover:text-slate-900'
            }`}
          >
            Mapa
          </button>
          <button
            type="button"
            onClick={() => {
              setChatOpen((v) => !v);
              if (selectedPersonId) setSelectedPersonId(null);
            }}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
              chatOpen
                ? 'text-teal-800 border-b-2 border-teal-700'
                : 'hover:text-slate-900'
            }`}
          >
            Chat IA
          </button>
          <button
            type="button"
            onClick={() => setNewTreeModalOpen(true)}
            className="py-1 whitespace-nowrap shrink-0 hover:text-slate-900 transition-colors"
          >
            Nova Árvore
          </button>
        </nav>

        {/* Zone 3: Real-time Presence + 1 Primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          {presence.length > 0 && (
            <div
              className="hidden sm:flex items-center -space-x-1.5 cursor-pointer"
              onClick={() => {
                setChatOpen(true);
                setSelectedPersonId(null);
              }}
              title={`Online agora: ${presence.map((u) => u.name).join(', ')}`}
            >
              {presence.slice(0, 4).map((u) => (
                <span
                  key={u.clientId}
                  style={{ backgroundColor: u.color }}
                  className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold text-white"
                >
                  {u.name.charAt(0).toUpperCase()}
                </span>
              ))}
            </div>
          )}

          {effectiveRole === 'viewer' && (
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              Apenas leitura
            </span>
          )}

          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
          >
            <Share2 className="h-3.5 w-3.5" />
            Partilhar
          </button>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="relative flex-1 min-h-0 overflow-hidden">
        {loading && !tree ? (
          <div className="flex h-full w-full items-center justify-center">
            <div className="text-center">
              <p className="font-display text-lg font-medium text-slate-900">
                A carregar árvore genealógica...
              </p>
              <p className="mt-1 text-xs text-slate-500">
                A sincronizar membros e relações do grafo
              </p>
            </div>
          </div>
        ) : error && !tree ? (
          <div className="flex h-full w-full items-center justify-center p-6">
            <div className="max-w-sm rounded-2xl border border-red-200 bg-white p-6 text-center">
              <p className="text-sm font-semibold text-red-700">{error}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white"
              >
                Tentar novamente
              </button>
            </div>
          </div>
        ) : tree ? (
          <>
            {activeView === 'canvas' ? (
              <TreeCanvas
                tree={tree}
                layoutMode={layoutMode}
                canEdit={canEdit}
                selectedPersonId={selectedPersonId}
                referencePersonId={referencePersonId}
                aiHighlightIds={aiHighlightIds}
                animatedPath={animatedPath}
                onSelectPerson={(id) => {
                  setSelectedPersonId(id);
                  if (id && chatOpen) setChatOpen(false);
                }}
                onMovePerson={movePerson}
                onAddRelation={addRelation}
                onDeleteRelation={deleteRelation}
                onApplyLayout={applyLayout}
                onChangeLayoutMode={setLayoutMode}
                onOpenAddModal={(anchorId) => setAddModalAnchorId(anchorId)}
                onQuickCreateNode={handleQuickCreateNode}
                onOpenRootModal={() => setRootModalOpen(true)}
                onOpenTools={(tab) => setToolsModalTab(tab ?? 'audit')}
                onClearAiHighlight={() => setAiHighlightIds([])}
                onStopAnimation={() => setAnimatedPath(null)}
              />
            ) : activeView === 'timeline' ? (
              <TimelineView
                tree={tree}
                onSelectPerson={(id) => {
                  setSelectedPersonId(id);
                  setActiveView('canvas');
                }}
              />
            ) : (
              <FamilyMapView
                tree={tree}
                onSelectPerson={(id) => {
                  setSelectedPersonId(id);
                  setActiveView('canvas');
                }}
              />
            )}

            {/* Person Details Inspector Drawer / Bottom Sheet */}
            {selectedPerson && (
              <PersonInspectorDrawer
                tree={tree}
                person={selectedPerson}
                referencePersonId={referencePersonId}
                canEdit={canEdit}
                canDelete={canDelete}
                onClose={() => setSelectedPersonId(null)}
                onSave={upsertPerson}
                onDelete={deletePerson}
                onSetRoot={(personId) => {
                  const p = tree.persons.find((item) => item.id === personId);
                  updateTreeMeta({
                    rootPersonId: personId,
                    rootLabel: p
                      ? `${p.firstName} ${p.lastName}`.trim()
                      : tree.rootLabel,
                  });
                }}
                onSetReferencePerson={(id) => setReferencePersonId(id)}
                onQuickAddRelative={(personId) => setAddModalAnchorId(personId)}
                onSelectPerson={(id) => setSelectedPersonId(id)}
                onAddRelation={addRelation}
                onDeleteRelation={deleteRelation}
                onAddComment={addPersonComment}
                onAddMedia={addPersonMedia}
                onAnimatePath={(steps) => {
                  setAnimatedPath(steps);
                  setActiveView('canvas');
                  if (window.innerWidth < 640) {
                    setSelectedPersonId(null);
                  }
                }}
              />
            )}

            {/* WhatsApp-style Real-Time Public, Private & AI Chat */}
            {chatOpen && (
              <FamilyChatPanel
                tree={tree}
                userName={userName}
                userPhone={userPhone}
                presence={presence}
                isOnline={isOnline}
                syncingMessages={syncingMessages}
                aiThinking={aiThinking}
                canEdit={canEdit}
                onClose={() => setChatOpen(false)}
                onUpdateProfile={updateUserProfile}
                onPullOffline={pullMissedMessages}
                onSendMessage={sendChatMessage}
                onSendPrivateMessage={sendPrivateMessage}
                onResolveProposedAction={resolveProposedAction}
                onHighlightPersons={(ids) => {
                  setAiHighlightIds(ids);
                  setActiveView('canvas');
                  if (window.innerWidth < 640) {
                    setChatOpen(false);
                  }
                }}
                onAnimatePath={(steps) => {
                  setAnimatedPath(steps);
                  setActiveView('canvas');
                  if (window.innerWidth < 640) {
                    setChatOpen(false);
                  }
                }}
                onOpenWhatsAppImport={() => setToolsModalTab('whatsapp')}
              />
            )}

            {/* Genealogy Tools Modal (Audit, Discover, WhatsApp Import, Photo AI, Story) */}
            {toolsModalTab && (
              <GenealogyToolsModal
                tree={tree}
                initialTab={toolsModalTab}
                canEdit={canEdit}
                userName={userName}
                onClose={() => setToolsModalTab(null)}
                onSelectPerson={(id) => {
                  setSelectedPersonId(id);
                  setActiveView('canvas');
                  setToolsModalTab(null);
                }}
                onHighlightPersons={(ids) => {
                  setAiHighlightIds(ids);
                  setActiveView('canvas');
                  setToolsModalTab(null);
                }}
                onAddRelation={addRelation}
                onImportParsedBranch={importParsedBranch}
                onAttachPhotoToPersons={handleAttachPhotoToPersons}
              />
            )}

            {/* Add Person Modal */}
            {addModalAnchorId !== undefined && canEdit && (
              <AddPersonModal
                tree={tree}
                anchorPersonId={addModalAnchorId}
                defaultCreatorName={hasExplicitName ? userName : ''}
                onSaveCreatorName={setUserName}
                onClose={() => setAddModalAnchorId(undefined)}
                onCreate={handleCreatePerson}
              />
            )}

            {/* Share & Permissions Modal */}
            {shareModalOpen && (
              <ShareModal
                tree={tree}
                currentRole={effectiveRole}
                userName={userName}
                userPhone={userPhone}
                onUpdateProfile={updateUserProfile}
                onLogoutProfile={logoutProfile}
                onUpdatePublicRole={(role) => updateTreeMeta({ publicRole: role })}
                onImportTree={replaceTreeSnapshot}
                onClose={() => setShareModalOpen(false)}
              />
            )}

            {/* Root Editor Modal */}
            {rootModalOpen && (
              <RootEditModal
                tree={tree}
                canEdit={canEdit}
                onSave={(patch) => updateTreeMeta(patch)}
                onClose={() => setRootModalOpen(false)}
              />
            )}
          </>
        ) : null}

        {/* New Tree Modal */}
        {newTreeModalOpen && (
          <NewTreeModal
            defaultCreatorName={hasExplicitName ? userName : ''}
            onCreateTree={handleCreateNewTree}
            onClose={() => setNewTreeModalOpen(false)}
          />
        )}

        {/* Required Simple Name + Phone Login Gate */}
        {!isProfileRegistered && (
          <LoginGateModal
            treeTitle={tree?.title || 'Família Kissukidi'}
            initialName={hasExplicitName ? userName : ''}
            initialPhone={userPhone}
            onSubmit={(name, phone) => updateUserProfile(name, phone)}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Bar */}
      <nav
        aria-label="Navegação móvel"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 h-15 border-t border-slate-200 bg-white/95 backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => {
            setActiveView('canvas');
            setChatOpen(false);
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeView === 'canvas' && !chatOpen ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <Network className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">Árvore</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('timeline');
            setChatOpen(false);
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeView === 'timeline' && !chatOpen ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <Calendar className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">Timeline</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveView('map');
            setChatOpen(false);
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeView === 'map' && !chatOpen ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <MapPin className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">Mapa</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setChatOpen((v) => !v);
            setSelectedPersonId(null);
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            chatOpen ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <MessageSquare className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">Chat</span>
        </button>

        <button
          type="button"
          disabled={!canEdit}
          onClick={() => setAddModalAnchorId(selectedPersonId)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-700 disabled:opacity-40"
        >
          <UserPlus className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-medium">Adicionar</span>
        </button>
      </nav>
    </div>
  );
}
