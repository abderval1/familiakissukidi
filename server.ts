import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { createSeedFamilyTree } from './src/shared/seedTree.ts';
import {
  computeKinship,
  findPersonByMention,
  fullName,
  splitFullName,
} from './src/shared/kinship.ts';
import type {
  ChatMessage,
  FamilyTree,
  PresenceUser,
  TreeRole,
  UserRelationInput,
  WsClientMessage,
  WsServerMessage,
} from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'trees.json');

const PRESENCE_COLORS = [
  '#0f766e',
  '#b45309',
  '#1d4ed8',
  '#be185d',
  '#4338ca',
  '#047857',
  '#c2410c',
];

// Persistent store of family trees
const trees = new Map<string, FamilyTree>();

function loadTreesFromDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, FamilyTree>;
      for (const [id, tree] of Object.entries(parsed)) {
        trees.set(id, tree);
      }
    }
  } catch (err) {
    console.error('Failed to load trees from disk:', err);
  }

  if (!trees.has('familia-kissukidi')) {
    trees.set('familia-kissukidi', createSeedFamilyTree('familia-kissukidi'));
    saveTreesToDisk();
  }
}

let saveTimer: NodeJS.Timeout | null = null;
function saveTreesToDisk() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const obj: Record<string, FamilyTree> = {};
      for (const [id, t] of trees.entries()) {
        obj[id] = t;
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(obj, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to save trees:', err);
    }
  }, 250);
}

loadTreesFromDisk();

function getOrCreateTree(id: string): FamilyTree {
  const cleanId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'familia-kissukidi';
  let tree = trees.get(cleanId);
  if (!tree) {
    tree = createSeedFamilyTree(cleanId);
    trees.set(cleanId, tree);
    saveTreesToDisk();
  }
  return tree;
}

// Gemini client (server-side only)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Express Setup
const app = express();
app.use(express.json({ limit: '15mb' }));

// REST API: Fetch or create tree
app.get('/api/trees/:id', (req, res) => {
  const tree = getOrCreateTree(req.params.id);
  res.json(tree);
});

// REST API: Pull missed messages since timestamp ("puxar no off")
app.get('/api/trees/:id/messages', (req, res) => {
  const tree = getOrCreateTree(req.params.id);
  const since = Number(req.query.since) || 0;
  const chatMessages = tree.chatMessages.filter((m) => m.timestamp > since);
  const privateMessages = (tree.privateMessages ?? []).filter(
    (m) => m.timestamp > since
  );
  res.json({
    chatMessages,
    privateMessages,
    serverTime: Date.now(),
  });
});

app.post('/api/trees', (req, res) => {
  const {
    title,
    rootLabel,
    founderFullName,
    founderFirstName,
    founderLastName,
    createdBy,
  } = req.body as {
    title?: string;
    rootLabel?: string;
    founderFullName?: string;
    founderFirstName?: string;
    founderLastName?: string;
    createdBy?: string;
  };
  if (!createdBy?.trim()) {
    res.status(400).json({ error: 'O nome de quem criou a raiz é obrigatório.' });
    return;
  }
  const creatorName = createdBy.trim().slice(0, 64);
  const slugBase = (title || 'arvore-familiar')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const newId = `${slugBase || 'arvore'}-${Math.random().toString(36).slice(2, 6)}`;
  const founderId = `p-${Date.now().toString(36)}`;
  const parsedName = founderFullName?.trim()
    ? splitFullName(founderFullName)
    : {
        firstName: founderFirstName?.trim() || 'Fundador',
        lastName: founderLastName?.trim() || '',
      };
  const firstName = parsedName.firstName || 'Fundador';
  const lastName = parsedName.lastName;

  const newTree: FamilyTree = {
    id: newId,
    title: title?.trim() || 'Nova Árvore Genealógica',
    rootLabel: rootLabel?.trim() || `${firstName} ${lastName}`.trim(),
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
      },
    ],
    relations: [],
    chatMessages: [
      {
        id: `m-${Date.now()}`,
        senderName: 'Assistente Genealógico',
        senderType: 'ai',
        text: `Árvore "${title?.trim() || 'Nova Árvore Genealógica'}" criada por ${creatorName}! Partilha o link para que qualquer pessoa possa colaborar em tempo real.`,
        timestamp: Date.now(),
      },
    ],
  };

  trees.set(newId, newTree);
  saveTreesToDisk();
  res.status(201).json(newTree);
});

