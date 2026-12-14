import type {
  FamilyRelation,
  FamilyTree,
  Gender,
  KinshipResult,
  PersonNode,
  RelationKind,
  TimelineEvent,
  UserRelationInput,
} from './types.ts';

export function fullName(p: PersonNode): string {
  return `${p.firstName} ${p.lastName}`.trim();
}

export function splitFullName(raw: string): { firstName: string; lastName: string } {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return { firstName: '', lastName: '' };
  const idx = clean.indexOf(' ');
  if (idx === -1) return { firstName: clean, lastName: '' };
  return {
    firstName: clean.slice(0, idx),
    lastName: clean.slice(idx + 1),
  };
}

export function normalizeRelationInput(
  fromPerson: PersonNode,
  toPerson: PersonNode,
  relationType: UserRelationInput
): { sourceId: string; targetId: string; kind: RelationKind; label: string } {
  // Meaning: `fromPerson` is [relationType] of `toPerson`
  // Example: fromPerson = João, relationType = 'Pai', toPerson = Carlos => João is Pai of Carlos
  switch (relationType) {
    case 'Pai':
    case 'Mãe':
      return {
        sourceId: fromPerson.id,
        targetId: toPerson.id,
        kind: 'parent_of',
        label: relationType === 'Pai' ? 'Pai de' : 'Mãe de',
      };
    case 'Filho':
    case 'Filha':
      // fromPerson is Filho/Filha of toPerson => toPerson is parent_of fromPerson
      return {
        sourceId: toPerson.id,
        targetId: fromPerson.id,
        kind: 'parent_of',
        label: toPerson.gender === 'F' ? 'Mãe de' : 'Pai de',
      };
    case 'Marido':
    case 'Esposa':
      return {
        sourceId: fromPerson.id,
        targetId: toPerson.id,
        kind: 'spouse_of',
        label: relationType === 'Marido' ? 'Marido / Esposa' : 'Esposa / Marido',
      };
    case 'Irmão':
    case 'Irmã':
      return {
        sourceId: fromPerson.id,
        targetId: toPerson.id,
        kind: 'sibling_of',
        label: 'Irmãos',
      };
    case 'Avô':
    case 'Avó':
      return {
        sourceId: fromPerson.id,
        targetId: toPerson.id,
        kind: 'grandparent_of',
        label: relationType === 'Avô' ? 'Avô de' : 'Avó de',
      };
    case 'Tio':
    case 'Tia':
      return {
        sourceId: fromPerson.id,
        targetId: toPerson.id,
        kind: 'uncle_aunt_of',
        label: relationType === 'Tio' ? 'Tio de' : 'Tia de',
      };
  }
}

interface GraphStep {
  neighborId: string;
  relationId: string;
  direction: 'up' | 'down' | 'side' | 'spouse';
  upDelta: number;
  downDelta: number;
  spouseDelta: number;
  desc: string;
}

