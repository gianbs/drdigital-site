// Lançamentos: tudo que entrou e saiu, mês a mês.

import { esc, brl, hoje, ymAtual, ymAdd, ymDe, mesNome, dataExtenso, semAcento, sum } from '../util.js';
import { icon } from '../icons.js';
import { trocaMes, segmentado, vazio } from '../ui.js';
import { entradas, dataEfetiva, nomeCliente } from '../calc.js';
import { linhaEntrada } from './comum.js';
import { ehFuncionario } from '../sync.js';

let ym = ymAtual();
let filtro = 'todos';
let busca = '';

// Dias (ou o bloco "a vencer") que foram abertos à mão. Os 2 dias mais recentes já vêm abertos.
const abertos = new Set();
const DIAS_ABERTOS = 2;
const LIMITE_BUSCA = 200;
let chavesRecolhiveis = [];

function filtrados() {
  const q = semAcento(busca.trim());
  let es = entradas(ym);
  if (q) {
    es = es.filter((e) => !e.virtual && semAcento([e.descricao, e.categoria, e.fornecedor, nomeCliente(e.clienteId), e.forma, e.obs].join(' ')).includes(q));
  } else {
    es = es.filter((e) => ymDe(dataEfetiva(e)) === ym);
  }
  if (ehFuncionario()) es = es.filter((e) => e.tipo === 'receita');
  else if (filtro !== 'todos') es = es.filter((e) => e.tipo === filtro);
  es = es.slice().sort((a, b) => dataEfetiva(b).localeCompare(dataEfetiva(a)) || (b.criadoEm || '').localeCompare(a.criadoEm || ''));
  return { q, es };
}