// REST API: AI Kinship & Conversational Graph Assistant
app.post('/api/ai/chat', async (req, res) => {
  const { treeId, message, senderName } = req.body as {
    treeId: string;
    message: string;
    senderName?: string;
  };

  if (!treeId || !message?.trim()) {
    res.status(400).json({ error: 'treeId e message são obrigatórios.' });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Chave Gemini API não configurada no servidor (Settings > Secrets).',
    });
    return;
  }

  const tree = getOrCreateTree(treeId);

  // Extract @mentions and compute deterministic graph kinship facts
  const mentionMatches = Array.from(message.matchAll(/@([A-Za-zÀ-ÿ0-9_-]+)/g)).map((m) => m[1]);
  const mentionedPersons = mentionMatches
    .map((m) => findPersonByMention(tree, m))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const uniqueMentioned = Array.from(new Map(mentionedPersons.map((p) => [p.id, p])).values());

  const computedFacts: string[] = [];
  if (uniqueMentioned.length >= 2) {
    const [pA, pB] = uniqueMentioned;
    const ab = computeKinship(tree, pA.id, pB.id);
    const ba = computeKinship(tree, pB.id, pA.id);
    computedFacts.push(
      `Parentesco calculado por grafo de ${fullName(pA)} para ${fullName(pB)}: "${ab.sentence}" | Caminho: ${ab.explanation}`
    );
    computedFacts.push(
      `Parentesco inverso de ${fullName(pB)} para ${fullName(pA)}: "${ba.sentence}"`
    );
  } else if (uniqueMentioned.length === 1 && tree.rootPersonId) {
    const pA = uniqueMentioned[0];
    const rootP = tree.persons.find((p) => p.id === tree.rootPersonId);
    if (rootP && rootP.id !== pA.id) {
      const toRoot = computeKinship(tree, pA.id, rootP.id);
      computedFacts.push(
        `Relação de ${fullName(pA)} com a Raiz (${fullName(rootP)}): "${toRoot.sentence}" | Caminho: ${toRoot.explanation}`
      );
    }
  }

  const graphSummary = {
    treeTitle: tree.title,
    rootLabel: tree.rootLabel,
    rootPersonId: tree.rootPersonId,
    persons: tree.persons.map((p) => ({
      id: p.id,
      name: fullName(p),
      gender: p.gender,
      birthDate: p.birthDate,
      deathDate: p.deathDate,
      city: p.city,
      country: p.country,
      occupation: p.occupation,
    })),
    relations: tree.relations.map((r) => {
      const s = tree.persons.find((p) => p.id === r.sourceId);
      const t = tree.persons.find((p) => p.id === r.targetId);
      return {
        fromId: r.sourceId,
        fromName: s ? fullName(s) : r.sourceId,
        kind: r.kind,
        label: r.label,
        toId: r.targetId,
        toName: t ? fullName(t) : r.targetId,
      };
    }),
  };

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Utilizador (${senderName || 'Visitante'}): "${message}"

Factos determinísticos do grafo:
${computedFacts.length > 0 ? computedFacts.join('\n') : 'Nenhum par explícito calculado previamente.'}

Grafo familiar atual:
${JSON.stringify(graphSummary, null, 2)}`,
      config: {
        systemInstruction: `És o Assistente Genealógico Inteligente da aplicação Família Kissukidi. Responde SEMPRE em Português claro, natural e direto.
