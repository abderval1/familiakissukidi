import type {
  AnimatedPathStep,
  FamilyRelation,
  FamilyTree,
  Gender,
  GenealogyIssue,
  KinshipResult,
  KinshipSuggestion,
  LifeStatus,
  PersonNode,
  RelationKind,
  TimelineEvent,
  UserRelationInput,
} from './types.ts';

export function resolveLifeStatus(
  p: Pick<PersonNode, 'lifeStatus' | 'deathDate'>
): LifeStatus {
  if (p.lifeStatus === 'alive' || p.lifeStatus === 'deceased' || p.lifeStatus === 'missing') {
    return p.lifeStatus;
  }
  return p.deathDate.trim() ? 'deceased' : 'alive';
}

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
      steps: [],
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
      steps: [
        {
          personId: fromPersonId,
          personName: fullName(fromPerson),
          relationLabel: 'Início',
          direction: 'start',
        },
      ],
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
      steps: [],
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

  const animSteps: AnimatedPathStep[] = [
    {
      personId: fromPerson.id,
      personName: fullName(fromPerson),
      relationLabel: 'Origem',
      direction: 'start',
    },
  ];
  bestState.steps.forEach((step, idx) => {
    const p = personMap.get(step.neighborId);
    let label = 'Familiar';
    if (step.direction === 'up') {
      label = p?.gender === 'F' ? 'Mãe' : 'Pai';
    } else if (step.direction === 'down') {
      label = p?.gender === 'F' ? 'Filha' : 'Filho';
    } else if (step.direction === 'spouse') {
      label = p?.gender === 'F' ? 'Esposa' : 'Marido';
    } else if (step.direction === 'side') {
      label = p?.gender === 'F' ? 'Irmã' : 'Irmão';
    }
    animSteps.push({
      personId: step.neighborId,
      personName: p ? fullName(p) : step.neighborId,
      relationLabel: idx === bestState.steps.length - 1 ? `${label} (${term})` : label,
      direction: step.direction,
    });
  });

  return {
    found: true,
    term: term.charAt(0).toUpperCase() + term.slice(1),
    sentence,
    explanation,
    pathPersonIds: bestState.pathPersons,
    pathRelationIds: bestState.pathRelations,
    steps: animSteps,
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

export function extractYearNumber(dateStr: string): number | null {
  if (!dateStr) return null;
  const match = dateStr.match(/\d{4}/);
  return match ? parseInt(match[0], 10) : null;
}

export function getInstantPersonSummary(
  tree: FamilyTree,
  personId: string,
  referencePersonId?: string | null
): {
  kinshipTerm: string;
  lineageLines: string[];
} {
  const personMap = new Map(tree.persons.map((p) => [p.id, p]));
  const person = personMap.get(personId);
  if (!person) return { kinshipTerm: '', lineageLines: [] };

  const refId =
    referencePersonId && personMap.has(referencePersonId)
      ? referencePersonId
      : tree.rootPersonId ?? tree.persons[0]?.id ?? null;

  let kinshipTerm = 'Membro da árvore';
  if (refId === personId) {
    kinshipTerm = refId === tree.rootPersonId ? 'Raiz da árvore' : 'Pessoa selecionada (Eu)';
  } else if (refId) {
    const res = computeKinship(tree, refId, personId);
    kinshipTerm = res.found ? res.term : 'Ligação indireta';
  }

  const lineageLines: string[] = [];
  const parents = tree.relations
    .filter((r) => r.kind === 'parent_of' && r.targetId === personId)
    .map((r) => personMap.get(r.sourceId))
    .filter((p): p is PersonNode => Boolean(p));

  if (parents.length > 0) {
    const prefix = person.gender === 'F' ? 'Filha de' : 'Filho de';
    lineageLines.push(`${prefix} ${parents.map((p) => fullName(p)).join(' e ')}`);

    const grandparents = parents.flatMap((parent) =>
      tree.relations
        .filter((r) => r.kind === 'parent_of' && r.targetId === parent.id)
        .map((r) => personMap.get(r.sourceId))
        .filter((gp): gp is PersonNode => Boolean(gp))
    );
    const uniqueGp = Array.from(new Map(grandparents.map((g) => [g.id, g])).values());
    if (uniqueGp.length > 0) {
      const gpPrefix = person.gender === 'F' ? 'Neta de' : 'Neto de';
      lineageLines.push(`${gpPrefix} ${uniqueGp.slice(0, 2).map((g) => fullName(g)).join(' e ')}`);
    }
  }

  return { kinshipTerm, lineageLines };
}

export function auditGenealogy(tree: FamilyTree): {
  issues: GenealogyIssue[];
  suggestions: KinshipSuggestion[];
} {
  const issues: GenealogyIssue[] = [];
  const suggestions: KinshipSuggestion[] = [];
  const personMap = new Map(tree.persons.map((p) => [p.id, p]));

  // 1. Birth vs Death & impossible age checks
  for (const p of tree.persons) {
    const birth = extractYearNumber(p.birthDate);
    const death = extractYearNumber(p.deathDate);
    if (birth && death && death < birth) {
      issues.push({
        id: `issue-death-${p.id}`,
        severity: 'error',
        title: `Data inválida para ${fullName(p)}`,
        description: `O falecimento (${death}) está registado antes do nascimento (${birth}).`,
        personIds: [p.id],
      });
    }
    if (birth && resolveLifeStatus(p) === 'alive' && new Date().getFullYear() - birth > 118) {
      issues.push({
        id: `issue-age-${p.id}`,
        severity: 'warning',
        title: `Idade invulgar para ${fullName(p)}`,
        description: `Nasceu em ${birth} e ainda consta em vida.`,
        personIds: [p.id],
      });
    }
  }

  // 2. Parent/Child chronological & cycle checks
  const childrenByParent = new Map<string, string[]>();
  const parentsByChild = new Map<string, string[]>();

  for (const rel of tree.relations) {
    if (rel.kind !== 'parent_of') continue;
    const parent = personMap.get(rel.sourceId);
    const child = personMap.get(rel.targetId);
    if (!parent || !child) continue;

    if (!childrenByParent.has(parent.id)) childrenByParent.set(parent.id, []);
    childrenByParent.get(parent.id)!.push(child.id);

    if (!parentsByChild.has(child.id)) parentsByChild.set(child.id, []);
    parentsByChild.get(child.id)!.push(parent.id);

    const pBirth = extractYearNumber(parent.birthDate);
    const pDeath = extractYearNumber(parent.deathDate);
    const cBirth = extractYearNumber(child.birthDate);

    if (pBirth && cBirth) {
      const diff = cBirth - pBirth;
      if (diff <= 0) {
        issues.push({
          id: `issue-before-${rel.id}`,
          severity: 'error',
          title: `${fullName(child)} nasceu antes do progenitor`,
          description: `${fullName(child)} (${cBirth}) não pode nascer antes ou no mesmo ano de ${fullName(parent)} (${pBirth}).`,
          personIds: [parent.id, child.id],
        });
      } else if (diff < 12) {
        issues.push({
          id: `issue-young-${rel.id}`,
          severity: 'error',
          title: `Idade parental improvável (${diff} anos)`,
          description: `${fullName(parent)} teria apenas ${diff} anos quando ${fullName(child)} nasceu.`,
          personIds: [parent.id, child.id],
        });
      }
    }

    if (pDeath && cBirth && cBirth > pDeath + 1) {
      issues.push({
        id: `issue-afterdeath-${rel.id}`,
        severity: 'error',
        title: `Nascimento após falecimento`,
        description: `${fullName(child)} nasceu em ${cBirth}, mas ${fullName(parent)} faleceu em ${pDeath}.`,
        personIds: [parent.id, child.id],
      });
    }
  }

  // 3. Detect cycles in parent_of graph
  for (const rel of tree.relations) {
    if (rel.kind !== 'parent_of') continue;
    const reverseExists = tree.relations.some(
      (other) =>
        other.kind === 'parent_of' &&
        other.sourceId === rel.targetId &&
        other.targetId === rel.sourceId
    );
    if (reverseExists && rel.sourceId < rel.targetId) {
      const a = personMap.get(rel.sourceId);
      const b = personMap.get(rel.targetId);
      if (a && b) {
        issues.push({
          id: `issue-cycle-${rel.sourceId}-${rel.targetId}`,
          severity: 'error',
          title: 'Ciclo direto Pai ↔ Filho',
          description: `${fullName(a)} e ${fullName(b)} estão ligados simultaneamente como pai/mãe e filho/a um do outro.`,
          personIds: [a.id, b.id],
        });
      }
    }
  }

  // 4. Auto-discover siblings sharing the same parent(s)
  const seenSiblingPairs = new Set<string>();
  for (const [parentId, childIds] of childrenByParent.entries()) {
    if (childIds.length < 2) continue;
    const parent = personMap.get(parentId);
    for (let i = 0; i < childIds.length; i++) {
      for (let j = i + 1; j < childIds.length; j++) {
        const aId = childIds[i];
        const bId = childIds[j];
        const key = aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
        if (seenSiblingPairs.has(key)) continue;
        seenSiblingPairs.add(key);

        const alreadySiblings = tree.relations.some(
          (r) =>
            r.kind === 'sibling_of' &&
            ((r.sourceId === aId && r.targetId === bId) ||
              (r.sourceId === bId && r.targetId === aId))
        );
        if (!alreadySiblings) {
          const a = personMap.get(aId);
          const b = personMap.get(bId);
          if (a && b) {
            suggestions.push({
              id: `sug-sib-${key}`,
              title: `${a.firstName} e ${b.firstName} são irmãos`,
              description: `Partilham o mesmo progenitor (${parent ? fullName(parent) : 'registado'}) mas ainda não têm ligação direta de irmandade.`,
              sourceId: a.id,
              targetId: b.id,
              relationType: a.gender === 'F' ? 'Irmã' : 'Irmão',
            });
          }
        }
      }
    }
  }

  // 5. Auto-discover spouses sharing the same child
  const seenSpousePairs = new Set<string>();
  for (const [, parentIds] of parentsByChild.entries()) {
    if (parentIds.length < 2) continue;
    for (let i = 0; i < parentIds.length; i++) {
      for (let j = i + 1; j < parentIds.length; j++) {
        const aId = parentIds[i];
        const bId = parentIds[j];
        const key = aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
        if (seenSpousePairs.has(key)) continue;
        seenSpousePairs.add(key);

        const alreadySpouse = tree.relations.some(
          (r) =>
            r.kind === 'spouse_of' &&
            ((r.sourceId === aId && r.targetId === bId) ||
              (r.sourceId === bId && r.targetId === aId))
        );
        if (!alreadySpouse) {
          const a = personMap.get(aId);
          const b = personMap.get(bId);
          if (a && b) {
            suggestions.push({
              id: `sug-sp-${key}`,
              title: `Ligar ${a.firstName} e ${b.firstName} como cônjuges`,
              description: `Ambos aparecem como pais do mesmo filho na árvore.`,
              sourceId: a.id,
              targetId: b.id,
              relationType: a.gender === 'F' ? 'Esposa' : 'Marido',
            });
          }
        }
      }
    }
  }

  return { issues, suggestions };
}

export function getDescendantIds(tree: FamilyTree, ancestorId: string): string[] {
  const visited = new Set<string>();
  const queue = [ancestorId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const rel of tree.relations) {
      if (rel.kind === 'parent_of' && rel.sourceId === cur && !visited.has(rel.targetId)) {
        visited.add(rel.targetId);
        queue.push(rel.targetId);
      }
    }
  }
  return Array.from(visited);
}

