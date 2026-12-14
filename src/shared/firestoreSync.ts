import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  ChatMessage,
  FamilyRelation,
  FamilyTree,
  MediaAttachment,
  PersonComment,
  PersonNode,
  PresenceUser,
  PrivateChatMessage,
} from './types.ts';

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export interface TreeMetaPayload {
  id: string;
  title: string;
  rootLabel: string;
  rootPersonId: string | null;
  rootCreatedBy: string;
  publicRole: FamilyTree['publicRole'];
  updatedAt: number;
}

export function buildTreeMetaPayload(tree: FamilyTree): TreeMetaPayload {
  return {
    id: tree.id,
    title: tree.title.slice(0, 160) || 'Árvore Familiar',
    rootLabel: tree.rootLabel.slice(0, 160) || 'Raiz',
    rootPersonId: tree.rootPersonId ?? null,
    rootCreatedBy: (tree.rootCreatedBy || '').slice(0, 80),
    publicRole: tree.publicRole || 'editor',
    updatedAt: tree.updatedAt || Date.now(),
  };
}

export function sanitizePersonForFirestore(person: PersonNode): PersonNode {
  return stripUndefined({
    id: person.id,
    firstName: (person.firstName || 'Sem Nome').slice(0, 120),
    lastName: (person.lastName || '').slice(0, 120),
    gender: person.gender || 'M',
    birthDate: (person.birthDate || '').slice(0, 40),
    deathDate: (person.deathDate || '').slice(0, 40),
    lifeStatus: person.lifeStatus,
    city: (person.city || '').slice(0, 80),
    country: (person.country || '').slice(0, 80),
    photoUrl: (person.photoUrl || '').slice(0, 450000),
    occupation: (person.occupation || '').slice(0, 120),
    notes: (person.notes || '').slice(0, 2000),
    createdBy: (person.createdBy || '').slice(0, 80),
    x: Number.isFinite(person.x) ? person.x : 0,
    y: Number.isFinite(person.y) ? person.y : 0,
    mediaItems: person.mediaItems?.slice(0, 40),
    comments: person.comments?.slice(0, 100),
  });
}

