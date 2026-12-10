import { useEffect, useRef, useState } from 'react';
import type { HabitualSuppliers, Product, StockContext } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';

export function HabitualSuppliersDialog({ api, unit, product, available, editable, onClose, onSaved }: {
  api: StockApi; unit: string; product: Product; available: StockContext['fornecedores']; editable: boolean;
  onClose: () => void; onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<HabitualSuppliers>();
  const [draft, setDraft] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    let active = true;
    void api.habitualSuppliers(unit, product.id).then(result => {
      if (active) { setData(result); setDraft(result.fornecedores); }
    }).catch(() => { if (active) setError('Não foi possível consultar os fornecedores habituais.'); });
    return () => { active = false; };
  }, [api, unit, product.id, attempt]);

  const names = new Map(available.map(row => [row.id, row.razao_social]));
  const options = available.filter(row => !draft.includes(row.id));
  const dirty = data !== undefined && (draft.length !== data.fornecedores.length || draft.some(id => !data.fornecedores.includes(id)));
  const discard = () => !dirty || window.confirm('Descartar as alterações nos fornecedores habituais?');
  function close() { if (!saving && discard()) onClose(); }
  function reload() {
    if (!discard()) return;
    setData(undefined); setDraft([]); setSelected(''); setStale(false); setError(''); setMessage('');
    setAttempt(value => value + 1);
  }
  async function save() {
    if (!data || !editable || !dirty || saving || stale) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const saved = await api.habitualSuppliers(unit, product.id, { revisao: data.revisao, fornecedores: draft });
      setData(saved); setDraft(saved.fornecedores);
      setMessage('Fornecedores habituais salvos.');
      onSaved();
    } catch (reason) {
      const status = reason instanceof RequestError ? reason.status : 503;
      if (status === 412 || status >= 500) setStale(true);
      setError(status === 412 ? 'O produto foi alterado. Atualize a consulta antes de salvar novamente.'
        : status === 403 ? 'Seu perfil não permite editar os fornecedores deste produto.'
        : status === 422 ? 'Confira se os fornecedores adicionados ainda estão ativos.'
        : 'Não foi possível confirmar o salvamento. Consulte os vínculos atuais.');
    } finally { setSaving(false); }
  }

  return <dialog ref={dialog} aria-labelledby="habitual-suppliers-title" onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="habitual-suppliers-title">Fornecedores habituais</h2>
    <p>{product.descricao}{product.complemento ? ` · ${product.complemento}` : ''}</p>
    {error && <p role="alert" className="notice error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!data && !error && <p role="status">Consultando vínculos…</p>}
    {data && <>
      {draft.length ? <ul>{draft.map(id => <li key={id}>
        {names.get(id) ?? `Fornecedor #${id} indisponível no catálogo ativo`}
        {editable && <button type="button" disabled={saving || stale} onClick={() => {
          setDraft(current => current.filter(item => item !== id)); setMessage('');
        }}>Remover<span className="sr-only"> {names.get(id) ?? `fornecedor #${id}`}</span></button>}
      </li>)}</ul> : <p>Nenhum fornecedor habitual vinculado.</p>}
      {editable && <div className="filters">
        <label className="field"><span id="habitual-supplier-option">Fornecedor ativo</span>
          <select aria-labelledby="habitual-supplier-option" value={selected} disabled={saving || stale || !options.length || draft.length >= 100}
            onChange={event => setSelected(event.target.value)}>
            <option value="">Selecione</option>
            {options.map(row => <option key={row.id} value={row.id}>{row.razao_social}</option>)}
          </select>
        </label>
        <button type="button" disabled={saving || stale || !selected || draft.length >= 100} onClick={() => {
          setDraft(current => [...current, selected]); setSelected(''); setMessage('');
        }}>Adicionar fornecedor</button>
      </div>}
    </>}
    <div className="actions footer-actions">
      <button type="button" disabled={saving} onClick={close}>Fechar</button>
      {((!data && !!error) || stale) && <button type="button" disabled={saving} onClick={reload}>Atualizar consulta</button>}
      {data && editable && <button type="button" className="primary" disabled={saving || stale || !dirty}
        onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar fornecedores'}</button>}
    </div>
  </dialog>;
}