Regras:
1. Se o utilizador perguntar sobre parentesco entre duas pessoas (ex: "@Maria qual é o meu grau de parentesco com @Pedro?" ou "@João como estou ligado ao @Manuel?"), usa os factos determinísticos do grafo e responde de forma direta e natural (ex: "Pedro é teu primo em primeiro grau." ou "Manuel é o teu bisavô materno."). Se os dados no grafo mostrarem outro grau exato, diz o grau exato do grafo!
2. Inclui em highlightPersonIds os IDs das pessoas envolvidas ou no caminho de parentesco.
3. Se o utilizador pedir para ADICIONAR pessoas/familiares (ex: "@Carlos adiciona os filhos do João: Pedro e Marta", ou "adiciona os filhos do João" — se o utilizador mencionar nomes novos a adicionar, ou se pedir para encontrar/sugerir os filhos já existentes no grafo), verifica primeiro quem já está no grafo:
   - Se já existirem filhos de João no grafo e o pedido for apenas listar/confirmar ou ligar a Carlos, responde claramente quem foi encontrado e, se houver pessoas NOVAS para criar, coloca shouldProposeAddition = true e preenche proposedPersons e proposedRelations para o utilizador confirmar ("Deseja adicionar?").
   - Valores válidos para relationType em proposedRelations: 'Pai', 'Mãe', 'Filho', 'Filha', 'Marido', 'Esposa', 'Irmão', 'Irmã', 'Avô', 'Avó', 'Tio', 'Tia'. Lembra-te: "sourceIdOrTempId é [relationType] de targetIdOrTempId" (ex: se Pedro é Filho de João, sourceIdOrTempId="temp-1", targetIdOrTempId="p-joao", relationType="Filho").
