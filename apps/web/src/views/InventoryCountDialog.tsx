import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { isStockDecimal } from '@erp/contracts';
import type { InventoryDetail, InventoryList, InventoryPosition } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import { decimalLabel } from '../services/stock-api.ts';
import type { StockApi } from '../services/stock-api.ts';

const scopeLabels = { GERAL: 'Geral', CATEGORIA: 'Por categoria', CAMARA: 'Por câmara' };
const dateLabel = (date: string) => date.split('-').reverse().join('/');

export function InventoryCountDialog({ api, unit, onClose }: { api: StockApi; unit: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id, setId] = useState<string>();
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<InventoryList | InventoryDetail>();
  const [selected, setSelected] = useState<InventoryPosition>();
  const [quantity, setQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsReference, setNeedsReference] = useState(false);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    let active = true;
    void (id ? api.inventoryDetail(unit, id, offset) : api.inventoryList(unit, offset)).then(data => {
      if (active) setResult(data);
    }).catch(reason => {
      if (active) setError(reason instanceof RequestError && reason.status === 403
        ? 'Seu perfil não permite consultar inventários nesta unidade.' : 'Não foi possível consultar o inventário.');
    });
    return () => { active = false; };
  }, [api, unit, id, offset, reload]);

  const detail = result && 'itens' in result ? result : undefined;
  const list = result && 'inventarios' in result ? result.inventarios : undefined;
  function refresh() {
    setError(''); setResult(undefined); setReload(value => value + 1);
  }
  function go(nextId: string | undefined, nextOffset: number) {
    setSelected(undefined); setNotice(''); refresh(); setId(nextId); setOffset(nextOffset);
  }
  function close() {
    if (!saving && (!selected || window.confirm('Descartar a contagem em edição?'))) onClose();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!detail || !selected || saving || needsReference) return;
    const normalized = quantity.trim().replace(',', '.');
    if (!isStockDecimal(normalized)) {
      setError('Informe uma quantidade não negativa com até seis casas decimais.');
      return;
    }
    setSaving(true); setError(''); setNotice('');
    try {
      await api.countInventory(unit, detail.inventario_id, {
        revisao: detail.revisao, lote_id: selected.lote_id, camara_id: selected.camara_id, quantidade: normalized,
      });
      setSelected(undefined); refresh(); setNotice('Contagem registrada.');
    } catch (reason) {
      const status = reason instanceof RequestError ? reason.status : 503;
      if (status === 412 || status >= 500) {
        refresh();
        setError(status === 412 ? 'O inventário mudou. Confira a contagem registrada antes de salvar novamente.'
          : 'Envio sem confirmação. Confira a contagem registrada antes de salvar novamente.');
      } else if (status === 409) {
        setNeedsReference(true);
        setError('A posição mudou. Atualize a referência e faça uma nova contagem física.');
      } else setError('A contagem foi recusada.');
    } finally { setSaving(false); }
  }

  async function updateReference() {
    if (!detail || !selected || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await api.countInventory(unit, detail.inventario_id, {
        revisao: detail.revisao, lote_id: selected.lote_id, camara_id: selected.camara_id, acao: 'atualizar_referencia',
      });
      setQuantity(''); setNeedsReference(false); refresh();
      setNotice('Referência atualizada. Faça uma nova contagem física.');
    } catch (reason) {
      const status = reason instanceof RequestError ? reason.status : 503;
      if (status === 412 || status >= 500) refresh();
      setError('Não foi possível confirmar a atualização da referência. Confira a posição e tente novamente.');
    } finally { setSaving(false); }
  }

  return <dialog ref={dialog} aria-labelledby="inventory-count-title" onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="inventory-count-title">{id ? `Inventário #${id}` : 'Inventários da unidade'}</h2>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!result && !error && <p role="status">Consultando inventário…</p>}
    {!result && error && <button type="button" onClick={refresh}>Atualizar consulta</button>}
    {list && (list.length ? <ul>{list.map(row => <li key={row.inventario_id}>
      <button type="button" onClick={() => go(row.inventario_id, 0)}>Abrir inventário #{row.inventario_id}</button>
      {' '}{dateLabel(row.data_corte)} · {scopeLabels[row.escopo]}{row.contagem_cega ? ' · Contagem cega' : ''}
    </li>)}</ul> : <p>Nenhum inventário nesta página.</p>)}
    {detail && <><p>{dateLabel(detail.data_corte)} · {scopeLabels[detail.escopo]}{detail.contagem_cega ? ' · Contagem cega' : ''}</p>
      {detail.itens.length ? <div className="table-wrap" role="region" aria-label="Posições do inventário" tabIndex={0}>
        <table><thead><tr><th>Produto</th><th>Lote</th><th>Câmara</th>{!detail.contagem_cega && <th>Referência</th>}
          <th>Contagem</th>{detail.pode_contar && <th>Ações</th>}</tr></thead>
          <tbody>{detail.itens.map(row => <tr key={`${row.lote_id}:${row.camara_id}`}>
            <td>{row.produto}</td><td>{row.lote}</td><td>{row.camara}</td>
            {!detail.contagem_cega && <td>{row.referencia === null ? '—' : `${decimalLabel(row.referencia)} ${row.medida}`}</td>}
            <td>{row.contagem === null ? 'Pendente' : `${decimalLabel(row.contagem)} ${row.medida}`}</td>
            {detail.pode_contar && <td><button type="button" disabled={!!selected} onClick={() => {
              setSelected(row); setQuantity(row.contagem?.replace('.', ',') ?? '');
              setError(''); setNotice(''); setNeedsReference(false);
            }}>Contar <span className="sr-only">{row.produto}, lote {row.lote}, {row.camara}</span></button></td>}
          </tr>)}</tbody></table>
      </div> : <p>Nenhuma posição nesta página.</p>}
    </>}
    {detail && selected && <form onSubmit={event => void save(event)}>
      <p>{selected.produto} · {selected.lote} · {selected.camara}</p>
      <label className="field">Quantidade contada ({selected.medida})
        <input autoFocus inputMode="decimal" maxLength={19} required value={quantity} disabled={saving || needsReference}
          onChange={event => setQuantity(event.target.value)} />
      </label>
      <div className="actions">
        <button type="button" disabled={saving} onClick={() => { setSelected(undefined); setError(''); }}>Cancelar contagem</button>
        {needsReference ? <button type="button" className="primary" disabled={saving} onClick={() => void updateReference()}>
          {saving ? 'Atualizando…' : 'Atualizar referência'}
        </button> : <button className="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar contagem'}</button>}
      </div>
    </form>}
    <div className="actions footer-actions">
      {id && <button type="button" disabled={!!selected || saving} onClick={() => go(undefined, 0)}>Voltar aos inventários</button>}
      {offset > 0 && <button type="button" disabled={!!selected || saving} onClick={() => go(id, offset - (id ? 50 : 25))}>Página anterior</button>}
      {result?.mais && <button type="button" disabled={!!selected || saving} onClick={() => go(id, offset + (id ? 50 : 25))}>Próxima página</button>}
      <button type="button" disabled={saving} onClick={close}>Fechar</button>
    </div>
  </dialog>;
}
