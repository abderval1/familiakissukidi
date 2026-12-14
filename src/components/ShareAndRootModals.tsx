import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, Copy, Crown, Download, Globe, LogOut, Plus, Shield, Upload, X } from 'lucide-react';
import { fullName } from '../shared/kinship.ts';
import type { FamilyTree, TreeRole } from '../shared/types.ts';

interface ShareModalProps {
  tree: FamilyTree;
  currentRole: TreeRole;
  userName: string;
  userPhone: string;
  onUpdateProfile: (name: string, phone: string) => void;
  onLogoutProfile: () => void;
  onUpdatePublicRole: (role: TreeRole) => void;
  onImportTree: (tree: FamilyTree) => void;
  onClose: () => void;
}

export function ShareModal({
  tree,
  currentRole,
  userName,
  userPhone,
  onUpdateProfile,
  onLogoutProfile,
  onUpdatePublicRole,
  onImportTree,
  onClose,
}: ShareModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [localName, setLocalName] = useState(userName);
  const [localPhone, setLocalPhone] = useState(userPhone);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const baseUrl = `${window.location.origin}/?tree=${encodeURIComponent(tree.id)}`;

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(tree, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tree.id}-backup.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string) as FamilyTree;
        if (!Array.isArray(parsed.persons) || !Array.isArray(parsed.relations)) {
          setImportStatus('Ficheiro inválido.');
          return;
        }
        onImportTree(parsed);
        setImportStatus(`Árvore importada (${parsed.persons.length} membros).`);
      } catch {
        setImportStatus('Não foi possível ler o ficheiro JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const copyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const roles: Array<{
    role: TreeRole;
    title: string;
    desc: string;
    url: string;
  }> = [
    {
      role: 'viewer',
      title: 'Visualizador',
      desc: 'Apenas ver a árvore, pesquisar e consultar a IA',
      url: `${baseUrl}&role=viewer`,
    },
    {
      role: 'editor',
      title: 'Editor',
      desc: 'Adicionar, ligar e arrastar pessoas em tempo real',
      url: `${baseUrl}&role=editor`,
    },
    {
      role: 'admin',
      title: 'Administrador',
      desc: 'Alterar tudo, mudar a raiz e gerir permissões',
      url: `${baseUrl}&role=admin`,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Partilhar Árvore Colaborativa
            </h3>
            <p className="text-xs text-slate-500">
              Sem necessidade de criar conta — qualquer pessoa com o link entra direto.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Your display name & phone */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                A tua identificação (Nome e Telefone)
              </label>
              <button
                type="button"
                onClick={() => {
                  onLogoutProfile();
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-3 w-3" />
                Trocar utilizador
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={localName}
                onChange={(e) => setLocalName(e.target.value)}
                placeholder="Nome completo"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <input
                type="tel"
                value={localPhone}
                onChange={(e) => setLocalPhone(e.target.value)}
                placeholder="Telefone"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (localName.trim() && localPhone.trim()) {
                    onUpdateProfile(localName, localPhone);
                  }
                }}
                className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Atualizar Perfil
              </button>
            </div>
          </div>

          {/* Public Link (No Login) */}
          <div className="rounded-xl border border-teal-700/20 bg-teal-50/50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-teal-700" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Link Público (Sem Login)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Permissão padrão: {tree.publicRole === 'viewer' ? 'Visualizador' : tree.publicRole === 'admin' ? 'Administrador' : 'Editor'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyLink('public', baseUrl)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 shrink-0"
              >
                {copiedKey === 'public' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar Link
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Permission Links Matrix */}
          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-slate-500" />
              Links por Nível de Permissão
            </p>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {roles.map((r) => (
                <div
                  key={r.role}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      {r.title}
                    </p>
                    <p className="text-[11px] text-slate-500">{r.desc}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {currentRole === 'admin' && (
                      <button
                        type="button"
                        onClick={() => onUpdatePublicRole(r.role)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium ${
                          tree.publicRole === r.role
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        {tree.publicRole === r.role ? 'Padrão' : 'Tornar padrão'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyLink(r.role, r.url)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedKey === r.role ? (
                        <Check className="h-3.5 w-3.5 text-teal-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copiar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Backup & Cross-Device Transfer */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <p className="text-xs font-semibold text-slate-900">
              Cópia de Segurança e Transferência (PC ↔ Telemóvel / Vercel)
            </p>
            <p className="text-[11px] text-slate-500">
              Exporta a tua árvore atual em JSON ou importa um backup para sincronizar manualmente entre ambientes.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar Árvore (.json)
              </button>
              {currentRole !== 'viewer' && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" />
                  Importar (.json)
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportJson}
                    className="hidden"
                  />
                </label>
              )}
            </div>
            {importStatus && (
              <p className="text-[11px] font-medium text-teal-800">{importStatus}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface RootEditModalProps {
  tree: FamilyTree;
  canEdit: boolean;
  onSave: (patch: {
    title: string;
    rootLabel: string;
    rootPersonId: string | null;
    rootCreatedBy: string;
  }) => void;
  onClose: () => void;
}

export function RootEditModal({
  tree,
  canEdit,
  onSave,
  onClose,
}: RootEditModalProps) {
  const [title, setTitle] = useState(tree.title);
  const [rootLabel, setRootLabel] = useState(tree.rootLabel);
  const [rootPersonId, setRootPersonId] = useState<string>(tree.rootPersonId ?? '');
  const [rootCreatedBy, setRootCreatedBy] = useState<string>(tree.rootCreatedBy ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !rootCreatedBy.trim()) return;
    onSave({
      title: title.trim() || tree.title,
      rootLabel: rootLabel.trim() || tree.rootLabel,
      rootPersonId: rootPersonId || null,
      rootCreatedBy: rootCreatedBy.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-teal-700" />
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Raiz Editável da Árvore
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nome da Raiz (ex: Bisavô Manuel, Família Kissukidi, Tronco Familiar de Angola)
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={rootLabel}
              onChange={(e) => setRootLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Título Completo da Árvore
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Pessoa Âncora (Raiz do Grafo)
            </label>
            <select
              disabled={!canEdit}
              value={rootPersonId}
              onChange={(e) => setRootPersonId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {tree.persons.map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Adicionado na raiz por *
            </label>
            <input
              type="text"
              required
              disabled={!canEdit}
              value={rootCreatedBy}
              onChange={(e) => setRootCreatedBy(e.target.value)}
              placeholder="Obrigatório — quem adicionou/definiu esta raiz"
              className="w-full rounded-xl border border-teal-700/30 bg-teal-50/30 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Fechar
            </button>
            {canEdit && (
              <button
                type="submit"
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                Atualizar Raiz
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

interface NewTreeModalProps {
  defaultCreatorName: string;
  onCreateTree: (data: {
    title: string;
    rootLabel: string;
    founderFullName: string;
    createdBy: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function NewTreeModal({
  defaultCreatorName,
  onCreateTree,
  onClose,
}: NewTreeModalProps) {
  const [title, setTitle] = useState('');
  const [rootLabel, setRootLabel] = useState('');
  const [founderFullName, setFounderFullName] = useState('');
  const [createdBy, setCreatedBy] = useState(defaultCreatorName);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !founderFullName.trim() || !createdBy.trim()) return;
    setSubmitting(true);
    try {
      await onCreateTree({
        title: title.trim(),
        rootLabel: rootLabel.trim() || founderFullName.trim(),
        founderFullName: founderFullName.trim(),
        createdBy: createdBy.trim(),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-display text-lg font-semibold text-slate-900">
            Criar Nova Árvore Familiar
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Título da Árvore *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Tronco Familiar de Angola"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Etiqueta da Raiz
            </label>
            <input
              type="text"
              value={rootLabel}
              onChange={(e) => setRootLabel(e.target.value)}
              placeholder="Ex: Bisavô António"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nome completo da Pessoa Raiz *
            </label>
            <input
              type="text"
              required
              value={founderFullName}
              onChange={(e) => setFounderFullName(e.target.value)}
              placeholder="Ex: António Silva"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Adicionado na raiz por (teu nome) *
            </label>
            <input
              type="text"
              required
              value={createdBy}
              onChange={(e) => setCreatedBy(e.target.value)}
              placeholder="Obrigatório — Ex: João Kissukidi"
              className="w-full rounded-xl border border-teal-700/30 bg-teal-50/30 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Criar e Partilhar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
