import { useEffect, useRef, useState } from 'react';
import { isMenuCategoryMarginInput } from '@erp/contracts';
import type { MenuCategoryMargin } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { Skeleton } from './Skeleton.tsx';

export function MenuCategoryMarginDialog({ api, unit, category, name, onClose, onSave }: {
  api: StockApi; unit: string; category: string; name: string; onClose: () => void; onSave: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState<MenuCategoryMargin>();
  const [margin, setMargin] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    void api.menuCategoryMargin(unit, category).then(value => {
      if (!active) return;
      setCurrent(value);
      setMargin(value.margem_percentual?.replace('.', ',') ?? '');
    }).catch(() => { if (active) setError('Não foi possível consultar a margem da categoria.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, unit, category, retry]);

  async function save() {
    if (!current || saving) return;
    const input = { revisao: current.revisao, margem_percentual: margin.trim().replace(',', '.') || null, motivo: reason.trim() };
    if (!isMenuCategoryMarginInput(input)) {
      setError('Informe uma margem entre 0 e 100, com até duas casas decimais, e um motivo com pelo menos três caracteres.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.menuCategoryMargin(unit, category, input);
      onSave();
    } catch (err) {
      setError(err instanceof RequestError && err.status === 412
        ? 'A categoria foi alterada. Feche e abra a edição para consultar a revisão atual.'
        : 'Não foi possível confirmar a alteração. Consulte a margem antes de reenviar.');
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="category-margin-title" onCancel={event => {
    event.preventDefault();
    if (!saving) onClose();
  }}>
    <h2 id="category-margin-title">Margem de {name}</h2>
    {loading && <Skeleton label="Consultando margem da categoria…" />}
    {error && <p role="alert" className="notice error">{error}</p>}
    {!loading && !current && <button type="button" onClick={() => {
      setError(''); setLoading(true); setRetry(value => value + 1);
    }}>Tentar novamente</button>}
    {current && <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="field">Margem da categoria (%)<input value={margin} inputMode="decimal" maxLength={6}
        disabled={saving} onChange={event => setMargin(event.target.value)} /></label>
      <p className="hint">Deixe em branco para usar a margem da unidade ({current.margem_padrao.replace('.', ',')}%).</p>
      <label className="field">Motivo da alteração<textarea required minLength={3} maxLength={500}
        value={reason} disabled={saving} onChange={event => setReason(event.target.value)} /></label>
      <div className="actions footer-actions">
        <button type="button" disabled={saving} onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar margem'}</button>
      </div>
    </form>}
    {!current && <button type="button" onClick={onClose}>Fechar</button>}
  </dialog>;
}