function buildAdjacency(tree: FamilyTree): Map<string, GraphStep[]> {
  const personMap = new Map(tree.persons.map((p) => [p.id, p]));
  const adj = new Map<string, GraphStep[]>();

  for (const p of tree.persons) {
    adj.set(p.id, []);
  }

  for (const rel of tree.relations) {
    const src = personMap.get(rel.sourceId);
    const tgt = personMap.get(rel.targetId);
    if (!src || !tgt) continue;

    if (rel.kind === 'parent_of') {
      // src -> down -> tgt
      adj.get(src.id)?.push({
        neighborId: tgt.id,
        relationId: rel.id,
        direction: 'down',
        upDelta: 0,
        downDelta: 1,
        spouseDelta: 0,
        desc: `${src.firstName} é ${src.gender === 'F' ? 'mãe' : 'pai'} de ${tgt.firstName}`,
      });
      // tgt -> up -> src
      adj.get(tgt.id)?.push({
        neighborId: src.id,
        relationId: rel.id,
        direction: 'up',
        upDelta: 1,
        downDelta: 0,
        spouseDelta: 0,
        desc: `${tgt.firstName} é ${tgt.gender === 'F' ? 'filha' : 'filho'} de ${src.firstName}`,
      });
    } else if (rel.kind === 'grandparent_of') {
      adj.get(src.id)?.push({
        neighborId: tgt.id,
        relationId: rel.id,
        direction: 'down',
        upDelta: 0,
        downDelta: 2,
        spouseDelta: 0,
        desc: `${src.firstName} é ${src.gender === 'F' ? 'avó' : 'avô'} de ${tgt.firstName}`,
      });
      adj.get(tgt.id)?.push({
        neighborId: src.id,
        relationId: rel.id,
        direction: 'up',
        upDelta: 2,
        downDelta: 0,
        spouseDelta: 0,
        desc: `${tgt.firstName} é ${tgt.gender === 'F' ? 'neta' : 'neto'} de ${src.firstName}`,
      });
    } else if (rel.kind === 'uncle_aunt_of') {
      adj.get(src.id)?.push({
        neighborId: tgt.id,
        relationId: rel.id,
        direction: 'down',
        upDelta: 1,
        downDelta: 2,
        spouseDelta: 0,
        desc: `${src.firstName} é ${src.gender === 'F' ? 'tia' : 'tio'} de ${tgt.firstName}`,
      });
      adj.get(tgt.id)?.push({
        neighborId: src.id,
        relationId: rel.id,
        direction: 'up',
        upDelta: 2,
        downDelta: 1,
        spouseDelta: 0,
        desc: `${tgt.firstName} é ${tgt.gender === 'F' ? 'sobrinha' : 'sobrinho'} de ${src.firstName}`,
      });
    } else if (rel.kind === 'sibling_of') {
      adj.get(src.id)?.push({
        neighborId: tgt.id,
        relationId: rel.id,
        direction: 'side',
        upDelta: 1,
        downDelta: 1,
        spouseDelta: 0,
        desc: `${src.firstName} e ${tgt.firstName} são irmãos`,
      });
      adj.get(tgt.id)?.push({
        neighborId: src.id,
        relationId: rel.id,
        direction: 'side',
        upDelta: 1,
        downDelta: 1,
        spouseDelta: 0,
        desc: `${tgt.firstName} e ${src.firstName} são irmãos`,
      });
    } else if (rel.kind === 'spouse_of') {
      adj.get(src.id)?.push({
        neighborId: tgt.id,
        relationId: rel.id,
        direction: 'spouse',
        upDelta: 0,
        downDelta: 0,
        spouseDelta: 1,
        desc: `${src.firstName} e ${tgt.firstName} são cônjuges`,
      });
      adj.get(tgt.id)?.push({
        neighborId: src.id,
        relationId: rel.id,
        direction: 'spouse',
        upDelta: 0,
        downDelta: 0,
        spouseDelta: 1,
        desc: `${tgt.firstName} e ${src.firstName} são cônjuges`,
      });
    }
  }

  return adj;
}

function pickGendered(gender: Gender, male: string, female: string, neutral?: string): string {
  if (gender === 'F') return female;
  if (gender === 'M') return male;
  return neutral ?? male;
}

