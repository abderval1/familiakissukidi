import {
  computeKinship,
  findPathToRoot,
  findPersonByMention,
  fullName,
  getDescendantIds,
  resolveLifeStatus,
  splitFullName,
} from './kinship.ts';
import { createSeedFamilyTree } from './seedTree.ts';
import type {
  ChatMessage,
  FamilyTree,
  PrivateChatMessage,
  UserRelationInput,
} from './types.ts';

const LEGACY_STORAGE_KEY = 'kissukidi_trees_v1';
const STORAGE_KEY = 'kissukidi_trees_v2';
const OUTBOX_KEY = 'kissukidi_offline_outbox_v1';

export interface OfflineOutbox {
  publicMessages: Array<{ treeId: string; message: ChatMessage }>;
  privateMessages: Array<{ treeId: string; message: PrivateChatMessage }>;
}

function sanitizeTreeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'familia-kissukidi';
}

function isOldUntouchedDemoSeed(t: FamilyTree): boolean {
  return (
    t.id === 'familia-kissukidi' &&
    t.persons.length === 10 &&
    t.relations.length === 13 &&
    t.rootCreatedBy === 'Manuel Kissukidi'
  );
}

export function loadAllLocalTrees(): Record<string, FamilyTree> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, FamilyTree>;
      }
    }

    // One-time migration from v1: keep custom user trees, drop stale 10-person demo
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw) as Record<string, FamilyTree>;
      const migrated: Record<string, FamilyTree> = {};
      for (const [k, val] of Object.entries(legacyParsed)) {
        if (val && typeof val === 'object' && !isOldUntouchedDemoSeed(val)) {
          migrated[k] = val;
        }
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }

    return {};
  } catch {
    return {};
  }
}

export function saveLocalTree(tree: FamilyTree): void {
  try {
    const all = loadAllLocalTrees();
    all[tree.id] = tree;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export function loadLocalTree(treeId: string): FamilyTree {
  const cleanId = sanitizeTreeId(treeId);
  const all = loadAllLocalTrees();
  if (all[cleanId]) {
    return all[cleanId];
  }
  const seeded = createSeedFamilyTree(cleanId);
  saveLocalTree(seeded);
  return seeded;
}

export function loadOfflineOutbox(): OfflineOutbox {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    if (!raw) return { publicMessages: [], privateMessages: [] };
    const parsed = JSON.parse(raw) as OfflineOutbox;
    return {
      publicMessages: Array.isArray(parsed.publicMessages) ? parsed.publicMessages : [],
      privateMessages: Array.isArray(parsed.privateMessages) ? parsed.privateMessages : [],
    };
  } catch {
    return { publicMessages: [], privateMessages: [] };
  }
}

export function saveOfflineOutbox(outbox: OfflineOutbox): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  } catch {
    // ignore storage failures
  }
}

export function createLocalTreeRecord(data: {
  title: string;
  rootLabel: string;
  founderFullName?: string;
  founderFirstName?: string;
  founderLastName?: string;
  createdBy: string;
}): FamilyTree {
  const creatorName = data.createdBy.trim().slice(0, 64) || 'Visitante';
  const slugBase = (data.title || 'arvore-familiar')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const newId = `${slugBase || 'arvore'}-${Math.random().toString(36).slice(2, 6)}`;
  const founderId = `p-${Date.now().toString(36)}`;

  const parsedName = data.founderFullName?.trim()
    ? splitFullName(data.founderFullName)
    : {
        firstName: data.founderFirstName?.trim() || 'Fundador',
        lastName: data.founderLastName?.trim() || '',
      };

  const firstName = parsedName.firstName || 'Fundador';
  const lastName = parsedName.lastName;
  const fullFounder = `${firstName} ${lastName}`.trim();

  const newTree: FamilyTree = {
    id: newId,
    title: data.title.trim() || 'Nova Árvore Genealógica',
    rootLabel: data.rootLabel.trim() || fullFounder,
    rootPersonId: founderId,
    rootCreatedBy: creatorName,
    publicRole: 'editor',
    updatedAt: Date.now(),
    persons: [
      {
        id: founderId,
        firstName,
        lastName,
        gender: 'M',
        birthDate: '',
        deathDate: '',
        city: '',
        country: '',
        photoUrl: '',
        occupation: 'Raiz da Árvore',
        notes: 'Adiciona familiares arrastando a partir das ligações deste cartão.',
        createdBy: creatorName,
        x: 240,
        y: 140,
        mediaItems: [],
        comments: [],
      },
    ],
    relations: [],
    chatMessages: [
      {
        id: `m-${Date.now()}`,
        senderName: 'Assistente Genealógico',
        senderType: 'ai',
        text: `Árvore "${data.title.trim() || 'Nova Árvore Genealógica'}" criada por ${creatorName}! Podes expandir a família clicando no + dos cartões ou partilhar o link.`,
        timestamp: Date.now(),
      },
    ],
    privateMessages: [],
  };

  saveLocalTree(newTree);
  return newTree;
}