export function getAncestorIds(tree: FamilyTree, descendantId: string): string[] {
  const visited = new Set<string>();
  const queue = [descendantId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const rel of tree.relations) {
      if (rel.kind === 'parent_of' && rel.targetId === cur && !visited.has(rel.sourceId)) {
        visited.add(rel.sourceId);
        queue.push(rel.sourceId);
      }
    }
  }
  return Array.from(visited);
}

export function searchByKinshipQuery(
  tree: FamilyTree,
  rawQuery: string,
  referencePersonId?: string | null
): { title: string; personIds: string[] } | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;

  const refId = referencePersonId ?? tree.rootPersonId ?? tree.persons[0]?.id ?? null;

  if (/\b(vivos|viva|família viva|familia viva)\b/.test(q)) {
    const ids = tree.persons
      .filter((p) => resolveLifeStatus(p) === 'alive')
      .map((p) => p.id);
    return { title: `Membros vivos (${ids.length})`, personIds: ids };
  }

  if (/\bprimos?\b/.test(q) && refId) {
    const refPerson = tree.persons.find((p) => p.id === refId);
    const cousinIds = tree.persons
      .filter((p) => {
        if (p.id === refId) return false;
        const k = computeKinship(tree, refId, p.id);
        return k.found && /prim[oa]/i.test(k.term);
      })
      .map((p) => p.id);
    return {
      title: `Primos de ${refPerson?.firstName ?? 'referência'} (${cousinIds.length})`,
      personIds: cousinIds,
    };
  }

  const descMatch = q.match(/descendentes\s+(?:d[eoa]s?\s+)?@?([a-zà-ÿ0-9_-]+)/i);
  if (descMatch) {
    const target = findPersonByMention(tree, descMatch[1]);
    if (target) {
      const ids = getDescendantIds(tree, target.id);
      const livingOnly = /vivos/.test(q);
      const filtered = livingOnly
        ? ids.filter((id) => {
            const p = tree.persons.find((item) => item.id === id);
            return p ? resolveLifeStatus(p) === 'alive' : false;
          })
        : ids;
      return {
        title: `Descendentes ${livingOnly ? 'vivos ' : ''}de ${target.firstName} (${filtered.length})`,
        personIds: [target.id, ...filtered],
      };
    }
  }

  const ancMatch = q.match(/ancestrais\s+(?:d[eoa]s?\s+)?@?([a-zà-ÿ0-9_-]+)/i);
  if (ancMatch) {
    const target = findPersonByMention(tree, ancMatch[1]);
    if (target) {
      const ids = getAncestorIds(tree, target.id);
      return {
        title: `Ancestrais de ${target.firstName} (${ids.length})`,
        personIds: [target.id, ...ids],
      };
    }
  }

  const childMatch = q.match(/filh[oa]s\s+(?:d[eoa]s?\s+)?@?([a-zà-ÿ0-9_-]+)/i);
  if (childMatch) {
    const target = findPersonByMention(tree, childMatch[1]);
    if (target) {
      const ids = tree.relations
        .filter((r) => r.kind === 'parent_of' && r.sourceId === target.id)
        .map((r) => r.targetId);
      return {
        title: `Filhos de ${target.firstName} (${ids.length})`,
        personIds: [target.id, ...ids],
      };
    }
  }

  return null;
}