function classifyGenealogicalOffsets(
  up: number,
  down: number,
  spouseCount: number,
  targetGender: Gender,
  firstUpParentGender: Gender | null,
  steps: GraphStep[]
): string {
  // Exact same person
  if (up === 0 && down === 0 && spouseCount === 0) {
    return 'a própria pessoa';
  }

  // Spouse direct
  if (up === 0 && down === 0 && spouseCount === 1) {
    return pickGendered(targetGender, 'marido', 'esposa', 'cônjuge');
  }

  // Pure bloodline or sibling-expanded genealogical offset
  if (spouseCount === 0) {
    const lineageSide =
      firstUpParentGender === 'F'
        ? targetGender === 'F'
          ? 'materna'
          : 'materno'
        : firstUpParentGender === 'M'
          ? targetGender === 'F'
            ? 'paterna'
            : 'paterno'
          : '';

    if (up === 1 && down === 0) return pickGendered(targetGender, 'pai', 'mãe');
    if (up === 0 && down === 1) return pickGendered(targetGender, 'filho', 'filha');
    if (up === 2 && down === 0) {
      const base = pickGendered(targetGender, 'avô', 'avó');
      return lineageSide ? `${base} ${lineageSide}` : base;
    }
    if (up === 0 && down === 2) return pickGendered(targetGender, 'neto', 'neta');
    if (up === 3 && down === 0) {
      const base = pickGendered(targetGender, 'bisavô', 'bisavó');
      return lineageSide ? `${base} ${lineageSide}` : base;
    }
    if (up === 0 && down === 3) return pickGendered(targetGender, 'bisneto', 'bisneta');
    if (up === 4 && down === 0) {
      const base = pickGendered(targetGender, 'trisavô', 'trisavó');
      return lineageSide ? `${base} ${lineageSide}` : base;
    }
    if (up === 0 && down === 4) return pickGendered(targetGender, 'trisneto', 'trisneta');
    if (up >= 5 && down === 0) return pickGendered(targetGender, `ancestral (${up}ª geração)`, `ancestral (${up}ª geração)`);
    if (up === 0 && down >= 5) return pickGendered(targetGender, `descendente (${down}ª geração)`, `descendente (${down}ª geração)`);

    if (up === 1 && down === 1) return pickGendered(targetGender, 'irmão', 'irmã');
    if (up === 2 && down === 1) return pickGendered(targetGender, 'tio', 'tia');
    if (up === 1 && down === 2) return pickGendered(targetGender, 'sobrinho', 'sobrinha');
    if (up === 3 && down === 1) return pickGendered(targetGender, 'tio-avô', 'tia-avó');
    if (up === 1 && down === 3) return pickGendered(targetGender, 'sobrinho-neto', 'sobrinha-neta');
    if (up === 4 && down === 1) return pickGendered(targetGender, 'tio-bisavô', 'tia-bisavó');
    if (up === 1 && down === 4) return pickGendered(targetGender, 'sobrinho-bisneto', 'sobrinha-bisneta');

    if (up === down && up >= 2) {
      const degree = up - 1;
      const base = pickGendered(targetGender, 'primo', 'prima');
      if (degree === 1) return `${base} em primeiro grau`;
      if (degree === 2) return `${base} em segundo grau`;
      if (degree === 3) return `${base} em terceiro grau`;
      return `${base} em ${degree}º grau`;
    }

    if (up > 1 && down > 1) {
      const minG = Math.min(up, down) - 1;
      const diff = Math.abs(up - down);
      const base = pickGendered(targetGender, 'primo', 'prima');
      if (diff === 1 && up > down) {
        return `${base} em ${minG}º grau (tio/tia em ${minG + 1}º grau)`;
      }
      return `${base} em ${minG}º grau (${diff} geração${diff > 1 ? 'ões' : ''} de diferença)`;
    }
  }

  // Affinity (through 1 spouse edge)
  if (spouseCount === 1) {
    if (up === 1 && down === 0) {
      const startsWithSpouse = steps[0]?.direction === 'spouse';
      if (startsWithSpouse) return pickGendered(targetGender, 'sogro', 'sogra');
      return pickGendered(targetGender, 'padrasto', 'madrasta');
    }
    if (up === 0 && down === 1) {
      const endsWithSpouse = steps[steps.length - 1]?.direction === 'spouse';
      if (endsWithSpouse) return pickGendered(targetGender, 'genro', 'nora');
      return pickGendered(targetGender, 'enteado', 'enteada');
    }
    if (up === 1 && down === 1) {
      return pickGendered(targetGender, 'cunhado', 'cunhada');
    }
    if (up === 2 && down === 1) {
      return pickGendered(targetGender, 'tio por afinidade', 'tia por afinidade');
    }
    if (up === 1 && down === 2) {
      return pickGendered(targetGender, 'sobrinho por afinidade', 'sobrinha por afinidade');
    }
    if (up === 2 && down === 0) {
      return pickGendered(targetGender, 'avô por afinidade', 'avó por afinidade');
    }
    if (up === 0 && down === 2) {
      return pickGendered(targetGender, 'neto por afinidade', 'neta por afinidade');
    }
    if (up === down && up >= 2) {
      const degree = up - 1;
      const base = pickGendered(targetGender, 'primo', 'prima');
      return `${base} em ${degree}º grau por afinidade`;
    }
  }

  return 'familiar por afinidade';
}

