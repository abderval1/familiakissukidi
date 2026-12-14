import { useCallback, useEffect, useRef, useState } from 'react';
import { computeAutoLayout } from '../shared/layout.ts';
import { normalizeRelationInput } from '../shared/kinship.ts';
import {
  buildLocalAiChatReply,
  loadLocalTree,
  loadOfflineOutbox,
  saveLocalTree,
  saveOfflineOutbox,
} from '../shared/localTreeStore.ts';
import type {
  ChatMessage,
  FamilyRelation,
  FamilyTree,
  MediaAttachment,
  PersonComment,
  PersonNode,
  PresenceUser,
  PrivateChatMessage,
  TreeLayoutMode,
  TreeRole,
  UserRelationInput,
  WsClientMessage,
  WsServerMessage,
} from '../shared/types.ts';

function getStoredUserProfile(): {
  name: string;
  phone: string;
  explicit: boolean;
} {
  try {
    const rawProfile = localStorage.getItem('kissukidi_user_profile_v1');
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile) as { name?: string; phone?: string };
      if (parsed.name?.trim()) {
        return {
          name: parsed.name.trim(),
          phone: parsed.phone?.trim() ?? '',
          explicit: true,
        };
      }
    }
    const existing = localStorage.getItem('raizviva_user_name');
    const explicit = localStorage.getItem('raizviva_user_named') === '1';
    if (existing) return { name: existing, phone: '', explicit };
    const generated = `Familiar ${Math.floor(100 + Math.random() * 899)}`;
    localStorage.setItem('raizviva_user_name', generated);
    return { name: generated, phone: '', explicit: false };
  } catch {
    return { name: 'Visitante', phone: '', explicit: false };
  }
}

