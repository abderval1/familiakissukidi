import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  addRelationInFirestore,
  batchLayoutInFirestore,
  deletePersonInFirestore,
  deleteRelationInFirestore,
  fetchMissedMessagesFromFirestore,
  movePersonInFirestore,
  postChatMessageInFirestore,
  postPrivateMessageInFirestore,
  removePresenceInFirestore,
  replaceTreeInFirestore,
  updateChatActionStatusInFirestore,
  updatePersonCommentsInFirestore,
  updatePersonMediaInFirestore,
  updateTreeMetaInFirestore,
  upsertPersonInFirestore,
  upsertPresenceInFirestore,
  writeFullTreeToFirestore,
  type TreeMetaPayload,
} from '../shared/firestoreSync.ts';
import { computeAutoLayout } from '../shared/layout.ts';
import { normalizeRelationInput } from '../shared/kinship.ts';
import {
  buildLocalAiChatReply,
  loadLocalTree,
  loadOfflineOutbox,
  saveLocalTree,
  saveOfflineOutbox,
} from '../shared/localTreeStore.ts';
import { createSeedFamilyTree } from '../shared/seedTree.ts';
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

const CLIENT_COLORS = [
  '#0f766e',
  '#b45309',
  '#1d4ed8',
  '#be185d',
  '#4338ca',
  '#047857',
  '#c2410c',
];

function getOrCreateClientId(): string {
  try {
    const existing = sessionStorage.getItem('kissukidi_client_id');
    if (existing) return existing;
    const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    sessionStorage.setItem('kissukidi_client_id', id);
    return id;
  } catch {
    return `c-${Date.now().toString(36)}`;
  }
}

function getStoredUserProfile(): {
  name: string;
  phone: string;
  explicit: boolean;
  loggedIn: boolean;
} {
  try {
    const loggedInFlag = localStorage.getItem('kissukidi_logged_in_v1') === '1';
    const rawProfile = localStorage.getItem('kissukidi_user_profile_v1');
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile) as { name?: string; phone?: string };
      const cleanName = parsed.name?.trim() ?? '';
      const cleanPhone = parsed.phone?.trim() ?? '';
      if (cleanName) {
        return {
          name: cleanName,
          phone: cleanPhone,
          explicit: true,
          loggedIn: loggedInFlag && Boolean(cleanName && cleanPhone),
        };
      }
    }
    const existing = localStorage.getItem('raizviva_user_name');
    const explicit = localStorage.getItem('raizviva_user_named') === '1';
    if (existing) {
      return { name: existing, phone: '', explicit, loggedIn: false };
    }
    const generated = `Familiar ${Math.floor(100 + Math.random() * 899)}`;
    localStorage.setItem('raizviva_user_name', generated);
    return { name: generated, phone: '', explicit: false, loggedIn: false };
  } catch {
    return { name: 'Visitante', phone: '', explicit: false, loggedIn: false };
  }
}

