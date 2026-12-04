import { useEffect, useRef, useState } from 'react';
import { inventoryDifference } from '@erp/contracts';
import type { StockBalance } from '@erp/contracts';
import { decimalLabel } from '../services/stock-api.ts';

export function InventoryDifferenceDialog({ position, onClose }: { position: StockBalance; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [count, setCount] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const difference = inventoryDifference(position.quantidade, count.trim().replace(',', '.'), position.valor_unitario);
  return <dialog ref={dialog} aria-labelledby="inventory-difference-title" onCancel={event => {
    event.preventDefault(); onClose();
  }}>
    <h2 id="inventory-difference-title">Simular divergência de inventário</h2>
    <p>{position.produto} · Lote {position.lote} · {position.local}</p>
    <p>Saldo consultado <strong>{decimalLabel(position.quantidade)} {position.unidade_medida}</strong></p>
    <p className="hint">A simulação usa o saldo exibido e não grava a contagem.</p>
    <label className="field">Quantidade contada em {position.unidade_medida}
      <input autoFocus inputMode="decimal" maxLength={19} value={count} onChange={event => setCount(event.target.value)} />
    </label>
    {count && !difference && <p role="alert" className="notice error">Informe uma quantidade não negativa com até seis casas decimais.</p>}
    {difference && <dl aria-live="polite">
      <dt>Diferença em quantidade</dt><dd>{decimalLabel(difference.quantidade)} {position.unidade_medida}</dd>
      <dt>Diferença em valor</dt><dd>R$ {decimalLabel(difference.valor, 2)}</dd>
      <dt>Divergência percentual</dt><dd>{difference.percentual === null ? 'Saldo de referência zero' : `${decimalLabel(difference.percentual)}%`}</dd>
    </dl>}
    <button type="button" onClick={onClose}>Fechar simulação</button>
  </dialog>;
}