export function computeKinship(
  tree: FamilyTree,
  fromPersonId: string,
  toPersonId: string
): KinshipResult {
  const personMap = new Map(tree.persons.map((p) => [p.id, p]));
  const fromPerson = personMap.get(fromPersonId);
  const toPerson = personMap.get(toPersonId);

  if (!fromPerson || !toPerson) {
    return {
      found: false,
      term: 'Desconhecido',
      sentence: 'Não foi possível localizar uma das pessoas na árvore.',
      explanation: '',
      pathPersonIds: [],
      pathRelationIds: [],
    };
  }

  if (fromPersonId === toPersonId) {
    return {
      found: true,
      term: 'A própria pessoa',
      sentence: `${toPerson.firstName} é a própria pessoa selecionada.`,
      explanation: fullName(toPerson),
      pathPersonIds: [fromPersonId],
      pathRelationIds: [],
    };
  }

  const adj = buildAdjacency(tree);

  interface SearchState {
    id: string;
    up: number;
    down: number;
    spouse: number;
    hasGoneDown: boolean;
    pathPersons: string[];
    pathRelations: string[];
    steps: GraphStep[];
  }

  // Genealogically valid paths: cannot go UP after going DOWN (prevents going child->other-parent->unrelated unless via spouse)
  // Actually, going down then up through a spouse happens when asking about in-laws/children's spouses.
  // So we prioritize bloodline paths first (lowest spouse count, then shortest hops).
  const queue: SearchState[] = [
    {
      id: fromPersonId,
      up: 0,
      down: 0,
      spouse: 0,
      hasGoneDown: false,
      pathPersons: [fromPersonId],
      pathRelations: [],
      steps: [],
    },
  ];

  // Track best visited key `(id, spouse)` to allow finding blood path even if spouse path was shorter
  const visited = new Set<string>(['' + fromPersonId + ':0:false']);
  let bestState: SearchState | null = null;

  while (queue.length > 0) {
    // Sort lightly by (spouse, total hops) to act like 0-1/Dijkstra BFS
    queue.sort((a, b) => {
      if (a.spouse !== b.spouse) return a.spouse - b.spouse;
      return a.steps.length - b.steps.length;
    });

    const cur = queue.shift()!;
    if (cur.id === toPersonId) {
      bestState = cur;
      break;
    }

    if (cur.steps.length >= 10) continue;

    const neighbors = adj.get(cur.id) ?? [];
    for (const step of neighbors) {
      if (cur.pathPersons.includes(step.neighborId)) continue;

      // Avoid reversing down -> up in bloodline (which would cross to the other parent via a child, making parents spouses instead of co-parents)
      if (cur.hasGoneDown && step.direction === 'up') {
        continue;
      }

      // Avoid going up through a sibling/side edge after going down
      if (cur.hasGoneDown && step.direction === 'side') {
        continue;
      }

      const nextSpouse = cur.spouse + step.spouseDelta;
      if (nextSpouse > 2) continue;

      const nextHasGoneDown = cur.hasGoneDown || step.downDelta > 0;
      const visitKey = `${step.neighborId}:${nextSpouse}:${nextHasGoneDown}`;
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);

      queue.push({
        id: step.neighborId,
        up: cur.up + step.upDelta,
        down: cur.down + step.downDelta,
        spouse: nextSpouse,
        hasGoneDown: nextHasGoneDown,
        pathPersons: [...cur.pathPersons, step.neighborId],
        pathRelations: [...cur.pathRelations, step.relationId],
        steps: [...cur.steps, step],
      });
    }
  }

  // Fallback unconstrained BFS if strict genealogical path wasn't found (e.g. complex marriage bridges)
  if (!bestState) {
    const simpleQueue: SearchState[] = [
      {
        id: fromPersonId,
        up: 0,
        down: 0,
        spouse: 0,
        hasGoneDown: false,
        pathPersons: [fromPersonId],
        pathRelations: [],
        steps: [],
      },
    ];
    const simpleVisited = new Set<string>([fromPersonId]);
    while (simpleQueue.length > 0) {
      const cur = simpleQueue.shift()!;
      if (cur.id === toPersonId) {
        bestState = cur;
        break;
      }
      for (const step of adj.get(cur.id) ?? []) {
        if (simpleVisited.has(step.neighborId)) continue;
        simpleVisited.add(step.neighborId);
        simpleQueue.push({
          id: step.neighborId,
          up: cur.up + step.upDelta,
          down: cur.down + step.downDelta,
          spouse: cur.spouse + step.spouseDelta,
          hasGoneDown: cur.hasGoneDown || step.downDelta > 0,
          pathPersons: [...cur.pathPersons, step.neighborId],
          pathRelations: [...cur.pathRelations, step.relationId],
          steps: [...cur.steps, step],
        });
      }
    }
  }

  if (!bestState) {
    return {
      found: false,
      term: 'Sem ligação direta registada',
      sentence: `Ainda não existe ligação registada entre ${fromPerson.firstName} e ${toPerson.firstName}.`,
      explanation: 'Liga estas pessoas no grafo para calcular o parentesco.',
      pathPersonIds: [],
      pathRelationIds: [],
    };
  }

  let firstUpParentGender: Gender | null = null;
  if (bestState.steps[0]?.direction === 'up') {
    const firstParent = personMap.get(bestState.pathPersons[1]);
    firstUpParentGender = firstParent?.gender ?? null;
  }

  const term = classifyGenealogicalOffsets(
    bestState.up,
    bestState.down,
    bestState.spouse,
    toPerson.gender,
    firstUpParentGender,
    bestState.steps
  );

  const article = toPerson.gender === 'F' ? 'tua' : 'teu';
  const sentence = `${toPerson.firstName} é ${article} ${term} (em relação a ${fromPerson.firstName}).`;
  const explanation = bestState.steps.map((s) => s.desc).join(' → ');

  return {
    found: true,
    term: term.charAt(0).toUpperCase() + term.slice(1),
    sentence,
    explanation,
    pathPersonIds: bestState.pathPersons,
    pathRelationIds: bestState.pathRelations,
  };
}

