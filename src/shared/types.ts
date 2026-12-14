export type Gender = 'M' | 'F' | 'O';

export type LifeStatus = 'alive' | 'deceased' | 'missing';

export type TreeLayoutMode = 'vertical' | 'horizontal' | 'radial' | 'organic';

export type TreeRole = 'viewer' | 'editor' | 'admin';

export type RelationKind =
  | 'parent_of'
  | 'spouse_of'
  | 'sibling_of'
  | 'grandparent_of'
  | 'uncle_aunt_of';

export type UserRelationInput =
  | 'Pai'
  | 'Mãe'
  | 'Filho'
  | 'Filha'
  | 'Marido'
  | 'Esposa'
  | 'Irmão'
  | 'Irmã'
  | 'Avô'
  | 'Avó'
  | 'Tio'
  | 'Tia';

export type MediaAttachmentType = 'photo' | 'audio' | 'video' | 'document';

export interface MediaAttachment {
  id: string;
  type: MediaAttachmentType;
  title: string;
  url: string;
  addedBy: string;
  timestamp: number;
}

export interface PersonComment {
  id: string;
  authorName: string;
  authorPhone?: string;
  text: string;
  timestamp: number;
}

export interface PersonNode {
  id: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  birthDate: string;
  deathDate: string;
  lifeStatus?: LifeStatus;
  city: string;
  country: string;
  photoUrl: string;
  occupation: string;
  notes: string;
  createdBy: string;
  x: number;
  y: number;
  mediaItems?: MediaAttachment[];
  comments?: PersonComment[];
}

export interface FamilyRelation {
  id: string;
  sourceId: string;
  targetId: string;
  kind: RelationKind;
  label: string;
}

export interface ProposedPersonDraft {
  tempId: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  birthDate?: string;
  lifeStatus?: LifeStatus;
  city?: string;
  country?: string;
  occupation?: string;
  notes?: string;
}

export interface ProposedRelationDraft {
  sourceIdOrTempId: string;
  targetIdOrTempId: string;
  relationType: UserRelationInput;
}

export interface ProposedAction {
  summary: string;
  newPersons: ProposedPersonDraft[];
  newRelations: ProposedRelationDraft[];
}

export interface AnimatedPathStep {
  personId: string;
  personName: string;
  relationLabel: string;
  direction: 'up' | 'down' | 'side' | 'spouse' | 'start';
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderPhone?: string;
  senderType: 'user' | 'ai';
  text: string;
  timestamp: number;
  highlightPersonIds?: string[];
  animatedPath?: AnimatedPathStep[];
  proposedAction?: ProposedAction;
  actionStatus?: 'pending' | 'accepted' | 'dismissed';
  pendingOffline?: boolean;
}

export interface PrivateChatMessage {
  id: string;
  senderName: string;
  senderPhone: string;
  recipientName: string;
  recipientPhone: string;
  text: string;
  timestamp: number;
  pendingOffline?: boolean;
}

export interface FamilyTree {
  id: string;
  title: string;
  rootLabel: string;
  rootPersonId: string | null;
  rootCreatedBy: string;
  publicRole: TreeRole;
  persons: PersonNode[];
  relations: FamilyRelation[];
  chatMessages: ChatMessage[];
  privateMessages?: PrivateChatMessage[];
  updatedAt: number;
}

export interface PresenceUser {
  clientId: string;
  name: string;
  phone?: string;
  color: string;
  role: TreeRole;
}

export interface KinshipResult {
  found: boolean;
  term: string;
  sentence: string;
  explanation: string;
  pathPersonIds: string[];
  pathRelationIds: string[];
  steps: AnimatedPathStep[];
}

export interface TimelineEvent {
  id: string;
  year: number;
  dateDisplay: string;
  type: 'birth' | 'death' | 'milestone';
  title: string;
  subtitle: string;
  personId: string;
  photoUrl?: string;
}

export interface GenealogyIssue {
  id: string;
  severity: 'error' | 'warning';
  title: string;
  description: string;
  personIds: string[];
}

export interface KinshipSuggestion {
  id: string;
  title: string;
  description: string;
  sourceId: string;
  targetId: string;
  relationType: UserRelationInput;
}

export type WsClientMessage =
  | { type: 'join'; treeId: string; userName: string; userPhone?: string; role: TreeRole }
  | { type: 'profile:update'; treeId: string; userName: string; userPhone?: string }
  | { type: 'person:upsert'; treeId: string; person: PersonNode }
  | { type: 'person:move'; treeId: string; personId: string; x: number; y: number }
  | { type: 'person:delete'; treeId: string; personId: string }
  | { type: 'person:comment'; treeId: string; personId: string; comment: PersonComment }
  | { type: 'person:media'; treeId: string; personId: string; media: MediaAttachment }
  | { type: 'relation:add'; treeId: string; relation: FamilyRelation }
  | { type: 'relation:delete'; treeId: string; relationId: string }
  | {
      type: 'tree:meta';
      treeId: string;
      patch: Partial<
        Pick<FamilyTree, 'title' | 'rootLabel' | 'rootPersonId' | 'rootCreatedBy' | 'publicRole'>
      >;
    }
  | { type: 'layout:batch'; treeId: string; positions: Array<{ id: string; x: number; y: number }> }
  | { type: 'chat:post'; treeId: string; message: ChatMessage }
  | { type: 'chat:private'; treeId: string; message: PrivateChatMessage }
  | {
      type: 'chat:action_status';
      treeId: string;
      messageId: string;
      status: 'accepted' | 'dismissed';
    };

export type WsServerMessage =
  | { type: 'tree:sync'; tree: FamilyTree; presence: PresenceUser[] }
  | { type: 'presence:update'; presence: PresenceUser[] }
  | { type: 'person:upsert'; person: PersonNode }
  | { type: 'person:move'; personId: string; x: number; y: number }
  | { type: 'person:delete'; personId: string }
  | { type: 'person:comment'; personId: string; comment: PersonComment }
  | { type: 'person:media'; personId: string; media: MediaAttachment }
  | { type: 'relation:add'; relation: FamilyRelation }
  | { type: 'relation:delete'; relationId: string }
  | {
      type: 'tree:meta';
      patch: Partial<
        Pick<FamilyTree, 'title' | 'rootLabel' | 'rootPersonId' | 'rootCreatedBy' | 'publicRole'>
      >;
    }
  | { type: 'layout:batch'; positions: Array<{ id: string; x: number; y: number }> }
  | { type: 'chat:post'; message: ChatMessage }
  | { type: 'chat:private'; message: PrivateChatMessage }
  | { type: 'chat:action_status'; messageId: string; status: 'accepted' | 'dismissed' }
  | { type: 'error'; message: string };