export async function writeFullTreeToFirestore(tree: FamilyTree): Promise<void> {
  const treePath = `trees/${tree.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trees', tree.id), buildTreeMetaPayload(tree));

    for (const p of tree.persons.slice(0, 250)) {
      batch.set(
        doc(db, 'trees', tree.id, 'persons', p.id),
        sanitizePersonForFirestore(p)
      );
    }
    for (const r of tree.relations.slice(0, 400)) {
      batch.set(doc(db, 'trees', tree.id, 'relations', r.id), {
        id: r.id,
        sourceId: r.sourceId,
        targetId: r.targetId,
        kind: r.kind,
        label: (r.label || '').slice(0, 80),
      });
    }
    for (const m of tree.chatMessages.slice(-40)) {
      batch.set(
        doc(db, 'trees', tree.id, 'chatMessages', m.id),
        stripUndefined({
          ...m,
          senderName: m.senderName.slice(0, 80),
          senderPhone: m.senderPhone ? m.senderPhone.slice(0, 32) : undefined,
          text: m.text.slice(0, 4000),
          pendingOffline: false,
        })
      );
    }
    for (const pm of (tree.privateMessages ?? []).slice(-40)) {
      batch.set(
        doc(db, 'trees', tree.id, 'privateMessages', pm.id),
        stripUndefined({
          ...pm,
          senderName: pm.senderName.slice(0, 80),
          senderPhone: pm.senderPhone.slice(0, 32),
          recipientName: pm.recipientName.slice(0, 80),
          recipientPhone: pm.recipientPhone.slice(0, 32),
          text: pm.text.slice(0, 4000),
          pendingOffline: false,
        })
      );
    }

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.WRITE, treePath);
    }
  }
}

export async function replaceTreeInFirestore(tree: FamilyTree): Promise<void> {
  const treePath = `trees/${tree.id}`;
  try {
    // Delete removed persons/relations first so imported snapshot matches cleanly
    const [existingPersons, existingRelations] = await Promise.all([
      getDocs(query(collection(db, 'trees', tree.id, 'persons'), limit(300))),
      getDocs(query(collection(db, 'trees', tree.id, 'relations'), limit(600))),
    ]);

    const keepPersonIds = new Set(tree.persons.map((p) => p.id));
    const keepRelIds = new Set(tree.relations.map((r) => r.id));

    const batch = writeBatch(db);
    existingPersons.forEach((snap) => {
      if (!keepPersonIds.has(snap.id)) {
        batch.delete(snap.ref);
      }
    });
    existingRelations.forEach((snap) => {
      if (!keepRelIds.has(snap.id)) {
        batch.delete(snap.ref);
      }
    });
    await batch.commit();

    await writeFullTreeToFirestore(tree);
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.WRITE, treePath);
    }
  }
}

export async function upsertPersonInFirestore(
  treeId: string,
  person: PersonNode
): Promise<void> {
  const path = `trees/${treeId}/persons/${person.id}`;
  try {
    await setDoc(
      doc(db, 'trees', treeId, 'persons', person.id),
      sanitizePersonForFirestore(person)
    );
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function movePersonInFirestore(
  treeId: string,
  personId: string,
  x: number,
  y: number
): Promise<void> {
  const path = `trees/${treeId}/persons/${personId}`;
  try {
    await updateDoc(doc(db, 'trees', treeId, 'persons', personId), { x, y });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function updatePersonCommentsInFirestore(
  treeId: string,
  personId: string,
  comments: PersonComment[]
): Promise<void> {
  const path = `trees/${treeId}/persons/${personId}`;
  try {
    await updateDoc(doc(db, 'trees', treeId, 'persons', personId), {
      comments: comments.slice(-100),
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function updatePersonMediaInFirestore(
  treeId: string,
  personId: string,
  mediaItems: MediaAttachment[]
): Promise<void> {
  const path = `trees/${treeId}/persons/${personId}`;
  try {
    await updateDoc(doc(db, 'trees', treeId, 'persons', personId), {
      mediaItems: mediaItems.slice(-40),
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function deletePersonInFirestore(
  treeId: string,
  personId: string,
  relationIdsToDelete: string[],
  nextRootPersonId?: string | null
): Promise<void> {
  const path = `trees/${treeId}/persons/${personId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'trees', treeId, 'persons', personId));
    for (const relId of relationIdsToDelete) {
      batch.delete(doc(db, 'trees', treeId, 'relations', relId));
    }
    if (nextRootPersonId !== undefined) {
      batch.update(doc(db, 'trees', treeId), {
        rootPersonId: nextRootPersonId,
        updatedAt: Date.now(),
      });
    }
    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function addRelationInFirestore(
  treeId: string,
  relation: FamilyRelation
): Promise<void> {
  const path = `trees/${treeId}/relations/${relation.id}`;
  try {
    await setDoc(doc(db, 'trees', treeId, 'relations', relation.id), {
      id: relation.id,
      sourceId: relation.sourceId,
      targetId: relation.targetId,
      kind: relation.kind,
      label: (relation.label || '').slice(0, 80),
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export async function deleteRelationInFirestore(
  treeId: string,
  relationId: string
): Promise<void> {
  const path = `trees/${treeId}/relations/${relationId}`;
  try {
    await deleteDoc(doc(db, 'trees', treeId, 'relations', relationId));
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function updateTreeMetaInFirestore(
  treeId: string,
  patch: Partial<
    Pick<
      FamilyTree,
      'title' | 'rootLabel' | 'rootPersonId' | 'rootCreatedBy' | 'publicRole'
    >
  >
): Promise<void> {
  const path = `trees/${treeId}`;
  try {
    await updateDoc(doc(db, 'trees', treeId), {
      ...stripUndefined(patch),
      updatedAt: Date.now(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function batchLayoutInFirestore(
  treeId: string,
  positions: Array<{ id: string; x: number; y: number }>
): Promise<void> {
  const path = `trees/${treeId}/persons`;
  try {
    const batch = writeBatch(db);
    for (const pos of positions) {
      batch.update(doc(db, 'trees', treeId, 'persons', pos.id), {
        x: pos.x,
        y: pos.y,
      });
    }
    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function postChatMessageInFirestore(
  treeId: string,
  message: ChatMessage
): Promise<void> {
  const path = `trees/${treeId}/chatMessages/${message.id}`;
  try {
    await setDoc(
      doc(db, 'trees', treeId, 'chatMessages', message.id),
      stripUndefined({
        ...message,
        senderName: message.senderName.slice(0, 80),
        senderPhone: message.senderPhone ? message.senderPhone.slice(0, 32) : undefined,
        text: message.text.slice(0, 4000),
        pendingOffline: false,
      })
    );
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export async function updateChatActionStatusInFirestore(
  treeId: string,
  messageId: string,
  status: 'accepted' | 'dismissed'
): Promise<void> {
  const path = `trees/${treeId}/chatMessages/${messageId}`;
  try {
    await updateDoc(doc(db, 'trees', treeId, 'chatMessages', messageId), {
      actionStatus: status,
    });
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function postPrivateMessageInFirestore(
  treeId: string,
  message: PrivateChatMessage
): Promise<void> {
  const path = `trees/${treeId}/privateMessages/${message.id}`;
  try {
    await setDoc(
      doc(db, 'trees', treeId, 'privateMessages', message.id),
      stripUndefined({
        ...message,
        senderName: message.senderName.slice(0, 80),
        senderPhone: message.senderPhone.slice(0, 32),
        recipientName: message.recipientName.slice(0, 80),
        recipientPhone: message.recipientPhone.slice(0, 32),
        text: message.text.slice(0, 4000),
        pendingOffline: false,
      })
    );
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

export async function upsertPresenceInFirestore(
  treeId: string,
  user: PresenceUser
): Promise<void> {
  const path = `trees/${treeId}/presence/${user.clientId}`;
  try {
    await setDoc(
      doc(db, 'trees', treeId, 'presence', user.clientId),
      stripUndefined({
        clientId: user.clientId,
        name: (user.name || 'Visitante').slice(0, 80),
        phone: user.phone ? user.phone.slice(0, 32) : undefined,
        color: user.color.slice(0, 24),
        role: user.role,
        lastSeen: Date.now(),
      })
    );
  } catch {
    // Non-critical presence update failure
  }
}

export async function removePresenceInFirestore(
  treeId: string,
  clientId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'trees', treeId, 'presence', clientId));
  } catch {
    // ignore cleanup failures
  }
}

export async function fetchMissedMessagesFromFirestore(
  treeId: string
): Promise<{
  chatMessages: ChatMessage[];
  privateMessages: PrivateChatMessage[];
}> {
  try {
    const [pubSnap, privSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'trees', treeId, 'chatMessages'),
          orderBy('timestamp', 'asc'),
          limit(150)
        )
      ),
      getDocs(
        query(
          collection(db, 'trees', treeId, 'privateMessages'),
          orderBy('timestamp', 'asc'),
          limit(150)
        )
      ),
    ]);
    return {
      chatMessages: pubSnap.docs.map((d) => d.data() as ChatMessage),
      privateMessages: privSnap.docs.map((d) => d.data() as PrivateChatMessage),
    };
  } catch {
    return { chatMessages: [], privateMessages: [] };
  }
}