export function buildLocalAiChatReply(tree: FamilyTree, rawMessage: string): ChatMessage {
  const mentionMatches = Array.from(rawMessage.matchAll(/@([A-Za-zÀ-ÿ0-9_-]+)/g)).map(
    (m) => m[1]
  );
  const mentionedPersons = mentionMatches
    .map((m) => findPersonByMention(tree, m))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const uniqueMentioned = Array.from(
    new Map(mentionedPersons.map((p) => [p.id, p])).values()
  );

  const lower = rawMessage.toLowerCase();

  // Case 1: Two or more people mentioned -> deterministic graph kinship + animated path
  if (uniqueMentioned.length >= 2) {
    const [pA, pB] = uniqueMentioned;
    const ab = computeKinship(tree, pA.id, pB.id);
    return {
      id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: 'Assistente Genealógico',
      senderType: 'ai',
      text: ab.found
        ? `${ab.sentence}${ab.explanation ? ` Caminho: ${ab.explanation}.` : ''}`
        : `${ab.sentence} ${ab.explanation}`,
      timestamp: Date.now(),
      highlightPersonIds: ab.pathPersonIds,
      animatedPath: ab.steps,
    };
  }

  // Case 2: "descendentes vivos de @X"
  if (uniqueMentioned.length >= 1 && /descendentes/i.test(lower)) {
    const target = uniqueMentioned[uniqueMentioned.length - 1];
    const descIds = getDescendantIds(tree, target.id);
    const livingOnly = /vivos/i.test(lower);
    const matches = descIds
      .map((id) => tree.persons.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .filter((p) => (!livingOnly ? true : resolveLifeStatus(p) === 'alive'));
    return {
      id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: 'Assistente Genealógico',
      senderType: 'ai',
      text:
        matches.length > 0
          ? `Descendentes ${livingOnly ? 'vivos ' : ''}de ${fullName(target)}: ${matches.map((p) => fullName(p)).join(', ')}.`
          : `Não foram encontrados descendentes ${livingOnly ? 'vivos ' : ''}registados para ${fullName(target)}.`,
      timestamp: Date.now(),
      highlightPersonIds: [target.id, ...matches.map((p) => p.id)],
    };
  }

  // Case 3: "esposa / marido / cônjuge de @X"
  if (uniqueMentioned.length >= 1 && /(esposa|marido|esposo|c[ôo]njuge)/i.test(lower)) {
    const target = uniqueMentioned[uniqueMentioned.length - 1];
    const spouses = tree.relations
      .filter(
        (r) =>
          r.kind === 'spouse_of' &&
          (r.sourceId === target.id || r.targetId === target.id)
      )
      .map((r) => {
        const otherId = r.sourceId === target.id ? r.targetId : r.sourceId;
        return tree.persons.find((p) => p.id === otherId);
      })
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    return {
      id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: 'Assistente Genealógico',
      senderType: 'ai',
      text:
        spouses.length > 0
          ? `Cônjuge(s) registado(s) de ${fullName(target)}: ${spouses.map((s) => fullName(s)).join(', ')}.`
          : `Ainda não há cônjuge registado para ${fullName(target)} na árvore.`,
      timestamp: Date.now(),
      highlightPersonIds: [target.id, ...spouses.map((s) => s.id)],
    };
  }

  // Case 4: Check for "adiciona ...: Nome1, Nome2" pattern with 1 mentioned anchor person
  const isAddIntent = /\b(adiciona|adicionar|acrescenta|insere|cria)\b/i.test(lower);

  if (isAddIntent && uniqueMentioned.length === 1) {
    const anchor = uniqueMentioned[0];
    const colonParts = rawMessage.split(':');
    let candidateNames: string[] = [];
    if (colonParts.length > 1) {
      candidateNames = colonParts[1]
        .split(/,| e /i)
        .map((s) => s.replace(/[.!?]/g, '').trim())
        .filter((s) => s.length >= 2);
    }

    if (candidateNames.length > 0) {
      let relType: UserRelationInput = 'Filho';
      if (/\b(esposa|mulher)\b/i.test(lower)) relType = 'Esposa';
      else if (/\b(marido|esposo)\b/i.test(lower)) relType = 'Marido';
      else if (/\b(irmã|irma)\b/i.test(lower)) relType = 'Irmã';
      else if (/\b(irmão|irmao)\b/i.test(lower)) relType = 'Irmão';
      else if (/\b(filha)\b/i.test(lower)) relType = 'Filha';

      const newPersons = candidateNames.map((rawName, idx) => {
        const parsed = splitFullName(rawName);
        return {
          tempId: `temp-${idx + 1}`,
          firstName: parsed.firstName,
          lastName: parsed.lastName || anchor.lastName,
          gender: (relType === 'Esposa' || relType === 'Filha' || relType === 'Irmã'
            ? 'F'
            : 'M') as 'M' | 'F',
        };
      });

      const newRelations = newPersons.map((p) => ({
        sourceIdOrTempId: p.tempId,
        targetIdOrTempId: anchor.id,
        relationType: relType,
      }));

      return {
        id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderName: 'Assistente Genealógico',
        senderType: 'ai',
        text: `Foram encontrados ${candidateNames.length} nome(s) para ligar a ${fullName(anchor)}: ${candidateNames.join(', ')}. Desejas adicionar à árvore?`,
        timestamp: Date.now(),
        highlightPersonIds: [anchor.id],
        actionStatus: 'pending',
        proposedAction: {
          summary: `Adicionar ${candidateNames.length} familiar(es) a ${anchor.firstName}`,
          newPersons,
          newRelations,
        },
      };
    }
  }

  // Case 5: Single person mentioned -> kinship to root + animated path + direct family info
  if (uniqueMentioned.length === 1) {
    const pA = uniqueMentioned[0];
    const pathInfo = findPathToRoot(tree, pA.id);
    const rootPerson = tree.persons.find((p) => p.id === tree.rootPersonId);
    const childrenNames = tree.relations
      .filter((r) => r.sourceId === pA.id && r.kind === 'parent_of')
      .map((r) => tree.persons.find((p) => p.id === r.targetId))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => fullName(p));

    const parts: string[] = [];
    let animSteps = undefined;
    if (rootPerson && rootPerson.id !== pA.id) {
      const toRoot = computeKinship(tree, rootPerson.id, pA.id);
      if (toRoot.found) {
        parts.push(toRoot.sentence);
        animSteps = toRoot.steps;
      }
    } else if (rootPerson?.id === pA.id) {
      parts.push(`${fullName(pA)} é a pessoa raiz atual da árvore.`);
    }

    if (childrenNames.length > 0) {
      parts.push(`Filhos registados: ${childrenNames.join(', ')}.`);
    }
    const location = [pA.city, pA.country].filter(Boolean).join(', ');
    if (location) {
      parts.push(`Localização: ${location}.`);
    }

    return {
      id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: 'Assistente Genealógico',
      senderType: 'ai',
      text:
        parts.join(' ') ||
        `${fullName(pA)} está na árvore com ${pathInfo.directFamilyIds.length} ligação(ões) direta(s).`,
      timestamp: Date.now(),
      highlightPersonIds: Array.from(
        new Set([...pathInfo.pathPersonIds, ...pathInfo.directFamilyIds])
      ),
      animatedPath: animSteps,
    };
  }

  // Case 6: General query
  const rootPerson = tree.persons.find((p) => p.id === tree.rootPersonId);
  return {
    id: `ai-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderName: 'Assistente Genealógico',
    senderType: 'ai',
    text: `A árvore "${tree.title}" tem ${tree.persons.length} pessoas e ${tree.relations.length} ligações${rootPerson ? `, com raiz em ${fullName(rootPerson)}` : ''}. Podes perguntar com @Nome (ex: "@Maria qual é o meu grau de parentesco com @Pedro?").`,
    timestamp: Date.now(),
    highlightPersonIds: rootPerson ? [rootPerson.id] : [],
  };
}