const saldoDe = (itens) => sum(itens.filter((e) => e.pago), (e) => (e.tipo === 'receita' ? e.valor : e.tipo === 'despesa' ? -e.valor : 0));
const valorSaldo = (saldo) => `${saldo > 0 ? '+ ' : '− '}${brl(Math.abs(saldo))}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Dia sempre aberto: título e cartão com os lançamentos. */
function diaAberto(d, itens, comData = false) {
  const saldo = saldoDe(itens);
  return `<section class="grupo"><h3 class="grupo-titulo dia"><span>${esc(dataExtenso(d))}</span>${saldo && !ehFuncionario() ? `<span>${valorSaldo(saldo)}</span>` : ''}</h3>
    <div class="lista">${itens.map((e) => linhaEntrada(e, { data: comData })).join('')}</div></section>`;
}

/** Bloco recolhido: uma linha de resumo; os lançamentos só são desenhados quando ele é aberto. */
function bloco(chave, titulo, itens, { comData = false, soPendentes = false } = {}) {
  // "sexta-feira, 13 de novembro": em tela estreita o dia da semana desce para a linha de baixo.
  const corte = titulo.indexOf(', ');
  const semana = corte > 0 ? titulo.slice(0, corte) : '';
  const resto = corte > 0 ? titulo.slice(corte + 2) : titulo;
  const aberto = abertos.has(chave);
  const saldo = soPendentes ? 0 : saldoDe(itens);
  const pend = itens.filter((e) => !e.pago && e.tipo !== 'transferencia').length;
  const sub = soPendentes
    ? plural(itens.length, 'lançamento pendente', 'lançamentos pendentes')
    : plural(itens.length, 'lançamento', 'lançamentos') + (pend ? ` · ${plural(pend, 'pendente', 'pendentes')}` : '');
  return `<div class="dia-bloco ${aberto ? 'aberto' : ''}">
    <button type="button" class="linha linha-toque dia-cab" data-acao="abrir-dia" data-dia="${esc(chave)}" aria-expanded="${aberto}">
      <div class="linha-txt"><b>${semana ? `<span class="sem-largo">${esc(semana)}, </span>` : ''}${esc(resto)}</b><small>${semana ? `<span class="sem-estreito">${esc(semana)} · </span>` : ''}${sub}</small></div>
      ${saldo && !ehFuncionario() ? `<span class="valor ${saldo > 0 ? 'pos' : ''}">${valorSaldo(saldo)}</span>` : ''}
      ${icon('chevR', 'seta gira')}
    </button>
    ${aberto ? itens.map((e) => linhaEntrada(e, { data: comData })).join('') : ''}
  </div>`;
}

function lista() {
  const { q, es } = filtrados();
  chavesRecolhiveis = [];
  if (!es.length) {
    return q
      ? vazio('search', 'Nada encontrado', `Nenhum lançamento com “${busca.trim()}”.`)
      : vazio('lancamentos', 'Sem lançamentos', `Nada registrado em ${mesNome(ym)}.`, `<button class="btn" data-acao="novo">${icon('plus')}Novo lançamento</button>`);
  }
  const mapa = new Map();
  for (const e of es) {
    const d = dataEfetiva(e);
    if (!mapa.has(d)) mapa.set(d, []);
    mapa.get(d).push(e);
  }
  const dias = [...mapa]; // do mais recente para o mais antigo

  // Busca: mostra os resultados abertos, com um teto para a tela não ficar pesada.
  if (q) {
    let n = 0;
    let html = `<p class="grupo-rodape">${plural(es.length, 'resultado', 'resultados')} em todos os meses</p>`;
    for (const [d, itens] of dias) {
      if (n >= LIMITE_BUSCA) break;
      const parte = itens.slice(0, LIMITE_BUSCA - n);
      n += parte.length;
      html += diaAberto(d, parte, true);
    }
    if (n < es.length) html += `<p class="grupo-rodape">Mostrando os ${n} mais recentes. Refine a busca para ver os outros ${es.length - n}.</p>`;
    return html;
  }

  const h = hoje();
  const passados = dias.filter(([d]) => d <= h);
  const futuros = dias.filter(([d]) => d > h);
  // Mês com dias já vividos: o que ainda vai vencer fica em um bloco só. Mês futuro: lista do dia mais próximo em diante.
  const principais = passados.length ? passados : futuros.slice().reverse();
  const aVencer = passados.length ? futuros.flatMap(([, itens]) => itens).reverse() : [];
  const recentes = principais.slice(0, DIAS_ABERTOS);
  const anteriores = principais.slice(DIAS_ABERTOS);

  let html = '';
  if (aVencer.length) {
    chavesRecolhiveis.push('a-vencer');
    html += `<section class="grupo"><div class="lista">${bloco('a-vencer', 'A vencer neste mês', aVencer, { comData: true, soPendentes: aVencer.every((e) => !e.pago) })}</div></section>`;
  }
  html += recentes.map(([d, itens]) => diaAberto(d, itens)).join('');
  if (anteriores.length) {
    for (const [d] of anteriores) chavesRecolhiveis.push(d);
    const tudoAberto = chavesRecolhiveis.every((k) => abertos.has(k));
    html += `<section class="grupo">
      <h3 class="grupo-titulo">${passados.length ? 'Dias anteriores' : 'Dias seguintes'}</h3>
      <div class="lista">${anteriores.map(([d, itens]) => bloco(d, dataExtenso(d), itens)).join('')}</div>
      <div class="dias-acoes"><button type="button" class="btn-texto" data-acao="${tudoAberto ? 'recolher-dias' : 'abrir-dias'}">${tudoAberto ? 'Recolher todos os dias' : `Abrir os ${anteriores.length} dias`}</button></div>
    </section>`;
  }
  return html;
}

/** Redesenha só a lista (sem refazer a tela) e devolve o foco ao dia que foi tocado. */
function atualizarLista(chave) {
  const alvo = document.getElementById('lista-lanc');
  if (!alvo) return;
  alvo.innerHTML = lista();
  if (chave) alvo.querySelector(`[data-acao="abrir-dia"][data-dia="${chave}"]`)?.focus({ preventScroll: true });
}

function resumo() {
  const es = entradas(ym).filter((e) => ymDe(dataEfetiva(e)) === ym);
  const ent = sum(es.filter((e) => e.tipo === 'receita' && e.pago), (e) => e.valor);
  const sai = sum(es.filter((e) => e.tipo === 'despesa' && e.pago), (e) => e.valor);
  const pend = es.filter((e) => !e.pago && e.tipo !== 'transferencia').length;
  return `<div class="faixa-resumo">
    <div><span>Entradas</span><b class="pos">${brl(ent)}</b></div>
    <div><span>Saídas</span><b>${brl(sai)}</b></div>
    <div><span>Resultado</span><b class="${ent - sai < 0 ? 'txt-perigo' : ''}">${brl(ent - sai)}</b></div>
    <div><span>Pendentes</span><b>${pend}</b></div>
  </div>`;
}

export default {
  titulo: 'Lançamentos',
  tituloDe: () => (ehFuncionario() ? 'Receitas' : 'Lançamentos'),
  render() {
    const f = ehFuncionario();
    return `
      <div class="barra-filtros">
        ${trocaMes(mesNome(ym))}
        ${f ? '' : segmentado('filtro', [['todos', 'Tudo'], ['receita', 'Receitas'], ['despesa', 'Despesas']], filtro, 'data-muda="filtro"')}
      </div>
      <label class="busca">${icon('search')}<input type="search" placeholder="Buscar por descrição, cliente, categoria…" value="${esc(busca)}" data-digita="busca" aria-label="Buscar lançamentos"></label>
      ${f ? '' : resumo()}
      <div id="lista-lanc">${lista()}</div>`;
  },
  acoes: {
    'mes-antes': () => (abertos.clear(), (ym = ymAdd(ym, -1))),
    'mes-depois': () => (abertos.clear(), (ym = ymAdd(ym, 1))),
    'mes-hoje': () => (abertos.clear(), (ym = ymAtual())),
    'abrir-dia': (el) => {
      const k = el.dataset.dia;
      abertos.has(k) ? abertos.delete(k) : abertos.add(k);
      atualizarLista(k);
      return false;
    },
    'abrir-dias': () => {
      chavesRecolhiveis.forEach((k) => abertos.add(k));
      atualizarLista();
      return false;
    },
    'recolher-dias': () => {
      abertos.clear();
      atualizarLista();
      return false;
    },
  },
  mudou(nome, valor) {
    if (nome === 'filtro') filtro = valor;
  },
  digitou(nome, valor, el) {
    busca = valor;
    el.querySelector('#lista-lanc').innerHTML = lista();
  },
};