export function parseWhatsAppFamilyText(
  tree: FamilyTree,
  rawText: string,
  createdBy: string
): {
  newPersons: PersonNode[];
  newRelations: FamilyRelation[];
  summaryLines: string[];
} {
  const lines = rawText
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  const allKnown = [...tree.persons];
  const newPersons: PersonNode[] = [];
  const newRelations: FamilyRelation[] = [];
  const summaryLines: string[] = [];

  const findOrCreatePerson = (nameStr: string, defaultGender: Gender): PersonNode => {
    const clean = nameStr.replace(/^@/, '').replace(/[.!?]+$/, '').trim();
    const existing =
      allKnown.find((p) => fullName(p).toLowerCase() === clean.toLowerCase()) ??
      allKnown.find((p) => p.firstName.toLowerCase() === clean.toLowerCase());
    if (existing) return existing;

    const split = splitFullName(clean);
    const created: PersonNode = {
      id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      firstName: split.firstName || clean,
      lastName: split.lastName || '',
      gender: defaultGender,
      birthDate: '',
      deathDate: '',
      city: '',
      country: '',
      photoUrl: '',
      occupation: '',
      notes: 'Importado via Modo Família WhatsApp',
      createdBy: createdBy.trim() || 'WhatsApp',
      x: 240 + (allKnown.length % 4) * 240,
      y: 160 + Math.floor(allKnown.length / 4) * 200,
    };
    allKnown.push(created);
    newPersons.push(created);
    return created;
  };

  const relationRules: Array<{
    regex: RegExp;
    relType: UserRelationInput;
    fromGender: Gender;
  }> = [
    { regex: /^(.+?)\s+(?:é|e)\s+filho\s+d[eoa]\s+(.+)$/i, relType: 'Filho', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+filha\s+d[eoa]\s+(.+)$/i, relType: 'Filha', fromGender: 'F' },
    { regex: /^(.+?)\s+(?:é|e)\s+pai\s+d[eoa]\s+(.+)$/i, relType: 'Pai', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+m[ãa]e\s+d[eoa]\s+(.+)$/i, relType: 'Mãe', fromGender: 'F' },
    { regex: /^(.+?)\s+(?:é|e)\s+irm[ãa]o\s+d[eoa]\s+(.+)$/i, relType: 'Irmão', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+irm[ãa]\s+d[eoa]\s+(.+)$/i, relType: 'Irmã', fromGender: 'F' },
    { regex: /^(.+?)\s+(?:é|e)\s+esposa\s+d[eoa]\s+(.+)$/i, relType: 'Esposa', fromGender: 'F' },
    { regex: /^(.+?)\s+(?:é|e)\s+(?:marido|esposo)\s+d[eoa]\s+(.+)$/i, relType: 'Marido', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+av[ôo]\s+d[eoa]\s+(.+)$/i, relType: 'Avô', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+av[óo]\s+d[eoa]\s+(.+)$/i, relType: 'Avó', fromGender: 'F' },
    { regex: /^(.+?)\s+(?:é|e)\s+tio\s+d[eoa]\s+(.+)$/i, relType: 'Tio', fromGender: 'M' },
    { regex: /^(.+?)\s+(?:é|e)\s+tia\s+d[eoa]\s+(.+)$/i, relType: 'Tia', fromGender: 'F' },
  ];

  for (const line of lines) {
    for (const rule of relationRules) {
      const m = line.match(rule.regex);
      if (m) {
        const subject = findOrCreatePerson(m[1], rule.fromGender);
        const object = findOrCreatePerson(m[2], 'M');
        if (subject.id !== object.id) {
          const norm = normalizeRelationInput(subject, object, rule.relType);
          const duplicate =
            tree.relations.some(
              (r) =>
                r.sourceId === norm.sourceId &&
                r.targetId === norm.targetId &&
                r.kind === norm.kind
            ) ||
            newRelations.some(
              (r) =>
                r.sourceId === norm.sourceId &&
                r.targetId === norm.targetId &&
                r.kind === norm.kind
            );
          if (!duplicate) {
            newRelations.push({
              id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              sourceId: norm.sourceId,
              targetId: norm.targetId,
              kind: norm.kind,
              label: norm.label,
            });
            summaryLines.push(`${fullName(subject)} (${rule.relType} de ${fullName(object)})`);
          }
        }
        break;
      }
    }
  }

  return { newPersons, newRelations, summaryLines };
}

