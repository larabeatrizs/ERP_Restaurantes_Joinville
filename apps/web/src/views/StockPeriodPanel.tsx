import { useEffect, useState } from 'react';
import { isStockPeriodChange, isStockPeriodMonth } from '@erp/contracts';
import type { StockPeriod } from '@erp/contracts';
import { RequestError } from '../services/api.ts';
import type { StockApi } from '../services/stock-api.ts';
import { Skeleton } from './Skeleton.tsx';

const labels = { ABERTO: 'Aberto', FECHADO: 'Fechado', REABERTO: 'Reaberto' };
const currentMonth = () => new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', timeZone: 'America/Sao_Paulo',
}).format(new Date());

export function StockPeriodPanel({ api, unit, onDirty, onBusy }: {
  api: StockApi; unit: string; onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [period, setPeriod] = useState<StockPeriod>();
  const [reload, setReload] = useState(0);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const mes = `${month}-01`;

  useEffect(() => {
    if (!isStockPeriodMonth(mes)) return;
    let active = true;
    void api.stockPeriod(unit, mes).then(value => {
      if (active) setPeriod(value);
    }).catch(err => {
      if (active) setError(err instanceof RequestError && err.status === 403
        ? 'Seu acesso não permite consultar o período nesta unidade.'
        : 'Não foi possível consultar o período.');
    });
    return () => { active = false; };
  }, [api, unit, mes, reload]);

  const closed = period?.estado === 'FECHADO';
  const action = closed ? 'Reabrir mês' : 'Fechar mês';
  const permitted = closed ? period?.reabrir : period?.fechar;

  async function save() {
    if (!period || !permitted || saving) return;
    const change = { mes, revisao: period.revisao, estado: closed ? 'REABERTO' : 'FECHADO', motivo: reason.trim() };
    if (!isStockPeriodChange(change)) return;
    if (!window.confirm(`${action} de estoque para ${month.split('-').reverse().join('/')} na unidade selecionada?`)) return;
    setSaving(true);
    onBusy(true);
    setError('');
    setNotice('');
    try {
      setPeriod(await api.stockPeriod(unit, mes, change));
      setReason('');
      onDirty(false);
      setNotice(closed ? 'Mês reaberto.' : 'Mês fechado.');
    } catch (err) {
      const status = err instanceof RequestError ? err.status : 0;
      setError(status === 409 ? 'Confira o período atualizado e resolva os recebimentos em rascunho ou as perdas pendentes antes de fechar.'
        : 'Não foi possível confirmar a alteração. Consulte o estado atual antes de tentar novamente.');
      setPeriod(undefined);
    } finally {
      setSaving(false);
      onBusy(false);
    }
  }

  return <section className="card" aria-label="Fechamento de estoque">
    <label className="field">Competência <input type="month" value={month} disabled={saving}
      onChange={event => {
        if (reason.trim() && !window.confirm('Descartar o motivo ainda não salvo?')) return;
        setReason(''); onDirty(false); setPeriod(undefined); setError(''); setNotice(''); setMonth(event.target.value);
      }} /></label>
    {error && <p role="alert" className="notice error">{error}</p>}
    {notice && <p role="status" className="notice success">{notice}</p>}
    {error && <button type="button" onClick={() => { setError(''); setReload(value => value + 1); }}>Consultar novamente</button>}
    {!period && !error && isStockPeriodMonth(mes) && <Skeleton label="Consultando período…" />}
    {period && <p>Situação da competência: <strong>{labels[period.estado]}</strong></p>}
    {period && permitted && <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="field">Motivo da alteração <textarea required minLength={3} maxLength={500} value={reason} disabled={saving}
        onChange={event => { setReason(event.target.value); onDirty(!!event.target.value.trim()); }} /></label>
      <button className="primary" disabled={saving || reason.trim().length < 3}>{action}</button>
    </form>}
  </section>;
}