4. Mantém a resposta concisa (1 a 4 frases).`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Resposta em Português para mostrar no chat da árvore.',
            },
            highlightPersonIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'IDs de pessoas do grafo relevantes para destacar no ecrã.',
            },
            shouldProposeAddition: {
              type: Type.BOOLEAN,
              description: 'True apenas quando o utilizador pediu para adicionar novas pessoas à árvore.',
            },
            proposedSummary: {
              type: Type.STRING,
              description: 'Resumo curto da proposta de adição, ex: "Adicionar 2 filhos a João".',
            },
            proposedPersons: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tempId: { type: Type.STRING },
                  firstName: { type: Type.STRING },
                  lastName: { type: Type.STRING },
                  gender: { type: Type.STRING, description: 'M, F, ou O' },
                  birthDate: { type: Type.STRING },
                  occupation: { type: Type.STRING },
                },
                required: ['tempId', 'firstName', 'lastName', 'gender'],
              },
            },
            proposedRelations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourceIdOrTempId: { type: Type.STRING },
                  targetIdOrTempId: { type: Type.STRING },
                  relationType: {
                    type: Type.STRING,
                    description:
                      'Pai, Mãe, Filho, Filha, Marido, Esposa, Irmão, Irmã, Avô, Avó, Tio, ou Tia',
                  },
                },
                required: ['sourceIdOrTempId', 'targetIdOrTempId', 'relationType'],
              },
            },
          },
          required: ['reply', 'highlightPersonIds', 'shouldProposeAddition'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    const parsed = JSON.parse(rawText) as {
      reply: string;
      highlightPersonIds?: string[];
      shouldProposeAddition?: boolean;
      proposedSummary?: string;
      proposedPersons?: Array<{
        tempId: string;
        firstName: string;
        lastName: string;
        gender: string;
        birthDate?: string;
        occupation?: string;
      }>;
      proposedRelations?: Array<{
        sourceIdOrTempId: string;
        targetIdOrTempId: string;
        relationType: string;
      }>;
    };

    // Also include deterministic kinship path IDs + animated steps if available
    const pathKinship =
      uniqueMentioned.length >= 2
        ? computeKinship(tree, uniqueMentioned[0].id, uniqueMentioned[1].id)
        : uniqueMentioned.length === 1 && tree.rootPersonId && tree.rootPersonId !== uniqueMentioned[0].id
          ? computeKinship(tree, tree.rootPersonId, uniqueMentioned[0].id)
          : null;

    const pathHighlightIds = pathKinship?.pathPersonIds ?? [];
    const mergedHighlights = Array.from(
      new Set([...(parsed.highlightPersonIds ?? []), ...pathHighlightIds])
    );

    const validRelTypes = new Set<string>([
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
    ]);

    const aiMessage: ChatMessage = {
      id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: 'Assistente Genealógico',
      senderType: 'ai',
      text: parsed.reply,
      timestamp: Date.now(),
      highlightPersonIds: mergedHighlights,
      ...(pathKinship?.steps && pathKinship.steps.length > 1
        ? { animatedPath: pathKinship.steps }
        : {}),
      ...(parsed.shouldProposeAddition &&
      parsed.proposedPersons &&
      parsed.proposedPersons.length > 0
        ? {
            actionStatus: 'pending' as const,
            proposedAction: {
              summary: parsed.proposedSummary || 'Adicionar membros sugeridos',
              newPersons: parsed.proposedPersons.map((p) => ({
                tempId: p.tempId,
                firstName: p.firstName,
                lastName: p.lastName,
                gender: p.gender === 'F' ? 'F' : p.gender === 'O' ? 'O' : 'M',
                birthDate: p.birthDate || '',
                occupation: p.occupation || '',
              })),
              newRelations: (parsed.proposedRelations ?? [])
                .filter((r) => validRelTypes.has(r.relationType))
                .map((r) => ({
                  sourceIdOrTempId: r.sourceIdOrTempId,
                  targetIdOrTempId: r.targetIdOrTempId,
                  relationType: r.relationType as UserRelationInput,
                })),
            },
          }
        : {}),
    };

    // Append AI message to tree chat and broadcast to WebSocket room
    tree.chatMessages.push(aiMessage);
    if (tree.chatMessages.length > 150) {
      tree.chatMessages = tree.chatMessages.slice(-150);
    }
    tree.updatedAt = Date.now();
    saveTreesToDisk();
    broadcastToRoom(treeId, { type: 'chat:post', message: aiMessage });

    res.json({ message: aiMessage });
  } catch (err: unknown) {
    console.error('Gemini API error:', err);
    const errMsg =
      err instanceof Error ? err.message : 'Erro ao consultar o assistente Gemini.';
    res.status(502).json({ error: errMsg });
  }
});

// REST API: Generate literary family story (#7)
app.post('/api/ai/story', async (req, res) => {
  const { treeId } = req.body as { treeId?: string };
  if (!treeId) {
    res.status(400).json({ error: 'treeId é obrigatório.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({ error: 'Chave Gemini API não configurada.' });
    return;
  }
  const tree = getOrCreateTree(treeId);
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Escreve uma crónica literária e emotiva em Português (3 a 4 parágrafos bem redigidos) contando a história desta família com base nos dados reais abaixo. Menciona origens, cidades/migrações, profissões e gerações reais sem inventar datas falsas.
Dados:
Título: ${tree.title}
Raiz: ${tree.rootLabel}
Membros: ${JSON.stringify(
        tree.persons.map((p) => ({
          nome: fullName(p),
          nascimento: p.birthDate,
          falecimento: p.deathDate,
          cidade: p.city,
          pais: p.country,
          ocupacao: p.occupation,
          notas: p.notes,
        }))
      )}
Relações: ${tree.relations.length}`,
      config: {
        systemInstruction:
          'És um historiador e cronista de famílias angolanas e lusófonas. Escreve em Português elegante, claro e respeitoso.',
      },
    });
    res.json({ story: (response.text ?? '').trim() });
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao gerar história familiar.',
    });
  }
});

// REST API: AI Photo Recognition (#10)
app.post('/api/ai/recognize-photo', async (req, res) => {
  const { treeId, imageDataUrl } = req.body as {
    treeId?: string;
    imageDataUrl?: string;
  };
  if (!treeId || !imageDataUrl) {
    res.status(400).json({ error: 'treeId e imageDataUrl são obrigatórios.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({ error: 'Chave Gemini API não configurada.' });
    return;
  }
  const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    res.status(400).json({ error: 'Formato de imagem inválido.' });
    return;
  }
  const tree = getOrCreateTree(treeId);
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          },
          {
            text: `Analisa esta fotografia de família. Descreve brevemente a época aproximada, cenário e quantas pessoas aparecem, e pergunta "Quem aparece nesta fotografia?" sugerindo candidatos prováveis da lista abaixo (por idade/género/descrição):
Membros da árvore: ${JSON.stringify(
              tree.persons.map((p) => ({
                id: p.id,
                nome: fullName(p),
                genero: p.gender,
                nascimento: p.birthDate,
                cidade: p.city,
              }))
            )}`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            description: { type: Type.STRING },
            suggestedPersonIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['question', 'description', 'suggestedPersonIds'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      question?: string;
      description?: string;
      suggestedPersonIds?: string[];
    };
    res.json({
      question: parsed.question || 'Quem aparece nesta fotografia?',
      description: parsed.description || '',
      suggestedPersonIds: parsed.suggestedPersonIds ?? [],
    });
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao analisar fotografia.',
    });
  }
});

