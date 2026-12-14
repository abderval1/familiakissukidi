import { useCallback, useEffect, useRef, useState } from 'react';
import { computeAutoLayout } from '../shared/layout.ts';
import { normalizeRelationInput } from '../shared/kinship.ts';
import {
  buildLocalAiChatReply,
  loadLocalTree,
  saveLocalTree,
} from '../shared/localTreeStore.ts';
import type {
  ChatMessage,
  FamilyRelation,
  FamilyTree,
  PersonNode,
  PresenceUser,
  TreeLayoutMode,
  TreeRole,
  UserRelationInput,
  WsClientMessage,
  WsServerMessage,
} from '../shared/types.ts';

function getStoredUserName(): { name: string; explicit: boolean } {
  try {
    const existing = localStorage.getItem('raizviva_user_name');
    const explicit = localStorage.getItem('raizviva_user_named') === '1';
    if (existing) return { name: existing, explicit };
    const generated = `Familiar ${Math.floor(100 + Math.random() * 899)}`;
    localStorage.setItem('raizviva_user_name', generated);
    return { name: generated, explicit: false };
  } catch {
    return { name: 'Visitante', explicit: false };
  }
}

export function useCollaborativeTree(treeId: string, roleOverride: TreeRole | null) {
  const [tree, setTree] = useState<FamilyTree | null>(null);
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const initialUser = getStoredUserName();
  const [userName, setUserNameState] = useState<string>(initialUser.name);
  const [hasExplicitName, setHasExplicitName] = useState<boolean>(initialUser.explicit);

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const tabIdRef = useRef<string>(
    `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  );
  const treeRef = useRef<FamilyTree | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const moveThrottleRef = useRef<number>(0);

  const effectiveRole: TreeRole = roleOverride ?? tree?.publicRole ?? 'editor';

  useEffect(() => {
    treeRef.current = tree;
    if (tree) {
      saveLocalTree(tree);
    }
  }, [tree]);

  const setUserName = useCallback((name: string) => {
    const clean = name.trim().slice(0, 32) || 'Visitante';
    setUserNameState(clean);
    setHasExplicitName(Boolean(name.trim()));
    try {
      localStorage.setItem('raizviva_user_name', clean);
      if (name.trim()) {
        localStorage.setItem('raizviva_user_named', '1');
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const broadcastLocalSnapshot = useCallback((nextTree: FamilyTree) => {
    saveLocalTree(nextTree);
    try {
      bcRef.current?.postMessage({
        senderTabId: tabIdRef.current,
        tree: nextTree,
      });
    } catch {
      // ignore BroadcastChannel failures
    }
  }, []);

  const commitTreeUpdate = useCallback(
    (updater: (prev: FamilyTree) => FamilyTree) => {
      setTree((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (next !== prev) {
          broadcastLocalSnapshot(next);
        }
        return next;
      });
    },
    [broadcastLocalSnapshot]
  );

  const sendWs = useCallback((msg: WsClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  // Load initial REST snapshot (with silent localStorage/seed fallback for static Vercel) + connect WebSocket & BroadcastChannel
  useEffect(() => {
    let cancelled = false;
    let everOpenedWs = false;
    let failedWsAttempts = 0;

    setLoading(true);
    setError(null);

    fetch(`/api/trees/${encodeURIComponent(treeId)}`)
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          throw new Error('static-fallback');
        }
        return (await res.json()) as FamilyTree;
      })
      .then((data) => {
        if (!cancelled) {
          saveLocalTree(data);
          setTree(data);
          setError(null);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          const localTree = loadLocalTree(treeId);
          setTree(localTree);
          setError(null);
          setLoading(false);
        }
      });

    // Cross-tab browser sync (works offline & on Vercel)
    try {
      const bc = new BroadcastChannel(`kissukidi_bc_${treeId}`);
      bcRef.current = bc;
      bc.onmessage = (ev: MessageEvent<{ senderTabId?: string; tree?: FamilyTree }>) => {
        if (cancelled) return;
        if (ev.data?.senderTabId === tabIdRef.current) return;
        if (ev.data?.tree && ev.data.tree.id === treeId) {
          setTree(ev.data.tree);
        }
      };
    } catch {
      bcRef.current = null;
    }

    const connectSocket = () => {
      if (cancelled) return;
      if (failedWsAttempts >= 2 && !everOpenedWs) return;

      let socket: WebSocket;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        socket = new WebSocket(wsUrl);
      } catch {
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => {
        if (cancelled) return;
        everOpenedWs = true;
        failedWsAttempts = 0;
        setConnected(true);
        socket.send(
          JSON.stringify({
            type: 'join',
            treeId,
            userName,
            role: roleOverride ?? 'editor',
          } satisfies WsClientMessage)
        );
      };

      socket.onmessage = (event) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data as string) as WsServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'tree:sync':
            setTree(msg.tree);
            setPresence(msg.presence);
            setLoading(false);
            break;
          case 'presence:update':
            setPresence(msg.presence);
            break;
          case 'person:upsert':
            setTree((prev) => {
              if (!prev) return prev;
              const exists = prev.persons.some((p) => p.id === msg.person.id);
              const persons = exists
                ? prev.persons.map((p) => (p.id === msg.person.id ? msg.person : p))
                : [...prev.persons, msg.person];
              return { ...prev, persons, updatedAt: Date.now() };
            });
            break;
          case 'person:move':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                persons: prev.persons.map((p) =>
                  p.id === msg.personId ? { ...p, x: msg.x, y: msg.y } : p
                ),
              };
            });
            break;
          case 'person:delete':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                persons: prev.persons.filter((p) => p.id !== msg.personId),
                relations: prev.relations.filter(
                  (r) => r.sourceId !== msg.personId && r.targetId !== msg.personId
                ),
                rootPersonId:
                  prev.rootPersonId === msg.personId
                    ? prev.persons.find((p) => p.id !== msg.personId)?.id ?? null
                    : prev.rootPersonId,
              };
            });
            break;
          case 'relation:add':
            setTree((prev) => {
              if (!prev) return prev;
              if (prev.relations.some((r) => r.id === msg.relation.id)) return prev;
              return { ...prev, relations: [...prev.relations, msg.relation] };
            });
            break;
          case 'relation:delete':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                relations: prev.relations.filter((r) => r.id !== msg.relationId),
              };
            });
            break;
          case 'tree:meta':
            setTree((prev) => (prev ? { ...prev, ...msg.patch } : prev));
            break;
          case 'layout:batch':
            setTree((prev) => {
              if (!prev) return prev;
              const map = new Map(msg.positions.map((pos) => [pos.id, pos]));
              return {
                ...prev,
                persons: prev.persons.map((p) => {
                  const pos = map.get(p.id);
                  return pos ? { ...p, x: pos.x, y: pos.y } : p;
                }),
              };
            });
            break;
          case 'chat:post':
            setTree((prev) => {
              if (!prev) return prev;
              if (prev.chatMessages.some((m) => m.id === msg.message.id)) return prev;
              return { ...prev, chatMessages: [...prev.chatMessages, msg.message] };
            });
            break;
          case 'chat:action_status':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                chatMessages: prev.chatMessages.map((m) =>
                  m.id === msg.messageId ? { ...m, actionStatus: msg.status } : m
                ),
              };
            });
            break;
          case 'error':
            setError(msg.message);
            break;
        }
      };

      socket.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        failedWsAttempts += 1;
        if (everOpenedWs || failedWsAttempts < 2) {
          reconnectTimerRef.current = window.setTimeout(connectSocket, 1500);
        }
      };
    };

    connectSocket();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, [treeId, userName, roleOverride]);

  const upsertPerson = useCallback(
    (person: PersonNode) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => {
        const exists = prev.persons.some((p) => p.id === person.id);
        const persons = exists
          ? prev.persons.map((p) => (p.id === person.id ? person : p))
          : [...prev.persons, person];
        return { ...prev, persons, updatedAt: Date.now() };
      });
      sendWs({ type: 'person:upsert', treeId, person });
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const createPersonWithRelation = useCallback(
    (
      newPerson: PersonNode,
      connectToId: string | null,
      relationType: UserRelationInput
    ) => {
      if (effectiveRole === 'viewer') return;
      const targetPerson =
        connectToId && tree ? tree.persons.find((p) => p.id === connectToId) : undefined;

      let newRelation: FamilyRelation | null = null;
      if (targetPerson && targetPerson.id !== newPerson.id) {
        const normalized = normalizeRelationInput(newPerson, targetPerson, relationType);
        newRelation = {
          id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          sourceId: normalized.sourceId,
          targetId: normalized.targetId,
          kind: normalized.kind,
          label: normalized.label,
        };
      }

      commitTreeUpdate((prev) => {
        const persons = [...prev.persons, newPerson];
        const relations = newRelation
          ? [...prev.relations, newRelation]
          : prev.relations;
        return { ...prev, persons, relations, updatedAt: Date.now() };
      });

      sendWs({ type: 'person:upsert', treeId, person: newPerson });
      if (newRelation) {
        sendWs({ type: 'relation:add', treeId, relation: newRelation });
      }
    },
    [commitTreeUpdate, effectiveRole, sendWs, tree, treeId]
  );

  const movePerson = useCallback(
    (personId: string, x: number, y: number, force = false) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) => (p.id === personId ? { ...p, x, y } : p)),
      }));
      const now = Date.now();
      if (force || now - moveThrottleRef.current > 55) {
        moveThrottleRef.current = now;
        sendWs({ type: 'person:move', treeId, personId, x, y });
      }
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const deletePerson = useCallback(
    (personId: string) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.filter((p) => p.id !== personId),
        relations: prev.relations.filter(
          (r) => r.sourceId !== personId && r.targetId !== personId
        ),
        rootPersonId:
          prev.rootPersonId === personId
            ? prev.persons.find((p) => p.id !== personId)?.id ?? null
            : prev.rootPersonId,
      }));
      sendWs({ type: 'person:delete', treeId, personId });
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const addRelation = useCallback(
    (fromId: string, toId: string, relationType: UserRelationInput) => {
      if (effectiveRole === 'viewer' || !tree || fromId === toId) return;
      const fromP = tree.persons.find((p) => p.id === fromId);
      const toP = tree.persons.find((p) => p.id === toId);
      if (!fromP || !toP) return;

      const normalized = normalizeRelationInput(fromP, toP, relationType);
      const relation: FamilyRelation = {
        id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sourceId: normalized.sourceId,
        targetId: normalized.targetId,
        kind: normalized.kind,
        label: normalized.label,
      };

      commitTreeUpdate((prev) => {
        const dup = prev.relations.some(
          (r) =>
            r.sourceId === relation.sourceId &&
            r.targetId === relation.targetId &&
            r.kind === relation.kind
        );
        if (dup) return prev;
        return { ...prev, relations: [...prev.relations, relation] };
      });
      sendWs({ type: 'relation:add', treeId, relation });
    },
    [commitTreeUpdate, effectiveRole, sendWs, tree, treeId]
  );

  const deleteRelation = useCallback(
    (relationId: string) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => ({
        ...prev,
        relations: prev.relations.filter((r) => r.id !== relationId),
      }));
      sendWs({ type: 'relation:delete', treeId, relationId });
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const updateTreeMeta = useCallback(
    (
      patch: Partial<
        Pick<FamilyTree, 'title' | 'rootLabel' | 'rootPersonId' | 'rootCreatedBy' | 'publicRole'>
      >
    ) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => ({ ...prev, ...patch }));
      sendWs({ type: 'tree:meta', treeId, patch });
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const applyLayout = useCallback(
    (mode: TreeLayoutMode) => {
      if (!tree) return;
      const positions = computeAutoLayout(tree, mode);
      const map = new Map(positions.map((pos) => [pos.id, pos]));
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) => {
          const pos = map.get(p.id);
          return pos ? { ...p, x: pos.x, y: pos.y } : p;
        }),
      }));
      if (effectiveRole !== 'viewer') {
        sendWs({ type: 'layout:batch', treeId, positions });
      }
    },
    [commitTreeUpdate, effectiveRole, sendWs, tree, treeId]
  );

  const sendChatMessage = useCallback(
    async (text: string, askAi: boolean) => {
      const clean = text.trim();
      if (!clean) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        senderName: userName,
        senderType: 'user',
        text: clean,
        timestamp: Date.now(),
      };

      commitTreeUpdate((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, userMsg],
      }));
      sendWs({ type: 'chat:post', treeId, message: userMsg });

      if (askAi) {
        setAiThinking(true);
        try {
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ treeId, message: clean, senderName: userName }),
          });
          const contentType = res.headers.get('content-type') || '';
          if (!res.ok || !contentType.includes('application/json')) {
            throw new Error('local-ai-fallback');
          }
          const data = (await res.json()) as { message?: ChatMessage; error?: string };
          if (!data.message) {
            throw new Error('local-ai-fallback');
          }
          const aiMsg = data.message;
          commitTreeUpdate((prev) => {
            if (prev.chatMessages.some((m) => m.id === aiMsg.id)) return prev;
            return { ...prev, chatMessages: [...prev.chatMessages, aiMsg] };
          });
        } catch {
          const snapshot = treeRef.current;
          if (snapshot) {
            const localReply = buildLocalAiChatReply(snapshot, clean);
            commitTreeUpdate((prev) => ({
              ...prev,
              chatMessages: [...prev.chatMessages, localReply],
            }));
          }
        } finally {
          setAiThinking(false);
        }
      }
    },
    [commitTreeUpdate, sendWs, treeId, userName]
  );

  const resolveProposedAction = useCallback(
    (messageId: string, accept: boolean) => {
      if (!tree || effectiveRole === 'viewer') return;
      const msg = tree.chatMessages.find((m) => m.id === messageId);
      if (!msg?.proposedAction) return;

      const status = accept ? 'accepted' : 'dismissed';
      commitTreeUpdate((prev) => ({
        ...prev,
        chatMessages: prev.chatMessages.map((m) =>
          m.id === messageId ? { ...m, actionStatus: status } : m
        ),
      }));
      sendWs({ type: 'chat:action_status', treeId, messageId, status });

      if (!accept) return;

      const idMap = new Map<string, string>();
      const anchor = tree.persons.find((p) => p.id === tree.rootPersonId) ?? tree.persons[0];
      const baseX = anchor ? anchor.x : 200;
      const baseY = anchor ? anchor.y + 180 : 200;

      const createdPersons: PersonNode[] = [];
      msg.proposedAction.newPersons.forEach((draft, idx) => {
        const realId = `p-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        idMap.set(draft.tempId, realId);
        const newPerson: PersonNode = {
          id: realId,
          firstName: draft.firstName,
          lastName: draft.lastName,
          gender: draft.gender,
          birthDate: draft.birthDate || '',
          deathDate: '',
          city: draft.city || '',
          country: draft.country || '',
          photoUrl: '',
          occupation: draft.occupation || '',
          notes: draft.notes || '',
          createdBy: userName,
          x: baseX + (idx - (msg.proposedAction!.newPersons.length - 1) / 2) * 260,
          y: baseY,
        };
        createdPersons.push(newPerson);
        upsertPerson(newPerson);
      });

      // Resolve relations after persons exist
      const allPersons = [...tree.persons, ...createdPersons];
      msg.proposedAction.newRelations.forEach((relDraft, idx) => {
        const srcId = idMap.get(relDraft.sourceIdOrTempId) ?? relDraft.sourceIdOrTempId;
        const tgtId = idMap.get(relDraft.targetIdOrTempId) ?? relDraft.targetIdOrTempId;
        const srcP = allPersons.find((p) => p.id === srcId);
        const tgtP = allPersons.find((p) => p.id === tgtId);
        if (!srcP || !tgtP) return;

        const norm = normalizeRelationInput(srcP, tgtP, relDraft.relationType);
        const rel: FamilyRelation = {
          id: `rel-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          sourceId: norm.sourceId,
          targetId: norm.targetId,
          kind: norm.kind,
          label: norm.label,
        };
        commitTreeUpdate((prev) => ({
          ...prev,
          relations: [...prev.relations, rel],
        }));
        sendWs({ type: 'relation:add', treeId, relation: rel });
      });
    },
    [commitTreeUpdate, effectiveRole, sendWs, tree, treeId, upsertPerson, userName]
  );

  return {
    tree,
    presence,
    connected,
    loading,
    error,
    aiThinking,
    userName,
    hasExplicitName,
    effectiveRole,
    setUserName,
    upsertPerson,
    createPersonWithRelation,
    movePerson,
    deletePerson,
    addRelation,
    deleteRelation,
    updateTreeMeta,
    applyLayout,
    sendChatMessage,
    resolveProposedAction,
  };
}