export function findPathToRoot(
  tree: FamilyTree,
  targetPersonId: string
): {
  pathPersonIds: string[];
  pathRelationIds: string[];
  directFamilyIds: string[];
} {
  const adj = buildAdjacency(tree);
  const directSteps = adj.get(targetPersonId) ?? [];
  const directFamilyIds = Array.from(new Set(directSteps.map((s) => s.neighborId)));

  const rootId = tree.rootPersonId ?? tree.persons[0]?.id ?? null;
  if (!rootId || rootId === targetPersonId) {
    return {
      pathPersonIds: [targetPersonId],
      pathRelationIds: [],
      directFamilyIds,
    };
  }

  const queue: Array<{ id: string; persons: string[]; rels: string[] }> = [
    { id: rootId, persons: [rootId], rels: [] },
  ];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.id === targetPersonId) {
      return {
        pathPersonIds: cur.persons,
        pathRelationIds: cur.rels,
        directFamilyIds,
      };
    }
    for (const step of adj.get(cur.id) ?? []) {
      if (visited.has(step.neighborId)) continue;
      visited.add(step.neighborId);
      queue.push({
        id: step.neighborId,
        persons: [...cur.persons, step.neighborId],
        rels: [...cur.rels, step.relationId],
      });
    }
  }

  return {
    pathPersonIds: [targetPersonId],
    pathRelationIds: [],
    directFamilyIds,
  };
}

export function extractTimelineEvents(tree: FamilyTree): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const personMap = new Map(tree.persons.map((p) => [p.id, p]));

  const parseYear = (dateStr: string): number | null => {
    if (!dateStr) return null;
    const match = dateStr.match(/\d{4}/);
    return match ? parseInt(match[0], 10) : null;
  };

  for (const p of tree.persons) {
    const birthYear = parseYear(p.birthDate);
    if (birthYear) {
      const location = [p.city, p.country].filter(Boolean).join(', ');
      events.push({
        id: `birth-${p.id}`,
        year: birthYear,
        dateDisplay: p.birthDate,
        type: 'birth',
        title: `Nasce ${fullName(p)}`,
        subtitle: [p.occupation, location].filter(Boolean).join(' · ') || 'Registo de nascimento',
        personId: p.id,
        photoUrl: p.photoUrl,
      });
    }
    const deathYear = parseYear(p.deathDate);
    if (deathYear) {
      events.push({
        id: `death-${p.id}`,
        year: deathYear,
        dateDisplay: p.deathDate,
        type: 'death',
        title: `Falece ${fullName(p)}`,
        subtitle: p.city ? `Em ${p.city}${p.country ? `, ${p.country}` : ''}` : 'Memória familiar',
        personId: p.id,
        photoUrl: p.photoUrl,
      });
    }
  }

  // Sort chronologically
  events.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
  return events;
}

export function findPersonByMention(tree: FamilyTree, rawMention: string): PersonNode | undefined {
  const clean = rawMention.replace(/^@/, '').trim().toLowerCase();
  if (!clean) return undefined;
  // Exact full name or first name match first
  const exactFull = tree.persons.find((p) => fullName(p).toLowerCase() === clean);
  if (exactFull) return exactFull;
  const exactFirst = tree.persons.find((p) => p.firstName.toLowerCase() === clean);
  if (exactFirst) return exactFirst;
  return tree.persons.find((p) => fullName(p).toLowerCase().includes(clean));
}