// REST API: WhatsApp Family Mode parser (#11)
app.post('/api/ai/parse-whatsapp', async (req, res) => {
  const { treeId, text } = req.body as { treeId?: string; text?: string };
  if (!treeId || !text?.trim()) {
    res.status(400).json({ error: 'treeId e text são obrigatórios.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({ error: 'Chave Gemini API não configurada.' });
    return;
  }
  const tree = getOrCreateTree(treeId);
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Extrai todas as pessoas e ligações familiares desta conversa estilo WhatsApp, associando a pessoas já existentes quando o nome corresponder.
Texto WhatsApp:
"""
${text}
"""
Pessoas já existentes: ${JSON.stringify(
        tree.persons.map((p) => ({ id: p.id, nome: fullName(p), genero: p.gender }))
      )}`,
      config: {
        systemInstruction:
          'Converte mensagens informais de família em nós e relações genealógicas. Valores válidos de relationType: Pai, Mãe, Filho, Filha, Marido, Esposa, Irmão, Irmã, Avô, Avó, Tio, Tia.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            newPersons: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tempId: { type: Type.STRING },
                  firstName: { type: Type.STRING },
                  lastName: { type: Type.STRING },
                  gender: { type: Type.STRING },
                },
                required: ['tempId', 'firstName', 'lastName', 'gender'],
              },
            },
            newRelations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourceIdOrTempId: { type: Type.STRING },
                  targetIdOrTempId: { type: Type.STRING },
                  relationType: { type: Type.STRING },
                },
                required: ['sourceIdOrTempId', 'targetIdOrTempId', 'relationType'],
              },
            },
          },
          required: ['newPersons', 'newRelations'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err: unknown) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao interpretar mensagens WhatsApp.',
    });
  }
});

// Create HTTP server & attach WebSocket server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ClientMeta {
  ws: WebSocket;
  clientId: string;
  treeId: string | null;
  name: string;
  phone: string;
  color: string;
  role: TreeRole;
}

const clients = new Map<WebSocket, ClientMeta>();
const rooms = new Map<string, Set<WebSocket>>();

function getRoomPresence(treeId: string): PresenceUser[] {
  const room = rooms.get(treeId);
  if (!room) return [];
  const list: PresenceUser[] = [];
  for (const sock of room) {
    const meta = clients.get(sock);
    if (meta) {
      list.push({
        clientId: meta.clientId,
        name: meta.name,
        phone: meta.phone,
        color: meta.color,
        role: meta.role,
      });
    }
  }
  return list;
}

function sendWs(ws: WebSocket, payload: WsServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(treeId: string, payload: WsServerMessage, excludeWs?: WebSocket) {
  const room = rooms.get(treeId);
  if (!room) return;
  const serialized = JSON.stringify(payload);
  for (const sock of room) {
    if (sock !== excludeWs && sock.readyState === WebSocket.OPEN) {
      sock.send(serialized);
    }
  }
}

wss.on('connection', (ws) => {
  const clientId = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const color = PRESENCE_COLORS[Math.floor(Math.random() * PRESENCE_COLORS.length)];
  clients.set(ws, {
    ws,
    clientId,
    treeId: null,
    name: 'Visitante',
    phone: '',
    color,
    role: 'editor',
  });

  ws.on('message', (raw) => {
    let msg: WsClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as WsClientMessage;
    } catch {
      return;
    }

    const meta = clients.get(ws);
    if (!meta) return;

    if (msg.type === 'join') {
      // Leave previous room if any
      if (meta.treeId && rooms.has(meta.treeId)) {
        const oldRoom = rooms.get(meta.treeId)!;
        oldRoom.delete(ws);
        broadcastToRoom(meta.treeId, {
          type: 'presence:update',
          presence: getRoomPresence(meta.treeId),
        });
      }

      const tree = getOrCreateTree(msg.treeId);
      meta.treeId = tree.id;
      meta.name = msg.userName?.trim().slice(0, 32) || 'Colaborador';
      meta.phone = msg.userPhone?.trim().slice(0, 24) || '';
      meta.role = msg.role || tree.publicRole || 'editor';

      if (!rooms.has(tree.id)) {
        rooms.set(tree.id, new Set());
      }
      rooms.get(tree.id)!.add(ws);

      const presence = getRoomPresence(tree.id);
      sendWs(ws, { type: 'tree:sync', tree, presence });
      broadcastToRoom(tree.id, { type: 'presence:update', presence }, ws);
      return;
    }

    if (!meta.treeId) return;
    const tree = getOrCreateTree(meta.treeId);

    if (msg.type === 'profile:update') {
      meta.name = msg.userName?.trim().slice(0, 32) || meta.name;
      if (msg.userPhone !== undefined) {
        meta.phone = msg.userPhone.trim().slice(0, 24);
      }
      broadcastToRoom(tree.id, {
        type: 'presence:update',
        presence: getRoomPresence(tree.id),
      });
      return;
    }

    // Enforce viewer read-only safety on structural edits (allow chat, private chat, and comments)
    if (
      meta.role === 'viewer' &&
      msg.type !== 'chat:post' &&
      msg.type !== 'chat:private' &&
      msg.type !== 'person:comment'
    ) {
      sendWs(ws, { type: 'error', message: 'Modo Visualizador: sem permissão para editar.' });
      return;
    }

    switch (msg.type) {
      case 'person:upsert': {
        const cleanCreator = msg.person.createdBy?.trim();
        if (!cleanCreator) {
          sendWs(ws, {
            type: 'error',
            message: 'O nome de quem adicionou a pessoa é obrigatório.',
          });
          return;
        }
        const safePerson = { ...msg.person, createdBy: cleanCreator };
        const idx = tree.persons.findIndex((p) => p.id === safePerson.id);
        if (idx >= 0) {
          tree.persons[idx] = safePerson;
        } else {
          tree.persons.push(safePerson);
        }
        tree.updatedAt = Date.now();
        saveTreesToDisk();
        broadcastToRoom(tree.id, { type: 'person:upsert', person: safePerson }, ws);
        break;
      }
      case 'person:comment': {
        const person = tree.persons.find((p) => p.id === msg.personId);
        if (person) {
          const list = person.comments ?? [];
          if (!list.some((c) => c.id === msg.comment.id)) {
            person.comments = [...list, msg.comment];
            tree.updatedAt = Date.now();
            saveTreesToDisk();
            broadcastToRoom(
              tree.id,
              { type: 'person:comment', personId: msg.personId, comment: msg.comment },
              ws
            );
          }
        }
        break;
      }
      case 'person:media': {
        const person = tree.persons.find((p) => p.id === msg.personId);
        if (person) {
          const list = person.mediaItems ?? [];
          if (!list.some((m) => m.id === msg.media.id)) {
            person.mediaItems = [...list, msg.media];
            tree.updatedAt = Date.now();
            saveTreesToDisk();
            broadcastToRoom(
              tree.id,
              { type: 'person:media', personId: msg.personId, media: msg.media },
              ws
            );
          }
        }
        break;
      }
      case 'person:move': {
        const person = tree.persons.find((p) => p.id === msg.personId);
        if (person) {
          person.x = msg.x;
          person.y = msg.y;
          tree.updatedAt = Date.now();
          saveTreesToDisk();
          broadcastToRoom(
            tree.id,
            { type: 'person:move', personId: msg.personId, x: msg.x, y: msg.y },
            ws
          );
        }
        break;
      }
      case 'person:delete': {
        if (meta.role !== 'admin' && meta.role !== 'editor') return;
        tree.persons = tree.persons.filter((p) => p.id !== msg.personId);
        tree.relations = tree.relations.filter(
          (r) => r.sourceId !== msg.personId && r.targetId !== msg.personId
        );
        if (tree.rootPersonId === msg.personId) {
          tree.rootPersonId = tree.persons[0]?.id ?? null;
        }
        tree.updatedAt = Date.now();
        saveTreesToDisk();
        broadcastToRoom(tree.id, { type: 'person:delete', personId: msg.personId }, ws);
        break;
      }
      case 'relation:add': {
        const exists = tree.relations.some(
          (r) =>
            r.id === msg.relation.id ||
            (r.sourceId === msg.relation.sourceId &&
              r.targetId === msg.relation.targetId &&
              r.kind === msg.relation.kind)
        );
        if (!exists) {
          tree.relations.push(msg.relation);
          tree.updatedAt = Date.now();
          saveTreesToDisk();
          broadcastToRoom(tree.id, { type: 'relation:add', relation: msg.relation }, ws);
        }
        break;
      }
      case 'relation:delete': {
        tree.relations = tree.relations.filter((r) => r.id !== msg.relationId);
        tree.updatedAt = Date.now();
        saveTreesToDisk();
        broadcastToRoom(tree.id, { type: 'relation:delete', relationId: msg.relationId }, ws);
        break;
      }
      case 'tree:meta': {
        if (msg.patch.title !== undefined) tree.title = msg.patch.title;
        if (msg.patch.rootLabel !== undefined) tree.rootLabel = msg.patch.rootLabel;
        if (msg.patch.rootPersonId !== undefined) tree.rootPersonId = msg.patch.rootPersonId;
        if (msg.patch.rootCreatedBy !== undefined && msg.patch.rootCreatedBy.trim()) {
          tree.rootCreatedBy = msg.patch.rootCreatedBy.trim();
        }
        if (msg.patch.publicRole !== undefined && meta.role === 'admin') {
          tree.publicRole = msg.patch.publicRole;
        }
        tree.updatedAt = Date.now();
        saveTreesToDisk();
        broadcastToRoom(tree.id, { type: 'tree:meta', patch: msg.patch }, ws);
        break;
      }
      case 'layout:batch': {
        const posMap = new Map(msg.positions.map((p) => [p.id, p]));
        for (const p of tree.persons) {
          const updated = posMap.get(p.id);
          if (updated) {
            p.x = updated.x;
            p.y = updated.y;
          }
        }
        tree.updatedAt = Date.now();
        saveTreesToDisk();
        broadcastToRoom(tree.id, { type: 'layout:batch', positions: msg.positions }, ws);
        break;
      }
      case 'chat:post': {
        const already = tree.chatMessages.some((m) => m.id === msg.message.id);
        if (!already) {
          tree.chatMessages.push(msg.message);
          if (tree.chatMessages.length > 150) {
            tree.chatMessages = tree.chatMessages.slice(-150);
          }
          tree.updatedAt = Date.now();
          saveTreesToDisk();
          broadcastToRoom(tree.id, { type: 'chat:post', message: msg.message }, ws);
        }
        break;
      }
      case 'chat:private': {
        const pList = tree.privateMessages ?? [];
        if (!pList.some((m) => m.id === msg.message.id)) {
          const next = [...pList, msg.message];
          tree.privateMessages = next.length > 300 ? next.slice(-300) : next;
          tree.updatedAt = Date.now();
          saveTreesToDisk();
          broadcastToRoom(tree.id, { type: 'chat:private', message: msg.message }, ws);
        }
        break;
      }
      case 'chat:action_status': {
        const chatMsg = tree.chatMessages.find((m) => m.id === msg.messageId);
        if (chatMsg) {
          chatMsg.actionStatus = msg.status;
          tree.updatedAt = Date.now();
          saveTreesToDisk();
          broadcastToRoom(
            tree.id,
            { type: 'chat:action_status', messageId: msg.messageId, status: msg.status },
            ws
          );
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    const meta = clients.get(ws);
    if (meta?.treeId && rooms.has(meta.treeId)) {
      const room = rooms.get(meta.treeId)!;
      room.delete(ws);
      broadcastToRoom(meta.treeId, {
        type: 'presence:update',
        presence: getRoomPresence(meta.treeId),
      });
    }
    clients.delete(ws);
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Família Kissukidi server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