export function generateLocalFamilyStory(tree: FamilyTree): string {
  const rootPerson =
    tree.persons.find((p) => p.id === tree.rootPersonId) ?? tree.persons[0];
  const cities = Array.from(
    new Set(tree.persons.map((p) => p.city.trim()).filter(Boolean))
  );
  const countries = Array.from(
    new Set(tree.persons.map((p) => p.country.trim()).filter(Boolean))
  );
  const years = tree.persons
    .map((p) => extractYearNumber(p.birthDate))
    .filter((y): y is number => Boolean(y))
    .sort((a, b) => a - b);
  const livingCount = tree.persons.filter((p) => resolveLifeStatus(p) === 'alive').length;
  const occupations = Array.from(
    new Set(tree.persons.map((p) => p.occupation.trim()).filter(Boolean))
  ).slice(0, 5);

  const rootOrigin = rootPerson
    ? [rootPerson.city, rootPerson.country].filter(Boolean).join(', ')
    : '';

  const p1 = rootPerson
    ? `A história da ${tree.title} tem como marco fundador ${fullName(rootPerson)}${
        rootOrigin ? `, com raízes em ${rootOrigin}` : ''
      }${years[0] ? ` (desde ${years[0]})` : ''}.`
    : `A árvore ${tree.title} reúne a memória viva de ${tree.persons.length} familiares.`;

  const p2 =
    cities.length > 1
      ? `Ao longo das gerações, os ramos da família expandiram-se por ${cities.join(', ')}${
          countries.length > 0 ? ` (${countries.join(' e ')})` : ''
        }, ligando histórias, culturas e reencontros.`
      : cities.length === 1
        ? `A linhagem mantém fortes laços com ${cities[0]}${countries[0] ? `, ${countries[0]}` : ''}.`
        : '';

  const p3 = `Hoje a árvore conta com ${tree.persons.length} membros registados (${livingCount} atualmente vivos) e ${tree.relations.length} ligações familiares.${
    occupations.length > 0
      ? ` Entre os percursos profissionais destacam-se áreas como ${occupations.join(', ')}.`
      : ''
  }`;

  return [p1, p2, p3].filter(Boolean).join('\n\n');
}
