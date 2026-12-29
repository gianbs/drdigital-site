// Fechamento de caixa: contar o dinheiro da gaveta e comparar com o que o app esperava.
// A contagem é "às cegas": quem conta só vê o resultado depois de salvar (e o funcionário não vê a diferença).

import { store, config } from './store.js';
import { $, esc, brl, hoje, round2, dataBR, dataExtenso, parseMoney } from './util.js';
import { excluirComDesfazer, abrirFolha, confirmar, aviso, grupo, campo, lerForm, erroCampo, selo } from './ui.js';
import { icon } from './icons.js';
import { contasCaixa, infoFechamento, idFechamento } from './calc.js';
import { salvarFechamento, ajustarFechamento, excluirFechamento } from './ops.js';
import { ehFuncionario, estado } from './sync.js';
import { linkHistorico } from './forms.js';

const CEDULAS = [200, 100, 50, 20, 10, 5, 2];

export function seloFechamento(i) {
  if (i.status === 'certo') return selo('Bateu', 'bom', 'checkCircle');
  if (i.status === 'ajustado') return selo('Ajustado', 'neutro', 'check');
  return i.status === 'faltou' ? selo(`Faltou ${brl(-i.falta)}`, 'critico', 'alert') : selo(`Sobrou ${brl(i.falta)}`, 'atencao', 'info');
}

export function formFechamento({ id } = {}) {
  const orig = id ? store.get(id) : null;
  const func = ehFuncionario();
  const contas = contasCaixa();
  if (!contas.length) return aviso('Nenhuma conta cadastrada para fechar.', { tipo: 'erro' });
  const c = orig?.cedulas || {};
  abrirFolha({
    titulo: orig ? 'Corrigir contagem' : 'Fechar o caixa',
    corpo: `
      ${grupo('', (orig ? `<div class="linha"><span class="campo-rotulo">Dia</span><span class="linha-valor solto">${dataBR(orig.data)}</span></div>`
          : campo({ rotulo: 'Dia', nome: 'data', tipo: 'date', valor: hoje(), attrs: `max="${hoje()}"` }))
        + (!orig && contas.length > 1 ? campo({ rotulo: 'Conta', nome: 'contaId', tipo: 'select', valor: contas[0].id, opcoes: contas.map((x) => [x.id, x.nome]) }) : ''),
        'Conte no fim do dia, depois do último recebimento. Inclua o troco que fica na gaveta.')}
      ${grupo('Quantas cédulas', CEDULAS.map((v) => campo({ rotulo: `R$ ${v}`, nome: `c${v}`, tipo: 'number', valor: c[v] || '', dica: '0', attrs: 'min="0" step="1" data-cedula' })).join('')
        + campo({ rotulo: 'Moedas (valor total)', nome: 'moedas', tipo: 'dinheiro', valor: c.moedas || 0, attrs: 'data-cedula' }),
        'Se preferir, pule esta parte e digite o total direto abaixo.')}
      ${grupo('', campo({ rotulo: 'Total na gaveta', nome: 'contado', tipo: 'dinheiro', valor: orig?.contado || 0 }))}
      ${grupo('', campo({ rotulo: 'Observação', nome: 'obs', tipo: 'textarea', valor: orig?.obs || '', dica: 'Opcional' }))}`,
    acao: async (f) => {
      const v = lerForm(f.form);
      const data = orig?.data || v.data;
      const contaId = orig?.contaId || v.contaId || contas[0].id;
      if (!data || data > hoje()) return erroCampo(f.form, 'data', 'Escolha hoje ou um dia anterior.');
      if (f.form.elements.contado.value === '' && !(await confirmar({ titulo: 'Gaveta vazia?', mensagem: 'Nenhum valor foi informado. O fechamento será salvo com R$ 0,00.', ok: 'Salvar', destrutivo: false }))) return false;
      const chave = idFechamento(contaId, data);
      if (!orig && store.get(chave) && !(await confirmar({ titulo: 'Este dia já foi fechado', mensagem: `Já existe uma contagem de ${dataBR(data)}. Substituir pela nova?`, ok: 'Substituir', destrutivo: false }))) return false;
      const cedulas = {};
      if (somaCedulas(f.form) === v.contado) {
        for (const n of CEDULAS) if (v[`c${n}`] > 0) cedulas[n] = v[`c${n}`];
        if (v.moedas > 0) cedulas.moedas = v.moedas;
      }
      salvarFechamento({ data, contaId, contado: v.contado, cedulas, obs: v.obs, por: estado.email });
      aviso(func ? 'Contagem enviada' : 'Caixa fechado');
      if (!func && !orig) setTimeout(() => detalheFechamento(chave), 280);
    },
    aoMontar: (f) => {
      f.form.addEventListener('input', (ev) => {
        if (ev.target.dataset.cedula === undefined) return;
        const t = somaCedulas(f.form);
        f.form.elements.contado.value = t ? t.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '';
      });
    },
  });
}

function somaCedulas(form) {
  const el = form.elements;
  return round2(CEDULAS.reduce((t, n) => t + n * Math.max(0, Math.floor(Number(el[`c${n}`].value) || 0)), 0) + parseMoney(el.moedas.value));
}

// ---------- Aviso "já pode fechar o caixa" ----------

const CHAVE_ADIADO = 'caixa-aviso-fechar-adiado';
let adiadoEm = '';
try {
  adiadoEm = localStorage.getItem(CHAVE_ADIADO) || '';
} catch (e) { /* sem armazenamento: vale só nesta sessão */ }

