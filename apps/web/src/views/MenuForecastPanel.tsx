import { Fragment, useEffect, useState } from 'react';
import { csvDocument } from '@erp/contracts';
import type { MenuDraftSummary, MenuForecastDetail, MenuForecastWithMargins, MenuForecastWithStock, PublishedMenuPage } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { decimalUnits } from '../services/stock-api.ts';
import { createConsultationReport } from '../services/stock-reports.ts';
import type { ConsultationReport } from '../services/stock-reports.ts';
import { Skeleton } from './Skeleton.tsx';
import { mealLabels } from './MenuSavedDrafts.tsx';
import { MenuCategoryMarginDialog } from './MenuCategoryMarginDialog.tsx';
import { ReportPreview } from './ReportPreview.tsx';

const dateLabel = (value: string) => value.split('-').reverse().join('/');

function periodLabel(menu: MenuDraftSummary) {
  return `${dateLabel(menu.inicio)} a ${dateLabel(menu.fim)}`;
}

function quantityLabel(value: string) {
  const [whole = '0', fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return BigInt(whole).toLocaleString('pt-BR') + (decimals ? `,${decimals}` : '');
}

function stockCoverage(row: MenuForecastWithStock['insumos'][number]) {
  if (row.saldo_atual === null) return 'Medida diferente da usada no estoque';
  return decimalUnits(row.saldo_atual) < decimalUnits(row.necessidade)
    ? 'Saldo atual insuficiente'
    : 'Saldo atual cobre a previsão';
}

function scaledQuantity(value: bigint) {
  const digits = value.toString().padStart(13, '0');
  return quantityLabel(`${digits.slice(0, -12)}.${digits.slice(-12)}`);
}

function purchaseDeficit(row: MenuForecastWithMargins['insumos'][number]) {
  if (row.saldo_atual === null) return [];
  const deficit = decimalUnits(row.necessidade) - decimalUnits(row.saldo_atual);
  if (deficit <= 0n) return [];
  const packageSize = row.embalagem_compra ? decimalUnits(row.embalagem_compra.quantidade) : null;
  const packageCount = packageSize ? (deficit + packageSize - 1n) / packageSize : null;
  return [[row.produto, row.categoria, row.medida, quantityLabel(row.necessidade),
    quantityLabel(row.saldo_atual), scaledQuantity(deficit), row.embalagem_compra?.descricao ?? 'Embalagem indisponível',
    packageCount?.toLocaleString('pt-BR') ?? '—', packageCount && packageSize ? scaledQuantity(packageCount * packageSize) : '—',
    row.primeiro_uso ? dateLabel(row.primeiro_uso) : '—',
    row.vespera_primeiro_uso ? dateLabel(row.vespera_primeiro_uso) : '—']];
}

function csvQuantity(value: string | null) {
  return value?.replace('.', ',') ?? '';
}

function downloadForecast(name: string, headers: string[], rows: string[][]) {
  const url = URL.createObjectURL(new Blob([csvDocument([headers, ...rows])], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const forecastHeaders = ['Unidade', 'Cardápio', 'Início', 'Fim', 'Margem padrão da unidade (%)'];
const summaryHeaders = ['Produto', 'Categoria', 'Medida', 'Necessidade prevista', 'Saldo atual', 'Estoque mínimo', 'Cobertura hoje', 'Margem aplicada (%)'];
const detailHeaders = ['Data', 'Refeição', 'Prato', 'Refeições estimadas', 'Necessidade'];

function ForecastDetail({ api, unit, version, row, metadata, onReport }: {
  api: StockApi; unit: string; version: string; row: MenuForecastWithStock['insumos'][number]; metadata: string[];
  onReport: (headers: string[], rows: string[][]) => void;
}) {
  const { produto_id: product, medida_id: measure, medida: label } = row;
  const [detail, setDetail] = useState<MenuForecastDetail>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void api.menuForecastDetail(unit, version, product, measure)
      .then(value => { if (active) setDetail(value); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [api, unit, version, product, measure, retry]);
  if (error) return <><p role="alert" className="notice error">Não foi possível consultar o detalhe.</p>
    <button type="button" onClick={() => { setError(false); setRetry(value => value + 1); }}>Tentar novamente</button></>;
  if (!detail) return <Skeleton label="Consultando detalhe por refeição…" />;
  const rows = detail.linhas.map(line => [
    line.data, mealLabels[line.tipo_refeicao], line.prato, String(line.estimadas), csvQuantity(line.necessidade),
  ]);
  return <>
  <div className="actions">
  <button type="button" onClick={() => downloadForecast(
    `previsao-${version}-produto-${product}-medida-${measure}.csv`,
    [...forecastHeaders, 'Produto', 'Categoria', 'Medida', ...detailHeaders],
    rows.map(line => [...metadata, row.produto, row.categoria, label, ...line]),
  )}>Exportar detalhe em CSV</button>
  <button type="button" onClick={() => onReport(
    [...detailHeaders.slice(0, -1), `Necessidade (${label})`],
    rows.map(([date = '', ...cells]) => [date.split('-').reverse().join('/'), ...cells]),
  )}>Relatório do detalhe</button>
  </div>
  <table aria-label="Detalhe por dia e prato">
    <thead><tr><th scope="col">Data</th><th scope="col">Refeição</th><th scope="col">Prato</th>
      <th scope="col">Refeições estimadas</th><th scope="col">Necessidade ({label})</th></tr></thead>
    <tbody>{detail.linhas.map(row => <tr key={`${row.data}:${row.tipo_refeicao}:${row.ordem}`}>
      <td>{row.data.split('-').reverse().join('/')}</td><td>{mealLabels[row.tipo_refeicao]}</td><td>{row.prato}</td>
      <td className="numeric">{row.estimadas.toLocaleString('pt-BR')}</td>
      <td className="numeric">{quantityLabel(row.necessidade)}</td>
    </tr>)}</tbody>
  </table></>;
}

export function MenuForecastPanel({ api, unit, unitName }: { api: StockApi; unit: string; unitName: string }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<MenuDraftSummary>();
  const [page, setPage] = useState<PublishedMenuPage>();
  const [forecast, setForecast] = useState<MenuForecastWithMargins>();
  const [report, setReport] = useState<ConsultationReport>();
  const [marginCategory, setMarginCategory] = useState<{ id: string; name: string }>();
  const [savedMargin, setSavedMargin] = useState(false);
  const [expanded, setExpanded] = useState<string>();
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

  const metadata = selected && forecast
    ? [unitName, selected.cardapio_id, selected.inicio, selected.fim, csvQuantity(forecast.margem_percentual)]
    : [];
  const scope = selected && forecast
    ? `Cardápio #${selected.cardapio_id} · ${periodLabel(selected)} · Margem padrão da unidade de ${csvQuantity(forecast.margem_percentual)}%`
    : '';
  const summaryRows = forecast?.insumos.map(row => [
    row.produto, row.categoria, row.medida, csvQuantity(row.necessidade), csvQuantity(row.saldo_atual),
    csvQuantity(row.estoque_minimo), stockCoverage(row), csvQuantity(row.margem_aplicada),
  ]) ?? [];

  return <section className="card" aria-label="Previsão de insumos">
    {report && <ReportPreview report={report} onClose={() => setReport(undefined)} />}
    <div className="section-heading">
      <h2>{selected ? 'Previsão de insumos' : 'Cardápios publicados'}</h2>
      {selected && <button type="button" onClick={() => {
        prepareRead(); setSelected(undefined); setForecast(undefined); setExpanded(undefined); setSavedMargin(false);
      }}>Voltar aos cardápios publicados</button>}
    </div>
    {savedMargin && <p role="status" className="notice">Margem salva.</p>}
    {marginCategory && <MenuCategoryMarginDialog api={api} unit={unit} category={marginCategory.id} name={marginCategory.name}
      onClose={() => setMarginCategory(undefined)} onSave={() => {
        setMarginCategory(undefined); setSavedMargin(true); setExpanded(undefined);
        prepareRead(); setRetry(value => value + 1);
      }} />}
    {loading && <Skeleton label={selected ? 'Calculando previsão…' : 'Consultando cardápios publicados…'} />}
    {error && <><p role="alert" className="notice error">{error}</p>
      <button type="button" onClick={() => { prepareRead(); setRetry(value => value + 1); }}>Tentar novamente</button></>}
    {!loading && !error && (selected ? forecast && <>
      <p>Cardápio #{selected.cardapio_id} · {periodLabel(selected)} · Margem de {csvQuantity(forecast.margem_percentual)}% (padrão da unidade)</p>
      {!!forecast.insumos.length && <div className="actions"><button type="button" onClick={() => downloadForecast(
        `previsao-cardapio-${selected.versao_id}.csv`,
        [...forecastHeaders, ...summaryHeaders],
        summaryRows.map(row => [...metadata, ...row]),
      )}>Exportar previsão em CSV</button>
      <button type="button" onClick={() => setReport(createConsultationReport(
        'Previsão de insumos', unitName, scope, summaryHeaders, summaryRows,
      ))}>Relatório da previsão</button>
      <button type="button" onClick={() => setReport(createConsultationReport(
        'Déficit para compras', unitName, `${scope} · Base preliminar com os lotes válidos hoje. A véspera do primeiro uso é a base do cálculo. A data limite ainda depende do prazo do fornecedor e da janela de descongelamento, quando aplicável. O consumo previsto de cardápios anteriores ainda precisa ser considerado.`,
        ['Produto', 'Categoria', 'Medida', 'Necessidade prevista', 'Saldo atual', 'Déficit', 'Embalagem padrão', 'Embalagens', 'Quantidade sugerida', 'Primeiro uso previsto', 'Véspera do primeiro uso'],
        forecast.insumos.flatMap(purchaseDeficit).sort((a, b) => a[1]!.localeCompare(b[1]!, 'pt-BR') || a[0]!.localeCompare(b[0]!, 'pt-BR')),
      ))}>Déficit para compras</button></div>}
      {!!forecast.insumos.length && <p className="hint">O saldo atual considera os lotes válidos hoje na unidade.</p>}
      {forecast.insumos.length ? <div className="table-wrap" role="region" aria-label="Necessidade de insumos" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Produto</th><th scope="col">Categoria</th><th scope="col">Medida</th>
            <th scope="col">Necessidade prevista</th><th scope="col">Saldo atual</th><th scope="col">Estoque mínimo</th>
            <th scope="col">Cobertura hoje</th><th scope="col">Margem aplicada</th><th scope="col">Ações</th></tr></thead>
          <tbody>{forecast.insumos.map(row => {
            const key = `${row.produto_id}:${row.medida_id}`;
            const coverage = stockCoverage(row);
            return <Fragment key={key}><tr>
            <td>{row.produto}</td><td>{row.categoria}</td><td>{row.medida}</td>
            <td className="numeric">{quantityLabel(row.necessidade)}</td>
            <td className="numeric">{row.saldo_atual === null ? '—' : quantityLabel(row.saldo_atual)}</td>
            <td className="numeric">{row.estoque_minimo === null ? '—' : quantityLabel(row.estoque_minimo)}</td>
            <td className={row.saldo_atual === null ? 'muted' : coverage === 'Saldo atual insuficiente' ? 'error' : undefined}>{coverage}</td>
            <td className="numeric">{csvQuantity(row.margem_aplicada)}%</td>
            <td><div className="actions"><button type="button" aria-expanded={expanded === key}
              aria-label={`Detalhar ${row.produto} em ${row.medida}`}
              onClick={() => setExpanded(expanded === key ? undefined : key)}>Detalhes</button>
              {row.pode_editar_margem && <button type="button" onClick={() => {
                setSavedMargin(false); setMarginCategory({ id: row.categoria_id, name: row.categoria });
              }}>Ajustar margem</button>}</div></td>
          </tr>{expanded === key && <tr><td colSpan={9}>
            <ForecastDetail api={api} unit={unit} version={selected.versao_id} row={row} metadata={metadata}
              onReport={(headers, rows) => setReport(createConsultationReport(
                'Necessidade por refeição e prato', unitName, `${scope} · ${row.produto} · ${row.categoria}`, headers, rows,
              ))} />
          </td></tr>}</Fragment>;
          })}</tbody>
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
