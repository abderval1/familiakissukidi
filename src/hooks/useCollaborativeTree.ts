import { useCallback, useEffect, useRef, useState } from 'react';
import { computeAutoLayout } from '../shared/layout.ts';
import { normalizeRelationInput } from '../shared/kinship.ts';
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

function getStoredUserName(): string {
  try {
    const existing = localStorage.getItem('raizviva_user_name');
    if (existing) return existing;
    const generated = `Familiar ${Math.floor(100 + Math.random() * 899)}`;
    localStorage.setItem('raizviva_user_name', generated);
    return generated;
  } catch {
    return 'Visitante';
  }
}

export function useCollaborativeTree(treeId: string, roleOverride: TreeRole | null) {
  const [tree, setTree] = useState<FamilyTree | null>(null);
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [userName, setUserNameState] = useState<string>(getStoredUserName);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const moveThrottleRef = useRef<number>(0);

  const effectiveRole: TreeRole = roleOverride ?? tree?.publicRole ?? 'editor';

  const setUserName = useCallback((name: string) => {
    const clean = name.trim().slice(0, 32) || 'Visitante';
    setUserNameState(clean);
    try {
      localStorage.setItem('raizviva_user_name', clean);
    } catch {
      // ignore storage failure
    }
  }, []);

  const sendWs = useCallback((msg: WsClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  // Load initial REST snapshot + connect WebSocket
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/trees/${encodeURIComponent(treeId)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Falha ao carregar a árvore genealógica.');
        return res.json() as Promise<FamilyTree>;
      })
      .then((data) => {
        if (!cancelled) {
          setTree(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro de ligação.');
          setLoading(false);
        }
      });

    const connectSocket = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (cancelled) return;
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
        reconnectTimerRef.current = window.setTimeout(connectSocket, 1500);
      };
    };

    connectSocket();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [treeId, userName, roleOverride]);

  const upsertPerson = useCallback(
    (person: PersonNode) => {
      if (effectiveRole === 'viewer') return;
      setTree((prev) => {
        if (!prev) return prev;
        const exists = prev.persons.some((p) => p.id === person.id);
        const persons = exists
          ? prev.persons.map((p) => (p.id === person.id ? person : p))
          : [...prev.persons, person];
        return { ...prev, persons, updatedAt: Date.now() };
      });
      sendWs({ type: 'person:upsert', treeId, person });
    },
    [effectiveRole, sendWs, treeId]
  );

  const movePerson = useCallback(
    (personId: string, x: number, y: number, force = false) => {
      if (effectiveRole === 'viewer') return;
      setTree((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          persons: prev.persons.map((p) => (p.id === personId ? { ...p, x, y } : p)),
        };
      });
      const now = Date.now();
      if (force || now - moveThrottleRef.current > 55) {
        moveThrottleRef.current = now;
        sendWs({ type: 'person:move', treeId, personId, x, y });
      }
    },
    [effectiveRole, sendWs, treeId]
  );

  const deletePerson = useCallback(
    (personId: string) => {
      if (effectiveRole === 'viewer') return;
      setTree((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          persons: prev.persons.filter((p) => p.id !== personId),
          relations: prev.relations.filter(
            (r) => r.sourceId !== personId && r.targetId !== personId
          ),
          rootPersonId:
            prev.rootPersonId === personId
              ? prev.persons.find((p) => p.id !== personId)?.id ?? null
              : prev.rootPersonId,
        };
      });
      sendWs({ type: 'person:delete', treeId, personId });
    },
    [effectiveRole, sendWs, treeId]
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

      setTree((prev) => {
        if (!prev) return prev;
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
    [effectiveRole, sendWs, tree, treeId]
  );

  const deleteRelation = useCallback(
    (relationId: string) => {
      if (effectiveRole === 'viewer') return;
      setTree((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          relations: prev.relations.filter((r) => r.id !== relationId),
        };
      });
      sendWs({ type: 'relation:delete', treeId, relationId });
    },
    [effectiveRole, sendWs, treeId]
  );

  const updateTreeMeta = useCallback(
    (patch: Partial<Pick<FamilyTree, 'title' | 'rootLabel' | 'rootPersonId' | 'publicRole'>>) => {
      if (effectiveRole === 'viewer') return;
      setTree((prev) => (prev ? { ...prev, ...patch } : prev));
      sendWs({ type: 'tree:meta', treeId, patch });
    },
    [effectiveRole, sendWs, treeId]
  );

  const applyLayout = useCallback(
    (mode: TreeLayoutMode) => {
      if (!tree) return;
      const positions = computeAutoLayout(tree, mode);
      const map = new Map(positions.map((pos) => [pos.id, pos]));
      setTree((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          persons: prev.persons.map((p) => {
            const pos = map.get(p.id);
            return pos ? { ...p, x: pos.x, y: pos.y } : p;
          }),
        };
      });
      if (effectiveRole !== 'viewer') {
        sendWs({ type: 'layout:batch', treeId, positions });
      }
    },
    [effectiveRole, sendWs, tree, treeId]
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

      setTree((prev) =>
        prev ? { ...prev, chatMessages: [...prev.chatMessages, userMsg] } : prev
      );
      sendWs({ type: 'chat:post', treeId, message: userMsg });

      if (askAi) {
        setAiThinking(true);
        try {
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ treeId, message: clean, senderName: userName }),
          });
          const data = (await res.json()) as { message?: ChatMessage; error?: string };
          if (!res.ok) {
            throw new Error(data.error || 'Erro ao consultar assistente IA.');
          }
          if (data.message) {
            setTree((prev) => {
              if (!prev) return prev;
              if (prev.chatMessages.some((m) => m.id === data.message!.id)) return prev;
              return { ...prev, chatMessages: [...prev.chatMessages, data.message!] };
            });
          }
        } catch (err: unknown) {
          const errMsg: ChatMessage = {
            id: `err-${Date.now().toString(36)}`,
            senderName: 'Assistente Genealógico',
            senderType: 'ai',
            text:
              err instanceof Error
                ? `Não foi possível processar o pedido de IA: ${err.message}`
                : 'Erro ao contactar o assistente IA.',
            timestamp: Date.now(),
          };
          setTree((prev) =>
            prev ? { ...prev, chatMessages: [...prev.chatMessages, errMsg] } : prev
          );
        } finally {
          setAiThinking(false);
        }
      }
    },
    [sendWs, treeId, userName]
  );

  const resolveProposedAction = useCallback(
    (messageId: string, accept: boolean) => {
      if (!tree || effectiveRole === 'viewer') return;
      const msg = tree.chatMessages.find((m) => m.id === messageId);
      if (!msg?.proposedAction) return;

      const status = accept ? 'accepted' : 'dismissed';
      setTree((prev) =>
        prev
          ? {
              ...prev,
              chatMessages: prev.chatMessages.map((m) =>
                m.id === messageId ? { ...m, actionStatus: status } : m
              ),
            }
          : prev
      );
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
        setTree((prev) => {
          if (!prev) return prev;
          return { ...prev, relations: [...prev.relations, rel] };
        });
        sendWs({ type: 'relation:add', treeId, relation: rel });
      });
    },
    [effectiveRole, sendWs, tree, treeId, upsertPerson]
  );

  return {
    tree,
    presence,
    connected,
    loading,
    error,
    aiThinking,
    userName,
    effectiveRole,
    setUserName,
    upsertPerson,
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