/** Já passou da hora, houve movimento hoje, ninguém contou a gaveta e o aviso não foi dispensado. */
export function podeAvisarFechamento() {
  const hora = Number(config().horaFechar) || 0;
  const h = hoje();
  if (!hora || new Date().getHours() < hora || adiadoEm === h) return false;
  if (store.all('fechamentos').some((f) => f.data === h)) return false;
  return store.all('lancamentos').some((l) => l.pago && !l.ignorado && l.pagoEm === h);
}

export function adiarAvisoFechamento() {
  adiadoEm = hoje();
  try {
    localStorage.setItem(CHAVE_ADIADO, adiadoEm);
  } catch (e) { /* vale só nesta sessão */ }
}

export const bannerFechamento = () => `<section class="banner" role="status">
  <span class="bolha marca">${icon('cash')}</span>
  <div class="banner-txt"><b>Já pode fechar o caixa de hoje</b><small>Conte o dinheiro da gaveta depois do último recebimento.</small></div>
  <div class="banner-botoes"><button type="button" class="btn" data-acao="fechar-caixa">Fechar o caixa</button><button type="button" class="btn-texto" data-acao="adiar-fechamento">Hoje não</button></div>
</section>`;

const linhaValor = (r, v, cls = '') => `<div class="linha"><span class="campo-rotulo">${esc(r)}</span><span class="valor empurra ${cls}">${v}</span></div>`;

export function detalheFechamento(id) {
  const func = ehFuncionario();
  const html = () => {
    const f = store.get(id);
    if (!f) return '';
    const cab = `<b>${esc(store.get(f.contaId)?.nome || 'Conta removida')}</b><span>${esc(dataExtenso(f.data))}${f.por ? ` · contado por ${esc(f.por)}` : ''}</span>`;
    const corrigir = `<button type="button" class="linha linha-botao" data-acao="fechar-caixa" data-id="${esc(id)}">${icon('edit')}<span>Corrigir contagem</span></button>`;
    const obs = f.obs ? grupo('Observação', `<div class="linha">${esc(f.obs)}</div>`) : '';
    if (func) {
      return `<div class="resumo-folha">${cab}<div class="resumo-num"><strong>${brl(f.contado)}</strong><span>contados</span></div></div>${obs}
        ${f.data === hoje() ? `<section class="grupo"><div class="lista">${corrigir}</div></section>` : ''}`;
    }
    const i = infoFechamento(f);
    const sinal = (v) => `${v < 0 ? '− ' : v > 0 ? '+ ' : ''}${brl(Math.abs(v))}`;
    const txt = i.status === 'certo' ? 'O dinheiro da gaveta bateu com o app.'
      : i.status === 'ajustado' ? 'A diferença foi lançada e o saldo do app está igual ao da gaveta.'
      : i.status === 'faltou' ? 'Há menos dinheiro do que deveria. Veja se faltou lançar uma despesa, uma retirada ou um depósito: ao lançar com a data deste dia, a diferença some.'
      : 'Há mais dinheiro do que deveria. Veja se faltou lançar um recebimento: ao lançar com a data deste dia, a diferença some.';
    return `
      <div class="resumo-folha">${cab}
        <div class="resumo-num"><strong>${i.diferenca ? sinal(i.diferenca) : brl(0)}</strong><span>de diferença</span>${seloFechamento(i)}</div>
        <span>${txt}</span></div>
      ${grupo('Conferência', linhaValor('Saldo no início do dia', brl(i.inicio)) + linhaValor('Movimento do dia', sinal(i.movimento)) + linhaValor('Esperado na gaveta', brl(i.esperado)) + linhaValor('Contado', brl(f.contado)) + (i.ajuste ? linhaValor('Ajuste lançado', sinal(i.ajuste)) : ''))}
      ${obs}
      <section class="grupo"><div class="lista">
        ${i.falta ? `<button type="button" class="linha linha-botao" data-ajustar>${icon('check')}<span>Lançar a diferença</span></button>` : ''}
        ${corrigir}
      </div>${i.falta ? `<p class="grupo-rodape">Use depois de conferir. O valor entra como ${i.diferenca < 0 ? 'despesa' : 'receita'} “Diferença de caixa” e o saldo do app passa a ser o da gaveta.</p>` : ''}</section>
      ${linkHistorico(id)}
      <section class="grupo"><div class="lista"><button type="button" class="linha linha-botao perigo" data-excluir>${icon('trash')}<span>Excluir fechamento</span></button></div></section>`;
  };
  if (!store.get(id)) return;
  let parar;
  const fo = abrirFolha({
    titulo: 'Fechamento',
    corpo: html(),
    aoFechar: () => parar?.(),
    aoMontar: (f) => f.form.addEventListener('click', async (ev) => {
      if (ev.target.closest('[data-ajustar]')) {
        ajustarFechamento(id);
        aviso('Diferença lançada');
      } else if (ev.target.closest('[data-excluir]')) {
        if (!(await confirmar({ titulo: 'Excluir este fechamento?', mensagem: 'A contagem e o ajuste dela, se houver, serão apagados.' }))) return;
        f.fechar();
        excluirComDesfazer('Fechamento excluído', () => excluirFechamento(id));
      }
    }),
  });
  parar = store.on(() => {
    if (!store.get(id)) return fo.fechar();
    fo.form.innerHTML = html();
  });
}
