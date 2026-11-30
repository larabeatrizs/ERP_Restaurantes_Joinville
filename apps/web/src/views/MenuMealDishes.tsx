import { useEffect, useState } from 'react';
import { dishTypes } from '@erp/contracts';
import type { DishSearchPage, DishSearchQuery, DishType, MenuDishChange, MenuMeal, MenuMealDishes as MealDishes } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { Skeleton } from './Skeleton.tsx';

export function MenuMealDishes({ api, unit, version, meal, title, onBusy, onClose }: {
  api: StockApi; unit: string; version: string; meal: MenuMeal; title: string;
  onBusy: (busy: boolean) => void; onClose: () => void;
}) {
  const [links, setLinks] = useState<MealDishes>();
  const [reload, setReload] = useState(0);
  const [linkError, setLinkError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [term, setTerm] = useState('');
  const [kind, setKind] = useState<DishType | ''>('');
  const [query, setQuery] = useState<DishSearchQuery>();
  const [results, setResults] = useState<DishSearchPage>();
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    let active = true;
    void api.menuMealDishes(unit, version, meal).then(value => {
      if (active) setLinks(value);
    }).catch(() => {
      if (active) setLinkError('Não foi possível consultar os pratos da refeição.');
    });
    return () => { active = false; };
  }, [api, unit, version, meal, reload]);

  useEffect(() => {
    if (!query) return;
    let active = true;
    void api.searchDishes(unit, query).then(value => {
      if (active) setResults(value);
    }).catch(() => {
      if (active) setSearchError('Não foi possível buscar os pratos. Tente novamente.');
    });
    return () => { active = false; };
  }, [api, unit, query]);

  function search(next: DishSearchQuery) {
    setResults(undefined);
    setSearchError('');
    setQuery(next);
  }

  async function change(selection: { id: string; numero: number } | { ordem: number }) {
    if (!links || saving) return;
    setSaving(true);
    onBusy(true);
    setNotice('');
    setLinkError('');
    try {
      const base = { ...meal, revisao: links.revisao };
      let input: MenuDishChange;
      if ('ordem' in selection) input = { ...base, acao: 'remover', ordem: selection.ordem };
      else {
        const recipe = await api.dishRecipe(unit, selection.id, selection.numero);
        input = { ...base, acao: 'adicionar', prato_versao_id: recipe.versao_id };
      }
      setLinks(await api.menuMealDishes(unit, version, input));
      setNotice(input.acao === 'adicionar' ? 'Prato adicionado.' : 'Prato removido.');
    } catch (err) {
      const status = err instanceof RequestError ? err.status : 0;
      if (status === 412 || status === 0 || status >= 500) setLinks(undefined);
      setLinkError(status === 412 ? 'Outra sessão alterou o rascunho. Recarregue os pratos para continuar.'
        : status === 422 ? 'Confira se o prato está ativo e se a refeição continua disponível no calendário.'
          : 'Não foi possível confirmar a alteração. Confira os pratos da refeição antes de tentar novamente.');
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  const activeDishes = results?.pratos.filter(dish => dish.status === 'ATIVO');
  return <section aria-label={title}>
    <div className="section-heading">
      <h3>{title}</h3>
      <button type="button" disabled={saving} onClick={onClose}>Voltar às refeições</button>
    </div>
    {notice && <p role="status" className="notice">{notice}</p>}
    {linkError && <p role="alert" className="notice error">{linkError}</p>}
    {!links && (linkError
      ? <button type="button" onClick={() => { setLinkError(''); setReload(value => value + 1); }}>Recarregar pratos</button>
      : <Skeleton label="Consultando pratos…" />)}
    {links && <>
      {!links.pratos.length ? <p>Nenhum prato vinculado.</p> :
        <ul aria-label="Pratos vinculados">{links.pratos.map(dish => <li key={dish.ordem}>
          {dish.descricao} · Versão {dish.numero}{' '}
          <button type="button" disabled={saving} onClick={() => void change(dish)}
            aria-label={`Remover ${dish.descricao}, versão ${dish.numero}, posição ${dish.ordem}`}>Remover</button>
        </li>)}</ul>}
      <form onSubmit={event => {
        event.preventDefault();
        search({ q: term.trim(), ...(kind ? { tipo: kind } : {}) });
      }}>
        <div className="actions">
          <label>Nome ou ingrediente <input value={term} maxLength={200} onChange={event => setTerm(event.target.value)} /></label>
          <label>Tipo de prato <select value={kind} onChange={event => setKind(event.target.value as DishType | '')}>
            <option value="">Todos</option>
            {Object.entries(dishTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="submit" disabled={saving}>Buscar pratos</button>
        </div>
      </form>
      {searchError && <p role="alert" className="notice error">{searchError}</p>}
      {query && !results && !searchError && <Skeleton label="Buscando pratos…" />}
      {results && (activeDishes?.length ? <ul aria-label="Pratos encontrados">{activeDishes.map(dish => <li key={dish.id}>
        {dish.descricao} · Versão {dish.numero}{' '}
        <button type="button" disabled={saving} onClick={() => void change(dish)}
          aria-label={`Adicionar ${dish.descricao}, versão ${dish.numero}`}>Adicionar</button>
      </li>)}</ul> : <p>Nenhum prato ativo nesta página.</p>)}
      {query && results?.proximo && <button type="button" disabled={saving}
        onClick={() => search({ ...query, antes: results.proximo! })}>Próxima página de pratos</button>}
    </>}
  </section>;
}
