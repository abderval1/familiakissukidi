import type { FamilyTree } from './types.ts';

export function createSeedFamilyTree(id = 'familia-kissukidi'): FamilyTree {
  return {
    id,
    title: 'Família Kissukidi · Tronco Familiar de Angola',
    rootLabel: 'Bisavô Manuel Kissukidi',
    rootPersonId: 'p-manuel',
    rootCreatedBy: 'Agostinho do Rosário',
    publicRole: 'editor',
    updatedAt: Date.now(),
    persons: [
      {
        id: 'p-manuel',
        firstName: 'Kissukidi',
        lastName: '',
        gender: 'M',
        birthDate: '1930-04-12',
        deathDate: '',
        lifeStatus: 'deceased',
        city: 'Luanda',
        country: 'Angola',
        photoUrl: '',
        occupation: 'Arquitecto Naval e Patriarca',
        notes: 'Fundador do ramo principal da familia Kissukidi',
        createdBy: 'Agostinho do Rosário',
        x: 240,
        y: 120,
        mediaItems: [],
        comments: [],
      },
    ],
    relations: [],
    chatMessages: [
      {
        id: 'm-welcome',
        senderName: 'Assistente Genealógico',
        senderType: 'ai',
        text: 'Bem-vindos ao chat público da Família Kissukidi! Regista o teu nome e telefone para conversar em tempo real, puxar familiares no off ou perguntar à IA (ex: "@Maria qual é o meu grau de parentesco com @Pedro?").',
        timestamp: Date.now() - 120000,
      },
    ],
    privateMessages: [],
  };
}