export function useCollaborativeTree(treeId: string, roleOverride: TreeRole | null) {
  const [tree, setTree] = useState<FamilyTree | null>(null);
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncingMessages, setSyncingMessages] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);

  const initialUser = getStoredUserProfile();
  const [userName, setUserNameState] = useState<string>(initialUser.name);
  const [userPhone, setUserPhoneState] = useState<string>(initialUser.phone);
  const [hasExplicitName, setHasExplicitName] = useState<boolean>(initialUser.explicit);

  const userNameRef = useRef(userName);
  const userPhoneRef = useRef(userPhone);
  userNameRef.current = userName;
  userPhoneRef.current = userPhone;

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

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const sendWs = useCallback((msg: WsClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const updateUserProfile = useCallback(
    (name: string, phone?: string) => {
      const cleanName = name.trim().slice(0, 32) || 'Visitante';
      const cleanPhone =
        phone !== undefined ? phone.trim().slice(0, 24) : userPhoneRef.current;

      setUserNameState(cleanName);
      setUserPhoneState(cleanPhone);
      setHasExplicitName(Boolean(name.trim()));
      userNameRef.current = cleanName;
      userPhoneRef.current = cleanPhone;

      try {
        localStorage.setItem('raizviva_user_name', cleanName);
        if (name.trim()) {
          localStorage.setItem('raizviva_user_named', '1');
        }
        localStorage.setItem(
          'kissukidi_user_profile_v1',
          JSON.stringify({ name: cleanName, phone: cleanPhone })
        );
      } catch {
        // ignore storage failures
      }

      sendWs({
        type: 'profile:update',
        treeId,
        userName: cleanName,
        userPhone: cleanPhone,
      });
    },
    [sendWs, treeId]
  );

  const setUserName = useCallback(
    (name: string) => {
      updateUserProfile(name);
    },
    [updateUserProfile]
  );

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

  // Pull missed public & private messages + flush offline outbox ("puxar no off")
  const pullMissedMessages = useCallback(async () => {
    const current = treeRef.current;
    if (!current) return { pulledCount: 0, flushedCount: 0 };
    setSyncingMessages(true);
    let pulledCount = 0;
    let flushedCount = 0;

    try {
      // 1. Flush offline queued messages if WebSocket is open
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const outbox = loadOfflineOutbox();
        const remainingPub: typeof outbox.publicMessages = [];
        for (const item of outbox.publicMessages) {
          if (item.treeId === treeId) {
            const cleanMsg: ChatMessage = { ...item.message, pendingOffline: false };
            wsRef.current.send(
              JSON.stringify({
                type: 'chat:post',
                treeId,
                message: cleanMsg,
              } satisfies WsClientMessage)
            );
            flushedCount += 1;
          } else {
            remainingPub.push(item);
          }
        }

        const remainingPriv: typeof outbox.privateMessages = [];
        for (const item of outbox.privateMessages) {
          if (item.treeId === treeId) {
            const cleanPriv: PrivateChatMessage = {
              ...item.message,
              pendingOffline: false,
            };
            wsRef.current.send(
              JSON.stringify({
                type: 'chat:private',
                treeId,
                message: cleanPriv,
              } satisfies WsClientMessage)
            );
            flushedCount += 1;
          } else {
            remainingPriv.push(item);
          }
        }

        saveOfflineOutbox({
          publicMessages: remainingPub,
          privateMessages: remainingPriv,
        });

        if (flushedCount > 0) {
          commitTreeUpdate((prev) => ({
            ...prev,
            chatMessages: prev.chatMessages.map((m) =>
              m.pendingOffline ? { ...m, pendingOffline: false } : m
            ),
            privateMessages: (prev.privateMessages ?? []).map((m) =>
              m.pendingOffline ? { ...m, pendingOffline: false } : m
            ),
          }));
        }
      }

      // 2. Pull missed messages from server since last timestamp
      const lastPubTs = current.chatMessages.reduce(
        (acc, m) => Math.max(acc, m.timestamp),
        0
      );
      const lastPrivTs = (current.privateMessages ?? []).reduce(
        (acc, m) => Math.max(acc, m.timestamp),
        0
      );
      const since = Math.min(lastPubTs || 0, lastPrivTs || lastPubTs || 0);

      const res = await fetch(
        `/api/trees/${encodeURIComponent(treeId)}/messages?since=${since}`
      );
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as {
          chatMessages?: ChatMessage[];
          privateMessages?: PrivateChatMessage[];
        };
        const incomingPub = data.chatMessages ?? [];
        const incomingPriv = data.privateMessages ?? [];

        if (incomingPub.length > 0 || incomingPriv.length > 0) {
          commitTreeUpdate((prev) => {
            const existingPubIds = new Set(prev.chatMessages.map((m) => m.id));
            const newPub = incomingPub.filter((m) => !existingPubIds.has(m.id));

            const curPriv = prev.privateMessages ?? [];
            const existingPrivIds = new Set(curPriv.map((m) => m.id));
            const newPriv = incomingPriv.filter((m) => !existingPrivIds.has(m.id));

            pulledCount = newPub.length + newPriv.length;
            if (pulledCount === 0) return prev;

            return {
              ...prev,
              chatMessages: [...prev.chatMessages, ...newPub].sort(
                (a, b) => a.timestamp - b.timestamp
              ),
              privateMessages: [...curPriv, ...newPriv].sort(
                (a, b) => a.timestamp - b.timestamp
              ),
            };
          });
        }
      }
    } catch {
      // Offline mode: safely keep cached localStorage messages
    } finally {
      setSyncingMessages(false);
    }

    return { pulledCount, flushedCount };
  }, [commitTreeUpdate, treeId]);

  useEffect(() => {
    if (isOnline && connected) {
      void pullMissedMessages();
    }
  }, [connected, isOnline, pullMissedMessages]);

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
      bc.onmessage = (
        ev: MessageEvent<{ senderTabId?: string; tree?: FamilyTree }>
      ) => {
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
            userName: userNameRef.current,
            userPhone: userPhoneRef.current,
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
          case 'person:comment':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                persons: prev.persons.map((p) => {
                  if (p.id !== msg.personId) return p;
                  const list = p.comments ?? [];
                  if (list.some((c) => c.id === msg.comment.id)) return p;
                  return { ...p, comments: [...list, msg.comment] };
                }),
              };
            });
            break;
          case 'person:media':
            setTree((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                persons: prev.persons.map((p) => {
                  if (p.id !== msg.personId) return p;
                  const list = p.mediaItems ?? [];
                  if (list.some((m) => m.id === msg.media.id)) return p;
                  return { ...p, mediaItems: [...list, msg.media] };
                }),
              };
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
          case 'chat:private':
            setTree((prev) => {
              if (!prev) return prev;
              const list = prev.privateMessages ?? [];
              if (list.some((m) => m.id === msg.message.id)) return prev;
              return { ...prev, privateMessages: [...list, msg.message] };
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
  }, [treeId, roleOverride]);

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

  const addPersonComment = useCallback(
    (personId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const comment: PersonComment = {
        id: `cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        authorName: userNameRef.current,
        authorPhone: userPhoneRef.current || undefined,
        text: clean,
        timestamp: Date.now(),
      };
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) =>
          p.id === personId
            ? { ...p, comments: [...(p.comments ?? []), comment] }
            : p
        ),
        updatedAt: Date.now(),
      }));
      sendWs({ type: 'person:comment', treeId, personId, comment });
    },
    [commitTreeUpdate, sendWs, treeId]
  );

  const addPersonMedia = useCallback(
    (personId: string, media: Omit<MediaAttachment, 'id' | 'addedBy' | 'timestamp'>) => {
      if (effectiveRole === 'viewer') return;
      const item: MediaAttachment = {
        id: `med-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        ...media,
        addedBy: userNameRef.current,
        timestamp: Date.now(),
      };
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) =>
          p.id === personId
            ? { ...p, mediaItems: [...(p.mediaItems ?? []), item] }
            : p
        ),
        updatedAt: Date.now(),
      }));
      sendWs({ type: 'person:media', treeId, personId, media: item });
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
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
        Pick<
          FamilyTree,
          'title' | 'rootLabel' | 'rootPersonId' | 'rootCreatedBy' | 'publicRole'
        >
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

      const sentOverWs =
        isOnline &&
        wsRef.current !== null &&
        wsRef.current.readyState === WebSocket.OPEN;

      const userMsg: ChatMessage = {
        id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        senderName: userNameRef.current,
        senderPhone: userPhoneRef.current || undefined,
        senderType: 'user',
        text: clean,
        timestamp: Date.now(),
        pendingOffline: !sentOverWs && !isOnline,
      };

      commitTreeUpdate((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, userMsg],
      }));

      const dispatched = sendWs({ type: 'chat:post', treeId, message: userMsg });
      if (!dispatched && !isOnline) {
        const outbox = loadOfflineOutbox();
        outbox.publicMessages.push({ treeId, message: userMsg });
        saveOfflineOutbox(outbox);
      }

      if (askAi) {
        setAiThinking(true);
        try {
          const res = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              treeId,
              message: clean,
              senderName: userNameRef.current,
            }),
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
    [commitTreeUpdate, isOnline, sendWs, treeId]
  );

  const sendPrivateMessage = useCallback(
    (recipientName: string, recipientPhone: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;

      const msg: PrivateChatMessage = {
        id: `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        senderName: userNameRef.current,
        senderPhone: userPhoneRef.current || '',
        recipientName,
        recipientPhone,
        text: clean,
        timestamp: Date.now(),
        pendingOffline: !isOnline,
      };

      commitTreeUpdate((prev) => ({
        ...prev,
        privateMessages: [...(prev.privateMessages ?? []), msg],
      }));

      const dispatched = sendWs({ type: 'chat:private', treeId, message: msg });
      if (!dispatched && !isOnline) {
        const outbox = loadOfflineOutbox();
        outbox.privateMessages.push({ treeId, message: msg });
        saveOfflineOutbox(outbox);
      }
    },
    [commitTreeUpdate, isOnline, sendWs, treeId]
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
      const anchor =
        tree.persons.find((p) => p.id === tree.rootPersonId) ?? tree.persons[0];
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
          createdBy: userNameRef.current,
          x: baseX + (idx - (msg.proposedAction!.newPersons.length - 1) / 2) * 260,
          y: baseY,
        };
        createdPersons.push(newPerson);
        upsertPerson(newPerson);
      });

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
    [commitTreeUpdate, effectiveRole, sendWs, tree, treeId, upsertPerson]
  );

  const importParsedBranch = useCallback(
    (newPersons: PersonNode[], newRelations: FamilyRelation[]) => {
      if (effectiveRole === 'viewer') return;
      commitTreeUpdate((prev) => ({
        ...prev,
        persons: [...prev.persons, ...newPersons],
        relations: [...prev.relations, ...newRelations],
        updatedAt: Date.now(),
      }));
      newPersons.forEach((p) => sendWs({ type: 'person:upsert', treeId, person: p }));
      newRelations.forEach((r) => sendWs({ type: 'relation:add', treeId, relation: r }));
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const replaceTreeSnapshot = useCallback(
    (incoming: FamilyTree) => {
      if (effectiveRole === 'viewer') return;
      const normalized: FamilyTree = {
        ...incoming,
        id: treeId,
        updatedAt: Date.now(),
      };
      commitTreeUpdate(() => normalized);
      sendWs({
        type: 'tree:meta',
        treeId,
        patch: {
          title: normalized.title,
          rootLabel: normalized.rootLabel,
          rootPersonId: normalized.rootPersonId,
          rootCreatedBy: normalized.rootCreatedBy,
          publicRole: normalized.publicRole,
        },
      });
      normalized.persons.forEach((p) =>
        sendWs({ type: 'person:upsert', treeId, person: p })
      );
      normalized.relations.forEach((r) =>
        sendWs({ type: 'relation:add', treeId, relation: r })
      );
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  // Always include local user in effective online presence when WS isn't connected (e.g. Vercel static)
  const effectivePresence: PresenceUser[] =
    presence.length > 0
      ? presence
      : [
          {
            clientId: 'local-self',
            name: userName,
            phone: userPhone,
            color: '#0f766e',
            role: effectiveRole,
          },
        ];

  return {
    tree,
    presence: effectivePresence,
    connected,
    isOnline,
    syncingMessages,
    loading,
    error,
    aiThinking,
    userName,
    userPhone,
    hasExplicitName,
    effectiveRole,
    setUserName,
    updateUserProfile,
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
  };
}