export function useCollaborativeTree(treeId: string, roleOverride: TreeRole | null) {
  const [tree, setTree] = useState<FamilyTree | null>(() => loadLocalTree(treeId));
  const [wsPresence, setWsPresence] = useState<PresenceUser[]>([]);
  const [fsPresence, setFsPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncingMessages, setSyncingMessages] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiThinking, setAiThinking] = useState(false);

  const initialUser = getStoredUserProfile();
  const [userName, setUserNameState] = useState<string>(initialUser.name);
  const [userPhone, setUserPhoneState] = useState<string>(initialUser.phone);
  const [hasExplicitName, setHasExplicitName] = useState<boolean>(initialUser.explicit);
  const [isProfileRegistered, setIsProfileRegistered] = useState<boolean>(
    initialUser.loggedIn
  );

  const userNameRef = useRef(userName);
  const userPhoneRef = useRef(userPhone);
  const isProfileRegisteredRef = useRef(isProfileRegistered);
  userNameRef.current = userName;
  userPhoneRef.current = userPhone;
  isProfileRegisteredRef.current = isProfileRegistered;

  const clientIdRef = useRef<string>(getOrCreateClientId());
  const clientColorRef = useRef<string>(
    CLIENT_COLORS[
      Math.abs(
        clientIdRef.current
          .split('')
          .reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
      ) % CLIENT_COLORS.length
    ]
  );

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const tabIdRef = useRef<string>(
    `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  );
  const treeRef = useRef<FamilyTree | null>(tree);
  const reconnectTimerRef = useRef<number | null>(null);
  const seededTreesRef = useRef<Set<string>>(new Set());
  const firestoreActiveRef = useRef<boolean>(false);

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

  const updateUserProfile = useCallback(
    (name: string, phone?: string) => {
      const cleanName = name.trim().slice(0, 60) || 'Visitante';
      const cleanPhone =
        phone !== undefined ? phone.trim().slice(0, 24) : userPhoneRef.current;

      const isRegisteredNow = Boolean(name.trim() && cleanPhone);

      setUserNameState(cleanName);
      setUserPhoneState(cleanPhone);
      setHasExplicitName(Boolean(name.trim()));
      setIsProfileRegistered(isRegisteredNow);
      userNameRef.current = cleanName;
      userPhoneRef.current = cleanPhone;
      isProfileRegisteredRef.current = isRegisteredNow;

      try {
        localStorage.setItem('raizviva_user_name', cleanName);
        if (name.trim()) {
          localStorage.setItem('raizviva_user_named', '1');
        }
        localStorage.setItem(
          'kissukidi_user_profile_v1',
          JSON.stringify({ name: cleanName, phone: cleanPhone })
        );
        if (isRegisteredNow) {
          localStorage.setItem('kissukidi_logged_in_v1', '1');
        }
      } catch {
        // ignore storage failures
      }

      sendWs({
        type: 'profile:update',
        treeId,
        userName: cleanName,
        userPhone: cleanPhone,
      });

      if (firestoreActiveRef.current && isRegisteredNow) {
        void upsertPresenceInFirestore(treeId, {
          clientId: clientIdRef.current,
          name: cleanName,
          phone: cleanPhone,
          color: clientColorRef.current,
          role: roleOverride ?? treeRef.current?.publicRole ?? 'editor',
        });
      }
    },
    [roleOverride, sendWs, treeId]
  );

  const logoutProfile = useCallback(() => {
    setIsProfileRegistered(false);
    isProfileRegisteredRef.current = false;
    try {
      localStorage.removeItem('kissukidi_logged_in_v1');
    } catch {
      // ignore storage failures
    }
    void removePresenceInFirestore(treeId, clientIdRef.current);
  }, [treeId]);

  const setUserName = useCallback(
    (name: string) => {
      updateUserProfile(name);
    },
    [updateUserProfile]
  );

  // Pull missed public & private messages + flush offline outbox ("puxar no off")
  const pullMissedMessages = useCallback(async () => {
    const current = treeRef.current;
    if (!current) return { pulledCount: 0, flushedCount: 0 };
    setSyncingMessages(true);
    let pulledCount = 0;
    let flushedCount = 0;

    try {
      const outbox = loadOfflineOutbox();
      const remainingPub: typeof outbox.publicMessages = [];
      for (const item of outbox.publicMessages) {
        if (item.treeId === treeId) {
          const cleanMsg: ChatMessage = { ...item.message, pendingOffline: false };
          await postChatMessageInFirestore(treeId, cleanMsg);
          sendWs({ type: 'chat:post', treeId, message: cleanMsg });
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
          await postPrivateMessageInFirestore(treeId, cleanPriv);
          sendWs({ type: 'chat:private', treeId, message: cleanPriv });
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

      // Pull from Firestore
      const fsData = await fetchMissedMessagesFromFirestore(treeId);
      let incomingPub = fsData.chatMessages;
      let incomingPriv = fsData.privateMessages;

      // Also check Express endpoint if running in dev
      if (incomingPub.length === 0 && incomingPriv.length === 0) {
        try {
          const lastTs = current.chatMessages.reduce(
            (acc, m) => Math.max(acc, m.timestamp),
            0
          );
          const res = await fetch(
            `/api/trees/${encodeURIComponent(treeId)}/messages?since=${lastTs}`
          );
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const apiData = (await res.json()) as {
              chatMessages?: ChatMessage[];
              privateMessages?: PrivateChatMessage[];
            };
            incomingPub = apiData.chatMessages ?? [];
            incomingPriv = apiData.privateMessages ?? [];
          }
        } catch {
          // ignore static environment 404
        }
      }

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
    } catch {
      // Offline mode safely retains local cache
    } finally {
      setSyncingMessages(false);
    }

    return { pulledCount, flushedCount };
  }, [commitTreeUpdate, sendWs, treeId]);

  useEffect(() => {
    if (isOnline) {
      void pullMissedMessages();
    }
  }, [isOnline, pullMissedMessages]);

  // Firestore Real-Time Sync (works identically on Dev, Shared URL, PC, Mobile & Vercel!)
  useEffect(() => {
    let cancelled = false;
    firestoreActiveRef.current = false;

    const initialLocal = loadLocalTree(treeId);
    setTree(initialLocal);
    setLoading(false);
    setError(null);

    const pendingEmptyRef = {
      persons: false,
      relations: false,
      chat: false,
      priv: false,
    };

    const treeDocRef = doc(db, 'trees', treeId);
    const unsubMeta = onSnapshot(
      treeDocRef,
      (snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          if (!seededTreesRef.current.has(treeId)) {
            seededTreesRef.current.add(treeId);
            void (async () => {
              let initialTree: FamilyTree = createSeedFamilyTree(treeId);
              try {
                const res = await fetch(`/api/trees/${encodeURIComponent(treeId)}`);
                const ct = res.headers.get('content-type') || '';
                if (res.ok && ct.includes('application/json')) {
                  initialTree = (await res.json()) as FamilyTree;
                }
              } catch {
                // On Vercel static, use synced seedTree
              }
              await writeFullTreeToFirestore(initialTree);
            })();
          }
          return;
        }

        const wasActive = firestoreActiveRef.current;
        firestoreActiveRef.current = true;
        const meta = snap.data() as TreeMetaPayload;
        setTree((prev) => {
          const base = prev ?? createSeedFamilyTree(treeId);
          return {
            ...base,
            id: meta.id || treeId,
            title: meta.title,
            rootLabel: meta.rootLabel,
            rootPersonId: meta.rootPersonId ?? null,
            rootCreatedBy: meta.rootCreatedBy,
            publicRole: meta.publicRole,
            updatedAt: meta.updatedAt,
            ...(pendingEmptyRef.persons ? { persons: [] } : {}),
            ...(pendingEmptyRef.relations ? { relations: [] } : {}),
            ...(pendingEmptyRef.chat ? { chatMessages: [] } : {}),
            ...(pendingEmptyRef.priv ? { privateMessages: [] } : {}),
          };
        });

        if (!wasActive && isProfileRegisteredRef.current) {
          void upsertPresenceInFirestore(treeId, {
            clientId: clientIdRef.current,
            name: userNameRef.current,
            phone: userPhoneRef.current,
            color: clientColorRef.current,
            role: roleOverride ?? meta.publicRole ?? 'editor',
          });
        }
      },
      (err) => {
        if (err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.GET, `trees/${treeId}`);
        }
      }
    );

    const personsQuery = query(
      collection(db, 'trees', treeId, 'persons'),
      limit(300)
    );
    const unsubPersons = onSnapshot(
      personsQuery,
      (snap) => {
        if (cancelled) return;
        if (!firestoreActiveRef.current && snap.empty) {
          pendingEmptyRef.persons = true;
          return;
        }
        pendingEmptyRef.persons = false;
        const persons = snap.docs.map((d) => d.data() as PersonNode);
        setTree((prev) => {
          const base = prev ?? createSeedFamilyTree(treeId);
          return { ...base, persons, updatedAt: Date.now() };
        });
      },
      (err) => {
        if (err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, `trees/${treeId}/persons`);
        }
      }
    );

    const relationsQuery = query(
      collection(db, 'trees', treeId, 'relations'),
      limit(600)
    );
    const unsubRelations = onSnapshot(
      relationsQuery,
      (snap) => {
        if (cancelled) return;
        if (!firestoreActiveRef.current && snap.empty) {
          pendingEmptyRef.relations = true;
          return;
        }
        pendingEmptyRef.relations = false;
        const relations = snap.docs.map((d) => d.data() as FamilyRelation);
        setTree((prev) => {
          const base = prev ?? createSeedFamilyTree(treeId);
          return { ...base, relations };
        });
      },
      (err) => {
        if (err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, `trees/${treeId}/relations`);
        }
      }
    );

    const chatQuery = query(
      collection(db, 'trees', treeId, 'chatMessages'),
      orderBy('timestamp', 'asc'),
      limit(150)
    );
    const unsubChat = onSnapshot(
      chatQuery,
      (snap) => {
        if (cancelled) return;
        if (!firestoreActiveRef.current && snap.empty) {
          pendingEmptyRef.chat = true;
          return;
        }
        pendingEmptyRef.chat = false;
        const cloudMessages = snap.docs.map((d) => d.data() as ChatMessage);
        const outbox = loadOfflineOutbox();
        const pendingLocal = outbox.publicMessages
          .filter((item) => item.treeId === treeId)
          .map((item) => item.message);

        const merged = [
          ...cloudMessages,
          ...pendingLocal.filter(
            (pm) => !cloudMessages.some((cm) => cm.id === pm.id)
          ),
        ].sort((a, b) => a.timestamp - b.timestamp);

        setTree((prev) => {
          const base = prev ?? createSeedFamilyTree(treeId);
          return { ...base, chatMessages: merged };
        });
      },
      (err) => {
        if (err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.LIST, `trees/${treeId}/chatMessages`);
        }
      }
    );

    const privateQuery = query(
      collection(db, 'trees', treeId, 'privateMessages'),
      orderBy('timestamp', 'asc'),
      limit(150)
    );
    const unsubPrivate = onSnapshot(
      privateQuery,
      (snap) => {
        if (cancelled) return;
        if (!firestoreActiveRef.current && snap.empty) {
          pendingEmptyRef.priv = true;
          return;
        }
        pendingEmptyRef.priv = false;
        const cloudPriv = snap.docs.map((d) => d.data() as PrivateChatMessage);
        const outbox = loadOfflineOutbox();
        const pendingLocal = outbox.privateMessages
          .filter((item) => item.treeId === treeId)
          .map((item) => item.message);

        const merged = [
          ...cloudPriv,
          ...pendingLocal.filter(
            (pm) => !cloudPriv.some((cm) => cm.id === pm.id)
          ),
        ].sort((a, b) => a.timestamp - b.timestamp);

        setTree((prev) => {
          const base = prev ?? createSeedFamilyTree(treeId);
          return { ...base, privateMessages: merged };
        });
      },
      (err) => {
        if (err.message.toLowerCase().includes('permission')) {
          handleFirestoreError(
            err,
            OperationType.LIST,
            `trees/${treeId}/privateMessages`
          );
        }
      }
    );

    const presenceQuery = query(
      collection(db, 'trees', treeId, 'presence'),
      limit(50)
    );
    const unsubPresence = onSnapshot(presenceQuery, (snap) => {
      if (cancelled) return;
      const cutoff = Date.now() - 100_000;
      const active = snap.docs
        .map((d) => d.data() as PresenceUser & { lastSeen?: number })
        .filter((u) => (u.lastSeen ?? 0) > cutoff)
        .map(({ clientId, name, phone, color, role }) => ({
          clientId,
          name,
          phone,
          color,
          role,
        }));
      setFsPresence(active);
    });

    // Heartbeat presence to Firestore so Mobile & PC see online members on Vercel
    const sendPresenceBeat = () => {
      if (!firestoreActiveRef.current || !isProfileRegisteredRef.current) return;
      void upsertPresenceInFirestore(treeId, {
        clientId: clientIdRef.current,
        name: userNameRef.current,
        phone: userPhoneRef.current,
        color: clientColorRef.current,
        role: roleOverride ?? treeRef.current?.publicRole ?? 'editor',
      });
    };
    const beatInitTimer = window.setTimeout(sendPresenceBeat, 1500);
    const beatInterval = window.setInterval(sendPresenceBeat, 45_000);

    const onBeforeUnload = () => {
      void removePresenceInFirestore(treeId, clientIdRef.current);
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      cancelled = true;
      window.clearTimeout(beatInitTimer);
      window.clearInterval(beatInterval);
      window.removeEventListener('beforeunload', onBeforeUnload);
      unsubMeta();
      unsubPersons();
      unsubRelations();
      unsubChat();
      unsubPrivate();
      unsubPresence();
      void removePresenceInFirestore(treeId, clientIdRef.current);
    };
  }, [treeId, roleOverride]);

  // Cross-tab BroadcastChannel + optional Dev WebSocket
  useEffect(() => {
    let cancelled = false;
    let everOpenedWs = false;
    let failedWsAttempts = 0;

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

        if (msg.type === 'presence:update') {
          setWsPresence(msg.presence);
        } else if (msg.type === 'tree:sync') {
          setWsPresence(msg.presence);
          // Do not overwrite Firestore cloud snapshot once Firestore is active
          if (!firestoreActiveRef.current) {
            setTree(msg.tree);
          }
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
      void upsertPersonInFirestore(treeId, person);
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
      const snapshot = treeRef.current;
      const targetPerson =
        connectToId && snapshot
          ? snapshot.persons.find((p) => p.id === connectToId)
          : undefined;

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

      void upsertPersonInFirestore(treeId, newPerson);
      if (newRelation) {
        void addRelationInFirestore(treeId, newRelation);
      }

      sendWs({ type: 'person:upsert', treeId, person: newPerson });
      if (newRelation) {
        sendWs({ type: 'relation:add', treeId, relation: newRelation });
      }
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const addPersonComment = useCallback(
    (personId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const comment: PersonComment = {
        id: `cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        authorName: userNameRef.current,
        ...(userPhoneRef.current ? { authorPhone: userPhoneRef.current } : {}),
        text: clean,
        timestamp: Date.now(),
      };
      const existingPerson = treeRef.current?.persons.find((p) => p.id === personId);
      const nextComments = [...(existingPerson?.comments ?? []), comment];

      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) =>
          p.id === personId ? { ...p, comments: nextComments } : p
        ),
        updatedAt: Date.now(),
      }));

      void updatePersonCommentsInFirestore(treeId, personId, nextComments);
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
      const existingPerson = treeRef.current?.persons.find((p) => p.id === personId);
      const nextMedia = [...(existingPerson?.mediaItems ?? []), item];

      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.map((p) =>
          p.id === personId ? { ...p, mediaItems: nextMedia } : p
        ),
        updatedAt: Date.now(),
      }));

      void updatePersonMediaInFirestore(treeId, personId, nextMedia);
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
      if (force) {
        void movePersonInFirestore(treeId, personId, x, y);
        sendWs({ type: 'person:move', treeId, personId, x, y });
      }
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  const deletePerson = useCallback(
    (personId: string) => {
      if (effectiveRole === 'viewer') return;
      const snapshot = treeRef.current;
      const relationIdsToDelete = snapshot
        ? snapshot.relations
            .filter((r) => r.sourceId === personId || r.targetId === personId)
            .map((r) => r.id)
        : [];
      const nextRootPersonId =
        snapshot && snapshot.rootPersonId === personId
          ? snapshot.persons.find((p) => p.id !== personId)?.id ?? null
          : undefined;

      commitTreeUpdate((prev) => ({
        ...prev,
        persons: prev.persons.filter((p) => p.id !== personId),
        relations: prev.relations.filter(
          (r) => r.sourceId !== personId && r.targetId !== personId
        ),
        rootPersonId:
          nextRootPersonId !== undefined ? nextRootPersonId : prev.rootPersonId,
      }));

      void deletePersonInFirestore(
        treeId,
        personId,
        relationIdsToDelete,
        nextRootPersonId
      );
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

      const dup = tree.relations.some(
        (r) =>
          r.sourceId === relation.sourceId &&
          r.targetId === relation.targetId &&
          r.kind === relation.kind
      );
      if (dup) return;

      commitTreeUpdate((prev) => ({
        ...prev,
        relations: [...prev.relations, relation],
      }));
      void addRelationInFirestore(treeId, relation);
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
      void deleteRelationInFirestore(treeId, relationId);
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
      void updateTreeMetaInFirestore(treeId, patch);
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
        void batchLayoutInFirestore(treeId, positions);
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
        senderName: userNameRef.current,
        senderPhone: userPhoneRef.current || undefined,
        senderType: 'user',
        text: clean,
        timestamp: Date.now(),
        pendingOffline: !isOnline,
      };

      commitTreeUpdate((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, userMsg],
      }));

      if (isOnline) {
        await postChatMessageInFirestore(treeId, userMsg);
        sendWs({ type: 'chat:post', treeId, message: userMsg });
      } else {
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
          if (isOnline) {
            await postChatMessageInFirestore(treeId, aiMsg);
          }
        } catch {
          const snapshot = treeRef.current;
          if (snapshot) {
            const localReply = buildLocalAiChatReply(snapshot, clean);
            commitTreeUpdate((prev) => ({
              ...prev,
              chatMessages: [...prev.chatMessages, localReply],
            }));
            if (isOnline) {
              await postChatMessageInFirestore(treeId, localReply);
            }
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

      if (isOnline) {
        void postPrivateMessageInFirestore(treeId, msg);
        sendWs({ type: 'chat:private', treeId, message: msg });
      } else {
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
      void updateChatActionStatusInFirestore(treeId, messageId, status);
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
          lifeStatus: draft.lifeStatus ?? 'alive',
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
        void addRelationInFirestore(treeId, rel);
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
      newPersons.forEach((p) => {
        void upsertPersonInFirestore(treeId, p);
        sendWs({ type: 'person:upsert', treeId, person: p });
      });
      newRelations.forEach((r) => {
        void addRelationInFirestore(treeId, r);
        sendWs({ type: 'relation:add', treeId, relation: r });
      });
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
      void replaceTreeInFirestore(normalized);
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
    },
    [commitTreeUpdate, effectiveRole, sendWs, treeId]
  );

  // Merge Firestore live presence (works on Vercel + Dev) and WebSocket presence
  const mergedPresenceMap = new Map<string, PresenceUser>();
  for (const u of wsPresence) {
    mergedPresenceMap.set(`${u.name.toLowerCase()}|${u.phone || ''}`, u);
  }
  for (const u of fsPresence) {
    mergedPresenceMap.set(`${u.name.toLowerCase()}|${u.phone || ''}`, u);
  }
  if (mergedPresenceMap.size === 0) {
    mergedPresenceMap.set(`${userName.toLowerCase()}|${userPhone}`, {
      clientId: clientIdRef.current,
      name: userName,
      phone: userPhone,
      color: clientColorRef.current,
      role: effectiveRole,
    });
  }
  const effectivePresence = Array.from(mergedPresenceMap.values());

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
  };
}
