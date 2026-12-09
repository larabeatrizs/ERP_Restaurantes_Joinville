import { useEffect, useState } from 'react';
import type { InventoryIndicator } from '@erp/contracts';
import { decimalLabel } from '../services/stock-api.ts';
import type { StockApi } from '../services/stock-api.ts';

export function InventoryIndicatorReport({ api, unit, id, onBack }: {
  api: StockApi; unit: string; id: string; onBack: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<InventoryIndicator>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void api.inventoryIndicator(unit, id, offset).then(data => {
      if (active) setResult(data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [api, unit, id, offset, attempt]);

  function go(to: number) { setResult(undefined); setFailed(false); setOffset(to); }
  return <>
    <h2 id="inventory-count-title">Divergências do inventário #{id}</h2>
    {failed ? <p role="alert" className="notice error">Não foi possível consultar as divergências.</p>
      : !result && <p role="status">Consultando divergências…</p>}
    {result?.produtos.length === 0 && <p>Nenhum produto nesta página.</p>}
    {!!result?.produtos.length && <div className="table-wrap" role="region" aria-label="Divergência por produto" tabIndex={0}>
      <table><thead><tr><th>Produto</th><th>Medida</th><th>Referência</th><th>Contagem</th>
        <th>Diferença</th><th>Valor da diferença</th><th>Divergência</th></tr></thead>
        <tbody>{result.produtos.map(row => <tr key={`${row.produto_id}:${row.medida_id}`}>
          <th scope="row">{row.produto}</th><td>{row.medida}</td><td>{decimalLabel(row.referencia)}</td>
          <td>{decimalLabel(row.contagem)}</td><td>{decimalLabel(row.diferenca)}</td><td>R$ {decimalLabel(row.valor, 2)}</td>
          <td>{row.percentual === null ? 'Sem saldo de referência' : `${decimalLabel(row.percentual)}%`}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="actions footer-actions">
      <button type="button" onClick={onBack}>Voltar ao inventário</button>
      {failed && <button type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Tentar novamente</button>}
      {offset > 0 && <button type="button" onClick={() => go(offset - 50)}>Página anterior</button>}
      {result?.mais && <button type="button" onClick={() => go(offset + 50)}>Próxima página</button>}
    </div>
  </>;
}
