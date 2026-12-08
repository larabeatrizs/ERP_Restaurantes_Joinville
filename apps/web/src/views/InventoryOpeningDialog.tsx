import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { InventoryOpeningInput, InventoryScope, StockContext } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';

const saoPauloDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function InventoryOpeningDialog({ api, unit, context, onClose, onOpened, onBusy }: {
  api: StockApi; unit: string; context: StockContext; onClose: () => void;
  onOpened: (id: string) => void; onBusy: (busy: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [scope, setScope] = useState<InventoryScope['tipo']>('GERAL');
  const [selected, setSelected] = useState('');
  const [blind, setBlind] = useState(false);
  const [date, setDate] = useState(() => saoPauloDate.format(new Date()));
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<{ key: string; input: InventoryOpeningInput }>();
  const [error, setError] = useState('');

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function close() {
    if (!saving && (!pending || window.confirm('A abertura ainda está sem confirmação. Fechar sem recuperar o resultado?'))) onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || (scope !== 'GERAL' && !selected)) return;
    const today = saoPauloDate.format(new Date());
    if (!pending && date !== today) {
      setDate(today);
      setError('A data de corte mudou. Confira o novo dia e confirme a abertura.');
      return;
    }
    const escopo: InventoryScope = scope === 'GERAL' ? { tipo: scope }
      : scope === 'CAMARA' ? { tipo: scope, camara_id: selected } : { tipo: scope, categoria_id: selected };
    const submission = pending ?? { key: crypto.randomUUID(), input: { data_corte: date, escopo, contagem_cega: blind } };
    setSaving(true);
    setError('');
    onBusy(true);
    try {
      const opened = await api.openInventory(unit, submission.key, submission.input);
      onOpened(opened.inventario_id);
    } catch (reason) {
      const status = reason instanceof RequestError ? reason.status : 503;
      if (status >= 500 || (pending && status !== 409)) {
        setPending(submission);
        setError('A abertura ficou sem confirmação. Reenvie para recuperar o resultado.');
      } else {
        setPending(undefined);
        setError(status === 403 ? 'A abertura exige perfil de gestor vinculado à unidade.'
          : status === 409 ? 'A solicitação entrou em conflito. Confira os dados antes de tentar novamente.'
          : 'Não foi possível abrir o inventário. Confira a unidade, a data e o escopo.');
      }
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="inventory-opening-title" onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="inventory-opening-title">Abrir inventário</h2>
    <form onSubmit={event => void submit(event)}>
      {error && <p role="alert" className="notice error">{error}</p>}
      <fieldset disabled={saving || !!pending}>
        <label className="field">Data de corte<input type="date" value={date} readOnly /></label>
        <label className="field"><span id="inventory-scope-label">Escopo</span><select aria-labelledby="inventory-scope-label" value={scope} onChange={event => {
          setScope(event.target.value as InventoryScope['tipo']); setSelected('');
        }}>
          <option value="GERAL">Geral</option>
          <option value="CATEGORIA">Por categoria</option>
          <option value="CAMARA">Por câmara</option>
        </select></label>
        {scope !== 'GERAL' && <label className="field"><span id="inventory-selection-label">{scope === 'CATEGORIA' ? 'Categoria' : 'Câmara'}</span>
          <select aria-labelledby="inventory-selection-label" required value={selected} onChange={event => setSelected(event.target.value)}>
            <option value="">Selecione</option>
            {scope === 'CATEGORIA' ? context.categorias.map(row => <option key={row.id} value={row.id}>{row.descricao}</option>)
              : context.locais.map(row => <option key={row.id} value={row.id}>{row.nome}</option>)}
          </select>
        </label>}
        <label><input type="checkbox" checked={blind} onChange={event => setBlind(event.target.checked)} /> Contagem cega</label>
      </fieldset>
      <div className="actions footer-actions">
        <button type="button" onClick={close} disabled={saving}>Fechar</button>
        <button className="primary" disabled={saving}>{saving ? 'Abrindo…' : pending ? 'Reenviar abertura' : 'Confirmar abertura'}</button>
      </div>
    </form>
  </dialog>;
}
