import { useEffect, useState } from 'react';
import type { MenuDraftSummary, MenuForecastWithStock, PublishedMenuPage } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { Skeleton } from './Skeleton.tsx';

function periodLabel(menu: MenuDraftSummary) {
  const date = (value: string) => value.split('-').reverse().join('/');
  return `${date(menu.inicio)} a ${date(menu.fim)}`;
}

function quantityLabel(value: string) {
  const [whole = '0', fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return BigInt(whole).toLocaleString('pt-BR') + (decimals ? `,${decimals}` : '');
}

function stockCoverage(row: MenuForecastWithStock['insumos'][number]) {
  if (row.saldo_atual === null) return <span className="muted">Medida diferente da usada no estoque</span>;
  const toMillionths = (value: string) => BigInt(value.replace('.', ''));
  return toMillionths(row.saldo_atual) < toMillionths(row.necessidade)
    ? <span className="error">Saldo atual insuficiente</span>
    : 'Saldo atual cobre a previsão';
}

export function MenuForecastPanel({ api, unit }: { api: StockApi; unit: string }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<MenuDraftSummary>();
  const [page, setPage] = useState<PublishedMenuPage>();
  const [forecast, setForecast] = useState<MenuForecastWithStock>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const cursor = cursors.at(-1);

  useEffect(() => {
    let active = true;
    const operation = selected
      ? api.menuForecast(unit, selected.versao_id).then(data => { if (active) setForecast(data); })
      : api.publishedMenus(unit, cursor).then(data => { if (active) setPage(data); });
    void operation.catch(err => {
      if (!active) return;
      setError(err instanceof RequestError && err.status === 403 ? 'Seu perfil não permite consultar a previsão nesta unidade.'
        : err instanceof RequestError && err.status === 404 ? 'A consulta está indisponível nesta unidade.'
          : 'Não foi possível concluir a consulta. Tente novamente.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, unit, cursor, selected, retry]);

  function prepareRead() {
    setLoading(true);
    setError('');
  }

  return <section className="card" aria-label="Previsão de insumos">
    <div className="section-heading">
      <h2>{selected ? 'Previsão de insumos' : 'Cardápios publicados'}</h2>
      {selected && <button type="button" onClick={() => {
        prepareRead(); setSelected(undefined); setForecast(undefined);
      }}>Voltar aos cardápios publicados</button>}
    </div>
    {loading && <Skeleton label={selected ? 'Calculando previsão…' : 'Consultando cardápios publicados…'} />}
    {error && <><p role="alert" className="notice error">{error}</p>
      <button type="button" onClick={() => { prepareRead(); setRetry(value => value + 1); }}>Tentar novamente</button></>}
    {!loading && !error && (selected ? forecast && <>
      <p>Cardápio #{selected.cardapio_id} · {periodLabel(selected)} · Margem de {forecast.margem_percentual}%</p>
      {!!forecast.insumos.length && <p className="hint">O saldo atual considera os lotes válidos hoje na unidade.</p>}
      {forecast.insumos.length ? <div className="table-wrap" role="region" aria-label="Necessidade de insumos" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Produto</th><th scope="col">Categoria</th><th scope="col">Medida</th>
            <th scope="col">Necessidade prevista</th><th scope="col">Saldo atual</th><th scope="col">Estoque mínimo</th><th scope="col">Cobertura hoje</th></tr></thead>
          <tbody>{forecast.insumos.map(row => <tr key={`${row.produto_id}:${row.medida_id}`}>
            <td>{row.produto}</td><td>{row.categoria}</td><td>{row.medida}</td>
            <td className="numeric">{quantityLabel(row.necessidade)}</td>
            <td className="numeric">{row.saldo_atual === null ? '—' : quantityLabel(row.saldo_atual)}</td>
            <td className="numeric">{row.estoque_minimo === null ? '—' : quantityLabel(row.estoque_minimo)}</td>
            <td>{stockCoverage(row)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>Nenhum insumo vinculado às refeições deste cardápio.</p>}
    </> : page && <>
      {page.publicados.length ? <div className="table-wrap" role="region" aria-label="Lista de cardápios publicados" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Período</th><th scope="col">Tipo</th><th scope="col">Ação</th></tr></thead>
          <tbody>{page.publicados.map(menu => <tr key={menu.versao_id}>
            <td>{periodLabel(menu)}</td><td>{menu.tipo_periodo === 'SEMANAL' ? 'Semanal' : 'Mensal'}</td>
            <td><button type="button" aria-label={`Ver previsão do cardápio #${menu.cardapio_id}`} onClick={() => {
              prepareRead(); setSelected(menu);
            }}>Ver previsão</button></td>
          </tr>)}</tbody>
        </table>
      </div> : <p>{cursor ? 'Nenhum cardápio publicado nesta página.' : 'Nenhum cardápio publicado nesta unidade.'}</p>}
      {(cursors.length > 0 || page.proximo) && <div className="actions footer-actions">
        <button type="button" disabled={!cursors.length} onClick={() => {
          prepareRead(); setCursors(value => value.slice(0, -1));
        }}>Página anterior</button>
        <button type="button" disabled={!page.proximo} onClick={() => {
          const next = page.proximo;
          if (next) { prepareRead(); setCursors(value => [...value, next]); }
        }}>Próxima página</button>
      </div>}
    </>)}
  </section>;
}
