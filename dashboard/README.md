# Painel Pulso 192

Painel só de leitura que mostra o resultado do motor de tratamento: o que entrou do Oracle, o que chegou ao banco final, os alertas de qualidade e as ocorrências tratadas.

É um front de exemplo, pedido pelo CIE para mostrar como uma interface consumiria a API. Ele não faz parte do código da API (`pulso192/`) e não altera nada nela.

## Como abrir

O navegador não deixa a página ler os arquivos de dados se você abrir o `index.html` com dois cliques. É preciso um servidor local. Escolha um:

**Python** (na pasta `dashboard/`):

```bash
python -m http.server 5500
```

Depois abra `http://localhost:5500`.

**VS Code**: instale a extensão Live Server, clique com o botão direito no `index.html` e escolha "Open with Live Server".

## Fontes de dados

No topo do painel dá para trocar a fonte:

- **Amostra do CIE** (`dados/demo/`): 113 mil registros da amostra do CIE tratados com as mesmas regras do `Transformador.cs`. Os gráficos usam 8.000 ocorrências sorteadas, porque o arquivo inteiro passaria de 40 MB. As execuções (uma por mês) têm números calculados de verdade; só o horário de cada execução é simulado.
- **Saída real da API** (`dados/real/`): a resposta real do `GET /ocorrencias` e do `POST /execucoes`, salva em arquivo. Veja como gerar em [`dados/real/LEIA-ME.md`](dados/real/LEIA-ME.md).

Os dois usam exatamente o formato da API, então o mesmo código lê os dois.

Para gerar de novo a demo a partir do CSV:

```bash
python ferramentas/gerar_demo.py caminho/para/dados_abertos_samu_2026.csv dados/demo
```

## Decisões de segurança

- **A API key nunca vai para o navegador.** O painel lê arquivos JSON salvos. Em produção, um backend intermediário consumiria a API e entregaria só o necessário para a tela.
- **Horário arredondado na demo.** Hora exata, bairro, idade, sexo e tipo clínico juntos podem identificar uma pessoa, e o repositório é público. Por isso a demo guarda só a hora cheia. A API ainda devolve a hora exata.
- **Sem XSS pelos dados.** Todo texto que vem dos dados entra na página por `textContent`, nunca por `innerHTML`.
- **Sem dependência externa em tempo de execução.** Chart.js e a fonte Archivo estão em `vendor/`, então o painel funciona sem internet e não carrega script de terceiros.

## Nomes na tela

O back marca as ocorrências com nomes técnicos. O painel mostra nomes mais claros:

| No back | No painel |
|---|---|
| `local_invalido` | Fora da área do CIE |
| `possivel_duplicata` | Possível duplicata |
| `duplicata_operacional` | Duplicata operacional |
| `trote` | Trote |
| `idade_invalida` | Idade inválida |
| `incoerencia_tipo_sexo` | Tipo incoerente com o sexo |
| `incoerencia_finalizacao_desfecho` | Finalização incoerente com o desfecho |
| `origem_chamado_invalida` | Origem do chamado inválida |
| `bairro_invalido` | Bairro vazio |

"Fora da área do CIE" aparece separado dos alertas de qualidade, porque marca 61% das ocorrências e esmagaria o resto do gráfico.

## Estrutura

```
dashboard/
  index.html
  css/estilo.css
  js/app.js
  img/              logo (traçado 192) e favicon
  dados/demo/       dados de exemplo
  dados/real/       saída real da API (você gera)
  ferramentas/      script que gera a demo
  vendor/           Chart.js 4.6.2 (MIT) e Archivo (OFL)
```
