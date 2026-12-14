import { useState, type FormEvent } from 'react';
import { ArrowRight, Phone, User } from 'lucide-react';

interface LoginGateModalProps {
  treeTitle: string;
  initialName?: string;
  initialPhone?: string;
  onSubmit: (name: string, phone: string) => void;
}

export function LoginGateModal({
  treeTitle,
  initialName = '',
  initialPhone = '',
  onSubmit,
}: LoginGateModalProps) {
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    onSubmit(name.trim(), phone.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xl">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Família Kissukidi
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">
            Identificação Rápida
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Entra apenas com o teu nome e número de telefone para ver, editar{' '}
            <span className="font-medium text-slate-800">{treeTitle}</span> e conversar em tempo real.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              O teu nome completo *
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-teal-700 focus-within:bg-white">
              <User className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Agostinho do Rosário"
                className="w-full bg-transparent px-2.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Número de telefone *
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-teal-700 focus-within:bg-white">
              <Phone className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex: +244 923 000 000"
                className="w-full bg-transparent px-2.5 py-2.5 text-sm text-slate-900 font-mono-tabular placeholder:text-slate-400 focus:outline-none min-h-[44px]"
              />
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Sem palavra-passe nem código de verificação. Todas as alterações são guardadas na nuvem em tempo real para todos os familiares.
          </p>

          <button
            type="submit"
            disabled={!name.trim() || !phone.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40 transition-colors min-h-[46px]"
          >
            Entrar na Árvore Familiar
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
