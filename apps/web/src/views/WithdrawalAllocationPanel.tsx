import { useEffect, useRef, useState } from 'react';
import { isIsoDate, validateWithdrawalAllocation } from '@erp/contracts';
import type { WithdrawalAllocation, WithdrawalMeal } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import { decimalInput, decimalLabel } from '../services/stock-api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { mealLabels } from './MenuSavedDrafts.tsx';
import { Skeleton } from './Skeleton.tsx';

const mealLabel = (meal: WithdrawalMeal) =>
  `${mealLabels[meal.tipo_refeicao]} em ${meal.data.split('-').reverse().join('/')} · Cardápio #${meal.cardapio_id}`;

export function WithdrawalAllocationPanel({ api, unit, item, date, onDirty, onBusy, onClose }: {
  api: StockApi; unit: string; item: string; date: string;
  onDirty: (value: boolean) => void; onBusy: (value: boolean) => void; onClose: () => void;
}) {
  const [current, setCurrent] = useState<WithdrawalAllocation>();
  const [destinations, setDestinations] = useState<WithdrawalAllocation['destinos']>([]);
  const [meals, setMeals] = useState<WithdrawalMeal[]>([]);
  const [searchDate, setSearchDate] = useState(date);
  const [search, setSearch] = useState({ date });
  const [choice, setChoice] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState('');
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeButton.current?.focus(); }, []);

  useEffect(() => {
    let active = true;
    void api.withdrawalAllocation(unit, item).then(data => {
      if (!active) return;
      setCurrent(data);
      setDestinations(data.destinos.map(row => ({ ...row, quantidade: row.quantidade.replace('.', ',') })));
    }).catch(() => { if (active) setError('Não foi possível consultar a distribuição do item.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, unit, item, reload]);

  useEffect(() => {
    let active = true;
    void api.withdrawalMeals(unit, item, search.date).then(data => {
      if (active) setMeals(previous => [...new Map([
        ...previous.filter(meal => meal.data !== search.date), ...data,
      ].map(meal => [meal.id, meal])).values()]);
    }).catch(() => { if (active) setSearchError('Não foi possível buscar as refeições desta data.'); })
      .finally(() => { if (active) setSearching(false); });
    return () => { active = false; };
  }, [api, unit, item, search]);

  function edit(rows: typeof destinations) {
    setDestinations(rows);
    setSaved(false);
    onDirty(true);
  }

  async function save() {
    if (!current || saving) return;
    let input;
    try {
      input = { revisao: current.revisao, destinos: destinations.map(row => ({ ...row, quantidade: decimalInput(row.quantidade) })) };
    } catch {
      setError('Informe quantidades positivas com até seis casas decimais.');
      return;
    }
    const result = validateWithdrawalAllocation(input, {
      unidade_id: unit, quantidade_retirada: current.quantidade_retirada,
      refeicoes: destinations.map(row => ({ id: row.cardapio_refeicao_id, unidade_id: unit })),
    });
    if (result !== 'VALIDA') {
      setError(result === 'QUANTIDADE_EXCEDIDA' ? 'O total distribuído ultrapassa a quantidade retirada.'
        : 'Informe quantidades positivas com até seis casas decimais.');
      return;
    }
    setSaving(true); onBusy(true); setError(''); setSaved(false);
    try {
      setCurrent(await api.withdrawalAllocation(unit, item, input));
      onDirty(false); setSaved(true);
    } catch (err) {
      const status = err instanceof RequestError ? err.status : 0;
      setError(status === 412 ? 'A distribuição foi alterada. Feche e abra o item para consultar a revisão atual.'
        : status === 409 ? 'O período de estoque da retirada está fechado.'
          : status === 422 ? 'Confira as quantidades e se as refeições continuam publicadas.'
            : 'Não foi possível confirmar a gravação. Feche e abra o item para verificar a distribuição.');
    } finally { setSaving(false); onBusy(false); }
  }

  const choices = meals.filter(meal => meal.data === search.date && !destinations.some(row => row.cardapio_refeicao_id === meal.id));
  return <section className="card" aria-label="Distribuição por refeição">
    <div className="section-heading"><h2>Distribuir item #{item} por refeição</h2>
      <button ref={closeButton} type="button" disabled={saving} onClick={onClose}>Fechar distribuição</button>
    </div>
    {loading && <Skeleton label="Carregando distribuição…" />}
    {error && <p className="notice error" role="alert">{error}</p>}
    {error && !current && <button type="button" onClick={() => { setError(''); setLoading(true); setReload(value => value + 1); }}>Tentar novamente</button>}
    {saved && <p className="notice" role="status">Distribuição salva.</p>}
    {current && <>
      <p>Quantidade retirada neste item <strong>{decimalLabel(current.quantidade_retirada)}</strong></p>
      <form className="filters" onSubmit={event => {
        event.preventDefault();
        if (!isIsoDate(searchDate)) return;
        setSearchError(''); setSearching(true); setChoice(''); setSearch({ date: searchDate });
      }}>
        <label className="field">Data da refeição<input type="date" required value={searchDate}
          disabled={saving} onChange={event => setSearchDate(event.target.value)} /></label>
        <button disabled={searching || saving}>Buscar refeições</button>
      </form>
      {searching && <Skeleton label="Consultando refeições publicadas…" />}
      {searchError && <p role="alert" className="notice error">{searchError}</p>}
      {!searching && !searchError && (choices.length ? <div className="filters">
        <label className="field">Refeição publicada<select value={choice} disabled={saving} onChange={event => setChoice(event.target.value)}>
          <option value="">Selecione</option>
          {choices.map(meal => <option key={meal.id} value={meal.id}>{mealLabel(meal)}</option>)}
        </select></label>
        <button type="button" disabled={!choice || saving || destinations.length >= 100} onClick={() => {
          edit([...destinations, { cardapio_refeicao_id: choice, quantidade: '' }]); setChoice('');
        }}>Adicionar refeição</button>
      </div> : <p>Nenhuma refeição disponível para adicionar nesta data.</p>)}
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        {destinations.map((row, index) => {
          const meal = meals.find(candidate => candidate.id === row.cardapio_refeicao_id);
          const label = meal ? mealLabel(meal) : `Refeição #${row.cardapio_refeicao_id}`;
          return <div className="filters" key={row.cardapio_refeicao_id}>
            <label className="field">Quantidade para {label}<input required inputMode="decimal" maxLength={20} disabled={saving}
              value={row.quantidade} onChange={event => edit(destinations.map((previous, position) =>
                position === index ? { ...previous, quantidade: event.target.value } : previous))} /></label>
            <button type="button" disabled={saving} aria-label={`Remover ${label}`}
              onClick={() => edit(destinations.filter((_, position) => position !== index))}>Remover</button>
          </div>;
        })}
        <button className="primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar distribuição'}</button>
      </form>
    </>}
  </section>;
}
